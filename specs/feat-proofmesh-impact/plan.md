# feat-proofmesh-impact: what an edit reaches, on the approval sheet (#342)

Branch `feat-proofmesh-impact`, cut from `origin/v3-p4-models` at `1aac12b0`. Protected surface: one
new IPC command, `approval_impact`. The rules engine is not touched.

## What is built

While an agent's file edit waits for an answer, the sheet and the in-pane card say what Proofmesh
knows of it: how many places depend on the code being changed, how many tests reach it, the commit
Proofmesh read, and whether that is the code the agent is editing. Drawn as Proofmesh's words,
two lines, with the places, the tests and Proofmesh's own limits behind a disclosure.

## How (revision 2, after round 1)

1. **The arbiter remembers what the edit is.** Right after `RulesEngine::evaluate` has answered
   that a person must decide, `TervinArbiter::decide` keeps, beside the hold, an `Edit`: the file,
   the text each replacement takes out and puts in, and **the Thread's worktree or the open
   project as Tervin recorded it**, not the directory the call came with, which is the agent's
   word (round 1, finding 1). In memory, dropped when its request is no longer pending. Nothing
   reads it on the way to a decision.
2. **`approval_impact(request_id)`** takes an id and nothing else: no path, symbol or tool name
   crosses IPC. An id with no `Edit` answers `nothing`.
3. **Which project.** The file must sit in the git checkout that root is in. Its main checkout is
   the parent of git's common directory, and that is what Proofmesh is asked about. Anything else
   answers `nothing`.
4. **The questions**, all through `Proofmesh::ask`, four seconds for all of them together:
   `get_symbols_at` on line 1, for the snapshot and its commit; every later question names that
   snapshot and an answer from another is dropped (finding 5); `get_symbols_at` on the changed
   lines; `analyze_impact` (depth 3) and `find_tests` on the symbols.
5. **Lines are asked about only where they are the snapshot's.** The agent's file must be byte for
   byte the one at the snapshot's commit, compared by git's ids with no blob read, no filter and no
   `git status` (findings 2, 4, 7, 9). Each symbol must be in that file and named by its text between
   the symbol's first line and the line asked about, which a snapshot of uncommitted work would
   fail. Otherwise, and for an edit with any replacement that is not found, the question is about
   the whole file and the sentence says "this file".
6. **What Tervin saw of the agent's copy**, three answers: the file is not the one at that commit;
   the copy is at another commit; no difference seen, which is never put as "the same".
7. **The answer** is `nothing`, `unanswered` with one sentence, or `reach`: counts as Proofmesh
   gave them, tests counted by the ones that run it (finding 8), at most 20 places, 20 tests and 8
   limitations, each string cleaned of control and bidi characters and cut. A missing count is
   `unanswered`, not zero.
8. **The window** draws Allow and Deny as it does today and asks on the side, once per request. The
   two lines' room is there from the first paint for a request that is neither a command nor a
   network call, so nothing arriving moves a button under a pointer. An answer for a request no
   longer drawn is dropped.

## What does not change

What Rules decides, the request, its scopes, its hold and its audit: no code on the path to a
decision reads an answer, and a test drives the same edit through the arbiter with Proofmesh
absent, answering, hung and answering nonsense.

## Not covered

An ACP agent that names the file only in `toolCall.content` or `locations` and sends no
`rawInput` path: the adapter does not pass those on. A file changed by a shell command. A policy
that reads the answer (spec 006's to decide).

Round 1's findings that were in the code before and are not touched here: 3 (a registration whose
root ends in `  trusted: build evaluation`), 10 (`Holds::hold` and `release` can miss each other),
and the part of 9 about a `git` that never returns, which every git read in Tervin shares.
