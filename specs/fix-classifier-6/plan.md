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
