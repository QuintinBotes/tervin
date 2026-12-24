# Review gate: spec 003, Muse Code runtime adapter

**Written**: 2026-11-16 (T004). **Status**: round 1 has run (`review-round1.md`): the built code is
GO, and the design is NO-GO as written on three P2s, each answered below in the documents. Round 2
ran (`review-round2.md`) and is **GO for every area**, read with the coordinating session's
normative correction on `userInput/engaged` below. A `[REVIEW]` task may now be built; one that
also waits on T002 or on the owner still waits.

**Briefs**, each for a read-only Codex run (`codex exec --sandbox read-only`, allowed by the owner
on 2026-11-14) over this branch: round 1 `docs/superpowers/plans/2026-11-16-003-review-brief.txt`;
round 2 `docs/superpowers/plans/2026-11-16-003-review-brief-round2.txt`.

## What is under review

| Item | Subject | Tasks | State |
|---|---|---|---|
| a | The approval answer: a choice from `availableChoices` with `decision: approved`, `scope: once`; the `denied` choice; nothing when no `denied` choice is offered; `requirementId` echoed; `feedback` only with `acceptsFeedback` | T005, T015, T016 | not built; round 1 found no path to a standing answer |
| b | `Answering::HumanOnce` or `Policy` (plan Q2, T038) | T016 | not built; round 1: `HumanOnce` matches the Codex case, and it stays |
| c | `ActionKind` and the **rating** for each subject kind, `computerUseTakeover` included; since round 1 the rules engine's new input, `RulesEngine::evaluate_subject` and the pure `classify::classify_subject` | T017 | not built; round 1 P2 1, answered, round 2 |
| d | Refusing `allowAll`, `onRequest` and `denyUnmatched` from a profile or `.tervin/`, each with a sentence true of that mode | T005, T018 | not built; round 1 GO, P3 on the sentence answered |
| e | `resolvedBy: policy` or `llmJudge` as `DecisionAuthority::ProviderNative` | T015 | not built |
| f | Deciding nothing at quit; the Ledger row for a parked request, "unanswered; parked in Muse session <sessionId>" (plan Q1, T037) | T015 | not built; round 1: parking sends no decision |
| g | `AgentSession::answer_question` and `question_seen`, `thread_answer_question` and `thread_question_seen`, and the events `question.asked`, `question.answered`, `question.closed` | T009, T032, T033, T034 | not built; round 1 P2 2, answered, round 2 |
| h | `muse_workspace_trust`, its digest, its `kv` key, withdrawal on a changed byte | T029, T030 | not built |
| i | `MUSE_NO_AUTO_UPDATE=1` on every spawn; discovery runs `--version` only; `muse serve --provider echo` only on the person's press; what that host does on the network said as unobserved | T013 (built), T023 | `--version` built and GO; the spawn round 1 P2 3, answered, round 2 |
| j | The 1.4.20 approval errors `-32051`, `-32054`, `-32058`, `-32059`, none read as an allow | T015, T016 | not built; round 1 P3 on T015's list answered |
| k | `muse acp` as a known ACP agent, and the all-allowing mode it must withhold (plan Q5) | T044 | not built; round 1 GO for the order |
| l | Registration with the arbiter, `FAMILIES`, `AGENT_NAMES` | T012 | not built |
| m | `runtime_read_models` and `AgentRuntime::read_models` (new since round 1) | T023 | not built; round 2 |

Built before the review, because none of it answers a request, registers anything or changes the
IPC surface: `crates/agent-runtime/src/muse/` (T012a, T013, T014a, T023a). Item i covers its
`--version` spawn, and the reviewer reads it as built code rather than as a design.

## Round 1 findings and answers

Run on 2026-11-16 against `0e0d315`; the reviewer's answer is in `review-round1.md`, unedited. No
P1. Each answer below is a **decision of the coordinating session**, which holds this spec's
architecture and security decisions; plan.md "Round 1 amendments" holds the detail and the
documents name where each lands.

**P2 1, rating (item c).** `state.rs` `decide` renders a non-shell request as `"{tool_name}
{summary}"` and `policy.rs` `evaluate_with` step 5 classifies that string as a shell command
whatever the `ActionKind`, so `fileAccess {"access":"write","path":"src/lib.rs"}` is Low, which
`risk.rs:9` defines as read-only. *Decision*: a Muse request whose kind is not a shell command is
never classified as shell text; it is rated from its kind with the reason naming the kind:
`fileAccess` Low only for `access: read` and a path inside the project; any write, a delete, or a
path outside the project at least Moderate (the decision's "Medium"); `network` at least Moderate;
`computerUseTakeover` High; an unknown kind High and kept under its own name. `HumanOnce` stays.
*Where*: the rules engine, `classify::classify_subject(&Subject, &Ground)`, pure, reached through
`RulesEngine::evaluate_subject`; the arbiter only builds the provider-neutral `Subject`. This
changes the rules engine's inputs, a protected area. *Amended*: spec US2.7 and FR-012, plan §1,
T017. *Choices inside the decision's floors, for round 2*: a write outside the project is High;
`unixSocket`, `process` and `tool` take the unknown kind's High; the credential markers are read
against the path so a `.env` read stays High as it is today. **State**: answered; round 2.

**P2 2, questions (item g).** `userInput/engaged` on delivery to an open window does not stop a
question timing out while no window is open or before its card is drawn (spec.md:220 as it was,
T032). *Decision*: a question whose timeout fires before the person answered is recorded "timed
out, unanswered", never as the person's answer or as consent, whatever the window's state;
`engaged` is sent when the question is actually drawn; the spec says plainly that a question can
time out unseen. *Amended*: spec Edge Cases and FR-010, plan §2, T009 (`question.closed`), T032 to
T035. Adds `thread_question_seen` and `question.closed`, both protected. The schema calls `engaged`
"the user started interacting"; sending it on display is the decision's reading, said in the spec.
**State**: answered; round 2.

**P2 3, discovery's model read (item i).** R6 observed `muse serve --provider echo` only with the
network denied, so an unrestricted spawn's outbound attempts and configuration-started processes are
unproven, and T023 put that spawn on every Settings open. *Decision*: opening Settings never starts
Muse; the models are read only when the person presses "Read Muse's models", which starts `muse
serve --provider echo` with `MUSE_NO_AUTO_UPDATE=1`, and the panel says Tervin has not observed
whether `muse serve` makes network attempts or starts anything from the person's configuration. The
claim of no outbound or startup effects is removed (spec FR-005, plan Summary and its protected
paragraph, T004's item i). *Amended*: spec FR-005, SC-004 and the design notes, plan §3, T010,
T022, T023, T026, research R7. **The spawn is still a protected-area change**: the press needs a new
IPC command, `runtime_read_models` (item m); no new event, because the window re-reads
`agents_overview`. Added by this amendment, not by the decision: `muse_echo.rs` runs its echo hosts
under R6's network-denying profile, so `cargo test` does not run the unrestricted host either.
**State**: answered; round 2.

**P3, capability notes.** `muse/mod.rs:143`, `:150`, `:162` describe `hooks`, `cost_reporting` and
`concurrent_turns` without "not yet observed". *Answer*: accepted; it is code, so it is T012b, which
routes the three through `unobserved` and extends the test. **State**: open until T012b lands; needs
no review.

**P3-level notes in the record's answers.**
- T015's test list lacked `-32051`, `-32054`, `-32058`, `-32059` (record item 2). *Answer*:
  `the_four_newer_approval_errors_are_recorded_and_none_is_read_as_an_allow`; `-32058` is not
  retried, which leaves the stage parked.
- T018's sentence was false for `denyUnmatched`, which denies unmatched stages (record item 5).
  *Answer*: one sentence per mode (spec US2.5).
- Re-issue on resume is schema-supported and unobserved (record item 6). *Answer*: the parked
  Ledger row no longer promises it (spec US2.6).
- Trust is not revoked inside a running host, and the three paths are not shown to be all a
  trusted host loads (record item 6). *Answer*: both said on the trust sheet (spec US4.2).
- An absent `variants` and an explicit `null` both become no efforts (record item 1d). *Answer*:
  unchanged; neither invents an effort.

**Round 1 verdicts.**

| Area | Round 1 |
|---|---|
| Built discovery and parser code (T012a, T013, T014a, T023a) | GO, with the P3 wording correction (T012b) |
| Approval design (items a, b, c, j) | NO-GO as written: `HumanOnce` kept; T017's rating to fix |
| Mode and route decisions (items d, k) | GO |
| IPC design (items g, h) | NO-GO as written until a timed question's handling is explicit |
| Planned discovery spawn (item i) | NO-GO for its claimed absence of outbound and startup effects |

## Round 2

Run on 2026-11-16 by the coordinating session; the answer is in `review-round2.md`, unedited. P2 1,
P2 2 and P2 3 **CLOSED**; no new P1 or P2.

| Area | Round 2 |
|---|---|
| Approval design (items a, b, c, j) | **GO** |
| IPC and question design (items g, h, m) | **GO**, with the engagement correction below applied |
| Discovery spawn (item i) | **GO** |
| Mode and route decisions (items d, k) | **GO** |

Round 2's P3s and their answers, carried into the build:

- Today's credential search is ASCII case-insensitive; the subject rater keeps that, so `.ENV`
  stays High, and a test says so (T017).
- `File { reads, path }` lost the access value the reason quotes. `Subject::File` carries the
  access as sent (`None` when absent), and `reads` is derived from it (T017).
- The late-press sentence names a known timeout only for `timedOut`; any other known settlement
  is named by its outcome, and a `-32056` whose outcome is not yet seen says the question already
  settled (T032, T033).
- The display-based engagement wording elsewhere is superseded by the correction below; the
  built names are `thread_question_engaged` and `AgentSession::question_engaged`.
- Catalogue status: this build adds no field to `LaunchOptions` or `agents_overview`. Until the
  models are read, Muse's `launch_options()` is empty. How the modal tells "not read" from
  "reported none" is T026's (048 T067); a field added for it is an IPC-surface change under
  item m.

Not settled by round 2 and still unobserved: the gating profile, a live denial, resume, and what
an unrestricted host does on the network.

## Coordinating session's correction to the round 1 answer on questions (normative)

Decided 2026-11-16 by the coordinating session, after the round 1 amendments, and taking precedence over every earlier sentence in spec.md (around :243 and :319), plan.md ("Round 1 amendments" §2, around :292 to :305), tasks.md (T032 to T034) and this file (item g) that says `userInput/engaged` is sent when the card is drawn:

- Muse's schema defines `userInput/engaged` as "the user started interacting". Sending it on display would tell Muse something that did not happen. So Tervin sends `userInput/engaged` on the person's **first interaction with the question card** (focus moving into the card, a key press in it, or a pointer press on it), once per question, and never on display, never from the backend on its own, and never after the question settled.
- The window reports that interaction through the new IPC command, named `thread_question_engaged` (replacing `thread_question_seen`; still protected, still in this gate's list).
- Consequence, stated on the card and in the spec: a question can time out while it is on screen and untouched, as well as unseen; either way it is recorded as "timed out, unanswered" (`question.closed`), never as an answer or consent.
- Tests: `engaged_is_sent_on_the_first_interaction_with_the_card_and_never_on_display`, `a_drawn_question_nobody_touched_times_out_as_unanswered`, plus the closed-window, delayed-render, late-press and `-32056` cases already named.

