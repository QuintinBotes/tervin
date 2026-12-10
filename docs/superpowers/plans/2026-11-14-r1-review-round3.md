# R1 adversarial review, round 3 (Codex v0.169.0, read-only, 2026-11-15)

Run by the owner with `codex exec --sandbox read-only - < docs/superpowers/plans/2026-11-14-r1-review-brief-round3.txt` on `wave-0-land-what-exists` at `3ea5428`. The reviewer's answer follows unedited.

Verdicts: classifier NO-GO (C1, C2, C3 must close), policy plan revision 3 NO-GO, write paths NO-GO (W1, W2, W3 must close, and the contract worded accurately).

```text
Read-only review. No files changed. Results are from source inspection against c1a352a and the working tree; I did not build or run tests, or execute destructive inputs.

Round 2 dispositions — classifier

a. OPEN: the original input is fixed, but the no-lowering requirement still fails.
git commit -c core.editor=vim remains High.
However, git -C rebase status was High at c1a352a and is now Low. See finding C1.

b. CLOSED for the awk scanner.
The growing trim_end scan is gone. The original generator,
"awk 'BEGIN{" + " ".repeat(n) + "print 1}'",
now takes linear scanning work. There is another quadratic path in the shell splitter; see C3.

c. CLOSED.
X="$(rm -rf ~)" is retained and asks through unread_syntax.
The generator "$(".repeat(9) + "X=\"$(rm -rf ~)\"" + ")".repeat(9) also retains an unread segment past the bound rather than disappearing.

d. CLOSED.
git $'\0'push --force asks. The exemption now requires the ANSI-C quote to occupy the whole word.

e. CLOSED for the reported input.
</dev/null rm -rf ~ is read as rm and is Critical.

f. CLOSED for both reported inputs.
awk 'BEGIN{x=1./2; system("id"); y=1/2}' asks because the preliminary system( scan finds it.
awk 'BEGIN { print /a|b/ }' remains Low: print now permits a regex term, whose alternation is skipped.

g. CLOSED.
git -calias.wipe='!rm -rf ~' wipe asks and lifts the alias body.
git -c include.path=/tmp/evil.gitconfig status asks. includeIf.*.path is covered too.

h. CLOSED for the six requested forms. Concrete inputs that now ask:
f() { rm -rf ~; }; f
git pu{sh,} --force
{rm,} -rf ~
"$EDITOR" file
git "$subcommand" --force
coproc rm -rf ~
trap 'rm -rf ~' EXIT
alias wipe='rm -rf ~'; wipe

New and remaining classifier findings

C1. P1 — More accurate git parsing still lowers an existing assessment.
crates/rules-engine/src/classify.rs:1636

Input:
git -C rebase status

Precondition: a directory named rebase containing a Git repository.

At c1a352a, subcommand() skips -C and selects rebase, producing High. The working tree correctly consumes rebase as -C’s value and selects status, producing Low.

This is a false positive being corrected, but the review explicitly makes any lowering a P1. Restoring only the commit -c example did not establish monotonicity.

C2. P2 — Expansion in git’s options still hides a force push at Low.
crates/rules-engine/src/classify.rs:863
crates/rules-engine/src/classify.rs:1641

Input:
force=force; git push --$force origin main

The assignment-only segment disappears. The git segment’s subcommand is the literal push, so the subcommand-expansion check does not ask. --$force matches none of the force predicates. Both segments together classify Low, while the shell executes:
git push --force origin main

Failing closed only for expansion in the program and subcommand leaves expansion in risk-bearing arguments uncovered.

C3. P1 — The subshell scanner has quadratic work.
crates/rules-engine/src/classify.rs:298

Input generator:
" ".repeat(n) + "(".repeat(n) + "true" + ")".repeat(n)

Every opening parenthesis calls current.trim().is_empty(). current still holds the same n spaces because opening a subshell does not clear it. The n opening parentheses therefore rescan n spaces each: Θ(n²) work for Θ(n) input.

This happens before expansion budgets apply. The substitution recursion bound does not protect it. I found no separate demonstrated panic or unbounded recursion.

Daily-command costs

"$EDITOR" file already asked at c1a352a: the old program.starts_with('$') check covered it. It is not a newly introduced approval cost.

The following are newly conservative:
awk -f report.awk input.txt
case "$mode" in dev) echo dev;; esac
greet() { echo hello; }

I consider these acceptable costs under the current parser’s limits. A file-backed awk program can start processes; case arms and later function calls cannot safely be inferred from the current flat segments. They need better parsing to become Low safely.

There is an additional avoidable false positive at classify.rs:991:
awk 'BEGIN { print "system(" }'

The raw preliminary scan asks even though system( is inside a string. This is a P3 usability defect, not a release blocker by itself. It undermines the scanner’s stated string-skipping behavior.

Round 2 dispositions — policy plan

The literal git clean -dx gap is CLOSED by the proposed Clean mark.

The broader promise that no replacement matches less than its old regex is OPEN. Revision 3’s finite table does not establish that promise.

P1 — Parsed marks cannot preserve the old regex languages as proposed.
docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md:94
docs/superpowers/plans/2026-11-14-037-policy-follows-the-classifier.md:99
crates/rules-engine/src/policy.rs:836
crates/rules-engine/src/policy.rs:843
crates/rules-engine/src/policy.rs:850

Concrete lines matched by the old rules but missed by the proposed marks:

git push --force-with-lease=refs/heads/main:deadbeef
git reset --harder
git clean --dry-run

The first matches --force\b, but the proposed classifier-backed Force mark recognizes bare --force-with-lease, not its =value form.

The second matches the unbounded --hard substring, but Hard requires the exact argument --hard.

The third matches -[a-zA-Z]*[fdx] inside --dry-run, starting at its second hyphen and matching -d. Clean’s enumerated flags and short clusters do not include --dry-run.

Other examples expose the same structural problem:
echo 'git push --force'
echo 'git reset --hard'
echo 'git clean -dx'

All three regexes inspect unanchored raw text; none requires an executing git segment. Parsed marks do.

These include old false positives, but preserving every old match is the plan’s explicit requirement. Under a covering grant, losing an old RequireApproval match changes policy even when the classifier’s level is unchanged.

Revision 3 must either retain the old regex as a compatibility alternative alongside the new semantic matcher, or explicitly change and obtain review of the preservation requirement. A table of ordinary flag forms is insufficient.

Round 2 dispositions — write paths

a. OPEN.
The original A/plans/../../B/plans/victim.md traversal is refused, and the read route now uses authorised_plan. However, root selection can fall back to a broader matching root, and the final read still resolves a pathname after authorization. See W1 and W2.

b. CLOSED for the original “moved directory reports successful save” case, under the explicitly weakened contract.
The writer checks after rename, attempts removal, and reports replacement of a pre-existing destination.

The stated pre-existing-file residue is acceptable as an explicitly documented limitation against a same-user process able to move the directory. It is not strict confinement.

The contract needs qualification: detection is conditional on the directory being outside when sampled. Moving it out, allowing the rename, then moving it back before the final check reports success. Cleanup is also by name, so a competing process can rename the newly written file before cleanup. “Removes what it wrote” is stronger than the implementation guarantees. It guarantees an attempted unlink of the destination name, with errors reported.

c. OPEN.
mkdirat/openat closes the reported symlink-following attack, but moving the held directory still creates outside directories. See W3.

d. CLOSED.
The confined writer and notebook-directory helper refuse on platforms other than macOS and Linux.

e. CLOSED for the mutation calls covered by retrying, with a remaining availability limitation.
openat, mkdirat, fstatat, renameat and unlinkat retry EINTR. F_GETPATH’s fcntl does not retry; interruption causes refusal rather than an outside write.

New and remaining write-path findings

W1. P1 — Authorization can fall back from the recorded plans root to a broader project root.
crates/tervin-app/src/commands.rs:4221

Concrete setup and sequence:
Project root: /profiles
A’s plans root: /profiles/a/plans
B’s plans root: /profiles/b/plans
Create /profiles/a/plans/link as a symlink to /profiles/b/plans.
Record /profiles/a/plans/link/victim.md as A’s plan.

The A root matches the recorded text but fails resolved containment. The iterator then accepts /profiles as another matching root. Reading or saving reaches B’s victim.md.

The code searches for any root satisfying both tests; it does not select the recorded root once and enforce that root. This contradicts the documented ownership guarantee.

W2. P2 — Plan reads still follow a swapped path outside the authorized root.
crates/tervin-app/src/commands.rs:4266
crates/tervin-app/src/commands.rs:4270

Sequence:
1. Authorize /project/plans/proposal.md and finish canonicalize/containment.
2. Rename /project/plans to /project/plans.old.
3. Replace /project/plans with a symlink to /private.
4. Let read_to_string(target) run.

It reads /private/proposal.md. Alternatively, swap the final regular file for a symlink after authorization. The earlier symlink_metadata check does not protect the eventual read.

W3. P2 — Notebook directory creation follows a held directory that has moved outside.
crates/tervin-app/src/commands.rs:9791
crates/tervin-app/src/commands.rs:9827
crates/tervin-app/src/commands.rs:9831

Sequence:
1. Save notebooks/new/sub/plan.md.
2. Let the helper open /project/.tervin and pass its location check.
3. Rename /project/.tervin to /outside/moved.
4. Continue the mkdirat/openat descent.

It creates /outside/moved/notebooks/new/sub. There is no cleanup or final containment check in this helper. A later file-save refusal does not undo those directory mutations.

Unsafe-block assessment

I found no descriptor leak in the inspected ownership/error paths: successful descriptors promptly acquire OwnedFd/File ownership.

The F_GETPATH buffer is PATH_MAX bytes and conversion remains within it. fstatat receives correctly sized MaybeUninit storage, which is never read uninitialized. CString rejects embedded NULs instead of truncating paths.

retrying can run indefinitely if every call returns EINTR. That is an availability limitation requiring sustained interruption, not a demonstrated command-input loop or confinement bypass.

Verdicts

Classifier diff: NO-GO.
C1, C2 and C3 must close. The awk string false positive is nonblocking P3.

Policy plan, Revision 3: NO-GO.
The replacement rules must preserve the old raw-regex coverage, including the examples above, or the preservation requirement must be explicitly revised and reviewed.

Write-path diff: NO-GO.
W1, W2 and W3 must close. The post-write contract must also describe sampling and cleanup-by-name accurately; the disclosed loss of an existing destination alone does not block GO under that narrowed threat model.
```
