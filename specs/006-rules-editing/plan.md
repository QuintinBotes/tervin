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
  today; only `Critical` is held back. Answered by the owner on 2026-12-22: no, a `High` line always
  asks. T027.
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
`rules_list`, so the `[UI: after 048 phase 6]` tasks are unblocked. This is revision 3, after review
rounds 1 and 2 (`reviews/user-rules-round1.md`, `reviews/user-rules-round2.md`, both NO-GO); the
tables at the end say where each finding is answered. Revision 3 answers round 2 by taking
mechanism out rather than adding it: the approval re-check revision 2 added is withdrawn and its
contract stated instead, removal is narrowed to what this process holds, and the allow reason
names no level.

### Narrowed: the window adds deny rules and removes the ones it added

Every change the window can make in this build leaves the set in force at least as strict as the
shipped one, and every change that removes strictness removes only what the person added:

- **Add**: `deny` only. A deny rule decides before grants and creates no request, so it can neither
  answer for a person nor seed a standing grant. `require_approval` from the window is deferred:
  round 1's P1 showed an ask rule holding a line the classifier would not, whose Workspace approval
  then outlives the rule as a grant (T005's ask half, with that finding as the reason). `allow` is
  refused for the reason it always was; FR-006 guards a path nothing reaches and is deferred with
  the route that would need it (T027 likewise).
- **Remove**: only a rule whose `source` is `user`. A built-in rule is refused.
- **Disable**: not built. `rules_set_enabled` would take a built-in rule out of force, the one change
  that goes below the shipped set; deferred until the owner answers T028.
- **`ApprovalOutcome::AddRule` is deleted** (FR-010). It is the one route that adds a rule without
  validation, audit or persistence, nothing in `ui/src` sends it, and it could add an `allow` rule.
  A sheet control for "Deny this from now on" (T029) would compose the Settings add path.
- **One Tervin process, said so.** Two Tervin processes can share one workspace database (round 1,
  P2 3). Each process's gate holds the built-in set, the rules stored when it started, and its own
  edits; another process's edit reaches it at its next launch, and Settings says so under the list.
  Storage is one `kv` row per rule, so no process's edit can overwrite another's. A process removes
  only a rule it holds in force whose stored row it deletes itself; a rule whose row another process
  already deleted is refused with that sentence and stays in force here until this Tervin restarts
  (round 2, F5).
- **A rule decides what is asked after it is in force, and a decision already taken is not
  revisited.** Revision 2 made `resolve` deny an approval a newer deny rule matched; round 2 (F1, F7)
  showed it could not be ordered against the release of the action without ordering every release
  against every edit, and that it put a policy denial in the person's name. Withdrawn. A request
  already waiting for a person when a rule is added stays theirs to answer: the sheet shows the exact
  line, and approving it approves that line once (or for the scope they pick), as it would have
  before the rule. An allow decided before the rule, and acted on after it, is the same: no gate
  revisits a decision it has made. Settings says so under the add form. (Round 1, P2 2.)
  **Superseded in part by #918** (`specs/deny-while-waiting-918/plan.md`): approving a request a deny
  rule in force by then covers is denied, in Tervin's name. A decision already taken is still not
  revisited.
- **The window's generic setting writer cannot write a rule.** `settings_set` refuses a key under
  `rules.user:` (round 2, F2), so every write to that namespace from the window is an audited
  `rules_add` or `rules_remove`.

### Surface: the rules engine's policy, approvals and audit (`user-rules`)

`crates/rules-engine/src/policy.rs`:

1. `PolicyRule.source: RuleSource { user, built_in }`, `#[serde(default)]` to `user`.
   `PolicyRule::new` gives `user`; `default_rules()` gives `built_in`. Matching ignores it.
2. `RulesEngine::edit_rules(f)`: a mutex of its own serialises edits (and `add_rule`,
   `remove_rule`, `set_rule_enabled` take it too); `f` gets a copy of the set taken under that mutex
   and does the durable write **without** the rules lock held, so an evaluation waiting on the rules
   lock never waits on SQLite (round 1, P2 5); the copy is swapped in under the write lock only when
   `f` returns `Ok`. An evaluation that reads the set after the swap sees the change, and none sees
   it before the durable write returned.
3. `RulesEngine::preview(action, kind, ctx, answering, extra: Option<&PolicyRule>) -> Preview
   { decision, matched_rule }`: the body `evaluate_with` and `evaluate_subject` run today
   (`decide`), split so one private function decides and returns the deciding rule's name for every
   effect (an ask included, round 1, P2 6), and `decide` adds only the `pending` insert. `extra` is
   read in steps 1, 2 and 4 beside the engine's rules. A preview's `RequireApproval` request is not
   held: no `pending` entry, no grant, no audit row.
4. The classifier's allow reason stops calling every level below the line "low risk" (round 1, P2 7)
   and names no level (round 2, F6, where the gate's level and the inspection's differ for a shell
   function): `No policy rule matched, and the classifier does not ask about this line.` It is the
   audit's `decided/allowed` detail for every line the classifier lets through, so the old sentence
   was false in the audit for every Moderate line, not only in the preview.
5. `resolve` is unchanged (revision 2's deny re-check withdrawn; see Narrowed).
6. `ApprovalOutcome::AddRule` deleted, with its `resolve` arm, its `once_only_refusal` arm and the
   tests that built it; `macos.rs` `changes_what_runs` loses the arm.

`crates/block-engine/src/store.rs`, no schema change:

- `Store::append_audit_and_set(row, key, value)`: one audit row and one `kv` row set, in one
  transaction; the existing `append_audit` shares its insert.
- `Store::append_audit_and_delete(row, key) -> bool`: in one transaction, deletes `key` and, only if
  a row was deleted, writes the audit row; `false` (nothing written) when the row was already gone,
  so two processes removing one rule write one `rule_removed` row between them.
- `Store::kv_prefixed(prefix) -> Vec<(key, Result<value, why>)>`, ordered by key: a value that is
  not text is that row's error and the other rows still read (round 2, F4); a query that fails is
  the call's error (round 1, P3 2).

`crates/tervin-app/src/state.rs`: each user rule is the `kv` row `rules.user:<added, UTC>:<id>`
holding its JSON, so the key order is the order added and two processes never write one row. At
launch, after `default_rules()`: each row is read; it is put in force only if its key is exactly
`rules.user:` + a time in the format the writer uses + `:` + a UUID (round 2, F3), it parses, its
id is its key's, no other stored row has that id (an id stored twice puts neither row in force, so
removing one cannot promote the other; round 2, F3), `enabled` is true, and it passes the validation
`rules_add` applies (deny only, non-blank name and pattern, a regex that compiles), its `source`
forced to `user`; and only after a `rule_loaded` audit row (actor `tervin`, the rule's JSON) is
written for it, so no rule is in force without a row saying when it entered force (round 1, P2 4).
Every row not put in force is named in one sentence kept on `AppState` and returned by `rules_list`,
which says it describes the launch; the row stays stored and is reported again at the next launch.
Nothing in this build removes a row that is not in force.

Audit rows (FR-004): `(None, "user", <pattern text>, "rule_added" | "rule_removed", Some("deny"),
Some("tervin"), None, None, Some(<rule JSON>))`, written by `append_audit_and_set` or
`append_audit_and_delete` with the rule's `kv` row in the same transaction, inside `edit_rules`,
before the swap. A failed write
refuses the change with the store's error and the engine is unchanged. The only readers of
`audit.phase` are the Settings audit list (draws it as text) and `gate_of_decision` (reads `decided`
only), so the three new phases change no reading.

### Surface: the IPC command surface (`user-rules`, same review)

`crates/tervin-app/src/commands.rs`, registered in `lib.rs`:

- `rules_add(draft: RuleDraft) -> Result<PolicyRule>`, reshaped. `RuleDraft { name, pattern, effect,
  reason: Option<String> }` with `deny_unknown_fields`, so a window that sends `id` or `source` is
  refused rather than ignored. Refused: a blank name, a blank pattern text (an empty prefix matches
  every line), a regex that does not compile (the `regex` crate's message), and any effect but
  `deny`.
- `rules_remove(id) -> Result<bool>`, reshaped: `false` for an id this process does not hold in
  force (nothing written, whatever is stored); `built_in_rule` refusal for a built-in rule;
  `removed_elsewhere` refusal, with the rule left in force here until this Tervin restarts, when its
  stored row is already gone; otherwise its row deleted and `rule_removed` written in one
  transaction, then out of force (round 2, F5).
- `settings_set` refuses a key under `rules.user:` (round 2, F2).
- `rules_list() -> RulesListing { rules, problem: Option<String> }`, reshaped to carry the launch's
  problem sentence.
- `rules_preview(command, cwd, draft: Option<RuleDraft>) -> Result<RulePreview>`, new. The alias
  expansion `rules_evaluate` uses, `ActionContext::user` stood in the window's ground as
  `rules_evaluate` stands it, `RulesEngine::preview` under `Answering::Policy`, and `inspect_line`
  for the risk, the Guided sentence, the expansion and the caveats (all marked observed, as the
  strip's are). Returns the decision as `allow | ask | deny`, its reason, the deciding rule's name,
  and the inspection. The window draws the two as two things with their own labels: what the rules
  would answer for this line put to them as yours now, and Tervin's reading of the line with its
  caveats; the allow reason names no level, so the two cannot state two levels for one line
  (round 2, F6).
  A draft is validated by the same function `rules_add` uses. Writes no audit row, records no
  origin, holds no request.
- `rules_set_enabled`: not added (T028).
- `ctl.rs` `APPROVAL_REFUSAL` drops "or add a rule that allows it", which no route can do (round 1,
  P2 8), and `docs/AGENTS.md` says the same.

Each reshaped or new command lands in the commit with its first `invoke()` caller in `ui/src`.

### Surface: a repository's `.tervin/policy.yaml` (US3): deferred

Not built, and not put to review, for a reason found reading the code rather than by a review: the
engine holds one rule set for the whole process, while the window's project follows the focused pane
(`open_project` runs on a reported `cd`). A project's rules put in force with the window's project
would be in force for every agent in every project while that pane is focused, and for none of the
project's own agents while another pane is. Scoping a rule to a place is an engine change (a rule
that applies only to actions whose canonical working directory is inside a root) with its own plan
and review, so US3 waits for it (T017 to T022, T025, T026).

### Round 1 findings and answers

| Finding | Answer |
|---|---|
| P1: an ask rule seeds a grant that outlives it | Ask from the window deferred; deny only (Narrowed). |
| P2: an approval releases a request a new deny matches | Revision 2 re-checked in `resolve`; revision 3 withdrew it and states the contract instead (round 2 table, F1). |
| P2: two processes lose an edit | One `kv` row per rule; each process says what it holds (Narrowed, state). |
| P2: launch activates an unaudited, duplicate or disabled rule | Launch validation and a `rule_loaded` row per rule (state). |
| P2: SQLite wait stalls gate reads | The durable write runs outside the rules lock (engine 2). |
| P2: preview loses an ask rule's identity | `Preview { decision, matched_rule }` for every effect (engine 3). |
| P2: "low risk" said of a Moderate line | Revision 2 named the level; revision 3 names none (engine 4, round 2 F6). |
| P2: ctl recommends an allow rule | Sentence fixed (IPC). |
| P3: tests build `AddRule` | Updated with the deletion. |
| P3: a non-text `kv` value read as absent | `kv_prefixed` reports it (store). |

### Round 2 findings and answers

| Finding | Answer |
|---|---|
| F1: a committed deny can still release a matching action | Re-check withdrawn; a decision already taken is not revisited, stated (Narrowed). |
| F2: `settings_set` can erase a saved deny unaudited | `settings_set` refuses `rules.user:` keys (IPC). |
| F3: ids the window cannot issue; a duplicate promoted after removal | Key shape and UUID checked; an id stored twice puts neither in force (state). |
| F4: one unreadable value hides every row | `kv_prefixed` reads each row on its own (store). |
| F5: two removal contracts across processes | One: remove only what this process holds, delete its row or refuse (IPC, store). |
| F6: the preview states two levels | The allow reason names none; the window labels the decision and the reading apart (engine 4, IPC). |
| F7: a policy denial attributed to the approver | Gone with the re-check (Narrowed). |

## After round 3: what ships, and what is deferred with its finding

Round 3 (`reviews/user-rules-round3.md`) returned NO-GO, and it was the last round. Its verdicts on
the safeguard itself held: **question 1 (the window only tightens) HOLDS, question 2 (every rule is
recorded before it is in force or out of force, a failed record changes nothing, no gate read waits
on the record) HOLDS, and question 5 (deleting `AddRule`) HOLDS**; round 2's F2, F6 and F7 and round
1's P2 2 are CLOSED. The open P2s:

| Open at round 3 | Where it lives | What happens to it |
|---|---|---|
| 1, 2, 3: stored identity, removing the right row, a malformed key at launch | Keeping rules across a restart | **Deferred** with the editor. |
| 4, 5: preview `cwd` differs from evaluation's; a stale answer under a new line | "Try a command" (US2) | **Deferred**, with `RulesEngine::preview` and the decide split. |
| 6: a native banner or menu item approves an action whose full text it did not show | The banner and the menu bar extra, which 006 does not change | **Pre-existing**, filed as #260. |
| 7: the working tree's `Store` had lost existing methods | An editing slip in the uncommitted tree the review read, not the design | Gone: `store.rs` is unchanged from `v3-p4-models`. |
| P3: the blank-pattern refusal said it would match every line | The refusal's words | Deferred with the editor. |

**The deny-rule editor was built and taken out.** A slice kept in memory (deny rules only, removal of
your own only, each change recorded through `RulesEngine::edit_rules` before it took effect, a rule
lasting until Tervin quits, and Settings saying so) was committed as `996f98e8` on the strength of
round 3's verdicts on questions 1 and 2. No round returned GO for it, and the owner's rule is to
build only what a GO covers, so the coordinating session had it reverted (`c19d2f30`). `rules_add`
and `rules_remove` are back to their unwired one-line bodies, Settings' rules list is read only, and
every task that slice built is marked deferred in `tasks.md`. A fourth round on it is the owner's
decision.

**What ships** is what a holding verdict or an honesty fix covers, each its own commit:
`ApprovalOutcome::AddRule` deleted (`f3a2cd2d`, question 5), the classifier's allow reason naming no
level (`a9e58292`, round 2's F6 closed), and the ctl refusal no longer recommending an allow rule
(`8ed9852c`, round 1's P2 8 closed). `settings_set` writing any key, consent records included, is
pre-existing and filed as #261.

## The 2026-12-10 build

The owner asked for the editor back with a rule that lasts, "Always deny this" on an approval, and
the built-in rules' switches. It replaces "After round 3" above, whose findings are answered so:

| Round 3 | Answer |
|---|---|
| 1, 2: stored identity; removing another row | The key is the rule's id and nothing else (`rules.user:<id>`), so a row loads only under its own rule's key and a removal deletes that key. |
| 3: one malformed key hides the rest | `Store::kv_under` reads bytes and decodes each row on its own. |
| 4, and the stale answer in 5 | "Try a command" is not built. |
| 5: the second list keeps a removed rule | It is drawn again on every change. |
| 6 | #260, closed. |
| 7 | Not in the tree. |

**Switching off (T028).** The classifier asks about everything the six built-in rules match, so a
switch over the rule alone would change nothing. Each rule names the classifier's checks it stands
for and the line is classified again without them; everything else found on the line still asks.
What a check hid is why three are narrower than their names: `su`, `pkexec` and a `sudo` whose
command is not on the line keep asking (`privilege.shell`), and so do the key readers beside
`ssh-keygen` and a `gh` line that only mentions a release (`publishing.mentioned`). `git push` goes with force push, since every push asks for the same reason (D38).

**Categories (T030).** Seven, in `RuleCategory`. The design's five, with two changes of name so that
each says what it does (deletes inside the project count; no list of hosts is kept), and one each
for the two built-in rules the design drew no switch for. Installing packages and network requests
have no rule today, so each gets one that ships switched off: nobody is asked more than yesterday.
