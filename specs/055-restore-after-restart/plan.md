# Implementation Plan: Restore after a restart

**Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`) | **Date**: 2026-11-17, revised 2026-11-19 after round 1 of the three reviews | **Spec**: [spec.md](spec.md)

## Where this sits

An owner-requested addition beside the waves of `docs/superpowers/plans/2026-11-14-road-to-standard.md`, as 051 and 053 were. It is not in a wave. It touches gap 19 of that plan's table ("An agent's conversation resumed after a restart", spec 027 US4, 045): 027 US4.3 built the adapter half (`thread/resume` where a Thread ran, `thread/fork` anywhere else), and this spec builds the route that calls it after a relaunch, for Claude Code only (see I2, I3 below). It does not need 045.

## Summary

Most of a restore exists: the snapshot, the per-pane output, the per-pane live handback, the Threads read back from the database. Four things are added.

1. **Nothing restorable is dropped** (G2). `buildSnapshot` stops leaving out a pane an agent was seen in, and records which session it saw. Window only. Built.
2. **The window saves output while it flows** (G1), every 30 seconds for the panes that wrote any, through the existing save. Window only. Built.
3. **A restored pane says what it is** (G4): its old output faint, the existing line unchanged, then a line naming the new shell and its start time, and, where an agent was seen, the session and the command that continues it. Window only. Built.
4. **The seal and the resume** (G3, G5), narrowed on 2026-11-19 after round 1 of the three reviews. The restore copy of each pane's output is sealed in the host with a key in the login keychain, and the old plaintext table is emptied and closed to every build. A Claude Code Thread started from the composer, and idle when Tervin last ran, is relaunched under its own id. These are the protected surfaces below. Not built.

## Round 1 findings and answers (2026-11-19)

Round 1 ran on 2026-11-19 with the three briefs `docs/superpowers/plans/2026-11-17-055-review-brief-{sqlite-schema,ipc,keychain}.txt`, and its records are `reviews/sqlite-schema-round1.md`, `reviews/ipc-round1.md` and `reviews/keychain-round1.md`. All three said NO-GO. The findings are numbered here in each record's order. Each answer is one of three kinds: **changed** (the design now does something else, and the row says where), **narrowed** (055 no longer does or claims it, and the row says what the person sees instead), or **declined** (with a reason). None is declined. The owner's rule for converging is applied throughout: where a finding could be met either by narrowing what 055 does or by adding mechanism, it is narrowed; where only mechanism meets it, the mechanism is the reviewer's own smallest form or smaller, and the row says so.

### The SQLite schema

| # | Finding (round 1) | Kind | Answer | Where |
|---|---|---|---|---|
| S1 | P1. Plaintext a prune freed before the upgrade stays on the freelist; the step's `DELETE` finds no row and cannot reach it | narrowed | 055 no longer claims that the bytes of output saved before the seal are gone from the file. It deletes the rows and makes the old table refuse every insert; it runs no `VACUUM` and sets no `secure_delete`. What the person sees: Settings' restore row and SECURITY.md say that output saved before the seal was deleted as rows, that its bytes can stay in the database file's free space until SQLite reuses it, and that running `VACUUM` on the file while Tervin is closed removes them. | §5; spec US3 AS6, Not claimed |
| S2 | P1. The version stamp commits before `wal_checkpoint(TRUNCATE)` succeeds, and the next open sees version 3 and skips the step | narrowed | There is no version stamp and no step: `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The delete runs on every open inside `migrate`'s transaction, where it does nothing once the table is empty, so no open can skip it. 055 makes no claim about the WAL, so nothing waits on or verifies a checkpoint and no cleanup-pending flag is kept. | §5 |
| S3 | P1. An already-open schema-2 app writes plaintext with its old `INSERT OR REPLACE` after the upgrade | changed; new mechanism, the reviewer's own | A `BEFORE INSERT` trigger on `pane_scrollback` that raises `ABORT`, in the additive batch, in the same transaction as the delete. It stops every build from before the seal, one already running and one started later, which is what lets the version stay at 2: a schema-2 build still opens the file and keeps its Blocks, Threads and history, and only its save of a pane's output fails, an error that build already discards (`ui/src/lib/store.ts:5472-5479`, `.catch(() => {})`). | §5 |
| S4 | P2. A pane whose plaintext row the upgrade deleted cannot say why its output is missing | narrowed | No per-pane notice, and the migration records nothing. On the first launch after the upgrade a pane comes back with no earlier output and says only that it is a new shell, with the time (US1 AS4); Settings' restore row says that output saved before the seal was deleted. | §5; spec US3 AS6 |

### The IPC surface

| # | Finding (round 1) | Kind | Answer | Where |
|---|---|---|---|---|
| I1 | P1. A container Task's Thread could be resumed on the host while its container may still write to the checkout | narrowed | Only a Thread launched through `launch_thread` (the composer and the handoff, `crates/tervin-app/src/commands.rs:5092-5127`) qualifies. That path never sets a container: `thread_launch_config` (`:5214-5251`) leaves `LaunchConfig.container` unset, a container is set only by the Board's launch (`crates/tervin-app/src/work.rs:4703`), and the Board registers its Threads through `work.rs:5181`, which writes no launch record. A Task's Thread comes back as today, "did not survive the restart · was {doing}" or done; Settings' restore row says which Threads are resumed. | §7.1, §7.4; spec US5 AS3 |
| I2 | P1. An ACP agent handling `session/load` can read files before the person types | narrowed | Only Claude Code Threads qualify; no ACP Thread is resumed automatically in 055. Its row reads as today. | §7.1; spec US5 AS3 |
| I3 | P2. The launch path leaves no resume id, no resolved model and the literal `default` mode on the row, so a resume has nothing true to read | changed; new mechanism, needed for any resume | The drain writes the `resume_id` a `thread.started` event reports into the row, JSON and indexed column. Registration writes the launch's resolved permission mode into the row's existing `permission_mode`, and `thread_set_permission_mode` (`commands.rs:5484-5494`) writes a mode the adapter confirmed. A qualifying launch records `launch`: the profile id, a digest of the profile, the model, the effort and the canonical directory. A row with no resume id is refused with "Tervin has no saved session id for this Thread." The Codex transport and Codex's reading of `default` leave with Codex (I2's narrowing to Claude Code). | §7.1 |
| I4 | P2. A Thread with no recorded profile would resume under the current default, another account's binary and environment | changed and narrowed | No fallback to any default. The resume looks the recorded profile id up exactly (`crates/tervin-app/src/state.rs:1475-1481` answers nothing for an unknown id) and refuses a profile that is gone, now runs another runtime, or whose digest differs from the one recorded at launch, which is any edit to its binary, arguments, environment, endpoint, model or mode. It then passes `resolve_launch` (`commands.rs:5024-5089`) exactly as a launch does: missing secrets, a built-in's binary, the model and effort choices. A row from before 055 has no record and is not resumed. The gated-transport half is Codex's and leaves with Codex. | §7.2 |
| I5 | P2. A directory that still exists inside a listed worktree can resolve through a symlink to another checkout | changed and narrowed | The launch records the canonical directory, and the resume refuses unless the directory's canonical path today equals it and, for a worktree Thread, unless `git worktree list --porcelain` lists the canonical worktree on the recorded branch. Codex's `thread/read`-or-`thread/fork` half leaves with Codex. | §7.2 |
| I6 | P2. Stop, resume and a verdict can disagree about who owns a session; a stopped Thread in an old snapshot comes back | changed and narrowed | Eligibility is the host's `launch` record and not a snapshot list (FR-010's list is gone): `thread_stop` clears it before it answers, the drain clears it when the session ends while Tervin runs, and a refusal clears it. The resume holds `state.verdicts` (`state.rs:970`, the lock `thread_stop` already takes at `commands.rs:6252`) from its first read to its last registration, `thread_forget` and `threads_forget_all` take it too, and a Thread already live is skipped, so a second call starts nothing twice. A Task's Thread is never resumed (I1), so no verdict, archive or Send back meets a resume. | §7.3 |
| I7 | P2. The Deck's state cannot establish eligibility, idle readiness or the history to show | changed and narrowed | The host reads candidates from every `threads` row with a launch record, independent of the 60-row page and of whether any pane restores. Only a Thread whose last recorded state is `idle` or `completed` qualifies, so there is no interrupted-turn fact to carry: a Thread that was mid-turn is not resumed and reads as today. The host registers a resumed Thread as `Idle` itself, because Claude Code says nothing until it is prompted, and its first timeline line says what is and is not known. The timeline from before the restart is not merged into the live view in 055, and that line says so. | §7.3, §7.4 |
| I8 | P2. `kern.boottime` later than the snapshot can announce a reboot that did not happen | narrowed | The Mac-restart wording and `booted_at` are out of 055. The pane's line keeps "after Tervin restarted", which is true whether or not the Mac restarted. T017 is DEFERRED with this finding. | spec Not claimed |

### The Keychain seal

| # | Finding (round 1) | Kind | Answer | Where |
|---|---|---|---|---|
| K1 | P1. `errSecItemNotFound` can come from a keychain that is only unavailable, and point 5 then deletes rows that could still be opened | narrowed | No automatic deletion and no replacement key on any status. Every failure to read the key (not found, Deny, locked, anything else) means the same thing for the rest of the run: the rows are kept, no key is minted, no output is saved, and the pane and Settings say so in macOS's words. The read and the add name the login keychain explicitly. A key is minted only when no sealed row exists. Discarding rows that will never open again is the person's act: Restore off, on, and a relaunch. | §4.2 |
| K2 | P2. A launch where the key is refused rewrites the layout with new pane ids, so the next launch looks for rows that do not exist and the kept rows are retained away | changed; window, small | Rows are keyed by a pane's output key, which a restored pane inherits (`SavedPane.outputKey`), and no longer by the pane id each restart replaces. A run that saves no output still writes a layout whose panes name the rows they came from, and retain keeps those rows. With no purge on any key failure (K1), a later lookup never reads as ordinary absence. | §6 |
| K3 | P2. Two first saves can mint two keys; a crash between the add and recording the id leaves an untracked item | changed; less mechanism than round 1 | One fixed account and no key id in `kv`. Lookup and mint run under one host mutex shared by loads and saves; the mint is an add that never replaces, and `errSecDuplicateItem` means another process minted first, whose key is then read. With one account there is no pending id to record, and no item a crash can leave untracked. | §4.2 |
| K4 | P2. Switching restore off can leave a row sealed under a deleted key; an empty retain list during normal saving retires the key | narrowed | Tervin never deletes the key item. Switching restore off deletes every row, and each save while it is off deletes again, which removes a row from a save that had already left the window. No key is retired, so no row can name a retired key. Settings says the item stays in the login keychain as "Tervin restored terminal output", opens nothing once the rows are gone, and can be deleted in Keychain Access. | §4.4 |
| K5 | P2. NUL-separated associated data lets two different (pane, program) pairs encode the same | changed | A versioned, length-prefixed encoding with an explicit tag for a program present or absent. | §4.3 |
| K6 | P2. The plaintext test and the documents claim more than the seal covers: a marker printed by a command also reaches `blocks.output_inline` | narrowed | The claim, the test and the documents are scoped to the restore copy. The test hands a marker to the save directly, so no command ran and no Block holds it, proves the round trip, then reads the database file and its WAL. | §4.5; spec US3 AS1, SC-002 |

### What 055 no longer does after this revision

- Resume a Codex, ACP, local-model or Muse Thread, a Task's Thread from the board, or a Thread in a container. Each comes back as a row, as today.
- Resume a Thread that was mid-turn. It reads as today: "did not survive the restart · was {doing}".
- Resume a Thread that a build before 055 launched (no launch record), or under any profile but the one it started with, unchanged.
- Show a resumed Thread's timeline from before the restart in its live view.
- Say "after this Mac restarted".
- Recover by itself from a key it cannot read: no deletion, no new key, until the person switches restore off and on.
- Delete the Keychain item when restore is switched off.
- Erase the bytes of output an earlier build saved in plaintext, or tell a pane after the upgrade that its earlier output was deleted.
- Record the live Threads in the snapshot (FR-010's `SessionSnapshot.threads` is gone).

### Mechanism that remains, each the smallest that meets its finding

The insert trigger (S3); the resume id the drain writes, the permission mode registration and the mode command write, and the launch record (I3); the profile digest (I4); the canonical-directory and worktree checks (I5); the launch record cleared by stop, by the session's end and by a refusal, and the existing lock taken by forget (I6); the host registering a resumed Thread as idle (I7); the output key (K2); the host mutex and the add-only mint (K3); the encoding (K5).

## Technical Context

**Language/Version**: Rust 1.82 MSRV (host), TypeScript with React 19 (window).

**Primary Dependencies**: none new for what is built. The seal makes three crates already in `Cargo.lock` direct dependencies of `tervin-app`: `objc2-security` 0.3.2 (`Cargo.lock:2954`, already there through the `objc2` crates, with the `SecBase`, `SecItem` and `SecKeychain` features; its `rust-version` is 1.71), `ring` 0.17.14 (through `rustls`) and `zeroize` 1.9.0. `security-framework` is not added: round 1 found that its plain setter can update a duplicate item, that its item `delete()` discards the status, and that its 3.7.0 manifest requires Rust 1.85. `getrandom` 0.3.4 and `sha2` 0.11.0 are already direct dependencies. `cargo deny check` runs in the commit that adds them.

**Storage**: the snapshot keeps its place in `workspaces` (`last-session`) and gains two optional fields per pane, `agentSession` (built) and `outputKey` (§6), under the reading `name`, `titlePinned` and `backendId` were added under (`ui/src/lib/session.ts:150-163`): a file without one has no session to name and keeps its output under the pane's id, which is what its absence says, so `SESSION_VERSION` does not move. The workspace database stays at schema 2 and gains one table, one index and one trigger in the additive batch (§5). A `Thread` row gains one JSON field, `launch`, with a serde default; the `threads` table's columns do not change.

**Testing**: `pnpm exec vitest run --maxWorkers=4` for `session.ts` (pure) and a real xterm in `terminal-restore-copy.dom.test.tsx`, with the Tauri boundary stubbed as that file already stubs it and says so. The seal's tests run against a real Keychain item in a throwaway file keychain: on this machine, on 2026-11-17, `security create-keychain -p … <scratch>/probe.keychain-db`, `add-generic-password`, `find-generic-password -w`, `delete-generic-password` and `delete-keychain` all succeeded without a dialog and left the user's search list unchanged. A test creates its keychain that way and opens it through `objc2-security`'s `SecKeychain::open` and `unlock`; production code takes the keychain as a parameter and is given the login keychain (`SecKeychain::copy_domain_default`). The schema's tests open real files with two connections. The resume's tests drive the real `claude` where installed (returning early and saying so where not), with a real profile and real directories. What no test here can show is the dialog an ad-hoc-signed rebuild gets (Q1): a person has to see that (T018).

**Target Platform**: macOS.

**Constraints**:

- *Restored bytes never reach a `BlockBuilder`* (CLAUDE.md, "A pane may say its session is live…"). Everything restored is `term.write`, as today.
- *A pane says it is live only when a supervisor handed it back.* The new lines are written only on the path where `attachPty` answered `false` (`TerminalPane.tsx:4237-4242`).
- *Nothing is sent that the user did not attach; nothing is typed into a pane.* The agent line names a command and types nothing (Q2's default). A resumed Thread is started with no prompt.
- *State that changes per frame does not live in React.* The checkpoint's "this pane wrote output" mark is a module-level `Set` beside `handlesByPane` in `TerminalPane.tsx`, written from the output callback and taken by a timer; the store never sees it.
- *No plaintext restore copy is written more often before the seal exists.* The 30-second checkpoint (`859137b8`) merges with or after the seal ("Merge order", below).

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
- then, whether or not anything was saved, `restoredAgentBanner(agent)` when the pane carries one, and `newShellBanner(startedAt, program)`: "a new shell, started HH:MM after Tervin restarted", or for a pane restored with a program, "started again at HH:MM after Tervin restarted, as a new process". The time is `formatClock` (`ui/src/lib/time.ts:65`), the clock History already uses. "After Tervin restarted" is true whether or not the Mac did; the boot-time wording is out of 055 (I8).

The agent line for `claude-code` names `claude --resume <id>`, the flag the adapter passes (`claude/mod.rs:464-466`) for the id that names the transcript `pane_agents.rs` reads (`:55-58`, `:293`). For any other agent the line names the agent and the id and no command, because no other agent's command has been observed with an id read from a pane.

### 4. The seal (FR-006; blocked on the Keychain review, round 2)

#### 4.1 Where it runs

A new `crates/tervin-app/src/scrollback_seal.rs` owns the key and the cipher, and nothing else in the tree reads the key. `save_scrollback` (`commands.rs:8112-8136`) runs, in order: the password-prompt refusal (unchanged); the trim to the last 256 KiB at a UTF-8 boundary, moved from `Store::save_scrollback` (`crates/block-engine/src/store.rs:2265-2296`) because the store no longer sees text; the seal; `Store::save_sealed_scrollback`. `block-engine` has no crypto and is never handed the text.

#### 4.2 The key

One generic-password item: service `dev.tervin.app.scrollback` (the bundle identifier is `dev.tervin.app`, `crates/tervin-app/tauri.conf.json:5`), account `restore-key`, label "Tervin restored terminal output". It lives in the login keychain, which the add names with `kSecUseKeychain` and the read names with `kSecMatchSearchList`, so neither depends on the default keychain or the search list. Default access, which trusts the application that created the item (Q1 (a)). `kSecAttrSynchronizable` is not set and `kSecUseDataProtectionKeychain` is not used, so the item is a file-based login-keychain item that iCloud Keychain does not sync.

For each run the host holds one `Mutex<SealState>`, shared by every load and save, so lookup, mint and first use are one critical section:

- *Unknown*, at launch. The first load or save reads the item with `SecItemCopyMatching`. Found: *Ready*, holding the key.
- *Not found, and `Store::any_sealed_scrollback()` answers false*: mint. 32 bytes from `getrandom`, then `SecItemAdd`, which never replaces an existing item. Success: *Ready*. `errSecDuplicateItem`: another process minted first; read again, once, and take its key. Any other status: *Unavailable*.
- *Not found, and a sealed row exists*: *Unavailable*. The rows may belong to a keychain that is only unreachable now (K1), so nothing is deleted and no key is minted.
- *Any other status* (Deny, Cancel, a locked keychain whose unlock dialog was dismissed, an unavailable volume): *Unavailable*, with macOS's message for the status from `SecCopyErrorMessageString`.

*Unavailable* is final for the run: no second dialog, no mint, no deletion. Every save answers the refusal sentence; every load of an existing row answers `unreadable` with it (§8), and the pane draws it once: "Output saved before this launch was not opened: macOS did not give Tervin the key that sealed it ({macOS's message}). It is kept, and no output is being saved this run. If the key is gone for good, switch Restore off and on in Settings and relaunch to discard it." Settings' restore row says the same while it holds. Off, on and a relaunch is the explicit reset: off deletes every row (§4.4), so the next run finds no row and mints.

In memory: the 32 bytes are read into a buffer Tervin owns, `ring::aead::LessSafeKey` is built from it, and the buffer is cleared with `zeroize`. That is all that is claimed: copies inside the Security framework and its FFI, `ring`'s expanded key, and the text itself in IPC and in the renderer are not wiped, and a key loaded at the start of a run stays usable for that run if the keychain locks later.

#### 4.3 The cipher

AES-256-GCM through `ring::aead::AES_256_GCM`, a fresh 96-bit nonce from `getrandom` for every seal, the full 16-byte tag, and the text handed back only after `open_in_place` authenticates it. The associated data is

```
b"tervin-restore-seal\x01"
‖ u32 big-endian length of the output key ‖ the output key (UTF-8)
‖ 0x00                                        when the row has no program
  or 0x01 ‖ u32 big-endian length ‖ program   when it has one
```

so `(pane "p", program "x\0y")` and `(pane "p\0x", program "y")` differ, and `None` differs from `Some("")`. The row's program is compared before opening, as today, so a row saved for another program is absent rather than unreadable; a row whose tag fails is `unreadable` for that pane alone. Volume: round 1 counted about 12.6 million checkpoint seals a year for twelve continuously busy panes, against the 2^32 random-nonce limit per key, which is over three centuries at that rate.

#### 4.4 Switching restore off

The window's off branch (`store.ts:5436-5443`) calls `scrollbackRetain([])`, which deletes every sealed row; that branch runs on every save while restore is off, so a sealed row from a save that had already left the window when the switch moved is deleted by the next save, at the latest the first save of the next launch. The Keychain item is not deleted, so no key is ever retired and no row can name one. Settings, with restore off, says: "Saved output is deleted. Its key stays in your login keychain as 'Tervin restored terminal output' and opens nothing now; you can delete it in Keychain Access."

#### 4.5 What is claimed, and the test that holds it

Claimed: no code path writes the restore copy of a pane's output to disk unsealed, and none falls back to plaintext when the key is unavailable. Not claimed: Blocks (`blocks.output_inline`, `store.rs:763`), the layout in `workspaces`, and each sealed row's metadata (output key, program, directory, saved time) are plaintext, as before.

`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`: a marker handed to `save_scrollback` directly, so no command ran and no Block holds it; loaded back through the same route `scrollback_load` takes, to prove it was saved; then the database file and its `-wal` read as bytes while the store's connection is still open, so a close-time checkpoint cannot hide a copy. Beside it: `a_row_moved_to_another_pane_does_not_open`, `a_key_that_cannot_be_read_keeps_the_rows_and_saves_nothing_this_run` (not found with rows, and a refused read), `two_first_saves_mint_one_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`.

#### 4.6 The documents, in the same commit

`SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true: one item in the login keychain; it protects the restore copy in a copy of the database whose holder does not also have the key (a backup or a migration can carry the keychain too); under Q1 (a) another process reading it gets a dialog, under (b) it would not; a changed build can ask at its first read, and Allow Once can ask again at a later launch; iCloud Keychain does not sync it; a key read at the start of a run stays usable for that run; Blocks, the layout and row metadata are readable; and output saved before the seal was deleted as rows, its bytes possibly still in the file's free space (§5).

### 5. The schema (FR-007; blocked on the schema review, round 2)

`SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. In the batch in `Store::migrate` (`store.rs:295-`), beside `pane_scrollback` (`:480-489`):

```sql
CREATE TABLE IF NOT EXISTS pane_scrollback_sealed (
    pane_key  TEXT PRIMARY KEY,
    saved_at  TEXT NOT NULL,
    program   TEXT,
    cwd       TEXT,
    nonce     BLOB NOT NULL,
    sealed    BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS pane_scrollback_sealed_saved_at ON pane_scrollback_sealed(saved_at);
CREATE TRIGGER IF NOT EXISTS pane_scrollback_retired
    BEFORE INSERT ON pane_scrollback
BEGIN
    SELECT RAISE(ABORT, 'saved terminal output is sealed since spec 055; this build cannot write it');
END;
```

and, after the batch and in the same `IMMEDIATE` transaction, on every open, `DELETE FROM pane_scrollback`. The triggers `runs_refuse_update` and `runs_refuse_delete` (`:596-605`) are the precedent for a refusal living in the batch, and `reindex_annotations` (`:678-`), which runs outright on every open, is the precedent for a statement that is idempotent rather than counted. Once the old table is empty the delete does nothing.

Why no version bump. Round 1 kept schema 3 because without it a schema-2 build could write plaintext again. The trigger is in the file, so neither a schema-2 build already running when this one opens the file nor one started afterwards can insert into `pane_scrollback`: its statement (`INSERT OR REPLACE`, `:2285`) fires `BEFORE INSERT` triggers and aborts. The bump's cost was that every schema-2 build refuses the whole workspace database (`FutureSchema`, `:186-200`), Blocks, Threads and history included, and with the trigger it buys nothing. The adoption argument (`:41-57`) is unchanged: nothing is dropped or renamed, and the table, index and trigger are in the batch, so a fresh file and an adopted one end with the same objects, which `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5353`) checks.

Store API: `save_sealed_scrollback(pane_key, program, cwd, nonce, sealed)`; `load_sealed_scrollback(pane_key, program) -> Option<SealedRow { saved_at, nonce, sealed }>`, which keeps today's program filter; `any_sealed_scrollback() -> bool` for §4.2; `retain_sealed_scrollback(keep)` and `prune_sealed_scrollback(days)`, with the placeholder discipline of `:2323-2354`. The plaintext `save_scrollback` and `load_scrollback` are removed, and so are the old table's retain and prune, since the open-time delete empties it; the startup prune (`state.rs:1202-1206`) prunes the sealed table. Round 1 found no other reader of `pane_scrollback`.

What is claimed about the plaintext an earlier build saved: its rows are deleted the first time this build opens the file, and no build can add one afterwards. Not claimed: that its bytes are gone. A page SQLite freed before the upgrade, a page this delete frees, and a WAL frame holding either stay until SQLite reuses the space; `VACUUM` run on the file while Tervin is closed removes them. A pane whose row was deleted says only that it is a new shell (US1 AS4), and Settings' restore row says that output saved before the seal was deleted.

Tests, in the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` move to the sealed API; the UTF-8 tail-trim assertion moves to the host with the trim. New, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, and `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`.

### 6. The output key (K2; window; with the Keychain review, round 2)

`SavedPane` gains `outputKey?: string`: the key the pane's saved output is under. `buildSnapshot` writes `pane.restoreKey ?? id`; `parseSnapshot` keeps it only as a nonempty string and otherwise the pane's own id stands; `planRestore` sets `restoreKey` from `saved.outputKey ?? saved.id` (`session.ts:506`), so a restored pane inherits it; `saveSession` saves each pane under it and retains the snapshot's output keys (`store.ts:5472-5496`). If two panes would carry the same key, the first keeps it and the second uses its own id. `layouts.ts` classifies `outputKey` as `dropped` in `COMMITTED_PANE_FIELDS` (`:346`), so a committed layout never points at somebody's saved output. `SESSION_VERSION` does not move, for `backendId`'s reason.

What follows: a pane keeps one row across any number of restarts. A run in which the key is unavailable saves no output and still writes a layout whose panes name the rows they came from, so the next launch that can read the key restores them. A pane held at a password prompt across a restart keeps its older row too, which today it loses.

Tests: `a_restored_pane_saves_under_the_key_its_output_came_from` in `session.test.ts`, and `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `terminal-restore-copy.dom.test.tsx`, where `scrollback_save` refuses and a second restore from the snapshot just written asks for the original key.

### 7. The resume (FR-009, FR-010; blocked on the IPC review, round 2)

#### 7.1 What a launch records

`Thread` (`crates/tervin-core/src/thread.rs:146-174`) gains `launch: Option<LaunchRecord>`, serde default `None`:

```rust
pub struct LaunchRecord {
    pub profile_id: String,
    pub profile_digest: String,   // SHA-256 (sha2) of the profile as loaded, serde_json
    pub model: Option<String>,    // what LaunchConfig carried
    pub effort: Option<String>,
    pub cwd_canonical: String,    // canonicalize(placement.cwd()) at registration
}
```

`register_launched_thread` (`commands.rs:5258-`) writes it only when called from `launch_thread` and the profile's runtime is `claude-code`; the Board's call (`work.rs:5181`) writes none. `StartedThread` carries the resolved model, effort and permission mode from `thread_launch_config` so registration can record them. Registration also writes the resolved permission mode (the request's, else the profile's, else `default`) into the row's existing `permission_mode`, which today stays at `Thread::new`'s value.

The digest covers what the profile holds, which is what the profiles file already stores in plaintext: binary, arguments, environment values typed into the profile, the names (not values) of secrets read from the environment, endpoint, model and mode. A secret's value changing in the environment is not detected and does not need to be: it is the same account's credential.

Three writes keep the row current, each through `upsert_thread` (`store.rs:1703-1716`), which writes the JSON and the indexed `resume_id` together:

- the drain (`commands.rs:5334-5428`) writes the `resume_id` of a `thread.started` event that carries one, when it is a short token (`^[A-Za-z0-9._-]{1,128}$`), since it becomes an argument;
- `thread_set_permission_mode` writes the mode after the adapter confirmed it;
- the drain clears `launch` when `events.recv()` returns `None`, which is the session ending while Tervin runs, and `thread_stop` clears it before it answers.

#### 7.2 The checks

One new command, `threads_resume_after_restart() -> Vec<ResumeOutcome>`, where `ResumeOutcome { thread_id, resumed: Option<ThreadStartResponse>, refused: Option<String> }`. It reads every `threads` row whose JSON has a `launch` (a store query, newest first, not the 60-row page) and takes each in turn:

1. Live in `state.threads` already: skipped, no outcome.
2. Last recorded state not `idle` or `completed`: `launch` cleared, no outcome; the row reads as today ("did not survive the restart · was {doing}"), which is true.
3. No resume id: refused, "Tervin has no saved session id for this Thread, so it was not resumed."
4. The profile, looked up by its exact id: gone, "The profile it started with (`{id}`) is no longer configured, so it was not resumed under another one."; runtime not `claude-code`, "Profile `{name}` no longer runs Claude Code, so it was not resumed."; digest differs, "Profile `{name}` has changed since this Thread started, so it was not resumed with settings it did not start with. Start it again from the composer."
5. `resolve_launch(Some(profile_id), model, effort)`: its own refusal, prefixed "Not resumed: ".
6. The directory: missing, "Its directory {cwd} is gone; it was not resumed anywhere else."; `canonicalize(cwd)` differs from `cwd_canonical`, "{cwd} now leads to {canonical}, not the directory it ran in; it was not resumed anywhere else."; a worktree Thread whose canonical worktree `git worktree list --porcelain` no longer lists on `refs/heads/{git_branch}`, "Git no longer lists its worktree {path} on {branch}; it was not resumed."
7. `thread_launch_config` with the stored `ThreadId`, the stored `cwd`, `prompt: None`, the recorded model and effort and the row's `permission_mode`, then `runtime.resume(resume_id, config)`. An error: refused, "Claude Code did not start: {error}". The adapter is the one every launch uses, so the `PreToolUse` gate is installed as on every start (`crates/agent-runtime/src/claude/mod.rs:565`).
8. Registered through `register_launched_thread`, which gains the stored row as an optional argument: given one, it updates that row (keeping `created_at`, `task_title`, `cost`, `counts`, `resume_id` and `launch`) and sets and persists `Idle`, where a launch builds `Thread::new` with `Starting`; it inserts the worktree grant as a launch does; it emits `thread://launched`. Outcome: resumed.

Every refusal clears `launch`, so each is said once and the row then reads as today.

#### 7.3 Ordering and ownership

The command holds `state.verdicts` from its first read to its last registration. `thread_stop` already takes it (`commands.rs:6252`); `thread_forget` and `threads_forget_all` (`:4774-4789`) take it too. A stop or a forget therefore lands before the resume reads the row or after the resumed Thread is registered, and the resumed Thread is live and can be stopped like any other. A second call in the same run (a reloaded webview) finds every resumed Thread live and every refused one without a record, and starts nothing. A Task's Thread has no record, so the Board's verdict, archive and Send back never meet a resume.

Eligibility therefore lasts exactly as long as the session was open when Tervin last ran: it is set at launch, survives a crash or a quit, and is cleared by a stop, by the session ending while Tervin watches, and by a refusal. Whether a ⌘Q quit lets the drain see its sessions end before the process exits, which would clear their records, has not been observed (T026).

#### 7.4 The window

After `loadRecentThreads` (`ui/src/App.tsx:582`; `store.ts:5586-`), and only while `appearance.restoreSession` is on, the window calls `threads_resume_after_restart` once. A resumed Thread arrives through `thread://launched`, whose listener (`App.tsx:680`) replaces the stored row with the live one; the window writes its first timeline line from the outcome: "Relaunched after Tervin restarted, with Claude Code session {id}. Nothing has been sent to it. Claude Code shows whether it found the conversation when you send your next message. The timeline from before the restart is not shown here." A refused Thread keeps its stored row and draws the refusal under today's line. Settings' restore row adds: "A Claude Code Thread started from the composer, and idle when Tervin closed, is relaunched with its session. Other Threads come back as rows."

With restore off nothing is resumed, and the records stay; a Thread still qualifying at a later launch with restore on is resumed then.

#### 7.5 What reaches the agent

With `prompt: None` the adapter writes no user message: its only startup write of one is the `Some(prompt)` branch (`claude/mod.rs:742-747`). It sends the `initialize` control request (`:736-740`), as every launch does. The person's own `SessionStart` hooks run, as they do for `claude --resume` typed in a terminal. A Thread whose last turn was unfinished is not resumed (§7.2, step 2), so there is no deferred tool for Claude Code to retry. Not observed: a promptless `--resume` in stream-json mode on the real CLI, in a worktree and in a shared tree, sending nothing and answering the next prompt from the resumed conversation (T025).

### 8. `scrollback_load`'s answer (FR-008; blocked on the IPC review, round 2)

`scrollback_load(pane_key, program)` answers `{ body: Option<String>, saved_at: Option<String>, unreadable: Option<String> }`. A row for another program is absent, as today. `saved_at` is the matching row's, returned whether or not it opened. `unreadable` is set when a row exists and was not opened, and says why: the key is unavailable this run (§4.2), or this row did not authenticate. The pane names the row's saved time and draws `unreadable` once. Changed together: the Rust response (`commands.rs:8141-8153`), its wrapper (`ui/src/lib/api.ts:3090-3091`), the reader (`TerminalPane.tsx:3973-3990`), the test fixtures, and the e2e calls (`tests/e2e/persistence.e2e.ts:167`, `:441`). `scrollback_save`'s refusal when the key is unavailable reaches Settings' restore row through the window's store.

## Protected surfaces

`CLAUDE.md` requires a plan and a review before any of these changes. Round 1 said NO-GO on all three; this revision answers it above. Each round 2 brief asks for every round 1 finding CLOSED or OPEN, a P1 or P2 only with a concrete input, everything else P3, and GO or NO-GO. Round 3 is the last; what is open after it is deferred out of this spec with its finding.

| Surface | Why this spec needs it | Round 2 brief |
|---|---|---|
| The SQLite schema in `block-engine` | The sealed table, the retired table's trigger, the delete on every open, no version bump | `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt` |
| The IPC command surface in `tervin-app` | `threads_resume_after_restart`; the launch record and the writes that keep it current; `scrollback_load`'s answer | `docs/superpowers/plans/2026-11-19-055-review-brief-ipc-round2.txt` |
| The Keychain (not on `CLAUDE.md`'s list; the coordinating session asked for its own review, and it reverses a SECURITY.md decision) | The key's lifecycle, an unavailable key, the output key, and that nothing reaches disk unsealed | `docs/superpowers/plans/2026-11-19-055-review-brief-keychain-round2.txt` |

**Not touched**: the daemon and its protocol (a restore after a reboot is the path where no supervisor answers, which exists), the PTY, the OSC scanner, Block capture, the shell-integration hooks, the rules engine's policy, approvals and audit, the ledger's seal, the `threads` table's columns, and every adapter in `agent-runtime`. A resumed Thread passes the gate its adapter installs on every start.

## What was built, and what was not

Built on this branch (tasks.md has each test name): FR-001, FR-002 apart from the saved time, FR-003, FR-005. Not built: FR-006 to FR-010 and FR-013, all behind their round 2 reviews. Not measured: how long serialising a 2,000-line pane takes on the window's thread (T010), which is what the checkpoint costs every 30 seconds per pane with new output.

**Merge order.** The checkpoint makes the existing plaintext row fresher; it does not add a kind of data to disk, since a quit writes the same screen. It still does not reach `main` before the seal, so that the owner's decision is in force the first time a row is written every 30 seconds: this branch merges with or after the seal's tasks (T011 to T013).
