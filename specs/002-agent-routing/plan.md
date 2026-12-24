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
reshaped, two commands added). Briefs under `docs/superpowers/plans/2026-11-19-002-review-brief-*`;
verdicts under `reviews/`. Rounds 1 and 2 of both were NO-GO; this is the design after them, and
"Changed after round 1" and "Changed after round 2" say what each finding moved.

What is already built and needs no review: `agent_runtime::routing::route` (`fba6df3a`,
`6ac1062e`, `bae0ad57`), a pure function with no I/O, and `[[routing.rule]]` in `agents.toml`
(`0c1e6870`, `bae0ad57`).

### Narrowed from the spec

Each narrowing takes a claim out rather than adding mechanism.

- **N1. The composer does not route, so it records nothing.** FR-003's "`thread_start` with no
  profile MUST record `rule: default`" is dropped: the composer always sends the chip's profile,
  and a row per composer Thread would count bookkeeping as routing. Rows are written where a route
  was decided: a launch from the modal and `tervin route --run`. T021's two composer tests go.
- **N2. A window launch never records an end.** `ended_at`, `exit_code` and `signal` stay null for
  every `source = window` row, and `show` says "exit not observed". A Thread's ending is not a
  process exit, and the brief says an exit proves nothing about the task (`:243`). Only
  `tervin route --run`, which waits on its own child, records an exit or a signal.
- **N3. No `version`, `matched` or `sentence` column.** Nothing on either launch path reads a CLI's
  version without starting a process. `matched` is by construction words that occur in the Task,
  and `sentence` repeats them (schema round 1, Q4), so neither is stored: a row says which rule and
  which runtime, and the sentence lives only in the preview that showed it.
- **N4. `--run` starts Claude Code and Codex only.** Their interactive argv takes the task as one
  element (`claude <task>`, `codex <task>`). Any other runtime is refused with a sentence: an ACP
  agent, a model endpoint and Muse (spec 003, unregistered) have no interactive CLI form this
  plan has checked.
- **N5. No Settings rules row (T025).** *Built 2026-12-22: the count and the file's refusal are one answer (`routing_in_use`), so neither is shown without the other.* As first decided: A count of the rules last loaded would say "2 rules" while
  the file on disk holds a parse error the watcher refused (IPC round 1, Q7); the error is already
  reported where every `agents.toml` error is (the startup notice, the reload toast). The sentence
  in the modal names the rule in force at each launch.

### A. The board schema: `routes`

1. **The table is created by its own writers, and no stamp is written for it on this branch.**
   Schema round 1 (Q3, P1) showed that "the next free number at merge time" is not safe while
   specs 001 and 032 are built in parallel against the shared board file: a pre-merge build of
   another branch can stamp 6 first, and a file at 6 returns before the batch, so this branch's
   table would never be created on it. So the design is spec 012's, for 012's reason:
   `SCHEMA_VERSION` stays 5 here; the DDL below is one constant, `ROUTES_TABLE`, run by the batch
   (so a fresh or migrated file holds it) **and** at the start of every route write's immediate
   transaction (so a file at any stamp, written by any branch, gains it the first time a route is
   written, and a write that is then refused rolls it back); reads answer empty or `None` when the
   table is absent. Recorded as a `shortcut:` naming its removal, which has a condition (schema
   round 2): the per-write `CREATE` and the absence check go only in a step whose stamp is above
   every stamp any build of any branch could have written without `routes`, since a file already
   stamped with the adopting number by another branch would skip that step's batch.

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
       overridden_rule TEXT,                   -- a rule id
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

   No column holds the title, the body, the prompt, or a word taken from them. Rule ids, runtime ids
   and profile ids are configuration; a rule id and a runtime id are plain words (`routing::plain`).

2. **How it composes with spec 012's unnumbered additions.** It is the same pattern, and it changes
   neither of 012's: the stamp does not move, so `holds_board_rules` and the `roles.tools`
   shortcuts keep the meaning their comments give them. A later numbered step's batch creates
   `board_rules` and `routes` where they are absent; it does not add `roles.tools` to an existing
   `roles` table, which still needs a step of its own (schema round 2, P3).

3. **Store methods.** Writes, each one immediate transaction that calls `refuse_a_later_stamp`
   and then runs `ROUTES_TABLE`, as `save_role` does its column: `record_route(&RouteRecord)`
   (insert; `task_id` written as `(SELECT id FROM tasks WHERE id = ?)` so a Task deleted between
   the launch and the row leaves `NULL` rather than failing the foreign key; a second row for one
   `thread_id` is refused by the index), `finish_route(id, ended_at, exit_code, signal)`,
   `rate_route(id, rating)` and `rate_thread_route(thread_id, rating)`, `delete_route(id)`,
   `clear_routes()`. A write that matches no row returns an error and commits nothing, so the
   table it created in that transaction is rolled back with it. Reads, each one deferred read
   transaction that checks the stamp and the table and reads the rows in one snapshot, as
   `Store::role` does: `route(id)`, `thread_route(thread_id)`, `routes()` (newest first). Nothing
   in the crate reads `rating` except these readers.

4. **Writers.** `work::attempt_launch` calls `record_route` once its `start` callback returned a
   started process (source `window`, the Task, the Thread, the working directory, the preview's
   retained `RouteDecision`); a failed write is logged and does not fail a launch that already
   started a process (round 1, Q7: holds). `tervin route --run` (a separate process, `Store::open`
   on `paths::board_db()`) records **after** the spawn returned a child, so a spawn that fails
   leaves no row, and finishes the row after `waitpid`; a failed record is said on stderr as "the
   route was not recorded: ..." and a failed finish as "the route's exit could not be saved: ...",
   each its own line, and the command still exits with the child's status. `tervin route rate|delete|history --clear --yes` write the same way. The app and the CLI
   are two connections to one WAL file with a five-second busy timeout, as the app and `tervin mcp`
   already are.

5. **The CLI never creates or migrates the board** (schema round 2, Q5). Every `tervin route` verb
   opens the board with `Store::open_current(path)`, new: it opens an existing file only (no
   `SQLITE_OPEN_CREATE`), refuses a stamp other than this build's `SCHEMA_VERSION` (an older one
   with "open Tervin once to bring the board to this version", a newer one as today), and runs no
   `migrate`. Its pragmas are `configure`'s; `journal_mode = WAL` is already the mode of any file
   at the current stamp, which only `Store::open` writes. A verb that cannot open the board this
   way exits `EXIT_FAILED` with that sentence, except `run`, which still launches and says the
   route was not recorded. So `tervin route rate missing good` on an absent, older or newer board
   changes nothing, and on a current one rolls back the transaction that found no row.

### B. The IPC command surface

1. **`launch_preview`'s reply gains `route: RouteDecision`** (`LaunchPreview.route`), always
   present on a successful reply because a reply needs a profile. `preview_launch` computes it with
   `routing::route` from the Task's title and body, the draft's `profile_id` as
   `Explicit::Profile`, the rules (B2), `default_profile`, and the candidates: **each profile id's
   first profile in file order**, which is the one `preview_launch`'s own lookup and Settings
   (`ui/src/lib/profiles.ts`, shadowed ids) resolve, so a route can never name an id that launches
   a different profile (round 1, Q1). The picker's rows (`LaunchPreview.profiles`) are built from
   the same list, so a shadowed profile is not offered (round 2). The selected profile, `LaunchPreview.profile_id`, becomes
   `route.profile_id`: today it is the draft's or `profiles.first()` in file order, ignoring
   `default_profile` ("Where the spec is wrong or stale", item 3). `LaunchDraft` is unchanged: the
   modal names a profile only when the person picked one. The `launch_unmet` chain is unchanged and
   runs on the selected profile. Where an earlier gate (an archived Task) speaks first, the
   selected profile's own `Located` sentence is still drawn, on the runtime line under the picker
   (`LaunchModal.tsx`, `profile.note`), so the availability reason is never hidden (round 1, Q2).
   The modal draws `route.sentence` and `route.warnings` only while the preview is current for the
   draft on screen (`current`), so a picked profile never shows the previous reply's sentence
   (round 1, Q6). In the sentence a profile's name is between backticks with none of its own, a
   rule id and a category are plain words, and a keyword is its words between double quotes, so
   nothing a name or a rule spells can end its own quotation (round 2).

2. **Repository rules in the preview, bound to the digest they were read under.** The
   `launch_preview` command reads `discover(root)` once and passes `.tervin/routing.toml`'s rules
   from that same listing ahead of the person's only when `read_consent(store, root,
   listing.digest)` is `Consent::Given`; `Unasked` and `Stale` pass none. The `PreparedLaunch`
   retains the digest when repository rules were passed, and `attempt_launch` refuses with
   `stale_preview` if `discover(root).digest` is no longer that digest or consent to it is no
   longer `Given`. The check runs inside the attempt, after the worktree is prepared and
   immediately before `start(config)`, so a refusal takes the attempt's existing failure path
   (the claim released, the Ledger row `Failed`) and no file change during the worktree's
   creation is missed (round 1, Q4; round 2). A repository rule may hold only `id`,
   `categories`, `keywords`, `agent`, `enabled`; the file is a `Problem` naming the key or the id
   when it holds another key, two rules with one id, or an id, category or agent that is not a
   plain word (round 1, Q6, Q7). `agent` is matched against runtime ids only, so a profile id
   selects nothing: the rule is skipped with the warning that names it, for the person's rules and
   a repository's alike, and spec US2 scenario 3 is amended to say so (round 2); a runtime id
   selects one of the person's own profiles, which is the choice a consented rule is for.

3. **The consent screen says what routing enables** (T015). The `.tervin/` listing draws each
   repository rule (`id`, its keywords and categories, `agent`, and "off" for a rule the file
   switched off, which picks nothing) and one sentence: consenting lets the rules that are on pick
   the agent ahead of yours. The consent footer, pending and granted, counts the rules beside the
   command lines ("these 1 command line and 1 routing rule"). That needs the listing reply's entry
   to carry the rules (`WorkspaceEntry.routing`, beside `triggers`), and the member word `routing`.
   The digest already covers the file's bytes (round 1, Q7; round 2).

4. **`route_rate(thread_id, rating) -> RouteRecord`**, new. `rating` is a closed serde enum
   (`good`, `wrong-agent`, `failed`), so another word is refused at deserialisation. Writes
   `rating` and `rated_at` on the one row with that `thread_id` through `rate_thread_route`, and
   refuses with `no_route` when there is none. A second rating replaces the first. It opens neither
   `agents.toml` nor `.tervin/`, and no code path reads a rating to change a rule (round 1, Q5:
   holds).

5. **`route_show(thread_id) -> RouteRecord | null`**, new, read-only, for the Thread panel's
   `Route` row (T024), which draws the row's fields as data (rule, runtime, profile, rating) and
   composes no sentence of its own. A read beside a write (round 1, Q6: the right shape).

Both new commands are registered in `generate_handler!` with their `invoke()` callers in
`ui/src/lib/api.ts` and their first caller (`ThreadPanel.tsx`) in the same commit
(`ipc.registered.test.ts`, `exports.reachable.test.ts`). `AgentsOverview` is unchanged (N5).

### Changed after round 1

| Finding | Severity | Moved to |
|---|---|---|
| Schema Q3: a parallel branch's stamp can skip this table | P1 | A1: created by its writers, no stamp |
| Schema Q4: `matched` and `sentence` store words from the Task | P1 | N3: both columns dropped |
| Schema Q5: `rate` of nothing migrates the board | P1 | A1, A3, A4: no stamp rise; a write that matches nothing commits nothing |
| Schema Q7: a failed finish is lost with the child's status | P2 | A4: said on stderr, exit is the child's |
| Schema Q8: a row before the spawn; a deleted Task fails the insert; reads take the write lock | P2 | A4, A3 |
| IPC Q1: a shadowed profile id launches another profile | P1 | B1: first profile per id |
| IPC Q2: an earlier gate hides the availability sentence | P2 | B1: drawn on the runtime line regardless |
| IPC Q3: another profile of the default runtime read as explicit | P2 | `6ac1062e` |
| IPC Q4: a retained preview outlives a changed routing file or withdrawn consent | P1 | B2: digest retained, refused at submit |
| IPC Q6: a rule id can write a sentence of its own; a stale sentence is drawn | P1 | `6ac1062e`, `0c1e6870`, B2, B1 |
| IPC Q7: duplicate repository ids; Settings count beside a refused file; consent copy | P2 | B2, N5, B3 |

### Changed after round 2

| Finding | Severity | Moved to |
|---|---|---|
| Schema Q5: `tervin route rate` on an older or absent board migrates or creates it | P1 | A5: the CLI opens only a current, existing board |
| Schema: the fallback's removal condition | note | A1 |
| Schema P3s: A2 overstated the batch; the failed-finish line | P3 | A2, A4 |
| IPC: consent can go stale during the worktree's creation | P1 | B2: rechecked immediately before `start` |
| IPC: a profile name can speak in the host's voice | P1 | `bae0ad57`: names quoted |
| IPC: the picker offers a shadowed profile | P2 | B1 |
| IPC: the listing omits a rule's `enabled`; the footer counts command lines only | P2 | B3 |
| IPC: a repository rule naming a profile id is skipped, not a `Problem` | P2 | B2, spec US2-3 amended |
| IPC: a profile-id check refuses a valid runtime id; a Settings save can make the file unreadable | P2 | `bae0ad57`: the check is taken out |
| IPC: `plain()` refuses a long generated runtime id | P2 | `bae0ad57`: no length bound |
| IPC: "no rule matched" beside a skipped match | P2 | `bae0ad57`: "no rule applied" |
| IPC: ß and ss | P2 | spec edge case narrowed to lowercasing |

### After round 3: what is built, and what is deferred with its finding

Round 3 of both surfaces was NO-GO (`reviews/board-schema-round3.md`, `reviews/ipc-round3.md`),
and three rounds is the cap, so **no protected change is built**: what a GO did not cover is out,
with the finding that kept it out, rather than a fourth design added on.

Built, none of it protected:

- `agent_runtime::routing::route` and `[[routing.rule]]` in `agents.toml`, with the review's
  findings on them answered in code where the answer is narrower or smaller: names quoted with
  bidirectional and control characters replaced, a profile picked within the routed runtime
  credited as the person's choice, and the word rule narrowed in the spec (decomposed text).
- `tervin route preview|run`, deciding from `agents.toml` alone: the person's rules,
  `default_profile`, the first profile per id and the binaries' `Located` answers. It reads no
  `.tervin/routing.toml` and writes no board row.

Deferred, each with what is still open:

| Deferred | Open finding |
|---|---|
| The `routes` table, its store methods and every writer and reader (US4: T019 to T024, T023's verbs) | Schema round 3, Q5 (P1): on a current-stamp board in rollback-journal mode, opening it from the CLI switches it to WAL before a rating that matches nothing rolls back. Round 3's P2 (a preview refused with no board) was a wording defect in A5; the P3 named `Store::open` in A4. |
| `LaunchPreview.route` and the modal's line and pre-selection (T007 to T010) | IPC round 3: a profile name carrying a bidirectional override reorders the sentence in a left-to-right view (P1); a profile picked within the routed runtime was credited to the rule (P2); a decomposed accent splits a word (P2). The first two are answered in `routing.rs` since, and the third is narrowed in the spec; none was re-reviewed. |
| `.tervin/routing.toml` (`Member::Routing`), its consent, its listing, and repository rules in any decision (T011 to T015) | IPC round 3: the submit-time recheck reads the directory's digest and the consent at two moments, so a file replaced between them passes (P1); `block-engine`'s copy of the word test kept a 64-byte bound that refuses a generated runtime id (P2). |
| `route_rate`, `route_show`, the Thread panel's `Route` row and rating (T022, T024) | No table to read or rate (part A). Round 1 to 3 found nothing open in B4 and B5 themselves. |
| The Settings rules row (T025) | Taken out in round 1 (N5): a count of the rules last loaded can stand beside a file the watcher refused. |

A later attempt starts from round 3's open findings, not from round 1: the design above answers
everything else that three rounds raised.
