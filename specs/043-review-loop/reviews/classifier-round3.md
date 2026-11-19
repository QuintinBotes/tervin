# Review: classifier, round 3 (the last)

- When: 2026-11-19
- Commit: 5d5369a7 (the plan revised after round 2; for the classifier, the rewritten tests in the working tree, uncommitted)
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-043-review-brief-classifier-round3.txt`
- Brief: `docs/superpowers/plans/2026-11-19-043-review-brief-classifier-round3.txt`

## Verdict, verbatim

**C1 verdict — NO-GO.** A redirection attached to `pr` can keep a merge below High, and `xargs` can turn an allowlisted read into a merge at runtime.

1. **DOES NOT HOLD — P2.** `gh pr</dev/null merge 123 --squash` stays **Low** under C1. Bash and zsh pass `pr` and `merge` as separate arguments. Tervin identifies the program as `gh` and keeps `pr</dev/null` as one argument. `plain_line` accepts the redirection, so neither trigger fires. #272 covers a redirection attached to the program word. [Tokenizer](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:674) · [Plain-text check](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/git.rs:537)

2. **DOES NOT HOLD — P2.** `printf '%s\n' merge | xargs -I view gh pr view 123 --squash` stays **Low** under C1. The classifier sees the literal `gh pr view` template, which passes the read exception. At runtime, `xargs` replaces `view` with `merge`. The wrapper already sets `continues_from_input`, which the git reader uses to withhold its Low verdict. C1 needs to check that flag before either path that stays silent. [Wrapper handling](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/classify.rs:1194) · [Git reader](/Users/quintinbotes/Projects/tervin-w5-043/crates/rules-engine/src/git.rs:2385)

3. **DOES NOT HOLD — P2.** The reason is one sentence, and the side effect is true as a statement about Tervin’s ability to undo remote changes. The reason’s claim that the invocation may change a PR fails on `gh --vers\ion`. C1 flags the backslash, and the installed `gh` simply prints its version. “Tervin could not classify this `gh` invocation as a read” describes what triggered the rule. [C1 wording](/Users/quintinbotes/Projects/tervin-w5-043/specs/043-review-loop/plan.md:279)

4. **HOLDS.** C1 explicitly says `gh pr --json=state view 1` asks. The architecture’s Git allowlist supports that tradeoff. **P3 wording:** qualify the plan’s statements about unchanged non-`pr` ratings and `gh api`/`gh repo` writes with “plain.” [C1 plan](/Users/quintinbotes/Projects/tervin-w5-043/specs/043-review-loop/plan.md:273) · [Architecture](/Users/quintinbotes/Projects/tervin-w5-043/docs/ARCHITECTURE.md:782)

I traced the proposed ratings through the source and verified argument handling with local probes. No files changed, no Rust tests ran, and no GitHub writes were attempted.
