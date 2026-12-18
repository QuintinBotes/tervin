# Graphs review, round 3: spec 053 T012 and T026

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-graphs-review-brief-round3.txt` (codex-cli 0.169.0; 110,717 tokens) against bf19385 on spec-053-graphs. The final answer is recorded below unedited.

```

**T012: NO-GO. T026: NO-GO as written.** The round-2 placement errors and cache-warming bootstrap are corrected, but the symlink guarantee, one regression test, and Git fixture isolation still need amendment.

This was a static, read-only review on `spec-053-graphs`. No files changed; no tests or experiments that create files were run. HOLDS below approves the proposed design, not an unbuilt test’s results.

For **T012**:

| Item | Verdict and evidence |
|---|---|
| **a. Shared subdirectory launch** | **HOLDS.** [tasks.md:123](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:123) excludes shared placements from root derivation. The example remains `crates/rules-engine/src/policy.rs`, and the deepest-node match selects `rules-engine` ([codemap.ts:209](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/codemap.ts:209)). This agrees with the producer: shared `path` is exactly the supplied launch cwd ([commands.rs:3945](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:3945)). |
| **b. Retained Threads from another project** | **HOLDS for the specified unrelated `/A` and `/B` case.** [tasks.md:124](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:124) translates isolated paths through their recorded repository. Both the shared `/A/src/main.ts` and translated isolated `/A/src/main.ts` are outside `/B`. Placement follows file paths; this is not a filter on a Thread’s project label. |
| **c. Repository offset and paths above the map root** | **HOLDS.** [tasks.md:124](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:124) gives `/wt/t1/crates/rules-engine/src/policy.rs` → `/repo/crates/rules-engine/src/policy.rs` → `rules-engine/src/policy.rs` against `/repo/crates`. `/wt/t1/docs/notes.md` translates outside that root. The recorded cwd preserves the launch offset ([commands.rs:4017](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:4017)). |
| **d. Recorded isolated placement only; no Git or IPC** | **HOLDS.** [tasks.md:124](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:124) explicitly requires recorded `isolated` provenance. The record contains `path`, `cwd` and `repo` ([api.ts:2525](/Users/quintinbotes/Projects/tervin-graphs/ui/src/lib/api.ts:2525)), and the window stores the start response directly ([useComposer.ts:804](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/terminal/useComposer.ts:804)). Translation needs only component arithmetic. |
| **e. Symlinks can only cause exclusion** | **DOES NOT HOLD.** Let `/repo/crates/rules-engine/core-src` be a symlink to `../tervin-core/src`. A recorded read of `/repo/crates/rules-engine/core-src/ids.rs` lands on `rules-engine`, although the file is in `tervin-core`. This contradicts [tasks.md:125](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:125). Details below. |
| **f. All four named tests distinguish round 2** | **DOES NOT HOLD.** The first three distinguish it; the fourth example does not. With root `/repo`, no recorded placement, and path `/wt/unrecorded/src/x.rs`, both designs return outside. Round 2 also derived roots only from recorded placements, not worktree-shaped names. The fourth test at [tasks.md:121](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:121) therefore passes round 2. |

For the first three tests in **1f**, round 2 respectively returns:

- `src/policy.rs`, losing the shared launch offset.
- `src/main.ts` on B’s map for A’s shared and isolated paths.
- `crates/rules-engine/src/policy.rs`, retaining an extra `crates/`, and `docs/notes.md` instead of outside.

The amendment produces the specified correct answers.

For **T026**:

| Item | Verdict and evidence |
|---|---|
| **a. Bootstrap cannot probe or warm the cache** | **HOLDS for the specified calls.** [tasks.md:101](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:101) reads `CARGO` directly and uses `resolve_in`, whose implementation only searches executable files ([binaries.rs:158](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:158)). T002’s fixture helpers write files without binary discovery. Another public probe entry exists, `prime_login_search_path` ([binaries.rs:474](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:474)), but none of the specified setup operations reaches it. Absolute Git execution cannot warm the parent process’s Rust static cache. |
| **b. Fixture cannot mark before the interval** | **DOES NOT HOLD as written.** Temporary `HOME` and `GIT_CONFIG_NOSYSTEM=1` do not exclude inherited `XDG_CONFIG_HOME`, `GIT_CONFIG_GLOBAL`, or command-scope Git configuration. Such configuration can execute a monitor or hook during setup. The precondition at [tasks.md:104](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:104) correctly attributes a surviving mark to setup, but the isolation assertion at [tasks.md:102](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:102) is false. |
| **c. Before/after assertions and process isolation** | **HOLDS within the inspected execution routes.** [tasks.md:100](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:100) requires one test in its own binary; steps 4–5 bracket the readers. Other integration binaries cannot mutate its environment or cache. `login_path_is_resolved` only reads the cache ([binaries.rs:431](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:431)). As round 2 already qualified, markers are not a universal detector for arbitrary subprocess spellings. |
| **d. Negative control fails both conditions** | **HOLDS.** Cold `locate` unconditionally enters `login_search_path` before checking inherited PATH ([binaries.rs:232](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:232)); it starts the marking shell and caches success **or failure** ([binaries.rs:405](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:405)). Git-service status starts the PATH-selected `git` ([git-service/lib.rs:198](/Users/quintinbotes/Projects/tervin-graphs/crates/git-service/src/lib.rs:198)). Thus marks are nonempty and the cache is resolved. To demonstrate the separately claimed fsmonitor mark, the marking Git wrapper must forward to real Git. |
| **e. `CARGO` bootstrap still exercises production lookup** | **HOLDS.** Step 5 requires the function called by `code_map_read`: `code_map::read`, whose Cargo arm calls `locate_cached("cargo")` ([code_map.rs:153](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/code_map.rs:153)). With the prescribed PATH, that lookup finds Cargo in `CARGO`’s parent directory. Passing a constructed `Located` directly to `read_cargo` would violate this requirement and bypass the lookup. |

The new findings, ranked:

1. **P2 — The stated symlink limitation permits false attribution, not merely exclusion.**  
   [tasks.md:125](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:125), also [plan.md:201](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:201).

   In the `core-src` example above, lexical placement credits `rules-engine` for a read of `tervin-core/src/ids.rs`. The adapter preserves the requested path ([normalize.rs:1242](/Users/quintinbotes/Projects/tervin-graphs/crates/agent-runtime/src/claude/normalize.rs:1242)); neither alias translation nor deepest-node matching discovers the symlink. A symlink can likewise point outside the repository while retaining an inside-looking recorded path.

2. **P2 — Git fixture isolation leaves personal configuration active.**  
   [tasks.md:102](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:102).

   Concrete input: temporary HOME/project `/tmp/t026`, marks `/tmp/t026/marks`, inherited `XDG_CONFIG_HOME=/owner/xdg`, and `/owner/xdg/git/config` setting `core.fsmonitor=/owner/hooks/monitor`. That script can write `$HOME/marks/fsmonitor` during `git add`, before the test configures its own monitor. The executable need not be on PATH.

   Separately, inherited `GIT_CONFIG_COUNT` entries override repository configuration and can disable the planted monitor/filter. These configuration paths are documented in the installed [Git manual](/Library/Developer/CommandLineTools/usr/share/man/man1/git-config.1:705) and its [environment section](/Library/Developer/CommandLineTools/usr/share/man/man1/git-config.1:798).

3. **P3 — The fourth placement test does not test the changed admission policy.**  
   [tasks.md:121](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:121).

   An unrecorded `/wt/unrecorded/...` path is excluded by both designs. Testing `placePath` with an already-filtered alias list also cannot verify that shared placements were excluded during alias construction.

4. **P3 — `resolve_in` does not guarantee the absolute Git path the bootstrap assumes.**  
   [tasks.md:101](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:101).

   With inherited PATH `tools:/usr/bin` and executable `tools/git`, `resolve_in` returns relative `tools/git` ([binaries.rs:163](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:163)). Executing it with the temporary project as cwd then searches the wrong location.

**T012: NO-GO until these changes are made:**

- Replace the “only outside, never wrong node” guarantee in the task, plan and review answer with an accurate recorded-path limitation, and disclose possible symlink misattribution in the inspector. Retaining the stronger guarantee would require filesystem evidence unavailable to this pure function.
- Strengthen the fourth test to exercise alias derivation: a recorded shared `/wt/t1` must not translate, a recorded isolated placement must translate through `repo`, and an absent placement must not translate. Keep the existing absent-placement case.

**T026: NO-GO until these changes are made:**

- Specify an isolated environment for fixture Git, excluding inherited configuration, repository-location overrides and templates. Supply fixture identity explicitly. Preserve the precondition assertions and apply the isolation consistently to real Git used by the negative control.
- Make the resolved Git path absolute against the original cwd before changing directories, or explicitly skip a relative result.
- Require the marking Git wrapper to mark and forward to that absolute Git, so the claimed fsmonitor/filter controls are actually exercised.

```
