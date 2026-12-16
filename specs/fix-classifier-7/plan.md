# fix-classifier-7: #166, #519, #165

The classifier (`crates/rules-engine/src/classify.rs`) rates a command line; Low runs without a
question. Each change below has a test seen failing first.

- #519 (`944d8239`): `xargs P --long-option word` leaves P's subcommand to the input when the
  long option may take `word` as its value; a `gh api graphql` query comment holding a `$` or a
  backtick the shell expands is read as a write. `gh pr --squash merge 1` stays Low: gh 2.106.0
  refuses an option the `pr` group does not know before it reads the verb ("unknown flag").
- #166 (`46c507c8`): `parallel`/`sem` ask; vim-family `-c`, `--cmd`, `+cmd` (not `+N`),
  `--remote-send`, `--remote-expr` ask; GNU sed's `e` command and `s///e` ask (a small script
  reader; a script it cannot follow asks if it holds an `e`); `rm` with an expansion before `--`
  asks when the expansion is unquoted or another operand follows; `PAGER`, `MANPAGER`, `EDITOR`,
  `VISUAL`, `LESSOPEN`, `LESSCLOSE`, `PROMPT_COMMAND`, `PS4` set on the line (prefix, bare
  assignment, `export`) have their value read as a command line.
- #165 (`0cfe6268`), lowering what the hardening raised where the reading is sound:
  `$'\n'`/`$'\t'`/`$'\r'` as the whole value after `NAME=` or a one-letter option; `"$(…)"` split
  as `$(…)` is (the splitter resumes the double quote after the substitution); `trap SCRIPT SIG`
  reads SCRIPT and no longer asks for itself; a function definition (`f() {`, `f () {`,
  `function f {`, `function f() {`, and `(` bodies) has its body read, and asks when the line
  reads a positional parameter (`$1`, `$@`, `$*`, `${…}`, `$argv`), a `${!name}` indirection,
  or holds `eval`; `if (`, `while (`, `! (` and the other control words open a subshell;
  `awk -f` no longer asks; awk code holding none of `system`, `|`, `@`, `\` starts no program.
  Kept asking: `alias`, `case`, a `"$(…)"` on a git line (054 FR-005).

The floor (`legacy`, the reading at c1a352a) still holds every line at or above its old level.
