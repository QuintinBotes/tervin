Surface A fails both parts of the base-preservation requirement. At `062eb131`, a change in the `bash: false` path can lower **Critical to High** and make a previously ineligible allow rule cover a **High** line. Both regressions come from the round 1 repair that puts redirection targets back into the command stream.

## P1

1. **INTRODUCED — A literal filename can consume the expansion step that exposed a Critical child.** The exact input is `":;".repeat(255) + "nohup<'report(1)' diskutil list"`, where the expression denotes the input string. HEAD gets **High** and should get **Critical**, which `4fc768c4` gives it. The base’s second reading removes the redirection. Its 256th step expands `nohup`, and the budget-exhaustion path still records its `diskutil` child. HEAD prepends `: 'report(1)'` because the target contains `(`. That consumes one step in **both** normalized readings, so expansion stops at `nohup`. The as-written and frozen readings see the redirection glued to the program name. The wrapper table preserves the base’s `bash: false` options and operand counts, and `LineVerdict` propagates the flag correctly. The regression is in `taken_out`, before either reaches the wrapper. [Target collection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1192) · [Budget exhaustion](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1691) · [Verdict propagation](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/git.rs:368)

2. **INTRODUCED — The same synthetic command broadens allow coverage.** For `< 'report(1).env.example'` and a Regex allow of `report`, HEAD **allows** and should **ask at High**, as the base does. The standalone classifier gives **High** on both revisions because `.env` matches a credential marker. The base’s second reading has zero segments after removing the redirection, so coverage fails. On HEAD, both normalized readings contain `: 'report(1).env.example'`. That segment matches `report`, as do the original and frozen segments. The allow rule now decides before the classifier runs. The nonempty check in `policy.rs` is still present. Its input changed. [Nonempty coverage check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/policy.rs:203) · [Target reinsertion](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1205)

3. **PRE-EXISTING — Bash’s reading can discard an executable suffix as a comment.** This gets **Low** on both revisions and should get **Critical**, the standalone rating for the read-only `diskutil list`.

   ```bash
   printf ok # it's
   printf %s $(printf a)#tag; diskutil list
   # that's all
   ```

   Bash passes `a#tag` as one argument and runs the command after the semicolon. I confirmed both behaviors with `printf`. The base splitters carry the apostrophe in the first comment through the second line. HEAD removes that comment correctly, then treats the `)` ending the substitution as a word boundary and discards everything from `#tag` through the newline. [Word boundary](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:994) · [Comment removal](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1100)

4. **PRE-EXISTING — A valid quoted here-document delimiter can hide the command after its body.** This gets **Low** on both revisions and should get **Critical**.

   ```bash
   cat <<"A\B"
   text '
   A\B
   diskutil list
   # '
   ```

   Bash preserves the backslash before `B` inside double quotes, so `A\B` closes the document. `scan` records `AB` and searches to the end of the input. HEAD drops that entire span as a quoted body. The base retains it, but reads the command between the two apostrophes as argument text. In a `printf` probe, Bash reached the command after the delimiter even though the sandbox prevented it from creating the here-document temporary file. [Delimiter scanning](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1007) · [Body removal](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1112)

5. **PRE-EXISTING — `Wrapper::commands` still loses a valid option reading.** On GNU `xargs`, `xargs --max-args 1 -eE sudo --version </dev/null` gets **Low** and should get **Critical**, the standalone rating of the version query. The base selects `1` as the program. HEAD also explores the path after `1`, but reads the final `E` of `-eE` as an option that consumes `sudo`. GNU `-eE` takes `E` as its attached end-of-file string. Independently, the candidate loop stops after nine candidates and records High for unread work, so it cannot promise the standalone level of a later Critical candidate. [Wrapper transitions and cutoff](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1427) · [GNU xargs options]（https://man7.org/linux/man-pages/man1/xargs.1.html）

6. **PRE-EXISTING — `xargs` still misses input in positions covered by #278.** The base rates the literal child in each case. HEAD adds `input_decides`, but takes the indicated early exit. [Program and `rm` checks](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1595) · [Subcommand and append checks](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1611)

   | Concrete input | HEAD → should get | Why |
   |---|---|---|
   | `printf '%s\n' sk \| xargs -I X env diXutil list` | **Low → at least High** | On macOS, `diXutil` is a replaceable argument to `env`. The one-byte exception is applied again to the nested program. This input selects `diskutil list`, standalone **Critical**. |
   | `printf '%s\n' -f \| xargs -I -- rm --` | **Low → High** | `take_while` stops before testing whether `--` itself is replaced. The resulting `rm -f` has no file operand and rates High. |
   | `printf '%s\n' 'delete --help' \| xargs kubectl --namespace dev` | **Low → High** | With no marker, `dev` is counted as the subcommand. It is the namespace value, and input supplies the verb. |
   | `printf '%s\n' 'publish --help' \| xargs -J % npm` | **Low → High** | On macOS, an absent `-J` marker causes the input to be appended. HEAD treats any recorded marker as sufficient to rule out an appended subcommand. |

## P2

| Status | Concrete input | HEAD → should get | Evidence against the base |
|---|---|---|---|
| **INTRODUCED** | `timeout --preserve 5 grep sudo build.log` | **Critical → Low** | The local `timeout` accepts the abbreviation for `--preserve-status`. The base follows `grep`. HEAD also consumes `5` as an option value, skips `grep` as the duration, and rates the search term `sudo` as a program. [Wrapper alternatives](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1431) |
| **INTRODUCED** | `cat </dev/null; bash --version` | **High → Low** | The base rates each segment Low. HEAD detects a removed `<` anywhere in the line and applies it to the separate Bash version query. The quoted-`<` round 1 example is fixed, but the flag still belongs to the whole line. [Input detection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:975) · [Shell selection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1237) |
| **INTRODUCED** | `printf '%s\n' README \| xargs -I ri printf '%s\n' ri` | **High → Low** | The base follows `printf`. macOS keeps that utility fixed and replaces its argument, which the probe confirmed. HEAD matches `ri` inside the utility name. The round 1 fix exempts only one-byte markers. [Program check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1598) |
| **INTRODUCED** | `printf '%s\n' pkg \| xargs -I install -I PKG npm install PKG` | **High → Low** | macOS uses the last marker. The base rates the fixed `npm install` Low. HEAD retains both markers and treats `install` as replaceable. [Marker collection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1568) |
| **INTRODUCED** | `printf '%s\n' dev \| xargs -I NS kubectl --namespace NS get pods` | **High → Low** | The base sees a read. HEAD tests the namespace value for replacement before determining whether it occupies the subcommand position. `get` is fixed. [Option-value handling](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1623) |
| **PRE-EXISTING** | `env -u -S -iS 'diskutil list'` | **High → Critical** | `-u` consumes the literal name `-S`. Both revisions select that value as the split option, ahead of the actual `-iS`. The equivalent local `env` probe ran the `printf` child. [Split selection](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1841) |
| **PRE-EXISTING** | `: <"$(diskutil list)"` | **High → Critical** | The base reports an unread double-quoted substitution. HEAD reinserts the entire quoted target as an argument to `:`, which reaches the same unread check and still loses the child’s level. [Target reinsertion](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1192) · [Quoted-substitution check](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:2375) |

## P3

- **INTRODUCED — Ordinary argument text still changes.** `printf '%s\n' CFLAGS+=-g` gets **Low**, as it should, but Bash passes `CFLAGS+=-g` and the third reading produces `CFLAGS=-g`. The rewrite checks the preceding word boundary without establishing assignment position. This round 1 finding remains open. [Assignment rewrite](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1088)
- **INTRODUCED — Two new steps can be quadratic.** The round 1 *unclosed* substitution case is fixed. A *closed* target followed immediately by `(` still causes a retry from `after`, with full substitution scanning enabled. Nested rejected targets therefore rescan overlapping suffixes. Separately, `input_decides` can compare every recorded `-I` marker against every candidate `rm` argument. One wrapper and one child suffice, so the expansion budget bounds neither dimension. [Scanner retry](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1181) · [Marker comparisons](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:1606)

**Round 1 disposition.** The exact reported cases now recover the substitutions in the unquoted body and redirection target, GNU `time --format -o`, both `rm` replacement examples, and the `kubectl` verb after a namespace value. The exact false prompts for `time --quiet`, grep’s own `-I`, the one-letter marker in `printf`, `-I{} npm --version`, and the quoted `<` are fixed. The original `env -uS -iS` case also reaches its child. The `+=` finding remains open, and the cost repair covers only the original unfinished-target case. [Round 1 regression cases](/Users/quintinbotes/projects/tervin-fix-classifier-4/crates/rules-engine/src/classify.rs:5338)

Ratings and costs are source-derived against `4fc768c4`. I ran harmless argument and shell-syntax probes, with no Cargo builds or classifier tests.

**NO-GO for Surface A.**