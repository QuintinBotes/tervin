# Design and correctness review

**I would block this change.** I found five P1 issues, including two paths that lose information, a way to launch against a different project from the one authorized, and a way for prompt text to reach the audit log.

I reviewed `2c252ca2` (`HEAD~1`) and `47831b4d` (`HEAD`), both plans, the existing holder implementation, and the relevant callers and tests. This was a static, read-only review. I changed nothing and ran no agents or tests. The sequences below are derived from the code.

File references without a crate prefix are relative to `crates/tervin-app/src/`.

## P1 — Release blockers

### 1. Stopping a detached agent destroys its unread output

**Introduced by HEAD through an existing defect in unowned Stop.**

- `holds.rs:528–541, 1418–1431`
- `crates/agent-runtime/src/hold.rs:644–659`
- `crates/agent-runtime/src/holder.rs:347–377, 619–626, 811–815`

Start an agent, let it produce its final answer and finish its turn while Tervin is closed, then run `tervin agent stop <id>` before opening Tervin.

The holder has the answer in memory. `stop_unowned` sends `Hello` and `Stop` without taking ownership or reading the buffered output. The holder exits and `stop_closed` removes its record. The answer can no longer reach Tervin's history.

This also applies to an agent that has already ended but whose holder is preserving its ending. `agent list` specifically tells the person to open Tervin to read that output.

The existing window's unowned Stop has the same defect at `holds.rs:1405`. The new command makes it an ordinary workflow.

**Required fix:** Preserve the unread output and ending for subsequent ingestion, or drain and persist them before releasing the holder. Disabling Resume on an explicit Stop is a separate, intentional behavior.

### 2. A launch error can put the prompt in the audit log

**Introduced by HEAD.**

- `agent_cli.rs:190–198, 231–240`
- `ctl.rs:2993–3004`
- `commands.rs:9385–9412`
- `crates/agent-runtime/src/codex/app_server.rs:1587–1592, 2347–2359`

Give the command the prompt `private-X`. Have the app server return a JSON-RPC error to `turn/start` whose message is `Invalid input: private-X`, then shut down normally.

The adapter preserves the server's message. `send_first` turns it into a launch error. The CLI passes the full message through `refuse`, which stores it as audit detail.

The initial authorization pair is clean. The subsequent denial pair contains the prompt. This breaks `SECURITY.md:2046–2049` and the plan's explicit guarantee.

The existing `ctl launch-task` implementation avoids this by recording a stable failure code at `ctl/acting.rs:541–543`.

**Required fix:** Separate the diagnostic shown to the person from the bounded, non-sensitive reason written to the audit log.

### 3. Authorization and worktree creation can refer to different repositories

**Introduced by HEAD.**

- `agent_cli.rs:146–159, 176–200`
- `project_rules.rs:627–645`
- `commands.rs:7774, 7817, 9080–9096, 9213–9228`

Concrete sequence:

1. `/p` has an approved `start-agent codex` rule. `/p/sub` is an ordinary directory in that repository.
2. Run `tervin agent start --profile codex --in /p/sub "Fix the tests"`.
3. After the authorization check, pause the command. Another process checks out a separate Git repository at `/p/sub`.
4. Continue the command.

The rule was vouched for against `/p`. `place_thread` discovers the repository again and cuts a worktree from `/p/sub`. There is no comparison with the repository originally authorized. The later check in `launch_thread` concerns trigger matches, and this request has none.

The nested repository can consequently receive a launch for which it has no approved rule.

**Required fix:** Bind authorization to the actual repository and placement. Revalidate the project identity and applicable rules after placement, before starting the runtime.

### 4. A command can delete a policy approval just saved by the opening app

**Introduced as a cold-start race by HEAD. The underlying read/delete race predates it.**

- `state.rs:2064`
- `project_rules.rs:244–268, 377–414`
- `crates/block-engine/src/store.rs:3991–4000`
- `lib.rs:1191, 1220`

`for_one_launch` unconditionally calls `project_rules::reload`. That operation can write to SQLite.

Suppose policy revision A was approved and the file now contains B. The CLI reads B and the old approval A, then pauses before dropping A. Tervin opens and the person approves B in Settings. The CLI continues and deletes the approval **by key alone**.

The newly saved approval is lost. The audit also attributes its removal to a policy change. The mutex around reload and approval is process-local.

Even a command specifying a nonexistent profile reaches this operation before profile validation.

**Required fix:** Give cold launch a read-only policy-loading path, or make approval removal conditional on the exact previously observed value in the same transaction.

### 5. A new Codex Thread accepts an explicitly wider sandbox

**Pre-existing in the Codex adapter, exposed by HEAD.**

- `crates/agent-runtime/src/codex/app_server.rs:821–829, 924–930, 983–1015, 2670–2671`
- `commands.rs:9266–9278`

Select a profile with `read-only`. An app server responds successfully to `thread/start`, supplies a valid Thread id, and reports `sandbox.type = "workspaceWrite"` or `"dangerFullAccess"`.

The existing check for a wider sandbox applies only when `fork` is true. This is a new Thread, so Tervin accepts it, records the requested mode and sends the prompt. The returned working directory is also not checked against the requested worktree.

This is a protocol-level counterexample to the access-mode guarantee in `docs/AGENTS.md:274`. I have no evidence that a particular released Codex build returns this response.

**Required fix:** Reject an explicitly incompatible sandbox or working directory before sending the prompt, including on ordinary new Threads.

## P2 — User-visible correctness

| # | Finding and concrete sequence | Origin and location |
|---|---|---|
| 6 | **The open lock can fail open.** Leave a valid `holds/program` from an earlier opening. Make the next marker write fail temporarily, for example through a full disk. The app logs the failure and continues without its shared lock. Once space is available, the CLI can acquire exclusive access and launch after the app's initial scan. | **New.** `holds.rs:416–434, 454–485`, `lib.rs:1220–1222` |
| 7 | **An opening window can miss a successful launch.** Suspend the CLI after it acquires the exclusive lock but before it writes the holder record. Open Tervin, wait three minutes, then resume the CLI. `take_back` has already scanned and does not retry when the lock becomes available. The agent remains detached until another opening. | **New.** `holds.rs:441, 676, 1069–1075`, `ui/src/App.tsx:732` |
| 8 | **A question can be answered during startup.** Have the app server issue a supported `mcpServer/elicitation/request` form before acknowledging `turn/start`. The CLI's `ThreadForms` has no window callback, so it immediately returns `Declined`. A form still pending at detach can prevent handover altogether. | **New exposure of existing adapter behavior.** `state.rs:2025–2028, 4951–4954`, `crates/agent-runtime/src/codex/app_server.rs:1775–1785, 1898–1928, 2785–2790` |
| 9 | **A prompt already acted upon can be reported as never started.** Let Codex consume `turn/start`, modify its worktree and withhold the acknowledgement. If shutdown succeeds after timeout, the CLI records a second requested/denied pair and says the agent was not started. The worktree retirement result is ignored and the person receives no Thread id or retained path. Retrying can repeat the work. | **New reporting and audit defect over existing launch behavior.** `agent_cli.rs:231–241`, `commands.rs:9303–9318, 9385–9412` |
| 10 | **A persistence failure produces an impossible recovery instruction.** Reject the Thread insert after the first prompt succeeds. Registration returns an error saying the agent is tracked in this window. `quit` can subsequently confirm termination, but the CLI ignores that outcome on this error path and still says the agent may be running. There is no window. | **New.** `commands.rs:9923, 10214–10215`, `agent_cli.rs:229–241`, `holds.rs:872–884, 923–929` |
| 11 | **An unconfirmed process need not appear in `agent list`.** Let the holder start Codex, fail the initial `take`, and fail to confirm `stop_unowned`. This occurs before `begin` creates the record that list and stop require. The command can direct the person to an empty list. A holder readiness timeout with an unsuccessful wait has a similar gap. No first prompt has been sent in this sequence. | **Pre-existing lifecycle gap, newly misleading CLI guidance.** `crates/agent-runtime/src/codex/app_server.rs:838–853`, `crates/agent-runtime/src/hold.rs:572–585`, `holds.rs:635–680`, `agent_cli.rs:233–235` |
| 12 | **An approved subdirectory project can be refused.** Open `/repo/packages/app` as a project and approve its own launch rule. Close Tervin and use `--in /repo/packages/app`. The CLI reloads approved allows only for `/repo`. The subsequent directory walk deliberately imports only asks and denies. | **New.** `agent_cli.rs:148–159`, `state.rs:2064`, `project_rules.rs:459–466, 568–575`, `commands.rs:15589–15604, 15727` |
| 13 | **The shell can select the Codex account/configuration.** Start from a shell with `CODEX_HOME` pointing at a different configured account, using a profile that specifies no `CODEX_HOME`. The profile scrub covers Claude variables only. The holder and Codex inherit the shell's remaining environment. | **Pre-existing, newly significant for CLI launches.** `crates/agent-runtime/src/profile.rs:51–69, 301–342`, `runtime.rs:506–514`, `hold.rs:534–546`, `holder.rs:75–76`. See also `docs/AGENTS.md:567–570`. |
| 14 | **Unsupported runtimes can receive the wrong remedy.** Select a Claude profile requiring an unset environment variable. `resolve_launch` reports the missing credential and suggests supplying it before `can_go_on` gets to explain that the runtime cannot be kept and must be started in the app. Supplying the credential cannot make this command work. | **New.** `agent_cli.rs:172–174, 258–267`, `commands.rs:8884–8905` |
| 15 | **A failed take-back can disappear from the opening window.** Open Tervin before the CLI inserts the Thread. Its recent-Threads query completes. Let the launch finish, then make the project's policy unreadable before take-back. The backend returns a kept-agent explanation, but `noteKept` discards it because the Thread was absent from the earlier query. | **New race through existing UI behavior.** `ui/src/App.tsx:732`, `ui/src/lib/store.ts:6794–6819`, `holds.rs:1271–1280` |

Two handover details deserve particular attention when fixing these:

- **P2, new:** `holds.rs:489–501` treats an absent or unreadable record as evidence of termination. If a failed handover cannot write its outcome and the record cannot subsequently be read, the person is told the agent ended without that being established.
- **P2, new exposure of an existing ambiguity:** `holds.rs:948–955, 515–522` accepts an unacknowledged detach followed by an unowned, unended holder as success. An owner connection lost before handover sets exactly those observable fields while the holder is stopping the agent (`holder.rs:863–870`). During shutdown grace the CLI can print success for an agent already being ended.

The holder needs to distinguish an accepted handover from a lost owner and an ending in progress.

## P3 — Remaining discrepancies

- **New — Failed refusal audits are silent.** `agent_cli.rs:190–194` discards the result of `audit("denied", ...)`. Rejecting the second insert leaves a requested row without its decision, and the person receives only the ordinary refusal. `ctl.rs:2980–3005` writes the two rows separately. The command still refuses, so this is not an authorization bypass.
- **New — The classifier gives the wrong reason for Stop.** `crates/rules-engine/src/classify.rs:3489–3498, 4219–4228` classifies `tervin agent stop <id>` as High with the explanation that it may start another agent. The conservative rating follows the plan. The explanation describes the wrong operation.
- **New — List overstates what it knows.** `agent_cli.rs:342–358` treats an unknown holder status as a missing holder, and treats a live holder belonging to another installation as evidence that the agent is running. An ended agent can still have a live holder. It also describes the launching CLI's ownership as an open Tervin window.
- **New — The workspace schema check has a race.** `crates/block-engine/src/store.rs:216–225` checks for a newer version and then separately reads the version to reject an older one. A migration between those reads can pass both checks. The opening app reaches its database initialization before acquiring the shared lock. The board implementation uses a single returned version at `crates/tervin-work/src/store.rs:1079–1087`. I found no same-version schema corruption or migration performed by the CLI itself.

## Documentation that needs correction

These are consequences of the findings above, plus several narrower wording issues.

| Location | Priority and origin | What the implementation supports |
|---|---|---|
| `SECURITY.md:2046–2049` | P1, new | The initial audit excludes the prompt. A later denial can include it. Project identity is also not bound through placement. |
| `docs/AGENTS.md:232–236, 270–274`, `CHANGELOG.md:17–20`, `cli.rs:1268–1269`, `agent_cli.rs:135–140` | P2, new cold-start claims | Questions arriving after successful detachment wait. During startup some are answered or declined. Take-back on the next opening is not guaranteed. |
| `docs/AGENTS.md:255`, `cli.rs:1313` | P1, new omission | Stop leaves the worktree but can discard unread history. |
| `docs/ARCHITECTURE.md:1929–1933` | P2, new | The app can run concurrently with launch. Only take-back waits, subject to a timeout. State initialization can also delete a persisted approval. |
| `docs/AGENTS.md:275` | P3, new | The program check compares resolved paths. Replacing a build at the same path is deliberately accepted, as `SECURITY.md:2041–2045` explains. |
| `SECURITY.md:2054–2055` | P3, pre-existing | After the unattended limit, the holder can retain the ending and its inherited environment until somebody takes it back. The holder's lifetime is not bounded by the agent's 24 hours. |
| `cli.rs:1268–1269, 1295–1298, 1671–1694` | P3, new | The waiting explanation lives in the word-level sentence. The verb usage renderer omits that sentence, so the detailed agent help lacks it. |

## What held up under review

- **HEAD~1:** I found no behavioral regression in the window abstraction. The real window retains notification delivery and the window-dependent paths. The cold launch has no Task requiring completion checks.
- **Authorization:** For a stable project and policy, I found no route through `may` using an ordinary default allow, an unanswered request, or an unapproved project allow. The matched-rule requirement and project vouch are meaningful.
- **Pre-launch audit:** Both successful inserts are required before launch. The store also detects an insert that SQLite silently ignores.
- **Ownership:** The holder serializes `Take`, checks the ownership generation, and refuses Stop from a non-owner while another owner exists. I found no sequence that establishes two simultaneous protocol owners.
- **Initialization:** The recorder, arbiter, saved endpoints and profile configuration are present. The CLI avoids the ordinary migration, pruning, settlement and indexing paths. There is no new SQLite schema.
- **Prompt:** The ordinary cold-start request supplies the typed prompt with an empty attachment list. I found no automatic prompt augmentation in that path. Environment inheritance and audit disclosure are separate concerns.

The existing tests cover useful happy paths and authorization failures. The most important missing cases are output preservation on Stop, an early form, an error echoing the prompt, an unacknowledged first turn, concurrent policy approval, and take-back after the lock timeout.

**NO-GO**