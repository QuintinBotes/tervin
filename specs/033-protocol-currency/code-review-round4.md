# Spec 033 code review, round 4

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-033-code-review-brief-round4.txt` (codex-cli 0.169.0; 67,149 tokens) against the round 4 brief commit on wave-3-protocol-currency-2. The final answer is recorded below unedited.

```

Round 3 findings:

- **Trailing-space P1: CLOSED.** The guard now checks the untrimmed filename; the new regression test covers the reported input. Thread and handoff share the guard, and Task calls it before launch. I found no further nonblank spelling that bypasses it and successfully launches another program.
- **TODO correction: CLOSED.** It now distinguishes another program from the built-in’s own executable.
- **T063 arithmetic: CLOSED.** It correctly records three additional passes: 2,877 − 2,874.
- The previously closed argv-coverage and provenance findings remain **CLOSED**.

New finding:

**P2 — Whitespace-only binaries lose the existing fallback and are incorrectly refused.**  
Location: [commands.rs:3758](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3758).

Save this `agents.toml`, restart, and start a Thread with profile `gemini-acp`:

```toml
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "

[profile.env]
PATH = "/tmp/argv-fixture"
```

Assume `/tmp/argv-fixture/gemini` is the executable ACP fixture. Previously, this launched that fixture with one `--acp`: [Thread assembly](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:5114) treats whitespace-only binary values as absent, as does [ACP start](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:286).

The changed guard accepts only an exactly empty string. It now returns `ambiguous_agent`, says the profile runs `` ` ` `` rather than Gemini, and starts nothing. A handoff launching this profile receives the same refusal.

Keep the basename comparison untrimmed, but use `binary.trim().is_empty()` for the fallback branch and cover this input.

**NO-GO** until this fallback regression is fixed.

Static review only; no files changed and no tests run.
```
