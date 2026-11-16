# Research: the code map

Written 2026-11-16 on `spec-053-graphs` (from `redesign-shadcn`, at `7f9e887`). Every format below
is read from its primary documentation, from a real file on this machine, or from a real run in a
temporary directory, and says which. The experiments' scripts are not committed; each is described
closely enough to repeat, and the plan turns each into a test.

## R1. `cargo metadata`

**Format (primary documentation,** <https://doc.rust-lang.org/cargo/commands/cargo-metadata.html>**,
read 2026-11-16).**

- `--format-version 1` is the only value, and the page recommends always passing it: "The output
  format is subject to change in future versions of Cargo."
- `--no-deps`: "Output information only about the workspace members and don't fetch dependencies."
  With it, `resolve` "is null if --no-deps is specified."
- `packages[].dependencies[].path`: "The file system path for a local path dependency. not present if
  not a path dependency." Each dependency also carries `name`, `kind` (`null` for normal, `"dev"`,
  `"build"`), `req`, `optional` and `target` (a platform `cfg` or `null`).
- `packages[].targets[]`: `kind` is `["lib"]` (or the crate types), `["bin"]`, `["example"]`,
  `["test"]`, `["bench"]` or `["custom-build"]`; `src_path` is the "absolute path to the root source
  file of the target."
- `id`: "The Package ID for referring to the package within the document." The page treats Source IDs
  as opaque ("Consumers shouldn't rely on those representations unless specified") and does not
  promise the id's shape. A join is therefore made on `manifest_path` and a dependency's `path`, both
  absolute paths, and never by parsing an id.

**A real run on this repository.** The toolchain's own cargo 1.100.0, from inside the worktree:
`cargo metadata --format-version 1 --offline --no-deps`. 0.02 s, 63,048 bytes, exit 0, and
`git status` clean afterwards. 11 packages, all workspace members; `resolve` null; `id`s in the newer
`path+file:///…#0.1.0` shape. The path dependencies between members are exactly the crate graph
`docs/ARCHITECTURE.md` draws ("The shape"): `tervin-core` depends on no member; `tervin-app` on ten;
`agent-runtime` on `block-engine`, `rules-engine` and `tervin-core`; and so on. Two shapes a reader
would not expect:

- **A crate depends on itself.** `session-manager` has `session-manager = { path = ".", features =
  ["sshd-fixture"] }` as a dev-dependency (`crates/session-manager/Cargo.toml:35`), the supported way
  to turn a feature on for its own tests. The map must not draw a loop or say the crate depends on
  itself in any sense a reader would act on.
- **Registry dependencies outnumber path ones everywhere**: `tervin-app` has 11 path entries and 30
  registry entries. With `--no-deps` a registry dependency is a name and a version requirement, not a
  package.

**What it can tell:** the workspace's members, their directories, their targets and the root source
file of each, and which member declares a dependency on which, of which kind, for which platform.

**What it cannot tell:** anything about modules. A crate's `mod` tree, which file uses which, and
whether a declared dependency is used at all are below what Cargo knows. `src_path` names one file per
target and nothing else.

### What `cargo metadata` runs, measured

The direction says cargo runs "only when the person asks". Asking is not the only question: the
repository being read can name programs for cargo to run. Three experiments in a throwaway two-crate
workspace (`b` depends on `a` by path), each planting a program that writes a mark and then behaves:

| Planted in the repository | Invocation | What ran |
|---|---|---|
| `.cargo/config.toml`: `build.rustc`, `build.rustc-wrapper`, `build.rustc-workspace-wrapper` | from inside it, **resolving** (no `--no-deps`) | **all three**, and `Cargo.lock` was written into the repository |
| the same | from inside it, `--no-deps` | nothing |
| the same | from inside it, `--no-deps --filter-platform aarch64-apple-darwin` | nothing |
| the same | from a directory outside it, `--manifest-path`, resolving | nothing from the config, but **`Cargo.lock` was written** |
| `rust-toolchain.toml` with `[toolchain] path = "<a directory holding a marked cargo>"` | the rustup proxy, from inside it, `--no-deps` | **the repository's program** |
| the same | the proxy, from inside it, `RUSTUP_TOOLCHAIN=stable` | nothing |
| the same | the proxy, from outside it, `--manifest-path` | nothing |
| `rust-toolchain.toml` naming channel `1.20.0`, not installed | the proxy, from inside it, `RUSTUP_AUTO_INSTALL=0` | refused: "toolchain '1.20.0-aarch64-apple-darwin' is not installed" |
| both traps at once | the proxy, from `$HOME`, `RUSTUP_AUTO_INSTALL=0 CARGO_NET_OFFLINE=true`, `metadata --format-version 1 --offline --no-deps --manifest-path <root>/Cargo.toml` | nothing; the workspace's files hashed the same before and after; 2 packages read |

The documentation agrees with each row. Cargo's configuration is probed "in the current directory and
all parent directories" (<https://doc.rust-lang.org/cargo/reference/config.html>, "Hierarchical
structure"); `build.rustc-wrapper` "Sets a wrapper to execute instead of `rustc`". rustup's override
order puts `RUSTUP_TOOLCHAIN` above the toolchain file, the file is found "by walking up the directory
tree", and "The `path` setting allows a custom toolchain to be used"
(<https://rust-lang.github.io/rustup/overrides.html>). `RUSTUP_AUTO_INSTALL` defaults to `1`, "installs
the active toolchain when it is absent", which is a download (<https://rust-lang.github.io/rustup/environment-variables.html>).

So the invocation is fixed, and every part of it is load-bearing:

- **`--no-deps`** stops the resolver, which is what runs `rustc` and writes `Cargo.lock`.
- **Started from the person's home directory, with `--manifest-path`**, so neither the repository's
  `.cargo/config.toml` nor its `rust-toolchain.toml` is discovered. This is `toolchain.rs`'s argument
  for asking `node --version` from home (`crates/tervin-app/src/toolchain.rs:31-43`: "a repository's
  `.nvmrc` or `packageManager` field would be deciding which program the host executes"), applied to a
  second tool. The cost: the workspace is read by the person's default toolchain rather than the one
  the repository pins. For `--format-version 1 --no-deps` the output's shape is the same across
  versions, and the map says which cargo answered.
- **`RUSTUP_AUTO_INSTALL=0`**, so a default toolchain that is absent fails instead of downloading.
- **`--offline` and `CARGO_NET_OFFLINE=true`**, so nothing leaves the machine even if a later cargo
  starts fetching for metadata.

### Which cargo, on this machine

`cargo` is not on the PATH this process inherited, and **a login, non-interactive `zsh -l -c 'which
cargo'` did not find it either.** rustup is Homebrew's (`/opt/homebrew/bin/rustup`), whose cargo proxy
is keg-only at `/opt/homebrew/opt/rustup/bin/cargo`; `rustup which cargo` answers
`~/.rustup/toolchains/stable-aarch64-apple-darwin/bin/cargo`. So on the owner's own machine,
`tervin_core::binaries::locate("cargo")` may well answer `NotInstalled` while a toolchain is present.
That is CLAUDE.md's "a process that did not inherit an interactive login shell's PATH cannot see what
you installed", and the plan does not paper over it: the map shows `Located::note` verbatim
(`crates/tervin-core/src/binaries.rs:129-151`), and whether `binaries`' own login-shell probe finds
this cargo is observed in the real window (plan, "Not verified").

## R2. `package.json` workspaces and `pnpm-workspace.yaml`

**npm (primary documentation,** <https://docs.npmjs.com/cli/v10/configuring-npm/package-json>**,
"workspaces").** "The optional `workspaces` field is an array of file patterns … It can describe either
the direct paths of the folders to be used as workspaces or it can define globs that will resolve to
these same folders." Example: `"workspaces": ["./packages/*"]`, where "all folders located inside the
folder `./packages` will be treated as workspaces as long as they have valid `package.json` files inside
them". The workspaces page (<https://docs.npmjs.com/cli/v10/using-npm/workspaces>) adds that a workspace
"will get symlinked to the `node_modules` folder".

**pnpm (primary documentation,** <https://pnpm.io/pnpm-workspace_yaml>**).** `pnpm-workspace.yaml`
"defines the root of the workspace and enables you to include / exclude directories". "The root package
is always included, even when custom location wildcards are used." "A `*` never matches a name beginning
with a dot." Exclusions are `!`-prefixed patterns (`'!**/test/**'`).

**Real files on this machine.** No `package.json` with a `workspaces` field under `~/Projects` to two
levels. Two `pnpm-workspace.yaml` files: `~/Projects/forge/pnpm-workspace.yaml` is
`packages:\n  - "apps/web"`, one explicit path. **This repository has neither**: one `package.json` with
no `workspaces`, no `pnpm-workspace.yaml`. Read through these sources, Tervin's TypeScript is one node.

**Yarn's object form** (`"workspaces": { "packages": [...] }`) is not on either page read here, and is
listed as unverified rather than supported.

**What they can tell:** which directories are packages, each package's `name`, and which package
declares a dependency (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`) on
a name another workspace package has, with the range it wrote.

**What they cannot tell:** imports. A package that imports another without declaring it (which hoisting
lets work) has no edge, and a declared dependency is a declaration, not proof of use. Nor whether the
declaration resolves to the workspace copy: npm links the local package when the range allows it, pnpm
only under `workspace:` or `link-workspace-packages`. The map words an edge as "declares `<name>`
`<range>`" and never as "uses" or "links".

## R3. `tsconfig.json` project references

**Primary documentation,** <https://www.typescriptlang.org/docs/handbook/project-references.html>**.**
"`references` … is an array of objects that specifies projects to reference"; "The `path` property of
each reference can point to a directory containing a `tsconfig.json` file, or to the config file itself
(which may have any name)." "Importing modules from a referenced project will instead load its _output_
declaration file (`.d.ts`)." "Referenced projects must have the new `composite` setting enabled." "`tsc`
will _not_ automatically build dependencies unless invoked with the `--build` switch."

**Comments.** The handbook page on `tsconfig.json`
(<https://www.typescriptlang.org/docs/handbook/tsconfig-json.html>) does not say comments are allowed. A
real file says they are accepted: this repository's `tests/e2e/tsconfig.json` opens with eight `//`
comment lines, and `pnpm typecheck` compiles it on every run. And its root `tsconfig.json` has
`"paths": { "@/*": ["./ui/src/*"] }`: **`/*` inside a string**, which a comment stripper that does not
track strings would eat. Both are the reader's fixtures.

**Real files with `references` on this machine:** none found under `~/Projects` to three levels. The
tests write their own, which is a fixture rather than a real file, and that is said where they are.

**What it can tell:** which TypeScript projects exist and which one's build reads which one's output.

**What it cannot tell:** imports, and anything about a repository that does not use references, which is
most of them, this one included. `extends` is inheritance of settings, not a dependency, and is not an
edge.

## R4. A graph file another tool wrote: graphify's `graph.json`

**A real file**: `~/Projects/tervin/graphify-out/graph.json`, written by graphify 0.9.108 (the
`graphifyy` package, Apache-2.0, <https://github.com/Graphify-Labs/graphify>), read with a Python script
that loads JSON and nothing else.

- **Shape.** networkx node-link JSON: top-level `directed`, `multigraph`, `graph`
  (`{"schema_version": 1, "graphify_version": "0.9.108"}`), `nodes`, `links`, `hyperedges`, and
  graphify's own `built_at_commit`. 20.2 MB; 19,985 nodes; 47,986 links; 1,087 distinct `source_file`
  values, all repository-relative.
- **Nodes** carry `id`, `label`, `source_file`, `source_location` (`"L1079"`), `file_type` (`code`
  16,054, `document` 3,511, `concept` 409, `rationale` 11), `community`, `community_name`, and `_origin`
  (`ast` on 19,637). **348 nodes are `external: true` with an empty `source_file`**
  (`ref_node_zlib`): things imported from outside the repository.
- **Links** carry `source`, `target`, `relation`, `confidence`, `confidence_score`, `source_file`,
  `source_location`, `_origin` (`ast` on every one in this file). Relations: `contains` 14,937, `calls`
  13,832, `references` 6,949, `imports_from` 5,793, `imports` 3,589, `method` 1,510, `case_of` 801,
  then 11 rarer ones. Confidence: `EXTRACTED` 44,886, `INFERRED` 3,100, and graphify's vocabulary also
  has `AMBIGUOUS` (`graphify/build.py:252`; `graphify/llm.py:561`: "uncertain — flag for review, do not
  omit").
- **Direction.** The file says `"directed": false`. graphify's writer restores each link's true
  endpoints from `_src`/`_tgt` before writing, because "Undirected NetworkX storage may canonicalize
  endpoint order, flipping `calls` and other directional edges" (`graphify/export.py:456-464`), and its
  own reader keeps the on-disk flag apart from the direction it uses (`graphify/serve.py:59-64`). So
  `source` → `target` is the relation's direction as graphify wrote it, and `directed: false` is a
  statement about networkx's storage, not about the edges. The map reads it that way and says so.
- **Rolled up to files** (both ends placed in a repository file, `EXTRACTED` only): 3,022 file pairs;
  2,864 for the import family (`imports`, `imports_from`, `re_exports`, `dynamic_import`,
  `depends_on`). 30,967 links stay inside one file; 2,225 `INFERRED` links cross files; 4,408 links have
  an end in no file. At two path segments the import family is 43 directory pairs, and the largest is
  **`ui/src` → `package.json` (758)**: graphify links `import … from "react"` to the dependency entry in
  `package.json`. Drawn as a module edge that would say the interface depends on a manifest. The map
  counts a link whose target is a manifest (`package.json`, `Cargo.toml`) as "imports a declared
  third-party package" and does not draw it. The next largest are the crate edges ARCHITECTURE.md
  draws: `crates/tervin-app` → `crates/block-engine` (61), → `crates/tervin-core` (51).
- **Size.** graphify caps its own reads at 512 MiB (`graphify/security.py:32`,
  `GRAPHIFY_MAX_GRAPH_BYTES`). Python parsed this file in 0.09 s. This repository's `fs_read_text` caps a
  text read at 4 MiB (`crates/tervin-app/src/commands.rs:6725`, `MAX_TEXT_FILE`) and refuses beyond it,
  so the file cannot cross through the existing command; it is read and reduced on the host.

**How current it is.** `built_at_commit` is `5a8bd6d`, committed 2026-11-15 00:08; the file was written
at 00:32. The checkout it describes is now 26 commits past it, and this worktree, which has no
`graphify-out/` of its own, is 43 past. `.graphify_root` holds the absolute root it was built from
(`/Users/quintinbotes/Projects/tervin`), which is how a graph built for another checkout is recognised.
Spec 026 already reads the same directory for its "graph current at / graph stale, built at" line from
`.stack-graph-head` (`specs/026-stack/spec.md`, US4), which is the stack's stamp; `built_at_commit` is
graphify's own and is inside the file being drawn, so it is the one this map names.

**What it can tell:** for the files graphify parsed, which file's symbols import, call or reference which
other file's, with graphify's confidence in each.

**What it cannot tell:** anything after `built_at_commit`. Its `INFERRED` and `AMBIGUOUS` links are
graphify's guesses and are labelled as graphify's, never as Tervin's observation. It is only as complete
as graphify's parsers (`_origin: ast`); a file graphify could not parse has no edges, and the map cannot
tell that from a file with none.

**Read as data, never run.** The file is opened, size-checked, parsed as JSON and reduced. No field in it
is executed, opened as a path outside the project, or used to choose a program; `graphify` itself is
never started.

## R5. An Unknot export

Unknot 0.3.3's documentation (`~/.claude-work/plugins/cache/quintinbotes/unknot/0.3.3/docs/`) describes
no graph file meant for another tool to read. The graph lives in `.unknot/state/unknot.db`, a SQLite
store (`docs/operations.md:209`), and a workspace graph "is stored encrypted in the workspace root's CAS"
(`:83`). `unknot graph edges --json` prints edges to standard output (`docs/commands.md:171-176`) with no
documented schema, and `unknot architecture` writes Markdown and a Structurizr DSL file (`:163`). No
`.unknot/` directory exists under `~/Projects`.

So there is no Unknot file to read today. Reading `unknot.db` would be reading another tool's private
store, whose schema Unknot changes by migration (`docs/operations.md:209`), and running `unknot` would be
running a program, which this spec does not do. **Not supported, and the map says what to do instead:**
nothing, until Unknot documents an export; the owner question D4 records it.

## R6. Which Thread events carry a file path today

Read from the vocabulary (`crates/tervin-core/src/events.rs`) and from every place an adapter constructs
the payload. "Request" means emitted when the agent asked; "result" means emitted once the tool reported.

| Event | Field | Emitted by | When | The overlay's verb |
|---|---|---|---|---|
| `file.read` (`:416-421`) | `path` | Claude Code `Read`, `NotebookRead` (`claude/normalize.rs:918-933`, from `file_path`, `path` or `notebook_path`, `:822-827`); ACP `read` tool calls (`acp/normalize.rs:225-242`) and Tervin's own `fs/read_text_file` answer (`acp/mod.rs:1915-1925`) | request | read |
| `patch.proposed` (`:426-431`) | `files[].path` | Claude Code `Edit`, `Write`, `MultiEdit`, `NotebookEdit` (`claude/normalize.rs:939-962`); ACP `edit`, `delete`, `move` (`acp/normalize.rs:243-268`) | request | proposed a change to (never counted as a change) |
| `patch.applied` (`:433-437`) | `files[].path` | Claude Code, on a result that is not an error (`claude/normalize.rs:1241-1265`); ACP, on a completed call (`acp/normalize.rs:358-377`) and on Tervin's own `fs/write_text_file` (`acp/normalize.rs:488-510`, `acp/mod.rs:2007`) | result | changed |
| `file.changed` (`:423-424`) | `change.path` | Codex, `exec` and `app-server` alike, on a **completed** `fileChange` item (`codex/normalize.rs:650-667`) | result | changed |
| `file.changed` | `change.path` | a Claude Code session somebody started in a pane, read from its transcript (`claude/transcript.rs:364-369`) | **request** (see below) | changed, once T005 lands |

**The finding.** The transcript reader writes `file.changed` from the `tool_use` block, before any
result (`transcript.rs:364-369`, `file_change` at `:491-504`). A refused or failed `Edit` in a session
somebody runs themselves is therefore recorded under the name of a change that happened, and Review's
attribution (`review_attribution`, `commands.rs:2322`, reads `file.changed` and `patch.applied`) already
names such a Thread as a file's author. The same reader already holds shell calls until their result
(`ShellCalls`, `transcript.rs:171-192`, started at `:375` and finished on the `tool_result` at `:388-399`), so the fix has a precedent in the file: hold a file change by its
`tool_use` id and write it on a `tool_result` that is not an error. That fix is task T005 of this spec,
not protected, and lands before the overlay draws the word "changed". Events stored before it stay as
they are; the overlay reads only this window's, so it never draws one.

**What carries no file path, and is never read as one:**

- `tool.requested.input_summary`: "Read src/x.rs" is a sentence for a person. Reading a path out of it
  would be inferring from text.
- `command.proposed`, `command.started`, `command.completed`: `cat src/x.rs` and `sed -i … src/x.rs` are
  command lines. A Thread that edits through the shell is absent from the map, as it is from Review's
  attribution, which says the same thing (`commands.rs:2306-2313`).
- Claude Code `Grep`, `Glob`, `WebSearch`, `WebFetch`: a state change and nothing else
  (`claude/normalize.rs:935-937`).
- **Codex reads**: Codex reads through shell commands, so no `file.read` is ever written for a Codex
  Thread. The map says "Codex reports changes, not reads" on such a Thread rather than drawing it idle.
- `plan.proposed.steps[].touches`: written empty by every adapter (`claude/normalize.rs:985,1732`,
  `codex/normalize.rs:350,520`, `acp/normalize.rs:705`).
- `artifact.created.path`: no adapter emits it.
- `diagnostic.detected.path`: a compiler's finding about a file, not an action the agent took on it.
- `links[]` (`Link::File`): duplicates the payload's path on the events above and also points at the
  plans file a `Write` created; the payload is the evidence and the links are not counted twice.
- A subagent's reads and edits arrive with the parent's Thread, as the parent's events, since they come
  through the same normaliser (`claude/normalize.rs:867-875` carries `parent_tool_use_id`). The overlay
  credits the Thread.

## R7. What the window holds, and how a path is placed

- **The events.** `ThreadView.events` (`ui/src/lib/store.ts:2811`) holds every event this window
  received for a Thread, appended without a cap (`:7487`). A Thread read back from the database has none
  until somebody opens it (`storedOnly`, `:2873`). So "this session's agents" is the Threads this window
  holds events for, and a stored Thread not opened is named as not included.
- **Paths are absolute or relative.** Claude Code's `file_path` is what the agent sent; ACP's are
  resolved; Codex's app-server sample is absolute (`codex/normalize.rs:1267`). A relative path is read
  against the event's own `cwd` (`TervinEvent.cwd`, `api.ts:916`), which is what Review's
  `repo_relative` does (`commands.rs:2432-2446`), whole components and not string prefixes.
- **Worktrees.** A Thread in its own worktree writes paths under that worktree, which is under no part of
  the project. `thread_worktrees` (`api.ts:2583`) lists them, and `environment.project_root` is the
  project's. A path is placed relative to whichever of those roots holds it; a path under none is counted
  as "outside this map" and never placed.

## R8. `Graph.tsx` and `graph-layout.ts`

**Where they fit.** `dagre`'s layered, left-to-right layout is the right one for a dependency graph,
deterministic by sorted id (`graph-layout.ts:178-193`), with compound clusters for a group. An edge naming
a node that is not there is dropped (`:210-217`), which is the rule this map needs. The canvas, the empty
sentence, the node as a `role="button"` with a keyboard path (`Graph.tsx:221-236`) and the arrowheads all
carry over.

**Where they do not.** The `GraphView` union and the canvas's `aria-label` say "Threads" or "roles" and
"recorded handoffs" (`Graph.tsx:142-144`): a code view needs its own. A node's `state` decides a ring and
the words "Running" and "Waiting" (`:89,285-295`); a package is in none of those states, and drawing a
package "Running" because a running Thread touched it would be a false sentence, so the overlay is its own
field, a count and a word, not a state. A node's text slots are `tag` inside the circle (three mono
characters, sized for `CC`), `role` under it, `caption` under that: a package name goes in the `role` slot
and its kind (`crate`, `pkg`, `ts`, `dir`) in the tag. Edge labels are drawn as text on the line
(`:210-218`); a map with dozens of edges needs them in `<title>`, which spec 010 T027 does for the agent
graph too. There is no pan or zoom yet; spec 010 T021 adds it, and until then the map fits its viewBox.

## R9. Commands that already exist and are reused

| Command | Used for | Why it suffices |
|---|---|---|
| `fs_list_dir` (`commands.rs:6585`, `api.ts:1801`) | which sources the root has, and the way into a package: one directory level at a time | confined to the project, reports `ignored`, and was written one level at a time on purpose (`api.ts:1795-1800`) |
| `thread_worktrees` (`api.ts:2583`) | the roots an isolated Thread's paths are under | lists every Thread worktree from git |
| `git_branches` (`api.ts:2035`) | HEAD's commit, to compare with `built_at_commit` | `is_head` and `last_commit_sha` (`crates/git-service/src/model.rs:246-253`) |
| `fs_read_text` | **not** used | 4 MiB cap; and three sources reading three ways would be three places to get confinement wrong |
| `review_attribution` | **not** used by default (owner question D7) | it answers "changed" across every stored session, which is a different claim from "this session's agents" |

## R10. Where it is drawn

The redesign's pack draws no code map and no graph (`plan.md` of spec 010, "Where the graph lives"). The
agent graph is a column of the Terminal surface, closed by default and opened from the palette. The
overlay is a picture of Threads in code, and its timeline is the agent graph's. So the least surprising
place is a fourth view of that same column, "Code", with its own palette row; a surface of its own is the
owner's question D1.

**Answered 2026-11-16 by the owner, through the coordinating session: its own surface, not a dock view.**
A surface named Graph under More, full width, with Agents (spec 010) and Code (this spec) as its views
and one timeline under both; the Terminal's column stays as a live preview of the agent graph. The
paragraph above is the reasoning for the default that was withdrawn, kept as the record.
