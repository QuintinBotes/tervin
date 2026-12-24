# Feature Specification: The code map

**Feature Branch**: `053-code-map` (specified on `spec-053-graphs`, from `redesign-shadcn`) | **Created**: 2026-11-16 | **Status**: Draft
**Input**: the owner, 2026-11-16: "Can we have some sort of graph view to see 1 how the code all fits together and 2 how the agents interact with each other or the threads." Part 2 is spec 010, re-planned the same day. This spec is part 1, with the architecture decisions the coordinating session holds: Tervin draws the map and does not parse source code; structure comes from sources that already know it; nothing leaves the machine; nothing runs on opening the view; the repository's files are data and never choose what runs.

## Context

- **What exists.** The agent graph dock (`ui/src/surfaces/terminal/Dock.tsx`) draws Threads and roles on `ui/src/design/tervin/Graph.tsx` with a `dagre` layout (`graph-layout.ts`). It is a 360px column of the Terminal surface, closed by default and opened by the palette's "Show the agent graph dock" (spec 048 T054). Nothing in the tree draws the code's structure. **Since the owner's decision of 2026-11-16 (D1) both graphs move to a surface of their own, Graph, and the column stays as a preview of the agent graph** (spec 010 T068 to T070).
- **What already knows the structure** (`research.md` R1 to R5): `cargo metadata` knows a Rust workspace's crates and the path dependencies between them; `package.json` workspaces and `pnpm-workspace.yaml` know a TypeScript monorepo's packages and their declared dependencies; `tsconfig.json` `references` know which TypeScript project's build reads which; graphify's `graphify-out/graph.json` knows, as of the commit it was built at, which file imports and calls which. Unknot documents no file another tool can read.
- **What the window already holds about agents** (`research.md` R6, R7): `file.read`, `patch.proposed`, `patch.applied` and `file.changed` carry file paths, from Claude Code, ACP agents and Codex, on every Thread this window holds events for. Command lines and tool summaries mention paths in text and are not evidence.
- **The redesign draws no code map** and no graph (`research.md` R10).

## User Scenarios & Testing

### User Story 1 - The Rust workspace, when asked (Priority: P1)

A person on a Rust repository opens the code view and presses "Read the Cargo workspace". The crates appear with the path dependencies between them, and the view says which source drew them, when, and with which cargo.

**Why this priority**: this repository is one, and it is the smallest source that answers "how does the code fit together" at the level the owner asked for.

**Independent Test**: a real cargo workspace in a temporary directory, read through the real command with the real `cargo` (the test returns early, saying so, where no cargo resolves).

**Acceptance Scenarios**:

1. **Given** the code view opened for the first time, **Then** nothing has been read or run, and each source the project root has is offered as a row that says what it will do: "Read the Cargo workspace: runs `cargo metadata --no-deps --offline` from your home directory".
2. **Given** a workspace whose `b` depends on `a` by path and `a` on `serde` from the registry, **When** read, **Then** two nodes and one edge `b → a` are drawn, the header reads "Cargo workspace, read 10:42:13 by /…/cargo", and `a`'s inspector says "1 registry dependency, not drawn".
3. **Given** `session-manager`'s dev-dependency on itself, **Then** no edge and no loop is drawn, and its inspector lists "dev-dependency on itself (features for its own tests)".
4. **Given** a repository whose `.cargo/config.toml` names a `rustc-wrapper` and whose `rust-toolchain.toml` names a toolchain by `path`, **When** read, **Then** neither program runs, and the repository's files are byte-identical afterwards.
5. **Given** a machine where `binaries::locate("cargo")` answers `NotInstalled` or `Unproven`, **Then** the row says `Located::note`'s sentence verbatim and offers nothing that would fail silently; `Unproven` is never worded as not installed.
6. **Given** cargo exits with a failure, **Then** the view says "cargo metadata exited with status N" and draws no map, rather than an empty one.

### User Story 2 - A way into one package (Priority: P1)

A person presses a package and sees what is inside it one directory level at a time, with the agent overlay at every level.

**Independent Test**: a dom test over the real `fs_list_dir` shape; a pure test of path placement.

**Acceptance Scenarios**:

1. **Given** the crate map, **When** `agent-runtime` is opened, **Then** its directories and files at one level are the nodes (from `fs_list_dir`), a path above the map says where the reader is ("Cargo workspace / agent-runtime / src"), and a control returns to the level above.
2. **Given** no graph file has been read, **Then** the level inside a package has no edges, and says "Neither Cargo nor package.json knows which module uses which. A graph file another tool wrote is where module edges come from." It never draws a guess.
3. **Given** a directory `fs_list_dir` reports as ignored by git, **Then** it is drawn as ignored, in words.

### User Story 3 - Which modules this session's agents read or changed (Priority: P1)

A person running three agents sees, on the map, that all three are in `rules-engine`, and which files each read, proposed to change and changed.

**Why this priority**: it is what the map adds beyond what a dependency viewer already gives, and it is the owner's second question asked of the first picture.

**Independent Test**: `codemap.test.ts` over real event shapes from each adapter; `codemap.dom.test.tsx` over the drawn counts.

**Acceptance Scenarios**:

1. **Given** three Threads whose `file.read` and `patch.applied` events name files under `crates/rules-engine/`, **Then** that node carries "3 Threads" in words, and its inspector lists each Thread with "read 4 files, changed 2", each file named with when.
2. **Given** a Thread whose only mention of `crates/rules-engine/src/policy.rs` is a `command.started` for `cat crates/rules-engine/src/policy.rs`, or a `tool.requested` whose summary names it, **Then** nothing is drawn for it. No event said the agent touched the file.
3. **Given** a `patch.proposed` with no `patch.applied` after it, **Then** the file is listed under "proposed a change to", never under "changed".
4. **Given** a Codex Thread, **Then** its inspector says "Codex reports changes, not reads" rather than counting it as reading nothing.
5. **Given** a Thread in its own worktree whose `patch.applied` names `<worktree>/crates/tervin-core/src/ids.rs`, **Then** it is placed on `tervin-core`, by its position in the repository the worktree was cut from; **Given** a Thread launched in `crates/rules-engine` with the working tree shared, **Then** its read of `crates/rules-engine/src/policy.rs` is on `rules-engine` and the launch directory is not a second root; **Given** a Thread of another project kept in the window, **Then** its paths are outside this map; **Given** a path under neither the project nor a Thread worktree (a plans file in the agent's home directory), **Then** it is counted under "outside this map" and placed nowhere.
6. **Given** the Graph surface's timeline scrubbed to minute 3, **Then** the overlay counts only events at or before the playhead, the same `cut` the agent graph uses.
7. **Given** a Thread read back from the database and never opened, **Then** the overlay names it as not included, because the window does not hold its events.

### User Story 4 - TypeScript workspaces and project references (Priority: P2)

**Independent Test**: real `package.json`, `pnpm-workspace.yaml` and `tsconfig.json` files written into a temporary directory, read through the real command.

**Acceptance Scenarios**:

1. **Given** `"workspaces": ["packages/*"]` and three directories under `packages/`, two with a `package.json`, **Then** two package nodes; the third is not a package and is not drawn as one.
2. **Given** `pnpm-workspace.yaml` with `packages: ["packages/*", "!packages/legacy"]`, **Then** `packages/legacy` is not a node, and the root package is one (pnpm always includes it).
3. **Given** `web` declaring `"ui": "workspace:*"` and a workspace package named `ui`, **Then** one edge `web → ui` whose title reads "declares ui workspace:*", never "uses" or "links".
4. **Given** a `tsconfig.json` with `references: [{ "path": "../ui" }]`, comments, and `"@/*"` inside a string, **Then** one edge labelled "references (tsc --build)", and the comments and the string do not break the read.
5. **Given** this repository (one `package.json`, no workspaces, no references), **Then** one TypeScript node, and the view says why there is only one.

### User Story 5 - Module edges from a graph file another tool wrote (Priority: P2)

**Independent Test**: a real `graph.json` written by graphify, committed as a fixture with the command that produced it, read through the real command.

**Acceptance Scenarios**:

1. (amended after review round 1, finding 8) **Given** a `graphify-out/` directory at the project root, **Then** the row reads "Read graphify-out/graph.json, a graph graphify wrote", naming no commit and no time, because the root listing it is built from knows neither; nothing is read until it is pressed, and a `graphify-out/` with no `graph.json` is said by the read.
2. **Given** the file read, **Then** the top level is the repository's directories, edges between them are graphify's `EXTRACTED` import-family links rolled up to the level on screen, and the header says "graphify 0.9.108, built at 5a8bd6d, written <mtime>; HEAD is 7f9e887", or "built at HEAD" when the two are equal. HEAD is the one this window last observed for this project (its `git_status`); with none, the header says "HEAD not observed in this window" and nothing asks git for it. No commit count is drawn: nothing in the tree asks git for one, and a commit is the claim that matters.
3. **Given** links graphify marked `INFERRED` or `AMBIGUOUS`, **Then** none is drawn, and the header counts them: "2,225 links graphify inferred are not drawn".
4. **Given** a link whose target is a manifest, `package.json` or `Cargo.toml`, **Then** it is counted as "imports a declared third-party package" and not drawn as an edge to the manifest.
5. **Given** a file whose `.graphify_root` names another checkout, **Then** it is refused by name: "this graph describes /…/tervin, not this project".
6. **Given** a file over the bound, **Then** it is named with its size and not read.

### Edge cases

- **A project with none of the sources** draws one sentence: which files it looked for at the root, and that none was there.
- **A source that disagrees with another**: the map shows one source at a time and never merges two, because neither source says the other's node is the same thing (D10).
- **A workspace member outside the project root** (a `path` dependency into `../`) is named in the inspector as outside and not opened.
- **Symlinked directories** are not followed, for `.tervin/`'s reason: a cloned repository can link to `/` (`docs/ARCHITECTURE.md`, "The project's `.tervin/` is somebody else's text").
- **The project root changes** while a map is drawn: the map is dropped and the view returns to the offer, because a map of the last project under this one's name is a false picture. An answer that arrives after the change, including after a return to the same project, is dropped (FR-016).
- **`prefers-reduced-motion`**: the map has no loop of its own; a live Thread on the overlay is said in words.

## Requirements

### Functional Requirements

- **FR-001** (amended 2026-11-16, D1 decided) The code view is the **Code** view of the Graph surface (`graph`, under More, full width), beside spec 010's **Agents** view and over the same timeline, opened by the surface's view switch or by the palette row "Show the code map", which opens the Graph surface on that view. A map read this session survives leaving the surface and coming back; a project change drops it.
- **FR-002** Opening the view reads one thing: a listing of the project root through the existing `fs_list_dir`, to know which sources are present. It runs nothing and reads no source until its row is pressed (D2).
- **FR-003** One new host command, `code_map_read(source)`, with `source` one of `cargo`, `node`, `graph_file`, and no path parameter: the project is read from the host's state, as `role_list` reads it. It is an addition to the IPC command surface and waits for `review-gate.md` and its review.
- **FR-004** (amended after review round 1) `cargo`: `tervin_core::binaries::locate_cached("cargo")`, which never starts the login-shell probe and answers "could not check" when it has no answer, started from the person's home directory, as `cargo metadata --format-version 1 --offline --no-deps --manifest-path <root>/Cargo.toml` with `RUSTUP_AUTO_INSTALL=0` and `CARGO_NET_OFFLINE=true`, through `binaries::run_bounded` with a bounded time and an output bound enforced while reading, past which the answer is an error and never a map. Cargo is the only process this path starts: no `git`, no login shell. Nodes are workspace members; edges are path dependencies between members, `normal` and `build` drawn, `dev` listed and not drawn (D9), a self-dependency never drawn; registry dependencies counted per member.
- **FR-005** `node`: the root `package.json`'s `workspaces` (an array of paths or globs) or the root `pnpm-workspace.yaml`'s `packages` (globs with `!` exclusions, the root always included), expanded over directories inside the project that hold a `package.json`; edges from a member's dependency fields to another member's `name`, labelled with the range. Then every `tsconfig.json` at the root and in each member, and the files their `references` name, transitively and bounded; an edge per reference. `tsconfig` is read as JSON with comments and trailing commas, by a reader that tracks strings.
- **FR-006** `graph_file`: `graphify-out/graph.json` at the project root only (D3), size-checked before it is read, parsed as node-link JSON, refused when `.graphify_root` names another root, and reduced on the host to file pairs: for each ordered pair of repository files, the count of links per relation and per confidence, both ends' nodes having a non-empty `source_file` and neither being `external`. Links inside one file are dropped; links to a manifest are counted apart. The answer carries `graph.graphify_version`, `built_at_commit` and the file's modification time, and no HEAD (US5.2). Every file this arm and the `node` arm read is read with a bound enforced by the read, past which it is refused by name.
- **FR-007** Every answer names its source, the time Tervin read it, the program or file it came from, and **what the source cannot tell**, in the source's own sentence: "Cargo knows crates, not modules"; "package.json knows declared dependencies, not imports"; "tsconfig references are build order, not imports"; "graphify's picture as of <commit>; links it inferred are not drawn".
- **FR-008** Every bound is a named constant with its reason, and hitting one is said ("Stopped at 2,000 packages; the rest are not drawn") and never presented as the whole.
- **FR-009** The way into a node is `fs_list_dir` on its directory, one level at a time. Edges at a level below the top exist only from a graph file, rolled up from file pairs by path prefix to the children on screen.
- **FR-010** The overlay is derived in the window from the events it holds, by a pure function, from these payload fields only: `file.read.path` (read), `patch.proposed.files[].path` (proposed), `patch.applied.files[].path` and `file.changed.change.path` (changed). No other field, no `summary`, no command line and no `links[]` entry is read for it. (Amended after review round 1, finding 3.) "Read" needs evidence the read completed: the adapters write `file.read` from a successful result since `e994112`, and a `file.read` without its call's successful `tool.completed` immediately before it, which is every one an earlier build stored, is "asked to read".
- **FR-011** (amended after review round 1, findings 1 and 7, and round 2, finding 1) A path is placed by: reading it against the event's `cwd` if relative; if it is under the recorded worktree of a Thread whose `placement` is `isolated` (derived per render, so a Thread launched after the map was read is included), translating it to the same position under that worktree's recorded `repo`; taking it relative to the map's one root, by whole path components; and matching it to the deepest node whose directory holds it. A `shared` placement is the launch directory and is never a root. A path not under the map root after that is counted under "outside this map". Nothing on this path asks git for worktrees.
- **FR-012** The overlay on a node is a number and a word ("3 Threads"), never a colour alone and never a node state: a package is not "Running". The inspector lists each Thread, its runtime, and its read, proposed and changed files with their times. A Thread whose runtime reports no reads says so (Codex). The overlay honours the Graph surface's playhead `cut`.
- **FR-013** The transcript reader writes `file.changed` for an observed Claude Code session only once the tool's result says the edit succeeded (`research.md` R6, the finding). This lands before the overlay draws "changed".
- **FR-014** Nothing leaves the machine: no network, no source sent anywhere, no file contents in the answer (the graph file's reduction carries paths, relation names and counts, never source text or a node's label).
- **FR-015** Nothing on this path writes. `code_map.rs` has one process route, the cargo arm, and no write; a structural test fails the build if a second route or a write appears, as `no_route_here_writes_or_runs_anything` does for `.tervin/`, and an execution test reads every arm with a marking `git`, `$SHELL`, fsmonitor and clean filter planted and finds no mark, because a helper the module calls can start a process the module's own text does not name.
- **FR-016** (review round 1, finding 4) An answer is kept only for the request that asked for it: the host names the root it read, the window raises a generation on every project change, and an answer whose root or generation is not the one its press captured is dropped.

### Key Entities

- **CodeMap** `{ source, root, read_at, origin: { program?, file?, version?, built_at_commit?, modified_at? }, nodes: CodeNode[], edges: CodeEdge[], file_pairs: FilePair[], cannot_tell: string, not_drawn: Record<string, number>, truncated?: string, outside: string[], notes: string[] }` (no `head`: the window's observed HEAD is drawn beside it; `notes` are the read's own sentences: a file refused by name, a form not read, a cycle stopped; as built in T008 to T016, snake_case as the host serialises it)
- **CodeNode** `{ id, name, dir (project-relative), kind: crate | package | tsproject | directory, detail }`
- **CodeEdge** `{ from, to, kind: path-dep | build-dep | declares | references, label }`
- **FilePair** `{ from, to, relations: Record<relation, count> }`, `EXTRACTED` links only: every other confidence is counted in `not_drawn` by name and never makes a pair (T015's `an_inferred_link_is_counted_and_never_a_pair`)
- **CodeTouch** (window only) `{ threadId, path, verb: read | asked | proposed | changed, at, eventId }`

## Success Criteria

- **SC-001** Opening the code view and closing it again leaves no process started and no source read: a dom test spies on the API and sees `fs_list_dir` and nothing else.
- **SC-002** Reading this repository with `cargo` draws the eleven crates and the path dependencies `docs/ARCHITECTURE.md` draws, and the Rust test that reads a temporary workspace with both traps planted finds no mark and an unchanged tree.
- **SC-003** `a_shell_command_that_names_a_file_puts_nothing_on_the_map` and `a_proposed_change_is_never_counted_as_a_change` pass, and the overlay's input is one table of four payload fields.
- **SC-004** Every answer's header names its source, its read time, and what it cannot tell; a test per source reads the sentence.
- **SC-005** `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck` green, with `docs.cratemap.test.ts`, `ipc.registered.test.ts`, `exports.reachable.test.ts` and `empty.dom.test.tsx` named in the commit that moves each bound pair.

## Assumptions

- Cargo's `--format-version 1 --no-deps` output keeps the fields `research.md` R1 quotes; the reader declares only those and ignores the rest.
- graphify's `graph.json` keeps `nodes[].source_file`, `links[].relation` and `links[].confidence`; a file without them is refused by name, not half-drawn.
- Spec 010 T021 adds pan and zoom to `Graph.tsx`. Until it lands the code view fits its viewBox, which serves the eleven-crate top level and not much more.

## Decisions for the owner

Each has a default that the plan builds on.

1. **D1 Where the map lives. Decided by the owner on 2026-11-16, through the coordinating session: its own surface, not a dock view.** A surface named Graph under More in the sidebar, full width, with Agents (spec 010) and Code (this spec) as its two views and one timeline under both; the Terminal's column stays as a small live preview of the agent graph. The default this spec was written on, a fourth view of the 360px dock, is withdrawn. The surface count moves from eight to nine in spec 010's T069, which builds the surface; this spec adds the Code view to it and moves no count.
2. **D2 What opening the view reads.** Default: only the root listing; every source on press. Alternative: read the manifest files on open (they run nothing), cargo still on press.
3. **D3 Which graph files.** Default: `graphify-out/graph.json` at the project root, nothing else, no file picker. Alternative: a file the person picks (`tauri-plugin-dialog` is already a dependency), which widens what the command can be pointed at and goes back to review.
4. **D4 Unknot.** Default: not read; it documents no file another tool can read (`research.md` R5). Revisit when it does.
5. **D5 Links graphify inferred.** Default: not drawn, counted in the header. Alternative: a toggle that draws them dashed and labelled "inferred by graphify".
6. **D6 Which graphify relations make a module edge.** Default: the import family (`imports`, `imports_from`, `re_exports`, `dynamic_import`, `depends_on`); the others counted per relation in the inspector.
7. **D7 Whose events the overlay reads.** Default: the Threads this window holds events for. Alternative: also `review_attribution`'s stored record, which answers "changed" across sessions and never "read".
8. **D8 Remembering a map across launches.** Default: no; it is read again on press. Storing it is a settings row or a schema change, and the latter is a gated one.
9. **D9 Rust dev-dependency edges.** Default: listed in the inspector, not drawn.
10. **D10 One source at a time.** Default: yes, a switch between the sources read. Merging two pictures would assert that two sources' nodes are one thing, which neither says.
11. **D11 Which toolchain reads the workspace.** Default: the person's default, by starting cargo from their home directory, so the repository cannot choose the program (`research.md` R1). Alternative: honour a `rust-toolchain.toml` `channel` (never `path`), which lets the repository choose a version and, with auto-install off, fail where it is absent.
