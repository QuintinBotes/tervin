# Spec 027 code review, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-027-code-review-brief-round2.txt` (codex-cli 0.169.0; 108,530 tokens) against dd73cd6 on wave-3-codex-app-server. The final answer is recorded below unedited.

```

1. **CLOSED — Relative cwd.** [runtime.rs:417](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/runtime.rs:417) resolves cwd before choosing either transport. The child, `thread/read` comparison, and `thread/start`, `thread/resume`, and `thread/fork` all use that value. None of those requests can carry a relative cwd; exec fallback receives the same absolute value.

   On Unix, `.` becomes the current directory; `..`, symlink spellings, and trailing separators retain their path semantics. `same_dir` canonicalizes for comparison. Empty cwd is rejected before spawning. These match [`std::path::absolute`’s documented behavior](https://doc.rust-lang.org/std/path/fn.absolute.html).

   The [subprocess test:1351](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/tests/codex_app_server.rs:1351) safely isolates process cwd changes. Exact selection, successful exit, and the `1 passed` check prevent a zero-selected-tests false pass. The selected inner test can still return early without exercising the peer when Python is absent, following the existing suite convention.

2. **CLOSED — Reroute validation.** Both metadata and timeline use [the shared validator:1176](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/normalize.rs:1176), requiring both model names to be strings and nonblank. The supplied sequence leaves metadata at `gpt-small` and draws only its valid switch. Missing `fromModel` likewise preserves previous metadata. Invalid notices become `runtime.unclassified`, with complete serialized params retained behind the raw pointer.

3. **CLOSED — Execve program identity.** [normalize.rs:637](/Users/quintinbotes/Projects/tervin-codex/crates/agent-runtime/src/codex/normalize.rs:637) produces:
   ```
   /bin/rm with argv echo -rf /w/out
   ```
   Program and argv are separately shell-quoted, including spaces and quotes. Blank or missing programs, and missing or empty argv, remain unclassified with their bodies. Clipping takes the first 120 action characters and adds an ellipsis; the full action remains in the event payload, and argv cannot replace the leading program.

**New findings: none.** The earlier execve assertion was explicitly updated to include the program, as the commit explains. I found no additional behavior regression or current document describing these three superseded behaviors; round 1 remains an explicitly historical record.

**GO for merging.** This verdict is based on inspection. No files changed; tests were not rerun because their fixtures require writes.
```
