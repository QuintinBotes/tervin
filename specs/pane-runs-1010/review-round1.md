# Review round 1

One read-only Codex review (`gpt-6.3-astra`) of `origin/batch-4...1591872e` and the uncommitted test changes of that
moment. Its verdict was **NO-GO**. It ran the hooks in bash 3.2, zsh, fish, PowerShell and nushell and read the rest. There
was no second round, so nobody but the author has read the fixes. The fish, PowerShell and nushell fixes were **not run**:
those shells are not installed here, and the tests for them return early.

## P1

| Finding | Answer |
|---|---|
| 1. A readonly `safe`, `rest` or `n` ends bash's prompt hook, and commands are no longer recorded | Fixed: the encoder's names are Tervin's own, in bash and zsh. `strict_options_and_a_readonly_name_of_the_users_do_not_stop_the_marks` has the three. |
| 2. PowerShell strict mode with no `node` stops the prompt | Fixed: the missing answer is looked at first, and the whole report is in a `try`. Not run. |
| 3. A `KUBECONFIG` that is a list stops nushell's prompt | Fixed: joined with `:`, and in a `try`. Not run. |
| 4. fish runs a `node.fish` of yours to say whether `node` is a function | Fixed: its file is looked for first. The test needs fish. Not run. |

## P2

| Finding | Answer |
|---|---|
| Labels stay while `docker run -it alpine` or `env bash` has the prompt | Fixed: a line that could open a shell takes them away until it ends, and so does a prompt nobody signed. |
| PowerShell keeps them all through `ssh` | Fixed: it says `late=1`, and a Return takes them away until the next prompt. The builder's half is tested, PowerShell's was not run. |
| A custom `IFS` corrupts an encoded name | Fixed: quoted. The strict-options test has `IFS=3`. |
| bash looks before direnv has set the environment | Fixed: said last. `a_bash_prompt_hook_that_changes_the_environment_is_run_before_it_is_said`. |
| bash 3.2 names a `KUBECONFIG` that is not exported | Fixed: nothing is said there. |
| A broken later kubeconfig is passed over | Fixed: every file is read. |
| `/opt/node-red/3.1.4/bin/node` is taken for Node 3.1.4 | Fixed: the folder's name is one of a short list. |
| Labels stay when the supervisor is lost | Fixed, with a test. |
| The palette can show one pane's answer over another | Fixed: dropped when another pane has the focus by then. |

## Small

| Finding | Answer |
|---|---|
| Three hooks count the field's name in the 1,024 characters | Left: the limit is only there to bound the work. |
| A report between the first question and the listener is missed | Fixed: asked again once it listens. |
| A test asks fish for its bash version | Removed. |
| No test of reversed answers or of a lost supervisor | Added. |
| The label's assertion in `columns.test.ts` is gone | Left out: that test reads literal test ids, and these three are built from the name. |

## Run afterwards

The coordinator ran the final hooks in throwaway containers on 2026-12-28, at a real prompt for fish 4.8.1 and nushell
0.118.0 and by calling `prompt` in PowerShell 7.4: no `node`, a `node` function, odd characters, a value over the limit, a
`KUBECONFIG` that is a list or no text at all, one that is not exported, an autoloaded `node.fish` (not run), and
PowerShell's strict mode. All gave the label they should. Strict mode showed two faults older than this work, both fixed: the
hook read `__TervinLoaded`, `__TervinK0` and `LASTEXITCODE` before they were set. nushell before 0.106 has no
`get --optional`, which the hook used already, so it does not load there.
