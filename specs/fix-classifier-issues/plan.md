# Plan: the classifier's open issues

Branch `fix-classifier-issues`, cut from `origin/v3-p4-models` at `12f7222b`. The rules engine is a
protected surface (`CLAUDE.md`), so this plan is reviewed before any code is written.

Issues: #152, #165, #166, #224, #233, #234, #276, #277, #278, #279, #280, #281, #282. #269 and #272
are not here: their raise-only fix is held on `fix-classifier-269-272` for the owner, and nothing
below changes how a cluster ending in a value option (`exec -la custom …`) or a redirection written
against a word (`rm</dev/null …`) is read.

Every level below was measured at `12f7222b` with `classify(line, "/Users/dev/proj")`, and every
policy answer with `default_rules()` and `ActionContext::user("/Users/dev/proj")`.

## Two rules for every change but #165's

**Raise-only.** No line may rate lower than it does at `12f7222b`. Each change below is one of two
kinds, and each kind is raise-only by construction; the measurement in "How it is checked" is the
second check.

1. **A finding added to the reading.** A new rule in `classify_segment` or `classify_pipeline`, or a
   new `execution.unread` in `expand` or `expand_one`, that changes no segment, no child a wrapper is
   followed to, and no step of the expansion budget. A finding can only raise a line's level, and an
   unread finding can only make an allow rule cover less (`fully_read` is false). #152 is the policy
   form of this: an always-ask rule that matches more lines.

2. **A second reading beside the first.** Where a fix has to read a line's words differently (a
   wrapper's table gains an entry, a new wrapper is followed, the splitter reads a comment), the
   change is made in a second reading only, and the first is left as it is at `12f7222b`, code path,
   budget and all. `assess` returns the higher of the two whole assessments, then applies the
   `c1a352a` floor as now. This is the arrangement round 3 of the #269/#272 review confirmed sound
   ("`assess` takes the maximum of two complete assessments and then applies the same `c1a352a`
   floor"), built here independently of that branch: `Expanded` gains a `second: bool`, read by
   `expand_one` and `expand_text`, and `split_nested` gains the same flag. Each reading starts with
   its own 256 steps, so a line near the budget is read by the first reading exactly as before.

   An allow rule must now cover the second reading too (fully read, every command matching), which
   only narrows. A deny or always-ask rule naming a program matches when either reading runs it, which
   only holds more back (the class #279 describes; see #279 below).

**Why a second reading rather than an edit in place.** Each in-place edit can lower a line. Adding
`--output` to `time`'s table makes `time --output rm -rf ~` (Critical at the base: `rm -rf ~` is read)
a `time` writing to a file called `rm` that runs `~`, Low. Reading a comment as a comment drops the
`rm -rf ~` from `echo hi # ; rm -rf ~`, which zsh runs where `interactivecomments` is off (an
interactive zsh's default). Following a new wrapper spends budget a later segment needed: with 254
`true;` segments before it, `busybox x; …; env rm -rf ~` leaves `env`'s child unread and the line
falls from Critical to High. A second reading keeps each of these at its base level.

## Per issue

### #152 "Force push", "Hard reset" and "Git clean" miss `git -C … push --force`, `-uf` and `+refspec`

At the base every line below asks through the classifier ("Force-pushes, overwriting remote
history."), and only `git push --force origin main` matches the "Force push" rule. The rule is what
asks whatever else would answer: a standing grant for the exact text (Workspace or Task scope)
answers a line the rule does not match, so `git -C ../other push --force origin main`, approved once
for the workspace, then runs without asking. `git -C repo reset --hard` and `git -C repo clean -fdx`
miss "Hard reset" and "Git clean" the same way, through the `git\s+<subcommand>` head all three
regexes share, so all three are changed.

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
`\s-f\b`; `(?i)` only widens), so a line asked about before is asked about now, and a grant answers
fewer lines. Not claimed: what a regex over the text cannot read (`git push "$x"` with `x=-f`, an
alias); the classifier asks for those, and a grant made for one still answers it.

### #280 `gh pr merge` rates Low

A finding in `classify_segment` for program `gh`, from its words that do not begin with `-`, in the
order written (cobra takes flags anywhere, so they are skipped rather than read):

| Words | Level | Rule |
| --- | --- | --- |
| `pr` then `merge` | High | `remote.change` "Merges a pull request on GitHub." |
| `pr` then `close` | High | `remote.change` "Closes a pull request on GitHub." |
| `release` then `delete` | High | `remote.delete` "Deletes a release on GitHub." |
| `repo` then `delete` | Critical | `remote.delete` "Deletes a repository on GitHub." |
| `api`, with `-X`/`--method` other than `GET` or `HEAD`, or a field (`-f`, `-F`, `--field`, `--raw-field`, `--input`) and no method | High | `remote.change` "Sends a request that can change something on GitHub." |

Base → after: `gh pr merge 1`, `gh pr merge --admin --delete-branch 1`, `gh pr close 1`, `gh api -X
DELETE repos/o/r`, `gh api --method DELETE …`, `gh api repos/o/r/issues -f title=x` Low → High; `gh repo
delete o/r --yes` Low → Critical; `gh release delete v1` High (as a publish) → High, with the deletion
named first. Unchanged Low: `gh pr view 1`, `gh pr list`, `gh pr create --fill`, `gh api
repos/o/r`. The levels are this plan's choice for the owner: a merge or a close changes a shared
repository and asks; deleting a repository cannot be undone. `gh</dev/null pr merge 1` stays Low: its
program is read as `null`, which is #272's shape.

### #281 A redirection that truncates a file rates Low

A finding in `classify_segment`, read from the segment's text with its quotes: each unquoted output
redirection (`>`, `>>`, `>|`, `&>`, `&>>`, `N>`, `N>>`, and `>&` with a target that is not a
descriptor or `-`), written as a word of its own or against one (`true>./x`), and its target.

- `/dev/null`, `/dev/stdout`, `/dev/stderr`, `/dev/tty` and `/dev/fd/N`, and a duplication (`2>&1`,
  `>&-`): nothing.
- A target inside the directory the line runs in (relative, with no `..` component, not beginning with
  `~`, holding no `$`, backtick or glob character; or absolute and under `cwd`): Moderate,
  `filesystem.write`, "Writes to `out`, emptying it first if it exists." (`>>`: "Appends to `out`.").
  Moderate is `RiskLevel`'s own word for "Writes files or mutates local state that Git can recover",
  and it does not ask.
- Any other target, an expansion included: High, `filesystem.write.outside`, "Writes to `~/.bashrc`,
  outside the directory this line runs in.", as `classify_subject` rates a file write outside the
  project.

Base → after: `> out`, `ls > out`, `true>./review-fixture`, `cargo build &> build.log`, `git log >
notes.txt`, `echo hi >> log` Low → Moderate; `echo x > ~/.bashrc`, `echo x > /etc/hosts`, `npm test >
/tmp/out.log 2>&1`, `cmd > "$tmp"` Low → High. Unchanged: `ls > /dev/null`, `ls 2>&1`, `make 2>&1 |
tee log` (Low: `tee`'s write is not a redirection, below). The test
`a_redirection_before_the_program_does_not_hide_it` asserts `> out`, `ls > out` and `cargo build &>
build.log` Low; those three assertions move to Moderate. This is the owner's first named option ("a
target outside the project"); the approval it costs is `> /tmp/…` and a target held in a variable,
which ask. Over-read, stated: `>` inside `[[ … ]]` or arithmetic is read as a redirection (`(( x > 5
))` is Moderate).

### #224 A zsh glob qualifier that runs code is Low

A finding in `unread_syntax` (per segment, quotes known): an unquoted `(` inside a word, not at its
start, whose group up to the matching `)` holds `e` or `+` (zsh's qualifiers that evaluate text or
call a function), or a word that begins `=(` (zsh's process substitution, which runs its text). An
array assignment's `name=(` and `name+=(` are not such a word. Reason: "Has a zsh glob qualifier or
substitution that runs code, which Tervin does not read."

Base Low → High: `ls *(e:'touch ran':)`, `ls *(e:'true':)`, `ls *(+f)`, `a=( *(e:'x':) )`, `diff =(ls) b`.
Unchanged Low: `ls *(.)`, `ls *(om[1])`, `ls **/*(.)`, `arr=(one two)`, `grep -E '(error|warn)' f`.
Over-read: `ls *(Lk+100)` asks.

### #233, #234 Arithmetic on a value the line sets from text it does not show

A line-level finding in `expand`, beside FR-035's: an arithmetic context names a variable that the
same line sets other than to a decimal number. Observed (zsh 5.9, bash 3.2.57, this machine): `read n <
f; echo $((n))` with `f` holding `commands[git]=1` set zsh's command hash for `git`, and so did `let
n`, `(( n ))`, `${a[n]}` and `[[ n -eq 1 ]]`; under bash 3.2.57, a value read this way whose subscript
holds a command substitution ran that command when `$((n))` evaluated it.

- *Arithmetic contexts*, read from the line's text as FR-035 reads it: the bodies of `((…))`
  (`$((…))` included) and `$[…]`, the subscript of `${name[…]}` and zsh's `$name[…]`, the arguments of
  `let`, and the words of a `[[`, `[` or `test` segment that holds `-eq`, `-ne`, `-lt`, `-le`, `-gt`
  or `-ge`. *Names* in them: a run of letters, digits and `_` beginning with a letter or `_`, with or
  without a `$` before it.
- *Set other than to a number*: an assignment of the name (before a program, alone, or as an argument
  `name=…` of `export`, `local` and the rest) whose value is not a decimal integer, or the name as a
  whole argument word of any command on the line (`read n`, `for n in`, `getopts … n`, `printf -v
  n`, `mapfile n`, `select n`).
- A name the line does not set is the shell's state before the line, which stays as D34 has it.

Reason: "Evaluates as arithmetic a variable this line sets, whose value Tervin did not read." Base
Low → High: `a=comm; n="${a}ands[git]=1"; echo $((n))`, `read n < f; echo $((n))`, `read n < f; ((
n ))`, `read n < f; let n`, `read n < f; echo $[n]`, `read n < f; echo ${a[n]}`, `read n < f; [[ n
-eq 1 ]]`, `while read n; do echo $((n+1)); done < f`. Unchanged: `echo $((1+2))`, `x=5; echo
$((x+2))`, `echo $((i+1))` (Low). Not claimed: a variable set on an earlier line (D34), and `${x:n}`
offsets.

### #278 `xargs -I` substitutes input into the words the rules read literally

An `execution.unread` in `expand_one`'s `xargs` arm: the replacement strings `xargs` is given
(`-I R`, `-IR`, `-J R`, `-JR`, `-i` and `--replace` meaning `{}`, `-iR`, `--replace=R`, and the same
letters as the last of a cluster, `-0I R`), and a word of the command after them that holds one.
Reason: "Runs a command whose words `xargs` fills in from input Tervin has not seen." No segment or
child changes.

Base Low → High: `printf '%s\n' -rf | xargs -I FLAG rm FLAG ./review-fixture`, `printf '%s\n' merge |
xargs -I VERB gh pr VERB 1`, `xargs -I{} rm {}`, `xargs -i rm {}`, `xargs -J % mv % dir`, `find . -name
'*.txt' | xargs -I {} cp {} /tmp/`. The last is the approval this costs: every `-I` command asks.
Unchanged: `xargs rm < list` (Low), `xargs -I X echo hi` (no word holds `X`; Low).

### #276 A wrapper's long option with a separate value is read as the program

Second reading only. The tables gain the long spellings each tool's `getopt_long` takes with a
required value, and a word that is a prefix of one (`--cl` for `--class`), since `getopt_long`
accepts a unique prefix and an ambiguous one runs nothing:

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
here, and `sudo` needs credentials; the tables are each tool's documented `getopt_long` options, not
an observation. bash's and zsh's `time` keyword takes no long option, so for it the entries only
over-read.

### #277 `env -iS 'rm -rf ~'` does not read the string

Second reading only. In `env`'s arm, a word that is a cluster or an attached option, read as getopt
reads it: the first of `env`'s value letters (`a`, `C`, `L`, `P`, `S`, `U`, `u`) takes the rest of the
word, or the next word when it is last; when that letter is `S`, the string is expanded as `-S`'s
already is (the words after it appended). `--s`, `--sp` … `--split-string` without `=` take the next
word as `--split-string` does. The first reading still follows `env`'s child as before, and
`ENV_OPTION_REASON` stands in both.

Base High → Critical: `env -iS 'rm -rf ~'`, `env -vS 'rm -rf ~'`, `env -iS'rm -rf ~'`, `env -Srm\ -rf\
~`, `env --split 'rm -rf ~'`. Unchanged: `env -uS 'rm -rf ~'` (High: `u` takes `S`, and `env` runs a
program named `rm -rf ~`), `env -S 'rm -rf ~'` (Critical).

### #282 A quote inside a comment or a here-document body hides the next line

Second reading only, in `split_nested`. Two regions in which a quote does not open:

- *A comment*: from an unquoted `#` at the start of a word (the buffer empty or ending in a blank) to
  the end of its line, with a backslash there not escaping the newline. Everything else in the region
  is read as before, separators and substitutions included, which is zsh's reading where `#` is a
  word (`interactivecomments` off), so `echo hi # ; rm -rf ~` still reads its `rm`.
- *A here-document body*: after an unquoted `<<` (not `<<<`) the delimiter word is noted, its quotes
  removed, and from the next unquoted newline each line is a body line until one equal to it (after
  leading tabs, for `<<-`); several pending delimiters are taken in order. The body is still split
  into commands as now (a substitution in an unquoted body runs, and the base reads every body line as
  a command).

Observed: bash 3.2.57 and `/bin/sh` run the second line of `echo hi # it's` / `echo RAN`, and of
`echo hi # x\` / `echo RAN`; bash, `/bin/sh` and `zsh -f` run `echo RAN` after `cat <<'EOF'` /
`say it's` / `EOF`.

Base → after: `echo hi # it's` + `rm -rf ~` Low → Critical; `echo hi # x\` + `rm -rf ~` Low →
Critical; `cat <<'EOF'` / `say it's` / `EOF` / `rm -rf ~` Moderate → Critical, and the same with
`<<EOF`. Unchanged: `echo hi # its` + `rm -rf ~` (Critical), `echo '#' it's` + `rm -rf ~` (Moderate:
the quote is open in every shell and nothing runs), `cat <<'EOF' > notes.md` with an apostrophe in its
body and nothing after (the body's lines read as before).

### #166 Still Low: wrappers, environment, options that run a program, variables, piped code

Each row separately; a row with no GO is left open in #166.

1. **Wrappers** (second reading): `busybox APPLET …` and `setsid [-cfw] …` are followed to what they
   run; `watch [opts] …` joins its words and reads them as `sh -c` text, or follows them with `-x`
   (`-n`, `--interval`, `-q`, `--equexit`, `-s`, `--shotsdir` take a value); `flock [opts] FILE …`
   follows the command, or reads `-c`/`--command`'s text (`-w`, `--wait`, `--timeout`, `-E`,
   `--conflict-exit-code` take a value); `parallel` asks (`execution.unread`, "Runs commands
   `parallel` builds from its arguments or its input, which Tervin does not read.") and its command
   before the first `:::`/`::::` is followed with the `:::` values appended; `ssh [opts] HOST CMD …`
   reads `CMD …` joined as the remote shell's text, and asks for `-o` naming `ProxyCommand`,
   `LocalCommand` or `KnownHostsCommand` (`-oKey=v`, `-o Key=v`, `-o 'Key v'`, any case), whose value
   is read as text. ssh's value options: `-B -b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W
   -w`. None of busybox, setsid, watch, flock or parallel is installed here; each reading is its
   manual's.
   Base Low → Critical: `busybox rm -rf ~`, `setsid rm -rf ~`, `watch rm -rf ~`, `watch 'rm -rf ~'`,
   `flock /tmp/l rm -rf ~`, `flock /tmp/l -c 'rm -rf ~'`, `parallel rm -rf ::: ~`, `ssh host rm -rf
   ~`, `ssh -o ProxyCommand='rm -rf ~' host`. Unchanged: `ssh host`, `ssh -N -o
   ExitOnForwardFailure=yes host` (Low; Tervin's own forward command).
2. **Environment that runs a program** (finding): D12's rule on a line with no git reads every name on
   `GIT_PROGRAM_VARIABLES` and `MANPAGER`, not only the `GIT_` ones; `inert_assignment` decides as
   before (`PAGER=cat`). Base Low → High: `PAGER='rm -rf ~' man ls`, `MANPAGER=x man ls`, `EDITOR=x
   crontab -e`, `export VISUAL=x`. Cost: `PAGER=less man ls` asks.
3. **Options that run a program** (findings): `vim`, `vi`, `nvim`, `view`, `ex`, `vimdiff`, `gvim` given
   `-c`, `--cmd`, `-S`, or a `+` word that is not `+N` or `+/…`; `tar` given `--checkpoint-action`
   holding `exec`, `--to-command`, `--use-compress-program`, `-I`, `--info-script`, `-F`,
   `--new-volume-script`, `--rsh-command` or `--rmt-command`; `sed`/`gsed` whose script has an `e`
   command or an `e` flag (an `e` after a delimiter, a digit, `$`, a blank, `;` or a flag letter, and
   before the end, a blank, `;`, `}` or a flag letter). Reason "Runs a program named in an option,
   which Tervin does not read." Base Low → High: `vim -c '!rm -rf ~'`, `vim +'!rm -rf ~'`, `tar -cf
   x.tar --checkpoint-action=exec='rm -rf ~' .`, `sed 's/x/rm -rf ~/e' f`, `sed '1e date' f`.
   Unchanged Low: `vim +10 f`, `vim f`, `tar -czf x.tgz src`, `sed 's/a/b/g' f`, `sed -n '/error/p'
   f`, `sed 's/x/pie/' f`. macOS `sed` has no `e`; the rule reads every `sed`.
4. **A variable as an argument** (second reading, and one finding): in the second reading, `$name` and
   `${name}` in a command's words are replaced by the value an earlier assignment on the same line
   gives the name, where that value is literal (no `$`, backtick or glob), split on blanks as an
   unquoted expansion is. And a finding for `rm` given a word that still holds an expansion: High,
   "Deletes a path an expansion names, which Tervin did not read." Base → after: `x=-rf; rm $x ~/y`
   Low → High (as `rm -rf ~/y` is); `x=-rf; rm "$x" ~` Low → Critical; `rm "$f"` Low → High.
   Unchanged: `rm -f "$tmp"` (High already). Not claimed: other programs given an expansion
   (`find . $x`, `kill $x`): a variable from before the line is D34's, and the same-line literal is
   read for every program in the second reading.
5. **Code piped to an interpreter** (finding): `runs_its_input` reads every `INTERPRETERS` member as it
   reads a shell: no inline code (`runs_inline_code`), no module (`-m`), and no script operand other
   than `-`, so it runs its input. Base Low → High: `cat x | python3`, `echo 'do shell script "x"' |
   osascript`, `cat x | node`, `cat x | python3 -`. Unchanged Low: `echo '{}' | python3 -m
   json.tool`, `cat x | python3 script.py`.
6. `git submodule foreach`, `git bisect run`, `git reset --har`, `GIT_SSH_COMMAND`: already High at the
   base (spec 054). No change.

### #279 Deny and always-ask program rules match only the first reading

Not closed here. Its lines (`rm</dev/null -rf ~`, `exec -la custom rm -rf ~`) need #269/#272's reading,
which is held. What this branch does in its direction: a `Program` rule with `Deny` or
`RequireApproval` matches when either reading runs the program, so a deny rule for `rm` denies
`busybox rm -rf ~` and `ionice --class 3 rm -rf ~`, which this branch's second reading finds. Only
holds more back. #279 stays open, with a comment saying so.

### #165 Ordinary shell that asks: read it, ask only when it is risky (lowers on purpose)

The owner's decision of 2026-11-15: "classify what a function body, a trap, an alias or a
substitution runs, and ask only when that is risky". Its own commit, last, so it can be dropped alone.
These change the shared code (both readings), so they are the only lowerings.

| Shape | Base | After | What is read, and why that is the line's risk |
| --- | --- | --- | --- |
| `NAME() { …; }`, `NAME () {`, `function NAME {`, `function NAME() {` | High | the body's level | The body's first command, after `{`, is followed as a control word's is; the rest of the body is already split into commands. The definition stays High where the line holds `$@`, `$*`, `$1`…`$9`, `${@`, `${*`, `${1`…, `$argv`, `${argv`, `${!` or `getopts`: such a body runs words its later callers give it, which no line shows. A body that reads none runs exactly what is read now, wherever and whenever it is called. `f() ( … )` and `f() cmd` still ask. |
| `trap SCRIPT SIGNAL…` | High | the script's level | `expand_text(script)` is already read; the unconditional `execution.unread` goes. `trap cleanup EXIT` runs the function `cleanup`, which is the shell's state before the line (D34) or a definition read when it is made (row above). |
| `alias NAME='VALUE'` | High | Low, for `ls` values only | An alias runs its value with the words that follow it on a later line, which reads as an unknown program. So only an alias whose every value is one simple command whose program is `ls` (no option to `alias`, no `$`, backtick, `;`, `\|`, `&`, `<`, `>`, `(` or trailing blank) stops asking: `ls` reads and writes nothing whatever words follow it. Every other alias asks as now. |
| `X="$(cmd)"`, `"…\`cmd\`…"` | High (`unread_syntax`'s "inside double quotes") | the command's level | `split_nested` opens a substitution inside double quotes as the shell does, restoring the quote when it closes, so the command is lifted and read as an unquoted one is. |
| `IFS=$'\n' read`, `sort -t$'\t'` | High | Low | `$'\n'`, `$'\t'` and `$'\r'` beside other characters in a word, followed by a blank or the end, are a whitespace character in that word, which spells no program, option or path. `$'\0'` beside anything still asks (bash drops the NUL), and so does every other `$'…'`. |
| `if (cd x && make); then` | High | the subshell's level | `split_nested` opens a subshell at `(` after a control word (`if`, `then`, `else`, `elif`, `do`, `while`, `until`, `!`, `{`) or `time`, as it does where a command starts. |

Lowered, base → after: `f() { echo hi; }` High → Low; `function f { echo hi; }` High → Low; `trap
cleanup EXIT` High → Low; `trap 'echo done' EXIT` High → Low; `alias ll='ls -la'` High → Low; `X="$(ls)"`
High → Low; `IFS=$'\n' read -r line` High → Low; `sort -t$'\t' -k2 file` High → Low; `if (cd x && make);
then echo ok; fi` High → Low. Raised: `f() { rm -rf ~; }` High → Critical; `echo "$(rm -rf ~)"` High →
Critical; `if (rm -rf ~); then :; fi` High → Critical. Each lowered line is also bounded by the
`c1a352a` floor, which the measurement reports.

Not lowered, and why: `VERSION="$(git describe)"` (the substitution is read, and FR-005 still asks for
a git segment on a line holding `$`); `case` (the splitter would have to stop reading `|` in a pattern
as a pipe); `awk -f file` (the program is in a file Tervin does not read); awk with `/` inside brackets
(two awks read it two ways); `find … -exec {} \;` (the program is the input). Allow coverage widens
only for the lowered shapes, and never past what it was at `c1a352a`, which
`no_line_is_rated_below_the_reading_at_c1a352a` holds.

## How it is checked

1. **The corpus, before and after.** Every line of `tests/fixtures/054/corpus.txt`, `added_cases()`
   and the probe lines of this plan (each issue's lines and their neighbours) is classified at
   `12f7222b` and on the branch with a temporary recorder that is not committed; every line whose
   level moved is listed with its direction. Measured once with every commit but #165's (no line may
   be lower) and once with #165's (every lowered line is one of #165's shapes).
2. `no_line_is_rated_below_the_reading_at_c1a352a` (the floor, and allow coverage against
   `c1a352a`) passes.
3. `every_line_whose_level_changed_from_v3_p4_models_is_on_the_reviewed_list`: `changed.tsv` gains the
   corpus git lines this branch moves (#281's `> out` lines among them), each with its direction, and
   none lowered outside #165.
4. `the_first_reading_stands_beside_the_second`: `time --output rm -rf ~` stays Critical, `echo hi # ;
   rm -rf ~` stays Critical, and 254 `true;` before `busybox x; env rm -rf ~` stays Critical.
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
`a_variable_naming_a_pager_or_an_editor_asks_where_it_is_set`,
`an_option_that_runs_a_program_asks`, `a_variable_set_on_the_line_is_read_where_it_is_expanded`,
`code_piped_to_an_interpreter_asks`, `the_first_reading_stands_beside_the_second`,
`a_function_body_a_trap_an_alias_or_a_substitution_asks_only_for_what_it_runs` (#165).
The existing tests that assert a #165 shape asks (`trap cleanup EXIT`, `alias ll='ls -la'` in
`what_the_shell_defines_or_expands_before_it_runs_is_asked_about`) move to the Low list in #165's commit,
and the three `> out` assertions of `a_redirection_before_the_program_does_not_hide_it` move to
Moderate in #281's.

## Not claimed

- #269 and #272's shapes, and #279's lines, which need them.
- A variable set on an earlier line, as an argument, a pager or an arithmetic value (D34).
- What `tee`, `cp`, `dd of=` or an editor writes; #281 reads redirections only.
- Shells other than zsh 5.9, bash 3.2.57 and `/bin/sh`; GNU and BSD tools not installed here, whose
  tables are read from their manuals.
- `inspect`'s rows are the first reading's split; where the second reading decides a line, its reasons
  are in the line's reasons and in that command's row, and `cross_command_reasons` names both
  readings' joins.
