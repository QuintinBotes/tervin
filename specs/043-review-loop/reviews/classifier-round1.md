# Review: classifier, round 1

- When: 2026-11-19
- Commit: b6a5ed4a (the plan section and brief committed; the four classifier tests in the working tree, uncommitted)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-043-review-brief-classifier.txt`
- Brief: `docs/superpowers/plans/2026-11-19-043-review-brief-classifier.txt`

## Verdict, verbatim

**NO-GO for C1 as written.** The token scan misses valid merges that stay Low and raises ordinary reads to High.

1. **DOES NOT HOLD — P2.** C1 catches literal `pr` followed by `create`, `new`, or `merge` in the same `gh` segment. That covers flags around the command words, including `-R owner/repo` and `--repo=owner/repo`, regular `env`, `command`, and `exec` wrappers, full paths, unquoted `$(...)`, and commands after `&&` or `|`. Plain `sudo` also exposes the finding, and the overall rating is already Critical. But `gh pr merge</dev/null 123 --squash` stays Low because the tokenizer keeps `merge</dev/null` as one word. `exec -la custom gh pr merge 123 --squash` also stays Low because wrapper expansion mistakes `custom` for the executable. `verb=merge; gh pr "$verb" 123 --squash` stays Low because argument values are never expanded. All three fall below the Moderate rating for an unparseable line. `echo "$(gh pr merge)"` misses the publishing finding but is already High because the quoted substitution is opaque. [Tokenizer and wrapper handling](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:674)

2. **DOES NOT HOLD — P2.** `gh pr view merge`, `gh pr checks create`, `gh pr diff merge`, and `gh pr list --search create` all become High. A run read can also match if its arguments supply both words, as in `gh run view 99 --json name --template pr --template merge`. These are defects because C1 promises to preserve reads and the approval would incorrectly say they publish. Match the actual command and subcommand positions after consuming supported option values. Neither `subcommand()` nor `has_flag()` does that. [C1 plan](/Users/quintinbotes/Projects/tervin-w5-043/specs/043-review-loop/plan.md:240)

3. **DOES NOT HOLD — P2.** The reason passes Guided’s one-sentence check, and `gh pr create --draft` does open a remote draft on success. But `gh pr create --dry-run` prints details and may still push without creating a PR. `gh pr merge 123 --disable-auto` disables auto-merge. The side effect is conditional on a completed merge, but it is irrelevant on create and misleading on disable-auto. Describe the requested operation and reserve the undo wording for an actual merge, scoped to what Tervin can undo. [Guided sentence handling](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/explain.rs:143)

4. **HOLDS.** No policy decision keys on `RiskAssessment.matched_rule`. Policy matches the action, and applicable grants or allow rules can answer before classification. The new finding affects the fallback decision through its level and supplies a label for display. The frozen classifier remains a floor. The 054 change-list test records the leading rule for level changes, but I found no standalone `pr` in those fixtures. [Policy evaluation](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/policy.rs:609) · [054 fixture check](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:4043)

5. **HOLDS for scope — P3.** The other `gh` writes are a pre-existing gap to file separately. C1 can still mislabel one incidentally, for example `gh pr close merge` on a branch named `merge`. The same subcommand-position fix addresses that.

I reviewed the Rust paths and checked representative shell argument boundaries and local `gh` help. I did not run the Rust tests or modify files.
