# Review gate: four payloads gain fields

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md), section "Review gate: four
payloads gain fields" | **Written**: 2026-11-15 | **Blocks**: T009, T014, T018, T023

**Status of the review: not requested.** The session that wrote this file is refused the Codex
call, so `/codex:adversarial-review` has not run and nothing below has been attacked by anyone.
The owner runs it. Until the findings are recorded and resolved here, the four tasks above stay
unbuilt.

## What is asked

CLAUDE.md and Constitution IV require a written plan and an adversarial Codex review before a
change to the IPC command surface in `tervin-app`. This feature adds fields to what four
registered commands carry. It adds, removes and renames no command in `generate_handler!`
(`crates/tervin-app/src/lib.rs`), changes no SQLite schema (neither `block-engine`'s nor the
board's in `tervin-work`), and touches no rules, approvals, audit, seal or shell-hook code.

The reviewer is asked to break the six claims under "What to attack", reading the proposed diffs
against the tree.

## The five payload rows

| Command | Direction | Added | Task |
|---|---|---|---|
| `launch_preview`, `task_launch` (`crates/tervin-app/src/work.rs`) | in | `LaunchDraft.effort: Option<String>` | T009 |
| `launch_preview` | out | `LaunchPreview.effort: Option<String>`, `LaunchProfile.efforts: Vec<LaunchChoice>` | T009 |
| `agents_overview` (`crates/tervin-app/src/commands.rs`) | out | `AgentsOverview.model_selection: BTreeMap<String, CapabilityLevel>` | T014 |
| `agents_overview`, `launch_preview` | out | `LaunchOptions.models_absent: Option<String>`, `LaunchProfile.models_absent: Option<String>` | T018 |
| `agents_discovery` (`crates/tervin-app/src/commands.rs`) | out | `Discovery.presence: Presence`, `Discovery.checked_at: String` | T023 |

## Proposed struct diffs

Find each by symbol. Line numbers move daily in this tree.

### `crates/tervin-app/src/work.rs` (T009, T018)

```diff
 #[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
 #[serde(rename_all = "camelCase")]
 pub struct LaunchDraft {
     pub task_id: String,
     pub profile_id: Option<String>,
     pub model: Option<String>,
+    pub effort: Option<String>,
     pub role_id: Option<String>,
     pub isolation: Option<Isolation>,
     pub branch: Option<String>,
     pub base_branch: Option<String>,
     pub preview_id: Option<String>,
 }

 /// Sanitized profile metadata: env and secret values never cross this command.
 #[derive(Debug, Clone, Serialize)]
 pub struct LaunchProfile {
     pub id: String,
     pub name: String,
     pub runtime_id: String,
     pub models: Vec<agent_runtime::runtime::LaunchChoice>,
+    /// The runtime-wide list, for a model row that carries none of its own.
+    pub efforts: Vec<agent_runtime::runtime::LaunchChoice>,
+    /// The adapter's own sentence for an empty `models`.
+    pub models_absent: Option<String>,
     pub default_model: Option<String>,
     pub located: Option<tervin_core::binaries::Located>,
     pub note: Option<String>,
     pub conversational: bool,
     pub lifecycle_unmet: Option<String>,
 }

 #[derive(Debug, Clone, Serialize)]
 pub struct LaunchPreview {
     ...
     pub profile_id: Option<String>,
     pub model: Option<String>,
+    pub effort: Option<String>,
     pub role_id: Option<RoleId>,
     ...
 }
```

Behaviour that goes with it, all in `preview_launch` and `attempt_launch`:

- `effort = draft.effort.clone().filter(|s| !s.trim().is_empty())`, beside `model`.
- One arm in the `unmet` chain directly after the model arm. The offered list is the chosen
  model row's `efforts` when non-empty, otherwise the profile's runtime-wide `efforts`. A
  non-empty effort absent from the offered list sets
  `unmet = Some("Choose an effort offered by this model.")`.
- `attempt_launch` sets `config.effort = view.effort.clone()` beside `config.model`, read from
  the retained view and never from the draft.
- `Launches::take` is not edited. It compares the whole draft with `!=`.

### `crates/tervin-app/src/commands.rs` (T014)

```diff
 #[derive(Debug, Serialize)]
 pub struct AgentsOverview {
     pub profiles: Vec<AgentProfile>,
     pub default_profile: Option<String>,
     pub launch_options: std::collections::BTreeMap<String, agent_runtime::LaunchOptions>,
     pub tiers: std::collections::BTreeMap<String, tervin_core::Tier>,
+    /// Whether each runtime can be told a model, from the adapter's own declaration.
+    pub model_selection: std::collections::BTreeMap<String, tervin_core::CapabilityLevel>,
     pub profiles_path: String,
     pub mcp_path: String,
 }
```

Filled in `agents_overview` from the `adapters` snapshot `tiers` is read from, by
`model_selection_by_runtime(&adapters)`.

### `crates/agent-runtime/src/runtime.rs` (T018, T023)

```diff
 #[derive(Debug, Clone, Serialize, Deserialize)]
 pub struct LaunchOptions {
     pub models: Vec<LaunchChoice>,
+    /// The adapter's own sentence for an empty `models`. `None` beside a non-empty
+    /// list and beside a declared `Unsupported`, whose reason is the sentence.
+    #[serde(default)]
+    pub models_absent: Option<String>,
     pub efforts: Vec<LaunchChoice>,
     pub modes: Vec<LaunchChoice>,
     #[serde(default = "unobserved_termination")]
     pub observed_termination: tervin_core::CapabilityLevel,
 }

 #[derive(Debug, Clone, Serialize, Deserialize)]
 pub struct Discovery {
     pub runtime_id: String,
     pub display_name: String,
     pub available: bool,
+    /// Which of three answers this is. Never derived from `available` or a note.
+    pub presence: Presence,
+    /// RFC 3339 UTC, taken when the probe returned. Never cached.
+    pub checked_at: String,
     pub version: Option<String>,
     pub path: Option<String>,
     pub notes: Vec<String>,
     pub capabilities: Capabilities,
 }
```

`Presence` is already in the tree (see below):

```rust
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Presence {
    Observed,
    Absent,
    Unproven { reason: String },
}
```

On the wire: `{"kind":"observed"}`, `{"kind":"absent"}`, `{"kind":"unproven","reason":"..."}`.

The rule for `presence` (research.md R3): `Observed` when a spawn of the binary returned with any
exit status or the endpoint answered; otherwise `Presence::from(&located)`; for an endpoint,
`Presence::from(&outcome)`.

The sentences `models_absent` may hold:

| Adapter | When | Sentence |
|---|---|---|
| Codex | before discovery | "Codex's model catalogue is read during discovery, which has not run yet." |
| Codex | the catalogue read failed | the sentence `refresh_catalogue` returns, "Could not enumerate Codex models: ... A profile's model still reaches the CLI." |
| local | before the first probe | "This endpoint's models are read during discovery, which has not run yet." |
| local | refused, answered with no model, undecided | the three sentences `discover()` already writes into `notes`, built from the scrubbed address |
| Claude, ACP | always | `None` |

## What is already in the tree, and why it did not wait

Two pieces landed on 2026-11-15 ahead of this review. Neither is read by a command, so neither
changes what crosses IPC. The reviewer may still object to either.

- `Presence`, with `From<&Located>` and `From<&ProbeOutcome>` (T005, T006). It is a field of
  nothing. Held by `a_binary_found_on_either_path_is_observed_and_could_not_check_keeps_its_reason`,
  `could_not_check_and_absent_are_different_values_on_the_wire` and
  `an_endpoint_that_answered_is_observed_a_refusal_is_absent_and_an_undecided_one_says_why`.
- `tervin_app::commands::model_selection_by_runtime` (T012). `agents_overview` does not call it
  yet. Held by
  `the_overview_carries_each_runtimes_own_model_selection_and_nothing_it_did_not_declare`.

## What to attack

1. **The ticket.** `Launches::take` compares the submitted draft with the previewed one. With
   `effort` in `LaunchDraft`, which derives `PartialEq` and `Default`, a launch whose effort
   differs from its preview is `stale_preview`. Is there any path where `attempt_launch` sends an
   effort the preview did not show? The plan's answer: `config.effort` is read from
   `prepared.view.effort`, the same retained view `config.model` is read from, and never from the
   draft.
2. **An older window.** A draft without `effort` deserialises to `None`, because the field is an
   `Option`. A draft naming an effort the model does not offer is refused in `preview_launch` with
   `launch_unmet`, and `attempt_launch` refuses any prepared launch whose view carries
   `launch_unmet`. Is there a draft shape that reaches a runtime with an effort its model does
   not list?
3. **Secrets.** `LaunchProfile` is the sanitised view: "env and secret values never cross this
   command". The added fields are adapter-written lists and sentences. The local adapter's
   sentences name the endpoint through `identify::without_credentials`. T018 must store that
   scrubbed sentence and never the configured URL. Can a credential in a base URL
   (a user name and a password written before the host, in the URL's userinfo) reach `models_absent` by any arm, including the before-discovery
   sentence and an `Undecided` reason that quotes a transport error?
4. **Honesty.** `model_selection` is read from `a.capabilities().model_selection` in the same
   snapshot `tiers` is read from, with nothing spawned. Can a reader mistake the overview's copy
   for an observation? It is a declaration, as `tiers` is. A session refines some capabilities
   after its handshake. Does any adapter refine `model_selection`, so that the overview's copy and
   a started Thread's could disagree in a way the composer draws wrongly?
5. **`presence` against `available`.** Two fields now describe one probe. Can they contradict in
   a way a reader sees? Research R3 lists the cases where they differ and why each is correct:
   Codex whose `--version` exits non-zero (`available` true, `Observed`); Claude in the same case
   (`available` false, `Observed`); a binary that answered although the search did not resolve it
   (`Observed`, whatever `Located` said); a local endpoint that answered with no model loaded
   (`available` false, `Observed`).
6. **Nothing on the rules, approvals, audit, seal, schema or hooks.** Confirm by reading the
   diff's file list. The sealed `Run` row records no model and no effort, so no seal moves.

## Two things the reviewer should know that the plan does not say

- **Spec 008 is being built in the same tree.** It adds isolation to the launch path and edits
  `crates/tervin-app/src/work.rs` and `LaunchConfig`. `LaunchDraft` already carries `isolation`,
  and both features extend the same structs. T009 is rebased onto whatever 008 has landed, and
  the ticket claim (1) is re-read against the draft as it then stands.
- **`checked_at` is the only field here that is not a function of the adapter's state.** A test
  that compares two `Discovery` values for equality after this change compares two clock
  readings. `Discovery` derives no `PartialEq` today, so nothing does.

## Findings and resolutions

None recorded. The review has not run.

| # | Finding | Severity | Resolution | Task affected |
|---|---|---|---|---|
| | | | | |

A finding that needs an architectural change stops the feature.
