# Review gate: four payloads gain fields

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), section "Review gate: four
payloads gain fields" | **Written**: 2026-11-15 | **Blocks**: T009, T014, T018, T023

**Tree read**: branch `wave-1-review-gates` at `5fc74f1`. Every `file:line` below was read there
on 2026-11-15. Line numbers move daily in this tree; each is given with its symbol so it can be
found again.

**Status of the review: not run.** The session that wrote this file is refused the Codex call.
The owner runs it with `docs/superpowers/plans/2026-11-15-wave1-review-brief.txt`, which covers
this gate and the gates of specs 008 and 009. Until a verdict and its findings are recorded under
"Findings and resolutions" below, T009, T014, T018 and T023 stay unbuilt.

## What changes and what does not

CLAUDE.md and Constitution IV require a written plan and an adversarial Codex review before a
change to the IPC command surface in `tervin-app`. This feature adds fields to what four
registered commands carry. Nothing else on the protected list moves:

| Protected area | Touched? | Evidence |
|---|---|---|
| IPC command surface | Yes: four payloads gain fields. No command is added, removed or renamed in `generate_handler!` (`crates/tervin-app/src/lib.rs:1089`), so `ui/src/lib/ipc.registered.test.ts` is not engaged. | `agents_overview` `lib.rs:1136`, `agents_discovery` `:1137`, `work::launch_preview` `:1186`, `work::task_launch` `:1187` |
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
- One arm in the `unmet` chain (`work.rs:3681-3727`) directly after the two model arms
  (`:3708-3715`). The offered list is the chosen model row's `efforts` when non-empty, otherwise
  `selected.efforts` (C2). An `effort` that is `Some` and absent from that list sets
  `unmet = Some("Choose an effort offered by this model.")`.
- `attempt_launch` sets `config.effort = view.effort.clone();` beside `config.model`
  (`work.rs:3974`), read from the retained view and never from the draft.
- `Launches::take` (`work.rs:3500-3520`) is not edited. It compares the whole submitted draft,
  less its `preview_id`, with the previewed one (`:3511-3513`), so `effort` joins that comparison
  by being a field.

**What a caller sees**: a window that sends no `effort` gets exactly today's behaviour (`None`,
no flag). A window that sends one the chosen model does not list gets a preview whose
`launch_unmet` is "Choose an effort offered by this model.", and `task_launch` on that preview
returns `launch_unmet` (`work.rs:3843-3845`) before any claim, worktree or Ledger row. A launch
whose effort differs from its preview's returns `stale_preview`.

**What could go wrong**:

- *Honesty / consent*: the runtime must receive only the effort the preview showed. The claim
  rests on `attempt_launch` reading `view.effort`, and on `take` refusing a changed draft.
- *IPC exposure*: the value reaches a child's argv. Claude: `--effort <value>`
  (`crates/agent-runtime/src/claude/mod.rs:443-446`). Codex exec: `-c
  model_reasoning_effort=<value>`, unquoted, which Codex parses as TOML
  (`codex/runtime.rs:583-593`). Codex app-server: a JSON-RPC field
  (`codex/app_server.rs:638`). The membership check is the only thing between a webview string
  and those arguments on the Board path.
- *Older window*: a draft without the key deserialises to `None`. serde treats a missing
  `Option` field as `None` without `#[serde(default)]`.
- *Schema, secrets*: none. Nothing is stored; the field holds a level name.

**Tests that hold it** (T008, written with T009 because they do not compile before it):
`the_effort_shown_in_the_preview_is_the_one_the_runtime_receives`,
`an_effort_the_model_does_not_offer_is_refused_before_anything_starts`,
`a_model_with_no_efforts_of_its_own_takes_the_runtimes_list`,
`no_effort_and_the_empty_effort_both_reach_the_runtime_as_none`,
`a_launch_whose_effort_differs_from_its_preview_is_a_stale_preview`, all in
`crates/tervin-app/tests/task_launch.rs` against a real temporary Git repository and board,
asserting on the `LaunchConfig` the `start` closure receives. Already in the tree and unchanged:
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
  make them disagree, and the composer reads the Thread's first (T020).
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
same `options` entry. Codex holds the sentence in a `Mutex<Option<String>>` beside `catalogue`
(`codex/runtime.rs:59-60`), initialised to the before-discovery sentence, written by
`refresh_catalogue` (`None` on success, the failure sentence on failure) and returned from
`launch_options` (`:352-385`). The local adapter holds one the same way, written in `discover`
from the arms at `:657-697`, cleared when models were listed, returned from `launch_options`
(`:788-807`). Claude's literal (`claude/mod.rs:765`) gains `models_absent: None`; ACP's
`..Default::default()` already gives `None`.

| Adapter | When | Sentence |
|---|---|---|
| Codex | before discovery | "Codex's model catalogue is read during discovery, which has not run yet." |
| Codex | the catalogue read failed | the sentence `refresh_catalogue` returns, "Could not enumerate Codex models: ... A profile's model still reaches the CLI." |
| local | before the first probe | "This endpoint's models are read during discovery, which has not run yet." (no address) |
| local | refused, answered with no model, undecided | the three sentences `discover()` writes into `notes`, each built from `shown` |
| Claude, ACP | always | `None` |

**What a caller sees**: an empty model list arrives with the adapter's reason for it. Because
`refreshAgents` re-reads the overview after discovery and merges `launch_options`
(research.md R4), the sentence reaches the composer with no store change.

**What could go wrong**:

- *Secrets*: a saved endpoint's base URL may carry `user:password@` in its userinfo
  (`local/mod.rs:633-636` says so). `models_absent` must be built from `shown` and never from
  `endpoint.base_url`. The `Undecided` reason is scrubbed once at construction
  (`local/mod.rs:497-500`), including the arm that quotes reqwest's error, which carries the URL.
- *Honesty*: a race. `probe()` clears `observed_models` first (`local/mod.rs:460`); the sentence
  is written later in `discover`. A `launch_options()` read in between sees an empty list beside
  the previous outcome's sentence, which is `None` if the previous probe listed models. That is an
  empty list with no reason, which FR-003 forbids, for the length of one probe (up to
  `PROBE_TIMEOUT`, 1500 ms, `local/mod.rs:51`).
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
`the_absence_sentence_never_carries_a_credential_from_the_configured_url`,
`before_its_first_probe_an_endpoint_says_its_models_have_not_been_read`; and in
`capability_surface.rs`, `no_runtime_that_can_take_a_model_offers_an_empty_list_without_saying_why`.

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

**What a caller sees**: Settings can count three answers and say when each was taken. A row that
could not be checked is never labelled "no binary".

**What could go wrong**:

- *Honesty*: two fields now describe one probe. They differ by design in four cases (research.md
  R3): Codex whose `--version` exits non-zero (`available` true, `Observed`); Claude in the same
  case (`available` false, `Observed`); a binary that answered although the search did not
  resolve it (`Observed`); a local endpoint that answered with no model loaded (`available`
  false, `Observed`). Either a reader is told which field to read for which question, or the
  window draws a contradiction.
- *Honesty*: `checked_at` is the only field here that is not a function of adapter state.
  `Discovery` derives no `PartialEq`, so no test compares two of them today.
- *Secrets*: `Unproven { reason }` for an endpoint is the scrubbed `Undecided` reason
  (`local/mod.rs:497-500`). For a binary it is `Located`'s reason, which names a shell and a
  timeout, not an environment value.
- *Older reader*: the two fields have no `#[serde(default)]`, so an older JSON `Discovery` would
  fail to deserialise. Nothing deserialises one; say so or add the default.

**Tests**: in the tree, `a_binary_found_on_either_path_is_observed_and_could_not_check_keeps_its_reason`
(`runtime.rs:1002`), `could_not_check_and_absent_are_different_values_on_the_wire`
(`runtime.rs:1025`),
`an_endpoint_that_answered_is_observed_a_refusal_is_absent_and_an_undecided_one_says_why`
(`local/mod.rs:1745`). With T023 (T021):
`every_discovery_says_when_it_was_checked_and_which_of_three_answers_it_is` (`registry.rs` tests),
`a_refused_endpoint_is_absent_and_one_tervin_could_not_read_is_unproven_with_its_reason`,
`an_endpoint_that_answered_with_no_model_is_observed_though_it_is_not_available`,
`a_binary_that_ran_is_observed_even_when_its_version_probe_fails` (Claude). Not written, and
recorded in T028: a test forcing `Located::Unproven` through a login shell that does not answer.

## What to attack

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

## Two things the plan does not say

- **The composer path already sends an effort unchecked.** `thread_start` copies
  `request.effort` into `config.effort` with only an emptiness filter (`commands.rs:4818`), so a
  webview string reaches Claude's `--effort` and Codex exec's `-c model_reasoning_effort=`
  without a membership check. That is outside this diff and pre-dates it; after T009 the Board
  path is stricter than the composer's. The reviewer rules whether 007 closes it or records it.
- **Spec 008 and spec 009 edit the same types.** 008 adds isolation to `LaunchPreview`,
  `attempt_launch` and `LaunchConfig`; T009 is rebased onto whatever 008 has landed and claim 1 is
  re-read against the draft as it then stands. 009 adds `Discovery.endpoint`, whose `outcome`
  (`answered`, `refused`, `undecided`) is for an endpoint the same three-way answer as
  `presence`. The one-list rule says one of them should go; the reviewer rules which, in either
  gate.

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

## Findings and resolutions

None recorded. The review has not run.

| # | Finding | Severity | Resolution | Task affected |
|---|---|---|---|---|
| | | | | |

A finding that needs an architectural change stops the feature.
