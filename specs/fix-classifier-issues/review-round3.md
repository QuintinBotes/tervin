# Review round 3, the last

Codex (`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, codex-cli
0.172.0), run on 2026-12-09 against the code at `51a0e686` (round 2's answers), with the brief
`docs/superpowers/plans/2026-12-09-classifier-issues-brief-round3.txt`. Verdict: **NO-GO** for #152,
#280 and #281. Round 2's findings were closed but one, and nine new findings with input lines stood
(two P1, seven P2). No line was found rated lower than at `d3138c44`. The verdict below is the run's
final message (`-o`), verbatim.

```text
#152, #280 and #281 are OPEN. I found no rating below d3138c44 and no policy decision that became more permissive. The remaining blockers are missed writes, missed approval prompts, and approval reasons that assert more than the classifier knows.

I traced the crate diff against d3138c44. I used Bash `printf` to verify argument boundaries for escaped whitespace, a partially quoted refspec, and brace expansion. I did not run the test suite or execute any of the Git, GitHub, or file-writing examples. No file was changed and no network request was made.

Round 2 findings

- #152 CLOSED on both reported lines. `git -c user.name="Review User" clean -f -- ./review-fixture` now gets RequireApproval from “Git clean” despite its exact grant. `git --no-pager log -- push --force` now gets Allow under its exact grant.
- #280 CLOSED on the expanded verbs. `gh -R o/r pr "$verb" 1` and `gh pr "$verb" 1` produce High `execution.unread`. Both reach RequireApproval even with a Program allow for `gh`, because `expand_one` now records the uncertainty before policy checks `fully_read()`.
- #280 CLOSED on both API lines. `gh api -if text=review markdown` and `gh api -X POST graphql -f 'query={viewer{login}}' --template -XGET` rate High. The first consumes the field in the cluster. The second consumes `-XGET` as the template value. `gh repo view delete` rates Low, closing the false repository-deletion finding.
- #281 CLOSED on the reported operator and placement ratings. `[[ -n x ]] > ./review-fixture`, Bash `true >=review-fixture`, `true 1<> ./review-fixture`, and `cat <> f` rate Moderate. `true >& 2` rates Low. `chdir .. && true >> ./review-fixture` rates High.
- #281 CLOSED on the two target-location examples. `target=./review-fixture; true > "$target"` produces High `execution.unread` without claiming an outside location. `true > './review*fixture'` rates Moderate and names the literal file.
- #281 CLOSED on severity but OPEN on the definite-write claim for `true > './review-fixture`. It now gets High `execution.unread`. Its reason still starts “Writes to a file named by”. The shell needs more input or reports a syntax error. The test explicitly requires that definite-write wording. P2, introduced by the change.

Remaining findings

1. P1 — #281, missed at d3138c44. In zsh, `true >&| ./review-fixture` rates Low. Expected Moderate. This is zsh’s documented operator for redirecting both output streams and clobbering the file. At classify.rs:508 the splitter preserves `>&`, then treats the following `|` as a pipeline separator. The write reader never receives the operator and its target together. An existing ordinary fixture is truncated.

2. P1 — #281, missed at d3138c44, with a new cause in the arithmetic exclusion. In Bash, `printf '%s' '((true > ./review-fixture))'; true > ./review-fixture` rates Low. Expected Moderate. The first command prints text. The second truncates the fixture. At classify.rs:1801, a substring match against any apparent arithmetic body suppresses the second command’s write. The matching characters can belong to a different, quoted argument. Arithmetic exclusion needs the source position of the expression.

3. P2 — #152, present at d3138c44. `git -c user.name=Review\ User clean -f -- ./review-fixture` still gets Allow under its exact grant. Expected RequireApproval from “Git clean”. Bash passes exactly the same configuration argument as in the closed round 2 example. The word expression at policy.rs:966 cannot consume the escaped space. The force-refspec tail has a related gap. In `git push --dry-run origin '+'main`, Git receives `+main`, but the exact grant wins because the regex requires a nonquote immediately after `+`. The dry-run spelling isolates the policy match.

4. P2 — #152, introduced. With `push` as an existing directory, `git -C push status -- --force` gets RequireApproval with “Overwrites history on the remote.” Expected Allow under its exact grant. Git runs `status` with a pathspec. The generic option alternative at policy.rs:968 can still consume `-C` alone, leaving its directory argument available to match as the subcommand.

5. P2 — #280, present at d3138c44. `gh < ./review-fixture api -f text=review markdown` rates Low with a readable fixture. Expected High for the implicit POST. The shell removes the input redirection before starting `gh`. At classify.rs:2600, `gh_command` takes `<` and `./review-fixture` as its two command words, so `api_writes` is never called. This uses a separate shell operator and an intact `gh` program word.

6. P2 — #280, present at d3138c44. `gh {pr,view} 1` rates Low. Expected High `execution.unread` under the requirement that expansion-supplied subcommands ask. Bash supplies the two arguments `pr` and `view`. `gh_unread` checks for dollar signs and backticks, and the existing brace check only covers expansions that can form options or forced refspecs. The view operation makes this a harmless regression-test input.

7. P2 — #281, Allow already possible at d3138c44, contradictory unread finding introduced. With a Program allow for `true`, `true > "$target"` gets Allow. The classifier gives the same text High `execution.unread`. Expected RequireApproval. `writes` adds the finding in `read` at classify.rs:1802, after the `fully_read()` check used by policy.rs:156. This is the same policy-ordering defect round 2 fixed for `gh`. The exact-grant exception is separate.

8. P2 — #281, introduced. `cd . && true >> ./review-fixture` gets the required High, but says the file is outside the directory and “Not recoverable through Git.” Here `cd .` leaves the directory unchanged, and the classifier has no tracking information. `placed_later` justifies asking. It cannot establish location or recoverability. The function and trap tests at classify.rs:6237 now require the same unsupported outside claim.

9. P2 — #281, introduced. In Bash, `true >& '2'` rates Moderate and reports a write to a file named `2`. Expected Low for descriptor duplication. At classify.rs:2588 the descriptor test sees the original quotes. Bash decides whether the operand is numeric after quote removal.

Raise-only, tests and size

I found no lowering. The added classifier paths contribute findings without removing a base finding or spending an additional wrapper-expansion step. The arithmetic exclusion skips only the new write findings. The aggregation and legacy floor are unchanged. Each old Git regex remains contained in its replacement, and the new `gh` unread check can only narrow non-exact allow coverage.

P3, introduced test gaps. The policy tests exercise the real exact-grant decision and check the winning reason. The new Program-allow test exercises the right boundary for `gh`. The git.rs test checks both Moderate and the complete reason list for `git log > notes.txt`. The classifier tests are weaker where they assert only “at least High”, and the `<>` cases check the level without checking the creation reason. The regex-containment test establishes containment on its corpus only.

P3, introduced documentation drift. The plan still describes optional values after arbitrary Git flags, an anywhere-after search for the `gh` verb, and arithmetic comparisons being over-read as writes. Those descriptions reproduce behavior round 2 deliberately changed. Also, the comment at classify.rs:6236 says `cd /tmp && true > ./review-fixture` already asked before #281. That line was Low at the base. The function and trap examples already asked.

P3, introduced implementation size. The clearest reduction is to preserve redirection operators, quoted operands, and source positions when splitting the line. That would remove the whole-line arithmetic substring search and give both policy and classification the same evidence about unread targets. For #152, retaining the old regexes for compatibility and using the existing Git option reader for additional matches would avoid maintaining a second account of Git’s argument boundaries.

#152 — OPEN — NO-GO  
#280 — OPEN — NO-GO  
#281 — OPEN — NO-GO  
Overall — NO-GO
```

## After round 3: taken out at the cap

Round 3 was the third and last round for the rules engine on this branch, so under the owner's rule
#152, #280 and #281 are taken out rather than given more mechanism: `crates/` on this branch is again
`d3138c44`'s (the #152 and #280 commits, the #281 part of the paused WIP, and round 2's answers are
all reverted). Each issue carries the findings that stood and what a next attempt needs, as a
comment. What every next attempt shares, from rounds 2 and 3:

- Read redirections from the splitter, with their operator, their quoted operand and their position,
  rather than from a segment's text again: the substring test for arithmetic, `>&|`, `>& '2'` and an
  unclosed quote all came from reconstructing shell syntax after the split.
- A finding that says Tervin did not read something belongs in `expand`/`expand_one`, where
  `fully_read` sees it, so an allow rule does not claim the line (`gh pr "$verb" 1`, `true >
  "$target"`).
- A reason names only what the classifier knows: a line that changes directory justifies asking, not
  "outside" and "Not recoverable through Git".

The branch now holds the plan and the three rounds' records only.
