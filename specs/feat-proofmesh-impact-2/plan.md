# feat-proofmesh-impact-2: what an edit reaches (#342), and deletions checked against the graph (#344)

Branch `feat-proofmesh-impact-2`, cut from `origin/v3-p4-models`. Protected surfaces: the IPC
command `approval_impact` (new), and the arbiter keeping an edit beside its hold. The rules engine
is not touched.

## #342, restored and fixed

The first attempt (`specs/feat-proofmesh-impact/`, taken out at `d7ea00b2`) is restored by reverting
that commit, and changed where round 3 found it wrong:

1. **What Proofmesh read is now a fact.** `get_symbol {path}` names the module's evidence, and
   `read_evidence` its `object_hash`, the sha256 of the bytes Proofmesh read. The agent's own copy
   is hashed and compared. Lines are asked about only where the two are equal; otherwise the
   sentence says Proofmesh read another version of the file (`other_file`) or that it could not be
   told (`not_compared`), and the question is about the whole file. This replaces the ten-minute
   ctime window, the main-checkout comparison and `resolve_commit`: **no `git` runs**, so round 3's
   partial-clone fetch, the unbounded `gitdir` read and the four stuck permits are gone with it.
2. **Where a Thread works is Tervin's record.** Decided (earlier note: a Task worktree is not a
   registered Proofmesh root): an isolated Thread's edit is asked about `ThreadWorktree.repo`, the
   repository Tervin recorded cutting the worktree from, with the file's path from the top of the
   worktree; a sharing Thread's about the checkout around the directory it was started in
   (`ThreadPlacement::cwd`). Never the project open now (round 3's P1). A file outside that
   checkout draws nothing. The hash check is what makes the main checkout's graph about the
   agent's file.
3. **Only functions the edit changes.** Changed lines come from the longest common run of lines
   between the old and new text, not the common prefix and suffix, so an unchanged function
   between two changed ones is not counted. A declaration on a single line can share it with
   another, which Proofmesh tells apart by id alone: such an edit is asked about the whole file.
4. **The file Rules rated.** Muse's `fileAccess` is read by its `path`; any other call that names
   its file under two keys that disagree is not read.
5. **Inferred is said.** `totals.by_basis.inferred` and each row's `basis` reach the window: "may
   run it, some found by a name match", and the row says so.
6. **Nothing before the hold.** The replaced text is measured before it is copied (64 KiB, 100
   replacements). The edit is kept on the hold's own `Waiter`, set in the engine's `before_held`
   callback, so it is there before the request is published and gone when it is answered: no
   pruning against the pending list.

What does not change: what Rules decides, the request, its scopes and its audit.

Left: a one-line declaration is always asked about the whole file; an `unanswered` does not carry
the commit; the window asks once per mount.

## #344

1. **Deletions, on the hunk.** New IPC command `review_deletions(path, root)`, confined like
   `git_diff`; the host reads the file's diff against the tree's last commit itself. Removed lines
   go to `get_symbols_at`; each declaration all of whose lines were removed is checked by
   `get_symbol` + `read_evidence` (Proofmesh's text of it must be in the removed lines, so a
   snapshot of another commit is never taken for this one), then `verify_claim` with the
   proposition `{type: unused, target}`; a refuted claim's evidence is read for `path:line`.
   Review draws one sentence per deletion under the hunk that takes it out, with the commit.
   Bounds: 100 removed lines, 10 declarations, 20 places, 15 seconds.
2. **Claims the agent checked.** Claude Code's normaliser reads `data.verdict` from an
   `mcp__…__verify_claim` result (JSON, one of four words) into the tool's summary; the timeline
   draws it as "checked by Proofmesh: refuted". Other runtimes are not read yet.
3. **Verification recipes: not built.** Approving and running `proofmesh verification` from
   Tervin would run a program for the person through Rules and the Ledger (protected surfaces)
   and run project code; it needs its own plan.
