**NO-GO.** The change fixes the reported `false` → ` true` case, but still misattributes ordinary simple commands and introduces two regressions.

I compared the previous and current hooks in real, isolated Bash 3.2.57 PTYs. Bash 5 was unavailable as an executable, so its runtime behaviour remains unverified. Nothing was changed.

## Findings

### P1 — A hidden command can inherit arguments it never received

[tervin.bash:214–218](crates/shell-integration/assets/tervin.bash#L214) — **Pre-existing, incompletely fixed.**

```bash
HISTCONTROL=ignorespace
test x = y
 test x
```

The second command succeeds. Tervin records `test x = y` with exit status 0.

The whitespace boundary accepts additional arguments as evidence of a repeat. This requires neither a pipeline nor a compound command, extending beyond the plan’s stated exceptions. `HISTIGNORE='test x'` reproduces it too.

Require exact equality for simple commands. Treat a subsequent shell operator separately if retaining whole repeated pipelines matters.

### P1 — A readonly `entry` breaks command reporting

[tervin.bash:208–209](crates/shell-integration/assets/tervin.bash#L208) — **Introduced.**

```bash
readonly entry=mine
false
echo $?
true
```

Bash reports `entry: readonly variable`. The first `false` produces a finish mark without command metadata or a start mark. Subsequent commands lose their command marks entirely. The previous hook passes.

Use a Tervin-prefixed local and extend the existing readonly-variable regression test.

### P2 — The previous command becomes part of child processes’ environments

[tervin.bash:305](crates/shell-integration/assets/tervin.bash#L305) — **Introduced.**

```bash
set -a
set +a
echo PREVIOUS
/usr/bin/printenv __tervin_history
```

The child receives the numbered `echo PREVIOUS` history entry. The export attribute survives `set +a`. This unnecessarily exposes previous command text to subsequently launched programs.

Remove the export attribute after each snapshot assignment.

### P2 — An inherited DEBUG trap can defeat the comparison

[tervin.bash:209,305](crates/shell-integration/assets/tervin.bash#L305) — **New comparison failure, pre-existing misattribution.**

Install this before loading the hook.

```bash
trap 'if [[ $BASH_SUBSHELL -gt 0 ]]; then echo TRACING; fi' DEBUG
```

Then run:

```bash
set -T
HISTCONTROL=ignorespace
false
 true
```

The prompt snapshot captures `TRACING` alongside history. The preexec snapshot differs, so the hidden command is recorded as `false` again.

### P2 — Multiline history loses literal content

[tervin.bash:210](crates/shell-integration/assets/tervin.bash#L210) — **Pre-existing.**

```bash
shopt -s lithist
printf '%s\n' 'hi
123 apples'
```

The recorded command loses `123 ` because `sed` strips the history number pattern from every line. Restrict it to the first line.

### P3 — The regression test overstates its coverage

[real_shells.rs:2444–2473](crates/shell-integration/tests/real_shells.rs#L2444) — **Introduced.**

The tested examples pass and the original hook fails the central example. However:

- Adding `ran("test x = y", 1, "test x = y")` followed by `ran(" test x", 0, "test x")` disproves the named claim.
- The initial ` HISTCONTROL=ignoreboth` is itself entered into history under default settings. It does not exercise empty history.
- `recorded()` checks command text and exit status, without checking mark order.

## Compatibility and prompt behaviour

| Bash 3.2 behaviour | Result |
|---|---|
| `ignorespace`, `ignoreboth`, `HISTIGNORE` | Improved, with the prefix failure above |
| `ignoredups` and repeated pipelines | Passed |
| `erasedups` | Repeated compound commands can degrade to their first simple command, as anticipated |
| Empty history, `HISTSIZE=0`, history disabled | Passed for simple commands |
| `set -u`, `set -T` alone | Passed |
| `extglob`, literal glob characters | Passed |
| Ordinary `HISTTIMEFORMAT` | Passed |
| Readonly `HISTTIMEFORMAT` | Existing diagnostic now also occurs at every prompt |
| `$?` and normal mark order | Preserved |

The prompt function saves and returns the original exit status correctly. The extra history read does not replace the DEBUG trap or reorder marks in ordinary use. It does introduce additional observable DEBUG activity under function tracing.

**Merge recommendation:** Fix both P1s and the environment disclosure, then add reproductions to the PTY suite and run against both Bash versions.

## What was done with it

- Fixed, with a case in the test: both P1s, and the exported history.
- Fixed: the numbers `sed` took off the later lines of a multi-line entry.
- Left, and listed in the plan: a DEBUG trap that prints inside every subshell under `set -T`.
- The comment that called the first case an empty history is gone. Mark order is held by
  `strict_options_and_a_readonly_name_of_the_users_do_not_stop_the_marks`.
