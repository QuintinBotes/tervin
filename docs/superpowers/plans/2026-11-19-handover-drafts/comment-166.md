**What spec 054 (git as an allowlist) closes here, and what stays open.** It is on `spec-054-git-allowlist`, not merged, with code review round 3 still to run. This issue stays open, and it does not close before that branch merges.

**Closed for git by 054:**
- Environment that runs a program is closed on the line by FR-009 and FR-010, and across lines for `GIT_*` program variables by D12.
- `git submodule foreach` and `git bisect run` ask, because neither subcommand is on the table.
- `git reset --har` asks, because no abbreviation is read (FR-007).
- A variable anywhere on a git line asks (FR-005).

**Still open here.** These are the rows on lines with no git: `busybox`, `setsid`, `watch`, `flock`, `parallel`, `ssh host …`, `vim -c`, `tar --checkpoint-action`, `ssh -o ProxyCommand`, `sed …/e`, `x=-rf; rm $x`, code piped to an interpreter, and `PAGER` across lines. Program wrappers that 054 does not follow (`setsid`, `unbuffer`, `taskset`, or an unknown `foo git …`) also stay here, under reading (i) of 054's review gate. A zsh glob qualifier that runs code on a line with no git (`ls *(e:'…':)`) is #224.

**Added here: variables read as code (D37).** A line with no git that sets any of the following stays as the general classifier rates it:
- `PS4` (run when xtrace is on);
- `PROMPT_COMMAND` (run by an interactive bash);
- `BASH_ENV` (sourced by a `#!/bin/bash` script);
- `PAGER`, `EDITOR` and `VISUAL`;
- `PATH`, `HOME`, `XDG_CONFIG_HOME` and `ZDOTDIR`;
- a `DYLD_*` name;
- a `GIT_*` name that is off FR-011's inert table and outside D12's list.

D37 does not list these for 054. Instead it bounds where such state can reach a Low git line (FR-036). These rows are tracked work outside 054's Low surface.

Under the three-round cap on 054's code review, anything round 3 finds that belongs to the general classifier comes here as an issue of its own.
