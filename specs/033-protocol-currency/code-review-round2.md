# Spec 033 code review, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-033-code-review-brief-round2.txt` (codex-cli 0.169.0; 125,102 tokens) against 1ff5ccbd on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

Static, read-only review of `b2d1f494..HEAD` and its five commits. No files changed, no network used, and no tests run.

1. **Round 1 P1 (#213): OPEN overall.** The exact, unchanged Gemini input is now refused before spawning through Thread, handoff, and Task. Add also refuses that name before changing the registry or saving profiles.

   The guard still depends on the profile’s current name. A renamed legacy Gemini profile bypasses it and receives the built-in’s arguments; concrete input below.

   `added_acp_spec` is an inverse of Add’s construction for unchanged profiles, not proof of origin. It accepts any saved profile with nonblank name and binary where both IDs equal `slug(trim(name)) + "-acp"`, regardless of who wrote it or its other fields. It misses Add profiles whose edited names produce another slug; renames preserving the slug still match.

   Unchanged, non-built-in added profiles are rebuilt with an empty spec argument vector, preserving their argv. A saved endpoint sharing their runtime ID can still replace that adapter at startup. For example, save an endpoint named `argv-fixture-acp`, then Add “Argv fixture”: Add wins in that session, but the endpoint wins after restart. This existing collision behavior limits the restart guarantee.

2. **Round 1 first P2, unanswered delivery note: CLOSED.** Both unanswered notes now follow `respond` and use its write result at [acp/mod.rs:1768](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1768). Successful writes select “sent”; failed writes select “could not deliver.” This describes pipe delivery, without claiming agent consumption.

   Wire payloads and the answered Allow/Deny records remain unchanged from the base. The new fixture closes fd 0 before requesting permission, keeps stdout open, and sleeps. Completing the prompt does not end the session, and the harness does not shut it down before checking the note. It exercises failed writes against the live process in both option cases.

3. **Round 1 second P2, argv coverage: OPEN.** Duplication restored in `add_acp_agent`, `added_acp_agent`, or `thread_launch_config` would now fail the argv assertion. The extracted functions are the functions production runs.

   However, the test still bypasses `launch_thread`, including the interval between assembly and `runtime.launch`/`resume`. Restoring the extra argument copy there remains undetected; concrete counterexample below.

4. **Other behavior and tests.** No IPC command, SQLite schema, Rules policy, or shell-hook change appears in this diff. Startup now registers built-ins, then recognized added ACP agents, then saved endpoints. Saved endpoints retain replacement precedence. The profiles and registry locks are released between those operations; the new code does not hold them together.

   The new tests have behavioral names. Positive launch tests use real Python processes and pipes; refusal tests exercise the real Add/resolution functions. Their assertions catch the original inputs. The remaining Thread coverage gap is material. The `argv.json` absence assertion itself establishes absence of the session marker; the current refusal’s placement supplies the additional evidence that spawning never occurred.

5. **Documents.** Both documents disclose the failed Muse gate and its separate reruns; they do not establish a green workspace run on `1310cc8d`. The current T066 descriptions accurately disclose the extracted production halves. T070’s reconstruction/refusal descriptions need the matcher qualifications above. T063 also contains an incorrect passing-count comparison, detailed below.

The findings are:

- **P1 — Renaming a legacy added Gemini profile restores the argument defect.**  
  Location: [commands.rs:3727](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3727), used by the refusal at [commands.rs:3746](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3746).

  **Input:** Take round 1’s saved profile and change only its name:

  ```toml
  [[profile]]
  id = "gemini-acp"
  name = "Gemini work"
  runtime_id = "gemini-acp"
  binary = "/usr/bin/python3"
  args = ["/absolute/argv_agent.py", "--acp", "--model=x"]
  ```

  After restart, the matcher derives `gemini-work-acp`, fails its equality check, and the refusal returns `Ok(())`. Resolution selects the built-in Gemini adapter. [ACP start:289](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:289) appends its `--acp`, spawning:

  ```text
  python3 /absolute/argv_agent.py --acp --model=x --acp
  ```

  The same matcher controls the Task refusal. The known statement that a renamed profile fails with “has no structured adapter” holds for unmatched custom IDs, but not this built-in ID.

- **P2 — The argv regression test still misses duplication in the actual Thread caller.**  
  Location: [commands.rs:4986](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:4986); test bypass at [added_acp_agents.rs:163](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/tests/added_acp_agents.rs:163).

  **Concrete regression:** With the existing fixture arguments, make `config` mutable in `launch_thread` and restore:

  ```rust
  config.extra_args.extend(profile.args.clone());
  ```

  immediately after `thread_launch_config`, before the runtime invocation. A real Thread receives the duplicated argument vector. The regression test calls the assembly helper and adapter directly, so its argv assertion remains unchanged and passes. This is a source-based counterexample; I did not apply or execute it.

- **P2 — The refusal invents Settings provenance.**  
  Location: [commands.rs:3752](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3752).

  **Input:** Hand-write a profile with `id = runtime_id = "gemini-acp"`, `name = "Gemini"`, and `binary = "gemini"`, intending the built-in.

  The conservative ambiguity refusal is reasonable, but “was added in Settings” is false. Nothing persisted establishes that history. Both refusal messages give a next action; this one must describe the observed profile shape without asserting its origin.

- **P2 — T063 overstates the increase in passing tests.**  
  Location: [tasks.md:207](/Users/quintinbotes/Projects/tervin-protocol/specs/033-protocol-currency/tasks.md:207).

  **Concrete recorded inputs:** The previous run has 2,871 passes; the new run has 2,874 passes and one failure. “Four more passing than 2,871” is false: there are three more passes and four more total tests. The four added tests and the previously passing Muse test becoming a failure explain the difference.

**NO-GO.** Before merging:

1. Close the renamed built-in-profile escape and cover that saved-profile input.
2. Extend argv coverage through the actual Thread runtime invocation so the post-assembly duplicate copy fails.
3. Remove the unsupported Settings-origin assertion.
4. Correct T063’s arithmetic and qualify the reconstruction/refusal documentation.

The disclosed Muse timing race does not require a fix in this diff.
```
