# Feature Specification: Deterministic agent routing

**Feature Branch**: `002-agent-routing`
**Created**: 2026-11-03
**Status**: Draft
**Input**: `~/Downloads/local-cli-agent-router-spec.md` (the `aroute` brief), adapted: the brief says "Do not build a terminal" (`:7`) and Tervin is one, so the router is a decision Tervin makes before a launch, plus one shell verb. Rewritten 2026-11-03 against the tree at `4a5c3a9`.

## Context

Every fact below is true of the tree at `4a5c3a9`; the brief is quoted where a requirement comes from it.

- **The brief.** Agent-level routing over Claude Code, Codex and Muse Code (`:5`, `:35`). Precedence: "Explicit `--agent` override", "First matching configured rule", "Configured default agent" (`:75-79`). Keywords match case-insensitively, any keyword in a rule, rules top to bottom; an explicit category matches rule categories (`:81`). An unavailable selection stops with an actionable error and never substitutes (`:83`). Nine suggested categories (`:85-95`). "Routing assignments are my preferences, not claims that a particular agent is objectively best" (`:97`). Repository configuration "requires explicit trust", may define rules, and "must not silently change executable paths, inject environment variables, enable external services, enable content logging, change permission behavior, or run commands" (`:141-143`). History is metadata, no prompts or transcripts (`:247-257`); "Ratings must not automatically change routing rules" (`:261`); a process exit "does not prove the coding task is correct" (`:243`). Verbs `history`, `show <id>`, `rate <id> good|wrong-agent|failed`, `delete <id>`, `history --clear` (`:48-54`); empty tasks rejected (`:57`).
- **Nothing routes today.** `git grep -i routing` over `crates` and `ui/src` hits comments only (`crates/tervin-app/src/commands.rs:6515`, `ui/src/lib/filedrop.ts:68`). The composer's `"route"` (`ui/src/surfaces/terminal/useComposer.ts:1037`, `:1066`) is the design's Agent/Terminal switch (D:707-711), not agent choice.
- **Discovery is one implementation.** `tervin_core::binaries::locate` returns `Located` (`crates/tervin-core/src/binaries.rs:87-98`): `OnPath`, `OnLoginPath`, `NotInstalled` (`:94`), `Unproven { reason }` (`:97`); `ABSENCE_NOT_ESTABLISHED` (`:111`) is the clause an `Unproven` carries. The launch preview already calls it per profile (`crates/tervin-app/src/work.rs:3594`) and stops on a profile with no path (`:3676-3681`).
- **Profiles are the user's agent config.** `agents.toml` in `config_dir()` (`crates/agent-runtime/src/profile.rs:394-396`; `crates/tervin-core/src/paths.rs:17-21`): `ProfileConfig { default_profile, profiles, endpoints }` (`profile.rs:379-389`); `AgentProfile { id, name, runtime_id, binary, endpoint, args, env, secrets_from_env, model, permission_mode, badge, sensitive }` (`:93-145`). Loaded at startup (`:406-414`), reloaded while running (`crates/tervin-app/src/config_watch.rs:1`), written from Settings (`commands::agents_save_profiles`, `crates/tervin-app/src/lib.rs:1131`). A malformed file is reported, not replaced (`profile.rs:400-402`).
- **Runtime ids are the registry's.** `claude-code` (`profile.rs:153`), `codex` (`crates/agent-runtime/src/registry.rs:144`), one `<name>-acp` per ACP agent, one `local-<port>` per built-in endpoint (`local-1234`, `local-11434`, `local-8000`, `local-8080`, `crates/agent-runtime/src/local/mod.rs:123-142`) and one `<slug>-model` per endpoint the user added (`:146-157`, `:259`); spec 003 registers Muse. Whether a runtime's actions are gated or observed is each adapter's declaration (spec 003 for Muse, spec 027 for Codex); routing changes none of it.
- **Two host routes pick a profile when none was named, and neither says why.** `preview_launch` takes `profiles.first()` (`work.rs:3573-3589`); `thread_start` takes `default_or_first()` (`commands.rs:4479-4481`; `crates/tervin-app/src/state.rs:1406-1411`). The preview's choice reaches the modal as `LaunchPreview.profile_id` (`work.rs:3420`, `:3750`; `ui/src/components/LaunchModal.tsx:131`, `:158`), and `LaunchDraft { task_id, profile_id, model, role_id, isolation, branch, base_branch, preview_id }` (`work.rs:3375-3384`) is what a change sends back. Launch from a Task is an integration test with real Git and in-memory stores (`crates/tervin-app/tests/task_launch.rs:1-26`).
- **A Task has `title` and `body`** (`crates/tervin-work/src/model.rs:149-151`) and no category; a Role has no agent field (`RoleDraft`, `ui/src/lib/api.ts:4705-4722`).
- **`.tervin/` members are an enum** with a location each, `Member { Workflow, Notebook, SavedCommands, Layout, Triggers }` (`crates/block-engine/src/workspace_dir.rs:128-146`); consent is to the directory's `digest` of the bytes shown (`:167-183`), recorded in the workspace database by `workspace_dir_consent` (`commands.rs:8030-8050`; `ui/src/lib/api.ts:3011-3019`); `no_route_here_writes_or_runs_anything` (`workspace_dir.rs:1785`) fails the build on a write or a spawn in that module.
- **The Ledger writes at two moments only**, a Block finishing or a gate refusing (`crates/tervin-app/src/ledger.rs:9-21`), and `Run`'s fields are inside the seal (`crates/block-engine/src/run.rs:242-289`). The board database is the file that is edited (`paths.rs:35-45`), `SCHEMA_VERSION` 5 (`crates/tervin-work/src/store.rs:53`), WAL (`:649`).
- **The CLI is one table**, `cli::SURFACE` (`crates/tervin-app/src/cli.rs:1-10`): `daemon`, `ctl`, `mcp`, `man`, `completions` (`:29-77`), exit codes `:86-96`; `crates/tervin-app/tests/man_and_completions.rs:1-20` drives the real binary and the real shells against it.
- **Dirty-tree awareness exists**: `RepoStatus.dirty` (`crates/git-service/src/model.rs:97`; `lib.rs:263`, `:341-343`, untracked files alone are not dirty).
- **A failed launch may still have started a Thread**; the modal says so and asks for a new preview (`LaunchModal.tsx:37-38`, `:117-123`); `task_launch` registers the Thread either way (`work.rs:4047-4089`).
- Insights is unbuilt (`ui/src/components/UnbuiltSurface.tsx:54-57`) and belongs to spec 011.
- **Constitution IV applies twice**: one board schema step (the next free `SCHEMA_VERSION` when it lands) and one IPC command are added here; each needs a written plan and an adversarial review before code. The Ledger's seal is not touched.

## Design authority

- **The launch modal, D:414-456**, is where a route is shown. Its Model list rows carry the runtime as the note and the reason when a runtime is not ok (D:429; D:1493 `m.ok ? m.runtime : m.why`; fixture D:494-498, "codex not found on PATH"). Under the picker the runtime line reads "Runs on <runtime> at <path>" (D:433, D:1498-1499). The blocked reason sits left of the buttons (D:450; D:1518 "Pick a model to launch"). The card menu opens the modal with `model: null` (D:826).
- **The route sentence has no slot: a design gap.** It is composed as one more line in D:433's style (mono 11px, `--mut`) directly beneath the runtime line, and flagged for the owner to draw. The line is absent when the preview holds no decision, which happens only when no profile exists, and then D:450 carries `no_profile`'s sentence.
- **Pre-selection is data, not pixels.** The modal opens with the routed profile's row selected and the model that profile names (`work.rs:3630-3634`); where the runtime publishes no list and the profile names no model, the slot shows the design's empty state (D:1518). The design's fixture opens on `model: null` (D:826); the difference is listed for the owner.
- **The default agent is the top-bar chip, D:68** ("Default agent and model for a new launch"; D:655-656 "apply to the next launch"). The brief's "configured default agent" is that chip's profile, `ProfileConfig.default_profile`, resolved by `default_or_first()`. No new control.
- **The composer, D:256-263**, keeps its Agent/Terminal switch (D:707-711; D:1305). A Thread started from the composer with no profile named uses the chip's default, which is the claim D:656 makes; routing never decides silently where no sentence can be shown first.
- **Settings is ten panels, D:1420-1470**, none of them Routing: a design gap. The rules row is composed from the Policy panel's own pattern (D:1462-1463: mono path, a sub-line, "Open in editor") and sits in that panel: main `agents.toml` abbreviated, sub "N rules, default <runtime display name>" or the parser's error verbatim, action `open_path` (`lib.rs:1238`). A repository's `routing.toml` is drawn where every `.tervin/` member is, in the directory listing, with the directory's digest consent.
- **The dock inspector rows, D:905-915** (Runtime, Tokens, Finish reason, Elapsed, Cost, Isolation), gain a `Route` row holding the sentence, and after the Thread ends the rating as a three-way `Segmented` (the primitive `LaunchModal.tsx:12` imports): a design gap flagged for the owner; spec 010 owns the sheet's layout.
- Thread rows on Agents and Overview (`threadRow`, D:1278-1286) draw the runtime tag and never the rule. Unchanged.

## User Scenarios & Testing

### User Story 1 - The launch modal says which agent and why (Priority: P1)

Opening Start agent run on a Task whose draft names no profile pre-selects a profile from the routing rules and shows one sentence beneath the runtime line: *"Codex, by rule `debugging` (keyword "failing")."*, *"Claude Code, the default: no rule matched."*, or, after the user picks another runtime, *"Claude Code, your choice. Rule `debugging` would have picked Codex."*

**Why this priority**: every other story records or repeats a decision this one makes.

**Independent Test**: `tests/task_launch.rs` fixture, `agents.toml` with three rules and profiles for `claude-code` and `codex`; `preview_launch` for the Task "Fix the failing auth tests" answers `profile_id` of the Codex profile and a `route` of rule `debugging`, keyword `failing`.

**Acceptance Scenarios**:

1. **Given** rules whose keywords do not occur in the title or body, **When** the preview is read, **Then** `route.rule` is `default`, the profile is the chip's, and the sentence says the default was used.
2. **Given** a routed Codex, **When** the user selects a Claude profile and the preview is re-read, **Then** the launch runs Claude, `route.rule` is `explicit`, `route.overridden` is `debugging`, and the sentence names both.
3. **Given** the routed runtime's profile is `NotInstalled` or `Unproven`, or its runtime has not observed termination and the preview carries its `lifecycle_unmet` (`work.rs:3364-3371`, `:3595`; a built-in `local-<port>` is the common case), **When** the preview is read, **Then** `launch_unmet` is that profile's own sentence (`work.rs:3676-3681`), the sentence still names the rule, and no other profile is selected in its place.
4. **Given** the same title, body, rules, default and availability, **When** the preview is read twice, **Then** both decisions are equal.
5. **Given** a rule naming a runtime no profile runs, **When** the preview is read, **Then** the rule is skipped, the next rule or the default applies, and `route.warnings` names the rule and the runtime.

### User Story 2 - A repository's rules need consent and can only add rules (Priority: P2)

A repository may commit `.tervin/routing.toml`. It is listed with the rest of `.tervin/`, takes effect only after the directory's digest is consented to, and precedes the user's rules in the order the brief gives (`:141`).

**Independent Test**: a temporary repository with `.tervin/routing.toml` holding one rule; before consent the preview routes by the user's rules and the listing shows the file; after `workspace_dir_consent(true, digest)` the preview routes by the repository's rule and the sentence says `repository rule`.

**Acceptance Scenarios**:

1. **Given** the file holds any top-level key but `rule`, or a rule carries a key other than `id`, `categories`, `keywords`, `agent`, `enabled`, **When** the directory is read, **Then** the whole file is a `Problem` naming the key and no rule from it applies.
2. **Given** consent was recorded and the file then changed, **When** the preview is read, **Then** the repository's rules do not apply and the listing asks again (`Consent::Stale`, `crates/tervin-app/src/state.rs:2009-2015`, which `read_consent` at `:2046` answers when the recorded digest is not the current one).
3. **Given** a repository rule names a profile id instead of a runtime id, **When** read, **Then** it selects nothing: `agent` is compared with runtime ids only, so the rule is skipped and the preview's warning names it and the id. A profile carries `binary`, `env` and `permission_mode`, which a cloned file may not choose (Constitution III). (Amended 2026-11-19 after IPC review round 2: "refused" had read as a file `Problem`, which `block-engine` cannot decide without the person's profiles.)

### User Story 3 - `tervin route` from any shell (Priority: P2)

`tervin route "Implement pagination"` prints the agent, the rule and reason, the directory, the binary's `Located` answer and the warnings, and starts nothing. `tervin route --run "..."` launches the chosen CLI in the current directory with inherited stdio, the way `aroute` would have, and records the run. `--agent <runtime-id>` and `--category <name>` are the brief's overrides. No running Tervin is needed: the verb reads `agents.toml`, the workspace database for `.tervin/` consent and the board database for history.

**Independent Test**: fake `claude`, `codex` and `muse` executables on a temporary `PATH` record argv, cwd and stdin; `tervin route --run` reaches the routed one with the task as one argv element or on stdin and never through a shell; a fake that traps `INT` and sleeps is interrupted with Ctrl-C and the history row records the signal.

**Acceptance Scenarios**:

1. **Given** no task text or whitespace only, **When** `tervin route` runs, **Then** it exits `EXIT_USAGE` (`cli.rs:90`) and launches nothing.
2. **Given** `--agent muse` and no `muse` on either PATH, **When** run, **Then** it exits `EXIT_FAILED` with that runtime's `Located` sentence and does not launch another.
3. **Given** a dirty working tree, **When** previewing, **Then** the warning names the count of changed files; outside a Git repository the warning is replaced by "not a Git repository" and the route still prints.
4. **Given** `--run` in a Tervin pane, **Then** the pane sees a bare agent process, which is observed and not gated, and the history row's `source` is `shell`.

### User Story 4 - Route history and ratings as evidence (Priority: P3)

Every decision that launched something is a `RouteRecord`; a person may rate it afterwards from the inspector's `Route` row or `tervin route rate`. Nothing changes a rule from a rating.

**Independent Test**: launch a Task, rate its route `wrong-agent`, read `routes` for the project: one row with the rating and no column holding task text; the rules file is byte-identical.

**Acceptance Scenarios**:

1. **Given** `tervin route history --clear` without `--yes`, **When** run, **Then** it asks and deletes nothing until answered.
2. **Given** a Thread whose runtime declares `observed_termination` anything but `Supported` (`work.rs:3364-3371`), **When** it ends, **Then** `ended_at` and `exit` stay null and `show` prints "exit not observed".

### Edge Cases

- Keyword matching is whole-word after Unicode lowercasing (`str::to_lowercase`), over the title then the body; "test" does not match "latest". Full case folding is not claimed: "STRASSE" does not match "Straße" (narrowed 2026-11-19, IPC review round 2). A word is a run of characters `char::is_alphanumeric` accepts, and a combining mark is not one, so text in decomposed form can split a word ("e" matches "e\u{0301}tage"); normalisation is not claimed (narrowed after IPC review round 3). The first keyword in rule order that hits is the one the sentence names, by its words.
- A rule with categories and no keywords can only fire from `--category`; the window has no category control.
- Two rules with one id, in either file: that file is refused with the id named.
- `explicit` is a different runtime, not a different profile of the routed runtime.
- Supervised runs (spec 012) launch Tasks through the same preview, so each launch carries its own sentence; a Role carries no agent, and spec 012 decides whether it should.
- Arena launches (spec 031) route each candidate separately and record N rows.

## Requirements

### Functional Requirements

- **FR-001**: `agent_runtime::routing::route(input) -> RouteDecision` MUST be a pure function of (title, body, explicit category, explicit runtime id, rules in precedence order, default runtime id, candidates with `Located`), with no I/O, and MUST be named in `docs/ARCHITECTURE.md` in the same commit (`docs.cratemap.test.ts`).
- **FR-002**: Rules MUST live in `agents.toml` as `[[routing.rule]]` with `id`, `categories`, `keywords`, `agent` (a runtime id), `enabled`; there is no `default` key, the default is `default_profile`'s runtime. Parse errors MUST be reported as `profile.rs:400-402` reports them, with the Policy row showing the sentence.
- **FR-003**: `preview_launch` MUST call `route` when the draft names no profile, select the first profile of the routed runtime (`default_profile` first if it runs that runtime), and carry `RouteDecision` on `LaunchPreview`; the modal renders it and invents nothing. `thread_start` with no profile MUST keep the default profile and record `rule: default`. No code in `ui/src` chooses a runtime.
- **FR-004**: An explicit choice MUST always win, and an explicit or routed runtime whose binary is `NotInstalled` or `Unproven` MUST stop with that profile's own `Located` sentence; `Unproven` is never collapsed into absent.
- **FR-005**: Once a Thread has started, Tervin MUST NOT compose a second `LaunchConfig` for its Task without a new `task_launch` from the user; the card keeps the problem it was left with.
- **FR-006**: `.tervin/routing.toml` MUST be `Member::Routing` in `workspace_dir.rs`, parsed under the no-write guard, applied only while the directory's recorded digest equals the current one, rules only.
- **FR-007**: `RouteRecord` MUST be a `routes` table in the board database (`store.rs` step 6): id, project_root, source (`window | shell`), thread_id, task_id, runtime_id, profile_id, version, rule (`default | explicit | rule:<id> | repository rule:<id>`), overridden_rule, matched, cwd, dirty_at_start, started_at, ended_at, exit_code, signal, rating, rated_at. No column holds prompt or task text. One IPC command, `route_rate(thread_id, rating)`, with an `invoke()` caller (`ipc.registered.test.ts`).
- **FR-008**: `route` MUST enter `cli::SURFACE` so usage, `tervin(1)` and the completions render it; `--run` MUST launch with the absolute path `binaries` resolved, pass the task as one argv element or on stdin per the adapter's documented form, ignore `SIGINT` while the child runs so the child receives it, record the child's status, and print nothing over the agent's own interface.
- **FR-009**: Routing MUST cover every registered runtime with one vocabulary: `claude-code`, `codex`, Muse's id from spec 003 (`muse`), every `<name>-acp`, every built-in `local-<port>` and every `<slug>-model`.
- **FR-010**: A rating MUST change nothing but its own row, and the sentence MUST never say an agent is better, only which rule or choice picked it (Constitution VI).

### Key Entities

- **RoutingRule**: id, categories, keywords, agent (runtime id), enabled, source (`user | repository`).
- **RouteDecision**: runtime_id, profile_id, rule (`default | explicit | rule:<id> | repository rule:<id>`), overridden_rule, matched (keyword or category), sentence, warnings.
- **RouteRecord**: the `routes` row above.

## Success Criteria

- **SC-001**: Every launch from the modal shows the sentence, and `route` is reproducible from its inputs alone: a unit test over a fixture rules table asserts equality of two calls and one decision per acceptance scenario of US1.
- **SC-002**: The brief's acceptance list (`:322-340`) is met item for item except "Runs inside my existing terminal without a GUI", which `tervin route` meets and the modal does not need to.
- **SC-003**: A new `crates/tervin-app/tests/route_from_a_shell.rs` drives the real `tervin` binary (`env!("CARGO_BIN_EXE_tervin")`, `man_and_completions.rs:26-28`) against fake executables on a temporary `PATH`, covering all three CLIs and the interrupt path; the real agent binaries are never run by the suite. The brief's "documents verified real CLI versions" (`:340`) is met by `docs/AGENTS.md` naming the `--version` of each real CLI the argv form was checked against by hand, with the date.
- **SC-004**: A repository routing file with a forbidden key, a profile id, or a changed digest routes nothing, asserted on a real temporary repository.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` pass with the new module named in `docs/ARCHITECTURE.md`, the command in `ipc.registered.test.ts`'s reach, and the word in the manual.

## Assumptions

- Defaults ship with no rules; the default runtime is whatever the chip's profile runs. Tervin ships no ranking of agents.
- Keyword matching only; no model classifies a task (the brief excludes it, Constitution III forbids sending the text).
- Routing explains a launch; it does not change what a host's gate covers. Codex through `codex exec` stays observed until spec 027; Muse's gate is spec 003's.
- The brief's `aroute init` and `doctor` are not built: rules are written in `agents.toml` with the user's editor, and discovery is Settings' existing runtime list.
- Insights' "routes by rule" count is spec 011's reader over the `routes` table; this spec writes the rows and nothing on that surface.

## Changes outside this repository

None. The brief is read, not changed.

## Decisions for the owner

1. The rules row sits in the Policy panel (D:1462-1463 pattern). The Context panel (D:1451-1455) is the alternative; neither is drawn today.
2. Repository rules precede the user's, as the brief orders (`:141`). The reverse is one line to change. [NEEDS CLARIFICATION: keep the brief's order?]
3. The modal opens pre-filled with the routed profile and its model; the design's fixture opens on `model: null` (D:826).
4. Two design gaps to draw in Claude Design: the route line under D:433, and the `Route` inspector row with its rating control under D:915.
