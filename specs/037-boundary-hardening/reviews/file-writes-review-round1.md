# Spec 037 design review: file-writes, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-file-writes.txt` (codex-cli 0.169.0; 154,064 tokens) against 4e1e97d3 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Read-only review of `wave-3-boundary-hardening` at `4e1e97d`. No files changed; no builds, tests, or race sequences executed.

The proposed shared walk plus `replace_beside` is the right design for the fourth editor save. I found no blocking defect in that design, with the following findings and clarifications.

1. **Generalize the notebook walk. Taking only `replace_beside` leaves directory creation exposed.**

   The separating input is a saved Spec row whose file and `.tervin/specs` directory have been deleted, while `.tervin` still exists.

   Concrete sequence: `/project/.tervin` is a real directory; the repository commits `escape -> /outside`; `/outside/specs` is absent. After `.tervin` passes `symlink_metadata`, rename it to `.tervin.old` and move `escape` to `.tervin`. The existing [work.rs:1780](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/work.rs:1780) creates `/outside/specs`. A subsequent `replace_beside` refusal cannot undo that mutation. **P2 for retaining this alternative design.**

   The proposed walk closes that input: `mkdirat` operates under the held directory, and opening the next component refuses a link. Preserve its creation records, failed-identity refusal, reverse cleanup, and disclosures at [commands.rs:10058](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:10058) and [commands.rs:10173](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:10173).

   Keep the callers’ path validation: fixed `.tervin/specs` components for Specs, and the existing notebook component rules. The Spec writer’s `inside` must authorize only the project’s Specs directory, with containment anchored to the project.

2. **`replace_beside` supports an absent destination.**

   It never opens the destination to write it or requires its metadata. It creates the temporary file, then uses `renameat`, which also installs a new destination: [commands.rs:7287](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:7287), [commands.rs:7326](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:7326).

   Its pre-rename `fstatat` treats `NotFound` as `replaces = false`; other errors conservatively count as replacement. If the post-rename location sample fails containment and unlink succeeds, it says:

   > “no file had that name before the save.”

   See [commands.rs:7321](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:7321) and [commands.rs:7366](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:7366). An unlink failure instead reports that failure. The existing moved-directory test already covers both present and absent destinations at [commands.rs:15173](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:15173).

   **P3 — The proposed temporary-link test migration needs a more precise seam.** The named test at [open_file_watch.rs:560](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/tests/open_file_watch.rs:560) plants `main.tervin-tmp`; the helper generates a UUID name at [commands.rs:7258](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/commands.rs:7258). That test proves avoidance of the old name, not exclusive creation at the actual name.

   Preserve the direct assertion being removed: expose or inject the actual temporary name in a test seam, plant a link there, then assert refusal, unchanged outside bytes, and no destination. The current `FnOnce()` seam receives no temporary path.

3. **Approval invalidation leaves the persisted board truthful.**

   A refusal before invalidation leaves approval unchanged. A refusal afterward leaves `Clarifying`, `spec_hash = NULL`, and the historical `approved_at` intact: [work.rs:2305](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/work.rs:2305), [store.rs:1206](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-work/src/store.rs:1206). Withdrawing approval is conservative; it makes no claim that new text reached disk. Keep that ordering and do not restore approval automatically.

   **P3 — An already-rendered view can remain stale.** The Specs save failure handler only posts a notice; it does not reload the summary, so it can continue displaying the previous approval status after durable invalidation: [useSpecs.ts:337](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/useSpecs.ts:337), [useSpecs.ts:356](/Users/quintinbotes/Projects/tervin-boundary/ui/src/surfaces/specs/useSpecs.ts:356). This already applies to ordinary write failures and is separate from the persisted board’s correctness.

4. **There are additional path-based project-text writers, although I found no fifth human editor save.**

   **P2 — ACP’s writer has the same check/write separation.** It resolves containment at [acp/mod.rs:1946](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:1946), awaits Rules, then creates directories and writes by path at [acp/mod.rs:1996](/Users/quintinbotes/Projects/tervin-boundary/crates/agent-runtime/src/acp/mod.rs:1996).

   Concrete input: `/project/src/file.md` is regular; `/outside/file.md` contains private text; the repository commits `escape -> /outside`. An ACP request supplies replacement text for `/project/src/file.md`. After resolution, while Rules awaits its answer, rename `src` to `src.old` and move `escape` to `src`. Return `Allow`. `std::fs::write` truncates `/outside/file.md` and writes the request’s content there. No held directory moved outside. Rules approved the recorded project pathname; it did not bind the later filesystem operation.

   This needs a separate confinement fix. T034 can unify the four editor saves, but cannot establish a repository-wide claim that every project-text write uses the helper.

   I searched filesystem-write operations across all crates and checked these categories:

   | Checked | Result |
   |---|---|
   | Project file, plan, notebook saves | Shared writer calls at `commands.rs:7180`, `:4488`, `:9877` |
   | Spec save | Fourth editor save, `work.rs:2309` |
   | ACP filesystem requests | Additional path-based writer, described above |
   | Workflow and notebook exports | Both call `write_export`, whose path-based write is deliberately user-directed and unconfined: `commands.rs:10498`, `:10572`, `:10826` |
   | Theme export | Writes application configuration, `commands.rs:11179` |
   | Agent, terminal and MCP configuration | Use `write_private`: `profile.rs:584`, `terminal_profile.rs:342`, `mcp.rs:161` |
   | Git operations and checkpoints | `git apply` receives patch bytes through stdin; checkpoint copying targets a scratch index: `git-service/src/lib.rs:853`, `checkpoint.rs:218` |
   | Board/workspace stores, scrollback, spills and locks | Database or application-owned state; e.g. `work.rs:332`, `state.rs:1247`, `builder.rs:1094` |
   | Shell integration, hook settings, runtime pipes and test fixtures | Generated configuration, shell installation, transport writes, or test setup |

   **P3 — Update the adjacent documentation too.** Besides the requested SECURITY section, [SECURITY.md:482](/Users/quintinbotes/Projects/tervin-boundary/SECURITY.md:482) still calls the notebook “the one write.” The descriptions of `specs_dir` and `replace_file` in [work.rs:90](/Users/quintinbotes/Projects/tervin-boundary/crates/tervin-app/src/work.rs:90) and [ARCHITECTURE.md:1456](/Users/quintinbotes/Projects/tervin-boundary/docs/ARCHITECTURE.md:1456) must follow the implementation.

**GO for starting code on T034.**
```
