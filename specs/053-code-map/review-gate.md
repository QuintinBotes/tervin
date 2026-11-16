# Gate plan for `code_map_read`, for an independent design review (T003)

Written 2026-11-16 against `spec-053-graphs` (from `redesign-shadcn`, at `7f9e887`). Spec 053 adds one
command to the IPC surface in `tervin-app`, which CLAUDE.md gates behind a written plan and an independent
Codex review. The command also starts a process and reads files a cloned repository supplies, so the
review is asked to check those as well as the surface.

**Status: not yet reviewed.** The review is `codex exec --sandbox read-only` over this file, `plan.md`,
`research.md` R1 and R4, and the files cited below. Findings and their resolution are written at the end
before T007 starts.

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
- **One caller**, `codeMapRead` in `ui/src/lib/api.ts`, from `useCodeMap.ts`, on a press. Nothing calls it
  when the view opens (`opening_the_code_view_lists_the_root_and_reads_and_runs_nothing_else`).
- **Runs on the blocking pool**, as `review_attribution` does (`commands.rs:2334`).
- **Returns structure, never content**: names, project-relative paths, dependency kinds and ranges,
  relation names, confidence tiers, counts, one commit id, one program path, times. No file's text, no
  node label from a graph file, no environment.

## The cargo arm: what runs

`cargo_command(cargo, root)` builds exactly:

```text
cwd:  $HOME
argv: <cargo> metadata --format-version 1 --offline --no-deps --manifest-path <root>/Cargo.toml
env:  inherited, plus RUSTUP_AUTO_INSTALL=0 and CARGO_NET_OFFLINE=true
```

`<cargo>` is `tervin_core::binaries::locate("cargo")`'s path, the one PATH implementation
(`crates/tervin-core/src/binaries.rs:232`); `NotInstalled` and `Unproven` return `Located::note` as the
error, never a guess. It runs through `binaries::run_briefly_for_status` (`:529`) with `CARGO_TIMEOUT`, and
its stdout is bounded by `CARGO_OUTPUT_BYTES`.

What `research.md` R1 measured, and the review is asked to break:

1. **The repository cannot choose the program.** A `rust-toolchain.toml` `path` ran its own `cargo`
   through the rustup proxy when cargo was started inside the repository, and did not when it was started
   from outside with `--manifest-path`. Is `$HOME` a safe neutral directory? A `rust-toolchain.toml` or a
   `rustup override` in `$HOME` or `/Users` is the person's own choice, not the repository's; is there a
   case where it is not?
2. **The repository's cargo configuration runs nothing.** `.cargo/config.toml`'s `build.rustc`,
   `build.rustc-wrapper` and `build.rustc-workspace-wrapper` ran under a resolving `cargo metadata` and did
   not under `--no-deps`, from inside or outside; and from outside, the repository's configuration was not
   read at all. Is there a configuration key `cargo metadata --no-deps` acts on that starts a process
   (`[alias]` cannot shadow a built-in; `[env]` applies to build scripts and `rustc`, which do not run;
   `credential-provider` runs only for registry access, which `--offline` and `--no-deps` exclude)?
3. **Nothing is written.** A resolving run wrote `Cargo.lock` into the repository; `--no-deps` left the
   tree byte-identical. The test is `reading_a_cargo_workspace_writes_nothing_into_it`.
4. **Nothing is fetched.** `--offline`, `CARGO_NET_OFFLINE=true`, and `RUSTUP_AUTO_INSTALL=0` so an absent
   default toolchain fails rather than downloads (refused in the experiment with "is not installed").
5. **What a member's `Cargo.toml` can do.** Cargo parses every member's manifest. A manifest cannot run
   code at parse time (build scripts run at build time), but `workspace.members` globs and `path`
   dependencies can name directories outside the project. The reader takes `manifest_path` and
   dependency `path` values as data, places each relative to the root, and names any outside it without
   opening it. Is there a manifest field that makes `cargo metadata --no-deps` read a file outside the
   workspace in a way that matters (it reads, and the answer says so; it does not run)?
6. **The environment.** The command inherits Tervin's environment, as every spawn through `binaries` does.
   Should it instead be cleared to a minimal set? The plan's default is to inherit, because `HOME`,
   `PATH`, `CARGO_HOME` and `RUSTUP_HOME` are what make the person's cargo theirs.

## The node and graph-file arms: what is read

- **Confinement.** Every file is resolved and checked by `confined_to_project` (`commands.rs:6752` in
  `read_project_text`, `:2335` in `review_attribution`). Directory symlinks are not followed by the
  workspace walk; a symlinked manifest is refused by name.
- **Bounds before reading.** Each manifest is checked against `block_engine::workspace_dir::MAX_MEMBER_BYTES`
  (256 KiB) from its metadata; the graph file against `MAX_GRAPH_FILE_BYTES` (128 MiB); the walk against
  `MAX_WALK_DIRS`; references against `MAX_REFERENCE_DEPTH`. Hitting a bound is said in the answer.
- **Parsers.** `serde_json` for `package.json` and the graph file; `jsonc_to_json` then `serde_json` for
  `tsconfig.json`; `serde_norway` for `pnpm-workspace.yaml`, whose `unsafe-libyaml-norway` is not
  memory-safe Rust, as `block-engine` already records for `.tervin/`, and which
  `a_yaml_bomb_is_rejected_rather_than_expanded` in `block-engine` measured against an alias bomb. Is the
  256 KiB bound plus that measured behaviour enough for a file nobody on this machine wrote?
- **Nothing in a file chooses anything.** No field of any of these files names a program, and none is used
  as a path outside the root: a `references[].path`, a workspace pattern or a `.graphify_root` that resolves
  outside is named and not followed. `graphify` and `unknot` are never started.
- **The graph file is somebody else's claim.** `INFERRED` and `AMBIGUOUS` links are counted and not
  returned as pairs; a node with an empty `source_file` or `external: true` places nothing; a file whose
  `.graphify_root` is another root is refused.

## What the review is asked about the surface itself

- Is one command with a `source` enum the right shape, or should the arm that starts a process be its own
  command so that a reader of `generate_handler!` sees it by name? The plan chose one command for one
  confinement and one bound table (`plan.md`, Complexity Tracking).
- `disclosure.rs` decides what readers outside the process see. `code_map_read` is a window command only;
  `tervin mcp` and `tervin ctl` gain nothing. Confirm nothing here needs a disclosure arm.
- Event names and command names are bare strings on both sides (`docs/ARCHITECTURE.md`, "Phase 3 added no
  events"); `ipc.registered.test.ts` holds that `code_map_read` has an `invoke()` caller, which is the only
  binding that exists.

## Tests that hold the answers

`the_cargo_command_starts_in_home_with_fixed_arguments_and_no_network`,
`reading_a_cargo_workspace_runs_nothing_the_repository_names`,
`reading_a_cargo_workspace_writes_nothing_into_it`,
`a_cargo_that_was_not_found_says_the_binaries_sentence_and_unproven_is_never_not_installed`,
`only_the_cargo_arm_starts_a_process_and_nothing_here_writes`,
`a_reference_outside_the_project_is_named_and_not_read`,
`a_symlinked_workspace_directory_is_not_followed`,
`a_manifest_over_the_bound_is_named_without_being_read`,
`a_graph_built_for_another_root_is_refused_by_name`,
`a_graph_file_over_the_bound_is_named_without_being_read`,
`no_label_or_source_text_crosses_in_the_answer`.

## Findings and resolution

None yet.
