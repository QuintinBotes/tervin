# Review round 3, the last: plan.md (#156, #270)

Read-only Codex review, `codex exec --sandbox read-only -c model_reasoning_effort=high`, brief `docs/superpowers/plans/2026-11-19-git-service-issues-brief.txt` as amended for round 3. The verdict verbatim, everything after the last `tokens used` line:

```text
172,768
1. Hunk selection (#156) — NOT CONFIRMED

P1. The digest binds a checkout pathname. Open `/src/current` as a symlink to `/src/checkout` and draw `docs/a.txt` changing from `old\n` to `new\n`. Before Accept, move that checkout aside and move an independent checkout with the same file diff into `/src/checkout`. The resolved top, patch header and hunks all match. Tervin stages the file in the replacement checkout. Round 3 catches retargeting the symlink to a different pathname. This replacement happens before the host reread and passes it.

P2. The shared parser can agree on a truncated filename. Commit `docs/a<TAB>b.txt` with `old\n`, change it to `new\n`, and leave `docs/a` absent. `strip_prefix_marker` decodes Git’s quoted tab and then splits on it. Review labels the change `docs/a`, and the literal per-file reread for that name finds nothing. The original patch header still has the correct name. [Diff parser](/Users/quintinbotes/Projects/tervin-fix-git/crates/git-service/src/diff.rs:244)

For an ordinary single-file section, the ordered digest check works. Identical hunk bodies have distinct `@@` ranges, and moving a hunk changes its digest when its ranges change. The parser retains emitted CR bytes and the no-final-newline marker. Git’s EOL normalization can make CRLF and LF produce the same patch, as the plan says. A binary reread supplies no matching text hunks. Rename and copy metadata are bound by the header, so a per-file reread that loses the pairing refuses. The scoped empty-tree fallback shows staged files on unborn HEAD, while comparison with the unstaged diff refuses the staged content. For ordinary text edits, the full preimage ID distinguishes the HEAD and index bases.

2. Accept as a compare-and-swap (#156) — NOT CONFIRMED

P1. Git replacement refs can substitute an unseen postimage. Commit `docs/a.txt` with `old\n` and draw a change to `new\n`. Let `b` be the blob for `new\n` and `c` a blob containing `unseen\n`. With a replacement ref from `b` to `c`, the working-copy diff and `hash-object` can still agree on `b`. Git apply’s existing-object branch reads `b` through replacement lookup, skips the result-hash check, and stages the bytes it read as `c`. Disable replacement lookup for the Review commands that rely on object identity. [Git binary apply](https://github.com/git/git/blob/v2.54.0/apply.c#L3097-L3167) · [Git object lookup](https://github.com/git/git/blob/v2.54.0/odb.c#L757-L773)

P1. Stripping the mode lines can leave the patch with no type constraint. With `core.filemode=true`, commit regular `docs/a.txt` containing `old\n`, then make it executable and change its contents to `new\n`. The drawn `index` line has no mode suffix. After the host hashes the file, replace the index entry with mode `120000` and the same `old\n` blob ID. Git infers the patch’s mode from the locked index, passes the blob check, and stages a symlink with target `new\n`. An ordinary executable-bit change beside the content is preserved when the index stays unchanged. The synthetic patch needs to carry the expected old file type. [Git mode and preimage checks](https://github.com/git/git/blob/v2.39.0/apply.c#L3522-L3557)

P2. A zero preimage has special index semantics. Create `docs/a.txt` containing `new\n` and mark it intent-to-add. Git draws a creation with an all-zero preimage, and cached apply can promote the placeholder. If another process replaces that placeholder with conflict stages after the host reread, the creation check finds no stage-zero entry and apply installs `new\n` over those conflict stages. A normal stage-zero entry would cause refusal. [Git creation check](https://github.com/git/git/blob/v2.39.0/apply.c#L3569-L3592) · [Git index insertion](https://github.com/git/git/blob/v2.39.0/read-cache.c#L1292-L1312)

P2. The hash step needs explicit handling for deletions and symlinks. Delete a tracked `docs/a.txt` containing `old\n` and `hash-object -w -- docs/a.txt` fails to open it. A binary deletion carrying `deleted file mode` works if the host skips that step. For an existing tracked symlink changed from target `old` to target `new`, with a regular file `new` containing `payload\n`, Git’s drawn blob is the link target `new`, while `hash-object` opens the referent and hashes `payload\n`. Accept refuses an unchanged drawing. Also, for a regular file emptied in place, the empty literal can reconstruct the expected empty blob if it is missing. The plan’s missing-postimage refusal holds for nonempty `b`. [Git hash-object](https://github.com/git/git/blob/v2.39.0/builtin/hash-object.c#L31-L53) · [Git binary apply](https://github.com/git/git/blob/v2.39.0/apply.c#L2974-L3046)

P1. The Reject residual is accurate for unified apply, and part of it can be closed. Put two identical seven-line blocks in a file, each with `old` in the middle, and draw `old` → `new` in the first. After the host reread, change the first block’s middle to `other` and the second’s to `new`. Unified reverse apply can match the second block and undo an unseen edit. A binary patch in the `b` → `a` direction can make Git check the exact normalized working-copy preimage at its own read, eliminating that offset case. A concurrent write after Git’s read can still be overwritten. [Git unified matching](https://github.com/git/git/blob/v2.39.0/apply.c#L2811-L2848) · [Git binary preimage check](https://github.com/git/git/blob/v2.39.0/apply.c#L2974-L3014)

3. Project confinement (#270) — NOT CONFIRMED

P1. A stable untracked directory symlink bypasses the listing check. Open `/src/outer/docs`. Let untracked `docs/link` point to `/src/outer/private`, which contains a regular file `null` with `private\n`. Git lists `docs/link` itself, including for an exact per-file lookup. The subsequent `git diff --no-index -- /dev/null docs/link` recognizes the link as a directory, appends the basename `null`, and Review displays the outside file as `docs/link/null`. Both the whole-project untracked read and the per-file fallback reach this path. No directory swap is needed. I verified the rewrite on the installed Git using the existing `/etc` symlink. [Git 2.39 path rewrite](https://github.com/git/git/blob/v2.39.0/diff-no-index.c#L187-L220) · [Git 2.54 path rewrite](https://github.com/git/git/blob/v2.54.0/diff-no-index.c#L273-L324)

The prefix and canonical-directory check work for ordinary tracked diffs and enumeration, including a stable project alias, the repository top, and a selected Thread worktree read at its top. Git scopes rename candidates before pairing, so a move into scope shows a tracked addition or an untracked destination, depending on the index. A tracked submodule appears as a gitlink, and the short format keeps its inline patch out of Review. An outside path or one with a `..` component is refused. Among current `contained` callers, I found no additional effect from setting the literal flag beyond the stated path-argument changes.

4. Other claims and callers — NOT CONFIRMED

P2. `contained` does not currently prepare filter overrides for `hash-object`. Draw `docs/a.txt` changing from `old\n` to `new\n`. After the fresh diff, configure a repository-local uppercase clean filter and assign it to the file. The proposed `hash-object -w` can run the filter and then refuse because it hashed `NEW\n`. A filter already active during the diff is refused there. The new subprocess itself needs filter containment. [Tervin’s subprocess allowlist](/Users/quintinbotes/Projects/tervin-fix-git/crates/git-service/src/lib.rs:216) · [Git hash-object conversion](https://github.com/git/git/blob/v2.39.0/builtin/hash-object.c#L136-L147)

P2. Two unequal digests do not establish partial staging. With HEAD and the index holding `old\n`, let Review’s `whole` read see `middle\n`. Write `new\n` before its separate `pending` read. Round 3’s message says part of the file is staged even though the index never changed. [Review’s independent reads](/Users/quintinbotes/Projects/tervin-fix-git/ui/src/surfaces/review/useChanges.ts:179)

P3. The proposed cleanup in shared `git()` also reaches `run_write`. If Tervin inherits `GIT_ICASE_PATHSPECS=1` and a squash post-commit hook asks for `README.MD` through `git ls-files` when the tracked path is `Readme.md`, that hook loses the inherited case-insensitive lookup. This comes from removing the inherited variables in `git()`. The literal setting on `contained` itself has no effect on that hook. [Shared Git runner](/Users/quintinbotes/Projects/tervin-fix-git/crates/git-service/src/lib.rs:194) · [Write runner](/Users/quintinbotes/Projects/tervin-fix-git/crates/git-service/src/lib.rs:479)

#156: NO-GO  
#270: NO-GO

I changed no files. On Apple Git 2.54, read-only `git apply --cached --check` probes accepted the ordinary matching patch and the deletion, and refused a mismatched preimage and a missing nonempty postimage. The remaining cases are source-checked findings against the proposed design.
```

No GO after three rounds: neither issue's fix is in this branch. Each issue carries a comment with these findings.
