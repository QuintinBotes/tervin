# Spec 054 code review, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-17-054-code-review-brief.txt` (codex-cli 0.169.0; 198,220 tokens) against fe24437c on spec-054-git-allowlist. The final answer is recorded below unedited.

```

**NO-GO.** I found seven concrete Low-versus-High counterexamples and one Guided wording defect. No files changed.

The new counterexamples below are source-traced through the current classifier and its floor. I directly checked the cited `env` and zsh behavior without changing files.

1. **P2 — Internal mode tables are exposed as top-level git subcommands.**  
   [git.rs:1758](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:1758)

   Input: `git stash-list`, in ordinary shell state.

   **Code: Low. Required: High**, by FR-006/D1. `table()` searches the same array containing both real subcommands and internal names such as `stash-list`, `remote-prune` and `worktree-remove`. These internal names consequently pass the top-level allowlist without their parent’s checks. Git can resolve them as aliases or external `git-<name>` programs.

   Separate top-level dispatch from mode-table lookup; internal table names must never qualify a top-level command as Low.

2. **P2 — An attached `env -S` value hides a push.**  
   [classify.rs:1083](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/classify.rs:1083)

   Input: `env '-Sgit push origin HEAD'`. State: a repository with a commit and an `origin` remote.

   **Code: Low. Required: High**, by D38/FR-014. The `env` reader recognizes separate `-S`, but not `-S<string>`. Its fallback skips the entire argument and finds no child command. The git allowlist therefore never sees the push. The floor also gives Low.

   Recognize attached split-string values, or ask when this form cannot be read.

3. **P2 — D40’s attached-value matching omits `tervin ctl`.**  
   [git.rs:1045](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:1045)

   Input: `env '-Stervin ctl send-text --pane 1 --submit x'`.

   **Code: Low. Required: High**, by FR-037 and the confirmed attached-value reading. For execution, assume pane 1 exists and External control is enabled.

   `attached_value()` is applied only to the seven `ROUTE_NAMES`. The ctl scan requires an ordinary boundary before `tervin`, so the preceding `S` defeats it in both text forms. Fixing `env` expansion alone does not fix this textual check.

4. **P2 — One ctl-read exemption can cover another textual occurrence.**  
   [git.rs:1011](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:1011)

   Input: `echo tervin; tervin ctl list-panes`, with no special state.

   **Code: Low. Required: High**, by FR-037’s per-occurrence exception and reading (j)(5).

   The function finds only the first `tervin`, then counts later `ctl` words. It counts one occurrence and subtracts one read exemption. But the first `tervin` is outside command position and has `ctl` after it; that occurrence is not exempt. Account for each qualifying `tervin … ctl` occurrence individually.

5. **P2 — Assignment-builtin operands bypass the bracket-assignment check.**  
   [git.rs:863](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:863)

   Input: `typeset 'options[globsubst]=on'`, in zsh 5.9 with `globsubst` initially off.

   **Code: Low. Required: High**, by FR-035’s bracketed-assignment rule.

   `assigns_through_a_subscript()` examines only the first non-prefix word, which is `typeset`. The separate `typeset` predicate sees no option. Zsh nevertheless performs the assignment and turns `globsubst` on; I verified that behavior. The same gap reaches assignment operands of `export`.

   Read bracketed assignments supplied to assignment builtins as well as standalone assignments.

6. **P2 — A clustered `print` option bypasses FR-035.**  
   [git.rs:849](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:849)

   Input: `print -rv 'options[globsubst]' on`, in zsh 5.9 with `globsubst` initially off.

   **Code: Low. Required: High**, by FR-035’s `print -v` bracketed-operand rule.

   The predicate requires an argument starting with `-v`; `-rv` fails it. Zsh reads the cluster as `-r -v` and changes the option to `on`, which I verified. Recognize `v` in accepted clusters or conservatively ask for such bracketed destinations.

7. **P2 — Intermediate symlinks let the lookup read outside its repository and confirm Low.**  
   [repository.rs:152](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/repository.rs:152)

   Input: `classify_in("git checkout feature/topic", …)`, with `dir=/repo` and `git_location=Observed`.

   State: an otherwise ordinary local repository; `.git/refs/heads/feature` is a symlink to `/outside`; `/outside/topic` is a regular file containing a valid nonzero commit ID and newline; `/repo/feature/topic` is absent.

   **Code: Low. Required: High/not confirmed**, under FR-030/FR-031’s confinement and unexpected-link rules.

   Both `symlink_metadata()` and `open(...O_NOFOLLOW)` follow intermediate components. Only the final `topic` is checked, so the worker opens `/outside/topic` and returns `Branch`. The existing symlink tests cover leaf links.

   Walk and open components relative to directory handles without following intermediate links, retaining the explicitly supported gitdir/commondir resolution.

8. **P3 — Guided describes a dry-run removal as a deletion.**  
   [git.rs:2347](/Users/quintinbotes/Projects/tervin-allowlist/crates/rules-engine/src/git.rs:2347)

   Input: `git rm -n -- f`, in a repository containing tracked file `f`.

   **Code: High. Required: High.** The level is correct, but Guided says: “Deletes the named files from the work tree as well as from the index.”

   `rm` is missing from the dry-run dispatch, so its finding retains the deletion sentence. Include its final dry-run state when replacing finding reasons; keep the level High.

For the eleven lowered corpus lines, **six become Low; five remain High**. The proposed list at T016’s recorded scratch path contains:

| Line | Change | Basis |
|---|---|---|
| `GIT_PAGER=cat git log` | High → Low | D7, FR-011 |
| `export GIT_PAGER=cat; git log` | High → Low | D7, FR-009/011 |
| `bash -c 'GIT_PAGER=cat git log'` | High → Low | D7, FR-009/011 |
| `GIT_PAGER=cat command git log` | High → Low | D7, FR-011 |
| `git -c core.abbrev=12 branch topic` | High → Low | D8, FR-012 |
| `2>&1 git -c user.name=x switch` | High → Low | D8, FR-003/012 |
| `git push --mirr origin` | Critical → High | D3, FR-007; D38 still asks |
| `git push --del origin main` | Critical → High | D3, FR-007; D38 still asks |

The remaining three are the generated compound lines beginning `NODE_ENV=production nice -n 5 git --git-dir .git push +main -i`, `eval "nice -n 5 git -c core.editor=vim push +main apply"`, and `FOO=1 time git push +main -c`. Each changes **Critical → High** because `+main` is the repository operand rather than a forced refspec. FR-008/014 supports that correction; none grants Low. I found no additional lowering hidden in those eleven.

I found no executable-body removal in the two FR-032 shapes. The context checks, S1 character restrictions, retained S1 `cat`, and preservation of commands after S2’s delimiter support the specified rewrite.

I found no added Claude hook `allow` response or changes to approvals, audit, ledger, SQLite schemas, IPC registrations or shell-integration hooks. The strip continues to pass no repository evidence.

Validation used the existing prebuilt test binary: **68 relevant tests passed**. The explicitly run T016 gate reproduced **759 changes: 748 raised, 11 lowered**, then failed because the reviewed list is absent, as documented. I did not rebuild or run tests that create repository fixtures.

**Before merge:** close findings 1–7 with regression coverage, correct the dry-run sentence in finding 8, then regenerate the changed-level list and complete T016’s owner review gate.
```
