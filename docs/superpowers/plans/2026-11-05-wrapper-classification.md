# A wrapped command is classified as the command it wraps

Written 2026-11-05. A plan for adversarial review before `crates/rules-engine/src/classify.rs`
changes, as CLAUDE.md requires for the rules engine.

## The defect, observed

`rules_engine::classify(cmd, "/tmp/proj")` on the tree at `4a5c3a9` plus the uncommitted
2026-11-05 work (the classifier is untouched by it):

| Command | Level |
|---|---|
| `rm -rf ~/Documents` | High |
| `FOO=1 rm -rf ~/Documents` | High |
| `sudo -u x bash -c 'id'` | Critical (from `sudo`, not from reading the script) |
| `/bin/zsh -lc 'rm -rf ~/Documents'`, `bash -c "rm -rf ~/Documents"`, `sh -c 'curl x \| sh'` | **Low** |
| `env FOO=1 rm -rf …`, `nohup rm -rf …`, `time rm -rf …`, `timeout 5 rm -rf …`, `nice -n 5 rm -rf …`, `command rm -rf …`, `exec rm -rf …` | **Low** |
| `eval 'rm -rf ~/Documents'`, `xargs rm -rf < list` | **Low** |
| `find . -delete`, `python3 -c 'import shutil; shutil.rmtree("/")'` | **Low** |

`classify_segment` keys every rule on `seg.program`, so whatever sits in front of the real
program decides the verdict. Every agent route reaches this function: Claude's `Bash` through the
hook and `can_use_tool`, ACP `terminal/create` and `execute` permission requests, and Codex's
`/bin/zsh -lc '…'` commands once spec 027 wires its gate. An agent does not need to be hostile to
hit it: Codex wraps every command this way.

## The change

All in `classify.rs`, inside the one function every caller already reaches (`assess`), so the gate
and the strip a user reads cannot diverge.

1. **Program by basename.** `/bin/zsh` and `zsh` are one program for every rule.
2. **Prefix wrappers are looked through.** For `env`, `nohup`, `time`, `timeout`, `nice`,
   `ionice`, `stdbuf`, `caffeinate`, `command`, `exec`, `builtin`, `chronic`: skip the wrapper's own
   options and operands (`env`'s `NAME=value` and `-u NAME`, `timeout`'s duration, `nice -n N`,
   `stdbuf -oL`), then classify the rest as a segment of its own. Its findings are added to the
   wrapper's; the wrapper adds none of its own.
3. **Shell `-c` is read.** For `sh`, `bash`, `zsh`, `dash`, `ksh`, `mksh`, `fish`: when a flag
   cluster contains `c` (`-c`, `-lc`, `-ec`, `-xc`), the next operand is the script; it is unquoted
   once and classified with the full `split_segments` → `assess`, recursively. `eval` joins its
   operands and does the same. `xargs` classifies its command operand as a segment, and adds that
   its arguments come from input Tervin has not seen.
4. **What cannot be read is said, never Low.** A shell with no `-c` and a script path or `-s`, an
   interpreter with inline code (`python`/`python3 -c`, `node -e`/`-p`, `perl -e`, `ruby -e`,
   `osascript -e`, `deno eval`), `find` with `-delete` or `-exec`/`-execdir` (whose command is
   classified as in 2), and recursion deeper than `MAX_WRAP_DEPTH` (4, enough for `sudo env nohup bash
   -c '…'` and short of the classic quadratic blow-up) produce a `Moderate` finding with the reason
   "Runs <what> that Tervin cannot read, so its effects are unverified." `find -delete` is `High`
   ("Deletes every file the search matches.").
5. **Nothing gets more lenient.** Every existing test stays as it is; the change only adds findings.

## Tests (`classify.rs` `mod tests`, written first)

- `a_command_behind_a_shell_is_classified_as_itself`: the three `-c` rows above are at least High;
  `bash -c 'ls'` stays Low.
- `a_command_behind_a_prefix_wrapper_is_classified_as_itself`: the seven wrapper rows are High.
- `eval_and_xargs_reach_the_command_they_run`.
- `code_tervin_cannot_read_is_never_low`: inline interpreters, `bash script.sh`, `bash -s`.
- `find_that_deletes_or_executes_is_classified`: `find . -delete` High, `find . -exec rm -rf {} +` High.
- `wrapping_deeper_than_the_bound_is_unverified_not_low`.
- `inspect` agrees: the same lines through `inspect` carry the same level, so the strip and the gate
  match (the existing invariant, extended).

## Not in this change

`explain.rs`'s sentence for a wrapped line (it returns `None` for a program it did not identify,
which stays true); policy text; any new IPC. Codex's spec 027 gate stays blocked until this lands.

## Review (2026-11-05, adversarial, Codex, read-only) and what changed because of it

- **Critical, adopted.** Moderate does not gate: policy confirms only High and Critical
  (`policy.rs`, `requires_confirmation`). Everything Tervin cannot read is **High**, not Moderate.
- **Critical, adopted.** An exhausted depth or work budget is High and keeps every stronger finding
  already made. Bounds: `MAX_WRAP_DEPTH` 8 and `MAX_EXPANSION_STEPS` 256, one step per command.
- **High, adopted.** Recursion inherited parsing holes: a substitution inside double quotes is now
  High wherever it appears (it was hidden at the top level too), a control word (`do`, `then`, `if`,
  ...) is looked through to the command after it, and a program named by a variable (`$CMD`,
  `"$@"`) is High.
- **High, adopted.** Per-program option and operand handling for shells (`-o opt`, `--`, `$0`
  arguments) and for each prefix wrapper; children are built from the already-decoded words, never
  unquoted twice.
- **High, adopted.** Added: `env -S`, `xargs -I`, here-strings and redirects into a shell, `source`
  and `.`, `git -c <key that runs a program>`, a shell fed by a pipe (a pipeline finding, so a
  command's own tier stays the one it has alone).
- **High, adopted.** Policy reads what runs: an allow rule covers a line only when every expanded
  command matches it and every command was read; a `Program` rule matches a wrapped program, so a
  deny for `rm` catches `bash -c 'rm …'`.
- **Found while building.** The splitter dropped every backslash before the word parser saw it, and
  treated a backslash inside single quotes as an escape, so `'\''` (quoting a quote inside a script)
  parsed into different words than the shell runs. Backslashes are now kept for the word parser and
  are literal inside single quotes.
- **Not done, and why.** `npx` / `npm exec`, `make`, `cargo run` and interpreters running a script
  file (`python3 manage.py`) run project code Tervin does not read and stay as they were: rating
  them High would ask about most of a working day. Process substitution `<(…)` is not read. The
  explanation sentence (`explain.rs`) for a wrapped line was not reworked.

Tests: `a_command_behind_a_shell_is_classified_as_itself`,
`a_command_behind_a_prefix_wrapper_is_classified_as_itself`,
`eval_xargs_and_find_reach_the_command_they_run`,
`what_tervin_cannot_read_is_asked_about_and_never_low`,
`a_loop_body_is_classified_as_the_command_it_runs`,
`a_pipe_into_a_wrapped_shell_is_still_remote_execution`,
`nesting_past_the_bound_is_asked_about_not_waved_through`,
`the_strip_and_the_gate_agree_about_a_wrapped_command` in `classify.rs`;
`an_allow_for_a_shell_does_not_cover_what_its_script_runs` and
`a_deny_for_a_program_catches_it_behind_a_wrapper` in `policy.rs`.

## Second review (2026-11-05, adversarial, Codex, of the built diff)

Every counterexample is now a test (`the_second_review_s_counterexamples_are_asked_about`,
`a_wrapped_shell_s_own_tier_is_its_tier_alone`, `an_allow_cannot_cover_a_pipe_into_a_shell`) and
passes:

- `env -S STRING ARG…` now classifies STRING with the arguments `env` appends.
- `command … -v` only reads `-v` among `command`'s own options, before the program.
- Interpreter code attached or clustered (`-c'…'`, `-pe`, `-Bc`) is unread, as are `--eval`,
  `--print` and `--command`.
- `xargs` into a shell, `eval` or an interpreter is a script built from input Tervin has not seen.
- A shell fed by a pipe honours `-o value` and `--` before deciding it reads its input.
- A substitution's contents are split into their own commands, so `$(true; rm -rf x)` is two.
- "Fully read" for an allow rule also requires no pipeline finding, so a regex allow cannot cover
  `cat payload | sh` or `curl … | sh`.
- A pipe into a single command from outside it is the line's danger and no longer raises that
  command's own tier.

Kept as it was, on purpose: an `Exact` allow rule still allows the exact line it names, including
`bash payload.sh`. A person wrote that line out in full and decided about it; Tervin not being able to
read `payload.sh` does not make that decision Tervin's to overrule.
