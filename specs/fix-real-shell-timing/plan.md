# Plan: bash hook globs PROMPT_COMMAND entries against the working directory (#354)

## What was measured

`real_shells.rs` bash scenarios took 17–32 s each run alone. A timestamped read of one
(`a_login_bash_pane_reports_all_four_prompt_marks_and_a_whole_command`) showed the prompt
drawn at 51 ms, the typed line echoed at 54 ms, and the hook's `7373;cmd=`/`133;C` only at
32.2 s. During the gap `bash` is in state R with no children; `sample` shows it deep in
script execution, not waiting.

The same launch from Python over a pty, with the test's exact environment, answers in
0.03 s from a scratch directory and in 13.2 s with the working directory set to `$TMPDIR`,
which is where `observe_written` starts every pane. `$TMPDIR` on this machine is a
directory whose own entry is 48 MB (`nlink` saturated at 65535).

Cause: `__tervin_is_prompt_entry` in `assets/tervin.bash`, string form of
`PROMPT_COMMAND`:

```bash
local IFS=';'
for entry in $PROMPT_COMMAND; do
```

The unquoted expansion is word-split **and pathname-expanded**. Tervin's own entry,
`[ -n "$__tervin_debug_settled" ] || __tervin_debug_arm "$(trap -p DEBUG 2>/dev/null)"`,
contains `[...]` and `/`, so each call scans the working directory. The function runs from
the DEBUG trap for every `PROMPT_COMMAND` statement and every submitted command, so a
large working directory costs seconds per command. That is the test slowness, and it is a
product defect: every bash pane in a large directory pays it on every command.

The same line has a correctness defect: an entry a file name matches no longer equals
itself. Measured: `PROMPT_COMMAND='true [x]'` with a file `true x` in the working directory
reports `true [x]` as a submitted command (OSC 7373 `cmd=true [x]`, `133;C`) before the
first prompt, and the command the user then types is not reported at all, because
`__tervin_executing` is already set. That is the systemd 259 failure the function exists to
prevent, reached through a file name.

## Change

`assets/tervin.bash`, string branch of `__tervin_is_prompt_entry` only: keep bash's own
`IFS=';'` field splitting, but turn pathname expansion off for the one expansion that
collects the fields, and put the incoming state back before comparing anything, so no
`return` needs cleanup.

```bash
local IFS=';'
case $- in
  *f*) builtin set -- $PROMPT_COMMAND "$1" ;;
  *) builtin set -f; builtin set -- $PROMPT_COMMAND "$1"; builtin set +f ;;
esac
while [[ $# -gt 1 ]]; do
  entry="$1"
  builtin shift
  entry="${entry#"${entry%%[![:space:]]*}"}"
  entry="${entry%"${entry##*[![:space:]]}"}"
  [[ -n "$entry" && "${!#}" == "$entry" ]] && return 0
done
```

The fields go into the function's own positional parameters with the command being
classified last, and are shifted off the front. That shape answers the review rounds:

- Round 1: no new named variable (a caller's readonly or `declare -i` one broke that), and
  no hand-written delimiter test (bash 3.2 under `IFS='*'` broke that).
- Round 2: the split is bash's own, so a 64 KiB entry costs 0.018 s rather than the
  quadratic pattern cuts' 10 s; `builtin set` and `builtin shift`, so a user function of
  either name is not called; no sentinel field, so an integer `entry` sees only the fields
  the old loop saw.
- Not `"${@:2}"` with the command first: bash 3.2.57 joins its words with `IFS` when `IFS`
  is `;`, measured here.

Checked on /bin/bash 3.2.57, normal and `--posix`: the expected answer under `set -u`,
`set -eu`, `set -f` (kept on), `IFS='*'` in the caller, `nullglob failglob extglob
nocasematch`, `declare -i entry`, functions named `set` and `shift`, and an empty
`PROMPT_COMMAND`. A fuzz of 3000 random strings over `a ;x*[]\n\t"'\\é?$0` against the
old function run under `set -f` gave 0 differences. In the 48 MB `$TMPDIR` the call takes
0.010 s.

## Test

`real_shells.rs`:
`a_bash_prompt_hook_a_file_name_matches_is_still_told_from_the_command_typed`, for every
bash on the machine: a scratch `$HOME` with a file `true x` and a `.bash_profile` that
`cd`s there, unsets `PROMPT_COMMAND` (so a system array cannot select the other branch) and
sets `PROMPT_COMMAND='true [x]'`, with `set +f` and `GLOBIGNORE` unset so an inherited
`SHELLOPTS=noglob` cannot hide the defect (round 2); type `echo glob-marker-42`; assert no
command was reported before typing (round 2: a phantom whose text equals the typed line),
every command reported is exactly that line (round 1: a late report of the typed line), and
one exit status 0 after typing. Before the
change it fails (`left: []`, `cmd=dHJ1ZSBbeF0=` reported before the prompt); after it, it
passes. Timing: the before/after numbers per test and for the whole file are recorded in
the issue report.

## Risk

- A user `PROMPT_COMMAND` entry that is itself a glob that *used to* match a file and so
  was compared as the file name: it now compares as written, which is the intent.
- No change to what is emitted, to the DEBUG trap arming, or to the array form.

## Outcome

Round 3 was NO-GO (review-round3.md), so the hook change is out of this branch, per the
three-round cap. The standing findings and the regression test are posted on #354. This
branch changes only the tests: every pane in `real_shells.rs` starts in its own scratch
directory instead of the shared `$TMPDIR`, so the glob scans a near-empty directory.
