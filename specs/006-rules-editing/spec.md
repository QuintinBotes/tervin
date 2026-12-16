# Feature Specification: Tervin Rules edited from the window

**Feature Branch**: `006-rules-editing` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: Design parity finding 3 (`docs/research/2026-09-19-design-parity.md:367-375`); the
design's Settings Policy panel (`Tervin.dc.html:1462-1463`); the premises report of 2026-11-03,
which found the old spec's design citation stale and its "unwired" premise true.

## Context

- `rules_add` and `rules_remove` are registered (`crates/tervin-app/src/lib.rs:1120-1121`) with
  one-line bodies (`crates/tervin-app/src/commands.rs:3201-3208`): no validation, no audit row,
  no persistence. Nothing in `ui/src` invokes either; `ui/src/lib/ipc.registered.test.ts:135-154`
  lists both as `UNWIRED` at `:151-152`.
- The engine is `RulesEngine { rules: RwLock<Vec<PolicyRule>>, grants, pending }`
  (`crates/rules-engine/src/policy.rs:440-444`). `AppState::new` builds it empty and pushes
  `default_rules()` (`crates/tervin-app/src/state.rs:1130-1133`; `policy.rs:745`): six
  `require_approval` rules (Privilege escalation, Force push, Hard reset, Git clean, Package
  publishing, SSH key changes). No `kv` key holds rules (the triggers' is `triggers.global`,
  `state.rs:1901`), so a rule added through `rules_add` lives until the process exits. The
  window draws `rulesList()` read-only (`ui/src/surfaces/settings/rules.tsx:93-94,162-176`).
- `PolicyRule { id, name, pattern, effect, reason, enabled }` (`policy.rs:148-156`). `Pattern`
  is tagged `match`: `exact | prefix | program | regex` (`:72-83`); an invalid regex matches
  nothing (`:94-98`). `Effect` is `allow | require_approval | deny` (`:56-65`). Evaluation
  order: deny rules, require_approval rules, grants, allow rules, classifier (`:488-548`); an
  allow rule has to cover every segment (`covers_everything_that_runs`, `:127-144`) and, when it
  does, decides the line before the classifier sees it (`:519-531`). `api.ts:516-523` types
  `pattern` as `Record<string, unknown>`.
- `rules_evaluate` (`commands.rs:2464-2494`) is not a dry run: `evaluate` inserts a pending
  `ApprovalRequest` for any line that must ask (`policy.rs:596-601`), and `evaluate_action`
  writes `requested` and `decided` audit rows for a step or a trigger (`commands.rs:2552-2585`).
  The pieces of a dry run exist: alias expansion (`commands.rs:2516-2521`), `classify::inspect`
  (`crates/rules-engine/src/classify.rs:476`) and `explain(&LineParse) -> Option<String>`
  (`crates/rules-engine/src/explain.rs:1-20,156`), whose `None` is Guided mode's honest answer.
- The audit is `Store::append_audit(thread_id, actor, action, phase, decision, authority,
  scope, risk_json, detail)` (`crates/block-engine/src/store.rs:1833-1845`, table at `:413`);
  phases in use are `requested` and `decided` (`commands.rs:2552-2585`, `:2916-2946`;
  `state.rs:2572-2651`). A matched rule's name travels only inside its `reason` (`policy.rs:163`
  defaults it to `Matched rule “name”.`); `Decision::matched_rule` is read nowhere in
  `tervin-app` or `block-engine`.
- An agent's denied request: the arbiter writes `decided/denied`, records a Ledger row with
  `Gate::EnforcedDeny` and returns `ArbiterDecision::Deny { reason }` (`state.rs:2598-2615`);
  the Claude hook answers `permissionDecision: deny` with `permissionDecisionReason`
  (`crates/agent-runtime/src/claude/hooks.rs:119-126`).
- `ApprovalOutcome::AddRule { rule, run_now }` exists (`policy.rs:425-428`, `:641-656`), is
  Touch-ID-gated (`crates/tervin-app/src/macos.rs:2410-2415`), and has no control in
  `ui/src/components/ApprovalSheet.tsx`.
- The design names `.tervin/policy.yaml`. No such file exists in the tree (`grep policy.yaml
  crates ui/src` is empty; `Tervin.dc.html:566,573` are the design's own fixtures). What exists
  is the machinery that makes the design's sentence true of a file: `workspace_dir::Member`
  holds Workflow, Notebook, SavedCommands, Layout and Triggers (`triggers.toml`)
  (`crates/block-engine/src/workspace_dir.rs:128-147`); single-file members fold into the
  listing's digest (`:535-545`); consent is recorded against that digest and refused with
  `workspace_changed` when the directory moved (`commands.rs:8030-8050`; `api.ts:3018`);
  `TriggerSource::Project` marks a trigger from the file, `triggers_save` refuses to store one
  (`crates/block-engine/src/trigger.rs:113-128`) and the window draws them read-only
  (`ui/src/components/Triggers.tsx:790-800`); `no_route_here_writes_or_runs_anything`
  (`workspace_dir.rs:1785`) fails the build on a write or process route in the parsers. Spec
  002 adds `.tervin/routing.toml` as `Member::Routing` on the same consent, drawn in the
  directory listing, and puts the user's own routing-rules row (`agents.toml`) in this panel
  (`specs/002-agent-routing/spec.md:34,58,110`). `block-engine` already parses YAML for
  `.tervin/workflows/*.yaml` with `serde_norway` (`crates/block-engine/Cargo.toml:24-32`).
- CLAUDE.md and Constitution IV: the engine's policy, approvals or audit, and the IPC command
  surface, need a written plan and an adversarial review before code.

## Design authority

- `Tervin.dc.html:1462-1463`: panel `Policy`, `titleColor: var(--ink2)`, action `Open in
  editor` (`actColor: var(--cy)`, `actBorder: rgba(34,211,238,.4)`), one row in `var(--mono)`,
  `main: ".tervin/policy.yaml"`, `sub: "Read only. Consent is recorded against a digest of the
  bytes you were shown."`; the toast reads "Opened .tervin/policy.yaml, editing is outside
  Tervin". `:1472` fills the defaults (`border: var(--bd)`, no count, no empty text); `:1273`
  is the Settings blurb that names policy.
- Geometry: section `max-width 1120px`, 1px border, radius 12, padding `14px 16px` (`:281`);
  header mono 10.5px uppercase `.06em`, action `height 28px`, padding `0 11px`, radius 6,
  11.5px/500 (`:282`); row `gap 12px`, 1px border, radius 10, padding `10px 12px` (`:286`);
  main 13px in the row's `font` (`:290`), sub 11.5px `var(--ink2)` (`:291`); meta mono 11.5px
  tabular (`:296`); `emptyText` 13px `var(--mut)` (`:283`).
- The slot when empty: no policy file in the project, so `main` keeps the path
  (`.tervin/policy.yaml`, the design's), `sub` reads "Not in this project. Tervin never writes it;
  a file committed here is listed after you consent to the directory.", and `Open in editor` is
  disabled with that reason beside it, the Ledger Export form
  (`ui/src/surfaces/ledger/useLedger.ts:250-254`). While consent is `stale` or `unasked`
  (`api.ts:2973-2976`), `sub` says which and routes to the `.tervin/` listing as the Triggers do.
- Design gap (controller ruling 4): the design draws no editor for the user's own rules and no
  "try a command" field. Both sit below the design's row in the same panel, composed from
  `ui/src/design/glow` (the row form `:286-298`, `Chip`, `Button`, `Input`); the owner is asked
  to draw them. The clipboard choice, audit log and Triggers group stay
  (`ui/src/surfaces/settings/SettingsSurface.tsx:68,167-173`). The page's stacked shape is
  spec 016's; this spec owns the Policy panel's rows.

## User Scenarios & Testing

### User Story 1 - Add a rule that denies, and keep it (Priority: P1)

The user adds a rule (name, pattern kind and text, effect, reason) and removes one. It is in
force when the row appears, audited before it takes effect, and still there after a restart.

**Independent Test**: `crates/tervin-app/tests/rules_edited_from_the_window.rs`, a real
`AppState` under a redirected `HOME` (`approval_decision_path.rs:13-19` is the model): call
`rules_add`'s body with `deny`, `prefix "rm -rf"`; `evaluate_action` as `Asker::Step` for
`rm -rf ui-dist` returns `Decision::Deny` with the rule's reason; `audit` holds `rule_added`
before `requested` and `decided/denied`; a second `AppState` on the same `HOME` lists the rule
once and the six defaults once. Then `tervin ctl send-text` against a real PTY, modelled on
`tests/external_control.rs` (its gate is `deps.rules.evaluate` before any byte reaches the
pane, `crates/tervin-app/src/ctl.rs:916-935`): the scrollback never contains `rm -rf ui-dist`.

**Acceptance Scenarios**:

1. **Given** a deny rule `prefix "rm -rf"`, **When** a Claude Code Thread asks to run
   `rm -rf ui-dist`, **Then** the command never executes, the hook answers `deny` with the
   rule's reason as `permissionDecisionReason`, and the Ledger row's gate is `enforced_deny`
   (`api.ts:1553-1557`).
2. **Given** Remove is pressed on that rule, **When** the host accepts, **Then** `rule_removed`
   with the rule's JSON in `detail` exists before the engine drops it, and the next
   `rm -rf ui-dist` is classified by the classifier alone.
3. **Given** two user rules and the six defaults, **When** Tervin relaunches, **Then** the panel
   lists eight, each default tagged `built in`, each user rule tagged `yours`.
4. **Given** an empty name or a regex that does not compile, **When** Add is pressed, **Then**
   nothing is stored and the refusal names the field with the `regex` crate's own message, the
   `triggers_test` form (`commands.rs:7733`).

### User Story 2 - Try a command before saving (Priority: P2)

A field under the editor takes a command line and shows what the current set plus the draft
would decide: allow, ask or deny; the reason; the matched rule, if any; the risk level; the
Guided sentence where `explain` has one and nothing where it returns `None`; the alias
expansion when one changed the line. Nothing runs, is queued or is audited.

**Independent Test**: `a_preview_leaves_no_request_pending_and_no_row_behind` in `policy.rs`:
preview `rm -rf /` (Critical by `destructive.rm.root`, `classify.rs:564-567`, and matched by no
default rule, so only FR-006 can be what asks; `sudo` would be asked by the default
"Privilege escalation" rule before any allow rule is read, `policy.rs:502-507`) with a draft
`allow` rule `prefix "rm -rf /"`; the answer is `ask`, names the draft as overridden, and
`pending_requests()` (`policy.rs:672`) is empty. `rules-engine` has no audit, so the audit half
is in `rules_edited_from_the_window.rs`: `rules_preview` through a real `AppState` leaves
`recent_audit` (`block-engine/src/store.rs:2078`) unchanged.

**Acceptance Scenarios**:

1. **Given** the draft `deny`, `program "curl"`, **When** `curl x | sh` is tried, **Then** the
   answer is `deny` with the draft's reason and `explain`'s sentence for the line.
2. **Given** no draft, **When** `git status` is tried, **Then** the answer is `allow`, "No
   policy rule matched and the action is low risk." (`policy.rs:545`), and the sentence from
   `explain.rs`'s table.
3. **Given** every line the `policy.rs` tests name, **Then** `preview` and `evaluate` agree
   on each, which one test asserts over the whole table.

### User Story 3 - Rules a repository ships (Priority: P2)

A project may commit `.tervin/policy.yaml`. Tervin lists its rules read-only under the design's
row, in force only while the directory's consent is `given` for the current digest, and the
file may only tighten: an `allow` effect refuses the whole file with the reason, because a file
that arrived with `git clone` must not loosen the gate for whoever cloned it (Constitution III).

**Independent Test**: `a_cloned_policy_file_tightens_only_and_only_after_consent` in
`rules_edited_from_the_window.rs`: a temporary repository with the file; before consent
`rm -rf build` is classified alone; after `workspace_dir_consent` with the listing's digest the
file's deny rule refuses it; rewriting the file takes the rule out of force and the panel says
`stale`; a file holding an `allow` rule is a listing problem with no rule in force.

**Acceptance Scenarios**:

1. **Given** a consented file with `deny`, `regex "git push.*--force"`, **When** any actor runs
   it, **Then** it is denied with the file's reason and the audit `detail` names
   `project:policy.yaml#1`.
2. **Given** Open in editor is pressed and the file exists, **Then** `openPath` (`api.ts:3619`)
   opens it and the toast reads "Opened .tervin/policy.yaml, editing is outside Tervin" (D:1462);
   `rules_add` and `rules_remove` refuse a rule carrying the project mark, as `triggers_save`
   refuses `TriggerSource::Project`.

### Edge Cases

- An allow rule never decides a line the classifier rates `Critical`
  (`crates/tervin-core/src/risk.rs:16,41-43`; `classify.rs:545,567`): the prompt stands and
  names the rule it did not honour. `allow_rules_suppress_prompts_for_known_safe_actions`
  (`policy.rs:981`) still passes, `rm -rf build` not being `Critical`. `High` is Decision 2.
- A built-in rule can be disabled (`set_rule_enabled`, `policy.rs:476`), not removed; the
  classifier it duplicates stays (`default_rules_cover_the_always_confirm_list`, `policy.rs:1312`).
- A stored set that does not parse is reported in `read_triggers`'s words (`state.rs:1937-1952`);
  the defaults stay in force; the next save replaces the value. Two rules with one id are
  refused before anything is written (`duplicate_trigger`, `commands.rs:7634-7640`).
- A project file past 64 rules is refused whole, the `MAX_FILE_TRIGGERS` form
  (`workspace_dir.rs:802-809`); 64 because one screen of rows is what a person can be shown.

## Requirements

- **FR-001**: A plan and an adversarial Codex review before code: the engine's policy and
  audit and the IPC command surface are touched (CLAUDE.md; Constitution IV).
- **FR-002**: Persistence follows the triggers exactly: the user's rules as JSON
  `Vec<PolicyRule>` under `kv` key `rules.user` in `workspace_db()`
  (`state.rs:1901,1937-1962`; `crates/tervin-core/src/paths.rs:31`), read after
  `default_rules()` at `state.rs:1131`. Defaults are never stored, so a later build's new
  default arrives on upgrade.
- **FR-003**: `PolicyRule` gains `source: RuleSource { user | built_in | project }`,
  `#[serde(default)]` to `user`. `rules_add` takes `RuleDraft { name, pattern, effect, reason }`,
  assigns the id (`PolicyRule::new`), validates (non-empty name, compiling regex, no project
  mark) and returns the stored rule. `rules_remove` returns `Result<bool>` and refuses a
  `built_in` with `built_in_rule`. `rules_set_enabled` is added for the defaults.
- **FR-004**: Every change writes `append_audit(None, "user", <pattern text>, phase,
  Some(<effect>), Some("tervin" | "touch_id"), None, None, Some(<rule JSON>))`, phase
  `rule_added | rule_removed | rule_disabled | rule_enabled`, before the engine or the store
  changes; a failed audit write refuses the change with the store's error. No new column.
- **FR-005**: `rules_preview(command, cwd, draft: Option<RuleDraft>)` returns
  `RulePreview { decision: allow | ask | deny, reason, matched_rule: Option<String>, risk:
  RiskAssessment, sentence: Option<String>, expansion }`. The engine gains
  `RulesEngine::preview(action, kind, ctx, extra: Option<&PolicyRule>)`, `evaluate` without the
  pending insert; `evaluate` is written over it so the two cannot drift.
- **FR-006**: In `evaluate` and `preview`, an allow rule covering a line rated `Critical` does
  not decide it; the request's reason names the rule as overridden. A project's allow is not named
  there: naming it would mean asking its vouch, which reads the database (#654).
- **FR-007**: `Member::Policy` at `.tervin/policy.yaml`, parsed with `serde_norway` under the
  bounds `workflow.rs` already has: a top-level `rules:` list of maps with `name`, `match`
  (`exact | prefix | program | regex`), the pattern text, `effect` (`deny | require_approval`
  only) and `reason`; parsed in `workspace_dir.rs` under `no_route_here_writes_or_runs_anything`;
  folded into the digest beside `triggers.toml` (`:539`); ids `project:policy.yaml#<n>`; put in
  force and taken out at the moments `reload_project_triggers` names (`state.rs:1764-1770`);
  `docs/ARCHITECTURE.md:1152` and CLAUDE.md's `.tervin/` sentence name it in the same commit.
- **FR-008**: The Policy panel draws the design's row first with the real path and state, then
  the editor rows, then the existing groups, all from `ui/src/design/glow`; one dom test per
  state in `ui/src/surfaces/settings/settings.rules.dom.test.tsx`: empty, listed, refused,
  project rules unconsented, stale, in force.
- **FR-009**: `ipc.registered.test.ts` drops `rules_add` and `rules_remove` from `UNWIRED`.
- **FR-010**: `ApprovalOutcome::AddRule` reached through `rules_resolve` writes the same
  `rule_added` row before the engine adds the rule (`policy.rs:641-656` adds it today with no
  row), so a rule kept from a sheet is audited like one typed in the panel.

### Key Entities

- **PolicyRule**: as today plus `source`, the one rule type for all three sources.
  **RuleDraft**: what the window sends; never an id or a source. **RulePreview**: a decision
  nobody acted on. **Member::Policy**: parsed, consented, never written by Tervin.

## Success Criteria

- **SC-001**: A rule added through the window's IPC refuses a command sent to a real pane by
  `tervin ctl send-text`; the scrollback never holds it; `audit` holds `rule_added`,
  `requested`, `decided/denied` in that order.
- **SC-002**: `ipc.registered.test.ts` passes with the two exemptions gone.
- **SC-003**: A second `AppState` on the same `HOME` lists user rules and defaults once each.
- **SC-004**: `rules_preview` of a `Critical` line with a draft allow rule answers `ask` and
  names the rule; `pending_requests()` is empty and the audit row count is unchanged.
- **SC-005**: A cloned `policy.yaml` with an `allow` rule puts no rule in force and is listed
  as a problem; with deny rules only, its rules are in force exactly while consent is `given`.
- **SC-006**: The four suites CLAUDE.md names pass; `chrome.test.ts` and `components.test.ts`
  find no gradient, glow or off-rung height on the new rows.

## Assumptions

- `PolicyRule` stays the format; the project file is the design's `.tervin/policy.yaml`
  (D:1463), read by the YAML parser `block-engine` already ships for workflows, so no
  dependency is added.
- Spec 016 owns the Settings page's stacked shape; spec 027 owns where a Codex Thread's gate
  request arrives; the rules written here reach every arbiter caller without change.
- The audit's `detail` carrying a rule's JSON is enough to name the rule; a `rule_id` column
  would be a schema change and is not proposed.

## Changes outside this repository
None.

## Decisions for the owner

1. The project file is written as the design's `.tervin/policy.yaml` (D:1463), per the owner's
   "to the T"; the earlier draft chose `.tervin/policy.toml` to match `triggers.toml` and spec
   002's `routing.toml`. Say so if one TOML dialect for every `.tervin/` rule file matters more
   than the design's file name.
2. Whether a user allow rule may suppress the prompt on a `High` line (today it may,
   `policy.rs:519-531`; this spec stops it only at `Critical`).
3. Whether a built-in rule may be removed, or only disabled as written here.
4. The editor rows and the try-a-command field are a design gap: please draw them in Claude
   Design under the Policy panel, below the designed row.
5. Whether the sheet should offer "Deny this from now on" through the existing `AddRule`
   outcome (`policy.rs:425-428`), which `ApprovalSheet.tsx` lacks; out of scope unless chosen.
