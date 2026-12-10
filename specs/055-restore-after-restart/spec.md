# Feature Specification: Restore after a restart

**Feature Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`, which holds the redesign and waves 0 to 3)
**Created**: 2026-11-17
**Status**: Built in part and merged without the seal, by the owner's decision of 2026-12-10 ("The owner's decisions, 2026-12-10", below). In: FR-001, FR-002 (without the saved time), FR-003, FR-005, and for #334 the offer that types the resume command (Q2, option b). Deferred until the owner reopens them: FR-006, FR-007 and FR-008 (the Keychain seal, the schema it needs, and `scrollback_load`'s answer), with FR-013, which only they need; saved output stays unencrypted, and SECURITY.md says so. Deferred at round 2: the automatic resume of Threads (US5, FR-009, FR-010, SC-004); D2 stays recorded as the requirement for a later spec. What each standing review finding belongs to is in plan.md, "The standing findings, 2026-12-10". Not done: the measurement T010. The Context below is the tree at `d46bfe69`, before this spec.
**Input**: Owner, 2026-11-17: "my machine randomly restarted ... cmux auto resumed all my sessions and nothing was lost, love it can you add it to tervin"

Companion documents: [plan.md](plan.md) and [tasks.md](tasks.md). The round 1 review briefs are `docs/superpowers/plans/2026-11-17-055-review-brief-*.txt` and their records are under [reviews/](reviews/); the round 2 briefs are `docs/superpowers/plans/2026-11-19-055-review-brief-*-round2.txt` and the round 3 briefs `docs/superpowers/plans/2026-11-19-055-review-brief-*-round3.txt`.

## The owner's decisions, 2026-11-17

Recorded as the owner's, not this spec's.

- **D1. Scrollback is saved Keychain-encrypted.** Each pane's last N lines are encrypted with a key held in the macOS Keychain. They are restored greyed out and marked as from before the restart, and they never leave the machine. N and the size bound are argued below (FR-004).
- **D2. Agent Threads resume automatically.** Each Thread is relaunched with its own resume id, so the conversation is back and idle. A line says that a turn in progress was not continued. Nothing is sent to the agent until the person types.

  *D2 is not built in 055 (2026-11-19, after round 2 of the IPC review).* The decision stands as the owner's and is the requirement for a later spec. Round 1 narrowed the resume to idle Claude Code Threads started from the composer; round 2 found that even that route can start a turn before anyone types (a `SessionStart` hook's `initialUserMessage`, a deferred tool recorded as a finished turn), cannot tell from what it persists that the session was between turns, and can report a session idle that never answered `initialize` (`reviews/ipc-round2.md`). The reviewer's smallest path was to take the route out, and it is out (US5). Round 1's and round 2's IPC findings, I1 to I12 in plan.md, are the later spec's starting list.

  *What a restart does for a Thread, after 055 exactly as before it* (read from the tree at this branch's head). A Thread Tervin launched runs its agent as a child of the window, so the agent process ends with the window's process, and nothing starts it again (`docs/ARCHITECTURE.md:562-564`). At the next launch the Deck reads the 60 most recent Threads from the database (`threads_recent`, `crates/tervin-app/src/commands.rs:4809-4816`; `loadRecentThreads`, `ui/src/lib/store.ts:5586-5650`) as records with no session behind them (`storedOnly`). A row whose stored state was done or failed reads as that; any other reads "did not survive the restart · was {doing}" and groups under idle or unknown (`storedDeckState`, `store.ts:4851-4854`; `ui/src/lib/strings.ts:804`). Opening one reads its stored timeline (`openStoredThread`, `store.ts:8203-`). It is not a mention or handoff target and has no stop control, because nothing can be delivered to it (`ui/src/surfaces/terminal/useComposer.ts:518-528`, `ui/src/components/ThreadPanel.tsx:2630-2637`, `ui/src/surfaces/agents/useAgents.ts:670-673`), and it can be forgotten (`useAgents.ts:590-597`). The launch path does not write the agent's session id into the row's `resume_id` (round 1's I3), and no window code passes a resume id to a launch (`ui/src/screens.tsx:573`). Nothing is sent to any agent, and nothing in the window continues the conversation.

## The owner's decisions, 2026-12-10

Recorded on #347 and #334.

- **The built half merges without the seal.** D1 waits with FR-006 to FR-008: saved output stays unencrypted in the local database, as it was before 055, and is now also saved every 30 seconds. SECURITY.md says both in the branch that merges it.
- **Q1 falls with the seal.** It comes back if the seal does.
- **Q2 is option (b)**: the pane offers a button that types the resume command and waits for Return.
- **Q3 to Q5 keep their defaults.**

D1 reverses a decision SECURITY.md records in its own words: "**What it decides elsewhere: there is no Keychain.** Keychain item ACLs bind to the application's code signature, so unsigned, with an ad-hoc signature that changes on every rebuild, a stored item either re-prompts on every launch or becomes unreadable" (`SECURITY.md:768-782`; the same in `crates/tervin-app/src/macos.rs:448-456` and `docs/AGENTS.md:267-268`). That cost is real for this owner, who builds from source, and it is Q1 below. It is also, since 2026-12-10, deferred: no Keychain item is written, and SECURITY.md's paragraph stands. The three documents change in the commit that first writes a Keychain item, because `SECURITY.md:782` says it "will not describe a Keychain Tervin does not write to".

## Context

Every sentence in this section is true of the tree at `d46bfe69`. A window restart and a reboot differ in one thing only: whether a pane supervisor is still running. The daemon is opt-in and Tervin never starts one (`docs/ARCHITECTURE.md:458-464`), and nothing registers it with launchd, so after a reboot there is none and every pane is in the no-daemon case. Agent Threads Tervin launched are children of the window, so for them a window restart and a reboot are the same event (`docs/ARCHITECTURE.md:563-565`).

**What a relaunch already brings back.**

| What | Where |
|---|---|
| Restore is a setting, on by default | `appearance.restoreSession`, `ui/src/lib/store.ts:1164`, default `:1413` |
| Tabs, the split tree, ratios, the focused pane and tab, a zoom, each pane's directory, program, args, environment, profile and typed name | `SessionSnapshot`, `buildSnapshot`, `parseSnapshot`, `planRestore`, `ui/src/lib/session.ts:86-489`; `restoreSession`, `store.ts:5641-5703`; the restore call, `ui/src/App.tsx:607-638` |
| One window. "Windows" in the request is that window and its tabs; a second window is not built (`docs/ARCHITECTURE.md:569-574`) | `specs/051-pane-layouts/spec.md:60` |
| Each pane's visible history, up to 2,000 lines (`serialisePane`, `ui/src/components/TerminalPane.tsx:2107`) and 256 KiB (`MAX_SCROLLBACK_BYTES`, `crates/block-engine/src/store.rs:2258`), trimmed from the front | `pane_scrollback`, `store.rs:474-489`; `save_scrollback` `:2265`, `load_scrollback` `:2303`; IPC `scrollback_save`, `scrollback_load`, `scrollback_retain`, `crates/tervin-app/src/commands.rs:8082-8173` |
| A pane at a password prompt is not saved, twice: the window skips it and the host refuses it | `store.ts:5440-5455`; `save_scrollback`, `commands.rs:8112-8136` |
| Restored output is written to xterm and never through the PTY, so it builds no Block | `restoreScrollback`, `TerminalPane.tsx:3885-3910` |
| One line under it: "restored from your last session; nothing above is running" | `replayedBanner`, `TerminalPane.tsx:2178-2180`, held word for word by `keeps_the_old_line_word_for_word_for_a_pane_that_could_not_be_taken_back` (`ui/src/components/terminal-restore-copy.dom.test.tsx:199`) |
| With a daemon: per pane, the supervisor's own replay and "reattached; the session that wrote the output above is still running", and no saved copy on top | `attachPty`, `takeBackSession`, `TerminalPane.tsx:3923-4038`; `startPane`, `:4221-4243` |
| Agent Threads read back from the database, marked "did not survive the restart · was {doing}" | `loadRecentThreads`, `store.ts:5571-5639` (`interruptedByRestart`, `:5624-5626`); `ui/src/lib/strings.ts:804-806` |
| Each adapter's resume: Claude Code `--resume <id>` (`crates/agent-runtime/src/claude/mod.rs:464-466`, capability `Supported` `:308`); Codex `thread/resume` in the directory it ran in, `thread/fork` anywhere else (`codex/app_server.rs:674-710`, `Supported` `codex/runtime.rs:247`; spec 027 US4.3, observed on codex-cli 0.169.0, `docs/AGENTS.md:58-65`); ACP only for an agent that declares `loadSession` (`acp/mod.rs:257-260`, `Partial`); Muse `session/resume`, unobserved (`muse/mod.rs:151-153`) and Muse not launchable (`docs/AGENTS.md`, "Muse Code"); a local model cannot (`local/mod.rs:401-404`, `Unsupported`: "The conversation lives in Tervin, not on the server") | `AgentRuntime::resume`, `crates/agent-runtime/src/runtime.rs:771` |
| A Thread's `resume_id` is stored on its row | `Thread.resume_id`, `crates/tervin-core/src/thread.rs:164-165`; `threads.resume_id`, `store.rs:442-450` |

**What a restart loses, and why.**

- **G1. Output written since the last layout change.** The snapshot and every pane's output are written when the layout changes (debounced 1,200 ms) and when the window hides or closes, and "ordinary terminal output never triggers a save" (`App.tsx:910-956`). A kernel panic, a power loss or a forced restart delivers none of those events, and the host's `RunEvent::Exit` handler saves nothing (`crates/tervin-app/src/lib.rs:1370-1378`). After one, a pane's restored screen is as old as the last split, `cd` or tab change, which can be hours. Whether macOS's own restart (the Apple menu, a software update) lets the webview's `pagehide` or `window://hidden` run before the process ends has not been observed.
- **G2. Every pane an agent was seen in.** `buildSnapshot` keeps a pane only if `!pane.threadId` (`session.ts:249`). Its comment and its test call that "a pane hosting an agent Tervin launched" (`ui/src/lib/session.test.ts:80`), but the only writer of `Pane.threadId` is `observeThread` (`store.ts:7908`), which marks the pane a person typed `claude` into themselves (`crates/tervin-app/src/pane_agents.rs:1-7`), and nothing clears it when the agent exits. So every pane Claude Code ran in, once, is gone after any relaunch: its tab loses it, its directory and output are not saved, and with a daemon holding the pane the snapshot carries no `backendId` for it, so the window never asks for that live session back. This is the gap closest to what the owner saw cmux do.
- **G3. Saved output is plaintext.** `pane_scrollback.body` is `TEXT NOT NULL` (`store.rs:486`), in the same file as Blocks. `restoreClaim` says so in Settings (`session.ts:71-73`).
- **G4. Restored output looks live.** It is written in its original colours; only the line under it is dim (`paneNote`, `TerminalPane.tsx:2165-2167`). The line names no time and does not say that the prompt below it is a new shell.
- **G5. No Thread can be continued.** `ThreadStartRequest.resume_id` exists (`ui/src/lib/api.ts:2676`) and no window code sets it (`ui/src/screens.tsx:573` writes `null`). It would not continue a Thread anyway: `start_thread_agent` mints a new `ThreadId` and places a new worktree for it (`commands.rs:5140-5170`), so a resume through `thread_start` is a second Thread in a second checkout, which Codex treats as a fork (`app_server.rs:702`). A Thread row also records no profile id (`thread.rs:146-174`), so nothing says which profile to resume it with.
- **G6. Being opened at all.** After a restart Tervin runs again only if macOS reopens it ("Reopen windows when logging back in") or the person does. Tervin registers no login item.

**What cmux does**, from spec 051's research (cmux 0.65.2, `specs/051-pane-layouts/research.md:178`): layout, directories, scrollback "best effort" and browser state are restored; live processes are not; "a resume command runs automatically only when trusted"; secret-looking environment keys are dropped. That last row is how an agent in a cmux pane comes back, and it is Q2 here.

## User Scenarios & Testing

### User Story 1 - The arrangement comes back after a restart, every pane a new shell that says so (Priority: P1) MVP

**Why this priority**: it is the request. Most of it is built; what is missing is G2, and a pane that says what it is.

**Independent Test**: `ui/src/lib/session.test.ts` (pure); `ui/src/components/terminal-restore-copy.dom.test.tsx` (a real xterm, the PTY boundary stubbed as that file already stubs it); `tests/e2e/persistence.e2e.ts` in the real window with a real shell.

**Acceptance Scenarios**:

1. **Given** a tab of three panes in which Claude Code was seen in one, **When** Tervin is relaunched with no daemon, **Then** all three panes come back in their directories, with their saved output, each with a new shell.
2. **Given** the same with a daemon still holding the three sessions, **Then** all three are asked for back, and the one Claude Code is still running in comes back live with "reattached" under the daemon's replay, as any other pane does.
3. **Given** a pane that got a new shell, **Then** under its restored output it says "restored from your last session; nothing above is running", unchanged, and below that "a new shell, started HH:MM after Tervin restarted", with the local time the shell was started. A pane restored with a program (an SSH pane) says it started that program again instead of a shell.
4. **Given** a pane with no saved output, **Then** it still says it is a new shell, with the time, and says nothing about output above it.
5. **Given** a command that was running before the restart, **Then** it is not run again, and no Block is made from the restored output; Blocks recorded before the restart keep the status they had.

### User Story 2 - Output written up to shortly before an unclean restart is kept (Priority: P1)

**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx` or a sibling dom test with a real xterm; the real window cannot be power-cycled by a test, which tasks.md says.

**Acceptance Scenarios**:

1. **Given** a pane that printed output and no layout change since, **When** the checkpoint runs, **Then** that pane's output is saved.
2. **Given** a pane that printed nothing since the last checkpoint, **Then** the checkpoint does not rewrite its row.
3. **Given** a pane at a password prompt, **Then** the checkpoint saves nothing for it, as every other save already does not.
4. **Given** restore switched off, **Then** the checkpoint writes nothing.

### User Story 3 - The restore copy of a pane's output is sealed with a key in the Keychain, and never written in plaintext (Priority: P1) — DEFERRED, 2026-12-10

**DEFERRED by the owner's decision of 2026-12-10**, until the owner reopens it. Nothing below is built, and what is true instead is in SECURITY.md, "Data handling". The scenarios stay as the record of what three rounds reviewed.

**Independent Test**: `crates/tervin-app/tests/` against a real Keychain item in a throwaway file keychain made for the test (feasibility observed on this machine, plan.md "Testing"); the raw database file and its WAL read back as bytes.

**Acceptance Scenarios**:

1. **Given** a screen saved for restore through the save route, with no command run (so no Block holds it), **Then** it loads back, and neither the database file nor its WAL contains it in plaintext; the row holds a nonce and a ciphertext. This is a claim about the restore copy only: Blocks, the layout and each row's metadata are plaintext, as before.
2. **Given** the key in the Keychain, **When** Tervin relaunches, **Then** the output is opened and drawn as US4 says.
3. **Given** the key cannot be read, for any reason (the item is not found while sealed rows exist, the person pressed Deny, the keychain is locked and stays locked, its volume is unavailable, no login keychain is at its path), **Then** every sealed row inside the history retention is kept (a row older than the retention is pruned at startup, as every saved row is, whether or not the key can be read), no key is made, no output is saved for the rest of this run, the layout is still saved with each pane naming the row it came from (FR-013), and each restored pane and Settings say why, in macOS's words where macOS gave a status, once. Nothing is written in plaintext instead. Nothing recovers from this by itself, and no control is promised as a reset.
4. **Given** no sealed row and no key, **Then** the first save makes one key; two saves at once make one key between them, and a second Tervin process minting at the same moment reads the first one's key rather than replacing it.
5. **Given** restore switched off, **Then** each save while it stays off attempts a clear, and each clear that succeeds deletes the sealed rows present at that moment. Settings reports the result it got, the time of a clear that succeeded or the error of one that failed, and says nothing was deleted before it has a result. A row that a save already on its way writes after a clear stays until a later clear succeeds; switching Restore back on before a clear succeeds deletes nothing. The key item is not deleted; Settings says Tervin never deletes it and that, if one was made, it stays in the login keychain.
6. **Given** a database an earlier build wrote plaintext output into, **When** this build opens it, **Then** those rows are deleted and no build, this one or an earlier one already running or started later, can insert one again. A pane that receives a new shell restores without that output and says only that it is a new shell (US1 AS4); a pane a supervisor hands back keeps its existing wording. Settings' restore row says that output saved before the seal was deleted as rows, and that its bytes can remain in the database file and its WAL until SQLite reuses the space.

### User Story 4 - Restored output reads as old (Priority: P2)

**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx`, reading the classes xterm's DOM renderer puts on each cell.

**Acceptance Scenarios**:

1. **Given** saved output that set its own colours and reset them (`ESC[31m`, `ESC[0m`, `ESC[22m`), **Then** every cell of it is drawn faint, colours kept.
2. **Given** the new shell's first output, **Then** it is not faint.
3. **Given** a line saying when the output was saved, **Then** the time is the row's own `saved_at`, not the snapshot's, because a pane held at a password prompt keeps an older row (`commands.rs:8108-8111`). DEFERRED with FR-008, because `scrollback_load` returns no time today.

### User Story 5 - Agent Threads resume after a restart (D2) — DEFERRED out of 055

**DEFERRED: section 7 left 055 at round 2 (`reviews/ipc-round2.md`); D2 is the requirement for its replacement, the owner decides when.** The route round 2 reviewed, `threads_resume_after_restart` and everything only it needed (the launch record, eligibility, the session-id and permission-mode writes, the Deck's registration of a resumed Thread), is not built and is not in this spec's design. Its text is at `16ba679f` (plan.md §7, this story's nine scenarios), and its findings, I1 to I12 in plan.md, are where a later spec starts. In 055 every Thread comes back after a restart as it did before 055 (D2 above, "What a restart does for a Thread").

### User Story 6 - A pane an agent was seen in names the session and how to continue it (Priority: P2)

**Independent Test**: `ui/src/lib/session.test.ts`; `ui/src/components/terminal-restore-copy.dom.test.tsx`.

**Acceptance Scenarios**:

1. **Given** a pane in which Claude Code session `S` was seen, **When** it is restored with a new shell, **Then** it says a Claude Code session was seen there before the restart and was not continued, and names `claude --resume S` as the command that continues it, and a toast offers a button that types that command at the new shell's prompt with no Return (Q2, option b). Nothing is typed without the press and nothing is sent without the person's Return. A pane that was remote is the exception: the session is on the other machine and the new shell is not, so the pane names the session and neither names nor offers a command (#409).
2. **Given** an agent other than Claude Code, **Then** the pane names the agent and the session id and names no command, because no other agent's command has been observed here.
3. **Given** a session id or an agent name that is not a short run of letters, digits, `.`, `_` and `-`, or that begins with `-` (which the command would hand to the CLI as a flag), **Then** it is not saved and not written to the terminal: it arrived in an OSC payload from a program in the pane and the line is written into a terminal.
4. **Given** the pane reattached live through a daemon, **Then** no such line is drawn: the agent may still be running there.

### User Story 7 - A window restart with a daemon is unchanged (Priority: P3)

**Independent Test**: the existing `terminal-restore-copy.dom.test.tsx` mixed-restore claims, `tests/e2e/reattach.e2e.ts`, `crates/tervin-app/tests/supervisor_choice.rs`.

**Acceptance Scenarios**:

1. **Given** a mixed restore, **Then** each pane is decided on its own supervisor's answer, exactly as today, and only a pane that got a new shell draws US1's and US4's lines.

### Edge Cases

- A pane restored, never touched, and restored again keeps its row: its output key is inherited across any number of restarts (FR-013), where today `scrollbackRetain` holds one generation of restore keys (`store.ts:5482-5496`). The agent line of US6 is not carried into a second restart: the restored pane has no `threadId`.
- A row whose program differs from the pane's is not restored (`load_scrollback`, `store.rs:2303-2316`), sealed or not.
- A restored row trimmed from the front can start inside an escape sequence; the faint rewrite must not turn a fragment into a different sequence.
- A private-mode CSI ending in `m` (`ESC[>4;2m`, XTMODKEYS) is not SGR and is left alone.
- The quick terminal's pane is not in a snapshot today and is not here.
- A tmux control-mode pane is still left out (`session.ts:249`), for the reason its comment gives.
- History retention prunes sealed rows by age at startup as it prunes plaintext ones (`state.rs:1202-1206`), whether or not the key can be read that run.
- A snapshot can name one output key for two panes (`(id A, outputKey B)` beside `(id B, outputKey B)`, or a pane whose own id is another's output key). Within one restore the first pane in the plan keeps the key and a later one gets a fresh key and no saved output (FR-013).

## Requirements

### Functional Requirements

- **FR-001**: `buildSnapshot` keeps every pane but a tmux control-mode pane. A pane in which an agent was observed is kept like any other and records `agentSession: { runtimeId, sessionId }` from its Thread, each validated against `^[A-Za-z0-9._][A-Za-z0-9._-]{0,127}$` on save and on read, and dropped otherwise. The restored pane has no `threadId`, so its new shell's Blocks are the person's. Such a pane comes back as a plain shell, never as its saved program and arguments, which can be `claude --resume <id> "<prompt>"` (T040, IPC round 3 I9): the snapshot keeps them only as `heldCommand`, which no restore runs, whether or not the session could be named (T042, #435), and a pane saved as remote is remote no longer once its local shell has started (#409). A pane a supervisor still holds is handed back as before.
- **FR-002**: A pane that got a new shell (no supervisor handed it back) writes, below any restored output and its existing line, one line naming the new shell or program and the local time it was started, and, for an observed agent, US6's line. The existing `replayedBanner` text is unchanged.
- **FR-003**: Restored output is written faint: dim is in force at its start and re-asserted after every SGR inside it, and reset after it. Nothing in it reaches the PTY or a `BlockBuilder`.
- **FR-004**: **N = 2,000 lines and the bound is 256 KiB of serialised output per pane, both kept from today.** 2,000 lines is about forty screens of a fifty-row pane: what you were doing, not the whole day, which Blocks keep. Colourised output reaches 256 KiB before 2,000 lines (2,000 eighty-column lines are 160 KB before a single SGR), so the byte bound is the one that binds, and it bounds the launch: twelve panes read and open at most 3 MiB. Sealing adds a 12-byte nonce and a 16-byte tag to a row. Raising either multiplies both the launch read and the checkpoint's writes (FR-005), and nobody has asked for more.
- **FR-005**: While restore is on, every pane that wrote output since the last checkpoint is saved every **30 seconds**, through the existing `saveSession` and `scrollback_save`, and no other pane's row is rewritten. 30 s bounds what an unclean restart loses to half a minute of output. It bounds the writes to 256 KiB per pane with new output per 30 s: one pane streaming a log continuously is at most about 30 MB an hour; nothing is written for an idle pane. Serialising a 2,000-line pane on the window's thread costs time that has not been measured (T010). Output saved this way is unencrypted (FR-006 is deferred).
- **FR-006**: DEFERRED by the owner, 2026-12-10, until the owner reopens it (#347); not built. Was: The restore copy of a pane's output is sealed in the host before it reaches the store, with AES-256-GCM (`ring`, already in `Cargo.lock` through `rustls`) under a 256-bit key generated with `getrandom`, a random 96-bit nonce per seal and the full tag, and as associated data a versioned, length-prefixed encoding of the pane's output key and its program, with a tag for a program present or absent. The key is one generic-password item with a fixed account in the login keychain, which the host opens by its path under the user's home directory and the read and the add name explicitly, through `objc2-security` (already in `Cargo.lock`); with no login keychain at that path the run saves and opens no output and says so. It is minted only when no sealed row exists, by an add that never replaces an item; lookup and mint are serialised in the host. Any failure to read it mints nothing, saves no output for the rest of the run, and deletes no row; rows older than the history retention are pruned at startup as before. Tervin never deletes the item. No code path writes the restore copy to disk unsealed, and none falls back to plaintext.
- **FR-007**: DEFERRED by the owner, 2026-12-10, until the owner reopens it (#347); not built. Was: The workspace database stays at schema 2. Its additive batch gains the sealed table, its `saved_at` index, and a trigger that aborts every insert into the old `pane_scrollback`; the same transaction deletes every row left in `pane_scrollback`, on every open. Nothing is claimed about bytes earlier builds left in free pages or the WAL, and no step is named that removes them.
- **FR-008**: DEFERRED by the owner, 2026-12-10, until the owner reopens it (#347); not built. Was: `scrollback_load` answers with the row's `saved_at` and, when a row exists and could not be opened, why; the window's line uses both.
- **FR-009**: DEFERRED: section 7 left 055 at round 2 (`reviews/ipc-round2.md`); D2 is the requirement for its replacement, the owner decides when. (It was `threads_resume_after_restart()`, the command that relaunched qualifying Threads.) 055 registers no new IPC command.
- **FR-010**: DEFERRED, as FR-009. (It was the launch record and the writes that decided which Threads qualify.) The snapshot records no Threads, and no Thread row gains a field.
- **FR-011**: No change to the PTY, the daemon or its protocol, the OSC scanner, Block capture, the shell-integration hooks, the rules engine, the approvals path, the ledger, the `threads` table's columns, or any adapter in `agent-runtime`. The live handback is untouched.
- **FR-012**: Nothing in this feature sends anything off the machine, and nothing is submitted to a pane. Nothing is typed into one without the person pressing the offer's button (Q2, option b), and the Return is theirs.
- **FR-013**: DEFERRED with FR-006, which is what needs it; not built. A restored pane saves under its own new id. Was: A pane's saved output is kept under its output key, which a restored pane inherits from the pane it replaces, so a launch that saves no output still writes a layout whose panes name the rows they came from. Within one restore, a pane whose output key an earlier pane in the same plan already took is given a fresh key and restores no output, so no two panes share a row. A committed layout carries no output key.

### Key Entities

- **SavedPane** (existing): gains `agentSession?: { runtimeId, sessionId }` (built) and `outputKey?: string` (FR-013, deferred).
- **SessionSnapshot** (existing): unchanged apart from its panes. It records no Threads.
- **SealedScrollback** (deferred): `pane_key` (the output key), `saved_at`, `program`, `cwd`, `nonce`, `sealed`.
- **ScrollbackKey** (deferred): 32 bytes in one Keychain item in the login keychain, service `dev.tervin.app.scrollback`, account `restore-key`. Nothing about it is in the database.
- **Thread** (existing): unchanged in 055 (FR-010 is deferred).

## Success Criteria

- **SC-001**: In the real window, a tab of panes one of which ran an agent comes back whole after a relaunch with no daemon, each pane in its directory, each saying it is a new shell with a time.
- **SC-002**: DEFERRED with the seal. After a marker is saved through the restore route with no command run, and loaded back, it is found in neither the database file nor its WAL (`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`).
- **SC-003**: Every cell of restored output is faint and no cell of the new shell's output is.
- **SC-004**: DEFERRED with US5. In 055 no Thread is relaunched after a restart, so nothing is sent to any agent by one.

## Not claimed

The entries about a sealed row, the key or the login keychain describe the deferred seal (FR-006 to FR-008) and nothing in the tree.

- **A saved program runs on a restore unless its words name an agent (#434).** An SSH pane, or one opened from a profile that names a program, starts it again, as before 055, and says so (FR-002). One whose command names an agent comes back as a shell, and the command is offered at its prompt: the agents Tervin ships an integration for, and every binary in `agents.toml`. If the window cannot ask the host, or that file is there and cannot be read, no saved program runs; one held for that alone is asked about again at the next launch, and run in the directory it was saved with where no supervisor hands its pane back (#484, #489). The default terminal profile's pane in a window with nothing to restore is held the same way (#487). One whose words hold a quote or a backslash is held and not offered. Read: the program by name or path, and every word after it, so `env`, `npx`, `sudo`, `tmux new-session`, `docker run`, `sh -c "…"`, `ssh host …` and `ssh -o RemoteCommand=…` are covered. An `env` that splits a string with a backslash in its command is held unread. Not seen: a script or an alias under another name, `$AGENT`, `node cli.js`, a `RemoteCommand` in `~/.ssh/config`, a shell's own startup files. A word that only looks like an agent (`nvim codex`) costs a press.
- **An SSH pane an agent was seen in is not connected again by a restore.** It comes back as a local shell, and its command is kept in the snapshot without being run. A pane a supervisor hands back keeps running, and Reconnect after it ends shows that command and runs it (#435). A snapshot from before that has no command, so the pane says it cannot reconnect.
- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
- **A sealed row protects the restore body in a copy of the database, and less than that against this login.** A copy of the database alone reveals each row's metadata and every other plaintext table; opening a sealed restore body needs the usable key. A backup or a migration can carry the keychain with it. A process running as the person, with the keychain unlocked, can ask for the key; macOS can prompt a caller it does not trust or a changed build (Q1), and an earlier Always Allow can let later reads through without a prompt. A key read at the start of a run stays usable for that run if the keychain locks later, and if the item is deleted.
- **Each sealed row's metadata is plaintext**: its output key, program, directory and saved time.
- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes can stay in the database file's free pages and in its WAL until SQLite reuses the space. 055 does not erase them and names no step that does. A pane whose earlier output was deleted this way does not say so; Settings does.
- **Saved output is kept within the history retention, not beyond it.** A sealed row older than the retention is pruned at startup whether or not the key can be read that run, so a key that stays unreadable longer than the retention loses those rows.
- **Switching Restore off deletes what is there when a clear succeeds, not everything ever written.** A clear and a save wait for each other, in the order they were asked for, and each save while Restore stays off attempts a clear. Switching Restore back on before a clear succeeds deletes nothing more, and the next launch can restore what is left. Settings says what the clear did once it has answered (#437).
- **A build from before 055 clears only the old table.** Switching Restore off there, and its retention prune, act on `pane_scrollback` and leave sealed rows in place until a 055 build clears or prunes them.
- **The key item outlives restore being switched off, and Tervin never deletes it.** It remains and can still open earlier copies of the database, such as a backup taken before the rows were deleted.
- **Deleting the key item is not a reset.** If the person deletes it, a running Tervin keeps the key it already read until it quits and can go on sealing with it. At the next launch every sealed row is unreadable, and is said to be once; it is kept until retention prunes it or a clear while Restore is off deletes it, and no key is made while a sealed row remains.
- **A key that cannot be read is not recovered from.** The rows wait within the retention, and no output is saved that run. A launch makes a key only when it finds no sealed row and no item; nothing else does.
- **The login keychain is the one at its usual path.** The host opens `Library/Keychains/login.keychain-db` under the home directory the user database records for the person (not `$HOME`), never the default keychain or the search list. A login keychain anywhere else is not used: that run neither opens nor saves output, and says so.
- **Two Tervin app processes on one workspace database are not supported for restore.** Both can restore the same pane and inherit its output key; after their shells diverge, one can write the last layout and the other the last output under that key, and the next launch draws one process's output under the other's layout. If the key item is deleted while one runs, the two can seal under different keys, and a row sealed under one reads as unreadable to the other until a save replaces it.
- **The output of the last 30 seconds before an unclean restart can be lost.**
- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
- **A pane-held agent is not resumed in its pane without a press and a Return** (Q2, option b).
- **No Thread is relaunched after a restart.** D2 is deferred out of 055 (US5): every Thread comes back as a record, as before 055, and nothing is sent to any agent.
- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
- **The machine-restart wording is not built, and is out of 055.** The line says "after Tervin restarted", which is true whether or not the Mac did. Round 1 found that the proposed boot-time comparison can announce a reboot after a clock change in the same boot (plan.md, I8).

## Decisions for the owner

Each had a default the plan built on. All five were answered on 2026-12-10.

- **Q1 The Keychain item's access.** *Deferred with the seal (2026-12-10).* (a) The default ACL, trusting the build that made the item: macOS asks for the login password or Allow the first time each rebuilt Tervin reads the key, because an ad-hoc signature changes with every build, and Allow Once can ask again at a later launch; Deny means no output is restored or saved that run, and the saved output is kept, within the history retention, for a later run. (b) Any application may read the item without asking: no prompts ever, and the seal then protects copies of the database and not this login. Default: (a), stated as the cost, because (b) is close to no Keychain at all against a process on this machine.
- **Q2 An agent seen in a pane.** *Decided: (b).* (a) The pane names the session and the command (US6), and nothing is typed. (b) The pane offers a button that types the command at the new prompt without Return, as a picker does. (c) The pane is started as `claude --resume <id>` instead of a shell, which is what cmux does when trusted; it is a program the person did not choose at that moment, and when it exits the pane has no shell. (d) The command is typed and submitted, which `CLAUDE.md` forbids outside `steprunner.ts` and would need its argument. **Decided 2026-12-10: (b).** Built for #334 through the stored-command toast (T041). D2 says Threads resume automatically; for the Threads Tervin launched that is deferred out of 055 (US5), and this question is what it means for a session Tervin only watched.
- **Q3 Open at login.** *Decided: the default.* Whether Settings offers a login item. Default: not in this spec.
- **Q4 Sealing the layout too.** *Decided: the default.* The snapshot carries profile environments, which may hold values a person typed. Default: not in this spec; SECURITY.md's Known gaps already lists profile environments.
- **Q5 The checkpoint interval.** *Decided: the default.* Default 30 s (FR-005).
