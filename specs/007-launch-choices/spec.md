# Feature Specification: Model and effort at every launch

**Feature Branch**: `007-launch-choices` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: Phase 4 open items in `docs/superpowers/TODO.md:295-314`;
`docs/research/choosing-a-cli-and-a-model.md`; the premise check of 2026-11-03.

## Context

What landed on 2026-09-19 (`e91103d`) and is true of the tree at `4a5c3a9`:

- Codex models and their per-model efforts come from `codex debug models --bundled`
  (`crates/agent-runtime/src/codex/runtime.rs:172-195`, a 1500 ms budget at `:87`), parsed into
  `LaunchChoice.efforts` (`:132-147`, `:157-160`). The catalogue is read during discovery
  (`refresh_catalogue`, `:70-81`) and a failed read clears the cache and returns a sentence
  that today reaches only `Discovery.notes` (`:302-304`). `gpt-5.6-luna` offers `max` and
  `gpt-5.5` does not (`:903-920`, held by `:991-993`).
- Claude Code offers six effort rows, an empty "Default effort" and five levels
  (`crates/agent-runtime/src/claude/mod.rs:128-137`), passed as `--effort` (`:384-386`).
- The local adapter offers what its `/v1/models` probe observed and no efforts
  (`crates/agent-runtime/src/local/mod.rs:774-793`). ACP offers nothing at launch (`acp/mod.rs:563-568`)
  and declares `model_selection: Unsupported` with the reason "The model is chosen by the agent's
  own configuration. ACP has no model selector." (`acp/mod.rs:239-242`).
- `LaunchConfig.effort` exists (`crates/agent-runtime/src/runtime.rs:177`). The composer path sets
  it: `ThreadStartRequest.effort` (`ui/src/lib/api.ts:2302`, sent at
  `ui/src/surfaces/terminal/useComposer.ts:771`) reaches `config.effort` at
  `crates/tervin-app/src/commands.rs:4563`. Triggers use the same request shape (`commands.rs:11309-11324`).
- The composer's effort picker is `ui/src/components/ThreadPanel.tsx:1680-1690, 1725-1738`: a
  model's own `efforts` first, the runtime-wide `LaunchOptions.efforts` otherwise, and a model
  change clears an effort the new model does not offer (`:1706-1712`).

Four defects remain, each verified on 2026-11-03:

1. **A Task launched from the Board cannot choose an effort.** `LaunchDraft`
   (`crates/tervin-app/src/work.rs:3375-3384`) and `LaunchPreview` (`:3413-3436`) carry `model`
   and no `effort`; `task_launch` sets `config.model = view.model.clone()` (`:3934`) and never
   `config.effort`; `grep -rn effort crates/tervin-work/src crates/tervin-app/src/work.rs` is
   empty. `LaunchProfile.models[].efforts` already reaches the modal
   (`ui/src/lib/api.ts:644`, `:5164`) and `ui/src/components/LaunchModal.tsx` reads none of it.
2. **The top bar draws a model nothing will send.** `ui/src/shell/DefaultAgentChip.tsx:93-100`
   draws `profile.model` for any profile; for an ACP profile the adapter never reads
   `config.model`. The chip has no per-runtime capability to read: `AgentsOverview`
   (`commands.rs:3236-3266`) carries `launch_options` and `tiers` per runtime and not
   `model_selection`, and `Discovery.capabilities` arrives only after the slow probe.
3. **An empty model list at `supported` draws nothing.** `Composer.tsx:257-268` draws the picker
   only when `hasModels` (`useComposer.ts:1112`) and the reason only when the *started Thread's*
   capabilities say `unsupported` (`useComposer.ts:826-827`). A Codex profile whose catalogue read
   failed, or a local endpoint nothing answers at, gets neither. `LaunchOptions` has no field for
   why a list is empty (`runtime.rs:554-570`). The modal has the branch (`LaunchModal.tsx:169-173`)
   but fills it with `profile.note`, which is the PATH or lifecycle sentence, not the catalogue's.
4. **`Discovery` collapses three answers into one bool and carries no time.**
   `runtime.rs:68-80`: `available: bool`, `notes: Vec<String>`. `Located` already types the
   answers for a binary in four arms, two of them found (`OnPath`, `OnLoginPath`), `NotInstalled`
   and `Unproven { reason }` (`crates/tervin-core/src/binaries.rs:85-98`), `ABSENCE_NOT_ESTABLISHED`
   forbids matching on the sentence (`:100-112`), and the local adapter has the same three
   outcomes for an endpoint (`local/mod.rs:643-682`: answered, refused, undecided). Discovery runs
   once at window open (`ui/src/surfaces/settings/agents.tsx:209-220`); "Look again"
   (`ui/src/surfaces/settings/terminal.tsx:744-782`) counts only `available` (`strings.ts:1655-1658`).

Not this spec: which host runs a Task is spec 002 (agent-level routing,
`specs/002-agent-routing/spec.md`); Muse's `model/list` filling the same `LaunchChoice.efforts`
is spec 003 US3 and FR-005; the Codex app-server
transport is spec 027; the "Model providers" panel is spec 009; the chip's pixels are spec 016.

## Design authority

The design draws no effort control anywhere (`grep -ci effort Tervin.dc.html` is 0). That is a
design gap under ruling 4: the effort row below is composed from the Model row's own geometry and
is named for the owner to draw.

| Slot | Design line | What it shows when the data is absent |
|---|---|---|
| Launch modal, Model row: 12.5/500 `--ink2` label with 6px below, one 44px select, rows with a 22px initial tile, name at 13px and a right-aligned 11.5 note | D:424-426, D:429 | An unavailable row draws its `why` in red at .45 (D:1493-1494); an empty list draws the runtime's own sentence in the select's place (no design line; the product's `glow-reason` form) |
| Launch modal, Effort row: the Model row's geometry, placed between Model and Agent role | none (gap) | Hidden, not disabled, where the chosen model and the runtime offer no efforts; where the runtime hangs efforts on its models and no model is chosen, the sentence `thread.effort.perModel` (`strings.ts:947-948`) |
| "Runs on `<runtime>` at `<path>`" mono 11 under the Model row | D:433, D:1499 | Nothing when no model is chosen (D:1498) |
| Footer reason "Pick a model to launch" at 11.5 `--mut` | D:450, D:1518 | The host's `launch_unmet` sentence, including the new effort refusal |
| Top bar default-agent chip: mono 10.5 `{{ defaultTag }}` then `{{ defaultModel }}`, title "Default agent and model for a new launch" | D:68, D:655-656 | The second segment is omitted for a runtime that declared `model_selection: Unsupported`; the title carries that runtime's reason |
| Composer model chip, drawn only where the Thread's runtime can take a model | D:261, D:720-722 | The runtime's `model_selection.reason`, or its `models_absent` sentence, in the chip's slot at the composer-reason style (`Composer.tsx:269-276`) |
| Settings, a runtime row's sub-line ending in a check time ("..., 6 models listed, 09:41"). D:1427 is a Model providers row, which spec 009 owns and reads `checked_at` from; this spec draws the same time as the first note of a Discovered runtimes row, in the Advanced panel spec 016 E1 places it in | D:1427, D:1430 | "Checked HH:MM" is drawn only from `checked_at`; before the first probe the row says "Looking for installed agents" (`agents.tsx:225-229`) |

## User Scenarios & Testing

### User Story 1 - Effort on a Board launch (Priority: P1)

The launch modal offers the chosen model's own efforts and the Thread starts with that effort.

**Independent Test**: with Codex 0.163.0 on PATH, Board, Start agent run, a Codex profile.
Pick `gpt-5.5`: the Effort select lists Model default, Low, Medium, High, Xhigh and no Max.
Pick `gpt-5.6-luna`: Max appears. Pick High and Launch agent: the spawned `codex exec` argv
carries `-c model_reasoning_effort=high` (`codex/runtime.rs:502-511`; `ps -o args` while the
turn runs). With a Claude Code profile the list is the six rows of `claude/mod.rs:128-137` and the
argv carries `--effort high`.

- **Given** a preview whose profile's model carries `efforts`, **When** the model changes,
  **Then** the Effort rows change with it and an effort the new model does not offer is cleared
  (the modal does what `ThreadPanel.tsx:1706-1712` does).
- **Given** a draft naming an effort the model does not offer (an older window, a hand-built
  draft), **When** `launch_preview` runs, **Then** `launch_unmet` is "Choose an effort offered by
  this model." and nothing starts, the same shape as "Choose a model offered by this profile."
  (`work.rs:3684-3689`).
- **Given** the catalogue changes between preview and launch, **When** `task_launch` runs,
  **Then** it sends the effort the preview showed, because `PreparedLaunch` retains the reviewed
  view (`work.rs:3441-3457`) and `task_launch` reads `view.effort` beside `view.model` (`:3934`).
- **Given** "Model default" (the empty value), **Then** `config.effort` is `None` and the runtime
  runs whatever its own config selects, as the composer already does (`commands.rs:4563`).

### User Story 2 - Nothing drawn that will not be sent (Priority: P1)

The default-agent chip omits the model for a runtime that declared `model_selection: Unsupported`.

**Independent Test**: register an ACP agent (Settings, Add ACP agent), write `model = "opus"`
into its profile in `agents.toml`, make it the default. The chip reads the runtime id and the
profile name and no model; its title ends with "The model is chosen by the agent's own
configuration. ACP has no model selector." Switch the default to a Claude Code profile with a
model: the model segment returns.

- **Given** `agents_overview` has arrived and discovery has not, **Then** the decision is already
  right, because the capability travels with the overview and not with the probe.
- **Given** a runtime at `Partial`, **Then** the model is drawn: Partial is a choice with a note,
  not a refusal.

### User Story 3 - An empty list says why (Priority: P2)

Where a runtime at `supported` or `partial` offers no models, the composer and the modal draw the
runtime's own sentence in the picker's place, never nothing.

**Independent Test**: add a local endpoint at `http://127.0.0.1:1234` with nothing listening and
select its profile in the composer. Where the model chip would be, the text reads "Nothing is
answering at http://127.0.0.1:1234." (`local/mod.rs:667`). Start LM Studio, press Look again:
the picker appears with the observed models. For Codex, block `codex debug models` (rename the
binary's cache directory, or a PATH with a `codex` that exits 1): the slot reads "Could not
enumerate Codex models: ... A profile's model still reaches the CLI." (`codex/runtime.rs:77-79`).

- **Given** a profile whose runtime declared `Unsupported` and no Thread has started, **Then**
  the composer draws the declared reason, read from the overview rather than from a Thread's
  capabilities (`useComposer.ts:826-827` covers only a started Thread today).
- **Given** a profile that names a model the runtime did not list, **Then** the row is still
  offered, noted "Configured in this profile" (`work.rs:3603-3612`); the CLI is the authority on
  the name.

### User Story 4 - "Could not check" is a type, and the check has a time (Priority: P2)

`Discovery` says which of three answers it holds and when it was taken.

**Independent Test**: Settings, Agents, Discovered runtimes. Each row's first note reads
"Checked 09:41" (local HH:MM, the full RFC 3339 stamp in its title). Press Look again: the times
move and the notice reads "Looked again: 2 answered, 1 absent, 1 could not be checked." Launch
Tervin from Finder with a login shell whose startup hangs (`sleep 30` in `.zprofile`): the Codex
row is "could not be checked", never "absent".

- **Given** a binary runtime, **Then** `presence` is derived from the `Located` arm the adapter
  already computes (`claude/mod.rs:624`, `codex/runtime.rs:275`, `acp/mod.rs:583`,
  `registry.rs:351`), never from the note's text.
- **Given** an endpoint, **Then** `presence` is derived from `ProbeOutcome`
  (`local/mod.rs:643-682`): `Answered` is Observed, `Refused` is Absent, `Undecided` is Unproven
  with its reason.

### Edge Cases

- A profile switch clears the effort on both paths (`store.ts:6877` today;
  `LaunchModal.tsx:166` clears `model` and must clear `effort` with it).
- `resume` takes the same `LaunchConfig` (`runtime.rs:508`); effort on a resumed turn is whatever
  the request carries, unchanged by this spec. `checked_at` is never cached: every Look again
  re-probes, for the reason `toolchain.rs:143-149` gives for not keeping an unsettled answer.

## Requirements

- **FR-001**: `LaunchDraft` and `LaunchPreview` gain `effort: Option<String>`; `LaunchProfile`
  gains `efforts: Vec<LaunchChoice>` (the runtime-wide list, `options.efforts`) so the modal can
  fall back exactly as `ThreadPanel.tsx:1680-1683` does. `launch_preview` normalises an empty
  string to `None`, refuses an effort absent from the chosen model's `efforts` (or, when that is
  empty, from the profile's `efforts`) with "Choose an effort offered by this model.", and
  `task_launch` sets `config.effort = view.effort.clone()` beside `:3934`. `api.ts` mirrors the
  three types (`:5143-5170`). This touches the IPC payloads of `work.rs`, so a plan and an
  adversarial Codex review precede the code (Constitution IV). The sealed `Run` row records no
  model (`crates/block-engine/src/run.rs:242-291`), so no seal changes.
- **FR-002**: `AgentsOverview` gains `model_selection: BTreeMap<String, CapabilityLevel>` keyed
  by runtime id, read off `a.capabilities().model_selection` where `tiers` is built
  (`commands.rs:3287-3290`); `api.ts:AgentsOverview` mirrors it. `DefaultAgentChip` draws
  `profile.model` only where that level is not `unsupported`, and appends the reason to the chip's
  title where it is.
- **FR-003**: `LaunchOptions` gains `models_absent: Option<String>` (`#[serde(default)]`): the
  adapter's own sentence for an empty `models`. Codex writes the `refresh_catalogue` failure
  sentence beside the cleared cache and, before discovery has run, "Codex's model catalogue is
  read during discovery, which has not run yet."; the local adapter writes the probe outcome
  sentence (`local/mod.rs:661, 667, 676`); Claude and ACP write `None` (a list that is never
  empty, and a declared `Unsupported`). `LaunchProfile` carries it. The composer draws, in the
  chip's slot: the overview's `model_selection.reason` where `unsupported`, else `models_absent`
  where the list is empty, else the picker. The modal's fallback at `LaunchModal.tsx:173` reads
  `models_absent` before today's generic sentence.
- **FR-004**: `Discovery` gains `presence: Presence` with arms `Observed`, `Absent` and
  `Unproven { reason }`, which is `Located` (`binaries.rs:87-98`) with the path removed so an
  endpoint can carry it: `OnPath` and `OnLoginPath` both become `Observed` (each resolves to an
  absolute path a spawn uses), `NotInstalled` becomes `Absent`, `Unproven` keeps its reason, and `checked_at: String` (RFC 3339 UTC, taken when the probe returned).
  Both are written in each adapter's `discover()` and in `discover_generic`
  (`registry.rs:350-374`); the compiler enumerates the constructors, and every UI fixture that
  builds a `Discovery` gains the two fields under `pnpm typecheck`. `available` stays for its
  readers. Settings draws "Checked HH:MM" as the row's first note; `LookAgain`'s notice counts
  the three arms (`strings.ts:1655-1658` become three counts). Nothing matches on note text.
- **FR-005**: A control with an empty list is hidden, never disabled; every absence is a sentence in its designed slot (table above).
- **Key Entities**: `LaunchChoice { value, label, note, efforts }` (`runtime.rs:513-529`);
  `LaunchOptions { models, efforts, modes, observed_termination, models_absent }`;
  `Presence { Observed | Absent | Unproven { reason } }`; `Discovery { ..., presence, checked_at }`.

Files: `crates/tervin-app/src/work.rs`, `crates/tervin-app/src/commands.rs`,
`crates/agent-runtime/src/{runtime.rs, registry.rs, claude/mod.rs, codex/runtime.rs,
local/mod.rs, acp/mod.rs}`, `ui/src/lib/api.ts`, `ui/src/components/LaunchModal.tsx`,
`ui/src/shell/DefaultAgentChip.tsx`, `ui/src/surfaces/terminal/{Composer.tsx, useComposer.ts}`,
`ui/src/surfaces/settings/{agents.tsx, terminal.tsx}`, `ui/src/lib/strings.ts`,
`docs/AGENTS.md:298-307` (false since `e91103d`: Codex and local endpoints do publish a list),
`docs/superpowers/TODO.md:295-314`.

Tests a reader can write from this text:

- `crates/tervin-app/tests/task_launch.rs`:
  `an_effort_the_model_does_not_offer_is_refused_before_anything_starts` and
  `the_effort_shown_in_the_preview_is_the_one_the_runtime_receives`, asserting on the
  `LaunchConfig` that `attempt_launch` hands its `start` closure (`work.rs:3806-3811`), which is
  the value the adapter is given. Not through the ACP peer the file drives at `:189`: ACP takes
  no effort, so that pipe cannot carry the claim. The Codex half (config to argv) is
  `effort_travels_as_the_config_override_the_cli_itself_uses` below.
  `located_keeps_unproven_distinct_from_not_installed_on_the_preview_wire` (`:657`) stays.
- `crates/agent-runtime/src/registry.rs`:
  `every_discovery_says_when_it_was_checked_and_which_of_three_answers_it_is`.
- `crates/agent-runtime/src/codex/runtime.rs`: `effort_travels_as_the_config_override_the_cli_itself_uses`
  (`:873`) and the per-model tests at `:991-993` stay; add
  `a_failed_catalogue_read_leaves_its_sentence_where_the_picker_would_be`.
- `ui/src/components/launchmodal.dom.test.tsx`:
  `an_effort_picker_offers_only_the_chosen_models_levels_and_none_for_a_model_without_them`;
  `a_runtime_that_publishes_no_model_list_says_so_rather_than_opening_an_empty_picker` (`:196`)
  asserts the adapter's own sentence.
- `ui/src/shell/shell.dom.test.tsx`: `omits_the_model_for_a_runtime_that_declared_it_cannot_choose_one`
  beside `:156-172`.
- `ui/src/surfaces/terminal/usecomposer.test.ts`:
  `states_the_runtimes_own_reason_for_an_empty_model_list_rather_than_nothing` beside `:188` and `:219`.
- `crates/tervin-app/tests/capability_surface.rs:689` keeps walking every declaration.

## Success Criteria

- **SC-001**: Both commands that build a `LaunchConfig`, `thread_start` (composer, triggers) and
  `task_launch` (Board), set `effort` where the model offers one, and only one offered.
- **SC-002**: No surface draws a model for a runtime that declared it cannot choose one; the top
  bar, the composer and the modal read one `model_selection` per runtime.
- **SC-003**: No model picker is ever empty: a list is a picker, an empty list is the adapter's
  sentence, a refusal is the adapter's reason.
- **SC-004**: Every `Discovery` row says when it was checked and which of three answers it holds,
  and "could not check" is never drawn as "not installed".

## Assumptions

- `codex debug models --bundled` keeps `slug`, `supported_reasoning_levels` and
  `default_reasoning_level` (observed on 0.163.0; the shape is not a contract, `choosing-a-cli-and-a-model.md:177-178`).
- The Codex app-server (spec 027) carries `LaunchConfig.effort` as `turn/start.effort` and the
  per-model list keeps coming from `debug models --bundled` until `model/list` is observed to carry
  efforts. Muse (spec 003) fills `LaunchChoice.efforts` from `ModelCatalogEntry.variants` and sends
  `turn/start.reasoningEffort`; nothing in this spec is host-specific.
- A `Partial` `model_selection` draws the model with its note; only `Unsupported` withholds it.

## Changes outside this repository

None.

## Decisions for the owner

- The effort row is a design gap: the design has no effort control, and this spec composes one at
  the Model row's geometry (D:424-426) between Model and Agent role. Draw it in Claude Design or
  ratify the composed form; the spec builds it either way.
