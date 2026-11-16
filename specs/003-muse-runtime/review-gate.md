# Review gate: spec 003, Muse Code runtime adapter

**Written**: 2026-11-16 (T004). **Status**: the review has **not run**. No `[REVIEW]` task is
built, and none may be until this file records a GO for its item.

**Brief**: `docs/superpowers/plans/2026-11-16-003-review-brief.txt`, for a read-only Codex run
(`codex exec --sandbox read-only`, allowed by the owner on 2026-11-14) over this branch.

## What is under review

| Item | Subject | Tasks | State |
|---|---|---|---|
| a | The approval answer: a choice from `availableChoices` with `decision: approved`, `scope: once`; the `denied` choice; nothing when no `denied` choice is offered; `requirementId` echoed; `feedback` only with `acceptsFeedback` | T005, T015, T016 | not built |
| b | `Answering::HumanOnce` or `Policy` (plan Q2, T038) | T016 | not built |
| c | `ActionKind` for each subject kind, `computerUseTakeover` included | T017 | not built |
| d | Refusing `allowAll`, `onRequest` and `denyUnmatched` from a profile or `.tervin/` | T005, T018 | not built |
| e | `resolvedBy: policy` or `llmJudge` as `DecisionAuthority::ProviderNative` | T015 | not built |
| f | Deciding nothing at quit; the Ledger row for a parked request (plan Q1, T037) | T015 | not built |
| g | `AgentSession::answer_question` and `thread_answer_question` | T032, T033 | not built |
| h | `muse_workspace_trust`, its digest, its `kv` key, withdrawal on a changed byte | T029, T030 | not built |
| i | Nothing leaves the machine; `MUSE_NO_AUTO_UPDATE=1` on every spawn | T013 (built), T023 | built in part |
| j | The 1.4.20 approval errors `-32051`, `-32054`, `-32058`, `-32059`, none read as an allow | T015, T016 | not built |
| k | `muse acp` as a known ACP agent, and the all-allowing mode it must withhold (plan Q5) | T044 | not built |
| l | Registration with the arbiter, `FAMILIES`, `AGENT_NAMES` | T012 | not built |

Built before the review, because none of it answers a request, registers anything or changes the
IPC surface: `crates/agent-runtime/src/muse/` (T012a, T013, T014a, T023a). Item i covers its
`--version` spawn, and the reviewer reads it as built code rather than as a design.

## Findings

None yet. Record each finding here with its priority, its file and line, and how it was resolved,
then the GO or NO-GO per item.
