# Fork a Thread (#915): the review of the built diff

Run 2026-12-25 at `488107e6`, with `codex exec --sandbox read-only --ephemeral -m gpt-6.3-astra -c
model_reasoning_effort=high` (codex-cli 0.180.0). Verbatim below; what was done with each finding is at the end.

# Correctness review — `488107e6`

Reviewed the full diff against `origin/v3-p4-models`, the plan, the requested functions and the tests. This was a read-only review. I did not run tests or launch Codex. The concrete inputs below are derived from the code paths.

## P1 — Release blockers

### 1. A fork can run inside the original worktree

**Pre-existing placement defect, exposed by this diff.**  
`crates/tervin-app/src/commands.rs:6661–6669, 7864–7868`

`place_thread` checks `inner.is_dir()`, which follows symlinks. It never establishes that the resulting working directory resolves inside the newly created worktree.

**Concrete input:** A shared parent runs in `/repo/app`. At HEAD, `app` is a symlink to `/repo/app`, locally replaced with a real directory containing uncommitted work. Forking restores the committed symlink in the new checkout. The directory check succeeds and Codex starts in the parent's actual directory.

The first edit in the fork can change the original. Validate the canonical destination against the new worktree root before launching.

### 2. The profile check can validate another Thread's identity

**Introduced by this diff's reuse of `stored_session`.**  
`crates/tervin-app/src/commands.rs:8080–8101, 9050–9057`

`fork_request` resolves the parent's profile but never compares its execution identity directly with `fork.launch.identity`. `stored_session` checks the newest qualifying record instead.

**Concrete input:** Store two Codex Threads with the same session UUID and `read-only` mode. The older parent has identity A. The newer record has identity B, matching the parent's currently edited profile with different account credentials or arguments. Fork the older parent.

The ambiguity check passes because the modes agree. The identity check passes against B. The fork runs as B despite originating from A.

The existing `prepare_resume` check at lines 9312–9314 already demonstrates the missing comparison.

### 3. Restrictions specific to the parent's checkout disappear

**Introduced by this diff.**  
`crates/tervin-app/src/commands.rs:7862–7868`  
`crates/tervin-app/src/project_rules.rs:410–437`

The rules engine deliberately considers restrictions from both the working checkout and its originating repository. The fork preserves only the originating repository and the new checkout.

**Concrete input:** An isolated parent has an uncommitted `.tervin/policy.yaml` denying `rm -rf dist`, as in the repository's existing rules test. Neither HEAD nor the main checkout contains that rule. Fork it and have Codex request approval for that command.

The parent's request is denied. The fork's request can reach the person for approval. The fork therefore has wider permissions despite retaining the correct `launch.repo`.

### 4. A fallback `codex exec` parent can become a workspace-write fork

**Introduced by this diff, relying on a pre-existing omission in the launch record.**  
`crates/tervin-app/src/commands.rs:7922, 9057`  
`crates/agent-runtime/src/codex/runtime.rs:545–573, 853–858`  
`crates/agent-runtime/src/codex/app_server.rs:93–96`

The launch record retains the requested mode without recording which transport actually ran. Fork eligibility uses the adapter's capability rather than the parent's observed capability.

**Concrete input:** Launch Codex with no explicit permission mode. Its app-server initialization fails, and `exec` completes a turn under a read-only CLI configuration. Restart Tervin after app-server support becomes available, then fork that stored Thread.

The recorded mode is `None`. The new app-server interprets that as `workspace-write`. Nothing establishes that the original ran with that permission.

### 5. The original-session guard compares strings instead of session identities

**Introduced by this diff.**  
`crates/agent-runtime/src/codex/app_server.rs:835–851`  
`crates/tervin-app/src/commands.rs:9543–9546`

**Concrete input:** The parent session ID is `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`. The fork response returns `AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA`.

Both spellings pass Tervin's Codex UUID validation and identify the same UUID. The new equality check accepts the response, and the next prompt targets the original conversation.

Compare parsed UUIDs and reject invalid fork IDs before handing over the session.

### 6. The requested sandbox is treated as the effective sandbox

**Pre-existing adapter defect, inherited by the fork.**  
`crates/agent-runtime/src/codex/app_server.rs:595, 831–851, 1853–1858`  
`crates/tervin-app/src/commands.rs:8232, 9171–9173`

**Concrete input:** Fork a read-only parent using a peer that returns a distinct valid UUID and reports `sandbox: {"type":"workspaceWrite"}` in its successful fork response.

`open` reads the ID but ignores the returned sandbox. Session metadata reports the locally requested `read-only` value, so `resumed_as_launched` accepts it. The next turn sends no corrective sandbox policy.

The current test asserts the outgoing request only. It cannot catch this discrepancy.

## P2 — User-visible correctness failures

### 7. A failed registration leaves a running fork and its checkout

**Pre-existing registration behaviour, inherited by this diff.**  
`crates/tervin-app/src/commands.rs:8448–8454, 8476–8508, 8753–8755`

**Concrete input:** Allow placement and the Codex fork handshake to succeed, then make the SQLite insertion fail with `SQLITE_FULL`.

The command returns `launch_persistence` after registering the session and worktree. The agent remains running, the branch and checkout remain, and the child has no durable lineage record.

The registration behaviour was deliberate for ordinary launches, but it violates the fork's failure contract.

### 8. Git failures can leave a branch or worktree behind

**Pre-existing cleanup defect, inherited by this diff.**  
`crates/git-service/src/lib.rs:1393–1404`  
`crates/tervin-app/src/commands.rs:6643–6651, 7850–7860, 7981–7989`

**Concrete inputs:**

- Let `git worktree add -b` succeed and the immediately following `git worktree list` fail. Placement returns `Shared`, and the fork refuses without retiring the checkout or branch already created.
- Make the test peer create an untracked file in the new checkout before returning the original session ID. Git refuses ordinary worktree removal, and the launch path discards `WorktreeOutcome::Kept`.

The latter must preserve the unexpected files safely and report the retained checkout. Silently discarding the cleanup result is incorrect.

The existing `PROCESS_UNCONFIRMED` path at lines 7961–7972 also intentionally retains the checkout. The absolute cleanup requirement needs a safe reconciliation with that policy.

### 9. The busy check races with a new parent turn

**Introduced by this diff.**  
`crates/tervin-app/src/commands.rs:9003–9005, 7727–7730, 9578–9602`

**Concrete input:** Start a fork while the parent is idle. During the Git checkout, send another prompt to the parent from a second window. Keep that turn active while the fork reaches `thread/fork`.

The only busy check happened before placement. `thread_send` does not take the verdict lock, and the fork never rechecks or reserves the parent session.

This violates plan item 7. The existing busy test covers only a turn already active before the request.

### 10. A successful idle fork appears to be working indefinitely

**Pre-existing registration state, exposed by this diff's promptless launch.**  
`crates/tervin-app/src/commands.rs:8459, 8618`  
`crates/agent-runtime/src/codex/normalize.rs:334–343, 464–466`  
`ui/src/App.tsx:735`  
`ui/src/surfaces/terminal/useThreads.ts:453–454`

**Concrete input:** Complete a successful fork using the provided Python peer and send no prompt.

Registration sets `starting`. Codex emits `ThreadStarted`, which does not announce a state transition. An idle status notification is also ignored. The UI classifies `starting` as working, offers Pause and disables Fork because it believes a turn is in flight.

The process is actually idle and accepting input.

### 11. The menu offers Fork for known ineligible Threads

**Introduced by this diff.**  
`ui/src/surfaces/terminal/useThreads.ts:442–455`  
`ui/src/lib/store.ts:6373–6380`

**Concrete input:** Restore a Codex Thread explicitly launched with `permission_mode: "exec"`, a valid session ID and an intact launch record. Alternatively, launch a Codex Task without a Role.

The restored `exec` Thread inherits the adapter's partial capability. The roleless Task passes the UI's Role check. Both offer Fork, although the host will refuse them.

## P3 — Evidence and coverage

### 12. The capability wording exceeds the live observation

**Introduced by this diff.**  
`crates/agent-runtime/src/codex/app_server.rs:1687–1690`  
`crates/agent-runtime/tests/codex_app_server.rs:929–942`

The cited live test establishes that Codex accepted the request and supplied a different ID. It never reads the copied history or sends a prompt to establish continuity. The partial rating is appropriate, but “seen copying a real conversation” goes beyond the demonstrated result.

### 13. The integration tests stop before the most consequential failure boundary

**Introduced by this diff.**  
`crates/tervin-app/tests/thread_fork.rs:3–8, 201–231, 321`

The tests verify `StartedThread.parent`, rather than the persisted `Thread.lineage.parent`. Refusal assertions check Git state but omit `starting`, `placing` and Task holds. Registration failure, effective sandbox disagreement, duplicate session identities and concurrent sends are uncovered.

## Invariant summary

| Requirement | Assessment |
|---|---|
| Original remains unchanged | **Fail** |
| Permissions never widen | **Fail** |
| No turn before explicit input | Pass on the reviewed IPC path |
| Failed fork leaves no resources | **Fail** |
| Persisted lineage names parent | Correct on successful registration, untested end to end |
| Capability claims match observations | **Fail** |

The explicit fork path correctly avoids `thread/resume` and `codex exec` fallback, passes no prompt, and assigns lineage before registration. Those protections are sound, but the isolation, permission and cleanup failures block release.

**NO-GO**

## What was done with each finding

Fixed in the commit after `488107e6`. Tests are in `crates/tervin-app/tests/thread_fork.rs` unless named.

| # | Whose | Outcome |
|---|---|---|
| 1 | there before, met here | Fixed in `place_thread`: a directory that resolves outside the new checkout is no worktree of its own. `a_fork_is_never_started_through_a_link_back_into_its_parents_directory` |
| 2 | introduced | Fixed: the parent's own identity is compared. `what_a_thread_was_held_to_or_ran_as_is_never_lost_by_forking_it` |
| 3 | introduced | Fixed: refused where the rules files in the parent's worktree are not the ones the fork gets. `a_fork_that_would_lose_a_rule_its_parent_is_held_to_is_refused` |
| 4 | introduced | Fixed: `LaunchRecord.can_fork` is what the parent's session said, `false` on older rows. Same test as 2 |
| 5 | introduced | Fixed: ids compared without case. `a_codex_that_cannot_fork_is_refused_rather_than_going_on_with_the_original` |
| 6 | there before | Fixed for a fork: a copy Codex reports in a wider sandbox is stopped. A start or a resume still does not read it. `a_copy_put_in_a_wider_sandbox_than_its_parents_is_stopped` |
| 7 | there before | Left: a launch whose row cannot be saved keeps its agent and its control, by decision, and is announced with its parent |
| 8 | there before | Left: `git worktree list` failing after `add`, and a checkout git will not remove, leave a worktree that Tervin lists as kept |
| 9 | introduced | Fixed: asked again once the worktree is cut. `a_turn_that_starts_while_the_fork_is_placed_stops_the_fork`. The moment between that and Codex's answer remains, and only decides how much is copied |
| 10 | there before, met here | Fixed for a fork, which is registered `idle`. `registers_a_fork_as_idle_and_under_its_parent_because_nothing_was_sent_to_it` (window half). A resumed Thread still reads `starting` until its first event |
| 11 | introduced | Fixed: the window reads `can_fork` and the Task from the record. `threads.fork.dom.test.tsx` |
| 12 | introduced | Fixed: the note, the guide and the changelog say what was seen and no more |
| 13 | introduced | `starting` and `placing` are checked after every refusal. Not covered: registration, which needs an `AppHandle`, so that the row holds the parent is read from the code |
