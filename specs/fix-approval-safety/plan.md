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

**Change.** Register the waiter in the same step as the evaluation, so there is no window at all:
`Holds::hold_while(evaluate)` takes the `waiting` lock, runs `evaluate`, and if the decision is
`RequireApproval` inserts the sender for that request's id before the lock is released.
`release` locks `waiting`, so it either runs before the evaluation (the request did not exist
yet: `Unknown`, nothing to release) or after the insert (finds the waiter). `early`, its two
bounds, `hold`, `remember_early` and `take_early` are deleted: nothing can be early any more.
An answer with nobody waiting (a typed command, a waiter that gave up) is dropped, as the
answer itself is still recorded by the engine and the audit row.

Lock order: `waiting` then the engine's locks inside `evaluate`. `resolve_request` calls
`rules.resolve` (engine lock taken and released) and only then `holds.release`; nothing takes
`waiting` while holding an engine lock, so there is no cycle.

**Cost.** Evaluations of concurrent agent requests are serialised, and a `release` waits for an
evaluation in progress. Evaluation is synchronous CPU work plus bounded reads (the repository
lookup waits at most 100 ms), and it already ran inline on the async task.

**Test.** `an_answer_given_the_moment_a_request_is_pending_reaches_the_agent`: inside the
evaluation, once the request is pending, a second thread resolves and releases it as
`resolve_request` does (it blocks on the lock), then 64 unrelated answers; the receiver gets the
denial. Against the old registry, the issue's input (answer, 64 others, then `hold`) timed out;
with `hold_while`'s lock moved after `evaluate` (the old two-step shape) the new test times out too.

## #366: `echo |` is read as a complete `echo` (protected: rules engine, raise-only)

**Today.** `split_nested` drops the empty piece after a trailing `|`, so `echo |` is one readable
segment, rated Low, and since #327 an ACP `execute` that reads as a whole line is answered by
policy. An interactive shell waits for the rest of such a line and runs what comes next with it.

**Change.** The splitter remembers the last operator that owes a command (`|`, `|&`, `&&`, `||`),
cleared by `;`, `&`, a newline after a command, or a subshell's `)`, and kept across a newline
straight after it (the shells continue the line there). If the line ends owing one, a segment
with no program, the operator as its text, and `unparsed: true` is appended. Every reader already
treats an unparsed segment as unread: `read` rates the line Moderate and unenforceable at the
least, the blast radius adds `Unparsed`, and ACP's `reads_as_a_command` is false, so the request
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
measured against the project. No race handling: #214's design is not attempted.
Tests: an integration test commits `dangling.md -> <outside>/new.md`, allows the write, and asserts
nothing is created outside and the agent was refused; one with a dangling link into the project
still writes there; a unit test covers a chain, a relative link into a missing directory, and a loop.

## #367: `terminal/create` rated in the session's directory (not protected)

The request's `cwd`, already resolved inside the project by `resolve_in_project` and used for the
spawn, is now what the classifier and the arbiter's `cwd` are given. `Conn::decide` takes the
directory as an argument; the other two routes pass the session's directory as before.
Test: a `terminal/create` with `cwd` = `<project>/sub` asks the arbiter in `<project>/sub`.
