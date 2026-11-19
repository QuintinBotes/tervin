# Spec 054 code review, round 3

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-054-code-review-brief-round3.txt` (codex-cli 0.169.0; 171,008 tokens) against 91415ab0 on spec-054-git-allowlist. The final answer is recorded below unedited.

```

**NO-GO.** Round 2’s five inputs are CLOSED, but four P2 gaps remain on 054’s surface. No files changed.

For the three shell-state findings below, use a persistent zsh 5.9 with default options and an executable `./1` that prints a marker. Each input sets `commands[git]` to `1`; a later, separately submitted Low `git status` executes that file. I reproduced this using an existing harmless fixture.

1. **P2 — 054: `env` accepts assignments the wrapper mistakes for its program.**  
   [classify.rs:959](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/classify.rs:959)

   ```sh
   env A-B=1 git push origin HEAD
   ```

   **Code: Low. Required: High.** Assume a repository with a commit and an `origin` remote.

   Both `env_given_an_option` and `child_of` use `take_prefix`, which accepts only ASCII alphanumeric/underscore assignment names. They stop at `A-B=1`, treating it as the program, so no git segment reaches the allowlist.

   macOS `env` accepts `A-B=1` as an environment assignment and runs `git`. I verified that behavior with harmless `/usr/bin/printf`, without executing a push. This is the explicitly followed `env` wrapper’s surface, rather than an unknown external wrapper under reading (i). Unrecognized assignment forms must ask or be consumed correctly.

2. **P2 — 054 design defect: `test` and `[` can assign through `-v` subscripts.**  
   [git.rs:831](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:831)

   ```sh
   echo x | read -A a; test -v 'a[commands[git]=1]'
   ```

   The equivalent `[ -v 'a[commands[git]=1]' ]` also works.

   **Code: Low. Required: High.** `test` and `[` are excluded by `CANNOT_ASSIGN` and absent from `SUBSCRIPT_BUILTINS`. However, zsh evaluates the subscript of the existing array when testing whether its element exists.

   The numeric-comparison experiments recorded in R25 do not establish that these builtins cannot assign. Their exclusion rests on a false premise and leaves FR-035’s command-hash protection open.

3. **P2 — 054: the expansion scanner misses special-parameter subscripts.**  
   [git.rs:1057](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:1057)

   ```sh
   echo $?[commands[git]=1]
   ```

   **Code: Low. Required: High.**

   zsh evaluates this subscript as arithmetic and sets the command hash. The scanner recognizes `$name[` only through an ASCII alphanumeric/underscore run; `?` resets `name_start`, so this body never opens. `echo` supplies no separate state check.

   `$#[…]`, `$*[…]`, `$@[…]` and `$-[…]` likewise evaluated the assignment in zsh. This is an assigning parameter expansion on FR-035’s surface.

4. **P2 — 054: independent bracket stacks close an arithmetic body inside a nested expansion.**  
   [git.rs:1071](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:1071)

   ```sh
   unset x; echo $[ ${x:+]} + (commands[git]=1) ]
   ```

   **Code: Low. Required: High.**

   The `]` inside `${x:+]}` pops the scanner’s outer `$[…]` body. The following `}` closes its remaining tracked body, so the assignment is encountered with every body stack empty. Both text forms behave identically.

   zsh instead finishes the nested parameter expansion first. With `x` unset it contributes nothing, and the remaining arithmetic sets `commands[git]`. The one-pass scan is linear, but its body boundary is incorrect.

Round 2’s closures are input-specific:

| Finding | Status and original input’s result | Named regression holds it |
|---|---|---|
| 1. `env -iu UNUSED_NAME '-Sgit push origin HEAD'` | **CLOSED — High** | `env_given_any_option_asks_and_only_plain_assignments_are_read_through` |
| 2. `echo 'git /tmp/x' \| read -A 'commands?prompt'` | **CLOSED — High** | `a_state_parameter_named_in_any_word_of_a_builtin_that_can_assign_asks` |
| 3. `zstyle :x y git /tmp/x; zstyle -a :x y commands` | **CLOSED — High** | Same test |
| 4. `X='[' printf x` | **CLOSED — High** | `an_assignment_before_a_builtin_is_one_of_the_words_its_rules_read` |
| 5. `git prune -nv` and `git prune --dry` | **CLOSED — High, no Guided sentence** | `a_prune_that_may_be_a_dry_run_is_not_described_as_a_deletion` |

For the remaining questions:

- **Decision 2 with decision 3:** finding 2 above supplies the concrete counterexample. Regenerating the builtin/reserved-word sets from the installed shells matched both fixtures exactly. I found no additional gap involving bounded-name spelling, control-word following, or assignment-prefix loss through followed modifiers.
- **Decision 1:** finding 1 supplies the remaining `env` word-order/assignment gap. I found no additional option-cluster or option-value bypass after the new option guard.
- **Decisions 5 and 6:** findings 3 and 4 are 054’s. The two recorded residuals—`a=comm; n="${a}ands[git]=1"; echo $((n))` and `read n < f; echo $((n))`—belong to the **general classifier**, in individual issues linked to **#166**. Their assignment values contain no bounded state-parameter name as written, and their arithmetic bodies spell no assignment operator. Expanded values and input contents are outside these text predicates. Both still reproduce the hash assignment. They do not call for another 054 review round.
- **Levels, T016 and reasons:** I found no lowering introduced by these answers and no missing corpus change. The active T016 test passed with **759 changed lines: 748 raised, 11 lowered**. The new reasons describe text or uncertainty about what Tervin read; I found no additional FR-025 wording defect.
- **Protected surfaces:** this diff adds no Claude Code hook `allow` response and changes no approvals, audit, ledger, SQLite schemas, IPC command registration, or shell-integration hooks.

Validation: **60 existing prebuilt tests passed**, including the named regressions, T016, git tests, corpus properties and million-opener test. New counterexample levels were traced through HEAD’s source; shell effects were checked directly. I did not rebuild or run the full workspace gates.
```
