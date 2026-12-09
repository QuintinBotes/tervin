# fix-approval-safety: plan

Goal: an approved action never lands outside the project, and a person's answer is never lost.
Four issues, one commit each. Two touch protected surfaces (the approvals path in
`tervin-app`, the rules engine's classifier) and are reviewed here; the other two are in the
ACP adapter and are listed so the review can see the whole branch.

## #305: a held request's answer can be lost before its waiter registers (protected: approvals)

**Today.** `TervinArbiter::decide` calls `RulesEngine::evaluate_with`, which puts the request in
the pending set and returns; an audit row is written; then `Holds::hold(id)` checks `early` for an
answer and, finding none, locks `waiting` and inserts the sender. `release` locks `waiting`, and
with no sender stores the answer in `early`, pruned after ten seconds or past 64 entries.
Two losses: an answer stored between `hold`'s look and its insert is never seen; and an answer
stored while the arbiter is descheduled (or the audit write is slow) can be pruned by later
unrelated answers before `hold` looks. The request has left the pending set, so nothing offers
it again, and a `wait: None` agent (ACP, Codex app-server, Muse) waits for ever.

**Change (round 2).** `Holds::hold_while(evaluate)` counts an evaluation under way
(`evaluating += 1` under the registry lock), runs `evaluate` unlocked, then under the lock
decrements, takes any answer already kept for the new request's id (delivering it at once) or
inserts the waiter, and clears the kept answers when no evaluation is under way. `release`, under
the same lock, wakes a waiter, or keeps the answer only while an evaluation is under way, with no
clock and no size bound. An answer given after the request became pending and before the
registration is therefore kept (its own evaluation is counted) and taken at registration; an
answer after registration finds the waiter. `release` never waits for an evaluation (round 1's
P1: a timed hook answered while another request was evaluating). `early`'s ten-second and
64-entry bounds, `hold`, `remember_early` and `take_early` are deleted.

Lock order: the registry lock is never held across `evaluate` or any engine call.

**Tests.** `an_answer_given_the_moment_a_request_is_pending_reaches_the_agent`: inside the
evaluation, once the request is pending, it is resolved and released as `resolve_request` does,
then 64 unrelated answers; the receiver gets the denial and nothing is kept afterwards.
`an_answer_is_never_kept_waiting_behind_another_requests_evaluation`: a held request answered
from inside another request's evaluation is woken there. Against the old registry the issue's
input (answer, 64 others, then `hold`) timed out.

## #366: `echo |` is read as a complete `echo` (protected: rules engine, raise-only)

**Today.** `split_nested` drops the empty piece after a trailing `|`, so `echo |` is one readable
segment, rated Low, and since #327 an ACP `execute` that reads as a whole line is answered by
policy. An interactive shell waits for the rest of such a line and runs what comes next with it.

**Change.** The splitter remembers the last operator that owes a command (`|`, `|&`, `&&`, `||`),
cleared by `;`, `&`, a newline after a command, or a subshell's `)`, and kept across a newline
after nothing but blanks, a comment or a backslash-newline (the shells continue the line there).
If the line ends owing one (what is left holds no word by `shell_words`, so `echo | # c` owes), a
segment with no program, the operator as its text, and `unparsed: true` is appended. The mark
runs nothing, so `classify_pipeline` passes over it and `expand_one` passes it through without
spending an expansion step (round 1: as a pipeline member it split `curl … # |` from
`|& python3` and lowered Critical to Moderate). Every reader already
treats an unparsed segment as unread: `read` rates the line Moderate and unenforceable at the
least (unenforceable unless another finding already says otherwise), the blast radius adds
`Unparsed`, the inspector names the row by its text, and ACP's `reads_as_a_command` is false, so the request
goes to a person. Only ever raises: segments that were there are unchanged.

**Test.** `a_line_that_ends_owing_a_command_is_not_read_as_complete` (`echo |`, `echo | `,
`echo &&`, `echo ||`, `echo |&`, `echo |\n`, `(echo |` unparsed, rated at least Moderate and
unenforceable; `echo | cat`, `echo |\ncat`, `echo && (cat)`, `echo | $(ls)`, `echo;`, `echo &`
unchanged). The shell-word corpus test leaves unparsed segments out (the corpus holds ` | ` alone).

## #365: an approved write through a dangling link creates a file outside (not protected)

`resolve_in_project` canonicalises the deepest existing ancestor and rejoins the rest; a dangling
link does not canonicalise, so its own name was measured. Each name rejoined is now checked with
`read_link`; a link is followed (its target joined to its directory, the rest of the path after
it) and the result resolved again, within 32 hops (then refused). The destination is what is
measured against the project. Round 2: a name that `symlink_metadata` cannot place (other than
not found / not a directory) is refused rather than taken as no link; the requested name is
checked for a credential shape as well as the destination; a final link whose target names a
directory (`new-dir/`) is refused as not a file. No race handling: #214's design is not attempted.
Tests: an integration test commits `dangling.md -> <outside>/new.md`, allows the write, and asserts
nothing is created outside and the agent was refused; one with a dangling link into the project
still writes there; a unit test covers a chain, a relative link into a missing directory, and a loop.

## #367: `terminal/create` rated in the session's directory (not protected)

The request's `cwd`, already resolved inside the project by `resolve_in_project` and used for the
spawn, is now what the classifier and the arbiter's `cwd` are given. `Conn::decide` takes the
directory as an argument; the other two routes pass the session's directory as before. Round 2:
a resolved directory whose name is not UTF-8 is refused before the rules are asked, so the rated
text and the spawn directory cannot differ (APFS refuses such names, so no test here).
Test: a `terminal/create` with `cwd` = `<project>/sub` asks the arbiter in `<project>/sub`.
