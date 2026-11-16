# Review gate: four payloads gain fields, and every launch door checks model and effort

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), section "Review gate: four
payloads gain fields" | **Written**: 2026-11-15, amended after round 1 the same day and after rounds 2
and 3 on 2026-11-16 | **Blocks**: T009, T014, T018, T023, T029, T030

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol so it can be
found again.

**Status of the review: round 1 returned NO-GO; this file is amended for round 2.** Round 1 ran
on 2026-11-15 against `7657e03` and is recorded unedited in
`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`. It confirmed five of the gate's own
"What could go wrong" items and added two P1 and four P2 findings, and it ruled that none needs an
architectural change. Every finding is answered in "Round 1 findings and answers" at the end of
this file; where an answer changes the design it is written into the items below (each change is
marked **Round 1**), into plan.md and into tasks.md. The amendments cite the same commit,
`5fc74f1`, whose code HEAD has not changed. Round 2 is requested with
`docs/superpowers/plans/2026-11-15-wave1-review-brief-round2.txt`. Until it returns GO, T009,
T014, T018, T023, T029 and T030 stay unbuilt.

**Round 2 returned NO-GO on 2026-11-16; this file is amended for round 3.** Round 2 ran against
`ce69d93` and is recorded unedited in `docs/superpowers/plans/2026-11-16-wave1-review-round2.md`.
It closed eighteen of the twenty-two round 1 rows and left four open, all on two points: the
display-origin helper is a string splitter that a backslash path defeats (007-9, 007-14, 007-20),
and the withdrawal promise contradicts the configured-model exception (007-16). It ruled that
neither needs an architectural change. The answers are written into C1, C4 and C6 below (each
marked **Round 2**) and listed in "Round 2 findings and answers" at the end. Round 3 is requested
with `docs/superpowers/plans/2026-11-16-wave1-review-brief-round3.txt`.

**Round 3 returned NO-GO on 2026-11-16; this file is amended for round 4.** Round 3 ran against
the round 2 amendments and is recorded unedited in
`docs/superpowers/plans/2026-11-16-wave1-review-round3.md` (`3abc3b8`). It closed 007-16, 007-20
and 007-N2 to 007-N5, and left three rows open on one input: `blob:https://<secret>.invalid/v1`,
whose tuple origin the `url` crate derives from the URL written in the blob's path, so the round 2
helper would have printed text from the configured path (007-9, 007-14, 007-N1; its P2 is
007-R3-1). It ruled that no architectural change is needed. The answer is written into C4 (marked
**Round 3**) and listed in "Round 3 findings and answers" at the end. Round 4 is requested with
`docs/superpowers/plans/2026-11-16-wave1-review-brief-round4.txt`.

**Round 4 returned GO on 2026-11-16** (`docs/superpowers/plans/2026-11-16-wave1-review-round4.md`),
closing 007-9, 007-14, 007-N1 and 007-R3-1 to 007-R3-3, with one non-blocking wording note on
C4, which is applied there. The `[REVIEW]` tasks are permitted and were built on `wave-1-build`.

## What changes and what does not

CLAUDE.md and Constitution IV require a written plan and an adversarial Codex review before a
change to the IPC command surface in `tervin-app`. This feature adds fields to what four
registered commands carry. Nothing else on the protected list moves:

| Protected area | Touched? | Evidence |
|---|---|---|
| IPC command surface | Yes: four payloads gain fields, and (**Round 1**, C6) two commands keep their shape and refuse input they accept today: a model or effort the runtime does not offer. No command is added, removed or renamed in `generate_handler!` (`crates/tervin-app/src/lib.rs:1089`), so `ui/src/lib/ipc.registered.test.ts` is not engaged. | `agents_overview` `lib.rs:1136`, `agents_discovery` `:1137`, `work::launch_preview` `:1186`, `work::task_launch` `:1187`; **Round 1**: `commands::thread_start` `:1144` and `commands::thread_handoff_send` `:1151` |
| Rules engine policy, approvals, audit | No | No file under `crates/rules-engine/` is in the file list of any task here. |
| The ledger's seal | No | The sealed `Run` row is built at `crates/tervin-app/src/work.rs:3868-3894` and records no model and no effort. The three `intent` JSON sites (`work.rs:3866`, `:3990`, `:4019`) gain no key. `Run::canonical` (`crates/block-engine/src/run.rs:349-431`) is not edited. |
| SQLite schema | No | Neither `block-engine`'s nor the board's (`crates/tervin-work/src/store.rs:53`, `SCHEMA_VERSION = 5`). Nothing here is persisted. |
| Shell-integration hooks | No | No file under `crates/shell-integration/`. |

## The owner decision still open

**T001 (the launch modal's Effort row).** The design draws no effort control. The default this
plan builds, and which T011 follows, is the composed form: the Model row's geometry and the Glow
`Select` it already uses, placed between Model and "Role recorded on the Task". **The owner has
not decided this.** It is an interface question, not a protected-area one, and nothing in this
gate depends on its answer: the wire fields below are the same whichever way it goes.

## The five changes

### C1. `LaunchDraft.effort` (into `launch_preview` and `task_launch`) — T009

**Current shape**, `crates/tervin-app/src/work.rs:3398-3409`:

```rust
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchDraft {
    pub task_id: String,
    pub profile_id: Option<String>,
    pub model: Option<String>,
    pub role_id: Option<String>,
    pub isolation: Option<Isolation>,
    pub branch: Option<String>,
    pub base_branch: Option<String>,
    pub preview_id: Option<String>,
}
```

Mirrored at `ui/src/lib/api.ts:5297-5306`. Deserialised only from IPC: `launch_preview`
(`work.rs:4047-4084`) and `task_launch` (`work.rs:4087`). No other crate and no file names the
type (`git grep LaunchDraft` finds `work.rs`, two test files, `api.ts` and `LaunchModal.tsx`).

**Proposed**:

```diff
     pub model: Option<String>,
+    pub effort: Option<String>,
     pub role_id: Option<String>,
```

and in `api.ts`, `effort?: string`.

**Behaviour that goes with it**, all in `preview_launch` (`work.rs:3533`) and `attempt_launch`
(`work.rs:3832`):

- `let effort = draft.effort.clone().filter(|s| !s.trim().is_empty());` beside `model`
  (`work.rs:3656-3660`). No fall-back to a profile value: `AgentProfile` has no effort field.
  Nothing is trimmed or case-folded: `" high "` and `"HIGH"` are non-empty and absent from every
  list, so both are refused.
- **Round 1: one rule, written once.** The membership check is a method on the adapter's own
  data, `LaunchOptions::choice_refusal(&self, configured_model: Option<&str>, model:
  Option<&str>, effort: Option<&str>) -> Option<&'static str>` in
  `crates/agent-runtime/src/runtime.rs` beside `LaunchOptions` (`:696`), with no runtime named in
  it. A `model` that is `Some` must be a row of `self.models` or equal `configured_model` (the
  profile's own `model`, which the Board already draws as "Configured in this profile",
  `work.rs:3631-3637`), else "Choose a model offered by this profile."; an `effort` that is `Some`
  must be in the chosen model row's `efforts` when that list is non-empty, otherwise in
  `self.efforts`, else "Choose an effort offered by this model.". A configured model that is not
  a catalogue row has no efforts of its own, so it takes `self.efforts`: empty for Codex
  (`codex/runtime.rs:366-370`), six rows for Claude (`claude/mod.rs:128-138`). `None` for either
  is never refused here; the Board's own "Pick a model to launch." (`work.rs:3708-3709`) stays a
  Board rule, because the composer may launch with the CLI's own default.
- One arm in the `unmet` chain (`work.rs:3681-3727`) replaces the model membership arm
  (`:3710-3715`) with a call to `choice_refusal` on the preview's options entry, so the preview
  and every later check read the same rule.
- **Round 1: revalidation at submit, against the catalogue as it is then.** `attempt_launch`
  (`work.rs:3832`) gains a parameter `current: &agent_runtime::runtime::LaunchOptions`, and its
  first two refusals become `lifecycle_refusal(current)` (moved in from `task_launch`,
  `work.rs:4100`) and `current.choice_refusal(prepared.profile.model.as_deref(),
  view.model.as_deref(), view.effort.as_deref())`. `task_launch` reads `runtime.launch_options()`
  once and passes that one value for both, so the lifecycle check and the membership check see one
  snapshot (C4 makes one `launch_options()` call one coherent state). The lifecycle refusal keeps
  its code, `launch_unmet`, as today. A membership refusal returns `stale_preview` with "The
  runtime's model list changed since the preview: <sentence> Preview again." Both come before any
  claim, worktree, fetch or Ledger row. It never substitutes: the retained
  view's model and effort are sent exactly or not at all. `Launches::take` has already removed
  the prepared launch (`work.rs:3519`), so the window must preview again.
- **Round 2: what revalidation refuses, exactly.** Round 1's wording promised that a model the
  catalogue withdrew is refused. Round 2's input showed it is not, by design: with
  `profile.model = "m"`, a preview of `m`, a refresh that drops `m`, and a submit with no effort,
  `choice_refusal` accepts `m` because it equals the configured model. That exception is kept,
  because it is what lets a profile name a model the catalogue does not list (the Board already
  draws it as "Configured in this profile"). The rule is therefore: **revalidation refuses a model
  that has neither current catalogue membership nor explicit profile authorisation**, and an
  effort that is not in the list the current options give that model (its own row's `efforts`
  when it is a current row with a non-empty list, otherwise the current `self.efforts`). The
  authorisation is `prepared.profile.model`, the profile the preview retained and whose binary,
  environment and permission mode the launch uses (`work.rs:3974-3984`); a profile edited after
  the preview does not change it, as nothing else about a retained launch changes. A configured
  model the catalogue dropped therefore still launches, and its effort is checked against the
  runtime-wide list: on Codex that list is empty (`codex/runtime.rs:366-370`), so any effort is
  refused; on Claude it is the six constants.
- `attempt_launch` sets `config.effort = view.effort.clone();` beside `config.model`
  (`work.rs:3974`), read from the retained view and never from the draft.
- `Launches::take` (`work.rs:3500-3520`) is not edited. It compares the whole submitted draft,
  less its `preview_id`, with the previewed one (`:3511-3513`), so `effort` joins that comparison
  by being a field. It protects against changed input, not against a changed catalogue; the
  submit-time check above is what covers the second.

**What a caller sees**: a window that sends no `effort` gets exactly today's behaviour (`None`,
no flag). A window that sends one the chosen model does not list gets a preview whose
`launch_unmet` is "Choose an effort offered by this model.", and `task_launch` on that preview
returns `launch_unmet` (`work.rs:3843-3845`) before any claim, worktree or Ledger row. A launch
whose effort differs from its preview's returns `stale_preview`. **Round 2, corrected**: a launch
whose model the runtime stopped offering between preview and submit returns `stale_preview` with
the runtime's sentence unless the profile names that model; a launch whose effort the current
options no longer give its model returns `stale_preview` whether or not the profile names the
model.

### C6. The composer's and the handoff's launch doors (Round 1) — T029

**Current**: `thread_start` (`commands.rs:4701-4709`) and `thread_handoff_send`
(`commands.rs:5365`, body `send_handoff` at `:5395`, its `HandoffTarget::Launch` arm at
`:5418-5438`) both reach `launch_thread`, which copies `request.model` (falling back to
`profile.model`) and `request.effort` into the `LaunchConfig` with only an emptiness filter
(`commands.rs:4814-4818`). Input `thread_start({..., effort: "HIGH"})` on a Claude profile
reaches `--effort HIGH` (`claude/mod.rs:443-446`); `effort: "high"` on a Codex model that offers
only `low` reaches `-c model_reasoning_effort=high` (`codex/runtime.rs:590-592`). These are the
only two writers of `config.effort` in `tervin-app` besides the Board's (`git grep -n "\.effort"
crates/tervin-app/src`).

**Proposed**: `resolve_launch` (`commands.rs:4718`), which both doors already call before anything
is created (`:4706`, and `:5426` before the packet is taken at `:5461`), gains the request's
model and effort and refuses with `CommandError::new("launch_unmet", <sentence>)` when
`runtime.launch_options().choice_refusal(profile.model, model, effort)` returns one. The model it
checks is the one `launch_thread` would send: `request.model` when non-empty, otherwise
`profile.model`. The signature becomes `resolve_launch(state, profile_id, model, effort)`; its two
callers pass the request's fields.

**What a caller sees**: a composer or handoff launch with a model and effort the runtime offers is
unchanged. One with an effort the chosen model does not list, a case variant, or an effort on a
runtime that offers none (ACP, a local endpoint) is refused before a worktree, a process or a
taken packet; the handoff keeps its packet, as its other refusals do (`commands.rs:5408`, "the
packet is not taken for them"). The window's own filtering (`ThreadPanel.tsx:1714-1717`) is
unchanged; it is no longer the only check.

**Round 2: one input that worked today stops working, and that is intended.**
`thread_start({..., model: "future-model", effort: null})` on a profile that does not name
`future-model` forwards the name today; with C6 it is refused with "Choose a model offered by this
profile." unless the runtime's current catalogue lists it. The composer's picker offers catalogue
values and the profile's own model, so a window whose overview is current never sends such a name;
what changes is that a stale picker selection, or a script naming a model the catalogue does not
list, is refused instead of launching. A model the catalogue does not list still reaches a runtime
when the profile names it, which is the same exception C1 keeps.

**What could go wrong**:

- *A refusal the window cannot see coming.* The composer draws efforts with the same rule
  (`effortsFor`, `ThreadPanel.tsx:1714-1717`), so a window whose overview is current never sends a
  refused value. A window whose catalogue is stale (a Look again moved it) is refused with the
  sentence and re-reads; that is the honest outcome, and it is the Board's too.
- *Resume.* `request.resume_id` goes through the same `resolve_launch` and the same check.

**Tests**: unit tests on `choice_refusal` in `runtime.rs` (T029); and in
`crates/tervin-app/tests/handoff_send_command.rs`, which drives `send_handoff` with a real
`AppState` and a real ACP peer over a pipe,
`an_effort_the_runtime_does_not_offer_is_refused_before_the_packet_is_taken` (an ACP profile
offers no effort; the packet is still prepared afterwards, as in
`a_busy_thread_is_refused_before_the_packet_is_taken`, `:197`). `thread_start` calls the same
`resolve_launch` first; no test drives `thread_start` itself, because it needs a Tauri
`AppHandle` and no test in `crates/tervin-app/tests/` builds one. That is written down here, not
claimed.

**What could go wrong**:

- *Honesty / consent*: the runtime must receive only the effort the preview showed. The claim
  rests on `attempt_launch` reading `view.effort`, and on `take` refusing a changed draft.
- *IPC exposure*: the value reaches a child's argv as an argument value, not through a shell.
  Claude: `--effort <value>` (`crates/agent-runtime/src/claude/mod.rs:443-446`). Codex exec: `-c
  model_reasoning_effort=<value>`, unquoted, which Codex parses as TOML
  (`codex/runtime.rs:583-593`). Codex app-server: a JSON-RPC field
  (`codex/app_server.rs:638`). Membership alone trusts the catalogue's spelling: a catalogue row
  offering the literal value `"high"` with its quotes passes membership and reaches exec as
  `model_reasoning_effort="high"`, which TOML reads as `high`. **Round 1**: the token syntax
  below closes that at the adapter boundary, and C6 puts the composer and the handoff behind the
  same membership check.
- **Round 1: effort token syntax at the adapter boundary** (T030). An effort value is accepted
  only if it matches `^[a-z][a-z0-9_-]{0,31}$` and is not one of `true`, `false`, `inf`, `nan`.
  The first character is a letter, so no accepted value is a TOML number, date or flag-shaped
  argument (`-x`); the four words are excluded because TOML reads them as a boolean or a float;
  every other value matching the pattern is not a TOML value at all, which is what Codex's
  documented fallback to a bare string relies on today (comment at `codex/runtime.rs:587-590`).
  The empty string is the "no override" row and never reaches argv (`launch_thread` and C1
  filter it). Three places hold it: `parse_catalogue` (`codex/runtime.rs:164-185`) refuses a
  catalogue with a level outside the syntax, as it already refuses a model with no slug
  (`:180-181`), with the sentence "The CLI returned a reasoning level Tervin cannot pass as a
  launch flag." and without echoing the value; Codex exec's `turn_args` (`:559-596`), Claude's argument
  builder (`claude/mod.rs:443-446`) and the app-server's `thread/start` builder
  (`codex/app_server.rs:637-638`) return a `RuntimeError` for a value outside it rather than
  sending it, which a host that validated first never reaches; Claude's own list
  (`claude/mod.rs:128-138`) is constants inside the syntax and a test holds that. The comment at
  `codex/runtime.rs:587-590` says quoting "would send the quotes as part of the value"; a TOML
  parser would read `"high"` as `high`, so that sentence is probably wrong, and nothing here
  depends on it because no accepted value needs quoting. **Round 2**: the reviewer read Codex's
  override parser upstream (`codex-rs/utils/cli/src/config_override.rs`) and found the comment
  wrong for it: the value is parsed as TOML first and falls back to a bare string, so a quoted
  string loses its delimiters. The installed CLI was not executed. T030 therefore rewrites the
  comment to say that, citing the upstream file as read on 2026-11-16 and not run, instead of
  leaving it in place; `docs/superpowers/TODO.md` records only that the installed CLI's behaviour
  was not observed. The token syntax is unchanged by this: it is what keeps every accepted value
  out of the TOML grammar, so neither reading of the comment decides what reaches argv. The
  reviewer also agreed that Claude's argv and the app-server's JSON field do not need the grammar
  intrinsically and that applying one contract to all three builders is consistent; no change.
- *Older window*: a draft without the key deserialises to `None`. serde reads a missing `Option`
  field as `None`; that is serde's behaviour for `Option`, not something `Default` supplies.
- *Schema, secrets*: none. Nothing is stored; the field holds a level name.

**Tests that hold it** (T008, written with T009 because they do not compile before it):
`the_effort_shown_in_the_preview_is_the_one_the_runtime_receives`,
`an_effort_the_model_does_not_offer_is_refused_before_anything_starts`,
`a_model_with_no_efforts_of_its_own_takes_the_runtimes_list`,
`no_effort_and_the_empty_effort_both_reach_the_runtime_as_none`,
`a_launch_whose_effort_differs_from_its_preview_is_a_stale_preview`, and, **Round 1**,
`an_effort_withdrawn_from_the_catalogue_after_the_preview_is_refused_and_nothing_starts` and
`a_model_withdrawn_from_the_catalogue_after_the_preview_is_refused_and_nothing_starts` (preview
with one `LaunchOptions`, submit with another that drops the effort, then the model: `stale_preview`,
the `start` closure never called, no worktree directory, no `Run` row; **round 2**: the model in
the second test is one the profile does not name, and the test says so),
**round 2** `a_model_the_profile_names_still_launches_after_the_catalogue_drops_it` (Codex shape:
`profile.model = "m"`, the preview's catalogue lists `m` with efforts `["", "low", "high"]`, the
submit's does not list `m`; with no effort the `start` closure receives `config.model ==
Some("m")`, which is the exception held as a test so it cannot pass for catalogue validation) and
`an_effort_only_the_withdrawn_row_offered_is_refused_for_a_model_the_profile_names` (the same
setup with effort `high`: `stale_preview`, because a configured model with no current row takes
Codex's empty runtime-wide list; nothing starts),
`an_effort_in_another_case_or_with_spaces_is_refused` (`"HIGH"`, `" high "`), and
`a_codex_model_configured_in_the_profile_offers_no_effort_and_a_claude_one_offers_the_runtimes`,
all in `crates/tervin-app/tests/task_launch.rs` against a real temporary Git repository and
board, asserting on the `LaunchConfig` the `start` closure receives. T030 adds, against the real
argv builders, `an_effort_outside_the_token_syntax_is_refused_at_the_adapter_and_never_reaches_argv`
(Codex exec, Claude) and `a_catalogue_offering_a_level_outside_the_token_syntax_is_refused` (a
fake `codex` printing `"\"high\""` as a level). What the real Codex CLI does with a bare word
after `-c` is read from its documentation and from the comment at `codex/runtime.rs:587-590`, not
observed by a test; T028's manual `permission_mode = "exec"` launch is where it is seen. Already
in the tree and unchanged:
`an_effort_reaches_the_app_server_on_thread_start_as_codexs_own_config_key`
(`crates/agent-runtime/tests/codex_app_server.rs:411`), `model_and_effort_are_passed_only_when_chosen`
(`claude/mod.rs:1570`).

### C2. `LaunchPreview.effort` and `LaunchProfile.efforts` (out of `launch_preview`) — T009

**Current shape**: `LaunchProfile` at `work.rs:3411-3423`, under the doc comment "Sanitized
profile metadata: env and secret values never cross this command." (`:3411`). `LaunchPreview` at
`work.rs:3437-3461`. Both `#[derive(Debug, Clone, Serialize)]`, never deserialised. Profile views
are built at `work.rs:3616-3651`, `models` from `options.get(&p.runtime_id)` at `:3625-3628`; the
preview literal is at `:3774-3791`. Mirrors: `api.ts:5314-5324`, `api.ts:5334-5357`.

**Proposed**:

```diff
 pub struct LaunchProfile {
     pub id: String,
     pub name: String,
     pub runtime_id: String,
     pub models: Vec<agent_runtime::runtime::LaunchChoice>,
+    /// The runtime-wide list, for a model row that carries none of its own.
+    pub efforts: Vec<agent_runtime::runtime::LaunchChoice>,
     pub default_model: Option<String>,
     ...
 }

 pub struct LaunchPreview {
     ...
     pub model: Option<String>,
+    pub effort: Option<String>,
     pub role_id: Option<RoleId>,
     ...
 }
```

`efforts` is filled from `options.get(&p.runtime_id).map(|o| o.efforts.clone()).unwrap_or_default()`
where `models` is filled. In `api.ts`: `efforts: LaunchChoice[]` and `effort: string | null`,
both required, so `pnpm typecheck` names every fixture.

**What a caller sees**: the modal can draw the offered list from the preview alone. A model row
added as "Configured in this profile" (`work.rs:3631-3637`) carries no `efforts`, so it falls back
to the runtime list. Codex's runtime list is deliberately empty (`codex/runtime.rs:370`), so on
Codex such a model offers no effort and any effort is refused. Claude's runtime list is
`effort_choices()` (`claude/mod.rs:128`, `:768`). ACP and local offer none.

**What could go wrong**: `LaunchProfile` is the sanitised view. The added list is an adapter's
`LaunchChoice` values (`value`, `label`, `note`, nested `efforts`), which are written by the
adapter and never hold an env value. Confirm no adapter writes a note from a profile's `env`.
**Round 1**: confirmed for `profile.env`; the lists come from adapter launch options, Codex's
labels and descriptions are catalogue output and Claude's are constants. That is the whole claim:
adapter output is not a type that cannot hold a secret, and the local adapter's model notes did
carry the configured URL until C4's display rule.

**Tests**: `the_preview_carries_the_runtime_wide_efforts_for_the_modal_to_fall_back_on` (T008);
`located_keeps_unproven_distinct_from_not_installed_on_the_preview_wire`
(`task_launch.rs:710`) stays unchanged and green.

### C3. `AgentsOverview.model_selection` (out of `agents_overview`) — T014

**Current shape**, `crates/tervin-app/src/commands.rs:3337-3368`: `profiles`, `default_profile`,
`launch_options`, `tiers` (`:3360`), `profiles_path`, `mcp_path`. `#[derive(Debug, Serialize)]`.
Filled in `agents_overview` (`:3393-3415`) from one `adapters` snapshot (`:3397`); `tiers` at
`:3402-3405`. Mirror at `api.ts:673-689`. The function the field will call is already in the tree,
called by nothing: `model_selection_by_runtime` (`commands.rs:3382-3389`), landed with T012.

**Proposed**:

```diff
     pub tiers: std::collections::BTreeMap<String, tervin_core::Tier>,
+    /// Whether each runtime can be told a model, from the adapter's own declaration.
+    pub model_selection: std::collections::BTreeMap<String, tervin_core::CapabilityLevel>,
     pub profiles_path: String,
```

filled by `model_selection_by_runtime(&adapters)` from the same snapshot `tiers` reads. In
`api.ts`: `model_selection: Record<string, CapabilityLevel>`, required.

**What a caller sees**: the default-agent chip can omit a model for a runtime that declared it
cannot be told one, before any discovery has run. A runtime the map does not name is drawn as
today (no declaration is no refusal).

**What could go wrong**:

- *Honesty*: this is a copy of a declaration, as `tiers` is, and must not be readable as an
  observation. No adapter refines `model_selection` after a handshake: the only writers are the
  four static declarations (`claude/mod.rs:322`, `codex/runtime.rs:261`, `local/mod.rs:422`
  `Supported`; `acp/mod.rs:250` `unsupported` with its reason), so the overview's copy and a
  started Thread's capabilities cannot disagree today. A future adapter that refines it would
  make them disagree, and the composer reads the Thread's first (T020). **Round 1**: the field's
  doc comment and the chip's title say "the adapter's declaration", never "observed". A
  configured Claude profile before any discovery or Thread is the concrete case: `Supported` there
  is the adapter saying it can take a model, not evidence from a launch.
- *IPC exposure*: a `CapabilityLevel` carries an adapter-written reason; nothing from a profile.

**Tests**: `the_overview_carries_each_runtimes_own_model_selection_and_nothing_it_did_not_declare`
(`crates/tervin-app/tests/capability_surface.rs:868`, in the tree since T012);
`every_capability_a_runtime_declares_absent_says_why` (`capability_surface.rs:797`) holds that the
ACP reason is not blank.

### C4. `LaunchOptions.models_absent` and `LaunchProfile.models_absent` — T018

**Current shape**, `crates/agent-runtime/src/runtime.rs:695-730`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaunchOptions {
    pub models: Vec<LaunchChoice>,
    pub efforts: Vec<LaunchChoice>,
    pub modes: Vec<LaunchChoice>,
    #[serde(default = "unobserved_termination")]
    pub observed_termination: tervin_core::CapabilityLevel,
}
```

with `impl Default` at `:721-730`. It crosses IPC inside `AgentsOverview.launch_options` and, as
lists, inside `LaunchProfile`. Nothing deserialises it in production. Mirror at `api.ts:659-671`
(which lacks `observed_termination` today; out of scope here).

The sentences already exist, but only as `Discovery.notes`: Codex's failure sentence is built in
`refresh_catalogue` (`codex/runtime.rs:85-96`) and pushed to notes at `:317-319`; the local
adapter's three outcome sentences are in `discover` (`local/mod.rs:657-697`), each naming the
endpoint by `shown = identify::without_credentials(&self.endpoint.base_url)` (`:637`).

**Proposed**:

```diff
 pub struct LaunchOptions {
     pub models: Vec<LaunchChoice>,
+    /// The adapter's own sentence for an empty `models`. `None` beside a non-empty
+    /// list and beside a declared `Unsupported`, whose reason is the sentence.
+    #[serde(default)]
+    pub models_absent: Option<String>,
     pub efforts: Vec<LaunchChoice>,
```

and `pub models_absent: Option<String>` on `LaunchProfile` (`work.rs:3411-3423`), filled from the
same `options` entry. Claude's literal (`claude/mod.rs:765`) gains `models_absent: None`; ACP's
`..Default::default()` already gives `None`.

**Round 1: the list and its reason are one state, behind one lock.** The earlier draft held the
sentence in a second `Mutex<Option<String>>` beside the list. Round 1 showed that two locks cannot
give a reader a coherent pair: with a refresh stalled, `local/mod.rs:460` has cleared the list
while the sentence is still the previous outcome's, and two discoveries finishing in reverse order
leave the older answer standing. Codex has the same clear-before-refresh shape
(`codex/runtime.rs:85-94`). The replacement, in each of the two adapters that read a list:

```rust
/// What the adapter knows about its model list, as one value.
enum ModelList {
    NotRead,                       // before the first refresh
    Reading,                       // a refresh has started and not returned
    Read(Vec<LaunchChoice>),       // the last refresh's list; may be empty (local: nothing loaded)
    Failed(String),                // the last refresh's sentence (Codex), or Refused / Undecided (local)
}
struct Models { generation: u64, list: ModelList }   // in one Mutex
```

- **One lock, one read.** `catalogue: Mutex<Vec<LaunchChoice>>` (`codex/runtime.rs:60`) and
  `observed_models` (`local/mod.rs`, cleared at `:460`, written at `:490`, field at `:302`) become
  `Mutex<Models>`. `launch_options()` takes the lock once and derives both `models` and
  `models_absent` from the same `ModelList`, so no reader can see a list from one state beside a
  sentence from another.
- **Refresh in progress.** A refresh begins by taking the lock, incrementing `generation`,
  setting `Reading`, and remembering its own generation. While it runs, readers see an empty list
  with the sentence "Codex's model catalogue is being read." or "This endpoint's models are being
  read." The list is cleared at the start, as today, because the comment at `local/mod.rs:459`
  ("A failed refresh must not keep offering the previous server's catalogue") still holds; what
  changes is that the clearing and the sentence are one write.
- **Concurrent refreshes: the last one started wins.** A refresh writes its result only if the
  stored `generation` is still its own. A refresh that started earlier and finishes later is
  discarded, so a slow answer about an older moment never replaces a newer one. With the lock held
  only for the two writes, never across the `await`.
- **Submit-time check.** C1's `current.choice_refusal(...)` runs against one `launch_options()`
  value, so during `Reading` a submitted model is refused with the "being read" sentence and the
  window previews again; it is never checked against a list that is half replaced.

| Adapter | `ModelList` | `models` | `models_absent` |
|---|---|---|---|
| Codex | `NotRead` | empty | "Codex's model catalogue is read during discovery, which has not run yet." |
| Codex | `Reading` | empty | "Codex's model catalogue is being read." |
| Codex | `Read(list)` | "Profile default" row, then the list | `None` |
| Codex | `Failed(s)` | empty | `s`, the sentence `refresh_catalogue` returns today ("Could not enumerate Codex models: ... A profile's model still reaches the CLI.") |
| local | `NotRead` | empty | "This endpoint's models are read during discovery, which has not run yet." (no address) |
| local | `Reading` | empty | "This endpoint's models are being read." (no address) |
| local | `Read(list)`, non-empty | "Profile default" row, then the list | `None` |
| local | `Read([])` | empty | "The endpoint answered but has no model loaded. Load one and refresh." |
| local | `Failed(s)` (refused or undecided) | empty | `s`, the sentence `discover()` writes into `notes` today, named by the display address below |
| Claude, ACP | none | as today | `None` |

**Round 1: what an endpoint's address may show.** The earlier draft relied on
`identify::without_credentials` (`local/identify.rs:240-266`), which removes userinfo and nothing
else. A saved base URL `https://host/v1?api_key=SENTINEL`, or a proxy that takes its token in the
path (`https://host/key/SENTINEL/v1`), keeps the credential through it, and the refused sentence
(`local/mod.rs:680-681`), the HTTP-status reason (`:480-484`), reqwest's transport error (`:474`)
and each model row's note (`launch_options`, `:788-807`, `with_note(&shown)` at `:794` and
`:800`) all carry it. The rule now: **every string Tervin shows that names an endpoint names it by its origin**,
`scheme://host[:port]`, with userinfo, path, query and fragment removed. Concretely:

- `shown` (`local/mod.rs:637` and `:789`) becomes `identify::display_origin(&base_url) ->
  String`. **Round 2 replaced the helper this bullet named.** Round 1's answer reused
  `identify::origin_of` (`identify.rs:206-214`), which splits the string on `/`, `?` and `#`.
  Round 2's input, the base URL `https://host\key\<secret>/v1` (accepted unchanged by
  `normalise_base_url`, `local/mod.rs:595-607`), makes it return `https://host\key\<secret>`:
  the URL parser reqwest uses reads a backslash in a special scheme's authority as a path
  separator, so the request goes to `host` with the path `/key/<secret>/v1`, while the splitter
  keeps the path in the "origin". The display is now derived by **the parser the request uses**:
  `reqwest::Url::parse` (reqwest re-exports the `url` crate's `Url`; `url` 2.5.8 is in
  `Cargo.lock`, so no dependency is added). When it parses and `url.origin()` is a tuple origin,
  the display is `url.origin().ascii_serialization()`, which is `scheme://host[:port]` with
  userinfo, path, query and fragment gone, the port omitted when it is the scheme's default and
  an IPv6 host bracketed. Otherwise (a parse error, or an opaque origin such as a non-special
  scheme's) it is the constant "the configured address", so a string the parser could not read is
  never printed. (**Round 3** narrows "a tuple origin" to the origin of an `http` or `https` URL;
  see the bullet below.) Every sentence, `Discovery.path`, `Presence::Unproven`'s reason and every
  `LaunchChoice` note is built from it. This reverses a choice written down at
  `identify.rs:217-221`, which kept the path in notes because "nothing is answering at
  `https://models.corp`" loses the route the user configured. The route is what can hold the
  credential, so it goes; the display name the user typed still names the endpoint.
- **Round 2, found while answering**: the same splitter reaches the window by two more doors.
  `identify::authority_of` (`identify.rs:270-275`) is `origin_of` without its scheme, and it names
  an unidentified endpoint's row and note, "OpenAI-compatible endpoint on {authority}"
  (`local/mod.rs:716-746`), so the backslash input names the row `host\key\<secret>`; and
  `identify::port_of` (`:278-288`) reads the port from the same string. All three are rebuilt on
  the one `reqwest::Url` parse: `origin_of` returns the tuple origin's serialisation (it also
  builds the identification routes, `identify.rs:157`, which then hang off the origin the request
  parser sees), `authority_of` returns `host[:port]` from it, and `port_of` returns `Url::port()`,
  which omits a scheme-default port; no documented local server port is 80 or 443, so the port
  hints do not change. One parse decides what is requested and what is printed, so they cannot
  disagree about where the path begins.
- **Round 3: only an `http` or `https` URL is printed as an origin.** Round 3's input,
  `blob:https://<secret>.invalid/v1`, is accepted unchanged by `normalise_base_url` (it contains
  `://` and ends in `/v1`) and parses. Its origin is a tuple origin, but not one the configured
  string's own host gives: `url` 2.5.8 derives a `blob:` URL's origin from the URL written in its
  path (`origin.rs:20-25`, recursively), so the round 2 rule would have printed
  `https://<secret>.invalid`, which is the configured path. reqwest refuses to send it
  (`async_impl/client.rs:2581`: any scheme but `http` and `https`), and the undecided branch's note
  and `Discovery.path` would still have carried it. The rule is now: `display_origin` prints
  `url.origin().ascii_serialization()` only when the parse succeeds **and** `url.scheme()` is
  `http` or `https`. Every other scheme (`blob:`, `data:`, `file:`, `ftp:`, `ws:`, `wss:`, any
  non-special one) and anything that does not parse is "the configured address". `url.scheme()` is
  the parsed scheme, which the parser lowercases, so `HTTPS://host/v1` prints `https://host`. The
  same condition gates the three helpers on the same parse: `origin_of` returns `None` (no
  identification route is built, and reqwest could not send one), `authority_of` returns `None`, so
  the unidentified row's fallback is `display_origin`'s "the configured address"
  (`local/mod.rs:716-746`; that branch needs an answer, which a non-HTTP scheme never gets, so it
  is consistent rather than reachable), and `port_of` returns `None` (no port hint). The condition
  is the one reqwest applies before it sends, so it matches reqwest's permitted schemes and
  identifies the intended initial origin; other validation or a transport failure can still keep
  a request from being sent (**round 4, non-blocking**: a URI longer than `http` 1.5.0 accepts
  parses and is printed, then fails in reqwest's `try_uri`).
  Round 3 found no remaining path, query, fragment or userinfo escape for `http` and `https`
  inputs through `authority_of`, the unidentified display name, or `Display` after
  `without_url()`.
- **Round 3: what the rule promises, and what it does not.** The display removes URL components:
  userinfo, path, query and fragment, and every scheme whose origin is not its own host. It does
  not detect credentials. A hostname can carry one (a token-bearing subdomain such as
  `sk-123.proxy.example`), and it is printed, because it is where the request goes and no parser
  can tell a name from a secret. Every sentence in this gate that says a key in the configured URL
  "never reaches" a string means a key in those components. Also as round 3 noted: the origin
  printed is the configured one, which is where the first request goes; the local adapter's client
  is `reqwest::Client::new()` (`local/mod.rs:311`), whose default policy follows up to ten
  redirects, so the existing note "Something OpenAI-compatible answered on <authority>" names the
  configured origin even when a redirect answered. 007 does not change that note, and it is
  written here rather than claimed fixed.
- The status branch (`:480-484`) names `shown` and the status, not `self.url("models")`.
- reqwest's error is rendered with `reqwest::Error::without_url()` (present in the locked
  reqwest 0.12.28, `src/error.rs:88`) before it becomes a reason, so no URL Tervin did not compose
  enters a sentence. `without_credentials` still runs last, as defence.
- No restriction on what may be configured: a base URL with a query never addressed `/v1/models`
  correctly anyway (`url()` at `local/mod.rs:440-442` appends `/models` after the query, and
  `normalise_base_url` at `:595-609` appends `/v1` after it too), and a path token is legitimate
  for some proxies, so the configured string is kept and only its display changes.

Cost, said here so it is not discovered: every displayed endpoint loses its `/v1` path. Sentences
in existing tests that quote `http://127.0.0.1:<port>/v1` change with T018.

**What a caller sees**: an empty model list arrives with the adapter's reason for it. Because
`refreshAgents` re-reads the overview after discovery and merges `launch_options`
(research.md R4), the sentence reaches the composer with no store change.

**What could go wrong**:

- *Secrets*: a saved endpoint's base URL may carry `user:password@` in its userinfo
  (`local/mod.rs:633-636` says so), and (**Round 1**) a key in its query or path. The display
  origin rule above is what keeps every arm free of both; the before-discovery and "being read"
  sentences carry no address at all.
- *Honesty*: the race the earlier draft named (an empty list beside the previous outcome's
  sentence, for up to `PROBE_TIMEOUT`) is closed by the single `ModelList` state; round 2 is asked
  whether the ordering rule leaves any reader a list and a sentence from two different refreshes.
- *Older reader*: `#[serde(default)]` makes an older JSON shape read as `None`. Nothing persists
  `LaunchOptions`, so this is defence only.

**Tests** (T016 and T017, written with T018): the extension of
`a_failed_catalogue_refresh_explains_itself_and_removes_stale_choices`
(`codex/runtime.rs:1266`); `before_discovery_has_run_codex_says_its_catalogue_has_not_been_read`;
in `crates/agent-runtime/tests/local_model.rs` against real sockets,
`an_endpoint_nothing_answers_at_says_so_where_its_models_would_be`,
`an_endpoint_with_no_model_loaded_says_that_and_not_that_it_is_absent`,
`an_endpoint_tervin_could_not_read_says_what_it_could_not_establish`,
`an_endpoint_that_listed_models_carries_no_absence_sentence`,
`the_absence_sentence_never_carries_a_credential_from_the_configured_url` (**Round 1**: base URLs
with `user:<password>@`, with `?api_key=SENTINEL` and with `/key/SENTINEL/v1`, each driven through
refused, an HTTP 500, a listener that accepts and stalls, and an answer; no `models_absent`, note,
`Discovery.path`, `Presence` reason or `LaunchChoice` note contains `SENTINEL` or the password;
**round 2** adds `http://127.0.0.1:<port>\key\SENTINEL/v1`, whose request reaches the listener,
and asserts the same of `Discovery.display_name` and every note),
`before_its_first_probe_an_endpoint_says_its_models_have_not_been_read`, and, **Round 1**,
`while_a_refresh_is_in_flight_the_list_is_empty_and_says_it_is_being_read` (a listener that
accepts and holds the reply: `launch_options()` read during the stall has no models and the
"being read" sentence, never an empty list with `None`) and
`a_refresh_that_started_first_and_finished_last_does_not_replace_the_newer_answer` (two probes
against two hand-written listeners whose replies are released in reverse order by the test: the
state after both is the second-started probe's); the Codex half of both with a fake `codex` that
sleeps on a file the test removes; and in `capability_surface.rs`,
`no_runtime_that_can_take_a_model_offers_an_empty_list_without_saying_why`. **Round 2**, unit
tests in `identify.rs` (T018): `the_displayed_origin_is_the_one_the_request_parser_reads`
(`https://host\key\SENTINEL/v1` gives `https://host`; `https://user:<password>@host/v1`,
`https://host/v1?api_key=SENTINEL`, `https://host/key/SENTINEL/v1` and `https://host/v1#SENTINEL`
give `https://host`; `http://127.0.0.1:1234/v1` gives `http://127.0.0.1:1234`; `https://host:443/v1`
gives `https://host`), `a_string_the_parser_cannot_read_is_named_the_configured_address`
(`ht tp://host/SENTINEL`, `http://[::1/v1`, `foo://host\key\SENTINEL/v1` with its opaque origin,
and `127.0.0.1:1234/v1`: each gives "the configured address" and none contains `SENTINEL`), and
`the_row_name_and_the_port_come_from_the_same_parse` (`authority_of` and `port_of` on the
backslash input give `host` and no port; the existing default-endpoint labels, such as
`127.0.0.1:8080`, are unchanged). **Round 3**, in `identify.rs`:
`only_an_http_or_https_url_is_printed_as_an_origin` (`blob:https://SENTINEL.invalid/v1`,
`blob:http://127.0.0.1:1234/v1`, `blob:blob:https://SENTINEL.invalid/v1`,
`ftp://SENTINEL.invalid/v1`, `ws://SENTINEL.invalid/v1`, `wss://SENTINEL.invalid/v1`,
`file:///SENTINEL/v1`, `data:text/plain,https://SENTINEL.invalid/v1` and
`foo://SENTINEL.invalid/v1`: `display_origin` is "the configured address" and `origin_of`,
`authority_of` and `port_of` are `None` for each; `HTTPS://Host/v1` gives `https://host`); and in
`local_model.rs`, `the_absence_sentence_never_carries_a_credential_from_the_configured_url` gains
`blob:https://SENTINEL.invalid/v1`, `ftp://SENTINEL.invalid/v1` and `file:///SENTINEL/v1`, each
driven through `discover()` and `launch_options()`, asserting that no `models_absent`, note,
`Discovery.path`, `Discovery.display_name`, `Presence` reason or `LaunchChoice` note contains
`SENTINEL` and that every one naming the endpoint says "the configured address"; and
`blob:http://127.0.0.1:<port>/v1` aimed at the file's recording listener, which asserts the same
and that the listener accepted no connection, so the display and the request agree that nothing
was addressed.

### C5. `Discovery.presence` and `Discovery.checked_at` (out of `agents_discovery`) — T023

**Current shape**, `crates/agent-runtime/src/runtime.rs:142-154`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Discovery {
    pub runtime_id: String,
    pub display_name: String,
    pub available: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    pub notes: Vec<String>,
    pub capabilities: Capabilities,
}
```

Returned inside `AgentsDiscovery` by `agents_discovery` (`commands.rs:3431-3454`), which runs
`discover_snapshot` afresh on every call (`:3422-3427`). Mirror at `api.ts:614-622`. Built by
five literals: `registry.rs:365` (`discover_generic`), `acp/mod.rs:682`, `claude/mod.rs:749`,
`codex/runtime.rs:337`, `local/mod.rs:773`. Nothing deserialises a `Discovery` in production.

`Presence` is already in the tree, a field of nothing (`runtime.rs:156-189`, T006):

```rust
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Presence { Observed, Absent, Unproven { reason: String } }
```

with `From<&Located>` (`runtime.rs:175-189`) and `From<&ProbeOutcome>` (`local/mod.rs:534-546`).
On the wire: `{"kind":"observed"}`, `{"kind":"absent"}`, `{"kind":"unproven","reason":"..."}`.

**Proposed**:

```diff
     pub available: bool,
+    /// Which of three answers this is. Never derived from `available` or a note.
+    pub presence: Presence,
+    /// RFC 3339 UTC, taken when the probe returned. Never cached.
+    pub checked_at: String,
     pub version: Option<String>,
```

`checked_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)`, taken
after the constructor's last probe. `presence`: `Observed` when a spawn of the binary returned
with any exit status, or the endpoint answered; otherwise `Presence::from(&located)`; for an
endpoint, `Presence::from(&outcome)` taken before the `match` at `local/mod.rs:657` consumes it.
`discover_generic` and ACP use `Presence::from(&located)`. Claude and Codex apply the rule their
notes already apply (`claude/mod.rs:742`, `codex/runtime.rs:326`). In `api.ts`, both fields
required and `export type Presence = ...`.

**Round 1: what `Observed` establishes, in words.** `Observed` is "found": a binary located on a
PATH Tervin searched, a binary whose `--version` spawn returned with any status, or an endpoint
that answered `/v1/models`. It is not "answered": `discover_generic` never runs the binary
(`registry.rs:352-373`), so an executable named `aider` whose interpreter does not exist is
`Observed`, and so is a Claude binary whose spawn failed while `locate` had resolved it. The doc
comment on `Presence::Observed` says this; every string in the window says "found", never
"answered" or "replied"; and "Checked HH:MM" is the time the discovery pass returned for that row,
which dates the statement and does not strengthen it.

**Round 1: which field answers which question.** `presence` answers "is it there"; `available`
answers "did discovery find it ready to start", which each adapter decides differently (a
resolved path for generic and ACP rows, a successful `--version` for Claude, a spawned
`--version` for Codex, an answer listing at least one model for an endpoint). Every constructor
keeps one invariant, held by a test: `available` implies `presence == Observed`. So a row is one
of four pairs, and the dot's colour, accessible label and title are read from the pair, never
from one field alone:

| `presence` | `available` | Dot | Label |
|---|---|---|---|
| `Observed` | true | green | "Found" |
| `Observed` | false | muted | "Found, not ready", the first note says why (no model loaded, `--version` failed) |
| `Absent` | false | muted | "Not found" |
| `Unproven` | false | muted | "Could not be checked", with the reason in the title |

The existing labels `settings.field.binaryResolves` and `settings.field.noBinary`
(`ui/src/surfaces/settings/agents.tsx:245-258`) go: "no binary" is what the dot says today for an
endpoint that answered with nothing loaded and for a row Tervin could not check, and both are
false.

**What a caller sees**: Settings counts "found", "not found" and "could not be checked", and says
when each was checked. A row that could not be checked is never labelled "no binary".

**What could go wrong**:

- *Honesty*: two fields now describe one probe, and differ by design in the four cases of
  research.md R3: Codex whose `--version` exits non-zero (`available` true, `Observed`); Claude in
  the same case (`available` false, `Observed`); a binary that answered although the search did
  not resolve it (`Observed`); a local endpoint that answered with no model loaded (`available`
  false, `Observed`). **Round 1**: the table above is the reader contract, and round 2 is asked
  for a fifth pair that it draws wrongly.
- *Honesty*: `checked_at` is the only field here that is not a function of adapter state.
  `Discovery` derives no `PartialEq`, so no test compares two of them today. It dates an
  observation and cannot strengthen what the observation was.
- *Secrets*: `Unproven { reason }` for an endpoint is the `Undecided` reason, built under C4's
  display-origin rule (**Round 1**: the userinfo scrub at `local/mod.rs:497-500` alone left a
  query or path key in it; **Round 2**: the rule is now the request parser's origin, which the
  backslash input `https://host\key\<secret>/v1` no longer defeats; **Round 3**: and only an
  `http` or `https` URL's, so `blob:https://<secret>.invalid/v1` is "the configured address").
  For a binary it is
  `Located`'s reason, which names a shell and a timeout, not an environment value.
- *Older reader*: the two fields have no `#[serde(default)]`, so an older JSON `Discovery` fails
  to deserialise. **Round 1, decided**: no default is added. Nothing in production deserialises a
  `Discovery` (it is built by the five constructors and serialised once by `agents_discovery`), and
  a default for `presence` would be an observation invented for a row that carried none. The doc
  comment says so.

**Tests**: in the tree, `a_binary_found_on_either_path_is_observed_and_could_not_check_keeps_its_reason`
(`runtime.rs:1002`), `could_not_check_and_absent_are_different_values_on_the_wire`
(`runtime.rs:1025`),
`an_endpoint_that_answered_is_observed_a_refusal_is_absent_and_an_undecided_one_says_why`
(`local/mod.rs:1745`). With T023 (T021):
`every_discovery_says_when_it_was_checked_and_which_of_three_answers_it_is` (`registry.rs` tests),
`a_refused_endpoint_is_absent_and_one_tervin_could_not_read_is_unproven_with_its_reason`,
`an_endpoint_that_answered_with_no_model_is_observed_though_it_is_not_available`,
`a_binary_that_ran_is_observed_even_when_its_version_probe_fails` (Claude), and, **Round 1**,
`an_available_row_is_always_found` (every constructor: `available` implies `Observed`) and
`a_generic_agent_whose_interpreter_is_missing_is_found_and_never_said_to_have_answered`
(`discover_generic` over an executable script whose `#!` names a path that does not exist:
`Observed`, and no note or string says it ran). In `settings.lookagain.dom.test.tsx` (T022), the
count reads "found" and the dot's label follows the table above. Not written, and recorded in
T028: a test forcing `Located::Unproven` through a login shell that does not answer.

## What round 1 was asked (kept for the record; round 2's questions are in its brief)

1. **The ticket.** With `effort` in `LaunchDraft` (which derives `PartialEq` and `Default`), a
   launch whose effort differs from its preview is `stale_preview` (`work.rs:3511-3513`). Find a
   path where `attempt_launch` sends an effort the preview did not show.
2. **An older or hostile window.** Find a draft shape that reaches a runtime with an effort its
   model does not list: whitespace, a case variant, the empty-string row a catalogue carries
   (`codex/runtime.rs:140-162`, `claude/mod.rs:131`), a model whose row has no efforts.
3. **The launch-time re-read.** `task_launch` re-reads only `lifecycle_refusal` from the live
   runtime (`work.rs:4100`). A Codex catalogue refreshed between preview and submit can drop the
   chosen model or effort, and the retained view still sends it. This is true of `model` today.
   Say whether 007 must close it for `effort`.
4. **Secrets.** Can a credential in a configured base URL reach `models_absent` by any arm,
   including the before-discovery sentence and an `Undecided` reason that quotes a transport
   error?
5. **Declaration against observation.** Can a reader take `model_selection` for an
   observation? Does any adapter refine it in a session?
6. **`presence` against `available`.** Find a case outside the four above where they contradict
   in a way the window draws.
7. **Nothing on rules, approvals, audit, seal, schema or hooks.** Confirm from the diff's file
   list when the tasks land.

## Two things the plan did not say, and what round 1 ruled

- **The composer path already sends an effort unchecked.** `thread_start` copies
  `request.effort` into `config.effort` with only an emptiness filter (`commands.rs:4818`).
  **Ruled in round 1: 007 closes it before GO.** C6 does, for the composer and for the handoff,
  which reaches the same line and which the earlier draft did not name.
- **Spec 008 and spec 009 edit the same types.** 008 adds isolation to `LaunchPreview`,
  `attempt_launch` and `LaunchConfig`; T009 is rebased onto whatever 008 has landed and claim 1 is
  re-read against the draft as it then stands. Round 1: either landing order preserves draft
  equality if rebased correctly, and neither protects against recomposed launch state, which is
  what C1's submit-time check (here) and 008's retained Plan (there) answer. **Ruled in round 1:
  `Discovery.presence` stays and 009's `endpoint.outcome` goes**; 009's gate says so, and 009's
  T006 now lands after T023.
- **Round 2: both submit-time checks stay, and a test holds them together.** Round 2 pointed out
  that rebasing signatures does not enforce that the second of 007's T009 and 008's T019 to land
  keeps the first one's check. `attempt_launch` keeps, in this order and before any claim,
  worktree, fetch or Ledger row: 007's `lifecycle_refusal(current)` and
  `current.choice_refusal(...)` on the one `LaunchOptions` value `task_launch` read, then 008's
  retained-Plan check (the tier still offered by the current probe, the pinned image still
  present, the destination unchanged). Whichever of T009 and T019 lands second adds, in
  `crates/tervin-app/tests/task_launch.rs`,
  `the_catalogue_check_and_the_plan_check_both_refuse_at_submit_and_neither_replaces_the_other`:
  a container preview with a model and effort, then three submits, one whose `LaunchOptions` no
  longer offer the effort, one whose injected current probe no longer offers the tier, and one
  with both; each is `stale_preview` with its own sentence (the catalogue's first when both
  hold), the `start` closure is never called, and no worktree directory or `Run` row exists. The
  tier half reads an injected `Probe` and needs no docker. 008's gate and tasks.md say the same.

## Line numbers in plan.md and tasks.md that had drifted

Read on 2026-11-15 at `5fc74f1`. The plan's numbers were taken on 2026-11-14.

| Plan or task said | Now |
|---|---|
| `work.rs:4010`, `:4050` (`launch_preview`, `task_launch`) | `:4047`, `:4087` |
| `work.rs:3378`, `:3391`, `:3416` (`LaunchDraft`, `LaunchProfile`, `LaunchPreview`) | `:3398`, `:3412`, `:3437` |
| `work.rs:3389` (the sanitised-view comment) | `:3411` |
| `work.rs:3487-3493` (`Launches::take`) | `:3500-3520`, comparison at `:3511-3513` |
| `work.rs:3602-3605`, `:3633-3637`, `:3687-3692`, `:3767` | `:3625-3628`, `:3656-3660`, `:3708-3715`, `:3774` |
| `work.rs:3820-3822` (refuses a prepared `launch_unmet`) | `:3843-3845` |
| `work.rs:3831-3857` (the sealed `Run` row) | `:3868-3894` |
| `work.rs:3937` (`config.model`) | `:3974` |
| `commands.rs:3322-3352`, `:3364`, `:3373-3376`, `:3402` | `:3337-3368`, `:3393`, `:3402-3405`, `:3431` |
| `runtime.rs:658`, `:682` (`LaunchOptions`, its `Default`) | `:696`, `:721` |
| `codex/runtime.rs:53`, `:79-90`, `:315-324`, `:334`, `:349`, `:1247` | `:59`, `:85-96`, `:321-330`, `:337`, `:352`, `:1266` |
| `local/mod.rs:623`, `:643`, `:659-682`, `:759`, `:774` | `:637`, `:657`, `:657-697`, `:773`, `:788` |
| `claude/mod.rs:709-717`, `:720`, `:735` | `:734-747`, `:749`, `:765` |
| `api.ts:5262`, `:5279`, `:5299` | `:5297`, `:5314`, `:5334` |
| `task_launch.rs:657` | `:710` |

Unchanged: `lib.rs:1089`, `runtime.rs:144`, `acp/mod.rs:682`, `registry.rs:365`,
`local/mod.rs:521`, `api.ts:614`, `:659`, `:673`.

## Round 1 findings and answers

Round 1: NO-GO, 2026-11-15, against `7657e03` (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`,
section "007"). One row per finding. "Accepted" means the design changed as the answer says;
"Agreed, no change" means the reviewer refuted a risk the gate raised and the gate keeps what it
proposed; "Disputed" would mean this file disagrees with the reviewer, with the line that shows
why. No finding is disputed. Each cited line was re-read at `5fc74f1`, not taken from the record.

| # | Round 1 finding | Answer | Where it now lives |
|---|---|---|---|
| 007-1 | C1 preview/submit disagreement: REFUTED for the retained-view assignment | Agreed, no change. `attempt_launch` reads `view.effort`; `take` refuses a changed draft (`work.rs:3511-3513`). | C1; T008 `a_launch_whose_effort_differs_from_its_preview_is_a_stale_preview` |
| 007-2 | C1 whitespace, case and empty rows: REFUTED for a fixed catalogue | Agreed, no change to the rule; the two inputs become a test so the refusal is held, not argued. | C1; T008 `an_effort_in_another_case_or_with_spaces_is_refused` |
| 007-3 | C1 model without its own efforts: REFUTED under the fallback rule; keep both cases in the tests | Accepted as a test obligation: a Claude row with no efforts takes the runtime's six, a Codex model configured in the profile takes Codex's empty list. | C1; T008 `a_codex_model_configured_in_the_profile_offers_no_effort_and_a_claude_one_offers_the_runtimes` |
| 007-4 | C1 argv exposure: CONFIRMED, as argument values and not shell injection; the Board check closes it only for the Board | Accepted. One rule (`LaunchOptions::choice_refusal`) on every launch door (C1, C6), and the effort token syntax at the adapter boundary. The gate's wording now says "argument value", not injection. | C1, C6; plan.md "Round 1 amendments" 1, 2, 4; T009, T029, T030 |
| 007-5 | C1 older window: REFUTED; `Default` is not what supplies serde's `None` | Agreed; the sentence is corrected (serde reads a missing `Option` as `None`). | C1 "Older window" |
| 007-6 | C1 schema and secrets: REFUTED | Agreed, no change. | C1 |
| 007-7 | C2 sanitised efforts: REFUTED for `profile.env`; adapter output is not a secret-proof type | Agreed. The gate no longer calls the lists safe by construction: they are adapter-written and carry no profile value, which is all it claims. | C2 |
| 007-8 | C3 declaration against observation: REFUTED as an upgrade; keep "adapter declaration" explicit; a configured Claude profile before any Thread is the concrete case | Accepted as wording: the field's doc comment and the chip's title say "declaration"; the case is named in the gate. | C3; T014, T015 |
| 007-9 | C4 credentials in `models_absent` beyond userinfo: CONFIRMED (`?api_key=` survives `without_credentials`, `identify.rs:240-266`; the refused and HTTP-status arms carry it, `local/mod.rs:680-681`, `:480-484`) | Accepted. Every displayed endpoint is named by `origin_of` (`identify.rs:206-214`); reqwest's error is rendered with `without_url()`; the status arm names the origin. Found while answering: each local model row's note also carried `shown` (`local/mod.rs:794`, `:800`) and crosses IPC in `launch_options`; the same rule covers it. | C4 "What an endpoint's address may show"; plan.md amendment 6; T017, T018 |
| 007-10 | C4 list/reason race: CONFIRMED (stalled refresh after `local/mod.rs:460`; Codex `codex/runtime.rs:85-94`) | Accepted. One `ModelList` state per adapter behind one lock; `launch_options()` derives list and sentence from one read. | C4 "one state, behind one lock"; T017, T018 |
| 007-11 | C4 older reader: REFUTED as a production problem | Agreed, no change. | C4 |
| 007-12 | C5 `presence` against `available`: CONFIRMED as a reader-contract problem | Accepted. The four pairs and the dot's label read from the pair; `available` implies `Observed`, held by a test; the "no binary" label goes. | C5 "which field answers which question"; T021, T024 |
| 007-13 | C5 timestamp: REFUTED as an equality break; a time dates an observation and cannot strengthen it | Agreed; the sentence is in C5. | C5 |
| 007-14 | C5 secret reason: userinfo REFUTED, query and path CONFIRMED | Accepted, by 007-9's rule: an endpoint's `Unproven` reason is built from the origin. | C4, C5; T017 |
| 007-15 | C5 old `Discovery` JSON: CONFIRMED in isolation, not a production blocker; say so rather than invent an observation as a default | Accepted: no default, and the reason is written in C5 and the doc comment. | C5 "Older reader"; T023 |
| 007-16 | P1 revalidation does not cover the effort invariant (`work.rs:4100`): a catalogue refreshed between preview and submit | Accepted. `attempt_launch` takes the current `LaunchOptions` and refuses a withdrawn model or effort with `stale_preview`; never substitutes. Tests for both removals. | C1 "revalidation at submit"; plan.md amendment 1; T008, T009 |
| 007-17 | P1 the composer is an unchecked launch door (`commands.rs:4818`) | Accepted, and widened: the handoff (`thread_handoff_send`, `HandoffTarget::Launch`, `commands.rs:5418-5438`) reaches the same line and is covered too. Both go through `resolve_launch`, which now applies the same rule before anything is created. | C6; plan.md amendment 2; T029 |
| 007-18 | P2 "Observed" does not always mean "answered" (`registry.rs:352-373`; T025's count) | Accepted. `Observed` is "found" in every word the window draws; the count reads "found, not found, could not be checked". | C5 "what `Observed` establishes"; plan.md amendment 5; T021, T022, T025 |
| 007-19 | P2 separate locks cannot give a list/reason snapshot; specify refresh in progress and concurrent ordering; test the real socket path with controlled order | Accepted. `Reading` state with its own sentence; last-started refresh wins by generation; tests with listeners released in reverse order. | C4; plan.md amendment 3; T017, T018 |
| 007-20 | P2 URL scrubbing is narrower than the secret claim (`identify.rs:240`) | Accepted, as 007-9. The rule redacts rather than restricts: a query never addressed `/v1/models` correctly (`local/mod.rs:440-442`, `:595-609`), and a path token is legitimate, so what is configured is unchanged. | C4; plan.md amendment 6; T018 |
| 007-21 | P2 membership alone assumes trustworthy effort spellings (`codex/runtime.rs:125-162`, `:590-592`) | Accepted. Token syntax `^[a-z][a-z0-9_-]{0,31}$` minus `true`, `false`, `inf`, `nan`, refused in `parse_catalogue` and in each argument builder; a real argv test. The comment at `codex/runtime.rs:587-590` about quoting is recorded as probably wrong and unverified, not changed here. | C1 "effort token syntax"; plan.md amendment 4; T030 |
| 007-22 | Verdict: none of this needs an architectural change | Agreed. Every answer above is a change inside `agent-runtime`'s adapters, `work.rs` and `commands.rs` along lines that exist. | — |

A finding that needs an architectural change stops the feature. Round 1 named none for 007.

## Round 2 findings and answers

Round 2: NO-GO, 2026-11-16, against `ce69d93` (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`,
section "007"). It closed 007-1 to 007-8, 007-10 to 007-13, 007-15, 007-17, 007-18, 007-19,
007-21 and 007-22, which are not repeated here. One row per item it left open or raised; the new
findings are numbered 007-N1 onwards in the order the record gives them. "Accepted" means the
design changed as the answer says; "Agreed" means the record's observation stands and the gate
now says so; "Disputed" would mean this file disagrees, with the line that shows why. Nothing is
disputed. Each cited line was re-read at `5fc74f1`.

| # | Round 2 said | Answer | Where it now lives |
|---|---|---|---|
| 007-9 | OPEN: `origin_of` (`identify.rs:206-214`) returns `https://host\key\<secret>` for `https://host\key\<secret>/v1` | Accepted. The display is `identify::display_origin`, the tuple origin of `reqwest::Url::parse` serialised as `scheme://host[:port]`, with the constant "the configured address" on a parse error or an opaque origin. `origin_of`, `authority_of` and `port_of` are rebuilt on the same parse. | C4 "what an endpoint's address may show"; plan.md "Round 2 amendments" 1; T017, T018 |
| 007-14 | OPEN: the same input reaches the endpoint's `Unproven` reason | Accepted, by 007-9's rule: the reason is built from `display_origin`. | C4, C5 "Secrets"; T017, T018 |
| 007-16 | OPEN: with `profile.model = "m"`, a withdrawn `m` submitted with no effort is accepted, so "a withdrawn model is refused" was false | Accepted. The configured-model exception is kept and the rule is stated exactly: revalidation refuses a model with neither current catalogue membership nor explicit profile authorisation (the retained `prepared.profile.model`), and an effort the current options do not give that model. "What a caller sees" is corrected. Two tests use a configured model. | C1 "what revalidation refuses, exactly"; plan.md amendment 2; T008, T009 |
| 007-20 | OPEN: the same input survives in the model-row notes | Accepted, as 007-9; found while answering, the unidentified row's name (`local/mod.rs:716-746`, through `authority_of`) carried it too and is covered. | C4; T017, T018 |
| 007-N1 | P2: the proposed display-origin function is not a URL parser (`review-gate.md:428`; `identify.rs:206-214`) | Accepted, as 007-9, with the tests the record asked for: backslash paths, malformed and non-special schemes, userinfo, query, path and fragment keys, and an IPv6 literal that does not parse. | C4 tests; T018 |
| 007-N2 | P2: the withdrawal contract contradicts the configured-model exception (`review-gate.md:90`, `:125`) | Accepted, as 007-16. The exception is held as its own test (`a_model_the_profile_names_still_launches_after_the_catalogue_drops_it`) so it cannot pass for catalogue validation. | C1; T008 |
| 007-N3 | The quoting comment at `codex/runtime.rs:587-590` is wrong for Codex's documented override parser (read upstream, not executed) | Accepted. T030 rewrites the comment to say what the upstream parser does, citing the file as read and not run; TODO.md records only that the installed CLI was not observed. | C1 "effort token syntax"; T030 |
| 007-N4 | Checking a composer's named model changes accepted input: `thread_start(model="future-model", effort=None)` now fails unless the profile names it | Agreed, and written down as intended: a stale picker selection or a script naming an unlisted model is refused, and the profile's own model still launches. | C6 "one input that worked today stops working"; T029 |
| 007-N5 | Cross-gate: preserve both 007's options check and 008's retained-Plan check in `attempt_launch`, with a combined regression test in whichever lands second | Accepted. The order is fixed (catalogue, then Plan, both before any claim), and `the_catalogue_check_and_the_plan_check_both_refuse_at_submit_and_neither_replaces_the_other` is written by whichever of T009 and T019 lands second. | "Two things the plan did not say"; T009; 008's T019 |

Round 2's other checks found nothing to change and the gate keeps them as they are: the
lifecycle and choice checks read one `LaunchOptions` value and no ordering gives a list and a
sentence from two generations; the composer and the handoff are the only callers of the effort
assignment at `commands.rs:4818`; the five `Discovery` constructors support `available` implying
`Observed`; and the token grammar is sufficient for Codex's TOML-or-string fallback.

Round 2 ruled that neither open point needs an architectural change. Every answer above is a
change inside `agent-runtime`'s local adapter, `work.rs` and `commands.rs` along lines that exist.

## Round 3 findings and answers

Round 3: NO-GO, 2026-11-16 (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`, section
"007"). It closed 007-16, 007-20 and 007-N2 to 007-N5, which are not repeated here. One row per
item it left open, one for its new finding (numbered 007-R3-1), and one per observation the gate
now writes down. "Accepted" means the design changed as the answer says; "Agreed" means the
observation stands and the gate now says so; "Disputed" would mean this file disagrees, with the
line that shows why. Nothing is disputed. The cited `url` and `reqwest` lines were read in the
locked crates (`url` 2.5.8, `reqwest` 0.12.28) on 2026-11-16.

| # | Round 3 said | Answer | Where it now lives |
|---|---|---|---|
| 007-9 | OPEN: `normalise_base_url` accepts `blob:https://s3cr3t.invalid/v1` unchanged, and the round 2 `display_origin` prints `https://s3cr3t.invalid`, text from the configured path | Accepted. A tuple origin is printed only when the parsed scheme is `http` or `https`; every other scheme and every parse failure is "the configured address". The condition is reqwest's own (`async_impl/client.rs:2581`), so the condition matches reqwest's permitted schemes and identifies the intended initial origin (round 4's wording). | C4 "only an `http` or `https` URL is printed as an origin"; plan.md "Round 3 amendments" 1; T017, T018 |
| 007-14 | OPEN: the same input reaches `Discovery.path` and "Could not establish what is at ..." | Accepted, as 007-9: both are built from `display_origin`, which now gives "the configured address" for it. | C4, C5 "Secrets"; T017, T018 |
| 007-N1 | OPEN: accepting every tuple origin misses blob URLs, whose origin is derived from their path | Accepted, as 007-9. | C4; T018 |
| 007-R3-1 | P2: a blob origin can disclose the configured path (`review-gate.md:488`); require `http` or `https` before printing a tuple origin, consistently across the helpers, and add the input to the production discovery-string tests | Accepted. `display_origin`, `origin_of`, `authority_of` and `port_of` share the condition on one parse, so the unidentified row's name falls back to "the configured address" too. Tests: `only_an_http_or_https_url_is_printed_as_an_origin` (identify.rs, nine schemes including a nested blob) and the production test `the_absence_sentence_never_carries_a_credential_from_the_configured_url` with `blob:`, `ftp:` and `file:` inputs, plus a `blob:http://` URL aimed at the recording listener that must see no connection. | C4 tests; T017, T018 |
| 007-R3-2 | Observation: a hostname can itself carry a credential; the promise should remain removal of URL components, not credential detection | Agreed, and written: the display removes userinfo, path, query, fragment and non-HTTP schemes; a host is printed because it is where the request goes. "Never reaches" in this gate means a key in those components. | C4 "what the rule promises, and what it does not" |
| 007-R3-3 | Observation: initial HTTP(S) request origins agree with the display; existing redirect following can still send a later request elsewhere | Agreed, and written: the local client follows up to ten redirects (`reqwest::Client::new()`, `local/mod.rs:311`), so "answered on <authority>" names the configured origin even when a redirect answered. 007 does not change that note and says so. | C4 "what the rule promises, and what it does not" |

Round 3's other checks found nothing to change and the gate keeps them: `choice_refusal` as
specified implements the amended withdrawal rule, and no submission outside it is accepted;
retaining `prepared.profile.model` is right because the launch also retains that profile's
executable, environment and permission mode; and the upstream Codex parser confirms TOML first,
then a bare string, with quoted strings losing their delimiters.

Round 3 ruled that no architectural change is needed, and the answer is one condition added to
one function in `local/identify.rs` and the three helpers that share its parse.
