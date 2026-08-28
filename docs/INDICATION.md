# Every asynchronous transition, and what says it happened

`docs/HANDOFF.md` named one bug class as the recurring one, and recorded that it was
fixed six separate times without ever being addressed. **That document is no longer in
the tree** — it was cut in `71111ef`, *Cut the documentation to what describes the
product*, and `git show 71111ef^:docs/HANDOFF.md` is where it still is. The passage is
quoted here rather than linked because the argument this whole file rests on is in it:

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

**Verdicts.** Every row ends in one of four words.

| Verdict | Means |
|---|---|
| **present** | The transition was already indicated. Nothing changed; the row is here so a later sweep can check it is still true. |
| **fixed here** | It was not indicated. The fix and a test that asserts the indication both landed with this document. |
| **fixed later** | It was **recorded** when this document was written, and a later slice closed it. The row says which slice and what the test asserts, so the history is readable rather than overwritten — a row that silently changed verdict would make the next sweep unable to tell a gap that was closed from one that was never real. |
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
#     This prints the denominator: every distinct field name declared in an exported
#     interface in api.ts, comments stripped. The readership half is the same set
#     matched by name against the rest of ui/src, also comments-stripped, excluding
#     api.ts itself; §6 carries what it returned and what it cannot see.
node -e '
  const s = require("fs").readFileSync("ui/src/lib/api.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  let open = 0; const names = new Set();
  for (const raw of s.split("\n")) {
    const l = raw.replace(/\/\/.*$/, "");
    if (!open) { if (/^export interface \w+\s*\{/.test(l)) open = 1; continue; }
    open += (l.match(/\{/g) || []).length - (l.match(/\}/g) || []).length;
    if (open <= 0) { open = 0; continue; }
    const m = l.match(/^\s*(\w+)\??\s*:/);
    if (m) names.add(m[1]);
  }
  console.log(names.size);
'
```

**Counts, as of 20.1's re-run.** 27 asynchronous store actions · 38 `.catch(() => {})`
hits, of which 3 are this document's own back-references written into comments, so 35
live sites · 29 binding-free `catch {}` · 65 `disabled={…}` expressions, of which 1 is
again a back-reference written into a comment, so 63 controls · 21 timers and
9 `requestAnimationFrame` calls · 391 distinct field names across the exported
interfaces in `api.ts`.

Two of those are kept current rather than left as a snapshot, because §2 and §5 each
claim to list *all* of what they count and a table that has quietly stopped being
complete is worse than one that says so: the store-action count and the
`disabled={…}` count move with the tree. The rest move when a sweep re-runs.

**Grep 5 was a sentence and is now a command.** The original sweep counted "371 declared
fields" with a scan that was never written down, so its number cannot be reproduced and
is not the same measurement as the one above — it is dropped rather than carried forward
with a false air of continuity. What replaced it counts *distinct names*, because that is
what the readership check below matches on, and it can be run.

A sixth mechanism has no grep and is the one that found the largest gap in §6: read the
`serde` structs in `crates/tervin-app/src/commands.rs` against the interfaces in
`ui/src/lib/api.ts` and ask, of each field, which component draws it. `HANDOFF.md`
recorded that all 63 Tauri commands are called *"but check new fields, not just
commands"* — the six-in-one-day bugs were fields plumbed and never set, or set and never
read. **63 was the count then and `generate_handler!` registers 151 now**, which changes
nothing about the mechanism and a good deal about the size of it: `ipc.registered.test.ts`
still holds every one of them to having a caller, and still says nothing about a field.

### What the re-run found

Specs 17, 18 and 19 landed between the first sweep and this one — a supervisor daemon, the
macOS integration, and the first-run flow. §2, §5 and §6's onboarding rows were written
with spec 19 itself; the daemon and the macOS work had never been swept. Running all six
mechanisms again:

- **Every count moved the way the new code explains, and nothing moved unexplained.** The
  five new `.catch(() => {})` sites are two settings writes for the onboarding row, one for
  the disclosure level, the Dock badge, and Guided's per-Block explanation. The one new
  binding-free `catch {}` is `openOnboardingIfUnseen`'s read. Timers and
  `requestAnimationFrame` did not move at all: 21 and 9, the same sites in the same files.
- **Three new transitions, all already indicated.** The Touch ID switch, which is also the
  thirty-seventh `disabled={…}`; the pane's Reattach button; and the macOS section's own
  read. Rows in §4 and §5 rather than fixes.
- **The name scan found 43 unread fields, exactly as many as it did before** — one arrived
  (`MacosStatus.on_macos`) and one was closed (`SshHostFound.source_file`, drawn by spec
  19). One of the 43 turned out to be a real drawing gap and is fixed here, so the scan
  now returns 42. Mechanism 6 found four more that the name scan calls read and that
  nothing reads: §6.
- **The two instances spec 20.1 seeds the table with are both already closed**, and it is
  written down here so a third sweep does not go looking. The status-rail inspector toggle
  reads `inspectorVisible` and carries its refusal as a `title` before the click rather
  than a label change after it (`App.tsx`, `RailInspectorToggle`); "apply the pending
  migration" survives only as a fixture string in three test files and is not a palette row.

## 2. Asynchronous actions on the store

All 27, plus three setters whose write is asynchronous while the action is not. Each has
a window where a control is live and the answer has not come back, and each has two
ends: what is shown while it runs, and what is shown when it fails.

The extra three are `setDisclosure`, `dismissOnboarding` and `completeOnboarding`, and
they are here rather than in §3 because the transition each starts is this table's
shape: a control is pressed, a settings row is written, and something on screen has to
be right whichever way that write goes. Grep 1 in §1 will not find any of them — they
are `setDisclosure: (level) => …`, not `async (` — which is why they are named here
rather than left for a later sweep to find missing.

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
| `loadAppearance` | nothing — startup | a refused theme is named on the rail; a stored disclosure level that is not one of the three is named there too, with the value quoted back and the level actually in force said out loud; an unreadable system appearance is stored as `"unreadable"` and Settings says so rather than offering a switch that cannot move | present |
| `setDisclosure` | nothing — the level is in force in the store before the write is attempted, and the picker and the status rail both redraw from it | swallowed, with the reason at the call site: the level on screen is the level in force, and a refused write costs the memory of it after a restart rather than the choice itself | present |
| `openOnboardingIfUnseen` | nothing — startup, and the whole point of the read is to decide whether to draw anything at all | swallowed, and this is the one place in `store.ts` where a *read* failure is deliberately silent: a read that threw is an unknown rather than a fresh profile, so the flow does not open, and what that costs is a screen the user was never going to be shown. A sentence on the rail about a settings row nobody can act on, at the moment the workspace is first drawn, is noise | present |
| `runOnboardingSurvey` | the dialog says so once, at the top, and says why it is slow: "Looking at this machine. Tervin asks each agent it knows about whether it is installed, which runs a program per agent." This is the exception to the no-indicator rule above — it is not one SQLite read but a subprocess per adapter — and the three rows built from it read *reading this machine* rather than claiming the machine has nothing on it. Said once rather than per row: one fact repeated three times reads as three findings | the host's own sentence **inside the dialog**, not on the notice rail, with "this is not the same as a machine with nothing on it" beside it and a "Look again" button under it. The rail is drawn underneath the flow's overlay, so a notice raised while it is up is one nobody can read | present |
| `applyOnboardingChoices` | the control that starts it says so both before and during: "Apply and continue" becomes "Applying…" and is disabled while its own writes are in flight, and the label is the explanation for it. It is one of the two controls in first run that write — the shell row's Install is the other — and the row says that out loud in `NOTHING_CHANGED_YET` rather than leaving it to be inferred from a button | two different failures, kept apart because they are different facts about somebody's machine. A **row** that failed is drawn in the summary beside the ones that did not, with the host's own sentence — a summary listing only successes reads as complete and is worse than none. A **call** that was refused outright means nothing was applied at all: the row stays a list of offers with its button, and says so above it, because the host writes first and this side writes second | fixed here |
| `dismissOnboarding`, `completeOnboarding` | nothing — the overlay is gone before the write is attempted, and the terminal behind it already has the keyboard back | swallowed, with the reason at the call site: a refused write costs one more opening of the flow on the next launch, which is a repeated question rather than a lost setting. Blocking the dismissal on a database would make Escape the one key that does not work | present |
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
not work, and nothing anywhere says so. 35 of them, plus 29 `catch` blocks with no
binding. Every one was read — 30 and 28 by the first sweep, and the six that arrived
with specs 17-19 by the re-run. The great majority are correct and carry their reason at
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
| `App.tsx` — `dockBadgeSet` | Added by spec 18 and read by the re-run. The call fails when the host cannot reach the window, which is a window on its way out: there is no interface left to raise a notice on, and the Dock tile goes with the process a moment later. |
| `BlocksPanel.tsx` — the Guided explanation | Added by spec 19 and read by the re-run. §8 carries the whole reason: an explanation that could not be fetched has to be drawn exactly as an explanation that does not exist, which is most rows. A notice per unexplained Block would put one sentence on the rail per command in the history. |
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
| `SettingsPanel` | reload the aliases from the shell | the label becomes "Reading your shell…" and the button is dim; a refusal is a notice | added here. It had no `.catch` at all, which is why neither grep in §1 found it: grep 2 matches `.catch(() => {})` and grep 3 matches `} catch {`, and a promise with no catch matches neither. A refused `aliases_reload` became an unhandled rejection, the counts line beside the button did not move, and the press read as dead. A missing catch is a blind spot in this document's own instrument, not only in the code |
| `SettingsPanel` | read a destination's uninstall text | the expanded row says "Reading the uninstall text…", and on a refusal says the text could not be produced, so there is nothing to show and nothing to copy — the host's own reason quoted | fixed here. The failure went to the notice rail, which is drawn *behind* this dialog, and the value it never set is the one the row reads: the row went on saying it was reading for as long as it was open. `RemoteIntegration.tsx` already says this sentence for the same backend call |
| `TasksSurface` | read `.tervin/` sequences, read the trigger set | the group header says "Reading .tervin/…" / "Reading your triggers…", and "Could not be read" once the read has failed | fixed here. Both headers knew only "answer or no answer", so a rejection left them stating a read in progress — in the triggers' case directly above "Your triggers could not be read: …". Two statements about one fact, the false one where a reader looks first |
| `SettingsPanel` | add a local model endpoint | "Checking…" | present |
| `SettingsPanel` | add an ACP agent | "Adding…" | present |
| `SettingsPanel` | change help-parsing | the switch is put back if the write failed, rather than left describing a permission that was never granted | present |
| `SettingsPanel` | require a fingerprint | the same shape as help-parsing, and for a stronger reason: the host reads the stored value on every decision, so a switch left on after a refused write would be claiming a gate that is not there | present — added by spec 18, read by the re-run |
| `TerminalPane` | take a session back | "asking for this session again; anything the supervisor still holds is replayed below", written into the pane's own scrollback *before* the request goes out — so the replay arrives under a line saying it is one rather than as a second copy of output already on screen. All three answers land there too: reattached and still running, the supervisor watched it finish, or the supervisor's own refusal verbatim | present — added by spec 17, read by the re-run |
| `Notebook` | run a cell | the button becomes Cancel | present |
| `Workflows` | run a sequence | the footer states which of three conditions is unmet | present |
| `ReviewPanel` | refresh | the button reads "…" | present |
| `RemoteIntegration` | answer an offer | the button carries one of three titles naming which precondition is unmet | present |
| `App.tsx` — `RailInspectorToggle` | show or hide the context inspector | a sentence beside the control, from the press, naming which of the two refusals is in force — and taken back when it stops being | fixed by spec 37.3 |
| `ContextInspector` — the Block card | read a selected Block's full output | the box is never empty and never silent: it draws the preview the row already carried and says it is the preview while the read is out, says it is the whole stored output once the read lands, and on a refusal keeps the preview standing and says the full output could not be read, with the host's reason. A card that swapped the preview in without a word would be claiming to show an output nobody read — and the line count under it, which is what an annotation anchors to, would be a number over the wrong text | added here, with History's side panel |

**The inspector toggle is the case for putting a reason at the control rather than only
in a notice.** It is enabled on purpose: `⌘B`'s own affordance, and the store is what
explains, so disabling it would explain nothing to the person who wanted to know why.
The reason was reachable two ways and neither was the moment it was wanted — a `title`
needs a hover from a reader who has already decided to press, and `toggleInspector`'s
notice is a dismissable row on the rail that a busy session may have scrolled past or
that the reader may already have cleared. What that adds up to from outside is the
report: *"show inspector bottom right does nothing"*. Both routes are kept; a third was
added that arrives with the press and goes when the condition does. It is not drawn
before the press, because a sentence under an ordinary-looking button on every surface
without an inspector is furniture — §2's rule about saying nothing when there is nothing
to say, one control along.

## 5. Disabled controls

`DESIGN.md` lists **silent disabled controls** as an instant reject, so every one of the
65 `disabled={…}` expressions needs an adjacent sentence, a label that changes, or a
`title`. All 65 are below — 64 controls and, as in §1's `.catch` count, one comment
written at a site *about this grep*, which is listed because a reader who found it and
no entry would not know whether it had been missed. Grouped where one component disables
several controls on one condition — the approval sheet's six buttons are one row here
because they are one decision. The model is the `thread-turn-limit` row in
`ThreadPanel.tsx`: an amber line carrying the runtime's own reason verbatim, an entry
saying who is holding the prompt, and a cancel beside it.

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
turns into a redesign. One hover settles it, and nobody has done that hover.

| Control | Why it is dim | Says so by | Verdict |
|---|---|---|---|
| `ApprovalInbox` — Detail | the sheet answers `pendingApprovals[0]` and this row is not it, so the press would close nothing and open nothing | a `title` per state, and the two say different things rather than one saying nothing: the live arm names what the sheet adds, the dim arm says the sheet is answering an earlier request and that answering it makes this row the sheet's. Dim rather than hidden — a control that disappears on the rows where it does not apply teaches the reader that the route does not exist | added by the redesign, with the queue |
| `ApprovalSheet` — all six decision buttons | a decision is on its way to the rules engine | an adjacent "Recording your decision…" | fixed here |
| `ContextInspector` — Deny, Approve once | the same decision, the same window | the same sentence | fixed here |
| `TerminalPane` — context menu Copy | nothing is selected in the pane | "nothing selected", drawn in the row itself | fixed here |
| `DebugSurface` — the diagnostic's path | the parser named a file Tervin has not seen on disk, so there is nowhere to send the reader | `no route`, a word in the row's own route column, plus a `title` saying what was not found. The control is `disabled` rather than replaced by a `<span>` for the reason written at the site: a path drawn with nothing beside it reads as a dock that does not route to files at all. Two of the 58 expressions are here — this control, and a comment at the site explaining why it is written `disabled={true}` and not as the bare attribute, which this table's own grep cannot see | added by the redesign, with the diagnostics dock |
| `ThreadPanel` — mode picker | busy, or there is no running process to set a mode on | "no running process to set it on" beside the control, and a `title` naming which of the two and where the next Thread's mode is set instead | fixed here |
| `ThreadPanel` — the profile picker's second option under one id | `agents.toml` holds two profiles saved under the same id, and every lookup that resolves one takes the first, so this option names a profile that cannot be selected or started | the option's own label gains "— a second profile under this id", plus a `title` naming the id and the file to change it in. Listed rather than dropped from the picker: the row is the only thing on screen saying the file has a duplicate in it, and a list that quietly showed one of the two would be Tervin hiding a config problem it can see. The same decision, in the same words, is drawn in the top bar's profile menu in `App.tsx`, which this table's `components/` grep does not reach | added by the Agents restructure, which is where React reported the duplicate key |
| `ThreadPanel` — Send | busy, no text, or a turn is in flight on a runtime that would refuse a second one | the amber turn-limit line quoting the runtime, and the button reads "Hold" when it will hold rather than send | present |
| `ThreadPanel` — End Thread confirm, Hand off | busy | "Ending…", "Preparing…" | present |
| `PlanSurface` — Approve, Send revised plan | busy, or the agent is not waiting on a decision, or nothing has been edited | "Sending…", plus a `title` per button naming the unmet condition | present |
| `PlanSurface` — Save to the file | nothing has been changed yet, or a save is in flight | a `title` naming which of the two, and the label reads "Saving…" while it is | added by spec 39's follow-up |
| `PlanSurface` — Run it in a new Thread | the plan is empty, or one is already being sent | a `title` saying the plan goes to the composer and that nothing is sent until Send. Dim only where there is no plan to run, which is a state this surface is almost never in | added by spec 39's follow-up |
| `MarkdownView` — Save | nothing has been changed yet, or a save is in flight | the sentence beside it, which is drawn in both states rather than only in the dim one: "The file matches what is on screen." while there is nothing to write, "This edit is not in the file yet." while there is. Plus a `title` naming which of the two, and the label reads "Saving…" while it is. The sentence is deliberately the primary indication and the `title` the spare — this section's own caveat, applied at the site that was written after it | added with the file panel's editor |
| `Notebook` — New notebook, Export, Save, Run | an empty name, an unsaved file, no changes, or a pane that cannot report | a `title` per button — *title only* | present, with the caveat above |
| `Workflows` — Run | another sequence is running, or the pane cannot report a step's result | the footer sentence, which is on screen and not a tooltip | present |
| `LedgerSurface` — Check the seal | a check already running | the label itself, which reads "Checking…" for as long as it is. The strongest of the three indications rather than the weakest: the control says what it is doing in the place a reader is already looking, so nothing has to be hovered and nothing has to be inferred from a tint. The walk is the whole ledger from the first row, which is why it can take long enough to be worth saying at all | present — added with the ledger |
| `TasksSurface` — Run | a hole with no default, another sequence running, or a pane that cannot report a step's result | the footer sentence naming which of the three, on screen and not a tooltip, plus the amber line above it listing the holes by name. Absent rather than dim where `.tervin/` is not enabled: a control offering something consent has not been given for is worse than no control | present — added by spec 21.4 |
| `RemoteIntegration` — Install | no text, no shell chosen, or this shell has no line | a `title` per state, and a comment at the site saying that is deliberate — *title only* | present, with the caveat above |
| `ReviewPanel` — Refresh | a load is in flight | the label becomes "…" | present |
| `SettingsPanel` — Paper, Graphite | "Follow the system light/dark setting" is on, so the chrome is the system's to choose | the `chrome-followed` sentence directly under the row, which renders on exactly the condition that dims them and says what decides the chrome instead | present — added by spec 20.4, read by the re-run |
| `SettingsPanel` — `Choice`, the shared pressed-button primitive | nothing of its own: `disabled` is a pass-through its callers set | the caller's row. Counted because the grep counts expressions and this is one, listed because a reader who found it and no entry would not know whether it had been missed. Its only disabling caller today is the chrome pair above | recorded |
| `SettingsPanel` — Install / Remove | that shell's install is running | the label | fixed here |
| `SettingsPanel` — Reload from shell | the aliases are being read again | the label becomes "Reading your shell…". It is a subprocess and two round trips, the same cost Install and Remove above carry a changing label for, and it had neither the label nor the flag: the counts line beside it does not move until the answer lands, so the button read as dead | added here, with the missing `.catch` beside it — §4 |
| `SettingsPanel` — Add (local model), Add (ACP) | busy, or a required field is empty | the label while busy; the empty field itself while not | present — the unmet precondition is the empty input the button sits beside, which is on screen and cannot be missed |
| `SettingsPanel` — the agent profile list's default-profile radio, on a second row under one id | `agents.toml` holds two profiles saved under the same id, and everything that resolves one takes the first, so pressing this radio would save a default that resolves to the row above and read as applied while nothing had changed | `duplicate id` on the row in the quiet ink, plus a `title` naming the id and the file — the same sentence the picker and the top bar's menu use, from one function rather than a third copy. The word and not only the `title` because of this section's own caveat: a browser dispatches no pointer events to a disabled control, and a radio is the one shape here with no label of its own to change. Refused rather than dropped, for the reason the `ThreadPanel` row above gives — this is the panel that names the file, so it is the last place that may quietly show one of two profiles a person can read in their own | added with the duplicate-key fix, which is where React reported the collision |
| `SettingsPanel` — Require a fingerprint | this Mac reports it cannot ask for one | the row's own `reason`, drawn underneath in full — macOS's answer, not a paraphrase. It is disabled only while it is *off*: a machine whose sensor stops working must not take away the control that turns the resulting refusals back off | present — added by spec 18, read by the re-run |
| `SettingsPanel` — Look again (Agents) | a discovery walk is already running | the label itself, which reads "Looking…" for as long as it is. The same answer the two seal checks give, and for the same reason: the control is where the reader is already looking, so nothing has to be hovered. The walk probes nine loopback ports and resolves an agent binary per runtime, which is long enough that a second press without this would look like the first had done nothing | added with the refresh |
| `SettingsPanel` — Check the seal (Ledger) | a walk is already running | the label itself, which reads "Checking…" for as long as it is — the same control and the same word as `LedgerSurface`'s, from the same `sealState`, because two wordings of one verification is how `not checked` becomes `unbroken` in only one of the two places that draw it. The walk is the whole ledger from the first row, which is why it can take long enough to be worth saying at all | added with Settings' Ledger section |
| `SettingsPanel` — Export (Ledger) | there is no host route that writes the ledger out; `ledger_recent` and `ledger_verify` are the whole of the vocabulary | the row's own clause, on screen above it — nothing here writes the file out, and *proof* is the one word a tamper-evident seal may not be described with — plus the same sentence in a `title`. Dim rather than a `refused` sentence in the control column: the three `refused` rows in that panel are decisions Tervin has taken, and this is a route nobody has built, which is a different fact. Dim rather than absent for this section's own reason, and the clause is on screen rather than only in the `title` because a browser dispatches no pointer events to a disabled control | added with Settings' Ledger section — the same missing route `LedgerSurface` already draws |
| `SettingsPanel` — Check now (updates) | the consent switch above it is off, or a check is in flight | the switch's own hint — "off: nothing is sent" — is the sentence, on screen directly above; the button adds a `title` saying nothing is asked of GitHub until the switch is on, and while checking an adjacent "Asking GitHub for the latest release…" replaces the silence. Disabled rather than failing on press: the Rust gate would refuse anyway, and a control that always errors is a worse indication than one that says why it is off | present — added by spec 30.1 |
| `AppMenu` — Documentation, Release notes, Report an issue | the probe for the opener plugin answered that this build has none, so a URL cannot be handed to a browser | the refusal drawn above the three of them — "This build has no opener, so a link cannot be handed to your browser." — with the same sentence in each row's `title`. One line for three rows, because it is one fact about the build rather than three about the links, and on screen rather than only in a tooltip for this section's own reason: a browser dispatches no pointer events to a disabled control. Dim rather than absent, because a row that is not there says nothing about why it is not there, and these three are the only rows in the menu that leave the window | added by the application menu |
| `AppMenu` — the upgrade command | no pane is focused, so there is no prompt to type it at | a `title` naming exactly that. The command itself stays legible on the face of the control, which is the label rather than a verb — the button *is* the text it will type — so what is lost while it is dim is the press and not the answer to "what would this run". It is the one control in the menu whose condition is about the workspace rather than about the build | added by the application menu |
| `SavedCommands` — Save | name or template is empty | as above | present |
| `ConnectionsPanel` — every row, `Row.disabled` | a connection is opening | §4 | recorded |
| `ConnectionsPanel` — `name`, `rename`, `forget`, `history`, Attach as tabs, Detach | the same panel-wide flag: a connection is opening | §4, the same as the row each sits on. Six expressions where there used to be none, and nothing about the drawing changed: these controls were inside the row's own `<button>` and inherited its `disabled` — which is also why a screen reader announced them as part of the row's label rather than as controls. A button may not contain a button, so they are siblings now, and what they inherited they carry | recorded — the inheritance made explicit, not a new state |
| `ConnectionsPanel` — check | that host is being probed, or a connection is opening | the label becomes "checking…" for the first; §4 for the second, which is the condition every other control in the row is dim on and which used to arrive through the button this one sat inside | present |
| `ConnectionsPanel` — Start forwards, Stop | the same panel-wide flag as every other row: a connection is opening | §4. Listed apart from the `Row.disabled` group above only because a reader counting that group against the grep would come up two short — these two are the panel's only controls that act on a process rather than open one, and they are dim on the other rows' condition rather than on one of their own. Neither is dim while the forwards themselves start or stop: that call leaves `busy` alone, and a second press is answered by the registry's own "already running" refusal, which names the pid | recorded — added by spec 32.5 |
| `Onboarding` — Apply and continue | its own writes are in flight | the label becomes "Applying…", and a `title` saying what is being written. It is the control that writes to Tervin's own settings and to `agents.toml`, and the dialog says so out loud in `NOTHING_CHANGED_YET` rather than leaving it to be inferred from a button | present |
| `Onboarding` — Install (shell integration) | its own install is running | the label becomes "Installing…", which is the same treatment `SettingsPanel`'s Install carries and for the same reason: the call writes to a file the user owns and then re-reads the whole environment, which is long enough that a button only going dim reads as a click that did not register. A failure is drawn *in the row* rather than pushed to the notice rail, which is under this overlay | present — added by spec 21.7 |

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

**`BlockSummary.warning_count` was the second one, and the re-run found it.**
`block-engine` parses a command's output into diagnostics and counts the errors and the
warnings separately; the store keeps both and `blocks_query` returns both. The Block row
drew the errors and had never drawn the warnings, so a build that ended `0` with twelve
warnings in it rendered identically to a clean one. **Fixed here**, in 20.1's re-run — an
amber chip beside the red one, its own count rather than a total, because "14 problems"
is the one thing neither number means. The evidence is
`a_block_whose_output_carried_warnings_says_so_rather_than_looking_clean`, with
`errors_and_warnings_are_two_chips_rather_than_one_total`,
`a_block_with_no_diagnostics_draws_neither_chip` and
`a_block_with_a_single_warning_does_not_say_1_warnings` beside it.

**How many there are, and how much of that was checked.** The name scan found 43 field
names nothing outside `api.ts` mentions, which is exactly as many as it found before
specs 17-19: `MacosStatus.on_macos` arrived and `SshHostFound.source_file` was closed.
**It returns 42 after this section's fix**, and that difference is the only movement the
re-run produced here. Sixteen of the 42 are in the table below, one more —
`MacosStatus.on_macos` — was added to it by the re-run, and the remaining twenty-five
names are these:

> `Commit.author_email` · `AuditRecord.authority` · `created_at`, on `Annotation` and on
> `ApprovalRequest` · `RetentionInfo.default_days` · `Task.ended_at` ·
> `ParsedCommand.first_argument` and `.unparsed` · `SshHostInfo.forward_agent`,
> `.proxy_command` and `.request_tty` · `ShellAliases.global_aliases` ·
> `Branch.last_commit_date` and `.last_commit_sha` · `FileDiff.old_path` and
> `.raw_header` · `ContextBundle.origin` · `Expansion.original` · `ThreadWorktree.repo` ·
> `resume_id`, on its three interfaces · `TestSummary.runner` ·
> `IntegrationStatus.script_written` · `WorkflowView.source_url` ·
> `TriggerHit.trigger_id`, `.trigger_index` and `.trigger_name`

They are written out rather than tabulated so the next sweep can diff the list in one
glance, and because a summary sentence standing in for twenty-five names is how the
document would stop being re-runnable. **What is claimed about them, and what is not.**
The first sweep judged them detail behind something already drawn, or a request field
with no control yet, and did not itemise them; the re-run confirmed that none of the
twenty-five changed across three specs and hand-checked `TriggerHit`'s three, which were
the likeliest to be a real gap — a hit in the pattern-test preview belongs to the trigger
being edited and cannot name a different one, so the three are redundant there rather
than missing. The other twenty-two carry the first sweep's judgement and not a second
reading. That is an inherited claim, and saying which parts of a table are inherited is
the difference between a document that can be re-run and one that only looks like it.

The itemised set, then. Every one of these was recorded rather than fixed when the first
sweep ran. Two have since been closed by the slice that built the screen they were
waiting on, and they carry *fixed later* rather than a rewritten history; the last four
rows are the re-run's, and they are marked as such:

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
| `OnboardingSurvey` — every field | the import row of the first-run dialog | fixed later, across spec 19's flow and consent slices — this row was "a boundary with nothing behind it yet" until `Onboarding.tsx` landed, and "drawn but never applied" until `applyOnboardingChoices` did. The dialog renders every field the response can carry, each as the list it came with rather than as a count, and a source that is absent from the response draws nothing at all rather than a row saying zero. Four of those fields now also carry a box — installs, the VS Code font, a palette, a folder — and the rest are observations with a sentence saying why they have none: `NOT_CARRIED_ACROSS`, which names the tab width Tervin has no setting for and the SSH hosts it reads live instead of copying. **The sentence above was false for four fields when it was written, and the way each was made true is the point of this section.** `VsCodeFound.keybindings` carried the whole of a user's `keybindings.json` — every chord, command id and `when` clause — into the webview for a screen that draws the *path* and says nothing was mapped; the field is gone rather than recorded, because a command id from another application will never name anything Tervin can do and there is no row for one to arrive in. `AgentFound.notes` is drawn under each agent on the row that lists them, which matters more than the count of it: an installed Codex carries "Tervin reads Codex but cannot gate it", and a first-run list with a tier badge and no such line is a claim about a gate Tervin does not have. `PromptFinding.kind` was in the React key and nowhere else, so a framework and a theme were two rows a reader had to already understand; it is on the row now. `SshHostFound.source_file` is drawn when it is not the file already named above the list — every host in a config with no `Include` repeats that path, and a column that says the same thing on every row is not an answer to "why is this here". |
| `OnboardingSurvey.palettes` | the same screen, as sixteen swatches per terminal with its file named | fixed later, in spec 19's consent slice — the drawing landed with the flow and the import with `applyOnboardingChoices`, which is now `store.importPalette`'s caller. The swatches are in the import row, refusals included and each with its own reason, because the survey keeps refusals precisely so a screen cannot quietly list three terminals and skip the fourth. A refused palette has no box, because there is nothing behind it to accept; a read one has a ticked box that registers it under `imported-<terminal>` and leaves `themeId` alone, so what an import produces is a theme in the picker rather than a workspace that changed colour while nobody asked. |
| `BlockSummary.warning_count` | the Block row, beside the errors chip | fixed here, in 20.1's re-run — see above |
| `MacosStatus.on_macos`, `platform` | the macOS section's heading | recorded — `not_applicable` is the field that is drawn, and it is a sentence the host composes *with the platform name in it*: "This build is running on linux…". These two are that sentence's ingredients, and a second rendering from them would be the webview restating a claim Rust has already made in words. Only `on_macos` is what the name scan flags; `platform` is a name common enough elsewhere in the tree that the scan calls it read, and it is not. |
| `ApprovalResolved.requestId` | nowhere, and that is the design | recorded — the handler for `rules://resolved` re-reads the whole pending set rather than removing the row it names, because an outcome can do more to that set than close one request: a scope wider than `once` leaves a grant behind. The two fields it *does* read are the ones that say something happened — `notice` reaches the rail, `result` triggers the re-read. A name the scan calls read, since `requestId` is a parameter across the store. |
| `ReplayBoundary.bytes`, `pane_id` | the reattach banner | recorded — the banner is written from `missing`, which is the daemon's own sentence about a shortfall, and `null` there is the claim that nothing was lost. A byte count beside it would answer a question nobody reading a restored screen is asking, and the pane id is already the channel the boundary arrived on. Both look read to the scan; neither is. |

Two limits of the scan, stated because a scan whose blind spots are unwritten is worse
than no scan. It matches by field *name* across the whole tree, so a field read only
through a destructure or a computed key looks read when it is not; and a name shared by
two interfaces is read if either is. Every row above was confirmed by hand.

**The re-run put a number on the second limit.** Reading `commands.rs` against `api.ts`
by hand found four fields the name scan calls read and nothing reads —
`MacosStatus.platform`, `ApprovalResolved.requestId`, `ReplayBoundary.bytes` and
`ReplayBoundary.pane_id` — against one it flagged on its own. That ratio is the argument
for keeping mechanism 6, which is the slow one and the only one with no command to run.

## 7. Timers, debounces and polls

22 timers and 9 `requestAnimationFrame` calls. The question for each is whether the
delay is perceptible and, if it is, whether the interface accounts for it.

This was the one section three specs did not move: same counts, same sites, same files.
A daemon, a platform integration and a first-run flow added no timer at all, which is
worth recording as a fact about the code rather than assumed to be an oversight in the
sweep — the delay each of those introduces is an IPC round trip, and none of them polls.

History's side panel moved it by one, and the timer it added is the *reason* the feature
is affordable rather than an accident of it. Selecting a row is cheaper than expanding
one and people move through rows quickly, so a read per selection would be a read per row
of a keyboard walk. The settle window is what makes it a read per row somebody stopped
on, and the preview is what stands in meanwhile.

| Site | What it is | Verdict |
|---|---|---|
| `ThreadPanel` — 1500 ms `thread_info` poll | live session facts the runtime does not push. Kept alive while a turn is in flight *or* a prompt is held, and asked once immediately on re-run | present — the poll is invisible on purpose; what it feeds is `turn_active`, and that is drawn |
| `App` — 1200 ms session-save debounce | a background write, flushed again on `pagehide` | present |
| `PathComplete` — 60 ms, `ThreadPanel`'s cwd picker — 60 ms, `CommandPalette` — 60 ms | IPC volume, not filesystem cost. Each renders its own empty state and its own failure line | present |
| `CommandHistory` — 90 ms, `DirectoryJump` — 90 ms | as above; both reset the selection on a new result set, so a highlighted row never silently becomes a different one | present |
| `HistorySurface` — 140 ms, `PromptHistory` — 140 ms, `UniversalSearch` — 140 ms | query debounce. `UniversalSearch` sets `searching` before the timer and draws it | present |
| `ContextInspector` — 200 ms output settle | the wait before a selected Block's full output is read, and the reason a keyboard walk down History costs one read rather than one per row. The number is read off the key repeat rather than chosen: macOS repeats a held arrow every 15 ms at its fastest and every ~90 ms by default, so the window has to clear 90 to coalesce a held `ArrowDown`, and has to stay under about a quarter-second or a pointer click's answer stops reading as the answer to the press | added here — nothing is hidden by the delay: §4's row above has what the box says while it elapses |
| `Triggers` — pattern check debounce | the field shows the engine's answer, and distinguishes "the pattern did not compile" from "Tervin could not put it to the engine" | present |
| `AgentDeck`, `BlocksPanel` — elapsed-time tickers | what ticks is how long it has been going, because neither ticker's producer can be asked how far through it is. A Block's row is the one place a number appears beside the ticker, and it is not the ticker's: a program speaking OSC 9;4 states its own percentage, and `BlocksPanel` draws it as `42%` with the program named in the title. Still not a bar and still not a spinner — §8 | present |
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
  **`BlocksPanel`'s Guided line is the same read and the same decision**, with one more
  reason: most commands have no sentence at all, so "waiting for an answer" and "there is
  no answer" have to look identical or every Block would carry a placeholder that resolves
  to nothing. A failed read is drawn the same way and raises no notice, because otherwise
  a host that had gone away would put one sentence on the rail per command in the history.
- **A runtime with nothing unclassified draws no row in Settings.** "0 unclassified"
  would claim Tervin models everything that runtime can send. It knows only that it
  classified everything that runtime *has* sent.
- **No progress bar, anywhere.** Not for a background task, not for a Block, not for an
  agent turn. The refusal has not moved since this list was written; the argument for it
  has, and the argument is the part that has to survive a reader who objects to it. What
  it used to say is that nothing Tervin runs can be asked how far through it is — which
  remains true, since none of these has anything to ask — but that was only ever shorthand
  for *no number exists*, and one does. Spec 31 taught the scanner OSC 9;4: a program
  states a percentage about itself unprompted, the pane holds it through `setPaneProgress`
  for as long as it stands, and the running Block row draws it — as the number, `42%`,
  titled "The program reports 42% done, by its own count".
  What the refusal rests on now is whose claim the number is, rather than whether one
  exists. Attributed, it is the program's: a figure with the program named beside it
  reads as something somebody else said, so a `curl` that reaches 99% and stalls for four
  minutes is `curl` being wrong. A filled track is Tervin's — drawn at Tervin's geometry,
  moving under Tervin's hand, with nothing anywhere on it saying whose count it was — and
  the same stall becomes the interface being wrong about a command it is only watching.
  The two mechanisms stay distinguishable on purpose, because only one of them has a
  percentage at all. `TaskProgress` carries `done` and a `unit` and deliberately no
  `total`: CLAUDE.md states that as an invariant, `docs.claudemd.test.ts` fails if the
  struct grows one, and `progress_is_a_count_that_no_bar_can_be_drawn_from` holds it on
  the wire format the interface reads. That is a count with no denominator, and no bar can
  be drawn from it in any voice. OSC 9;4 is a percentage somebody else stated, and a bar
  drawn from it would be a true number in the wrong one. Elapsed time is the thing Tervin
  itself knows, and it is still what ticks.

## Further reading

- [`DESIGN.md`](./DESIGN.md) — the instant rejects this list enforces one of
- `docs/HANDOFF.md` — the bug class, and the six times it was fixed one at a time. Cut
  from the tree in `71111ef`; read it with `git show 71111ef^:docs/HANDOFF.md`
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — why the store is the only place a transition can be observed from
- `ui/src/components/indication.dom.test.tsx` — the evidence for every "fixed here" this
  sweep wrote. It is no longer the only such file, and saying so is cheaper than a reader
  running it and finding two rows unaccounted for: the `applyOnboardingChoices` row in §2
  and the `Onboarding` row in §5 arrived with spec 19's consent slice, and their evidence
  is `ui/src/components/onboarding.dom.test.tsx` —
  `an_item_that_failed_is_on_the_summary_beside_the_ones_that_did_not` for the failure
  half and `a_host_that_refused_the_call_says_nothing_was_applied_and_keeps_the_list` for
  the other. A row added by a later slice names its own test here; the alternative is a
  pointer that quietly covers less of the table every time the table grows.
  20.1's re-run added one *fixed here* row, §6's `BlockSummary.warning_count`, and its
  evidence is back in `indication.dom.test.tsx` —
  `a_block_whose_output_carried_warnings_says_so_rather_than_looking_clean`, with
  `a_block_with_a_single_warning_does_not_say_1_warnings` beside it for the copy.
  33.2 changed no row's verdict. It rewrote the *reason* under §7's ticker row and under
  §8's refusal of a progress bar, both of which had outlived the argument they were made
  with, and a reason is a claim like any other — so it has evidence here too:
  `draws_the_percentage_the_program_stated_and_names_the_program_as_its_source` for the
  number and its attribution, `draws_no_track_beside_the_number` and
  `sizes_nothing_on_the_row_by_the_number_the_program_stated` for the half §8 asserts, the
  second by rendering the same row at 7% and at 93% and requiring every element to lay
  out identically — a track needs no role to be one. The word "anywhere" is a claim about
  `ui/src` rather than about one row, and
  `no_component_anywhere_in_the_tree_renders_a_bar_element` is what holds it.
  Where the number's own behaviour is covered, from the event through the tab to the row,
  is `ui/src/app.progress.dom.test.tsx`.
