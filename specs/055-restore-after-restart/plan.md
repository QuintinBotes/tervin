# Implementation Plan: Restore after a restart

**Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`) | **Date**: 2026-11-17, revised 2026-11-19 after rounds 1 and 2 of the three reviews | **Spec**: [spec.md](spec.md)

## Where this sits

An owner-requested addition beside the waves of `docs/superpowers/plans/2026-11-14-road-to-standard.md`, as 051 and 053 were. It is not in a wave. It touched gap 19 of that plan's table ("An agent's conversation resumed after a restart", spec 027 US4, 045), and no longer does: the route that would have called 027 US4.3's adapter half after a relaunch left 055 at round 2 (§7), so gap 19 stays open, with D2 as its requirement.

## Summary

Most of a restore exists: the snapshot, the per-pane output, the per-pane live handback, the Threads read back from the database. Four things are added.

1. **Nothing restorable is dropped** (G2). `buildSnapshot` stops leaving out a pane an agent was seen in, and records which session it saw. Window only. Built.
2. **The window saves output while it flows** (G1), every 30 seconds for the panes that wrote any, through the existing save. Window only. Built.
3. **A restored pane says what it is** (G4): its old output faint, the existing line unchanged, then a line naming the new shell and its start time, and, where an agent was seen, the session and the command that continues it. Window only. Built.
4. **The seal** (G3), narrowed on 2026-11-19 after rounds 1 and 2 of the three reviews. The restore copy of each pane's output is sealed in the host with a key in the login keychain, the old plaintext table is emptied and closed to inserts from every build, and `scrollback_load` says when a row was saved and why it could not be opened. These are the protected surfaces below. Not built.

The resume (G5) is not added: it left 055 at round 2 (§7), and every Thread comes back after a restart as it did before 055 (spec.md, D2).

## Round 1 findings and answers (2026-11-19)

Round 1 ran on 2026-11-19 with the three briefs `docs/superpowers/plans/2026-11-17-055-review-brief-{sqlite-schema,ipc,keychain}.txt`, and its records are `reviews/sqlite-schema-round1.md`, `reviews/ipc-round1.md` and `reviews/keychain-round1.md`. All three said NO-GO. The findings are numbered here in each record's order. Each answer is one of three kinds: **changed** (the design now does something else, and the row says where), **narrowed** (055 no longer does or claims it, and the row says what the person sees instead), or **declined** (with a reason). None is declined. The owner's rule for converging is applied throughout: where a finding could be met either by narrowing what 055 does or by adding mechanism, it is narrowed; where only mechanism meets it, the mechanism is the reviewer's own smallest form or smaller, and the row says so.

### The SQLite schema

| # | Finding (round 1) | Kind | Answer | Where |
|---|---|---|---|---|
| S1 | P1. Plaintext a prune freed before the upgrade stays on the freelist; the step's `DELETE` finds no row and cannot reach it | narrowed | 055 no longer claims that the bytes of output saved before the seal are gone from the file. It deletes the rows and makes the old table refuse every insert; it runs no `VACUUM` and sets no `secure_delete`. What the person sees: Settings' restore row and SECURITY.md say that output saved before the seal was deleted as rows, that its bytes can stay in the database file's free space until SQLite reuses it, and that running `VACUUM` on the file while Tervin is closed removes them. *Round 2 (S5) took the `VACUUM` sentence out.* | §5; spec US3 AS6, Not claimed |
| S2 | P1. The version stamp commits before `wal_checkpoint(TRUNCATE)` succeeds, and the next open sees version 3 and skips the step | narrowed | There is no version stamp and no step: `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The delete runs on every open inside `migrate`'s transaction, where it does nothing once the table is empty, so no open can skip it. 055 makes no claim about the WAL, so nothing waits on or verifies a checkpoint and no cleanup-pending flag is kept. | §5 |
| S3 | P1. An already-open schema-2 app writes plaintext with its old `INSERT OR REPLACE` after the upgrade | changed; new mechanism, the reviewer's own | A `BEFORE INSERT` trigger on `pane_scrollback` that raises `ABORT`, in the additive batch, in the same transaction as the delete. It stops every build from before the seal, one already running and one started later, which is what lets the version stay at 2: a schema-2 build still opens the file and keeps its Blocks, Threads and history, and only its save of a pane's output fails, an error that build already discards (`ui/src/lib/store.ts:5472-5479`, `.catch(() => {})`). | §5 |
| S4 | P2. A pane whose plaintext row the upgrade deleted cannot say why its output is missing | narrowed | No per-pane notice, and the migration records nothing. On the first launch after the upgrade a pane comes back with no earlier output and says only that it is a new shell, with the time (US1 AS4); Settings' restore row says that output saved before the seal was deleted. | §5; spec US3 AS6 |

### The IPC surface

Rows I1 to I7 answered section 7, which left 055 at round 2; they stand as the record of round 1 and describe no design this spec now has.

| # | Finding (round 1) | Kind | Answer | Where |
|---|---|---|---|---|
| I1 | P1. A container Task's Thread could be resumed on the host while its container may still write to the checkout | narrowed | Only a Thread launched through `launch_thread` (the composer and the handoff, `crates/tervin-app/src/commands.rs:5092-5127`) qualifies. That path never sets a container: `thread_launch_config` (`:5214-5250`) leaves `LaunchConfig.container` unset, a container is set only by the Board's launch (`crates/tervin-app/src/work.rs:4703`), and the Board registers its Threads through `work.rs:5181`, which writes no launch record. A Task's Thread comes back as today, "did not survive the restart · was {doing}" or done; Settings' restore row says which Threads are resumed. | §7.1, §7.4; spec US5 AS3 |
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
| K1 | P1. `errSecItemNotFound` can come from a keychain that is only unavailable, and point 5 then deletes rows that could still be opened | narrowed | No automatic deletion and no replacement key on any status. Every failure to read the key (not found, Deny, locked, anything else) means the same thing for the rest of the run: the rows are kept, no key is minted, no output is saved, and the pane and Settings say so in macOS's words. The read and the add name the login keychain explicitly. A key is minted only when no sealed row exists. Discarding rows that will never open again is the person's act: Restore off, on, and a relaunch. *Round 2 (K1, K4) narrowed this again: "kept" covers rows inside the history retention, and off and on is not promised as a reset.* | §4.2 |
| K2 | P2. A launch where the key is refused rewrites the layout with new pane ids, so the next launch looks for rows that do not exist and the kept rows are retained away | changed; window, small | Rows are keyed by a pane's output key, which a restored pane inherits (`SavedPane.outputKey`), and no longer by the pane id each restart replaces. *(Round 2, K9: a key already taken within one restore is replaced by a fresh one.)* A run that saves no output still writes a layout whose panes name the rows they came from, and retain keeps those rows. With no purge on any key failure (K1), a later lookup never reads as ordinary absence. | §6 |
| K3 | P2. Two first saves can mint two keys; a crash between the add and recording the id leaves an untracked item | changed; less mechanism than round 1 | One fixed account and no key id in `kv`. *(Round 2, K7: the login keychain is opened by its path.)* Lookup and mint run under one host mutex shared by loads and saves; the mint is an add that never replaces, and `errSecDuplicateItem` means another process minted first, whose key is then read. With one account there is no pending id to record, and no item a crash can leave untracked. | §4.2 |
| K4 | P2. Switching restore off can leave a row sealed under a deleted key; an empty retain list during normal saving retires the key | narrowed | Tervin never deletes the key item. Switching restore off deletes every row, and each save while it is off deletes again, which removes a row from a save that had already left the window. No key is retired, so no row can name a retired key. Settings says the item stays in the login keychain as "Tervin restored terminal output", opens nothing once the rows are gone, and can be deleted in Keychain Access. *Round 2 (K4, S6, K8, K11) narrowed this: each successful clear deletes the rows present then, Settings reports the result it got, the item can still open earlier copies, and deleting it is not documented as anything.* | §4.4 |
| K5 | P2. NUL-separated associated data lets two different (pane, program) pairs encode the same | changed | A versioned, length-prefixed encoding with an explicit tag for a program present or absent. | §4.3 |
| K6 | P2. The plaintext test and the documents claim more than the seal covers: a marker printed by a command also reaches `blocks.output_inline` | narrowed | The claim, the test and the documents are scoped to the restore copy. The test hands a marker to the save directly, so no command ran and no Block holds it, proves the round trip, then reads the database file and its WAL. | §4.5; spec US3 AS1, SC-002 |

## Round 2 findings and answers (2026-11-19)

Round 2 ran on 2026-11-19 at `16ba679f` with the three briefs `docs/superpowers/plans/2026-11-19-055-review-brief-{sqlite-schema,ipc,keychain}-round2.txt`, and its records are `reviews/sqlite-schema-round2.md`, `reviews/ipc-round2.md` and `reviews/keychain-round2.md`. All three said NO-GO; the IPC record says section 8 may proceed on its own. New findings are numbered after round 1's in each record's order (S5 on, I9 on, K7 on). The kinds are round 1's, plus **taken out** (the feature left 055) and **taken** (a P3 adopted as worded). Round 3 is the last under the owner's cap, so every answer here narrows a promise or takes a feature out; the only additions are four small ones the coordinating session chose, each marked "addition" in its row.

### The SQLite schema (record: `reviews/sqlite-schema-round2.md`)

S1 to S4 are CLOSED.

| # | Finding (round 2) | Kind | Answer | Where |
|---|---|---|---|---|
| S5 | P2. `VACUUM` with Tervin closed can succeed while another reader pins the WAL frame holding old plaintext, so "`VACUUM` removes them" is false | narrowed | The `VACUUM` sentence is gone from the spec, this plan, Settings' copy and SECURITY.md's planned copy. What is said: the first open by this build deletes the legacy rows and installs the trigger; nothing is claimed about their bytes in free pages or the WAL, and no step is named that removes them. | §4.6, §5; spec US3 AS6, FR-007, Not claimed; tasks T013, T021 |
| S6 | P2. Off then on inside the 1.2 s debounce cancels the off save and leaves sealed rows; the off branch discards a failed clear while Settings claims deletion before any result; a pre-055 build's off clear leaves sealed rows | narrowed; window, small (addition 1) | Switching Restore off is described as what it does: each save while Restore stays off attempts a clear, and each clear that succeeds deletes the sealed rows present at that moment. The off branch keeps the clear's result instead of discarding it, and Settings reports the result it got (the time of a clear that succeeded, or the error) and never deletion before a result; the switch's notice says a clear is coming, not that one happened. Off and on is not a reset of anything, and nothing says it is. A build before 055 clears, and prunes, only the old table. | §4.4, §5; spec US3 AS5, Not claimed; T021 |
| S7 | P3. "Does nothing" on an empty table: SQLite's clear can still dirty pages | taken | "changes no row" | §5 |
| S8 | P3. AS6's "each says only that it is a new shell" should cover only panes that receive a new shell | taken | AS6 says it of a pane that receives a new shell; a pane a supervisor hands back keeps its wording. | spec US3 AS6 |

### The IPC surface (record: `reviews/ipc-round2.md`)

I1, I2 and I8 are CLOSED. I3 to I7 are OPEN and I9 to I12 are new, and every one of them is about section 7. The record's smallest path to GO was "ship section 8 and defer section 7's automatic-launch route, keeping D2 as the requirement for its replacement", and that is what this revision does: section 7, `threads_resume_after_restart` and everything only it needed (the launch record, eligibility, the session-id and permission-mode writes, the Deck's registration of a resumed Thread) left 055. D2 stays the owner's decision and is the requirement for a later spec, which starts from I1 to I12. What a restart does for a Thread is unchanged by 055 (spec.md, D2).

| # | Finding (round 2) | Kind | Answer | Where |
|---|---|---|---|---|
| I3 | P2, OPEN. A launch with no mode is recorded as `default` where the adapter passes `auto`; a refused mode change can be persisted | taken out | Section 7 is out; nothing records or passes a mode. | §7 |
| I4 | P2, OPEN. A profile edit between the digest check and `resolve_launch`; a changed credential is not shown to be the same account | taken out | As I3. | §7 |
| I5 | P2, OPEN. A checkout replaced at the same path; an isolated enrollment through a symlink outside the checkout | taken out | As I3. | §7 |
| I6 | P2, OPEN. A child that exits while Tervin runs leaves the record; Rename can write a cleared record back | taken out | As I3. | §7 |
| I7 | P2, OPEN. A promptless launch persisted `Idle` but drawn under Working; a refusal past row 60 has nowhere to show | taken out | As I3. | §7 |
| I9 | P1. A `SessionStart` hook's `initialUserMessage`, or a deferred tool recorded as a finished turn, starts a turn before anyone types | taken out | As I3. No Thread is relaunched, so nothing reaches an agent. | §7; spec US5 |
| I10 | (no priority given) The persisted state can lag the session in either direction | taken out | As I3. | §7 |
| I11 | (no priority given) Holding `state.verdicts` across the batch holds Stop and Board verdicts behind slow starts | taken out | As I3. | §7 |
| I12 | P2. `Ok` from `resume` does not establish an idle session; refusal copy; the stored-history race | taken out | As I3. | §7 |
| — | Section 8 "can proceed independently" | kept | §8 unchanged in substance: the response shape, the program filter, `saved_at` returned whether or not the row opened, and the Rust result, the wrapper, the reader, the fixtures and both e2e calls changing together. 055 registers no new command. | §8 |

### The Keychain seal (record: `reviews/keychain-round2.md`)

K2, K3, K5 and K6 are CLOSED.

| # | Finding (round 2) | Kind | Answer | Where |
|---|---|---|---|---|
| K1 | P1, OPEN. With 30-day retention and a locked login keychain, the startup prune deletes a 31-day-old sealed row before the key is read, so "every row is kept" is false | narrowed | The startup prune is unchanged: rows older than the history retention are pruned at startup whether or not the key can be read. "Kept" is promised for rows inside the retention only, in the spec, this plan, the pane's line, Settings and SECURITY.md's planned copy. | §4.2, §5; spec US3 AS3, FR-006, Edge Cases, Not claimed |
| K4 | P2, OPEN. Off and on inside the debounce; a save in flight inserting after the purge; an idle off window with no further save | narrowed | As S6. Nothing claims that a clear outlives the debounce, lands after a save in flight, or runs by a given time. | §4.4 |
| K7 | P2. `SecKeychainCopyDomainDefault` can return a custom keychain, so the item is added there and later not found | changed (addition 2) | The host opens the login keychain by its path, `Library/Keychains/login.keychain-db` under the home directory the user database records for the process's user (`getpwuid_r` through `libc`, already a direct dependency; not `$HOME`, not the domain default, not the search list). If no file is there, the run is *Unavailable* with its own sentence: nothing is minted, nothing opened, no output saved, nothing written in plaintext. | §4.2; spec FR-006, Not claimed |
| K8 | P2. Deleting the item in Keychain Access, as documented, while Tervin runs leaves it sealing new rows under the deleted key | narrowed | Deleting the item is no longer documented as a step. What a person sees if they delete it is said instead: a running Tervin keeps the key it read until it quits; at the next launch every sealed row is unreadable and said to be once, and is kept until retention prunes it or a clear while Restore is off deletes it; no key is made while a sealed row remains. | §4.2, §4.4, §4.6; spec Not claimed |
| K9 | P2. A snapshot holding `(id A, outputKey B)` and `(id B, outputKey B)` gives both panes key `B`; two processes restoring one pane both inherit its key | changed (addition 3) within one restore; narrowed for two processes | `planRestore` gives a pane whose output key an earlier pane in the same plan already took its new pane id, a fresh random UUID (`ui/src/App.tsx:3250`), as its key, so it restores no output and shares no row; one test is named for it. Two Tervin app processes on one workspace database are not supported for restore, and the spec says what can happen. | §6; spec FR-013, Edge Cases, Not claimed; T020 |
| K10 | P2. The proposed direct `zeroize` 1.9.0 needs Rust 1.85, above the declared 1.82 | changed (addition 4, which replaces a dependency) | No `zeroize`. The owned 32-byte buffer is overwritten with `std::ptr::write_volatile`, then `std::sync::atomic::compiler_fence(Ordering::SeqCst)`. 055 adds no dependency whose `rust-version` is above 1.82 (`objc2-security` 0.3.2 declares 1.71, `ring` 0.17.14 declares 1.66.0). The locked graph already needs 1.85 through `sha2` 0.11.0, a direct dependency before 055; that is #242 and not 055's to fix. | §4.2; Technical Context |
| K11 | P3. Security wording: what a database-only copy reveals; "can" prompt; Always Allow; "opens nothing now" | taken | As worded by the record. | §4.6; spec Not claimed |

## What 055 no longer does, after rounds 1 and 2

- Relaunch any Thread after a restart (round 2: section 7 out, D2 deferred). Every Thread comes back as a record, as before 055.
- Say "after this Mac restarted".
- Keep sealed rows past the history retention when the key cannot be read.
- Promise that switching Restore off deletes everything, that off and on resets the key, or that Settings' report covers rows written after the clear it reports.
- Name `VACUUM`, or any step, as removing output an earlier build saved in plaintext, or tell a pane after the upgrade that its earlier output was deleted.
- Delete the Keychain item, or document deleting it as a reset.
- Use the default keychain or `$HOME` to find the login keychain.
- Depend on `zeroize`.
- Support two Tervin app processes restoring one workspace database.
- Record the live Threads in the snapshot.

## Mechanism that remains, each the smallest that meets its finding

The insert trigger (S3); the output key (K2) and its fresh key on a collision within one restore (K9); the host mutex and the add-only mint (K3); the login keychain opened by its path (K7); the encoding (K5); the off branch keeping the clear's result for Settings (S6).


## Round 3, at the cap (2026-11-19)

Round 3 of each review, the last under the owner's cap of three, was NO-GO
(`reviews/sqlite-schema-round3.md`, `reviews/ipc-round3.md`, `reviews/keychain-round3.md`, against
`c53ed673`). Under the cap nothing after round 3 is built: T011 to T014, T020, T021 and T024 are
DEFERRED, and 055 is held. It does not merge, because the goal it runs under keeps it from merging
before its Keychain seal is built, and the 30-second save (`859137b8`) writes plaintext scrollback more
often until then.

What stays open, in the reviews' words where short:
- **Schema:** S6, a clear dispatched before Restore is switched back on can still delete rows, and
  Settings' sentence reads two writes as one deletion; S9, a key refusal does not keep every row inside
  retention, because ordinary retain still runs; S10, a failed startup prune leaves expired output
  restorable; S11, Settings can say a deleted key item still exists. The reviewer says each needs only
  narrower words, no SQL and no mechanism.
- **IPC:** **I9, P1, against code already built on this branch (T002):** a restored pane an agent ran
  in reruns its saved program and arguments through `pty_spawn` once handback fails, so a saved
  `claude --resume <id>` with an initial prompt can start a turn before anyone types. The reviewer's
  narrowing: keep live handback, and restore a plain shell (or ask for an explicit launch) for such
  panes. Also open: a third direct E2E caller of `scrollback_load` (`reattach.e2e.ts`), the save
  refusal's promise about earlier output, the re-enable claim, and the replay banner dating output to
  "your last session" when it can be older.
- **Keychain:** K1 (P1, wording: a failed key lookup deletes nothing, but ordinary retain still runs),
  K4 (the same re-enable claim), K7 (the conventional login keychain path is not necessarily the one
  macOS uses as login), K8 (a run with a different `$HOME` can mint a second key), K9 (an allocator draw
  can give two panes one output key), and a one-byte key value that the lookup returns as success.

**The owner decided on 2026-12-10**: the built half merges without the seal. See the next section. The
question was: whether a fourth round runs, after the narrowings round 3 names are
applied (most are words; K9 and the invalid key value are small changes to the design), or whether the
seal waits for a later spec, and with it this branch.

## The standing findings, 2026-12-10

Every P1 and P2 round 3 left standing, and whether it is about what merges. What merges is FR-001,
FR-002, FR-003, FR-005 and T041. It changes no protected surface: no IPC command, schema, hook, rule
or ledger code differs from `v3-p4-models`.

| Finding | About what merges? | Where it stands |
|---|---|---|
| IPC I9, P1: a restored agent pane reran its program | **Yes** | Fixed by T040 (`a7a89119`), and its remainder by T042: T040 acted only where the snapshot could name the session, so a pane whose Thread had been forgotten, or whose id was refused, still kept its program, and 055 is what had started keeping such panes |
| IPC P2, a third E2E caller of `scrollback_load` | No | FR-008 changes that answer; unchanged here |
| IPC P2, the save refusal's copy | No | The seal's sentence |
| IPC P2, Keychain K4, schema S6: re-enabling Restore does not cancel a clear already sent | No | The false sentences are the seal's. The behaviour is in `v3-p4-models`; the window's own "have been deleted" notice, said before any result, is too |
| IPC P2, the banner can date output to the wrong session | No | Needs an inherited output key (FR-013). Here a pane saves under its own id, so the row it restores is from the last run |
| Schema S9, Keychain K1 (P1): a refused key does not keep every row | No | No key |
| Schema S10: a failed startup prune leaves expired output restorable | No | The false sentence is the seal's. The behaviour is in `v3-p4-models`; SECURITY.md promises no more than the attempt |
| Schema S11: Settings can claim a deleted key exists | No | No key |
| Keychain K7, K8, K9 and the invalid key value | No | No key, and no output key |

Found while checking, introduced by what merges, and fixed with it: T042 to T044 (tasks.md).

## Technical Context

**Language/Version**: Rust 1.82 MSRV (host), TypeScript with React 19 (window).

**Language/Version note**: 1.82 is the MSRV `Cargo.toml` declares. The locked graph already needs 1.85 through `sha2` 0.11.0, a direct dependency of `tervin-app` from before 055; that is #242, and not 055's to fix. 055 adds no dependency whose `rust-version` is above 1.82 and claims no build on 1.82.

**Primary Dependencies**: none new for what is built. The seal makes two crates already in `Cargo.lock` direct dependencies of `tervin-app`: `objc2-security` 0.3.2 (`Cargo.lock:2954`, already there through the `objc2` crates, with the `SecBase`, `SecItem` and `SecKeychain` features; its `rust-version` is 1.71) and `ring` 0.17.14 (through `rustls`; `rust-version` 1.66.0). `zeroize` is not added (round 2, K10): its locked 1.9.0 needs 1.85, and the one buffer it would wipe is wiped by hand (§4.2). `security-framework` is not added: round 1 found that its plain setter can update a duplicate item, that its item `delete()` discards the status, and that its 3.7.0 manifest requires Rust 1.85. `getrandom` 0.3.4, `sha2` 0.11.0 and `libc` 0.2 are already direct dependencies. `cargo deny check` runs in the commit that adds them.

**Storage**: the snapshot keeps its place in `workspaces` (`last-session`) and gains two optional fields per pane, `agentSession` (built) and `outputKey` (§6), under the reading `name`, `titlePinned` and `backendId` were added under (`ui/src/lib/session.ts:150-163`): a file without one has no session to name and keeps its output under the pane's id, which is what its absence says, so `SESSION_VERSION` does not move. The workspace database stays at schema 2 and gains one table, one index and one trigger in the additive batch (§5). No `Thread` field and no `threads` column changes.

**Testing**: `pnpm exec vitest run --maxWorkers=4` for `session.ts` (pure) and a real xterm in `terminal-restore-copy.dom.test.tsx`, with the Tauri boundary stubbed as that file already stubs it and says so. The seal's tests run against a real Keychain item in a throwaway file keychain: on this machine, on 2026-11-17, `security create-keychain -p … <scratch>/probe.keychain-db`, `add-generic-password`, `find-generic-password -w`, `delete-generic-password` and `delete-keychain` all succeeded without a dialog and left the user's search list unchanged. A test creates its keychain that way and opens it through `objc2-security`'s `SecKeychain::open` and `unlock`; production code takes the keychain as a parameter and is given the login keychain opened by its path (§4.2), and the path's lookup takes the home directory as a parameter so a test can give it one with no keychain in it. The schema's tests open real files with two connections. What no test here can show is the dialog an ad-hoc-signed rebuild gets (Q1): a person has to see that (T018).

**Target Platform**: macOS.

**Constraints**:

- *Restored bytes never reach a `BlockBuilder`* (CLAUDE.md, "A pane may say its session is live…"). Everything restored is `term.write`, as today.
- *A pane says it is live only when a supervisor handed it back.* The new lines are written only on the path where `attachPty` answered `false` (`TerminalPane.tsx:4237-4242`).
- *Nothing is sent that the user did not attach; nothing is submitted to a pane.* The agent line names a command; the offer types it on a press, with no Return (Q2, option b). No agent is started.
- *State that changes per frame does not live in React.* The checkpoint's "this pane wrote output" mark is a module-level `Set` beside `handlesByPane` in `TerminalPane.tsx`, written from the output callback and taken by a timer; the store never sees it.
- *The 30-second checkpoint (`859137b8`) merges without the seal*, by the owner's decision of 2026-12-10, with SECURITY.md saying so. Until then it was held for the seal ("Merge order", below).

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

### 4. The seal (FR-006; blocked on the Keychain review, round 3)

#### 4.1 Where it runs

A new `crates/tervin-app/src/scrollback_seal.rs` owns the key and the cipher, and nothing else in the tree reads the key. `save_scrollback` (`commands.rs:8112-8136`) runs, in order: the password-prompt refusal (unchanged); the trim to the last 256 KiB at a UTF-8 boundary, moved from `Store::save_scrollback` (`crates/block-engine/src/store.rs:2265-2296`) because the store no longer sees text; the seal; `Store::save_sealed_scrollback`. `block-engine` has no crypto and is never handed the text.

#### 4.2 The key

One generic-password item: service `dev.tervin.app.scrollback` (the bundle identifier is `dev.tervin.app`, `crates/tervin-app/tauri.conf.json:5`), account `restore-key`, label "Tervin restored terminal output". It lives in the login keychain, which the host opens by its path (round 2, K7): `Library/Keychains/login.keychain-db` under the home directory the user database records for the process's user (`libc::getpwuid_r` for `getuid()`; not `$HOME`, which the environment can move, and not `SecKeychainCopyDomainDefault`, which can name a custom keychain). The file must exist (`std::fs::metadata`) before `SecKeychain::open` is given the path, because an open of a missing path still answers a handle. The add names that handle with `kSecUseKeychain` and the read names it alone with `kSecMatchSearchList`, so neither depends on the default keychain or the search list. Default access, which trusts the application that created the item (Q1 (a)). `kSecAttrSynchronizable` is not set and `kSecUseDataProtectionKeychain` is not used, so the item is a file-based login-keychain item that iCloud Keychain does not sync.

For each run the host holds one `Mutex<SealState>`, shared by every load and save, so lookup, mint and first use are one critical section:

- *Unknown*, at launch. The first load or save looks for the login keychain's file; none there, or an open that fails: *Unavailable*, with "Tervin did not find your login keychain at {path}, so it neither opened nor saved terminal output this run. Output saved earlier is kept until your history retention prunes it." Otherwise it reads the item with `SecItemCopyMatching`. Found: *Ready*, holding the key.
- *Not found, and `Store::any_sealed_scrollback()` answers false*: mint. 32 bytes from `getrandom`, then `SecItemAdd`, which never replaces an existing item. Success: *Ready*. `errSecDuplicateItem`: another process minted first; read again, once, and take its key. Any other status: *Unavailable*.
- *Not found, and a sealed row exists*: *Unavailable*. The rows may belong to a keychain that is only unreachable now (K1), so nothing is deleted and no key is minted.
- *Any other status* (Deny, Cancel, a locked keychain whose unlock dialog was dismissed, an unavailable volume): *Unavailable*, with macOS's message for the status from `SecCopyErrorMessageString`.

*Unavailable* is final for the run: no second dialog, no mint, and nothing deleted by the seal. Every save answers the refusal sentence; every load of an existing row answers `unreadable` with it (§8), and the pane draws it once: "Output saved before this launch was not opened: macOS did not give Tervin the key that sealed it ({macOS's message}). It is kept until your history retention prunes it, and no output is being saved this run." (With no login keychain at its path, the pane draws that sentence instead.) Settings' restore row says the same while it holds.

What "kept" covers (round 2, K1): rows inside the history retention. The startup prune (§5, `state.rs:1202-1206`) runs before any key is read and deletes sealed rows older than the retention whether or not the key can be read that run. Nothing resets *Unavailable* by itself, and no control is promised as a reset. A launch mints only when it finds no sealed row and no item, which can follow retention pruning every sealed row, or a clear while Restore is off (§4.4) deleting them with nothing written after it; nothing else makes a key.

If the person deletes the item (round 2, K8): a running Tervin is *Ready* with the key it already read, keeps it until it quits, and can go on sealing rows with it. The next launch finds sealed rows and no item and is *Unavailable*; the rows are kept until retention prunes them or a clear while Restore is off deletes them, and no key is minted while one remains. Deleting the item is not documented as a step anywhere.

In memory: the 32 bytes are read into a `[u8; 32]` Tervin owns, `ring::aead::LessSafeKey` is built from it, and the array is then overwritten byte by byte with `std::ptr::write_volatile(…, 0)` followed by `std::sync::atomic::compiler_fence(Ordering::SeqCst)`, so the compiler cannot drop the writes as dead (round 2, K10, in place of `zeroize`). That is all that is claimed: copies inside the Security framework and its FFI, `ring`'s expanded key, and the text itself in IPC and in the renderer are not wiped, and a key loaded at the start of a run stays usable for that run if the keychain locks later or the item is deleted.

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

What switching off does, narrowed at round 2 (S6, K4). The window's off branch (`store.ts:5436-5443`) runs on every save while Restore is off and calls `workspaceSave(SESSION_ID, …, "")` and `scrollbackRetain([])`; in 055 the second deletes every row in the sealed table present when it runs. So each save while Restore stays off attempts a clear, and each clear that succeeds deletes the sealed rows present at that moment, and no more. What that does not cover, said rather than fixed:

- a row that a save already on its way writes after a clear stays until a later clear succeeds, or until retention prunes it;
- switching Restore back on before a clear succeeds, including inside the 1.2 s debounce that cancels the off save (`App.tsx:944-949`), deletes nothing, and the next launch can restore that output;
- while Restore is off nothing promises when the next save comes.

The off branch stops discarding the clear's result (addition 1): it keeps `{ at, ok }` or `{ at, error }` from the two calls in the store, and Settings' restore row, with Restore off, reports what it got: before a result, "Restore is off. Each save while it stays off tries to delete the saved layout and terminal output, and this row says what the last try did."; after a clear that succeeded, "Restore is off. At {HH:MM} Tervin deleted the saved layout and the saved terminal output that was there."; after one that failed, "Restore is off. Tervin could not delete the saved layout and terminal output at {HH:MM}: {error}. It tries again at each save while Restore stays off." Under any of them: "Tervin never deletes the key that sealed it. If one was made, “Tervin restored terminal output” stays in your login keychain and can still open earlier copies of the database, such as a backup." The switch's notice (`settings.notice.sessionDeleted`, `ui/src/lib/strings.ts:1629`, pushed at `ui/src/surfaces/settings/appearance.tsx:540-545`) stops saying the output has been deleted and says the first of those sentences.

The Keychain item is not deleted, so no key is retired and no row can name a retired one. Off and on is not a reset of the key, and nothing says it is.

A build from before 055 knows only `pane_scrollback`: its off branch and its retention prune act on that table, and leave sealed rows in place until a 055 build clears or prunes them.

#### 4.5 What is claimed, and the test that holds it

Claimed: no code path writes the restore copy of a pane's output to disk unsealed, and none falls back to plaintext when the key is unavailable. Not claimed: Blocks (`blocks.output_inline`, `store.rs:763`), the layout in `workspaces`, and each sealed row's metadata (output key, program, directory, saved time) are plaintext, as before.

`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`: a marker handed to `save_scrollback` directly, so no command ran and no Block holds it; loaded back through the same route `scrollback_load` takes, to prove it was saved; then the database file and its `-wal` read as bytes while the store's connection is still open, so a close-time checkpoint cannot hide a copy. Beside it: `a_row_moved_to_another_pane_does_not_open`, `a_key_that_cannot_be_read_keeps_the_rows_and_saves_nothing_this_run` (not found with rows, and a refused read), `a_missing_login_keychain_refuses_the_run_and_writes_nothing`, `two_first_saves_mint_one_key`, `a_clear_deletes_the_rows_present_and_keeps_the_key`.

#### 4.6 The documents, in the same commit

`SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true, and nothing stronger: one item in the login keychain at its path, never deleted by Tervin; a copy of the database alone reveals each row's metadata, Blocks, the layout and every other plaintext table, and opening a sealed restore body needs the usable key (a backup or a migration can carry the keychain too); under Q1 (a) macOS can prompt a caller it does not trust or a changed build, an earlier Always Allow can let later reads through without a prompt, and Allow Once can ask again at a later launch; under (b) it would not prompt; iCloud Keychain does not sync it; a key read during a run stays usable for that run, if the keychain locks or the item is deleted; the item remains after Restore is switched off and can still open earlier copies of the database; saved output is kept within the history retention and not beyond it; switching Restore off deletes what is there when a clear succeeds; a build from before 055 clears only the old table; and output saved before the seal was deleted as rows, its bytes possibly still in the file's free pages and WAL, with no step named that removes them (§5). Deleting the item is described by what follows it (§4.2), not as a step.

### 5. The schema (FR-007; blocked on the schema review, round 3)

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

and, after the batch and in the same `IMMEDIATE` transaction, on every open, `DELETE FROM pane_scrollback`. The triggers `runs_refuse_update` and `runs_refuse_delete` (`:596-605`) are the precedent for a refusal living in the batch, and `reindex_annotations` (`:678-`), which runs outright on every open, is the precedent for a statement that is idempotent rather than counted. Once the old table is empty the delete changes no row (SQLite can still write pages for it, round 2's S7).

Why no version bump. Round 1 kept schema 3 because without it a schema-2 build could write plaintext again. The trigger is in the file, so neither a schema-2 build already running when this one opens the file nor one started afterwards can insert into `pane_scrollback`: its statement (`INSERT OR REPLACE`, `:2285`) fires `BEFORE INSERT` triggers and aborts. The bump's cost was that every schema-2 build refuses the whole workspace database (`FutureSchema`, `:186-200`), Blocks, Threads and history included, and with the trigger it buys nothing. The adoption argument (`:41-57`) is unchanged: nothing is dropped or renamed, and the table, index and trigger are in the batch, so a fresh file and an adopted one end with the same objects, which `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5353`) checks.

Store API: `save_sealed_scrollback(pane_key, program, cwd, nonce, sealed)`; `load_sealed_scrollback(pane_key, program) -> Option<SealedRow { saved_at, nonce, sealed }>`, which keeps today's program filter; `any_sealed_scrollback() -> bool` for §4.2; `retain_sealed_scrollback(keep)` and `prune_sealed_scrollback(days)`, with the placeholder discipline of `:2323-2354`. The plaintext `save_scrollback` and `load_scrollback` are removed, and so are the old table's retain and prune, since the open-time delete empties it; the startup prune (`state.rs:1202-1206`) prunes the sealed table by age, as before, and runs before any key is read, so it prunes whether or not the key can be read that run (§4.2, K1). Round 1 found no other reader of `pane_scrollback`. A build from before 055 has only the old table's clear and prune, and they leave sealed rows in place (§4.4).

What is claimed about the plaintext an earlier build saved: its rows are deleted the first time this build opens the file, and no build can insert one afterwards. Not claimed: that its bytes are gone. A page SQLite freed before the upgrade, a page this delete frees, and a WAL frame holding either can stay until SQLite reuses the space, and 055 names no step that removes them (round 2, S5: a `VACUUM` with Tervin closed can succeed while another reader holds the WAL frame). A pane that receives a new shell and whose row was deleted says only that it is a new shell (US1 AS4), and Settings' restore row says that output saved before the seal was deleted as rows and that its bytes can remain in the database file and its WAL until SQLite reuses the space.

Tests, in the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` move to the sealed API; the UTF-8 tail-trim assertion moves to the host with the trim. New, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, and `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`.

### 6. The output key (K2, K9; window; with the Keychain review, round 3)

`SavedPane` gains `outputKey?: string`: the key the pane's saved output is under. `buildSnapshot` writes `pane.restoreKey ?? id`; `parseSnapshot` keeps it only as a nonempty string and otherwise the pane's own id stands; `planRestore` sets `restoreKey` from `saved.outputKey ?? saved.id` (`session.ts:506`), so a restored pane inherits it; `saveSession` saves each pane under it and retains the snapshot's output keys (`store.ts:5472-5496`). Within one restore, a pane whose output key an earlier pane in the same plan already took gets its new pane id, a fresh random UUID (`makePane`, `ui/src/App.tsx:3250`), as its key, so it restores no output and never shares a row (round 2, K9: `(id A, outputKey B)` beside `(id B, outputKey B)` would otherwise give both `B`). `layouts.ts` classifies `outputKey` as `dropped` in `COMMITTED_PANE_FIELDS` (`:346`), so a committed layout never points at somebody's saved output. `SESSION_VERSION` does not move, for `backendId`'s reason.

What follows: a pane keeps one row across any number of restarts. A run in which the key is unavailable saves no output and still writes a layout whose panes name the rows they came from, so the next launch that can read the key restores them. A pane held at a password prompt across a restart keeps its older row too, which today it loses.

Not supported (round 2, K9): two Tervin app processes restoring one workspace database. Each restores the same panes from the same snapshot and inherits the same output keys, and nothing orders their saves; spec.md's Not claimed says what can follow.

Tests: `a_restored_pane_saves_under_the_key_its_output_came_from` and `a_pane_whose_output_key_is_already_taken_in_a_restore_gets_a_fresh_one` (the record's two panes, `(id A, outputKey B)` and `(id B, outputKey B)`) in `session.test.ts`, and `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `terminal-restore-copy.dom.test.tsx`, where `scrollback_save` refuses and a second restore from the snapshot just written asks for the original key.

### 7. The resume (FR-009, FR-010): DEFERRED out of 055 at round 2

DEFERRED: section 7 left 055 at round 2 (`reviews/ipc-round2.md`); D2 is the requirement for its replacement, the owner decides when. The record's smallest path to GO was to ship section 8 and defer section 7's automatic-launch route, and that is this revision. Out with it goes everything only it needed: `threads_resume_after_restart`, `Thread.launch` and its `LaunchRecord`, eligibility, the session-id write in the drain, the permission-mode writes at registration and in `thread_set_permission_mode`, `state.verdicts` taken by `thread_forget` and `threads_forget_all`, `register_launched_thread`'s update of a stored row, and the Deck's lines for a resumed or refused Thread. None of it is built, and none of it is in this design.

The text round 2 reviewed is §7 of this file at `16ba679f`. A later spec that takes D2 up starts from round 1's and round 2's IPC findings, I1 to I12 above, and from the record's own sketch of what a resume would have to establish: an unchanged execution context, a durably finished turn with no deferred work, no startup configuration that can submit a turn, and observed adapter readiness before a live Deck row. What a restart does for a Thread in 055 is what it did before (spec.md, D2).

### 8. `scrollback_load`'s answer, and the rest of the IPC surface (FR-008; blocked on the IPC review, round 3)

`scrollback_load(pane_key, program)` answers `{ body: Option<String>, saved_at: Option<String>, unreadable: Option<String> }`. A row for another program is absent, as today. `saved_at` is the matching row's, returned whether or not it opened. `unreadable` is set when a row exists and was not opened, and says why: the key is unavailable this run (§4.2), or this row did not authenticate. The pane names the row's saved time and draws `unreadable` once. Changed together: the Rust response (`commands.rs:8141-8153`), its wrapper (`ui/src/lib/api.ts:3090-3091`), the reader (`TerminalPane.tsx:3973-3990`), the test fixtures, and the e2e calls (`tests/e2e/persistence.e2e.ts:167`, `:441`). `scrollback_save`'s refusal when the key is unavailable reaches Settings' restore row through the window's store, because the window's save keeps that refusal instead of discarding it (`store.ts:5472-5479` discards it today).

What else 055 changes on the IPC surface: no command is added, and no command's arguments change. `scrollback_save(pane_key, pane_id, program, cwd, body)` is given the output key as `pane_key` (§6), seals in the host (§4.1), and refuses with the *Unavailable* sentence while the key cannot be read; its password-prompt refusal is unchanged. `scrollback_retain(pane_keys)` acts on the sealed table and answers the count it deleted, as today; the window's off branch now reads that answer, or its error, for Settings (§4.4). `scrollback_load` is the one whose answer changes shape, above. Section 7's command is not registered (§7).

## Protected surfaces

`CLAUDE.md` requires a plan and a review before any of these changes. Rounds 1 and 2 said NO-GO on all three; this revision answers both above. Each round 3 brief asks for every round 2 finding CLOSED or OPEN, a P1 or P2 only with a concrete input, everything else a non-blocking P3, and GO or NO-GO. Round 3 is the last under the owner's cap; what is open after it is deferred out of this spec with its finding.

| Surface | Why this spec needs it | Round 3 brief |
|---|---|---|
| The SQLite schema in `block-engine` | The sealed table, the retired table's trigger, the delete on every open, no version bump, and what switching off and retention promise about its rows | `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round3.txt` |
| The IPC command surface in `tervin-app` | `scrollback_load`'s answer, and what `scrollback_save` and `scrollback_retain` now do (§8). Section 7 left 055 and is not under review | `docs/superpowers/plans/2026-11-19-055-review-brief-ipc-round3.txt` |
| The Keychain (not on `CLAUDE.md`'s list; the coordinating session asked for its own review, and it reverses a SECURITY.md decision) | The key's lifecycle, the login keychain by its path, an unavailable key, the output key, and that nothing reaches disk unsealed | `docs/superpowers/plans/2026-11-19-055-review-brief-keychain-round3.txt` |

**Not touched**: the daemon and its protocol (a restore after a reboot is the path where no supervisor answers, which exists), the PTY, the OSC scanner, Block capture, the shell-integration hooks, the rules engine's policy, approvals and audit, the ledger's seal, the `threads` table's columns and the `Thread` type, every Thread command, and every adapter in `agent-runtime`. No agent is started by anything in 055.

## What was built, and what was not

Built on this branch (tasks.md has each test name): FR-001, FR-002 apart from the saved time, FR-003, FR-005. Not built: FR-006, FR-007, FR-008 and FR-013, behind their round 3 reviews. Deferred out of 055: FR-009 and FR-010 (§7). Not measured: how long serialising a 2,000-line pane takes on the window's thread (T010), which is what the checkpoint costs every 30 seconds per pane with new output.

**Merge order** (superseded 2026-12-10: the owner merges the built half, checkpoint included, without the seal). The checkpoint makes the existing plaintext row fresher; it does not add a kind of data to disk, since a quit writes the same screen. It still does not reach `main` before the seal, so that the owner's decision is in force the first time a row is written every 30 seconds: this branch merges with or after the seal's tasks (T011 to T013).
