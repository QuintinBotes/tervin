**What spec 054 (git as an allowlist) does to this issue.** It merged into `v3-p4-models` in #235 on 2026-11-19, after three code review rounds (the four P2s of round 3 fixed by raising levels, under the three-round cap). This issue stays open: 054 closes none of its shell-grammar rows.

054 changes which git lines ask. It closes none of the shell-grammar rows here. `VERSION="$(git describe)"` keeps asking, because its substitution is quoted. 054's commit-message relief (D14) reads only Claude Code's two commit-message forms.

054 makes more git lines ask for shell grammar than any reading before it, and this issue should record that as the cost of D24. T016 measured the corpus on 2026-11-17: 759 lines change level, 748 raised and 11 lowered, and 710 go from Low to asking. The owner reviewed the list, and it is committed as `crates/rules-engine/tests/fixtures/054/changed.tsv`. The corpus measures the floor's safety, not fatigue. The ordinary-work fixture is the fatigue evidence.

These are the lines an agent's day is most likely to meet that newly ask, in rough order:
- a variable or substitution anywhere on a git line (`git add "$f"`, `git commit -m "$msg"`, `cd "$dir" && git status`);
- a revision written `HEAD~1` or `HEAD^` unquoted;
- every push;
- any `git stash` that saves;
- `git checkout <branch>` until a caller has the environment evidence (T027);
- `set -e` or `[ … ]` beside git;
- personal aliases;
- a commit message or search that mentions screen, tmux or nc.

On lines with no git, the costs 054 states are:
- builtins that set shell state (`set -a`, `setopt …`, `typeset -i x`, `set -x`);
- an assignment inside an expansion or arithmetic (`echo ${X:=default}`, `echo $((n++))`, `echo ${x#*=}`);
- an assignment whose value names one of zsh's or bash's state parameters (`msg='run these commands'`).

`set -e`, `set -euo pipefail; npm test`, `echo ${X:-default}` and `echo $((1+2))` stay Low.
