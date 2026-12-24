# Spec 001 on this repository (T039, FR-013)

Recorded 2026-12-17 on `feat-001-008` (cut from `v3-p4-models` at `d5a41e72`). Every `specs/NNN-*/`
of this tree was listed with `speckit::list` and each feature's `tasks.md` imported once with
`speckit::import`, the functions the Specs view's list and "Import tasks.md" call, into a board in
memory. Not in the real window: the import was driven from a test harness that was removed after the
run, so nothing on the owner's board changed. A second import of every feature filed nothing.

What was seen: 54 features listed (`052` has no directory), every one with a `tasks.md`;
1010 unticked lines became Tasks, 1290 ticked lines became none, and 25 lines were not imported.

Not imported, every one a ticked line, so no open work is lost:

- `003-muse-runtime` T012a, T012b, T014a, T023a; `029-host-hooks` T001a, T001b;
  `030-steer-routines-remote` T016b. A suffixed T-id is not spec-kit's grammar (`T\d{3,}`), so the
  parser counts it rather than guessing.
- `053-code-map` D1 to D11: decisions written as task lines with a `D` id.
- `054-git-allowlist`: seven indented `- [x] Round N` lines recording review rounds.

Not done here: running an imported Task through a launch, its checks and Approve on this repository
(that is a live agent run), and drawing the Specs view (T046, a real-window check).

| Feature | Tasks filed | Ticked, none filed | Not imported | Open questions |
| --- | --- | --- | --- | --- |
| 001-factory-pipeline | 11 | 35 | 0 | 1 |
| 002-agent-routing | 20 | 14 | 0 | 1 |
| 003-muse-runtime | 17 | 28 | 4 | 1 |
| 004-cross-host-plugins | 34 | 2 | 0 | 0 |
| 005-roles | 1 | 32 | 0 | 1 |
| 006-rules-editing | 4 | 30 | 0 | 0 |
| 007-launch-choices | 2 | 29 | 0 | 0 |
| 008-isolation | 3 | 51 | 0 | 3 |
| 009-providers | 1 | 22 | 0 | 1 |
| 010-fleet-graph | 8 | 63 | 0 | 0 |
| 011-overview-insights | 5 | 17 | 0 | 1 |
| 012-coordinator | 10 | 40 | 0 | 0 |
| 013-review-in-full | 20 | 24 | 0 | 0 |
| 014-knowledge-memory | 13 | 28 | 0 | 2 |
| 015-connect-identity | 35 | 6 | 0 | 1 |
| 016-design-parity | 10 | 68 | 0 | 0 |
| 017-checkpoints | 20 | 9 | 0 | 0 |
| 018-orbit | 34 | 5 | 0 | 2 |
| 019-warden | 34 | 2 | 0 | 1 |
| 020-review-voice | 32 | 8 | 0 | 0 |
| 021-unknot | 39 | 5 | 0 | 1 |
| 022-circuit-breaker | 30 | 3 | 0 | 0 |
| 023-forge | 33 | 6 | 0 | 1 |
| 024-utopia | 30 | 1 | 0 | 0 |
| 025-stint | 26 | 5 | 0 | 0 |
| 026-stack | 38 | 11 | 0 | 0 |
| 027-codex-app-server | 2 | 39 | 0 | 0 |
| 028-handoff-packet | 4 | 39 | 0 | 1 |
| 029-host-hooks | 10 | 31 | 2 | 0 |
| 030-steer-routines-remote | 25 | 28 | 1 | 1 |
| 031-arena | 51 | 3 | 0 | 0 |
| 032-decisions | 40 | 1 | 0 | 1 |
| 033-protocol-currency | 45 | 25 | 0 | 0 |
| 034-browser-preview | 17 | 15 | 0 | 0 |
| 035-quick-terminal | 10 | 22 | 0 | 0 |
| 036-pane-attention | 3 | 24 | 0 | 0 |
| 037-boundary-hardening | 33 | 82 | 0 | 0 |
| 038-agent-skills | 6 | 30 | 0 | 0 |
| 039-program-status | 0 | 48 | 0 | 0 |
| 040-gated-control-surface | 9 | 27 | 0 | 0 |
| 041-sidecars-and-contributions | 25 | 6 | 0 | 0 |
| 042-forge-connected | 24 | 3 | 0 | 0 |
| 043-review-loop | 16 | 21 | 0 | 0 |
| 044-agent-driven-browser | 18 | 10 | 0 | 0 |
| 045-task-on-another-host | 33 | 5 | 0 | 0 |
| 046-distribution | 11 | 13 | 0 | 0 |
| 047-agents-in-pods | 30 | 7 | 0 | 0 |
| 048-redesign-shadcn | 23 | 94 | 0 | 0 |
| 049-dom-command-cards | 27 | 26 | 0 | 0 |
| 050-menu-bar-extra | 3 | 19 | 0 | 0 |
| 051-pane-layouts | 4 | 55 | 0 | 0 |
| 053-code-map | 1 | 27 | 11 | 0 |
| 054-git-allowlist | 6 | 27 | 7 | 0 |
| 055-restore-after-restart | 24 | 19 | 0 | 0 |
