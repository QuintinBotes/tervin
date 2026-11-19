# Review: classifier, round 2

- When: 2026-11-19
- Commit: d5746639 (the plan revised after round 1)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-043-review-brief-classifier-round2.txt`
- Brief: `docs/superpowers/plans/2026-11-19-043-review-brief-classifier-round2.txt`

## Verdict, verbatim

**C1 verdict: NO-GO.** Valid merge commands still fall below the approval threshold, and the proposed rule raises some reads to Moderate.

1. **DOES NOT HOLD — P2.**

   - `gh pr --subject topic merge 123 --squash` dispatches to `merge`. C1 stops at `--subject`, which passes its plain-text test, so the line stays **Low**. [GitHub CLI merge options](https://cli.github.com/manual/gh_pr_merge)
   - `gh -R owner/repo pr merge 123 --squash` dispatches to `merge`. C1 takes `owner/repo` as the command word and returns **Moderate**. The policy fallback prompts at High or Critical. [C1 plan](/Users/quintinbotes/Projects/tervin-w5-043/specs/043-review-loop/plan.md:256) · [Confirmation threshold](/Users/quintinbotes/Projects/tervin-w5-043/crates/tervin-core/src/risk.rs:40)
   - `gh</dev/null pr merge 123 --squash` stays **Low** because the tokenizer keeps `gh</dev/null` together and the basename becomes `null`. `printf '%s\n' merge | xargs -I VERB gh pr VERB 123 --squash` also stays **Low** because the wrapper exposes the literal `VERB` to C1. [Tokenizer](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:674) · [xargs handling](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:1194)

   The four specified repository forms after `pr` and attached forms before `pr` reach the literal verb. So do ordinary `env`, `command`, and `exec -a` wrappers, full paths, unquoted `$(...)`, and segments joined by `&&` or `|`. Quoted substitutions already get High from the existing unread-execution rule. A literal `--help` before `merge` also gets High under C1.

2. **DOES NOT HOLD — P2 for preserving reads.** `gh pr --json=state view 123` is a valid read, but C1 treats `--json=state` as a nonplain verb and returns **Moderate**. `gh pr view</dev/null 123` also returns **Moderate**. The existing `release` rule independently keeps `gh pr view release` at **High**. [GitHub CLI view options](https://cli.github.com/manual/gh_pr_view) · [Existing publishing rule](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:2265)

3. **DOES NOT HOLD — P2 for the reasons.** Each proposed string is one sentence.

   - **Create reason** — `gh pr create --dry-run` may push, while dry-run mode disables PR creation. [GitHub CLI create options](https://cli.github.com/manual/gh_pr_create)
   - **Merge reason** — `gh pr --help merge 123 --squash` prints help and exits before any merge or merge setting can change.
   - **Create side effect** — The statement about Tervin’s inability to take back a push or PR is true even when this invocation creates neither.
   - **Merge side effect** — The statement about Tervin’s inability to undo a remote merge is true, though it is irrelevant on `--disable-auto`.

4. **HOLDS.** `exec -la custom gh pr merge 123 --squash` exposes a shared wrapper defect. `after_options` skips `-la` without consuming `custom`, so #269 is the right place to fix it. [Wrapper option parser](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:899)

I traced the proposed ratings through the Rust source and verified dispatch with local `gh` 2.104.0 help probes. No files were changed.
