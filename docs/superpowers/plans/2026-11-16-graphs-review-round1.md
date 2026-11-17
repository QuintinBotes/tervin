# Graphs review, round 1: spec 010 section A and spec 053

Run by the owner on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-graphs-review-brief.txt` (codex-cli 0.169.0; 272,507 tokens) against 5f4d4e1 on spec-053-graphs. The final answer is recorded below unedited.

```

**010 section A: GO. 053’s reviewed tasks: NO-GO.** The Cargo invocation addresses the measured traps, but the surrounding 053 design still has execution and correctness gaps.

No files changed. This was a static review; I did not rerun experiments or tests that create files. There is no `research.md` under spec 010.

For the verdicts below, **HOLDS** means the proposed design supports the claim, subject to its stated trust in the owner’s installed tools and personal configuration. It does not mean the unbuilt tests have passed.

The numbered gates for **010 section A**:

| Item | Verdict | Evidence |
|---|---|---|
| A.1 Host provenance | **HOLDS** | The source comes from the host-held snapshot, with no new caller-supplied source field: [review-gate.md:44](/Users/quintinbotes/Projects/tervin-graphs/specs/010-fleet-graph/review-gate.md:44). The production receipt constructor is behind `sent.handed_over`: [commands.rs:5563](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:5563). The other adapter constructor found is a test fixture, not a normalisation route: [handoff.rs:3356](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/handoff.rs:3356). |
| A.2 Old receipts | **HOLDS** | `#[serde(default, skip_serializing_if = "Option::is_none")]` gives an absent source `None`, without inferring one: [review-gate.md:44](/Users/quintinbotes/Projects/tervin-graphs/specs/010-fleet-graph/review-gate.md:44). |
| A.3 Queued or failed sends | **HOLDS** | A queued send takes the no-receipt branch, and failed sends never enter the successful receipt constructor: [commands.rs:5584](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:5584), [commands.rs:5599](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:5599). Capture the source before `taken.spend()` consumes the snapshot token. |
| A.4 Outside-process disclosure | **HOLDS** | Adding this relation to the existing local MCP/ctl projection is reasonable for the stated product. The projection remains explicit and carries no packet text: [disclosure.rs:688](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/disclosure.rs:688). One qualification: after deletion, the source ID may no longer appear in a Thread row, so “two ids the reader can already see” is not universally true. The disclosed fact is still only the historical relation. |
| A.5 Forgotten source | **HOLDS** | The design expressly requires both endpoints to be present before drawing an edge, while preserving the receipt: [review-gate.md:68](/Users/quintinbotes/Projects/tervin-graphs/specs/010-fleet-graph/review-gate.md:68). An optional JSON field introduces no foreign-key dependency. |
| A.6 Command unchanged | **HOLDS** | The proposal adds event data only. The command continues to accept `snapshot_id`, `text`, and `target`: [commands.rs:5365](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:5365). |

The numbered **053 Cargo gates**:

| Item | Verdict | Evidence |
|---|---|---|
| 1. Repository cannot choose Cargo | **HOLDS within the stated trust boundary** | The proposed cwd and arguments remove the checkout from Cargo/rustup’s directory-based configuration search: [review-gate.md:36](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:36). The measured distinction is recorded at [research.md:63](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/research.md:63). See the ambient-configuration qualification below. |
| 2. Repository Cargo configuration starts nothing | **HOLDS for this invocation** | The checkout’s `.cargo/config.toml` is outside the configuration search. Independently, Cargo’s `--no-deps` branch serialises workspace members without entering dependency resolution or constructing `RustcTargetData`. [Cargo configuration documentation](https://doc.rust-lang.org/cargo/reference/config.html#hierarchical-structure), [Cargo metadata implementation](https://raw.githubusercontent.com/rust-lang/cargo/master/src/ops/cargo_metadata.rs). |
| 3. Nothing written | **HOLDS for the specified Cargo operation** | The resolver is bypassed, including its lockfile work. The measured unchanged-tree result is [research.md:67](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/research.md:67). This does **not** establish that every helper the proposed feature calls is write-free; see finding 1. |
| 4. Nothing fetched | **HOLDS for Cargo/rustup fetching** | The fixed offline arguments and disabled rustup auto-install are explicit: [review-gate.md:37](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:37). They do not constrain a separately started login shell or Git process. |
| 5. Manifest effects | **HOLDS as a no-execution claim; Cargo is not confined to the project** | The gate acknowledges external manifest traversal: [review-gate.md:63](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:63). For example, `repo/Cargo.toml` with `[workspace] members = ["../other"]` causes Cargo to read `other/Cargo.toml` before Tervin can classify its returned path as outside. That is a read, not execution or a write. `package.workspace` also allows a manifest to point to an external workspace root. [Cargo manifest documentation](https://doc.rust-lang.org/cargo/reference/manifest.html#the-workspace-field). |
| 6. Inherited environment | **HOLDS as an owner-configuration decision** | Inheriting the owner’s environment is explicit: [review-gate.md:69](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:69). A blanket `env_clear()` is not necessary to defeat the measured checkout-local traps. The design must state that this trusts the effective tool installation and personal configuration, rather than claiming an execution sandbox. |

I found **no additional checkout-local Cargo configuration key** that makes genuine Cargo execute code or write a file under that exact invocation, with the owner’s environment and home configuration trusted. A checkout containing `build.rs`, `.cargo/config.toml` with wrappers, aliases or credential providers, and `rust-toolchain.toml` is not a counterexample: the config/toolchain files are not discovered, and `--no-deps` avoids the resolver.

There is a concrete limit to that conclusion. Given:

```text
/Users/owner/Projects/foreign/toolchain/bin/cargo   # repository-controlled executable
```

and an inherited `RUSTUP_TOOLCHAIN=/Users/owner/Projects/foreign/toolchain`, the rustup proxy can execute that Cargo even from home. Likewise, a home `rust-toolchain.toml` symlink into the checkout makes that checkout’s toolchain selection effective. Those require an existing personal configuration that delegates trust to the repository; an ordinary clone cannot establish them. The distinction should be written into the gate.

The gates missed these findings, ordered by priority:

1. **P1 — Reused helpers bypass the execution boundary.**  
   [053 plan.md:159](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:159) calls `thread_worktrees` with the first map. That command runs `git status` for every matching worktree at [commands.rs:4588](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:4588). Its runner disables prompts and optional locks, but does not disable configured execution: [git-service/lib.rs:198](/Users/quintinbotes/Projects/tervin-graphs/crates/git-service/src/lib.rs:198).

   Concrete input: a retained worktree on branch `tervin/example`, with `core.fsmonitor` naming an executable script in the checkout. Reading the map reaches `git status` and runs that script. A tracked `.gitattributes` can also select an installed clean filter; modified files can consequently start that filter during status. Git documents both hook-based fsmonitor execution and its use by status. [Git configuration documentation](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corefsmonitor).

   The graph-file arm also calls `git_branches`, which starts Git: [053 plan.md:136](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:136), [git-service/lib.rs:491](/Users/quintinbotes/Projects/tervin-graphs/crates/git-service/src/lib.rs:491). Therefore scanning only `code_map.rs` for `Command::new` cannot establish “only Cargo starts a process.”

   Finally, cold `binaries::locate` starts an interactive login shell: [binaries.rs:233](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:233), [binaries.rs:430](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:430). The module itself records that these initialisation scripts can access the network. Cargo’s offline flags do not cover that process.

2. **P2 — The promised Cargo output bound is not enforced by the selected runner.**  
   [053 plan.md:117](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:117) selects `run_briefly_for_status`, whose reader performs unbounded `read_to_end`: [binaries.rs:545](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:545).

   Concrete input: a valid manifest with a very large `[package.metadata]` string. Cargo includes that metadata in stdout even if Tervin’s deserialised struct ignores it. Checking 32 MiB after collection cannot bound the allocation. Metadata-only file size checks similarly need bounded reads to handle a graph file growing between the check and the read.

3. **P2 — Requested reads are presented as completed reads.**  
   The overlay labels every `file.read` as “read”: [codemap.ts:30](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/codemap.ts:30). Claude emits that event from the request arm: [claude/normalize.rs:918](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/claude/normalize.rs:918); ACP does likewise for tool-call intent: [acp/normalize.rs:225](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/acp/normalize.rs:225).

   Concrete input: `Read("src/private.rs")`, followed by denial or “file not found.” The map still credits a completed read. Fixing transcript changes does not fix this separate observation error.

4. **P2 — Clearing cached maps on project change does not reject late answers.**  
   [053 plan.md:99](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:99) specifies clearing maps, but no request-generation or response-project check.

   Concrete sequence: start Cargo metadata for A, switch to B, clear maps, then receive A’s answer. It can populate B’s cache. A→B→A also defeats a check based solely on the current root string. Bind responses to project identity and a request generation.

5. **P2 — The capped history is a prefix, but 010 describes a missing beginning.**  
   [010 tasks.md:187](/Users/quintinbotes/Projects/tervin-graphs/specs/010-fleet-graph/tasks.md:187) proposes a left-edge gap marker when the 5,000-event cap is reached. The actual query is `ORDER BY rowid ASC LIMIT`: [store.rs:2988](/Users/quintinbotes/Projects/tervin-graphs/crates/block-engine/src/store.rs:2988).

   Concrete input: 6,000 events, with `thread.started` first and the handoff receipt or completion at event 5,500. The returned track contains the beginning and omits the ending. A marker saying earlier events were not retained describes the wrong omission. This also affects 053 when loaded historical events enter its overlay.

6. **P2 — The shared timeline cannot scrub through ordinary file activity.**  
   [useFleet.ts:177](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/useFleet.ts:177) computes timeline bounds only from events accepted by `kindOf`; `file.read` and patch events are excluded. With no measurable milestone span, `cut` becomes `null`: [useFleet.ts:230](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/useFleet.ts:230).

   Concrete input: `thread.started` at 10:00 and `file.read` at 10:05, with no later milestone. The track has zero duration, so scrubbing cannot exclude that read. Bounds must use all recorded timestamps; dot selection can remain restricted to the five milestone kinds.

7. **P2 — Reading worktree roots once misses subsequent isolated agents.**  
   [053 tasks.md:86](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:86) reads worktrees once with the first map.

   Concrete sequence: read the map, launch another isolated Thread, then edit `crates/rules-engine/src/policy.rs` in its new worktree. Its root is absent from the saved list, so its change becomes “outside this map.” Update roots from recorded Thread placement or another lifecycle-aware source.

8. **P3 — The graph-file offer requires information forbidden before pressing it.**  
   [053 spec.md:80](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/spec.md:80) puts the graph’s commit in the offer, while [spec.md:101](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/spec.md:101) permits only a root listing on open.

   Concrete input: a `graphify-out` directory whose `graph.json` is absent, or whose internal `built_at_commit` changed. The root listing establishes neither fact. Move the graph’s timestamp/commit claims to the post-read header.

**010 section A remains GO for T055–T056.** Include the existing Rust test constructors and exhaustive patterns in the field-addition commit—particularly [handoff.rs:3357](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/handoff.rs:3357) and [handoff_send.rs:230](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/tests/handoff_send.rs:230). The history/timeline findings require corrections to their own tasks; they do not invalidate recording the source on the receipt.

**053 is NO-GO for T007, T008, T010, T013–T016 until the plan changes as follows:**

- Remove the status-bearing worktree lookup from the map path; maintain roots from recorded placement. Use already-observed HEAD, or explicitly review a bounded, side-effect-controlled HEAD read. Prevent this path from initiating a cold login-shell probe.
- Specify an enforced subprocess stdout limit and bounded file reads, with explicit overflow errors.
- Distinguish attempted reads from successful reads; make successful-read evidence a prerequisite for displaying “read.”
- Bind map responses to project identity and request generation.
- Correct shared timeline bounds and capped-history disclosure before connecting the overlay.
- Keep worktree roots current and move graph-file provenance into the post-read header.
- Make the execution tests cover these transitive helper calls, rather than only scanning the new module.

The single enum command, fixed graph-file location, on-press source reads, and absence of a new MCP/ctl disclosure route are otherwise sound design choices.
```
