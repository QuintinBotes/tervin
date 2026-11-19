# Plan: two misreadings of the program word (#269, #272)

Branch `fix-classifier-269-272`, cut from `origin/v3-p4-models` at `cdfae268`. The rules engine
is a protected surface (`CLAUDE.md`), so this plan is reviewed with the change.

**Revision 2** answers review round 1 (`review-round1.md`, NO-GO). Revision 1 added the shells'
reading *inside* the classifier's expansion, segment by segment, and round 1 found four ways that
lowered a line (D12, a pipeline run, the expansion budget, allow-rule coverage) and two inputs
that stayed Low. Revision 2 reads the line twice, whole, and takes the higher level, which is the
shape round 1 proposed. "Round 1 findings" at the end says where each is answered.

## What is wrong

Both issues are the classifier taking the wrong word for the program, which hands every rule an
unknown program. Observed at `cdfae268` with `classify(line, "/Users/dev/proj")`:

| Line | Level at `cdfae268` |
| --- | --- |
| `rm -rf ~`, `rm </dev/null -rf ~` (a space before the redirection) | Critical |
| `exec -a custom rm -rf ~` | Critical |
| `exec -la custom rm -rf ~` (#269), `exec -cla …`, `exec -ca …` | **Low** |
| `exec </dev/null -la custom rm -rf ~` | **Low** |
| `timeout -vs KILL 5 rm -rf ~`, `ionice -tc 3 rm -rf ~`, `caffeinate -dt 5 rm -rf ~` | **Low** |
| `xargs -0n 1 rm -rf < list` | **Low** |
| `rm</dev/null -rf ~` (#272), and with `>`, `>>`, `&>`, `<<<`, `>&`, `<>`, `>\|` | **Low** |
| `</dev/null< /dev/null rm</dev/null -rf ~` | **Low** |
| `bash</dev/null -c 'rm -rf ~'` | **Low** |
| `git</dev/null push --force origin main` | **Low** |
| `export</dev/null GIT_SSH_COMMAND=x; git fetch` | **Low** |

**#269.** `after_options` skips each word beginning with `-` as one flag and gives a value only to
an option written as a whole word. getopt reads a cluster character by character: the first that
takes a value takes the rest of the word, or the next word when it is the cluster's last. So
`-la custom` is `-l -a custom`. It also stops at a redirection, which the shell removes before
`exec` or any program sees its words.

**#272.** `shell_words::split` does not split at `<` or `>`, so `rm</dev/null` is one word and its
basename, `null`, becomes the program. A redirection with a space before it is read correctly:
before the program `take_prefix` removes it, and after it the word stays in `args`, which most
rules read around and the git reader consumes (FR-003). Where it stands among a command's
arguments it is still handed to that command's parser: `bash </dev/null -c '…'` takes
`</dev/null` for a script file at `cdfae268` (High, where the script is Critical).

## What the shells do (observed)

A probe program printed its arguments, under `env -i` with a fixed PATH, on macOS.

- In bash 3.2.57, zsh 5.9 and `/bin/sh`: a `<`, `>`, `>>`, `<<<`, `>&`, `<>`, `>|` or `&>` written
  against the program word is a redirection and the text before it is the program, as with a
  space. `probe2>err` runs `probe2` (digits are a descriptor only as a whole word). A quoted or
  escaped operator (`'probe<in'`, `probe">"x`, `pro\>be`) is part of the program's name.
  dash rejects `<<<`, and dash and ksh read `&` in `&>` as a separator.
- `probe<(true)`: bash and zsh join the substitution's path to the word (`probe/dev/fd/63`);
  `/bin/sh` passes `probe<(true)` literally; ksh splits it; dash rejects it. None of the three
  target shells runs `probe`.
- `exec -la custom probe x`, `-cla`, `-ca`, `-l -a custom`, `-acustom`: bash, zsh and `/bin/sh` run
  `probe x`; `exec -al custom probe x` runs `custom probe x` (`-a` takes `l`). ksh rejects `-l`;
  dash's `exec` takes no options. zsh runs a builtin behind `exec` (round 1).
- macOS `/usr/bin/timeout -vs KILL 5 probe x`, `xargs -0n 1 probe x`, `caffeinate -dt 5 probe x`
  and `env -iu HOME probe x` all run `probe x`: their parsers read clusters as getopt does.
  `sudo`, `ionice` and `stdbuf` were not run (sudo needs credentials; the other two are not on
  macOS); for them the cluster reading is the documented getopt behaviour, not an observation.

## The change

**Two readings of every line, and the higher level.** `assess` already returns the higher of
the current reading and the frozen one at `c1a352a`. It now also reads the line a second time,
as the shells hand each program its words, and takes the higher of that and the current reading
before the floor is applied. The current reading is not changed in any way, so it is still
`cdfae268`'s, whole: its expansion budget, its pipeline runs and its line-wide reasons are its
own, and the second reading can only add a level above it.

The shells' reading (`classify.rs`, `read_as_the_shells_do`) differs from the current one in
three places, all switched by one flag (`LineText::shell_argv`, carried into the expansion as
`LineVerdict::shell_argv`):

1. **The text is split at a glued redirection** (`split_at_glued_redirections`): a space is
   inserted before each `<`, `>` or `&>` written against the word before it, so the existing
   splitter reads `rm</dev/null -rf ~` as `rm </dev/null -rf ~`. A one-pass scan that tracks
   single quotes, double quotes and backslashes and inserts nothing inside them (`rm'<x'` stays
   a program named `rm<x`), nothing after a word of digits alone (`2>&1`), and nothing before
   `(` (a process substitution, which the target shells join to the word). The same split is
   applied to text read as a script inside the line (`bash -c`, `eval`, `trap`, `env -S`, a git
   configuration value) through `expand_text`.
2. **No command is handed a redirection as an argument.** In `expand_one`, a redirection word
   and its target are taken out of a command's arguments before anything reads them, so a
   wrapper's options, a shell's `-c` and a subcommand are read past it (`exec </dev/null -la …`,
   `bash </dev/null -c …`, `npm --x > out publish`). The segment's `raw` text is unchanged. A word
   holding a blank is never taken for a redirection, since only quotes put a blank in a word
   (`bash -c '2>&1 make'` keeps its script); the git reader's FR-003 rule makes the same
   exception.
3. **A wrapper's options are read as getopt reads them.** `after_options` gains the flag: with it,
   a redirection among the options is skipped, and a cluster whose first value-taking character
   is its last takes the next word (`cluster_takes_next`). This reaches every wrapper arm in
   `expand_one` and the three builtin wrappers FR-009's beside-git check reads through
   (`git::behind_a_builtin_wrapper`), so `exec -la custom eval 'git status'` asks as
   `exec -a custom eval 'git status'` does.

D4's answer was looked up for the line as typed, so the second reading is given it only where the
split changed no character; otherwise it is read with no answer, which asks for a checkout. No
second lookup is made, so FR-029 and T022's count of disk calls stand.

**Allow rules** (`policy.rs`, `covers_everything_that_runs`): a rule now has to cover the
shells' reading too (fully read, every command matching). This only narrows: at `cdfae268` an
allow rule for `git` covered `exec -la git rm -rf ~`, whose program is `rm`; it no longer does.

## Inputs that now read differently

Measured on the branch, not predicted:

- Every line in the first table: Critical, except `xargs -0n 1 rm -rf < list` (High, as
  `xargs rm -rf < list` is) and `export</dev/null GIT_SSH_COMMAND=x; git fetch` (High, as the
  spaced form is).
- `exec -la custom eval 'git status'`: High (was Low). `exec -la git rm -rf ~`,
  `env -iu HOME rm -rf ~`, `bash </dev/null -c 'rm -rf ~'`, `curl</dev/null -sL URL | sh`: Critical
  (were High).
- `ls>out`, `echo hi>out`, `cat<in`, `make 2>&1|tee log`: Low, as before.
- `rm'<x' -rf ~`, `rm"<"x -rf ~`, `rm\<x -rf ~`: unchanged; the program is `rm<x`.
- Three lines of the frozen corpus rise, none of them git lines: `echo $(command npm --$x > out
  publish -e)` (Low to High: the shells run `npm publish`), `bash -c 'x=--force; time awk > out
  -i'` (Low to High: `awk -i` reads a program from a file), and `echo $(x=--force; time psql > out
  ()` (Low to High: `psql ()` is read as a function definition, which a shell rejects).

## Nothing is rated lower: the claim and how it is checked

**By construction.** The current reading's code path is unchanged: every new branch is behind
`shell_argv`, which it never sets (`after_options(…, false)`, `LineVerdict::PLAIN`, and every
`LineText` it builds). `assess` returns the second reading's assessment only when its level is
strictly higher, then applies the `c1a352a` floor as before. Allow-rule coverage gains one more
condition and loses none. Each reading has its own expansion budget, so the second cannot spend
the first's.

**Measured.**

1. Every line of the frozen corpus (`tests/fixtures/054/corpus.txt`) and `added_cases()` (22,248
   lines), plus 77 probe lines (round 1's included), classified at `cdfae268` and on the branch
   with a temporary recorder, not committed; the outputs compared line by line. **0 lowered,
   36 raised**: the three corpus lines above and 33 probe lines.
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
`a_quoted_or_escaped_operator_stays_part_of_the_program_s_name`,
`a_redirection_among_a_command_s_arguments_does_not_reach_its_options`,
`a_combined_exec_option_holding_a_takes_its_value_and_the_program_after_it_is_read` (with the
allow-rule case), `a_cluster_ending_in_a_value_option_is_read_as_getopt_reads_it_for_every_wrapper`,
`the_reading_before_stands_beside_the_shells_reading`. The issues' lines were watched failing
before the change; round 1's lines are at the levels in the first table at `cdfae268`.

## Not claimed

- That a quoted operator with no blank beside it among the arguments is read as quoted: the
  second reading takes `'>'` or `'<x>'` for a redirection, as the git reader does. It can only
  lower the second reading, which then does not decide the level.
- Deny and always-ask rules naming a program still match the current reading only (#279): a rule
  denying `rm` does not deny `rm</dev/null -rf ~`, which asks at Critical instead.
- `inspect`'s `cross_command_reasons` lists the current reading's pipeline reasons; where the
  second reading decides a line through a pipeline, the reason is in the line's reasons and not
  attributed to the join.
- ksh and dash.
- Pre-existing and filed: a wrapper's long option with a separate value (`ionice --class 3 …`,
  #276); `-S` inside an `env` cluster (#277); `xargs -I` substitution (#278, named in #272).
- The blast radius (`blast.rs`) still reads the line as split; it rates nothing.

## Round 1 findings

| Finding | Answer |
| --- | --- |
| #269 open: `exec </dev/null -la custom rm -rf ~` | Change 2 and 3. Critical. |
| #272 open: `</dev/null< /dev/null rm</dev/null -rf ~` | Change 1. Critical. |
| P2 `bash</dev/null -c 'rm -rf ~'` High | Change 1 and 2. Critical. |
| P1 pipeline (`nocorrect curl … \| eval</dev/stdin cat \| sh`), D12 (`env 'GIT_SSH_COMMAND=x' true; exec -la custom git status`), budget, allow coverage | The current reading is whole and unchanged; tested. |
| P2 beside-git, zsh `exec -la custom eval 'git status'` | Change 3 in `behind_a_builtin_wrapper`. High. |
| P2 plan: `-0n` is not letters | "Option characters"; `xargs -0n 1` tested. |
| P2 plan: `exec -al custom rm` | It runs `custom`; the test uses `exec -al rm -rf ~`. |
| P2 plan: `<(` and `<<<` claims | Corrected above; no `/dev/fd/63` inference. |
| P2 plan: `echo hi>out` claimed to ask | It stays Low; the ask is gone. |
| P2 `env -iS` | Pre-existing; #277. |
| P1 `ionice --class 3 rm -rf ~` | Pre-existing; #276. |
| P1 `xargs -I FLAG` | Pre-existing; #278. |
| P2 `echo "$(rm</dev/null -rf ~)"` High | Pre-existing design: a substitution inside double quotes is not split and asks, as `echo "$(rm -rf x)"` does. |
| P3 `command -pv` over-rated | Pre-existing; asks more, not less. |
| P3 scope | The two readings are the shape round 1 proposed; `exec` alone would leave the other wrappers' identical gap. |
