Reviewed `git diff 2e7d967e..9b27d95b` against the revised Part C plan and owner decisions. I excluded concurrent, uncommitted edits from the review.

**The command/control separation is sound. The remaining blockers concern project identity, policy consistency, and acting on permissions outside their intended scope.**

## P1 findings

### 1. The authorized project root can change its meaning before launch

**Introduced by this change.**

Open project A through a symlink `/projects/current`. Approve a control rule in A for a task ID belonging to B. Submit that launch and redirect the symlink to B after authorization but before preparation.

The engine canonicalizes the location when vouching for A's rule. The launcher receives the original path spelling, which `project_key` canonicalizes again. It can consequently find B's task, and the final stale-project check can also resolve to B.

The ordinary switch from A to B is handled correctly. This case survives because the saved path is not a stable project identity.

Capture the canonical root before authorization, carry it through preparation, and compare the prepared task and current project against that original identity.

`crates/tervin-app/src/commands.rs:11358–11366,11459–11460` · `ctl/acting.rs:415–448` · `project_rules.rs:475–480` · `work.rs:2916–2920,5751–5762,7205–7210`

### 2. A newly approved restriction can be ignored

**Pre-existing at `2e7d967e`. The new launch verb inherits it.**

Instance A loads an approved allow for `launch-task task_1`. Instance B appends a deny for the same request, preserving the original allow and its position, and approves the revised file.

Instance A evaluates its old rule set. Its vouch reads the new approved digest and finds the unchanged allow in `rules.contains(rule)`. The new deny never participates in that decision.

Bind the effective rule set to the digest it was loaded from and refuse or reevaluate when that digest changes.

`crates/rules-engine/src/policy.rs:1153–1158,1206–1211,1246–1248` · `crates/tervin-app/src/project_rules.rs:516–520`

### 3. One project's close permission can end another project's work

**Pre-existing, partially narrowed by this change.**

Put pane P in project A and pane Q in project B in the same tab. Q is running a command. Only A approves `close-tab`. Request the close through P.

Occupancy is checked across the tab, but authorization uses P's context alone. The resulting `ending: true` permits closing Q too. The window verifies membership but does not check each pane's policy.

Require permission for every affected pane or refuse mixed-project ending closes.

`crates/tervin-app/src/ctl/acting.rs:222,235–244,255–289` · `ui/src/App.tsx:869–881`

### 4. A single-key deny can be missed on first contact with a project

**Pre-existing ordering problem, retained by the new context wiring.**

A pane stands in an unopened project whose policy denies `send-key ctrl-z`. Its first external request is `send-key up ctrl-z`.

The per-key lookup runs before `submit_context` discovers that project's rules. The subsequent whole-sequence evaluation discovers the deny, but the exact single-key request does not match the sequence. Its Moderate rating permits sending both keys.

Conversely, an already loaded deny from an unrelated project can refuse the sequence because `rule_for` ignores placement.

Construct the context before checking individual keys and use a scoped restriction lookup.

`crates/tervin-app/src/ctl/acting.rs:358–379,477–490` · `state.rs:1948–1964` · `crates/rules-engine/src/policy.rs:1502–1513`

### 5. An immediate key permission can be carried to a changed prompt

**Pre-existing at `2e7d967e`.**

Allow `send-key enter` in project A. While the audit write waits on SQLite, the pane changes directory or host, or begins reading a password. The immediate allow path writes the key without checking again.

The submitted-command path and held-key delivery already perform these checks. The new host-aware initial decision does not close this interval.

`crates/tervin-app/src/ctl/acting.rs:477–498` · `ctl.rs:1975–1990` · `ctl/ask.rs:573–617`

## P2 findings

### 6. A potentially delivered launch is reported as never started

**Introduced socket reporting error over a pre-existing runtime error conversion.**

A Codex app-server receives the first `turn/start` but fails to acknowledge it. The adapter explicitly returns `RuntimeError::Dispatch` with `PossiblySent`. `launch_error` converts that to `"launch"`, which the new launcher treats as `NotStarted`.

The caller gets “Nothing was started” and the audit receives a denial despite possible delivery.

There is a more serious variant in containerized Codex exec. A failed client-record write followed by unconfirmed removal wraps `ContainerUnconfirmed` inside `Dispatch`. The outer-only match misses the uncertainty, potentially allowing cleanup of resources still in use.

Preserve delivery uncertainty and inspect the underlying runtime cause before choosing cleanup and reporting outcomes.

`crates/agent-runtime/src/codex/app_server.rs:789–797,1371–1384` · `codex/runtime.rs:878–897` · `crates/tervin-app/src/work.rs:6217–6224,6712–6737` · `ctl.rs:605–612` · `ctl/acting.rs:455–463`

The underlying container cleanup issue warrants **P1** independently.

### 7. The CLI can lose a successful launch outcome

**Introduced by this change.**

An approved task takes 15 seconds to fetch its configured Git remote. The CLI times out after ten seconds. The application continues launching and can successfully start the agent after the caller has received a failure.

The production launcher also waits indefinitely on `rx.recv()`. A hung fetch retains the socket blocking thread.

Give launches an explicit completion protocol or a bounded wait that reports uncertainty and provides a way to retrieve the outcome.

`crates/tervin-app/src/ctl.rs:598–614,2242–2248,2788–2820` · `work.rs:6315` · `crates/git-service/src/lib.rs:1347–1362`

### 8. A busy close can still briefly enter the pending set

**Pre-existing race, narrowed but not eliminated.**

Allow a busy `close-pane` during the initial preview, then withdraw that approval before `acted` evaluates it again.

The second evaluation uses `evaluate_waiting`. Its callback returns without installing a waiter because `on_approval` is `None`, but the engine still inserts the request. `acted` subsequently removes it. A concurrent pending-list read can observe it.

Use the non-holding decision through the entire busy-close path.

`crates/tervin-app/src/ctl/acting.rs:262–289,484–491,528–542` · `ctl/ask.rs:286–295` · `crates/rules-engine/src/policy.rs:1368–1378`

I found no persistent waiter introduced by this change. `launch-task` itself avoids this problem entirely. The existing attached-screen path retains a similar transient insertion at `ctl/screen.rs:122–155`.

### 9. An open Board can continue showing a launched task as unassigned

**Introduced by this change.**

Leave the Board displaying an unassigned task. Launch it successfully over the socket.

The application announces the Thread, but the Board retains its old task row with `thread_id: null`. It can continue offering Assign and reporting that no agent is on the task. The modal's successful submit explicitly rereads the Board. The socket path has no equivalent invalidation.

`crates/tervin-app/src/commands.rs:7140–7153` · `ui/src/App.tsx:712–731` · `ui/src/surfaces/board/useBoard.ts:531–554,859–866,911,1019–1031`

### 10. The documentation overstates command separation and launch parity

**Introduced by this change.**

- An approved command allow for `rm -rf build` still applies to `send-text --submit "rm -rf build"`. The new claim that command allows cover *no socket request* is too broad. It applies to requests rated as `Subject::Control`.
- A container task immediately after startup can be refused through the socket while opening the modal refreshes Docker and enables launch. The public documentation omits the distinction the re-plan expressly recognizes.
- An explicit launch deny returns its reason, without the promised explanation of which allow rule would suffice.

`docs/ARCHITECTURE.md:962–968` · `docs/AGENTS.md:1510–1513,1603–1606` · `docs/AGENT-GUIDE.md:111–115` · `crates/tervin-app/src/ctl.rs:1947–1954` · `ctl/acting.rs:435–441` · `ui/src/components/LaunchModal.tsx:199–209`

## P3 findings

- `rule_for` now has control-specific matching but a generic name and documentation, and still performs no placement or vouch. Its contract should make those limitations explicit.
- The thirty-one-verb overview in `docs/AGENTS.md:1326–1359` omits `launch-task` and the previously omitted `set-status`.

## What checks out

| Area | Assessment |
|---|---|
| T029 | The launch requires `Decision::Allow` with a named rule. Classifier allows, grants, and always-ask previews cannot launch. |
| Control matching | The flag is correctly derived in `evaluate_waiting` and `preview_subject`, and explicitly set in `rule_for`. Command evaluation and preview pass `false`. Existing command matching is preserved. |
| Launch composition | Both callers share preparation and submission logic. The external Run correctly uses `Actor::External` and `Gate::EnforcedAllow`. |
| Runtime ownership | The socket handler runs on a blocking thread. Launch and continuing event processing belong to the application runtime. |
| Disclosure | Launch errors return codes only. I found no direct Git-output disclosure through the launcher or `list-runs`. |
| Audit | Admitted launch requests receive origin-bearing requested rows and decision rows under normal storage conditions. A failed pre-action write prevents execution. Refusal writes remain best-effort. `NotStarted` deliberately produces a second pair, while `Unsure` retains the allow pair. |
| 051 Q7 | Scripted splitting remains unbuilt. |

## Verification

The added tests cover the principal matching cases, recording-launcher outcomes, and external Run attribution. They leave the production launcher, real approved-policy transitions, and the races above untested.

`git diff --check` passed. I could not run the focused Rust tests because the execution approval request failed in the read-only workspace. This is a static correctness review.

**Verdict: NO-GO**