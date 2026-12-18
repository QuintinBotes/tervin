# Implementation Plan: The code map

**Branch**: `053-code-map` (planned on `spec-053-graphs`, from `redesign-shadcn`) | **Date**: 2026-11-16, amended the same day for D1's answer and again for review round 1's findings (`review-gate.md`, "Round 1 findings and answers") | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

## Summary

The **Code** view of the Graph surface (`graph`, under More, beside spec 010's Agents view; D1,
decided by the owner on 2026-11-16) draws the project's structure from a source that already knows it, chosen and read when the person presses it, and draws this window's Threads on it:
which modules each one read, proposed to change and changed. Tervin parses no source code.

Three things are built:

1. **One host command, `code_map_read(source)`**, in a new `crates/tervin-app/src/code_map.rs`, with
   three arms: `cargo` (runs `cargo metadata` the one way `research.md` R1 measured as safe), `node`
   (reads `package.json`, `pnpm-workspace.yaml` and `tsconfig.json` files as data) and `graph_file`
   (reads graphify's `graph.json` as data and reduces it to file pairs). It is the only gated change,
   and `review-gate.md` is its plan.
2. **One pure module in the window, `codemap.ts`**, that places the paths four event payloads carry
   onto the map and rolls file pairs up to the level on screen. It reads nothing over IPC.
3. **One fix in the transcript reader**, so that an observed Claude Code session's `file.changed` is a
   change and not a request (`research.md` R6). Not gated; it lands before the overlay says "changed".
   Built (T005).
4. **One fix in two adapters**, so that `file.read` is a read that completed and not a request (review
   round 1, finding 3). Built in `e994112` (T021); "The read fix" below.

Everything else is reused: `Graph.tsx` and `graph-layout.ts` draw it, `fs_list_dir` is the way into a
package, the map's root and each isolated Thread's recorded worktree place a path, and the window's last
`git_status` answer gives HEAD. Nothing on the map path asks git anything or starts a login shell
(review round 1, finding 1; `review-gate.md`, "What this path may start").

## Technical Context

**Language/Version**: Rust 1.82 MSRV (host), TypeScript with React 19 (window).

**Primary Dependencies**: none new to the lockfile. `tervin-app` gains two direct dependencies that are
already in `Cargo.lock`: `serde_norway` 0.9.42 (what `block-engine` reads `.tervin/` YAML with, for
`pnpm-workspace.yaml`) and `globset` (already present through `ignore`, for workspace patterns). The
`Cargo.toml` line for `serde_norway` repeats `block-engine`'s note that its `unsafe-libyaml-norway` is
not memory-safe Rust reading somebody else's text.

**Storage**: none. Nothing is persisted (D8); no SQLite schema, settings row or file is written.

**Testing**: `cargo test -p tervin-app --test code_map` against real temporary workspaces, the real
`cargo` (each test returns early, saying so, when `binaries::locate("cargo")` finds none), real
manifest files and a real graphify output committed as a fixture; `pnpm exec vitest run
--maxWorkers=4` for `codemap.ts` over real event shapes and dom tests for the view;
`cargo test -p agent-runtime` for the transcript fix over a real transcript excerpt.

**Target Platform**: macOS.

**Performance Goals**: none asserted. `cargo metadata --no-deps` took 0.02 s on this repository and
Python parsed the 20.2 MB graph file in 0.09 s (`research.md` R1, R4); T018 times the Rust reduction of
that file and writes the figure in the commit message, not as a claim in a document.

**Constraints**:

- *Nothing runs on opening the view* (FR-002). The one read on open is a root listing through the
  existing `fs_list_dir`.
- *The repository never chooses what runs.* `cargo` is resolved by `tervin_core::binaries` from the
  person's PATH, started from their home directory with `--manifest-path`, with fixed arguments; the
  only input taken from the repository is the path `<root>/Cargo.toml`. This holds within the person's
  own environment and home configuration, which the gate states (`review-gate.md`, item 1).
- *Cargo is the only process.* No `git`, no login shell, no helper that starts either: the overlay's
  roots come from recorded placement, HEAD from what the window already observed, and cargo's path from
  `binaries::locate_cached`, which never starts the login-shell probe.
- *Every read is bounded while it reads.* Cargo's stdout through `binaries::run_bounded`, every file
  through `read_bounded`; past a bound is an error that names it.
- *Nothing leaves the machine.* `--offline`, `CARGO_NET_OFFLINE=true`, `RUSTUP_AUTO_INSTALL=0`; no file
  contents cross IPC; the graph file's reduction carries paths, relation names and counts.
- *Nothing on this path writes* (FR-015).
- *An agent touched a file only if a payload field says so* (FR-010).
- *State that changes per frame does not live in React*: the overlay is derived per render from the
  store's events and the playhead, as `useFleet` derives the graph, and pan and zoom are spec 010's.
- *The redesign's rules*: no colour outside the theme file, a count and a word rather than a colour,
  12px text, glow only under `data-live` (the code view draws none of its own).

**Scale/Scope**: one Rust module and one test file; one TypeScript module, one hook, one component and
their tests; edits to `Graph.tsx`, `graph-layout.ts`, `GraphSurface.tsx`, `store.ts`, the palette, `api.ts`,
`lib.rs`, `transcript.rs`; one section of `docs/ARCHITECTURE.md`. No surface count moves here: spec
010's T069 builds the surface and moves them.

## Constitution Check

| Principle | Status | How |
|---|---|---|
| I Honesty | Pass | Every map names its source, read time and what that source cannot tell; nothing inferred is drawn; the overlay reads four payload fields; "proposed" is never "changed"; the transcript fix removes a false "changed". |
| II Real-thing testing | Pass | Real cargo, real workspaces with real traps, real manifests, a real graphify output, real event shapes. Stated limit: the fixture is graphify's output on a small project, not on this repository, because the 20 MB file is not committed. |
| III Consent | Pass | Nothing is sent; nothing runs until pressed. |
| IV Gate integrity | Pass with required review | One new IPC command, planned in `review-gate.md`, reviewed before its code. No rules, approvals, audit, seal, schema or shell hook is touched. |
| V Out-of-process | Pass | cargo is a separate process run briefly; graphify and Unknot are never run. |
| VI Host neutrality | Pass | The overlay reads the provider-neutral vocabulary; a runtime's absent reads are its capability, said per runtime, not coded per id. |
| VII One list | Pass | The four overlay fields are one table in `codemap.ts`; the Graph surface's views are one list (`GRAPH_VIEWS`) that this joins; the graph file's import family is one constant; the manifest size bound is `block_engine::workspace_dir::MAX_MEMBER_BYTES`, not a second number. |
| VIII Smallest change | Pass | One command with three arms instead of three commands; no new crate or package. The surface it is drawn on is spec 010's T069, by the owner's decision, and this spec adds a view to it rather than a surface. |

## Where it is drawn

**Decided by the owner on 2026-11-16, through the coordinating session (D1): its own surface, not a
dock view.** The code map is the **Code** view of the Graph surface, which spec 010's T069 adds: id
`graph`, under More in the sidebar after History, lazy inside the one `Suspense` boundary, with
`graphView: "agents" | "code"` in the store and `showGraph(view)` beside `showBoard` and `showHistory`.
This spec adds `code` to the surface's one list of views, `GRAPH_VIEWS`, which makes the `PageHeader`'s
switch appear (Agents, Code). The palette gains "Show the code map", which calls `showGraph("code")`.
The Terminal's column is spec 010's preview of the agent graph and draws no code map.

Inside the view, full width, top to bottom: the offer (one row per source the root has, each saying
what pressing it does) or, once read, the header (source, read time, origin, the cannot-tell sentence,
the not-drawn counts, a switch between sources already read); a breadcrumb; the canvas; the inspector,
as spec 010 draws it. The surface's one timeline is under both views and its playhead cuts the overlay.

A surface is unmounted when it is left, where the dock stayed mounted while somebody worked in the
terminal beside it. So the maps read this session are held in the store as `codeMaps`, not persisted
(D8), and dropped when `environment.project_root` changes: leaving the surface and coming back keeps a
map and reads nothing again. The breadcrumb is the view's and starts at the top level on each visit.

**An answer is kept only for the request that asked for it** (review round 1, finding 4). The store's
`codeMapGeneration` is raised on every adoption of a project root, and `codeMaps` records the root and
generation its maps were read under. A press captures both; its answer is kept only if the generation is
unchanged and the answer's `root` is the captured root. Clearing the maps alone let a read of A, started
before a switch to B, fill B's cache, and A then B then A again defeats a check on the root string.

What the placement moves for this spec's window code: `codemap.ts`, `useCodeMap.ts` and their tests are
in `ui/src/surfaces/graph/`, not `surfaces/terminal/`, and reach the window only through `GraphSurface`,
so they are in its lazy chunk and nothing of the code map is fetched at launch.

## The host command

`code_map_read(source: "cargo" | "node" | "graph_file") -> CodeMap`. The project root is read from
`AppState` once, at the start, never passed, as `role_list` does (`crates/tervin-app/src/work.rs:1229-1238`),
and returned as `CodeMap.root`. Work runs on the blocking pool.

**`cargo`.** `binaries::locate_cached("cargo")` (new in `tervin-core`, T023): the inherited `PATH`, then
the login `PATH` only if `binaries`' cache already holds one, taking the cache's lock with `try_lock`
polled until `LOOKUP_DEADLINE`, so it never starts the login-shell probe and never waits behind one in
flight; on `NotInstalled` or `Unproven`, an error carrying `Located::note`. Otherwise `Command::new(path)`
with `current_dir(dirs::home_dir())`, args `metadata --format-version 1 --offline --no-deps
--manifest-path <root>/Cargo.toml`, env `RUSTUP_AUTO_INSTALL=0` and `CARGO_NET_OFFLINE=true`, through
`binaries::run_bounded(command, CARGO_TIMEOUT, CARGO_OUTPUT_BYTES)` (new, T024; stderr discarded). The
drain reads through `take(limit + 1)` and a byte past the limit kills the child and returns
`RunFailure::Overflow`, so the bound is on what is held, not on what is kept afterwards;
`run_briefly_for_status` becomes the same function with no byte bound. A non-zero status is an error
naming the status: cargo's own message is not read, which is a stated limit. The command is built by one
function, `cargo_command(cargo, root)`, so a test can read its arguments, environment and directory
without running it, and the read by `read_cargo(root, max_bytes)`, so a test can reach the overflow with
a small bound and a real manifest. Parsed into a struct that declares only the fields `research.md` R1
quotes.

**`node`.** Root `package.json`'s `workspaces` (array) or root `pnpm-workspace.yaml`'s `packages`;
patterns compiled with `globset`, matched against directories under the root found by a walk that does
not follow symlinks and stops at a bound; a match is a member only if it holds a `package.json`; pnpm's
root always included. Edges from the four dependency fields to member names. Then `tsconfig.json` at the
root and in each member, and the files their `references` name, read by `jsonc_to_json` (a reader that
drops `//` and `/* */` comments and trailing commas outside strings) and `serde_json`. Every file is
checked against `MAX_MEMBER_BYTES` from its metadata before it is opened, so one already over is named
without being read; read by `read_bounded(path, MAX_MEMBER_BYTES)`, which reads through `take(max + 1)`
and refuses by name a file that grew past the bound after the check; and confined to the root by
`confined_to_project`, the helper `fs_read_text` and `review_attribution` already use
(`commands.rs:6752`, `:2335`).

**`graph_file`.** `<root>/graphify-out/graph.json`, size-checked against `MAX_GRAPH_FILE_BYTES` before
it is opened and read by `read_bounded` under the same bound; `.graphify_root`, if present, compared with
the project root; parsed by `serde_json` into structs that declare `graph`, `built_at_commit`,
`nodes[].{id, source_file, external}` and `links[].{source, target, relation, confidence}`; reduced to
`FilePair`s. The answer carries graphify's version, `built_at_commit` and the file's modification time,
which the header draws after the read and the offer never does (round 1, finding 8). **No HEAD is read
here**: the header takes `head_sha` from the window's last `git_status` answer when its `root` is this
project, and says "HEAD not observed in this window" when there is none. A `graphify-out/` without a
`graph.json` is said by the read.

**Bounds**, each a constant with its reason in the code:

| Constant | Value | Reason |
|---|---|---|
| `CARGO_TIMEOUT` | 30 s | 0.02 s measured here; the bound is for a hung rustup proxy or a cold network filesystem, not for cargo's work, and over it the answer is "Tervin stopped waiting", never an empty map |
| `CARGO_OUTPUT_BYTES` | 32 MiB | 63 KB for 11 packages, about 5.7 KB each; 32 MiB is about 5,000 packages, past the 2,000 `MAX_PACKAGES` draws. Enforced by the read (`run_bounded`), because cargo prints a member's `[package.metadata]` whole and a check after collection bounds nothing |
| `LOOKUP_DEADLINE` | 250 ms | how long `locate_cached` polls for the PATH cache's lock; the lock is held across a login-shell probe of up to its own timeout, and this path answers "could not check" rather than wait behind one |
| `MAX_MEMBER_BYTES` | 256 KiB, reused from `block-engine` | the same bound `.tervin/` members get, for the same reason: somebody else's text, named without being read when over |
| `MAX_PACKAGES` | 2,000 | a ceiling on nodes, said when hit; spec 010 T051 measures the canvas at 200 and 500 |
| `MAX_WALK_DIRS` | 20,000 | the workspace-pattern walk's ceiling, said when hit; `node_modules` and ignored directories are skipped |
| `MAX_REFERENCE_DEPTH` | 16 | `references` are followed transitively; a cycle or a deep chain stops and says where |
| `MAX_GRAPH_FILE_BYTES` | 128 MiB | about six times the real 20.2 MB file for a 1,087-file repository; a bound on memory, since the file is parsed whole |
| `MAX_FILE_PAIRS` | 50,000 | the real file reduces to 3,022; the answer crossing IPC stays well under a few MB |

## The window

- `ui/src/lib/api.ts`: `codeMapRead(source)` and the `CodeMap` types.
- `ui/src/surfaces/graph/codemap.ts` (pure): `OVERLAY_FIELDS` (the four payload fields, one table),
  `touchesFrom(threads, cut)`, `placePath(path, cwd, roots)`, `overlayFor(nodes, touches)`,
  `rollUp(filePairs, level)`, `MANIFESTS` and `IMPORT_FAMILY`. In `surfaces/graph`, not `lib`, as
  spec 010's `fleet.ts` is, so `exports.reachable.test.ts` is not engaged by its internals.
- `ui/src/surfaces/graph/useCodeMap.ts`: the root listing on open; the read on press, kept only under
  the generation and root it was asked for; maps held per source in the store's `codeMaps`, so they
  outlive a visit to the surface; the breadcrumb; `fs_list_dir` for the level below. The overlay has
  one root, the map's own (`CodeMap.root`), and per render one alias for each Thread whose recorded
  `placement` is `isolated`: a path under `worktree.path` is translated to the same position under
  `worktree.repo` and then placed against the map root, so a project opened below its repository root
  keeps its offset and another project's worktree falls outside (round 2, finding 1). A `shared`
  placement is the launch directory, possibly a subdirectory, and adds nothing: its paths are already
  under the map root or under neither. A Thread launched after the map was read places its paths as soon
  as it is on the window (round 1, finding 7); a Thread with no recorded placement (an observed session,
  one from before a restart) has no alias and the inspector says so. **Placement is by the path the
  agent used, as recorded** (review round 3, finding 1): the window resolves no symlink, so a link inside
  the project credits the node the link sits under (`crates/rules-engine/core-src` linking to
  `../tervin-core/src` puts a read of `…/core-src/ids.rs` on `rules-engine`), a link to a target outside
  the project is placed by its inside-looking path, and a project root opened through a symlink can leave that Thread's worktree paths outside this map: a path is outside when, after the recorded alias translation, it is not lexically under the map root (a relative path through the link, such as `../current/x.ts` from a worktree `cwd`, can still land inside). None is detected; the
  inspector says "placed by the path the agent used" wherever it draws an overlay entry (T012). HEAD for a graph
  file is the store's `gitStatus.head_sha` when `gitStatus.root` is the project root. It calls neither
  `threadWorktrees` nor `gitBranches` nor `gitStatus`. Dropped when `environment.project_root` changes.
- `ui/src/design/tervin/CodeMap.tsx`: the offer, the header, the breadcrumb and the inspector, from stock
  components. Markup in `design/tervin` because Tailwind reads that folder.
- `Graph.tsx` and `graph-layout.ts` (`research.md` R8): `GraphView` gains `"code"`; `GraphNodeInput` gains
  an optional `overlay: { count: number; word: string }`, drawn as text beside the node and in its
  `aria-label`, never as a ring or a state; the canvas's `aria-label` is per view; in the code view an
  edge's label is its path's `<title>`, not text on the line. `dagre` lays it out, left to right.

## The transcript fix

`crates/agent-runtime/src/claude/transcript.rs`: a `FileChanges` beside `ShellCalls` (`:171-192`),
bounded the same way, holding a `FileChange` by `tool_use` id; `file.changed` is pushed on the matching
`tool_result` when `is_error` is false, and dropped otherwise. The plan-file recognition and the shell
path are untouched. Review's attribution of observed sessions changes with it, correctly: a refused edit
stops being attributed. Events stored by earlier builds are not rewritten.

## The read fix

Built in `e994112` (T021), from review round 1's finding 3. Claude Code's normaliser wrote `file.read`
from the `Read` request and ACP's from a tool call's `kind: "read"`, so a refused read, or one that
found no file, was on the map as "read". Both now write it from the result, as `patch.applied` already
was: Claude Code on a `tool_result` whose `is_error` is false, ACP on status `completed`; ACP also closes
a tool call that arrives already finished, which is how Tervin's own `fs/read_text_file` answer is
reported. No payload changed shape.

Events stored by earlier builds were written from the request and are not rewritten, and nothing in a
`file.read` says which build wrote it. Since `e994112` both adapters write it immediately after the
successful `tool.completed` of the same call (`tool.completed` is pushed first in both result arms), and
before it they wrote it after `tool.requested`. So the overlay (T025) draws "read" only where the event
before a `file.read` in the same Thread is a `tool.completed` with `is_error` false, and "asked to read"
otherwise. That is evidence of completion for every build, at the cost of a stated limit: it reads order,
and a stream that put another event between the two would draw a completed read as asked.

## Review gates

| Change | Why it is gated | Plan and review | Gated tasks |
|---|---|---|---|
| `code_map_read` | A new command in `generate_handler!`; it starts a process and reads somebody else's files | `review-gate.md`, reviewed in T003 (round 1, NO-GO, answered), T022 (round 2: GO but for T026, and T012's roots) and T027 (round 3, T012 and T026 only) | T007, T008, T010, T013, T014, T015, T016, T023, T024, T026 |

No task touches the rules engine, the ledger, a SQLite schema or a shell hook. The transcript fix
changes what an adapter emits, which is not on CLAUDE.md's list, and it narrows a claim rather than
widening one.

**D1's answer adds no gated change and does not change `review-gate.md`.** The surface is spec 010's
T069: a row in `SURFACES`, a lazy import, a store field, a keymap action with its status, and a glyph,
all window code, with no command, event, schema or hook, and the host keeps no list of surfaces.
`code_map_read` is the same command whichever surface calls it. The one placement-shaped claim in the
gate, that nothing calls it when the view opens, still holds on the surface, and a return to the
surface reads nothing either (`leaving_the_surface_and_coming_back_keeps_the_maps_read_and_runs_nothing_again`).

## Project Structure

```text
specs/053-code-map/
├── spec.md
├── research.md
├── plan.md            # this file
├── tasks.md
└── review-gate.md

crates/tervin-core/src/binaries.rs     # locate_cached, run_bounded (T023, T024)
crates/tervin-app/
├── Cargo.toml                         # + serde_norway, globset (both already in Cargo.lock)
├── src/code_map.rs                    # NEW: the command, its three readers, read_bounded
├── src/lib.rs                         # mod code_map; generate_handler! gains code_map_read
└── tests/
    ├── code_map.rs                    # NEW
    ├── code_map_spawns.rs             # NEW: the whole path, in a process of its own (T026)
    └── fixtures/graphify/             # NEW: graphify 0.9.108's output on a three-file project
crates/agent-runtime/src/claude/transcript.rs   # the fix, with its tests
ui/src/lib/api.ts                      # codeMapRead and its types
ui/src/lib/store.ts                    # codeMaps (graphView and showGraph are spec 010 T069's)
ui/src/components/CommandPalette.tsx   # "Show the code map"
ui/src/surfaces/graph/                 # spec 010 T069's folder
├── codemap.ts, codemap.test.ts        # NEW
├── useCodeMap.ts, usecodemap.test.ts  # NEW
├── GraphSurface.tsx, graphsurface.dom.test.tsx   # code joins GRAPH_VIEWS; the Code branch
ui/src/design/tervin/
├── CodeMap.tsx, codemap.dom.test.tsx  # NEW
├── Graph.tsx, graph-layout.ts and their tests
docs/ARCHITECTURE.md                   # a section naming code_map.rs
```

## Consistency tests this plan engages

| Test | What moves with what | Task |
|---|---|---|
| `ui/src/lib/docs.cratemap.test.ts` | `crates/tervin-app/src/code_map.rs` named in `docs/ARCHITECTURE.md` | T008 |
| `ui/src/lib/ipc.registered.test.ts` | `code_map_read` in `generate_handler!` with an `invoke()` caller | T008 |
| `ui/src/lib/exports.reachable.test.ts` | `codeMapRead` and its types read outside `api.ts` (by `useCodeMap.ts`) | T008 |
| `ui/src/components/empty.dom.test.tsx` | the view's "no source here" and "no map read yet" sentences as registered sites | T009 |
| `ui/src/design/tailwind-usage.test.ts`, `type-floor.test.ts`, `dots.test.ts`, `motion.test.ts` | every class in `CodeMap.tsx` and the `Graph.tsx` additions | T006, T009, T012 |
| the palette's tests (`ui/src/components/palette.dom.test.tsx`) | the new "Show" row | T009 |
| `ui/src/app.codesplit.test.ts` | not edited: this spec's window modules are reached only through `GraphSurface`, which spec 010 T069 puts in `LAZY`; a static import of one from the Terminal would put it in the entry chunk, and none is planned | none |
| `crates/block-engine` `no_route_here_writes_or_runs_anything` | not engaged; its twin for `code_map.rs` is new (T010) | T010 |
| `docs.claudemd.test.ts`, `docs.readme.test.ts` | engaged by spec 010's T069, which adds the Graph surface and moves the count from eight to nine; this spec moves no count. The README's Graph bullet gains the Code view in T009's commit, saying what it reads and what it runs | T009 |

## Not verified, and said so

- Whether `tervin_core::binaries` finds cargo on the owner's machine, where a login, non-interactive
  `zsh` did not (`research.md` R1). Observed in the real window in T018, and whatever it says is what
  the row shows.
- Yarn's object form of `workspaces`, which no page read here documents. Not read; a `package.json`
  carrying it is named as "a workspaces form Tervin does not read".
- A real `tsconfig.json` with `references` on this machine: none was found, so those tests are fixtures.
- graphify's output on this repository is not committed (20 MB); its shape is tested on graphify's
  output for a small project, and T018 reads the real file once in the window.
- Whether `binaries`' PATH cache is warm by the time somebody presses the cargo row. It is filled by the
  first lookup that is allowed to probe, which agent discovery at launch is expected to be; where it is
  not, the row answers "could not check" and this path does not fill it. T018 records which it was.
- The order T025 reads is the order both adapters write since `e994112`, read from the code, and held by
  their tests; a stored stream from a build before it is assumed to be in insertion order, which is how
  `thread_events` returns it (`ORDER BY rowid`).

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
|---|---|---|
| One command with three arms | One confinement, one bound table, one review | Three commands are three IPC promises and three places to get confinement wrong |
| A hand-written JSONC reader | `serde_json` refuses comments; this repository's own `tsconfig` files carry comments and `"@/*"` in a string | A JSON5 crate is a new dependency for about forty lines, and JSON5 accepts more than `tsc` does |
| The graph file reduced on the host | 20 MB does not cross IPC well and `fs_read_text` refuses it at 4 MiB | Raising `MAX_TEXT_FILE` widens the editor's read for every file to serve one |
