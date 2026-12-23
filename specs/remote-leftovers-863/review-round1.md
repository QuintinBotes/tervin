# Review, round 1: Codex, gpt-6.3-astra, high, read-only

Verdict: NO-GO, of the first form of the change. It could not run the tests. There was no second
round; what was fixed afterwards has been checked by tests only.

| Finding | Origin | What was done |
|---|---|---|
| **P1-1** A late refusal of launch A overwrites launch B's host; if Tervin then dies, B's claim is released under a running agent | Introduced, on an older unconditional restore | Fixed. A launch writes the host only while its own claim holds, and a refusal restores and releases in one write. `a_refusal_that_arrives_after_another_launch_took_the_task_leaves_that_launch_alone` |
| **P1-2** Two Tervins that both heard a run end can both resume it, or one can fetch what the other resumed. A session that starts after Reconnect found none can be resumed over | Older | Open |
| **P1-3** A Resume or Fetch past its checks goes on while the same window sends the Task back and launches it | Older | Open. The plan no longer claims to cover it: the row in #863 is about the check |
| **P2-4** A card moved before it is settled keeps an unsent claim, or loses the branch; a finished launch whose row survived is settled again | Introduced | Fixed. The branch is on the board before the send, an unsent claim is released wherever the card is, and a card moved since the launch began is not moved. Both cases are in the two `its_tervin_died` tests |
| **P2-4** A person moves the card in the instant between the settling's read and its write | Introduced | Open. It needs a second Tervin and one instant; the card goes to In progress and keeps its claim and host |
| **P2-5** A death after the finish leaves the earlier run's CLI to resume this one | Older, and introduced in the settling | Fixed by order: the CLI is recorded before the finish. No test of its own |
| **P2-6** An earlier connection's end, or a Reconnect paused after `hear`, writes to a later run | Older | Open |
| **P2-7** Fetch contacts the host for a Task with no claim | Older | Fixed: the claim is asked for first. No test of its own |
| **P3-8** Eight hex characters are not a unique identity | Introduced as an assumption | Kept. The session name has always been cut so, and a wrong match needs two launches of one Task to share them |
| **P3-9** Sentences that say more than is known | Mostly introduced | Reworded to "could not confirm that the agent started" and "was launched again". "The worktree is no longer on" was there before and stays |
| **P3-10** The tests copy the files at one moment and do not kill a process | Introduced | Kept, and said in the test helper. A move before settling is now covered |
