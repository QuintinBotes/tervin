# Implementation Plan: Restore after a restart

**Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`) | **Date**: 2026-11-17 | **Spec**: [spec.md](spec.md)

## Where this sits

An owner-requested addition beside the waves of `docs/superpowers/plans/2026-11-14-road-to-standard.md`, as 051 and 053 were. It is not in a wave. It touches gap 19 of that plan's table ("An agent's conversation resumed after a restart", spec 027 US4, 045): 027 US4.3 built the adapter half (`thread/resume` where a Thread ran, `thread/fork` anywhere else), and this spec builds the route that calls it after a relaunch. It does not need 045.

## Summary

Most of a restore exists: the snapshot, the per-pane output, the per-pane live handback, the Threads read back from the database. Four things are added.

1. **Nothing restorable is dropped** (G2). `buildSnapshot` stops leaving out a pane an agent was seen in, and records which session it saw. Window only. Built.
2. **The window saves output while it flows** (G1), every 30 seconds for the panes that wrote any, through the existing save. Window only. Built.
3. **A restored pane says what it is** (G4): its old output faint, the existing line unchanged, then a line naming the new shell and its start time, and, where an agent was seen, the session and the command that continues it. Window only. Built.
4. **The seal and the resume** (G3, G5). The output is sealed in the host with a key in the Keychain, which takes a new table, a schema step and the Keychain itself; a Thread is resumed under its own id, which takes a new command. These are the protected surfaces below, each with a brief. Not built.

## Technical Context

**Language/Version**: Rust 1.82 MSRV (host), TypeScript with React 19 (window).

**Primary Dependencies**: none new for what is built. The seal (blocked) adds `security-framework` to `Cargo.lock` (with `security-framework-sys`; `core-foundation` 0.10.1 is already there) and makes `ring` 0.17.14, already in the lockfile through `rustls`, a direct dependency of `tervin-app`. `getrandom` 0.3.4 is already a direct dependency. `cargo deny` runs over the new crate in the commit that adds it.

**Storage**: the snapshot keeps its place in `workspaces` (`last-session`) and gains one optional field per pane, `agentSession`, under the reading `name`, `titlePinned` and `backendId` were added under (`session.ts:89-97`): a file without it has no session to name, which is what its absence says, so `SESSION_VERSION` does not move. The sealed rows need schema 3 (blocked).

**Testing**: `pnpm exec vitest run --maxWorkers=4` for `session.ts` (pure) and a real xterm in `terminal-restore-copy.dom.test.tsx`, with the Tauri boundary stubbed as that file already stubs it and says so. The seal's tests (blocked) run against a real Keychain item in a throwaway file keychain: on this machine, on 2026-11-17, `security create-keychain -p … <scratch>/probe.keychain-db`, `add-generic-password`, `find-generic-password -w`, `delete-generic-password` and `delete-keychain` all succeeded without a dialog and left the user's search list unchanged. The Rust test reaches a file keychain through `security_framework::os::macos::keychain::SecKeychain` (`create`, `open`, `unlock`), deprecated by Apple since 10.10 and still working; production uses the login keychain. What no test here can show is the dialog an ad-hoc-signed rebuild gets (Q1): a person has to see that.

**Target Platform**: macOS.

**Constraints**:

- *Restored bytes never reach a `BlockBuilder`* (CLAUDE.md, "A pane may say its session is live…"). Everything restored is `term.write`, as today.
- *A pane says it is live only when a supervisor handed it back.* The new lines are written only on the path where `attachPty` answered `false` (`TerminalPane.tsx:4237-4242`).
- *Nothing is sent that the user did not attach; nothing is typed into a pane.* The agent line names a command and types nothing (Q2's default).
- *State that changes per frame does not live in React.* The checkpoint's "this pane wrote output" mark is a module-level `Set` beside `handlesByPane` in `TerminalPane.tsx`, written from the output callback and taken by a timer; the store never sees it.

## Design

### 1. Keep every restorable pane (FR-001, US1, US6)

`session.ts`: the filter at `:249` becomes `pane && !pane.tmuxCc`. Its comment's claim, "a pane hosting an agent Tervin launched", was not what `Pane.threadId` marks (spec.md, G2), and the restored pane is a fresh shell either way: `SavedPane` has no `threadId`, `restoreSession` builds panes with `makePane` (`threadId: null`), so the new shell is never bound to the old Thread and its Blocks are the person's.

`SnapshotSource` gains `threads?: Record<string, { runtimeId: string; resumeId?: string | null }>`, which the store's `threads` satisfies. A kept pane whose `threadId` names a Thread with a runtime id and a resume id that are both short tokens (`^[A-Za-z0-9._-]{1,128}$`) records `agentSession: { runtimeId, sessionId }`; anything else records nothing. `parseSnapshot` applies the same test to what it reads, because the file is read from disk and the two strings are later written into a terminal.

`ThreadView` gains `resumeId?: string | null`, written by `observeThread` from `ObservedThread.resume_id` (kept from the previous observation when one arrives without it). `Pane` gains `restoredAgent?`, set by `restoreSession` from the planned pane, read once by `TerminalPane`, and not saved: it describes the pane before the restart, as `restoreKey` does.

### 2. The checkpoint (FR-005, US2)

`TerminalPane.tsx` keeps `outputSinceCheckpoint: Set<string>` beside `handlesByPane`. The two output callbacks that feed a snapshot pane (the spawn's at `:4103-4106` and the attach's at `:3950-3953`) add the store's pane id to it; a tmux control-mode pane is never in a snapshot and is not marked. `checkpointSerialiser()` takes the set and empties it, returning `null` when it was empty and otherwise a serialiser that answers `serialisePane(id)` for a marked pane and `null` for every other. `saveSession` already skips a pane whose serialiser answers `null` (`store.ts:5454-5455`), so an idle pane's row is not rewritten; the snapshot, which is small, is written as on every save, and `scrollbackRetain` keeps every row the snapshot names. `App.tsx` runs it every `CHECKPOINT_MS = 30_000` beside the debounced save, while restore is on.

A layout save or a flush does not empty the set; the next checkpoint then saves a pane twice, which costs one row write and keeps the two writers independent.

### 3. What a restored pane says (FR-002, FR-003, US1, US4, US6)

In `restoreScrollback` (`TerminalPane.tsx:3892-3910`), which runs only after an attach answered `false`:

- the saved output goes through `faintRestored(saved)`: `ESC[2m` before it, `;2` appended to every SGR inside it (`ESC[` then only digits, `;` and `:` then `m`, so `ESC[>4;2m` is untouched), `ESC[m` written as `ESC[0;2m`, and `ESC[0m` after it. Parameters apply left to right, so dim is the last word of every SGR and colours survive;
- `replayedBanner()` is written under it, unchanged;
- then, whether or not anything was saved, `restoredAgentBanner(agent)` when the pane carries one, and `newShellBanner(startedAt, program)`: "a new shell, started HH:MM after Tervin restarted", or for a pane restored with a program, "started again at HH:MM after Tervin restarted, as a new process". The time is `formatClock` (`ui/src/lib/time.ts:65`), the clock History already uses. "After Tervin restarted" is true whether or not the Mac did; the boot-time wording waits on the IPC brief.

The agent line for `claude-code` names `claude --resume <id>`, the flag the adapter passes (`claude/mod.rs:464-466`) for the id that names the transcript `pane_agents.rs` reads (`:55-58`, `:293`). For any other agent the line names the agent and the id and no command, because no other agent's command has been observed with an id read from a pane.

### 4. The seal (FR-006, FR-007; blocked)

The full proposal is the two briefs. In short: a new `crates/tervin-app/src/scrollback_seal.rs` holds the key's lifecycle and AES-256-GCM through `ring`; `save_scrollback` (`commands.rs:8112`) seals after its password-prompt refusal and before the store; `block-engine` gains `pane_scrollback_sealed` and stores bytes it cannot read; schema 3's step deletes the plaintext rows under `secure_delete` and truncates the WAL. Missing key: rows deleted, a new key minted on the next save, each pane says why. Refused key: rows kept, no key minted, nothing saved that run, the pane and Settings say why in macOS's words. Restore switched off: rows and the key item deleted. SECURITY.md's "there is no Keychain", the `keychain` row in `macos.rs` and `docs/AGENTS.md:267-268` change in that commit.

### 5. The resume (FR-008 to FR-010; blocked)

Proposed in the IPC brief: `thread_resume(thread_id)` beside `thread_start`, sharing `launch_thread`'s registration but not `start_thread_agent`'s first lines, because those mint a `ThreadId` and place a worktree (`commands.rs:5147-5170`); the resume uses the stored id, the stored `cwd`, the stored `resume_id`, model and permission mode, and a `profile_id` that `Thread` starts recording at launch. `scrollback_load` answers `{ body, saved_at, unreadable }`. The snapshot records the live Thread ids (`threads`), and the window resumes exactly those after `loadRecentThreads`, each drawn from its stored row until its resume answers.

## Protected surfaces

`CLAUDE.md` requires a plan and a review before any of these changes. Each brief asks for GO or NO-GO for starting code, a P1 or P2 only with a concrete input, everything else P3.

| Surface | Why this spec needs it | Brief |
|---|---|---|
| The SQLite schema in `block-engine` | Sealed rows in their own table; schema 2 to 3; the step that removes plaintext rows | `docs/superpowers/plans/2026-11-17-055-review-brief-sqlite-schema.txt` |
| The IPC command surface in `tervin-app` | `thread_resume`; `scrollback_load`'s answer; the profile a Thread records; the boot time | `docs/superpowers/plans/2026-11-17-055-review-brief-ipc.txt` |
| The Keychain (not on `CLAUDE.md`'s list; the coordinating session asked for its own review, and it reverses a SECURITY.md decision) | The key's lifecycle, a missing or refused key, and that nothing reaches disk unsealed | `docs/superpowers/plans/2026-11-17-055-review-brief-keychain.txt` |

**Not touched**: the daemon and its protocol (a restore after a reboot is the path where no supervisor answers, which exists), the PTY, the OSC scanner, Block capture, the shell-integration hooks, the rules engine's policy, approvals and audit, and the ledger's seal. A resumed Thread passes the gate its adapter already installs on every start (`claude/mod.rs:586`; Codex's app-server policy, `docs/AGENTS.md:58-59`).

## What was built, and what was not

Built on this branch (tasks.md has each test name): FR-001, FR-002 apart from the saved time, FR-003, FR-005. Not built: FR-006 to FR-010, all behind their reviews. Not measured: how long serialising a 2,000-line pane takes on the window's thread (T013), which is what the checkpoint costs every 30 seconds per pane with new output.

**Merge order.** The checkpoint makes the existing plaintext row fresher; it does not add a kind of data to disk, since a quit writes the same screen. It should still not reach `main` before the seal, so that the owner's decision is in force the first time a row is written every 30 seconds: this branch merges with or after the seal's tasks.
