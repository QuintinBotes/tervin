# Contract consumed: the orbit CLI (US3)

Read from Orbit's source at `7fce52f` and the installed 0.2.2 `--help` by the spec; not observed
from a run by this plan. US3's fake is recorded from a real run before its test is trusted.

## List

`orbit questions --pending --json --repo <project root>` prints
`[{ run_id, state, questions: [QuestionRecord] }]`, where `QuestionRecord` is
`{ id, runId, mode, question, evidence, options[{label, description, consequences}], changes,
recommendation, safeDefault, material, affected, unblocked, status, answer, answeredBy, answeredAt,
createdAt }` and `status` is `open | answered | withdrawn`. Only `open` rows are drawn open.

## Decide

`orbit decide <run_id> <question id> - --json --repo <project root>` with the answer on stdin and
no `--by`. Exit 0 prints `{ run_id, question_id, answer, chosen_option, decision_id, unblocks, ...,
open_questions, run_state }`; Tervin stores `decision_id` as `foreign_id`, `unblocks`, and
`chosen_option`. Exit 5 is a finished, non-BLOCKED run ("its questions can no longer change
anything"); any non-zero exit records nothing and draws the first stderr line.

## Reaching it

`tervin_core::binaries::locate("orbit")`; `Unproven` draws no Orbit rows and is never reported as
not installed; the spawn uses `binaries::spawn_name("orbit")`.
