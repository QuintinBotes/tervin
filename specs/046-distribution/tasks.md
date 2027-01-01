# Tasks: Data formats that hold (distribution deferred)

**Input**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: required (Principle II). Each test task comes before the implementation it proves, is
named as a claim, and must be watched failing first. A test that passes on its first run is recorded
in the commit message as having held already.

**Gate**: T002 writes `review-gate.md` and runs the adversarial review (read-only Codex, `codex exec
--sandbox read-only`, allowed by the owner on 2026-11-14) before every `[REVIEW]` task: the pre-step
copy in both stores' open paths, the Ledger verification over fixture rows, and the startup refusal.

**Scope**: US1 and US2 are out of scope by the owner's decision of 2026-11-14 (no signed build yet).
They are T018 and T019 and nothing else.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [x] T001 Find, with `git log -S` over `crates/block-engine/src/store.rs` and `crates/tervin-work/src/store.rs`, the last commit at which each schema version was what a fresh open stamped: workspace unversioned and 2 (and whether any build stamped 1, which `ADOPTED_VERSION` suggests was never written), board 1, 2, both shapes of 3, 4 and 5. Write the list, one commit per version with its reason, into `crates/block-engine/tests/fixtures/schema/fixtures.toml` and `crates/tervin-work/tests/fixtures/schema/fixtures.toml`.

## Phase 2: Foundational

- [x] T002 Write `specs/046-distribution/review-gate.md` and run the adversarial review before every `[REVIEW]` task. The brief covers: (a) the copy taken before a numbered step on an existing file, after `PRAGMA wal_checkpoint(TRUNCATE)`, to `<file>.before-v<N>`, with one copy kept, its mode `0600` like the file, and what happens when the copy cannot be written (the step does not run, and the open fails naming why); (b) whether a step's copy can leak a row a later step deleted on purpose (it is the same person's data in the same directory, but say it); (c) the fixtures' Ledger rows verifying under today's seal code, which must not be edited to make an old row verify; (d) the startup path catching `StoreError::FutureSchema` from either store and stating it before quitting, writing nothing; (e) an unknown stored enum value read as a refusal of that row rather than of the whole board. Record findings and resolutions in the same file. **Done 2026-12-18** under the owner's rule of 2026-12-10 (one review, of the built diff): `review-gate.md` holds the brief, the NO-GO of `2b9776a0` (`review-round1.md`) and what was done with each finding.
- [x] T003 Survey the formats outside SQLite (FR-007): every file under `tervin_core::paths::config_dir()` and the data directory, the saved session, `agents.toml`, the `kv` keys in the workspace store (`crates/block-engine/src/store.rs:477`), the spill files, `.tervin/` as Tervin reads it. Write each with its reader, whether it is versioned, and what an older build does with a newer one, into `specs/046-distribution/formats-survey.md`. Declares nothing stable.

**Checkpoint**: the fixture commits are named; the review is on record; the formats are listed.

---

## Phase 3: User Story 3 - A statement of which formats are stable, with a test from each prior schema (Priority: P1) MVP

- [x] T004 [US3] Write each fixture at its commit from T001: a temporary `git worktree` at that commit, a throwaway test in that tree that opens a fresh store with that version's `Store::open` and writes representative rows through that version's own API (for the workspace store, Blocks, `kv` rows and at least three sealed Ledger rows; for the board, a Spec, Tasks, Roles and a plan gate where the version has them), copied out to `crates/<crate>/tests/fixtures/schema/v<N>.sqlite3` after a checkpoint. The worktree is removed; nothing in the current tree writes a fixture.
- [x] T005 [P] [US3] Failing tests in a new `crates/block-engine/tests/schema_fixtures.rs`: `every_schema_this_product_ever_stamped_opens_at_the_current_one_with_its_rows_intact` (each fixture copied to a temporary directory, opened, every fixture row read back), `the_sealed_ledger_in_each_older_fixture_still_verifies`, `no_fixture_on_disk_is_written_by_this_test` (hash of each committed file before and after).
- [x] T006 [P] [US3] Failing tests in a new `crates/tervin-work/tests/schema_fixtures.rs`: `every_schema_this_product_ever_stamped_opens_at_the_current_one_with_its_rows_intact` over 1, 2, both shapes of 3, 4 and 5; `no_fixture_on_disk_is_written_by_this_test`.
- [x] T007 [US3] Make T005 and T006 pass with T004's fixtures. If a fixture does not open, the fix is a migration change, and it waits for T002 and becomes `[REVIEW]`.
- [x] T008 [US3] Failing tests in a new `ui/src/docs.formats.test.ts`: `the_stability_table_names_each_schema_version_the_code_declares` (reads `SCHEMA_VERSION` from both `store.rs` files and the table), `every_version_up_to_the_current_one_has_a_fixture_on_disk`, `every_format_in_the_survey_has_a_row_and_one_not_declared_says_not_stable`.
- [x] T009 [US3] Write the table, "Local formats and their stability", in `docs/ARCHITECTURE.md`: one row per format from T003, the version from which it is stable or "not stable", and the test that holds it. Change the Status sentence in `CLAUDE.md` and `docs/ARCHITECTURE.md:8` to point to the table rather than restate it, keeping `docs.claudemd.test.ts` green. T008 passes. The `CLAUDE.md` half waits for the owner, who decides its wording.

---

## Phase 4: User Story 4 - An older build refuses a newer database, says why, and writes nothing (Priority: P1)

- [x] T010 [P] [US4] Failing tests in `crates/block-engine/src/store.rs` and `crates/tervin-work/src/store.rs`: `a_refused_database_is_byte_identical_after_the_refusal` (SHA-256 of the file, its `-wal` and its `-shm` before and after, with a WAL left by a live writer) (SC-004). **Done 2026-12-18** (`2b9776a0`): failed first; the `-shm` changed, a read mark taken by the refusal's read. Also with a WAL left by a writer that closed without a checkpoint, and through a link.
- [x] T011 [US4] Make T010 pass, if it fails. If the refusal already leaves the bytes alone, record that it held. **Done 2026-12-18** (`2b9776a0`, then the review fixes): `Store::refuse_if_newer` asks before SQLite opens the file for writing, the header through an `immutable` connection and the WAL's committed frames from their bytes (`tervin_core::schema_stamp`).
- [x] T012 [REVIEW] [US4] Failing test in `crates/tervin-app/tests/` (after T002): `a_newer_database_at_startup_is_stated_with_the_file_and_both_versions_and_nothing_is_created` (a data directory holding a board stamped 99; the startup path returns the statement, no new file appears beside it, and the workspace store is not opened in its place). **Done 2026-12-18** (`2b9776a0`), in `crates/tervin-app/tests/refused_database.rs`; failed first, the workspace store was created beside the refused board.
- [x] T013 [REVIEW] [US4] Implement Q4's default in `crates/tervin-app/src/lib.rs`: `run` catches `StoreError::FutureSchema` from either store and shows a native alert with the sentence the store already composes and "Update Tervin, or move the file aside", then quits. T012 passes. **Done 2026-12-18** (`2b9776a0`): `state::refuse_newer_databases` runs first in `run` and in `AppState::with_terminals`; `run` shows the sentence in an `NSAlert` titled "Tervin cannot open its data" and quits. The alert has not been seen on screen: that is T024.
- [x] T014 [REVIEW] [US4] Failing test then implementation in `crates/tervin-work/src/store.rs`: `a_task_row_with_an_isolation_this_build_does_not_know_is_named_and_the_rest_of_the_board_opens`. The row is reported with its stored value and is not rewritten. **Done 2026-12-18** (`2b9776a0`): `Store::tasks_naming_unreadable`; `work::list_tasks` draws the rest and logs the row (`a_card_with_an_isolation_this_build_does_not_know_leaves_the_rest_of_the_board_drawn` failed first). `tasks()` still fails whole for callers deciding what a Task owns. The window does not name the row yet, only the log.

---

## Phase 5: The copy before a step (FR-009)

- [x] T015 [REVIEW] Failing tests in both stores (after T002): `a_numbered_step_on_an_existing_file_keeps_one_copy_beside_it_taken_after_a_checkpoint`, `a_second_step_replaces_the_copy_rather_than_adding_one`, `a_fresh_file_makes_no_copy`, `a_copy_that_cannot_be_written_stops_the_step_and_says_why`, `the_copy_is_readable_only_by_its_owner`. **Done 2026-12-18** (`2b9776a0`), in `crates/{block-engine,tervin-work}/tests/copy_before_a_step.rs`; `a_fresh_file_makes_no_copy` held already, the other four failed first.
- [x] T016 [REVIEW] Implement the copy in the open path of `crates/block-engine/src/store.rs` and `crates/tervin-work/src/store.rs`, before the transaction that runs the step and stamps the version. T015 passes. `block-engine`'s `UPGRADES` is empty today, so its half is first exercised by the next workspace step. **Done 2026-12-18** (`2b9776a0`): taken inside the migration's write lock by a read-only second connection's SQLite backup, which includes the WAL, rather than a file copy after `wal_checkpoint(TRUNCATE)`, because a checkpoint cannot run inside the transaction and a copy taken outside it could race another opener. `block-engine` exercises it from a v3 fixture (3 to 4).

---

## Phase 6: Version agreement (FR-011)

- [x] T017 Failing test then implementation in `ui/src/design/docs-consistency.test.ts`: `package_json_carries_the_version_cargo_toml_declares`, beside the existing `Cargo.toml` and `tauri.conf.json` rule. No release command exists to fail, so the test is the check.

---

## Phase 7: Out of scope, and owner questions

- [x] T018 **Decided 2026-12-10 by the owner: not yet.** [was BLOCKED: owner] US1, a signed, notarised, stapled release from one command (FR-001, FR-002, FR-012). Decided "not yet" on 2026-11-14. Nothing is built; `pnpm app:build` and `SECURITY.md`'s "Why unsigned" stay as they are. Reopen only on the owner's yes, with the Apple ID, the host for artefacts and the version number (spec Decisions).
- [x] T019 **Decided 2026-12-10 by the owner: not yet.** [was BLOCKED: owner] US2, an update check that is off by default (FR-003 to FR-006). Follows T018, and would be a tenth row in `SECURITY.md`'s outbound table. Nothing is built.
- [x] T020 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] Which formats are declared stable, from which version, and does a new stored enum value take a schema step? Default: the two SQLite files from the version after T004 lands; everything else "not stable"; a new stored value takes a step. T009 writes "not stable" for every row until answered.
- [x] T021 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] On a refused database at launch, must the window and the terminal still open, or is the alert and quit of T013 enough? Default: the alert. The spec's `a_refused_database_is_explained_in_the_window_and_the_terminal_still_opens` waits on this answer.

---

## Phase 8: Gates

- [x] T022 `cargo fmt`, `cargo clippy --workspace --all-targets`, the NUL-byte sweep from `CLAUDE.md` (with `bash`) over the changed text files; the fixtures are binary on purpose and are named in the commit message. **Done 2026-12-18**: `cargo fmt`, `cargo clippy -p` for each crate touched (the coordinator gates the workspace), the NUL sweep (only `ui/src/lib/markdown.test.ts`, which is NUL on purpose). No fixture was added.
- [x] T023 `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`; record totals and the consistency tests bound (`docs.formats.test.ts` for T009, `docs.claudemd.test.ts` for T009, `docs-consistency.test.ts` for T017) (SC-003). **Done 2026-12-18** for this branch's share, under brief-common (no workspace-wide test run): totals in the hand-back.
- [ ] T024 **Partly seen 2027-01-01**, a `tauri build` app on a locked screen, in a throwaway home: on copies of a test profile's databases, each stamped one above in turn (workspace 5, board 27), the launch stopped in the modal alert and both files were byte-identical after; on the same copies as they were, the window, the daemon and a pane came up. LEFT: reading the alert's words on screen, and this machine's own two databases. Was: **Open: needs `pnpm app:build` and a real window, which this builder may not run.** Real build: copy this machine's two databases aside, launch a `pnpm app:build` build against copies stamped one above the current version, and see the alert name the file; record what was seen.

---

## Dependencies and execution order

- T001 before T004. T002 before every `[REVIEW]` task. T003 before T008 and T009.
- US3: T004 before T005 to T007; T008 before T009.
- US4: T010, T011 need nothing; T012, T013 and T014 after T002.
- T015, T016 after T002 and after T005 and T006, so the fixtures prove the copy changes nothing they read.
- T017 is independent.

## Parallel opportunities

- T003 beside T001 and T002. T005 (block-engine) beside T006 (tervin-work). T010 beside US3. T017 any time.

## Implementation strategy

1. MVP: T001, T004 to T007. Every schema either store has stamped opens at today's.
2. The survey and the table (T003, T008, T009).
3. After the review: the startup statement, the unknown-value row, the pre-step copy.
4. Gates. Distribution stays deferred until the owner reopens it.
