# Plan: two misreadings of the program word (#269, #272)

Branch `fix-classifier-269-272`, cut from `origin/v3-p4-models` at `cdfae268`. The rules engine
is a protected surface (`CLAUDE.md`), so this plan is reviewed before the code is written.

## What is wrong

Both issues are the classifier taking the wrong word for the program, which hands every rule an
unknown program and rates a destructive line Low. Observed at `cdfae268` with
`classify(line, "/Users/dev/proj")`:

| Line | Level at `cdfae268` |
| --- | --- |
| `rm -rf ~` | Critical |
| `rm </dev/null -rf ~` (a space before the redirection) | Critical |
| `exec -a custom rm -rf ~` | Critical |
| `exec -la custom rm -rf ~` (#269) | **Low** |
| `exec -cla custom rm -rf ~`, `exec -ca custom rm -rf ~` | **Low** |
| `exec -la custom git push --force origin main` | **Low** |
| `timeout -vs KILL 5 rm -rf ~` | **Low** |
| `xargs -0n 1 rm -rf < list`, `xargs -0n 1 sh -c 'rm -rf x' < list` | **Low** |
| `ionice -tc 3 rm -rf ~`, `caffeinate -dt 5 rm -rf ~` | **Low** |
| `rm</dev/null -rf ~` (#272) | **Low** |
| `rm>out -rf ~`, `rm>>out -rf ~`, `rm&>out -rf ~`, `rm<<<x -rf ~`, `rm>&2 -rf ~`, `rm>|out -rf ~`, `rm<>rw -rf ~` | **Low** |
| `rm< /dev/null -rf ~` | **Low** |
| `env rm</dev/null -rf ~`, `bash -c 'rm</dev/null -rf ~'` | **Low** |
| `gh</dev/null pr merge 1`, `git</dev/null push --force origin main` | **Low** |
| `export</dev/null GIT_SSH_COMMAND=x; git fetch` | **Low** |

**#269.** `after_options` skips any word beginning with `-` as one flag and takes a value only
for an option written as a whole word. getopt, which every wrapper here parses its options with,
reads a cluster letter by letter: the first letter that takes a value takes the rest of the word,
or the next word when it is the cluster's last letter. So `-la custom` is `-l -a custom`, and the
program is the word after `custom`. Every arm of `expand_one` that passes value options to
`after_options` has the same gap (`exec`, `env`, `time`, `timeout`, `nice`, `ionice`, `stdbuf`,
`caffeinate`, `sudo`/`doas`, `xargs`); the arms that pass none (`nohup`, `builtin`, `command`,
`chronic`, `noglob`, `nocorrect`, `-`, `trap`) cannot have it.

**#272.** `shell_words::split` does not split at `<` or `>`, so `rm</dev/null` is one word and its
basename, `null`, becomes the program. A redirection with a space before it is already read
correctly: before the program `take_prefix` removes it, and after the program it stays in `args`
as a word, which the rules read around (`rm 2>&1 -rf build` is as risky as `rm -rf build`) and
the git reader consumes (`git.rs`, FR-003). The splitter also writes the file name
`/dev/fd/63` where a process substitution stood, so `rm<(true)` reaches the reader as
`rm/dev/fd/63`.

## What the shells do (observed, not assumed)

A probe program printed its arguments, under `env -i` with a fixed PATH, in bash 3.2.57
(`/bin/bash`), zsh 5.9 (`/bin/zsh -f`), `/bin/sh`, `/bin/dash` and `/bin/ksh` on macOS:

- A `<`, `>`, `>>`, `<<<`, `>&`, `<>` or `>|` written against the program word: every shell runs
  the text before the operator as the program and reads the operator as a redirection, as it
  would with a space. `probe2>err` runs `probe2` (digits are a descriptor only as a whole word).
- `&>` against the program word: bash, zsh and `/bin/sh` read a redirection; dash and ksh read `&`
  as a separator, run the probe in the background and run the next word as a program.
- A quoted operator (`'probe<in'`, `probe">"x`, `pro\>be`) is part of the program's name.
  `shell_words` removes the quotes, so the reader cannot tell these from the unquoted form.
- `probe<(true)` and `probe>(cat)`: bash and zsh run `probe/dev/fd/63`, a relative path, not
  `probe`; ksh runs `probe /dev/fd/3`; dash refuses the line.
- `exec -la custom probe x`, `exec -cla …`, `exec -ca …`, `exec -l -a custom …`, `exec -acustom …`:
  bash, zsh and `/bin/sh` run `probe x`. `exec -al custom probe x` runs `custom probe x` (`-a`
  takes `l`). ksh rejects `-l`; dash's `exec` takes no options and runs nothing here.

## The change

Both fixes follow one rule: **the reading Tervin gave before is kept exactly as it was, and the
shells' reading is added beside it**, as a wrapper and the command behind it are both read today.
Nothing is replaced, so nothing the old reading found can be lost.

### #272: a redirection against the program word (`classify.rs`)

1. `Segment` gains `pub(crate) word: String`, the program word as written, path included
   (`rm</dev/null`), set where `program` is set: `parse_segment`, `child_of`, and the lifted
   `cat` of FR-033 (`"cat"`). Nothing else reads it.
2. In `expand_one`, before the segment is pushed, a word with a redirection written against it
   is read again as the shells split it: `rm</dev/null -rf ~` is followed as a command of its own
   with the words `rm`, `</dev/null`, `-rf`, `~`, the words the spaced line `rm </dev/null -rf ~`
   gives. The split is at the first of these after the word's first character: `<`, `>`, `&`
   directly before `>`, or the splitter's own `/dev/fd/63`. The segment as it was is then pushed
   and read as before.
3. The line also asks (`execution.unread`, High), whatever the added reading finds, because the
   quotes are gone by this point: `rm'<x'` is a program of that name to every shell and reads
   here exactly as `rm<x`. That is the git reader's own rule for a `<` or `>` inside an argument
   (`git.rs`, `REDIRECT_REASON` and its `shortcut:` note), now applied to the program word of
   every command, git's included. A word holding a blank is not exempted here: only quotes put a
   blank in a word, and asking about a program named with one costs nothing real.
   The two readings together already rate a line at least as high as whichever one the shell
   takes, so the ask is not there for the level of the command itself. It is there for what is
   judged from the line's segments as split, before anything is expanded: FR-009's question
   whether everything beside git may stand there reads `export</dev/null GIT_SSH_COMMAND=x` as a
   program called `null`, so `export</dev/null GIT_SSH_COMMAND=x; git fetch` is Low at
   `cdfae268` while the spaced form asks. Asking on the whole line closes that without a second
   reading inside `git.rs`.

### #269: a cluster ending in a letter that takes a value (`classify.rs`)

4. A function beside `after_options` returns the arguments after a wrapper's options as getopt
   reads a cluster, and only where that differs from `after_options`: a cluster (`-` and two or
   more letters, not `--`) whose first value-taking letter is its last takes the next word as
   that letter's value. Only the single-letter entries of `with_value` are letters
   (`-a`, `-u`, `-s`, …); long entries are matched as whole words, as now.
5. Each arm that passes value options follows that reading first, when there is one, then the
   reading `after_options` gives, unchanged. `xargs` applies its "runs a script built from input"
   check to both. `env` keeps asking for any option, as it does now (`ENV_OPTION_REASON`).
6. No new ask for #269: the cluster grammar was observed in every shell above, and in each one
   either the getopt reading runs or nothing does. A value-taking letter that getopt treats as
   optional (sudo's `-h`) makes the added reading wrong, which is safe only because it is added:
   the old reading is still followed.

`git.rs` is not changed. Its `behind_a_builtin_wrapper` reads `exec` the same way, for FR-009's
question whether what stands beside git can change the shell git runs in; `exec` runs no builtin,
so neither reading of `exec -la name X` changes that shell, and the line's own level comes from
`expand_one`, which this change does read.

## Inputs that now read differently

Levels here are what the design predicts; "Measured" below replaces them with what was observed.

- Every command whose program word has `<`, `>`, `&>` or `/dev/fd/63` after its first character,
  at any depth (behind `env`, `sudo`, `bash -c`, in a substitution): asks, and also reads the head
  as the program. `rm</dev/null -rf ~` and every operator form above: Critical (was Low).
  `gh</dev/null pr merge 1`: High (was Low). `ls>out`, `cat<in`, `echo hi>out`: High (were Low),
  which is this change's cost: a redirection with no space before it now asks on every line.
- Every wrapper invocation with a cluster ending in a value-taking letter: the program after the
  value is read too. `exec -la custom rm -rf ~`, `timeout -vs KILL 5 rm -rf ~`,
  `ionice -tc 3 rm -rf ~`, `caffeinate -dt 5 rm -rf ~`: Critical (were Low).
  `xargs -0n 1 sh -c '…' < list`: asks (was Low). `exec -la custom ls`: Low, as before.

## Nothing is rated lower: the claim and how it is checked

**By construction.** The old reading's segments are produced by the same code from the same
words, in the same order relative to each other and to every later segment of the line; the
change only inserts segments before them and adds `execution.unread` findings.

- Per-command findings are `classify_segment(seg, cwd)`, a function of the segment alone, so each
  one found before is found again.
- Pipeline findings (`classify_pipeline`) are judged per run of `|`-joined segments. An inserted
  segment carries its parent's `piped_from_previous`, as every wrapper's child does. Where that is
  true it joins the run the old segment is in, which can only add a download or a shell to it;
  where it is false it starts a run of its own *before* the old segment, which then starts its
  run exactly as before, with the same neighbours after it.
- Line-level reasons: D12 (a git variable on a line that runs no git) can stop applying when the
  added reading finds a git; for #272 the new ask is High regardless, and for #269 the git
  reader judges that variable on the git segment it now sees (checked below with
  `GIT_SSH_COMMAND=x exec -la custom git fetch`). FR-037's ctl exception holds only for a line of
  exactly one command, so an added segment can only take it away.
- Allow rules cover no more: `covers_everything_that_runs` needs a fully read line (the #272 ask
  makes it unread) and every segment, added ones included, to match the rule.
- What is not by construction: the expansion budget (`MAX_EXPANSION_STEPS`, 256) is spent on the
  added readings too, so a line long enough to exhaust it could stop following an old child
  sooner. That line asks for the exhaustion (High), and the floor at `c1a352a`, which spends no
  budget on these readings, still holds anything that reading rated.

**Measured.**

1. Every line of the frozen corpus (`tests/fixtures/054/corpus.txt`, 22,214 lines) and
   `added_cases()`, plus the probe lines in the table above, classified at `cdfae268` and after
   the change with a temporary recorder that is not committed; the two outputs are compared line
   by line. Any line lower after the change blocks it. The result is recorded in this plan.
2. `no_line_is_rated_below_the_reading_at_c1a352a` (the floor, and allow-rule coverage against
   that reading) passes.
3. `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`: if any git
   corpus line moves, `tests/fixtures/054/changed.tsv` gains it, with its direction; a lowered
   line blocks the change.
4. The whole crate's tests pass (`nice -n 10 cargo test -p rules-engine`), with clippy and fmt.

## Tests (written first, watched failing)

In `classify.rs`'s tests, beside `a_redirection_before_the_program_does_not_hide_it`:

- `a_combined_exec_option_holding_a_takes_its_value_and_the_program_after_it_is_read`:
  `exec -la custom rm -rf ~`, `-cla`, `-ca` are as risky as `rm -rf ~`; `exec -al custom rm -rf ~`
  and `exec -acustom rm -rf ~` still are; `exec -la rm -rf ~` (the old reading's line) is still
  Critical; `exec -la custom ls` stays Low.
- `a_cluster_ending_in_a_value_option_is_read_as_getopt_reads_it_for_every_wrapper`: the
  `timeout`, `sudo`, `xargs`, `ionice`, `caffeinate`, `nice` forms.
- `a_redirection_against_the_program_word_does_not_rename_the_program`: #272's lines and every
  operator form are as risky as `rm -rf ~`, at depth too; `gh</dev/null pr merge 1` asks.
- `a_quoted_operator_in_the_program_word_asks_because_the_quotes_are_not_seen`: `rm'<x' -rf ~`.

## Not claimed

- That the added reading is the program a quoted word runs: it is not, and the line asks.
- That a download whose program word is glued or clustered, at the start of a pipeline into a
  shell, is Critical: the added reading starts its own run, so `curl</dev/null -sL URL | sh` asks
  at High (it was High at `cdfae268`, through `execution.piped_script`).
- ksh and dash: `&>` and `<(` against the program word are read for bash, zsh and `/bin/sh`.
- That the wrappers' option tables are complete (sudo's `-R`, `-T`, `-c`, long options): each
  table is as it was; this change reads clusters of the letters already listed.
- `xargs -I VERB gh pr VERB` (#272's last paragraph), a wrapper substituting into the words it
  hands on, is a different misreading and is not addressed.
