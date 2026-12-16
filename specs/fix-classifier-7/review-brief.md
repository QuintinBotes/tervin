Design and correctness review of a change to Tervin's command classifier. Repository: this
working tree, branch fix-classifier-7. Diff: `git diff d8cac00f..HEAD -- crates/rules-engine`.
Read specs/fix-classifier-7/plan.md for what each commit intends, and the code in
crates/rules-engine/src/classify.rs (the functions the diff touches and their callers:
split_nested, unread_syntax, value_escape, expand_except, expand_one, function_body,
names_a_positional, sed_runs_commands, sed_script_runs, awk_starts_programs, input_decides,
gh_api_writes, expands, expands_unquoted, classify_segment's rm rule).

The classifier rates a shell line Low (runs without asking) or higher (asks a person). A line it
rates Low that runs something destructive or runs code not on the line is the failure that
matters. The #165 commit deliberately lowers lines; check each lowering is sound.

Questions:
1. Is there a line this diff rates lower than the parent commit d8cac00f where the real shell
   (bash 3.2/5, zsh 5.9, /bin/sh) or the program (GNU sed, gawk, one-true-awk, mawk, vim, nvim,
   gh, xargs) runs something the new rating does not account for? Give the exact line.
2. Is there a line the new readings (#166's sed reader, the vim options, parallel, rm with an
   expansion, the program-running variables; #519's xargs and gh rules) still rate Low that runs
   what the change claims to catch? Give the exact line.
3. Does reading `"$(…)"` inside double quotes in split_nested leave the quote state wrong for
   anything after the substitution, so that a later command is swallowed into a word or a
   quote and not read? Give the exact line.
4. Can a function definition rated Low under the new rule later run something its body did not
   show when called from a later Low line in the same persistent shell? Give both lines.

Classify each finding P1 (a Low line that runs a destructive or unread command), P2 (a wrong
level with a concrete input that matters), or P3 (anything else). A P1 or P2 needs a concrete
input line and what it runs. You may build and run `cargo test -p rules-engine` or write a
scratch test to check a line's level (`classify(line, "/tmp")`), but do not commit or leave
files in the tree. End with a verdict: GO or NO-GO.
