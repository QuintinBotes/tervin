# fix-gh-release-522: `gh release view` and `gh release list` stop asking (#522)

**Decided by the owner on 2026-12-24**: a floor exception for exactly these two reads. Every other
`gh release` command keeps its level, and what a High level leads to is not changed.

## Why it asks today

`classify_segment` finds publishing on any `gh` line with the word `release`, at High, and so does
the frozen reading at `c1a352a`, which spec 054 (FR-022, FR-034) lets nothing rate below. Both have
to change what they read, or nothing is lowered.

## The change

One function in `classify.rs`, `release_reads`, in the way of FR-034's rewrite: on a line it
recognises it replaces the word `release` with `pr`, so every reading, the floor's included, reads
`gh pr view` or `gh pr list`. The level is therefore the one those get (Low) by construction and not
by a second rule. On every other line it is the identity. `classify_line` calls
it. `inspect` shows the words as typed and rates each row as that command is rated alone; on a line
the exception does not take, the reason it asks is given to the line and not to a row. `legacy/` is not edited.

A line is recognised only when all of it is read:

- **Its text is plain.** No backslash, backtick, control character or new line anywhere. Outside
  quotes only ASCII letters, digits and `-_./:,@%+=`, no word starting with `=`; in double quotes no
  `$` or `!`. So no variable, substitution, glob, brace, `~`, comment, subshell or background job.
- **Its joins** are `&&`, `||`, `;` and `|`, with a command on both sides.
- **No redirection** but the two words `2>&1` and `2>/dev/null`, which write no file.
- **Every command is one of the two reads or a named neighbour**: `cat`, `cd`, `cut`, `echo`,
  `grep`, `head`, `jq`, `tail`, `true`, `wc`. None can change what a later `gh` is, as `alias`,
  `export PATH=` or `source` can, and none runs what it is piped, as `sh` or `xargs` does. Each is
  still rated itself. An assignment before `gh` is no program on the list, so it asks.
- **The program is the bare word `gh`**, not a path.
- **The words are gh 2.106.0's**, from its own `--help`: `-R`/`--repo` anywhere; after the verb
  `-q`/`--jq`, `--json`, `-t`/`--template`, `--help`; for `list` also `-L`/`--limit`,
  `-O`/`--order`, `--exclude-drafts`, `--exclude-pre-releases`. A value is the next word or, for a
  long option, follows `=`; an empty one, or one that starts with `-`, is not read. `view` takes at
  most one tag, `list` none.

## Decided here

- **`--web` keeps asking.** It reads nothing for the caller: it starts the program `GH_BROWSER` or
  `BROWSER` names, in front of the person. `gh pr view --web` is Low today and is not changed, but
  a floor exception for two reads does not cover it.
- **`gh release ls` keeps asking.** gh lists it as an alias of `list`; the owner named two spellings.
- **gh's own aliases and extensions** cannot take the name: gh refuses an alias for an existing
  command, and `gh extension --help` says an extension cannot override a core command. An alias of
  the shell is expanded before the classifier reads the line where Tervin knows it.
- **Wrapped forms** (`bash -c 'gh release view'`, `env gh ...`, `xargs gh ...`) keep asking.
- **publish-guard is still shown the two reads** (`publishes_or_commits`). What it is shown is spec
  026's and was not part of the decision.
- **Allow rules** are unchanged: the covering check reads the line as typed.

## Tests, written first

- `the_two_release_reads_the_owner_allowed_are_rated_as_a_pull_request_read_is`
- `a_release_line_that_is_not_exactly_one_of_the_two_reads_still_asks`
- `no_line_is_rated_below_the_reading_at_c1a352a` holds the allowed differences: of the
  corpus and the lines added to it, those rated below the frozen reading of the line as typed are
  exactly the listed release reads.
- `a_release_read_is_shown_as_typed_and_rated_as_it_is_alone_on_any_line`

Documents: spec 054 beside FR-022 and FR-034, `docs/ARCHITECTURE.md` where it states the floor, and
the CHANGELOG.
