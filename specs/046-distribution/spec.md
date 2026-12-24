# Feature Specification: A signed build that can be updated, on data formats that hold

**Feature Branch**: `046-distribution`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14, `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap 25 ("A signed build that updates itself, on a data format that holds") and wave 8. The plan's decision 4 asks whether to publish a signed build at all; this spec is what follows a yes.

## Context

**What was decided before.** v2.2.0 was the last published release. The repository is private and built from source. The Homebrew cask and formula, the `curl` installer, the release and pages workflows and the project site were removed on 2026-09-01 (`CHANGELOG.md`, "Downloads are gone; Tervin is built from source"); the npm channel went at 2.0.0. `SECURITY.md:577-598` records the history of signing: unsigned was a decision, it was reversed on 2026-08-27, the certificate does not exist yet, and the workflow that gained a signing and notarisation path went with the pipeline. "Every build is unsigned, and nothing is published to download." It also names the cost: $99 a year tied to one person's Apple ID.

**What the tree has.**

- **Build.** `pnpm app:build` is `tauri build` (`package.json:16`). `crates/tervin-app/tauri.conf.json` sets `version` 2.2.0, identifier `dev.tervin.app`, `bundle.targets` `"all"`, `macOS.hardenedRuntime: true` and a `dmg` layout. It names no signing identity and no entitlements file. No updater plugin is declared in `tauri.conf.json` or `crates/tervin-app/Cargo.toml`. `.github/workflows/` holds `ci.yml` only; `scripts/` holds no release script.
- **One binary.** The daemon, the hook client and the preview are the same executable (`docs/ARCHITECTURE.md:508-514`, `preview.rs`), so there is one Mach-O to sign.
- **The network claim.** `SECURITY.md:138-149` lists six places Tervin's process reaches the network; `nothing_leaves_this_machine.rs` (`OUTBOUND`, `:168`) fails when a seventh appears unnamed, and `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` (`:611`) holds the table to the list. The webview's CSP reaches nothing external (`capability_surface.rs:607`).
- **Two SQLite files, each versioned.** The workspace database (`paths::workspace_db`, `tervin-core/src/paths.rs:31`) is `block-engine`'s, at `SCHEMA_VERSION` 2 (`block-engine/src/store.rs:39`), with `ADOPTED_VERSION` 1 for a file written before versioning (`:58`) and an empty `UPGRADES` (`:79`). The board (`paths::board_db`, `:43`) is `tervin-work`'s, at `SCHEMA_VERSION` 5 (`tervin-work/src/store.rs:53`). Both keep the number in `PRAGMA user_version` and run numbered steps in the same transaction as the stamp.
- **A newer file is already refused.** `Store::refuse_a_future_schema` (`block-engine/src/store.rs:168`) runs before `configure`, because switching the journal mode rewrites the header (`:135-140`), and returns `StoreError::FutureSchema` with a sentence naming both versions and the file. Tests: `a_database_from_a_newer_build_is_refused_rather_than_opened` (`:5324`) and, for the board, `a_database_written_by_a_newer_build_is_refused_before_anything_is_written` (`tervin-work/src/store.rs:4108`).
- **Migration tests that exist.** Workspace: `an_existing_versionless_database_is_adopted_rather_than_treated_as_empty` (`:5249`), `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5279`). Board: from schema one (`:4167`), two (`:5370`) and four (`:6099`), and `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later` (`:6439`). A test from each of the two shapes stamped 3 was not found by name; unverified whether one exists under another name.
- **What is said about stability.** "Local data formats are still not stable and the SQLite schema gains columns as features land" (`CLAUDE.md`, Status; `docs/ARCHITECTURE.md:8` says the same).

**Not surveyed.** The formats outside SQLite: files under `paths::config_dir`, the saved session, the key-value rows in the workspace database, the spill files. FR-007 requires the survey before any of them is called stable.

## User Scenarios & Testing

### User Story 1 - One documented command produces a notarised macOS build (Priority: P1)

**Independent Test**: a script test over the release command with no identity present: `a_release_without_a_signing_identity_stops_and_names_what_is_missing`. On a machine with the certificate, recorded by hand in the release notes: `codesign --verify --deep --strict`, `spctl -a -vv` and `xcrun stapler validate` on the produced `.app` and `.dmg`.

**Acceptance Scenarios**:

1. **Given** a Developer ID certificate in the keychain and stored notary credentials, **When** the documented command runs, **Then** it produces a signed, notarised, stapled `.app` and `.dmg` and prints each artefact's path and SHA-256.
2. **Given** no certificate or no credentials, **Then** the command stops before building, names which is missing and how to supply it, and never falls through to an unsigned artefact with a release's name.
3. **Given** `pnpm app:build`, **Then** it still builds unsigned from source as today, and its output is not described as a release.
4. **Given** a notarised build, **Then** the daemon, the hook client and `tervin preview` work from it, each observed once and recorded; hardened runtime may forbid what an unsigned build allowed.
5. **Given** the repository, **Then** no certificate, password, key or notary credential is in it or in its history.

### User Story 2 - An update check the person switches on, that says what it will contact (Priority: P2)

**Independent Test**: Rust, against a hand-written HTTP server: `no_update_request_is_made_until_the_person_switches_it_on`, `the_update_request_carries_no_body_no_cookie_and_no_identifier`, `a_manifest_with_a_bad_signature_is_refused_and_nothing_is_downloaded`, `a_manifest_offering_an_older_version_is_not_an_update`. Settings DOM: `the_switch_names_the_address_before_it_is_turned_on`.

**Acceptance Scenarios**:

1. **Given** default settings, **Then** Tervin makes no update request, at launch or ever.
2. **Given** the Settings switch, off, **Then** beside it is the exact address that will be contacted, what is sent (one `GET`, no body) and how often.
3. **Given** it is on, **Then** a check finds "2.3.0 is available; you have 2.2.0" or "you have the newest", or says the check failed and why. A failed check is never "up to date".
4. **Given** an update is available, **Then** nothing is downloaded until the person presses Install; the download is verified against a signature whose public key is compiled into the running build before anything is replaced.
5. **Given** the daemon is running across an update, **Then** the person is told beforehand that panes it holds stay with the old daemon until it is restarted, because version skew is refused and the incumbent is never killed (`docs/ARCHITECTURE.md:521-523`).

### User Story 3 - A statement of which formats are stable, from which version, with a test from each prior schema (Priority: P1)

**Independent Test**: `block-engine` and `tervin-work`: `every_schema_this_product_ever_stamped_opens_at_the_current_one_with_its_rows_intact`, driven by one committed fixture file per prior version; a docs test, `the_stability_table_names_each_schema_version_the_code_declares`, that reads `SCHEMA_VERSION` from both stores and fails when the table differs.

**Acceptance Scenarios**:

1. **Given** `docs/`, **Then** one table lists each local format, the version from which it is stable, and the test that holds it; a format not yet stable says "not stable" and is not left off.
2. **Given** a fixture database for every version either store has stamped (workspace: unversioned and 2; board: 1, 2, both shapes of 3, 4 and 5), **Then** each opens at the current schema with every fixture row readable, and the sealed ledger still verifies.
3. **Given** a new numbered step, **Then** the commit adding it adds its fixture, and the docs test fails until the table is updated.
4. **Given** a format declared stable from version N, **Then** a later build that cannot read a file written at N is a defect, not a release note.

### User Story 4 - An older build refuses a newer database, says why, and writes nothing (Priority: P1)

Built for both SQLite files already. This story holds it across an update and a rollback, and extends it to whatever FR-007 declares stable.

**Independent Test**: the two existing tests above, plus `a_refused_database_is_byte_identical_after_the_refusal` (hash before and after, WAL and SHM included) and a DOM test, `a_refused_database_is_explained_in_the_window_and_the_terminal_still_opens`.

**Acceptance Scenarios**:

1. **Given** a database stamped above what this build reads, **Then** it is not opened, the sentence names both versions and the file, and the file's bytes are unchanged.
2. **Given** that refusal at launch, **Then** the window says which file was refused and what to do (update, or move it aside), and does not silently start an empty database in its place.
3. **Given** a rollback from an installed update, **Then** the same refusal is what the person meets; the updater does not offer a version older than one whose schema is already on disk without saying so.

### Edge Cases

- A step succeeds and is wrong. A transaction does not help. Before a numbered step runs on an existing file, one copy is kept beside it (FR-009).
- An update replaces the `.app` while a window is open: the running process keeps its mapped binary; `current_exe()` callers (the daemon and hook dispatch) may resolve to the new one. Unverified what happens; to be observed before US2 ships.
- The update host is unreachable, or a captive portal answers: reported as a failed check with the transport's reason.
- A build made by `pnpm app:build` with the update switch on: it may check; it does not install over a source build, and says why.
- Apple revokes or the membership lapses: existing notarised builds keep launching (unverified against current Gatekeeper behaviour); new releases stop, and the release command says so.

## Requirements

### Functional Requirements

- **FR-001**: One command, documented in `README.md` and `CLAUDE.md`, produces the signed, notarised, stapled build. Credentials come from the keychain (`notarytool store-credentials`) and never from the repository or an argument that lands in shell history.
- **FR-002**: The release command refuses to produce an artefact when signing or notarisation cannot complete. `pnpm app:build` is unchanged.
- **FR-003**: The update check is off by default, switched on by the person in Settings, and made by the host process, not the webview, so the CSP and `the_production_csp_cannot_reach_off_this_machine` are unchanged.
- **FR-004**: The request is one `GET` to one address, with no body, cookie, identifier or machine detail. The version comparison happens locally. It is the seventh row in `SECURITY.md`'s table and in `OUTBOUND`, written in the same commit.
- **FR-005**: With the switch on, a check runs at most once in 24 hours and once on request. The reason for the number: releases are days apart at the closest, and a check per launch would tell the host how often the person opens a terminal. It gives up after 10 s, which is long enough for a slow first connection and short enough not to read as a hang.
- **FR-006**: An install is the person's press, verified by signature before replacement, and never automatic. A manifest naming a version at or below the running one is not an update.
- **FR-007**: A stability table in `docs/` covering every local format, written after a survey of the ones this spec did not read. Declaring a format stable is a separate decision per format.
- **FR-008**: One committed fixture per schema version ever stamped by either store, written by that version's own SQL and never regenerated by current code.
- **FR-009**: Before a numbered step runs on an existing file, a copy is made beside it after a WAL checkpoint, and one copy is kept: one because the purpose is undoing the step just taken, and a history of copies is a backup product this is not.
- **FR-010**: A refused database is never replaced by an empty one without the person's action, and the refusal is shown in the window.
- **FR-011**: The version in `package.json`, `tauri.conf.json` and `Cargo.toml` (2.2.0 in all three today) is one number, and the release command fails when they differ.
- **FR-012**: `SECURITY.md`'s "Why unsigned" section, the status notices and `CHANGELOG.md` are rewritten in the same commit as the first signed artefact; `docs-consistency.test.ts` binds the notices.
- **FR-013**: Linux and Windows are out of scope. No artefact, updater target or stability claim is made for either.
- **FR-014**: Principle IV: FR-008 to FR-010 touch the SQLite schema's migration path in `block-engine` and the ledger's seal (fixtures must verify), and the update switch adds IPC commands. A plan and an adversarial review are required before any code.

### Key Entities

- **Release artefact**: version, path, SHA-256, signing identity, notarisation ticket.
- **Update manifest**: version, artefact address, signature.
- **Stability row**: format, stable since, the test that holds it.
- **Schema fixture**: store, version, the file.

## Success Criteria

- **SC-001**: On a second Mac that has never built Tervin, the downloaded `.dmg` opens with no Gatekeeper override. Observed by a person and recorded; no test can assert it.
- **SC-002**: With default settings, a launch against a recording proxy shows zero requests from Tervin's process.
- **SC-003**: Every schema version either store has stamped has a fixture that opens with its rows intact.
- **SC-004**: A refused database's SHA-256 is the same before and after the refusal.

## Assumptions

- A Developer ID certificate will exist. It does not today (`SECURITY.md:579-581`).
- Tauri's bundler signs and notarises given an identity and credentials, and its updater plugin verifies a signature before replacing. Both unverified on this tree; neither is configured. What the updater plugin sends by default (target, architecture, current version in the address) is unverified and must be measured against FR-004 before it is used rather than a hand-written check.
- The entitlements hardened runtime requires for spawning pseudo-terminals and for the web view are unknown until a notarised build has been run.

## Decisions for the owner

- **Whether to publish at all. This gates the whole spec.** The installers were removed on purpose on 2026-09-01 and the repository is private. US1 and US2 mean nothing without a yes. US3 and US4 are worth building either way: they protect the owner's own data across builds from source.
- **The Apple ID.** $99 a year, one person, a single point of failure, as `SECURITY.md` already says.
- **Where artefacts and the manifest are hosted**, given a private repository, and so which address Settings names.
- **Which formats become stable, and from which version.** Proposed: the two SQLite files from the first signed release; everything else stays "not stable" until surveyed.
- **Whether the first signed build is 2.2.x or 3.0.0.**
- **Homebrew.** Proposed: no; one channel, the signed `.dmg`.
