# Review of #1035 — Move an agent

> The one Codex review of the built diff, `55c99b81...1f5066c8`, as it was given. What was done with each finding is at the end.

**Changes needed.** I found paths that can run the conversation twice, delete work on the host, or remove the only record needed to recover an interrupted move.

I reviewed `55c99b81...HEAD` against the specification, plan and trial notes, including the surrounding launch, shutdown, board and recovery code. This was a static, read-only review. I ran no agents, contacted no hosts and executed no tests. The examples below are counterexamples derived from the code.

For brevity, `moving.rs` and `pack.rs` refer to `crates/tervin-app/src/remote/moving.rs` and its `moving/pack.rs` submodule.

## P1 — Loses work or runs twice

### 1. Cleanup deletes a host folder this move never created

**`moving.rs:1167–1169, 1197–1198, 1369–1373, 400–407`**

Create a directory at the destination shown on the sheet, containing a file the person wants to keep. Press Move.

`sent` is persisted before sending. The host's `mkdir $1` fails because the directory exists. `take_back` nevertheless calls `clearing`, which creates `started` and `failed` inside that existing directory and executes `rm -rf "$folder"`.

The existing file is deleted.

**Smallest fix:** Establish ownership with an unpredictable per-move identifier inside an exclusively created directory. Require that identifier before cleanup. An unsuccessful attempt to create the directory must never authorize its deletion.

### 2. Deferred cleanup can destroy work added on the host

**`moving.rs:394–407, 1160–1165, 1242–1256`**

Let restore create the worktree and conversation. Lose the connection before starting, and prevent immediate cleanup. The person finds that worktree on the host, edits a file and adds an untracked file. They later move another Task to the same alias.

The next move executes `git worktree remove --force` and recursively removes the conversation. The `made` and `talked` markers establish that Tervin attempted creation. They say nothing about subsequent changes.

**Smallest fix:** Before deferred deletion, verify the worktree, branch and conversation against the original manifest. Leave anything changed or unverifiable in place and name it. Never force-remove an unchecked worktree.

### 3. A failed tmux client can be mistaken for a failed start

**`moving.rs:1306–1314, 1324–1333, 1050–1053`**

Have `tmux new-session` create the session and start Claude, then have the client fail before returning success. Have the following `has-session` fail to communicate with the server, for example during a temporary resource failure.

The script writes `failed` and reports `no session`. Tervin restores the local Task, attempts destructive cleanup and permits local resume while Claude may still be running there.

The existing test wrapper can reproduce this by running the real `new-session` followed by a nonzero exit, and returning an error for `has-session`.

**Smallest fix:** Once `started` has been acquired and the launch attempted, treat an inconclusive tmux result as unknown. Write `failed` only on positive evidence that no launch occurred. Distinguish an unavailable tmux server from an authoritative absence.

### 4. A crash during local shutdown loses the evidence needed to exclude the original process

**`moving.rs:56–75, 316–349, 507–510, 1085–1106`**

1. The local Claude process is slow to exit, or temporarily suspended.
2. Tervin writes `leaving` and is killed before confirming shutdown.
3. The next Tervin removes the record in `settle_left`.
4. The person retries Move. There is no registered session in the new process, so `resting` succeeds and `stop_before_retirement` has nothing to wait for.

The old Claude process can still exist when the host starts its copy. Tokio's `kill_on_drop` at `crates/agent-runtime/src/claude/mod.rs:1105` cannot execute a destructor after the parent is forcibly killed.

**Smallest fix:** Persist the local process identity, including its start time, before shutdown. Record confirmed termination as a separate durable step. Recovery must verify that identity is gone before releasing an interrupted shutdown or permitting another move.

### 5. A concurrent Task deletion can erase an unknown move

**`crates/tervin-app/src/work.rs:2722–2723, 7234–7253`; `moving.rs:334–349`**

In two Tervin processes sharing the board:

1. B passes `refuse_unsettled` for Delete and pauses before acquiring the Task hold.
2. A completes the transfer, starts Claude on the host, loses the answer and releases its hold.
3. B acquires the hold and deletes the Task without checking the move again.
4. On restart, `settle_left` finds no matching remote run and removes the `starting` record.

Continuing the conversation as a new Thread is then possible. `commands.rs:9575–9577` permits continuation when the Task no longer exists.

**Smallest fix:** Check `refuse_unsettled` inside the Task hold immediately before deletion. Apply the same ordering to archive and replacement launches. Recovery should preserve an unexplained `starting` record when its board row disappears.

### 6. A managed Claude profile can resume the moved conversation without passing its ID to the guard

**`crates/tervin-app/src/commands.rs:9045–9051, 9833`; `crates/agent-runtime/src/claude/mod.rs:869–872`; `moving.rs:206–208`**

Configure a Claude profile with arguments `["--resume", "/absolute/path/to/the/moved.jsonl"]`. Start a new managed Thread with that profile and no `request.resume_id`.

The move check receives no conversation ID. The adapter prepends the profile arguments and starts Claude on the original conversation. This takes place through Tervin's structured launch path.

`--continue` in the retained worktree presents the same problem when that conversation is the latest one.

**Smallest fix:** Reserve Claude's session-selection arguments for Tervin's checked resume path. Reject profile-supplied resume, continue and equivalent session selectors where their target cannot be checked.

## P2 — Wrong behaviour a person can encounter

### 7. A staged deletion can send an ignored secret

**`crates/git-service/src/carry.rs:66–100`**

Start with a tracked `.env`. Add `.env` to `.gitignore`, stage its removal from the index, and leave the real file on disk with new credentials.

Git reports the staged deletion and the ignored file separately. The deletion entry finds a regular file on disk and adds it to `changed`. The ignored entry adds the same name to `ignored`.

The sheet can say `.env` is both sent and not sent. The pack includes its contents.

**Smallest fix:** Collect ignored paths first, including ignored directory prefixes. A staged removal whose replacement is ignored must be restored as a removal, with the replacement left here.

### 8. The bundle can contain commits made after consent

**`pack.rs:292–312`; `crates/git-service/src/carry.rs:169–173`**

The sheet shows HEAD `A`, which the host lacks. Packing verifies the copies against `A`. Immediately afterwards, another process commits `B`, containing a new file.

`commits_beyond` counts from `A`, but `bundle_head` bundles the current `HEAD`, now `B`. The host receives both commits and can successfully check out `A`. Nothing detects the extra commit sent.

**Smallest fix:** Bundle an immutable reference pinned to the approved commit and verify the bundle's advertised tip before sending. Bind the approved commit set or exclusion set to the sheet as well.

### 9. Missing verification files count as successful verification

**`moving.rs:1235, 1245–1250, 1257`; `pack.rs:353–379`**

Extend the existing host `tar` wrapper to remove `pack/work.sums` after extraction and omit one changed file during work extraction.

`sums()` succeeds for a nonexistent file because `[ ! -s "$1" ]` is true. The same applies to `talk.sums`. Missing link, removal and executable lists are also unchecked shell redirection failures.

The host can answer `whole` with work missing.

**Smallest fix:** Require every manifest component to exist and be readable. Distinguish an empty manifest from a missing one, check each loop's exit status, and verify expected entry counts.

### 10. A surviving background process is forgotten on the next attempt

**`moving.rs:1093–1108, 1123–1141, 507–510`**

A child process outlives Claude for more than five seconds. The first Move correctly refuses and names its PID. By then Claude's registration has been removed. The error path removes the move record too.

Press Move again without ending that child. There is now no session from which to discover descendants, so the second move proceeds while the known child continues writing locally.

**Smallest fix:** Retain the surviving process identities until their termination is confirmed. Include that check in subsequent attempts and startup recovery.

### 11. Reconnect can settle the wrong generation of a Task

**`moving.rs:265–270, 1390–1399, 1441–1446`**

Move Task T successfully, send it back through Review and launch a new local agent on T. Move that agent too, losing the final answer.

There are now two records for T, one `moved` and one `starting`. If the older record appears first in `read_dir`, `of(task, None)` returns it. `settle` concludes there is nothing open, and `give_up` refuses.

The card can still show unknown because its lookup includes the current session. Ordinary Reconnect can then offer Resume without settling the current move.

**Smallest fix:** Match the board's current remote session and Thread under the Task hold. Select the matching `starting` record directly. Refuse ambiguous matches.

### 12. Send back breaks rollback of an unknown move

**`crates/tervin-app/src/work.rs:2668–2677, 3850–3868`; `crates/tervin-work/src/store.rs:5730–5770`; `moving.rs:1354–1365`**

After a lost answer, drag the card into Review and choose Send back. The remote Thread has no local live session, so the verdict clears `thread_id`.

Reconnect then establishes that nothing started. `move_back` returns `false` because the expected remote Thread no longer holds the Task. `put_back` ignores that result, and `take_back` deletes the record while promising the person they can carry on here.

The original Thread is no longer assigned to the Task.

**Smallest fix:** Refuse Task transitions and verdicts that change ownership while the move is unresolved. Treat `move_back == false` as a recovery conflict and retain the record.

### 13. Stop can erase the local resume record during a move

**`crates/tervin-app/src/commands.rs:12673–12688`; `crates/tervin-app/src/holds.rs:1435–1449`; `moving.rs:1039–1046`**

While Move is sending a large pack, issue Stop for the original Thread from another window. `holds::stop` checks only ordinary hold records. `thread_stop` clears the stored launch configuration even though the move record exists.

If the transfer subsequently fails, the local Thread cannot resume. The error nevertheless says it can.

A similar race exists if Forget or retention pruning removes the Thread after composition but before `leaving` is written.

**Smallest fix:** Check the move record before clearing launch metadata. Revalidate the stored Thread and its launch under the same cross-process lock used when installing `leaving`, and serialize pruning with that operation.

### 14. The same-version check can inspect the wrong Claude installation

**`moving.rs:527–543, 640–643`; `crates/agent-runtime/src/claude/mod.rs:983–1008`**

The default installation is version 2.1.358. A profile sets its own `PATH` and runs version 2.1.357. The destination has 2.1.358.

The actual launch resolves the binary using the profile environment. `version_here` resolves it before applying that environment, so the check can incorrectly approve the move.

Separately, changing the profile's arguments after launch allows Move to proceed even though ordinary local resume rejects the changed identity at `commands.rs:10897–10907`.

**Smallest fix:** Reuse the adapter's launch-time binary resolution, environment and working directory. Check the recorded execution identity and local resume placement before stopping.

### 15. A dirty nested submodule can be omitted

**`crates/git-service/src/carry.rs:116–126`; `crates/git-service/src/lib.rs:487–492`**

Use a repository containing submodule `a`, which contains checked-out submodule `b`. Modify a tracked file only inside `a/b`.

The outer status suppresses dirty submodules. The explicit status inside `a` uses the same runner, which again adds `--ignore-submodules=dirty`. The change in `b` is missed.

An untracked file inside `a` can also be missed when its configuration sets `status.showUntrackedFiles=no`.

**Smallest fix:** Recursively check initialized submodules, explicitly request all untracked files and refuse any unreadable or dirty descendant by its full relative name.

### 16. The conversation's adjacent directory can point outside the conversation

**`pack.rs:155–176, 447–472`**

Replace the conversation's adjacent `<id>/` directory with a symbolic link to another directory containing ordinary files.

`read_dir` follows that initial link. The individual file opens use `O_NOFOLLOW` only on the final component, so those unrelated files are collected and sent as conversation material.

Nested symbolic links are also accepted, although `talk.sums` omits them and there is no corresponding conversation link manifest.

**Smallest fix:** Refuse symbolic links anywhere in the conversation tree, including its root, and traverse directories without following links. Name the offending entry.

### 17. Automatic attachment can enable forwarding immediately after Move

**`ui/src/surfaces/board/MoveAgent.tsx:98–100`; `ui/src/surfaces/board/useBoard.ts:737–744`; `crates/tervin-app/src/work.rs:11694–11701`; `crates/tervin-app/src/remote.rs:978–983`**

Use an SSH alias with `ForwardAgent yes` or a configured port forward.

Move uses `shell::ssh()` with `own: true`. On success, the UI automatically reconnects. That connection uses `Ssh::default()` and an `Attach` with its default `own` value. The forwarding restrictions are lost during the same user action.

**Smallest fix:** Preserve the private connection settings through the automatic Reconnect and tmux attachment for moved runs. Pass `own: ssh.own` into `Attach`.

### 18. Resume on the host can select a different conversation

**`moving.rs:731–739, 1177–1183, 1292–1297`; `crates/tervin-app/src/remote.rs:228–230, 1493–1503`**

Move an agent running in the `packages/api` subdirectory of a monorepo. The initial start correctly runs there and passes the conversation's absolute path.

After that session ends, Resume runs `claude --continue` from the worktree root. It also loses the checked executable path and configuration directory. Claude can find no conversation or continue another one.

**Smallest fix:** Persist the moved launch's working directory, executable, configuration directory and conversation path. Reuse those values for remote Resume, with the same permission mode.

### 19. The interface asserts an outcome it does not know

**`moving.rs:305, 1066–1069`; `ui/src/lib/strings.ts:550`; `crates/tervin-app/tests/move_agent.rs:741–756`**

The existing lost-answer test starts the real tmux session through its wrapper and withholds the reply. The test subsequently confirms that Claude started there.

The immediate result and the card still say, “It is started in neither place.” The warning beside Carry on here anyway also makes Reconnect sound like the action that risks duplication.

**Smallest fix:** Say “It may be running on build-1. Tervin will start no other copy until this is settled.” Explicitly associate the duplication warning with carrying on locally.

## P3 — Additional correctness and design issues

### 20. The size limit is not a limit on the complete move

**`pack.rs:23–26, 176–177, 305–343, 424–445`; `moving.rs:711–717`**

A 700 MiB worktree snapshot and 700 MiB of conversation side files each pass their separate counters. The bundle is outside both counters. The room estimate also excludes the bundle and the committed checkout.

**Smallest fix:** Use one aggregate budget, include the bundle and check the actual packed size against available room before sending.

### 21. The board offers Move for unsupported runtimes

**`ui/src/surfaces/board/useBoard.ts:764–773`; `moving.rs:884–889`**

An idle Codex Task with a worktree gets an enabled Move action. The person can enter the sheet and choose a machine before learning that this agent cannot move.

**Smallest fix:** Disable the action with the runtime-specific explanation when the runtime is known, retaining the backend check.

### 22. Cleanup reports success after partial failure

**`moving.rs:400–407`**

Let the conversation removal fail because of permissions while removal of the staging folder succeeds. The script prints `cleared` based solely on the staging folder's absence. The local record of leftovers is then discarded.

**Smallest fix:** Check the outcome of every owned-resource removal and retain the cleanup record until all expected resources are confirmed gone.

## Shell and audit observations

The ordinary shell quoting is generally careful. `sh_quote`, the separate tmux argument handling, the `./` prefixes on manifest paths and the disabled splitting and globbing in `SEND` are sensible. The substantive script problems are ownership, unchecked failures, path traversal through links and the interpretation of tmux answers.

**I found no P1, P2 or P3 violation of the audit-content promise** in the new `agent_move` audit rows. `numbers()` at `moving.rs:1456–1462` limits their payload to the alias, fixed vocabulary, counts and sizes. The separate Ledger run contains location and branch metadata, which is distinct from those audit rows.

The most important test additions are the pre-existing destination collision, a real successful tmux creation followed by two failed client answers, a crash before local reap confirmation, two successive moves of the same Task, and the staged-deletion-plus-ignored-file case. The present integration tests do not establish those guarantees.

**Verdict: changes needed.**
## What was done

Every finding was real and is fixed. The test is in `crates/tervin-app/tests/move_agent.rs` unless another file is named.

| # | Fix | Test |
|---|---|---|
| 1 | The folder there gets a mark named after the new Thread as it is made; without the mark nothing is touched | `one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here` |
| 2 | A later deletion compares the worktree and the conversation with a digest of both taken when they were whole | the same |
| 3 | Only tmux's own word that it has no such session is a failed start; any other answer is not known | `a_tmux_that_does_not_say_is_not_a_start_that_failed` |
| 4, 10 | The processes are written down before the stop and have to be gone before a second move | `an_agent_that_is_leaving_or_moved_is_never_started_here` |
| 5, 12 | Delete, a move of the card and every verdict refuse while it is not known; delete asks under the hold; a record whose Task is gone is kept | the same |
| 6 | A profile whose arguments name that conversation, or continue in that folder, is not started | the same |
| 7, 8, 15 | An ignored file staged as removed stays here; the bundle's tip is read back; submodules are looked into at every depth | `work_is_listed_once_by_name_and_what_cannot_be_carried_is_refused_by_name` in `git-service/src/carry.rs` |
| 9 | A list that is not there refuses | `one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here` |
| 11 | The move that is open is looked up, not the first one of the Task | `a_tmux_that_does_not_say_is_not_a_start_that_failed` |
| 13 | Stop refuses during a move, and the Thread is read again under the turn that writes the record | `an_agent_that_is_leaving_or_moved_is_never_started_here`, for Stop |
| 14 | The version is asked of the program a launch would run, and a changed profile refuses | `an_agent_is_stopped_here_before_it_starts_there`, `one_missing_piece_moves_nothing_and_the_agent_can_carry_on_here` |
| 16 | A link beside the conversation refuses | `a_pack_holds_uncommitted_and_new_files_and_names_the_ignored_ones` in `remote/moving/pack.rs` |
| 17 | Reconnect to a moved run uses a connection that forwards nothing | `an_agent_is_stopped_here_before_it_starts_there`, for which connection is chosen |
| 18 | Resume there uses the same folder, program and conversation | `an_agent_is_stopped_here_before_it_starts_there` |
| 19 | The words say that it may run there | `a_move_nobody_heard_the_end_of_is_said_on_the_card_with_what_carrying_on_risks` in `board.dom.test.tsx` |
| 20, 22 | One limit for all of it, the bundle too; a deletion there is only said when all of it is gone | no test |
| 21 | The row is off for another agent, with its reason | `is_off_with_its_reason_while_the_agent_works_and_opens_its_sheet_at_rest` in `board.dom.test.tsx` |
