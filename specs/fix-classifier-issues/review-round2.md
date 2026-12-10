# Review round 2

Codex (`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, codex-cli
0.172.0), run on 2026-12-09 against the code at `b0932081` (#152 `3296800f`, #280 `2d571e4f` and the
#281 part of `fbfbc9ff`, after merging `origin/v3-p4-models` at `d3138c44`), with the brief
`docs/superpowers/plans/2026-12-09-classifier-issues-brief-round2.txt`. Round 1 judged the plan; this
round judged the code. Verdict: **NO-GO** for #152, #280 and #281. No line was found rated lower
than at the base. The verdict below is the run's final message (`-o`), verbatim; what was done with
each finding is in "After round 2" at the end.

```text
#152, #280 and #281 are all OPEN. I found no rating below d3138c44 and no policy decision that became more permissive. The blockers are cases the change still misses and explanations it newly gets wrong. I traced the inputs through the code. I did not run the examples or the test suite, use the network, or change any file.

#152 — OPEN

P2, present at the base. With a standing workspace grant for the exact text, this line still gets Allow. The expected decision is RequireApproval from “Git clean”.

    git -c user.name="Review User" clean -f -- ./review-fixture

Git receives one configuration value, “user.name=Review User”. The shared head at policy.rs:965 accepts a wholly quoted value or a run of non-whitespace characters. Neither alternative consumes this ordinary mixed-quoted word. The same defect affects all three rules. The policy tests do establish that the exact grant loses for the listed -C, -uf, quoted +main and escaped +main examples.

P2, introduced. The new head also treats a subcommand as the optional value of a flag that takes no value. This read-only history query gets RequireApproval with “Overwrites history on the remote.”

    git --no-pager log -- push --force

Here “log” is the subcommand. Both words after “--” are paths. The old rule did not match. The plan’s claim that the head reads Git’s own options is consequential in both directions.

#280 — OPEN

P1, present at the base. With “verb” set to “close”, this line closes a pull request but rates Low. Expected High with execution.unread.

    gh -R o/r pr "$verb" 1

At classify.rs:2507 the first two non-flag words are “o/r” and “pr”. The actual verb is third. The tests cover the repository option and the expanded verb separately, so both pass without covering their combination.

P2, present at the base. This harmless Markdown-rendering request demonstrates a missed POST. It rates Low. The plan assigns High to an implicit POST from a field.

    gh api -if text=review markdown

The short options are -i and -f, with “text=review” as the field. api_writes at classify.rs:2584 only recognizes the field letter at the start of the token. It also examines option values as fresh options. For example, in the following line the template text makes its recorded method GET even though the explicit method is POST.

    gh api -X POST graphql -f 'query={viewer{login}}' --template -XGET

P2, introduced. This line rates Critical with “Deletes a repository on GitHub.” It is a view request and should remain Low.

    gh repo view delete

The ordered-word search at classify.rs:2488 treats the operand “delete” as the verb. This is a reason a person would act on.

P2, permission gap present at the base and the contradictory finding introduced here. With a non-exact Program allow rule for gh, the following line still gets Allow, even though its new classifier finding explicitly says execution.unread. Expected RequireApproval.

    gh pr "$verb" 1

The finding is added in classify_segment, after expansion. Policy checks Expanded::fully_read() before consulting the classifier, and that check cannot see the finding. An assertion on classify(...).level alone cannot establish that this line asks under that policy.

#281 — OPEN

P1, present at the base. This line rates Low. For an existing ordinary fixture in the working directory it truncates the file. Expected Moderate.

    [[ -n x ]] > ./review-fixture

The early return at classify.rs:2345 skips the entire segment. The comparison ends at “]]”, before the output redirection. There is a second unconditional skip at classify.rs:2420. In Bash, “true >=review-fixture” truncates the valid filename “=review-fixture” and also rates Low. The new comment that no file is named “=…” is wrong.

P2, missed placement present at the base. This zsh line was Low and is now Moderate. Expected High.

    chdir .. && true >> ./review-fixture

zsh’s chdir is the same builtin as cd. The placed_later check at classify.rs:1780 omits it, so the new finding presents the write as local to the starting directory.

P2, introduced. This line gets the required High, but the reason asserts that the destination is outside the directory and the side effect says it is unrecoverable through Git.

    target=./review-fixture; true > "$target"

The destination in this example is inside. The code at classify.rs:2383 uses the same explanation for a known outside path and a target it could not place. The latter should say that its location is unknown. A quoted literal also loses its quote information: “true > './review*fixture'” names one local file and gets the same High outside finding.

P2, mixed origin. These two inputs distinguish opening a file from duplicating a descriptor.

    true 1<> ./review-fixture
    true >& 2

The first is Low at both revisions. A read/write open creates the fixture if absent, so Moderate is appropriate, with a creation reason. The new comment and the “cat <> f” Low test encode the mistaken assumption that absence of truncation means absence of a write. The second input was Low and is now Moderate with a claim about a file named “2”. It duplicates descriptor 2 and should stay Low. At classify.rs:2428 the descriptor check happens before whitespace is skipped.

P2, unread handling already deficient at the base, definite write claim introduced. This incomplete line gets Moderate and a reason saying it writes a file. Expected High with execution.unread.

    true > './review-fixture

The target tokenizer fails at classify.rs:2461 and the code uses the unparsed text as the filename. The later parse warning leaves the definite write claim in the assessment.

Raise-only, tests and size

I found no lowering. The new classifier findings are additive, the aggregation still takes the maximum, and the legacy floor is unchanged. Each old policy expression remains a subset of its replacement. The standing-grant misses above were already misses at d3138c44.

P3, introduced test gaps. The policy tests exercise the real decision and assert the rule’s reason. The corpus test establishes containment on its fixture. In git.rs, the “git log > notes.txt” test checks both Moderate and the complete reason list. In classify.rs, most High cases assert only “at least High”. In particular, the function and trap examples already asked at the base, so those assertions pass even if their new write findings disappear. The expansion test also passes without checking the rule ID or policy coverage. Assert the specific finding for those cases and exercise the non-exact allow path for unread grammar.

P3, introduced implementation size. The clearest reduction is in parsing. Keep the old Git regexes for compatibility and use the existing Git option reader for additional semantic matches. For gh, consume option values once before identifying the command and verb. For redirections, retain the operator and quoted target when splitting the original segment. That removes the need for written_files to reconstruct shell syntax from text and gives placement and reason generation the same evidence.

#152 — OPEN — NO-GO
#280 — OPEN — NO-GO
#281 — OPEN — NO-GO
Overall — NO-GO
```

## After round 2

Every P1 and P2 with an input line was answered in code, each line now a test:

| Issue | Finding | Answer |
| --- | --- | --- |
| #152 | `git -c user.name="Review User" clean -f …` answered by its grant | A word in the git head is read as the shell joins it, quoted parts included. |
| #152 | `git --no-pager log -- push --force` asked as a force push | Only git's documented value options (`-C`, `-c`, `--git-dir`, `--work-tree`, `--namespace`, `--super-prefix`, `--config-env`, `--attr-source`) take the next word. |
| #280 | `gh -R o/r pr "$verb" 1` Low | `-R`/`--repo` and its value are taken out before the command and verb are read; an expansion up to the verb, `-R`'s value included, asks. |
| #280 | `gh api -if text=review markdown` Low; `--template -XGET` read as the method | `api_writes` reads a short cluster as `gh` does and never reads an option's value as an option. |
| #280 | `gh repo view delete` Critical | The command and verb are the first two words, not a word anywhere after. |
| #280 | `gh pr "$verb" 1` allowed by a `Program gh` allow rule | The expansion finding moved to `expand_one`, so `fully_read` is false and no allow rule covers the line. |
| #281 | `[[ -n x ]] > ./review-fixture` Low; `true >=review-fixture` Low | Only a `>` inside `[[ … ]]` is skipped, and `=` no longer ends a redirection; arithmetic, lifted by the splitter as a substitution, is skipped by its body on the line. |
| #281 | `chdir .. && true >> ./review-fixture` Moderate | `chdir`, and `builtin`/`command cd`, place relative targets elsewhere. |
| #281 | `true > "$target"` said "outside" | A target Tervin cannot spell out says so (`execution.unread`, High) and names no place; a quoted glob character names one file. |
| #281 | `true 1<> ./review-fixture` Low; `true >& 2` Moderate | `<>` is a write that creates its file; a descriptor after `>& ` is skipped. |
| #281 | `true > './review-fixture` Moderate | An unclosed quote is a target Tervin did not read (High). |
| P3 | The function and trap lines already asked | Their write reason is asserted. |
