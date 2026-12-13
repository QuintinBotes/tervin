# Plan: the factory loop on the Board (#96, spec 001)

Branch `feat-factory`, from `origin/v3-p4-models`. The spec is `specs/001-factory-pipeline/`; the
owner's and the coordinator's answers win over it. Protected surfaces touched: the board's SQLite
schema (`tervin-work`), the IPC commands, the Ledger's rows and the audit's.

| Piece | What a person gets | Protected part |
| --- | --- | --- |
| New task | A sheet that files a Task with its criteria | `task_create` takes the project and the criteria; one transaction |
| Spec-kit features | `specs/NNN-*/` listed in Specs, read only | `SpecSummary.speckit`; nothing is written |
| Import | A Task for each unticked line of a feature's `tasks.md`; one that waits on another is refused; ticks saved back on a press | `speckit_import`, `speckit_save_ticks`; board step 7 |
| Checks | A project's commands run in order on a Task's branch when its Thread ends; the card stops at the first that does not pass and offers Send back | `project_gates_list`, `project_gates_save`, `task_gates_run`; Ledger Runs |

## What has to hold

1. A dependency is settled only by a Task that is done. A tick in `tasks.md` settles one only where
   the board holds no Task for that line. No start path is outside the guard.
2. An import is one transaction, and a second one files nothing already filed.
3. `tasks.md` is written on a press alone, only lines still as imported are ticked, every other
   byte is kept, and a file changed meanwhile is refused.
4. Nothing under `specs/` is reached through a link.
5. A check's command comes from Tervin's own data, never from the repository. It passes Rules as a
   trigger's command does, on the line that runs; one that needs approval waits for a person; one
   refused is recorded as refused.
6. What a check's result says is what Tervin observed: an exit code, or that it did not run. What
   it printed is its own words.
7. A result is drawn only beside the work it is about.
