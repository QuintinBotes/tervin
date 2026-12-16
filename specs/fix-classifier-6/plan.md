# fix-classifier-6

Base: `origin/fix-classifier-5` (2c8392f8). Protected surface: the rules engine's classification
(`rules-engine/src/classify.rs`) and its policy (`policy.rs`, the built-in Force push rule). One
Codex review of the built diff (owner, 2026-12-10). Every change raises; nothing lowers a line
that can write, delete, run code or reach the network, and the c1a352a floor stays under all of it.

| Issue | Change |
|---|---|
| #643 | An interpreter with no script and its input piped runs that input (`cat x \| python3`); lua's `-l` takes a value, and only php's `-l` is a lint. |
| #152 | The built-in Force push rule keeps its regex and also holds back a line on which the classifier's git reader finds a forced push (`git -C … push --force`, `-uf`, `+main`), so a grant cannot answer it. No second regex account of git's argv. |
| #224 | A word's zsh glob qualifier holding `e` or `+` (`*(e:…:)`, `*(+fn)`) is unread. |
| #233, #234 | Arithmetic (`$((…))`, `((…))`, `$[…]`, `let`) naming a variable the line set to what it cannot read (a value holding `$` or a backtick, `read`, `mapfile`) is unread. |
| #166 | Read through: `busybox`, `setsid`, `flock`, `watch` and `ssh`'s remote command; `ssh -o ProxyCommand/LocalCommand` and tar's command options are unread. The rest is listed in the hand-back. |

## Review round 1 (NO-GO), and what was done

1. Allow coverage widened by a git the wrapper's command shows (`env 'GIT_SSH_COMMAND=x' true; setsid git status`): the reading without the #166 wrappers is taken beside it and its unread findings kept, so coverage needs both.
2. A lease seen only by a reading not kept (`git -C . push --force-with-lease>push.log origin main`): the rule reads every reading's reasons, the floor's included.
3. ssh options after the destination: read, so `ssh host -p 2222 git push --force …` and `ssh host -o ProxyCommand=…` ask.
4. Quadratic `names_a_state_parameter` (exposed by `busybox printf -commands…`): the option prefix is measured once per word.
5. Continued here-document lines are quadratic: present at the base, not changed.
P2: python `-W`/`-X`, ruby `-I`/`-r`, node `-r` take values, `-mjson.tool` is a module; `REPLY`/`MAPFILE`; nested arithmetic bodies; a qualifier after another's argument; `L+1` is a size; `watch -x` runs argv; tar's `-I` in a cluster. Left: `cat x | ssh host python3` (the remote script loses the pipe, as `bash -c` does).
P3 left: the Force push regex matches `echo 'git push --force'` (at the base); `forces_a_push` classifies the line again.
