# Every asynchronous transition, and what says it happened

The handoff note named one bug class as the recurring one, and recorded that it was
fixed six separate times without ever being addressed. **That note is no longer in the
tree**: it was cut in `71111ef`, *Cut the documentation to what describes the product*,
and `git show 71111ef^:docs/HANDOFF.md` is where it still is. The passage is quoted
here rather than linked because the argument this whole file rests on is in it:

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
grep -rn 'disabled={' ui/src/components ui/src/shell --include='*.tsx' | grep -v '\.test\.'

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

**Counts, as of the phase 1 re-sweep on 2026-09-02.** 33 asynchronous store actions · 42
`.catch(() => {})` hits, of which 4 are this document's own back-references written into
comments, so 38 live sites · 40 binding-free `catch {}` · 153 `disabled={…}` expressions,
of which 1 is again a back-reference written into a comment, so 114 controls · 28 timers
and 10 `requestAnimationFrame` calls · 420 distinct field names across the exported
interfaces in `api.ts`. The `disabled` figure alone was re-taken for spec 048 phase 2, which
moved the three outward rows of the identity menu into `shell/MoreMenu.tsx` as one
`disabled={…}` expression drawing three controls; the other figures are the sweep's.

Two of those are kept current rather than left as a snapshot, because §2 and §5 each
claim to list *all* of what they count and a table that has quietly stopped being
complete is worse than one that says so: the store-action count and the
`disabled={…}` count move with the tree. The rest move when a sweep re-runs.

**Only one of the two did.** `indication.dom.test.tsx` holds the `disabled={…}` count to
the tree, and it is current: 149 expressions and 148 controls, all of them accounted for in
§5, which puts the controls a component disables on one condition into a single row.
Nothing holds the store-action count, and this re-sweep found 33 asynchronous actions
where the document said 27 over a table of 24. §2 names the nine it has no row for rather
than carrying a number that implies it does. The other counts moved too, all of them
upward and all of them the redesign's doing, and §3, §6 and §7 say which of their tables
were re-read against the new numbers: none of them were.

**Grep 5 was a sentence and is now a command.** The original sweep counted "371 declared
fields" with a scan that was never written down, so its number cannot be reproduced and
is not the same measurement as the one above — it is dropped rather than carried forward
with a false air of continuity. What replaced it counts *distinct names*, because that is
what the readership check below matches on, and it can be run.

A sixth mechanism has no grep and is the one that found the largest gap in §6: read the
`serde` structs in `crates/tervin-app/src/commands.rs` against the interfaces in
`ui/src/lib/api.ts` and ask, of each field, which component draws it. The handoff note
recorded all 63 Tauri commands as called *"but check new fields, not just
commands"* — the six-in-one-day bugs were fields plumbed and never set, or set and never
read. **63 was the count then and `generate_handler!` registers 142 now**, which changes
nothing about the mechanism and a good deal about the size of it: `ipc.registered.test.ts`
still holds every one of them to having a caller, and still says nothing about a field.

### What 20.1's re-run found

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
  written down here so a third sweep does not go looking. The inspector toggle reads
  `inspectorVisible` and carries its refusal as a `title` before the click and a sentence
  beside it after (`surfaces/terminal/Readouts.tsx`, `InspectorToggle`, at the right end of
  the tab band since the status bar went in spec 048 phase 3); "apply the pending migration" survives only as a fixture string
  in three test files and is not a palette row.

## 2. Asynchronous actions on the store

Twenty-four of the 33, plus one setter whose write is asynchronous while the action is
not. Each has a window where a control is live and the answer has not come back, and each
has two ends: what is shown while it runs, and what is shown when it fails.

**Nine are missing, and that is a gap rather than a decision.** `renameThread`,
`forgetThread`, `forgetAllThreads`, `loadRecentThreads`, `adoptProject`,
`followFocusedPane`, `readBlockDiagnostics`, `noteApprovalAnswered` and `revealThread`
were added by the redesign, after the re-run this table records, and no sweep has read
them. They are named because a table that said "All 27" over twenty-four rows was the
failure this document exists to prevent, one level up: it looked complete and was not.

The extra one is `setDisclosure`, and it is here rather than in §3 because the
transition it starts is this table's shape: a control is pressed, a settings row is
written, and something on screen has to be right whichever way that write goes. Grep 1
in §1 will not find it, since it is `setDisclosure: (level) => …` and not `async (`,
which is why it is named here rather than left for a later sweep to find missing.

Two facts hold for the whole table and are not repeated per row. `pushNotice` keeps one
copy of a repeated sentence, so a backend failing on every event does not turn the rail
into a log. And every one of these is fast enough that no in-flight indicator is drawn:
they are a SQLite read or a registry lookup behind one IPC hop, and a spinner that
flashes for one frame is noise, not information. Where that is *not* true, the row says
so.

| Action | While it runs | On failure | Verdict |
|---|---|---|---|
| `saveSession` | nothing — it is a background write, debounced on a layout change and every 30 seconds while a pane prints, never user-initiated | swallowed, with the reason at the call site: a failed save costs the next restore, not this session | present |
| `restoreSession` | the panes appear as they are built | a failed read is tried twice more. If it still fails, or what is saved cannot be used, a fresh pane opens and a notice says the last session is kept; `saveSession` then writes nothing over it | present |
| `loadAppearance` | nothing — startup | a refused theme is named on the rail; a stored disclosure level that is not one of the three is named there too, with the value quoted back and the level actually in force said out loud; an unreadable system appearance is stored as `"unreadable"` and Settings says so rather than offering a switch that cannot move | present |
| `setDisclosure` | nothing — the level is in force in the store before the write is attempted, and the picker and the status rail both redraw from it | swallowed, with the reason at the call site: the level on screen is the level in force, and a refused write costs the memory of it after a restart rather than the choice itself | present |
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
| `openStoredThread` | nothing, and the surface switches only after the events arrive | both callers `.catch` into a notice | recorded — the read is capped at the newest 5,000 events and 15,000 older ones from SQLite and has never been measured from a cold cache. If it is ever slow, the button reads as dead, which is this document's own subject. Named here rather than pre-emptively decorated. |
| `refreshThreadInfo` | the poll is invisible by design — see §7 | swallowed, with the reason: the Thread may have ended between render and fetch. A `null` answer is different and is acted on: the composer stops asserting a turn on a dead session, and a held prompt is dropped with a notice naming its text | present |
| `refreshConnections` | nothing | notice | present |
| `openConnection` | the pane appears | notice, and no pane | present |

## 3. Swallowed failures

A `.catch(() => {})` is the purest form of the pattern: the app did something, it did
not work, and nothing anywhere says so. 38 of them, plus 40 `catch` blocks with no
binding. Thirty-five and twenty-nine of those were read: 30 and 28 by the first sweep,
and the six that arrived with specs 17-19 by the re-run. The rest arrived with the
redesign, and the 2026-09-02 re-sweep counted them without reading them, so the tables
below do not cover those sites and no claim is made here about whether their silence is
right. The great majority of what was read is correct and carries its reason at
the call site — `store.ts`'s settings writes are the model: the value on screen already
changed and the only thing a failed write costs is the memory of it after a restart.

**The eight files no row below names**, so the gap is a list rather than a subtraction.
`MarkdownView.tsx`, `PlanSurface.tsx` and `clipboard.ts` carry `.catch(() => {})`
(`clipboard.ts`'s is the back-reference in its own doc comment above, not a live site);
`SearchOverlay.tsx`, `clipboard.ts`, `drag.ts`, `filedrop.ts`, `plansteps.ts` and
`steprunner.ts` carry binding-free `catch` blocks. A file that *is* named below
may also have gained sites no row describes, because a row is about a site and
this list is about a file: naming the file is as far as a count can go without
reading what is in it.

The ones that were **not** correct:

**A `Site` here names the file the fix was made in, at the time it was made.** Several of
them are gone: phase 2c re-composed seven surfaces and 2c's retirement task deleted the
components they replaced, so `SettingsPanel.tsx` below is `ui/src/surfaces/settings/` now
and `ThreadPanel.tsx`'s rows are the ones still drawn on Agents. The rows are left naming
what they named, because a record of what a past sweep found is not improved by rewriting
where it found it; §5 above is the inventory of what is dim *today* and is the one that has
to keep up.

| Site | What was lost | Verdict |
|---|---|---|
| `App.tsx` — `agent.stop` | A refused interrupt. ⌘. is a chord: pressed, released and believed. The turn went on running and nothing corrected it — an interrupt that never reached the runtime produces no event either. | fixed here — a notice saying the turn was not interrupted *and* is therefore still running |
| `ThreadPanel.tsx` — the Interrupt button | The same failure through the second of the two call sites. | fixed here — the same sentence |
| `SettingsPanel.tsx` — `rulesList` | The policy list rendered empty under a heading reading "Tervin owns approvals", which is a claim about a gate. | fixed here — the panel says it could not read them, and that this says nothing about which rules are in force |
| `SettingsPanel.tsx` — `auditRecent` | The audit log drew its empty state, now "No audit entry" — a statement of fact about a record that a failed read is no evidence for. | fixed here — a distinct sentence, and the empty state is suppressed |
| `PromptHistory.tsx` — `historyRetention` | The whole retention row: the control, the current period, and the sentence saying Blocks are not covered by it. A control that vanishes is a silent disabled control minus the clue that it exists. | fixed here — a sentence says the setting could not be read and that nothing is deleted by it, over the periods with none of them marked (#505) |

`store.ts`'s `setListColumnWidth` is a near miss worth naming rather than a defect: it
was the one settings write in the file with no account of its own, and this sweep wrote
the reason at the call site. It is **recorded**, not fixed — no behaviour changed, so
nothing here has a test, and saying otherwise would be the small lie this whole document
is against.

Swallowed on purpose, and the reason is now at each call site as well as here:

| Site | Why silence is right |
|---|---|
| `useHistory.ts`: `blockTagsAll`, `blockHostsAll` | The effect re-runs on every change in the Block count, so a sentence would be re-raised by the next command to finish. What is unreadable is a *narrowing* filter's vocabulary: losing it leaves every Block visible rather than hiding any, and the list itself is read by `refreshBlocks`, which does say so. |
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
| `SettingsPanel` | add a local model endpoint | "Checking…" | present |
| `SettingsPanel` | add an ACP agent | "Adding…" | present |
| `SettingsPanel` | change help-parsing | the switch is put back if the write failed, rather than left describing a permission that was never granted | present |
| `SettingsPanel` | require a fingerprint | the same shape as help-parsing, and for a stronger reason: the host reads the stored value on every decision, so a switch left on after a refused write would be claiming a gate that is not there | present, added by spec 18 and read by the re-run |
| `TerminalPane` | take a session back | "asking for this session again; anything the supervisor still holds is replayed below", written into the pane's own scrollback *before* the request goes out — so the replay arrives after a line saying it is one rather than as a second copy of output already on screen. When the replay comes, that line and the screen above it are scrolled up into the pane's history. That it was reattached and is still running is a notice, because words in the pane would land in what its program printed; the other two answers land in the pane: the supervisor watched it finish, or the supervisor's own refusal verbatim | present — added by spec 17, read by the re-run |
| `Notebook` | run a cell | the button becomes Cancel | present |
| `Workflows` | run a sequence | the footer states which of three conditions is unmet | present |
| `ReviewSurface` | refresh | the button reads "…" | present |
| `ReviewSurface` verdict bar | list, refresh, Approve and merge, Send back, Reject | reading and recording sentences, disabled reasons, durable-result notice or host error, then a fresh listing; no automatic retry | Task 13: mounted tests include empty and failed diffs, required notes, stale project/Task responses and duplicate clicks |
| `surfaces/terminal/Readouts.tsx`, `InspectorToggle` | show or hide the context inspector | a sentence beside the control, from the press, naming the refusal in force, and taken back when it stops being. The toggle sat in the status bar until spec 048 phase 3 removed the bar; it is at the right end of the terminal's tab band now, drawn while the inspector is up or was asked for and refused, and on the Terminal surface only, so on Agents `⌘B` is the route that refuses | fixed by spec 37.3, moved by spec 048 |
| `ContextInspector` — the Block card | read a selected Block's full output | the box is never empty and never silent: it draws the preview the row already carried and says it is the preview while the read is out, says it is the whole stored output once the read lands, and on a refusal keeps the preview standing and says the full output could not be read, with the host's reason. A card that swapped the preview in without a word would be claiming to show an output nobody read — and the line count under it, which is what an annotation anchors to, would be a number over the wrong text | added here, with History's side panel |
| who holds the panes, formerly `components/HealthDot.tsx` | the connection to the pane supervisor changes | Diagnostics draws it with `StateGlyph` as a glyph and a word: Connected, Lost, or Owned by this window. **There is no fourth**: the design drew an amber *reconnecting*, and nothing in this product observes one. A lost connection is also the problem row's sentence, below, on every surface | the dot went with the old system in spec 048; Lost says the connection went and never that anything exited, which is `pane://supervisor-lost`'s invariant |
| `design/tervin/WaitingBlock.tsx` | an agent stops to ask or to wait, a plan waits for approval, a command is held for an answer | the slot at the top of the sidebar, on every surface: "Nothing is waiting on you" as a quiet outlined row, or a solid block in the attention colour with a pause glyph, the count as a sentence and one row per agent naming the kind of request and what it needs. A Thread holding three requests is one row, and a held command no agent is behind is listed and not counted as an agent. A row goes to that agent's pane and answers nothing. The same sentence is in a `role="status"` region that is mounted empty | added by spec 048 phase 2, which removed `shell/Bell.tsx` with the top bar. The bell's badge counted four kinds of thing; this slot counts only what waits on a person, and the other three went to the two rows below. The bell's rows also named the deadline a request was under, and this slot does not |
| `shell/ProblemRow.tsx` | the daemon holding the panes can no longer be reached, an error is logged, a remote session ends | a row at the sidebar's foot that is absent until `problems(state)` is non-empty: a glyph, the count in words and the first problem as a sentence. A lost daemon reads as a lost connection and says Tervin cannot tell whether the commands are still running; it never says anything exited. Logged errors clear when Diagnostics is opened, and an ended remote session goes to its pane | added by spec 048 phase 2. No readout switch can hide it |
| `shell/Announcements.tsx` | a command finishes in a pane nobody is looking at | one sentence in a polite `status` region mounted empty by the shell, naming the command and how it ended. Nothing is drawn in the sidebar for it: the tab strip's marker is its visible form | moved out of the top bar by spec 048 phase 2. The bell drew a row for this and nothing in the frame does now |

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
153 `disabled={…}` expressions needs an adjacent sentence, a label that changes, or a
`title`. All 153 are below: 152 controls and, as in §1's `.catch` count, one comment
written at a site *about this grep*, which are listed because a reader who found one and
no entry would not know whether it had been missed. Grouped where one component disables
several controls on one condition, so the approval sheet's six buttons are one row here
because they are one decision. The model is the `thread-turn-limit` row in
`ThreadPanel.tsx`: an amber line carrying the runtime's own reason verbatim, an entry
saying who is holding the prompt, and a cancel beside it.

**The grep reads JSX, and phase 2c gave the product dim controls it cannot see.** A
re-composed surface holds no derivation in its markup: the hook returns the whole of a
button's props, so the flag is written `disabled: true` in a `.ts` file rather than
`disabled={…}` in a `.tsx` one. `useLedger.ts`, `useChanges.ts`, `useAgents.ts`,
`useComposer.ts` and `useThreads.ts` each build at least one, and every one of them is a
control this section is about. They are in the table with the rest and are marked *not
one of the 49*, because the count is a claim about the grep and the table is a claim
about the product. Widening the grep to both spellings is the honest fix and is a
follow-up rather than a footnote: it needs a scan that can tell a control being built
from a type declaring one, and this section would rather say what it does not reach than
publish a number that has quietly stopped meaning it.

The scan behind the count is `indication.dom.test.tsx`, and it reads `ui/src/components`,
`ui/src/shell` and `ui/src/surfaces`. `surfaces/` was outside it until 2c's retirement
task, which is the second time this census went quiet by being scoped to where the code
used to live: the first was `shell/`, and both are recorded at the scan rather than here.

**A `title` is the weakest of the three, and on a `disabled` element it may be no
indication at all.** A browser does not dispatch pointer events to a disabled control,
and the tooltip is not expected to open — so the one reader who needs the sentence is
the one reader a `title` cannot reach. Where the geometry allowed it, this sweep put the
sentence in the row instead: the pane menu's Copy item carries its reason as text.

This is stated as a caveat rather than as a finding, because it was not verified in the
shipped WebKit webview — that needs a real window, and the rows below marked *title
only* are the ones it would matter for. They are `Notebook`'s four buttons. They were
not changed here: they carry a well-written sentence that may or may not be reachable,
which is a smaller problem than the one this sweep was chasing, and rewriting four
controls on an unverified premise is how a sweep turns into a redesign. One hover
settles it, and nobody has done that hover.

| Control | Why it is dim | Says so by | Verdict |
|---|---|---|---|
| `ApprovalSheet` · all seven decision buttons | a decision is on its way to the rules engine | an adjacent "Recording your decision…" | fixed here |
| `ContextInspector` · Deny, Approve once | the same decision, the same window | the same sentence | fixed here |
| `TerminalPane` · context menu Copy | nothing is selected in the pane | "nothing selected", drawn in the row itself | fixed here |
| `surfaces/diagnostics/DebugSurface.tsx` · the diagnostic's path | the parser named a file Tervin has not seen on disk, so there is nowhere to send the reader | `no route`, a word in the row's own route column, plus a `title` saying what was not found. The control is `disabled` rather than replaced by a `<span>` for the reason written at the site: a path drawn with nothing beside it reads as a dock that does not route to files at all. One expression is here: this control, written `disabled={true}` and not as the bare attribute, which this table's own grep cannot see. Spec 048 phase 7 drew the reason beside it as text rather than in a hidden span | added by the redesign, with the diagnostics dock |
| `ThreadPanel` · mode picker | busy, or there is no running process to set a mode on | "no running process to set it on" beside the control, and a `title` naming which of the two and where the next Thread's mode is set instead | fixed here |
| `ThreadPanel` · the profile picker's second option under one id | `agents.toml` holds two profiles saved under the same id, and every lookup that resolves one takes the first, so this option names a profile that cannot be selected or started | the option's own label gains " · second profile under this id", which is `thread.profile.shadowedTag` verbatim, plus a `title` naming the id and the file to change it in. Listed rather than dropped from the picker: the row is the only thing on screen saying the file has a duplicate in it, and a list that quietly showed one of the two would be Tervin hiding a config problem it can see. The same decision, in the same words, is drawn in the top bar's profile menu, which is `shell/DefaultAgentChip.tsx` since the v3 cluster and which the census does now reach: grep 3 and `indication.dom.test.tsx` walk `ui/src/shell` beside `ui/src/components`, because a scan scoped to where the components used to live goes quiet at exactly the moment they move | added by the Agents restructure, which is where React reported the duplicate key |
| `ThreadPanel` · Send | busy, no text, a turn is in flight on a runtime that would refuse a second one, or, in a pane, the agent is not running or the message is addressed to another Thread | the amber turn-limit line quoting the runtime, and the button reads "Hold" when it will hold rather than send; in a pane the line above it says the Thread takes no message now, or names the Thread the message is addressed to | present |
| `ThreadPanel` · Show earlier events | the read is out | the label changes to "Reading earlier events"; a read that fails is a notice and the button comes back | present |
| `ThreadRecord` · Copy as Markdown, Save as Markdown | the host is rendering the Thread, or the save dialog is open | the line below, which says how many bytes were copied or written, or why none were | added with the Thread export (#987) |
| `ThreadPanel` · End Thread confirm, Hand off | busy | "Ending…", "Preparing…" | present |
| `PlanSurface` · Approve, Send revised plan | busy, or the agent is not waiting on a decision, or nothing has been edited | "Sending…", plus a `title` per button naming the unmet condition | present |
| `PlanSurface` · Save to the file | nothing has been changed yet, or a save is in flight | a `title` naming which of the two, and the label reads "Saving…" while it is | added by spec 39's follow-up |
| `PlanSurface` · Run it in a new Thread | the plan is empty, or one is already being sent | a `title` saying the plan goes to the composer and that nothing is sent until Send. Dim only where there is no plan to run, which is a state this surface is almost never in | added by spec 39's follow-up |
| `MarkdownView` · Save | nothing has been changed yet, or a save is in flight | the sentence beside it, which is drawn in both states rather than only in the dim one: "The file matches what is on screen." while there is nothing to write, "This edit is not in the file yet." while there is. Plus a `title` naming which of the two, and the label reads "Saving…" while it is. The sentence is deliberately the primary indication and the `title` the spare, which is this section's own caveat applied at the site that was written after it | added with the file panel's editor |
| `Notebook` · Save, during a save | one save of a notebook runs at a time, and the next has to name the text this one writes | the label reads "Saving…" | #873: only Save waits; typing, cells and runs go on |
| `Notebook` · New notebook, Export, Save, Run | an empty name, an unsaved file, no changes, or a pane that cannot report | a `title` per button, *title only* | present, with the caveat above |
| `Workflows` · Run | another sequence is running, or the pane cannot report a step's result | the footer sentence, which is on screen and not a tooltip | present |
| `surfaces/ledger/useLedger.ts` · Check the seal | a check already running | the label itself, which reads "Checking…" for as long as it is. The strongest of the three indications rather than the weakest: the control says what it is doing in the place a reader is already looking, so nothing has to be hovered and nothing has to be inferred from a tint. The walk is the whole ledger from the first row, which is why it can take long enough to be worth saying at all | present, and not one of the 49: the hook builds the whole `ButtonProps` and the grep reads JSX |
| `surfaces/review/ReviewSurface.tsx` · Refresh | never dimmed: a press while a read is out starts a read that supersedes it | the label reads "Refreshing" while a read is out | changed by spec 048 phase 5, which dropped the dim state |
| `design/tervin/Review.tsx` · Accept file, Reject file, Accept all, Reject all | a read or an apply is in flight | "Applying" is drawn under the change set's title while an apply runs, and the header's Refresh reads "Refreshing" while a read does. Outside the grep, which does not read `design/tervin` | added by spec 048 phase 5 |
| `settings/appearance.tsx` · the chrome choices | retired: the Theme row is System, Dark and Light, and none is ever dimmed | none needed | the dimmed Paper and Graphite choices went with the chromes in spec 048 |
| `settings/controls.tsx` · `BusyButton`, the shared busy-button primitive | nothing of its own: `busy` is a pass-through, and it renders whichever of `SettingsButton`'s two spellings the flag asks for | the caller's row. Counted because the grep counts expressions and this is one, listed because a reader who found it and no entry would not know whether it had been missed. Six controls in Settings have this shape, and the union on `SettingsButtonProps` is what stops any of them being dim and silent: `disabled={busy}` does not compile without a reason beside it. `ChoiceRow` beside it is the second pass-through, for a `ToggleGroup` rather than a button, and it has no disabling caller since the chrome pair above it went; the rows under it that name a section file are describing controls whose expression is one of these two | recorded, and it replaced `Choice`, which was `SettingsPanel.tsx`'s and went with that file |
| `surfaces/review/VerdictBar.tsx` · the verdict's three endings | a verdict is being sent, or the gate is not waiting on one | the reason drawn as text beside each button and joined to it by `aria-describedby`. Three expressions | added by spec 048 phase 7, which redrew the bar on the stock Button |
| `FileChange.tsx` · Make the file, Make the folder, Rename, Move to the Trash | no new name is typed, or the change is being made | a `title` saying to type a new name first, and the line "Asked for, and waiting for the answer." while it is made. One expression | added by #989 |
| `FileChange.tsx` · Cancel, Keep it | the change is being made, which it can no longer call off | the same line above it. One expression | added by #989 |
| `surfaces/review/VerdictBar.tsx` · Pick a lane | a verdict or a pick is being recorded, or the list is being read | the reason drawn as text beside the button by the same `Action`. One expression | added by spec 031 (#127) |
| `surfaces/review/VerdictBar.tsx` · Show what a lane committed | its diff is being read | the label reads "Reading what Lane B committed". One expression | added by spec 031 (#127) |
| `surfaces/review/VerdictBar.tsx` · Draft pull request | a draft is being composed | "Composing the draft" drawn as text beside the button by the same `Action`, joined to it by `aria-describedby`. One expression | added by spec 013 T030 |
| `surfaces/review/VerdictBar.tsx` · Refresh pull request, Create pull request, Merge pull request, Send ticked to the agent | a read, a write or a verdict is in flight, nothing is ticked, or the Task has no Thread to send to | the reason drawn as text beside each button by the same `Action`. Four expressions, and each hands its reason to `Action`. Approve is dimmed by the first read too, "Reading the pull request", because the answer decides which Approve it is | added by spec 043 US3 |
| `surfaces/board/NewTask.tsx` · the fields, Cancel and File task | the Task is being filed | the label reads "Filing…". Three expressions: the fieldset, so that what is drawn is what is filed, and the two buttons | added by spec 001, `feat-factory` |
| `surfaces/agents/AgentsSurface.tsx` · Resolve, an Orbit question's answer | the answer is empty, or it is being sent | the empty field beside it and its sub, "Answer it here; orbit decide records it for run <id>."; nothing while it sends, and a notice when it ends. One expression | added by spec 032 US3 |
| `surfaces/board/HostBoard.tsx` · a card's buttons, and the last button of Send back, Reject and Delete | another press on that Board is being answered; for the last button, also an empty note | Reconnect reads "Connecting…" while the host is asked, and the other presses reach no host; the empty field stands above the last button. `aria-disabled` and not `disabled`, so both are still reached and read. Two expressions | added by spec 057 slice 3 (#931) |
| `surfaces/board/SendBack.tsx` · the note, Cancel and Send back | the note is being sent, or it is empty | the empty field beside it, and nothing while it sends. Three expressions | added by spec 001, `feat-factory` |
| `surfaces/settings/SettingsSurface.tsx` · Rules, try a command | the line is empty | a `title` that says to type a command line first; the field's own sentence says what trying does. One expression | added by `feat-rules-trial` (#101) |
| `design/tervin/ReviewGit.tsx` · Reach | Proofmesh is being asked | the label changes to "Asking Proofmesh…" for as long as it is. *Not one of the 79*: `design/` is outside the scan | added by `feat-proofmesh-views` (#340) |
| `design/tervin/ReviewVoice.tsx` · Review commits with Review Voice | the sheet is being built from local commits | the label changes to "Reading the commits…". A finding's presses and Why these findings dim, for the length of one read or write of review-voice's store. While a review runs its row counts minutes and seconds beside Stop. *Not one of the 79*: `design/` is outside the scan | added by spec 020 US1 (#115) |
| `surfaces/settings/checks.tsx` · a project's checks | the list is being saved | nothing but the dim, for the length of one write to the board: the fieldset dims what it is saving. One expression | added by spec 001, `feat-factory` |
| `surfaces/settings/hostplugins.tsx` · Install on a host, and Run under its listed lines | a sequence is running anywhere in the window, or the hosts are being read again after one | nothing but the dim, for the length of the run or the read: the run says where it is on the notice rail and, when it ends, in a sentence under the rows; the read ends with the rows redrawn, and an offer the new answer no longer makes disappears with its Run. Two expressions | added by spec 004 (`feat-plugins-004`) |
| `surfaces/settings/newerversion.tsx` · Check now | a check, or a change of the switch, has not answered yet | the label changes to "Checking…", for at most the ten seconds a check may take. One expression | added by #928 |
| `surfaces/settings/keptterminals.tsx` · Stop, on a terminal that keeps running | that terminal, or another in the list, is being ended | the pressed one's label says it is stopping, for at most the few seconds the process that holds it may take; then the row goes, or the reason is drawn. One expression | added by #992 |
| `surfaces/settings/stack.tsx` · Run stack-doctor | the doctor is running | nothing but the dim, for the length of one run: the lines it printed replace the old ones, under their exit, when it ends. One expression | added by spec 026 (`feat-stack-026`) |
| `surfaces/settings/acpregistry.tsx` · Read the ACP registry, and an entry's own choice | the registry is being read; for a choice, an added agent is being saved | the first's label changes to say it is reading, for as long as it is; a choice dims while Add beside it says "Adding…". Two expressions | added by spec 033 US5 (#129) |
| `surfaces/specs/SpecFiles.tsx` · Import tasks.md, Tick what is done in tasks.md | either of them is running | nothing but the dim: the count above them changes when it ends. Two expressions | added by spec 001, `feat-factory` |
| `surfaces/specs/SpecFiles.tsx` · Save N answers to spec.md | the save, or anything else on the feature, is running | nothing but the dim: when it ends the control goes, or the reason it was refused is drawn beside it. One expression | added by spec 032 US2, `feat-decisions-032c` |
| `surfaces/specs/SpecFiles.tsx` · File as GitHub issues… | an import or a tick is running | nothing but the dim, as the two beside it, whose count changes when it ends. One expression | added by spec 001 T015, `feat-001-008` |
| `surfaces/specs/IssuesSheet.tsx` · Cancel and Create issues | the issues are being sent | the label reads "Sending…". Two expressions | added by spec 001 T015, `feat-001-008` |
| `surfaces/specs/SpecFiles.tsx` · Overturn, on an item a Grill assumed | a Specs operation is running | nothing but the dim: the item becomes an open question when it ends, or the reason it did not is drawn. One expression | added by spec 018 T010, `feat-grill-questions` |
| `surfaces/specs/SpecFiles.tsx` · `Guarded`, the Specs view's guarded button | the action's own precondition, which the caller passes as a reason | the reason drawn beside the control and joined by `aria-describedby`, the rule the old `Button`'s union used to hold | added by spec 048 phase 7 |
| `settings/controls.tsx` · `ToggleRow`'s Switch, `SettingsButton`, `ChoiceRow`'s ToggleGroup | the caller's condition | a visible reason under the control, joined by `aria-describedby`. Three pass-throughs for the stock Switch, Button and ToggleGroup that replaced Glow's `Toggle`, `Button` and `Segmented` in spec 048 phase 7 | added by spec 048 phase 7 |
| `settings/terminal.tsx` · Install / Remove | that shell's install is running | the label | fixed here |
| `settings/terminal.tsx` · Reload from shell | the aliases are being read again | the label becomes "Reading your shell…". It is a subprocess and two round trips, the same cost Install and Remove above carry a changing label for, and it had neither the label nor the flag: the counts line beside it does not move until the answer lands, so the button read as dead | added here, with the missing `.catch` beside it, §4 |
| `settings/agents.tsx` · Add (local model), Add (ACP) | busy, or a required field is empty | the label while busy; the empty field itself while not | present. The unmet precondition is the empty input the button sits beside, which is on screen and cannot be missed |
| `settings/agents.tsx` · Add profile, on a profile found in a file of another tool | the agent profiles have not been read yet, so a save would not say what it was made from (#1042) | nothing of its own: the profile list above it is empty for the same moment, and the button is live as soon as that is drawn | present, for the length of one read |
| `settings/agents.tsx` · the agent profile list's default-profile radio, on a second row under one id | `agents.toml` holds two profiles saved under the same id, and everything that resolves one takes the first, so pressing this radio would save a default that resolves to the row above and read as applied while nothing had changed | `duplicate id` on the row in the quiet ink, plus a `title` naming the id and the file, the same sentence the picker and the top bar's menu use, from one function rather than a third copy. The word and not only the `title` because of this section's own caveat: a browser dispatches no pointer events to a disabled control, and a radio is the one shape here with no label of its own to change. Refused rather than dropped, for the reason the `ThreadPanel` row above gives: this is the panel that names the file, so it is the last place that may quietly show one of two profiles a person can read in their own | added with the duplicate-key fix, which is where React reported the collision |
| `settings/macos.tsx` · Require a fingerprint | this Mac reports it cannot ask for one | the row's own `reason`, drawn underneath in full, which is macOS's answer rather than a paraphrase. It is disabled only while it is *off*: a machine whose sensor stops working must not take away the control that turns the resulting refusals back off | present, added by spec 18 and read by the re-run |
| `settings/agents.tsx` · Look again (Agents) | a discovery walk is already running | the label itself, which reads "Looking…" for as long as it is. The same answer the two seal checks give, and for the same reason: the control is where the reader is already looking, so nothing has to be hovered. The walk probes nine loopback ports and resolves an agent binary per runtime, which is long enough that a second press without this would look like the first had done nothing | added with the refresh |
| `settings/ledger.tsx` · Check the seal (Ledger) | a walk is already running | the label itself, which reads "Checking…" for as long as it is, the same control and the same word as `LedgerSurface`'s, from the same `sealState`, because two wordings of one verification is how `not checked` becomes `unbroken` in only one of the two places that draw it. The walk is the whole ledger from the first row, which is why it can take long enough to be worth saying at all | added with Settings' Ledger section |
| `settings/ledger.tsx` · Export (Ledger) | there is no host route that writes the ledger out; `ledger_recent` and `ledger_verify` are the whole of the vocabulary | the row's own clause, on screen above it: nothing here writes the file out, and *proof* is the one word a tamper-evident seal may not be described with, plus the same sentence in a `title`. Dim rather than a `refused` sentence in the control column: the three `refused` rows in that panel are decisions Tervin has taken, and this is a route nobody has built, which is a different fact. Dim rather than absent for this section's own reason, and the clause is on screen rather than only in the `title` because a browser dispatches no pointer events to a disabled control | added with Settings' Ledger section, and it is the same missing route the Ledger surface already draws |
| `DescribeCommand.tsx` · Ask | no model endpoint answered discovery, the box is empty, or a question is already out | a `title` naming which of the three it is, beside the sentences already on screen: the box says when no endpoint answered, and "Asking …" is drawn while a question is out | added by Describe a command (#566) |
| `DescribeCommand.tsx` · Fill the prompt | there is no answered line on screen, or the focused pane is not at a prompt its shell reported, shows a full-screen program or reads a password (#1008) | for the pane, a sentence on screen joined by `aria-describedby`; for the line, a `title` saying there is no line to fill yet, beside the footer sentence that says ⌘Enter fills only an answered line | added by Describe a command (#566) |
| `shell/MoreMenu.tsx` · the Documentation, Release notes and Report an issue rows | the probe for the opener plugin answered that this build has none, so a URL cannot be handed to a browser | the refusal drawn under the three rows, "This build has no opener, so a link cannot be handed to your browser." One line for three rows, because it is one fact about the build rather than three about the links, and on screen rather than only in a tooltip for this section's own reason: a browser dispatches no pointer events to a disabled control. Dim rather than absent, because a row that is not there says nothing about why it is not there, and these three are the only rows in the menu that leave the window | added by the application menu; the rows became the identity's with the v3 cluster and the More menu's with spec 048 phase 2, which removed the top bar the identity menu hung from. `shell/Identity.tsx` still decides them, in `useAbout`. Two things changed with the move. The sentence is no longer joined to a row by `aria-describedby`. And the refusal is a `disabled={…}` attribute on a menu item now rather than a `disabled` field on a `KebabItem`, so grep 3 sees it: it is the fifty-third expression, one site for the three rows, where the count used to leave these rows out |
| `SavedCommands` · Save | name or template is empty | as above | present |
| `SavedPrompts` · Save | name or text is empty | a `title` naming both, beside the empty field itself. One expression | added by #984 |
| `ArgumentField` · List the choices, Run it, Cancel | the offer is being read, or the command is running | Run it reads "Running…", for at most the ten seconds the command has; the other two only dim. Three expressions | added by #984 |
| `ProofmeshFresh` · Keep it fresh | no watch can start here (the host gave no command), or a start or stop is in flight | the note beside the button is the host's sentence saying why no watch can start; in flight, only the dim, for one request. One expression | added by `feat-proofmesh-fresh` (#343) |
| `LaunchModal` · Code graph (Proofmesh) | Proofmesh is not offered for this launch: a container, `proofmesh` missing or not knowing the project, an agent that takes no server, or `mcp.json` already naming one `proofmesh` | the row's own note, drawn beneath the switch, says which. One expression | added by `feat-proofmesh-views` (#339) |
| `VerificationRecipe` · Read the recipe | the recipe is being read | the label reads "Reading the recipe from your Proofmesh…" for as long as it is. One expression | added by `feat-proofmesh-agents` (#344) |
| `VerificationRecipe` · Approve and run | a read, or the approval and run, is in flight | the label reads "Approving and running…" for as long as it is. One expression | added by `feat-proofmesh-agents` (#344) |
| `LaunchModal` · Launch agent, Cancel | the latest preview is pending or refused, or a launch attempt is in flight | the button draws the host refusal or pending sentence beside the disabled control and joins it with `aria-describedby`; Cancel says the attempt is still returning | Task 12: two expressions; the model, cost and isolation absences remain visible without hover |
| `OrbitSheet` · Check Orbit | doctor is already running for this sheet | the label beside it changes to "Checking Orbit…". One expression | added by `feat-orbit-018` (#113) |
| `OrbitSheet` · Launch with Orbit | doctor, run from the sheet, answered a failing check or a problem for the file shown | the first fix is drawn beside the button and joined with `aria-describedby`. One expression | added by `feat-orbit-018` (#113) |
| `ScfView` · Read | a read of SCF is returning | the label changes to "Asking scf-cli…". One expression | added by spec 042 (#143) |
| `ScfApproval` · the answers SCF offers | the answer pressed is on its way to SCF | the pressed one's label changes to "Sending to SCF…", and all of them go once SCF answered or its answer was not seen. One expression | added by spec 042 US4 (#143) |
| `StartScf` · Read SCF's board | a read of SCF is returning | the label changes to "Asking scf-cli…". One expression | added by spec 042 US4 (#143) |
| `StartScf` · Send and start in SCF, Close | the one request is on its way to SCF | the label changes to "Sending to SCF…", and Close waits for SCF's answer so it is not missed. Two expressions | added by spec 042 US4 (#143) |
| `ScfRunner` · Register | a request to SCF is on its way | the label changes to "Sending to SCF…". One expression | added by #328 |
| `ScfRunner` · Look at this run | the same | the label changes to "Asking SCF…". One expression | added by #328 |
| `ScfRunner` · List my runners in SCF | the same | the label changes to "Asking SCF…". One expression | added by #1071 |
| `ScfResult` · Ask SCF, Close | a request to SCF is on its way | the label changes to "Sending to SCF…", and Close waits for SCF's answer so it is not missed. Send to SCF and Give it back are not drawn meanwhile. Two expressions | added by #328 |
| `settings/integrations.tsx` · SCF Save | the URL and variable name are being saved | the label changes to "Saving…". One expression | added by spec 042 (#143) |
| `ThreadPanel` · `HandoffModal` Launch or Send | a send is returning, the box is empty, the host said the packet is used up (it may have gone, expired, or went with a forgotten Thread), or there is no destination (no profile and no running Thread that takes a prompt) | the button draws that sentence beside the disabled control and joins it with `aria-describedby`; Close stays live while a send returns, and the window says the send carries on | spec 028 stage 4: one expression |
| `HostProject` · an entry of a folder on a host, a search hit there | it is a pipe, a device or a link to nothing, or its name is not UTF-8, so no request could name it | "not a file Tervin can read", drawn on the row. `aria-disabled` and not `disabled`, so the row is still reached and read | spec 057 slice 2: two expressions |
| `PagePane` · Back, Forward | the page has nowhere to go that way | nothing beside it: it is dimmed and does nothing, as in any browser. `aria-disabled` and not `disabled`, so it is still reached and read | #1029: one expression for the four of the bar |
| `ConnectionsPanel` · every row, `Row.disabled` | a connection is opening | §4 | recorded |
| `ConnectionsPanel` · `name`, `rename`, `forget`, `history`, Attach as tabs, Detach | the same panel-wide flag: a connection is opening | §4, the same as the row each sits on. Six expressions where there used to be none, and nothing about the drawing changed: these controls were inside the row's own `<button>` and inherited its `disabled`, which is also why a screen reader announced them as part of the row's label rather than as controls. A button may not contain a button, so they are siblings now, and what they inherited they carry | recorded. The inheritance is made explicit rather than a new state |
| `ConnectionsPanel` · check | that host is being probed, or a connection is opening | the label becomes "checking…" for the first; §4 for the second, which is the condition every other control in the row is dim on and which used to arrive through the button this one sat inside | present |
| `ConnectionsPanel` · Start forwards, Stop | the same panel-wide flag as every other row: a connection is opening | §4. Listed apart from the `Row.disabled` group above only because a reader counting that group against the grep would come up two short: these two are the panel's only controls that act on a process rather than open one, and they are dim on the other rows' condition rather than on one of their own. Neither is dim while the forwards themselves start or stop: that call leaves `busy` alone, and a second press is answered by the registry's own "already running" refusal, which names the pid | recorded, added by spec 32.5 |
| `IntegrationsPanel` · `ConnectorRow` Save, Test connection | a save or a test of that row is returning | the label reads "Saving…" or "Testing…" for as long as it is; an edited name hides Test and says "Save NAME to test it.", and an edited or missing host hides it too. Two expressions | added by spec 015 (#110); the host by #842 |
| `ConnectionsPanel` · Open a shell that stays | the same panel-wide flag as every other row: a connection is opening | §4 | spec 057, one expression |
| `ConnectionsPanel` · tmux, beside a host | the same panel-wide flag as every other row: a connection is opening | §4 | #967, one expression |
| `ConnectionsPanel` · Open with mosh | the same panel-wide flag as every other row: a connection is opening | §4 | #1012, one expression |
| `ConnectionsPanel` · a Tailscale machine's row, Open by address, List machines | a connection is opening; for the button, `tailscale` is being asked | §4 for the row and its Open by address; List machines reads "Asking tailscale…" | #1012, three expressions |
| `TmuxSessions` · the new session's name and New session | the session is being started | the outcome is its tabs, or tmux's refusal in the row | #967, two expressions |
| `TmuxSessions` · Ask, Cancel, Attach as tabs | the host is being asked, or the session attached | Ask reads "Asking…" for as long as either runs | #967, three expressions |
| `KeptShells` · the sheet's folder, Show, Cancel, Open | the sheet is being read from this Mac's own ssh files, or the shell is being made on the host | Open's label reads that it is opening while the host is asked. The read contacts no host and has no word of its own: the sheet or the refusal it ends in is what is drawn | spec 057, four expressions |
| `KeptShells` · Reconnect, End, Forget | that one shell is being reached, ended or forgotten | Reconnect's label says it is reconnecting; while an End or a Forget returns the three are dim, and the row leaves the list or the answer is drawn under it | spec 057, three expressions |
| `TerminalPane` · Reconnect, on a pane whose host connection dropped | the same shell is being reached | the label says it is reconnecting | spec 057, one expression |
| `UsageSurface` · Run unknot diagnose | a diagnosis is in flight | the label says Unknot is running and recording a run in `.unknot/` | spec 021, one expression |
| `VerdictBar` · Read Unknot's proof bundle | the read is in flight | the button says “Reading Unknot's proof bundle…” | spec 021, one expression |
| `VerdictBar` · Approve over Unknot | anything Approve is dim on, or the note holding the reason is empty | the `Action` row's adjacent sentence names which | spec 021, one expression |
| `SpecFiles` · Write the Spec file and file proposed Tasks | a Specs operation is in flight, or the file list is still loading for Write | the adjacent sentence names the wait and each affected button points to it with `aria-describedby` | spec 021, two expressions |
| `AgentLetters` · Send and Discard on another agent's message | one of these messages is being sent or discarded, in any window; Send too while a prompt of the person's waits for that agent | a Send on its way reads "Sending…"; a waiting prompt is named beside the button | #1034, two expressions |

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

**The denominator moved on 2026-09-02 and this section did not.** §1's grep 5 now counts
420 distinct field names across the exported interfaces in `api.ts` where the last sweep
counted 391. The readership half has no written command, only the recipe in §1's comment
on that grep, so the 43 and the 42 below are the previous sweep's numbers and the
twenty-five names are its list. Neither was re-run here.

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
> `resume_id`, on its three interfaces (since spec 055 one of them, `ObservedThread.resume_id`,
> is read: a session snapshot names it on the pane it was seen in) · `TestSummary.runner` ·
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
sweep ran, and the last four rows are the re-run's, marked as such:

| Field | Where it should be drawn | Verdict |
|---|---|---|
| `SessionMetadata.mcp_servers` | the Bridge panel, which spec 21.8 builds | recorded — `Capabilities.mcp` is on the capability strip today, so what is *claimed* is honest; what is missing is the per-server detail |
| `SessionMetadata.slash_commands` | the menu a `/` opens in both composers | drawn since #987 — the Thread the prompt goes to, and only names that agent reported |
| `SessionMetadata.instruction_sources` | the project-instructions surface | recorded — `ProjectInstructions.tsx` reads the files itself; this is the runtime's own answer about which it loaded, and the two can differ. Worth reconciling in spec 24's documentation truth pass. |
| `SessionMetadata.runtime_version` | beside the model line | recorded |
| `PermissionState.denials` | the permission strip | recorded — the strip states who decides, which is the honesty claim; the list of refused actions is detail behind it |
| `Capabilities.subagents`, `image_input`, `model_selection`, `remote_execution`, `multi_turn` | the capability strip draws seven of the fifteen levels | recorded — the strip is bounded on purpose, and the eight it leaves out are read elsewhere or are not claims a reader acts on: `concurrent_turns` decides whether the composer holds a prompt, `hooks` is the hook strip beside it, `interrupt` is the Interrupt button's existence. Nothing here is claimed falsely; it is claimed in fewer places than it is modelled. |
| `ContextBundle.files_touched`, `refusals`, `omissions`, `last_message` | the handoff preview | recorded — the handoff prompt is composed in Rust and shown verbatim in the composer, which is the honest rendering; these are the structured form of the same content |
| `BlockFilter.cwd_prefix`, `command_contains` | the Blocks filter row | recorded — request fields with no control, not answers with no drawing |
| `BlockSummary.warning_count` | the Block row, beside the errors chip | fixed here, in 20.1's re-run — see above |
| `MacosStatus.on_macos`, `platform` | the macOS section's heading | recorded — `not_applicable` is the field that is drawn, and it is a sentence the host composes *with the platform name in it*: "This build is running on linux…". These two are that sentence's ingredients, and a second rendering from them would be the webview restating a claim Rust has already made in words. Only `on_macos` is what the name scan flags; `platform` is a name common enough elsewhere in the tree that the scan calls it read, and it is not. |
| `ApprovalResolved.requestId` | nowhere, and that is the design | recorded — the handler for `rules://resolved` re-reads the whole pending set rather than removing the row it names, because an outcome can do more to that set than close one request: a scope wider than `once` leaves a grant behind. The two fields it *does* read are the ones that say something happened — `notice` reaches the rail, `result` triggers the re-read. A name the scan calls read, since `requestId` is a parameter across the store. |
| `ReplayBoundary.bytes`, `pane_id` | the reattach notice | recorded — the notice is written from `missing`, which is the daemon's own sentence about a shortfall, and `null` there is the claim that nothing was lost. A byte count beside it would answer a question nobody reading a restored screen is asking, and the pane id is already the channel the boundary arrived on. Both look read to the scan; neither is. |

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

28 timers and 10 `requestAnimationFrame` calls, as of the 2026-09-02 re-sweep. The
question for each is whether the delay is perceptible and, if it is, whether the
interface accounts for it.

**The table below was written against 22 and 9, and has not been re-read.** Four files
the grep now returns are absent from it: `FileExplorer`, `DebugSurface`,
`ConnectionsPanel` and `app.harness.tsx`, the last being the test harness, which sits
inside `ui/src` without a `.test.` in its name and so is counted. A fifth, `TasksSurface`,
went with the surface in phase 2b.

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
| `useHistory`: 140 ms, `PromptHistory`: 140 ms, `UniversalSearch`: 140 ms | query debounce. `UniversalSearch` sets `searching` before the timer and draws it | present |
| `UniversalSearch`: the text of files and of open terminals | results are drawn as they come, the count says "so far", the group says how many files have been read, and Stop is beside "Searching…". An end before everything was read says which: Stop, the number of matches, or time | present. A count and no bar: nobody knows how many files a walk will find |
| `ContextInspector` — 200 ms output settle | the wait before a selected Block's full output is read, and the reason a keyboard walk down History costs one read rather than one per row. The number is read off the key repeat rather than chosen: macOS repeats a held arrow every 15 ms at its fastest and every ~90 ms by default, so the window has to clear 90 to coalesce a held `ArrowDown`, and has to stay under about a quarter-second or a pointer click's answer stops reading as the answer to the press | added here — nothing is hidden by the delay: §4's row above has what the box says while it elapses |
| `Triggers` — pattern check debounce | the field shows the engine's answer, and distinguishes "the pattern did not compile" from "Tervin could not put it to the engine" | present |
| `useAgents`, `BlocksPanel` · elapsed-time tickers | what ticks is how long it has been going, because neither ticker's producer can be asked how far through it is. A Block's row is the one place a number appears beside the ticker, and it is not the ticker's: a program speaking OSC 9;4 states its own percentage, and `BlocksPanel` draws it as `42%` with the program named in the title. Still not a bar and still not a spinner, §8 | present |
| `TerminalPane` — bell pulse | restarted rather than stacked | present |
| `TerminalPane` — stored command | *offered* at the first prompt mark, or after the prompt wait expires, naming the pane and the command, and typed only when the person takes the offer, because no prompt mark proves the shell wrote it (#317) and Tervin cannot tell a `$` from a `Password:` | present |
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
- **No progress bar over work in flight.** Not for a background task, not for a Block, not
  for an agent turn. The refusal has not moved since this list was written; the argument for
  it has, and the argument is the part that has to survive a reader who objects to it. What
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

  **A program may also say what state it is in, and that is its claim too.** Spec 039 taught
  the scanner OSC 7501, the Program Status Protocol: a program reports that it is idle,
  working, done, blocked on input or failed, and the pane holds the report through
  `applyProgramStatusChange` for as long as it stands. Tervin shows what a program reports
  about itself and cannot confirm it. So the label is the state's word with "reported by the
  program" written beside it on the tab, on the pane's head and in the pane's spoken name,
  from one function (`a_reported_status_is_drawn_with_the_words_reported_by_the_program`),
  and it is plain text for every state: no loop and no glow, because motion on the chrome is
  Tervin saying something is live and Tervin has observed nothing
  (`no_glow_and_no_loop_is_drawn_for_a_report_that_is_not_working`). It changes no Thread
  (`a_reported_status_changes_no_thread_state`). A report of `blocked` is the one that does
  more than read: it makes the pane one that wants you, with its own glyph and its own
  sentence on the tab, "A program in this tab says it is waiting for input". The claim ends
  when the program replaces or withdraws it, when the pane's process ends, when the window
  loses the supervisor holding the pane, and, for `working`, `blocked` and `idle`, when the
  shell draws its next prompt, which is how a program that was killed stops being believed
  (`a_shell_prompt_ends_working_blocked_and_idle_and_leaves_done_and_error`). That last needs
  shell integration; without it a killed program's report stands until the pane's process
  ends. No capability row and no Settings row describes this, because there is nothing to
  switch: it raises no banner and sends nothing.

  **This entry said "anywhere", then allowed one exception, and the exception is gone.** No
  bar may be drawn over work in flight, in any voice, from any of the three sources above.
  The Glow library had a criteria meter, `Bar`, which drew acceptance criteria met against
  acceptance criteria written, both halves typed into a spec by a person; it was the one
  legitimate denominator in the product, and it was deleted with the Glow library in spec
  048 phase 8. Nothing draws a criteria meter now: a Board card states its criteria as a
  count in words. `no_component_outside_the_criteria_meter_renders_a_bar_element` keeps its
  name and is the scan, over every file in `ui/src`, and a file allowed to draw a bar is a
  decision somebody makes in this document rather than in a commit.

  **One file may state a current value, and it is not a bar.** `Timeline` in
  `ui/src/design/tervin/Timeline.tsx` draws a playhead over a recorded run, and a playhead is a
  `role="slider"`, which cannot exist without the attribute that states its current value.
  That attribute is one of the four the scan looks for, so the exemption is written per
  attribute rather than per file: `Timeline` may state a slider's value and may not draw a
  progress bar, a `<progress>` or a `<meter>`, and a scan that exempted the whole file would
  have licensed all four.

  What earns it is the relationship the number describes. Everything this entry refuses is
  Tervin narrating somebody else's work: an estimate of when a command will finish, a
  program's own percentage in Tervin's geometry, a count with no total drawn as though it
  had one. A playhead is the reader's own hand. The value is a position they set by
  dragging, moving it undoes nothing and predicts nothing, and what changes is which moment
  of a run that already happened the graph beside it renders. Refusing the attribute would
  have left the one scrub control in the product unreachable from a screen reader and
  changed nothing about the claim this section makes.

## Further reading

- [`DESIGN.md`](./DESIGN.md) — the instant rejects this list enforces one of
- The handoff note, cut from the tree in `71111ef`: the bug class, and the six times it
  was fixed one at a time. The header has the command to read it
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — why the store is the only place a transition can be observed from
- `ui/src/components/indication.dom.test.tsx` — the evidence for every "fixed here" this
  sweep wrote. A row added by a later slice names its own test here; the alternative is a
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
  out identically, a track needs no role to be one. The refusal is a claim about `ui/src`
  rather than about one row, and
  `no_component_outside_the_criteria_meter_renders_a_bar_element` is what holds it, together
  with the one named exemption §8 argues for and the assertion beside it that the exempt
  file still writes the thing its entry was written for. Its own evidence is
  `ui/src/design/tervin/timeline.dom.test.tsx`'s
  `is_a_slider_that_reports_where_the_reader_put_it` for the playhead. The criteria meter's
  evidence went with the meter.
  Where the number's own behaviour is covered, from the event through the tab to the row,
  is `ui/src/app.progress.dom.test.tsx`.
