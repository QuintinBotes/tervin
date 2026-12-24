I found **no Surface A lowering or broadened allow rule** against `origin/v3-p4-models` (`4fc768c4`). The first two readings retain the base wrapper names, option-value lists, operand counts, and expansion budgets. `LineVerdict` propagates `bash: false` through both. The covering check still requires the base readings and the frozen reading to pass, and adds the bash reading as another requirement. The failures below concern commands the third reading still misses and harmless lines it newly makes ask. [Assessment](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:2406) · [Wrapper table](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1211) · [Git verdict](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/git.rs:368) · [Allow coverage](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/policy.rs:185)

### P1

1. **PRE-EXISTING — An unquoted here-document can run a substitution that all readings miss.** This input gets **Low** and should get **Critical**, the classifier’s standalone rating for the read-only `diskutil list`.

   ```bash
   cat <<EOF
   note '$(diskutil list)'
   EOF
   ```

   The apostrophes are literal characters in an unquoted here-document body. Bash expands the substitution. The base splitters treat the apostrophes as shell quotes and see only an argument to `note`. The new reading removes the entire body. This leaves the same gap for destructive commands in that position. [Body removal](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1039) · [Quote handling](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:424)

2. **PRE-EXISTING — Removing a redirection target can discard the only visible reading of its command.** This input gets **Low** and should get **Critical**.

   ```bash
   printf ok # it's
   : <$(diskutil list)
   ```

   The apostrophe in the comment keeps the base splitters from lifting the substitution. The third reading correctly removes the comment, then removes the target and its substitution together. Bash runs the substitution before trying to open its output as a filename. I confirmed that ordering with a `printf` marker and `/dev/null`. [Comment removal](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1031) · [Target removal](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1104)

3. **PRE-EXISTING — An unknown wrapper option does not always get both readings.** With GNU `time`, `/usr/bin/time --format -o diskutil list` gets **Low** and should get **Critical**. `--format` consumes `-o` as its format string. Both the base and HEAD instead consume `diskutil` as the value of `-o` and select `list` as the program. The new fallback examines only the word immediately before `list`, so it never revisits `--format`. The ambiguity has to be handled when the unknown option is encountered. [Wrapper::commands](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1316)

4. **PRE-EXISTING — `xargs` can still supply an `rm` option.** Both inputs get **Low** and should get **High**. Each produces `rm -f` with no file operand.

   - `printf '%s\n' f | xargs -I X rm -X` — replacement occurs inside the option, while `input_decides` checks only whether the argument *starts* with the marker.
   - `printf '%s\n' -f | xargs -I OLD -I NEW rm NEW` — `placeholder` returns `OLD`. The local `xargs` uses `NEW`, as confirmed with a `printf` child.

   The base rates the literal child in both cases. HEAD adds checks, but neither check detects these replacements. [Placeholder selection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1452) · [`rm` option check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1480)

5. **PRE-EXISTING — An option value can hide the subcommand supplied by `xargs`.** `printf '%s\n' delete | xargs -I OP kubectl --namespace dev OP --help` gets **Low** and should get **High**, the standalone rating with `delete` substituted. The base sees literal `OP`. HEAD discards `--namespace` but keeps its value `dev`, then checks only `dev` for replacement. The deployment rule itself looks for `delete` throughout the arguments. [Input decision](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1486) · [Deployment rule](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:2910)

### P2

| Status | Concrete input | Gets → should get | Cause |
|---|---|---|---|
| **INTRODUCED** | `/usr/bin/time --quiet grep sudo build.log` with GNU `time` | **Critical → Low** | The base follows `grep`. The new alternative treats `grep` as the value of the unlisted no-value option `--quiet`, then rates the search term `sudo` as a program. [Wrapper fallback](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1320) |
| **INTRODUCED** | `printf '%s\n' README \| xargs grep -I grep` | **High → Low** | The base follows `grep`. HEAD scans beyond the utility name, reads grep’s `-I` as an `xargs` option, and concludes the utility name is replaceable. [Placeholder scan](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1453) |
| **INTRODUCED** | `printf '%s\n' README \| xargs -I p printf '%s\n' p` | **High → Low** | On macOS, `xargs -I` replaces the argument `p` and runs the fixed utility `printf`. I verified that behavior. HEAD also matches `p` inside the utility name. The base rates `printf` Low. [Program-word check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1497) |
| **INTRODUCED** | `printf '%s\n' README \| xargs -I{} npm --version` | **High → Low** | There is no `{}` to replace and replacement mode appends no input. The base rates the fixed version query Low. HEAD treats the absence of a subcommand as input deciding one. [Missing-word check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1498) |
| **INTRODUCED** | `printf '<'; bash --version` | **High → Low** | The quoted `<` belongs to `printf`. HEAD sets `fed` for the whole line and applies it to the separate `bash` segment. The base checks that shell’s own segment. [Line-wide flag](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:2472) · [Use of flag](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:823) |
| **PRE-EXISTING** | `env -uS -iS 'diskutil list'` | **High → Critical** | `-uS` unsets the variable `S`. The following `-iS` supplies the split string. HEAD selects the first option containing `S` and expands the wrong word. The base already asks about `env` options but also misses the Critical child. I confirmed the option parsing with `printf` as the child. [Cluster lookup](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1530) |

### P3

- **INTRODUCED — Ordinary argument text changes.** Bash passes `CFLAGS+=-g` unchanged in `printf '%s\n' CFLAGS+=-g`. The third reading passes `CFLAGS=-g`. Both rate Low, but the rewrite is applied outside assignment position, including to arguments of tools such as `make`. [Assignment rewrite](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1018)
- **INTRODUCED — Redirection scanning can take quadratic time on an unfinished line.** When a target contains an unclosed substitution, `scan` can traverse the remaining input. The caller advances only past the redirection operator, so later redirections inside that suffix scan overlapping text again. This happens before the expansion budget applies. The base target scanner stops at the opening parenthesis. The wrapper retry loop, by comparison, caps the number of suffix copies. [Target scan](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:938) · [Retry position](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1112)

The ratings and cost are source-derived. I ran no Cargo builds or classifier tests. The sandbox prevented the local Bash here-document probe from creating its temporary file, so that finding rests on shell semantics and source inspection.

**NO-GO for Surface A.**