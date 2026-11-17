# Spec 033 code review, round 6

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-033-code-review-brief-round6.txt` (codex-cli 0.169.0; 106,805 tokens) against 1179fd8c on wave-3-protocol-currency-2. The final answer is recorded below unedited.



**The coordinating session's answer.** Round 5's P1, the finding in 033's own diff, is CLOSED. The round's two remaining findings (a Task ignores the profile's own PATH; a blank binary on a non-ACP runtime) are in Task-side logic that predates 033, and the reviewer says so. They were found because the brief asked whether any launch path reads a binary differently. They are tracked as #221, outside 033, and do not hold 033's merge, as #203 did not hold 029's.

```

**Round 5’s P1: CLOSED.** The raw `" "` becomes `"gemini"` before discovery, so the reported whitespace-named executable is no longer selected.

**Question 2: launch paths can still disagree.** File reads, reloads and Settings saves normalize the value; Add trims independently; added endpoints intentionally construct an empty binary. The container readers consistently derive the normalized value’s basename for execution inside the image. Two Task disagreements remain. Their Task-side logic predates this diff.

**P1 — Task resolution overrides the profile’s pinned PATH.** Locations: [work.rs:4033](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:4033), [work.rs:4580](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:4580).

Save:

```toml
[[profile]]
id = "gemini-acp"
name = "Gemini work"
runtime_id = "gemini-acp"
binary = " "
model = "fixture"

[profile.env]
PATH = "/tmp/pinned"
```

Put distinct executable ACP fixtures at `/tmp/pinned/gemini` and `/tmp/ambient/gemini`, with `/tmp/ambient` first on **Tervin’s own PATH**. Launch a Thread and an otherwise eligible Worktree Task using this profile and an existing `main` base.

Both read `"gemini"`, but:

- Thread/handoff starts **`/tmp/pinned/gemini --acp`** through ACP’s environment-aware resolution.
- Task preview locates `/tmp/ambient/gemini`; assembly retains that absolute path, so Task starts **`/tmp/ambient/gemini --acp`** despite the pinned PATH.

The new Task test gives both PATHs the same fixture directory, masking this disagreement. Discovery must honor the profile’s resolved environment before retaining an executable path.

**P2 — A blank non-ACP binary still means fallback to Thread and absence to Task.** Locations: [work.rs:4033](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:4033), [work.rs:4148](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:4148); fallback: [codex/runtime.rs:466](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/codex/runtime.rs:466).

With a working `codex` installed on PATH, save:

```toml
[[profile]]
id = "codex"
name = "Codex"
runtime_id = "codex"
binary = ""
model = "gpt-5"
```

Thread assembly omits the empty binary, and the adapter starts **`codex`**. An otherwise eligible Worktree Task instead looks up the empty string and blocks with an empty-name “not installed” message when the login PATH probe succeeds. Preserving endpoint blanks does not make blank process profiles consistent across launches.

One additional boundary caveat: [ProfileConfig::load:412](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/profile.rs:412) can return `bootstrap()` without invoking the new helper. I found no concrete P1/P2 attributable to that bypass.

**NO-GO for merging** while the remaining launch disagreements persist.

Static review only; no files changed or tests run.
```
