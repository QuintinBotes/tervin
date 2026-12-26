# Review of #919 and #920

**NO-GO.** The ordinary Task worktree mapping is sound, and the new write check catches a completed directory change in an integrated zsh. There are still ways to execute a step in the wrong directory, one other caller that evaluates the wrong checkout, and a deterministically failing existing test.

I reviewed `05c79f79..3f43e970` read-only. I classified existing incorrect behaviour as **PRE-EXISTING** even where the new guard was intended to correct it.

Paths below are relative to `crates/tervin-app/src/` unless otherwise indicated.

## P1 — Incorrect execution or policy decisions

### 1. PowerShell can accept a step while a directory-changing command is running

**PRE-EXISTING — #920 remains incomplete**

`crates/block-engine/src/builder.rs:527–532`, `crates/shell-integration/assets/tervin.ps1:113–129`, `commands.rs:2138–2142`

PowerShell reports both command execution and completion retrospectively, from its next prompt. Throughout an executing command, the builder can still satisfy every condition in `standing()`.

- **Input:** A step is awaiting approval in `/a`. The person runs `Set-Location /b; Start-Sleep 10` in PowerShell, then approves the step from another window.
- **Actual:** The host still sees an unexecuted prompt in `/a`. It accepts the write, which can run in `/b` when PowerShell reads its next line.
- **Expected:** Refuse the write while the destination is uncertain, or require reliable evidence that the shell is ready.

This is a ten-second example of the problem. It does not depend on winning the tiny race acknowledged in the plan. A nested shell or SSH session launched from PowerShell has the same exposure before anything independently establishes that the pane has gone elsewhere.

### 2. A prompt does not establish that its directory was reported

**INTRODUCED — incorrect invariant in the new `standing()`**

`crates/block-engine/src/builder.rs:433–436,527–532,651–679`, `crates/shell-integration/assets/tervin.ps1:91–101`

`standing()` requires a fresh prompt cycle but never requires a corresponding directory observation. Its answer can therefore be the constructor's cwd or a previous prompt's cwd.

- **Input:** In PowerShell, run `Set-Location Env:` as the first step, followed by `Get-ChildItem`.
- **Actual:** The PowerShell hook deliberately skips OSC 7 for a non-filesystem provider, then emits a signed prompt start. The next step is evaluated using the previous filesystem directory.
- **Expected:** Refuse the next step because its filesystem location cannot be established.

A fresh builder receiving a signed `133;A` without a preceding directory report likewise returns its initial cwd. This matters particularly on daemon takeover, where that initial cwd comes from the window's saved state.

The builder needs explicit evidence that the directory belongs to the current prompt.

### 3. Bash can move after reporting its directory

**PRE-EXISTING — #920 remains incomplete**

`crates/shell-integration/assets/tervin.bash:296–305,328–336`, `crates/block-engine/src/builder.rs:527–532`

The Bash hook prepends Tervin's prompt processing to the user's `PROMPT_COMMAND`.

- **Input:** An interactive Bash shell has `PROMPT_COMMAND="cd /private/tmp"`. A sequence runs `cd /usr`, then `pwd`.
- **Actual:** The hook reports `/usr` and starts the prompt. The user's prompt command subsequently changes the directory. `pwd` runs in `/private/tmp` under the decision for `/usr`.
- **Expected:** Decide the next step for `/private/tmp`, or refuse if the final directory cannot be established.

I reproduced this ordering with the repository's Bash hook and macOS Bash 3.2. The emitted OSC 7 named `/usr`, and `pwd` printed `/private/tmp`. That experiment tested hook ordering without Tervin's signing or PTY host.

Fish and PowerShell also invoke user prompt code after reporting the directory. Waiting for prompt end alone would not correct a stale directory report.

### 4. An approval can lose its dispatch ID and become an unchecked write

**PRE-EXISTING — now also defeats #920**

`origin.rs:393–399`, `commands.rs:5171–5184,5310–5313,2135–2139`, `ui/src/lib/steprunner.ts:1067–1075`

The parked-request cleanup measures age from when the request was parked. There is a gap between the resolver removing a request from Rules and taking its parked dispatch.

- **Input:** Leave a step pending for over 60 seconds, move its pane from `/a` to `/b`, then approve it while another window parks a different request. Schedule the second park after `resolve_held` removes the first request and before `unpark`.
- **Actual:** Cleanup can discard the first request because it is old and no longer pending. The resolver returns `approved` with a null origin. The runner submits it with `origin = null`, and `write_to_pane` treats it as ordinary input without checking its place.
- **Expected:** An approved sequence step without its dispatch must stop with an explanation.

The normal other-window, banner and menu-bar paths do carry the origin correctly. The race is in the shared resolver. The renderer should also reject an allowed or approved step missing its dispatch.

### 5. A project below its repository can still lose its rules through an internal symlink

**PRE-EXISTING — #919 remains incomplete**

`gates.rs:490,576–579,678–699`, `project_rules.rs:430–437`, `crates/rules-engine/src/policy.rs:459–470`

- **Input:** The project is `/repo/app`, with an uncommitted policy denying `touch marker`. In its Task checkout, `app` is replaced by a symlink to another directory inside that checkout, `other`.
- **Actual:** `working_directory` accepts the link because its destination remains inside the worktree. It returns `/tree/other`. The new mapping consequently consults `/repo/other` and its ancestors, missing `/repo/app` and its deny. The check can create `/tree/other/marker`.
- **Expected:** Retain the originating project's restrictions or refuse a checkout whose project directory no longer corresponds to that project.

The existing containment test protects the worktree boundary. It does not preserve the Task's project identity.

### 6. Partner review evaluates the open project and executes in the Task checkout

**PRE-EXISTING — missed by the plan's caller inventory**

`partner.rs:872–878,904,1320–1330`, `work.rs:1769–1776,1989–2007`

- **Input:** A Task has an existing worktree containing its own `.tervin/policy.yaml` denying the `stack-partner` review command. The open project permits it. Request Partner Review.
- **Actual:** Both preview and permission evaluation use the open project. The wrapper starts with `sheet.checkout` as its working directory, which is the Task worktree.
- **Expected:** Evaluate the command against the checkout where the wrapper starts, including its applicable project mapping.

This directly contradicts `specs/rules-where-it-runs-919-920/plan.md:17–19`.

### 7. Control-socket submissions still accept an unknown or busy pane

**PRE-EXISTING**

`state.rs:2189–2205`, `ctl.rs:2379–2392,2445–2470`, `ctl/ask.rs:632–645,718–727`

- **Input:** In zsh, start `sleep 5; cd /b` from `/a`. During the sleep, submit an allowed `touch marker` through `tervin ctl send-text --submit`.
- **Actual:** The socket reads `/a` twice from the builder. Both readings agree, although the shell is busy. The queued command can run in `/b`.
- **Expected:** Refuse an unplaceable pane and check the destination under dispatch order.

The approved socket path rechecks under dispatch order but still uses the stale cwd and host. The immediate-allow path additionally performs its final comparison **before** acquiring that lock.

The plan's statement that ctl already has the same check is too strong.

### 8. Restored and unregistered worktrees can miss their originating project's rules

**PRE-EXISTING**

`state.rs:2074–2083`, `commands.rs:7511–7525,4458–4465`

- **Input:** Restart Tervin with a daemon-owned pane inside a retained Thread worktree. The original project has an uncommitted deny for `touch marker`. Let the shell draw a new signed prompt, then run that workflow step before Review has restored the worktree registry.
- **Actual:** `ground_at` searches only `state.worktrees`. Until restoration, it cannot map the checkout to the original project. The checkout has no copy of the deny.
- **Expected:** Recover the trusted recorded mapping before evaluating the line, or refuse while its placement is unresolved.

The same lookup misses a checkout still in `placing`, and a queue-owned checkout without a registered Thread. #919 fixes the check runner specifically. It does not fix a pane or socket command standing in such a checkout.

## P2 — Regressions and reliability

### 9. A legitimate sequence can stop at an unusually slow prompt

**INTRODUCED**

`commands.rs:2198–2215`, `crates/shell-integration/assets/tervin.zsh:142–150`, `crates/shell-integration/assets/tervin.fish:114–129`

- **Input:** Enable `TERVIN_REPORT_GIT=1` in zsh on a filesystem where the branch lookup takes three seconds. Run `cd sub`, then `pwd`, with the first Block recorded promptly.
- **Actual:** The shell reports completion and its cwd, then waits for Git before sending prompt start. The second step fails after two seconds. The earlier runner could queue it and complete.
- **Expected:** Allow a legitimate sequence to wait within its configured execution budget, or report a prompt timeout accurately.

Fish can also execute other post-command processing between its completion event and the wrapped prompt.

The refusal is conservative. The regression and the misleading remedy are real.

### 10. Refused trigger writes consume the loop guard

**INTRODUCED for the new place refusals**

`commands.rs:2089–2092,2122–2142`, `state.rs:2728–2777`

- **Input:** A trigger has nine successful dispatches within a minute. Its tenth step is approved after the pane has moved, so the new check refuses it. An otherwise legitimate match follows within that minute.
- **Actual:** The refused write was already counted. The next match becomes the eleventh and can switch the trigger off. The notification says ten actions were carried out.
- **Expected:** A step refused before dispatch should not consume an executed action or cause that claim.

### 11. The new place lookup can stall input in unrelated panes

**INTRODUCED contention path**

`commands.rs:656–660,2138–2140,2174–2182`, `origin.rs:517–536`, `crates/block-engine/src/builder.rs:1079,1191`

- **Input:** Pane A is spilling output to a slow filesystem under the global panes write lock. A step for pane B reaches `write_in_order`. The person types in pane C.
- **Actual:** B holds the global dispatch-order lock while waiting for the panes read lock. C's ordinary keystroke also needs the dispatch-order lock and waits behind B.
- **Expected:** A slow Block capture in one pane should not stall unrelated interactive input.

I found no direct inverse acquisition of `panes → order`. This is a contention problem, not a demonstrated deadlock.

### 12. The existing dispatch wiring test fails

**INTRODUCED**

`origin.rs:1911–1929`, `commands.rs:2114–2138`

- **Input:** Run `the_write_door_is_wired_to_promote_a_dispatch`.
- **Actual:** The test extracts only the body of `pty_write` and requires it to contain `write_in_order(pane.as_str(), origin`. That call now lives in `write_to_pane`.
- **Expected:** The test should verify the delegation and the helper's promotion, or exercise the production helper behaviour.

I reproduced the test's exact string extraction against HEAD. The assertion evaluates to `false`.

### 13. A failed repository lookup silently changes placement

**PRE-EXISTING — #919 retains the failure mode**

`gates.rs:576–579,678–684`

- **Input:** A Task belongs to `/repo/app` and its checkout remains available, but Git cannot resolve the originating repository when checks run, for example after the original checkout becomes unavailable.
- **Actual:** `working_directory` falls back to the worktree root. The separate repository lookup returns `None`, so the originating project's restrictions are omitted. A permitted-by-default check can execute at the wrong level.
- **Expected:** Refuse the check as unverified when its project-to-worktree placement cannot be established.

Resolve the placement once and use that same result for both execution and Rules.

## P3 — Reporting, tests and design

| Finding | Location | Actual and expected |
|---|---|---|
| **INTRODUCED** — Missing dispatch can stop an otherwise valid run | `origin.rs:192,442–448,581–589` | Hold an allowed step before submission while 32 other outstanding origins are recorded. Its origin can be evicted. The write now fails even in the original directory. Separate required dispatch state from bounded ledger attribution. |
| **PRE-EXISTING** — tmux control-mode refusal misidentifies the pane | `commands.rs:2175–2179,2289–2305`, `ui/src/components/TerminalPane.tsx:5004–5014` | A live control-mode pane can be considered observed by the UI but has no `PaneState` builder. The run says “No pane … in this window.” It should explain that this pane cannot report a trusted directory. |
| **INTRODUCED** — The readiness check and evaluation read different snapshots | `commands.rs:4394–4403,4446–4452` | Start a command between `await_step_place` returning and `line_place` reading the builder. Rules can still raise a question for an unknown place. Pass the validated snapshot into evaluation. |
| **PRE-EXISTING** — Previously loaded restrictions can remain stale | `project_rules.rs:394–424,458–469` | Load a policy containing one ask, then add a deny without a project reload. `meet` skips that root. The next check uses the previous restrictions. This is shared with Threads and deserves an explicit freshness contract. |
| **INTRODUCED** — The new zsh test can wait forever | `crates/tervin-app/tests/rules_edited_from_the_window.rs:1633–1636` | A disconnected event channel or repeated timeout keeps the `while !matches!` loop running. Fail on the first receive error or enforce an overall deadline. |

## Shell and approval coverage

| Path | Review result |
|---|---|
| zsh | Normal completion → cwd → prompt ordering works. Slow optional Git reporting can exceed the new timeout. |
| Bash | Normal ordering works until a later user `PROMPT_COMMAND` changes the directory. |
| Fish | Completion precedes the wrapped prompt's cwd. The wait is useful, but user prompt processing follows the report. |
| Nushell | Its supplied hooks append completion → cwd → prompt after existing pre-prompt hooks. I found no ordinary ordering defect in that sequence. |
| PowerShell | Retrospective execution markers and skipped non-filesystem directory reports invalidate the new readiness assumption. |
| SSH and nested shells | An integrated outer shell's open Block normally prevents dispatch. Direct unsigned sessions cannot establish a trusted prompt. The PowerShell exception remains. |
| Daemon takeover | Replayed output correctly stays out of the builder. A fresh signed prompt is required, but a fresh directory report is not. |
| Edited step | `steprunner.ts:1085–1105` validates and gates the edited command again. Correct. |
| Other window, banner, menu bar | `commands.rs:5060–5072`, `lib.rs:175–193,458–468` preserve the dispatch ID. Correct apart from the shared parked-request race. |

## Locks and waiting

The two-second polling wait runs inside `spawn_blocking` at `commands.rs:329–336,4385–4406`. Each read guard is released before sleeping. It holds neither the dispatch-order lock nor the panes lock during the sleep.

The PTY event path releases its panes write guard before calling `handle_block_events`, reserving origins and settling them. I found no new direct lock inversion there.

Two qualifications matter:

- The polling deadline does not bound time spent acquiring the panes lock. Its two seconds are therefore not a strict upper bound.
- Synchronous transport writes already occur under dispatch order. A stalled daemon socket or tmux stdin can delay other writers (`crates/terminal-core/src/daemon/client.rs:687–698`, `crates/session-manager/src/tmux_control.rs:520–527`). That is **PRE-EXISTING**. Finding 11 adds another source of contention.

## What the tests and documentation establish

The #919 tests provide useful evidence for a real subdirectory checkout, a deny, an ask answered negatively, an approved allow identified by its audit reason, and a Thread-less queue denial. The queue test does not exercise ask or approved allow.

The #920 test exercises real zsh and the host helpers. It does **not** exercise the Tauri command, renderer, actual approval wait, other-window delivery, or banner delivery. Its `cd` case uses unconditional `touch` allows and checks where the file appeared. A directory-specific deny in the destination would establish the policy claim more directly.

`docs/AGENTS.md:465–470` and `docs/ARCHITECTURE.md:3635–3641` overstate the busy-pane and location guarantees. They also omit the distinction between an unknown pane that becomes ready during the wait and one refused at write time. The plan's caller inventory and ctl comparison need correction.

**Verification performed:** full two-commit diff review, base-revision comparison, caller and lock tracing, all five hook implementations, the Bash ordering experiment, the existing wiring assertion reproduction, and `git diff --check`, which passed. I did not run Cargo or Vitest because this was a read-only review. Fish, Nushell and PowerShell behaviour was assessed from their implementations.

**NO-GO.**