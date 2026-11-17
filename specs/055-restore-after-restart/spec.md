# Feature Specification: Restore after a restart

**Feature Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`, which holds the redesign and waves 0 to 3)
**Created**: 2026-11-17
**Status**: Partly built, 2026-11-17. FR-001, FR-002 (without the saved time), FR-003 and FR-005 are built with their tests (tasks.md T001 to T008). Not done: the real-window checks T006 and T009 and the measurement T010, which this session did not run. The Keychain seal, the schema it needs and the IPC it needs wait on the three reviews named in plan.md. Q1 to Q5 are open, and their defaults stand. The Context below is the tree at `d46bfe69`, before this spec.
**Input**: Owner, 2026-11-17: "my machine randomly restarted ... cmux auto resumed all my sessions and nothing was lost, love it can you add it to tervin"

Companion documents: [plan.md](plan.md) and [tasks.md](tasks.md). The review briefs are under `docs/superpowers/plans/2026-11-17-055-review-brief-*.txt`.

## The owner's decisions, 2026-11-17

Recorded as the owner's, not this spec's.

- **D1. Scrollback is saved Keychain-encrypted.** Each pane's last N lines are encrypted with a key held in the macOS Keychain. They are restored greyed out and marked as from before the restart, and they never leave the machine. N and the size bound are argued below (FR-004).
- **D2. Agent Threads resume automatically.** Each Thread is relaunched with its own resume id, so the conversation is back and idle. A line says that a turn in progress was not continued. Nothing is sent to the agent until the person types.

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

### User Story 3 - Saved output is sealed with a key in the Keychain, and never written in plaintext (Priority: P1) `[REVIEW: Keychain, schema]`

**Independent Test**: `crates/tervin-app/tests/` against a real Keychain item in a throwaway file keychain made for the test (feasibility observed on this machine, plan.md "Testing"); the raw database file read back as bytes.

**Acceptance Scenarios**:

1. **Given** a saved pane, **Then** neither the database file nor its WAL contains any run of the pane's output in any form, and the row holds a nonce, a ciphertext and the id of the key that sealed it.
2. **Given** the key in the Keychain, **When** Tervin relaunches, **Then** the output is opened and drawn as US4 says.
3. **Given** the key item deleted (a reset keychain, a new machine), **Then** each restored pane says its saved output could not be opened because the key is no longer in the Keychain, the unreadable rows are deleted, and a new key is made on the next save.
4. **Given** the Keychain refuses the key (the person pressed Deny, or it is locked), **Then** the rows are kept, no new key is made, nothing is saved for the rest of this run, and the pane and Settings say why in macOS's words. Nothing is ever written in plaintext instead.
5. **Given** restore switched off, **Then** every row and the key item are deleted.
6. **Given** a database written before this spec, **When** it is opened, **Then** its plaintext rows are deleted in a way that does not leave their bytes in free pages or the WAL, and the panes restore without output, saying why once.

### User Story 4 - Restored output reads as old (Priority: P2)

**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx`, reading the classes xterm's DOM renderer puts on each cell.

**Acceptance Scenarios**:

1. **Given** saved output that set its own colours and reset them (`ESC[31m`, `ESC[0m`, `ESC[22m`), **Then** every cell of it is drawn faint, colours kept.
2. **Given** the new shell's first output, **Then** it is not faint.
3. **Given** a line saying when the output was saved, **Then** the time is the row's own `saved_at`, not the snapshot's, because a pane held at a password prompt keeps an older row (`commands.rs:8108-8111`). `[REVIEW: IPC]`, because `scrollback_load` returns no time today.

### User Story 5 - Agent Threads come back, idle, with their conversation (Priority: P2) `[REVIEW: IPC]`

**Independent Test**: `crates/tervin-app/tests/` driving the resume route against the real Claude Code and Codex binaries where installed (each returns early, saying so, where not), and against Tervin's Codex test peer over a real pipe (`crates/agent-runtime/tests/codex_app_server.rs`); a dom test for the Deck's line.

**Acceptance Scenarios**:

1. **Given** two Threads live when Tervin last saved, a Claude Code one in its worktree and a Codex one in the project, **When** Tervin relaunches, **Then** each is relaunched with its own resume id, in the directory it ran in, under its own Thread id, and is idle; nothing is sent to either until the person types.
2. **Given** a Thread that was mid-turn, **Then** its timeline says the turn in progress was not continued, naming what it was doing.
3. **Given** a Thread on a runtime that cannot resume (a local model; an ACP agent without `loadSession`), **Then** it is not relaunched, and its row says so with the runtime's own reason.
4. **Given** a Thread whose worktree has been removed, **Then** it is not resumed somewhere else; its row says the directory is gone.
5. **Given** a Thread that never reported a session id, **Then** its row says there is nothing to resume.
6. **Given** a Thread that was not live when Tervin last saved (finished, failed, or cut off by an earlier restart), **Then** it is not relaunched.
7. **Given** a resumed Thread, **Then** it is gated as a new one is: the same hook, the same app-server policy.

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

- A pane restored, never touched, and restored again keeps its row: `scrollbackRetain` already holds one generation of restore keys (`store.ts:5466-5481`). The agent line of US6 is not carried into a second restart: the restored pane has no `threadId`.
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
- **FR-006**: `[REVIEW: Keychain, schema]` Saved output is sealed in the host before it reaches the store, with AES-256-GCM (`ring`, already in `Cargo.lock` through `rustls`) under a 256-bit key generated with `getrandom` (already a direct dependency of `tervin-app`), a random 96-bit nonce per seal, and the pane key, the program and the key id as associated data. The key is one generic-password item in the login keychain. No code path writes a pane's output to disk unsealed, and none falls back to plaintext when the Keychain refuses.
- **FR-007**: `[REVIEW: schema]` The store's schema moves to version 3: sealed rows in their own table, and an upgrade step that deletes the plaintext rows with `secure_delete` on and checkpoints the WAL.
- **FR-008**: `[REVIEW: IPC]` `scrollback_load` answers with the row's `saved_at` and, when the row could not be opened, why; the window's line uses both.
- **FR-009**: `[REVIEW: IPC]` A new `thread_resume(thread_id)` relaunches a stored Thread under its own id, in its recorded directory, with its recorded resume id, profile, model and permission mode, and no prompt. It refuses, with a sentence, a Thread that is live, has no resume id, whose runtime's `resume` capability is `Unsupported`, or whose directory is gone. `Thread` records the profile it was launched with.
- **FR-010**: `[REVIEW: IPC]` The snapshot records the ids of the Threads live in the window when it was saved, and only those are resumed on the next launch.
- **FR-011**: No change to the PTY, the daemon or its protocol, the OSC scanner, Block capture, the shell-integration hooks, the rules engine, the approvals path or the ledger. The live handback is untouched.
- **FR-012**: Nothing in this feature sends anything off the machine, and nothing is typed into or submitted to a pane.

### Key Entities

- **SavedPane** (existing): gains `agentSession?: { runtimeId, sessionId }`.
- **SessionSnapshot** (existing): gains `threads?: string[]` (FR-010, blocked).
- **SealedScrollback**: `pane_key`, `saved_at`, `program`, `cwd`, `key_id`, `nonce`, `sealed`.
- **ScrollbackKey**: 32 bytes in one Keychain item; its id is in the store's `kv` table.

## Success Criteria

- **SC-001**: In the real window, a tab of panes one of which ran an agent comes back whole after a relaunch with no daemon, each pane in its directory, each saying it is a new shell with a time.
- **SC-002**: After a save, `grep -c` for a marker printed in a pane finds it in neither the database file nor its WAL (`a_saved_screen_is_in_no_file_on_disk_in_plaintext`).
- **SC-003**: Every cell of restored output is faint and no cell of the new shell's output is.
- **SC-004**: A resumed Thread's next prompt is the first thing sent to the agent after the relaunch.

## Not claimed

- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
- **A sealed row protects a copy of the database, and less than that against this login.** A backup, a migrated disk or a synced folder holding the file cannot be read without the Keychain. A process running as the person, with the Keychain unlocked, can ask for the key; whether macOS asks first depends on Q1.
- **The output of the last 30 seconds before an unclean restart can be lost.**
- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
- **A pane-held agent is not resumed in its pane** (Q2's default).
- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
- **The machine-restart wording is not built.** The line says "after Tervin restarted", which is true whether or not the Mac did. Saying "after this Mac restarted" needs the boot time from the host (FR-008's brief proposes it) and is not claimed until then.

## Decisions for the owner

Each has a default the plan builds on.

- **Q1 The Keychain item's access.** (a) The default ACL, trusting the build that made the item: macOS asks for the login password or Allow the first time each rebuilt Tervin reads the key, because an ad-hoc signature changes with every build; Deny means no output is restored or saved that run. (b) Any application may read the item without asking: no prompts ever, and the seal then protects copies of the database and not this login. Default: (a), stated as the cost, because (b) is close to no Keychain at all against a process on this machine.
- **Q2 An agent seen in a pane.** (a) The pane names the session and the command (US6), and nothing is typed. (b) The pane offers a button that types the command at the new prompt without Return, as a picker does. (c) The pane is started as `claude --resume <id>` instead of a shell, which is what cmux does when trusted; it is a program the person did not choose at that moment, and when it exits the pane has no shell. (d) The command is typed and submitted, which `CLAUDE.md` forbids outside `steprunner.ts` and would need its argument. Default: (a). D2 says Threads resume automatically; that is built for the Threads Tervin launched (US5), and this question is what it means for a session Tervin only watched.
- **Q3 Open at login.** Whether Settings offers a login item. Default: not in this spec.
- **Q4 Sealing the layout too.** The snapshot carries profile environments, which may hold values a person typed. Default: not in this spec; SECURITY.md's Known gaps already lists profile environments.
- **Q5 The checkpoint interval.** Default 30 s (FR-005).
