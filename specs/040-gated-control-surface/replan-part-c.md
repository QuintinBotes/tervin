# Part C re-planned: a rule scoped to the control socket, and the verbs it unblocks

**Date**: 2026-12-17, against `2e7d967e` (`feat-access-mode`: Part A built and reviewed).
**Opened by**: the coordinating session, as a new round for Part C (tasks.md T014 to T016,
T020, T021, with T029). **Owner's decisions in force**: T029, an agent may ask `launch-task`
"only under a rule the person wrote"; 051 Q7 and OWNER-BATCH ("Not built: splitting panes from
scripts"; "Splitting or moving panes stays refused (051 Q7)").

This replaces `review-gate.md` Part C for the build. What changed in the tree since round 2:

- Thirty acting and reading verbs, the acting ones rated as `Subject::Control { kind,
  effect }` from Tervin's own `ControlEffect` table (`classify.rs`), never from the caller.
- A request the rules hold is put to the person in the window (#555, `ctl/ask.rs`), once-only,
  rather than refused. The pending set is now meant to hold socket requests.
- `covers_everything_that_runs` holds an `Exact` allow byte for byte (`command == action`), and a
  `Prefix` allow to every byte (#504, #520). Round 2's whitespace finding is closed in the tree for
  allows; deny and ask rules still normalise, which can only hold more back.
- A person's allow rule exists in one place only: a project's `.tervin/policy.yaml`, in force only
  while the person has approved that file's exact bytes in Settings and only inside that project
  (`within`, `project_rules.rs`). The window adds deny rules only (`rule_refusal`).
- `close-pane`/`close-tab` that would end something are decided by `RulesEngine::rule_for`, which
  holds nothing.

## Round 2's open findings, each answered

1. **A rule written for a command can allow a socket request (C P1).** Still true in the tree for
   every control verb: an approved `Exact` allow `close-pane`, or a `Program` allow for a shell
   utility called `launch-task`, covers the socket request spelled the same. **Design: a pattern
   kind that names the control socket.** `Pattern::Control { request }`, written in
   `.tervin/policy.yaml` as `match: control` with `request: "<verb> <arguments>"`.
   - It never matches a command line: `Pattern::matches` answers `false` for it, so it neither
     allows nor denies anything an agent or a person runs.
   - For a `Subject::Control` request, `decide` takes an **allow only from a `Control` rule** whose
     `request` equals the action text byte for byte. Allow rules of the four command kinds are not
     read for a control request. Deny and always-ask rules of every kind still apply (they only
     hold more back), and a `Control` deny or ask applies byte for byte.
   - `rule_for`, the non-holding lookup the close verbs and `send-key`'s per-key check use, reads
     the same way: an allow only from a `Control` rule.
   - Everything else a project allow meets still applies: approved bytes, `within` its project,
     the vouch at decision time, never on a Critical rating.
   - This narrows every existing control verb: an allow written as `Exact: close-pane` no longer
     ends a running pane; `match: control, request: close-pane` does. Listed as a behaviour change.
2. **`Exact` normalises whitespace (C P1).** Closed in the tree for allows (above); a `Control`
   rule compares `request == action` with no normalisation at all, in allow, deny and ask alike.
   The action text is built by Tervin from validated fields (a task id of a closed alphabet), never
   from the caller's free text.
3. **A held request enters the shared pending set (C P2).** For `launch-task`: **a decision path
   that holds nothing.** `RulesEngine::preview_subject(action, kind, subject, ctx)` runs the same
   `decide` body with `before_held = None`, exactly as `preview` does for a command line, so no
   request is created in the pending set, no card can be drawn, and nothing waits. An `Allow`
   launches only when it names a matched rule (`Preview::rule`); `RequireApproval` is refused with
   a sentence saying which rule would allow it; `Deny` is refused with its reason. The close verbs'
   `rule_for` lookup already holds nothing. Verbs put to the person on purpose (#555) are not
   affected: their pending entry is the request the person answers.
4. **The window can start the shell somewhere else (C P2, `split-pane` only).** Not built (see
   split-pane below). For the record of the design: the fallback is `$HOME`, which the containment
   rule already admits, so the promise "inside the project or home" holds; a deny rule naming the
   effective directory could still be passed by the fallback, and the design is a `strict_cwd` on
   the window's spawn that refuses rather than falls back.
5. **`handed_to: "window"` is not established by an emit (C P2, `split-pane` only).** Not built.
   The window verbs' reply since #557 is "Handed <verb> for pane <id> to the window.", which claims
   the hand-off only; a split would say the same.
6. **Settled and kept**: checked audit writes before anything is done (`audit_pair` returns `None`
   and the act is not done, #587); the origin in every `requested` row (Part A).

## `launch-task` (T020, T021): the verb this round builds

Revised after the re-plan's one review (`reviews/round6-replan-c.md`); what changed is said at the
end, under "Review of the re-plan".

1. **Wire and CLI.** `{ "verb": "launch-task", "task_id", "tool" }`; `tervin ctl launch-task
   <task-id>`. No profile, model, branch or isolation flags: the launch is the one the Launch
   modal's preview composes for a draft naming only the task, by the same `preview_launch` (the
   first profile, `main` or `master`, and the tier `preview_launch` resolves, the project's saved
   default included). The modal refreshes Docker's observation when it opens and the socket does
   not, so a container launch on a host not yet observed is refused by the launch's own check
   rather than observed first. A task id outside `[A-Za-z0-9_-]{1,64}` is refused before anything
   is evaluated, with its rows (`refused_unread`).
2. **Rated.** `Subject::Control { kind: "launch-task", effect: ControlEffect::Starts }`, a new
   effect rated **High**: "starts an agent on a task; what the agent then does is gated as far as
   its runtime lets Tervin gate it". High means no classifier allow. A workspace grant can exist at
   the engine level once the context has project ground, so the condition is explicit: launched
   only on `Decision::Allow { matched_rule: Some(_) }`, which a grant (`matched_rule: None`) and the
   classifier never give, and never on a `Preview::rule` alone (an always-ask preview names one).
3. **Decided without holding.** Under `ActionContext::external(tool, root)` with `root`, the open
   project read once, and its ground, through `preview_subject`. Every outcome writes the
   `requested` row with the origin and the `decided` row (`audit_pair`); a launch whose rows were
   not written is not done.
4. **Bound to the project that allowed it (review P1).** The `root` the rules read is handed to
   the launcher. `work::prepare_launch(state, root, draft)` looks the task up in `root`, and
   `work::launch_prepared` refuses with `stale_preview` when the open project is no longer the
   prepared task's, for the person's submit and the socket's alike (the person's submit already
   met this in `Launches::take`).
5. **The same launch.** `task_launch` = `Launches::take` + `launch_prepared`; `launch_preview` =
   `prepare_launch` + `remember`. The socket calls `prepare_launch` then `launch_prepared` on a
   `PreparedLaunch` marked `launched_by_external(tool)`. `attempt_launch` writes that actor into the
   launch Run, with `Gate::EnforcedAllow` (a rule let it through) where the person's own press
   stays `Ungated`. No second launch path exists. Every refusal a launch from the window meets is
   met here.
6. **Three outcomes, not two (review P2).** The launcher answers `Launched::Started(thread)`,
   `Launched::NotStarted(code)` or `Launched::Unsure(code)`. `Unsure` is a launch whose agent may be
   running though the launch reported an error: `launch_persistence` and `container_unconfirmed`.
   The reply says which; a `NotStarted` writes a `denied` row, an `Unsure` writes none and the reply
   says the agent may be running and Tervin may not have recorded it.
7. **What a failure tells the caller (review P2).** The reply and the audit carry the error's
   code only (`stale_preview`, `launch_unmet`, …); its message, which can carry Git's output, is
   logged locally and never served (FR-008).
8. **Who owns the launch (review P2).** The production launcher spawns `launch_prepared` on the
   application's runtime (`tauri::async_runtime::spawn`) and the socket's blocking thread waits for
   the answer, so the agent's event pump and everything after it belong to the app and outlive the
   socket being switched off.
9. **Wiring.** `CtlDeps::launch_task: Arc<dyn Fn(&Path, &str, &str) -> Launched>`, root, task id
   and tool in, so `external_control.rs` serves a real socket with a recording launcher and no
   agent; `CtlDeps::for_state` launches nothing (no window, nothing to register a Thread with) and
   `CtlDeps::launching` gives it the production launcher where the window wiring is given.
10. **Tables.** `VERB_LAUNCH_TASK` and its `CTL` row in `cli.rs` (usage and man page from it); the
    054 asked list in `classify.rs`; `discovery.rs`'s limit; a parity row "Start a task's agent";
    `docs/EXTENSIBILITY.md`, `docs/AGENTS.md` (thirty-one verbs, and how to write the rule),
    `docs/AGENT-GUIDE.md`.

## `split-pane` (T014 to T016): designed, not built

The owner decided twice that splitting panes from scripts is not built (051 Q7; OWNER-BATCH,
"Not built: splitting panes from scripts", and "Splitting or moving panes stays refused"). The
parity table says the same to every agent. This round does not build against that decision; it
records the design so the verb is one commit away if the owner reverses it (owner question Q-C1).

Design, if built: `{ "verb": "split-pane", "pane_id", "direction": "right"|"down", "cwd"? }`; the
effective directory resolved by the host (the given one, else the pane's own) and held to
`open-tab`'s containment rule from the same function; rated `ControlEffect::Opens` (Low, as
`open-tab` is unrated today: it opens a shell and runs nothing typed); evaluated and audited by
`acting::acted` with `WindowAct::SplitPane { direction, cwd }` on `ctl://window`; the listener
splits the named leaf (not the focused one) of a main-window tab; a quick-terminal pane refused by
`not_in_a_tab`; the window spawns with `strict_cwd` (finding 4); the reply claims the hand-off
(finding 5). An allow rule is not needed (Low), so findings 1 to 3 bear on it only through deny
and ask rules, which item 1 covers.

## Tests, each watched failing first

- `rules-engine` (`policy.rs`): `a_command_allow_rule_does_not_allow_a_control_request`,
  `a_control_rule_allows_only_its_request_byte_for_byte`,
  `a_control_rule_never_matches_a_command_line`,
  `a_preview_of_a_subject_holds_nothing_in_the_pending_set`, `rule_for`'s test moved to `Control`
  allows; `classify.rs`: `ControlEffect::Starts` is High.
- `project_rules.rs`: `match: control` reads its `request` and takes no other key.
- `external_control.rs`: `a_denied_launch_task_starts_nothing_and_says_why`,
  `a_launch_task_without_a_rule_starts_nothing_and_holds_nothing`,
  `a_command_rule_spelled_like_the_request_does_not_launch`,
  `an_allowed_launch_task_launches_through_the_launcher_as_the_external_actor`,
  `a_launch_task_naming_a_malformed_id_is_refused_and_recorded`.
- `work.rs`: `the_run_names_the_external_actor_as_who_launched_it` (through `attempt_launch` with a
  fake start, no agent).
- `man_and_completions.rs` probe arm; the AGENTS.md count; `capability_surface`.

## Review of the re-plan (round 6) and answers

One read-only review (`reviews/round6-replan-c.md`, NO-GO: four P1, seven P2, three P3).

- **P1, a launch allowed in one project performed in another**: fixed in the design (item 4).
- **P1, an approved policy gains a deny that an older in-memory set does not have, while the vouch
  still finds the unchanged allow** (two Tervin instances). Pre-existing: every project allow, a
  command's included, is vouched this way today, and this change adds no route to it. Not fixed
  here; listed for the coordinator with its input.
- **P1, a local control allow acting on a remote pane**: pre-existing in `acting::acted` (an
  `exact` allow met it before this change). Fixed anyway, because it is one line and narrows: the
  pane verbs are put to the rules under `submit_context`, with the pane's host and ground, as a
  submit is.
- **P1, a `close-tab` allowed by one project's rule ending work in another project's pane of the
  same tab**: pre-existing (`exact` allows met it). Narrowed here: the close's rule check moves
  to `preview_subject`, which is placed and vouched; a tab whose panes stand in more than one
  project is not checked pane by pane. Listed for the coordinator.
- **P2, `rule_for` and `decide` disagree about scope**: the busy close now asks `preview_subject`
  (placed, vouched, holds nothing), so a deny or allow from another project no longer decides it
  and a busy close is never put to the person. `send-key`'s per-key lookup keeps `rule_for`
  (deny and ask only, which can only hold more back); `read-screen`'s insert-then-remove is
  pre-existing and not touched.
- **P2, a started agent recorded as denied**: item 6.
- **P2, the Run says ungated**: item 5.
- **P2, the migration misses documented key allows**: the behaviour change below now names
  `send-key enter` and `ctrl-d`, `docs/AGENTS.md` says how to write the new rule, and the
  integration test that used an `exact` allow for a close moves to `match: control` beside one
  showing the old rule no longer ends a busy pane.
- **P2, defaults and enforcement overstated**: items 1 and 2 reworded.
- **P2, the launcher's runtime**: item 8.
- **P2, a failure leaking Git's output**: item 7.
- **P3**: the count is thirty today, thirty-one after; Settings renders `match: control` as its
  request; the split wording is moot while split is refused.

## Owner questions

- **Q-C1** `split-pane`: 051 Q7 says no, and spec 040 US2 and this round's brief ask for it. Build
  it as designed above, or keep it refused? Default: refused, as decided.
- **Q-C2** A `match: control` rule allows one request byte for byte, so `launch-task` needs one
  rule per task. Should one rule be able to allow every task of its project (say `request:
  "launch-task *"`)? Default: one rule per task, which is what "a rule the person wrote" can be
  read as without widening.

## Behaviour change to accept or reverse

- An allow rule of a command kind (`exact`, `prefix`, `program`, `regex`) no longer allows a
  control-socket request; only `match: control` does. It touches a `close-pane`/`close-tab`
  allowed to end a running pane, and `send-key enter` or `ctrl-d` allowed without a question, by
  an `exact` rule: each now needs `match: control` with the same text.

## Review of the build (round 7) and what was done

The one review of the built diff is `reviews/round7-build-c.md` (NO-GO: five P1, five P2, two
P3). Each finding, whether this change introduced it, and what was done:

1. P1, introduced: the project root could be a link moved between the decision and the launch.
   Fixed: `launch_task` resolves the open project once, before the rules read it, and hands that
   resolved directory to the launcher; the launch's own check compares against it
   (`an_allowed_launch_task_launches_through_the_launcher_as_the_external_actor` asserts the
   resolved root).
2. P1, pre-existing: a second Tervin approving a revised policy (an added deny, the allow
   unchanged) is not seen by an instance holding the older set, whose vouch still passes. Every
   project allow, a command's included, has it. Not fixed; listed.
3. P1, pre-existing, narrowed here: a `close-tab` allowed by one project's rule can end a pane of
   another project in the same tab. Not fixed; listed.
4. P1, pre-existing: `send-key`'s per-key check runs before the pane's project rules are first
   read, and reads denies from any project. Not fixed; listed.
5. P1, pre-existing: an allowed key is written without checking the pane again after the audit
   write. Not fixed; listed.
6. P2, introduced in the reply: a runtime start error (`launch`) can follow a first turn that was
   sent. Fixed: `launch`, `launch_persistence` and `container_unconfirmed` answer `Unsure` and
   write no refusal. The nested `ContainerUnconfirmed` inside a dispatch error, which the launch's
   cleanup does not see, is pre-existing in the runtime and listed. No test: the production
   launcher needs a Tauri app.
7. P2, introduced: a launch fetching longer than the client's ten seconds. Fixed: the launcher
   waits at most `LAUNCH_WAIT` (eight seconds) and then answers `Unsure` (`still_launching`);
   the launch goes on in the app. No test, for 6's reason.
8. P2, pre-existing, narrowed: a busy close allowed by the preview and held by the second
   evaluation enters the pending set for a moment. Not fixed; listed.
9. P2, introduced: an open Board kept a launched task as unassigned. Fixed: the Board reads
   again on `thread://launched` (`read_the_board_again_when_an_agent_is_launched_from_outside_it`).
10. P2, introduced in the docs: fixed. A command allow still covers `send-text --submit`, which is
    a command line; the Docker look the dialog takes and the socket does not is said; a deny's
    reply is its reason.
11. P3: `rule_for`'s contract says it neither places nor vouches; `docs/AGENTS.md`'s verb list
    names `set-status` and `launch-task`.
