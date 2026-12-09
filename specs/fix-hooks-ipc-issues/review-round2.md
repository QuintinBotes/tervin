# Design review: hooks and IPC issues, round 2

Run on 2026-11-20 with `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high -o target/review/round2.txt - < docs/superpowers/plans/2026-11-20-hooks-ipc-brief-round2.txt` (codex-cli 0.169.0; 168,612 tokens) against `dd9b5ba4` on `fix-hooks-ipc-issues`, with `specs/fix-hooks-ipc-issues/plan.md` as amended after round 1 and the drafted tests in `real_shells.rs` and `external_control.rs` uncommitted in the worktree. The brief is that file; #161 was GO in round 1 and was not under review. The final answer is recorded below unedited.

```

#212: NO-GO
#254: NO-GO
#261: GO

## Blocking findings

### #212

- **P1 — User autoload can restore both sequences after Tervin disables them.** In Nushell 0.116.1, a user `autoload` file that sets `osc2` and `osc9_9` to `true` runs after Tervin’s vendor hook. Start the pane in the plan’s `FORGING_NAME` directory and submit `print ok`. Nushell has loaded the amended hook, yet its built-in title can still emit the directory’s `133;D` between `133;C` and `ok`. The startup and post-command OSC 9;9 emissions also return. The claim needs to account for later configuration overrides. [Nushell autoload order](https://github.com/nushell/nushell/blob/0.116.1/src/config_files.rs#L233-L274) · [Nushell command order](https://github.com/nushell/nushell/blob/0.116.1/crates/nu-cli/src/repl.rs#L424-L531) · [Amended plan](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:97)
- **P2 — The PTY harness can stop on the Enter repaint.** Reedline repaints the submitted `print ok` line and flushes another `133;A`/`133;B` pair before Nushell receives the command. If that repaint arrives in a PTY chunk before `133;C`, `observe_written` exits on the pair and the amended test fails even with both sequences disabled. Require a prompt after the command’s `C` and completion, and assert that it was reached. Give the fixture a scratch `--config-home` as well. `--config` and `--env-config` still leave the user autoload directory active. [PTY stop condition](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/shell-integration/tests/real_shells.rs:393) · [Reedline submit repaint](https://github.com/nushell/reedline/blob/v0.52.1/src/engine.rs#L2763-L2775) · [Nushell config resolution](https://github.com/nushell/nushell/blob/0.116.1/crates/nu-config/src/resolve.rs#L30-L53)

### #254

- **P2 — A task-linked row can pass the JSON check and put unclassified text in a field copied as sealed.** Seal a fixture with a task ID and intent `{"kind":"task_launch","mounts":{"diagnostic":"qa-private"}}`. `append_run` accepts it, the proposed kind check passes, and the plan copies `mounts` as sealed. Both readers would serve the marker. The current launch writer emits a list of mount strings, so this is a stored-row validation gap. Check the expected shapes before copying allowlisted values and add a valid-JSON, wrong-shape fixture alongside the truncated one. [Plan’s row check and projection](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:167) · [Store append](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/block-engine/src/store.rs:1980) · [Launch writer](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/work.rs:4926)
- **P2 — The truncated-row fixture changes the wire type of `intent`.** The draft socket test explicitly expects an object for `qa-cut-marker`. A consumer that deserializes each run’s `intent` as a string can reject the whole reply on that row. Preserve the string field by serializing the whole-intent withholding object into it, consistent with the plan’s stated string contract. [Plan’s string contract](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:190) · [Draft socket assertion](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/tests/external_control.rs:1879)

## Round 1 dispositions

### #212

- **P1 CLOSED — Inherited guard.** The two assignments run before `TERVIN_NU_LOADED` can skip the metadata hook. That closes the inheritance case itself. Later configuration is the separate blocker above.
- **P2 CLOSED — Stock prompt.** The fixed prompt removes the stock `$env.PWD` interpolation from the intended fixture, and the plan documents the stock-prompt route. With the fixture isolated, the test measures **both** built-in emissions. OSC 2 is the pre-command route, while OSC 9;9 is checked at startup and after the command. [Nushell default prompt](https://github.com/nushell/nushell/blob/0.116.1/crates/nu-config/default_files/default_env.nu#L5-L19) · [Nushell startup emissions](https://github.com/nushell/nushell/blob/0.116.1/crates/nu-cli/src/repl.rs#L133-L161)
- **P2 OPEN — PTY ordering.** Starting in the directory repairs the old-CWD mistake, and the raw assertions repair the independent `ok` check. Source predicts a failure on today’s hook from the startup OSC bytes. A reliable pass on the amended hook still depends on fixing the capture boundary above. [Amended test plan](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:129)

### #254

- **P1 CLOSED — Docker reply strings.** For rows produced by today’s launch writer, the projection withholds `digest`, `destination`, `evidence.destination`, `agent_in_image`, and the level diagnostic. The Docker reply can influence the fixed `level.level` result and whether matching evidence is present. `evidence.check` is the fixed `observe` label and `observed_at` comes from the host clock. `image` and `agent` come from configuration, `network`, `git`, `gate_note`, and `kind` are Tervin-defined, and `base` and `base_sha` come from the selected repository. `mounts` and `widened` also use host filesystem path resolution, including canonical mount paths, and the worktree path includes a generated thread ID. I found no path from raw Docker reply text into those fields. [Isolation projection](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/work.rs:4027) · [Mount construction](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/work.rs:3975) · [Observation](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/agent-runtime/src/isolation.rs:1049)
- **P1 CLOSED — Launch errors.** Both readers use the same projection. `error` is withheld under all four opt-in combinations, and `prompt` is withheld whenever `disclosure.prompt_text` is off. [Disclosure settings](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/disclosure.rs:107) · [MCP reader](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/mcp_server.rs:247) · [Socket reader](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/ctl.rs:892)
- **P2 CLOSED — Truncated intent served raw.** The task-linked truncated fixture is withheld whole. The no-task-ID row keeps its original bytes, including when its command text is valid task-launch-looking JSON.
- **P3 CLOSED — Branch disclosure.** The amended contract explicitly says the outer branch remains visible even though the composed prompt also contains it. [Reader contract](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:195)

### #261

- **P1 CLOSED for #261 — Clipboard grant.** The stored grant still skips the window’s sheet. The window loads and enforces it and performs the write through `navigator.clipboard.writeText`. A script in that same window already has access to that API under the same system restrictions. I found no other writable key that a reader outside the window treats as proof of a completed check. Touch ID, MCP enablement, and disclosure are preference switches. [Grant loading](/Users/quintinbotes/Projects/tervin-fix-hooks/ui/src/lib/store.ts:6941) · [Grant enforcement](/Users/quintinbotes/Projects/tervin-fix-hooks/ui/src/lib/store.ts:7372) · [Clipboard write](/Users/quintinbotes/Projects/tervin-fix-hooks/ui/src/lib/store.ts:4560)
- **P2 CLOSED — Text scan.** The amendment uses the current owners’ constants and explicitly requires new owners to register their keys. I found no current UI `settingsSet` call that targets a reserved key. [Reserved table](/Users/quintinbotes/Projects/tervin-fix-hooks/specs/fix-hooks-ipc-issues/plan.md:230)
- **P3 CLOSED — `workflowRuns`.** The compatibility inventory now includes it. **New P3:** `WORKSPACE_CONSENT_BYTES_PREFIX` is currently private to `state.rs`. The sibling `commands` module will need crate visibility or a state-owned predicate for the two consent prefixes. [Consent prefix](/Users/quintinbotes/Projects/tervin-fix-hooks/crates/tervin-app/src/state.rs:2130)

This was a read-only source review. The Nushell PTY behavior is inferred from the tagged source, and the PTY and reader tests were not run.
```
