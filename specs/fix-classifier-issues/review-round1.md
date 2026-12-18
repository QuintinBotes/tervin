# Review round 1

Codex (`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`), run on 2026-11-20 against `c9ccabf0` (plan revision 2, no code), with `docs/superpowers/plans/2026-11-20-classifier-issues-brief.txt` run once per part (A, B, C) with the line "This run answers PART X only." appended. Two earlier runs against revision 1 (`043147e1`, and the reworded brief at `ed73a69c`) were each stopped by OpenAI's filter before reporting; they returned nothing and are not counted. Verdict: **NO-GO** in all three parts. Each part's answer is recorded verbatim below, from the `-o` file.

## Part A

```text
PART A — NO-GO

A1. Issue status

- #152 — OPEN, P2. `git push origin \+main` passes `+main` to Git. The classifier rates it Critical at 12f7222b and under the design, but the new regex misses the backslash before `+`. A standing grant still returns Allow. Expected: RequireApproval at Critical even with the grant. The policy gap exists at baseline. The new regex also introduces a false approval reason for `printf '%s\n' 'git status push --force'`, which only prints text.

- #280 — OPEN, P1. `verb=; gh pr "${verb:-merge}" 1` still rates Low. The shell supplies `merge`, but the `gh` rule sees the parameter expression, and the proposed literal substitution does not handle `:-`. Expected: High. This exists at baseline. Separately, skipping flag tokens alone leaves `o/r` in `gh -R o/r pr merge 1`. The plan needs to specify how it consumes option values before it can claim that both `-R` placements work.

- #281 — OPEN, P2. `true > ./review-fixture` rates Moderate under the design. If the path is a symlink to an existing file outside the project, the shell truncates that file. Expected: High under the plan’s own outside-project rule. The missed effect exists at baseline, where the line is Low. The design explicitly excludes symlinks, so its placement is an assumption about the spelling. Even an ordinary in-tree file can contain untracked data Git cannot recover. The operator list also omits zsh’s `>!`, which forces truncation even when clobbering is disabled.

- #224 — OPEN, P1. In zsh, `p='*(e:printf Q > ./review-fixture:)'; printf '%s\n' ${(j::)~p}` still rates Low. The assignment quotes the qualifier, and `${(j::)~p}` enables glob substitution with flags before the `~`, outside both proposed spellings. The qualifier can truncate the fixture. Expected: High with `execution.unread`. This exists at baseline. I verified the qualifier runs using the same expansion with the redirect removed.

- #233 and #234 — both OPEN, P1. `read < ./review-fixture; true $((REPLY+0))` still rates Low. Both shells use `REPLY` when `read` has no destination, so no setter word meets the proposed test. Arithmetic can then evaluate an expression from the fixture, including a Bash subscript containing a command substitution. Expected: High with `execution.unread`. This exists at baseline.

- #278 — OPEN, P1. `slot=; printf '%s\n' -rf | xargs -I "${slot:-FLAG}" rm FLAG ./review-fixture` still rates Low. The replacement string at runtime is `FLAG`. The proposed test compares the literal `${slot:-FLAG}` with the command words and misses the replacement. Expected: High with `execution.unread`. This exists at baseline.

- #166 row 2 — OPEN, P1. `ENV=./review-fixture sh -i` still rates Low. The line explicitly starts the interactive shell that reads and executes the file named by `ENV`. Expected: High for an unread startup script. This exists at baseline. The plan can keep ordinary application uses of `ENV` outside the rule while covering this invocation.

- #166 row 3 — OPEN, P1. `sed -f ./review-fixture` still rates Low. The line supplies an unread sed program, which can truncate files through a `w` command or run commands through GNU sed’s `e`. Expected: High with `execution.unread`. This exists at baseline.

- #166 row 4, `rm` finding — OPEN, P2. `rm -rf "${HOME%/}"` rates High and asks. With a conventional nonempty `HOME`, it targets the home directory, which the existing `rm` rule rates Critical when spelled `~` or `$HOME`. Expected: Critical. The under-rating exists at baseline.

- #166 row 5 — OPEN, P1. `cat ./review-fixture | python3 -i ./review-fixture` still rates Low. A script operand makes the proposed predicate reject the pipe, but Python’s `-i` reads stdin after running the script, even when stdin is a pipe. Expected: High. This exists at baseline.

A2. No lowering found under the stated design. The first reading retains the baseline expansion path and takes the maximum finding. Its unparseable fallback is Moderate, so an added Moderate or High finding cannot lower it. Keep the existing shell-input predicate when adding interpreter checks. For example, `printf '%s\n' true | bash -e` is already High, and Bash’s `-e` must keep its shell meaning. Each new #152 regex contains the corresponding old match set. Deny still wins, and an always-ask match still takes precedence over grants and allows.

Evidence and scope

- P2, introduced by the plan’s baseline report. `arr+=(x)` is already High at 12f7222b. The prefix parser rejects `arr+` as an assignment name, then `expand_one` flags the parentheses in the resulting program word. The plan lists it as unchanged Low.
- P2, introduced by the design as written. The arithmetic rule says an expansion-bearing argument to a shell builtin makes every name count as set. That would make its own `echo $((i+1))` control High, although the plan promises Low. Restrict the fallback to builtins and argument positions that can name a destination. Likewise, the #152 policy rule should read Git command words and options before attributing a force push to quoted prose.

The crate diff contains a temporary test-module hook and no implementation of the plan. The proposed levels above are source predictions. I used harmless shell probes and local command help, ran no destructive examples, and changed no files.

I would keep the additive first-reading approach and revise the detectors before building or closing any of the Part A issues.```

## Part B

```text
Part B, round 1. I reviewed revision 2 against 12f7222b. The worktree diff contains a temporary test hook and there are two untracked probes. The ratings below are traced from the baseline code and the proposed design. I used only harmless shell probes and changed no files.

B1. Issue findings

- #276 — OPEN, P2. The gap exists at 12f7222b. `env --env0-from ./review-fixture rm -rf ~` stays High under the design. With GNU coreutils 9.12 and a readable, empty fixture, the option consumes the filename and `env` runs the explicit `rm`, which the classifier rates Critical when read directly. The plan omits this required-value option. The reported `ionice --class 3 rm -rf ~` case does reach Critical under the proposed table. [GNU coreutils 9.12 option table](https://github.com/coreutils/coreutils/blob/v9.12/src/env.c)
- #277 — OPEN, P2. The gap exists at 12f7222b. At the plan’s `/Users/dev/proj` cwd, `env -iS 'rm\_-rf\_/Users/dev/proj'` stays High under the specified shell-text and child readings. I expect Critical. Native `env -S` treats unquoted `\_` as an argument separator. The proposed child construction needs an explicit native decoder to recover those three arguments. I confirmed the separator on the installed `env` using `printf`. [GNU `env -S` tokenizer](https://github.com/coreutils/coreutils/blob/v9.12/src/env.c)
- #282 — OPEN, P1. The gap exists at 12f7222b. The input below is Low under the design and should be High. Bash joins `tr\` and `ue` before checking the delimiter, then runs the `rm`. The proposed physical-line scan consumes the deletion as body through the final `true`. In the first reading, the apostrophe prevents the split and the word parser sees `rm` as an argument of `true`. [Bash here-document grammar](https://www.gnu.org/software/bash/manual/bash.html#Here-Documents)

      true <<true
      # it's
      tr\
      ue
      rm -rf ./review-fixture
      true

- #166 row 1 — OPEN, P1. The gap exists at 12f7222b. `ssh -o 'RemoteCommand=rm -rf ./review-fixture' host` stays Low and should be High. OpenSSH sends that command to the remote shell on a successful connection. The plan consumes `-o` and its value and has no positional command left to inspect. Its three named configuration keys omit `RemoteCommand`. [OpenSSH `RemoteCommand`](https://man.openbsd.org/ssh_config#RemoteCommand)
- #166 row 4, second reading — OPEN, P1. The gap exists at 12f7222b. `IFS=:; x=-type:f:-delete; find ./review-fixture $x` stays Low under the specified literal replacement and should be High. Bash field-splits the unquoted value into `-type`, `f` and `-delete`. I confirmed that field splitting with `printf`. The plan needs either that word boundary or an unread finding when it cannot establish it.
- #279 — OPEN, P2. The policy miss exists at 12f7222b. With a Deny Program rule for `rm`, `env -iS 'rm\_-rf\_./review-fixture'` still reaches the ordinary High approval path. It should be denied. A RequireApproval Program rule for `rm` also misses, so a standing grant can answer. The either-reading rule does work for `busybox rm -rf ./review-fixture`, where the second reading actually identifies `rm`. The held #269/#272 inputs do not factor into this finding.

B2. Whole-line ratings, policy and inspection

I found no whole-line rating below 12f7222b in the Part B arrangement. Each whole reading gets its own 256 steps. The first retains the baseline split, children, expansion order and checkout lookup. Appending a finding does not spend a step or stop the baseline walk. Taking the higher assessment therefore preserves the baseline level, and applying the existing c1a352a floor to the same rewritten text preserves the floor. The plan’s `time --output rm -rf ~` example stays Critical through the first reading.

An allow remains monotone if it retains its original whole-action and per-command checks, including the c1a352a checks, and adds second-reading coverage as a conjunction. Keep the either-reading Program match on the Deny and RequireApproval paths, which run before grants and allows. The existing Exact allow shortcut and standing grant path bypass the expansion coverage check. The plan should state explicitly how Exact allows are handled.

- P2, existing at 12f7222b. `fully_read()` can return true with an `unparsed` segment. For `true '`, a Regex allow of `.*` can answer under both existing coverage checks. The classifier falls back to Moderate. The brief calls for High `execution.unread` when the grammar is uncertain. A second call to the same coverage predicate leaves this gap in place.
- P2, introduced by the design. The claim that `inspect` puts second-reading reasons in the deciding command’s row fails for `op=-delete; find ./review-fixture "$op"`. The whole line is High, but the existing row assessment runs `find` in isolation and loses the assignment, so the row stays Low. The completion inspector displays the row tier without the line’s reason. The proposed union of pipeline reasons also breaks attribution. For `true # ; printf '%s\n' true | sh` followed by a newline and `busybox rm -rf ~`, the first reading’s pipeline reason appears in `cross_command_reasons` even though it is absent from the winning Critical assessment. Bash treats that pipeline as comment text.

The plan’s simple Bash comment observation reproduced with `printf`. The wrapper tables are documented behavior, and the after-ratings are design predictions. The claim that the new here-document scan reads as Bash does extends beyond the observed examples. The joined-delimiter input above demonstrates the difference. P3, introduced by the design. The unrestricted assignment search is wider than needed. `op=-print; find ./review-fixture "$op"; op=-delete` would now ask about a deletion from a value assigned after `find` ran.

I would build the two-reading level calculation, the documented #276 table entries, and the narrow #282 comment fix. I would also build #279’s effect-specific policy matching while leaving the issue open. I would revise #277’s decoder, #282’s here-document handling, both #166 rows and `inspect` attribution before shipping those slices.

NO-GO```

## Part C

```text
Part C, round 1

I checked the baseline and c1a352a levels with the existing read-only probe and checked shell behavior in Bash 3.2.57 and zsh 5.9. The proposed levels below are inferred from the plan. The branch contains temporary probes and no fix implementation.

C1. Soundness of the proposed lowerings

- P2, function body. `f() { printf ready > ./review-fixture; }` goes from High to Moderate under the plan. If `f` is later called from outside the project, it writes there. The definition gives Tervin no basis for treating the target as inside the project, so it should stay High. Introduced by the design. The baseline asks.

- P2, trap. `trap 'printf ready > ./review-fixture' EXIT` goes from High to Moderate. The shell resolves the target in its working directory when the trap fires, which can differ from the directory at registration. Reading the stored script leaves that target unresolved. Expected High. Introduced by the design. The baseline asks.

- P2, `ls` alias. `alias ll='ls .ss{h,h}/'` meets the stated restrictions and goes from High to Low. When `ll` is invoked, brace expansion produces `ls .ssh/ .ssh/`, which Tervin rates High under its credential-path rule. I verified brace expansion on alias invocation with harmless `printf` arguments in both shells. Introduced by the design. The baseline asks.

- P1, quoted backticks. The following line has three literal backslashes before `>`.

      X="`true \\\> ./review-fixture`"

  The baseline is High and the floor is Low. Reusing the unquoted substitution reader preserves all three backslashes and makes `>` look escaped, yielding Low under the plan. Bash and zsh remove one backslash during backtick processing, so `>` redirects output and truncates an existing fixture. I verified the escape behavior with `printf` and a descriptor redirection. A correct parse gets Moderate for the write under #281. A reader that cannot resolve the escaping must emit `execution.unread` at High. The dropped approval is introduced by the design.

- P2, quoted `$()` and the floor. `X="$(true)"` can soundly go Low. `printf '%s' "$(true)"` stays High because c1a352a retains the `printf` segment and flags the quoted substitution. The baseline already asks. The design introduces the inaccurate claim that the whole row takes the inner command’s level.

- P2, ANSI-C quoted assignment. `PATH=$'\t' /usr/bin/env true` goes from High to Low. The tab names a directory in `PATH`, so `env` can run a `true` executable from that directory. The plan reads the name `true` without accounting for the lookup change made on the same line. Expected High. Introduced by the design. The baseline asks.

- P1, ANSI-C quoted option value. `sort -o$'\t'` goes from High to Low. `-o` takes an output filename, and a literal tab is a valid filename. Given input, this can overwrite an existing file with that name. The shell probe confirmed that the tab stays in the option argument. A correct read gets at least Moderate for the write, or High if the option remains unread. Introduced by the design. The baseline asks.

C2. Lowering beyond the listed shapes

P2, `X="$((1))"`. The baseline is High and the floor is Low. The current quoted-substitution reason matches any `$(` inside double quotes, including arithmetic. Dropping that reason and lifting the text as the unquoted reader does yields a Low reading of `1` as a command. The shell evaluates arithmetic. Retain High unless the plan explicitly distinguishes arithmetic and accounts for it. The lowering is introduced by the design.

The measured baseline levels support the sample ratings. The plan assumes that excluding `$` and backticks fixes deferred execution, that an `ls` alias can only do what its literal text shows, and that whitespace cannot name a path. The examples above contradict those assumptions. The corpus check is useful regression coverage. Its results apply to the lines it exercises.

I would build a narrower #165 limited to fully read quoted `$()` forms whose floor permits relief, the specific `IFS` form, and verified delimiter-taking options. I would defer the function, trap, alias, and backtick lowerings and keep the approval requirement for arbitrary assignment names and short options.

NO-GO```
