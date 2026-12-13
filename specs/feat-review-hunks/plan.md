# feat-review-hunks: a hunk named by what it is (#156), and Accept or Reject one hunk in Review

Protected surface: `git_apply_hunks` in `crates/tervin-app/src/commands.rs` (IPC). One read-only
Codex review of the built diff, recorded in `review-round1.md`.

## Change

1. `git diff` for Review (`GitService::diff`, `diff_file`) runs with `--full-index`, so the
   `index <a>..<b>` header line names the whole preimage and postimage blob.
2. Each `Hunk` carries `digest`: SHA-256 over the repository root, the file's raw header (path,
   full `index` line, mode and create/delete lines) and the hunk's bytes as git printed them,
   `@@` line included. Computed in Rust when the diff is read; the webview echoes it and never
   hashes. Any change to the file on either side changes every digest of that file.
3. `git_apply_hunks(path, mode, hunks: Vec<String>, reverse, cached, root)`: `hunks` are digests,
   no longer indices. The host reads the file's diff again, and every digest must name exactly
   one hunk of it; otherwise it refuses with `diff_changed` and applies nothing.
4. `FileDiff::patch_for_hunks(indices, reverse)` rewrites each selected hunk's `@@` start on the
   side `git apply` takes its first guess from (new start forward, old start reverse) to where
   that hunk sits once the selected hunks before it are applied. Without it, a subset starts its
   search at a position that assumes the omitted hunks were applied, and can match an identical
   block elsewhere (round-1 finding on #156: identical blocks at 17-23 and 27-33).
5. Review: each hunk of a file with pending changes has Accept hunk (stages it) and Reject hunk
   (asks, then reverts it in the tree the diff came from). Real buttons, so Tab and Enter reach
   them. A `diff_changed` refusal says the file changed since Review read it.

## Left as before

The moment between the host's re-read and `git apply`'s own read (no git option closes it for a
working-tree write), replace refs, and a checkout swapped at the same path: all in #156's round-3
comment, none introduced here.
