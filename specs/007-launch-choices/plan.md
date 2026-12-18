# Implementation Plan: Model and effort at every launch

**Branch**: `007-launch-choices` | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/007-launch-choices/spec.md`, read against the
working tree of `v3-p4-models` on 2026-11-14. Findings are in [research.md](research.md).

## Summary

Four defects, none of them built yet. The runtime side is nearly all in place: `LaunchConfig.effort`
exists, Codex and Claude both send it, per-model efforts already reach the launch modal, and every
adapter already computes the three-way answer this spec wants typed. What is missing is four
additive fields on values that cross IPC, and the interface that reads them.

1. `LaunchDraft` and `LaunchPreview` gain `effort`, `LaunchProfile` gains the runtime-wide
   `efforts`, `preview_launch` refuses an effort the model does not offer, and `attempt_launch`
   sets `config.effort` beside `config.model`. The modal gains an Effort row.
2. `AgentsOverview` gains `model_selection` per runtime, and the default-agent chip omits the
   model where that is `unsupported`.
3. `LaunchOptions` gains `models_absent`, the adapter's own sentence for an empty model list, and
   the composer and the modal draw it where the picker would be.
4. `Discovery` gains `presence` (three arms) and `checked_at`, and Settings draws the time and
   counts the three arms.
5. (Round 1, 2026-11-15) The host checks a model and an effort against the runtime's current
   list at every launch door: the Board's preview and its submit, the composer's `thread_start`
   and the handoff's launch; a model the profile names passes without being listed (round 2).
   See "Round 1 amendments" and "Round 2 amendments" under the review gate.

No new crate, module, dependency, Tauri command, SQLite column or capability row. Every wire
change is an added field on an existing command's payload, which is why one written review gate
(below) precedes all four.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript and React 19 for the UI.

**Primary Dependencies**: none new. `chrono` is already in `crates/agent-runtime/Cargo.toml:20`
and supplies `checked_at`.

**Storage**: none. The board's SQLite file (`tervin-work`, schema 5) and the workspace's
(`block-engine`) are not touched. The sealed `Run` row records no model and no effort
(`attempt_launch`, `crates/tervin-app/src/work.rs:3831-3857`), so no seal changes.

**Testing**: `cargo test --workspace --no-fail-fast`; `pnpm exec vitest run --maxWorkers=4`;
`pnpm lint`; `pnpm typecheck`. Real things used: a temporary Git repository and a real board
store (`crates/tervin-app/tests/task_launch.rs`), a Python JSON-RPC peer over a real pipe
(`crates/agent-runtime/tests/codex_app_server.rs`), a hand-written HTTP server and a real refused
or stalled socket (`crates/agent-runtime/tests/local_model.rs`), a fake `codex` script in a
temporary directory (`codex/runtime.rs` tests), and the registry `AppState` builds
(`crates/tervin-app/tests/capability_surface.rs`). UI tests run under jsdom against the real
components.

**Target Platform**: macOS.

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Constraints**: the honesty rule (no control over an empty list, no model drawn that will not be
sent, "could not check" never read as "not installed", nothing matched on note text);
`LaunchConfig.env` and the picker rules are untouched; a launch composes a `LaunchConfig` and
never writes to a pane.

**Scale/Scope**: 9 Rust files and 9 UI source files edited, 8 test files edited, 3 documents.
The largest single edit is the modal's Effort row.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | No capability level changes. `model_selection` in the overview is a copy of each adapter's own declaration, so nothing is upgraded on configuration. An empty list is a sentence from the adapter that owns the list. `Unproven` keeps its reason. `checked_at` is taken when the probe returned and is never cached. |
| II Real-thing testing | Pass | See Testing above. One thing cannot be driven in a test: `Located::Unproven` from a login shell that does not answer. The mapping is tested on the type and the end-to-end case is a written manual step (T028). |
| III Consent | Pass | Nothing new is sent anywhere. An effort is a launch flag the user chose in a control. |
| IV Gate integrity | Pass with required review | No policy, approval, audit, seal, schema or hook changes. Four commands' payloads gain fields. T002 writes the gate and requests an adversarial Codex review before T009, T014, T018 and T023. |
| V Out-of-process | Pass | Unchanged. |
| VI Host neutrality | Pass | `tervin-app` reads `LaunchChoice.efforts`, `LaunchOptions` and `capabilities()` and names no runtime. Each sentence is written in the adapter that knows it. |
| VII One list | Pass | The effort list is the adapter's; the modal reads the same rule `ThreadPanel` reads. One `model_selection` per runtime feeds the chip, the composer and the modal. |
| VIII Smallest change | Pass | Fields on existing types; `Presence` lives beside `Discovery` in `runtime.rs` (no new module, so `docs.cratemap.test.ts` is not engaged); the existing Codex failure test is extended instead of duplicated. |

## Story status against the tree

| Story | Status | Evidence |
|---|---|---|
| US1 Effort on a Board launch | Unbuilt on the Board path. Built below it. | `rg effort crates/tervin-app/src/work.rs crates/tervin-work/src` is empty. `LaunchConfig.effort` exists (`runtime.rs:251`); Claude sends `--effort` (`claude/mod.rs:427`); Codex exec sends `-c model_reasoning_effort=` (`codex/runtime.rs:564-573`, test `:983`); Codex app-server sends `config.model_reasoning_effort` on `thread/start` (`codex/app_server.rs:559-560`, no test). Per-model efforts already reach the modal in `LaunchProfile.models[].efforts`. |
| US2 Nothing drawn that will not be sent | Unbuilt. The adapter half was already right. | ACP declares `Unsupported` with the reason (`acp/mod.rs:250`), offers no models (`:622-627`) and reads `config.model` nowhere. `DefaultAgentChip.tsx:93-100` draws `profile.model` for any profile. `AgentsOverview` has no `model_selection` (`commands.rs:3322-3352`). |
| US3 An empty list says why | Unbuilt. | No `models_absent` anywhere. `Composer.tsx:257-276` draws nothing for an empty list at `supported`. The modal's branch exists (`LaunchModal.tsx:169-173`) and reads `profile.note`. The Codex failure sentence exists and reaches only `Discovery.notes` (`codex/runtime.rs:86-88`, `:311-313`). |
| US4 "Could not check" is a type | Unbuilt. | `Discovery` is `available: bool` plus notes (`runtime.rs:143-154`). `Located` and `ProbeOutcome` already hold the three answers. |

Already built and given no task: the Codex catalogue and per-model efforts, the local adapter's
observed list, `session_metadata` no longer reporting a requested model, the composer's effort
path through `thread_start`, and the profile switch clearing the effort in the store. One piece
of existing behaviour has no test and gets one (T004).

## Spec claims checked against the tree

Every file and line the spec cites was re-read. All line numbers have moved; the table is
research.md R1. What is wrong beyond a moved line:

1. **US1's Independent Test cannot be run as written for Codex.** It says the spawned
   `codex exec` argv carries `-c model_reasoning_effort=high` and to check with `ps -o args`.
   Since spec 027 landed, a Board launch spawns `codex app-server` and the effort is a JSON-RPC
   parameter on `thread/start`; `ps` shows no effort. The exec argv is used only for
   `permission_mode: "exec"` or when `initialize` is not answered (research.md R2). The
   automated claim is split in two: `LaunchConfig.effort` out of `attempt_launch` (T008), and
   `LaunchConfig.effort` onto the pipe (T004). The manual step uses a profile with
   `permission_mode = "exec"` (T028).
2. **The Assumptions say the app-server carries effort as `turn/start.effort`.** The tree sends
   it once, on `thread/start`, as `config.model_reasoning_effort`. Nothing in this plan depends
   on which; T004 pins what is built.
3. **`task_launch` does not set `config.model`.** `attempt_launch` does (`work.rs:3937`), and
   that is where `config.effort` goes. This is also the function the test drives, so the spec's
   test description is right and its prose is not.
4. **`a_failed_catalogue_read_leaves_its_sentence_where_the_picker_would_be` would duplicate an
   existing test.** `a_failed_catalogue_refresh_explains_itself_and_removes_stale_choices`
   (`codex/runtime.rs:1247`) already drives three failure modes through a fake `codex`. T016
   extends it.
5. **The chip's test belongs in `ui/src/shell/agentchip.dom.test.tsx`**, which the spec does not
   mention, and not in `shell.dom.test.tsx`.
6. **The modal has no "Agent role" row.** The row is labelled "Role recorded on the Task"
   (`LaunchModal.tsx:180`). The Effort row goes between Model and that row.
7. **"`presence` is derived from the `Located` arm" is incomplete.** Codex and Claude both treat
   a binary that answered `--version` as installed whatever the search concluded
   (`codex/runtime.rs:315-324`, `claude/mod.rs:709-717`). Deriving `presence` from `Located`
   alone would say `Absent` or `Unproven` for a binary that just ran. The rule this plan builds
   is in research.md R3.
8. **FR-003 gives a "discovery has not run yet" sentence for Codex only.** The local adapter is
   also at `model_selection: Supported` with an empty list before its first probe
   (`local/mod.rs:774-793`). SC-003 ("no model picker is ever empty") requires a sentence there
   too; T018 adds one.
9. **FR-004 says the Look again strings "become three counts".** Today there are two strings,
   `found` (with the answered runtimes' names) and `foundNone` (`strings.ts:1700-1703`). T025
   replaces both with one three-count sentence and keeps the names.
10. `docs/AGENTS.md:298-307` is `:314-324`; `docs/superpowers/TODO.md:295-314` is `:337-375`.

## Decisions this plan makes where the spec is silent

- **Wire shape of `Presence`**: `#[serde(tag = "kind", rename_all = "snake_case")]`, giving
  `{"kind":"observed"}`, `{"kind":"absent"}` and `{"kind":"unproven","reason":"..."}`. The UI
  type is the same union.
- **Effort rule, one sentence, used by host and modal**: the offered list is the chosen model
  row's `efforts` when that is non-empty, otherwise the profile's runtime-wide `efforts`. An
  empty string is no effort. A non-empty effort absent from the offered list is refused. A model
  row added as "Configured in this profile" carries no efforts, so on Codex it offers none and
  the row is hidden. Round 1: the host's copy of the rule is written once, as
  `LaunchOptions::choice_refusal`, and every launch door calls it (amendments 1 and 2 below).
- **`checked_at`** is `chrono::Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)`, taken
  after the adapter's last probe returned and before the `Discovery` is built.
- **`model_selection` and the two `Discovery` fields are required in the TypeScript types**, so
  `pnpm typecheck` enumerates every fixture, as the spec asks for `Discovery`.
- **The Settings dot** (superseded in round 1, amendment 5): it is read from the pair
  (`presence`, `available`), never from one field alone, so a row that could not be checked is
  not labelled as having no binary and a found row that is not ready is not labelled absent.

## Review gate: four payloads gain fields

Constitution IV and CLAUDE.md require a written plan and an adversarial Codex review before a
change to the IPC command surface in `tervin-app`. No command is added, removed or renamed in
`generate_handler!` (`crates/tervin-app/src/lib.rs:1089`), so `ipc.registered.test.ts` is not
engaged. Four registered commands change what they carry:

| Command | Direction | Added | Task |
|---|---|---|---|
| `launch_preview`, `task_launch` (`work.rs:4010`, `:4050`) | in | `LaunchDraft.effort: Option<String>` | T009 |
| `launch_preview` | out | `LaunchPreview.effort: Option<String>`, `LaunchProfile.efforts: Vec<LaunchChoice>` | T009 |
| `agents_overview` (`commands.rs:3364`) | out | `AgentsOverview.model_selection: BTreeMap<String, CapabilityLevel>` | T014 |
| `agents_overview`, `launch_preview` | out | `LaunchOptions.models_absent: Option<String>`, `LaunchProfile.models_absent: Option<String>` | T018 |
| `agents_discovery` (`commands.rs:3402`) | out | `Discovery.presence: Presence`, `Discovery.checked_at: String` | T023 |
| `thread_start`, `thread_handoff_send` (`lib.rs:1144`, `:1151`) | in | Round 1: no field; a model or effort the runtime does not offer is refused before anything starts | T029 |

### Round 1 amendments (2026-11-15)

Round 1 returned NO-GO on this gate (`docs/superpowers/plans/2026-11-15-wave1-review-round1.md`)
and ruled that nothing here needs an architectural change. The design changes below are what
`review-gate.md` now proposes; its "Round 1 findings and answers" maps each finding to one of
them.

1. **Submit-time revalidation.** `attempt_launch` takes the runtime's current `LaunchOptions`
   (one `launch_options()` call, read in `task_launch`) and refuses, with `stale_preview` and
   before any claim, worktree, fetch or Ledger row, a model or effort that snapshot no longer
   offers. It never substitutes. `lifecycle_refusal` moves into the same check, on the same
   snapshot.
2. **Every launch door.** The membership rule is one method on the adapter's data,
   `LaunchOptions::choice_refusal(configured_model, model, effort)`, in `agent-runtime`. The
   Board's preview and submit call it; `resolve_launch` calls it for `thread_start` and for
   `thread_handoff_send`'s launch target, before a worktree, a process or a taken packet. The
   composer may still launch with no model (the CLI's default); only a named model or effort is
   checked.
3. **One model-list state.** Codex's catalogue and the local adapter's observed list become one
   `ModelList` (`NotRead`, `Reading`, `Read`, `Failed`) with a generation counter, behind one
   lock. `launch_options()` derives `models` and `models_absent` from one read. A refresh in
   flight shows an empty list with a "being read" sentence; of two overlapping refreshes, the one
   started last wins.
4. **Effort token syntax at the adapter boundary.** `^[a-z][a-z0-9_-]{0,31}$`, excluding `true`,
   `false`, `inf` and `nan`. `parse_catalogue` refuses a catalogue offering a level outside it;
   each argument builder refuses to send one.
5. **"Found", not "answered".** `Presence::Observed` is described, in the doc comment and in
   every string the window draws, as found (located, spawned, or an endpoint that answered). The
   Settings dot reads the pair (`presence`, `available`), with `available` implying `Observed`
   held by a test. Look again counts found, not found and could not be checked.
6. **An endpoint is displayed by its origin.** Every sentence, `Discovery.path`, `Presence`
   reason and model-row note names a configured endpoint by `identify::origin_of`
   (`scheme://host[:port]`); reqwest's errors are rendered `without_url()`; the HTTP-status
   reason names the origin. What may be configured does not change.

### Round 2 amendments (2026-11-16)

Round 2 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round2.md`) on two
points and ruled that neither needs an architectural change. `review-gate.md`'s "Round 2 findings
and answers" maps each to one of these:

1. **The display origin is the request parser's.** Amendment 6's `origin_of` split the string on
   `/`, `?` and `#`, so `https://host\key\<secret>/v1` kept its path in the "origin" while the
   request parser read the backslashes as path separators. `identify::display_origin` parses with
   `reqwest::Url` (the `url` crate reqwest already uses; no dependency added) and prints the tuple
   origin, `scheme://host[:port]`, or the constant "the configured address" when it cannot.
   `origin_of`, `authority_of` (which names an unidentified endpoint's row) and `port_of` are
   rebuilt on the same parse.
2. **The withdrawal rule, stated exactly.** Revalidation refuses a model that has neither current
   catalogue membership nor the retained profile's authorisation, and an effort the current
   options do not give that model. A model the profile names survives its withdrawal from the
   catalogue, and a test says so with a configured model.
3. **The quoting comment is corrected, not only recorded.** T030 rewrites the comment at
   `codex/runtime.rs:587-590` from Codex's upstream parser as read (not executed).
4. **Both submit-time checks are held together.** 007's catalogue check and 008's retained-Plan
   check both stay in `attempt_launch`, in that order; whichever of T009 and 008's T019 lands
   second writes the test that drives both.

### Round 3 amendments (2026-11-16)

Round 3 returned NO-GO (`docs/superpowers/plans/2026-11-16-wave1-review-round3.md`) on one input
and ruled that no architectural change is needed. `review-gate.md`'s "Round 3 findings and
answers" maps each row to one of these:

1. **Only an `http` or `https` URL is printed as an origin.** `blob:https://<secret>.invalid/v1`
   parses, and `url` derives a blob's origin from the URL in its path, so round 2's rule printed
   the configured path. `display_origin` now prints the tuple origin only when the parsed scheme is
   `http` or `https`, which is the condition reqwest applies before sending; every other scheme is
   "the configured address", and `origin_of`, `authority_of` and `port_of` share the condition.
2. **The promise is that URL components are removed.** Userinfo, path, query, fragment and every
   non-HTTP scheme; not credential detection, because a hostname can carry a token and is printed
   as where the request goes. The existing "answered on <authority>" note names the configured
   origin even when a redirect answered; 007 does not change it and the gate says so.

What the reviewer was asked to attack in round 1:

1. **The ticket.** `Launches::take` compares the submitted draft with the previewed one
   (`work.rs:3487-3493`). With `effort` in `LaunchDraft` (which derives `PartialEq` and
   `Default`), a launch whose effort differs from its preview is `stale_preview`. Is there any
   path where `attempt_launch` sends an effort the preview did not show? The plan's answer:
   `config.effort` is read from `prepared.view.effort`, the same retained view `config.model` is
   read from, and never from the draft.
2. **An older window.** A draft without `effort` deserialises to `None` (the struct is
   `Default` and the field is `Option`). A draft naming an effort the model does not offer is
   refused in `preview_launch` with `launch_unmet`, and `attempt_launch` refuses any prepared
   launch whose view carries `launch_unmet` (`work.rs:3820-3822`).
3. **Secrets.** `LaunchProfile` is the sanitised view ("env and secret values never cross this
   command", `work.rs:3389`). The added fields are adapter-written lists and sentences. The
   local adapter's sentences name the endpoint through `identify::without_credentials`
   (`local/mod.rs:623`); T018 must store the same scrubbed sentence and never the configured URL.
4. **Honesty.** `model_selection` is read from `a.capabilities().model_selection` in the same
   snapshot `tiers` is read from, with nothing spawned. Can a reader mistake the overview's copy
   for an observation? It is a declaration, as `tiers` is.
5. **`presence` against `available`.** Two fields now describe one probe. Can they contradict in
   a way a reader sees? Research R3 lists the four cases where they differ and why each is
   correct.
6. **Nothing on the rules, approvals, audit, seal, schema or hooks.** The reviewer confirms by
   reading the diff's file list.

T002 writes this section out as `specs/007-launch-choices/review-gate.md`, with the proposed
struct diffs, requests the review, and records findings and their resolution there. A finding
that needs an architectural change stops the feature.

## Open questions

- **Q1 (owner, from the spec's "Decisions for the owner")** The design draws no effort control.
  Draw the launch modal's Effort row in Claude Design, or ratify the composed form (the Model
  row's geometry, between Model and Role)? Default this plan builds: the composed form, using the
  Glow `Select` the Model row already uses. The spec has no inline `[NEEDS CLARIFICATION]`
  markers.

## Project Structure

### Documentation (this feature)

```text
specs/007-launch-choices/
├── spec.md
├── plan.md          # This file
├── research.md      # What the tree holds, with lines
├── review-gate.md   # Written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/
├── src/runtime.rs           # edit: Presence, Discovery.presence/checked_at, LaunchOptions.models_absent, LaunchOptions::choice_refusal
├── src/lib.rs               # edit: re-export Presence beside Discovery (:73)
├── src/registry.rs          # edit: discover_generic writes the two fields; one test
├── src/claude/mod.rs        # edit: discover writes the two fields; the effort token check in the argv builder
├── src/codex/runtime.rs     # edit: discover; ModelList state; the token check in parse_catalogue and turn_args
├── src/codex/app_server.rs  # edit: the token check where thread/start carries the effort
├── src/acp/mod.rs           # edit: discover writes the two fields
├── src/local/mod.rs         # edit: discover; ModelList state; every displayed address by origin_of
├── tests/codex_app_server.rs  # edit: one test for existing behaviour
└── tests/local_model.rs       # edit: presence and models_absent against real sockets

crates/tervin-app/
├── src/work.rs              # edit: LaunchDraft, LaunchProfile, LaunchPreview, preview_launch, attempt_launch
├── src/commands.rs          # edit: AgentsOverview.model_selection; resolve_launch checks model and effort
├── tests/task_launch.rs     # edit: effort tests, submit-time revalidation
├── tests/handoff_send_command.rs  # edit: the handoff door refuses before the packet is taken
└── tests/capability_surface.rs  # edit: two registry-wide claims

ui/src/
├── lib/api.ts                         # edit: mirror the six types
├── lib/strings.ts                     # edit: Look again counts, check time, the could-not-check label
├── components/LaunchModal.tsx         # edit: Effort row; models_absent before the generic sentence
├── shell/DefaultAgentChip.tsx         # edit: one condition and the title
├── surfaces/terminal/useComposer.ts   # edit: the absence sentence and the overview's refusal
├── surfaces/terminal/Composer.tsx     # edit: draw it in the reason slot
├── surfaces/settings/agents.tsx       # edit: "Checked HH:MM", the dot's label
└── surfaces/settings/terminal.tsx     # edit: LookAgain counts three arms

docs/AGENTS.md              # edit: the section at :314-343
docs/COMPONENTS.md          # edit: DefaultAgentChip entry (:1280)
docs/superpowers/TODO.md    # edit: the four open items at :356-375
```

**Structure Decision**: no file is created outside this directory. `Presence` sits beside
`Discovery` because an endpoint has to carry it and `tervin-core::binaries::Located` holds a path
an endpoint does not have.

## Complexity Tracking

No violations to justify.
