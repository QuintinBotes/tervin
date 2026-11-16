# R1 adversarial review, round 4 (Codex v0.169.0, read-only, 2026-11-15)

Run by the owner on `wave-0-land-what-exists` at `6376c20`. The reviewer's answer follows unedited.

Verdicts: classifier NO-GO (C1 at the covering check, C2 through a substitution), policy plan revision 4 GO, write paths NO-GO (W3 bookkeeping and cleanup).

```text
Read-only review. No files changed. I inspected the requested diff and commit log. I did not build, run tests, or execute destructive examples; the results below are from source inspection.

Round 3 findings

C1: OPEN at the policy boundary; CLOSED for classification itself.

classify() and inspect().line both compare the current whole-line assessment with legacy::classify() on the original whole line. Different segmentation cannot pair the wrong segments in that comparison.

However, policy.rs:145 consults expand_line(action).fully_read() without the legacy reading, before reaching the floored classifier.

Concrete input:
git commit -c core.editor=vim

With an enabled Program("git") Allow rule and no matching RequireApproval rule, the current expansion is fully read and the allow rule wins. The frozen expansion marked this configuration spelling opaque, so the old covering check refused coverage and classification asked. The assessment floor therefore does not preserve the gate’s previous behavior.

Exact-action grants remain explicit approvals and already bypassed classification; that is not a newly introduced regression.

C2: OPEN.

The reported input is fixed:
force=force; git push --$force origin main

But command substitution in the same risk-bearing argument still hides the force flag:

git push --$(printf force) origin main

The splitter lifts printf force and removes the substitution from the host word. It assesses a harmless printf and git push -- origin main, both Low. The shell constructs --force.

The author’s listed environment-variable cases, x=-rf; rm $x build, and literal checkout -f / branch -D do not independently block this round: they were not the closure conditions round 3 imposed. The example above directly defeats C2’s expansion fix and must close.

C3: CLOSED for the reported generator.

" ".repeat(n) + "(".repeat(n) + "true" + ")".repeat(n)

The scanner now discards leading whitespace and tests current.is_empty(), eliminating the repeated trim. I found no additional demonstrated super-linear path or unbounded recursion in the inspected code. This is source analysis, not a measured complexity test.

P3: CLOSED for the reported input.

awk 'BEGIN { print "system(" }'

It remains Low. Round 2 finding f stays closed: whenever a slash could trigger the regex/division ambiguity, the preliminary system( check still applies. Without a slash, that ambiguity cannot hide the call.

There remains a narrower usability defect, listed below.

W1: CLOSED for the reported root-fallback attack.

With project /profiles and plans root /profiles/a/plans, recording /profiles/a/plans/link/victim.md where link points to /profiles/b/plans is refused. The longest textual root is selected once; failed resolved containment cannot fall back to /profiles.

W2: CLOSED for the reported pathname swaps.

Replacing /project/plans with a symlink to /private cannot redirect the eventual open. The parent is opened and checked, and the final file is opened relative to that descriptor with O_NOFOLLOW. A final-file symlink or FIFO swap is also refused.

A held directory can still be moved after its location sample. The read does not perform a second location check. As with the disclosed write limitation, holding a descriptor does not pin its location.

W3: OPEN.

The ordinary completed-walk case now checks location and attempts reverse-order cleanup. Failed descent can still leave an untracked created directory outside, and cleanup can remove a replacement directory it did not create. Concrete sequences follow below.

Write contract: CLOSED for replace_beside’s sampling and cleanup-by-name qualification.

Its comment now explicitly describes out-and-back success, replacement of an existing destination, and unlinking whatever occupies the destination name. SECURITY.md describes those essential limits too. Its notebook cleanup statement remains too strong for the failed-descent case.

Bounded retrying and unsafe ownership: CLOSED.

retrying returns after at most 101 failed interrupted calls. I found no descriptor leak in the inspected ownership/error paths, no uninitialized stat read, and no F_GETPATH buffer overrun. Cleanup syscall failure can still leave filesystem entries; descriptor cleanup does not undo them.

The earlier round 3 dispositions a–h remain closed for their reported concrete inputs, except a’s broader preservation requirement remains open as C1 above.

New and remaining findings

P1 — Covering Allow rules bypass compatibility protection.
crates/rules-engine/src/policy.rs:145
Input: git commit -c core.editor=vim
Precondition: Program("git") Allow rule.

The current fully_read result permits an allow decision that the frozen parser’s opaque result prevented. Preserve the old covering-check restrictions as well as the old assessment level.

P2 — Command substitution still hides a force push.
crates/rules-engine/src/classify.rs:223
Input: git push --$(printf force) origin main

Removing the substitution from the host argument loses the fact that it constructs an option. Preserve uncertainty in that word and ask, rather than treating the lifted command as the complete expansion.

P2 — Failed notebook descent loses creation bookkeeping.
crates/tervin-app/src/commands.rs:9891

Concrete sequence:

1. Save notebooks/new/plan.md with .tervin already present.
2. After its containment sample, move .tervin to /outside/moved.
3. Let mkdirat create /outside/moved/notebooks.
4. Rename that new directory to notebooks.saved and install a symlink at notebooks.
5. open_directory refuses the symlink.

descend returns an error before returning the successful creation record. The final outside check has nothing recorded to remove. notebooks.saved remains outside.

Creation bookkeeping must survive failure after mkdirat, and any residual mutation must be reported accurately.

P2 — Notebook cleanup can remove a directory it did not create.
crates/tervin-app/src/commands.rs:9954

Concrete sequence:

1. Move held .tervin outside after its initial sample.
2. Let the walk create notebooks/new.
3. Rename new to saved and put a different empty directory at new.
4. Let the outside check and cleanup run.

unlinkat removes the replacement new directory. The created saved directory survives. “By name” documents the mechanism but does not satisfy W3’s requested ownership guarantee. Either close this race or explicitly revise and review that guarantee, including the possibility of removing another directory.

P3 — Awk strings containing a slash still cause unnecessary approval.
crates/rules-engine/src/classify.rs:1079
Input:
awk 'BEGIN { print "system(/" }'

The preliminary scan sees both slash and system( inside the string and asks. This is nonblocking usability debt; it does not reopen the hidden-launch finding.

Verdicts

Classifier diff: NO-GO.
Close C1’s covering-Allow regression and C2’s command-substitution flag bypass. C3 is closed; the remaining awk false positive is nonblocking.

Policy plan, Revision 4: GO.
Keeping the three old regex rules unchanged and adding three RequireApproval Git rules preserves every old match by construction. RequireApproval already precedes grants and Allow rules. This verdict applies to the plan; implementation still needs the promised serialization, rendering, and policy tests.

Write-path diff: NO-GO.
Close W3’s lost bookkeeping after successful mkdirat followed by failed open. Resolve or explicitly revise and review the directory-replacement cleanup guarantee, and make SECURITY.md accurately describe residual directories and cleanup failures. W1 and the reported W2 pathname-swap attacks are closed.

[exited with code 0]
```
