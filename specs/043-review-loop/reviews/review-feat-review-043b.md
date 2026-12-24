# Review: the built diff of feat-review-043b

- When: 2026-12-18
- Commits: f7040c3c (stored comments and Send back), 7efad41d (outside reviewers)
- Command: `codex exec -m gpt-6.3-astra --sandbox read-only` over `git diff origin/v3-p4-models...HEAD`
- What was done about each finding is at the end; the fixes are in the commit after these two.

## Verdict, verbatim

# Design and correctness review

**Both commits are NO-GO.** I found no migration regression in step 16. The blockers are comment ownership, consent over what reaches an agent or reviewer, and reviewer process supervision.

I reviewed `git diff origin/v3-p4-models...HEAD` against the policy, spec, plan, tasks and round-three IPC review. I used the trusted-window assumption from that review.

## 1. `f7040c3c` — Stored comments and Send back

### P1 — A checkout can resolve to the wrong Task

`crates/tervin-app/src/work.rs:2387–2396, 2440–2457`  
`ui/src/surfaces/review/useComments.ts:112–115, 270–279`

**Introduced by this commit.** The absence of a uniqueness constraint on `tasks.worktree` predates it.

Create two unarchived Tasks in the same project, both recording `/wt`. The older Task A is Done. Task B is In review. Put a comment on A whose patch still matches the checkout, then select B for a verdict.

`task_holding` takes the first matching Task in creation order, including Done Tasks. The window discards the returned `task_id`. Send back selects comments by checkout and submits them to B's verdict. It can consequently deliver A's comment to B's agent and delete A's saved row.

I confirmed that the v16 schema accepts this state without a foreign-key violation.

**Fix:** Bind comment operations and verdict composition to the Task ID as well as the project and checkout. Refuse ambiguous ownership.

### P1 — Send back can include comments the window never displayed

`ui/src/surfaces/review/useChanges.ts:305–306, 382–384`  
`ui/src/surfaces/review/ReviewSurface.tsx:112–118`  
`ui/src/surfaces/review/useVerdict.ts:211–225`

**Introduced by this commit.** The rendering behavior on a failed project diff predates it.

Make the project-directory diff fail while a Task's isolated checkout returns a valid diff. Give that Task a saved comment matching its hunk. Select the Task, enter a verdict note and press Send back.

The window displays “The diff could not be read.” in place of the detail and comment tray. The comment hook nevertheless loads the checkout's comments, and the verdict carries them.

I reproduced this with the actual hooks and stubbed IPC. The recorded verdict contained the hidden comment and its patch, followed by a delete request.

**Fix:** Require the corresponding tray to be available and settled before including its comments. Show the included count beside Send back.

### P2 — Adding a comment during loading silently loses persistence

`ui/src/surfaces/review/useComments.ts:103–116, 180–187, 221–225`

**Introduced by this commit.**

Delay `comment_list` for a Task, add a comment, then resolve the list with `[]`.

The pending lookup is treated like a checkout without a Task. The comment is stored only in React. When the lookup finishes, the tray changes to “Comments are kept on the Task until they are sent.” Leaving Review loses that comment.

I reproduced the sentence with **zero calls to `comment_save`**. Similarly, Send back can complete before the lookup returns, omitting existing saved comments.

**Fix:** Represent loading separately and prevent Add and comment-bearing verdicts until ownership and the saved list are known.

### P2 — Remove can still send the comment, and a late save can erase another draft

`ui/src/surfaces/review/useComments.ts:192–196, 204–213, 270–279`

**Introduced by this commit.**

Two reproducible sequences with delayed IPC:

- Press Remove on a saved comment, then Send back before `comment_delete` resolves. The removed comment is still in the outgoing note.
- Add a comment on line 1, immediately start writing another on line 2, then resolve the first save. Its unconditional `setDraft(null)` erases the second draft.

I reproduced both through the hook.

**Fix:** Exclude pending removals from sends immediately, reconcile failures explicitly, and clear only the draft whose save completed.

### P2 — Saved comments become inaccessible after restarting Tervin

`ui/src/surfaces/review/useChanges.ts:172–192, 239–242, 305`  
`crates/tervin-app/src/state.rs:1585`  
`crates/tervin-app/src/commands.rs:15325–15329`

**Introduced interaction with a pre-existing checkout restriction.**

Save a comment on an isolated Task awaiting verdict. Quit Tervin, reopen the same project and select that Task.

The checkout still exists, but the new process's worktree registry starts empty. The existing Git confinement rejects the checkout outside the project. Its failed diff keeps it out of `selectedKey`, so the window never calls `comment_list` for it. Send back remains available with the note alone.

The rows survive on disk. The promised recovery path does not.

**Fix:** Load saved comments independently of successful diff capture. Treat their hunks as unconfirmed until the checkout can be verified.

### Migration and project isolation

I found **no failing step-16 migration or ordinary cross-project comment lookup**.

- `store.rs:257, 521–538, 1425` adds the same idempotent table and index in both migration paths, inside the existing transaction.
- Applying the extracted step twice in memory to the v15 fixture preserved its **21 existing tables and 24 rows**. Foreign-key checks passed.
- The supplied v16 fixture retained every pre-existing row and added the expected comment.
- All three commands derive the project from host state. The delete query also binds both Task ID and comment ID. The ownership ambiguity above remains within a project.

## 2. `7efad41d` — Outside reviewers

### P1 — Run sends staged hunks that Review does not display

`ui/src/surfaces/review/useChanges.ts:307, 463`  
`ui/src/surfaces/review/useFindings.ts:151–168`  
`ui/src/design/tervin/Review.tsx:343–359`

**Introduced by this commit.** The existing distinction between `whole` and `pending` is intentional for staging.

Stage a change on line 50 of `app.rs` containing private text. Make an unstaged edit on line 1, sufficiently far away to form a separate hunk. Open that file and press Review with a reviewer.

Review draws the unstaged hunk. The confirmation says “Sends this diff (1 file)” and lists `app.rs`. The serialized input contains both hunks. There is no preview of the staged text on the sheet.

I reproduced this through `useChanges` and `useFindings`. The captured input included the staged-only marker absent from the displayed hunks.

Freezing the payload fixes mutation after the sheet opens. It does not establish that the person saw the payload being frozen.

**Fix:** Display the exact frozen diff on the sheet, with its scope identified as the net change against HEAD.

### P1 — Switching projects abandons a running reviewer

`ui/src/surfaces/review/useFindings.ts:59–64, 81–84`

**Introduced by this commit.**

Configure `["/bin/sleep", "3600"]`, start a review and switch projects without leaving the Review surface.

The project change clears `runs` during rendering. `ids.current` is overwritten with the new empty list before the previous effect's cleanup runs. Cleanup therefore stops nothing. The old run disappears, has no timeout and no longer has a reachable Stop control.

I reproduced the project transition. The recorded number of `reviewerStop` calls was **zero**.

**Fix:** Retain ownership of active run IDs independently of the rendered project and cancel the previous project's captured IDs before discarding them.

### P2 — Stop can be permanently lost before registration

`crates/tervin-app/src/reviewers.rs:190–218, 348–355, 380–393`  
`ui/src/surfaces/review/useFindings.ts:177–181`

**Introduced by this commit.**

Start a long-running reviewer and immediately press Stop while checkout resolution or configuration reading is outstanding.

The host has not registered the run yet, so Stop returns `false`. The UI ignores that answer and removes the button permanently. The reviewer can subsequently start and run indefinitely while the window says “Stopping”.

I reproduced the UI behavior with a `false` Stop result.

**Fix:** Establish cancellation ownership before asynchronous preparation and handle rejected or failed Stop requests in the window.

### P2 — Stop claims termination without observing it

`crates/tervin-app/src/reviewers.rs:297–313`  
`ui/src/surfaces/review/useFindings.ts:110–112, 166–168`

**Introduced by this commit. Round three remains unresolved.**

Use a reviewer that exits successfully after starting a background process holding stdout open. Press Stop after the reviewer exits, before stdout reaches EOF.

The run selects `Stopped`, even though the direct process already exited. The window says “Stopped.” and the descendant continues running.

The round-three failed-kill case also remains. Both `start_kill()` results are discarded, and the five-second wait can yield no observed exit. The same success message is displayed.

The bounded wait is useful. It establishes a bound on waiting, not termination.

**Fix:** Distinguish cancellation accepted, stopped waiting after exit, confirmed termination and termination unconfirmed. Keep the existing disclosure about descendants.

### P2 — The configuration file limit does not bound the read

`crates/tervin-app/src/reviewers.rs:111–122, 190`

**Introduced by this commit.**

Make `reviewers.toml` a named pipe with no writer. Opening Review or Settings can leave the read waiting indefinitely. A stream that continuously supplies bytes can also grow `std::fs::read` without reaching the subsequent length check.

The metadata check alone cannot enforce the advertised 64 KiB limit. The run path also performs this synchronous read directly in its async function, before registration.

**Fix:** Refuse non-regular configuration files, read through a bounded reader, and perform the blocking operation off the async executor.

### P2 — A verified finding can attach a different hunk

`ui/src/surfaces/review/useFindings.ts:130–144, 184`  
`ui/src/surfaces/review/useComments.ts:125–127, 234–236`

**Introduced by this commit.**

Review `a.rs:1` containing `version 1`. Verify the finding. Replace that line with unrelated private text and refresh. Press Comment with it, then Add.

The finding is resolved against the **current** file and line. The draft captures the replacement hunk. The comment's staleness check then considers it current.

I reproduced the replacement text in `comment_save` with no stale-comment warning. The run-level changed-diff sentence does not prevent the replacement hunk reaching the agent.

**Fix:** Bind proposal to the reviewed snapshot. Require a fresh confirmation or verification when its hunk changes.

### P2 — The delivery count and reading claim are inaccurate

`crates/tervin-app/src/reviewers.rs:268–274, 324–327`  
`ui/src/surfaces/review/useFindings.ts:116–119`

**Introduced by this commit. Round three remains unresolved.**

Give a reviewer a large diff. Have it consume a small prefix of stdin and then close the pipe before a 64 KiB write completes.

`write_all` can make partial progress before failing. The counter advances only after the whole chunk succeeds. It can consequently report zero bytes when some reached the pipe.

Even an exact write count would not establish consumption. “It stopped reading after N” claims an observation the host cannot make.

**Fix:** Count successful individual writes and report bytes written to the pipe. Preserve the existing refusal to publish findings on an incomplete write.

### P3 — The stdout probe is larger than documented

`crates/tervin-app/src/reviewers.rs:278–290`  
`docs/ARCHITECTURE.md:404`

**Introduced by this commit.**

A reviewer emits 1 MiB followed by another 64 KiB. The next read can consume a whole chunk before overflow is detected. The documentation promises a one-byte probe.

The retained stdout buffer is bounded. This is a read-bound discrepancy, not an unbounded stdout allocation.

### P3 — Two documentation claims contradict the implementation

**Introduced by this commit.**

- `SECURITY.md:186–187` says inherited descriptors without close-on-exec reach every spawned program. Launch with an inherited fd 3 on a normal macOS installation. Existing `main.rs:25–31, 112–129` marks it close-on-exec before application startup. The documentation also overlooks replacement of descriptors 0–2.
- `docs/AGENTS.md:1348–1351` says only Send delivers a verified finding from the tray. Verify a finding, add it as a comment and press Send back. The verdict carries it too.

## Round-three IPC review reconciliation

| Earlier concern | Built result |
|---|---|
| Exact configured argv and argument boundaries | Addressed. The host revalidates the name and complete argv. |
| Frozen input, rename paths, extended headers | Addressed for the captured snapshot. The displayed-hunk consent gap remains. |
| Enclosing repository and lazy fetch, #270 | The cited examples are addressed by existing base code, including `commands.rs:2413–2448` and `git-service/src/lib.rs:451–455`. |
| Inherited descriptors, #271 | Existing startup handling addresses the ordinary fd 3 case. The new security documentation is inaccurate. |
| Pipe write reporting | Partial. Incomplete writes suppress findings, but the counter and UI wording are incorrect. |
| Output probe | Unresolved. |
| Descendant holding stderr open | Addressed by the bounded drain at `reviewers.rs:315–323`. |
| Stop outcome and observed termination | Unresolved. The single-winner outcome prevents stopped runs publishing findings, but does not prove termination. |

## Verification scope

Read-only throughout. I inspected both commits and their base, exercised the migration SQL against in-memory copies of the fixtures, and ran targeted React-hook reproductions with stubbed IPC. I did not run the full Rust or Vitest suites, launch the application, or execute reviewer subprocesses. Process findings are from source inspection. The working tree remained unchanged.

## Verdicts

| Commit | Verdict | Blocking reasons |
|---|---|---|
| `f7040c3c` | **NO-GO** | Ambiguous Task ownership, hidden comment delivery and unreliable persistence |
| `7efad41d` | **NO-GO** | Unseen diff content, abandoned reviewer processes and unreliable Stop semantics |
## What was done

| Finding | Done |
|---|---|
| f7040c3c P1 wrong Task | Fixed. `task_holding` ignores Done and Cancelled Tasks and holds nothing when two live Tasks share the checkout; `comment_list` answers the Task's id and Send back carries comments only for that Task. Test: `a_checkout_two_live_tasks_hold_keeps_no_comment_and_a_finished_task_does_not_count`. |
| f7040c3c P1 hidden comments | Fixed. Comments are carried only while the tray is shown for the selected checkout, and a line by Send back says how many. Tests in `review.comments.dom.test.tsx`. |
| f7040c3c P2 loading | Fixed. Add waits until the Task holding the checkout is known; the tray says it is reading. |
| f7040c3c P2 remove race, late save | Fixed. A removal leaves the outgoing set at once; a save clears only its own draft. |
| f7040c3c P2 after restart | Not fixed. The rows are kept; Review cannot open a checkout outside the project after a restart, which predates this change. |
| 7efad41d P1 staged hunks | Fixed. The sheet shows the scope and the exact bytes Run sends. |
| 7efad41d P1 project switch | Fixed. Running reviewers are stopped when the project changes or Review closes. |
| 7efad41d P2 stop before registration | Fixed. The run is registered before preparation and a stop queued then ends it; the window offers Stop again when Stop answers false. |
| 7efad41d P2 stop claims termination | Fixed. The run says whether a signal ended it, it had already exited, or it was not seen to end. |
| 7efad41d P2 file read unbounded | Fixed. A file that is not regular is refused; the read is bounded and off the executor. Test: `a_reviewers_file_that_is_not_a_regular_file_is_refused_without_waiting_on_it`. |
| 7efad41d P2 finding on a changed hunk | Fixed. A finding is placed on the files the run was handed and is offered to the tray only while that hunk is current. |
| 7efad41d P2 write count | Fixed. Each write is counted as it lands, and the wording says bytes written, not read. |
| P3 probe | Fixed. The read past 1 MiB is one byte. |
| P3 docs | Fixed in `SECURITY.md` and `docs/AGENTS.md`. |
