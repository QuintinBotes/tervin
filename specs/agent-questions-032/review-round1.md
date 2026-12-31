# Review of the built change, round 1 (#828)

One independent read-only review by Codex (gpt-6.3-astra, high) of `origin/batch-17...1e87d3dd6`, 2026-12-31. It
ended NO-GO. There was no second round: what was done after it is below, and nobody has reviewed that.

## What was done

| Finding | Origin | Done |
|---|---|---|
| 1 Quit does not wait | introduced | Fixed. `agent_questions::quit` runs at exit, for five seconds at most. `a_quit_waits_for_the_record_of_an_answer_the_agent_already_has` calls it; the exit handler itself is not driven. |
| 2 A recording failure goes with the card | introduced | Fixed. The error names each question and answer, and the window keeps it as a notice. `an_answer_the_board_could_not_keep_is_named_whole`, `an_answer_the_agent_has_and_the_board_has_not_is_said_after_its_card_went`. The rows of one prompt are still written one by one. |
| 3 Two questions under one id | introduced, on an older ambiguity | Fixed in the adapter: such an id is answered by neither. `two_questions_under_one_id_are_answered_by_neither` |
| 4 The project of a Thread in its own worktree | introduced | Fixed. `an_answer_in_a_worktree_of_its_own_is_kept_under_the_project_that_was_open`. A Thread no longer registered is refused and never filed under the open project. |
| 5 An answered question is still offered | introduced | Fixed: `agent_question` reads the record too (`two_presses_at_once_send_one_answer_and_record_that_one`). Open: after Muse's -32056 with no settlement seen, the options stay and a press is refused again. |
| 6 Held answers in two windows | older | Partly. A held answer can be changed on its card (`an_answer_held_for_the_other_question_says_nothing_was_sent`). A second window is not told of it. |
| 7 Labels are not checked | older, now recorded | Fixed in the adapter. `an_answer_the_question_did_not_offer_is_refused_and_nothing_is_sent` |
| 8 Labels with a comma | introduced | Fixed: they are quoted. `labels_that_hold_a_comma_are_kept_apart_in_the_record` |
| 9 The availability check | introduced | Fixed: ids are kept whole, a stopped session is a reason to ask again, and nothing can be pressed on the previous answer. A board that cannot be read no longer closes a question. `a_question_whose_id_holds_a_line_break_is_still_asked_about_whole`, `a_question_is_asked_about_again_when_its_session_goes_and_its_options_go_with_it`. The plan now says "pressed" and not "drawn". |
| 10 A question asked again during a resume | older | **Not fixed**, and not reproduced here. Muse's request can arrive before `thread.started`, on which the window clears its questions. |
| P3 A lock kept per Thread | introduced | Left: one small entry for each Thread that was answered, until Tervin quits. |
| P3 "answered together" over separate prompts | older | Left. |
| P3 "was not sent" after a send | introduced | Fixed: the sentence no longer says it. |

## The review, as it was written

# Review of #828 — Agent questions as decisions

Reviewed `origin/batch-17...HEAD` through `1e87d3dd6`, the plan, spec 032 US5, T037 and T038, and the surrounding adapter, lifecycle, persistence and UI code.

**Four P1 findings block the change.** The ordinary single-question path is sound. The main failures concern shutdown, recording failures, question identity and project attribution.

## P1 — Wrong record, lost answer or unsafe

### 1. Quit does not wait for Muse answers — Introduced

`crates/tervin-app/src/agent_questions.rs:79–88,146–169`  
`crates/tervin-app/src/holds.rs:688,892–902,958–969`  
`crates/tervin-app/src/lib.rs:2196–2202,2233–2243`

Press an answer, let Muse accept it, then quit while the board write is waiting for SQLite.

The new code takes an `answering` guard and explicitly claims quit will wait for it. However, `holds::quit` waits only for entries in `state.held`. Muse inherits the default `AgentSession::held()` returning `None`. The recorder shutdown does not drain these board writes either.

Tervin can exit with Muse having accepted the answer and no decision committed. The guard gives no shutdown protection to the only runtime using this feature.

### 2. A recording failure can disappear with the card — Introduced

`crates/tervin-app/src/agent_questions.rs:147–169`  
`ui/src/design/tervin/Agents.tsx:219–227,269–276`  
`ui/src/surfaces/agents/useAgents.ts:433–436`

Let the initial board read succeed. Hold a competing SQLite write transaction, then answer a question. Muse accepts and emits `question.answered` while the decision insert waits and eventually fails.

The settlement removes `AskedChoices`. The subsequent `board_unwritable` error is delivered only to that component's local state. Nobody sees it.

For a multi-question prompt, each decision is also committed in a separate transaction. A failure on the second insert leaves a permanently incomplete record of an accepted prompt. The only notification can disappear in precisely the same way.

Recording failures need reporting that survives the question card, including which accepted answers were not recorded.

### 3. The digest does not establish what the person saw — Introduced, with a pre-existing ID ambiguity

`crates/agent-runtime/src/muse/mod.rs:847–848,1214–1245,2009–2018,2027–2038`  
`ui/src/surfaces/agents/useAgents.ts:420–432,566–578`  
`crates/tervin-app/src/agent_questions.rs:52–59,104–116`

Consider two open prompts in one Thread.

| Prompt ID | Question ID | Text |
|---|---|---|
| `a` | `b/c` | Delete the branch? |
| `a/b` | `c` | Keep the branch? |

Both offer `Yes` and `No`. Both produce `a/b/c` as the question ID.

The UI map retains the second question. Muse's adapter splits at the first slash and finds the first question. `agent_question` supplies the digest of that first question, which the UI returns without comparing it with the displayed words.

Pressing **Yes** on “Keep the branch?” can therefore send and record **Yes** for “Delete the branch?”

The ambiguous encoding predates this branch. The new digest check and decision record preserve the mistake. The checked-in Muse schema extract types these identifiers as strings, and the adapter enforces no delimiter restriction.

### 4. An isolated Thread can record against the wrong project — Introduced

`crates/tervin-app/src/agent_questions.rs:178–198`  
`crates/tervin-app/src/commands.rs:7971–7980,8018–8023`

Open `/repo/crates` as the project. Launch a Muse Thread without a Task, giving it its own worktree. Answer a question.

The existing placement code deliberately preserves the project subdirectory as `<worktree>/crates`. The new `place()` takes `worktree.repo`, which is `/repo`. The decision is filed under `/repo` instead of `/repo/crates`. Launching the same Thread with the checkout shared produces the other project key.

There is also a lifetime inconsistency here. The session is obtained before the per-Thread lock, while its placement and Task are looked up afterwards. A missing registration falls back to the currently open project. The session and its attribution should be captured together.

## P2 — User-visible defects

### 5. A recorded question can still be offered for answering — Introduced

`crates/tervin-app/src/agent_questions.rs:52–59,94–102`  
`crates/agent-runtime/src/muse/mod.rs:2003–2018,2086–2096`

Use the existing test peer with settlement disabled. Answer in window A, wait for the decision, then open the card in window B.

`agent_question` returns success because the prompt has no settlement yet. `question_resolve` immediately refuses the same question as `already_decided`.

The same inconsistency follows a `-32056` already-settled response without a corresponding notification. The adapter returns an error but leaves its prompt open. The read and write commands disagree about whether answering is possible.

### 6. Held answers disagree between windows and cannot be corrected on the original card — Pre-existing, exposed by the new held state

`ui/src/design/tervin/Agents.tsx:215–227,251–264`  
`crates/agent-runtime/src/muse/mod.rs:2049–2078`

For a two-question prompt, choose `main` for Q1 in window A. Window A disables Q1. Choose `dev` for Q1 in window B, then answer Q2 in A.

Muse receives `dev`, and the new decision correctly records `dev`. Window A was still showing `main` when the person completed the prompt.

The adapter supports replacing a held answer. The UI neither permits correction on that card nor synchronizes the replacement across cards.

### 7. Labels are not validated against the offered choices — Pre-existing adapter defect, new persistence consequence

`crates/agent-runtime/src/muse/mod.rs:831–842,1222–1245,2035–2063`  
`crates/tervin-app/src/agent_questions.rs:73–78,128–132`

For a single-choice question offering `main` and `dev`, submit `labels: ["release"]` or `labels: ["main", "dev"]` with the correct digest.

Both reach the adapter. It retains no offered-label set, checks only multiple-selection bounds and permits multiple labels for a single-selection question. A permissive peer, including the supplied fake, accepts them and produces a person's decision. A rejecting peer can leave the invalid selection held for a later submission.

The host should validate membership, uniqueness and selection mode before changing held state.

### 8. Multi-selection records lose the boundaries between labels — Introduced

`crates/tervin-app/src/agent_questions.rs:128–132`  
`crates/tervin-app/src/work.rs:10355–10369`

A question offers `A`, `B, C`, `A, B` and `C`. Choosing `["A", "B, C"]` and choosing `["A, B", "C"]` both produce `answer = "A, B, C"` and `chosen_option = null`.

The decision and the next launch prompt cannot distinguish two different accepted answers. Preserve the selected labels losslessly.

### 9. The UI's availability check can leave a live question disabled or an ended one enabled — Introduced

`ui/src/design/tervin/Agents.tsx:177–193,237–251`  
`ui/src/surfaces/agents/useAgents.ts:564–569`  
`crates/tervin-app/src/commands.rs:11707–11716`

- A question ID containing a newline is split into separate IDs. Its real check never completes, so its options stay disabled.
- A failed availability request is treated as a definitive closure indefinitely, until a dependency changes or the card remounts.
- `running` checks whether `info` exists. The host can return an existing `ThreadInfo` with `running: false`. That transition does not trigger a new check.
- When a session disappears, the previous successful digest remains usable while the replacement check is pending.

Additionally, options are rendered disabled before the first check completes. The plan explicitly says they should not be drawn yet.

### 10. A question reissued during resume can disappear — Pre-existing

`crates/agent-runtime/src/muse/mod.rs:1178–1181,1672–1701,1735–1743`  
`ui/src/surfaces/agents/useAgents.ts:437–440`

Have Muse reissue a pending `userInput/request` during `session/resume`, before approval-mode confirmation finishes. The adapter emits the question and then emits `thread.started`. The UI clears the questions on that latter event.

The adapter still holds an answerable prompt. Its card has disappeared.

## P3 — Minor

- **Introduced.** The static `TURNS` map at `agent_questions.rs:85–88` retains a mutex for every Thread that ever answers a question.
- **Pre-existing.** `Agents.tsx:310–312` says separate prompts must be answered together whenever more than one question is open. Muse groups by prompt ID.
- **Introduced.** The `already_decided` message at `agent_questions.rs:162,202–208` says the reply was never sent even when the duplicate was discovered during insertion, after acceptance.

## What is right

| Area | Assessment |
|---|---|
| Ordinary acceptance | An empty held result, rejected status or adapter error writes no decision. |
| Concurrent presses | The per-Thread mutex serializes two windows sharing the host. A successful first insert prevents a second send. |
| Multi-question prompt | The adapter snapshots the same held answers used to construct the outgoing request. A replaced selection is recorded accurately. |
| Ended and unsupported sessions | The direct host checks refuse missing sessions, stopped Muse sessions and default unsupported runtimes. |
| Timeout | A known timeout produces no decision and the timed-out card offers no answer. |
| IPC | The Rust and TypeScript field names agree. The previous unrecorded answer command is removed. |
| Other sources | `tervin-spec`, `speckit-marker`, `clarify`, Orbit and Grill retain their existing resolution paths. Their successful decision values remain populated. |
| Task and readers | Task-held attribution, including arena lanes, is sound. The enum, store, both Spec detail paths and launch reader accept `agent` rows. Spec approval remains intact. |
| Counts | Excluding agent questions from the three blocking counts matches the explicit T037 amendment. |

The plan's acknowledged limitation for late Muse acknowledgements remains. A timeout can leave an actual answer visible on the timeline without a decision.

## Tests

The real-pipe tests provide useful evidence for sending, rejection, serialization and ordinary multi-question completion. They do not establish all the claims attached to them.

- `crates/tervin-app/tests/agent_questions.rs:148–200` manually registers the session and drains events. It bypasses production registration, lifecycle handling and window delivery.
- `:254–303` verifies the stored runtime identity and settlement. It does not exercise a rendered card or the Tauri command boundary.
- `:306–327` establishes concurrent single-question serialization, not availability in a second window after acceptance.
- `:358–384` never replaces a held answer before completion.
- `ui/src/surfaces/agents/agents.dom.test.tsx:904–947` mocks the host and misses stale availability checks and recording failures after settlement.
- `ui/src/app.threadpane.dom.test.tsx:285–300` verifies invocation using a held result for a single question. It does not demonstrate acceptance.

Missing coverage includes quit during recording, board failure after acceptance, project subdirectories, conflicting IDs, invalid labels, changed held answers and the actual resume event ordering.

**Verification:** Read-only source review against `origin/batch-17...HEAD` at `1e87d3dd6`. `git diff --check` passed. I did not run the test suites or modify the worktree.

**NO-GO**
