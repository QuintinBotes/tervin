# Feature Specification: Restore after a restart

**Feature Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`, which holds the redesign and waves 0 to 3)
**Created**: 2026-11-17
**Status**: Partly built, 2026-11-17; narrowed 2026-11-19 after round 1 of the three reviews said NO-GO (plan.md, "Round 1 findings and answers"). FR-001, FR-002 (without the saved time), FR-003 and FR-005 are built with their tests (tasks.md T001 to T008). Not done: the real-window checks T006 and T009 and the measurement T010, which no session has run. The Keychain seal, the schema it needs and the IPC it needs wait on round 2 of the three reviews. Q1 to Q5 are open, and their defaults stand. The Context below is the tree at `d46bfe69`, before this spec.
**Input**: Owner, 2026-11-17: "my machine randomly restarted ... cmux auto resumed all my sessions and nothing was lost, love it can you add it to tervin"

Companion documents: [plan.md](plan.md) and [tasks.md](tasks.md). The round 1 review briefs are `docs/superpowers/plans/2026-11-17-055-review-brief-*.txt` and their records are under [reviews/](reviews/); the round 2 briefs are `docs/superpowers/plans/2026-11-19-055-review-brief-*-round2.txt`.

## The owner's decisions, 2026-11-17

Recorded as the owner's, not this spec's.

- **D1. Scrollback is saved Keychain-encrypted.** Each pane's last N lines are encrypted with a key held in the macOS Keychain. They are restored greyed out and marked as from before the restart, and they never leave the machine. N and the size bound are argued below (FR-004).
- **D2. Agent Threads resume automatically.** Each Thread is relaunched with its own resume id, so the conversation is back and idle. A line says that a turn in progress was not continued. Nothing is sent to the agent until the person types.

  *How 055 builds D2, after round 1 of the IPC review (2026-11-19).* The decision stands; which Threads qualify is narrowed. 055 resumes a Claude Code Thread started from the composer or a handoff, on this machine, idle when Tervin last ran, under the profile and in the directory it started with, both unchanged. Every other Thread comes back as a row, as today, and a Thread that was mid-turn is not resumed rather than resumed with a line, because an agent relaunched on an unfinished turn could carry it on by itself (US5).

D1 reverses a decision SECURITY.md records in its own words: "**What it decides elsewhere: there is no Keychain.** Keychain item ACLs bind to the application's code signature, so unsigned, with an ad-hoc signature that changes on every rebuild, a stored item either re-prompts on every launch or becomes unreadable" (`SECURITY.md:768-782`; the same in `crates/tervin-app/src/macos.rs:448-456` and `docs/AGENTS.md:267-268`). That cost is real for this owner, who builds from source, and it is Q1 below. The three documents change in the commit that first writes a Keychain item, because `SECURITY.md:782` says it "will not describe a Keychain Tervin does not write to".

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

### User Story 3 - The restore copy of a pane's output is sealed with a key in the Keychain, and never written in plaintext (Priority: P1) `[REVIEW: Keychain, schema]`

**Independent Test**: `crates/tervin-app/tests/` against a real Keychain item in a throwaway file keychain made for the test (feasibility observed on this machine, plan.md "Testing"); the raw database file and its WAL read back as bytes.

**Acceptance Scenarios**:

1. **Given** a screen saved for restore through the save route, with no command run (so no Block holds it), **Then** it loads back, and neither the database file nor its WAL contains it in plaintext; the row holds a nonce and a ciphertext. This is a claim about the restore copy only: Blocks, the layout and each row's metadata are plaintext, as before.
2. **Given** the key in the Keychain, **When** Tervin relaunches, **Then** the output is opened and drawn as US4 says.
3. **Given** the key cannot be read, for any reason (the item is not found, the person pressed Deny, the keychain is locked and stays locked, its volume is unavailable), **Then** every row is kept, no key is made, no output is saved for the rest of this run, the layout is still saved with each pane naming the row it came from (FR-013), and each restored pane and Settings say why in macOS's words, once. Nothing is deleted and nothing is written in plaintext instead. The person discards rows that will never open by switching restore off and on and relaunching.
4. **Given** no sealed row and no key, **Then** the first save makes one key; two saves at once make one key between them, and a second Tervin process minting at the same moment reads the first one's key rather than replacing it.
5. **Given** restore switched off, **Then** every sealed row is deleted, including one from a save that was already on its way, by the next save at the latest. The key item is not deleted; Settings says it stays in the login keychain, opens nothing, and can be deleted in Keychain Access.
6. **Given** a database an earlier build wrote plaintext output into, **When** this build opens it, **Then** those rows are deleted and no build, this one or an earlier one already running or started later, can write one again. The panes restore without that output and each says only that it is a new shell (US1 AS4); Settings' restore row says output saved before the seal was deleted, that its bytes can remain in the file's free space until reused, and that `VACUUM` on the file with Tervin closed removes them.

### User Story 4 - Restored output reads as old (Priority: P2)

**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx`, reading the classes xterm's DOM renderer puts on each cell.

**Acceptance Scenarios**:

1. **Given** saved output that set its own colours and reset them (`ESC[31m`, `ESC[0m`, `ESC[22m`), **Then** every cell of it is drawn faint, colours kept.
2. **Given** the new shell's first output, **Then** it is not faint.
3. **Given** a line saying when the output was saved, **Then** the time is the row's own `saved_at`, not the snapshot's, because a pane held at a password prompt keeps an older row (`commands.rs:8108-8111`). `[REVIEW: IPC]`, because `scrollback_load` returns no time today.

### User Story 5 - A Claude Code Thread comes back, idle, under its own id (Priority: P2) `[REVIEW: IPC]`

Narrowed on 2026-11-19 (plan.md, I1 to I8): Claude Code only, composer and handoff launches only, idle Threads only.

**Independent Test**: `crates/tervin-app/tests/` driving `threads_resume_after_restart` against the real `claude` where installed (returning early, saying so, where not), with a real profile, real directories and a real Git worktree; a dom test for the Deck's lines.

**Acceptance Scenarios**:

1. **Given** a Claude Code Thread started from the composer, whose last turn had finished when Tervin last ran, in a worktree or in the project, **When** Tervin relaunches with restore on, **Then** it is relaunched with `--resume` and its own session id, in the directory it ran in, under its own Thread id, with the profile, model, effort and permission mode it last ran with, and is idle. Nothing is sent to the model until the person types. Its first timeline line says it was relaunched, that nothing has been sent, that Claude Code shows whether it found the conversation on the next message, and that the timeline from before the restart is not shown there.
2. **Given** a Thread that was mid-turn when Tervin last recorded it, **Then** it is not relaunched, and its row reads as today: "did not survive the restart · was {doing}".
3. **Given** a Codex, ACP, local-model or Muse Thread, a Thread a Task launched from the board, or a Thread a build before this one launched, **Then** it is not relaunched and its row reads as today; Settings' restore row says which Threads are resumed.
4. **Given** a Thread whose directory is gone, now resolves somewhere else, or whose worktree Git no longer lists on its branch, **Then** it is not resumed anywhere else, and its row says which.
5. **Given** a Thread whose profile is gone, now runs another runtime, or has changed since the Thread started, **Then** it is not resumed under any other settings, and its row says which.
6. **Given** a Thread for which no session id was recorded, **Then** its row says "Tervin has no saved session id for this Thread, so it was not resumed."
7. **Given** a Thread the person stopped, or whose session ended while Tervin was running, **Then** it is never relaunched, even if Tervin was killed a moment later.
8. **Given** a resumed Thread, **Then** it is gated as a new one is: the same `PreToolUse` hook, installed the same way.
9. **Given** each refusal, **Then** it is said once; at the next launch the row reads as today.

### User Story 6 - A pane an agent was seen in names the session and how to continue it (Priority: P2)

**Independent Test**: `ui/src/lib/session.test.ts`; `ui/src/components/terminal-restore-copy.dom.test.tsx`.

**Acceptance Scenarios**:

1. **Given** a pane in which Claude Code session `S` was seen, **When** it is restored with a new shell, **Then** it says a Claude Code session was seen there before the restart and was not continued, and names `claude --resume S` as the command that continues it. Nothing is typed into the pane (Q2).
2. **Given** an agent other than Claude Code, **Then** the pane names the agent and the session id and names no command, because no other agent's command has been observed here.
3. **Given** a session id or an agent name that is not a short run of letters, digits, `.`, `_` and `-`, **Then** it is not saved and not written to the terminal: it arrived in an OSC payload from a program in the pane and the line is written into a terminal.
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
- History retention prunes sealed rows by age as it prunes plaintext ones (`state.rs:1205`).

## Requirements

### Functional Requirements

- **FR-001**: `buildSnapshot` keeps every pane but a tmux control-mode pane. A pane in which an agent was observed is kept like any other and records `agentSession: { runtimeId, sessionId }` from its Thread, each validated against `^[A-Za-z0-9._-]{1,128}$` on save and on read, and dropped otherwise. The restored pane has no `threadId`, so its new shell's Blocks are the person's.
- **FR-002**: A pane that got a new shell (no supervisor handed it back) writes, below any restored output and its existing line, one line naming the new shell or program and the local time it was started, and, for an observed agent, US6's line. The existing `replayedBanner` text is unchanged.
- **FR-003**: Restored output is written faint: dim is in force at its start and re-asserted after every SGR inside it, and reset after it. Nothing in it reaches the PTY or a `BlockBuilder`.
- **FR-004**: **N = 2,000 lines and the bound is 256 KiB of serialised output per pane, both kept from today.** 2,000 lines is about forty screens of a fifty-row pane: what you were doing, not the whole day, which Blocks keep. Colourised output reaches 256 KiB before 2,000 lines (2,000 eighty-column lines are 160 KB before a single SGR), so the byte bound is the one that binds, and it bounds the launch: twelve panes read and open at most 3 MiB. Sealing adds a 12-byte nonce and a 16-byte tag to a row. Raising either multiplies both the launch read and the checkpoint's writes (FR-005), and nobody has asked for more.
- **FR-005**: While restore is on, every pane that wrote output since the last checkpoint is saved every **30 seconds**, through the existing `saveSession` and `scrollback_save`, and no other pane's row is rewritten. 30 s bounds what an unclean restart loses to half a minute of output. It bounds the writes to 256 KiB per pane with new output per 30 s: one pane streaming a log continuously is at most about 30 MB an hour; nothing is written for an idle pane. Serialising a 2,000-line pane on the window's thread costs time that has not been measured (T013).
- **FR-006**: `[REVIEW: Keychain]` The restore copy of a pane's output is sealed in the host before it reaches the store, with AES-256-GCM (`ring`, already in `Cargo.lock` through `rustls`) under a 256-bit key generated with `getrandom`, a random 96-bit nonce per seal and the full tag, and as associated data a versioned, length-prefixed encoding of the pane's output key and its program, with a tag for a program present or absent. The key is one generic-password item with a fixed account in the login keychain, which the read and the add name explicitly, through `objc2-security` (already in `Cargo.lock`). It is minted only when no sealed row exists, by an add that never replaces an item; lookup and mint are serialised in the host. Any failure to read it keeps every row, mints nothing and saves no output for the rest of the run. Tervin never deletes the item. No code path writes the restore copy to disk unsealed, and none falls back to plaintext.
- **FR-007**: `[REVIEW: schema]` The workspace database stays at schema 2. Its additive batch gains the sealed table, its `saved_at` index, and a trigger that aborts every insert into the old `pane_scrollback`; the same transaction deletes every row left in `pane_scrollback`, on every open. Nothing is claimed about bytes earlier builds left in free pages or the WAL.
- **FR-008**: `[REVIEW: IPC]` `scrollback_load` answers with the row's `saved_at` and, when a row exists and could not be opened, why; the window's line uses both.
- **FR-009**: `[REVIEW: IPC]` A new `threads_resume_after_restart()`, called once by the window after it reads the stored Threads and only while restore is on, relaunches each Thread that qualifies (FR-010) under its own id, in its recorded directory, with its recorded resume id, profile, model, effort and permission mode, and no prompt, after the same `resolve_launch` checks a launch passes. It refuses, with a sentence, a Thread with no resume id, a profile that is gone, runs another runtime or has changed, and a directory that is gone, resolves elsewhere, or whose worktree Git no longer lists on its branch. It holds the lock `thread_stop` takes, and `thread_forget` takes it too.
- **FR-010**: `[REVIEW: IPC]` The host decides which Threads qualify, from the Thread rows: a launch through `launch_thread` on Claude Code records `launch` (profile id, profile digest, model, effort, canonical directory); the drain records the session id; a confirmed permission-mode change is recorded; a stop, the session ending while Tervin runs, or a refusal clears `launch`. A Thread qualifies when it has `launch`, a session id, and a last recorded state of idle or completed. The snapshot records no Threads.
- **FR-011**: No change to the PTY, the daemon or its protocol, the OSC scanner, Block capture, the shell-integration hooks, the rules engine, the approvals path, the ledger, the `threads` table's columns, or any adapter in `agent-runtime`. The live handback is untouched.
- **FR-012**: Nothing in this feature sends anything off the machine, and nothing is typed into or submitted to a pane.
- **FR-013**: `[REVIEW: Keychain]` A pane's saved output is kept under its output key, which a restored pane inherits from the pane it replaces, so a launch that saves no output still writes a layout whose panes name the rows they came from. A committed layout carries no output key.

### Key Entities

- **SavedPane** (existing): gains `agentSession?: { runtimeId, sessionId }` (built) and `outputKey?: string` (FR-013, blocked).
- **SessionSnapshot** (existing): unchanged apart from its panes. It records no Threads.
- **SealedScrollback**: `pane_key` (the output key), `saved_at`, `program`, `cwd`, `nonce`, `sealed`.
- **ScrollbackKey**: 32 bytes in one Keychain item, service `dev.tervin.app.scrollback`, account `restore-key`. Nothing about it is in the database.
- **Thread** (existing): gains `launch?: LaunchRecord { profile_id, profile_digest, model, effort, cwd_canonical }`; its existing `resume_id` and `permission_mode` start being written (FR-010, blocked).

## Success Criteria

- **SC-001**: In the real window, a tab of panes one of which ran an agent comes back whole after a relaunch with no daemon, each pane in its directory, each saying it is a new shell with a time.
- **SC-002**: After a marker is saved through the restore route with no command run, and loaded back, it is found in neither the database file nor its WAL (`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`).
- **SC-003**: Every cell of restored output is faint and no cell of the new shell's output is.
- **SC-004**: A resumed Thread's next prompt is the first user message sent to the agent after the relaunch; the only thing before it is the `initialize` handshake every launch sends.

## Not claimed

- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
- **A sealed row protects a copy of the database, and less than that against this login.** A copy of the file whose holder does not also have the Keychain cannot be read; a backup or a migration can carry the Keychain with it. A process running as the person, with the Keychain unlocked, can ask for the key; whether macOS asks first depends on Q1. A key read at the start of a run stays usable for that run if the Keychain locks later.
- **Each sealed row's metadata is plaintext**: its output key, program, directory and saved time.
- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes, and copies in the WAL, can stay in the file's free space until SQLite reuses it; `VACUUM` on the file with Tervin closed removes them. A pane whose earlier output was deleted this way does not say so; Settings does.
- **The key item outlives restore being switched off.** Tervin never deletes it; Keychain Access does.
- **A key that cannot be read is not recovered from automatically.** The rows wait, and no output is saved, until the key can be read or the person switches restore off and on and relaunches.
- **The output of the last 30 seconds before an unclean restart can be lost.**
- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
- **A pane-held agent is not resumed in its pane** (Q2's default).
- **Only Claude Code Threads started from the composer or a handoff are resumed.** Codex, ACP, local-model and Muse Threads, Threads a Task launched from the board, Threads in a container, and Threads a build before this one launched come back as rows (plan.md, I1 to I4). Codex's resume, which 027 US4.3 built and observed, is not wired to a restart in 055.
- **A Thread that was mid-turn is not resumed**, so no turn is continued by an agent on its own.
- **Whether a resumed Claude Code session found its conversation is not known until the next message.** Claude Code says nothing until it is prompted, and the adapter does not read the `initialize` answer as proof that the transcript loaded. The person's own `SessionStart` hooks run on the resume, as they do for `claude --resume` in a terminal.
- **A resumed Thread's live timeline starts at the resume.** The timeline from before the restart is in the database and is not merged into the live view in 055; the first line says so.
- **Every qualifying Thread is resumed however long it has been idle.** Stopping a Thread is what keeps it from coming back. Whether a ⌘Q quit leaves its Threads qualifying, as a crash does, has not been observed (tasks.md T026).
- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
- **The machine-restart wording is not built, and is out of 055.** The line says "after Tervin restarted", which is true whether or not the Mac did. Round 1 found that the proposed boot-time comparison can announce a reboot after a clock change in the same boot (plan.md, I8).

## Decisions for the owner

Each has a default the plan builds on.

- **Q1 The Keychain item's access.** (a) The default ACL, trusting the build that made the item: macOS asks for the login password or Allow the first time each rebuilt Tervin reads the key, because an ad-hoc signature changes with every build, and Allow Once can ask again at a later launch; Deny means no output is restored or saved that run, and the saved output is kept for a later run. (b) Any application may read the item without asking: no prompts ever, and the seal then protects copies of the database and not this login. Default: (a), stated as the cost, because (b) is close to no Keychain at all against a process on this machine.
- **Q2 An agent seen in a pane.** (a) The pane names the session and the command (US6), and nothing is typed. (b) The pane offers a button that types the command at the new prompt without Return, as a picker does. (c) The pane is started as `claude --resume <id>` instead of a shell, which is what cmux does when trusted; it is a program the person did not choose at that moment, and when it exits the pane has no shell. (d) The command is typed and submitted, which `CLAUDE.md` forbids outside `steprunner.ts` and would need its argument. Default: (a). D2 says Threads resume automatically; that is built for the Threads Tervin launched (US5), and this question is what it means for a session Tervin only watched.
- **Q3 Open at login.** Whether Settings offers a login item. Default: not in this spec.
- **Q4 Sealing the layout too.** The snapshot carries profile environments, which may hold values a person typed. Default: not in this spec; SECURITY.md's Known gaps already lists profile environments.
- **Q5 The checkpoint interval.** Default 30 s (FR-005).
