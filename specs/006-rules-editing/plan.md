# Implementation Plan: Tervin Rules edited from the window

**Branch**: `006-rules-editing` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/006-rules-editing/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`).

## Summary

A person can read Tervin Rules in Settings and cannot change them: `rules_add` and `rules_remove` are
registered with one-line bodies that validate nothing, audit nothing and persist nothing, and no
window code calls them. This plan makes the user's rules real (validated, audited before they take
effect, kept across a restart), adds a dry run that answers what the current rules plus a draft would
decide without queueing or auditing anything, stops an allow rule from deciding a `Critical` line,
and reads a repository's `.tervin/policy.yaml` that can only tighten and only after consent.

Almost every task here is protected: the rules engine's policy (`PolicyRule.source`, `preview`, the
`Critical` override), its audit (four new phases), and the IPC surface (`rules_add` and
`rules_remove` reshaped, `rules_set_enabled` and `rules_preview` added). So the plan is ordered
around one review: T002 writes `review-gate.md`, the adversarial review runs on it, and no host task
after it starts until its findings are resolved in that file. Parsing the YAML file is the only host
work outside the review, and it changes nothing in force.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Settings.

**Primary Dependencies**: none new. `serde_norway` is already in `crates/block-engine/Cargo.toml`.

**Storage**: the user's rules as JSON under `kv` key `rules.user` in the workspace database, the
shape `triggers.global` already uses. No SQLite schema change: `kv` exists and `append_audit` takes
the new phases as text. Defaults are never stored.

**Testing**: `cargo test --workspace --no-fail-fast`: unit tests in `crates/rules-engine/src/policy.rs`;
a new `crates/tervin-app/tests/rules_edited_from_the_window.rs` on a real `AppState` under a
redirected `HOME` (the `approval_decision_path.rs` model), and `tervin ctl send-text --submit`
against a real PTY (the `external_control.rs` model). `pnpm exec vitest run --maxWorkers=4` for
Settings.

**Constraints**: an allow rule never decides a `Critical` line; a cloned file may only deny or ask;
every change is audited before the engine or the store moves, and a failed audit write refuses the
change; a preview leaves no pending request and no audit row; `HumanOnce` answering (spec 027) is
unchanged.

**Scale/Scope**: edits to `policy.rs`, `commands.rs`, `state.rs`, `workspace_dir.rs`, `lib.rs`,
`ipc.registered.test.ts`, the Settings Approvals section, two documents; one new integration test file.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | A rule is drawn "in force" only when the engine holds it; a project file's rules say `stale` or `unasked` when they are not in force; a preview says "nothing ran". |
| II Real-thing testing | Pass | A real `AppState` on disk, a restart on the same `HOME`, a real PTY behind `tervin ctl send-text --submit`, a real temporary repository for the project file. |
| III Consent | Pass | A cloned `.tervin/policy.yaml` is data until the directory's digest is consented to, and an `allow` in it refuses the whole file. |
| IV Gate integrity | Pass with required review | Policy, audit and IPC all change. T002 writes `review-gate.md` and runs the review before every `[REVIEW]` task. A rule removed or disabled is audited before it stops applying, so the audit never shows a gate that was not in force. |
| VII One list | Pass | One `PolicyRule` type for three sources; `evaluate` is written over `preview` so the two cannot drift. |
| VIII Smallest change | Pass | Persistence copies the triggers' `kv` pattern; the project file copies `TriggerSource::Project`; no new crate, table or column. |

## Spec claims checked against the tree

Verified by symbol at `baa2418`: `rules_add` and `rules_remove` bodies and registration
(`crates/tervin-app/src/commands.rs`, `lib.rs`); both in `UNWIRED` in `ui/src/lib/ipc.registered.test.ts`
with no `invoke()` caller; `RulesEngine { rules, grants, pending }`, `PolicyRule` (no `source`),
`Pattern` tagged `match`, `Effect`, `default_rules()` (six `require_approval` rules),
`set_rule_enabled`, `pending_requests`, `ApprovalOutcome::AddRule` added in `resolve` with no audit row
(`crates/rules-engine/src/policy.rs`); `AppState::new` pushing the defaults and no `rules.user` key;
`TRIGGERS_KEY`, `read_triggers`, `reload_project_triggers`, `Consent`, `read_consent`
(`crates/tervin-app/src/state.rs`); `rules_evaluate` inserting a pending request and writing
`requested` and `decided` rows; `append_audit` and `recent_audit` (`crates/block-engine/src/store.rs`);
`explain` returning `Option<String>`; `classify::inspect`; `destructive.rm.root` is Critical;
`changes_what_runs` gates `AddRule` behind Touch ID (`crates/tervin-app/src/macos.rs`); `MAX_FILE_TRIGGERS`;
`no_route_here_writes_or_runs_anything`; no `policy.yaml` in code; `serde_norway` present.

### Already built

None of US1, US2 or US3. What exists is machinery each story reuses: the triggers' `kv` persistence,
the `.tervin/` digest and consent, `TriggerSource::Project` and its refusal in `triggers_save`,
`inspect`, `explain` and alias expansion for the preview.

### Where the spec is wrong or stale

1. **`evaluate` is now `evaluate_with(.., Answering::Policy)`** (spec 027's `HumanOnce` work,
   `16aaa2a`). Under `Answering::HumanOnce` the grant and allow-rule steps are skipped and the request
   is marked `once_only`. FR-005's `preview` must be built on `evaluate_with` and take the same
   `Answering`, not on `evaluate`.
2. **`AddRule` is refused on a `once_only` request** (`once_only_refusal`: "A rule cannot answer this
   request… add rules in Settings."). FR-010's audit row applies only to the requests that may still
   add a rule; the refusal stays.
3. **`covers_everything_that_runs` also requires `expand_line(..).fully_read()`** since spec 037's
   stricter classifier (`f9dfd89`, `e9fb098`). An allow rule now covers less than the spec assumes;
   FR-006 still applies on top.
4. **`tervin ctl send-text` consults Rules only with submit.** Without it the text fills the pane and
   nothing runs, so nothing is evaluated. SC-001's test must send with submit.
5. **The Triggers group is not in the Policy panel.** Settings' `policy` section holds the disclosure
   field and the rules group; Triggers is its own section. Under spec 048 both move again (below).
6. **`.tervin/` members include `Dockerfile`** (spec 008), and spec 002's `Routing` is not built.
7. **`Decision::matched_rule` is read nowhere** in `tervin-app` or `block-engine`, as the spec says;
   `ApprovalSheet.tsx` reads the classifier finding's `risk.matched_rule`, a different field. The
   preview reports `Decision::matched_rule` and is its first reader.
8. **Line numbers throughout have drifted**; every task below names symbols.

## Where the interface lands after spec 048

048 rebuilds Settings as one page of seven sections. Rules move to the **Approvals** section
(048 T087, read-only "Your rules"), and 048 T088 is the blocked task that waits for this spec: the
design pack's `Settings.png` draws "Add rule", a per-rule Select and five category switches. So this
spec's UI is not a design gap any more for the first two:

| Control | 048 source | Phase |
|---|---|---|
| "Add rule" and the per-rule Select (effect) | `Settings.png`, 048 T088 | 6 |
| Remove, and enable or disable on a built-in rule | composed beside the per-rule Select | 6 |
| "Try a command" field | not drawn by the pack; composed below the table | 6 |
| `.tervin/policy.yaml` row, consent state, Open in editor | composed above the table | 6 |
| The five category switches | `Settings.png`; no category exists in `PolicyRule` | owner, T030 |
| `policy.yaml` in the `.tervin/` listing | `WorkspaceDirectory.tsx`, 048 T096 | 7 |

## Open questions

- **Q1 (spec Decision 1)** `.tervin/policy.yaml` as the design names it, or `policy.toml` to match
  `triggers.toml` and `routing.toml`. Default: YAML. T026.
- **Q2 (spec Decision 2)** May a user allow rule suppress the prompt on a `High` line? Default: yes, as
  today; only `Critical` is held back. T027.
- **Q3 (spec Decision 3)** May a built-in rule be removed? Default: disabled only. T028.
- **Q4 (spec Decision 5)** "Deny this from now on" on the approval card through `AddRule`. Default: not
  in this spec; 048's card offers "Edit rule", which scrolls to the row. T029.
- **Q5 (new)** What the pack's five category switches mean. `PolicyRule` has no category, and the
  defaults are six named rules. Default: not drawn until the owner says what each switch turns on;
  a switch that maps to nothing is a silent control. T030.

## Project Structure

### Documentation (this feature)

```text
specs/006-rules-editing/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/rules-engine/src/policy.rs          # RuleSource; preview over evaluate_with; Critical override
crates/block-engine/src/workspace_dir.rs   # Member::Policy, YAML parse, bounds
crates/tervin-app/src/state.rs             # rules.user kv; project rules in force with consent
crates/tervin-app/src/commands.rs          # rules_add(RuleDraft), rules_remove, rules_set_enabled, rules_preview; audit
crates/tervin-app/src/lib.rs               # generate_handler!
crates/tervin-app/tests/rules_edited_from_the_window.rs   # NEW
ui/src/lib/api.ts, ui/src/lib/ipc.registered.test.ts
ui/src/surfaces/settings/                  # Approvals section (048), settings.rules.dom.test.tsx NEW
docs/ARCHITECTURE.md, CLAUDE.md, docs/AGENTS.md
```

## Complexity Tracking

No violations to justify.

## The 2026-11-19 build: what is narrowed, and exactly what changes on each protected surface

Re-read against `1caadf1a` (`v3-p4-models`, spec 054 merged). 048 phase 6 has landed: Settings'
Approvals section draws `YourRules` (`ui/src/surfaces/settings/SettingsSurface.tsx`) read-only from
`rules_list`, so the `[UI: after 048 phase 6]` tasks are unblocked.

### Narrowed before review: the window only tightens

Every change the window can make in this build leaves the set in force at least as strict as the
shipped one, and every change that removes strictness removes only what the person added:

- **Add**: `deny` and `require_approval` only. An `allow` draft is refused with a sentence, so no
  route in the product adds an allow rule. FR-006 (the `Critical` override on an allow rule) is
  then a guard on a path nothing reaches, and is deferred with the route that would need it
  (T027 likewise).
- **Remove**: only a rule whose `source` is `user`. A built-in rule is refused.
- **Disable**: not built. `rules_set_enabled` would take a built-in rule out of force, which is the
  one change here that goes below the shipped set; deferred until the owner answers T028.
- **`ApprovalOutcome::AddRule` is deleted** (FR-010). It is the one route that adds a rule without
  validation, audit or persistence, nothing in `ui/src` sends it, and it could add an `allow` rule.
  Answering FR-010 by auditing it would keep a second add path beside Settings'; deleting it leaves
  one. A sheet control for "Deny this from now on" (T029) would compose the Settings add path.

### Surface: the rules engine's policy, approvals and audit (`user-rules`)

`crates/rules-engine/src/policy.rs`:

1. `PolicyRule.source: RuleSource { user, built_in }`, `#[serde(default)]` to `user`.
   `PolicyRule::new` gives `user`; `default_rules()` gives `built_in`. Matching ignores it.
2. `RulesEngine::edit_rules(f)`: takes the rules write lock, hands `f` a copy of the set, and swaps
   the copy in only when `f` returns `Ok`. `f` is where the host writes the audit row and the stored
   set; an evaluation that reads the set after the swap sees the change, and none sees it before
   the durable write returned.
3. `RulesEngine::preview(action, kind, ctx, answering, extra: Option<&PolicyRule>) -> Decision`:
   the body `evaluate_with` and `evaluate_subject` run today (`decide`), split so that one private
   function decides and `decide` adds only the `pending` insert. `extra` is read in steps 1, 2 and
   4 beside the engine's rules. A preview's `RequireApproval` carries a request that is not held:
   no `pending` entry, no grant, no audit row (the engine writes none anywhere).
4. `ApprovalOutcome::AddRule` deleted, with its `resolve` arm and its `once_only_refusal` arm;
   `macos.rs` `changes_what_runs` loses the arm. A window that sends `add_rule` gets a
   deserialisation refusal and nothing is decided.

`crates/block-engine/src/store.rs`: `Store::append_audit_and_set(...)`, the `append_audit` row and
one `kv` row in one transaction, so the record of a change and the stored set land together or not
at all. No schema change: both tables exist.

`crates/tervin-app/src/state.rs`: `USER_RULES_KEY = "rules.user"`. `read_user_rules(store)` reads a
JSON `Vec<PolicyRule>`, forces each `source` to `user`, and puts in force only the rules that pass
the same validation `rules_add` applies (so a stored `allow`, an empty pattern or a regex that does
not compile is not in force); anything it could not read or did not put in force is one sentence,
kept on `AppState` and returned by `rules_list`, in `read_triggers`'s words: the defaults stay in
force and the next change replaces the stored set. Read in `with_terminals` after `default_rules()`.

Audit rows (FR-004): `append_audit(None, "user", <pattern text>, "rule_added" | "rule_removed",
Some("deny" | "require_approval"), Some("tervin"), None, None, Some(<rule JSON>))`, written with the
stored set in one transaction inside `edit_rules`, before the swap. A failed write refuses the change
with the store's error and the engine is unchanged. The only readers of `audit.phase` are the
Settings audit list (draws it as text) and `gate_of_decision` (reads `decided` only), so two new
phases change no reading.

### Surface: the IPC command surface (`user-rules`, same review)

`crates/tervin-app/src/commands.rs`, registered in `lib.rs`:

- `rules_add(draft: RuleDraft) -> Result<PolicyRule>`, reshaped. `RuleDraft { name, pattern, effect,
  reason: Option<String> }` with `deny_unknown_fields`, so a window that sends `id` or `source` is
  refused rather than ignored. Refused: a blank name, a blank pattern text (an empty prefix matches
  every line), a regex that does not compile (the `regex` crate's message), and `effect: allow`.
- `rules_remove(id) -> Result<bool>`, reshaped: `false` for an id the engine does not hold (nothing
  written), `built_in_rule` refusal for a built-in rule, otherwise audited and removed.
- `rules_list() -> RulesListing { rules, problem: Option<String> }`, reshaped to carry the stored
  set's problem.
- `rules_preview(command, cwd, draft: Option<RuleDraft>) -> Result<RulePreview>`, new. The alias
  expansion `rules_evaluate` uses, `ActionContext::user` stood in the window's ground as
  `rules_evaluate` stands it, `RulesEngine::preview` under `Answering::Policy`, and `inspect_line`
  for the risk, the Guided sentence and the expansion (all marked observed, as the strip's are).
  A draft is validated by the same function `rules_add` uses. Writes no audit row, records no
  origin, holds no request.
- `rules_set_enabled`: not added (T028).

Each reshaped or new command lands in the commit with its first `invoke()` caller in `ui/src`.

### Surface: a repository's `.tervin/policy.yaml` (`project-policy`)

Written in its own section below once US1 and US2 are reviewed, and reviewed separately, so that a
review of the cloned-file path that does not converge takes US3 out without touching US1 or US2.
