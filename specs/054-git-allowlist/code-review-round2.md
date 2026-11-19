# Spec 054 code review, round 2

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-054-code-review-brief-round2.txt` (codex-cli 0.169.0; 173,935 tokens) against 19860714 on spec-054-git-allowlist. The final answer is recorded below unedited.

```

**NO-GO for merging.** All eight original inputs are closed, but four Low-versus-High gaps remain, plus a dry-run wording defect. No files changed.

| Round 1 finding | Status | Original input now | Test named in review-gate holds that input |
|---|---|---|---|
| 1. Internal mode names | **CLOSED** | `git stash-list` asks | Yes, generated from `MODES` |
| 2. Attached env split string | **CLOSED** | `env '-Sgit push origin HEAD'` asks | Yes |
| 3. Attached tervin name | **CLOSED** | `env '-Stervin ctl send-text --pane 1 --submit x'` asks | Yes |
| 4. Overbroad ctl-read exception | **CLOSED** | `echo tervin; tervin ctl list-panes` asks | Yes |
| 5. Assignment-builtin operand | **CLOSED** | `typeset 'options[globsubst]=on'` asks | Yes |
| 6. Clustered print options | **CLOSED** | `print -rv 'options[globsubst]' on` asks | Yes |
| 7. Intermediate ref symlink | **CLOSED** | The supplied `feature/topic` fixture is not confirmed and asks | Yes, including `classify_in` |
| 8. Dry-run rm sentence | **CLOSED** | `git rm -n -- f` remains High and gets no sentence | Yes |

The closures are input-specific; class rules 2, 5/6 and 8 remain incomplete.

1. **P2 — A value-taking env option cluster hides an attached split string.**  
   [classify.rs:966](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/classify.rs:966)

   Input:

   ```sh
   env -iu UNUSED_NAME '-Sgit push origin HEAD'
   ```

   **Code: Low. Required: High**, under class rule 2 and D38/FR-014. Assume a repository with a commit and an `origin` remote.

   `env_splits` recognizes value-taking options only by exact token. It advances past `-iu`, encounters `UNUSED_NAME`, and stops. The fallback wrapper reader also treats `UNUSED_NAME` as the child program, leaving the attached split string unseen.

   macOS `/usr/bin/env` accepts this cluster; I verified its execution using an attached split string containing harmless `printf`. GNU’s separated abbreviated value-taking options have the same scanning weakness.

   The scan must account for consumed option values in clusters and abbreviations, or conservatively ask when it cannot do so.

2. **P2 — zsh read’s prompt suffix bypasses the state-name list.**  
   [git.rs:873](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:873)

   Input, submitted in a persistent zsh 5.9 shell:

   ```sh
   echo 'git /tmp/x' | read -A 'commands?prompt'
   ```

   State: `/tmp/x` is an executable. A later, separately submitted `git status` is Low and runs `/tmp/x`.

   **Code: Low. Required: High**, under FR-035/D36’s protection of the command hash.

   zsh reads `?prompt` as a prompt suffix, so the destination is `commands`. The matcher recognizes only the whole name and boundaries at `[` or `=`; decision C does not reach this spelling. `builtin read` and the followed modifiers retain the gap.

   I verified the hash replacement using `/usr/bin/printf`: the later `git status` printed `status`.

3. **P2 — zstyle assigns the same special hashes outside the twelve builtins.**  
   [git.rs:898](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:898)

   Input, submitted in persistent zsh 5.9:

   ```sh
   zstyle :x y git /tmp/x; zstyle -a :x y commands
   ```

   State: `/tmp/x` is executable. A later, separately submitted Low `git status` runs it.

   **Code: Low. Required: High**, under FR-035/D36 and FR-027’s persistent-shell premise.

   `zstyle` is a shell builtin—the captured builtin fixture includes it—and its `-a` form assigns the named array. It is absent from both state checks. This is inside 054’s shell-state claim; reading (i)’s exception for an external program’s unseen code does not cover it.

   I verified both command-hash replacement and `zstyle -a … options` turning on `globsubst`.

   The 34 zsh module parameters are present in the list. The remaining problem is how assignments reach them, including an assigning builtin outside the twelve.

4. **P2 — “Any word” excludes assignment-prefix words in the implementation.**  
   [git.rs:892](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:892)

   Input, with ordinary shell state:

   ```sh
   X='[' printf x
   ```

   **Code: Low. Required: High**, by class rules 5/6 and FR-035’s explicit rule that any `[` in any word of these segments asks.

   `take_prefix` stores this word in `seg.env`; the new predicate scans only `seg.args`. The standalone subscript-assignment check also rejects it because `X` contains no subscript. Include assignment-prefix words in the blanket bracket rule and its regression coverage.

5. **P3 — Off-table prune dry runs still receive a deletion sentence.**  
   [git.rs:2905](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:2905)

   Inputs, in an ordinary repository:

   ```sh
   git prune -nv
   git prune --dry
   ```

   **Code: High. Required: High**, but Guided selects “Deletes commits and files that no branch, tag or reflog holds.”

   The off-table path suppresses the prune finding only for exact `-n` or `--dry-run` tokens. It bypasses `Walk::dry_run` and `dry_run_unread`, so clusters and abbreviations escape class rule 8. Recognize these dry runs or give no sentence.

The other review answers are:

- **Rules 1, 3/4 and 7:** implemented as written. I found no additional Low counterexample in their specified classes.
- **Decisions B/C:** implement their stated name forms and add asks without lowering lines. Findings 2 and 3 show that they still leave shell-state assignments uncovered.
- **Lowering and T016:** I found no lowering introduced by these fixes. The prebuilt gate reproduced **759 changed lines: 748 raised, 11 lowered**, with the documented rule counts. The available before/after scratch lists compare byte-for-byte equal. No additional corpus change is missing from those results. The committed reviewed list remains absent, so T016 still fails.
- **Precommand modifiers:** the change is right. Following `noglob`, `nocorrect` and `-` exposes the shell’s command and adds signals. I agree that the specified external program-wrapper shapes remain outside 054’s narrow claim under reading (i), with #166 owning their general classification.
- **Repository lookup:** it starts no process, writes nothing, and accesses disk through counted helpers. After the expressly supported canonicalization of `dir`, gitdir and commondir, descriptor-relative traversal refuses links at intermediate components and leaves. The documented separate-read races and moved-directory-descriptor residual are accurate.
- **Protected surfaces:** this diff adds no Claude hook `allow` response and changes no approval, audit, ledger, SQLite-schema, IPC-registration or shell-integration-hook implementation.

Validation used the existing prebuilt test binary. Targeted regressions, git tests, repository source invariants and corpus properties passed. I did not rebuild or run tests that create filesystem fixtures; new counterexample levels are traced through the current source, with the stated shell behavior checked directly.

**Before merge:** close findings 1–4 with regression coverage, correct finding 5’s dry-run sentence, regenerate the changed-level list, and complete T016’s existing owner-review gate.
```
