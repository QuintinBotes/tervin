# Research: git as an allowlist, read against git 2.54.0 and the tree on 2026-11-16

Branch `spec-054-git-allowlist` from `origin/v3-p4-models` at `9645c00`. Line numbers in Tervin's
files are as read on 2026-11-16 and will move; a builder re-reads by symbol. Line numbers in git's
files are at the tag `v2.54.0` and do not move. Round 1 found several of revision 1's anchors off
from the tag; every anchor added or changed after round 1 (R9, R13, R14, R16, R17 and the R4 note)
was re-read at the tag on 2026-11-16, and the symbol beside an anchor is the authority where the
two disagree.

**Re-read a second time after round 2 (P3 12).** Round 2 reported these anchors as substantially
wrong and proposed others: `setup.c:894` for the gitfile reader, `:304` for the common-directory
reader, `refs/files-backend.c:483` for symbolic-link handling, `builtin/rev-parse.c:687-690` for the
first-word modes, `Documentation/git-checkout.adoc:273` for `--overwrite-ignore`, `remote.c:1045`
and `:1576` for the null source and the deletion, `Documentation/git-push.adoc:94` for negative
refspecs. Each file was fetched again on 2026-11-16 from
`https://raw.githubusercontent.com/git/git/v2.54.0/<path>` into the scratchpad and read there. In
that copy the anchors recorded below hold the symbols named beside them (`read_gitfile_gently` at
`setup.c:956`, its stripping loop at `:1003`; `get_common_dir_noenv` at `:324`;
`read_ref_internal` at `refs/files-backend.c:461`, its `S_ISLNK` branch at `:516`; `--parseopt`
and `--sq-quote` at `builtin/rev-parse.c:724-727`; `--overwrite-ignore` at
`git-checkout.adoc:297-301`; `try_explicit_object_name` at `remote.c:1101`, `ref->deletion` at
`:1667`; "A refspec starting with `^` is a negative refspec" at `git-push.adoc:101`), and the lines
round 2 proposed hold other text (`setup.c:894` is inside the repository-extension check,
`rev-parse.c:687` inside path printing, `git-push.adoc:94` the description of `*` patterns,
`remote.c:1045` inside a refname match loop). So the disagreement is recorded rather than resolved
by moving the anchors: every citation below leads with its symbol, which is what a reader at any
copy of the tag can find. Two things round 2 found are corrected: R4's description of `shortlog`,
and R17's anchor for the `exec` branch of `pick_commits`.

**After round 3 (P3 7).** Round 3 read the tag from the same host and found round 2's proposed lines
holding the symbols, as round 2 said, so two readings of one URL disagree and line numbers cannot
settle it. Revision 4 stops arguing numbers: T003 records the tag's commit and the blob hash of
every git source file a citation names (`git rev-parse v2.54.0^{commit}`, `git rev-parse
v2.54.0:<path>`), so a reader holding another copy can check whether it is the same text, and every
citation keeps leading with its symbol. Round 3 also found two statements in R17 wrong rather than
misplaced, `merge --continue` reloading nothing and `status.short` reaching commit; both are
corrected where they stand. R19 holds what revision 4 observed and read.

**After round 4.** Round 4 read the tag from the same host and found one statement wrong rather than
misplaced: R19 said `set_ref_status_for_push` asks for force "when either value is not a commit".
It asks when either value does not peel to a commit, which lets an annotated tag outside
`refs/heads/` and `refs/tags/` be replaced by its commit without a force. The statement is
corrected where it stands. R20 holds what revision 5 observed and read, from a fresh fetch of the
same files on 2026-11-16.

**After revision 5.** The coordinating session decided D35 and D36 (spec.md). R21 holds what revision
6 observed for them; nothing in it was read from git's source that R20 had not already read.

**After revision 6.** The coordinating session decided D37 (spec.md FR-036), which bounds D34's reason
by where a line runs. R22 holds what revision 7 read in Tervin's own code for it: where each runtime
runs a command, and which routes put a line into a pane's shell. Nothing in R22 was run.

**After round 5.** Round 5 found two states in which `git push origin HEAD` reaches a ref other than
the branch `HEAD` names, which defeats R21's conclusion about `HEAD`; the conclusion is corrected
where it stands, and R23 holds what revision 8 reproduced and observed for D38 and D39.

**After round 6.** Round 6 found two ncat lines that revision 8's reading of each program's options
left Low, read from ncat's source rather than run; the coordinating session decided D40, which reads
the line's text instead (spec.md FR-037). R24 holds what revision 9 observed for it: today's
classifier on round 6's lines and on the rows T032 adds, and what the shells do with a command name
that is split by quotes or written in another case.

## R1 What the tree does with git today

| Thing | Where | What it does |
|---|---|---|
| Git's subcommand | `Segment::git_subcommand`, `classify.rs` | First word that is not one of six options taking a value (`GIT_OPTIONS_WITH_VALUE`) and does not begin with `-`. A redirection word is taken for the subcommand (round 6 finding 3). |
| Unread checks for git | the `"git"` arm of `expand_one` | An expansion in the subcommand; an expansion in a flag-like word of one of 14 subcommands (`GIT_FLAGS_READ`); configuration keys that run a program (`git_key_runs_a_program`); any configuration given to one of the 14; `GIT_CONFIG*` set on the line; 14 program variables (`GIT_PROGRAM_VARIABLES`). Each is `execution.unread`, High, in `Expanded::opaque`. |
| Destructive findings | the git block of `classify_segment` | `push` force, lease and delete; `reset --hard`; `clean`; discards in `checkout`, `switch`, `restore`, `rm`, `worktree`; `branch -D`; branch overwrite; `update-ref`; `stash drop`/`clear`; `reflog expire`/`delete`; `gc --prune=`/`prune`; `rebase`; `filter-branch`. |
| Option matching | `long_option`, `short_option`, `long_in` | `long_option` accepts any prefix of more than two characters, unique or not; `short_option` reads clusters and stops at given value letters. No table says which options take values, which is round 6 finding 5. |
| Names written on the line | `names_written`, `computed_here`, `Expanded::named` | Collected from segments after `parse_segment` has dropped assignment-only segments the line does not expand (round 6 finding 2); `${name[0]:=…}` and `${name::=…}` are not recognised (finding 1). |
| The floor | `assess`; `legacy/classify_c1a352a.rs` | Max of the current reading and the reading at `c1a352a`. The old reading's git rules are `push` force and lease, `reset --hard`, `clean` with `f`/`x`/`d`, `rebase` without a continuation, `filter-branch`, and `-c` keys containing `command` or ending `editor`, `pager`, `askpass`, or starting `alias.`. |
| Coverage | `covers_everything_that_runs`, `policy.rs` | An allow rule must match, every segment must be covered, `expand_line(action).fully_read()` must hold, and the same must hold under the `c1a352a` reading (`commands_at_c1a352a`, `programs_at_c1a352a`). Requires approval and deny rules are not held to it. |
| Default ask rules | `default_rules`, `policy.rs` | Three regexes over raw text for force push, hard reset and clean, unchanged since revision 4 of the policy plan (`2026-11-14-037-policy-follows-the-classifier.md`, round 4 GO). |
| Guided | `explain.rs` | Reason of the most dangerous command, or a `KNOWN` clause for `git status`, `diff`, `log`, `add` when the line has no reason, one command, no flags and no assignment prefix. `a_command_the_classifier_cannot_describe_gets_no_sentence` lists `git push origin :main` and `git branch -d old-work`. |
| Callers outside the crate | `crates/tervin-app/src/commands.rs` | Calls `rules_engine::classify` and `inspect`; tests there assert `git push --force origin main` is enforceable. `Segment` is re-exported from `lib.rs` and constructed only inside `classify.rs`. |

Tests in `classify.rs` that assert a git line's level and that 054 changes, by name, are listed in
[plan.md](plan.md) "Tests whose claims change".

## R2 The pinned version and how it was read

- **Version.** This machine runs `git version 2.54.0 (Apple Git-157)` at `/usr/bin/git`, the only git
  on its `PATH`. Round 6 cited the same tag. The tables are pinned to **2.54.0**.
- **Source.** Fetched on 2026-11-16 from `https://raw.githubusercontent.com/git/git/v2.54.0/<path>`
  into a scratch directory and read there: `git.c`, `parse-options.c`, `revision.c`, `diff.c`,
  `refspec.c`, `refs.c`, `pager.c`, `Makefile`, `builtin/{checkout,push,fetch,grep,log,branch,stash,rm,clean,reset}.c`,
  `Documentation/{git,git-push,git-checkout,git-check-ref-format,git-config,gitcli,diff-options}.adoc`,
  `Documentation/config/core.adoc`. Cited below as `<path>:<line>`; the web form is
  `https://github.com/git/git/blob/v2.54.0/<path>#L<line>`.
- **The binary's own tables.** In a scratch repository (`git init`, one empty commit):
  `git --list-cmds=builtins` lists **147** builtins and `--list-cmds=main` **174** commands with the
  externals; `git <subcommand> --git-completion-helper-all` prints every long option in a
  subcommand's `parse_options` table, hidden ones included, for 70 subcommands (R8); `git <subcommand> -h`
  prints the usage with the short letters and which options take a value. The completion helper is
  the table bash completion reads, generated from the same `struct option` arrays the parser uses,
  which is why it is the source for FR-026 rather than the manual pages.

## R3 Git's own options

`git.c:157` `handle_options` reads every word before the subcommand with `strcmp` and `skip_prefix`:
no abbreviation. `--help`, `-h`, `--version`, `-v` end the options (`:171-173`). `--exec-path`
prints the path and exits, `--exec-path=<path>` sets where git runs its subcommands from
(`:178-185`). Then `--html-path`, `--man-path`, `--info-path` (print and exit, `:186-197`), `-p`,
`--paginate`, `-P`, `--no-pager` (`:198-201`), `--no-lazy-fetch` (`:204`), `--no-replace-objects`
(`:209`), `--git-dir` and `--git-dir=` (`:214-224`), `--namespace` and `=` (`:228-238`),
`--work-tree` and `=` (`:242-252`), `--bare` (`:256`), `-c` (`:264`), `--config-env` and `=`
(`:272-280`), `--literal-pathspecs`, `--glob-pathspecs`, `--noglob-pathspecs`, `--icase-pathspecs`
(`:282-298`), `--no-optional-locks` (`:302`), `-C` (`:312`), `--list-cmds=` (`:325`),
`--attr-source` and `=` (`:338-348`), `--no-advice` (`:353`); anything else is "unknown option"
(`:358`). `-c` takes the next word; the attached `-c<key>=<value>` is the form round 2 found git
reads too (`-calias.wipe=…`), recorded in `git_configuration_is_asked_about_wherever_it_stands_on_the_line`.

## R4 Three option parsers, and which of them abbreviate

1. **Git's own options**: exact, R3.
2. **`parse_options` builtins** (`push`, `fetch`, `commit`, `branch`, `checkout`, `restore`, `clone`,
   `reset`, `rm`, `clean` and most others). `parse-options.c:519-594` `parse_long_opt` returns an
   exact match at once (`:555-561`), otherwise records each option the word is a prefix of
   (`:563-566`), including a negated form when the word is a prefix of `no-` (`:568-571`), treats two
   recorded options as ambiguous unless they are in one alias group (`:497-517`, `is_alias`
   `:471-490`), errors on ambiguity (`:578-587`) and otherwise takes the one abbreviation
   (`:588-592`). `--no-no-` has its own handling (`:526-550`). `GIT_TEST_DISALLOW_ABBREVIATED_OPTIONS`
   turns abbreviation off (`:574-576`, `:1190`), a test switch. `Documentation/gitcli.adoc:107-113`
   and `:188-196` document abbreviation and warn that a later option can make a prefix ambiguous.
3. **Revision and diff options** (`log`, `show`, `diff`, `rev-list`, `diff-tree`, and `stash list`/`show`
   through them). `revision.c:2316` `handle_revision_opt` compares words by hand, and hands what it
   does not know to `diff_opt_parse` (`revision.c:2701`), which runs `parse_options` with
   `PARSE_OPT_KEEP_UNKNOWN_OPT` (`diff.c:6295-6306`). `register_abbrev` returns at once under that
   flag (`parse-options.c:502-503`), so **no revision or diff option can be abbreviated**. Their
   table is `diff.c`'s `parseopts` (captured through `git diff --git-completion-helper-all`, 99
   options) plus the hand-parsed words in `revision.c:2316-2757` and `handle_revision_pseudo_opt`
   (`:2758`), which no helper prints. **That second list was not extracted here**; T003 does it.

Two frontends fit none of the three exactly (round 1 P3). **`rev-parse`** compares its words by hand
in `builtin/rev-parse.c` and has no `parse_options` table for the completion helper to print, so
T003 writes its table from the source as it does `revision.c`'s; its `--parseopt` and `--sq-quote`
modes are taken only as the first word (`builtin/rev-parse.c:724-727`) and read every later word as
data, which the reader does not model and so does not read as safe. **`shortlog`** runs
`parse_options_step` itself (`builtin/shortlog.c:431`) and hands each option it does not know to
`parse_revision_opt` (`:444`), interleaving its own options with the revision options; only then
does it give the remaining words to `setup_revisions` (`:455`), which reads revisions and paths.
Revision 2 said it handed unknown options to `setup_revisions`, which round 2 corrected (P3 12).
One exact table holding both kinds of option places them as git does.

Observed with 2.54.0 in the scratch repository (each line run once; "accepted" means git went on
past option parsing):

| Command | Result |
|---|---|
| `git status --shor` | accepted as `--short` |
| `git status --sh` | `error: ambiguous option: sh (could be --short or --show-stash)` |
| `git push --forc` | `error: ambiguous option: forc (could be --force-with-lease or --force-if-includes)` |
| `git push --mirr` | accepted (stopped at "No configured push destination") |
| `git reset --har` | accepted: `HEAD is now at …`, a hard reset |
| `git checkout --forc main` | accepted |
| `git commit --am --no-edit --dry-run` | accepted as `--amend` |
| `git branch --de x`, `git restore --stag x` | accepted (stopped at the missing branch or path) |
| `git clone --conf core.x=y /nonexistent dst` | accepted (stopped at the missing repository) |
| `git log --onel -1`, `git log -1 --outp=o1.txt`, `git log -1 --ext-d`, `git log -1 --pa` | `fatal: unrecognized argument` |
| `git diff --ext-d` | `error: invalid option: --ext-d` |
| `git log -1 --output=o2.txt` | wrote `o2.txt` |

So an exact-match reader agrees with git about every revision and diff option, and is stricter than
git about every abbreviation a `parse_options` builtin accepts. Copying the abbreviation rule would
mean copying `:497-594`, alias groups and the `no-` cases included, per subcommand table; D3's
default does not.

## R5 `git checkout` with one operand

`builtin/checkout.c:1340-1497` `parse_branchname_arg`. With no `--` and one argument (case 3,
`:1365-1386`): `-` becomes `@{-1}` (`:1421-1422`); if the word resolves as a revision
(`repo_get_oid_mb`, `:1424`) it is a branch switch or a detached checkout, **even when a file of
that name exists** (`:1480-1488`, the comment "Do not complain the most common case"). If it does not
resolve, git tries a remote-tracking branch of that name (`:1433-1461`), and failing that returns
without consuming it (`:1463-1467`), so the word becomes a pathspec and the file is overwritten from
the index. With `<name> --` and nothing after, a word that is not a revision dies "invalid
reference" (`:1464-1465`). `Documentation/gitcli.adoc:102-105` advises the `--` for that reason.

So the whole question is whether the word resolves when the command runs, which is a fact about the
repository at that moment and not about the text.

## R6 Environment git reads

`Documentation/git.adoc` documents the variables, among them `GIT_INDEX_FILE` (`:507`),
`GIT_OBJECT_DIRECTORY` (`:518`), `GIT_ALTERNATE_OBJECT_DIRECTORIES` (`:524`), `GIT_DIR` (`:537`),
`GIT_WORK_TREE` (`:543`), `GIT_NAMESPACE` (`:548`), `GIT_CEILING_DIRECTORIES` (`:552`),
`GIT_COMMON_DIR` (`:577`), the author and committer identity (`:605-629`), `GIT_EXTERNAL_DIFF`
(`:645`), `GIT_PAGER` (`:696`), `GIT_EDITOR` (`:706`), `GIT_SEQUENCE_EDITOR` (`:712`), `GIT_SSH` and
`GIT_SSH_COMMAND` (`:718-719`), `GIT_ASKPASS` (`:751`), `GIT_TERMINAL_PROMPT` (`:758`),
`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM`, `GIT_CONFIG_NOSYSTEM` (`:762-772`), `GIT_FLUSH` (`:780`),
the `GIT_TRACE*` family (`:791-918`, which write to a file a value names), `GIT_ALLOW_PROTOCOL` and
`GIT_PROTOCOL_FROM_USER` (`:986-993`, which can allow `ext::`), `GIT_OPTIONAL_LOCKS` (`:1021`),
`GIT_REDIRECT_STDIN`/`STDOUT`/`STDERR` (`:1029-1031`), `GIT_ADVICE` (`:1056`). Every one begins
`GIT_`, which is why FR-010 counts the prefix rather than a list. Outside the prefix:

- `PAGER`, `EDITOR`, `VISUAL`: git's fallbacks for its pager and editor (the existing
  `GIT_PROGRAM_VARIABLES` comment, and `git.adoc` at `GIT_PAGER` and `GIT_EDITOR`).
- `LESS`, `LV`: git exports `LESS=FRX` and `LV=-c` to its pager when they are unset
  (`Makefile:366-369`, `:2418` `PAGER_ENV`); `less` reads `LESS` for options and `LESSOPEN`/`LESSCLOSE`
  for preprocessor commands.
- `HOME`, `XDG_CONFIG_HOME`: where the global configuration file is read from
  (`Documentation/git-config.adoc:378-382`), and so where an alias, a pager or a hook path can come
  from.
- `PATH`: where git looks for `git-<name>` when a name is not built in (R10), and for `ssh`.
- `SSH_ASKPASS`: in `GIT_PROGRAM_VARIABLES` today, kept.

## R7 What a ref name may begin with

`refs.c:173-191` lists what a ref name component may not contain: `.` at the start, `..`, control
characters, `:`, `?`, `[`, `\`, `^`, `~`, space, tab, `*` outside a pattern, a trailing `/` or
`.lock`, `@{`. **`+` is not among them.** A branch name may not begin with `-` (`refs.c:761-781`
`check_branch_ref`, `:776`), nor a tag (`:783-786`), but a ref component in general may
(`Documentation/git-check-ref-format.adoc:84-87`).

Observed: `git branch +plus` created a branch named `+plus`. `git branch -- -dash` was refused;
`git update-ref refs/heads/-dash HEAD` then `git switch -- -dash` left
`git rev-parse --abbrev-ref HEAD` and `git branch --show-current` printing `-dash`.

So the output of a command that prints a branch name can begin with `+` (a forced refspec) or `-`
(an option). A substitution such as `"$(git branch --show-current)"` in a push refspec cannot be
read as safe. Object names (`git merge-base`, `git rev-parse <rev>` printing hex) are a different
case, which is D13.

## R8 The option tables

Captured with `git <subcommand> --git-completion-helper-all` from 2.54.0 on 2026-11-16. Positive
spellings only; every option shown is negatable with `--no-` unless its table marks it otherwise,
and the capture holds the negations. Short letters are in each `git <subcommand> -h`. `log` and
`show` print only their own options here (R4: the revision and diff options are parsed elsewhere).

| Subcommand | Count | Long options |
|---|---|---|
| `add` | 23 | `--dry-run` `--verbose` `--interactive` `--patch` `--auto-advance` `--unified=` `--inter-hunk-context=` `--edit` `--force` `--update` `--renormalize` `--intent-to-add` `--all` `--ignore-removal` `--refresh` `--ignore-errors` `--ignore-missing` `--sparse` `--chmod=` `--warn-embedded-repo` `--pathspec-from-file=` `--pathspec-file-nul` `--no-dry-run` |
| `commit` | 42 | `--quiet` `--verbose` `--file=` `--author=` `--date=` `--message=` `--reedit-message=` `--reuse-message=` `--fixup=` `--squash=` `--reset-author` `--trailer=` `--signoff` `--template=` `--edit` `--cleanup=` `--status` `--gpg-sign` `--all` `--include` `--interactive` `--patch` `--unified=` `--inter-hunk-context=` `--only` `--no-verify` `--dry-run` `--short` `--branch` `--ahead-behind` `--porcelain` `--long` `--null` `--amend` `--no-post-rewrite` `--untracked-files` `--pathspec-from-file=` `--pathspec-file-nul` `--allow-empty` `--allow-empty-message` `--verify` `--post-rewrite` |
| `push` | 28 | `--verbose` `--quiet` `--repo=` `--all` `--branches` `--mirror` `--delete` `--tags` `--dry-run` `--porcelain` `--force` `--force-with-lease` `--force-if-includes` `--recurse-submodules=` `--thin` `--receive-pack=` `--exec=` `--set-upstream` `--progress` `--prune` `--no-verify` `--follow-tags` `--signed` `--atomic` `--push-option=` `--ipv4` `--ipv6` `--verify` |
| `fetch` | 43 | `--verbose` `--quiet` `--all` `--set-upstream` `--append` `--atomic` `--upload-pack=` `--force` `--multiple` `--tags` `--jobs=` `--prefetch` `--prune` `--prune-tags` `--recurse-submodules` `--dry-run` `--porcelain` `--write-fetch-head` `--keep` `--update-head-ok` `--progress` `--depth=` `--shallow-since=` `--shallow-exclude=` `--deepen=` `--unshallow` `--refetch` `--submodule-prefix=` `--recurse-submodules-default=` `--update-shallow` `--refmap=` `--server-option=` `--ipv4` `--ipv6` `--negotiation-tip=` `--negotiate-only` `--filter=` `--auto-maintenance` `--auto-gc` `--show-forced-updates` `--write-commit-graph` `--stdin` `--no-verbose` |
| `pull` | 46 | `--verbose` `--quiet` `--progress` `--recurse-submodules` `--rebase` `--stat` `--summary` `--compact-summary` `--log` `--signoff` `--squash` `--commit` `--edit` `--cleanup=` `--ff` `--ff-only` `--verify` `--verify-signatures` `--autostash` `--strategy=` `--strategy-option=` `--gpg-sign` `--allow-unrelated-histories` `--all` `--append` `--upload-pack=` `--force` `--tags` `--prune` `--jobs` `--dry-run` `--keep` `--depth=` `--shallow-since=` `--shallow-exclude=` `--deepen=` `--unshallow` `--update-shallow` `--refmap=` `--server-option=` `--ipv4` `--ipv6` `--negotiation-tip=` `--show-forced-updates` `--set-upstream` `--no-verbose` |
| `switch` | 16 | `--create=` `--force-create=` `--guess` `--discard-changes` `--quiet` `--recurse-submodules` `--progress` `--merge` `--conflict=` `--detach` `--track` `--force` `--orphan=` `--overwrite-ignore` `--ignore-other-worktrees` `--no-create` |
| `checkout` | 23 | `--guess` `--overlay` `--auto-advance` `--quiet` `--recurse-submodules` `--progress` `--merge` `--conflict=` `--detach` `--track` `--force` `--orphan=` `--overwrite-ignore` `--ignore-other-worktrees` `--ours` `--theirs` `--patch` `--unified=` `--inter-hunk-context=` `--ignore-skip-worktree-bits` `--pathspec-from-file=` `--pathspec-file-nul` `--no-guess` |
| `branch` | 31 | `--verbose` `--quiet` `--track` `--set-upstream` `--set-upstream-to=` `--unset-upstream` `--color` `--remotes` `--contains` `--no-contains` `--with` `--without` `--abbrev` `--all` `--delete` `--move` `--omit-empty` `--copy` `--list` `--show-current` `--create-reflog` `--edit-description` `--force` `--merged` `--no-merged` `--column` `--sort=` `--points-at=` `--ignore-case` `--recurse-submodules` `--format=` |
| `tag` | 26 | `--list` `--delete` `--verify` `--annotate` `--message=` `--file=` `--trailer=` `--edit` `--sign` `--cleanup=` `--local-user=` `--force` `--create-reflog` `--column` `--contains` `--no-contains` `--with` `--without` `--merged` `--no-merged` `--omit-empty` `--sort=` `--points-at` `--format=` `--color` `--ignore-case` |
| `restore` | 19 | `--source=` `--staged` `--worktree` `--ignore-unmerged` `--overlay` `--quiet` `--recurse-submodules` `--progress` `--merge` `--conflict=` `--ours` `--theirs` `--patch` `--unified=` `--inter-hunk-context=` `--ignore-skip-worktree-bits` `--pathspec-from-file=` `--pathspec-file-nul` `--no-source` |
| `rm` | 9 | `--dry-run` `--quiet` `--cached` `--force` `--ignore-unmatch` `--sparse` `--pathspec-from-file=` `--pathspec-file-nul` `--no-dry-run` |
| `mv` | 5 | `--verbose` `--dry-run` `--force` `--sparse` `--no-verbose` |
| `reset` | 16 | `--quiet` `--no-refresh` `--mixed` `--soft` `--hard` `--merge` `--keep` `--recurse-submodules` `--patch` `--auto-advance` `--unified=` `--inter-hunk-context=` `--intent-to-add` `--pathspec-from-file=` `--pathspec-file-nul` `--refresh` |
| `merge` | 30 | `--stat` `--summary` `--compact-summary` `--log` `--squash` `--commit` `--edit` `--cleanup=` `--ff` `--ff-only` `--rerere-autoupdate` `--verify-signatures` `--strategy=` `--strategy-option=` `--message=` `--file` `--into-name=` `--verbose` `--quiet` `--abort` `--quit` `--continue` `--allow-unrelated-histories` `--progress` `--gpg-sign` `--autostash` `--overwrite-ignore` `--signoff` `--no-verify` `--verify` |
| `rebase` | 44 | `--onto=` `--keep-base` `--no-verify` `--quiet` `--verbose` `--no-stat` `--trailer=` `--signoff` `--committer-date-is-author-date` `--reset-author-date` `--ignore-date` `--ignore-whitespace` `--whitespace=` `--force-rebase` `--no-ff` `--continue` `--skip` `--abort` `--quit` `--edit-todo` `--show-current-patch` `--apply` `--merge` `--interactive` `--preserve-merges` `--rerere-autoupdate` `--empty=` `--keep-empty` `--autosquash` `--update-refs` `--gpg-sign` `--autostash` `--exec=` `--allow-empty-message` `--rebase-merges` `--fork-point` `--strategy=` `--strategy-option=` `--root` `--reschedule-failed-exec` `--reapply-cherry-picks` `--verify` `--stat` `--ff` |
| `cherry-pick` | 19 | `--quit` `--continue` `--abort` `--skip` `--cleanup=` `--no-commit` `--edit` `--signoff` `--mainline=` `--rerere-autoupdate` `--strategy=` `--strategy-option=` `--gpg-sign` `--ff` `--allow-empty` `--allow-empty-message` `--keep-redundant-commits` `--empty=` `--commit` |
| `revert` | 15 | `--quit` `--continue` `--abort` `--skip` `--cleanup=` `--no-commit` `--edit` `--signoff` `--mainline=` `--rerere-autoupdate` `--strategy=` `--strategy-option=` `--gpg-sign` `--reference` `--commit` |
| `init` | 9 | `--template=` `--bare` `--shared` `--quiet` `--separate-git-dir=` `--initial-branch=` `--object-format=` `--ref-format=` `--no-template` |
| `clone` | 41 | `--verbose` `--quiet` `--progress` `--reject-shallow` `--no-checkout` `--bare` `--naked` `--mirror` `--local` `--no-hardlinks` `--shared` `--recurse-submodules` `--recursive` `--jobs=` `--template=` `--reference=` `--reference-if-able=` `--dissociate` `--origin=` `--branch=` `--revision=` `--upload-pack=` `--depth=` `--shallow-since=` `--shallow-exclude=` `--single-branch` `--tags` `--shallow-submodules` `--separate-git-dir=` `--ref-format=` `--config=` `--server-option=` `--ipv4` `--ipv6` `--filter=` `--also-filter-submodules` `--remote-submodules` `--sparse` `--bundle-uri=` `--checkout` `--hardlinks` |
| `status` | 15 | `--verbose` `--short` `--branch` `--show-stash` `--ahead-behind` `--porcelain` `--long` `--null` `--untracked-files` `--ignored` `--ignore-submodules` `--column` `--no-renames` `--find-renames` `--renames` |
| `diff` | 80 | `--patch` `--no-patch` `--unified` `--function-context` `--raw` `--patch-with-raw` `--patch-with-stat` `--numstat` `--shortstat` `--dirstat` `--cumulative` `--dirstat-by-file` `--check` `--summary` `--name-only` `--name-status` `--stat` `--stat-width=` `--stat-name-width=` `--stat-graph-width=` `--stat-count=` `--compact-summary` `--binary` `--full-index` `--color` `--ws-error-highlight=` `--abbrev` `--src-prefix=` `--dst-prefix=` `--line-prefix=` `--no-prefix` `--default-prefix` `--inter-hunk-context=` `--output-indicator-new=` `--output-indicator-old=` `--output-indicator-context=` `--break-rewrites` `--find-renames` `--irreversible-delete` `--find-copies` `--find-copies-harder` `--no-renames` `--rename-empty` `--follow` `--minimal` `--ignore-all-space` `--ignore-space-change` `--ignore-space-at-eol` `--ignore-cr-at-eol` `--ignore-blank-lines` `--ignore-matching-lines=` `--indent-heuristic` `--patience` `--histogram` `--diff-algorithm=` `--anchored=` `--word-diff` `--word-diff-regex=` `--color-words` `--color-moved` `--color-moved-ws=` `--relative` `--text` `--exit-code` `--quiet` `--ext-diff` `--textconv` `--ignore-submodules` `--submodule` `--ita-invisible-in-index` `--ita-visible-in-index` `--pickaxe-all` `--pickaxe-regex` `--rotate-to=` `--skip-to=` `--find-object=` `--diff-filter=` `--max-depth=` `--output=` `--patch` |
| `grep` | 43 | `--cached` `--no-index` `--untracked` `--exclude-standard` `--recurse-submodules` `--invert-match` `--ignore-case` `--word-regexp` `--text` `--textconv` `--recursive` `--max-depth=` `--extended-regexp` `--basic-regexp` `--fixed-strings` `--perl-regexp` `--line-number` `--column` `--full-name` `--files-with-matches` `--name-only` `--files-without-match` `--null` `--only-matching` `--count` `--color` `--break` `--heading` `--context=` `--before-context=` `--after-context=` `--threads=` `--show-function` `--function-context` `--and` `--or` `--not` `--quiet` `--all-match` `--open-files-in-pager` `--ext-grep` `--max-count=` `--index` |
| `blame` | 19 | `--incremental` `--root` `--show-stats` `--progress` `--score-debug` `--show-name` `--show-number` `--porcelain` `--line-porcelain` `--show-email` `--diff-algorithm=` `--ignore-rev=` `--ignore-revs-file=` `--color-lines` `--color-by-age` `--minimal` `--contents=` `--abbrev` `--no-incremental` |
| `ls-files` | 26 | `--cached` `--deleted` `--modified` `--others` `--ignored` `--stage` `--killed` `--directory` `--eol` `--empty-directory` `--unmerged` `--resolve-undo` `--exclude=` `--exclude-from=` `--exclude-per-directory=` `--exclude-standard` `--full-name` `--recurse-submodules` `--error-unmatch` `--with-tree=` `--abbrev` `--debug` `--deduplicate` `--sparse` `--format=` `--no-cached` |
| `ls-remote` | 13 | `--quiet` `--upload-pack=` `--exec=` `--tags` `--branches` `--heads` `--refs` `--get-url` `--sort=` `--exit-code` `--symref` `--server-option=` `--no-quiet` |
| `describe` | 15 | `--contains` `--debug` `--all` `--tags` `--long` `--first-parent` `--abbrev` `--exact-match` `--candidates=` `--match=` `--exclude=` `--always` `--dirty` `--broken` `--no-contains` |
| `cat-file` | 15 | `--allow-unknown-type` `--use-mailmap` `--mailmap` `--batch` `--batch-check` `--batch-command` `--batch-all-objects` `--buffer` `--follow-symlinks` `--unordered` `--textconv` `--filters` `--path=` `--filter=` `--no-allow-unknown-type` |
| `symbolic-ref` | 5 | `--quiet` `--delete` `--short` `--recurse` `--no-quiet` |
| `fsck` | 15 | `--verbose` `--unreachable` `--dangling` `--tags` `--root` `--cache` `--reflogs` `--full` `--connectivity-only` `--strict` `--lost-found` `--progress` `--name-objects` `--references` `--no-verbose` |
| `help` | 16 | `--all` `--external-commands` `--aliases` `--exclude-guides` `--man` `--web` `--info` `--verbose` `--guides` `--user-interfaces` `--developer-interfaces` `--config` `--config-for-completion` `--config-sections-for-completion` `--aliases-for-completion` `--no-external-commands` |
| `clean` | 6 | `--quiet` `--dry-run` `--force` `--interactive` `--exclude=` `--no-quiet` |
| `gc` | 12 | `--quiet` `--prune` `--cruft` `--max-cruft-size=` `--aggressive` `--auto` `--detach` `--force` `--keep-largest-pack` `--expire-to=` `--skip-foreground-tasks` `--no-quiet` |
| `prune` | 6 | `--dry-run` `--verbose` `--progress` `--expire=` `--exclude-promisor-objects` `--no-dry-run` |
| `log` | 10 | `--quiet` `--source` `--use-mailmap` `--i-still-use-this` `--mailmap` `--clear-decorations` `--decorate-refs=` `--decorate-refs-exclude=` `--decorate` `--no-quiet` |

Subcommands whose first operand selects a table of its own, as their completion prints it:

| Subcommand | Operands |
|---|---|
| `stash` | apply clear drop pop branch list show store create push export import save |
| `remote` | --verbose add rename rm remove set-head set-branches get-url set-url show prune update --no-verbose |
| `config` | list get set unset rename-section remove-section edit |
| `worktree` | add prune list lock unlock move remove repair |
| `reflog` | show list exists write delete drop expire |

The entries 054 reads as not Low, with where git defines them:

| Option | Where | Why it is not Low |
|---|---|---|
| `push --receive-pack`, `--exec` | `builtin/push.c:583-584` | names the program run on the receiving side, which for a local path is this machine |
| `push --mirror`, `-d`/`--delete`, `--prune` | `builtin/push.c:567-569`, `:588` | delete or overwrite refs on the remote (today's findings) |
| `push --no-verify` | `builtin/push.c:590` | skips the pre-push hook (D10) |
| `fetch --upload-pack` | `builtin/fetch.c:2506` | names a program |
| `fetch -p`/`--prune`, `-P`/`--prune-tags` | `builtin/fetch.c:2519-2521` | deletes local refs (round 6 finding 9) |
| `fetch -u`/`--update-head-ok`, `--refmap`, `--stdin` | `builtin/fetch.c:2532`, `:2564`, `:2581` | moves the checked-out branch; refspecs not on the line |
| `grep -O`/`--open-files-in-pager` | `builtin/grep.c:1019-1028` | an optional value naming the program to run (`PARSE_OPT_OPTARG`), else the pager |
| `--output=<file>` (diff options) | `diff.c:6282`; `Documentation/diff-options.adoc:138` | writes a file (observed, R4) |
| `--ext-diff`, `--textconv` | `diff.c:6231-6233`; `diff-options.adoc:822-833` | run programs named in configuration |
| `rm -n`, `clean -n` | `builtin/rm.c:252`, `builtin/clean.c:938` | `OPT__DRY_RUN`: the final value of the toggle decides (FR-018) |
| `reset --hard`, `--merge`, `--keep` | `builtin/reset.c:354-366` | modes that can overwrite the work tree |
| `stash -a`/`--all` | `builtin/stash.c:1861` | moves ignored files into the stash |

## R9 Refspecs

`refspec.c:29-30`: a leading `+` sets `force`. `:45-48`: the lone `:` is the matching refspec.
`:122`: for push, an empty source "means delete". `Documentation/git-push.adoc:109-111`: "If `<src>`
is empty, it deletes the `<dst>` ref from the remote repository. For example, `git push origin :dev`
will delete the `dev` branch." `:112`: `tag <tag>` expands to `refs/tags/<tag>:refs/tags/<tag>`.

**Negative refspecs, corrected after round 1 (finding 13).** Revision 1 said negative refspecs
(`^…`) must be patterns. They need not be: `refspec.c:76-95`, the negative branch of
`parse_refspec` (`:19`), accepts "a simple ref, or a glob pattern", and refuses only an empty one
(`:86`) and an exact object name (`:88`); `Documentation/git-push.adoc:101-104` says "Negative
refspecs can be pattern refspecs". 054 still reads every negative refspec as not safe (FR-014),
which is unaffected; only the claim was wrong.

**A source that is the null object id deletes (round 1 finding 2).** `remote.c:1101-1110`,
`try_explicit_object_name`: an empty source becomes a deletion, and any other source is resolved
with `repo_get_oid`, so forty `0`s resolve to the null object id; `:1667` then marks the update a
deletion because the new id is null. Observed with 2.54.0 on 2026-11-16, in a scratch repository
pushing to a scratch bare one: `git push origin 0000000000000000000000000000000000000000:refs/heads/topic`
printed `- [deleted] topic`, and `git ls-remote` no longer listed it. Two further observations, the
same day and the same way:

- A reflog selector does not reach the null id: on a branch whose reflog held one entry,
  `fresh@{1}` failed "log for 'fresh' only has 1 entries", and so did a push naming it.
- **A ref file does.** With `0000000000000000000000000000000000000000` written into
  `.git/refs/heads/z` by `printf`, `git rev-parse z` printed forty `0`s, and
  `git push origin z:refs/heads/topic` printed `- [deleted] topic`. git does not write such a ref,
  but it reads one without complaint, so any push source that names a branch can be a deletion
  in a repository something else has written into. spec.md reads D19 as not covering repository
  files git did not write, and the lookup refuses an all-`0` ref (FR-030).

## R10 A name git does not have built in

`git.c:836-909` `run_argv`: a builtin runs at once (`handle_builtin`, `:862-863`), except that a
**deprecated** builtin (`whatchanged`, `pack-redundant`, `git.c:621`, `:679`) may be replaced by an
alias first (`:848-851`). Any other name runs `git-<name>` from the exec path or `PATH`
(`execv_dashed_external`, `:787`, `:899`), and failing that an alias from configuration
(`handle_alias`, `:368`, `:906`), which may be a shell command when it begins with `!`. So an
unknown subcommand runs something Tervin cannot read, and a known builtin always runs itself.

## R11 The corpus, and the baseline

`no_line_is_rated_below_the_reading_at_c1a352a` (`classify.rs`) builds its corpus from every string
literal in `classify.rs`, `explain.rs`, `policy.rs`, `blast.rs` and `tests/program_rules.rs`, plus
20,000 lines from a fixed-seed generator (`generated_line`: one to three segments, each from 7
prefixes, 12 wrappers, 24 programs of which three are `git`, 10 git option groups, 16 git
subcommands and 0 to 4 of 52 arguments, sometimes wrapped in `bash -c`, `$(…)`, `(…)` or `eval`).

Run on 2026-11-16 at `9645c00` with rustc 1.100.0 (`cargo test -p rules-engine --lib
no_line_is_rated_below_the_reading_at_c1a352a -- --nocapture`), it printed: **"22122 lines (2122
from the tests); the old reading raised 79; 16634 allow rules that cover their line now"**, and
passed. It prints nothing per line or per program; the per-line baseline needs T005.

The 2,122 test literals are read from the source files 054 edits, so removing old tests and adding
new ones changes the corpus itself (round 1 P3): revision 1's "same 22,122 lines" would not have
stayed the same. T005 writes the corpus out once, before any change, as a committed fixture, and
the floor's assertions read that fixture; new cases are a second list beside it.

Estimated, not measured: about 429 string literals in those five files contain `git ` (a count of
literals, some of which are not command lines); in the generated part, a line carries a git
segment with probability 1 − (⅞ + (⅞)² + (⅞)³)/3 ≈ 0.23, about 4,600 lines.

## R12 What was not checked

- The hand-parsed revision options of `revision.c` were not listed (T003).
- No git other than 2.54.0 was run. Apple's build was assumed to match the tag's option tables; the
  capture in T003 records what the binary says, which is the stronger evidence.
- The approval cost on real agent work was not measured (D17).
- `ext::` and `fd::` transports were not run; `GIT_ALLOW_PROTOCOL` is cited from documentation only.
- Whether Claude Code keeps exported variables from one Bash call to the next was not checked;
  D12 is argued from a pane's shell, where they do persist.
- Whether Claude Code's hook payload `cwd` follows a `cd` made in an earlier Bash call was not
  observed; FR-028 keeps the hook on `classify` until T027 has seen it.
- Whether the hook client and the Bash tool's shells inherit the same environment from the Claude
  Code process, and whether a variable exported in one Bash call reaches the next, was not
  observed; FR-028 keeps the hook without environment evidence until T027 has seen both.
- Nothing in Tervin records a pane's environment; that was read (shell integration reports the
  directory and command metadata), and FR-028 leaves the strip without D4's lookup because of it.
- Not run after round 1: the stash case round 1 named (an untracked directory in place of a staged
  deletion), `stash -p`, a rebase continuing into an `exec` line, `fetch --no-show-forced-updates`,
  git's automatic maintenance pruning a worktree, a gitfile whose path holds a line ending, a bare
  repository, and a logical path that is a symbolic link into another repository. Each is read from
  git's source (R14, R17), and the lookup's cases are T022's to build.
- No bash 4 or 5 was run: `bash` on this machine's `PATH` is `/bin/bash` 3.2.57 and Homebrew bash
  is not installed. fish and PowerShell were not run with the message shapes (R16).
- Anthropic's published documentation of Claude Code's commit form was not read; R15 reads the
  installed CLI and this machine's transcripts.
- Linux was not run for any of R13 to R18.
- Not run after round 2: `git stash pop` removing an entry's reflog entry and `refs/stash` (read
  from `pop_stash` and `do_drop_stash`; D21 excepts it, so no level rests on it), `git restore
  --staged` replacing a staged-only version (read from the documentation; D22 excepts it), `git
  stash push --staged -k`, `-p -k` and `--pathspec-from-file=<empty file>` (read from
  `do_push_stash` and `push_stash`; the tests T008 lists build them), and a commit status format
  under `--amend` (read from `parse_and_validate_options`). bash 4.4 and later, where `${x@P}`
  exists, was not run; its reading is from the bash manual.

## R13 `git checkout <name>` against a repository (D4)

Read at `v2.54.0` (`builtin/checkout.c`, fetched 2026-11-16) and run with 2.54.0 in a scratch
repository with one commit, branches `main` and `other`, and tracked files `main`, `README.md`,
`other` and `feat`:

| Case | git's code | Observed |
|---|---|---|
| A local branch that is also a tracked file with a local change (`git checkout other`) | `:1424` resolves the word as a revision first; `:1480-1488` "Do not complain the most common case / git checkout branch / even if there happen to be a file called 'branch'" | Took the branch: "Your local changes to the following files would be overwritten by checkout: other … Aborting". No word about the name being both. |
| Only a remote-tracking branch has the name, and a file has it too (`git checkout feat`) | `:1290-1300` `parse_remote_branch`: "'%s' could be both a local file and a tracking branch" | Refused, exit 128, the file untouched. |
| Only a remote-tracking branch has the name, no file (`git checkout feat2`) | `:1433-1461` the DWIM; `:1236` `checkout.guess` turns it off; `:1333` refuses a name several remotes hold | "branch 'feat2' set up to track 'origin/feat2'. Switched to a new branch 'feat2'". |
| `git checkout nosuch --`, `git checkout README.md --` | `:1463-1466` | "fatal: invalid reference", exit 128, both. |
| A tracked file with a local change and no branch of its name (`git checkout README.md`) | `:1463-1466` returns without consuming the word, which becomes a pathspec | "Updated 1 path from the index", exit 0: the change was gone. |

Two further cases, observed with 2.54.0 on 2026-11-16 in a scratch repository with one commit and
no earlier checkout, holding tracked files named `@{-1}` and `-`, each with a local change:

| Case | git's code | Observed |
|---|---|---|
| `git checkout '@{-1}'` | `:1424` fails to resolve it; `:1463-1466` returns without consuming the word | "Updated 1 path from the index": the change was gone |
| `git checkout -` | `:1421-1422` turns `-` into `@{-1}` for resolving, but the word left for the pathspec is still `-` | "Updated 1 path from the index": the change was gone |

**Corrected after round 1 (findings 4 and 5).** Revision 1 concluded that the only shape that loses
work is a word that is not a revision when git runs and is a path in the directory git runs in.
That holds for an uncommitted change to a tracked file, and it includes `-` and `@{-N}` when no
earlier branch resolves, which revision 1 had Low. It does not hold for ignored files: a switch to a
branch that tracks a path the current commit ignores overwrites the ignored file there, by default
and silently (`Documentation/git-checkout.adoc:297-301`, `--overwrite-ignore`: "Silently overwrite
ignored files when switching branches. This is the default behavior."), and a merge, `--ff-only`
included, does the same (`builtin/merge.c:80`, `overwrite_ignore = 1`, used at `:1679`). No change
to the repository after the lookup is needed for that. D19 does not protect ignored files, and
spec.md FR-027 says so; a confirmed branch with no path of its name still cannot lose a tracked
file's uncommitted change at the moment of the lookup (FR-031).

## R14 How git stores and finds branches, as the lookup reads them (D4)

Read at `v2.54.0` (`setup.c`, `refs/files-backend.c`, `refs/packed-backend.c`, fetched 2026-11-16)
and observed with 2.54.0 in scratch repositories:

- **Discovery.** `setup.c:1547` `setup_git_directory_gently_1` walks up from the current directory;
  a `.git` directory counts when `is_git_directory` (`:416`) finds it complete, and a `.git` file is
  read by `read_gitfile_gently` (`:956`), which allows 1 MiB (`:958`, `:983`) and requires the
  prefix `gitdir: ` (`:999`). The walk stops at `GIT_CEILING_DIRECTORIES` (`:1552`) and, unless
  `GIT_DISCOVERY_ACROSS_FILESYSTEM` is set, at a filesystem boundary (`:1601`).
- **The order at each directory** (`setup.c:1590-1599`): `.git` as a file, `.git` as a directory,
  then the directory itself as a bare repository (`:1678-1686`, `GIT_DIR_BARE`), then the parent.
- **The two path files are read whole, not by line (corrected after round 1, finding 10).**
  `read_gitfile_gently` (`:956`) reads the whole file, requires the prefix `gitdir: ` (`:999`),
  removes trailing `\n` and `\r` (`:1003`), and takes everything after the prefix as the path;
  `get_common_dir_noenv` (`:324-335`) does the same for `commondir`, then uses the result as a C
  string, so a NUL ends it. Revision 1's lookup read the first line of each, which disagrees with
  git for a file whose path holds a line ending: `gitdir: /scratch/g1`, a newline, `suffix` is
  `/scratch/g1\nsuffix` to git. The lookup now strips as git does and refuses a carriage return, line
  feed or NUL left in the path (FR-030).
- **The common directory.** `get_common_dir_noenv` (`:324`) reads `commondir` from the git
  directory when it exists.
- **The directory git starts from is physical.** git starts discovery from `getcwd`, which reports
  the directory with symbolic links resolved; a pane's OSC 7 path is the shell's logical `$PWD`.
  Not run here; the lookup canonicalises `dir` before walking (FR-030).
- **Symbolic links in `refs/heads` (round 1 P3).** `refs/files-backend.c:515-537`: a loose ref
  that is a symbolic link whose target begins `refs/` and is a valid ref name is read as a symbolic
  ref; any other symbolic link is "treat[ed] like a non-symlink", that is, followed as a filesystem
  link and its target read. The lookup refuses both.
- **A link before the last component (code review round 1, finding 7).** `lstat` and an
  `O_NOFOLLOW` open refuse a link only as the last component, and resolve every one before it:
  with `.git/refs/heads/feature` a link to a directory outside the repository holding a file
  `topic` with a commit id, the lookup read `feature/topic` from there and confirmed
  `git checkout feature/topic` Low. Since the fix, every path is reached from `/` by
  descriptor-relative opens. Each directory is opened with `openat(…, O_DIRECTORY | O_NOFOLLOW)`
  relative to the one before, the leaf is read with `fstatat(…, AT_SYMLINK_NOFOLLOW)` or opened
  with `openat(…, O_NOFOLLOW | O_NONBLOCK)`, and a link anywhere on the way answers *not
  confirmed*. `libc` was already the crate's dependency. Every path read is under a directory
  `canonicalize` resolved, which is where FR-030's gitdir and commondir links are followed on
  purpose, so walking from `/` refuses nothing a physical path holds. **What remains:** each read
  walks again at its own moment, so the steps can see different states of the repository, as
  FR-031 says of the whole lookup. A directory moved after the walk opened it is still read
  through its descriptor. A directory on the way that the process can search but not read makes
  the lookup *not confirmed*. `repository.rs` `parent_without_links` says the same, and
  `a_link_anywhere_on_the_way_to_a_ref_or_a_path_is_not_followed` holds the review's state and a
  link in the work tree.
- **Observed layouts.** A loose ref is 40 hexadecimal digits and a newline (SHA-1 repository).
  After `git pack-refs --all`, `packed-refs` begins `# pack-refs with: peeled fully-peeled sorted `
  and holds one `<hex> <refname>` line per ref. A linked worktree's `.git` is a file
  `gitdir: <absolute path to .git/worktrees/wt>`, and that directory's `commondir` is `../..`. A
  submodule's `.git` is a file `gitdir: ../.git/modules/sub`, a relative path, and that directory
  has no `commondir`. A repository made with `git init --ref-format=reftable` has `.git/reftable/`,
  a `HEAD` reading `ref: refs/heads/.invalid`, and `refs/heads` as a regular file that begins "this
  repository uses the reftable format".
- **The order git reads one ref in.** `refs/files-backend.c:461` `read_ref_internal`: `lstat` the
  loose file (`:501`); when it is absent, read packed refs (`:506`); a symbolic link is read as a
  symbolic ref (`:516`); a directory falls back to packed refs (`:541`).
- **Case.** On APFS (case-insensitive), with `zeta` a loose ref, `git checkout ZETA` opened
  `refs/heads/ZETA`, found it, and left `HEAD` at `ref: refs/heads/ZETA`; with `main` only in
  `packed-refs`, `git checkout MAIN` failed "pathspec 'MAIN' did not match". Opening the one path,
  as FR-030 does, gives the same answer git does in both cases; listing the directory and comparing
  names would not.
- **Sizes.** The largest `packed-refs` under `~/Projects` on 2026-11-16 is 9,425 bytes (this
  repository's); the next are 6,863, 4,834 and 4,581.
- **Why not run git.** The graphs review, round 1, finding P1 (on `spec-053-graphs`,
  `docs/superpowers/plans/2026-11-16-graphs-review-round1.md`): `git status` in a worktree whose
  `core.fsmonitor` names a script runs that script, and a `.gitattributes` clean filter can run
  during status. A lookup that started git would run whatever the repository configured.

## R15 Claude Code's commit message forms (D14)

- **The installed CLI.** Claude Code 2.1.325 (`~/.local/share/claude/versions/2.1.325`, read
  2026-11-16 for its strings) carries both forms in its prompts:
  `git commit -m "$(cat <<'EOF'`, `Commit message here.`, `EOF`, `)"`, each on its own line, and
  `git commit -F - <<'EOF'`, `Commit message here.`, `EOF`. It also carries a matcher of its own for
  the first, applied after `-m` or `--body`:
  `"\$\(cat <<'EOF'\n(?:(?![ \t]*EOF)[^\n]*\n)*EOF\n[ \t]*\)"`. FR-032's rule that no body line,
  leading blanks removed, begins with the delimiter is the same rule that matcher uses.
- **This machine's use.** A script read every Bash call in the transcripts under
  `~/.claude-work/projects` on 2026-11-16 and printed only the structure of each commit command,
  never its message text. It matched 118 commits made with a here-document, every one of them
  `git commit … -F - <<'EOF'` with the closing `EOF` on its own line and the next command after
  it; none used the substitution form. `~/.claude` holds no transcripts.

## R16 How the shells read the two shapes (D14)

Run on 2026-11-16 with `/bin/zsh` 5.9 and `/bin/bash` and `/bin/sh` (both bash 3.2.57) on macOS,
each case given to `<shell> -c` in a scratch directory. "Ran" means a marker file the body named
was created. `printf '<%s>\n'` stood in for `git commit -m`, so the word the command received is
visible.

| Case | zsh 5.9 | bash 3.2.57 |
|---|---|---|
| S1, body `it's a (test) with` a backtick substitution, a `$(…)` and `"quotes"` | one word, the body as written; nothing ran | syntax error, "unexpected EOF while looking for matching `''"; nothing ran |
| S1 with `<<"EOF"`, body `don't $(touch m)` | the body as written; nothing ran | syntax error; nothing ran |
| S1, body `)` then `'` | the word `)` and `'` | the word `\n'\nEOF\n)`: the substitution ended at the body's `)`; nothing ran |
| S1, body `)" ; touch m ; : "` | the body as written; nothing ran | **ran** `touch m`; the word was empty |
| S1, body `a $x # b ; c \| d & e < f > g { h } ! i * j ~ k, a: b. [c] 100% -- --force` | the body as written | the same word |
| S1 with `<<EOF` (unquoted), body `x $(touch m)` | ran | ran |
| `sh <<'EOF'` in place of `cat`, body `touch m` | ran | ran |
| S1 with `touch m` on the line after `EOF`, inside the substitution | ran | ran |
| S1 with `; touch m` after `<<'EOF'` on the first line | ran | ran |
| S1 with an indented `   EOF` before the real `EOF` | the word holds `   EOF`: not a terminator | the same |
| S2: `cat <<'EOF'`, body `it's a (test) with "quotes" ) ( \` plus a `$(…)` and a backtick substitution, then `echo after` | the body as written, then `after`; nothing ran | the same |

So under bash 3.2.57 the substitution form is read differently from zsh as soon as its body holds a
quote, a backtick, a parenthesis or a backslash, and in one of those shapes it runs body text. With
none of `'`, `"`, `` ` ``, `(`, `)` and `\` in the body both shells gave the same word, which is why
FR-032 requires that for S1. The standard-input form was read alike by both with every character
tried, which is why S2 has no such rule.

**What comes before the shape (after round 1, finding 1).** Run on 2026-11-16 with a script under
`/bin/bash` that gave each case to four invocations in a scratch directory, with a `git` on `PATH`
that read its input and did nothing; "ran" means `touch m` in the case created `m`.

| Case | `zsh -f -c` | `zsh -f -i -c` | `bash -c` | `sh -c` |
|---|---|---|---|---|
| `true # ; git commit -F - <<'EOF'`, `touch m`, `EOF` (round 1's case, `rm` replaced) | ran | did not run | ran | ran |
| `cat <<X`, `git commit -F - <<'EOF'`, `X`, `touch m`, `EOF` | ran | did not run | ran | ran |
| `git commit -F - \`, then `<<'EOF'` on the next line, `touch m`, `EOF` | did not run | did not run | did not run | did not run |
| `echo a # it's`, then S2 with `touch m` as its body | did not run | did not run | did not run | did not run |
| S2 alone, `touch m` as its body | did not run | did not run | did not run | did not run |

The first two rows are the defect: the splitter would recognise S2 on the second physical line
and drop `touch m`, which three of the four invocations run. The `-i` column is interactive zsh,
whose `interactivecomments` is off by default, so `#` is an ordinary character there and the
here-document is real: the same text is read two ways by the same shell in two modes. That is why
FR-032 refuses any unquoted `#` before the shape rather than deciding which reading applies. The
third and fourth rows ran nothing, but in each the splitter's view of the line differs from the
shells' (a continuation joins two physical lines; the apostrophe inside the comment opens a quote
the shells never see), and FR-032 refuses them as uncertain rather than relying on that.

## R17 Forms whose outcome depends on state the line does not show (round 1, under D19)

Round 1 found Low forms that lose work or run a program because of repository state rather than
anything on the line. Each was read at `v2.54.0` (fetched 2026-11-16) and, where marked, observed
with 2.54.0 on 2026-11-16 in scratch repositories under the scratchpad, with `GIT_CONFIG_GLOBAL=/dev/null`
and `GIT_CONFIG_NOSYSTEM=1` so no configuration of this machine applied. Nothing was run in a real
repository.

- **`git stash` and the index's `--assume-unchanged` bit (finding 6; D20).** A saving stash with no
  pathspec and without `--staged` or `-p` cleans up with `git reset --hard`
  (`builtin/stash.c:1688`, `:1749-1750`, under the comment "BUG: this nukes untracked files in the
  way"); with a pathspec it adds, diffs and reverse-applies exactly what it saved (`:1709-1745`),
  unless `-k` then checks the index out over the pathspec (`:1778-1790`); `--staged` and `-p`
  reverse-apply their own patch (`:1799`). The stash records what `diff` reports, and `diff` does
  not report a change to a file marked `--assume-unchanged`. Observed, a tracked file `a` changed and
  marked, `b` changed and staged, then one stash form each in a fresh repository:

  | Form | `--assume-unchanged` | `--skip-worktree` |
  |---|---|---|
  | `git stash` | change lost | kept |
  | `git stash push` | change lost | kept |
  | `git stash push -u` | change lost | kept |
  | `git stash push -k` | change lost | kept |
  | `git stash push -- a b` | kept | kept |
  | `git stash push -k -- a b` | change lost | kept |
  | `git stash push --staged` | kept | kept |

  `-p` was read, not run (it is interactive). The untracked case round 1 named (a staged deletion of
  `f` and an untracked directory `f/` in its place) was not run; the source comment above states it.
- **Switching with a hidden change.** In the same setup, `git switch other`, where `other` changes
  `a`, refused with "Your local changes to the following files would be overwritten by checkout"
  for both bits: a switch checks the file itself whatever the index says.
- **`--autostash`.** `create_autostash_internal` (`sequencer.c:4658-4706`) runs `stash create` and
  then a hard reset (`RESET_HEAD_HARD`). Observed once: a fast-forward `git merge --autostash other`
  with `a` changed and marked `--assume-unchanged` kept the change. One case is not a rule, and
  spec.md does not claim one.
- **`git rm` during a merge (finding 7).** `builtin/rm.c:126-138` skips an unmerged entry's check
  for local changes, except a populated submodule's. Observed: after a conflicting merge, with
  `my resolution` written into the conflicted file and not staged, `git rm c` printed `rm 'c'` and
  the file was gone.
- **`git rebase --continue` (finding 8).** The to-do list is read from the repository when the
  rebase continues, and an `exec` line in it runs a shell command (`pick_commits`,
  `sequencer.c:4971`, whose `TODO_EXEC` branch calls `do_exec` at `:5033-5041`; `do_exec`, `:3863`).
  Not run. `cherry-pick` and `revert` continue through the same sequencer, which refuses any line
  other than a pick or a revert respectively when it is not an interactive rebase
  (`read_populate_todo`, `sequencer.c:3035-3047`), so no `exec` line runs there.
- **`git cherry-pick --continue` and saved options (round 2 finding 3).** That refusal does not
  make the continuation safe. `sequencer_continue` (`sequencer.c:5431`) reloads the options the
  sequence began with from `sequencer/opts` (`read_populate_opts`, `:3195`; `populate_opts_cb`,
  `:3078`, which reads `options.strategy` at `:3111`, `options.gpg-sign` and
  `options.strategy-option`), and `do_pick_commit` (`:2263`) takes git's built-in merge only for no
  strategy, `recursive`, `ort`, or a revert (`:2441-2444`); any other strategy goes to
  `try_merge_command` (`:2461`), which runs `git merge-<strategy>` (`merge.c:22-31`), that is a
  program `git-merge-<strategy>` on the exec path or `PATH`. **Observed** with 2.54.0 on 2026-11-16:
  in a scratch repository, `git cherry-pick --strategy=review side~1 side`, with an executable
  `git-merge-review` on `PATH` that logged each call and failed the first, paused after one call;
  `sequencer/opts` held `strategy = review`; after `git add`, `git cherry-pick --continue` called
  `git-merge-review` a second time. A revert ignores a saved strategy (`command == TODO_REVERT` in
  the test above); spec.md FR-020 asks on both continuations anyway and says why.
- **`git merge --continue`.** It runs `git commit` and nothing else (`builtin/merge.c:1455-1469`,
  `continue_current_merge`): the merge's strategy ran when the merge stopped, and no saved option is
  reloaded. **Corrected after round 3 (P3 7, finding 5):** revision 3 said that nothing saved is
  reloaded, which is wrong. The commit it runs applies a merge's saved autostash and then deletes
  `MERGE_AUTOSTASH` (round 3 cites `builtin/commit.c`'s autostash application and the sequencer's
  saved-autostash handling), and when that autostash alone held its commits they are then in no ref
  and no reflog. D23 takes that loss out of outcome 3; spec.md keeps `merge --continue` Low on it.
  Not run.
- **Stash cleanup, in git's order (round 2 P3 8).** `do_push_stash` (`builtin/stash.c:1598`): `-p`
  sets `keep_index` unless `--no-keep-index` was given (`:1610-1611`) and turns `--staged` off
  (`:1621-1622`); then `if (!(patch_mode || only_staged))` (`:1688`) separates the patch cleanup
  (`:1795-1821`: `apply -R` of the saved patch to the work tree, then, when `keep_index < 1`,
  `reset -q --refresh --` over the pathspecs) from the others, so `-k` never reaches the
  `reset --hard` or checkout branches beside `-p` or `--staged`. Among the others, a pathspec
  (`ps->nr`) selects `add -u`, `diff-index --cached` and `apply --index -R` (`:1709-1745`), and none
  selects `reset --hard` (`:1746-1756`); `-k` then checks the index out over the pathspec or `:/`
  (`:1778-1793`). `push_stash` refuses `--pathspec-from-file` beside `-p`, `--staged` or a pathspec
  operand (`:1896-1902`) and otherwise reads the file with `parse_pathspec_file` (`:1906-1908`), so
  an empty file leaves `ps->nr` at 0 and the unrestricted reset.
- **Stash pop and drop (round 2 finding 5; D21).** `pop_stash` (`:819-848`) drops the entry only
  when `do_apply_stash` succeeded, and says it was kept otherwise. `do_drop_stash` (`:763-780`)
  deletes the entry from the stash reflog and, when that leaves it empty, clears `refs/stash`
  itself (`do_clear_stash`), after which the entry's commits are in no ref and no reflog. Nothing in
  the repository records that an entry was ever applied, which is why spec.md asks on every `drop`.
- **Fetch's destination (round 2 finding 4).** `update_local_ref` (`builtin/fetch.c:939`) refuses a
  checked-out branch without `-u` (`:962-977`) and an existing tag without a force ("would clobber
  existing tag", `:979-1005`); then, when the old or the new value is not a commit
  (`lookup_commit_reference_gently`, `:1008-1011`), it stores the new value with no ancestry check
  (`:1012-1043`); only for two commits does it check a fast-forward, and then only when
  `show_forced_updates` is on (`:1045-1055`). A short destination is resolved by `get_local_ref`
  (`remote.c:2048-2062`): `refs/…` as written, `heads/`, `tags/` and `remotes/` under `refs/`,
  anything else under `refs/heads/`. Which refs keep a reflog: `should_autocreate_reflog`
  (`refs.c:1055-1069`) gives `refs/heads/`, `refs/remotes/`, `refs/notes/` and `HEAD` under the
  normal setting and nothing else; `log_ref_setup` (`refs/files-backend.c:1859-1860`) takes an unset
  setting as none for a bare repository and normal otherwise; and `create_default_files`
  (`setup.c:2557-2563`) writes `core.bare = true` into a bare repository and `core.bare = false`
  with `core.logallrefupdates = true` into one with a work tree. **Observed** with 2.54.0 on
  2026-11-16, with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`: a scratch "remote"
  held a tag `payload` naming a blob; in a repository with a work tree and in a bare one, a commit
  C made with `commit-tree` was put in `refs/archive/only` and in `refs/remotes/origin/only` and
  nowhere else, and `git fetch <remote> refs/tags/payload:<that ref>` replaced each with the blob,
  silently. Afterwards C was in a reflog only for `refs/remotes/origin/only` in the repository with
  a work tree (`git rev-parse refs/remotes/origin/only@{1}` printed C, a commit); neither ref had a
  reflog in the bare repository, and `refs/archive/only` had none in either. `git reflog show` does
  not walk an entry whose value is a blob, so the check reads the reflog by selector.
- **Commit's dry run (round 2 P3 7).** `--short`, `--porcelain` and `--long` set `status_format`
  (`builtin/commit.c:1752-1761`), `-z` sets porcelain when no other format was chosen
  (`finalize_deferred_config`, `:1256-1273`), and `parse_and_validate_options` sets `dry_run` for
  any format other than none (`:1422-1423`), so `git commit --amend --short` prints status and
  commits nothing. `--no-short` and the like set the format back to none (an `OPT_SET_INT`
  negation), which FR-008's last-wins ordering follows. **Corrected after round 3 (P3 7):** revision
  3 said the configuration `status.short` reaches commit and can make it a dry run. It does not:
  `git_commit_config` does end in `git_status_config`, but `cmd_commit` then sets
  `status_format = STATUS_FORMAT_NONE; /* Ignore status.short */` straight after
  `status_init_config` (read at the tag on 2026-11-16, fetched from `raw.githubusercontent.com`).
  Only the flags on the line make a commit a dry run.
- **`fetch --no-show-forced-updates` (round 1 P3).** `builtin/fetch.c:1047-1055`: with the forced-
  update check off, `fast_forward` is set to 1 without computing ancestry, so a non-fast-forward
  update into a local branch is taken as a fast-forward. Not run. The same holds when
  `fetch.showForcedUpdates=false` is configured, which is configuration (spec.md, D19's reading).
- **Message expansions and `set -a` (finding 3).** Observed: under `/bin/zsh` and `/bin/bash`, with
  `GIT_CONFIG_COUNT` unset, `set -a; printf '%s\n' "${GIT_CONFIG_COUNT:=1}"` left
  `GIT_CONFIG_COUNT=1` in the environment of the next command (`env` printed it in both). git then
  reads `GIT_CONFIG_COUNT` and its keys as configuration (round 1 cites `builtin/push.c` for the
  mirror push it causes; not run here).
- **git's own maintenance (finding 12).** `commit`, `fetch` and `merge` start
  `git maintenance run --auto` (`builtin/commit.c:1965`, `builtin/fetch.c:2859-2876`,
  `builtin/merge.c:509`), unless `maintenance.auto` is false (`run-command.c:1949`), which no flag
  on those commands overrides. `fetch --auto-maintenance` and `--auto-gc` set the same variable
  that is already on by default (`builtin/fetch.c:2485`, `:2573-2576`). The worktree-pruning task
  runs when at least one worktree is prunable (`builtin/gc.c:391`, `worktree_prune_condition`, a
  default limit of 1), that is, its directory is missing and it is older than
  `gc.worktreePruneExpire`; pruning it deletes the refs kept for that worktree. The gc task expires
  reflog entries by their configured ages. Not run.

## R18 Words whose number or effect the line does not show (round 2, findings 1 and 2)

Run on 2026-11-16 with `/bin/zsh -f` 5.9, `/bin/bash` 3.2.57 and `/bin/sh` (bash 3.2.57) on macOS,
each case given to `<shell> -c` from a script under `/bin/bash`, in a scratch directory under the
scratchpad. `printf '<%s>'` stood in for git, so each argument the command would receive is shown in
its own brackets; "ran" means a `touch` the case held created its file. Nothing else was written.

**Quoted words that supply several arguments (finding 1).**

| Case | zsh 5.9 | bash 3.2.57 | `/bin/sh` |
|---|---|---|---|
| `set -- new --discard-changes other; … git switch -c "$@"` | `<git><switch><-c><new><--discard-changes><other>` | the same | the same |
| `set -- main :victim; … git push origin "refs/heads/$@"` | `<git><push><origin><refs/heads/main><:victim>` | the same | the same |
| `set -- a --force b; … "${@:2}"` | `<--force><b>` | the same | the same |
| `set -- a --force; … "$*"` | `<a --force>` | the same | the same |
| `a=(x --force y); … "${a[@]}"` | `<x><--force><y>` | the same | (no arrays) |
| the same, `"${a[*]}"` | `<x --force y>` | the same | |
| the same, `"$a[@]"` | `<x><--force><y>` | `<x[@]>` | |
| zsh: `"${(@)a}"`, `"${=x}"` and `"$=x"` with `x="p --force"`, `"${(s.:.)y}"` with `y="q:--force"` | two arguments each | | |

So a quoted word is one argument only when its expansion is not an array or positional one, and
zsh reads `"$a[@]"` as an array where bash reads `$a` and literal text. `"$*"` and `"${a[*]}"`
joined into one word in every shell run; revision 3's FR-005 counted them as any number anyway, and
revision 4's refuses every `$`.

**Expansions that run or assign what the line does not show (finding 2).**

| Case | Observed |
|---|---|
| zsh: `msg='$(touch e1)'; printf '<%s>' "${(e)msg}"` | ran: `e1` exists, and the argument was empty |
| zsh: `set -a; msg='${GIT_CONFIG_COUNT::=1}${GIT_CONFIG_KEY_0::=remote.origin.mirror}${GIT_CONFIG_VALUE_0::=true}'; : "${(e)msg}"; env` | `env` printed all three, so the next command inherits `remote.origin.mirror=true` as configuration |
| bash 3.2.57: `x='$(touch p1)'; printf '<%s>' "${x@P}"` | "bad substitution"; nothing ran. bash 4.4 and later expand `@P` as a prompt string, which runs its command substitutions when `promptvars` is on, its default (bash manual, not run) |
| `set -a; : "$[GIT_CONFIG_COUNT=1]"; env` | zsh, bash and `/bin/sh` each exported `GIT_CONFIG_COUNT=1` |

**zsh globbing that runs code.**

| Case | Observed |
|---|---|
| `printf '<%s>' *(e:"touch q1":)`, a glob qualifier on a literal word | ran |
| `touchit() { touch w1; }; printf '<%s>' *(+touchit)` | ran |
| `printf '<%s>' =(touch v1)`, process substitution inside a word | ran; the argument was a temporary file's name. bash 3.2.57 refused the line as a syntax error |
| `x='*(e:touch s1:)'; printf '<%s>' $x`, zsh's defaults | did not run; the argument was the text |
| `setopt globsubst; x='*(e:touch r1:)'; printf '<%s>' $x` | ran |
| `setopt globsubst; x='*(e:touch u1:)'; printf '<%s>' "$x"` | did not run; quoted, the value stayed text |
| `x='*(e:touch t1:)'; printf '<%s>' ${~x}` | ran |

The splitter keeps a word such as `*(e:…:)` or `=(touch` whole rather than reading a subshell
(`split_nested`, which opens one only where a command starts, so that `ls *(.)` survives), so git
would be given it as an operand; revision 3's FR-003 refused an unquoted `(` or `)` in a git word,
and its FR-009 an unquoted expansion, because whether it globs with qualifiers depends on an option
the person's startup files can set. Revision 4's FR-005 refuses both, and every other expansion, by
allowing only plain characters (R19).

## R19 Plain words, what else may stand on a git line, and the forms round 3 named (revision 4)

Run on 2026-11-16 in a temporary directory made with `mktemp -d` and removed afterwards, holding
empty files named `--discard-changes`, `other`, `HEAD`, `1` and `x`, so that a glob would hand git
an option. `printf '<%s>'` stood in for git. Shells: `/bin/zsh -f` 5.9, `/bin/bash` 3.2.57,
`/bin/sh` (bash 3.2.57 in POSIX mode); git 2.54.0 (Apple Git-157) was installed but not run. The
probe script is not committed; each case is written out below.

**A plain word reaches the program as written** (spec.md FR-005). The words `HEAD`, `main...HEAD`,
`--format=%h`, `user.name=x`, `origin/main:refs/heads/x`, `a,b`, `-1`, `@`, `a+b`, `src/a.ts`,
`a%b`, `"fix the gate"`, `'HEAD~1'` and `''` printed as
`<HEAD><main...HEAD><--format=%h><user.name=x><origin/main:refs/heads/x><a,b><-1><@><a+b><src/a.ts><a%b><fix the gate><HEAD~1><>`,
one argument each and unchanged, under every one of:

| Shell | Options set |
|---|---|
| zsh 5.9 | none (`-f`) |
| zsh 5.9 | `extendedglob globsubst magicequalsubst rcquotes kshglob braceccl shwordsplit nomatch` |
| bash 3.2.57 | none |
| bash 3.2.57 | `extglob` |
| `/bin/sh` | none |

**Characters FR-005 refuses, doing what they are refused for.**

| Case | Observed |
|---|---|
| zsh `setopt extendedglob; printf '<%s>' ^x` | `<--discard-changes><1><HEAD><other>`: the files, an option among them |
| zsh `printf '<%s>' =ls` | `</bin/ls>` |
| zsh `setopt magicequalsubst; printf '<%s>' --x==ls` | `<--x=/bin/ls>` |
| zsh `setopt magicequalsubst; printf '<%s>' --x=b:=ls` | `<--x=b:/bin/ls>`: so `=` after `:` is refused too |
| zsh `setopt extendedglob; printf '<%s>' HEAD~1`, a file `HEAD` present | `<HEAD~1>`, unchanged. One pattern, not a rule: spec.md "Approval fatigue" names it as a relief that needs more observation |

`rcquotes` was set on the same `-c` line as the word it would change, which zsh had already parsed,
so `'a''b'` printed `<ab>` and the case says nothing; FR-005 refuses adjacent single-quoted pieces on
the zsh manual's description of the option, not on an observation.

**Evaluation with no `$` on the line** (spec.md FR-009). With `n='GIT_CONFIG_COUNT=1'` and `set -a`,
each form below was followed by `env`, and `GIT_CONFIG_COUNT=1` was looked for:

| Form | zsh 5.9 | bash 3.2.57 | `/bin/sh` |
|---|---|---|---|
| `let n` | set | set | set |
| `(( n ))` | set | set | set |
| `[[ n -eq 1 ]]` | set | set | set |
| `test n -eq 1` | not set | not set | not set |
| `typeset -i x; x=n` | set | set | set |
| `a[n]=1` | set | set | set |

So arithmetic evaluates a variable's value as an expression, assignments included, wherever the
shells evaluate arithmetic: a command, a test, an integer variable's assignment and an array
subscript. FR-005 refuses `((`, `[[` and `a[n]` for `(` and `[`; `let n` and the integer assignment
are plain words, which is why FR-009 lists what may stand beside git instead of what may not. `test`
did not evaluate, and FR-009 refuses it anyway as a builtin.

**A zsh global alias defined on the line.** `alias -g XX=--y` and then `printf '<%s>' XX` printed
`<XX>` on one `zsh -f -c` line, on two lines of one `-c` text, and inside one `eval`: zsh had parsed
the text before the alias existed. So a global alias that changes a plain word is state from before
the line (spec.md, the proposed fourth reading of D19), not something a line can do to itself in
these three forms.

**Read at the tag on 2026-11-16**, each file fetched from
`https://raw.githubusercontent.com/git/git/v2.54.0/<path>` and the lines quoted from it, not run:

- `builtin/stash.c`, `do_push_stash`: after "No local changes to save", `if
  (!refs_reflog_exists(get_main_ref_store(the_repository), ref_stash) && do_clear_stash())`, ahead
  of every cleanup mode, so every saving form deletes a `refs/stash` that has no reflog before it
  saves (round 3 finding 4; spec.md D27).
- `remote.c`, `set_ref_status_for_push`: for a ref that is not a deletion and whose old value is not
  null, the reason is `REF_STATUS_REJECT_ALREADY_EXISTS` under `refs/tags/`, `FETCH_FIRST` when the
  old object is missing, `NEEDS_FORCE` when either value is not a commit, and `NONFASTFORWARD` when
  the new value is not newer; `if (!force_ref_update) ref->status = reject_reason;`. This is what
  spec.md FR-014 and FR-020's `push` entry rest on. **Corrected after round 4 (finding 6):** "not a
  commit" is wrong. The test is `!lookup_commit_reference_gently(…, &ref->old_oid, 1) ||
  !lookup_commit_reference_gently(…, &ref->new_oid, 1)`, which peels an annotated tag to its
  commit, and `ref_newer` (`commit-reach.c`) compares the peeled commits ("Both new_commit and
  old_commit must be commit-ish"). So an annotated tag is replaced by its own commit without a force
  wherever no other rule refuses it; R20 has the rest.
- `unpack-trees.c`, `verify_uptodate_1`: "CE_VALID and CE_SKIP_WORKTREE cheat, we better check again
  if this entry is truly up-to-date because this file may be overwritten.", then `ie_match_stat`
  with `CE_MATCH_IGNORE_VALID|CE_MATCH_IGNORE_SKIP_WORKTREE`, after returning early only for
  `o->index_only` or, for an unmarked entry, `o->reset` or an up-to-date entry. So a switch or merge
  re-checks a marked file before overwriting it, which R17 observed for `switch`, and a reset does
  not, which is how `git stash`'s cleanup loses the change (R17, D20).
- `builtin/commit.c`, `cmd_commit`: `status_format = STATUS_FORMAT_NONE; /* Ignore status.short */`
  after `status_init_config` (R17, corrected).

**Not checked, and where round 3's reading stands instead.** `filter_prefetch_refspec`
(`builtin/fetch.c`), the transient-state cleanups of round 3 finding 5 (`branch.c`'s merge-state
removal, the sequencer's cherry-pick cleanup, `builtin/reset.c`, `FETCH_HEAD`'s truncation) and
commit's application of a saved autostash were not re-read: revision 4 takes `--prefetch` off fetch's
table and puts the commits that state holds under D23, so neither answer depends on the detail.

## R20 Round 4's inputs, and what revision 5 rests on

Run on 2026-11-16 with `/bin/zsh -f` 5.9, `/bin/bash` 3.2.57 and `/bin/sh` (bash 3.2.57 in POSIX
mode) on macOS, each case given to `<shell> -c` from a script under `/bin/bash`, in a directory under
the session's scratchpad holding empty files named `--discard-changes`, `other`, `HEAD`, `1` and
`x`. `printf '<%s>'` stood in for git. Git's files were fetched again from
`https://raw.githubusercontent.com/git/git/v2.54.0/<path>` on the same day and read there; the blob
hashes are T003's to record. The classifier was run through a scratch binary linking
`rules-engine` at `9645c00`, outside the repository. The probe scripts are not committed; each case
is written out below.

**`printf` assigns (round 4 finding 1; spec.md D28).** With `GIT_CONFIG_COUNT=0` exported:

| Case | zsh 5.9 | bash 3.2.57 | `/bin/sh` |
|---|---|---|---|
| `printf x%n GIT_CONFIG_COUNT` | `GIT_CONFIG_COUNT=1` | `GIT_CONFIG_COUNT=1` | `GIT_CONFIG_COUNT=1` |
| `printf %d GIT_CONFIG_COUNT=1` | `GIT_CONFIG_COUNT=1` | `0`, unchanged | `0`, unchanged |

zsh's manual says both: a numeric argument "is evaluated as an arithmetic expression", and "with
`%n`, the corresponding argument is taken as an identifier which is created as an integer
parameter" (`zshbuiltins(1)`, `printf`). bash 3.2.57's manual page does not mention `%n`.

**The builtins that stay beside git (spec.md FR-009).** Every variable the shell held was listed
with `set` before and after each case, less those that change by themselves (`RANDOM`, `SECONDS`,
`LINENO`, `_`, `BASH_*`, `PIPESTATUS`, `PPID` and their kin), after a `cd` into a subdirectory and
back so that `OLDPWD` was set:

| Case | zsh 5.9 | bash 3.2.57 | `/bin/sh` |
|---|---|---|---|
| `echo -n`, `echo 'a=b' x` | none changed | none changed | none changed |
| `pwd`, `pwd -P` | none changed | none changed | none changed |
| `true x=y`, `false x=y` | none changed | none changed | none changed |
| `cd d1`, `cd -` | `PWD`, `OLDPWD` | `PWD`, `OLDPWD` | `PWD`, `OLDPWD` |
| `typeset -i OLDPWD` or `typeset -i PWD`, then `cd d1`, with `GIT_CONFIG_COUNT=0` exported | "bad math expression" at the absolute path; the count unchanged | "syntax error: operand expected" at the absolute path; the count unchanged | not run |

The documentation each rests on, read from the installed manual pages: `zshbuiltins(1)` for `echo`
("Write each arg on the standard output"), `pwd`, `true` and `false` ("Do nothing and return an
exit status of 0", "of 1") and `cd` (its `cdpath`, `CDABLE_VARS` and `chpwd` behaviour, and `-q`);
`zshparam(1)` for `PWD` and `OLDPWD` ("set … whenever the directory changes"); `zshmisc(1)` for
`chpwd` ("Executed whenever the current working directory is changed"); `bash(1)` for `cd`, `echo`,
`pwd`, `PWD` and `OLDPWD` ("as set by the cd command") and `cdable_vars`; and bash's `help true`
and `help false`, since its manual page has no entry for them. git reads `PWD` in
`strbuf_add_absolute_path` (`abspath.c`), only to prefer it over `getcwd` when both name the same
file.

**An `=` across a quote boundary (round 4 finding 2; spec.md D29).** One `printf '<%s>'` line
holding the words `--author=x -mfoo=bar core.abbrev=12 -ccore.abbrev=12
--set-upstream-to=origin/main ""=git '--message=""=ls' ''=ls '"a"=ls' a=b`:

| Shell | Output |
|---|---|
| zsh 5.9, no options | `<--author=x><-mfoo=bar><core.abbrev=12><-ccore.abbrev=12><--set-upstream-to=origin/main></usr/bin/git><--message==ls></bin/ls><a=ls><a=b>` |
| zsh 5.9, `magicequalsubst extendedglob globsubst` | the same, except `<--message=/bin/ls>` |
| bash 3.2.57 | `…<=git><--message==ls><=ls><a=ls><a=b>`, the first five unchanged |
| `/bin/sh` | as bash |

As assignments, `GIT_PAGER=cat; X=""=ls` stored `cat` and `/bin/ls` under zsh with
`magicequalsubst`, and `cat` and `=ls` under bash. So zsh reads `=` at the start of a word as it
stands after quote removal, and the three places D29 allows are passed unchanged.

**Lines with no git on them, as the classifier rates them today (spec.md D34's reach).** At
`9645c00`: High for `alias -g main=+main`, `alias g=git`, `functions[chpwd]='touch m'`,
`chpwd() { touch m; }`, `function chpwd { touch m; }` and `trap 'touch m' EXIT`; Low for
`typeset -i GIT_AUTHOR_DATE`, `declare -i GIT_AUTHOR_DATE`, `integer GIT_AUTHOR_DATE`,
`local -i x`, `export -i x`, `readonly -i x`, `setopt globsubst`, `setopt extendedglob`,
`set -o globsubst`, `shopt -s extglob`, `emulate ksh`, `set -a`, `unalias g`, `enable -n cd`,
`disable cd`, `zmodload zsh/files`, `autoload -U chpwd`, `hash -d w=/tmp`, `n='GIT_CONFIG_COUNT=1'`
and `cd /tmp`. Today's classifier also rates `GIT_CONFIG_COUNT=0`, `export GIT_CONFIG_COUNT=0` and
`GIT_CONFIG_KEY_0=remote.origin.mirror` Low; spec.md D12 makes those ask, and it is not built.

**Read at the tag on 2026-11-16**, not run:

- *Push (round 4 finding 6; spec.md FR-014, D33).* `set_ref_status_for_push` and `ref_newer`, as
  corrected in R19. `git-push.adoc`, "PUSH RULES": a branch destination takes only fast-forwards
  and "the source must be a commit"; every update of a tag is rejected; elsewhere "any fast-forward
  update is allowed, even in cases where what's being fast-forwarded is not a commit, but a tag
  object …", including "pushing a peeled tag, i.e. pushing the commit that existing tag object
  points to", and "no amount of forcing will make a branch accept a non-commit object", which
  `write_ref_to_lockfile` (`refs/files-backend.c`) and the reftable backend enforce ("trying to
  write non-commit object %s to branch"); `receive-pack`'s own type check under `refs/heads/` runs
  only with `receive.denyNonFastForwards`. Resolution: `match_explicit` takes `<src>`'s
  destination from the ref the source matched when none is written, and for a symbolic ref such as
  `HEAD` dies unless it names `refs/heads/…`; `count_refspec_match` treats a match under
  `refs/heads/` or `refs/tags/`, a full name, or `refs/<pattern>` as strong and anything else as
  weak, used only when nothing matches strongly, and two strong matches as an error. The
  documentation's own example: "if `v1.0` is a tag on the remote, then `HEAD:v1.0` expands to
  `HEAD:refs/tags/v1.0`". R21 observes the plain-name resolution, which D35 takes off the Low
  surface.
- *`AUTO_MERGE` (round 4 finding 5; spec.md D32).* `remove_merge_branch_state` (`branch.c`) deletes
  `AUTO_MERGE` with `MERGE_HEAD`, `MERGE_RR`, `MERGE_MSG` and `MERGE_MODE`, and saves rather than
  drops `MERGE_AUTOSTASH` (`save_autostash_ref`); `remove_branch_state`, which a pathless reset
  calls (`builtin/reset.c`), runs it after `sequencer_post_commit_cleanup` (`sequencer.c`), which
  deletes `CHERRY_PICK_HEAD`, `REVERT_HEAD` and `AUTO_MERGE`; `cmd_commit` calls
  `sequencer_post_commit_cleanup` too. `REBASE_HEAD` is deleted only on the sequencer's rebase
  paths, none of which is Low.
- *Formats and sort keys (round 4 finding 3; spec.md D30).* `format_commit_one` (`pretty.c`) calls
  `check_commit_signature` for a `G` placeholder, and the built-in layouts do not reach it;
  `Documentation/config/pretty.adoc`: "an alias with the same name as a built-in format will be
  silently ignored". In `ref-filter.c`, `grab_signature` calls `check_commit_signature` for the
  `signature` atom, and `grab_describe_values` starts `git describe` (`pipe_command`); the atom
  table lists `refname`, `objectname`, the `*date` atoms and the rest.
- *Configuration and environment (round 4 finding 4; spec.md D31).* `git_pager` (`pager.c`) returns
  no pager for an empty value or `cat`; `launch_specified_editor` (`editor.c`) runs nothing for
  `:`; `run_column_filter` (`column.c`) starts `git column` as a child process.
- *Fetch's storage (round 4 P3 8).* `builtin/fetch.c` turns the operand `tag <name>` into
  `refs/tags/<name>:refs/tags/<name>` and dies with "you need to specify a tag name" when nothing
  follows; with `tags == TAGS_DEFAULT`, `find_non_local_tags` adds the tags that point into the
  fetched history and are not yet local, which `update_local_ref` creates and does not replace.
- *Configuration a Low subcommand writes (round 4 P3 9).* `install_branch_config_multiple_remotes`
  (`branch.c`) writes `branch.<name>.remote` and `.merge`, and `.rebase` when
  `should_setup_rebase` says so from `branch.autoSetupRebase`; `copy_or_rename_branch`
  (`builtin/branch.c`) moves the old branch's section with `repo_config_rename_section` on a
  rename.

## R21 What revision 6 rests on (D35, D36)

Run on 2026-11-16 on macOS with git 2.54.0 (Apple Git-157), `/bin/zsh -f` 5.9, `/bin/bash` 3.2.57 and
`/bin/sh` (`/private/var/select/sh` links it to `/bin/bash`, which runs it in POSIX mode), in
directories under the session's scratchpad, removed afterwards. The probe scripts are not committed;
each case is written out below.

**A push of `HEAD` and of a plain name (spec.md FR-014, D35).** A bare repository `R.git` and a
repository `L` with one commit C on `main`, under `GIT_CONFIG_GLOBAL=/dev/null` and
`GIT_CONFIG_NOSYSTEM=1`. An annotated tag T of C was pushed to `R.git` as `refs/archive/release` and
deleted locally, and `L`'s `refs/archive/release` was set to C with `git update-ref`; `L` had no
branch `archive/release`.

| Case | Observed |
|---|---|
| `git push ../R.git archive/release` | `2ce8eb8..27a861d  refs/archive/release -> refs/archive/release`, exit status 0, no force; the remote's ref went from T (type `tag`) to C (type `commit`) |
| `git push ../R.git HEAD`, `HEAD` on `main` | `* [new branch]      HEAD -> main`; the remote's `refs/heads/main` is C |
| `git push ../R.git HEAD`, `HEAD` detached | refused (`error: failed to push some refs`, with the hint `'HEAD:refs/heads/HEAD'?`), exit status 1 |

So a plain name that is not a local branch is pushed to the ref it resolves to, outside
`refs/heads/` and `refs/tags/`, and the annotated tag there is replaced by its commit without a
force, as R20 read from `count_refspec_match` and `set_ref_status_for_push`; `HEAD` alone reached
the branch it names or nothing. **Corrected after round 5**: that held for the states run here and
not in general. A direct local `refs/remotes/HEAD` makes `HEAD` a weak match for that ref, and a
remote `refs/heads/<branch>` that is a symbolic ref aimed at a tag takes the push into the tag; both
reproduced in R23, which is why D38 makes no push Low.

**The `set` forms D36 keeps Low (spec.md FR-035).** Each form was given to `<shell> -c` with two
positional parameters, in a directory holding empty files named `--discard-changes`, `other`,
`HEAD`, `1` and `x`. Before and after it the probe listed every option (`set -o`, and `shopt` under
bash), every variable (`set`, less those that change by themselves), the exported environment
(`/usr/bin/env`) and `$#`, and printed R19's plain words with `printf '<%s>'`.

| Form | Options changed, in all three shells | Variables changed | Exported names, `$#`, plain words |
|---|---|---|---|
| `-e`, `-o errexit` | `errexit` on | zsh `$-`; bash and `/bin/sh` `SHELLOPTS` | unchanged |
| `-u`, `-o nounset` | `nounset` on | the same | unchanged |
| `-eu` | `errexit`, `nounset` on | the same | unchanged |
| `-o pipefail` | `pipefail` on | bash and `/bin/sh` `SHELLOPTS`; zsh none | unchanged |
| `+e`, `+u`, `+x`, `+eux`, `+o errexit`, `+o nounset`, `+o pipefail`, `+o xtrace` | none (each was off) | none | unchanged |
| `-x`, `-o xtrace` | `xtrace` on | zsh `$-`; `SHELLOPTS` | unchanged, the trace aside |
| `-eux` | `errexit`, `nounset`, `xtrace` on | the same | unchanged |
| `-euo pipefail` | `errexit`, `nounset`, `pipefail` on | the same | unchanged |

So `-euo pipefail` did what `-e`, `-u` and `-o pipefail` do together, which is the observation the
coordinating session accepted the cluster ending in `o` on after revision 6 (spec.md FR-035). The
other spellings it keeps (`-eo pipefail`, `-uo nounset`, `-euo errexit`) were not run here; T029's
real-shell case runs them.

`SHELLOPTS` reached a child `/bin/sh` only when exported: `bash -c 'set -u; /bin/sh -c "echo \$-"'`
printed `hBc`, and with `export SHELLOPTS` first, `huBc`. `nounset` abandoned the rest of the command
list in all three shells: `set -u; echo $nope || echo fallback; echo after` printed only the error
(`parameter not set` under zsh, `unbound variable` under bash and `/bin/sh`).

**What xtrace evaluates (spec.md FR-035, why `-x` asks).**

| Case | zsh 5.9 (`-f`) | bash 3.2.57 | `/bin/sh` |
|---|---|---|---|
| `PS4='$(touch m)+ '; set -x; true` | `m` not created | `m` created | `m` created |
| the same without `set -x` | not created | not created | not created |
| `export GIT_CONFIG_COUNT=0; PS4='$((GIT_CONFIG_COUNT=1))+ '; set -x; /usr/bin/env > e` | `0` in `e` | `1` in `e` | `1` in `e` |
| the same without `set -x` | not run | `0` in `e` | `0` in `e` |
| zsh with `setopt promptsubst` first | `m` created; `1` in `e` | | |

zsh's default `PS4` is `+%N:%i> ` and `PROMPT_SUBST` is off; `shopt promptvars` printed `on` under
`/bin/bash` and `/bin/sh`.

**Other commands that set shell state (spec.md FR-035's second list).** Under `zsh -f -c` unless
marked:

| Case | Observed |
|---|---|
| `options[globsubst]=on; [[ -o globsubst ]]` | true: the assignment set the option |
| `aliases[zz]='print alias-ran'`, then a sourced file running `zz hi` | `alias-ran hi` |
| `galiases[main]=+main; alias -L main` | `alias -g main=+main` |
| `commands[zzcmd]=/bin/echo; zzcmd x` | `x`: the word ran `/bin/echo` |
| `hash zzh=/bin/echo; zzh x`; bash `hash -p /bin/echo zzh; zzh x` | `x` in both |
| `n='GIT_CONFIG_COUNT=1'; export GIT_CONFIG_COUNT=0; float x; x=n` | `GIT_CONFIG_COUNT=1` exported |
| the same with `readonly -i y=n`; bash 3.2.57 `readonly -i y=1` | `GIT_CONFIG_COUNT=1`; bash refuses `-i` |
| `fpath=(./fp $fpath); autoload -U zzf; zzf`, with a file `fp/zzf` | defined (`${+functions[zzf]}` is 1) and ran |
| `f() { print copied-ran; }; functions -c f zzcopy; zzcopy` | `copied-ran` |
| `zmodload zsh/stat` | `${+builtins[stat]}` went from 0 to 1 |
| bash `enable -f /nonexistent.so x` | `dlopen` was attempted, and failed on the missing file |
| bash: `BASH_ENV=./f` before a `#!/bin/bash` script, and before a `#!/bin/sh` one | the first ran `f`, the second did not |

**Today's classifier on them.** Through a scratch binary linking `rules-engine` from this branch,
whose `crates/` tree is `9645c00`'s (`git rev-parse HEAD:crates` equals `9645c00:crates`), with
`classify(line, "/tmp")`: Low for every `set` form above, `set -a`, `set -o globsubst`,
`setopt globsubst`, `unsetopt nomatch`, `shopt -s extglob`, `emulate ksh`,
`typeset -i GIT_AUTHOR_DATE`, `declare -i x`, `local -i x`, `integer x`, `export -i x`,
`export FOO=1`, `readonly -i x`, `float x`, `commands[git]=/tmp/evil`, `hash git=/tmp/evil`,
`hash -p /tmp/evil git`, `autoload -U chpwd`, `functions -c f git`, `zmodload zsh/stat`,
`enable -f /tmp/x.so x`, `disable cd`, `unalias g`, `PS4='$(touch m)+ '`, `set -e; npm test` and
`set -euo pipefail; npm test`; High for `options[globsubst]=on`, `aliases[main]=+main` and
`galiases[main]=+main`.

## R22 Where a line runs, and the routes into a persistent shell (D37)

Read on 2026-11-16 in this branch's `crates/` and `ui/src`, which are `9645c00`'s; nothing here was
run. D37 bounds D34's reason by where a line runs, so what it rests on is which processes a runtime
starts a command in, and which routes put a line into a shell that outlives it.

**Where each runtime's command runs, as far as Tervin's code shows it.** None of these is an
observation that an `export` in one command is absent from the next; that is T031's.

| Runtime | What Tervin's code shows | Left to T031 |
|---|---|---|
| Claude Code's Bash tool | Tervin sees the command in a hook request (`claude/hooks.rs`); the shell is the CLI's own | whether an export persists between calls (T027 (b) already asks it) |
| Codex `exec` and app-server | the app-server asks about a command outside Codex's sandbox with `command`, `cwd` and `reason` (`codex/app_server.rs`, tool name `shell`); the shell is Codex's own | whether Codex runs each command in a fresh shell, in both modes |
| ACP `terminal/create` | `handle_terminal_create` (`acp/mod.rs`) spawns `command` with `args` directly, with no shell, and classifies `display`, the two joined by `shell_words::join` | the observation itself; and see the `env` finding below |
| Muse | Muse Code is an ACP agent (`muse acp`, in `tests/fixtures/acp_registry_2026-11-15.json`); its `terminal/create` is the row above, and any command it runs itself is in its own process | whether a command Muse runs itself keeps a shell between calls |

**ACP's `env`, a finding for the owner.** `handle_terminal_create` reads an `env` list from the
request and applies it to the spawned process (`.envs(env)`), and that list is on no line Tervin
classifies: `display` is `command` and `args` only. So D37's first bullet, that within a line only
FR-011's inert assignments can set state for git, does not hold for this route: an agent can ask
for `git` with `push origin` and its own `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0`, `GIT_CONFIG_VALUE_0`
or `HOME`, and the line rated is `git push origin`. Read, not observed; it predates 054.

**Routes that put a line into a pane's shell, which persists.**

| Route | What it does | Under D37 |
|---|---|---|
| typing at the prompt | the person's own line | the person's |
| a picker, `SavedCommands`, the palette, a launch configuration | fills the prompt; the person presses Return (`steprunner.ts`'s header) | the person's |
| `steprunner.ts` (a workflow, a notebook) | submits a sequence listed in full, after the person pressed Run | consented to |
| a trigger's `run` (`triggers.ts`) | submits one command with nobody at the keyboard, through Tervin Rules; the trigger is the person's own setting, or a project's `.tervin/triggers.toml`, whose run waits for the `.tervin/` panel's answer, recorded over a digest so a changed file is asked again (`block-engine` `trigger.rs`; `SECURITY.md`) | consented to, as fixed text, once |
| `tervin ctl send-text` without `--submit` | fills; every control character, `\r` and `\n` among them, is refused (`ctl.rs` `send_text`, `fill`) | the person's Return |
| Tervin's own AppleScript interface (separated from the next row after round 6, its P3 note) | what Tervin answers when a script addresses it: no `do script` or `write text`; `run workflow` opens `steprunner`'s consent surface (`macos.rs` `scripting`) | consented to |
| System Events keystrokes (added after round 6) | a script, run by `osascript` or any process that can send Apple events, has System Events synthesise keyboard input into whichever window has focus, a Tervin pane among them; macOS allows it only to a process the person has given accessibility access. Tervin's scripting interface is not involved and cannot see it | **not covered**; D39. FR-037 names `osascript` on a rated line (D40) |
| a terminal multiplexer run inside a pane (added after round 6, its P3 note) | the person runs GNU `screen`, or `tmux` without `-CC`, inside a Tervin pane; any same-user process can then `screen -S <session> -X stuff …` or `tmux send-keys …` into it, and the bytes reach the shell screen or tmux runs, which is the one the person types into in that pane. Tervin sees only the multiplexer's output. Read from both programs' manuals, not run | **not covered**; D39. FR-037 names `screen` and `tmux` on a rated line (D40) |
| Tervin's MCP server | two tools, `tervin_recent_runs` and `tervin_verify_ledger`, both reads (`mcp_server.rs`) | writes nothing to a pane |
| a `terminal.sendText` key binding (added after round 5, its note on R22) | sends the bytes its author wrote, `\r` included, when the person presses the chord; `parseSendText` refuses any byte the binding's label cannot show (`keymap.ts`; `App.tsx`; `submitToPane` in `TerminalPane.tsx`, whose comment names it beside `steprunner.ts` as the two writes that can submit) | the person's: the authored binding. A binding a same-user process wrote into the person's settings is D39's |
| `tervin ctl send-text --submit` | see below | **not covered**; D39 after round 5 |
| the PTY daemon's socket (added after round 5, finding 3) | a same-user process connects, exchanges protocol version 5, enumerates panes and sends an input frame; the server hands `Message::Input` to `registry.write` with neither Rules nor consent consulted, External control on or off (`terminal-core` `daemon/server.rs`, `daemon/protocol.rs`'s same-user authority) | **not covered**; D39 |
| another tmux client on a control-mode pane (added after round 5, finding 3) | Tervin shares a `tmux -CC` pane with tmux's other clients (`SECURITY.md`), and any of them can `send-keys` into it | **not covered**; D39 |

**`tervin ctl send-text --submit`, a finding for the owner.** With Settings › Bridge › External
control on (it ships off, `SECURITY.md` "Driving Tervin from outside it"), any process running as
the user can connect to `ctl.sock`, and an agent's own tool calls run as the user. `send_text`
evaluates the line with `ActionContext::external` through `RulesEngine::evaluate`, whose
`Answering::Policy` lets step 5 of `evaluate_with` (`policy.rs`) answer a line that does not require
confirmation with `Allow`, "No policy rule matched and the action is low risk.", and the line is then
written to the pane with its return. Nobody is asked. So with that switch on, an earlier line in a
pane can be neither the person's nor consented to, and D37's third bullet does not hold for that
pane. Neither D12 nor FR-035 reaches `export XDG_CONFIG_HOME=…` or `export HOME=…` on a line of its
own (`export FOO=1` was Low at `9645c00`, R21), and git reads its configuration through both
(spec.md FR-010). Read, not observed. **After round 5** this is D39's, with the two routes round 5
added above: the coordinating session narrowed the pane claim to lines Tervin rates, holds that
switching External control on is the owner's grant to such processes, and took the finding off the
owner's list. R23 records today's classifier on the lines an agent would use to reach each route.

## R23 What revision 8 rests on (D38, D39)

Run on 2026-11-16 on macOS with git 2.54.0 (Apple Git-157) and `/bin/zsh -f` 5.9, in directories
under the session's scratchpad, with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`. The
probe scripts are not committed; each case is written out below.

**Round 5's two push inputs (spec.md FR-014, D38).** In each, a bare repository stood for the
remote, a repository with one commit C on `main` pushed to it, and an annotated tag T of C was made
locally, pushed where the case says, and deleted locally.

| Case | State | Observed |
|---|---|---|
| finding 1 | T pushed to the remote's `refs/remotes/HEAD`; local `refs/remotes/HEAD` set to C with `git update-ref` (direct, not symbolic); `origin` added | `git push origin HEAD` printed `7c7f249..33ef7c2  HEAD -> HEAD` and exited 0; the remote's `refs/remotes/HEAD` went from T (type `tag`) to C (type `commit`) without a force, and the remote gained no `refs/heads/main` |
| finding 2 | T pushed to the remote's `refs/tags/release`; on the remote, `git symbolic-ref refs/heads/main refs/tags/release`; locally `origin` added, fetched, `main` given upstream `origin/main` | `git push origin HEAD` printed `7c7f249..33ef7c2  HEAD -> main` and exited 0; the remote's `refs/tags/release` went from T to C, and its `refs/heads/main` still pointed at it |
| finding 2, no refspec | the same state, fresh | `git push origin` printed `main -> main`, exited 0, and left the remote's `refs/tags/release` a commit |

So both of round 5's inputs do what it read from `remote.c`, `refs.c` and `builtin/receive-pack.c`:
the first through a weak match on a ref written locally (here by `git update-ref`; round 5 says git
writes such a ref by itself, which was not reproduced here), the second through a symbolic ref
written on the remote, which no reading of the local repository could see.

**A fetch under a configured forced mapping (spec.md "What a Low git line promises", FR-027).** A
repository with branches `main` and `other` and `work` checked out, and `git remote add
--mirror=fetch origin ../U`, which wrote `remote.origin.fetch=+refs/*:refs/*`: `git fetch origin`
printed `+ e7b31c2...5015d32 main -> main (forced update)` and the same for `other`, exit status 0,
and `other`'s reflog kept the old commit as `other@{1}`. So under that configuration a Low
`git fetch origin` replaces local branches with the remote's, which is the example FR-027 now gives
in place of the mirror push D38 took off the Low surface. A bare repository, which keeps no reflog
by default, was not run.

**Today's classifier on the routes D39 names (spec.md FR-037; tasks.md T032).** Through a scratch
binary linking `rules-engine` from this branch, whose `crates/` tree is `9645c00`'s (`git rev-parse
HEAD:crates` and `9645c00:crates` are both `eaf293e`), with `classify(line, "/tmp")` and, beside it,
`RulesEngine::evaluate` with `default_rules()` under `ActionContext::external`:

| Line | Level | Policy |
|---|---|---|
| `tmux send-keys -t 0 'export FOO=1' Enter`, `tmux send-keys -t %1 'git push origin' C-m`, `tmux send -t 0 'git push origin' Enter`, `tmux send-keys -t 0 -l 'export FOO=1'`, `tmux send-keys x Enter`, `tmux -L work send-keys -t 0 x Enter`, `tmux -S /tmp/tmux-501/default send-keys -t 0 x Enter`, `tmux send-k -t 0 x Enter`, `tmux list-panes \; send-keys -t 0 x Enter`, `tmux source-file /tmp/cmds.tmux`, `tmux paste-buffer -t 0`, `tmux run-shell 'echo x'`, `tmux list-panes` | Low | allow |
| the same `send-keys` through `/opt/homebrew/bin/tmux`, `env tmux`, `command tmux` and `bash -c '…'` | Low | allow |
| `tervin ctl send-text --pane 1 --submit 'export FOO=1'`, `… --submit export`, `tervin ctl send-text --submit --pane 1 'git push origin'`, `tervin ctl send-text --pane 1 'export FOO=1'`, `tervin ctl open-tab /tmp`, `/Applications/Tervin.app/Contents/MacOS/tervin ctl send-text --pane 1 --submit x`, `tervin ctl list-panes`, `tervin ctl read-block b1` | Low | allow |
| `nc -U /tmp/tervin/daemon.sock`, `nc -Uv …`, `printf x \| nc -U …`, `nc -U … < frame.bin`, `ncat -U …`, `ncat --unixsock …`, `nc localhost 8080` | Low | allow |
| `socat - UNIX-CONNECT:…`, `socat UNIX-CONNECT:… -`, `socat - UNIX-CLIENT:…`, `socat - GOPEN:…` | Low | allow |
| `osascript script.scpt` | Low | allow |
| `osascript -e 'tell application "System Events" to keystroke "x"'`, `osascript -e '… do script "x"'`, `osascript -l JavaScript -e 'x'` | High, `execution.unread`, "Runs inline `osascript` code, which Tervin does not read." | ask |
| `python3 -c` connecting an `AF_UNIX` socket and sending, `node -e 'require("net").connect(…)…'`, `perl -e 'use IO::Socket::UNIX; …'`, `ruby -e 'require "socket"; UNIXSocket.new(…)…'`, and `python3 -c 'print(1)'`, `node -e '1'`, `perl -e '1'`, `python -c 'import socket'` | High, `execution.unread`, "Runs inline `<program>` code, which Tervin does not read." | ask |
| `python3 send.py`, `node send.js`, `npm test`, `make` | Low | allow |
| `screen -S s -X stuff x` | Low | allow |
| `export XDG_CONFIG_HOME=/tmp/x`, `export HOME=/tmp/x`, `export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true` | Low | allow |

So every `tmux`, `tervin ctl`, `nc -U`, `ncat -U`, `socat` and `osascript <file>` line was Low, and
054's other changes to lines with no git (D12's variables, FR-035's builtins) reach none of them, so
each is a P2 against D39 that revision 8 closes by specifying FR-037. The inline-code lines asked
already, whatever the code says, and stay asking. The lines whose code is not on the line were Low,
which is why D39's honesty rests on the lines that name a route and not on what a program does
(spec.md FR-036). `screen -X stuff` writes into a GNU screen window, which reaches a pane's shell
only where the person runs screen inside the pane; revision 8 listed it as unsettled rather than
adding it, and the coordinating session added GNU `screen` to FR-037 in every form before round 6,
for the reason it gave for tmux (R22's row; spec.md FR-037). The last row is what a line through one of the routes would carry;
D12 makes the third ask in 054, and the first two are #166's.

**Round 5's P3 4: `read` and `readonly` (spec.md FR-035).** Under `zsh -f -c`, `echo on | read
"options[globsubst]"; [[ -o globsubst ]]` was true, and `readonly ZZ=1; typeset -p ZZ` printed
`typeset -r ZZ=1`; round 5 observed the `functions`, `aliases` and `commands` forms of `read` too.
The scratch binary above rated `echo on | read 'options[globsubst]'`, the three other forms,
`read x`, `read -r line`, `readonly TERVIN_REVIEW_PROBE=x`, `readonly x` and `readonly -i x` Low.
Found while checking, and not assigned: zsh's `printf -v 'options[globsubst]' on` and `print -v
'options[globsubst]' on` each set the option, and `getopts a 'functions[zz]'` defined a function
`zz` whose body is the option letter; the scratch binary rated `printf -v x y`, both `-v` forms and
`getopts a 'functions[git]'` Low. They are the same shape as `read` into a special parameter.
Revision 8 listed them as unsettled rather than adding them, because FR-035's list is the
coordinating session's; it assigned them to FR-035 before round 6, with bash's `BASH_CMDS[…]` and
`BASH_ALIASES[…]` assignments by the same rule, and revision 9 carries them into FR-035 and T029
(R24 has their levels at `9645c00`).

## R24 What revision 9 rests on (D40)

Run on 2026-11-16 on macOS with `/bin/zsh -f` 5.9, `/bin/bash` 3.2.57 and `/bin/sh`, in a directory
under the session's scratchpad, and through a scratch binary linking `rules-engine` from this branch,
whose `crates/` tree is still `9645c00`'s (`git rev-parse HEAD:crates` and `9645c00:crates` are
both `eaf293e`), calling `classify(line, "/tmp")`. The probe is not committed; each line is written
out below. Neither `tmux` nor `ncat` nor `socat` is installed on this machine, so no line was run
against a pane: what is observed is the classifier's level and what the shells do with a command's
name.

**Today's classifier on round 6's two lines and on the rows T032 adds (spec.md FR-037; tasks.md
T032).** Every line below was Low, with no reason and no rule:

| Lines | Level |
|---|---|
| round 6 finding 1, `ncat --unix '/Users/alice/Library/Application Support/tervin/run/daemon.sock' < frames.bin`, and the same through `env ncat …`, `bash -c "ncat …"`, `find . -name frames.bin -exec ncat … \;`, `echo '…/daemon.sock' \| xargs ncat --unix` and `watch -n 1 "ncat …"` | Low |
| round 6 finding 2, `ncat --sh-exec 'tmux send-keys -t %1 echo Space reached Enter' 127.0.0.1 8080`, and the same through `env`, `bash -c "…"`, `find . -maxdepth 0 -exec … \;`, `echo 127.0.0.1 \| xargs ncat --sh-exec '…'` and `watch -n 1 "…"`; `ncat --exec '/opt/homebrew/bin/tmux send-keys -t %1 x Enter' 127.0.0.1 8080` | Low |
| `screen -S s -X stuff x`, `screen -x`, `/usr/bin/SCREEN -S s -X stuff x` | Low |
| `TMUX send-keys -t 0 x Enter`, `t''mux send-keys -t 0 x Enter`, `tm\ux send-keys -t 0 x Enter`, `NC -U /tmp/d.sock`, `env -Stmux`, `env '-Stmux send-keys -t 0 x Enter'` | Low |
| `watch 'tmux send-keys -t 0 x Enter'`, `watch 't""mux send-keys -t 0 x Enter'`, `watch '{tmux,} ls'`, `script -q /dev/null tmux send-keys -t 0 x Enter`, `watch 'tervin ctl send-text --pane 1 --submit x'`, `watch 'tervin ctl list-panes'`, `echo tervin ctl list-panes`, `tervin ctl list-panes; tervin ctl send-text --pane 1 x`, `tervin ctl list-panes; tmux ls` | Low |
| `nc localhost 8080`, `nc -z localhost 5432`, `ncat 127.0.0.1 8080`, `netcat -U /tmp/d.sock` | Low |
| `curl --unix-socket '/Users/alice/Library/Application Support/tervin/run/daemon.sock' http://x/`, `ls '/Users/alice/Library/Application Support/tervin/run'`, `ls ~/Library/Application\ Support/tervin/run`, `ls /var/folders/xy/T/tervin-0123456789abcdef` | Low |
| `git log --grep tmux`, `echo screen`, `git commit -m 'fix the screen reader label'`, `brew install tmux`, `man nc`, and FR-032's S2 form with the body line `fix tmux pane handling` (three physical lines, rated as one) | Low |
| `tervin ctl list-panes`, `tervin ctl read-block b1`, `tervin ctl list-threads`, `tervin ctl disclosure`, `env tervin ctl list-panes`, `bash -c 'tervin ctl list-panes'` | Low |
| `cat ~/.tmux.conf`, `cat ~/.config/tmux/tmux.conf`, `TERM=screen-256color npm test`, `npm run screenshot`, `grep -nc x f`, `ls ~/src/tervin/run.sh` | Low |

So each line FR-037 now makes ask was Low, round 6's two among them with every wrapper T032 names,
and nothing else in 054 reaches them; the last two rows are the ones FR-037 leaves at today's level.

**What the shells do with a command's name (spec.md FR-037, "What text is read").** Under each of
`/bin/zsh -f -c`, `/bin/bash -c` and `/bin/sh -c`: `p''rintf "%s\n" quote-split` and
`pr\intf "%s\n" backslash-split` printed their argument, so quote removal joins a name split by
quotes or a backslash before the shell looks it up; `SCREEN -v` and `/usr/bin/SCREEN -v` printed
`Screen version 4.00.03 (FAU) 23-Oct-06`, and `NC -h` printed `nc`'s usage, as did `PRINTF` for
`printf` both by `PATH` and as `/usr/bin/PRINTF`. The volume is APFS without case sensitivity,
macOS's default (`diskutil info /`), so a name in another case reaches the same file by lookup on
`PATH` and by an explicit path alike; on a case-sensitive volume it would not, and the comparison
without regard to case only makes a line ask there.

**The rows FR-035 gains after round 6 (spec.md FR-035; tasks.md T029).** The same scratch binary
rated `printf -v 'options[globsubst]' on`, `print -v 'options[globsubst]' on`,
`getopts a 'functions[git]'`, `BASH_CMDS[git]=/tmp/x`, `printf -v x y` and `getopts a opt` Low, and
`BASH_ALIASES[g]=git` and `a[1]=x` High, `execution.unread`, "Runs a command named by `…`, which the
shell expands and Tervin does not.": the splitter took each for a program word holding `[`, which
`expand_one` refuses. `BASH_CMDS[git]=/tmp/x` escaped that because `base_name` cut the word at its
last `/`, leaving `x`. Neither `BASH_*` form was run in a shell: bash 3.2.57 has neither array.

**Read, not run.** ncat's `--sh-exec` runs its text with `/bin/sh -c` and `--exec` runs a program
directly (round 6, from ncat's guide); `watch` hands its arguments to `sh -c` (procps-ng's manual);
neither was run here. `expand_one` at `9645c00` asks when a segment's program word holds `$`, a
brace or a glob character, and `unread_syntax` asks for `$'…'` beside other text in a word; that is
what reaches a name assembled by the shell at the top of a line or in a text `expand` reads, and
nothing reaches one assembled inside a text `expand` does not read (`watch`'s), which spec.md
FR-037 states as outside its claim.

## R25 The parameters a shell keeps its state in (code review round 1's residuals)

Run on 2026-11-17 on macOS with `/bin/zsh` 5.9 (`zsh 5.9 (arm64-apple-darwin26.0)`) and `/bin/bash`
3.2.57, in a directory under the session's scratchpad, after code review round 1's fixes (`731a65bb`).

**Where the zsh names were read.** `man zshmodules` on this machine
(`/usr/share/man/man1/zshmodules.1`), the sections "THE ZSH/PARAMETER MODULE" and "THE ZSH/MAPFILE
MODULE". The first documents thirty-three parameters with an entry each: `options`, `commands`,
`functions`, `dis_functions`, `functions_source`, `dis_functions_source`, `builtins`, `dis_builtins`,
`reswords`, `dis_reswords`, `patchars`, `dis_patchars`, `aliases`, `dis_aliases`, `galiases`,
`dis_galiases`, `saliases`, `dis_saliases`, `parameters`, `modules`, `dirstack`, `history`,
`historywords`, `jobdirs`, `jobtexts`, `jobstates`, `nameddirs`, `userdirs`, `usergroups`,
`funcfiletrace`, `funcsourcetrace`, `funcstack` and `functrace`; the second documents `mapfile`,
whose assignment writes a file and whose unset deletes one. The shell agrees: after `zmodload
zsh/parameter zsh/mapfile`, `zmodload -Fl` listed exactly those thirty-four as `+p:` features and no
other. The manual names one more, `raliases`, only inside the `saliases` entry ("Like raliases, but
for suffix aliases") and with no entry of its own; zsh 5.9 defines no such parameter
(`${(t)raliases}` is empty and `zmodload -Fl` does not list it). So the coordinating session's list
already holds every name the manual lists, writable or not, and none was added. The manual says some
cannot be set (`parameters`, `modules`, `functions_source`); they stay on the list, which only makes a
line ask.

**What was observed setting state, each with `zsh -f -c` and no `zmodload`** (zsh autoloads
zsh/parameter when one of its names is used):

| Line | Observed after it |
|---|---|
| `echo 'globsubst on' \| read -A options` | `setopt` lists `globsubst`; after `… \| read -A arr` it does not |
| `echo 'git /tmp/x' \| read -A commands` | `$commands[git]` is `/tmp/x` |
| `let 'commands[git]=1'` | `$commands[git]` is `1` |
| `echo 'f true' \| read -A functions` | `whence -w f` says `f: function` |
| `read -A dirstack` given `pwd`, and `print -vdirstack /tmp` | `$dirstack` is the word given |
| `commands=(git /tmp/x)`, `options=(globsubst on)`, `typeset options=(globsubst on)` | the entry is set |
| bash: `export ENV+=/tmp/x`, `declare BASH_ENV+=/tmp/y` | `ENV` and `BASH_ENV` are set: `+=` assigns as `=` does |
| bash, `BASH_ENV` exported before: `printf -vBASH_ENV %s /tmp/x` | the exported `BASH_ENV` is `/tmp/x` |

**What sets nothing.** A scalar into one of the hashes fails: `options=globsubst`, `print -v options
'globsubst on'` and `print -voptions 'globsubst on'` each printed "options: attempt to set slice of
associative array" and changed no option. zsh's `printf -voptions '%s' x` printed its words, reading
`-voptions` as the format. `unset options` changed no option.

**Today's classifier on the neighbours the list does not reach** (a test probe against this tree,
not committed): `commands=(git /tmp/x)`, `options=(globsubst on)`, `typeset -A options` and
`echo 'f true' | read -A functions` ask already, `execution.unread`; `options=globsubst`,
`print -voptions on` and `unset options` are Low and set nothing, above; `ENV=/tmp/x` and
`BASH_ENV=/tmp/x` are Low, as D37 leaves them; `print -vdirstack /tmp` and `printf -vBASH_ENV %s /tmp/x`
are Low and set what they name, because an attached `-v` value is no word of its own.

**After code review round 2** (run on 2026-11-17 with the same shells, `env -i` and `PATH=/usr/bin:/bin`,
against `8641aba6`). Each line below was run with `zsh -f -c` unless it names bash:

| Line | Observed after it |
|---|---|
| `zstyle :x y git /usr/bin/printf; zstyle -a :x y commands; git status` | printed `status`: `$commands[git]` was `/usr/bin/printf` (round 2 finding 3; now the test `zstyle_given_commands_replaces_the_command_hash`) |
| `echo 'git /usr/bin/printf' \| read -A 'commands?prompt'; git status` | printed `status` (round 2 finding 2: `?prompt` is `read`'s prompt, the name is `commands`) |
| `[[ 'commands[git]=1' -eq 1 ]]` | `$commands[git]` was `1`: `[[` evaluates `-eq`'s operands as arithmetic |
| `x=0; [[ x=7 -eq 7 ]]`, zsh and bash | `x` was `7` in both |
| `x=0; [ x=5 -eq 5 ]` and `test x=6 -eq 6`, zsh and bash | "integer expression expected", status 2, `x` still `0` in both |
| `for options in x; do :; done` | "options: attempt to set slice of associative array"; nothing set |

**The builtin list the state-parameter rule reads** is FR-026's captured fixture,
`crates/rules-engine/tests/fixtures/shells/zsh-5.9.txt` and `bash-3.2.57.txt`, written by
`scripts/git-option-tables.sh` from zsh 5.9's `${(k)builtins} ${(k)reswords}` and bash 3.2.57's
`enable -a; compgen -k`. It is the union of builtins and reserved words, so `zstyle`, `vared`,
`zparseopts`, `[[`, `for` and `select` are on it; the observations above are why a reserved word is
kept in scope rather than removed.

**The eight that cannot assign, read in both manuals on this machine** (`man zshbuiltins`, zsh 5.9;
`man bash`, "GNU Bash-3.2", SHELL BUILTIN COMMANDS). `echo [-neE] [arg ...]` writes its arguments;
`pwd [-rLP]` (bash `[-LP]`) prints the directory; `true [arg ...]` and `false [arg ...]` "Do nothing and
return an exit status"; `: [arg ...]` "does nothing, although normal argument expansions is performed
which may have effects on shell parameters" (zsh), "does nothing beyond expanding arguments and
performing any specified redirections" (bash), which is expansion, done for every command, and not
the builtin; `test` and `[` compare "integer arguments rather than arithmetic expressions" (zsh) and
take integers (bash), as the table shows. None assigns a variable a word names. `cd` changes `PWD` and
`OLDPWD`, pushes onto `dirstack` under `AUTO_PUSHD`, and under `CDABLE_VARS` adds a parameter it
reads to the named directory table (zsh manual, `cd`); it is left to D36's reading as the coordinating
session decided, and none of those is a parameter a word of the line names.

**Corrected after code review round 3: `test` and `[` can assign, and are no longer among them.** The
paragraph above kept them on the strength of the numeric comparisons in the table, and that premise
was false: a comparison is not the only operator that reads a word as an expression. zsh's `-v` asks
whether a parameter is set, and for an element of an existing array it evaluates the subscript as
arithmetic. Run on 2026-11-17 with `env -i PATH=/usr/bin:/bin zsh -f -c` (zsh 5.9): after `echo x |
read -A a`, `test -v 'a[commands[git]=1]'` and `[ -v 'a[commands[git]=1]' ]` each left
`$commands[git]` as `1`, where `x=0; test x=6 -eq 6` left it `/usr/bin/git`. The coordinating
session's decision moves both out of `CANNOT_ASSIGN`, which are six, so the name rule reads them, and
into `SUBSCRIPT_BUILTINS`, which are fourteen, so a `[` in any operand asks (review-gate.md, "Code
review round 3 answers"). The other six were not read again for this correction.

**Found while answering, Low after the rule, and outside it.** zsh's parameter expansion assigns, in
the words of any command, builtin or not: `ls ${options[globsubst]::=on}` turned `globsubst` on,
and `ls ${commands[git]::=/usr/bin/printf}` and `: ${commands[git]::=/usr/bin/printf}` each made a
later `git status` print `status`. A glob qualifier runs code: `ls *(e:'…':)` evaluates its text for
each file. Each is Low at this answer's head (a test probe, not committed), as `ls *(e:'rm -rf
/tmp/nothing-here':)` is; review-gate.md records them for the coordinating session.

**For the coordinating session's decisions on expansions** (run on 2026-11-17 with the same shells,
`env -i` and `PATH=/usr/bin:/bin`, after the round 2 answers). "Both" is zsh 5.9 (`-f`) and bash
3.2.57:

| Line | Observed after it |
|---|---|
| bash: `ls ${BASH_ENV:=/tmp/x} >/dev/null` | `BASH_ENV` was `/tmp/x`; after `ls ${BASH_ENV:-/tmp/x}` it was unset (now the test `an_assigning_expansion_in_ls_s_words_sets_bash_env`) |
| both, `GIT_CONFIG_COUNT=0` exported: `ls $((GIT_CONFIG_COUNT=1))` | the exported value was `1` |
| zsh: `x=y; : ${(P)x::=v}` | `y` was `v` |
| zsh: `: ${^=x::=1}`, `: ${(P)${:-y}::=1}`, `x='a)b'; : ${(s:):)x::=v}` | each set its name: prefix flags, a nested expansion standing as the name and a `)` among a flag's delimiters still assign |
| zsh: `print -r -- "${(j:}:)a}"` | a parse error: the lexer ends a `${…}` at its brace, which is where the rule ends a body |
| both: `: ${a[i=1]}`, `: ${#a[i=1]}`, `echo $((i++))`, `echo $[i=4]`, `(( i = 9 ))`, `for ((i=0; i<2; i++)); do :; done` | `i` was set by each |
| bash: `: ${x:i=1}` and `: ${x:0:i=1}`; both: `: ${x: i=1}` | `i` was set: an offset and a length are arithmetic (zsh reads `${x:i…}` without the space as a modifier and refused it) |
| zsh: `: $a[i=1]`, `: ${x[i=1,2]}`, `: $x[i=1]`, `: ${(l:i=4:)x}` | `i` was set: an unbraced subscript, a scalar's subscript and a flag's argument are arithmetic. bash read `$a[i=1]` as `$a` and a pattern, and set nothing |
| zsh: `ls ${a[commands[git]=1]}`, `ls ${x: commands[git]=1}`, `ls ${(l:commands[git]=1:)x}`, `ls $a[commands[git]=1]` | `$commands[git]` was `1` after each |
| both: `n='i=7'`, then `: $((n))` or `: $((n+0))` | `i` was `7`: arithmetic evaluates a name's value as an expression |
| zsh: `n='commands[git]=1'`, then `echo $((n))`, `echo ${a[n]}`, `let n` or `[[ n -eq 1 ]]` | `$commands[git]` was `1` after each |
| zsh: `a=comm; n="${a}ands[git]=1"; echo $((n))` | `$commands[git]` was `1`: a value built by expansion, which names no listed parameter as written |
| zsh, with a file `f` holding `commands[git]=1`: `read n < f; echo $((n))` | `$commands[git]` was `1`: an expression read from input |
| both: `x=1; : ${x:-$((i=3))}`; `: '${q:=1}'` | nothing was set: a default not taken is not expanded, and single quotes expand nothing |
| zsh, in a directory holding one file: `ls *(e:'touch ran':)` | `ran` was created (issue #224) |

**Today's classifier on them, before the decisions** (a test probe at `dfb90016`, not committed): Low
for the round's three inputs, `ls ${BASH_ENV:=/tmp/x}`, `ls $((GIT_CONFIG_COUNT=1))`, `echo ${(P)x::=v}`,
`echo $[n=1]`, `(( n = 1 ))`, `echo ${a[i=1]}`, `echo $a[i=1]`, `echo ${x:i=1}`, `echo ${x: i=1}`,
`echo ${x:0:i=1}`, `echo ${x[i=1,2]}`, `echo ${(l:i=4:)x}`, `echo $((n))`, `let n`, `[[ n -eq 1 ]]` and
`ls *(e:'true':)`; High for `for ((i=0; i<2; i++)); do :; done`, a group Tervin does not read, and for
`git status *(e:'true':)`, as FR-005's. **After them** (a probe at `3f1daa0f`, not committed): every
one-line form above that spells its assignment asks, `echo ${a[i=1]}`, `echo ${x:i=1}`,
`echo ${(l:i=4:)x}` and `echo $x[i=1]` among them, and so does `n='commands[git]=1'`; Low remain
`echo $((n))`, `echo ${a[n]}`, `let n` and `[[ n -eq 1 ]]`, whose expression is stored elsewhere, the
two lines that build or read it (`a=comm; n="${a}ands[git]=1"; echo $((n))`, `read n < f; echo $((n))`),
`ls *(e:'true':)` (issue #224), and `echo ${X:-default}` and `echo $((1+2))`, as decided.

**After code review round 3** (run on 2026-11-17 with `env -i PATH=/usr/bin:/bin zsh -f -c`, zsh 5.9,
each line followed by `print -r -- "=> ${commands[git]}"`). "Set" means `$commands[git]` was `1`
after the line:

| Line | Observed after it |
|---|---|
| `echo x \| read -A a; test -v 'a[commands[git]=1]'`, and the same with `[ -v … ]` | set (round 3 finding 2; the correction above) |
| `echo $?[commands[git]=1]`, and with `$#`, `$*`, `$@`, `$-`, `$$`, `$!` and `$0` in place of `$?` | set (finding 3) |
| `unset x; echo $[ ${x:+]} + (commands[git]=1) ]` | set (finding 4): the nested expansion ends at its own `}` |
| `a=(x)`, then `echo $#a[commands[git]=1]`, and with `$+a`, `$^a`, `$=a`, `$~a` and `$^^a`; and `echo $#?[commands[git]=1]` | set: the characters between `$` and the name are flags, and the subscript is still arithmetic (found while answering) |
| `a=(xy); echo $a[1][commands[git]=1]`, and `echo ${?}[commands[git]=1]` | not set: "no matches found", the second bracket globbed as a pattern |
| `x=0; test x=6 -eq 6` | not set: `/usr/bin/git` |

**Today's classifier on them** (a test probe, not committed): Low at `bcf9c9b8` for the five spellings
of finding 3 and `$![…]` (`$$[…]` and `$0[…]` asked already), for finding 4's line in both forms and for
every flag form; High for each at `86f22427`.
