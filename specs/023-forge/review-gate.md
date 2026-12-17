# Spec 023: review of the built diff

One read-only Codex review (`gpt-6.3-astra`, reasoning high) of `git diff origin/v3-p4-models...HEAD`
at `aab0e60a` (owner, 2026-12-10: one review of the built diff, in place of a review before
each `[REVIEW]` task). The brief is below; the verdict follows it verbatim; the resolutions are
at the end.

## Brief

Design and correctness review of a built change in this repository (Tervin, Rust + React). Read-only: do not edit files.

The change is `git diff origin/v3-p4-models...HEAD` (three dots: since the merge base) on branch feat-forge-023 (spec 023, specs/023-forge/spec.md and tasks.md). Read CLAUDE.md's policy at the top first. It touches protected surfaces: the board SQLite schema in crates/tervin-work/src/store.rs (new step 13, `task_criteria.spec_criterion`), and the IPC command surface in crates/tervin-app (SpecDetail gains `requirement_rows` and `trace`; Finding gains kind `traceability`; CriterionDraft gains `spec_criterion`; ProposedTask gains `criteria`; new command `run_trace_statement`).

Check in particular:
(a) Step 13: every existing criterion upgrades unlinked; the step is safe on files from every earlier version (fixtures under crates/tervin-work/tests/fixtures/schema), including a file that lacks task_criteria; insert/read carry the column.
(b) `task_criteria_set`, `task_create` with criteria and `plan_gate_approve` refuse a `spec_criterion` the Task's Spec file does not write, or any on a Task with no Spec, and write nothing on refusal; plan_gate_approve writes the criteria in the transaction that files the card, a bad id refuses the whole filing, and a replay keeps the first filing's criteria. Look for a path that writes an unchecked spec_criterion, a path-traversal or symlink route through the Spec read (`open_spec`), or a lock/ordering problem.
(c) SpecDetail.trace and the traceability findings never block approval and agree with each other.
(d) run_trace_statement: reads `read_run_trace` only, writes no file and no ledger row, leaves the process only as a string the UI puts on the clipboard via lib/clipboard.ts, carries task_id and spec_hash to the person's own clipboard while disclosure::run_row is unchanged, and contains no `signatures` key or the word "signed".
(e) No change opens a connection, spawns a process or reads an environment variable.
(f) Any other correctness bug introduced by the diff (parsing in crates/block-engine/src/spec_file.rs, the pure rows in crates/tervin-work/src/traceability.rs, the UI in ui/src/surfaces/specs and ui/src/surfaces/runs).

Report each finding as P1/P2/P3 with file:line, a concrete input that triggers it, and the expected vs actual behaviour. A P1 or P2 needs a concrete input. Say "no findings" for a lettered item you checked and found sound. End with a one-line verdict GO or NO-GO.

## Verdict (verbatim)

Reviewed `origin/v3-p4-models...HEAD` at `e3cff712` on `feat-forge-023`. The review was read-only. No files were edited.

## (a) Schema migration

**No findings.**

I exercised step 13’s SQL against in-memory copies of all 14 earlier schema fixtures, including both variants of versions 3 and 6. I also checked each with populated criteria and with `task_criteria` absent. Existing rows retained their values with `spec_criterion = NULL`, and new links round-tripped correctly.

The store’s insertion and deserialization paths both carry the new column.

## (b) Validation, filing and replay

**P2 — A concurrent Spec save can invalidate a link before it is committed.**  
`crates/tervin-app/src/work.rs:4398,4526,4700,5182`

- **Input:** A Spec writes `C1`. Window A validates a linked criterion while window B saves the Spec with `C1` removed, between A’s validation and database write.
- **Expected:** The host serializes validation and filing against its own Spec saves.
- **Actual:** All three write routes call `open_spec` without acquiring `spec_operation`. The save can finish before the stale link commits. Plan approval additionally reads the file separately for each proposed card, so one filing can validate against different document versions.

Acquire the existing Spec operation guard before validation and retain it through the write. Validate a whole plan against one snapshot.

**P2 — A valid replay can be refused after the Spec changes.**  
`crates/tervin-app/src/work.rs:5182–5189`

- **Input:** File plan `P` with a criterion linked to `C1`, remove `C1` from the Spec, then retry the identical approval.
- **Expected:** Return the original cards with `replayed: true`, preserving their criteria.
- **Actual:** `new_criteria` refuses `C1` before the store reaches its replay check at `crates/tervin-work/src/store.rs:1807`. The original filing remains intact, but the retry fails.

The store already handles deleted Roles correctly by checking replay before validating a new filing.

**P3 — The TypeScript creation wrapper excludes the new link.**  
`ui/src/lib/api.ts:7031`, `ui/src/surfaces/board/useBoard.ts:811–814`

- **Input:** Call `taskCreate` with an inline criterion containing `specCriterion: "C1"`, or duplicate a linked card.
- **Expected:** Creation accepts the link and duplication preserves it while clearing completion.
- **Actual:** The `Pick` excludes `specCriterion`, and duplication copies only text and test name. The copied criterion becomes unlinked.

Otherwise, ordinary invalid IDs and links on Tasks without Specs are refused before writes. The store files criteria inside the card transaction. I found no traversal or symlink escape through `open_spec`.

## (c) Trace and findings

**P2 — Spec-kit trace rows and validation findings disagree.**  
`crates/tervin-app/src/speckit.rs:122–130,166,196`

- **Input:** A spec-kit file containing `FR-001`, `FR-002` and `SC-001` referring only to `FR-001`.
- **Expected:** `FR-002` draws `no criterion` and has a corresponding nonblocking traceability finding under FR-005.
- **Actual:** The trace draws the missing link, but the spec-kit reader only constructs template findings. It never invokes the traceability finding logic. `spec_validate` also routes through the native Spec reader, which rejects spec-kit IDs.

**P3 — Unreadable files produce unsupported removed-link findings.**  
`crates/tervin-app/src/work.rs:3684–3698,3807–3815`

- **Input:** Link a Task to `C1`, then make the Spec unreadable or oversized.
- **Expected:** Report the read failure without claiming anything about the file’s current criteria.
- **Actual:** The failed snapshot parses as an empty document, and validation additionally claims the file no longer writes `C1`.

Native traceability findings correctly set `blocks_approval: false`. Approval filters blocking findings separately, and duplicate criterion IDs use the same first-occurrence rule in both calculations.

## (d) Run statement

**P3 — The absolute prohibition on `signatures` anywhere in the JSON is unenforced.**  
`crates/tervin-app/src/work.rs:1115`, `crates/tervin-app/src/orbit.rs:64`

- **Input:** An Orbit timeline entry whose `data` is `{"signatures":[]}`.
- **Expected:** Under the literal review requirement, no `signatures` key appears anywhere.
- **Actual:** The entire `Trace` is serialized, including the arbitrary JSON in Orbit’s timeline data. The nested key survives.

FR-009 explicitly permits recorded content containing the word `signed`. An intent such as `echo signed` therefore survives by design. The same distinction should be made explicit for nested data keys. The statement envelope itself contains neither a signature claim nor a `signatures` field.

The remaining checks pass. The command uses `read_run_trace`, returns a string, writes no ledger row or file, preserves `task_id` and `spec_hash`, and uses `lib/clipboard.ts`. `disclosure::run_row` is unchanged.

## (e) Connections, processes and environment

**P3 — The new command indirectly reads an environment variable under the literal requirement.**  
`crates/tervin-app/src/work.rs:1154,938`, `crates/tervin-core/src/paths.rs:24–27`

- **Input:** Copy any Run as a statement on macOS.
- **Expected:** No environment-variable read.
- **Actual:** The existing `read_run_trace` resolves `data_dir()` unconditionally. The installed `dirs` 6 implementation reaches `dirs_sys::home_dir()`, which reads `HOME`.

This is inherited behavior from the required trace reader. I found no new direct environment access, outbound connection, process launch or SCF integration in production code. FR-011’s narrower restriction is satisfied.

## (f) Other correctness findings

**P2 — The repository’s IPC audit test will fail.**  
`crates/tervin-app/src/work.rs:76,91,1151,8517–8534`

- **Input:** Run `every_command_here_is_named_in_the_path_argument_above` against HEAD.
- **Expected:** Every registered command is counted and documented accurately.
- **Actual:** The scan finds 53 commands and asserts 52. `run_trace_statement` is the sole missing header entry. The header also still claims the three criterion-writing commands open no file.

I reproduced the command count and missing-entry check directly using the test’s scanning logic.

**P2 — The parser regresses existing test names containing parentheses.**  
`crates/block-engine/src/spec_file.rs:420–421,437`

- **Input:** `- [ ] C1: Retry (for: R1) (test: suite::retry (offline))`
- **Expected:** Extract `suite::retry (offline)` and `R1`. The previous parser accepted parentheses in test names.
- **Actual:** `[^()]*?` rejects the trailing test mark. Extraction stops, leaving both marks in the text, losing the test name and requirement link. `R1` consequently appears orphaned.

**P2 — Unrelated criterion branches can combine into a false `Met` row.**  
`crates/tervin-work/src/traceability.rs:79–125`

- **Input:** `C1` names `R1` and a test, but no Task names `C1`. `C2` also names `R1`, has no test, and has one met Task criterion.
- **Expected:** `Open`. Neither criterion has a complete chain.
- **Actual:** The function independently pools test keys and Task keys across all criteria. Both collections are nonempty and every linked Task criterion is met, so it reports `Met`.

**P3 — Spec-kit references match substrings of unrelated identifiers.**  
`crates/tervin-app/src/speckit.rs:208–215`

- **Input:** A file defines `FR-001`, and `SC-001` says `Meet NFR-001`.
- **Expected:** No link to `FR-001`.
- **Actual:** `match_indices("FR-")` extracts `FR-001` from inside `NFR-001`, manufacturing a link.

**P3 — An empty execution ID can produce `Observed passing`.**  
`crates/tervin-work/src/traceability.rs:67–68,114–119`, `ui/src/surfaces/specs/useSpecs.ts:80`

- **Input:** A complete row and `TestAnswer { word: "Observed passing", execution_id: Some(""), ... }`.
- **Expected:** `Open` until a genuine execution ID exists.
- **Actual:** Rust accepts the empty string, and the UI checks only the sub’s prefix. Both guards pass. This is currently latent because T013 remains blocked.

## Verification limits

I performed source review, in-memory migration checks and the IPC audit reproduction. I did not run Cargo, Vitest, lint or typechecking because the requested review was read-only and those commands can write build artifacts or caches.

The concurrent filing issue, replay regression, false `Met` result, parser regression and deterministic IPC audit failure warrant correction before merge.

**NO-GO**
## Resolutions

| Finding | Introduced? | What was done |
| --- | --- | --- |
| (b) P2 concurrent Spec save between the link check and the write; a plan read once per card | introduced | `spec_links` takes the Spec operation lock and reads the file once; `task_create`, `task_criteria_set` and `plan_gate_approve` hold it until their write commits. Not proved by a race test: the lock is the one `spec_save` already takes. |
| (b) P2 a replay refused after the Spec dropped a linked criterion | introduced | `Store::plan_recorded`; a replay checks no link and files nothing. `a_replay_after_the_spec_dropped_a_linked_criterion_still_hands_back_the_cards`, seen failing. |
| (b) P3 `taskCreate` and Duplicate drop the link | introduced | `specCriterion` in the `Pick`; Duplicate carries it (`useboard.test.ts`). |
| (c) P2 spec-kit rows and findings disagree | introduced | `speckit::read` raises the same `traceability_findings` (`fr_and_sc_lines_...` asserts both). `spec_validate` on a spec-kit id refusing is pre-existing and unchanged. |
| (c) P3 an unreadable file claims a link was removed | introduced | Traceability findings are dropped when the file could not be read (`an_unreadable_file_claims_no_link_was_removed`). |
| (d) P3 a nested `signatures` key inside recorded Orbit data | read as the behaviour asked for | FR-009 carries events and data as recorded; the statement's own keys hold none. Not changed. |
| (e) P3 `HOME` read through `data_dir()` | pre-existing | `read_run_trace`'s, unchanged; FR-011's narrower rule holds. |
| (f) P2 the IPC audit counts 53 commands | introduced | The module header names `run_trace_statement` and the Spec read the three criterion writers now make; the count is 53. |
| (f) P2 test names holding parentheses | introduced | The parenthetical admits one nested pair (`a_test_name_holding_parentheses_is_still_read_beside_for`, seen failing). |
| (f) P2 a test on one criterion and a met Task on another read `Met` | introduced | Each linked criterion needs its own Task and test (`a_test_on_one_criterion_and_a_met_task_on_another_are_open`, seen failing). |
| (f) P3 `NFR-001` matched as `FR-001` | introduced | A preceding letter or digit is not a boundary (the speckit test's `NFR-002`). |
| (f) P3 an empty execution id | introduced | A blank id is no observation (`an_empty_execution_id_is_no_observation`, seen failing). |
