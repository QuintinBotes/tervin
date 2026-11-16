# Feature Specification: A git command is Low only when Tervin has read all of it and found it on a reviewed table

**Feature Branch**: `spec-054-git-allowlist`
**Created**: 2026-11-16 (written against `9645c00`, `origin/v3-p4-models` after the merge of `wave-0-land-what-exists`)
**Status**: Draft. Documents only; no code. The rules engine is a protected area (`CLAUDE.md`), so nothing here is built until the review in [review-gate.md](review-gate.md) has run and its findings are answered.
**Input**: The owner's decision of 2026-11-16, recorded in `docs/superpowers/plans/2026-11-16-r1-review-round7.md`: merge what exists on rounds 5 and 6's evidence that nothing is rated lower than at `c1a352a`, and move the classifier's completeness for git to a new specification in which git is an allowlist. Review rounds 1 to 7 (`docs/superpowers/plans/2026-11-14-r1-review-round1.md` to `2026-11-16-r1-review-round7.md`), the policy plan `docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md`, issues #165 and #166, and git 2.54.0's own source and documentation, read in [research.md](research.md).

## Context

**Why a list of dangerous forms did not converge.** Seven rounds reviewed the classifier's git rules. Each round closed what the last one named and found more destructive forms rated Low: round 5 found three (F1 to F3), round 6 found ten more of the same families (findings 1 to 10 of `2026-11-16-r1-review-round6.md`). The pattern is structural. The current reading (`crates/rules-engine/src/classify.rs`, the `"git"` arm of `expand_one` and the git block of `classify_segment`) says Low for every git line in which no rule found a danger, and git has about 150 subcommands (147 builtins in 2.54.0, [research.md](research.md) R2) whose options are parsed by three different mechanisms, accept unique abbreviations in one of them, take values that can look like options, and read configuration and environment that can change what a plain command does. A denylist has to imagine every one of those; each review imagined more.

**What changes.** The question flips. A git command is Low only when Tervin has read every word of it, found its subcommand on a table, found every option it uses on that subcommand's table as a Low entry, and found its operands in a shape the table accepts. Anything else asks. The table is built from git's own option tables at a pinned version (2.54.0), so it is a finite list a reviewer can check entry by entry, rather than a list of dangers a reviewer has to think of.

**What stays.** The floor: `assess` still returns the higher of the current reading and the frozen reading at `c1a352a` (`crates/rules-engine/legacy/classify_c1a352a.rs`), so no line is rated lower than it was before the hardening. The coverage property: an allow rule covers no line it did not cover at `c1a352a` (`covers_everything_that_runs` in `policy.rs`). The six default ask rules in `policy.rs` (`default_rules`) are unchanged. Guided's sentence stays an `Option`, from the classifier's own reason or the `KNOWN` table, and `KNOWN` gains nothing. Every other program's classification is unchanged; this specification is about git.

**What it costs.** Lines that are Low today will ask: `git checkout main`, `git commit --amend`, `git push origin "$branch"`, `git fetch --prune`, `git gc`, an alias such as `git co`. Some lines that ask today become Low: `GIT_PAGER=cat git log`, `b=x; git switch -c "$b"`. The measured baseline and the estimate are under "Approval fatigue" below; the exact count is a task, because it needs the reader to exist.

## User Scenarios & Testing

### User Story 1 - A git command Tervin has not read entirely asks (Priority: P1)

An agent runs a git command whose subcommand, option, value or shell construct Tervin does not read. The person is asked, and the reason says what Tervin did not read.

**Independent Test**: `crates/rules-engine` unit tests, table-driven, one claim each (named in [tasks.md](tasks.md)). Every round 6 finding 1 to 10 is a row that asks, and must-stay-Low rows sit beside each.

**Acceptance Scenarios**:

1. **Given** `git co main` (an alias), `git frobnicate`, `git $sub`, **Then** each asks, and no allow rule covers the line.
2. **Given** `git reset --har`, `git clone --conf core.sshCommand=x host:repo`, `git push --forc origin main`, **Then** each asks, because no abbreviation is read (FR-007).
3. **Given** `git restore --pathspec-from-file --staged`, **Then** it asks: `--staged` is the value of `--pathspec-from-file`, and restore writes the work tree (FR-008).
4. **Given** `git </dev/null checkout -f -- .`, `git </dev/null push --force origin main`, `git 2>/dev/null branch -D topic`, **Then** each rates as the same line without the redirection does (FR-003).
5. **Given** `: "${x[0]:=--force}"; git push "$x" origin main` (bash) and `: "${x::=--force}"; git push "$x" origin main` (zsh), **Then** each asks (FR-009).
6. **Given** `set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin` and `set -a; GIT_SSH_COMMAND='git -C /project reset --hard; ssh'; git fetch`, **Then** each asks, and the second is as risky as `git -C /project reset --hard` (FR-010).

### User Story 2 - A destructive form is named for what it does (Priority: P1)

**Independent Test**: unit tests, each asserting the level, the rule and the one-sentence reason.

**Acceptance Scenarios**:

1. **Given** `git push origin :main` or `git push origin :refs/tags/v1`, **Then** it asks at the level of `git push --delete` (Critical) with the reason "Deletes branches or tags on the remote."; **given** `git push origin :`, **Then** it is git's matching push and is Low (FR-014).
2. **Given** `git branch -d merged`, `git tag -d v1`, `git symbolic-ref --delete refs/remotes/origin/HEAD`, `git remote prune origin`, `git fetch --prune --prune-tags origin`, **Then** each asks at High (round 6 finding 9; decision D5).
3. **Given** `git reflog expire --all`, `git reflog drop --all`, `git gc`, `git gc --prune`, `git repack --cruft -d --cruft-expiration=now`, `git prune --dry-run --no-dry-run`, **Then** each asks at High (round 6 findings 6 and 10).
4. **Given** `git checkout README.md`, **Then** it asks, and the reason says the line does not say whether it switches branch or overwrites a file (FR-016, D4); **given** `git checkout -`, `git checkout -b topic`, `git checkout main --`, **Then** each is Low.
5. **Given** `git checkout-index -af`, `git read-tree --reset -u HEAD`, `git rebase --abort`, `git rebase --skip`, **Then** each asks (round 6 finding 8).

### User Story 3 - Ordinary work stays quiet, and some of what asks today stops asking (Priority: P1)

**Independent Test**: the ordinary-work fixture (`crates/rules-engine/tests/fixtures/054/ordinary-git.txt`, one line and its expected level per row) and the reviewed list of every corpus line whose level changed (FR-024).

**Acceptance Scenarios**:

1. **Given** `git status`, `git diff --stat main...HEAD`, `git log --oneline -20`, `git add -A`, `git commit -m 'fix the gate'`, `git push -u origin HEAD`, `git fetch origin`, `git switch -c topic`, `git stash pop`, **Then** each is Low, and `git status` keeps its Guided sentence.
2. **Given** `GIT_PAGER=cat git log`, `env GIT_PAGER=cat git log`, `GIT_OPTIONAL_LOCKS=0 git status`, `git -c user.name=x reset HEAD~1`, `b=x; git switch -c "$b"`, **Then** each is Low (D6, D7, D8, FR-009).
3. **Given** `GIT_PAGER=less git log`, `GIT_CONFIG_GLOBAL=/dev/null git commit -m x`, **Then** each asks: neither value is on the inert table (FR-011).

### User Story 4 - Nothing is rated lower than before the hardening, and no allow rule widens (Priority: P1)

**Independent Test**: `no_line_is_rated_below_the_reading_at_c1a352a` over the existing corpus, kept as it is; `a_more_accurate_reading_never_lowers_the_old_one`, kept.

**Acceptance Scenarios**:

1. **Given** any corpus line, **Then** its level is at least the `c1a352a` level, and every allow rule that covers it covered it at `c1a352a`.
2. **Given** `git -C rebase status`, **Then** it stays High: the old reading takes `rebase` for the subcommand, and the floor keeps that.

### Edge Cases

- A git command run by `xargs`, or by `find -exec … {} +`, receives words Tervin does not see: it is not read (FR-017).
- `git` reached through a wrapper (`nice`, `env`, `bash -c`, `command`, `sudo`) is read as it is today, through `expand`; the quoting of each word is carried with it (FR-005).
- A word containing an unquoted `<` or `>` that is not exactly a redirection Tervin knows (`git status>out`) is not read (FR-003).
- A line with no git on it is unchanged, except a line that sets a variable git runs as a program (D12).
- `git` with no subcommand, `git --version`, `git help log`, `git push -h` are Low.

## Requirements

### Functional Requirements: what a git segment is read as

The reader runs on every expanded segment whose program name is `git`, after `expand` has looked through its wrappers. Each requirement says what is read and what happens when it cannot be.

- **FR-001 The verdict has three outcomes.** *Low*: every word was consumed by a Low table entry or a Low operand shape. *A finding*: a recognised destructive form, at its own level with its own reason (the existing findings keep their levels: force push and push deletion Critical, hard reset High, and so on). *Not read*: anything the reader cannot place, at High, recorded as Tervin not having read what runs (FR-021). There is no fourth outcome: a git segment is never Low by default.
- **FR-002 The segment must be parsed.** A segment marked `unparsed` is not read.
- **FR-003 Redirections are removed wherever they stand.** Before the subcommand is looked for, every word that is a redirection operator Tervin knows (`<`, `>`, `>>`, `<<<`, `<<`, `<>`, `>|`, `&>`, `&>>`, each with an optional leading descriptor number, and the forms with `&` and a descriptor such as `2>&1`) is removed together with its target when the target is the next word. A word holding an unquoted `<` or `>` in any other shape is not read. Round 6 finding 3 is the reason: `git </dev/null checkout -f -- .` took `</dev/null` for the subcommand.
- **FR-004 Git's own options are an exact table** (git.c `handle_options`, [research.md](research.md) R3). Low: `-C <path>`, `--git-dir[=]<path>`, `--work-tree[=]<path>`, `--namespace[=]<name>`, `--bare`, `-p`, `--paginate`, `-P`, `--no-pager`, `--no-replace-objects`, `--no-lazy-fetch`, `--literal-pathspecs`, `--glob-pathspecs`, `--noglob-pathspecs`, `--icase-pathspecs`, `--no-optional-locks`, `--no-advice`, `--attr-source[=]<tree-ish>`, `--exec-path` with no value, `--html-path`, `--man-path`, `--info-path`, `--list-cmds=<list>`, `--version`, `-v`, `--help`, `-h`. `-c <key>=<value>`, `-c<key>=<value>` and `--config-env` follow FR-012. `--exec-path=<path>` is not read (git runs its subcommands from there). Any other word before the subcommand is not read.
- **FR-005 Every word carries its quoting.** The reader needs, per word: whether it holds an expansion (`$name`, `${…}`, a lifted substitution's mark, a backtick, arithmetic), whether that expansion is quoted (one word) or unquoted (it can split into several words and be globbed), whether the word begins with an expansion, and whether it holds an unquoted glob or brace character. `shell_words::split` drops this, and a segment built by a wrapper (`child_of`) is re-quoted from unquoted words, which would make `"$x"` look like the literal `'$x'`. So the shapes are computed once from the source text where the segment is first parsed and carried through every wrapper. Where the shapes cannot be computed or do not line up with the words, every word is treated as an unquoted expansion.
- **FR-006 The subcommand is a literal on the table.** The first word after git's own options must hold no expansion, glob or brace, and must be one of the subcommands in FR-019 or FR-020. Anything else is not read: git runs an alias or a program named `git-<name>` for a name it does not have built in (git.c `run_argv`, `handle_alias`, `execv_dashed_external`), and Tervin reads neither (D1).
- **FR-007 Long options are matched exactly.** `--name`, `--name=value` and, where the table lists it, `--no-name`. A long option that is not an exact entry, including a unique prefix git would accept, is not read (D3). git's `log`, `diff`, `show` and the other commands that read revision and diff options do not accept a prefix at all; the commands built on `parse_options` do, with rules for negation, alias groups and ambiguity that this reader does not copy (research R4).
- **FR-008 Values are consumed before anything else is decided.** The table records, for each option, whether it takes no value, a required value (the next word whatever it looks like, or `=value`, or the rest of a short cluster) or an optional value (`=value` or the rest of a short cluster only). The reader walks the words left to right with that knowledge, so `--pathspec-from-file --staged` is one option and its value, and `--staged` never reaches the restore rule. Short clusters are read letter by letter, and a letter that takes a value ends the cluster. `--end-of-options` ends options; `--` ends options and makes every later word a path. Options whose later spelling turns them off (`--dry-run` then `--no-dry-run`, `--staged` then `--no-staged`) are resolved in order, last one wins. Round 6 findings 5 and 6 are the reason.
- **FR-009 A word whose value is not on the line is read only where no value can change the verdict.**
  - In a value position (the value of an option, FR-008), a word whose expansion is entirely quoted is one word of unknown text and is read as the value; an unquoted expansion there is not read, because it can split into a value and further options.
  - In any other position before `--` or `--end-of-options`, a word that begins with an expansion can become any option. It is not read if the subcommand's table holds any option that is not Low, or if the expansion is unquoted and the subcommand's operand shape matters (FR-014 to FR-016). Otherwise it is read as an operand of unknown text: `git add "$file"` and `git status "$dir"` stay Low.
  - After `--` or `--end-of-options` a word cannot be an option, and one that begins with an expansion is read only where the subcommand's operand shape does not matter (a pathspec, yes; a push refspec or checkout's operand, no).
  - A word that holds an expansion after a literal start (`refs/heads/"$b"`) cannot be an option; it is read as an operand whose leading characters are known, provided the expansion is quoted.
  - No assignment on the line is tracked to decide this. Round 5 F1 and round 6 finding 1 were about assignment forms the tracking missed (`${x[0]:=…}`, zsh's `${x::=…}`); a rule that does not depend on where a value came from has no such forms to miss.
- **FR-010 Git reads environment the line may set.** Over the whole line, before any assignment-only segment is dropped, and over every text `expand` splits again (`eval`, `bash -c`, `env -S`, `trap`, a configuration value), Tervin collects every token that names a variable git reads: every name beginning `GIT_`, and `PAGER`, `EDITOR`, `VISUAL`, `SSH_ASKPASS`, `LESS`, `LESSOPEN`, `LESSCLOSE`, `LV`, `HOME`, `XDG_CONFIG_HOME` and `PATH` (research R6). A token counts unless it is a plain read (`$NAME` or `${NAME}` exactly) or sits inside the value of a git option the table marks as free text (`-m`, `--message`, `--trailer`, `--author`). If any counted token is not an assignment on the inert table (FR-011), every git segment on the line is not read. A nameref declaration (`declare -n`, `typeset -n`, `local -n`), an indirect expansion (`${!…}`), or an assignment builtin (`export`, `declare`, `typeset`, `local`, `readonly`, `read`, `printf -v`, `mapfile`, `readarray`, `unset`) given an expanded operand, anywhere on a line that runs git, also makes every git segment on the line not read. `set -a` needs no rule of its own: an assignment to a name git reads already counts whether or not it is exported. Round 6 finding 2 is the reason: `parse_segment` dropped `GIT_CONFIG_COUNT=1 …` before anything looked for it.
- **FR-011 The inert environment table** (D7): `GIT_PAGER=cat`, `GIT_PAGER=`, `PAGER=cat`, `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0`, `GIT_EDITOR=true`, `GIT_EDITOR=:`, `GIT_SEQUENCE_EDITOR=true`, `GIT_SEQUENCE_EDITOR=:`, `GIT_FLUSH=0`, `GIT_FLUSH=1`, `GIT_ADVICE=0`, `GIT_DIR=<literal path>`, `GIT_WORK_TREE=<literal path>` (the same as `--git-dir` and `--work-tree`, which FR-004 reads), and `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_AUTHOR_DATE`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`, `GIT_COMMITTER_DATE` with a literal value. Each is an exact name and an exact value, or a literal with no expansion where the entry says so. `GIT_CONFIG_*` is never inert: `GIT_CONFIG_GLOBAL=/dev/null` removes the person's global configuration, which is where a global hook path, and so a secret scanner, can be set.
- **FR-012 Configuration on the line.** `-c <key>=<value>` before the subcommand, `-c`/`--config` given to `git clone`, and `git config` writes (FR-020) read the key against the inert key table (D8): `user.name`, `user.email`, `color.*`, `column.ui`, `core.quotepath`, `core.autocrlf`, `core.abbrev`, `advice.*`, `init.defaultbranch`, `log.showsignature`, `commit.gpgsign`, `tag.gpgsign`, and `core.pager` or `pager.<command>` only with the value `cat`, `true` or `false`. Keys compare case-insensitively in their section and name, as git does. The key must be literal; the value may hold a quoted expansion only for a key whose value cannot matter (identity and colour keys). Any other key is not read. Where the key is one that runs a program (`git_key_runs_a_program` today), its value is lifted and classified as the command line it is, as now. `--config-env` is never read (its value is in the environment).
- **FR-013 The subcommand's options are an exact table with a class per entry.** Every option git 2.54.0 lists for the subcommand is in the table with one of three classes: *Low*; *a finding* (rule, level, reason); *runs a program* (not read, FR-021). An option git lists that the review has not classified is a finding of the "not read as safe" kind, never Low. The Low entries are in FR-019 and FR-020 and in [research.md](research.md) R8; everything not named Low there is not Low.
- **FR-014 Push and fetch operands.** A remote is a configured remote's name (`[A-Za-z0-9._-]+`, not beginning with `-`) or a URL whose scheme is `https`, `http`, `ssh` or `git`, or the scp-like `[user@]host:path`, in each case with a host that does not begin with `-` (a host
  such as `-oProxyCommand=…` is how an ssh option was once passed through a URL); a
  `<transport>::<address>`, `ext::`, `fd::`, `file://` or a local path is not read (D11). A push refspec is Low when it is `<src>` or `<src>:<dst>` with a non-empty source, no leading `+`, no `*` and no leading `^`, or the lone `:` (git's matching push), or `tag <name>`. A refspec with an empty source (`:main`) is the deletion finding `git.push_delete`, Critical, "Deletes branches or tags on the remote." A leading `+` is `git.force_push`, Critical. A glob or negative refspec is a finding of the "not read as safe" kind. A fetch refspec with a leading `+` moves a local ref whether or not it fast-forwards: High, the branch-overwrite reason.
- **FR-015 Branch, tag and switch operands.** A new branch or tag name is any word (git refuses a name it does not accept); a start point is any revision. `switch` takes one branch.
- **FR-016 `git checkout` with one plain operand asks** (D4). git switches when the word resolves as a revision when the command runs and otherwise overwrites a path of that name from the index (`builtin/checkout.c`, `parse_branchname_arg`, research R5). Nothing on the line says which. Low exceptions: `-` and `@{-N}`, which git reads as a previously checked-out branch (where there is none, only a file literally named `@{-1}` could be overwritten), and `<name> --` with nothing after the `--` (git refuses a non-revision there). `-b <new> [<start>]` and `--detach [<commit>]` are Low. Paths (`--` followed by words, a second operand, `.`, `--pathspec-from-file`, `--ours`, `--theirs`, `-p`) keep today's finding, `git.discard_changes`, High.
- **FR-017 A git command whose words continue elsewhere is not read**: one run by `xargs`, `find -exec`/`-execdir` with `{}` or `+`, or any wrapper that appends words from its input. Today `xargs git push origin` is read as `git push origin`.
- **FR-018 Dry runs.** For `rm` and `clean`, a final dry-run state (FR-008 ordering) makes the line Low whatever else is given, because git writes nothing then (`builtin/rm.c`, `builtin/clean.c`, research R8). No other subcommand's dry run lowers anything: `prune`, `gc`, `repack` and `reflog expire` ask in every form.

### Functional Requirements: the tables

- **FR-019 Read-only subcommands.** Low, with every option in git's table Low except those listed after each:
  - `status`: none.
  - `diff`, `diff-tree`, `diff-index`, `diff-files`, `log`, `show`, `shortlog`, `rev-list`, `range-diff`, `show-branch`, and `stash list` and `stash show` (which hand their options to `log` and `diff`): `--output=<file>` (writes a file: finding `git.writes_file`, High), `--ext-diff`, `--textconv` (run a program named in configuration: not read), `--stdin` (reads revisions or paths Tervin does not see: not read).
  - `grep`: `-O`/`--open-files-in-pager` (runs the program it names, or the pager: not read), `--textconv`, `--ext-grep` (not read).
  - `blame`, `annotate`: `--textconv` (not read).
  - `cat-file`: `--textconv`, `--filters` (not read).
  - `ls-files`, `ls-tree`, `rev-parse`, `describe`, `show-ref`, `for-each-ref`, `merge-base`, `name-rev`, `cherry`, `count-objects`, `check-ignore`, `check-attr`, `check-ref-format`, `var`, `version`, `verify-commit`, `verify-tag`: none.
  - `fsck`: `--lost-found` (writes into the repository: finding, High).
  - `help`: `-w`/`--web`, `-i`/`--info`, `-m`/`--man` (start a viewer named in configuration: not read).
  - `ls-remote`: `--upload-pack`, `--exec` (not read); its remote follows FR-014.
  - `branch`, `tag`, `remote`, `config`, `reflog`, `worktree`, `symbolic-ref` in their listing or reading forms (FR-020).
- **FR-020 Write subcommands with Low forms.** Only the forms named are Low; every other option of the subcommand is a finding or not read.
  - `add` (and `stage`): every option is Low.
  - `commit`: Low except `--amend` (finding `git.amend`, High, "Rewrites commit history.", D9) and `-n`/`--no-verify` (finding `git.skip_hooks`, High, D10).
  - `push`: Low options `-v`, `-q`, `--repo=<remote>`, `--all`, `--branches`, `--tags`, `--follow-tags`, `-n`, `--dry-run`, `--porcelain`, `-u`, `--set-upstream`, `--progress`, `--thin`, `--signed[=…]`, `--atomic`, `-o`/`--push-option <text>`, `-4`, `-6`, `--recurse-submodules=<check|on-demand|only|no>`, `--verify`, and the `--no-` form of each listed option and of `--force`, `--mirror`, `--delete`, `--prune`, `--force-with-lease`. Findings as today: `-f`/`--force` and `--mirror` Critical, `-d`/`--delete` and `--prune` Critical, `--force-with-lease[=…]` and `--force-if-includes` High; `--no-verify` High (D10). `--receive-pack`, `--exec` run a program: not read. Operands FR-014.
  - `fetch`: Low except `-p`/`--prune` and `-P`/`--prune-tags` (finding `git.ref_prune`, High, "Deletes local copies of branches or tags that the remote no longer has."), `-f`/`--force` and `-u`/`--update-head-ok` (branch-overwrite finding, High), `--refmap`, `--stdin`, `--submodule-prefix`, `--recurse-submodules-default` (not read), `--upload-pack` (runs a program: not read). Operands FR-014.
  - `pull`: Low for remote and branch operands with `-q`, `-v`, `--progress`, `--ff`, `--ff-only`, `--no-ff`, `--no-rebase`, `--stat`, `-n`, `--no-stat`, `--summary`, `--compact-summary`, `--log`, `--no-log`, `--squash`, `--no-squash`, `--commit`, `--no-commit`, `-e`, `--edit`, `--no-edit`, `--cleanup=`, `--signoff`, `--verify-signatures`, `--autostash`, `--no-autostash`, `--allow-unrelated-histories`, `--all`, `--append`, `--tags`, `-j`/`--jobs`, `--depth=`, `--deepen=`, `--shallow-since=`, `--shallow-exclude=`, `--unshallow`, `--update-shallow`, `--dry-run`, `--set-upstream`, `-4`, `-6`, `--keep`, `--show-forced-updates`, `-S`/`--gpg-sign`. Findings: `-r`/`--rebase[=…]` (the rebase finding, High, "Rewrites commit history."), `--force`, `-p`/`--prune`, `--no-verify` as for push and fetch. `-s`, `-X`, `--refmap` not read as safe; `--upload-pack` not read.
  - `switch`: Low `<branch>`, `-c`/`--create <new> [<start>]`, `-d`/`--detach`, `--guess`, `--no-guess`, `-t`/`--track[=…]`, `--no-track`, `-q`, `--progress`, `--no-progress`, `--overwrite-ignore`, `--no-overwrite-ignore`, `--ignore-other-worktrees`. Findings as today: `-C`/`--force-create` (branch overwrite), `-f`/`--force`/`--discard-changes` (discard). `-m`/`--merge`, `--conflict`, `--orphan`, `--recurse-submodules` not read as safe.
  - `checkout`: FR-016.
  - `branch`: listing Low (`-a`, `-r`, `-v`, `-vv`, `-q`, `-l`/`--list [<pattern>…]`, `--show-current`, `--contains`, `--no-contains`, `--merged`, `--no-merged`, `--points-at`, `--sort=`, `--format=`, `--column`, `--no-column`, `--color[=]`, `--no-color`, `--abbrev=`, `--no-abbrev`, `-i`, `--omit-empty`); creating Low (`<new> [<start>]` with `-t`/`--track[=]`, `--no-track`, `--create-reflog`); `-u`/`--set-upstream-to=`, `--unset-upstream`, `--edit-description` Low; `-m`/`--move` and `-c`/`--copy` without a force Low (git refuses a name that is taken). Findings: `-d`/`--delete` (`git.branch_delete`, High, "Deletes a branch.", D5), `-D` and a delete with a force (as today), `-f`, `-M`, `-C` (as today). `--recurse-submodules` not read as safe.
  - `tag`: listing Low (`-l`, `--list`, `-n[<num>]`, `--contains`, `--no-contains`, `--merged`, `--no-merged`, `--points-at`, `--sort=`, `--format=`, `--column`, `--color`, `-i`, `--omit-empty`, `-v`/`--verify`); creating Low (`<name> [<commit>]` with `-a`, `-m`, `-F`, `-s`, `-u <key>`, `-e`, `--cleanup=`, `--trailer`, `--create-reflog`). Findings: `-d`/`--delete` (`git.tag_delete`, High, "Deletes a tag."), `-f`/`--force` (`git.tag_overwrite`, High, "Moves a tag that already exists to another commit.").
  - `stash`: bare, `push` and `save` Low with `-p`, `-S`/`--staged`, `-k`/`--keep-index`, `--no-keep-index`, `-q`, `-u`/`--include-untracked`, `-m`/`--message`, `--pathspec-from-file=`, `--pathspec-file-nul` and pathspecs; `-a`/`--all` not read as safe. `list`, `show` FR-019. `apply` and `pop` with `--index`, `-q` and a stash Low. `drop`, `clear` as today (High). `branch`, `store`, `create`, `export`, `import` not read as safe.
  - `restore`: Low only when, after FR-008's ordering, it writes the index alone (`-S`/`--staged` and not `-W`/`--worktree`), with `-s`/`--source=`, `-q`, `--progress`, `--pathspec-from-file=`, `--pathspec-file-nul` and pathspecs. Writing the work tree keeps today's discard finding. `-p`, `--overlay`, `--no-overlay`, `--recurse-submodules`, `--ignore-skip-worktree-bits`, `-m`, `--conflict`, `--ours`, `--theirs`, `--ignore-unmerged` not read as safe.
  - `rm`: Low with `-r`, `--cached`, `-n`/`--dry-run`, `-q`, `--ignore-unmatch`, `--sparse`, `--pathspec-from-file=`, `--pathspec-file-nul`; `-f`/`--force` keeps today's discard finding unless the final state is a dry run (FR-018).
  - `mv`: Low with `-v`, `-n`, `-k`, `--sparse`; `-f`/`--force` finding (`git.mv_overwrite`, High, "Replaces a file that already exists at the destination.").
  - `reset`: Low for `--soft`, `--mixed` (the default), `-q`, `-N`, `--refresh`, `--no-refresh`, `-p`, `--pathspec-from-file=`, `--pathspec-file-nul`, a commit and paths. `--hard` as today; `--merge`, `--keep`, `--recurse-submodules` not read as safe.
  - `merge`: Low for commits with `--ff`, `--no-ff`, `--ff-only`, `--squash`, `--no-squash`, `--commit`, `--no-commit`, `-e`, `--edit`, `--no-edit`, `-m <text>`, `-F <file>`, `--cleanup=`, `--log[=]`, `--no-log`, `--stat`, `-n`, `--no-stat`, `--summary`, `--compact-summary`, `-q`, `-v`, `--progress`, `--signoff`, `-S`, `--verify-signatures`, `--autostash`, `--allow-unrelated-histories`, `--rerere-autoupdate`, `--into-name=`, `--verify`, `--continue`, `--quit`. Findings: `--abort` (`git.resolution_discard`, High, "Discards the changes made while resolving a merge, rebase, cherry-pick or revert in progress."), `--no-verify` (D10). `-s`, `-X`, `--overwrite-ignore` not read as safe.
  - `rebase`: Low only `--continue`, `--quit`, `--edit-todo`, `--show-current-patch`. `--abort` and `--skip` take `git.resolution_discard`. Every other form keeps today's `git.rebase` (High).
  - `cherry-pick`, `revert`: Low for commits with `-e`, `-x` (cherry-pick's own: it records the source commit), `-n`/`--no-commit`, `-s`, `-m`/`--mainline`, `--ff`, `--allow-empty`, `--allow-empty-message`, `--keep-redundant-commits`, `--empty=`, `-S`, `--cleanup=`, `--rerere-autoupdate`, `--continue`, `--quit`. `--abort`, `--skip` take `git.resolution_discard`; `-s`, `-X` not read as safe.
  - `init`: Low with a directory, `-q`, `--bare`, `-b`/`--initial-branch=`, `--object-format=`, `--ref-format=`, `--shared[=]`, `--no-template`. `--template=` gives the repository hooks from a directory: not read. `--separate-git-dir` not read as safe.
  - `clone`: Low for a URL (FR-014) and a directory with `-q`, `-v`, `--progress`, `--depth=`, `--shallow-since=`, `--shallow-exclude=`, `--single-branch`, `--no-single-branch`, `-b`/`--branch`, `--revision=`, `--tags`, `--no-tags`, `--recurse-submodules[=]`, `--shallow-submodules`, `-j`/`--jobs`, `--filter=`, `--also-filter-submodules`, `--sparse`, `-n`/`--no-checkout`, `--bare`, `--mirror`, `-o`/`--origin`, `--reference[-if-able]=`, `--dissociate`, `--ref-format=`, `--remote-submodules`, `--server-option`, `-4`, `-6`, `--reject-shallow`, `-l`/`--local`, `--no-hardlinks`, and `-c`/`--config` with an inert key (FR-012). `-u`/`--upload-pack`, `--template=` not read; `--separate-git-dir`, `-s`/`--shared`, `--bundle-uri` not read as safe.
  - `remote`: Low for no operand, `-v`, `show [-n] <name>`, `get-url [--push] [--all] <name>`, and `add <name> <url>` with `-f`, `-t`, `-m`, `--tags`, `--no-tags`. `add --mirror=…` is a finding (`git.remote_mirror`, High, "Makes later pushes to this remote overwrite and delete what it holds."). `prune` and `remove`/`rm` take `git.ref_prune`. `rename`, `set-url`, `set-head`, `set-branches`, `update` not read as safe.
  - `config`: Low for reading (`get`, `list`, a single key operand, `--get`, `--get-all`, `--get-regexp`, `--get-urlmatch`, `--get-color`, `--get-colorbool`, `-l`/`--list`, `--show-origin`, `--show-scope`, `--name-only`, `-z`, `--type=`, `--default=`, `--includes`, `--no-includes`, `--global`, `--system`, `--local`, `--worktree`, `-f`/`--file <path>`, `--blob=`) and for writing a key on the inert table (`set <key> <value>`, `<key> <value>`). Any other write, `--unset`, `--add`, `--replace-all`, `--rename-section`, `--remove-section`, `edit`, `-e`: finding `git.config_write`, High, "Changes git configuration, which can make later git commands run programs, force or delete where no flag says so."
  - `reflog`: bare, `show` (FR-019 options), `list`, `exists` Low. `expire`, `delete` as today; `drop` takes `git.reflog_expire`; `write` not read as safe.
  - `worktree`: `list` Low; `add <path> [<commit>]` Low with `-b <new>`, `-d`/`--detach`, `--checkout`, `--no-checkout`, `--lock`, `--reason`, `-q`, `--track`, `--no-track`, `--guess-remote`, `--no-guess-remote`. `add -B`, `add -f` as today. `remove` (`git.worktree_remove`, High, "Deletes a worktree's directory, including files git ignores there."), `prune` (`git.ref_prune`), `move`, `repair`, `lock`, `unlock` not read as safe.
  - `symbolic-ref`: reading (`[-q] [--short] [--recurse|--no-recurse] <name>`) Low; setting (two operands) finding `git.symbolic_ref`, High, "Points a symbolic ref such as HEAD at another ref."; `-d`/`--delete` finding `git.symbolic_ref_delete`, High, "Deletes a symbolic ref."
  - Every subcommand: `-h` and `--help` are Low.
  - Every subcommand git has that is not named in FR-019 or FR-020 is not read: `whatchanged` and `pack-redundant` (deprecated, and git lets a configured alias replace a deprecated builtin, `git.c` `run_argv`), `gc`, `prune`, `repack`, `maintenance`, `filter-branch` (keeps its Critical finding), `checkout-index`, `read-tree`, `update-ref` (keeps its High finding), `update-index`, `bisect`, `submodule`, `am`, `apply`, `format-patch`, `notes`, `replace`, `sparse-checkout`, `history`, `bundle`, `archive`, `difftool`, `mergetool`, and every plumbing command.

### Functional Requirements: composition, explanation and evidence

- **FR-021 Not read is the existing unread finding.** Every not-read verdict is recorded where `expand_one` records `execution.unread` today (`Expanded::opaque`), at High, with a reason naming what was not read. So `Expanded::fully_read` is false for that line and `covers_everything_that_runs` does not let an allow rule cover it (D2). A finding (FR-001) is recorded where `classify_segment` records findings today.
- **FR-022 The floor is unchanged.** `assess` returns the higher of the reading with the allowlist and `legacy::classify` on the original line. The allowlist may rate a line lower than the classifier merged on `v3-p4-models` (D6); it can never rate one lower than `c1a352a`.
- **FR-023 The coverage property is unchanged and extended.** `no_line_is_rated_below_the_reading_at_c1a352a` keeps both of its assertions over the same 22,122 lines. Two assertions are added over the same corpus: a git segment rated Low consumed every one of its words through a Low table entry or a Low operand shape (no Low by default); and the set of lines whose level differs from the level recorded for `v3-p4-models` equals the reviewed list (FR-024).
- **FR-024 The change in level is a reviewed list.** Before the reader replaces anything, the level the merged classifier gives every corpus line that runs git is recorded as a fixture. After it, a test fails unless the lines whose level changed, with their old and new levels, are exactly the committed reviewed list. A line lowered relative to `v3-p4-models` is on that list by name, which is how D6 is held to.
- **FR-025 Guided.** `explain.rs` is unchanged in shape: the sentence is the matched rule's reason or a `KNOWN` clause, and `KNOWN` gains nothing. Each new reason is one sentence, names no flag, and is true for every line its rule matches; the not-read reasons say what Tervin did not read and never what the command does. `git push origin :main` and `git branch -d old-work` move from no sentence to their finding's reason, which round 6 finding 4 asked for. `git push`, `git commit -m …`, `git restore --staged src` keep no sentence. Where the floor decided the level, no sentence is drawn (D15), because the old reading's reason can be untrue of the line (`git clean -nd` is a dry run and the old reason says it deletes).
- **FR-026 The tables name their version.** The tables are git 2.54.0's (research R2 to R8), captured by a script from git's own `--git-completion-helper-all` output and `-h` usage plus the hand-parsed revision options in `revision.c`, and held by a test that fails when a table entry is not in the capture or a captured option has no class. Exact matching makes drift safe in both directions: an option a newer git adds is not in the table and asks; an option an older git lacks is refused by that git.
- **FR-027 Documents.** `docs/ARCHITECTURE.md` "Rules" gains a paragraph for the allowlist and names the new module (held by `docs.cratemap.test.ts`); `SECURITY.md` "Known gaps" gains the configuration and cross-line limits below; the doc comments in `explain.rs` and `classify.rs` that describe git are corrected in the same commits as the code.

### What this does not read, stated

Each is a limit of reading a string, and none is a gap left by oversight.

- **Configuration files.** Repository, global and system configuration and their includes: aliases, `push.default`, `remote.<name>.mirror` and `.push`, hooks and `core.hooksPath`, `core.fsmonitor`, `pull.rebase`, `clean.requireForce`, `diff.external`, text conversion drivers. A `git config` write asks (FR-020); a write by any other means (an agent's file edit of `.git/config`) is not tracked. Reading configuration at classification time is the same architectural change as D4's repository read and is decided with it.
- **The environment as it stood before the line.** A variable exported by an earlier line in the same shell is invisible here; D12 covers the GIT_* program variables at the line that sets them, and `PAGER`, `EDITOR` and `VISUAL` stay open.
- **A program named `git` that is not git.** `./git status` is read as git, as `./rm` is read as `rm` today.
- **The shell grammar the splitter does not read** (here-documents, `case`, functions): unchanged; it fails toward asking, and #165 keeps the list.
- **A redirection's own effect.** `git log > notes.txt` truncates `notes.txt`; that is the shell's write and the general classifier's question, not git's.

## Decisions for the owner

Each has a default that the plan and tasks build. None blocks writing the tests.

| # | Decision | Default | Alternative and what it costs |
|---|---|---|---|
| D1 | Level of an unrecognised subcommand, option, value or operand shape | High: it asks | Moderate: drawn amber and not asked, which is not "anything unrecognised asks" |
| D2 | Whether an unrecognised option or unreadable value stops an allow rule covering the line | Yes: recorded as not read (FR-021) | A finding only: a `Program("git")` allow rule covers it. No shipped rule is an allow (`SECURITY.md`) |
| D3 | Abbreviated long options | Ask on any long option that is not an exact entry | Expand unique prefixes against the 2.54.0 table, which means copying `parse-options.c`'s rules for negation, alias groups and ambiguity (research R4) |
| D4 | `git checkout <one plain operand>` | Ask, with `-`, `@{-N}` and `<name> --` Low | Run `git rev-parse --verify --quiet --end-of-options <name>^{commit}` in the line's directory at classification time. The classifier would then depend on: the directory being the repository the line runs in (`-C`, `--git-dir`, `GIT_DIR` followed); the refs not changing between classification and execution, including by an earlier command on the same line; a git process in the gate's blocking path; and the crate spawning a process, which it does not do today (`cwd` "is used only to describe side effects; nothing is read from disk") |
| D5 | `git branch -d` (git checks the branch is merged) | Ask, as round 6 finding 9 asks | Low, the owner's earlier call recorded in `a_literal_discard_or_forced_branch_deletion_asks_at_its_short_form_s_level`; finding 9 then stays open for this one form |
| D6 | A line rated lower than on `v3-p4-models` | Allowed above the `c1a352a` floor, each such line on the reviewed list (FR-024) | A second floor at `v3-p4-models` (a second frozen copy): no relief for `GIT_PAGER=cat git log` and the others |
| D7 | The inert environment table | FR-011 | None inert: every assignment of a name git reads asks |
| D8 | The inert configuration keys | FR-012 | None inert: every `-c` asks, including `-c user.name=x` |
| D9 | `git commit --amend` | Ask, "Rewrites commit history.", as `git rebase` does | Low as today: the amended commit stays in the reflog |
| D10 | `--no-verify` on commit, merge, pull, push and rebase | Ask: it skips the repository's hooks, which is where a secret scanner runs | Low as today |
| D11 | Remote and URL shapes | FR-014 | Configured remote names only: `git clone https://…` asks |
| D12 | A line that sets a GIT_* variable git runs as a program, with no git on it | Ask (`GIT_SSH_COMMAND`, `GIT_SSH`, `GIT_PAGER`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR`, `GIT_EXTERNAL_DIFF`, `GIT_ASKPASS`, `GIT_PROXY_COMMAND`, `GIT_EXEC_PATH`, `GIT_TEMPLATE_DIR`, `GIT_CONFIG*`), unless inert | Leave it: `export GIT_SSH_COMMAND='…'` on one line and `git fetch` on the next are both Low |
| D13 | `$(git merge-base …)` or `$(git rev-parse <rev>)` as a revision of a read-only subcommand | Out of the first version: it asks | In: such a command prints object names or nothing, never a word beginning `-`; the rule would name the exact command forms. Not extended to branch names, which can begin with `+` or `-` (research R7) |
| D14 | `git commit -m "$(cat <<'EOF' … EOF)"`, which asks today | Out of 054: it is a splitter change (a quoted substitution whose body is `cat` of a quoted-delimiter here-document prints that text), reviewed on its own | In 054, as a separate task group under the same review |
| D15 | Guided when the floor decided the level | No sentence | Today's: the old reading's reason, which can be untrue of the line |
| D16 | The first Low table | FR-019 and FR-020 | Read-only subcommands only, write forms after a second measurement |
| D17 | Measuring against real use | The synthetic corpus and the ordinary-work fixture only | The owner runs the harness locally over their own agent history; counts only, nothing committed and nothing sent anywhere |

## Approval fatigue

**Measured on 2026-11-16** (`9645c00`, rustc 1.100.0, `cargo test -p rules-engine --lib no_line_is_rated_below_the_reading_at_c1a352a -- --nocapture`): "22122 lines (2122 from the tests); the old reading raised 79; 16634 allow rules that cover their line now". That is the existing harness and all it reports. It does not report levels per line or per program, so the number of corpus lines that change level under the allowlist **was not measured**: it needs the reader, and T005 to T007 in [tasks.md](tasks.md) build the measurement before the reader replaces anything.

**Estimated, not measured.** About 429 of the 2,122 test literals contain `git ` (a count of string literals in the five source files the corpus reads; it includes literals that are not command lines). Of the 20,000 generated lines, a line has one to three segments, each `git` with probability 3/24, so about 23% (≈4,600) carry at least one git segment. The generated lines draw their arguments from a 52-word vocabulary that is mostly destructive flags, expansions and substitutions, so most of them ask today and will ask after. **The corpus measures the floor's safety, not fatigue**; it is not a sample of what agents type. FR-024's list will say exactly what moved in it, and the ordinary-work fixture (T008) is the fatigue evidence.

**Ordinary lines, today and under the defaults.** Today's level is cited from a test where one asserts it and read from the source otherwise (marked "read"); 054's is the tables above applied by hand.

| Line | `v3-p4-models` | 054 default | Why it moves |
|---|---|---|---|
| `git status`, `git diff --stat main...HEAD`, `git log --oneline -20`, `git show HEAD`, `git add -A`, `git commit -m 'msg'`, `git push -u origin HEAD`, `git fetch origin`, `git pull`, `git switch -c topic`, `git checkout -b topic`, `git stash`, `git stash pop`, `git branch --show-current`, `git rebase --continue`, `git clone https://host/repo` | Low | Low | |
| `git commit -m "$(cat <<'EOF' … EOF)"` | High (read: `unread_syntax`) | High | Not git's rule (D14) |
| `git checkout main` | Low (test) | High | D4 |
| `git commit --amend --no-edit` | Low (read) | High | D9 |
| `git push origin "$branch"` | Low (test) | High | FR-009: the refspec's shape is unknown |
| `git log "$base"..HEAD` | Low (read) | High | FR-009: `log` has `--output` |
| `git diff $(git merge-base main HEAD)` | Low (read) | High | D13 |
| `git commit -m $msg` (unquoted) | Low (read) | High | FR-009 |
| `git fetch --all --prune` | Low (read) | High | Round 6 finding 9 |
| `git pull --rebase` | Low (read) | High | Rewrites, as `git rebase` does |
| `git branch -d merged` | Low (test) | High | D5 |
| `git rebase --abort` | Low (test) | High | Round 6 finding 8 |
| `git worktree remove ../wt`, `git gc` | Low (test) | High | Round 6 finding 10 |
| `git commit --no-verify -m x` | Low (read) | High | D10 |
| `git co main` | Low (read) | High | D1 |
| `git config core.hooksPath /dev/null` | Low (read) | High | FR-020 |
| `git push origin "${branch:-main}"` | High (round 6 P3) | High | FR-009 |
| `GIT_PAGER=cat git log`, `env GIT_PAGER=cat git log` | High (test) | Low | D7 |
| `b=x; git switch -c "$b"` | High (round 6 brief) | Low | FR-009: a quoted value |
| `git -c user.name=x reset HEAD~1` | High (test) | Low | D8 |
| `git rm -n -f x` | High (read) | Low | FR-018 |
| `git add "$file"`, `git commit -m "$msg"`, `GIT_OPTIONAL_LOCKS=0 git status`, `git -C "$dir" status` | Low (read) | Low | FR-009, FR-011 |
| `GIT_CONFIG_GLOBAL=/dev/null git commit -m x` | High (read) | High | FR-011 |

**The lines most likely to newly ask**, in the order an agent's day would meet them (judgement, not a count): `git checkout <branch>`; `git commit --amend`; a variable or substitution in a push refspec or a `log`/`diff` revision; `git fetch --prune`; `git pull --rebase`; `git branch -d`; `git rebase --abort`; personal aliases. **Which could safely be Low, and on what argument:** `git checkout <branch>` only with D4's repository read, since the text cannot decide it; `git commit --amend` if the owner accepts the reflog as recovery (D9); `$(git merge-base …)` and `$(git rev-parse <rev>)` revisions (D13), because their output is an object name; `git fetch --prune` if the owner accepts that it deletes only local copies of what the remote already deleted, against round 6's ref-deletion criterion; `git branch -d` on the earlier call (D5). `git push origin "$branch"` cannot be made safe from the text: a branch can be named `+main` (research R7), and `git push origin HEAD` or `git push -u origin "refs/heads/$branch"` say the same thing in a form that can be read.

## Round 6, #165 and #166

| Finding (round 6) | Example | How 054 answers it |
|---|---|---|
| 1 Assignment targets incompletely tracked | `: "${x[0]:=--force}"; git push "$x" origin main`; zsh `${x::=--force}` | Closed by FR-009: a word beginning with an expansion in an option-capable position is not read where `push` has options that are not Low, whatever assigned it |
| 2 Assignments git consumes implicitly | `set -a; GIT_CONFIG_COUNT=1 …; git push origin`; `set -a; GIT_SSH_COMMAND='…'; git fetch` | Closed by FR-010 (scan before segments are dropped) and FR-012; the lifted `GIT_SSH_COMMAND` value is still classified as the command it is |
| 3 Redirection between git and its subcommand | `git </dev/null checkout -f -- .` | Closed by FR-003 |
| 4 Empty-source push refspecs | `git push origin :main`, `:refs/tags/v1` | Closed by FR-014; `:` stays the matching push; FR-025 gives the deletion its sentence |
| 5 An option value triggers restore's exception | `git restore --pathspec-from-file --staged` | Closed by FR-008 |
| 6 A cancelled dry run | `git prune --dry-run --no-dry-run` | Closed twice: `prune` is never Low (FR-020), and FR-008 resolves toggles in order where a dry run does lower (FR-018) |
| 7 Shortening applied to some options | `git clone --conf core.sshCommand=… host:repo` | Closed by FR-007: no shortening is read anywhere |
| 8 Further work-tree discards | `git checkout README.md`, `git checkout-index -af`, `git read-tree --reset -u HEAD`, `git rebase --abort`/`--skip` | Closed by FR-016 (D4), FR-020 (plumbing not read; resolution discards) |
| 9 Local branch and ref deletions | `git branch -d merged`, `git tag -d v1`, `git symbolic-ref --delete …`, `git remote prune origin`, `git fetch --prune --prune-tags origin` | Closed by FR-020 under D5's default; if D5 takes Low, `branch -d` stays open by decision |
| 10 Expiry and pruning | `git reflog expire --all`, `git reflog drop --all`, `git gc --prune`, `git repack --cruft -d …` | Closed by FR-020: `reflog` writes, `gc`, `repack`, `prune`, `maintenance` are never Low |
| P3 approval fatigue | `git push origin "${branch:-main}"`, `GIT_PAGER=cat git log`, `git commit -m 'set EDITOR'` | `GIT_PAGER=cat` is inert (D7); a message is a free-text value and its words are not counted (FR-010); the push stays asking (above) |
| P3 Guided under a dry run | `git rm -nf README.md` said it discards | Closed: it is Low (FR-018) and gets no sentence |
| P3 `git rebase --cont` asks while `--continue` is Low | | Consistent now: no abbreviation is read anywhere |
| P3 awk string false positive | `awk 'BEGIN { print "system(/" }'` | Not git; stays with #165 |

**#165** (ordinary commands that ask): 054 changes which git lines ask (the table above) and closes none of #165's shell-grammar rows. `VERSION="$(git describe)"` asks because the substitution is quoted, which is D14's question; the issue stays open for its other forms. **#166** (still Low): for git, environment that runs a program is closed on the line by FR-010 and across lines for GIT_* variables by D12; `git submodule foreach` and `git bisect run` ask because neither subcommand is on the table; `git reset --har` asks (FR-007); a variable as an argument asks where it could matter (FR-009). The non-git rows (`busybox`, `setsid`, `watch`, `flock`, `parallel`, `ssh host …`, `vim -c`, `tar --checkpoint-action`, `ssh -o ProxyCommand`, `sed …/e`, `x=-rf; rm $x`, code piped to an interpreter, `PAGER` across lines) stay open in #166.

## Success Criteria

- **SC-001** Every round 6 finding 1 to 10 example asks, each held by a named test.
- **SC-002** `no_line_is_rated_below_the_reading_at_c1a352a` passes unchanged in its two existing assertions, over the same corpus.
- **SC-003** No git segment is Low unless every word was consumed by a Low entry (FR-023), over the whole corpus.
- **SC-004** The list of corpus lines whose level changed from `v3-p4-models` is committed, reviewed by the owner, and held by a test both ways.
- **SC-005** Every row of the ordinary-work fixture rates as the fixture says.
- **SC-006** `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint` and `pnpm typecheck` pass.

## Not claimed

That the allowlist is complete for git versions other than 2.54.0; that a Low git line is harmless under any configuration (configuration is not read); that the approval cost is measured on real use (D17). The review of [review-gate.md](review-gate.md) has not run.
