# Spec 027 code review, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-027-code-review-brief.txt` (codex-cli 0.169.0; 153,021 tokens) against e7cb2f0 on wave-3-codex-app-server. The final answer is recorded below unedited.

```

- **P2 — Relative cwd is compared and sent using different bases.** [app_server.rs:673](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/app_server.rs:673)  
  **Input:** Tervin’s cwd is `/w`; launch cwd is `"repo"`; `thread/read` returns `thread.cwd: "/w/repo"`; `/w/repo/repo` also exists.  
  `same_dir` chooses `thread/resume`. But the child already runs in `/w/repo`, and the request still carries `cwd: "repo"`. Codex resolves that override to `/w/repo/repo`, continuing the old thread in another directory without forking. The relative resolution is confirmed in the [0.169.0 config loader](https://github.com/openai/codex/blob/rust-v0.169.0/codex-rs/core/src/config/mod.rs#L1511-L1520).  
  **Required change:** resolve the launch cwd once to an absolute directory and use it consistently for spawning, comparison and wire requests.

- **P2 — Empty or incomplete reroutes mutate observed model metadata.** [app_server.rs:813](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/app_server.rs:813), [normalize.rs:430](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/normalize.rs:430)  
  **Input:** after opening `thr_1`, receive these `model/rerouted` notification params in order:
  ```json
  {"threadId":"thr_1","turnId":"t1","fromModel":"gpt-big","toModel":"gpt-small","reason":"highRiskCyberActivity"}
  {"threadId":"thr_1","turnId":"t1","fromModel":"gpt-small","toModel":"","reason":"highRiskCyberActivity"}
  ```
  The second overwrites `Some("gpt-small")` with `Some("")` and draws a switch to a blank model. Separately, omitting `fromModel` while supplying `toModel` produces `runtime.unclassified` **and still changes metadata**.  
  **Required change:** share validation between metadata and normalization; require nonblank model names before mutation, otherwise preserve the previous model and retain the body as unclassified. `toModel` itself is the correct schema field.

- **P2 — An execve review can name the wrong executable.** [normalize.rs:633](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/normalize.rs:633)  
  **Input:** an `item/autoApprovalReview/completed` notification with:
  ```json
  {"threadId":"thr_1","turnId":"t1","reviewId":"r1","targetItemId":"c1","startedAtMs":1,"completedAtMs":2,"decisionSource":"agent","review":{"status":"approved"},"action":{"type":"execve","program":"/bin/rm","argv":["echo","-rf","/w/out"],"cwd":"/w","source":"shell"}}
  ```
  Tervin draws “Allowed by Codex’s auto-review: echo -rf /w/out”. It discards `program`, although an execve’s `argv[0]` can differ from its executable. Attribution is correct; the recorded action is misleading.  
  **Required change:** describe `program` explicitly and preserve the argv distinction.

The remaining requested checks pass by inspection: auto-review notifications bypass the arbiter and use `ProviderNative`; unmodeled statuses and action types retain their bodies as `runtime.unclassified`. Existing trailing-slash and symlink aliases compare correctly. Failed or cwd-less `thread/read` responses fail launch without resume, fork or exec fallback. `drain_one_turn` recognizes actual terminal events without ending on ordinary item events. I found no new documentation claim presenting peer-only behavior as observed live.

**NO-GO.** Fix the three P2s above and add regression cases for their concrete inputs before merging.

No files changed; tests were not rerun under the read-only constraint.
```
