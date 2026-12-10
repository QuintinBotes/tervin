# feat-proofmesh-impact: what an edit reaches, on the approval sheet (#342)

**Taken out after round 3.** The review found a P1 and seven P2s this change introduced, and three
rounds is the most one surface gets. What follows is the plan as it was reviewed; none of it is in
the code. The patch is kept with the campaign's others (`342.patch`), and what stands against it is
in review-round3.md and on the issue.

Branch `feat-proofmesh-impact`, cut from `origin/v3-p4-models` at `1aac12b0`. Protected surface: one
new IPC command, `approval_impact`. The rules engine is not touched.

## What is built

While an agent's file edit waits for an answer, the sheet and the in-pane card say what Proofmesh
knows of it: how many places depend on the code being changed, how many tests reach it, the commit
Proofmesh read, and whether that is the code the agent is editing. Drawn as Proofmesh's words,
two lines, with the places, the tests and Proofmesh's own limits behind a disclosure.

## How (revision 3, after round 2)

1. **The arbiter remembers what the edit is.** Right after `RulesEngine::evaluate` has answered
   that a person must decide, `TervinArbiter::decide` keeps, beside the hold, an `Edit`: the file
   and the text each replacement takes out and puts in. In memory, dropped when its request is no
   longer pending. Nothing reads it on the way to a decision.
2. **`approval_impact(request_id)`** takes an id and nothing else: no path, symbol or tool name
   crosses IPC. An id that is not pending, or has no `Edit`, answers `nothing`.
3. **Which project.** The Thread's worktree and the repository it was cut from are `ThreadWorktree`,
   Tervin's own record; a Thread without one is in the open project. The file must sit in that
   worktree's checkout, git's own side must say the worktree is one of that repository's
   (`.git/worktrees/<n>/gitdir` points back), and its main checkout must be the recorded
   repository's. Proofmesh is asked about that main checkout. Anything else answers `nothing`.
4. **The questions**, all through `Proofmesh::ask`, four seconds for all of them together:
   `get_symbols_at` on line 1, for the snapshot and its commit; every later question names that
   snapshot and an answer from another is dropped; `get_symbols_at` on the changed lines;
   `analyze_impact` (depth 3) and `find_tests` on the symbols.
5. **Lines are asked about only where they are the ones Proofmesh read.** Proofmesh tells the commit
   and not whether the checkout was dirty, so the commit is no evidence of a file's text. This is:
   the main checkout's file has not been written (its ctime) in the ten minutes before the snapshot
   was published or since, and the agent's file is byte for byte that one. Both are read as text, a
   megabyte at most; no git object is looked up. Then every changed line must be in a function or
   type of that file whose name the text has there; what is put in between two lines counts only
   where both are in the same one. Anything less is a question about the whole file, and the
   sentence says "this file".
6. **What Tervin saw of the agent's copy**, four answers: no difference seen, never put as "the
   same"; the same file at another commit; not the file Proofmesh read; it could not be told.
7. **The answer** is `nothing`, `unanswered` with one sentence, or `reach`: counts as Proofmesh gave
   them, tests counted and listed by the ones that run it, "at least" wherever it stopped early (a
   depth limit included for tests, whose sentence names no depth), at most 20 places, 20 tests and
   8 limitations, each string cleaned of control and bidi characters and cut. A missing count is
   `unanswered`, not zero.
8. **The window** draws Allow and Deny as it does today and asks on the side, once per mount. The
   answer is cut to two lines, and the two lines' room is there from the first paint, so nothing
   arriving moves a button; the whole sentence is in the title and behind the disclosure. The
   commit, and whether it is the code being edited, come first so they are not what is cut.
9. **Disk and CPU.** Reading and matching run off the async threads, four at most, so a `git` that
   never returns (none in Tervin has a timeout) cannot take the pool Allow and Deny are answered
   from. At most 100 replacements, 64 KiB of replaced text and 1 MiB of file.

## What does not change

What Rules decides, the request, its scopes, its hold and its audit: no code on the path to a
decision reads an answer, and a test drives the same edit through the arbiter with Proofmesh
absent, answering, hung and answering nonsense.

## Not covered

An ACP agent that names the file only in `toolCall.content` or `locations` and sends no
`rawInput` path: the adapter does not pass those on. A file changed by a shell command. A policy
that reads the answer (spec 006's to decide).

**In the code before this branch, and not touched here**: `repository_at` takes a registration
whose root really ends in `  trusted: build evaluation` for the project without it (proofmesh.rs);
`Holds::hold` and `release` can miss each other and leave an ACP agent waiting (state.rs); no `git`
Tervin runs has a timeout.

**Known and left**: the request is published a moment before its `Edit` is kept, and a window that
asked in that moment would draw nothing; each place the request is drawn asks for itself; an
`unanswered` does not say which commit Proofmesh would have answered from.
