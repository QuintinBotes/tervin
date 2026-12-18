NO-GO

## P1 — Security or data loss

**1. Git directory discovery fails open for linked worktrees — `crates/tervin-app/src/work.rs:5441`**

- **Input:** A linked worktree with a saved read-write mount of its main repository’s `.git` directory. The `git rev-parse --path-format=absolute --git-common-dir` invocation fails, while the other Git operations succeed.
- **Actual:** `common_dir()` returns `None`, and the fallback protects the worktree’s `.git` pointer file instead of the shared directory. The mount passes. This checkout itself illustrates the distinction between those two paths.
- **Expected:** Refuse container planning when the common directory cannot be established reliably.
- **Origin:** Pre-existing exposure, incompletely fixed. The base had no Git-directory check. The unsafe fallback is new.

**2. The Git mount check does not cover the source actually retained for launch — `crates/tervin-app/src/work.rs:4791–4805,5913–5936`**

- **Input:** A saved mount points through a symlink. It resolves to an ordinary directory during `reaches_the_git_directory`, then changes to the repository’s `.git` before the subsequent `canonicalize` and stays there.
- **Actual:** The plan retains `.git` as its canonical host source. The second validation checks only Claude configuration locations. Launch accepts the source because it still matches the retained path.
- **Expected:** Apply the Git-directory exclusion to the canonical extra mounts retained in the plan and repeat it against the current common directory at launch.
- **Origin:** Pre-existing exposure, incompletely fixed. The base already performed both later checks for Claude configuration. The new Git check was added only to the initial validation.

**3. Quit can lose a confirmed refusal Run or an `undelivered` row — `crates/tervin-app/src/state.rs:3656–3681`, `crates/tervin-app/src/recorder.rs:219–236`**

- **Input:** A rule denies `make deploy`. The recorder finishes the `denied` row. The hook client acknowledges delivery, but the application exits before the spawned reporting task resumes and queues the Run.
- **Actual:** `pending` is zero, so `close()` succeeds immediately. The process ends without sealing the confirmed refusal. The same gap loses an `undelivered` row when delivery fails, and affects human denials too.
- **Expected:** Account for outstanding delivery reports before returning the refusal, and keep them accounted for until their resulting recorder jobs finish. Waiting for the report must happen outside the recorder thread.
- **Origin:** Introduced. The base queued a Rules denial’s audit row and Run together in one recorder job. The new detached task creates an untracked interval.

**4. The five-second quit deadline still permits loss of already-delivered denials — `crates/tervin-app/src/lib.rs:1525`, `crates/tervin-app/src/recorder.rs:224–226`**

- **Input:** Another process holds SQLite’s write lock for six seconds. A denial reaches its agent immediately before quit, with its `requested` and `denied` jobs waiting behind the lock.
- **Actual:** The first write can consume the entire five-second busy timeout. `close()` then returns false and the application exits with the denial still queued. Logging a warning does not preserve it.
- **Expected:** Drain previously delivered decisions through completion, or preserve outstanding records durably for recovery.
- **Origin:** Pre-existing, still open under #523. The base used the same five-second deadline. Counting pending jobs fixes the marker race but does not fix this loss case.

## P2 — Incorrect behaviour or records

**5. Closing the recorder blocks Tokio workers and can cause an older hook to fail open — `crates/tervin-app/src/recorder.rs:184–188`, `crates/tervin-app/src/state.rs:3637,3744`**

- **Input:** Quit begins with SQLite blocked. An older Claude hook is already partway through its five-second budget when the arbiter queues its next row after `closed` becomes true.
- **Actual:** `waiting.recv()` blocks the Tokio worker synchronously. An otherwise immediate Rules denial can miss the hook deadline, allowing the tool to run. Other tasks on that worker also stop progressing. Even `attempted()` now synchronously blocks before reaching its asynchronous wait.
- **Expected:** Preserve shutdown ordering using asynchronous completion for async callers, with the recorder and Tokio workers free to progress.
- **Origin:** Introduced. The base `queue()` only submitted work. The synchronous receive is new.

**6. The one-second acknowledgement deadline misrecords successful refusals — `crates/agent-runtime/src/claude/hooks.rs:740–747,919–934`**

- **Input:** On an older runtime, the server replies immediately. The client is descheduled for 1.2 seconds before writing stderr and acknowledging, then exits 2 well inside Claude’s five-second timeout.
- **Actual:** The server has already reported `false` and closed the socket. The client ignores the failed acknowledgement write and exits 2. Claude stops the call, but Tervin writes `undelivered` and omits the Run.
- **Expected:** Keep the acknowledgement window open through the viable hook lifetime, ending early on disconnect or acknowledgement.
- **Origin:** Introduced. The base had no acknowledgement deadline. The new contract explicitly specifies one second, so the contract needs correcting alongside the implementation.

**7. A human denial can still become an unanswered Run — `crates/agent-runtime/src/claude/hooks.rs:693–696`, `crates/tervin-app/src/state.rs:3818–3828,3853–3858`**

- **Input:** A person denies a held `rm -rf build/` request. `holds.release()` successfully sends `Denied`, then the hook disconnects before the arbiter is polled again. Both `select!` branches are ready and `hung_up` wins.
- **Actual:** Dropping the decision future runs the unanswered cleanup unconditionally. The audit contains a human denial followed by `unanswered`, and the Ledger records `EnforcedUnanswered`. The new reporting path never receives the denial. This is especially wrong on a fails-closed runtime.
- **Expected:** Resolve the race between a committed answer and cancellation consistently. A denial already sent to the waiter must retain its decision and receive the appropriate delivery disposition.
- **Origin:** Pre-existing race, still affecting #210. The base had the same `select!` and unconditional drop cleanup. The new reporting path handles only answers consumed by the future.

**8. The timeline still claims an undelivered refusal blocked the action — `crates/agent-runtime/src/claude/hooks.rs:556–558`, `crates/agent-runtime/src/claude/mod.rs:1579–1585`**

- **Input:** A Rules denial reaches an older hook client too late, and the runtime runs the action without the client acknowledging.
- **Actual:** The observer has already emitted `"{action} blocked"` and `permission.denied`. The Specs surface subsequently states “The agent was told” (`ui/src/surfaces/specs/SpecsSurface.tsx:1452`). The corrected audit and Ledger disagree with the user-facing record.
- **Expected:** Publish claims of enforcement only after the delivery disposition is known. Represent unsuccessful delivery separately.
- **Origin:** Pre-existing. The base called the observer before sending the socket reply and used the same blocked-event wording.

## Recorder and protocol checks

I found no direct self-deadlock in a recorder job calling `queue()` again. The thread-name guard skips the synchronous wait, and the nested job increments the pending count before the outer job finishes. The `OnDrop` guard also decrements the count and releases the waiter during an unwinding panic. Release builds retain their existing abort behaviour.

The legacy reply fields and client exit-code handling remain compatible between builds. Older clients lacking `delivered` receive the documented conservative treatment. The plan’s acknowledged gap between sending `delivered` and actually exiting 2 also remains.

I reviewed `git diff origin/v3-p4-models...HEAD` and the surrounding code against merge base `8cf97d3c`. `git diff --check` passed. This was a read-only review. I did not run the test suites or modify files.
---

## What was done with each finding (builder, fix-security-13)

1. P1, introduced fallback: fixed. No `--git-common-dir`, no extra mount: `container_plan` refuses every extra mount when the git directory could not be found.
2. P1, pre-existing (incomplete): the git check now also runs over the canonical mounts retained in the Plan. Not done: a repeat against the current common directory at submit; a link swapped between preview and submit is the same pre-existing gap the Claude configuration check has there.
3. P1, introduced: fixed. `Recorder::promise` counts the refusal's Run or `undelivered` row from the moment the refusal is returned; the quit waits for it. Test `recorder::tests::the_quit_waits_for_a_promised_row`.
4. P1, pre-existing: not changed. A quit that SQLite holds past five seconds still ends with rows queued and says so in the log; this was the behaviour before and #523's input (a row queued behind the wait) is closed.
5. P2, introduced: narrowed. `attempted` no longer blocks the worker at quit, and a blocking `queue` waits at most the quit's own five seconds. The remaining block is the behaviour #523 asks for (a denial decided during quit is recorded before it is delivered), and only after quit has begun.
6. P2, introduced: fixed. The server waits for `delivered` for the older runtime's whole hook timeout or until the client hangs up. Test `a_rules_denial_its_hook_passed_on_late_is_still_enforced`.
7. P2, pre-existing: not changed (the `select!` between a committed answer and a hang-up predates this; the base writes the same `unanswered` row and `EnforcedUnanswered` Run).
8. P2, pre-existing: not changed (the timeline's "blocked" event is written before the reply, as in the base).
