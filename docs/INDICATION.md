# Every asynchronous transition, and what says it happened

`docs/HANDOFF.md` names one bug class as the recurring one, and records that it was
fixed six separate times without ever being addressed:

> **The app does something and does not say so.** A plan proposed with no indication. A
> button that appears dead because the agent already moved on. A message queued silently
> while the agent is busy. A divider that looked unresizable because the target was 5px.
> Each was fixed individually; the pattern was not.

This is the list the seventh fix would have been found in. It exists because a table
that lists only the defects cannot be re-run: six months from now the question is not
"what was wrong" but "is this still true", and only a table that also records what was
already correct can answer it.

It lives beside [`DESIGN.md`](./DESIGN.md) rather than inside it. `DESIGN.md` is a page
of rules that has to stay readable in one sitting; this is a hundred rows of inventory,
and putting it there would bury the token and geometry rules that file exists for.

**Verdicts.** Every row ends in one of three words.

| Verdict | Means |
|---|---|
| **present** | The transition was already indicated. Nothing changed; the row is here so a later sweep can check it is still true. |
| **fixed here** | It was not indicated. The fix and a test that asserts the indication both landed with this document. |
| **recorded** | It is not indicated, deliberately, and the reason is written both in this table and at the call site. |

Nothing in this document is a plan. A row that needs work is either fixed or refused,
because "we should indicate this one day" is how the six became six.

## 1. The sweep, and how to run it again

Scoped by mechanism rather than by intuition, so the same five commands find the same
set next time. Everything below covers `ui/src`, excluding `*.test.*`.

```sh
# 1 — asynchronous actions on the store (§2)
grep -n '^  [a-zA-Z]*: async (' ui/src/lib/store.ts

# 2 — swallowed failures (§3)
grep -rn '\.catch(() => {})' ui/src --include='*.ts' --include='*.tsx' | grep -v '\.test\.'
grep -rn '} catch {' ui/src --include='*.ts' --include='*.tsx' | grep -v '\.test\.'

# 3 — disabled controls (§5)
grep -rn 'disabled={' ui/src/components --include='*.tsx' | grep -v '\.test\.'

# 4 — timers, debounces and polls (§7)
grep -rn 'setInterval(\|setTimeout(\|requestAnimationFrame(' ui/src \
  --include='*.ts' --include='*.tsx' | grep -v '\.test\.'

# 5 — fields that cross the IPC boundary and nothing reads (§6)
#     Every field name declared in an exported interface in api.ts, checked against
#     the rest of ui/src with comments stripped. See §6 for what the scan cannot see.
```

Counts at the time of writing, after this sweep's changes: 24 asynchronous store
actions, 30 `.catch(() => {})` and 28 binding-free `catch {}`, 35 `disabled={…}`
expressions, 21 timers and 9 `requestAnimationFrame` calls, 371 declared fields
across the exported interfaces in `api.ts`.

A sixth mechanism has no grep and is the one that found the largest gap in §6: read the
`serde` structs in `crates/tervin-app/src/commands.rs` against the interfaces in
`ui/src/lib/api.ts` and ask, of each field, which component draws it. `HANDOFF.md`
records that all 63 Tauri commands are called *"but check new fields, not just
commands"* — the six-in-one-day bugs were fields plumbed and never set, or set and never
read.

## 2. Asynchronous actions on the store

All 24. Each has a window where a control is live and the answer has not come back, and
each has two ends: what is shown while it runs, and what is shown when it fails.

Two facts hold for the whole table and are not repeated per row. `pushNotice` keeps one
copy of a repeated sentence, so a backend failing on every event does not turn the rail
into a log. And every one of these is fast enough that no in-flight indicator is drawn:
they are a SQLite read or a registry lookup behind one IPC hop, and a spinner that
flashes for one frame is noise, not information. Where that is *not* true, the row says
so.

| Action | While it runs | On failure | Verdict |
|---|---|---|---|
| `saveSession` | nothing — it is a debounced background write, never user-initiated | swallowed, with the reason at the call site: a failed save costs the next restore, not this session | present |
| `restoreSession` | the panes appear as they are built | returns `false`; the workspace opens empty, which is what a fresh start looks like | present |
| `loadAppearance` | nothing — startup | a refused theme is named on the rail; an unreadable system appearance is stored as `"unreadable"` and Settings says so rather than offering a switch that cannot move | present |
| `refreshEnvironment` | nothing | notice | present |
| `refreshWorkspaceDir` | nothing | notice | present |
| `answerWorkspaceDir` | nothing | notice, then a re-read so what is on screen becomes what is on disk | present |
| `refreshGit` | nothing | `gitStatus: null`, silently — not every project is a repository, and that is not an error | present |
| `refreshBlocks` | nothing | notice | present |
| `refreshTasks` | nothing | a notice naming what is lost: background work that cannot be listed is indistinguishable on screen from a session that has done none | present |
| `refreshAgents` | nothing | notice, and the profiles stay where they are — one failed probe used to take them down and tell the user they had no agents | present |
| `refreshAgentProfiles` | nothing | notice; returns `false` so `refreshAgents` stops | present |
| `refreshAgentsUnclassified` | nothing | notice, and the previous count is kept: an empty list here reads as "nothing was dropped", which a failed read is no evidence for | present |
| `refreshTerminalProfiles` | nothing | notice | present |
| `saveTerminalProfiles` | nothing | the host's own sentence, shown as written | present |
| `launchTerminalProfile` | the pane appears | notice, and no pane | present |
| `refreshLayouts` | nothing | notice; a row that parsed to nothing is named rather than skipped | present |
| `saveLayout` | nothing | notice; a workspace with nothing restartable is refused with the reason | present |
| `forgetLayout` | nothing | notice, and the row stays | present |
| `refreshApprovals` | nothing | a notice naming what is lost: this is the read that says an agent is stopped waiting on a person | present |
| `resolveApproval` | the sheet and the inspector card both say "Recording your decision…" — see §5 | notice; the request stays pending, so the gate is still up and the sheet is still asking | fixed here |
| `openStoredThread` | nothing, and the surface switches only after the events arrive | both callers `.catch` into a notice | recorded — the read is capped at 5000 events from SQLite and has never been measured from a cold cache. If it is ever slow, the button reads as dead, which is this document's own subject. Named here rather than pre-emptively decorated. |
| `refreshThreadInfo` | the poll is invisible by design — see §7 | swallowed, with the reason: the Thread may have ended between render and fetch. A `null` answer is different and is acted on: the composer stops asserting a turn on a dead session, and a held prompt is dropped with a notice naming its text | present |
| `refreshConnections` | nothing | notice | present |
| `openConnection` | the pane appears | notice, and no pane | present |

## 3. Swallowed failures

A `.catch(() => {})` is the purest form of the pattern: the app did something, it did
not work, and nothing anywhere says so. 30 of them, plus 28 `catch` blocks with no
binding. Every one was read. The great majority are correct and carry their reason at
the call site — `store.ts`'s settings writes are the model: the value on screen already
changed and the only thing a failed write costs is the memory of it after a restart.

The ones that were **not** correct:

| Site | What was lost | Verdict |
|---|---|---|
| `App.tsx` — `agent.stop` | A refused interrupt. ⌘. is a chord: pressed, released and believed. The turn went on running and nothing corrected it — an interrupt that never reached the runtime produces no event either. | fixed here — a notice saying the turn was not interrupted *and* is therefore still running |
| `ThreadPanel.tsx` — the Interrupt button | The same failure through the second of the two call sites. | fixed here — the same sentence |
| `SettingsPanel.tsx` — `rulesList` | The policy list rendered empty under a heading reading "Tervin owns approvals", which is a claim about a gate. | fixed here — the panel says it could not read them, and that this says nothing about which rules are in force |
| `SettingsPanel.tsx` — `auditRecent` | The audit log drew its empty state, "Nothing recorded yet" — a statement of fact about an append-only record that a failed read is no evidence for. | fixed here — a distinct sentence, and the empty state is suppressed |
| `PromptHistory.tsx` — `historyRetention` | The whole retention row: the control, the current period, and the sentence saying Blocks are not covered by it. A control that vanishes is a silent disabled control minus the clue that it exists. | fixed here — the row is replaced by a sentence saying the setting could not be read and is still in force |

`store.ts`'s `setListColumnWidth` is a near miss worth naming rather than a defect: it
was the one settings write in the file with no account of its own, and this sweep wrote
the reason at the call site. It is **recorded**, not fixed — no behaviour changed, so
nothing here has a test, and saying otherwise would be the small lie this whole document
is against.

Swallowed on purpose, and the reason is now at each call site as well as here:

| Site | Why silence is right |
|---|---|
| `HistorySurface.tsx` — `blockTagsAll`, `blockHostsAll` | The effect re-runs on every change in the Block count, so a sentence would be re-raised by the next command to finish. What is unreadable is a *narrowing* filter's vocabulary: losing it leaves every Block visible rather than hiding any, and the list itself is read by `refreshBlocks`, which does say so. |
| `CommandPalette.tsx` — `gitBranches`, `gitLog`, `connectionProfiles` | Outside a repository both git reads answer with an empty list; that is the ordinary case and not an error. The surface that owns each list is where a genuine failure is named, and a notice per palette opening would be the same sentence on a keystroke. |
| `ConnectionsPanel.tsx` — `sshKeyStatus` | A machine with no SSH agent is ordinary. The sibling read of saved profiles is *not* swallowed, for the opposite reason, and says so. |
| `TerminalPane.tsx` — three `clipboard.writeText` calls | A refused clipboard permission is a fact about the browser, not about what was selected or yanked. The copy is recorded in the paste history either way. |
| `TerminalPane.tsx` — `ptyClose` on unmount | The pane is already gone; there is nothing left to tell and nobody left to tell it to. |
| `api.ts` — `uiLog` | This is what runs when something has already gone wrong. It must not be able to make things worse. |
| `store.ts` — every `settingsSet` | The value is already in force in the store; a failed write costs the memory of it after a restart and never blocks the UI on a database. |
| `renderer.ts`, `main.tsx`, `panes.ts`, `session.ts` — parse and storage fallbacks | Each returns a default rather than failing the launch. Without storage there is no crash recovery, only the default; refusing to start would be worse. |

## 4. Asynchronous actions in components

Every component-local `async` that a click starts. The pattern here is a `busy` flag,
and the question each row answers is what the flag *shows* while it is set.

| Surface | Action | Indication | Verdict |
|---|---|---|---|
| `ThreadPanel` | send a prompt | the button reads "Working…", or "Hold" when the runtime refuses a second turn and Tervin is holding it | present |
| `ThreadPanel` | end a Thread | "Ending…", then a notice naming what became of the worktree | present |
| `ThreadPanel` | prepare a handoff | "Preparing…", then a notice saying nothing has been shared yet | present |
| `ThreadPanel` | change permission mode | the select is disabled; §5 covers what it says | fixed here |
| `ThreadPanel` | interrupt | §3 | fixed here |
| `PlanSurface` | approve, or send a revision | "Sending…" on both buttons, and a `title` on each saying what it does | present |
| `ApprovalSheet` | resolve | §5 | fixed here |
| `ContextInspector` | resolve | §5 | fixed here |
| `ConnectionsPanel` | open a connection | the rows go dim; the outcome is a new pane or a notice | recorded — one IPC read, and both of its outcomes are visible. A "connecting…" line for a call that resolves before the next frame would be a flash. |
| `ConnectionsPanel` | check reachability | the button reads "checking…" | present |
| `SettingsPanel` | install or remove shell integration | "Installing…" / "Removing…" | fixed here — and the Remove button was worse than silent: it was `disabled` by a flag its own handler never set, so the guard against a second click at a half-written rc file did not exist |
| `SettingsPanel` | add a local model endpoint | "Checking…" | present |
| `SettingsPanel` | add an ACP agent | "Adding…" | present |
| `SettingsPanel` | change help-parsing | the switch is put back if the write failed, rather than left describing a permission that was never granted | present |
| `Notebook` | run a cell | the button becomes Cancel | present |
| `Workflows` | run a sequence | the footer states which of three conditions is unmet | present |
| `ReviewPanel` | refresh | the button reads "…" | present |
| `RemoteIntegration` | answer an offer | the button carries one of three titles naming which precondition is unmet | present |

## 5. Disabled controls

`DESIGN.md` lists **silent disabled controls** as an instant reject, so every one of the
35 `disabled={…}` expressions needs an adjacent sentence, a label that changes, or a
`title`. All 35 are below, grouped where one component disables several controls on one
condition — the approval sheet's six buttons are one row here because they are one
decision. The model is the `thread-turn-limit` row in `ThreadPanel.tsx`: an amber line
carrying the runtime's own reason verbatim, an entry saying who is holding the prompt,
and a cancel beside it.

**A `title` is the weakest of the three, and on a `disabled` element it may be no
indication at all.** A browser does not dispatch pointer events to a disabled control,
and the tooltip is not expected to open — so the one reader who needs the sentence is
the one reader a `title` cannot reach. Where the geometry allowed it, this sweep put the
sentence in the row instead: the pane menu's Copy item carries its reason as text.

This is stated as a caveat rather than as a finding, because it was not verified in the
shipped WebKit webview — that needs a real window, and the rows below marked *title
only* are the ones it would matter for. They are `Notebook`'s four buttons and
`RemoteIntegration`'s Install. Neither was changed here: both carry a well-written
sentence that may or may not be reachable, which is a smaller problem than the one this
sweep was chasing, and rewriting five controls on an unverified premise is how a sweep
turns into a redesign. `docs/MANUAL-TEST.md` §10c is one hover that settles it, and says
what to do with either answer.

| Control | Why it is dim | Says so by | Verdict |
|---|---|---|---|
| `ApprovalSheet` — all six decision buttons | a decision is on its way to the rules engine | an adjacent "Recording your decision…" | fixed here |
| `ContextInspector` — Deny, Approve once | the same decision, the same window | the same sentence | fixed here |
| `TerminalPane` — context menu Copy | nothing is selected in the pane | "nothing selected", drawn in the row itself | fixed here |
| `ThreadPanel` — mode picker | busy, or there is no running process to set a mode on | "no running process to set it on" beside the control, and a `title` naming which of the two and where the next Thread's mode is set instead | fixed here |
| `ThreadPanel` — Send | busy, no text, or a turn is in flight on a runtime that would refuse a second one | the amber turn-limit line quoting the runtime, and the button reads "Hold" when it will hold rather than send | present |
| `ThreadPanel` — End Thread confirm, Hand off | busy | "Ending…", "Preparing…" | present |
| `PlanSurface` — Approve, Send revised plan | busy, or the agent is not waiting on a decision, or nothing has been edited | "Sending…", plus a `title` per button naming the unmet condition | present |
| `Notebook` — New notebook, Export, Save, Run | an empty name, an unsaved file, no changes, or a pane that cannot report | a `title` per button — *title only* | present, with the caveat above |
| `Workflows` — Run | another sequence is running, or the pane cannot report a step's result | the footer sentence, which is on screen and not a tooltip | present |
| `RemoteIntegration` — Install | no text, no shell chosen, or this shell has no line | a `title` per state, and a comment at the site saying that is deliberate — *title only* | present, with the caveat above |
| `ReviewPanel` — Refresh | a load is in flight | the label becomes "…" | present |
| `SettingsPanel` — Install / Remove | that shell's install is running | the label | fixed here |
| `SettingsPanel` — Add (local model), Add (ACP) | busy, or a required field is empty | the label while busy; the empty field itself while not | present — the unmet precondition is the empty input the button sits beside, which is on screen and cannot be missed |
| `SavedCommands` — Save | name or template is empty | as above | present |
| `ConnectionsPanel` — every row, `Row.disabled` | a connection is opening | §4 | recorded |
| `ConnectionsPanel` — check | that host is being probed | the label becomes "checking…" | present |

## 6. Fields that cross the boundary and nothing reads

The other half of the audit, and where the largest single gap was.

**`ThreadInfo.diagnostics` was drawn nowhere.** Every adapter fills it — `claude`'s and
`codex`'s stderr, a protocol line past the size limit and discarded, the notes from
installing Tervin's gate into a Claude session, Codex's running count of output it did
not recognise. `thread_info` returns it, `api.ts` declares it, `refreshThreadInfo`
stores it, and no component had ever read it. So a runtime failing loudly on stderr
produced a Thread that looked idle: Tervin was holding the runtime's own account of what
had gone wrong and drawing nothing. **Fixed here** — the strip above the composer names
errors and warnings, one row each, and counts the `info` chatter rather than drawing it,
because Codex forwards its whole tracing log at that severity.

The rest, all recorded rather than fixed:

| Field | Where it should be drawn | Verdict |
|---|---|---|
| `SessionMetadata.mcp_servers` | the Bridge panel, which spec 21.8 builds | recorded — `Capabilities.mcp` is on the capability strip today, so what is *claimed* is honest; what is missing is the per-server detail |
| `SessionMetadata.slash_commands` | composer autocomplete | recorded — nothing offers slash completion yet, so the field is ahead of a feature rather than behind a drawing |
| `SessionMetadata.instruction_sources` | the project-instructions surface | recorded — `ProjectInstructions.tsx` reads the files itself; this is the runtime's own answer about which it loaded, and the two can differ. Worth reconciling in spec 24's documentation truth pass. |
| `SessionMetadata.runtime_version` | beside the model line | recorded |
| `PermissionState.denials` | the permission strip | recorded — the strip states who decides, which is the honesty claim; the list of refused actions is detail behind it |
| `Capabilities.subagents`, `image_input`, `model_selection`, `remote_execution`, `multi_turn` | the capability strip draws seven of the fifteen levels | recorded — the strip is bounded on purpose, and the eight it leaves out are read elsewhere or are not claims a reader acts on: `concurrent_turns` decides whether the composer holds a prompt, `hooks` is the hook strip beside it, `interrupt` is the Interrupt button's existence. Nothing here is claimed falsely; it is claimed in fewer places than it is modelled. |
| `ContextBundle.files_touched`, `refusals`, `omissions`, `last_message` | the handoff preview | recorded — the handoff prompt is composed in Rust and shown verbatim in the composer, which is the honest rendering; these are the structured form of the same content |
| `BlockFilter.cwd_prefix`, `command_contains` | the Blocks filter row | recorded — request fields with no control, not answers with no drawing |

Two limits of the scan, stated because a scan whose blind spots are unwritten is worse
than no scan. It matches by field *name* across the whole tree, so a field read only
through a destructure or a computed key looks read when it is not; and a name shared by
two interfaces is read if either is. Every row above was confirmed by hand.

## 7. Timers, debounces and polls

21 timers and 9 `requestAnimationFrame` calls. The question for each is whether the
delay is perceptible and, if it is, whether the interface accounts for it.

| Site | What it is | Verdict |
|---|---|---|
| `ThreadPanel` — 1500 ms `thread_info` poll | live session facts the runtime does not push. Kept alive while a turn is in flight *or* a prompt is held, and asked once immediately on re-run | present — the poll is invisible on purpose; what it feeds is `turn_active`, and that is drawn |
| `App` — 1200 ms session-save debounce | a background write, flushed again on `pagehide` | present |
| `PathComplete` — 60 ms, `ThreadPanel`'s cwd picker — 60 ms, `CommandPalette` — 60 ms | IPC volume, not filesystem cost. Each renders its own empty state and its own failure line | present |
| `CommandHistory` — 90 ms, `DirectoryJump` — 90 ms | as above; both reset the selection on a new result set, so a highlighted row never silently becomes a different one | present |
| `HistorySurface` — 140 ms, `PromptHistory` — 140 ms, `UniversalSearch` — 140 ms | query debounce. `UniversalSearch` sets `searching` before the timer and draws it | present |
| `Triggers` — pattern check debounce | the field shows the engine's answer, and distinguishes "the pattern did not compile" from "Tervin could not put it to the engine" | present |
| `AgentDeck`, `BlocksPanel` — elapsed-time tickers | a running task or Block has no progress to report, so what ticks is how long it has been going. Deliberately not a bar or a spinner: neither producer can be asked how far through it is, and both would claim otherwise | present |
| `TerminalPane` — bell pulse | restarted rather than stacked | present |
| `TerminalPane` — stored-command prompt wait | on expiry the command is *reported* rather than typed, naming the pane and the command, because a shell that has not reported a prompt is one Tervin cannot tell a `$` from a `Password:` in | present |
| `TerminalPane` — scroll-distance frame | coalesces a per-frame value out of React | present |
| `steprunner`, `triggers` — step timeout, pane-liveness check, notice window | each resolves to a named outcome — `timeout`, `pane_lost`, `cancelled` — which reaches the rail | present |
| `main.tsx` — 8 s render watchdog | if nothing mounted, it says so and names the one cause that usually explains it | present |
| `ThreadPanel`, `CompletionMenu`, `TerminalPane` — `requestAnimationFrame` | focus, caret and scroll placement after a commit | present — none of these is a state transition |

## 8. What this sweep decided not to indicate

Three cases where drawing something would be worse than drawing nothing. They are here
so the next sweep does not "fix" them.

- **`CompletionMenu`'s Tervin Rules strip renders nothing while the classifier answers.**
  The classifier is a split and a table of rules over one line of text with no process
  behind it, so it answers in well under a frame; a placeholder would flash rather than
  inform. The completion query beside it *is* slow — a real shell is asked — and that one
  says "Asking your shell…".
- **A runtime with nothing unclassified draws no row in Settings.** "0 unclassified"
  would claim Tervin models everything that runtime can send. It knows only that it
  classified everything that runtime *has* sent.
- **No progress bar, anywhere.** Not for a background task, not for a Block, not for an
  agent turn. Nothing Tervin runs can be asked how far through it is, and a bar is a
  claim that it can. Elapsed time is what is true, and it is what is drawn.

## Further reading

- [`DESIGN.md`](./DESIGN.md) — the instant rejects this list enforces one of
- [`HANDOFF.md`](./HANDOFF.md) — the bug class, and the six times it was fixed one at a time
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — why the store is the only place a transition can be observed from
- `ui/src/components/indication.dom.test.tsx` — the evidence for every "fixed here" above
