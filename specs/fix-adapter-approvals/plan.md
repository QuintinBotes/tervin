# fix-adapter-approvals: plan

Branch `fix-adapter-approvals`, cut from `v3-p4-models` at `29a963ab`. Goal: an agent working
in Tervin is asked before anything that needs approval, and Tervin never approves on the
person's behalf. Each part below touches the approvals surface and gets its own review.

## Part 1: #327, an ACP permission request with no command is answered only by a person

**Today.** `handle_permission` (`crates/agent-runtime/src/acp/mod.rs`) reads `rawInput.command`.
With one, the arbiter is asked about tool `execute` under `Answering::Policy`, and the
assessment is `rules_engine::classify` of the line. With none, the assessment is
`RiskAssessment::benign()` and the arbiter is asked about the agent's `kind` (default `other`)
under `Answering::Policy`. `TervinArbiter` renders that as `other {json}`, which classifies Low,
so step 5 of `RulesEngine::decide` allows it with nobody asked; a standing grant or an allow rule
could answer it too. Whatever an ACP agent receives is its approval. `scf-cli acp` (SCF's
decided bridge) posts it to SCF as the person's decision on a gate such as "merge to main".

Reproduced on this branch with no fix: `a_permission_request_with_no_command_is_held_for_a_person_and_never_allowed_by_rule`
(`crates/agent-runtime/tests/acp_session.rs`), a scripted agent sending `session/request_permission`
with `kind: "other"`, `rawInput: {"gate_type":"merge_to_main","approval_id":"ap-1"}` and
allow_once / reject_once options, answered by a real `RulesEngine` with an Exact allow rule for
the rendered action. Failed with `OUTCOME=selected OPTION=once`.

**Change.**
1. `Conn::decide` takes `answering: Answering` from its caller instead of hard-coding `Policy`.
2. `handle_permission`: Tervin Rules answer under `Answering::Policy` only a request the agent
   labels `execute` whose `rawInput.command` is a string that reads as a command line
   (`rules_engine::split_segments` gives no `unparsed` segment and at least one naming a
   program). Every other request is asked under `Answering::HumanOnce`: no command, a
   non-string one, a blank or half-parsed line (round 1, P1), and a command under any other
   label or none (round 2, P1: `{"command":"echo |"}` under `kind: other`). A request carrying
   a command is still asked about as `execute`, so deny rules match the line; one without is
   asked about under the agent's `kind`.
3. `handle_write` and `handle_terminal_create` pass `Answering::Policy`, unchanged. Those are
   actions Tervin itself performs after its own checks (containment, secret names), not an
   approval the agent takes as given.

Under `HumanOnce` (spec'd in `docs/superpowers/plans/2026-11-05-human-once.md`, already used by
Codex app-server and Muse): a deny rule still refuses; grants, allow rules and the Low pass are
skipped; the request is held `once_only` with `Once` the only scope; `resolve` refuses any other
scope; no grant is made. ACP's `wait: None` holds it until the person answers. The adapter then
selects only the agent's once-only allow or reject option, or `cancelled` (unchanged).

**Not changed, on purpose.**
- The timeline assessment for such a request stays `benign()` (Low, enforceable). It is a
  display of a rating, not an answer; the answer is now the person's.
- The SCF-specific parts of #327 (a ready-made `scf-cli acp` profile, drawing SCF's
  enforcement, Ledger wording "decided for SCF", SCF's "already decided") are not built: SCF's
  shim does not exist yet (SCF #203). The rule here is general, so it holds for that shim and
  every other ACP agent.
- An `execute` request with a readable line is still rated as a shell line under `Policy`; that
  is the existing ACP command gate and its tests (`an_ordinary_command_from_an_acp_agent_still_runs`,
  `an_allowed_permission_never_escalates_to_always`). A command under another label still
  reaches the arbiter as `execute` (`a_command_labelled_delete_is_still_gated_on_the_command_it_carries`),
  now held for a person.

**Tests.** The reproduction above, run for four inputs (no command under `other`; `" "` and
`"echo 'unterminated"` under `execute`; `"echo |"` under `other`), each with an Exact allow rule for the action as
`TervinArbiter` renders it, now passing: the agent receives `OPTION=no` (the hold is
let go unanswered in the test), the arbiter was asked under `HumanOnce`, and the engine holds one
`once_only` request. The other 44 `acp_session.rs` tests are unchanged and pass.

**Docs.** `docs/AGENTS.md`, "How long an agent waits for you": one sentence saying such a request
comes to the person, allow once or deny, and only a deny rule answers it without them.

