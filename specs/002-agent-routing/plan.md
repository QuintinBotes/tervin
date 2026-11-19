# Implementation Plan: Deterministic agent routing

**Branch**: `002-agent-routing` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/002-agent-routing/spec.md`, checked against the tree at `baa2418` (`wave-3-gate-reach`).

## Summary

Nothing routes today. This plan adds one pure function, `agent_runtime::routing::route`, that picks
a runtime from the Task's title and body, the user's rules in `agents.toml`, a consented repository
file, and the default profile, and returns the rule that chose it as a sentence. The launch preview
calls it when the draft names no profile and carries the decision to the modal, which draws it and
chooses nothing. A `tervin route` CLI verb runs the same function from any shell, and launches the
chosen CLI with `--run`. Every launch that routing explained is recorded as a `routes` row in the
board database, with no task text, and can be rated; a rating changes nothing but its row.

Two protected changes: a board schema step for `routes` and one new IPC command (`route_rate`), plus a
reshaped `launch_preview` reply (`LaunchPreview.route`). One `review-gate.md` covers all three and is
reviewed before their code (T004).

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the modal and the inspector row.

**Primary Dependencies**: none new. `toml` and `serde` are already in `agent-runtime`; Unicode case
folding uses `str::to_lowercase` plus a word-boundary scan written here (no new crate).

**Storage**: board schema step (the next free `SCHEMA_VERSION` when it lands; 6 today, but spec 012
and spec 030 also want one, and a shipped step is never edited), one table `routes`. No block-engine
change. The ledger's seal is not touched.

**Testing**: unit tests on the pure function; `crates/tervin-app/tests/task_launch.rs` (real board
file, real temporary repository, `preview_launch` called directly); a new
`crates/tervin-app/tests/route_from_a_shell.rs` driving the real `tervin` binary
(`env!("CARGO_BIN_EXE_tervin")`) against fake `claude` and `codex` scripts on a temporary `PATH`;
`pnpm exec vitest run --maxWorkers=4` for the modal.

**Constraints**: honesty (the sentence names a rule or a choice, never "best"); consent (a cloned
`.tervin/routing.toml` applies only after digest consent, may only name runtime ids, and may only add
rules); PATH resolution is `tervin_core::binaries` and `Unproven` is never collapsed into absent; no
task text is stored.

**Scale/Scope**: one new module (`routing.rs`, est. 400 lines with tests), one new CLI module, edits
to `work.rs`, `profile.rs`, `workspace_dir.rs`, `cli.rs`, `tervin-work/src/store.rs`, the modal and
two documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | The sentence says which rule or choice picked the runtime; a rule naming an unavailable runtime stops with that profile's `Located` sentence and substitutes nothing. |
| II Real-thing testing | Pass | Real board file and repository; the real `tervin` binary against fake CLIs on a temporary `PATH`; a real `SIGINT` to a fake that traps it. The real agent CLIs are never run by the suite. |
| III Consent | Pass | No task text leaves the machine or is stored; a repository file is data until its digest is consented to and may name runtime ids only, never a profile (a profile carries `binary`, `env`, `permission_mode`). |
| IV Gate integrity | Pass with required review | Board schema step, `route_rate`, and `LaunchPreview.route`: T004 writes `review-gate.md` and runs the review before T007, T008 and T019 to T022. Routing changes no gate; `tervin route --run` in a pane is a bare process, observed. |
| VII One list | Pass | Runtime ids are the registry's; `RouteDecision` is one type read by the preview, the CLI and the record. |
| VIII Smallest change | Pass | No new crate, no model call, no rules UI (rules are written in `agents.toml` with the user's editor). |

## Spec claims checked against the tree

Verified by symbol at `baa2418`: `tervin_core::binaries::Located` with `NotInstalled` and
`Unproven { reason }`, `ABSENCE_NOT_ESTABLISHED`; `AgentProfile` (12 fields) and `ProfileConfig`
in `crates/agent-runtime/src/profile.rs`, `load` and `read` reporting a parse error without replacing
the file; `agents_save_profiles` and `open_path` registered; `LaunchDraft` (8 fields) and
`LaunchPreview` in `crates/tervin-app/src/work.rs` with their mirrors in `ui/src/lib/api.ts`;
`lifecycle_refusal`; `task_launch` registering the Thread on a failed start; `workspace_dir_consent`,
`Consent::Stale`, `read_consent`; `no_route_here_writes_or_runs_anything`; `RepoStatus.dirty`;
board `SCHEMA_VERSION` 5 with WAL; `EXIT_USAGE` and `EXIT_FAILED` in `crates/tervin-app/src/cli.rs`;
`tests/man_and_completions.rs` driving the real binary; `tests/task_launch.rs` and its `Fixture`
helpers.

### Already built

None of US1 to US4 or FR-001 to FR-010. `git grep` for `RouteDecision`, `RoutingRule`, `RouteRecord`,
`route_rate`, `routing.toml` and `Member::Routing` finds nothing; "routing" occurs only in comments.

### Where the spec is wrong or stale

1. **The default agent is not `default_profile`.** The spec says the top-bar chip is
   `ProfileConfig.default_profile` resolved by `default_or_first()`. The chip
   (`ui/src/shell/DefaultAgentChip.tsx`) shows the store field `activeProfileId`, which starts from
   `agents.default_profile` and is changed in memory by `setActiveProfile` without writing
   `agents.toml`. The composer sends it as `profile_id` to `thread_start`, so `default_or_first()`
   is rarely reached; the launch modal never sends it at all (its draft starts as `{ taskId }`), so
   the chip and the modal can disagree today. Owner question Q1.
2. **FR-003's "No code in `ui/src` chooses a runtime" is already false**: the composer chooses, by
   sending the chip's profile. This plan keeps that as an explicit choice (recorded `explicit`) and
   adds no new UI choice.
3. **`preview_launch` ignores `default_profile` entirely**: it takes `profiles.first()` in file order.
   The fix belongs to US1 (T007, T008) regardless of rules.
4. **`default_or_first()` moved** to `crates/agent-runtime/src/profile.rs`; `AppState::profile()` calls it.
5. **Muse is not registered** (spec 003 has a spec only). FR-009's id `muse` is an assumption; this plan
   routes to whatever ids the registry holds and leaves Muse's `--run` argv to spec 003 (T027).
6. **Nine built-in `local-<port>` ids, not four** (`crates/agent-runtime/src/local/mod.rs`: 1234, 11434,
   8000, 8080, 1337, 4891, 5001, 5000, 4000). FR-009 is about the vocabulary, not the list, so nothing
   changes but the test fixture.
7. **Codex is gated now.** The Assumption "Codex through `codex exec` stays observed until spec 027"
   is stale: spec 027 runs Codex over `codex app-server` with Tervin's arbiter, and `exec` is the
   fallback. Routing still changes no gate.
8. **The Ledger writes at launch too.** `attempt_launch` appends a sealed Run per launch attempt, as
   well as the two moments `ledger.rs`'s header names. Routing does not touch the seal either way.
9. **`.tervin/` members include `Dockerfile`** (spec 008), so `Routing` is the seventh, not the sixth.
10. **`cli::SURFACE` holds `preview`** as well as the five the spec lists.
11. **`ProfileConfig` does not deny unknown fields**, so a `[[routing.rule]]` table written today is
    silently ignored. Once rules are parsed, a malformed rule must be a reported error, not a drop
    (FR-002).
12. **The modal's runtime line** reads `runtime_id · path · note`, not "Runs on X at Y". Under spec 048
    the modal is rebuilt on Dialog (048 T067), so the route line is drawn in that layout.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Route sentence under the runtime line; pre-selection | `LaunchModal` on Dialog (048 T067) | 4 |
| Rules row (path, count, parse error, "Open in editor") | Settings, Agent tools section beside the profiles (048 T089) | 6 |
| `routing.toml` in the `.tervin/` listing | `WorkspaceDirectory.tsx` (048 T096) | 7 |
| `Route` row and rating on a Thread | `ThreadPanel` (048 T097), opened from an Agents row | 7 |

The spec's "top-bar chip" no longer exists after 048 phase 2: its profile menu opens from the palette
and ⇧⌘P (048 T029), then from the pane header's agent slot (048 T041).

## Open questions

- **Q1** What is "the default" a route falls back to: `agents.toml`'s `default_profile`, or the
  window's active profile (the chip, held in memory)? Default: `default_profile`, because the CLI has
  no window and the decision must be reproducible from files alone; the composer's profile is recorded
  as an explicit choice. T028.
- **Q2 (spec Decision 2)** Repository rules before the user's, as the brief orders. Default: yes. T029.
- **Q3 (spec Decision 3)** The modal opens pre-filled with the routed profile and its model. Default: yes. T030.
- **Q4 (spec Decisions 1 and 4)** Where the rules row and the route line sit; 048's pack draws neither.
  Default: composed as the table above says, and listed in 048's `seen.md` as composed. T031.

## Project Structure

### Documentation (this feature)

```text
specs/002-agent-routing/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T004
└── tasks.md
```

### Source Code (repository root)

```text
crates/agent-runtime/src/routing.rs      # NEW: route(), RoutingRule, RouteDecision, the parser
crates/agent-runtime/src/profile.rs      # [[routing.rule]] in ProfileConfig
crates/agent-runtime/src/lib.rs          # pub mod routing
crates/block-engine/src/workspace_dir.rs # Member::Routing
crates/tervin-work/src/store.rs          # routes table, next schema step
crates/tervin-app/src/work.rs            # preview_launch calls route; LaunchPreview.route; record
crates/tervin-app/src/commands.rs        # thread_start records rule: default or explicit; route_rate
crates/tervin-app/src/cli.rs             # ROUTE in SURFACE
crates/tervin-app/src/route_cli.rs       # NEW: tervin route, --run, history, show, rate, delete
crates/tervin-app/tests/{task_launch,route_from_a_shell}.rs
ui/src/lib/api.ts, ui/src/components/LaunchModal.tsx, ui/src/components/ThreadPanel.tsx
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

No violations to justify.

## Protected surfaces (2026-11-19, against `42145c00`)

Written before their code, for the review CLAUDE.md requires. Two surfaces: the board schema
(the `routes` table and the store methods that write it) and the IPC command surface (one reply
reshaped, one reply gaining a count, two commands added). Brief A and brief B under
`docs/superpowers/plans/2026-11-19-002-review-brief-*.txt`; verdicts under `reviews/`.

What is already built and needs no review: `agent_runtime::routing::route` (T002, T003, `fba6df3a`),
a pure function with no I/O.

### Narrowed from the spec before review

Each narrowing takes a claim out rather than adding mechanism.

- **N1. The composer does not route, so it records nothing.** FR-003's "`thread_start` with no
  profile MUST record `rule: default`" is dropped: the composer always sends the chip's profile,
  and a row per composer Thread would count bookkeeping as routing. Rows are written where a route
  was decided: a launch from the modal and `tervin route --run`. T021's two composer tests go.
- **N2. A window launch never records an end.** `ended_at`, `exit_code` and `signal` stay null for
  every `source = window` row, and `show` says "exit not observed". A Thread's ending is not a
  process exit, and the brief says an exit proves nothing about the task (`:243`). Only
  `tervin route --run`, which waits on its own child, records an exit or a signal.
- **N3. No `version` column.** Nothing on either launch path reads a CLI's version without
  starting a process; a column that is nearly always null is not recorded.
- **N4. `--run` starts Claude Code and Codex only.** Their interactive argv takes the task as one
  element (`claude <task>`, `codex <task>`). Any other runtime is refused with a sentence: an ACP
  agent, a model endpoint and Muse (spec 003, unregistered) have no interactive CLI form this
  plan has checked.

### A. The board schema: `routes`

1. **One table, in the batch, and no `UPGRADES` entry.** A new table is one more `CREATE TABLE IF
   NOT EXISTS`, which `UPGRADES`' own comment says needs no step. `SCHEMA_VERSION` rises to **the
   next free number at merge time** (6 on this branch while neither spec 001 nor 032 has landed a
   step; the coordinating session renumbers on merge, and the number is never shared with another
   spec's step). The rise is what makes a file stamped 5 run the batch at all, since `migrate`
   returns early on a current stamp.

   ```sql
   CREATE TABLE IF NOT EXISTS routes (
       id              TEXT PRIMARY KEY,
       project_root    TEXT NOT NULL,          -- project_key(root), as tasks.project_root
       source          TEXT NOT NULL,          -- 'window' | 'shell', checked in Rust
       thread_id       TEXT,                   -- window rows; NULL for shell
       task_id         TEXT REFERENCES tasks(id) ON DELETE SET NULL,
       runtime_id      TEXT NOT NULL,
       profile_id      TEXT NOT NULL,
       rule            TEXT NOT NULL,          -- 'default' | 'explicit' | 'rule:<id>' | 'repository rule:<id>'
       overridden_rule TEXT,
       matched         TEXT,                   -- the rule's keyword or category, never task text
       sentence        TEXT NOT NULL,          -- RouteDecision.sentence, as shown
       cwd             TEXT NOT NULL,
       dirty_at_start  INTEGER,                -- changed files; NULL where not read (every window row)
       started_at      TEXT NOT NULL,
       ended_at        TEXT,
       exit_code       INTEGER,
       signal          INTEGER,
       rating          TEXT,                   -- 'good' | 'wrong-agent' | 'failed'
       rated_at        TEXT
   );
   CREATE UNIQUE INDEX IF NOT EXISTS routes_thread ON routes(thread_id) WHERE thread_id IS NOT NULL;
   CREATE INDEX IF NOT EXISTS routes_started ON routes(started_at);
   ```

   No column holds the title, the body or the prompt. `matched` is a word from a rule, which the
   person or a consented repository wrote; `sentence` is composed from the profile's name, the
   rule's id and that word.

2. **How it composes with spec 012's unnumbered additions.** 012 put `board_rules` and
   `roles.tools` into the batch under the stamp 5, with two runtime shortcuts. Raising the stamp
   makes a file stamped 5 run the batch, which creates `board_rules` on it: `holds_board_rules`
   then always answers true and stays correct. `roles.tools` is a column on an existing table, which
   the batch cannot add, so `save_role`'s `add_column_if_missing` and the read's
   `InvalidColumnName` arm stay load-bearing after this rise; their comments already name "the
   tools step" as what retires them, and this change edits neither. The tools step, when it is
   numbered, is a `Shaped` step of its own.

3. **Store methods**, each in one immediate transaction that first calls `refuse_a_later_stamp`,
   as `save_role` does: `record_route(&RouteRecord)` (insert; a second row for one `thread_id` is
   refused by the index), `finish_route(id, ended_at, exit_code, signal)`,
   `rate_route(id, rating)` and `rate_thread_route(thread_id, rating)` (both refuse when no row
   matches), `route(id)`, `thread_route(thread_id)`, `routes()` (newest first),
   `delete_route(id)`, `clear_routes()`. Nothing in the crate reads `rating` except these readers.

4. **Writers.** `work::attempt_launch` calls `record_route` once its `start` callback returned a
   started process (source `window`, the Task, the Thread, the working directory, the preview's
   retained `RouteDecision`); a failed write is logged and does not fail a launch that already
   started a process. `tervin route --run` (a separate process, through `Store::open` on
   `paths::board_db()`, as `tervin mcp` opens the workspace file) records before it spawns and
   finishes the row after `waitpid`. `tervin route rate|delete|history --clear --yes` write the
   same way. The app and the CLI are two connections to one WAL file with a five-second busy
   timeout, as the app and `tervin mcp` already are.

### B. The IPC command surface

1. **`launch_preview`'s reply gains `route: RouteDecision`** (`LaunchPreview.route`), always
   present in a successful reply because a reply needs a profile. `preview_launch` computes it with
   `routing::route` from the Task's title and body, the draft's `profile_id` as
   `Explicit::Profile`, the rules (B3), `default_profile` and every profile with its `Located`. The
   selected profile, `LaunchPreview.profile_id`, becomes `route.profile_id`: today it is the
   draft's or `profiles.first()` in file order, which ignores `default_profile` ("Where the spec is wrong or stale", item 3).
   `LaunchDraft` is unchanged: the modal names a profile only when the person picked one. The
   existing `launch_unmet` chain runs unchanged on the selected profile, so an unavailable routed
   profile stops with its own sentence and nothing else is selected. The submit (`task_launch`)
   takes no route input: `PreparedLaunch.view.route` is what was shown and what `attempt_launch`
   records.

2. **`agents_overview`'s reply gains `routing_rules: number`**, the count of `[[routing.rule]]` in
   `agents.toml` as loaded, for the Settings row (T025). A parse error is already reported where
   every `agents.toml` parse error is (the startup notice, the reload toast).

3. **Repository rules in the preview.** The `launch_preview` command passes
   `.tervin/routing.toml`'s rules (`Member::Routing`, parsed in `block-engine` under the no-write
   guard) ahead of the person's only when `read_consent(store, root, discover(root).digest)` is
   `Consent::Given`; `Unasked` and `Stale` pass none. The repository's rules are tagged
   `RuleSource::Repository`, may hold only `id`, `categories`, `keywords`, `agent`, `enabled`, and
   are matched against runtime ids only, so a profile id selects nothing.

4. **`route_rate(thread_id, rating) -> RouteRecord`**, new. `rating` is a closed serde enum
   (`good`, `wrong-agent`, `failed`), so another word is refused at deserialisation. Writes
   `rating` and `rated_at` on the one row with that `thread_id` through `rate_thread_route`, and
   refuses with `no_route` when there is none. A second rating replaces the first. It opens neither
   `agents.toml` nor `.tervin/`, and no code path reads a rating to change a rule (FR-010).

5. **`route_show(thread_id) -> RouteRecord | null`**, new, read-only, for the Thread panel's
   `Route` row (T024). Spec FR-007 said one command; drawing the row before a rating needs a read,
   and a command that both reads and writes on an optional argument is the alternative this
   rejects.

Both new commands are registered in `generate_handler!` with their `invoke()` callers in
`ui/src/lib/api.ts` and their first caller (`ThreadPanel.tsx`) in the same commit
(`ipc.registered.test.ts`, `exports.reachable.test.ts`).
