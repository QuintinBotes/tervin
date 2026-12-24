# Review, round 1 (the only one): NO-GO, fixed after

`codex exec -m gpt-6.3-astra`, read-only, high effort, of the built diff at `79792f16`. The fixes are
in the commit that adds this file, and no second review was asked for (the owner's rule of
2026-12-10). The reviewer's text follows the table.

| Finding | What was done |
|---|---|
| 1 P1, a closed stream is not an ended process | Fixed. `confirm_maker_ended` confirms each ended session in the checkout is gone, as Send back does, and the container quarantine is asked at the press: `a_task_leaves_its_maker_only_once_every_process_in_the_checkout_is_confirmed_gone` |
| 2 P1, a container's cleanup clears the maker's claim | Fixed. `ContainerRecord.handed_from`: `the_reaper_finishes_a_failed_launch_once_removal_is_observed` |
| 3 P1, the receiver's claim over the maker's branch | Fixed. The branch and worktree move with the claim and go back with it: `a_handoff_takes_a_task_only_from_the_thread_named_and_a_refused_one_gives_it_back` |
| 4 P1, a Forget during the send | Fixed on this path: the verdict lock, which Forget takes, is held to the end of the send. By reading; `launch_prepared` needs a window. The same gap in `thread_handoff_send` was there before and is unchanged |
| 5 P1, the packet's text stays in Runs | Fixed. The Run keeps the digest and names the Thread: asserted in `a_handoff_starts_the_receiver_on_the_makers_commit_with_the_packet_the_person_read` |
| 6 P2, a moved worktree and a submodule's edits | Fixed: `work_outside_the_branchs_last_commit_is_said_wherever_it_is` |
| 7 P2, a promptless `codex exec` start is no process | Narrowed. The sentence no longer says an agent was started. The launch Run still says the launch was ok, as 028's own launch of a handoff does |
| 8 P2, a preview composed while its Thread is forgotten | Fixed. Asked again once the preview is kept; a prune drops previews too: `a_handoff_built_from_a_forgotten_thread_is_not_launched` covers the drop, not the race |
| 9 P2, the newest Block by its start | Fixed. `Store::last_ended_block`: thirty later commands in `a_handoff_is_proposed_while_the_threads_newest_finished_command_passed_its_tests` |
| 10 P2, a prompt more than 50 events later | Fixed. `Store::newest_thread_event`: sixty events in `a_rule_that_waits_for_the_thread_proposes_once_it_completed_and_not_after_a_new_prompt` |
| 11 P2, unreadable Roles cost the board | Fixed. Logged, and no line is drawn. By reading; the command needs a window |
| 12 P2, the card is read before the evidence is written | Fixed. `board://handoff` goes out after the write; the board's half is tested, the host's by reading |
| 13 P2, the maker continued as another Thread | Fixed for this path. Any live Thread in the maker's checkout refuses the handoff: the same test as 1 |
| P3, "still running" | Kept. The words are T027's, which the owner's answer T039 quotes |
| P3, an interrupted Codex turn | Fixed. The card says its Thread's last turn ended |
| P3, the modal's fetch sentence on other launches | Was there before and unchanged; reported |

---

Reviewed commit `79792f16` on `feat-remainders-d-protected` against its plan and repository rules. This was a static, read-only review. I ran no tests, agents or network commands.

## P1 — Blocking findings

**1. A maker can still be writing when its Task is handed off.**
`crates/tervin-app/src/work.rs:8597`, `:8864` — **Introduced.**

An ACP agent completes a turn, closes its protocol output, but keeps its process alive. The adapter clears `running` on EOF (`crates/agent-runtime/src/acp/mod.rs:471`) independently of process termination. The handoff passes both liveness checks. The maker can subsequently write into its old checkout while the receiver works from the earlier commit.

The verdict path already accounts for this distinction at `work.rs:3595–3608`. Handoff also omits its container quarantine check. A disconnected container whose removal failed presents the same risk. The handoff must refuse until termination and cleanup are confirmed, without stopping the maker itself.

**2. Delayed container cleanup clears the maker's claim.**
`crates/tervin-app/src/containers.rs:343`, `crates/tervin-app/src/work.rs:9421` — **Introduced.**

Launch a container handoff from Thread A to B. Startup fails with `container_unconfirmed`. The claim stays with B pending cleanup. Once the reaper confirms removal, `retire` calls `release_task_launch` with `None` for the previous holder.

The Task ends In progress with **no Thread**, while retaining A's checkout metadata. The container record needs to preserve the previous holder across recovery.

**3. The claim can name the receiver while Review still acts on the maker's branch.**
`crates/tervin-work/src/store.rs:2660–2669`, `crates/tervin-app/src/work.rs:9326–9345`, `:10146` — **Introduced handoff consequence of a pre-existing split write.**

Start a handoff and move the Task into Review from another window after the claim commits but before startup finishes. `task_move` does not take the verdict lock. The move opens a verdict gate, and `finish_task_launch` refuses the subsequent departure from Review.

The receiver is nevertheless registered and sent the packet. The Task names B but still carries A's branch and worktree. Review can consequently operate on the wrong checkout. Reporting the metadata failure does not repair that inconsistency.

**4. Forgotten text can still be sent after Forget returns.**
`crates/tervin-app/src/commands.rs:9355–9380` — **Introduced on this path. The existing snapshot mechanism has the same in-flight limitation.**

Let the send take its snapshot and wait for the checkpoint. Forget the maker during that wait. Forget removes the in-flight tracking entry, but the `Taken` value still owns the text. Once checkpointing finishes, `deliver_handoff` sends it without checking whether the snapshot was invalidated.

The verdict lock has already been released at `work.rs:10106`. The deletion and the actual dispatch need a defined ordering.

**5. Forgotten packet text remains permanently readable in Runs.**
`crates/tervin-app/src/work.rs:8918–8920`, `:9313–9318`, `:9417–9419` — **Introduced.**

Include a distinctive sentence in the maker's conversation that appears in the packet. Attempt a handoff, even one whose agent fails to start. Forget the maker and open History → Runs.

The launch intent contains the entire prompt, including that sentence. Forget deletes Thread records and events, while the sealed Run survives. `ui/src/design/tervin/Runs.tsx:296` displays its intent.

Ordinary launches already record their prompts. This change extends that retention to the maker's conversation. The handoff launch intent should retain the source and digest without duplicating the packet text.

## P2 — Correctness findings

**6. Dirty work can be silently left behind.**
`crates/tervin-app/src/work.rs:8604–8612` — **Introduced.**

Two concrete cases bypass the refusal.

- Move the maker's dirty checkout with `git worktree move`. The recorded path disappears, so `exists()` returns false and the function returns no refusal. The relocated checkout still contains the edits.
- Modify a tracked file inside a checked-out submodule without committing it. The shared Git reader explicitly supplies `--ignore-submodules=dirty` at `crates/git-service/src/lib.rs:470`. The parent status can therefore appear clean.

The receiver starts without those changes. The first case also contradicts the preview's assurance that the earlier worktree is kept.

**7. Codex exec can fail to start after the handoff has been recorded as successful.**
`crates/tervin-app/src/work.rs:9180–9183`, `:9315–9318`, `crates/tervin-app/src/commands.rs:9341–9347` — **Introduced.**

Choose Codex in `exec` mode with no Role, then make the executable unavailable after preview. A promptless exec launch constructs a session without spawning a process (`crates/agent-runtime/src/codex/runtime.rs:612–621`). The actual spawn occurs during `send_input` at `:857`.

The Task moves to B and the launch Run records success before that spawn fails. The person is told an agent started, although no agent process started. This case needs to distinguish session construction from a successful start.

**8. An in-flight preview can resurrect forgotten text.**
`crates/tervin-app/src/work.rs:9513–9516`, `:9585–9594`, `crates/tervin-app/src/commands.rs:9309–9329` — **Introduced.**

Begin a preview. Once `task_packet` releases the snapshot lock, forget the maker while Git or profile preparation is still running. `forget_packets` finds no retained preview yet. The earlier request then finishes, remembers the packet and returns its text to the modal.

The later launch existence check blocks that submission, but the forgotten text has already been shown again. Retention pruning also has no corresponding invalidation of `Launches`.

**9. The newest recorded Block is not reliably the one deciding the proposal.**
`crates/tervin-app/src/work.rs:865–884` — **Introduced.**

Start a slow failing command, then run twenty shorter commands, with passing tests last among those twenty. Let the slow command finish last. The query limits by start time, excluding the actual newest completion. The card proposes a handoff despite the later failure.

There are two further ordering errors. Missing duration is treated as zero despite a separately recorded `ended_at` (`agent_blocks.rs:379–380`), and equal timestamps make `max_by_key` choose the last matching row from a newest-first query, reversing the rowid tie-break.

**10. A later prompt or failure can leave a completed-thread proposal standing.**
`crates/tervin-app/src/work.rs:891–899` — **Introduced.**

Record `thread.completed`, followed by 49 other events and then `user.prompted` or `thread.failed`. `thread_events_from_newest` reads the first 50 rows in ascending insertion order (`crates/block-engine/src/store.rs:2035–2039`). The invalidating event falls outside the result.

The card continues offering the handoff. The query needs to establish the absence of a later invalidating event across the entire relevant range.

**11. A Roles read failure now takes down the Task listing.**
`crates/tervin-app/src/work.rs:827`, `:2363–2365` — **Introduced regression.**

Give an unrelated Role a glyph or tool value this build cannot decode. `board.roles(project)?` propagates the error through `task_list`, even for cards with no Role.

Previously the Board could still display those Tasks. Its UI deliberately tolerates a failed separate Role listing at `ui/src/surfaces/board/useBoard.ts:569–571`. The plan likewise says a proposal read failure costs no card.

**12. The Board can miss a proposal or retain a withdrawn one.**
`ui/src/surfaces/board/useBoard.ts:621–638` — **Introduced.**

Keep the Board open while an agent finishes its turn. The host publishes the completion and state before persisting the event (`commands.rs:8075`, `:8152`, `:8227`). If the resulting `task_list` read wins that race, it sees no completion. With no project checks or further state changes, the card stays stale.

A passing or failing Block recorded while the Thread remains in the same state also produces no handoff refresh. The Board needs a refresh tied to persisted evidence.

**13. A continued maker session can escape the liveness check.**
`crates/tervin-app/src/work.rs:8597`, `crates/tervin-app/src/commands.rs:7474–7485`, `:7723–7728` — **Pre-existing continuation behaviour, newly exposed by handoff.**

After a restart, continue a recorded maker session through `thread_start` using its `resume_id`, the maker checkout as `cwd` and `share_worktree: true`. That path restores the Task hold under a new Thread ID without transferring the board claim. The original ID remains on the Task.

A handoff checks only the original ID. The process-level Task hold permits another hold in the same process, so the continued maker and receiver can both work on the Task. The separately locked `thread_resume` path does check ownership correctly.

## P3 — User-facing accuracy

- **`crates/tervin-app/src/work.rs:8597–8600` — Introduced.** A Codex exec session between turns can accept input with no running process. “Thread is still running” and “wait for it to end” overstate what was observed. Waiting alone may never release that session.
- **`ui/src/lib/strings.ts:120–121` — Introduced wording over pre-existing event semantics.** Codex normalizes an interrupted turn as `thread.completed` (`crates/agent-runtime/src/codex/normalize.rs:582–591`). The card can therefore announce that the Thread completed when the actual observation was an interruption.
- **`ui/src/components/LaunchModal.tsx:382` — Pre-existing.** Ordinary launches and Grills still say opening the preview fetches the remote. The host explicitly says preview does not fetch at `work.rs:8102`. The new handoff correctly suppresses this sentence.

## Other checks

**Prompt fidelity:** I found no mismatch between the retained handoff preview and the text passed to `send_input`, apart from the allocated port. The packet, decisions, instructions and skills are retained, and the digest is computed from the submitted prompt. The ACP integration test covers this path.

**Other launch types:** I found no unintended change to ordinary launch, Grill, arena or routine claim semantics. Their drafts do not acquire the new purpose. The coordinator's explanatory sentence changes intentionally. The Task-list regression above affects the shared Board.

**Verdict lock:** I found no recursive acquisition or demonstrated lock cycle in the reviewed launch path. Arena holds the lock externally, but its prepared lanes have no handoff and skip the new acquisition. Holding the lock through Git operations and runtime startup can delay unrelated Stop, Forget and verdict operations. That is a responsiveness risk. The more immediate correctness problem is releasing it before registration and delivery.

The new integration tests exercise `attempt_launch` through a replacement for the window-dependent `launch_prepared`, so they do not establish the production registration, locking or forgetting behaviour.

**NO-GO**
