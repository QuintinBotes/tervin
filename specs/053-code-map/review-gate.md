# Gate plan for `code_map_read`, for an independent design review (T003, T022)

Written 2026-11-16 against `spec-053-graphs` (from `redesign-shadcn`, at `7f9e887`). Spec 053 adds one
command to the IPC surface in `tervin-app`, which CLAUDE.md gates behind a written plan and an independent
Codex review. The command also starts a process and reads files a cloned repository supplies, so the
review is asked to check those as well as the surface.

**Status: reviewed four times; GO for T007, T008, T010, T013 to T016, T023 and T024; round 4 (T028) gave
T026 GO and T012 GO with its one wording change, and both are built (a3f4318, 7df4c88).** Round 3's verdicts and answers are
under "Round 3" and "Round 3 findings and answers" at the end of this file. Round 1 (T003) ran on 2026-11-16 against `5f4d4e1` and is recorded unedited in
`docs/superpowers/plans/2026-11-16-graphs-review-round1.md`: the Cargo invocation holds within the stated
trust boundary, and eight findings stand against the rest of the path. This file was amended the same day
to answer each of them ("Round 1 findings and answers"). Round 2 (T022) ran against `58504f3` and is
recorded unedited in `docs/superpowers/plans/2026-11-16-graphs-review-round2.md`: every round-1 finding
answered but the first, whose production routes are answered and whose test (T026) bootstraps itself into
the state it asserts against, and one new finding against T012's roots. Both are answered in "Round 2
findings and answers"; round 3 (T027) reviews those two tasks alone, with
`docs/superpowers/plans/2026-11-16-graphs-review-brief-round3.txt`.

## The command

```rust
#[tauri::command]
pub async fn code_map_read(state: State<'_, Arc<AppState>>, source: CodeMapSource) -> Result<CodeMap>
// CodeMapSource = Cargo | Node | GraphFile   (serde: "cargo" | "node" | "graph_file")
```

- **No path parameter.** The project root comes from `state.project_root()`, as `role_list` takes it
  (`crates/tervin-app/src/work.rs:1229-1238`, "a webview that could name a project root could fill this
  window's launch picker with another project's Roles"). The graph file's location is fixed relative to
  that root. The window cannot point the command at any other file.
- **The answer names the root it read** (`CodeMap.root`), taken once at the start of the read, so the
  window can tell an answer for this project from one for the project it just left (round 1, finding 4;
  "The window holds an answer only for the request that asked for it", below).
- **One caller**, `codeMapRead` in `ui/src/lib/api.ts`, from `useCodeMap.ts`, on a press. Nothing calls it
  when the view opens (`opening_the_code_view_lists_the_root_and_reads_and_runs_nothing_else`).
- **Runs on the blocking pool**, as `review_attribution` does (`commands.rs:2334`).
- **Returns structure, never content**: names, project-relative paths, dependency kinds and ranges,
  relation names, confidence tiers, counts, one commit id (the graph file's own), one program path, times.
  No file's text, no node label from a graph file, no environment.

## What this path may start: cargo, and nothing else

Round 1's first finding was that the plan reached three helpers that start processes the Cargo
invocation's care does not cover. Each is removed from the path, not bounded:

| Helper the round-1 plan reached | What it starts | What the path does instead |
|---|---|---|
| `thread_worktrees` (`commands.rs:4588`), for the overlay's roots | `git status` per kept worktree; a checkout's `core.fsmonitor` or a `.gitattributes` clean filter runs under it | Not called. The map has one root, its own; each Thread whose recorded `placement` (`ThreadView.placement` in `store.ts`, written from the start response) is `isolated` adds an alias from `worktree.path` to `worktree.repo`, derived per render, so a Thread launched after the map was read places its paths as soon as it is on the window (round 2's correction to this row: T012) |
| `git_branches` (`git-service/src/lib.rs:491`), for the graph file's HEAD | `git` | Not called, and the host answer carries no HEAD. The header reads `head_sha` from the window's last `git_status` answer (`gitStatus` in `store.ts`) when its `root` is this project, and says "HEAD not observed in this window" otherwise. Nothing on this path asks for a fresh one |
| `binaries::locate` (`binaries.rs:232`), for cargo | an interactive login shell on a cold cache (`search_path_from`, `binaries.rs:429`), whose rc files can reach the network | `binaries::locate_cached`, new: the inherited `PATH` first, then the login `PATH` only if the cache already holds an answer; it takes the cache's lock with `try_lock`, polled to `LOOKUP_DEADLINE`, so it neither starts the probe nor waits behind one in flight. No answer is `Located::Unproven` with its reason, the binaries sentence ("could not check"), never `NotInstalled` |

**The one process route is the cargo arm**, and the tests that hold it run the whole path rather than
scanning one file (T010, T026): a planted `git` and `$SHELL` that write a mark, a checkout with
`core.fsmonitor` and a clean filter that write a mark, every arm read, and afterwards no mark and
`binaries::login_path_is_resolved()` still false in that test's own process. That test finds cargo and
git without any lookup that probes, builds its git fixture before the marks are armed, and asserts the
cache cold and the marks absent immediately before the readers (round 2, finding 2; T026). Its git runs
by an absolute path in a cleared environment that admits none of the person's git configuration, and the
marking `git` forwards to it, so the repository's fsmonitor and filter can mark at all (round 3,
findings 2 and 4).

## The cargo arm: what runs

`cargo_command(cargo, root)` builds exactly:

```text
cwd:  $HOME
argv: <cargo> metadata --format-version 1 --offline --no-deps --manifest-path <root>/Cargo.toml
env:  inherited, plus RUSTUP_AUTO_INSTALL=0 and CARGO_NET_OFFLINE=true
```

`<cargo>` is `tervin_core::binaries::locate_cached("cargo")`'s path; `NotInstalled` and `Unproven` return
`Located::note` as the error, never a guess. It runs through `binaries::run_bounded` (new, T024) with
`CARGO_TIMEOUT` and `CARGO_OUTPUT_BYTES`:

- **The output bound is enforced while reading** (round 1, finding 2). The drain thread reads stdout
  through `Read::take(CARGO_OUTPUT_BYTES + 1)`; one byte past the bound stops the read, kills the child,
  waits for it, and returns `RunFailure::Overflow { limit }`, which the arm reports as "cargo printed more
  than 32 MiB; Tervin stopped reading" and never as a map built from a truncated answer. `run_briefly_for_status`
  becomes `run_bounded` with no byte bound, so the timeout and the pipe drain stay one implementation.
- **Failures are three, and none is an empty map**: `NotStarted`, `TimedOut` (the timeout above) and
  `Overflow`; a non-zero status is an error naming the status.

What `research.md` R1 measured, and the review was asked to check (round 1's verdict on each in brackets):

1. **The repository cannot choose the program.** [HOLDS within the stated trust boundary.] A
   `rust-toolchain.toml` `path` ran its own `cargo` through the rustup proxy when cargo was started inside
   the repository, and did not when it was started from outside with `--manifest-path`.
   **The trust boundary, as the reviewer qualified it:** this rests on the person's own environment and
   home configuration. An inherited `RUSTUP_TOOLCHAIN` naming a toolchain directory inside a checkout makes
   the rustup proxy run that checkout's `cargo` even from `$HOME`; so does a `rust-toolchain.toml` in
   `$HOME` (or a `rustup override` for it) that is a symlink into, or names a path inside, a checkout. Both
   are personal configuration that delegates trust to a repository, and an ordinary clone cannot establish
   either. Tervin inherits the environment by D11's default and does not inspect or clear these; the
   cargo row says it "runs the cargo your environment selects, from your home directory", which is the
   claim and no more. It is not an execution sandbox.
2. **The repository's cargo configuration runs nothing.** [HOLDS for this invocation.] `.cargo/config.toml`'s
   `build.rustc`, `build.rustc-wrapper` and `build.rustc-workspace-wrapper` ran under a resolving
   `cargo metadata` and did not under `--no-deps`; from outside, the repository's configuration was not
   read at all. The reviewer found no other checkout-local key that runs code or writes under this
   invocation.
3. **Nothing is written.** [HOLDS for the Cargo operation.] A resolving run wrote `Cargo.lock`;
   `--no-deps` left the tree byte-identical (`reading_a_cargo_workspace_writes_nothing_into_it`). The
   helpers round 1 found on the rest of the path are removed above.
4. **Nothing is fetched.** [HOLDS for Cargo and rustup.] `--offline`, `CARGO_NET_OFFLINE=true`,
   `RUSTUP_AUTO_INSTALL=0`. The separately started login shell and `git` the reviewer named are no longer
   started.
5. **What a member's `Cargo.toml` can do.** [HOLDS as a no-execution claim; cargo is not confined to the
   project.] A manifest cannot run code at parse time. `[workspace] members = ["../other"]` or a
   `package.workspace` pointing outward makes cargo *read* a manifest outside the project before Tervin
   sees the answer; that is a read by cargo, not execution or a write, and the reader names every
   `manifest_path` and `path` outside the root as outside without opening it.
6. **The environment.** [HOLDS as an owner-configuration decision.] Inherited, because `HOME`, `PATH`,
   `CARGO_HOME` and `RUSTUP_HOME` are what make the person's cargo theirs; item 1 says what that trusts.

## The node and graph-file arms: what is read

- **Confinement.** Every file is resolved and checked by `confined_to_project` (`commands.rs:6752` in
  `read_project_text`, `:2335` in `review_attribution`). Directory symlinks are not followed by the
  workspace walk; a symlinked manifest is refused by name.
- **Bounds while reading, not only before** (round 1, finding 2). The metadata check stays, so a file
  already over its bound is named without being opened; and every read is `read_bounded(path, max)`: the
  file is opened and read through `take(max + 1)`, and a byte past `max` is
  `ReadFailure::Overflow { path, limit }`, said by name. A file that grew between the check and the read
  is refused by the read. Bounds: `block_engine::workspace_dir::MAX_MEMBER_BYTES` (256 KiB) per manifest,
  `MAX_GRAPH_FILE_BYTES` (128 MiB) for the graph file, `MAX_WALK_DIRS` for the walk,
  `MAX_REFERENCE_DEPTH` for references. Hitting any is said in the answer.
- **Parsers.** `serde_json` for `package.json` and the graph file; `jsonc_to_json` then `serde_json` for
  `tsconfig.json`; `serde_norway` for `pnpm-workspace.yaml`, whose `unsafe-libyaml-norway` is not
  memory-safe Rust, as `block-engine` already records for `.tervin/`, and which
  `a_yaml_bomb_is_rejected_rather_than_expanded` in `block-engine` measured against an alias bomb.
- **Nothing in a file chooses anything.** No field of any of these files names a program, and none is used
  as a path outside the root: a `references[].path`, a workspace pattern or a `.graphify_root` that resolves
  outside is named and not followed. `graphify` and `unknot` are never started.
- **The graph file is somebody else's claim.** `INFERRED` and `AMBIGUOUS` links are counted and not
  returned as pairs; a node with an empty `source_file` or `external: true` places nothing; a file whose
  `.graphify_root` is another root is refused.
- **Its provenance is said after the read and only then** (round 1, finding 8). The offer is built from
  the root listing and can say only that `graphify-out/` is there and what pressing reads. graphify's
  version, `built_at_commit` and the file's modification time are in the answer and drawn in the header;
  a `graphify-out/` with no `graph.json` is said by the read ("graphify-out/graph.json is not there").

## The window holds an answer only for the request that asked for it

Round 1, finding 4: clearing the maps on a project change does not stop a late answer from filling the
next project's cache, and A, then B, then A again defeats a check on the root string alone.

- The store keeps `codeMapGeneration`, a counter raised on every adoption of a project root, beside
  `codeMaps`, which holds the maps with the root and generation they were read under.
- A press captures `{ root, generation }`. Its answer is kept only when the store's generation is still
  the captured one **and** `CodeMap.root` equals the captured root; otherwise it is dropped without a
  word, because nobody is waiting for it any more.
- Tests: `an_answer_for_a_project_left_while_it_was_read_is_dropped`,
  `an_answer_from_before_a_return_to_the_same_project_is_dropped`,
  `an_answer_naming_another_root_than_the_one_asked_about_is_dropped` (window, T009), and
  `the_answer_names_the_root_it_read` (host, T007).

## What the review is asked about the surface itself

- Is one command with a `source` enum the right shape, or should the arm that starts a process be its own
  command so that a reader of `generate_handler!` sees it by name? The plan chose one command for one
  confinement and one bound table (`plan.md`, Complexity Tracking). [Round 1: sound.]
- `disclosure.rs` decides what readers outside the process see. `code_map_read` is a window command only;
  `tervin mcp` and `tervin ctl` gain nothing. [Round 1: sound.]
- Event names and command names are bare strings on both sides (`docs/ARCHITECTURE.md`, "Phase 3 added no
  events"); `ipc.registered.test.ts` holds that `code_map_read` has an `invoke()` caller, which is the only
  binding that exists.
- `locate_cached` and `run_bounded` are new public functions in `tervin-core`, which is not a gated area,
  but they exist for this path and are reviewed with it.

## Tests that hold the answers

`the_cargo_command_starts_in_home_with_fixed_arguments_and_no_network`,
`reading_a_cargo_workspace_runs_nothing_the_repository_names`,
`reading_a_cargo_workspace_writes_nothing_into_it`,
`a_cargo_that_was_not_found_says_the_binaries_sentence_and_unproven_is_never_not_installed`,
`cargo_output_past_the_bound_is_an_overflow_error_and_never_a_truncated_map`,
`the_answer_names_the_root_it_read`,
`a_cached_lookup_never_starts_the_login_shell`,
`a_cached_lookup_does_not_wait_on_a_probe_in_flight_past_its_deadline`,
`a_child_that_prints_past_the_bound_is_stopped_while_it_is_still_printing`,
`reading_every_arm_starts_no_git_and_no_login_shell` (the whole path, T026),
`only_the_cargo_arm_starts_a_process_and_nothing_here_writes`,
`a_reference_outside_the_project_is_named_and_not_read`,
`a_symlinked_workspace_directory_is_not_followed`,
`a_manifest_over_the_bound_is_named_without_being_read`,
`a_file_that_grew_past_its_bound_after_the_check_is_refused_by_the_read`,
`a_graph_built_for_another_root_is_refused_by_name`,
`a_graph_file_over_the_bound_is_named_without_being_read`,
`no_label_or_source_text_crosses_in_the_answer`,
`an_answer_from_before_a_return_to_the_same_project_is_dropped`.

## Round 1 findings and answers

| # | Finding (round 1, 2026-11-16) | Answer | Where it is held |
|---|---|---|---|
| Trust boundary | The Cargo gates hold within the owner's environment and home configuration; an inherited `RUSTUP_TOOLCHAIN` or a home toolchain file delegating to a checkout runs that checkout's cargo from `$HOME` | Recorded under item 1 as the stated boundary; the row's sentence claims "the cargo your environment selects", not a sandbox | This file, item 1; T009's `the_cargo_row_says_it_runs_cargo_metadata_from_your_home_directory` |
| 1 (P1) | Reused helpers start processes: `thread_worktrees` runs `git status` (fsmonitor, clean filters), `git_branches` starts git, a cold `binaries::locate` starts a login shell; a scan of `code_map.rs` cannot show "only cargo starts" | All three removed from the path ("What this path may start"); roots from recorded placement, HEAD from the window's last observed status, `locate_cached` that never probes | T012, T016, T017, T023; T026 runs the whole path with marking `git`, `$SHELL`, fsmonitor and filter; T010's scan widens to the helpers by name |
| 2 (P2) | `run_briefly_for_status` reads stdout with an unbounded `read_to_end`; file size checks race a growing file | `run_bounded` stops reading at the bound and kills the child; every file read is `read_bounded`, and overflow is an error by name | T024, T007, T008, T014, T016 |
| 3 (P2) | `file.read` was written from the request (Claude) and the intent (ACP), and drawn as "read" | Built in `e994112`: both adapters write it from a successful result, and an ACP call that arrives finished is closed. Events stored by earlier builds were written from the request, so the overlay draws "read" only where its call's successful `tool.completed` is the event before it, and "asked to read" otherwise | T021 (built), T025 |
| 4 (P2) | Clearing maps on a project change does not reject a late answer; A, B, A defeats a root-string check | `CodeMap.root` and the store's `codeMapGeneration`; an answer is kept only for the request that asked | T007, T009 |
| 5 (P2) | `thread_events` returns the first 5,000 rows (`ORDER BY rowid ASC LIMIT`), so a capped track lacks its end, not its beginning; this reaches the overlay | Spec 010 keeps the read and says the end was not loaded (its T046); the overlay names such a Thread as having later events that are not on the map | 010 T046; T012 |
| 6 (P2) | The shared timeline's bounds came from milestones only, so a read after the last milestone could not be scrubbed | Fixed in spec 010: bounds from every recorded timestamp, dots still milestones only | 010's `spans_every_recorded_event_and_draws_dots_only_for_the_milestones` |
| 7 (P2) | Worktree roots read once with the first map miss a Thread launched later | Roots derived per render from each Thread's recorded `placement` | T012's `a_thread_launched_after_the_map_was_read_places_its_paths_in_its_worktree` |
| 8 (P3) | The graph-file offer named a commit and time the root listing cannot know | Provenance moved to the post-read header; an absent `graph.json` is said by the read | T009, T015, T017 |

Round 1 also found sound, and nothing here changes: the single enum command, the fixed graph-file
location, reading sources only on a press, and no new MCP or `ctl` disclosure route.

## Round 2

Run on 2026-11-16 against `58504f3` and recorded unedited in
`docs/superpowers/plans/2026-11-16-graphs-review-round2.md` (332ac94). **GO for T007, T008, T010, T013,
T014, T015, T016, T023 and T024; NO-GO for T026; T012's root derivation to be amended before the
overlay is connected.** Round 1's findings 2 to 8 are answered; finding 1's production routes are
answered and its proof (T026) is not, which is round 2's second finding. The reviewer found no further
process-starting helper reachable through the amended design, and confirmed the trust-boundary
qualification under item 1 as recorded. The individual GO verdicts are built as reviewed; they do not
clear the whole design, which waits on round 3 for the two tasks below.

## Round 2 findings and answers

| # | Finding (round 2, 2026-11-16) | Answer | Where it is held |
|---|---|---|---|
| 1 (P2) | Placement directories are not interchangeable project roots. A `shared` placement records the launch directory, which may be a subdirectory (`place_thread`, `commands.rs:3926`; `useComposer.ts:782`), so the deepest-root rule placed `/repo/crates/rules-engine/src/policy.rs` at `src/policy.rs` and missed its crate; and a Thread of project A kept in the window after a switch to B placed `/A/src/main.ts` at B's `src/main.ts` | One root, the map's own. A `shared` placement adds nothing: its paths are under the map root or under neither, so a subdirectory launch keeps its offset and another project falls outside. An `isolated` placement adds one alias from its recorded provenance: a path under `worktree.path` is translated to the same position under `worktree.repo` and then placed against the map root, so a project opened below its repository root keeps its offset, and a worktree of another repository places nothing. No git call; paths compared as recorded, which can only leave a path outside [withdrawn in round 3, finding 1: a symlink can also place a path on the wrong node; the limit as it now stands is in "Round 3 findings and answers"] | T012, rewritten, with `a_shared_thread_launched_in_a_subdirectory_keeps_its_place_under_the_map_root`, `a_thread_from_another_project_kept_in_the_window_places_nothing_on_this_map`, `a_project_opened_below_its_repository_root_places_worktree_paths_by_the_same_offset`, `a_worktree_alias_is_admitted_only_from_a_recorded_isolated_placement`; plan, "The window"; FR-011 |
| 2 (P2) | T026's bootstrap warms the cache it asserts is cold: the general rule had it find cargo with `binaries::locate`, which runs `login_search_path()` before the inherited PATH and stores the answer, so a correct implementation would fail `login_path_is_resolved() == false` | T026 is exempt from the general rule and never calls `locate`, `which`, `spawn_name` or `search_dirs`. Cargo's path is the `CARGO` variable `cargo test` sets, git's is `resolve_in` over the inherited PATH (pure, no cache); the git fixture is built with that git, with no configuration of the person's, before the marks are armed; the marks directory empty and the cache cold are asserted immediately before the readers, so a setup that marked or warmed it fails as a precondition rather than as the path; the deliberate bad-helper variant stays as the negative control, failing on both marks and the cache | T026, rewritten; the exemption at the top of `tasks.md` |

## Round 3

T027: a design and correctness review of T012's roots and T026's proof alone, with
`docs/superpowers/plans/2026-11-16-graphs-review-brief-round3.txt`. Run on 2026-11-16 against `bf19385`
and recorded unedited in `docs/superpowers/plans/2026-11-16-graphs-review-round3.md` (9077ecb).
**NO-GO for T012 and for T026, each on narrow points.** For T012 the reviewer found that the shared
subdirectory launch, Threads of another project, the repository offset and the admission of aliases
from recorded `isolated` placements alone all hold, and that the first three named tests distinguish
the round-2 design; the stated symlink limit does not hold, and the fourth test does not exercise the
admission it is named for. For T026 the bootstrap reaches no probe, the before-and-after assertions are
coherent within one process, the negative control fails both conditions, and the `CARGO` bootstrap still
exercises the production lookup; the fixture's git is not isolated from the person's configuration, a
relative git path is possible, and the marking `git` has to forward for the fsmonitor and filter marks
to be exercised. The reviewer found no architectural change needed. T012 and T026 are not built before
round 4's answer is written here.

## Round 3 findings and answers

| # | Finding (round 3, 2026-11-16) | Answer | Where it is held |
|---|---|---|---|
| 1 (P2) | The stated limit, "paths compared as recorded can only leave a path outside", is false: with `/repo/crates/rules-engine/core-src` a symlink to `../tervin-core/src`, a recorded read of `/repo/crates/rules-engine/core-src/ids.rs` lands on `rules-engine`; a link to a target outside the repository keeps an inside-looking path | The guarantee is withdrawn rather than strengthened, because the stronger one needs filesystem evidence a pure function in the window does not have. **The limit as it now stands: placement is by the path the agent used, as the event recorded it.** A symlink inside the project credits the node the link sits under; a link to a target outside is placed by its inside-looking path; a project root opened through a symlink can leave that Thread's worktree paths outside this map: a path is outside when, after the recorded alias translation, it is not lexically under the map root (a relative path through the link, such as `../current/x.ts` from a worktree `cwd`, can still land inside). None is detected. The inspector says "placed by the path the agent used" wherever it draws an overlay entry, and the comment in `codemap.ts` states the limit in these terms | T012's stated limit, rewritten, and its new test `the_inspector_says_each_file_is_placed_by_the_path_the_agent_used`; `plan.md`, "The window"; the round-2 row above, marked withdrawn |
| 2 (P2) | T026's fixture git leaves the person's configuration active: an inherited `XDG_CONFIG_HOME` whose `git/config` sets `core.fsmonitor` can mark during `git add`, before the test configures its own monitor, and inherited `GIT_CONFIG_COUNT` entries can disable the planted monitor and filter | Every fixture git `Command` calls `env_clear()` and sets exactly `PATH`, `HOME` and `XDG_CONFIG_HOME` (the temporary directory), `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null` and the four author and committer variables; no `GIT_CONFIG_*`, `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_TEMPLATE_DIR` or `GIT_CEILING_DIRECTORIES` is inherited, and `git init --template=` copies no template. The marking `git` forwards under the same list, so the negative control's real git is isolated too. The precondition assertions stay | T026, step 2 and step 3 |
| 3 (P3) | T012's fourth test does not test the changed admission: an unrecorded `/wt/unrecorded/...` path is outside under both designs, and `placePath` handed an alias list built by hand cannot show that shared placements were excluded when the list was built | The test goes through the derivation from Threads: a recorded `shared` placement at `/wt/t1` does not translate (the round-2 design places its read at `src/x.rs` and fails), a recorded `isolated` placement translates through `repo`, an absent placement does not translate, and the unrecorded directory is kept | T012, `a_worktree_alias_is_admitted_only_from_a_recorded_isolated_placement` |
| 4 (P3) | `resolve_in` can answer a relative path: an inherited PATH `tools:/usr/bin` with `tools/git` answers `tools/git`, which a child started in the temporary project would look for in the wrong place | The test reads its original cwd first, never calls `set_current_dir`, joins a relative answer to the original cwd at once and requires the join to name an executable file, and returns early, saying why, when it cannot | T026, step 1 |
| Item d | The negative control's fsmonitor mark needs the marking `git` to forward to the real one | The marking `git` writes its mark and then `exec`s the real git by its absolute path, under step 2's environment | T026, step 3, and its negative control |

## Round 4

T028: a design and correctness review of T012 and T026 as amended above, alone, with
`docs/superpowers/plans/2026-11-16-graphs-review-brief-round4.txt`. Run on 2026-11-16 against 6ecd8fd and
recorded below. T012 was built in a3f4318 and T026 in 7df4c88, after its answer was written here.

## Round 4 findings and answers

Round 4 is recorded in `docs/superpowers/plans/2026-11-16-graphs-review-round4.md`: T026 GO; T012 NO-GO "solely for that wording". The coordinating session made exactly the change the reviewer named, in tasks.md, plan.md and this file: a symlinked project root **can** leave worktree paths outside, and exclusion occurs when the translated recorded path is not lexically under the map root. The alias algorithm and the inspector's qualification are unchanged. Because the reviewer named the one change and no other, T012 is taken as GO with it made; the code comment at T012's build says the same.

