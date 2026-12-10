# Review round 5: the classifier (446ac4b) and the notebook write paths (69fda44)

Run by the owner on 2026-11-15 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-15-r1-review-brief-round5.txt` (codex-cli 0.169.0; 163,903 tokens) against fedfb7f on wave-0-land-what-exists. An earlier run of the first wording of the brief was stopped by the provider (cyber_policy) before reviewing anything. The final answer is recorded below unedited.

```

Read-only review. No files changed. I inspected both commits, the requested baseline diff, and rounds 1–4. I did not build or run the Rust tests or filesystem race sequences. I verified the parameter-expansion examples with Bash using a harmless function that only printed Git’s arguments.

C1: CLOSED.

Round 4’s specific git commit -c core.editor=vim example was incorrect: before 446ac4b, the current configuration scan already marked core.editor unread, preventing Program("git") from covering it.

The actual segmentation regression is fixed. For </dev/null git push --force origin main, Program("git") must now cover the original line and every command under both readings. The c1a352a reading identifies </dev/null as the program, so that rule cannot cover it. Parenthesized commands receive the same protection.

I found no newly widened Allow coverage. Program uses the frozen program reading; Prefix and Regex retain their unchanged matching semantics while additionally satisfying the frozen covering check. Exact retains its existing exception. The default Git rules remain RequireApproval regexes, unchanged by this commit.

The corpus test is a fair finite regression check. Trying every program identified by the current reading exhausts the Program candidates capable of covering each corpus line. Regex "." checks broad coverage and the completeness restrictions. It does not exercise selective or anchored regexes, Prefix, Exact, standing grants, rule precedence, or the planned semantic Git rule shapes. It is not proof that destructive commands are classified correctly.

Standing grants still bypass classification using the unchanged normalized action key and scope. This predates the fix. inspect().line applies the floor to the original whole line; individual rows also use assess(). Guided consumes that result without reparsing. Its cross-command attribution uses the current expansion, but does not replace the floored line assessment.

C2: CLOSED for the reported command-substitution defect.

git push --$(printf force) origin main now retains --${…} in its host command and asks. The corresponding backtick, quoted-substitution, reset, clean, checkout and branch examples are covered by the uncertainty checks.

I found no way to erase an inserted mark through the inspected quoting, eval or nested-substitution paths. Quoted substitutions retained as text are caught by unread_syntax. Arithmetic substitutions receive a mark conservatively; process substitutions retain their executed command; excessive nesting retains an unread remainder.

The mark is forgeable as text: git push '${…}' origin main contains it literally and unnecessarily asks. That is conservative over-classification, not a bypass. Its safety does not depend on being impossible to type.

The broader requested search still finds Low destructive commands, detailed below.

Round 4’s P3: OPEN, unchanged and nonblocking.

awk 'BEGIN { print "system(/" }' still asks because classify.rs:1106 scans for system( whenever a slash exists, including inside strings. This remains a usability false positive.

C3, W1, W2, bounded retrying and unsafe ownership: CLOSED for their reported cases.

The repeated-space/subshell generator still uses the constant-time current.is_empty() check. Plan authorization still selects one textual root without fallback, and directory-relative opens with O_NOFOLLOW still block the reported parent-link and final-file-link swaps. The disclosed limitation concerning movement of an already-held directory remains.

W3 recording: OPEN.

The original mkdir-then-symlink failed-open sequence is fixed: the creation record survives and the refusal names notebooks as potentially remaining elsewhere. However, recording and final accounting still miss the sequences below.

W3 cleanup ownership: CLOSED under the explicitly revised deletion guarantee.

A replacement installed before the cleanup identity check is left alone. Either documented narrow window can remove a different empty directory. I consider that bounded, disclosed guarantee acceptable for the stated same-user interference model.

AT_REMOVEDIR cannot unlink a regular file, a symlink or a nonempty directory. The bound is one empty directory per removal attempt, not one across an arbitrarily long walk. These cleanup windows themselves do not write a notebook: cleanup precedes an error return. The separately documented writer-location sampling limitation remains.

There is no simple portable atomic “remove this name only if it still has this inode,” nor does mkdirat return an identifying descriptor. Another stat, O_NOFOLLOW or an advisory lock does not close these windows against an uncooperative same-user process. Avoiding automatic removal would prevent replacement-directory deletion, at the cost of leaving residue.

New and remaining findings:

F1. P2 — Parameter expansion can assign a destructive flag on this line without being recognized.
crates/rules-engine/src/classify.rs:453
crates/rules-engine/src/classify.rs:968

With tervin_round5_flag initially unset:

: "${tervin_round5_flag:=--force}"; git push "$tervin_round5_flag" origin main

This remains Low. names_written deliberately skips names following ${, including the assignment target in ${name:=value}. The later Git argument therefore looks like an untouched environment variable. Neither the substitution mark nor a literal force flag reaches Git’s assessment.

Bash constructs git push --force origin main. The default force-push regex also misses it because --force occurs before git push.

A direct default has the same problem:

git push "${tervin_round5_default:---force}" origin main

These are pre-existing holes, not lowering relative to c1a352a. The compatibility floor cannot close them.

Required change: recognize parameter defaults and parameter assignments as values computed or written on this line, or conservatively mark those forms unread in risk-bearing Git arguments. Track their assignments when later commands consume them.

F2. P2 — Git configuration supplies force behavior while the command remains Low.
crates/rules-engine/src/classify.rs:1023
crates/rules-engine/src/classify.rs:1785

Examples with an ordinary writable origin remote:

git -c remote.origin.mirror=true push origin
git -c remote.origin.push=+HEAD:main push origin

The first enables mirror pushing, including forced updates and deletion of remote-only refs. The second supplies a forced default refspec.

The configuration scan asks about keys that launch programs, but neither key qualifies. The push assessment examines argv rather than these configured values. Both remain Low, and the default regex misses the intervening -c configuration.

These also predate 446ac4b.

Required change: account for configuration that changes destructive Git behavior, including remote.*.mirror and forced remote.*.push refspecs, or ask when such configuration is supplied. Include equivalent on-line GIT_CONFIG_* settings in that treatment.

F3. P2 — Literal destructive Git operations still lack complete classification.
crates/rules-engine/src/classify.rs:1817
crates/rules-engine/src/classify.rs:1824
crates/rules-engine/src/classify.rs:1857

Examples remaining Low:

git checkout -f -- .
git branch -D topic
git -c user.name=x clean --force

There are no checkout or branch destruction findings. Clean checks short-option letters but omits the long --force spelling. The intervening configuration also prevents the default clean regex from rescuing the third example.

The checkout and branch gap was explicitly excluded from round 4’s closure conditions; it is unchanged, and is reported here because this round explicitly asks about those operations.

Required change for the broader safeguard: classify forced checkout, branch deletion and forced clean’s long-option spelling, including wrapped/configured forms.

F4. P2 — Creation of .tervin itself is never recorded.
crates/tervin-app/src/commands.rs:9940

Sequence:

1. Start with no .tervin.
2. Let make create /project/.tervin.
3. Rename it to /outside/saved and install a symlink at /project/.tervin.
4. Let open refuse the symlink.

The creation result is discarded before made exists. The function returns directly, without cleanup or reporting that it created a directory now elsewhere. The error describes the rejected original name, not the residual creation.

Required change: include initial .tervin creation in the same accounting and finalization mechanism, retaining its parent descriptor and record through opening and containment failures.

F5. P2 — Checking only the final directory misses a created ancestor left outside.
crates/tervin-app/src/commands.rs:9979
crates/tervin-app/src/commands.rs:9982

Sequence for notebooks/new/plan.md:

1. Hold and check /project/.tervin.
2. Rename it to /outside/moved.
3. Let Tervin create and open /outside/moved/notebooks/new.
4. Create replacement /project/.tervin/notebooks.
5. Move only new into that replacement notebooks directory.
6. Let the final location check run.

The held final directory is now /project/.tervin/notebooks/new, so the helper returns success and the notebook can save successfully there. Tervin’s created /outside/moved/notebooks remains outside without any report.

The original .tervin never returned inside. This does not require either narrow syscall window or an out-and-back move of the sampled directory.

Required change: validate/account for every created directory and its held parent, rather than inferring their locations from the leaf. Verify that an opened child corresponds to its recorded creation where an identity was obtained.

F6. P2 — Successful cleanup can falsely report that the created directory was removed.
crates/tervin-app/src/commands.rs:9964
crates/tervin-app/src/commands.rs:10017
crates/tervin-app/src/commands.rs:10032
SECURITY.md:519

Sequence in the documented mkdirat-to-fstatat window:

1. Move held .tervin outside.
2. Let mkdirat create notebooks.
3. Rename that directory to saved and install another empty directory at notebooks.
4. Let fstatat record the replacement’s identity.
5. Continue to the outside check and cleanup.

Cleanup removes the replacement and reports that Tervin removed the directories it made. The actual created saved directory survives without being reported as a possible survivor.

The identity-check-to-unlinkat window produces the same reporting error: rename the checked directory away and substitute an empty replacement immediately before unlinkat.

The deletion bound is accurately disclosed, but the accompanying survivor-reporting guarantee is not.

Required change: describe successful cleanup as removal of a checked name, and retain explicit uncertainty that the original created directory may survive elsewhere in either window. Do not claim all created directories were removed merely because unlinkat succeeded.

SECURITY.md and the notebook_directory_inside comment therefore overstate the implementation. “Each directory” excludes the initial .tervin creation in practice; checking the leaf does not account for every created ancestor; and successful unlink does not establish absence of the original directory. The early symbolic-link return at commands.rs:9987 also bypasses cleanup despite the comment’s “fails anywhere” wording.

I found no new unsafe-block soundness problem or descriptor leak. CString storage outlives each syscall; MaybeUninit<stat> is read only after successful fstatat; and successful opens acquire OwnedFd ownership. The production WalkMoment callback is |_| {}, so it performs no interference in release builds, although the enum and generic hook are not themselves test-gated.

Classifier commit 446ac4b: NO-GO for the broader safeguard requested in this round. C1 and the reported C2 substitution defect are closed; no compatibility lowering was found. Close F1 and F2, and cover F3’s explicitly requested destructive operations. Add regressions that assert asking for these examples; the monotonicity corpus alone cannot establish that.

Write-path commit 69fda44: NO-GO. Close F4 and F5, correct F6’s reporting, and align SECURITY.md and the doc comment with the resulting behavior on every exit path. The disclosed possibility of deleting a replacement empty directory is acceptable under the revised contract; claiming that the original creation was necessarily removed is not.
```
