# Graphs review, round 4: spec 053 T012 and T026

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-graphs-review-brief-round4.txt` (codex-cli 0.169.0; 81,529 tokens) against 6ecd8fd on spec-053-graphs. The final answer is recorded below unedited.

```

Read-only review on `spec-053-graphs`. No files changed. These verdicts assess the proposed design; T012 and T026 remain unbuilt.

For T012:

| Item | Verdict and evidence |
|---|---|
| **1a. Recorded-path limitation** | **DOES NOT HOLD in its entirety.** Placement by recorded spelling, without resolving symlinks, accurately explains possible misattribution. But the categorical statement that a symlinked project root leaves that Thread’s worktree paths outside is false ([tasks.md:134](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:134)). Concrete input below. |
| **1b. Inspector qualification** | **HOLDS.** Requiring “placed by the path the agent used” on every overlay entry identifies the basis of placement without claiming knowledge of the target’s filesystem identity ([tasks.md:130](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:130)). This remains accurate for both inside-looking external targets and incorrect node attribution. |
| **1c. Fourth placement test** | **HOLDS.** The test now requires deriving aliases from Threads, expressly forbids supplying a hand-built alias list, and includes shared, isolated, absent-placement and unrecorded cases ([tasks.md:130](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:130)). Round 2 admits shared `/wt/t1` as a root and returns `src/x.rs`; the amendment returns outside. Thus the test fails round 2 and passes the specified amendment. |

The concrete input for **1a** is an ordinary symlink to a repository subdirectory:

```text
Git repository:      /repo
Committed symlink:   /repo/current -> src
Map root:            /repo/current

Recorded isolated placement:
  worktree.path:     /wt/t1
  worktree.repo:     /repo
  worktree.cwd:      /wt/t1/src

Event cwd:           /wt/t1/src
Recorded file path:  ../current/x.ts
```

The committed symlink also exists in the worktree. The amended rule produces:

```text
/wt/t1/src/../current/x.ts
→ /wt/t1/current/x.ts          lexical component normalization
→ /repo/current/x.ts          recorded alias translation
→ x.ts                       inside the map
```

That path is **inside**, despite the project root having been opened through a symlink. The producer supports this placement: `relative_within` canonicalizes the launch directory to derive the worktree offset ([commands.rs:4019](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:4019), [commands.rs:4065](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-app/src/commands.rs:4065)). The window’s component normalization is lexical ([codemap.ts:95](/Users/quintinbotes/Projects/tervin-graphs/ui/src/surfaces/graph/codemap.ts:95)). An unequal `worktree.repo` and map root does not imply exclusion; the translated path is what must be tested.

For T026:

| Item | Verdict and evidence |
|---|---|
| **2a. Fixture Git isolation** | **HOLDS.** Every fixture command clears its environment, supplies the explicit allowlist, disables system/global Git configuration, redirects HOME/XDG, and initializes with `--template=` ([tasks.md:111](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:111)). This removes the inherited configuration, repository overrides and template routes identified in round 3. The fresh repository receives only the fixture’s configuration and callbacks; personal configuration cannot override the planted monitor/filter through those routes. |
| **2b. Relative Git resolution** | **HOLDS.** The original cwd is captured first, process cwd never changes, and a relative answer is immediately joined to that original cwd and checked as an executable file; failure skips explicitly ([tasks.md:110](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:110)). Subsequent child working directories therefore cannot reinterpret `tools/git`. |
| **2c. Forwarding negative control** | **HOLDS.** The wrapper marks, then uses `/usr/bin/env -i` with the same allowlist to execute the absolute real Git with unchanged arguments ([tasks.md:112](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:112)). Repository-local monitor/filter configuration remains active, making their marks reachable during the deliberate status read. The required negative-control run records which marks actually appeared ([tasks.md:116](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:116)). |
| **2d. Setup versus preconditions** | **HOLDS.** These amendments introduce no call to the login probe. `resolve_in` searches executable files ([binaries.rs:158](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:158)); `login_path_is_resolved` only observes the cache ([binaries.rs:431](/Users/quintinbotes/Projects/tervin-graphs/crates/tervin-core/src/binaries.rs:431)). Writing the wrappers does not execute them. The empty-marks/cold-cache assertions remain immediately before the readers ([tasks.md:113](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:113)). |

The new finding, ranked:

1. **P3 — The symlink-root exclusion example is stated universally.** The concrete input above contradicts [tasks.md:134](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/tasks.md:134), [plan.md:204](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/plan.md:204), and [review-gate.md:250](/Users/quintinbotes/Projects/tervin-graphs/specs/053-code-map/review-gate.md:250). The broader admission that placement can be wrong in either direction and the inspector qualification already cover the capability limitation.

**T012: NO-GO as written, solely for that wording.** Change all three statements, and the planned code comment, to say that a symlinked project root **can** leave worktree paths outside: exclusion occurs when the translated recorded path is not lexically under the map root. Retain the alias algorithm and inspector qualification.

**T026: GO.** No further change required by this round.

```
