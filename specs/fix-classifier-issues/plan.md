# Plan: the classifier's open issues

Branch `fix-classifier-issues`, cut from `origin/v3-p4-models` at `12f7222b`. The rules engine is a
protected surface (`CLAUDE.md`), so this plan is reviewed before any code is written.

**Revision 2.** Two runs of round 1 against revision 1 were stopped by OpenAI's filter before they
reported, so neither is a round. What they had checked by then, and this session's own reading, is
answered here: the first reading now adds no segment, child or expansion step anywhere (#165's
expansions move to the second reading, and `if (…)` leaves #165); #165's function bodies and traps
lower only where nothing in them expands later; the second reading reads comments and here-documents
as bash does; and #224, #233/#234, #277, #278, #281 and #166 cover the nearby forms those runs
tried (each named below).

Issues: #152, #165, #166, #224, #233, #234, #276, #277, #278, #279, #280, #281, #282. #269 and #272
are not here: their raise-only fix is held on `fix-classifier-269-272` for the owner, and nothing
below changes how a cluster ending in a value option (`exec -la custom …`) or a redirection written
against a word (`rm</dev/null …`) is read.

Every level below was measured at `12f7222b` with `classify(line, "/Users/dev/proj")`, and every
policy answer with `default_rules()` and `ActionContext::user("/Users/dev/proj")`.

## The two readings

**The first reading is the base's, plus findings.** Its code path changes in two ways only:

1. *A finding is added*: a new rule in `classify_segment` or `classify_pipeline`, a redirection
   rule beside them in `read`, or a new `execution.unread` in `expand` or `expand_one`. None adds a
   segment, a child a wrapper is followed to, a split, or a step of the 256-step expansion budget, so
   every finding the base made is still made, and a new one can only raise the level or make an allow
   rule cover less (`fully_read` is false).
2. *#165 removes its own named reasons* (in #165's commit only, below).

**The second reading is where words are read differently.** Everything that adds a segment, a child,
a split or an expansion step is made only there: a wrapper's table gains an entry (#276), a new
wrapper is followed (#166), `env`'s split string is read from a cluster (#277), comments and
here-documents are read as bash reads them (#282), a variable's literal value replaces its expansion
(#166), and #165's double-quoted substitutions and function bodies are lifted and followed. `Expanded`
gains a `second: bool` read by `expand_one` and `expand_text`, and `split_nested` the same flag.

**`assess` returns the higher of the two whole assessments**, then applies the `c1a352a` floor as now.
Each reading starts with its own 256 steps, so the first reading spends its budget exactly as the base
does. This is the arrangement round 3 of the #269/#272 review confirmed sound ("`assess` takes the
maximum of two complete assessments and then applies the same `c1a352a` floor"), built here
independently of that branch.

**Policy.** An allow rule must cover the second reading too (fully read, every command matching),
which only narrows. A `Program` rule with `Deny` or `RequireApproval` matches when either reading runs
the program, which only holds more back (see #279). `inspect`'s rows stay the first reading's split;
its line is `assess`'s, and its `cross_command_reasons` names both readings' joins.

**Why not edit in place.** Each in-place edit lowers some line. `time --output rm -rf ~` (Critical at
the base) becomes a `time` writing to `rm` that runs `~`. Reading a comment drops the `rm -rf ~` of
`echo hi # ; rm -rf ~`, which zsh runs where `interactivecomments` is off. A lifted substitution spends
budget a later segment needed: `echo "$(true)"; ` followed by 253 `true;` and `env rm -rf ~` leaves
`env`'s child unread and falls from Critical to High.

## Per issue

### #152 "Force push", "Hard reset" and "Git clean" miss `git -C … push --force`, `-uf` and `+refspec`

At the base every line below asks through the classifier ("Force-pushes, overwriting remote
history."), and only `git push --force origin main` matches the "Force push" rule. The rule is what
asks whatever else would answer: a standing grant for the exact text (Workspace or Task scope)
answers a line the rule does not match, so `git -C ../other push --force origin main`, approved once
for the workspace, then runs without asking. `git -C repo reset --hard` and `git -C repo clean -fdx`
miss "Hard reset" and "Git clean" through the same `git\s+<subcommand>` head, so all three change.

| Rule | Base | After |
| --- | --- | --- |
| Force push | `git\s+push\b.*(--force\b\|--mirror\b\|\s-f\b)` | `(?is)git\b.*\spush\b.*(--force\|--mirror\b\|\s-[a-z]*f\|\s['"]?\+[^\s'"])` |
| Hard reset | `git\s+reset\b.*--hard` | `(?is)git\b.*\sreset\b.*--hard` |
| Git clean | `git\s+clean\b.*-[a-zA-Z]*[fdx]` | `(?is)git\b.*\sclean\b.*-[a-z]*[fdx]` |

Now matched, so asked about under a standing grant for the same text: `git -C ../other push --force
origin main`, `git -c user.name=x push --force origin main`, `git push -uf origin main`, `git push
origin +main`, `git push origin '+main'`, `GIT push --force origin main`, `git -C repo reset --hard`,
`git -C repo clean -fdx`, `git clean -X`. Still not matched: `git push -u origin main`, `git -C x
status`, `git push origin main`.

Direction: each new regex matches every text the old one matched (`git\b.*\s` covers `git\s+`, with
`(?s)` where the old `\s+` crossed a newline; `--force` covers `--force\b`; `\s-[a-z]*f` covers
`\s-f\b`; `(?i)` only widens), so a line asked about before is asked about now. Not claimed: what a
regex over the text cannot read (`git -C repo 'push' --force`, `git push "$x"`); the classifier asks
for those, and a grant made for one of them still answers it.

### #280 `gh pr merge` rates Low

First reading, a finding in `classify_segment` for program `gh`, from its words that do not begin with
`-`, in the order written (flags anywhere are skipped, so `gh -R o/r pr merge 1` and `gh pr -R o/r
merge 1` are read alike):

| Words | Level | Reason |
| --- | --- | --- |
| `pr` then `merge` | High | "Merges a pull request on GitHub." |
| `pr` then `close` | High | "Closes a pull request on GitHub." |
| `release` then `delete` | High | "Deletes a release on GitHub." |
| `repo` then `delete` | Critical | "Deletes a repository on GitHub." |
| `api`, with `-X`/`--method` (separate or attached) other than `GET` or `HEAD`, or a field (`-f`, `-F`, `--field`, `--raw-field`, `--input`, separate or attached) and no method | High | "Sends a request that can change something on GitHub." |

Base → after: `gh pr merge 1`, `gh pr merge --admin --delete-branch 1`, `gh -R o/r pr merge 1`, `gh pr
close 1`, `gh api -X DELETE repos/o/r`, `gh api --method=DELETE …`, `gh api repos/o/r/issues -ftitle=x`
Low → High; `gh repo delete o/r --yes` Low → Critical; `gh release delete v1` High → High, the deletion
named first. Unchanged Low: `gh pr view 1`, `gh pr list`, `gh pr create --fill`, `gh api repos/o/r`,
`gh api -X GET repos/o/r`. Over-read: `gh pr merge --help` asks. The levels are this plan's choice for
the owner. `gh</dev/null pr merge 1` stays Low: its program is read as `null`, #272's shape.

### #281 A redirection that truncates a file rates Low

First reading, a finding beside `classify_segment` in `read`, from each segment's text with its
quotes: every unquoted output redirection (`>`, `>>`, `>|`, `&>`, `&>>`, `N>`, `N>>`, and `>&` with a
target that is not a descriptor or `-`), written as a word of its own or against one (`true>./x`), and
its target.

- `/dev/null`, `/dev/stdout`, `/dev/stderr`, `/dev/tty`, `/dev/fd/N`, and a duplication (`2>&1`,
  `>&-`): nothing.
- A target in the directory the line runs in: relative, with no `..` component, not beginning with
  `~`, holding no `$`, backtick or glob character, on a line with no `cd`, `pushd` or `popd`; or
  absolute and under `cwd`. Moderate, "Writes to `out`, emptying it first if it exists." (`>>`:
  "Appends to `out`."). Moderate is `RiskLevel`'s own word for "Writes files or mutates local state
  that Git can recover", and it does not ask.
- Any other target: High, "Writes to `~/.bashrc`, outside the directory this line runs in.", as
  `classify_subject` rates a file write outside the project. A relative target on a line that changes
  directory is one of these (`cd /tmp && true > ./x`), and so is a target held in an expansion.

Base → after: `> out`, `ls > out`, `true>./review-fixture`, `cargo build &> build.log`, `git log >
notes.txt`, `echo hi >> log` Low → Moderate; `echo x > ~/.bashrc`, `echo x > /etc/hosts`, `npm test >
/tmp/out.log 2>&1`, `cmd > "$tmp"`, `cd /tmp && true > ./x` Low → High. Unchanged: `ls > /dev/null`,
`ls 2>&1`, `echo hi >&2`, `make 2>&1 | tee log` (Low; `tee`'s write is not a redirection). The test
`a_redirection_before_the_program_does_not_hide_it` asserts `> out`, `ls > out` and `cargo build &>
build.log` Low; those three move to Moderate. This is the owner's first named option ("a target
outside the project"); the approval it costs is `> /tmp/…` and a target in a variable. Not claimed: a
symbolic link (`true > ./link-out` is placed by its name, as `blast.rs` places paths); `>` inside `[[
… ]]` or arithmetic is over-read as a redirection.

### #224 A zsh glob qualifier that runs code is Low

First reading, a finding in `unread_syntax` (per segment, quotes known), "Has a zsh glob qualifier or
substitution that runs code, which Tervin does not read.", for:

- an unquoted `(` inside a word, not at its start, whose group up to the matching `)` holds `e` or `+`
  (the qualifiers that evaluate text or call a function);
- an unquoted `(` directly after `=`, unless the word before that `=` is a name or `name+` (an array
  assignment): zsh's `=(…)` runs its text, at a word's start or as an assignment's value (`x==(…)`);
- `${~` or `$~` followed by a name, which makes a variable's value a glob pattern, qualifiers and all.

A segment whose program is `[[` is exempt from the first (a regex's group is not a glob there).
Base Low → High: `ls *(e:'touch ran':)`, `ls *(e:'true':)`, `ls *(+f)`, `a=( *(e:'x':) )`, `diff
=(ls) b`, `x==(true)`, `p='*(e:x:)'; ls ${~p}`. Unchanged Low: `ls *(.)`, `ls *(om[1])`, `ls
**/*(.)`, `arr=(one two)`, `arr+=(x)`, `grep -E '(error|warn)' f`, `[[ $b =~ ^(feature|release)/
]]`. Over-read: `ls *(Lk+100)` asks.

### #233, #234 Arithmetic on a value the line sets from text it does not show

First reading, a line-level finding in `expand` beside FR-035's: "Evaluates as arithmetic a variable
this line sets, whose value Tervin did not read." Observed (zsh 5.9, bash 3.2.57): `read n < f; echo
$((n))` with `f` holding `commands[git]=1` set zsh's command hash for `git`, and so did `let n`, `(( n
))`, `${a[n]}` and `[[ n -eq 1 ]]`; under bash, a value read this way whose subscript holds a command
substitution ran that command when `$((n))` evaluated it.

- *Arithmetic contexts*, read from the line's text as FR-035 reads it (quotes or not): the bodies of
  `((…))` (`$((…))` included) and `$[…]`; the subscript of `${name[…]}` and zsh's `$name[…]`; the
  offset and length of `${name:…}` (where the `:` is not followed by `-`, `=`, `?` or `+`); the
  arguments of `let`; the words of a `[[`, `[` or `test` segment holding `-eq`, `-ne`, `-lt`, `-le`,
  `-gt` or `-ge`; and the arguments after a `printf` format holding a numeric conversion (`%d`, `%i`,
  `%o`, `%u`, `%x`, `%X`, `%e`, `%f`, `%g`, `%c`), which zsh evaluates.
- *Names* in them: a run of letters, digits and `_` that begins with a letter or `_`, with or without
  a `$` before it.
- *Set on the line other than to a decimal number*: a word anywhere on the line (an assignment, a
  program word, an argument) that is the name or begins with the name followed by `=`, `+=`, `[` or
  `?` (`read n`, `for n in`, `printf -v n`, `read 'n?prompt'`, `n+=…`, `n[0]=…`), except an assignment
  whose whole value is a decimal integer. And on a line where a shell builtin is given an argument that
  holds an expansion (`read "${slot:-n}"`), every name counts as set.
- A name the line does not set is the shell's state before the line, which stays as D34 has it.

Base Low → High: `a=comm; n="${a}ands[git]=1"; echo $((n))`, `read n < f; echo $((n))`, `read n < f;
(( n ))`, `read n < f; let n`, `read n < f; echo $[n]`, `read n < f; echo ${a[n]}`, `read n < f; [[ n
-eq 1 ]]`, `read n < f; echo ${w:n}`, `read n < f; printf '%d' n`, `read "${slot:-n}" < f; echo
$((n))`, `while read n; do echo $((n+1)); done < f`. Unchanged: `echo $((1+2))`, `x=5; echo $((x+2))`,
`echo $((i+1))` (Low). Not claimed: a variable set on an earlier line (D34).

### #278 `xargs -I` substitutes input into the words the rules read literally

First reading, an `execution.unread` in `expand_one`'s `xargs` arm, "Runs a command whose words `xargs`
fills in from input Tervin has not seen.", when a word of the command holds one of the replacement
strings `xargs` is given: `-I R`, `-IR`, `-J R`, `-JR`, `-i` and `--replace` (or any prefix of it from
`--r`) meaning `{}`, `-iR`, `--replace=R` (and its prefixes), and `I`, `J` or `i` as the first
value-taking letter of a cluster (`-0I R`).

Base Low → High: `printf '%s\n' -rf | xargs -I FLAG rm FLAG ./review-fixture`, `printf '%s\n' merge |
xargs -I VERB gh pr VERB 1`, `xargs -I{} rm {}`, `xargs -i rm {}`, `xargs -J % mv % dir`, `xargs -0I {}
rm {}`, `xargs --repl=FLAG rm FLAG ./x`, `find . -name '*.txt' | xargs -I {} cp {} /tmp/`. The last is
the approval this costs: every command `-I` fills in asks. Unchanged: `xargs rm < list`, `xargs -I X
echo hi` (no word holds `X`).

### #276 A wrapper's long option with a separate value is read as the program

Second reading. The tables gain the long spellings each tool's `getopt_long` takes with a required
value, and any word of at least three characters that is a prefix of one (`--cl` for `--class`), since
`getopt_long` takes a unique prefix and an ambiguous one runs nothing:

| Wrapper | Added |
| --- | --- |
| `time` (GNU) | `--output`, `--format` |
| `ionice` | `--class`, `--classdata`, `--pid`, `-P`, `--pgid`, `-u`, `--uid` |
| `stdbuf` | `--input`, `--output`, `--error` |
| `sudo`, `doas` | `--user`, `--group`, `--close-from`, `--host`, `--prompt`, `--role`, `--type`, `--other-user`, `--chdir`, `-R`, `--chroot`, `-T`, `--command-timeout` |
| `env` | `-L`, `-U` (BSD) |
| `xargs` | `-J`, `-R`, `-S` (BSD), `--max-args`, `--max-procs`, `--max-chars`, `--delimiter`, `--arg-file`, `--process-slot-var` |

Not added: GNU `xargs`'s `--max-lines`, `--replace` and `--eof`, whose value is optional and so only
ever attached (`--max-lines 1 rm` runs `1`). `timeout`, `nice` and `env`'s GNU long options are already
there; `caffeinate` and `exec` have none.

Base → after: `ionice --class 3 rm -rf ~`, `ionice --classdata 3 …`, `stdbuf --output L …`, `stdbuf
--input L …`, `stdbuf --error L …`, `time --output out …`, `time --format x …` Low → Critical;
`xargs --max-args 1 rm -rf < list`, `--max-procs 2`, `--delimiter x`, `--max-chars 9`, `xargs
--arg-file f rm -rf` Low → High (as `xargs rm -rf < list` is). `time --output rm -rf ~` stays
Critical through the first reading. `ionice`, `stdbuf`, GNU `time` and GNU `xargs` are not installed
here, and `sudo` needs credentials; the tables are each tool's documented options, not an observation.
bash's and zsh's `time` keyword takes no long option, so for it the entries only over-read.

### #277 `env -iS 'rm -rf ~'` does not read the string

Second reading. In `env`'s arm, a word that is a cluster or an attached option is read as getopt
reads it: the first of `env`'s value letters (`a`, `C`, `L`, `P`, `S`, `U`, `u`) takes the rest of the
word, or the next word when it is last; when that letter is `S`, the string is read twice, as `-S`'s
already is (shell text, the words after it appended) and as `env`'s own words (`env STRING-WORDS
REST…` followed as a child, so an option inside the string, `-P /bin`, is read as `env` reads it). `--s`
… `--split-string` without `=` take the next word as `--split-string` does. The first reading still
follows `env`'s child as before, and `ENV_OPTION_REASON` stands in both.

Base High → Critical: `env -iS 'rm -rf ~'`, `env -vS 'rm -rf ~'`, `env -iS'rm -rf ~'`, `env --split
'rm -rf ~'`; `env -iS '-P /bin rm -rf ~'` High → Critical. Unchanged: `env -uS 'rm -rf ~'` (High: `u`
takes `S`, and `env` runs a program named `rm -rf ~`), `env -S 'rm -rf ~'` (Critical).

### #282 A quote inside a comment or a here-document body hides the next line

Second reading, in `split_nested`, as bash and `/bin/sh` read the line:

- *A comment* runs from an unquoted `#` at the start of a word (the character before it a blank, `;`,
  `|`, `&`, `(`, `)`, a newline, or none) to the end of its line, and nothing in it is read: no quote
  opens, no substitution, no separator, and a backslash before its newline escapes nothing.
- *A here-document*: after an unquoted `<<` (not `<<<`), its delimiter word is noted with its quotes
  removed; from the next unquoted newline, each line is body until one equal to it (after leading
  tabs, for `<<-`), with several pending delimiters taken in order. A body whose delimiter was quoted
  is text and nothing in it is read; in any other body only `$(…)` and backticks are read, as
  substitutions, since nothing else in it runs.

The first reading is the base's, which reads `#` as a word and every body line as a command, so zsh's
reading where `interactivecomments` is off (`echo hi # ; rm -rf ~` runs its `rm`) and the base's
over-reading of bodies both stand.

Observed: bash 3.2.57 and `/bin/sh` run the second line of `echo hi # it's` / `echo RAN`, and of `echo
hi # x\` / `echo RAN`; bash, `/bin/sh` and `zsh -f` run `echo RAN` after `cat <<'EOF'` / `say it's` /
`EOF`.

Base → after: `echo hi # it's` + `rm -rf ~` Low → Critical; `true;# it's` + `rm -rf ~` Low →
Critical; `echo hi # x\` + `rm -rf ~` Low → Critical; `echo hi # $(printf '` + `rm -rf ~` Low →
Critical; `cat <<'EOF'` / `say it's` / `EOF` / `rm -rf ~` Moderate → Critical, and the same with
`<<EOF`. Unchanged: `echo hi # its` + `rm -rf ~`, `echo hi # ; rm -rf ~` (Critical, the first reading),
`echo '#' it's` + `rm -rf ~` (Moderate: the quote is open in every shell and nothing runs).

### #166 Still Low: wrappers, environment, options that run a program, variables, piped code

Each row separately; a row with no GO is left open in #166.

1. **Wrappers** (second reading): `busybox APPLET …` and `setsid [-cfw] …` are followed to what they
   run; `watch [opts] …` joins its words and reads them as `sh -c` text, or follows them under `-x`
   (`-n`, `--interval`, `-q`, `--equexit`, `-s`, `--shotsdir` take a value); `flock [opts] FILE …`
   follows the command, or reads `-c`/`--command`'s text (`-w`, `--wait`, `--timeout`, `-E`,
   `--conflict-exit-code` take a value); `parallel` asks ("Runs commands `parallel` builds from its
   arguments or its input, which Tervin does not read.") and its command before the first `:::` or
   `::::` is followed with the `:::` values appended; `ssh [opts] HOST CMD …` reads `CMD …` joined as
   the remote shell's text (value options `-B -b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W
   -w`). And in the first reading, `ssh` asks ("Runs a program ssh's configuration names, which Tervin
   does not read.") for `-F FILE` and for `-o` naming `ProxyCommand`, `LocalCommand` or
   `KnownHostsCommand` (`-oKey=v`, `-o Key=v`, `-o 'Key v'`, any case), whose value the second reading
   reads as text. None of busybox, setsid, watch, flock or parallel is installed here; each reading is
   its manual's.
   Base Low → Critical: `busybox rm -rf ~`, `setsid rm -rf ~`, `watch rm -rf ~`, `watch 'rm -rf ~'`,
   `flock /tmp/l rm -rf ~`, `flock /tmp/l -c 'rm -rf ~'`, `parallel rm -rf ::: ~`, `ssh host rm -rf
   ~`, `ssh -o ProxyCommand='rm -rf ~' host`; `ssh -F ./cfg host` Low → High. Unchanged Low: `ssh
   host`, `ssh -N -o ExitOnForwardFailure=yes host` (Tervin's own forward command).
2. **Environment that runs code** (first reading): D12's rule on a line with no git reads every name on
   `GIT_PROGRAM_VARIABLES`, and `MANPAGER`, `BASH_ENV`, `PROMPT_COMMAND` and `PS4`, not only the `GIT_`
   ones; `inert_assignment` decides as before (`PAGER=cat`), and a name off `GIT_` has its own reason,
   "Sets a variable a program runs as code, which Tervin does not read." Base Low → High: `PAGER='rm
   -rf ~' man ls`, `MANPAGER=x man ls`, `EDITOR=x crontab -e`, `export VISUAL=x`, `BASH_ENV=./x bash -c
   true`, `PROMPT_COMMAND=x`. Cost: `PAGER=less man ls` asks. `ENV` is left out: it is a common
   application variable (`ENV=production`), and sh reads it only when interactive.
3. **Options that run a program** (first reading), "Runs a program or script named in an option, which
   Tervin does not read.": `vim`, `vi`, `nvim`, `view`, `ex`, `vimdiff`, `gvim` given `-c`, `--cmd`,
   `-S`, `-s`, `-u` with a value other than `NONE`, `NORC` or `DEFAULTS`, or a `+` word that is not
   `+N` or `+/…`; `tar` given `--checkpoint-action` holding `exec`, `--to-command`,
   `--use-compress-program`, `-I`, `--info-script`, `-F`, `--new-volume-script`, `--rsh-command` or
   `--rmt-command`; `sed`/`gsed` whose script has an `e` command or an `e` flag (an `e` after a
   delimiter, a digit, `$`, a blank, `;` or a flag letter, and before the end, a blank, `;`, `}` or a
   flag letter). Base Low → High: `vim -c '!rm -rf ~'`, `vim +'!rm -rf ~'`, `vim -u ./x.vim`, `tar -cf
   x.tar --checkpoint-action=exec='rm -rf ~' .`, `sed 's/x/rm -rf ~/e' f`, `sed '1e date' f`. Unchanged
   Low: `vim +10 f`, `vim f`, `tar -czf x.tgz src`, `sed 's/a/b/g' f`, `sed -n '/error/p' f`, `sed
   's/x/pie/' f`. macOS `sed` has no `e`; the rule reads every `sed`.
4. **A variable as an argument**: in the second reading, `$name` and `${name}` in a command's words are
   replaced by every literal value the line assigns the name, anywhere on the line, each as words of
   its own (a value holding no `$`, backtick, quote, backslash or glob character). In the first reading,
   `rm` given a word that holds an expansion asks: High, "Deletes a path an expansion names, which
   Tervin did not read." Base → after: `x=-rf; rm $x ~/y` Low → High (as `rm -rf ~/y` is); `x=-rf; rm
   "$x" ~` stays Critical; `x=-delete; false && x=-print; find ./f "$x"` Low → High; `rm "$f"` Low →
   High. Unchanged: `rm -f "$tmp"` (High). Not claimed: a variable set on an earlier line, or set by
   other than a literal, given to a program other than `rm` (`find . "$x"`); D34 has the first.
5. **Code piped to an interpreter** (first reading): `runs_its_input` reads every `INTERPRETERS` member
   as it reads a shell: no inline code (`runs_inline_code`), no module (`-m`), and no script operand
   other than `-`, `/dev/stdin` or `/dev/fd/0`, so it runs its input. Base Low → High: `cat x |
   python3`, `cat x | python3 -i`, `cat x | python3 /dev/stdin`, `echo 'do shell script "x"' |
   osascript`, `cat x | node`. Unchanged Low: `echo '{}' | python3 -m json.tool`, `cat x | python3
   script.py`.
6. `git submodule foreach`, `git bisect run`, `git reset --har`, `GIT_SSH_COMMAND`: already High at the
   base (spec 054). No change.

### #279 Deny and always-ask program rules match only the first reading

Not closed here. Its lines (`rm</dev/null -rf ~`, `exec -la custom rm -rf ~`) need #269/#272's reading,
which is held. What this branch does in its direction: a `Program` rule with `Deny` or
`RequireApproval` matches when either reading runs the program, so a deny rule for `rm` denies
`busybox rm -rf ~` and `ionice --class 3 rm -rf ~`, which only the second reading finds. #279 stays
open, with a comment saying so.

### #165 Ordinary shell that asks: read it, ask only when it is risky (lowers on purpose)

The owner's decision of 2026-11-15: "classify what a function body, a trap, an alias or a
substitution runs, and ask only when that is risky". Its own commit, last, so it can be dropped alone.
Its first-reading change removes only the reasons named below, where the condition holds; what the
shape runs is read in the second reading, so the level is what that reads.

| Shape | Base | After, and the condition |
| --- | --- | --- |
| `NAME() { …; }`, `NAME(){ …`, `NAME () {`, `function NAME {`, `function NAME() {` | High ("Defines a function…") | The body's level, on a line that holds no `$` and no backtick. The second reading follows the body's first command (after `{`) as a control word's; the rest of the body is already split into commands. A body with no expansion runs, whenever and wherever it is called, exactly the words read now, whatever words it is called with. Where the line holds a `$` or a backtick (`"$@"`, `$1`, `${x:--delete}`), what the body runs is decided when it is called, so the reason stays. `f() ( … )` and `f() cmd` still ask. |
| `trap SCRIPT SIGNAL…` | High ("Sets a command to run…") | The script's level (already read by `expand_text`), on a line that holds no `$` and no backtick, for the same reason: a trap's expansions are made when it fires. `trap cleanup EXIT` runs the function `cleanup`, which is the shell's state before the line (D34) or a definition read when it is made (row above). |
| `alias NAME='VALUE'` | High ("Defines an alias…") | Low, for `ls` values only: no option to `alias`, and every value one simple command whose program is `ls`, holding no `$`, backtick, quote, `;`, `\|`, `&`, `<`, `>`, `(` or trailing blank. An alias runs its value with the words that follow it on a later line, which reads as an unknown program, so only a value that reads and writes nothing whatever follows it may stop asking. Every other alias asks as now. |
| `X="$(cmd)"`, `"…\`cmd\`…"` | High ("…inside double quotes…") | The command's level. The first reading drops that reason; the second opens a substitution inside double quotes as the shell does, restoring the quote when it closes, so the command is lifted and read as an unquoted one is. A segment whose text holds `$(` or a backtick stays a row in `inspect` (it is not taken for an assignment the reader alone sees). |
| `IFS=$'\n' read`, `sort -t$'\t'` | High ("Quotes a word with `$'…'`…") | Low, where `$'\n'`, `$'\t'` or `$'\r'`, followed by a blank or the end, is the whole value of an assignment (`NAME=$'\n'`), or the attached value of a short option (`-t$'\t'`) of `sort`, `cut`, `join`, `paste`, `column` or `read`, none of which prints its arguments. A whitespace character spells no program, option or path. Every other `$'…'`, `$'\0'` beside anything among them, still asks. |

Lowered, base → after: `f() { echo hi; }` High → Low; `function f { echo hi; }` High → Low; `trap
cleanup EXIT` High → Low; `trap 'echo done' EXIT` High → Low; `alias ll='ls -la'` High → Low;
`X="$(ls)"` High → Low; `IFS=$'\n' read -r line` High → Low; `sort -t$'\t' -k2 file` High → Low. The
`c1a352a` reading rates each of these Low (measured), so the floor does not hold them up. Raised:
`f() { rm -rf ~; }` High → Critical; `echo "$(rm -rf ~)"` High → Critical. Still asking: `f() { find .
"${action:--delete}"; }`, `trap 'rm -f "$tmp"' EXIT`, `trap 'find . "$op"' EXIT; op=-delete`, `alias
x=rm`, `printf %s -rf$'\n' x | xargs rm`.

A lowering removes only its own shape's reason. A line that also holds a gap present at the base
without the shape keeps that gap: `X="$(printf -- -x)"; find . "$X"` is Low after, as `X=y; find .
"$X"` is Low at the base (#166 row 4). The lowered shape itself runs only what is read.

Not lowered, and why: `VERSION="$(git describe)"` (the substitution is read, and FR-005 still asks for
a git segment on a line holding `$`); `if (cd x && make); then` (reading it would change the first
reading's split, and the owner's four shapes do not include it); `case` (the splitter would have to
stop reading `|` in a pattern as a pipe); `awk -f file` (the program is in a file Tervin does not
read); awk with `/` inside brackets (two awks read it two ways); `find … -exec {} \;` (the program is
the input). Allow coverage widens only for the lowered shapes, never past what it was at `c1a352a`,
which `no_line_is_rated_below_the_reading_at_c1a352a` holds.

## How it is checked

1. **The corpus, before and after.** Every line of `tests/fixtures/054/corpus.txt`, `added_cases()`
   and this plan's probe lines (each issue's lines and their neighbours) is classified at `12f7222b`
   and on the branch with a temporary recorder that is not committed; every line whose level moved is
   listed with its direction. Measured with every commit but #165's (no line may be lower) and again
   with #165's (every lowered line is one of #165's shapes).
2. `no_line_is_rated_below_the_reading_at_c1a352a` (the floor, and allow coverage against
   `c1a352a`) passes.
3. `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`: `changed.tsv` gains the
   corpus git lines this branch moves (#281's `> out` lines among them), each with its direction.
4. `the_first_reading_stands_beside_the_second`: `time --output rm -rf ~` and `echo hi # ; rm -rf ~`
   stay Critical, and so does `env rm -rf ~` after 253 `true;` and one `echo "$(true)";`.
5. `nice -n 10 cargo test -p rules-engine`, the tervin-app tests that classify, clippy and fmt.

## Tests (each issue's lines watched failing first)

`policy.rs`: `the_force_push_rule_sees_through_git_s_own_options_and_short_clusters`,
`the_hard_reset_and_clean_rules_see_through_git_s_own_options` (each under a standing workspace grant
for the same text), `a_deny_rule_naming_a_program_holds_back_what_the_second_reading_runs`.
`classify.rs`: `merging_closing_or_deleting_on_github_asks`,
`a_redirection_that_writes_a_file_is_not_read_only_and_asks_outside_this_directory`,
`a_zsh_glob_qualifier_or_process_substitution_that_runs_code_asks`,
`arithmetic_on_a_variable_the_line_sets_from_text_it_does_not_show_asks`,
`xargs_filling_in_a_command_s_words_from_input_asks`,
`a_wrapper_s_long_option_with_a_separate_value_does_not_hide_the_program`,
`env_given_s_inside_a_cluster_reads_the_string_it_splits`,
`a_quote_in_a_comment_or_a_here_document_body_does_not_hide_the_next_line`,
`wrappers_tervin_did_not_follow_reach_the_command_they_run`,
`a_variable_a_program_runs_as_code_asks_where_it_is_set`, `an_option_that_runs_a_program_asks`,
`a_variable_set_on_the_line_is_read_where_it_is_expanded`, `code_piped_to_an_interpreter_asks`,
`the_first_reading_stands_beside_the_second`,
`a_function_body_a_trap_an_alias_or_a_substitution_asks_only_for_what_it_runs` (#165). The existing
assertions that a #165 shape asks (`trap cleanup EXIT`, `alias ll='ls -la'` in
`what_the_shell_defines_or_expands_before_it_runs_is_asked_about`) move to the Low list in #165's
commit, and the three `> out` assertions of `a_redirection_before_the_program_does_not_hide_it` move
to Moderate in #281's.

## Not claimed

- #269 and #272's shapes, and #279's lines, which need them.
- A variable set on an earlier line, as an argument, a pager or an arithmetic value (D34).
- What `tee`, `cp`, `dd of=` or an editor writes; #281 reads redirections only, by name.
- Shells other than zsh 5.9, bash 3.2.57 and `/bin/sh`; GNU and BSD tools not installed here, whose
  tables are read from their manuals.
- `inspect`'s rows are the first reading's split; where the second reading decides a line, its reasons
  are in the line's reasons and in that command's row.
