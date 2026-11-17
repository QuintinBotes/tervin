# Spec 033 code review, round 5

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-033-code-review-brief-round5.txt` (codex-cli 0.169.0; 59,678 tokens) on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

**Round 4’s P2: CLOSED.** [commands.rs:3759](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3759) now matches Thread assembly and ACP startup: `trim().is_empty()` selects fallback; the nonblank basename comparison remains untrimmed.

**Agreement across all three launches: NO.** Thread and handoff agree; Task has this exception:

**P1 — Task can turn a blank binary into another executable’s absolute path.**  
Locations: [work.rs:3620](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:3620), [work.rs:3977](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:3977).

Save this `agents.toml`:

```toml
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "
model = "fixture"

[profile.env]
PATH = "/tmp/acp-bin"
```

Put executable ACP fixtures at `/tmp/acp-bin/gemini` and `/tmp/acp-bin/ `, the latter having a filename consisting of one space. Include `/tmp/acp-bin` on **Tervin’s own PATH**. Launch an otherwise eligible Task using this profile, Worktree isolation, and an existing `main` base.

The guard accepts the blank binary. Task preview resolves the raw `" "` to `/tmp/acp-bin/ `, and Task assembly puts that absolute path into `config.binary`. ACP startup now sees a nonblank string and starts **`"/tmp/acp-bin/ " --acp`**, rather than the fallback **`/tmp/acp-bin/gemini --acp`**. Thread and handoff start `gemini` for the same profile.

Without the whitespace-named executable, the same Task preview instead says `` ` ` is not installed: it is on neither Tervin's PATH nor your login shell's PATH. `` and blocks launch despite `gemini` being available.

Task must apply the built-in fallback before discovery and preserve that decision through launch. The new regression test exercises Thread assembly only.

**NO-GO for merging.**

Static review only; no files changed and no tests run.
```
