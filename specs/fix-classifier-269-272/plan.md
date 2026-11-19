# Plan: two misreadings of the program word (#269, #272)

Branch `fix-classifier-269-272`, cut from `origin/v3-p4-models` at `cdfae268`. The rules engine
is a protected surface (`CLAUDE.md`), so this plan is reviewed with the change.

**Revision 3** answers review round 2 (`review-round2.md`, NO-GO), which confirmed that no line
is rated lower than at `cdfae268` and found both issues still open through quoting: revision 2's
second reading decided which words were redirections after the quotes had been removed, so a
quoted `'>'` was taken for one and a real redirection whose quoted target holds a blank was not.
Revision 3 takes the redirections out of the line's *text*, in one pass that knows the quotes,
before any word is split. Revision 2 had answered round 1 (`review-round1.md`, NO-GO), whose
in-expansion design lowered lines, by reading the line twice, whole, and taking the higher level;
that stands. The two tables at the end say where each finding is answered.

## Where it stands after round 3 (the last)

Round 3 (`review-round3.md`) returned **NO-GO**, and the brief allows no fourth round, so the
branch ships what the rounds found sound and says what is not.

**GO, confirmed by rounds 2 and 3:** no line is rated lower than at `cdfae268` (the level is the
higher of two whole readings, then the `c1a352a` floor); the issues' own lines, and every input
rounds 1 and 2 named, reach the level of the command they run; an allow rule no longer covers a
line whose shells' reading runs something it does not name.

**Not GO, and still open on #269 and #272.** Each was Low at `cdfae268` and is Low on the branch;
none is lowered by it. They need a reading that carries each redirection's kind and target
beside the words, rather than this pass, which can only remove a redirection or leave it:

- `exec -la <$(printf %s /dev/null) custom /bin/rm -rf -- x` (#269): a redirection whose target
  holds a substitution is left in place, so it fills `-a`'s value and `custom` is the program.
- `/bin/rm<<EOF -rf -- x`, then `EOF` (#272): a here-document opener is left in place, so
  `rm<<EOF` is the program.
- `true # <<EOF`, then `/bin/rm</dev/null -rf -- x` (#272): the pass does not know comments, takes
  the commented `<<EOF` for an opener and passes over the rest as its body (see also #282).
- `sh<./script.sh` (#272): the first reading misses `sh`, and the second takes the input
  redirection out, which is the evidence that `sh` runs a script.
- `gh</dev/null pr merge 1`: read as `gh` now, and Low because `gh pr merge` is (#280).

**Made after round 3 and not reviewed** (`ffdf1d93`): round 3's two defects in the pass, both
fixed by making the second reading do less, which cannot lower a line: the second `&` of `&&>`
is no longer read as the start of `&>`, and an `env -S` string, which no shell reads, is left as
`env` hands it over. Measured again afterwards: 22,351 lines, 0 lowered.

## What is wrong

Both issues are the classifier taking the wrong word for the program, which hands every rule an
unknown program. Observed at `cdfae268` with `classify(line, "/Users/dev/proj")`:

| Line | Level at `cdfae268` |
| --- | --- |
| `rm -rf ~`, `rm </dev/null -rf ~` (a space before the redirection) | Critical |
| `exec -a custom rm -rf ~` | Critical |
| `exec -la custom rm -rf ~` (#269), `exec -cla …`, `exec -ca …` | **Low** |
| `exec </dev/null -la custom rm -rf ~`, `exec -la '>' /bin/rm -rf -- x` | **Low** |
| `timeout -vs KILL 5 rm -rf ~`, `ionice -tc 3 rm -rf ~`, `caffeinate -dt 5 rm -rf ~` | **Low** |
| `xargs -0n 1 rm -rf < list` | **Low** |
| `rm</dev/null -rf ~` (#272), and with `>`, `>>`, `&>`, `<<<`, `>&`, `<>`, `>\|` | **Low** |
| `</dev/null< /dev/null rm</dev/null -rf ~` | **Low** |
| `command<'/Library/Application Support/../../dev/null' -p /bin/rm -rf -- x` | **Low** |
| `bash</dev/null -c 'rm -rf ~'`, the same with the quoted target above | **Low** |
| `git</dev/null push --force origin main` | **Low** |
| `export</dev/null GIT_SSH_COMMAND=x; git fetch` | **Low** |
| `curl -s URL \| sh>&2` | **Low** |

**#269.** `after_options` skips each word beginning with `-` as one flag and gives a value only to
an option written as a whole word. getopt reads a cluster character by character: the first that
takes a value takes the rest of the word, or the next word when it is the cluster's last. So
`-la custom` is `-l -a custom`.

**#272.** `shell_words::split` does not split at `<` or `>`, so `rm</dev/null` is one word and its
basename, `null`, becomes the program. A redirection with a space before it is read correctly
before the program (`take_prefix`), but anywhere among a command's words it is still handed to
that command's parser: `bash </dev/null -c '…'` takes `</dev/null` for a script file, and
`exec </dev/null -la …` stops reading options at it. And once the words are split their quotes
are gone, so nothing after the split can tell `'>'` from `>`.

## What the shells do (observed)

A probe program printed its arguments, under `env -i` with a fixed PATH, on macOS.

- In bash 3.2.57, zsh 5.9 and `/bin/sh`: a `<`, `>`, `>>`, `<<<`, `>&`, `<>`, `>|` or `&>` written
  against the program word is a redirection and the text before it is the program, as with a
  space. `probe2>err` runs `probe2` (digits are a descriptor only as a whole word). A quoted or
  escaped operator (`'probe<in'`, `probe">"x`, `pro\>be`) is part of the word. dash rejects
  `<<<`, and dash and ksh read `&` in `&>` as a separator.
- `probe<(true)`: bash and zsh join the substitution's path to the word; `/bin/sh` passes the
  text literally; none of the three runs `probe`.
- `exec -la custom probe x`, `-cla`, `-ca`, `-l -a custom`, `-acustom`: bash, zsh and `/bin/sh` run
  `probe x`; `exec -al custom probe x` runs `custom probe x` (`-a` takes `l`). ksh rejects `-l`;
  dash's `exec` takes no options. zsh runs a builtin behind `exec` (round 1).
- macOS `/usr/bin/timeout -vs KILL 5 probe x`, `xargs -0n 1 probe x`, `caffeinate -dt 5 probe x`
  and `env -iu HOME probe x` run `probe x`. `sudo`, `ionice` and `stdbuf` were not run (sudo
  needs credentials; the other two are not on macOS); for them the cluster reading is getopt's
  documented behaviour, not an observation.

## The change

**Two readings of every line, and the higher level** (`classify.rs`, `assess`). `assess` already
returns the higher of the current reading and the frozen one at `c1a352a`. It now also reads the
line a second time, as the shells hand each program its words, and takes the higher of that and
the current reading before the floor is applied. The current reading is not changed in any way,
so it is `cdfae268`'s, whole: its expansion budget, its pipeline runs and its line-wide reasons
are its own, and the second reading can only add a level above it.

The second reading (`read_as_the_shells_do`) differs in two places, switched by one flag
(`LineText::shell_argv`, carried into the expansion as `LineVerdict::shell_argv`):

1. **Its text has no redirection in it** (`without_redirections`). One pass over the line, before
   any word is split, that tracks single quotes, double quotes and backslashes, takes out every
   unquoted redirection with its descriptor (digits that are the whole word before the operator)
   and its target (the next word, quotes and blanks included), and puts a space where it was.
   So `rm</dev/null -rf ~` is read as `rm  -rf ~`, `bash<'/a b/x' -c '…'` as `bash  -c '…'`, and
   `exec -la '>' /bin/rm …` is left as it is, because its `>` is quoted. Left in place: a
   here-document's `<<` and its delimiter, with its body, which is text and is passed over to its
   closing line as the shells do; a process substitution (`<(…)`), which is a word; a redirection
   whose target holds a substitution (`>"$(…)"`), which runs; and one whose target is missing or
   whose quote is not closed. Nothing inside `((…))` is taken for a redirection: `$((1<<2))` is
   a shift, and taken for a here-document it would pass over the lines after it as its body.
   The same pass is applied to a script read inside the line
   (`bash -c`, `eval`, `trap`, `env -S`, a git configuration value) in `expand_text`.
2. **A wrapper's options are read as getopt reads them.** `after_options` gains the flag: with it,
   a cluster whose first value-taking character is its last takes the next word
   (`cluster_takes_next`). This reaches every wrapper arm in `expand_one` and the three builtin
   wrappers FR-009's beside-git check reads through (`git::behind_a_builtin_wrapper`), so
   `exec -la custom eval 'git status'` asks as `exec -a custom eval 'git status'` does.

D4's answer is handed to the second reading as it is: `Lookup::Branch` names the branch it
confirmed and the git reader takes it only for a checkout of that name. No second lookup is made,
so FR-029 and T022's count of disk calls stand.

**Allow rules** (`policy.rs`, `covers_everything_that_runs`): a rule now has to cover the
second reading too (fully read, every command matching). This only narrows. Observed with
`cdfae268`'s function: an allow rule for `git` covered `exec -la git rm -rf build`, which runs
`rm -rf build`; it no longer does.

## Inputs that now read differently

Measured on the branch:

- Every line in the first table rises: to Critical where it runs `rm -rf ~`, a force push or a
  download into a shell; to High for `xargs -0n 1 rm -rf < list` (as `xargs rm -rf < list` is),
  `export</dev/null GIT_SSH_COMMAND=x; git fetch` (as the spaced form is), and the two `/bin/rm
  -rf -- x` lines (as `/bin/rm -rf -- x` is).
- `exec -la custom eval 'git status'`, `exec -la </dev/null custom eval 'git status'`: High (were
  Low). `exec -la git rm -rf ~`, `env -iu HOME rm -rf ~`, `bash </dev/null -c 'rm -rf ~'`,
  `curl</dev/null -sL URL | sh`: Critical (were High).
- Unchanged: `git log > out`, `git status 2>&1 | head`, `ls -la > files.txt 2>&1`, `cargo build
  2>&1 | tail -20`, `npm test > /tmp/out.log 2>&1 && echo ok`, `echo $((1<<2))`,
  `[[ a < b ]] && echo yes` (Low); `cat <<'EOF' > notes.md` with a body holding `it's <b>bold</b>`
  (Moderate); `git checkout main 2>/dev/null` (High); `rm'<x' -rf ~`, `rm"<"x -rf ~`, `rm\<x -rf ~`,
  whose program is `rm<x`.
- Three lines of the frozen corpus rise, none of them git lines: `echo $(command npm --$x > out
  publish -e)` (Low to High: the shells run `npm publish`); `bash -c 'x=--force; time awk > out
  -i'` (Low to High: with the redirection out, `-i` is the first word `awk` is handed, which its
  option table reads as a file of program text; macOS `awk` rejects `-i`, so this is the table's
  conservative answer rather than what runs); `echo $(x=--force; time psql > out ()` (Low to High:
  the classifier's function check reads `psql ()`; bash, `/bin/sh` and zsh all reject the line).

## Nothing is rated lower: the claim and how it is checked

**By construction.** The current reading's code path is unchanged: every new branch is behind
`shell_argv`, which it never sets (`after_options(…, false)`, `LineVerdict::PLAIN`, and every
`LineText` it builds). `assess` returns the second reading's assessment only when its level is
strictly higher, then applies the `c1a352a` floor as before. Allow-rule coverage gains one more
condition and loses none. Each reading has its own expansion budget.

**Measured.**

1. A `cdfae268` worktree and the branch, each with the same temporary recorder (not committed),
   classified every line of the frozen corpus (`tests/fixtures/054/corpus.txt`), `added_cases()`
   (the commit message shapes and their near misses) and 103 probe lines, rounds 1 to 3 included:
   22,351 lines. **0 lowered, 44 raised**: the three corpus lines above and 41 probe lines.
2. `no_line_is_rated_below_the_reading_at_c1a352a` (the floor, and allow-rule coverage against
   that reading) passes.
3. `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list` passes with
   `changed.tsv` unchanged: no git line of the corpus moved.
4. `the_reading_before_stands_beside_the_shells_reading` holds round 1's three lowering lines at
   their `cdfae268` levels.
5. The whole crate's tests pass (`nice -n 10 cargo test -p rules-engine`), with clippy and fmt.

## Tests

In `classify.rs`, beside `a_redirection_before_the_program_does_not_hide_it`:
`a_redirection_against_the_program_word_does_not_rename_the_program`,
`the_shells_reading_takes_out_each_redirection_and_nothing_else` (the pass itself: descriptors,
quoted operators, a here-document's body, process substitutions, a target that runs, an open
quote), `a_quoted_or_escaped_operator_stays_part_of_the_program_s_name`,
`a_redirection_among_a_command_s_arguments_does_not_reach_its_options` (round 2's quoted target,
`exec -la </dev/null`, `| sh>&2`, a glued redirection after a here-document, after S2 and after
`$((1<<2))`),
`a_combined_exec_option_holding_a_takes_its_value_and_the_program_after_it_is_read` (with the
quoted `'>'` value and the allow rule),
`a_cluster_ending_in_a_value_option_is_read_as_getopt_reads_it_for_every_wrapper`,
`the_reading_before_stands_beside_the_shells_reading`. The issues' lines were watched failing
before the change; every other line in them is below its expected level at `cdfae268`, per the
first table.

## Not claimed

- Anything the splitter itself misreads in both readings: an ANSI-C quote `$'…'` (the line asks,
  as it did), a double-quoted substitution (`echo "$(rm</dev/null -rf ~)"` asks at High, as
  `echo "$(rm -rf x)"` does), and a quote inside a comment or a here-document's body, which hides the next line (#282).
- `[[ a > b ]]` and `(( a > b ))` compare rather than redirect; the pass takes the `>` out of the
  second reading's text, which can lower only that reading.
- Deny and always-ask rules naming a program still match the current reading only (#279): a rule
  denying `rm` does not deny `rm</dev/null -rf ~`, which asks at Critical instead.
- `inspect`'s `cross_command_reasons` lists the current reading's pipeline reasons; where the
  second reading decides a line through a pipeline, the reason is in the line's reasons and not
  attributed to the join.
- ksh and dash.
- Pre-existing and filed: a wrapper's long option with a separate value (`ionice --class 3 …`,
  #276); `-S` inside an `env` cluster (#277); `xargs -I` substitution (#278, named in #272);
  `gh pr merge` has no rule and is Low however it is spelled (#280, the level #272 reported for
  `gh</dev/null pr merge 1`); a truncating redirection is Low (#281).
- The blast radius (`blast.rs`) still reads the line as split; it rates nothing.

## Round 1 findings

| Finding | Answer |
| --- | --- |
| #269 open: `exec </dev/null -la custom rm -rf ~` | Changes 1 and 2. Critical. |
| #272 open: `</dev/null< /dev/null rm</dev/null -rf ~` | Change 1. Critical. |
| P2 `bash</dev/null -c 'rm -rf ~'` High | Change 1. Critical. |
| P1 pipeline (`nocorrect curl … \| eval</dev/stdin cat \| sh`), D12 (`env 'GIT_SSH_COMMAND=x' true; exec -la custom git status`), budget, allow coverage | The current reading is whole and unchanged; tested. Round 2 confirmed. |
| P2 beside-git, zsh `exec -la custom eval 'git status'` | Change 2 in `behind_a_builtin_wrapper`. High. |
| P2 plan: `-0n` is not letters | "Option characters"; `xargs -0n 1` tested. |
| P2 plan: `exec -al custom rm` | It runs `custom`; the test uses `exec -al rm -rf ~`. |
| P2 plan: `<(` and `<<<` claims | Corrected; no `/dev/fd/63` inference. |
| P2 plan: `echo hi>out` claimed to ask | It stays Low; there is no ask. |
| P2 `env -iS`; P1 `ionice --class 3`; P1 `xargs -I FLAG` | Pre-existing; #277, #276, #278. |
| P2 `echo "$(rm</dev/null -rf ~)"` High | Pre-existing design: a double-quoted substitution asks. |
| P3 `command -pv` over-rated; P3 scope | Pre-existing, asks more; the two readings are round 1's own proposal. |

## Round 2 findings

| Finding | Answer |
| --- | --- |
| #269 open: `exec -la '>' /bin/rm -rf -- x` | Change 1 leaves a quoted `>` in place, so `-a` takes it. High, as `/bin/rm -rf -- x` is. |
| #272 open: `command<'/Library/Application Support/../../dev/null' -p /bin/rm …` | Change 1 takes the quoted target whole. High. |
| P1 `gh</dev/null pr merge 1` Low | The program is now read as `gh`; `gh pr merge 1` is Low itself (#280). |
| P2 beside-git: `exec -la </dev/null custom eval 'git status'` | Change 1: no redirection reaches the beside-git walk. High. |
| P2 plan: the allow example was not covered at `cdfae268` | Replaced by `exec -la git rm -rf build`, which was (observed). |
| P2 `bash<'/Library/…' -c 'rm -rf ~'` High | Change 1. Critical. |
| P2 `curl … \| sh>&2` High | Change 1: no `>&` piece is left to cut the run. Critical. |
| P2 `echo "$(rm</dev/null -rf ~)"` | As in round 1. |
| P1 `true>./review-fixture` Low | Pre-existing and deliberate in the tests; #281. |
| P2/P3 plan: the `awk -i` and `psql` explanations | Corrected above. |
| P3 `<(` marker | No inference from it remains; `rm<(true)` runs no `rm` in the target shells. |
| P3 smallest change: one quote-aware pass | Change 1 is that pass. Precise decoding is limited to getopt clusters of options already in each table. |

## Round 3 findings

| Finding | Answer |
| --- | --- |
| #269 open: `exec -la <$(printf %s /dev/null) custom /bin/rm …` | Not GO; above. |
| #272 open: `/bin/rm<<EOF …`; `true # <<EOF` then a glued `rm`; `gh</dev/null pr merge 1` | Not GO; above. #280 for `gh`. |
| Floor, pipelines, D12, FR-035, FR-037, beside-git, allow coverage, budget | Confirmed: no lowering. |
| P2 introduced: `false &&>/dev/null printf x` became `false & printf x` | Fixed after the round (`ffdf1d93`), unreviewed. |
| P2 introduced: an `env -S` string's `>out` taken out | Fixed after the round (`ffdf1d93`), unreviewed. |
| P1 `sh<./script.sh` Low; P1 `true>./file` Low | Not GO for the first (above); #281 for the second. |
| P1 `ionice --class 3`, P1 `xargs -I FLAG`, P2 `env -iS`, P2 `echo "$(…)"`, P3 `command -pv`, P3 `rm<(true)` | As in rounds 1 and 2: #276, #278, #277, existing design, over-asks, runs no `rm`. |
| P3 the `psql ()` explanation | Corrected. |
| P3 the `sudo` case cannot show its child was read | The test now asserts the program `rm`. |
| P3 scope: carry each redirection's kind and target | The way to close what is not GO; not done here. |
