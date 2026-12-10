# Plan: the bash hook globs PROMPT_COMMAND entries against the working directory (#399)

**Outcome: taken out of the branch.** All three review rounds were NO-GO
(`review-round{1,2,3}.md`), so the hook and its test were removed, as the cap requires.
The standing findings against revision 3 are posted on #399. This file records
revision 3 as reviewed.

The defect, the measurements and three rejected proposals are in #354 (comment 7567530045)
and in `specs/fix-real-shell-timing/`. In short: `__tervin_is_prompt_entry` split the
string form of `PROMPT_COMMAND` with `for entry in $PROMPT_COMMAND` under `IFS=';'`, and
the unquoted expansion is also pathname-expanded. Tervin's own entry holds `[...]` and
`/`, so every DEBUG-trap call scanned the working directory (seconds per command in a
large one), and an entry like `true [x]` with a file `true x` present no longer equalled
itself, was reported as a command, and swallowed the user's next command.

## Revision 3 (after review rounds 1 and 2)

- Round 1 (`review-round1.md`) rejected `set -f`/`set +f` in the user's shell: a signal
  or a failed assignment between the two leaves globbing off.
- Round 2 (`review-round2.md`) rejected `read` from a here-string (bash 3.2 needs a temp
  file for it), `local LC_ALL=C` (changes `[[:space:]]` and `nocasematch`, and fails under
  a readonly `LC_ALL`), and the `local`s themselves (a `local` wrapper function makes them
  global).

All three come from doing the work in the user's shell. The old function already forked
once per call, for `$(declare -p PROMPT_COMMAND)`. This revision does all of the work
inside that one command substitution instead. There, `set -f`, `IFS`, `set +eu` and the
loop variables are the subshell's own, and nothing it does or fails to do can outlive it.
There is no `local`, no temp file and no locale change. The fork count per call is the
same as before.

## Is the split needed?

A quoted `case` substring match (`*";$1;"*`) needs no split, but it answers a different
question. Bash runs `PROMPT_COMMAND` as `;`-separated statements, and the DEBUG trap sees
each one without the whitespace around it (`a; b` runs `b`). A glob pattern cannot say
"any run of whitespace". So the split stays, inside the subshell, with globbing off.

## Change

`crates/shell-integration/assets/tervin.bash`, `__tervin_is_prompt_entry` only (see the
diff for the comments):

```bash
__tervin_is_prompt_entry() {
  [[ -n "$1" ]] || return 1
  [[ "$(
    builtin set +eu -f
    builtin declare IFS=';' 2>/dev/null
    __tervin_length=${#1}
    for __tervin_element in "${PROMPT_COMMAND[@]}"; do
      [[ "$__tervin_element" == "$1" ]] && builtin echo y && builtin exit
      for __tervin_entry in $__tervin_element; do
        (( ${#__tervin_entry} >= __tervin_length )) &&
          [[ "$1" != *[[:space:]] ]] &&
          __tervin_lead="${__tervin_entry%%[![:space:]]*}" &&
          [[ "$__tervin_entry" == "$__tervin_lead$1"* &&
            "$__tervin_entry" != "$__tervin_lead$1"*[![:space:]]* ]] &&
          builtin echo y && builtin exit
      done
    done
  )" == y ]]
}
```

- **The string and the array are read the same way.** `"${PROMPT_COMMAND[@]}"` is the one
  element of a string, or every element of an array. Bash 5.1+ runs each array element
  as a command string, so each element is compared whole, then split. This removes the
  `declare -p` test and its separate fork. Compared with the old function, the only new
  matches are statements bash really runs from `PROMPT_COMMAND`:
  - an array element holding `;` (`('a; b' c)` now finds `b`);
  - an array element with whitespace around it;
  - a whole string whose `;` is quoted.
- **No pathname expansion.** `set -f` is set inside the subshell before the only unquoted
  expansion, so there is no directory scan, and the outcome does not depend on
  `nullglob`, `failglob`, `GLOBIGNORE` or `nocaseglob`.
- **Whitespace is checked, not trimmed.** First the entry's leading whitespace is measured
  with `%%[![:space:]]*`. Then the entry must start with that lead plus `$1`, and contain
  no non-space after it. Every pattern here is a literal prefix followed by `*`, or
  `*[![:space:]]*`. Both are linear. Nothing uses `##*…` (quadratic in trailing
  whitespace), `#"literal"` (quadratic in the literal's length), slicing (worse than
  linear in UTF-8 on 3.2), or `%[[:space:]]` (quadratic in UTF-8 on 3.2). A `$1` ending in
  whitespace equals no trimmed entry, as before. That is tested only for entries at
  least as long as `$1`.
- **Many short entries against a long command.** An entry shorter than `$1` is skipped by
  its length, before `"$lead$1"` is built. So the per-entry cost does not depend on
  `$1`'s length. At most `n / |$1|` entries reach the concatenation.
- **The user's locale and `nocasematch` are untouched.** `[[ == ]]` compares exactly as
  the old `[[ "$1" == "$entry" ]]` did.
- **Errors stay in the subshell.** `set +eu` is set inside it. `IFS` is set with
  `builtin declare`, so a readonly `IFS` makes it fail without ending the subshell before
  the whole-element comparison. The subshell then splits on the user's `IFS`, as the old
  function did. `set`, `declare`, `echo` and `exit` all go through `builtin`. A function
  named `local`, `read`, `continue` or `:` is never called.
- **Command substitution rather than `( )`.** Under `set -T`, bash 5.2 re-runs the DEBUG
  trap inside a `( )` subshell. That reaches this function again and recursed until it
  crashed (a segfault, measured). A command substitution does not re-run it on 5.2.37 or
  3.2.57, and the old `$(declare -p)` was one too.
- **The parent shell** runs only `[[ -n "$1" ]]` and `[[ "$(…)" == y ]]`. It writes no
  variable and changes no option. Its one caller uses it in an `&&` list, so `set -e`
  cannot end the shell on a miss.

Not defended: a readonly `IFS` changes the split exactly as it did before (`first;second`
under a readonly default `IFS` misses `second`, old and new). On bash 3.2, a readonly `IFS`
holding `*` makes `[[ == …* ]]` take the `*` literally, so such entries are missed. The
whole-element comparison still answers. Making `__tervin_*` names readonly yields "not an
entry" plus a diagnostic, and leaves nothing behind.

## Measured

`probe.sh` and `probe2.sh` give function-level checks and timings. `sizes.sh` scales one
entry. `interactive.sh` drives `bash -i`. All ran on bash 3.2.57 (macOS `/bin/bash`, under
`en_US.UTF-8`) and on 5.2.37 (Debian, the local `golang:1.26` image). Each figure is one
lookup.

| input | old 3.2 | new 3.2 | old 5.2 | new 5.2 |
|---|---|---|---|---|
| 64 KiB entry, matched | 0.024 s | 0.015 s | 0.006 s | 0.003 s |
| `:;` × 8,000, miss | 0.056 | 0.026 | 0.031 | 0.009 |
| `:;` × 16,000, miss | 0.090 | 0.044 | 0.060 | 0.018 |
| `:;` × 32,000, miss | 0.162 | 0.072 | 0.123 | 0.032 |
| `:;` × 32,000 then `b`, hit `b` | 0.160 | 0.193 | 0.117 | 0.092 |
| `true` + 4,096 / 8,192 / 16,384 spaces | 0.55 / 2.21 / 8.76 | 0.009 / 0.009 / 0.012 | 0.19 / 0.73 / 2.83 | 0.002 / 0.003 / 0.003 |
| `:;` × n vs an n-byte command, n = 4k / 8k / 16k | 0.28 / 1.02 / 3.91 | 0.018 / 0.028 / 0.043 | 0.05 / 0.15 / 0.55 | 0.006 / 0.010 / 0.017 |
| 64 KiB `a` vs a typed 32 KiB `a…ab` | 0.018 | 0.019 | 0.005 | 0.004 |
| `" $big ;x"`, big = 16/32/64/128 KiB, matched | | 0.014 / 0.018 / 0.027 / 0.051 | | 0.005 / 0.005 / 0.006 / 0.011 |

Old and new give the same answers, on both versions, for:
- trimmed `' other'`; `ls` (miss); `$'a\nb;c'` finds `c`; `$'\t x \n;'` finds `x`;
- `'x '` vs `x`, `true` vs `true true` and `ab` vs `a` (all misses); `echo a\;b` finds `b`;
- U+2003 around `true` under UTF-8 (3.2 match); `nocasematch` `É`/`é`, scalar and array;
- readonly default `IFS` with `first;second` (both miss `second`);
- `readonly entry`/`rest`; `declare -i entry`; functions named `set`, `declare`, `read`;
- `noglob` on or off before the call (left as it was); `set -e` around a miss and a hit;
- readonly `LC_ALL` with `set -e` and an array;
- a `local` wrapper function (no global is left set);
- readonly `__tervin_entries` (no false match);
- `set -T` with a DEBUG trap.

Differences, all intended:
- a file `true x` (old misses, new matches);
- `nullglob` (old dropped the entry); `failglob` (old aborted the trap with "no match");
- `set -u` with `PROMPT_COMMAND` unset (old: unbound-variable error; new: a miss);
- readonly `IFS='*'` (old missed when a file matched, and printed a diagnostic);
- an array element holding `;` (above).

Interactive `bash -i` on both versions, with `PROMPT_COMMAND='true [x]'` and a file
`true x`:
- old: reports its own sourcing line, then lags one command behind;
- new: reports `echo gl[o]b-marker-4[2]` (output `glob-marker-42`, so globbing is on),
  then `echo second`, each with its exit status.

## Test

`a_bash_prompt_entry_a_file_name_would_match_is_still_a_prompt_entry_and_globbing_stays_on`
in `crates/shell-integration/tests/real_shells.rs` runs for every bash (`every_bash()`).

- **Setup.** A login bash with `HOME` set to a scratch directory. The directory holds
  1,000 files plus `true x` and `glob-marker-42`.
- **`.bash_profile`.** It runs `cd "$HOME"`, `builtin set +f`,
  `shopt -u failglob nullglob`, `unset GLOBIGNORE PROMPT_COMMAND` and
  `PROMPT_COMMAND='true [x]'`.
- **Typed.** `echo gl[o]b-marker-4[2]`.
- **Asserted.** No command is reported before typing. Exactly the typed line is reported
  after it, with exit 0. `glob-marker-42` is printed on its own line.
- **Result.** It fails on the old hook (`commands_before_typing` is 1). It passes on the
  new one, and all eight bash tests in the file pass in 1.1 s.

Round 2's P3 (a readonly `GLOBIGNORE` set before the profile runs) is not handled: the
fixture cannot undo a readonly variable, and no startup file on the test's path sets one.
