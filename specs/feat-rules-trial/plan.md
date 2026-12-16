# Plan: #101 US2 and US3 (spec 006), the rules tried and a project's own rules

Branch `feat-rules-trial`, from `v3-p4-models`. Protected surfaces touched: the rules engine's
policy, and the IPC command surface (two new commands, one new `tervin ctl` read verb).

## US2: try a command without running it

- `RulesEngine::preview(action, kind, ctx)`: `decide` with nothing held. `decide` gains a `hold`
  flag; `evaluate_with` and `evaluate_waiting` pass `true`, `preview` passes `false`, so the two
  cannot drift. A preview inserts no pending request, adds no grant, writes no audit row, and
  calls no `before_held`. It returns the decision and the name of the rule that decided it, an
  ask rule's included (an `ApprovalRequest` carries only its reason).
- `commands::preview_line(rules, aliases, line, ctx) -> RulePreview { decision: allow | ask |
  deny, reason, rule, check, risk, sentence, expansion }`: aliases expanded as the gate expands
  them, `RulesEngine::preview`, and `inspect_line` for the reading and the Guided sentence.
- IPC `rules_preview(command, cwd)`: `ActionContext::user`, cwd and ground exactly as
  `rules_evaluate` derives them (one helper for both, round 3 finding 4).
- `tervin ctl try-command [--pane <id>] <line>`: the same `preview_line`, with the context
  `send-text --submit` would evaluate under (one helper for both), so the answer is what a submit
  would meet. A read: in `CTL_READS`, ungated, writes nothing. Listed in `cli.rs`, capabilities
  (from `cli.rs`), AGENT-GUIDE, AGENTS.md's count, ARCHITECTURE, EXTENSIBILITY.
- Settings: a "Try a command" row under the rules; the answer is drawn only for the line and the
  request it was asked for (round 3 finding 5).

## US3: `.tervin/policy.yaml`

- `block-engine`: `Member::Policy` at `policy.yaml`, read whole like `.tervin/Dockerfile`
  (admitted inside `.tervin/`, bounded, no link followed, digest of the bytes), never listed by
  `discover`, parsing nothing.
- `tervin-app/src/project_rules.rs`: parse YAML `rules:` (name, match + text, effect, reason),
  at most 64, every rule valid or the file is refused whole. Ids `project:policy.yaml#<n>`.
- `PolicyRule` gains `source: project` and `within: Option<String>` (a canonical root). The engine
  reads a rule with `within` only for an action whose canonical `cwd` is inside it; when the `cwd`
  cannot be placed, a deny or ask rule still applies and an allow rule does not.
- Deny and ask rules from the file are in force without approval: they only add. An allow rule is
  in force only while `kv rules.project:<root>` holds the digest of the bytes now on disk. The
  person approves in Settings, which shows the file's text and sends its digest; the host reads the
  file again, refuses a different digest, asks for Touch ID where it is on, and records the approval
  with an audit row. A read that finds a different digest deletes the approval, audited.
- Read and put in force at the moments `reload_project_triggers` reads `.tervin/` (project change,
  consent answered) and when Settings reads the file. Each change of a root's set is audited
  (`project_rules_loaded`) before it is in force; a failed audit write leaves the set as it was.
- `rules_remove` and `rules_switch` refuse a project rule (already: source is not `user`, and
  `can_be_switched` is built-in only). `settings_set` refuses `rules.project:`.
- SECURITY.md says what the file can and cannot do.
