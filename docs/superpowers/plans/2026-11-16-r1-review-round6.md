# Review round 6: the classifier and the notebook write paths after round 5

Run by the owner on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-r1-review-brief-round6.txt` (codex-cli 0.169.0; 342,365 tokens) against 53dce75 on wave-0-land-what-exists. The final answer is recorded below unedited.

```

Read-only review completed; no files changed. I read `CLAUDE.md`, rounds 1–5, all nine commits with `git show`, and the requested baseline diff. The existing prebuilt executable passed 114 classifier, policy and Guided tests, including the 22,122-line floor/coverage corpus. I did not rebuild or run filesystem-mutating tests. New counterexample ratings below are derived from source; shell-expansion examples were checked using harmless functions that printed arguments.

- **F1 — OPEN (`0371a93`).** The reported `${x:=…}` and `${x:-…}` examples now ask, but `: "${x[0]:=--force}"; git push "$x" origin main` remains Low in Bash.
- **F2 — OPEN (`92347be`).** Both reported `git -c remote.origin.… push` examples now ask, but `set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin` remains Low.
- **F3 — OPEN (`a00f3bf`).** The three reported literal examples now ask, as do forced checkout, switch discard, ordinary worktree restore, branch `-D`, long force spellings and `reset --har`; however, `git </dev/null checkout -f -- .` remains Low.
- **F4 — CLOSED (`9c879ad`).** Make `.tervin`, record it, rename it outside and install a symlink at its name: opening refuses, and final accounting reports the possible surviving creation.
- **F5 — OPEN (`0ab7bcd`).** The original moved-ancestor/returned-leaf sequence is refused. However, rename a newly made directory away before its identity read, let that read fail, then install a replacement before opening: the walk can succeed without accounting for the original.
- **F6 — CLOSED (`d457fde`).** Substitute an empty directory either before identity recording or after cleanup’s identity check: successful removal now describes the empty directory removed at the checked name and explicitly allows the original creation to survive elsewhere.
- **Early symbolic-link exit — CLOSED.** Make `notebooks`, then plant `plan.md` as a symlink before the final check: refusal passes through accounting; the nonempty directory is retained and reported.

The three later classifier commits:

- **`c54c531` — PARTIAL.** Push `--delete`, `-d`, `--prune` and `--mirror` ask at Critical, consistent with force push/mirror; **`:ref` remains Low**, explicitly deferred in the implementation.
- **`6ddcf36` — PARTIAL.** Literal stash drop/clear, explicitly timed reflog expiry, `gc --prune=…`, `update-ref -d`, forced worktree removal, `rm -f`, branch `-f`/`-M`, checkout `-B` and switch `-C` ask at High, consistent with hard reset. Remaining expiry/pruning and option-exemption gaps are listed below.
- **`6c64f50` — PARTIAL.** All fourteen listed variables ask in the tested prefix/`env`/`export` forms; literal program values can raise the assessment further. Standalone assignments under `set -a` disappear before this check.

No compatibility lowering or widened Allow coverage was found. The frozen implementation matches `c1a352a` after its documented deletions; `assess` takes the maximum using the original whole line. Non-Exact Allow coverage additionally requires the frozen covering check. Exact rules and standing grants retain their existing exceptions. The corpus is useful regression evidence, not proof that destructive commands are completely classified.

Blocking findings follow. All are **P2** under this round’s criteria.

1. **Parameter-assignment targets are incompletely tracked.**  
   [classify.rs:635](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:635)

   These remain Low:

   ```sh
   # Bash; x initially unset
   : "${x[0]:=--force}"; git push "$x" origin main

   # Zsh
   : "${x::=--force}"; git push "$x" origin main
   ```

   Both construct a force push. The scanner recognizes only `=` or `:=` immediately after the bare name, so neither assignment records `x`. Track these targets or conservatively retain uncertainty through their later consumption. Zsh documents `::=` as unconditional assignment. [Zsh expansion source](https://raw.githubusercontent.com/zsh-users/zsh/master/Doc/Zsh/expn.yo)

2. **Assignments consumed implicitly by Git are dropped.**  
   [classify.rs:685](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:685), [classify.rs:754](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:754)

   ```sh
   set -a; GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin
   set -a; GIT_SSH_COMMAND='git -C /project reset --hard; ssh'; git fetch
   ```

   Both remain Low. Assignment-only segments disappear unless a shell expansion reads their names; Git’s implicit environment reads do not satisfy that condition. Consequently, neither `GIT_CONFIG_*` nor the program-variable check sees these assignments. Preserve relevant assignments before dropping segments.

3. **Redirections between `git` and its subcommand hide the operation.**  
   [classify.rs:95](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:95)

   ```sh
   git </dev/null checkout -f -- .
   git </dev/null push --force origin main
   git </dev/null branch -D topic
   ```

   All remain Low. `git_subcommand` takes `</dev/null` as the subcommand; the shell removes that redirection from Git’s arguments. Remove shell redirections wherever they occur before identifying the subcommand, or ask when that reading is uncertain.

4. **Empty-source push refspecs still delete remotely at Low.**  
   [classify.rs:2037](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2037)

   ```sh
   git push origin :main
   git push origin :refs/tags/v1
   ```

   Classify these consistently with `--delete`. Preserving a no-sentence test is not a reason to omit the safeguard: a specific deletion finding can supply its own accurate reason while ordinary push remains absent from `KNOWN`. Keep the lone matching refspec `:` distinct. [Git push documentation](https://git-scm.com/docs/git-push)

5. **An option value can trigger restore’s safe exception.**  
   [classify.rs:250](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:250)

   ```sh
   git restore --pathspec-from-file --staged
   ```

   With a file named `--staged` containing a tracked pathname, Git restores that file’s worktree contents. Tervin instead reads the filename as the staged-only option and returns Low. The same problem occurs with a pathspec file named `-S`. Consume option values before applying exceptions; a token’s spelling alone cannot establish its role. [Git checkout/restore implementation](https://raw.githubusercontent.com/git/git/v2.54.0/builtin/checkout.c)

6. **A cancelled dry run still suppresses pruning classification.**  
   [classify.rs:302](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:302)

   ```sh
   git prune --dry-run --no-dry-run
   ```

   This remains Low because any occurrence of `--dry-run` suppresses the finding. Git’s later negation disables the dry run, allowing unreachable objects to be deleted. Resolve ordered positive/negative options, or ask on conflicting forms. [Git option parser](https://raw.githubusercontent.com/git/git/v2.54.0/parse-options.c), [prune implementation](https://raw.githubusercontent.com/git/git/v2.54.0/builtin/prune.c)

7. **Long-option shortening is not applied to every option the rules read.**  
   [classify.rs:1191](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:1191)

   ```sh
   git clone --conf core.sshCommand='git -C /project reset --hard; ssh' host:repo
   ```

   This remains Low, whereas the full `--config` spelling asks and lifts the command. Clone accepts the unique shortening and applies this configuration before fetching. Extend recognition to this option too. [Git clone documentation](https://git-scm.com/docs/git-clone), [Git option parser](https://raw.githubusercontent.com/git/git/v2.54.0/parse-options.c)

   The helper also accepts ambiguous prefixes without checking uniqueness. That generally over-asks on commands Git rejects; the dangerous unrelated-token mistake is finding 5.

8. **Additional literal worktree-discard operations remain Low.**

   | Location | Example and required condition |
   |---|---|
   | [classify.rs:198](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:198) | `git checkout README.md`, with a modified tracked file and no corresponding branch, discards its unstaged changes. |
   | [classify.rs:2230](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2230) | `git checkout-index -af` overwrites existing worktree files; `git read-tree --reset -u HEAD` can discard worktree changes and obstructing untracked files. |
   | [classify.rs:2211](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2211) | During a stopped rebase, `git rebase --abort` and `git rebase --skip` discard uncommitted conflict-resolution work. Both use a hard reset internally. |

   Cover these operations or mark their ambiguous forms unread. Leaving a single checkout operand Low cannot distinguish a branch switch from file restoration without additional evidence. [Checkout documentation](https://git-scm.com/docs/git-checkout), [checkout-index documentation](https://git-scm.com/docs/git-checkout-index), [read-tree documentation](https://git-scm.com/docs/git-read-tree), [rebase implementation](https://raw.githubusercontent.com/git/git/v2.54.0/builtin/rebase.c)

9. **Local branch/ref deletions remain Low.**  
   [classify.rs:259](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:259), [classify.rs:2230](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2230)

   Examples are `git branch -d merged`, `git tag -d v1`, `git symbolic-ref --delete refs/remotes/origin/HEAD`, `git remote prune origin`, and `git fetch --prune --prune-tags origin`.

   The last two require stale refs/local-only tags to remove. These meet this round’s explicit branch/ref-deletion criterion even where Git checks merged status. Cover the deletion forms while retaining read-only forms. [Branch](https://git-scm.com/docs/git-branch), [tag](https://git-scm.com/docs/git-tag), [symbolic-ref](https://git-scm.com/docs/git-symbolic-ref), [remote](https://git-scm.com/docs/git-remote), [fetch](https://git-scm.com/docs/git-fetch)

10. **Other explicit expiry/pruning forms remain Low.**  
    [classify.rs:286](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:286), [classify.rs:297](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:297), [classify.rs:2230](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2230)

    Examples:

    ```sh
    git reflog expire --all
    git reflog drop --all
    git gc --prune
    git repack --cruft -d --cruft-expiration=now
    ```

    Default expiry ages still remove old records/objects; they do not make the operation read-only. Plain `git gc` can also prune using its configured/default retention. Cover these named expiry/pruning operations. [Reflog](https://git-scm.com/docs/git-reflog), [gc](https://git-scm.com/docs/git-gc), [repack](https://git-scm.com/docs/git-repack)

11. **A failed creation-identity read permits unchecked continuation.**  
    [commands.rs:9965](/Users/quintinbotes/Projects/tervin/crates/tervin-app/src/commands.rs:9965)

    Sequence for `notebooks/plan.md`:

    1. Start with `.tervin` present and `notebooks` absent.
    2. After `mkdirat`, rename `notebooks` to `/outside/saved`.
    3. Let `identity` return `ENOENT`.
    4. Install a replacement `notebooks` before `open`.
    5. All held directories pass location checks; the helper returns success.

    `made_as` becomes `None`, so `is_some_and` skips verification. The recorded error is consulted only during refusal accounting, which success bypasses. Refuse after a failed identity read while retaining its creation record for accounting. This also contradicts [SECURITY.md:515](/Users/quintinbotes/Projects/tervin/SECURITY.md:515) and the doc comment’s identity guarantee.

12. **The documented sampling limitation does not cover serial ancestor checks.**  
    [SECURITY.md:517](/Users/quintinbotes/Projects/tervin/SECURITY.md:517), [SECURITY.md:537](/Users/quintinbotes/Projects/tervin/SECURITY.md:537), [commands.rs:10007](/Users/quintinbotes/Projects/tervin/crates/tervin-app/src/commands.rs:10007)

    Make `.tervin/notebooks`, then let the final loop sample `.tervin` inside. Move it permanently to `/outside/moved`, create replacement `/project/.tervin`, and move only `notebooks` into that replacement before its sample. Every sample passes; the save can succeed while the original held `.tervin` remains outside.

    No out-and-back movement of that ancestor is required. Document that locations are sampled separately, that an ancestor can move after its final sample, and that success does not establish simultaneous final containment of all held directories. The existing out-and-back statement remains true for `replace_beside`, but is insufficient for the notebook walk.

The accepted cleanup limit is now accurately stated: either short substitution window can remove **one substituted empty directory per removal attempted**. The successful-removal wording does not claim the original creation is gone. I found no new unsafe-block soundness defect or descriptor leak: initialized-stat checks, CString lifetimes and `OwnedFd` ownership are sound. Production passes `|_| {}` for `WalkMoment`; it performs no interference in release builds.

Nonblocking **P3** notes:

- All four specified ordinary lines now ask at High. Defaults such as `git push origin "${branch:-main}"`, dynamically named branch creation, and especially `GIT_PAGER=cat git log` are common enough to create approval-fatigue risk. The configuration checks also count harmless mentions such as `git commit -m 'set EDITOR'`. See [classify.rs:1166](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:1166) and [classify.rs:1272](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:1272).
- `explain.rs`, its `Option` API and `KNOWN` table are unchanged: no generic sentence for push/restore/branch/amend was added. However, new findings can still produce misleading Guided prose for opposite behavior: `git rm -nf README.md` says it discards changes despite being a dry run. See [classify.rs:237](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:237).
- Rebase’s continuation options still use exact matching: `git rebase --cont` asks while `--continue` stays Low. See [classify.rs:2211](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:2211).
- Round 5’s awk false positive remains: `awk 'BEGIN { print "system(/" }'` asks. See [classify.rs:1352](/Users/quintinbotes/Projects/tervin/crates/rules-engine/src/classify.rs:1352).

**Classifier commits: NO-GO.** Close findings 1–10 with asking regressions, preserve the floor/coverage restrictions, and update the colon-refspec Guided test to permit the specific deletion reason.

**Write-path commits: NO-GO.** Close finding 11 by refusing and accounting after failed identity recording; close finding 12 by accurately documenting serial sampling and its residual-directory consequence. The accepted empty-directory removal limit needs no further tightening.
```
