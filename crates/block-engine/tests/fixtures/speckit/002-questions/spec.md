# Feature Specification: Export reports as CSV

**Feature Branch**: `002-questions` | **Created**: 2026-11-19 | **Status**: Draft
**Input**: User description: "add CSV export to reports"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Export one report (Priority: P1)

A person exports the report they are looking at.

**Independent Test**: export a report with three rows and read three rows back from the file.

### User Story 2 - Export every report (Priority: P2)

**Independent Test**: export two reports and find two files.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The export MUST write one row per report row.
- **FR-002**: The export MUST quote a field holding a comma.
- **FR-003**: The file MUST be named [NEEDS CLARIFICATION: file naming scheme not specified]
- **FR-004**: Exports older than [NEEDS CLARIFICATION: retention period not specified] are removed.

## Success Criteria *(mandatory)*

- **SC-001**: A report of 10,000 rows exports in under two seconds.
- **SC-002**: Every exported file opens in a spreadsheet with no warning.

## Clarifications

### Session 2026-11-19

- Q: What file naming scheme not specified in FR-003 should be used? → A: The report's title and the date.

A closing paragraph the parser has no section for.
