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

**Change (round 3).** Two operations on one registry lock, never held across an evaluation:

- `Holds::hold_while(evaluate)` counts an evaluation under way, runs `evaluate` unlocked, then
  under the lock takes an answer already kept for the new id (delivering it at once) or inserts
  the waiter, and clears every kept answer when no evaluation is under way.
- `Holds::answer(resolve)` replaces `release`: under the lock it runs the engine's `resolve` and
  wakes the waiter with the result, or, with no waiter, keeps the answer only for an agent's
  request (`thread_id` set) with no deadline noted yet (`holds_until` is `None`, so it has not
  registered) while an evaluation is under way. `resolve_request` calls it in place of
  `rules.resolve`, and its two `release` calls after the audit rows are gone.
- A timed hold that runs out calls `abandon` (same lock) and then `try_recv`: the answer either
  reached the receiver before the waiter let go, or the request was still pending then and a
  later answer is a late one, as before (round 2's P1: a hook timing out between resolution and
  the wake after the audit row was told nobody answered).

Typed commands' answers are never kept (round 2's P2). The ten-second and 64-entry bounds,
`hold`, `release`, `remember_early` and `take_early` are deleted. Lock order: registry, then the
engine's pending lock inside `resolve`; no engine lock is held when the registry is taken.

**Tests.** `an_answer_given_the_moment_a_request_is_pending_reaches_the_agent` (answered inside
the evaluation, then 64 typed commands answered; one answer kept, delivered, none left after);
`an_answer_is_never_kept_waiting_behind_another_requests_evaluation`;
`an_answer_that_beat_a_hooks_deadline_reaches_the_hook` (the resolution takes 300 ms and the
hook's budget is 150 ms; the hook reports the denial; with the `try_recv` removed it reports
none). Against the old registry the issue's input (answer, 64 others, then `hold`) timed out.

## #366: `echo |` is read as a complete `echo` (protected: rules engine, raise-only)

**Today.** `split_nested` drops the empty piece after a trailing `|`, so `echo |` is one readable
segment, rated Low, and since #327 an ACP `execute` that reads as a whole line is answered by
policy. An interactive shell waits for the rest of such a line and runs what comes next with it.

**Change (round 3).** Nothing in the splitter changes. A new `rules_engine::owes_a_command(line)`
scans the line as typed (quotes, escapes, comments at a word start, backslash-newlines joined,
`>|`, `>&`, `<&`, `&>` read as redirections) and says whether its last operator is `|`, `|&`,
`&&` or `||` with nothing after it but blanks, newlines and comments. Three readers consume it,
each only to add a doubt: `read` counts it as an unparsed part (Moderate and the "could not be
parsed" reason at the least), `covers_everything_that_runs` refuses to let a non-exact allow rule
speak for such a line, and ACP's `reads_as_a_command` is false for it, so the request goes to a
person. The segments every rule reads are unchanged, so no rating can fall (round 2: the
synthetic segment changed `ends_in_git_commit`'s reading of a heredoc prefix and lowered
Critical; comments and continuations were misread).

**Test.** `a_line_that_ends_owing_a_command_is_not_read_as_complete` (owing: `echo |`, `echo &&`,
`echo |&`, `echo | # waiting;`, `echo |\n# waiting\n`, `echo | \\\n`, `echo &\\\n&`, `echo a#|`;
not: `echo ok # |`, `echo '|'`, `echo \\|`, `ls 2>&1`, `ls >|out`, `echo | cat`, `echo;`, `echo &`;
segments of `echo |` equal those of `echo`); a prefix allow rule no longer covers
`npm run build |`; ACP's `reads_as_a_command("echo hi |")` is false.

## #365: an approved write through a dangling link creates a file outside (not protected)

`resolve_in_project` canonicalises the deepest existing ancestor and rejoins the rest; a dangling
link does not canonicalise, so its own name was measured. Each name rejoined is now checked with
`read_link`; a link is followed (its target joined to its directory, the rest of the path after
it) and the result resolved again, within 32 hops (then refused). The destination is what is
measured against the project. Round 2: a name that `symlink_metadata` cannot place (other than
not found / not a directory) is refused rather than taken as no link; the requested name is
checked for a credential shape as well as the destination (round 3: unless it leads to a
directory, so `terminal/create` still runs in `.env-work -> build`); a final link whose target names a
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
