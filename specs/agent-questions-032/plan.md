# Plan: a question an agent asked, answered and recorded once (#828, 032 T037 and T038)

What blocked this was that only Muse takes an answer and Muse was not an agent in the app. It is one now (#98).

## Which runtimes can be answered today

| Runtime | A question it asks | What Tervin does |
|---|---|---|
| Muse Code | `userInput/request` | `answer_question` sends `userInput/answer` and waits for Muse to accept it. **Included.** |
| Codex app-server | `item/tool/requestUserInput` | Refused with "Tervin has no form for this question yet" and kept as unclassified. No row. |
| Claude Code | `AskUserQuestion` | Refused; the agent is told to ask in its reply. No row. |
| ACP, version 1 and 2 | none | What `v2::answer_question` answers is a permission request, which is an approval and not this. An MCP form that Codex passes on is the form sheet, not this. |

Only Muse emits `question.asked`. A later adapter joins by answering the two `AgentSession` methods below.

## The adapter (`agent-runtime`)

- `AgentSession::open_question(id) -> Result<String>`: the words of a question that can still be answered, or why it
  cannot. Refused by default.
- `AgentSession::answer_question` answers with **what the runtime took by this call**, one entry per question. Muse
  takes a prompt whole, so the first answer to a prompt of two is held and the list is empty; the last one's list has
  both. Before this it answered `Ok(())` for both, and a decision written on that would record a reply nobody sent.

## IPC (protected)

- `question_resolve` answers source `agent`: `questionRef` is `<thread id>#<question id>`, and a new optional field
  `labels` holds the labels picked, exactly as offered, because one question can take several.
- `QuestionResolved.decision` becomes optional. Null is an answer held until the prompt's other questions have one.
- `agent_question` (new, reads only): asks the running session whether the question can be answered now. It answers the
  digest `question_resolve` is then given, or refuses with why not. No option can be pressed before it answered, so
  a Thread that ended, a Tervin that restarted and a runtime that takes no answer are all told by the host and
  guessed by nobody.
- `thread_answer_question` goes. It sent an answer and recorded none, and two routes to one answer could disagree.

Order in `agent_questions::answer`: a decision already on record refuses; the words are compared with the digest shown;
the adapter sends; only then the row. One press at a time per Thread, so a second press is refused by the first one's
row and never sent. An adapter's error writes nothing. Where Muse took the answer and the row could not be written, the
message names the question and the answer, and stays as a notice after the card went.

At a quit, `agent_questions::quit` waits for answers under way until their rows are written, five seconds at most.

## The record

`DecisionSource::Agent`, wire word `agent`. `question_ref` `<thread id>#<question id>`; `chosen_option` where one label
was picked; `spec_id` null and `task_id` the Thread's Task, as an Orbit run's question has: it is about the run, changes
nothing the Spec says, and so takes no approval off. The Spec's Decided section and the Task's next launch prompt
list it from there, as they list Orbit's.

**No schema step.** `source` is a text column with no constraint and no column is added. An older build that opens this
board and reads a Task holding such a row says the row is unreadable, and refuses to launch that Task; it never reads
the word as another.

## The three counts

An agent's question is not counted on its Spec or its card, as an Orbit run's is not. Those counts stop an approval and
a launch, and a question from an agent already running can stop neither. It is counted where it is answered: Agents,
Waiting on you, and the sidebar's waiting slot. `an_agents_question_leaves_the_three_open_counts_as_they_are` holds it.

## The row

It is the card in Agents and in the agent's own pane, now with a tag naming the runtime. It closes on
`question.answered`, which only Muse's own settlement produces. A held answer says it is held.

## Not done

- An answer Muse did not acknowledge in time writes no decision, also where Muse took it. The timeline shows
  `question.answered` if it did.
- The answered row is not added to by `question.answered`; the record is what was sent.
