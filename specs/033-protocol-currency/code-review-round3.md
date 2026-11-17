# Spec 033 code review, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-033-code-review-brief-round3.txt` (codex-cli 0.169.0; 110,127 tokens) against 17f2e5dc on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

Static review of `cd6e0703..HEAD` and its four commits. No files changed, no network used, and no tests run.

1. **Round 2 P1: OPEN.** Both supplied Python profiles are now refused, regardless of name, through Thread, handoff and Task. Profiles naming the built-in’s own executable pass.

   However, the guard checks a trimmed binary while launch preserves the original string. A trailing-space filename bypasses the intended comparison; concrete P1 below.

   Relative paths retain the basename check. A trailing slash can pass that check but cannot make an ordinary executable file spawn successfully. Empty or entirely blank binaries correctly fall back to the adapter’s program. Nonblank surrounding whitespace is the unresolved case.

2. **Round 2 argv-coverage P2: CLOSED.** [launch_thread](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:4966) now destructures the resolved profile and makes one call to `start_thread_agent` before registration. Assembly and adapter invocation both occur inside that shared function.

   Restoring the stated unconditional `extra_args.extend(profile.args.clone())` between assembly and invocation would therefore fail the argv test. The extraction preserves placement, attachment rebasing, resume selection, failed-launch worktree retirement, error code `"launch"`, registration arguments, title fallback and attachment notices. Registration remains untested, as disclosed.

3. **Round 2 provenance P2: CLOSED.** The hand-written `binary = "gemini"` profile now launches through the built-in. Its test pins PATH to the fixture and expects the built-in’s single `--acp`.

   The replacement refusal asserts no Settings history. It describes the profile and gives corrective actions. Its wording also fits `claude-code-acp`: it does not falsely claim that adapter appends a nonempty argument vector.

4. **Round 2 T063 P2: OPEN.** The earlier arithmetic is corrected, but the newly added comparison repeats the error:

   | Run | Total | Passed | Failed |
   |---|---:|---:|---:|
   | `8b22ee17` | 2,871 | 2,871 | 0 |
   | `1310cc8d` | 2,875 | 2,874 | 1 |
   | `8368de0c` | 2,877 | 2,877 | 0 |

   [T063](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/tasks.md:207) says the latest run has “four more passes than its 2,874.” It has **three**: two added tests plus the previously failing test passing.

   T070 in `tasks.md` now supplies the requested matcher, rename and endpoint-precedence qualifications.

5. **Other behavior and tests.** No IPC command-list, SQLite schema, Rules policy, shell-hook or startup registration-order change appears. Startup still registers built-ins, recognized added agents, then saved endpoints. The newly refused wrapper and renamed-install launches are the disclosed policy change.

   Positive launch tests use actual Python processes and pipes. Refusal tests intentionally stop before spawning. Their assertions cannot pass merely because the adapter failed later: `World::launch` panics on a launch failure; its returned error comes from resolution. The handwritten-profile assertion also distinguishes the built-in from an accidentally rebuilt custom adapter by requiring `--acp`. I found no additional test-coverage P2.

6. **Documents.** The launch extraction descriptions match the code. The supplied gate results are recorded with their scope; I have not reproduced them. Besides T063’s arithmetic, TODO retains a refusal description that contradicts the newly permitted built-in profile, detailed below.

The additional findings are:

- **P1 — The guard checks a different filename from the one spawned.**  
  Location: [commands.rs:3750](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3750).

  **Concrete input:** Place an executable ACP-speaking Python fixture at `/tmp/argv-fixture/gemini `, whose filename ends with one literal space, and restart with:

  ```toml
  [[profile]]
  id = "gemini-acp"
  name = "Gemini work"
  runtime_id = "gemini-acp"
  binary = "/tmp/argv-fixture/gemini "
  args = ["--acp", "--model=x"]
  model = "x"
  ```

  The guard trims the string and accepts basename `gemini`. [Thread assembly](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:5113) preserves the trailing space. Binary resolution also preserves it, so [ACP start](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:283) launches the executable named `gemini ` with:

  ```text
  --acp --model=x --acp
  ```

  A handoff follows the same path. For an otherwise valid Task preview, [Task assembly](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:3977) uses the located path, which preserves that space too.

  This is a source-based counterexample, not an executed fixture. Compare the actual nonblank executable string, or normalize it consistently through both launch paths, and cover this input.

- **P2 — TODO still says every profile under a built-in id is refused.**  
  Location: [TODO.md:66](/Users/quintinbotes/Projects/tervin-protocol/docs/superpowers/TODO.md:66).

  **Concrete input:** The new `HAND_WRITTEN_FOR_GEMINI` fixture: `id = runtime_id = "gemini-acp"`, name `"Gemini"`, binary `"gemini"`, with its pinned PATH.

  TODO says this profile “is refused before anything starts.” The changed code intentionally launches it, and [the new test](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/tests/added_acp_agents.rs:316) asserts that behavior. Qualify the retained paragraph to describe refusal of another program on a built-in ACP id.

**NO-GO.** Before merging:

1. Make the executable comparison agree with the executable actually spawned, and cover the trailing-space input.
2. Change T063’s latest passing-count increase from four to three.
3. Correct TODO’s blanket built-in-id refusal statement.
```
