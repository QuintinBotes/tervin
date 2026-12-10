# Plan: commands the classifier misses

Branch `fix-classifier-4`, cut from `origin/v3-p4-models` at `1aac12b0`. Three surfaces, reviewed and
shipped separately, at most three Codex rounds each.

## The rule all three keep

No line is rated lower than on v3. `assess` takes the highest of complete, separate readings of a line:
the one as written, the shells' (#269, #272), and now bash's, each with its own expansion budget, then
the floor at `c1a352a`. The first two are as on v3 but for #280's findings, which can only raise. An
allow rule must cover bash's reading too, which can only narrow it. The frozen corpus of 22,202 lines
is held to its levels by the test #274 added; `tests/fixtures/282/everyday.tsv` holds ordinary lines to
theirs, because a line that starts asking without cause is a defect too.

## A. Bash's reading (#282, #272, #269, #276, #277, #278, #462)

What is read differently is read there alone (`bash: true`):

- **#282, #272.** `words_of` also takes out comments, here-documents with their bodies, and a
  redirection whose target holds a substitution. What zsh runs after a `#`, and what an unquoted body
  runs, the other readings see. A shell left with no script on a line that held a `<` is unread.
- **#276, #269.** One rule for every wrapper. The word after an option the wrapper does not list is
  read as the option's value and as the program. Both are rated, so no list of options has to be whole
  for the rating to be safe; a list only keeps ordinary lines from being read twice.
- **#277.** `env`'s split string is read from a cluster (`-iS`).
- **#278.** A word `xargs` replaces asks where a rule reads it: the program, the subcommand of a program
  rated by one, an option of `rm`. `xargs -I {} cp {} dest/` stays Low, and so does plain `xargs rm`,
  which is the owner's to decide.
- **#462.** `NAME+=x cmd`, `eval --`, `xargs env`, `xargs env sh`, `find -exec … + … \;`, `repeat`.

## B. `gh` (#280)

`gh pr merge`, `gh pr close`, `gh release delete`, `gh repo delete` (Critical) and a `gh api` request
that is more than a read ask. A command word the shell expands is unread. A GraphQL query does not ask;
a mutation, or a query from a file, does.

## C. What a rule matches (#279, #504, #366)

- **#279.** A Deny or Always-ask rule naming a program matches any reading that runs it.
- **#504.** A Prefix allow rule matches byte for byte, as #461 made an Exact one. A path with a doubled
  slash is shortened to the file it names, not to one at the root.
- **#366.** A line that ends where a command is still to come counts as unparsed: Moderate, as an open
  quote is, covered by no allow rule but an exact one, and not a whole line to ACP.

## Not built

**#281** (`cmd > file`) needs the owner: see the report. The classifier reads no disk, so it cannot say
whether a file exists or Git tracks it; it can say where the file is.
