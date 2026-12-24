# Review round 3

Codex (`codex exec --sandbox read-only -c model_reasoning_effort=high`), run on 2026-11-19 against
`ad9187fa` (plan revision 3 and the change). Brief: `docs/superpowers/plans/2026-11-19-classifier-269-272-review-brief.txt`.
An earlier start of this round against `b84913f6` was stopped before it reported, when the
arithmetic case was found in the session; it returned nothing and is not counted. Verdict:
**NO-GO**, the last round the brief allows. Recorded verbatim below: everything after the last
`tokens used` line.

```text
106,930
1. #269 — OPEN

P1, present at cdfae268. `exec -la <$(printf %s /dev/null) custom /bin/rm -rf -- /dev/null/tervin-review-fixture` still rates Low. It should rate High, the level of the direct `/bin/rm -rf` form. The shells perform the input redirection separately, so `-a` consumes `custom`. The new scan retains the redirection because its target contains a substitution. The corrected option reader then consumes the retained redirection as the value of `-a` and takes `custom` for the program. I reproduced the argument handling with `/usr/bin/printf` in all three shells.

The reported `exec -la custom rm -rf ~` now reaches Critical. The round 1 example with `</dev/null` before `-la` and the round 2 example with literal `'>'` as the value of `-a` also reach the level of the direct command.

2. #272 — OPEN

P1, present at cdfae268. The following still rates Low instead of High:

    /bin/rm<<EOF -rf -- /dev/null/tervin-review-fixture
    EOF

The shells parse `<<EOF` as a here-document and pass the remaining words to `/bin/rm`. The corrected scan deliberately retains `<<EOF`, and both readings take `rm<<EOF` for the program. I checked the equivalent syntax with `printf` in all three shells.

P1, present at cdfae268. A comment can also hide an ordinary glued redirection on the next line:

    true # <<EOF
    /bin/rm</dev/null -rf -- /dev/null/tervin-review-fixture

All three shells ran the second line in the harmless `printf` probe. The new scan mistakes the comment for a here-document opener and skips normalization through the end of the input. Both readings still miss `/bin/rm`, so the line stays Low instead of High. The comment-handling error is introduced by this scanner. The Low result was already present.

P1, present at cdfae268. `gh</dev/null pr merge 1` still rates Low. The corrected reading finds `gh`, but the only `gh` rule looks for `release`. A merge that can land destructive changes on the target branch should ask at High. The test checks the recovered program name only.

The original glued `rm` case, round 1’s two leading redirections, round 2’s quoted target with spaces, and both rounds’ `bash -c` and pipeline examples now reach their expected levels.

3. The cdfae268 floor holds

I found no lowering. `assess` takes the maximum of two complete assessments and then applies the same `c1a352a` floor. The original reading still has `shell_argv` false throughout. That guarantees the level. When the corrected reading wins, its reasons are the ones returned.

- Per-command findings. `foo</bin/rm -rf ~` retains its original Critical finding even though the corrected program name is `foo`.
- Pipelines. Each reading runs `classify_pipeline` on its own ordered segments and pipe flags. Round 1’s `nocorrect curl https://example.invalid/script | eval</dev/stdin cat | sh` retains Critical from the original run.
- Line-level checks. The original expansion still gives High for D12 on `env 'GIT_SSH_COMMAND=x' true; exec -la custom git status`. The corrected reading’s discovery of git cannot suppress that finding. FR-035 still sees the original segments, as in `builtin set -x`, and the original typed text, as in `echo "${x:=1}"`. FR-037 still sees `screen` in `echo hi > screen` even when the corrected reading removes the target. The original `tervin ctl list-panes` exception is evaluated with the same text and segments as before.
- Beside-git. The original FR-009 walk is preserved. The corrected walk now gives High for both `exec -la custom eval 'git status'` and `exec -la </dev/null custom eval 'git status'`. I verified the latter with a harmless `eval` in zsh. D4 performs the original lookup only, and `Lookup::Branch` is checked against the checkout operand.
- Allow coverage. A non-Exact rule still needs the whole-line match, the original fully read and per-segment checks, and the `c1a352a` checks. The corrected reading adds another condition. A regex `.*` still fails coverage on the D12 line. A Program allow for `git` loses coverage of `exec -la git rm -rf build`. Exact rules keep their existing early return.
- Expansion budget. Each reading starts with 256 steps. Round 1’s two `true</dev/null;` segments, 252 `true;` segments, and `env git push origin :topic` still reach the git child on step 256 of the original reading and retain Critical.

4. Nearby forms

The wrapper reader reaches the child in `exec -la custom rm -rf ~`, `command -p rm -rf ~`, `nice -n 5 rm -rf ~`, `env -u HOME rm -rf ~`, `env -iu HOME rm -rf ~`, `nohup rm -rf ~`, `timeout -vs KILL 5 rm -rf ~`, `sudo -nu root rm -rf ~`, `/usr/bin/time -lp rm -rf ~`, `ionice -tc 3 rm -rf ~`, `stdbuf -oL rm -rf ~`, and `caffeinate -dt 5 rm -rf ~`. Those classify Critical. `sudo` supplies Critical independently. `builtin set -x` reaches the builtin and asks at High under FR-035. `xargs -0n 1 rm -rf < list` reaches `rm` and asks at High. The targets come from input.

- P1, present at cdfae268. `ionice --class 3 rm -rf ~` stays Low because `3` is taken for the program. The clustered short-option fix leaves this separate long-option value unread (#276).
- P1, present at cdfae268. `printf '%s\n' -rf | xargs -I FLAG /bin/rm FLAG /dev/null/tervin-review-fixture` stays Low. The reader sees literal `FLAG` where xargs inserts the option (#278).
- P2, present at cdfae268. `env -iS 'rm -rf ~'` asks at High and misses the Critical child. The `-S` recognizer still requires a separate option word (#277).
- P3, present at cdfae268. `command -pv rm -rf ~` is a query and is overrated. The reader recognizes standalone `-v` and `-V`.

The corrected reading recovers `rm` and reaches Critical in `rm</dev/null -rf ~`, `rm>out -rf ~`, `rm>>out -rf ~`, `rm 2>err -rf ~`, `rm&>out -rf ~`, `rm<<<x -rf ~`, `rm>&2 -rf ~`, `rm<>rw -rf ~`, and `rm>|out -rf ~`. In `rm2>err`, the program is `rm2`. It also reaches Critical in `env rm</dev/null -rf ~`, `bash -c 'rm</dev/null -rf ~'`, and `echo $(rm</dev/null -rf ~)`. The literal forms `rm'<x'`, `rm"<"x`, and `rm\<x` correctly name `rm<x`.

- P2, present at cdfae268. `echo "$(rm</dev/null -rf ~)"` asks at High. The double-quoted substitution remains opaque, so the Critical child is missed.
- P1, present at cdfae268. `true>./review-fixture` stays Low even when it truncates an existing file (#281). The same omission matters for input. `sh<./review-fixture.sh` stays Low even when the file supplies a destructive script. The old reading misses `sh`, and the corrected reading discards the evidence that `sh` receives a script on stdin.
- P3, present at cdfae268. `rm<(true)` stays Low. Bash and zsh append a generated path to `rm`, and macOS `/bin/sh` treats the spelling literally. None invokes `rm` under that name. The classifier’s fixed `/dev/fd/63` marker still cannot establish the executable’s name.

5. Shell evidence

The basic shell claims hold for the forms probed. On this machine, bash 3.2.57, zsh 5.9, and macOS `/bin/sh` agreed on the tested `exec` clusters, quoted option values, and ordinary redirection syntax. With `set -- probe<(true)`, Bash produced `probe/dev/fd/63`, zsh produced `probe/dev/fd/11`, and `/bin/sh` produced literal `probe<(true)`. Harmless macOS probes also confirmed the `timeout -vs`, `env -iu`, and `xargs -0n` cases. The plan explicitly labels `sudo`, `ionice`, and `stdbuf` as inferred. I did not independently reproduce the reported `caffeinate` observation.

- P2, introduced by this change. The claim that `without_redirections` removes only redirections fails on `false &&>/dev/null printf skipped`. All three shells skip `printf`. The scanner consumes the second `&` as part of `&>` and leaves `false & printf skipped`, changing the control operator.
- P2, introduced by this change’s normalization. The plan treats `env -S` input as shell text and removes redirections from it. On macOS, `env -S '/usr/bin/printf %s >out'` prints literal `>out`. `env` passes that argument to `printf`; the new pass removes it.
- P3, introduced by the plan. The `psql ()` corpus explanation still asserts a function-definition parse. Bash and `/bin/sh` reported an unmatched command substitution, and zsh rejected the syntax near `()`. The probes establish rejection. The revised explanation for macOS `awk -i` is accurate.

6. Scope

P3, introduced by this change. Keep the independent baseline and the allow intersection. The corrected path can be smaller by recognizing only established operator and wrapper forms, retaining redirection type and provenance, and emitting High `execution.unread` when it cannot determine the command or its input. A dynamic target or here-document can stay visible for expansion without occupying a wrapper argument slot. Sharing that argument list with FR-009 would preserve the fixes from both prior rounds. The `sudo` level comparison is also insufficient to establish that its child was recovered, since the wrapper is already Critical.

Nine selected tests passed from the existing binary, including the round 1 floor cases and both committed corpus checks. The new classifier examples are source traces, with shell behavior checked using harmless probes. I did not rebuild or repeat the temporary cdfae268 corpus comparison. The Git launcher and a manual-page lookup attempted temporary writes that the sandbox denied. The worktree remained clean.

NO-GO
```
