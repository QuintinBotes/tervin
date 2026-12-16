# fix-security-12: review of the built diff (Codex, gpt-6.3-astra)

Reviewed 1d32449b..31c5d673. The single review (owner, 2026-12-10); its findings and what was done:

| # | Finding | Read as | What was done |
|---|---|---|---|
| 1 | P1: grant lookup's filesystem checks ran under the rules read guard, so a stalled disk could hold a rules writer and every reader behind it | introduced (#631) | Fixed: candidates are copied under rules R -> grants R, the filesystem is asked after both guards are gone. #631's test still holds; no deterministic test of a stalled disk. |
| 2 | P1: an approval cached in memory and withdrawn by another Tervin puts an allow in force at a meeting, which then keeps the project's later denies from being met | introduced (#629) | Fixed by deletion: no cache; `meet` puts in force denies and asks only, and allows wait for the window's reload, which reads the approval from the database. |
| 3 | P1: the vouch reads SQLite before the Critical check, so a held request can wait on the database | pre-existing | Not changed; listed for the coordinator. No longer reachable through cached approvals (2). |
| 4 | P1: the held ctl path keeps no host, so an approved line can be sent after the pane ssh'd to another host with the same directory | pre-existing | Not changed; listed. |
| 5 | P2: a meeting of a project's old file during a reload that empties it is carried by the swap | pre-existing in effect | Not changed: at the base the same input with the meeting just after the reload installs the same stale deny/ask; it holds more back, never less. |
| 6 | P2: a meeting's queued row can land after a reload's row whose set the swap kept, so the newest row names rules not in force | introduced (#629) | Fixed: a reload during which a project was met says its set again on the recorder, behind the meeting's row. `the_last_row_names_the_rules_in_force_after_a_meeting_during_a_reload`, seen failing first. |
| 7 | P3: the concurrency tests sleep rather than synchronise | introduced | Not changed; each was seen failing before its fix. |

---

# Design and correctness review

Reviewed `git diff 1d32449b..HEAD` on `fix-security-12`, through `31c5d673`, the surrounding production code, the regression tests, and the previous merge review. Read-only throughout. No files changed and no Cargo commands run.

**I found no production lock cycle.** The three fixes address their original interleavings, but two introduce additional security-relevant failure modes. A database wait also remains on the hook path.

## P1 — Security

### 1. Grant validation can now block unrelated denials behind a rules writer

**Introduced by `691c4f51` (#631).**

- `crates/rules-engine/src/policy.rs:1144–1145`
- `crates/rules-engine/src/policy.rs:1495–1507`
- `crates/rules-engine/src/policy.rs:835–846`
- `crates/rules-engine/src/policy.rs:906,937`

**Input:** Give a Workspace grant for `rm -rf build` while the open project is on a network share. The share subsequently stops responding. An agent in a local directory requests that same command with the same actor and host. While its grant is being checked, another request meets a new project's rules. A third request submits `make deploy`, which an existing user rule denies.

`find_grant` releases its grants read guard after copying candidates, but the caller now retains the **rules read guard** throughout filesystem validation. `place_of` synchronously canonicalizes the workspace root without a timeout.

The resulting order is:

1. The first evaluation holds `rules R` while filesystem resolution stalls.
2. `meet_rules` queues for `rules W`.
3. With `parking_lot`'s writer preference, subsequent readers queue behind that writer.
4. The unrelated denial cannot even read the existing rules.

This can exceed the older Claude Code hook's five-second deadline. File-specific grants also perform a bounded one-second lookup under the rules guard.

Before this commit, the filesystem work occurred after `drop(rules)`.

**Recommendation:** Copy the eligible grant candidates under `rules R → grants R`, then release both guards before validating filesystem identity. The copied candidates preserve the ordering guarantee #631 requires.

### 2. A revoked, cached allow can prevent discovery of a subsequent deny

**Introduced by `31c5d673` (#629).** The underlying treatment of an already-loaded project is pre-existing.

- `crates/tervin-app/src/project_rules.rs:382–400`
- `crates/tervin-app/src/project_rules.rs:425–440`
- `crates/tervin-app/src/project_rules.rs:508–512`
- `crates/rules-engine/src/policy.rs:1160–1173`

**Input:**

1. Project P contains only an approved exact allow for `rm -rf build`.
2. Tervin A launches with another project open and caches P's approval.
3. Tervin B withdraws P's approval.
4. An agent in A requests `pwd` in P. Discovery installs the cached allow, although its approval has been withdrawn.
5. Replace P's policy with a deny for `git status`.
6. The agent requests `git status` in P.

A regards P as already loaded because the revoked allow occupies a project-rule slot. Consequently, `meet` skips the file, the new deny is never discovered, and `git status` receives the ordinary classifier allow.

The live vouch provides no protection here. The command does not match the cached allow, so no vouch runs.

At the base commit, step 4 reads the withdrawn approval from SQLite, produces an empty `next`, and leaves P eligible for discovery at step 6.

There is a stronger variant. Keep the original allow as rule 1, append a matching deny as rule 2, and approve those new bytes in B. A's stale rule passes `rules.contains(rule)` against the newly approved file, although its evaluation never saw rule 2.

**Recommendation:** Separate cached allow candidates from the state indicating that a project's restrictions have been installed. Bind allow authorization to the policy snapshot whose restrictions were evaluated, including its digest.

### 3. Live vouching can still delay a refusal past the hook deadline

**Pre-existing. Newly reachable through stale approval candidates under #629.**

- `crates/tervin-app/src/project_rules.rs:508–512`
- `crates/block-engine/src/store.rs:2088,2762–2763`
- `crates/rules-engine/src/policy.rs:1162–1167`
- `crates/tervin-app/src/state.rs:3594–3596,3709–3716`
- `crates/agent-runtime/src/claude/hooks.rs:58–75`

**Input:** An approved project contains an exact allow for `rm -rf /`. Another connection holds `BEGIN IMMEDIATE`, and the application's recorder is blocked inserting an audit row. An older Claude Code hook requests that command.

The command is Critical, so the project allow cannot decide it. Nevertheless, `decide` calls the synchronous vouch **before** checking the Critical rating. `kv_get` waits for the application's connection mutex. By the time the engine reaches the mandatory hold, the hook's budget can already have expired.

The same problem occurs with a withdrawn allow that would otherwise fall through to a mandatory prompt.

There is also a cross-request variant. On the one-worker runtime used by `denial_first.rs:65–68`, a blocked vouch prevents an unrelated explicit denial or an already-delivered human denial from being serviced.

The new contention tests exercise a matching deny, which returns before vouching. They do not cover these cases.

**Recommendation:** Check the Critical override before live approval lookup and make live vouching fail closed within a bounded time without blocking a Tokio worker.

### 4. A held submission can still cross hosts

**Pre-existing. Outside the immediate-allow branch changed by #630.**

- `crates/tervin-app/src/ctl.rs:1702–1709`
- `crates/tervin-app/src/ctl/ask.rs:332–339,471–480,499–507`
- `crates/block-engine/src/builder.rs:679–690`

**Input:** Submit `rm -rf build` in a local pane at `/work`. While the request awaits approval, that pane enters an SSH session whose shell reports the same `/work` directory on `build-server`. Approve the request.

`Delivery` retains the directory but discards the original host. Both checks in `deliver` accept the remote pane, and the command is sent there.

The immediate-allow path now correctly rejects this transition. The held path still accepts it, including a host change during its own final audit write.

**Recommendation:** Carry the original host in `Delivery` and compare it alongside the directory during both checks.

## P2 — Correctness and audit

### 5. An explicit empty project replacement is indistinguishable from an unrelated edit

**Introduced in the carry algorithm by `31c5d673` (#629). A stale discovery arriving after a reload was already possible.**

- `crates/rules-engine/src/policy.rs:931–943`
- `crates/tervin-app/src/project_rules.rs:287–315`

**Input:** P initially has no rules in the engine. A discovery reads an old file containing a deny for `git status` and pauses before installation. The file is removed. A reload of P snapshots the empty rule set. Discovery installs its old deny before the reload swaps its result.

The reload intends to set P's rules to empty. At line 292 it sees that the old and desired sets are both empty and returns successfully. Neither the original nor resulting vector names P, so `edit_rules` carries the concurrently installed deny into the replacement.

Settings can report the file absent while the engine continues enforcing its old rule.

The union of original and resulting roots **does** correctly protect removal when the original snapshot already contains P. It also correctly preserves newly discovered unrelated projects. The missing case is an explicit replacement with an empty set for an initially absent root.

**Recommendation:** Pass the project root being replaced explicitly to the edit operation. Use a project revision or generation to reject a stale discovery arriving after that replacement.

### 6. Concurrent discovery and reload can reverse the audit's account of the live rules

**Introduced by `31c5d673` (#629).**

- `crates/tervin-app/src/project_rules.rs:295–313,440–449`
- `crates/rules-engine/src/policy.rs:905–914,935–943`
- `crates/tervin-app/src/recorder.rs:139–157`

**Input:** An initially unloaded project has policy A. A reload reads A and blocks writing its `project_rules_loaded` row. Change the file to policy B. A request discovers B, queues its audit row and installs B. Release the database lock.

The reload can finish writing A's row and replace B with A. The recorder can subsequently write B's queued row.

The live engine contains A, while the newest `project_rules_loaded` row describes B. The edit wins exactly as intended by the new carry algorithm, but the audit order describes the opposite result.

Previously, discovery participated in `editing`, so this particular overlapping installation could not occur.

**Recommendation:** Give project installations an ordered revision shared by the engine and audit records, or serialize their audit publication through one ordered mechanism without making discovery wait for persistence.

## P3 — Regression-test reliability

### 7. The concurrency tests can pass without exercising the intended contention

**Introduced by #629 and #631.**

- `crates/rules-engine/src/policy.rs:2511–2528`
- `crates/tervin-app/tests/rules_edited_from_the_window.rs:1078–1087,1103–1111`

**Input:** Delay the spawned evaluation or database writer beyond the test's 200–300 ms sleep.

The grant test can evaluate only after the deny has already landed and still pass. The database tests can complete discovery before the competing writer or reload actually acquires the relevant lock.

The tests are useful demonstrations, but their passing does not establish that the intended interleaving occurred.

**Recommendation:** Synchronize on the relevant execution point with a barrier, channel or test-only observation of lock acquisition.

## Lock-order assessment

| Path | Acquisition order | Assessment |
|---|---|---|
| `decide` | `rules R → grants R` | Consistent snapshot. Filesystem work remains under `rules R`, finding 1. |
| `put_in_force_if` | `grants W → Holds::waiting` | Delivery sends through a oneshot. No production reverse acquisition found. |
| Holding a request | `Holds::waiting`, release, recorder enqueue, `pending W` | No nested acquisition of rules or grants. |
| `meet_rules` | `rules W → recorder.queue` | Nonblocking enqueue. The callback neither enters the engine nor waits for SQLite. |
| `edit_rules` | `editing → rules R`, release read guard, persistence, `rules W` | Persistence occurs outside the rules guard. |
| Approval cache | `project_approvals R/W`, released before installation | No database operation under the cache write guard. |
| Vouch | Clone `vouch R`, release, filesystem and SQLite | No engine-lock inversion. Synchronous database wait remains, finding 3. |

I found **no recursive rules read, grants-to-rules inversion, or `Holds::waiting` cycle** in the production callers. The writer-preference problem is a potentially unbounded delay, rather than a circular wait.

## Checks that passed

- **#630 immediate allow:** `ctl.rs:1622–1645` correctly rejects a missing pane, changed directory or changed host after recording. Rejection precedes both Block reservation and origin registration.
- **#630 audit:** The successful-write sequence is `requested → allowed → denied` for a moved pane, using the effective command throughout. This correctly records both the policy decision and subsequent delivery refusal. As elsewhere, failure of the final audit insert is silently discarded.
- **#631 ordering:** A grant published after a newly installed deny cannot be combined with the preceding rules snapshot.
- **#629 discovery:** `meet` itself no longer reads SQLite or acquires `editing`. A matching explicit deny returns before grant lookup and vouching.
- **Approval withdrawal:** A stale cached allow cannot directly authorize a command while its live database approval is absent. Finding 2 concerns the separate discovery and policy-version consequences of installing that candidate.
- **Edit carry:** Existing-root removal, nonempty same-root replacement, unrelated concurrent discovery and failed-edit preservation are handled correctly.

The immediate-allow correction is sound within its stated scope. I would withhold approval of the combined branch, particularly because of the newly introduced grant-validation delay and stale-approval discovery gap.

**NO-GO**