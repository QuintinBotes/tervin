## Review verdict

**NO-GO.** I found a broader allow-rule coverage regression, forced pushes that standing grants can still answer, and a quadratic path exposed by the new wrapper expansion.

I reviewed `2c8392f8..8da900a5`, the plan, the surrounding classifier and policy code, and the frozen `c1a352a` reader. The ratings below are source-traced. Cargo could not write to the external target directory, and the escalation request failed. I verified the relevant shell behavior directly with zsh, bash, Python, Ruby and OpenSSH. No repository files changed.

## P1 — Release blockers

### 1. Wrapper expansion broadens allow coverage

**Introduced by this diff.** [classify.rs:810](crates/rules-engine/src/classify.rs#L810), [classify.rs:3126](crates/rules-engine/src/classify.rs#L3126), [policy.rs:237](crates/rules-engine/src/policy.rs#L237)

```sh
env 'GIT_SSH_COMMAND=x' true; setsid git status
```

With an allow regex of `^(env|true|setsid|git)\b`:

| | Base | HEAD | Expected |
|---|---|---|---|
| Classification | High | High | High |
| Allow coverage | False | True | False |
| Decision | Ask | Allow | Ask |

At the base, the expansion contains no git command, so the `GIT_SSH_COMMAND` assignment produces an unread finding. At HEAD, following `setsid` introduces `git status`, suppressing that finding.

The fallback in `read` preserves the old **rating**, but `covers_everything_that_runs` consults only the new expansions and the frozen reader. Both accept the regex.

The policy needs the earlier wrapper expansion as an additional coverage requirement for each reading.

### 2. Equal-level readings discard force-push evidence

**Present at the base, still unresolved by #152.** [git.rs:132](crates/rules-engine/src/git.rs#L132), [classify.rs:3015](crates/rules-engine/src/classify.rs#L3015), [policy.rs:1133](crates/rules-engine/src/policy.rs#L1133)

```sh
git -C . push --force-with-lease>push.log origin main
```

| | Base | HEAD | Expected |
|---|---|---|---|
| Classification | High | High | High |
| With standing grant | Allow | Allow | Ask |

The written reading sees an unread push with `--force-with-lease>push.log`. The shell reading removes the redirection and correctly identifies the lease. Both readings are High, so `assess` retains the first reading's reasons.

`forces_a_push` searches only those retained reasons. The regex also misses the intervening `-C .`.

Propagate force-push evidence independently of the winning assessment. Comparing human-readable reason strings is particularly fragile here.

### 3. SSH options after the destination hide forced pushes

**Present at the base, still unresolved by #166 and #152.** [classify.rs:2372](crates/rules-engine/src/classify.rs#L2372)

```sh
ssh host -p 2222 git -C . push --force origin main
```

**Base Low → HEAD Low. Expected Critical and Ask despite a grant.**

OpenSSH accepts client options after the destination. I confirmed this using `ssh -G -F none`, without connecting to a host.

`ssh_command` stops parsing options at `host`. Consequently, the expanded script starts with `-p`, and the classifier never reaches git.

The same defect leaves `ssh host -o ProxyCommand=helper` Low instead of High.

### 4. New wrapper expansion exposes quadratic work

**Introduced for this input by the diff. The underlying scanner predates it.** [classify.rs:1516](crates/rules-engine/src/classify.rs#L1516), [git.rs:913](crates/rules-engine/src/git.rs#L913)

A reproducible one-million-character input, expressed as a Rust constructor:

```rust
format!("busybox printf %s -{}xxxxx", "commands".repeat(124_997))
```

**Base Low → HEAD Low. Expected Low with linear work.**

Following `busybox` exposes `printf` to `sets_shell_state`. For every occurrence of `commands`, `names_a_state_parameter` scans the preceding alphabetic prefix again using `before[1..].bytes().all(...)`.

Every occurrence fails the trailing name-boundary test, so the search continues. The accumulated prefix lengths are quadratic, approximately 62 billion byte checks in one reading.

Track the alphabetic option prefix once per word. Add this input to the bounded-time regression tests.

### 5. Continued here-document lines already violate linearity

**Present at the base.** [classify.rs:1300](crates/rules-engine/src/classify.rs#L1300)

```rust
format!("cat <<EOF\n{}x\nEOF\n", "x\\\n".repeat(333_328))
```

**Base Low → HEAD Low. Expected Low with linear work.**

The Bash reading converts the growing `joined` buffer to a new `String` on every physical line through `trim(&joined)`. A long sequence of continued lines causes quadratic copying. The existing million-opener tests do not exercise this case.

## P2 — Remaining classification errors

| Input | Base | HEAD | Expected | Origin |
|---|---|---|---|---|
| `cat x \| python3 -W ignore` | Low | Low | High | Base |
| `cat x \| ruby -I lib` | Low | Low | High | Base |
| `cat x \| ssh host python3` | Low | Low | High | Base |
| `cat data.json \| python3 -mjson.tool` | Low | High | Low | Introduced |
| `read < f; echo $((REPLY))` | Low | Low | High | Base |
| `read n < f; echo $[arr[0]+n]` | Low | Low | High | Base |
| `read n < f; echo $(( ((1)) + n ))` | Low | Low | High | Base |
| `ls /etc/*(u:root:e:'print hi':)` | Low | Low | High | Base |
| `ls *(.L+1)` | Low | High | Low | Introduced |
| `tar -cI gzip -f a.tar.gz src` | Low | Low | High | Base |
| `watch -x sh -c 'rm -rf /'` | Low | Low | Critical | Base |

The underlying defects are as follows.

- **#643 — Interpreter operands.** [classify.rs:2440](crates/rules-engine/src/classify.rs#L2440) handles Lua's value-taking option alone. Python's `-W` and Ruby's `-I` consume values too. Conversely, attached `-mjson.tool` selects a Python module. SSH's expansion also loses the incoming pipe when `expand_text` creates fresh segments.
- **#233/#234 — Arithmetic.** [classify.rs:858](crates/rules-engine/src/classify.rs#L858) misses implicit destinations such as `REPLY`. Its body scan stops at the first closing sequence, including an inner expression's closing sequence. I verified that both nested examples evaluate the value of `n` and can perform an assignment.
- **#224 — Glob qualifiers.** [classify.rs:2823](crates/rules-engine/src/classify.rs#L2823) stops at the first colon, missing executable qualifiers after a qualifier argument. I verified the example executes `print hi` under zsh 5.9. It also treats the numeric comparison in `L+1` as a function call.
- **#166 — Wrapper and tar options.** [classify.rs:2292](crates/rules-engine/src/classify.rs#L2292) joins `watch -x` arguments despite its direct-execution semantics, destroying the argument boundary around the shell script. [classify.rs:2416](crates/rules-engine/src/classify.rs#L2416) misses `-I` inside a short-option cluster.

## P3 — Additional observations

- **Existing Force push overmatch.** `echo 'git push --force'` is Low at both revisions, but the built-in regex requires approval at both. Expected Low without a Force push prompt under the stated invariant. The plan explicitly retains this regex, so its existing behavior needs to be reconciled with that invariant.
- **Introduced classification duplication.** `forces_a_push` invokes the entire classifier during policy matching, and the normal decision path can invoke it again. Sharing a structured assessment would remove that cost and address the lost-evidence problem.
- **Coverage tests need a new baseline.** The current corpus assertions protect `c1a352a`. They cannot establish that coverage has stayed equally narrow since `2c8392f8`. Add differential coverage assertions against the immediate base, including wrapper-induced changes to line-wide findings.

I found no direct reduction in the numerical risk level relative to `2c8392f8`. The separate earlier expansion in `read` is a sound direction for preserving ratings. Its protection needs to extend to policy coverage, and force-push evidence needs to survive aggregation.

`git diff --check` passed. The working tree remains clean.

**NO-GO**