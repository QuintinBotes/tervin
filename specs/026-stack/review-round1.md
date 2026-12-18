# Review of `36526816` — Spec 026

**NO-GO.** I found consent, process supervision, and ledger integrity failures that should block merging.

I reviewed `git show 36526816` against the specification, plan, review gate, architecture, and repository policy. I also checked the actual `stack-partner` 0.6.3 script and both JSON schemas in the sibling `claude-stack` checkout. Line numbers refer to the requested commit, which precedes the current working tree.

This was a read-only source review. I did not edit files, run the test suites, or contact a partner model.

## P1 — Security or data loss

### 1. Launch accepts a fabricated or replayed confirmation

`crates/tervin-app/src/partner.rs:538–546, 804–823, 1138–1150`  
`crates/tervin-app/src/work.rs:1542–1556`

**Input:** From a workspace webview, invoke `partner_launch` for an existing Task with a valid draft, a slug such as `terv-1-20260101-120000`, and the corresponding rendered command. Alternatively, replay a previously successful review's `shown` payload after it finishes.

**Expected:** A launch requires a fresh confirmation of a sheet issued for that Task and window.

**Actual:** The backend checks that the caller supplied a syntactically valid timestamp and a command consistent with the caller's own draft. It holds no evidence that it issued that sheet, that it was displayed, or that its confirmation has already been consumed. The process starts if the other checks pass.

The workspace guard is effective against non-workspace windows. It does not establish human consent inside a workspace.

### 2. A brief can silently resolve outside the repository

`crates/tervin-app/src/partner.rs:553–577, 619–621, 760–777`

**Input:** A repository contains `brief.md` as a symlink to a private file outside the repository. Enter `brief.md` on an otherwise valid implement sheet and confirm.

**Expected:** Refuse the escaping path or disclose its resolved external destination and obtain explicit consent for that file.

**Actual:** The sheet displays `brief.md`. The wrapper follows the symlink with `-f` and `cat`, then includes the external file's contents in the partner packet. Absolute paths and `../` are also accepted.

The real wrapper confirms this at `bin/stack-partner:307–308`. The implementation test even supplies a brief outside its temporary repository at `partner_run.rs:121–125`, so repository confinement is currently untested.

### 3. Review can send the wrong checkout's code

`ui/src/surfaces/review/useChanges.ts:269–272, 439`  
`ui/src/surfaces/review/ReviewSurface.tsx:89–91`  
`crates/tervin-app/src/work.rs:1470–1482`  
`crates/tervin-app/src/partner.rs:1160–1165`

**Input:** Task A has a worktree containing its feature commits. The main project checkout is on a different branch containing private, unrelated changes. Select Task A in Review, choose Partner review, and confirm with base `main`.

**Expected:** Review Task A's chosen change set against its intended base.

**Actual:** Tervin launches the wrapper in the project root. The wrapper computes `main...HEAD` there, sending the unrelated branch's changes. If the root is on `main`, the wrapper instead refuses an empty diff. The React caller also supplies no Task base.

The sheet does not identify which checkout or commit `HEAD` represents. A checkout change between preview and confirmation also escapes the command-string comparison.

### 4. Application shutdown loses the sealed Run and can leave the partner executing

`crates/tervin-app/src/partner.rs:1167–1191, 1347–1404`  
`crates/tervin-app/src/lib.rs:1642–1655`

**Input:** Start an implement run whose partner takes 60 seconds. Quit Tervin after it starts.

**Expected:** Stop or otherwise account for the process and seal exactly one interrupted Run, with recovery if shutdown prevents completion.

**Actual:** The supervisor is a detached thread. The shutdown handler stops several other process registries but never visits partner runs. The sole ledger append happens after supervision finishes. There is no durable pending record or startup reconciliation.

The application can therefore exit with zero sealed Runs for a process that has already received code and may continue modifying its worktree.

### 5. A failed ledger append permanently loses the audit record

`crates/tervin-app/src/partner.rs:1049–1052, 1083–1106`

**Input:** Hold a competing SQLite write transaction beyond the ledger's five-second busy timeout while a partner finishes, then release it.

**Expected:** Preserve the terminal result and retry or reconcile the same Run exactly once.

**Actual:** `append_run` fails, the error is appended to the in-memory sentence, and the entry becomes non-running. No retry follows. A subsequent launch replaces the entry. The Run ID is generated during ledger construction rather than retained for recovery.

This also affects the `command.spawn()` failure path, which uses the same `finish` implementation.

### 6. Disabled or ambiguous stack installations are executed automatically

`crates/tervin-app/src/stack.rs:247–255, 273–285`  
`crates/tervin-app/src/host_plugins.rs:143–147, 303–312`

**Input:** Claude's plugin list contains a disabled `stack@aaa` and an enabled `stack@my-stack`, each with an absolute installation path. Open Settings.

**Expected:** Execute only the intended, enabled installation, or refuse an ambiguous selection.

**Actual:** Installation lookup takes the first cell with an installation path, ignoring `enabled` and marketplace identity. Cells are sorted by marketplace. Settings can consequently execute the disabled installation's `stack-graph` and `stack-partner check` automatically, with Tervin's environment.

An absolute path establishes the executable's location. It does not establish which installation the person authorized.

## P2 — Incorrect user-visible behaviour

### 7. Stop signals additional process groups and can leave descendants running

`crates/tervin-app/src/partner.rs:901–957, 978–1008`

**Input:** On macOS, use a wrapper that starts a separate process-group leader for a helper alongside its partner. Alternatively, have a descendant ignore `SIGTERM` while the wrapper exits immediately on it.

**Expected:** Signal only the owned partner group and complete supervision before reporting Stop as finished.

**Actual:** `signal_child_groups` signals every enumerated direct child that leads its own group. It has no record establishing which of those groups belongs to the partner. Conversely, escalation to `SIGKILL` happens only while the wrapper remains alive. A surviving descendant is abandoned when the wrapper exits.

The main group's unreaped leader and shared lock protect against ordinary PID reuse. I did not establish the same ownership guarantee for the additional groups, or a reproducible unrelated PID-reuse incident.

### 8. A stale Stop button can terminate a newer run

`crates/tervin-app/src/work.rs:1559–1566`  
`crates/tervin-app/src/partner.rs:960–973`  
`ui/src/components/PartnerSheet.tsx:186`

**Input:** Two workspace windows display run A for the same Task. Run A finishes, one window starts run B, and the other presses Stop before receiving the update.

**Expected:** Reject the stale request for run A.

**Actual:** Stop identifies only the Task. It finds run B's current process group and signals it. This requires no operating-system PID reuse.

### 9. A concurrent ordinary Task launch can have its checkout overwritten

`crates/tervin-app/src/partner.rs:813–815, 1073–1082, 1127–1133`  
`crates/tervin-work/src/store.rs:2395–2404`

**Input:** Start a slow partner implementation for a branchless Task. Before it finishes, launch the ordinary Task agent from another window. Let that launch establish its Thread and checkout, then let the partner finish.

**Expected:** Preserve one authoritative checkout and refuse conflicting ownership.

**Actual:** The partner reservation is private to partner launches. Completion unconditionally updates `branch` and `worktree` by Task ID. The Task can retain the ordinary agent's `thread_id` while pointing at the partner's checkout.

Later review and cleanup operations can act on the wrong checkout.

### 10. Review cannot read the newly recorded partner worktree

`crates/tervin-app/src/partner.rs:1075–1082`  
`crates/tervin-app/src/commands.rs:2396–2406, 2466–2472`  
`ui/src/surfaces/review/useChanges.ts:178–187`

**Input:** Finish an implementation using the default state directory outside the project. Move the Task into Review and select its verdict.

**Expected:** Show the partner branch's changes against its base, as US6 requires.

**Actual:** The partner completion writes the board columns but does not register a Thread worktree. `git_diff` admits only the project and registered Thread worktrees. It rejects the partner checkout as outside the project. The existing Review reads also request working-tree and unstaged diffs, which would omit an already committed partner change.

### 11. The child's environment is modified

`crates/tervin-app/src/stack.rs:301–310`  
`SECURITY.md:167`

**Input:** Start Tervin with `PATH=/usr/bin:/bin` and a login shell that additionally supplies `/opt/homebrew/bin` containing Codex.

**Expected:** Pass Tervin's existing environment unchanged, as T015 and SECURITY.md state.

**Actual:** `child_env` removes `PATH`, merges the inherited and login search paths, removes relative entries and duplicates, and constructs a replacement. A partner executable absent from the original environment can become available.

I found no corresponding addition or widening of `STACK_*` or `CLAUDE_CONFIG_DIR`. The existing environment tests use a fixture environment and bypass production `child_env`.

### 12. Answer discovery can attribute another run's files or falsely claim nothing was sent

`crates/tervin-app/src/partner.rs:483–516, 1361–1377, 1384–1392`

**Input:** Run the same review twice without editing or reopening the sheet. Let the first succeed and the second fail before printing a run ID. Alternatively, set `STACK_PARTNER_STATE` to a relative directory and let the wrapper fail after starting the partner.

**Expected:** Associate files only with the current process and distinguish unavailable evidence from confirmed absence.

**Actual:** The unchanged sheet reuses its slug. Without a run ID, the directory fallback can select the previous run's sole matching directory and display its answer. Relative state paths are also resolved from Tervin's working directory, whereas the wrapper resolves them from the project. Failure to locate the directory becomes `events_opened = false`, which can produce “Nothing was sent.”

### 13. Malformed answer files and unbounded stderr can defeat supervision

`crates/tervin-app/src/partner.rs:308–351, 1307–1323, 1371–1374`

**Input:** A completed run directory contains `events.jsonl` and a `last.json` FIFO with no writer. Another example is a missing `last.json` with an exceptionally large, newline-free `stderr.log`.

**Expected:** Reject non-regular answer files, bound diagnostic reads, and seal the process outcome independently of answer parsing.

**Actual:** `File::open` can block before the metadata check. Both stderr readers allocate complete lines before truncation or retention limits apply. A blocked answer reader prevents `finish` and the ledger append. A sufficiently large diagnostic can exhaust memory.

The ordinary 1 MiB JSON file check and the schema field limits are otherwise implemented correctly.

### 14. The ledger intent is not the exact confirmed command

`crates/tervin-app/src/partner.rs:1045–1054`  
`crates/tervin-app/tests/partner_run.rs:468–482`

**Input:** Confirm any successful review and compare `run.intent` with `sheet.line`.

**Expected:** The Run's intent equals the command verbatim, with explanatory text presented separately.

**Actual:** The stored intent includes two additional paragraphs describing gating and requested sandbox flags. The test deliberately checks `starts_with`, allowing this discrepancy. This conflicts with the verbatim intent contract in `crates/block-engine/src/run.rs:281–287`.

### 15. The scope field discards separators during normal typing

`ui/src/components/PartnerSheet.tsx:168, 197–200`

**Input:** Type `src/*`, press Space, then type `tests/*`.

**Expected:** Two separate `--scope` arguments.

**Actual:** Each keystroke splits the value, removes empty entries, and rejoins it. The trailing space disappears before the second glob can be typed, producing `src/*tests/*`. Pasting both patterns together happens to work. The brief field similarly trims spaces during typing.

### 16. Doctor failures can leave no visible result

`crates/tervin-app/src/stack.rs:149–168`  
`ui/src/surfaces/settings/stack.tsx:93–112`

**Input:** Run a doctor that exits 1 without stdout, exceeds the output bound, or times out.

**Expected:** Show the observed exit or the reason no exit was available.

**Actual:** The exit indicator is rendered inside the last output line. An empty output list renders no indicator. Timeout and overflow also discard the output and become indistinguishable.

## P3 — Minor

- **Argument validation:** `partner.rs:553–597, 619–642`. A timeout of `0` or `10000000` reaches Confirm even though the actual wrapper rejects it. A brief named `-` can be interpreted by the wrapper's `cat` as stdin. Scope and base values also accept option-shaped strings and parent-directory components without checking their intended semantics. I found no direct shell argument breakout through Rust's argument construction, and the wrapper consumes each option's value as a distinct argument. The slug's key-and-timestamp validation prevents arbitrary path separators.
- **Stale Board:** `ui/src/surfaces/board/useBoard.ts:542–546, 582–587`. Close the sheet while implementation is running. Completion emits `partner://changed`, but the Board does not subscribe to that event. The completed branch and observations can remain absent until another refresh.
- **Incorrect diagnostic disclosure:** `ui/src/lib/strings.ts:149` says Tervin read only `last.json`. With that file missing, `partner.rs:308–321` also reads `stderr.log`.

## Checks that passed

| Property | Result |
|---|---|
| Six IPC commands registered with frontend callers | Pass |
| No identified trigger, `.tervin/` step, `tervin ctl` verb, or agent route to `partner_launch` | Pass |
| Non-workspace `partner_launch` refused | Pass |
| Human confirmation of the exact issued sheet enforced by backend | Fail |
| Exactly one sealed Run across all endings | Fail |
| OUTBOUND entry and SECURITY.md explicitly name the Claude-config partner ledger | Pass |
| `STACK_*` and `CLAUDE_CONFIG_DIR` passed through without additions | Pass |
| Entire child environment unchanged | Fail |
| Stop restricted to the intended process group | Fail |
| Ordinary answer schema validation, unknown-field rejection, enum and length bounds | Pass |

The OUTBOUND entry at `nothing_leaves_this_machine.rs:408–419` and SECURITY.md line 167 both include `<config>/stack/partner-ledger.jsonl`. Their assertion that the sheet discloses everything sent is stronger than the implementation supports. Review mode displays the diff but omits the partner's ability to read the checkout, and the sheet does not bind that diff to a particular checkout or commit.

**Verdict: NO-GO**