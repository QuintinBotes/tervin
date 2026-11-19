# Tasks: Export reports as CSV

**Input**: Design documents from `specs/002-questions/`

## Phase 1: Setup (Shared Infrastructure)

- [ ] T001 Create the export module in src/export.rs
- [x] T002 [P] Configure the CSV writer dependency in Cargo.toml

---

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T003 Add the report row type in src/report.rs
- [ ] T004 [P] Add a quoting helper in src/quote.rs

**Checkpoint**: Foundation ready

---

## Phase 3: User Story 1 - Export one report (Priority: P1)

- [ ] T005 [P] [US1] Failing test for one report in tests/export.rs
- [ ] T006 [US1] Write rows in src/export.rs (depends on T003, T005)
- [ ] T06 [US1] A line whose id is too short to be a task id

## Phase 4: User Story 2 - Export every report (Priority: P2)

- [ ] T007 [US2] Export every report in src/export.rs (depends on T006)

## Phase 5: Convergence

- [ ] T008 Remove exports past retention per FR-004 (missing)
- [ ] T1000 [P] Name files by title and date per FR-003 (partial)
