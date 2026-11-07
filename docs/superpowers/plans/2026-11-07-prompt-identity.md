# A sent prompt has an identity, and a failed send says how far it got

Written 2026-11-07. A plan for adversarial review before `AgentSession` changes, as CLAUDE.md requires
for the interface every adapter implements. It is what spec 028's handoff receipts need
(`specs/028-handoff-packet/redesign.md`, "what the build needs from the agent interface").

## The facts it rests on (checked in the tree at `f859cda`)

- `AgentSession::send_input(content, attachments) -> Result<()>` (`runtime.rs`): a caller learns that a
  send returned, not what it produced.
- `user.prompted` is emitted by Claude (`claude/mod.rs:851`) and ACP (`acp/mod.rs:1168`) before the
  write, by the local adapter (`local/mod.rs:989`) before its HTTP call, and by neither Codex path; the
  host stores events on a background task, so a lookup after the send can miss it.
- `RuntimeError` cannot say whether a prompt left the process, and the host flattens launch and send
  errors into sentences.

## The change

1. **`send_input` returns `Result<Sent>`**, `pub struct Sent { pub prompt_event: EventId }`. The
   adapter creates the `user.prompted` event itself, at the moment its bytes are handed to the
   runtime's transport, emits it, and returns its id. Every adapter emits exactly one per successful
   send, both Codex paths included (`exec` when it spawns the turn's process, the app-server when its
   `turn/start` write succeeds). The event is emitted **after** the hand-over, so a send that never got
   its bytes out has no `user.prompted` at all.
2. **A send error says how far it got**: `RuntimeError::Dispatch { reached: Reached, cause:
   Box<RuntimeError> }`, `enum Reached { NotSent, PossiblySent }`. `NotSent` only for refusals
   decided before any byte is written: the session ended, the session does not accept input, a turn is
   running where the runtime takes one at a time, an attachment the runtime cannot take, a spawn that
   failed (`exec`). `PossiblySent` for every error at or after the write: a failed or timed-out write
   (bytes may be partly out), an error answer to a request whose bytes were delivered (the Codex
   app-server's `turn/start`, ACP's `session/prompt`), a process that died after the write. When in
   doubt, `PossiblySent`.
3. **Launch stays as it is.** 028's handoff launches the receiving agent with no prompt and then calls
   `send_input`, so a launch failure is always "nothing was sent" and only the send needs classifying.
   No adapter's launch path changes, and `LaunchConfig.prompt` keeps its current meaning for the
   composer.
4. **The host keeps `Dispatch` intact** on the path that needs it, 028's coming `thread_handoff_send`,
   which returns `{ prompt_event }` on success and `{ reached, reason }` on a dispatch error rather than
   one sentence. `thread_send` is unchanged (point 5 of the amendments).

## What it is not

Not a claim that the agent read the prompt: the local adapter's HTTP call completes after
`send_input` returns, and an agent can drop input. `Sent` means "handed over", and the documents say so.

## Tests, against real pipes and real processes, written first

- Per adapter (Claude fixture script, ACP fake agent, Codex fake peer, Codex `exec` fixture, local
  model fixture server): `a_sent_prompt_names_the_one_event_it_produced` (the id returned is the id of
  the single `user.prompted` the stream carries for that send); `a_refused_send_emits_no_prompt_and_says_not_sent`
  (a send while a turn runs, or after shutdown); `a_write_that_fails_says_it_may_have_been_sent`
  (the fixture closes stdin or the peer stops reading).
- `capability_surface.rs` unchanged; every adapter the app registers is still walked.

## Changes to the IPC surface

None in this change (amended after review, point 5 below): `thread_send` keeps its response and its
error. `Sent` and `Dispatch` reach the webview only through 028's `thread_handoff_send`, later.

## Review (2026-11-07, adversarial, Codex): no-go, and the amendments

1. **Emission stays before the write, and that is what keeps the rule.** Moving `user.prompted` after
   the write lets Claude's reader publish a reply before it, and the timeline keeps arrival order. So
   each `send_input` runs its refusals first (any of them: `NotSent`, no event), then creates and emits
   the one `user.prompted` with a fresh id, then writes. A failure from that point is `PossiblySent`,
   because the event is out and bytes may be. Every `NotSent` has no event; every `Sent` and
   `PossiblySent` has exactly one. The classification is by **phase** inside `send_input`, never by
   error variant: Codex's app-server `request()` can return `SessionEnded` after its write.
2. **Codex `exec` takes a first prompt after an empty launch.** "Never started" (no turn has run) is
   told apart from "the first turn failed without an id": `accepts_input` is true for the first, and
   `send_input` then runs the first turn with no resume. Point 3 of the change is amended accordingly.
3. **The local adapter acknowledges dispatch.** `send_input` waits for `stream_turn` to report that the
   request was written to the connection (a oneshot), and only then returns `Sent`; streaming the
   response stays asynchronous. A shutdown session refuses with `NotSent`.
4. **Board's Send back keeps its recovery.** `work.rs` matches the disconnection causes through
   `RuntimeError::cause()`, which looks inside `Dispatch`, so it still sees `SessionEnded` and `Io`.
5. **No IPC change to `thread_send`.** Its response stays the array of attachment notices and its error
   stays a sentence, so the composer, the queue and their fixtures are untouched. `Sent` and `Dispatch`
   reach the webview only through 028's new `thread_handoff_send`, built later on top of this.
6. **What a return means, per adapter.** ACP returns once its `session/prompt` is written; the answer
   arrives at turn end and a failure there is a stream event, not this call's `Dispatch`. The same holds
   for the Codex app-server after `turn/start` is answered. Pipe acceptance is not a reader's
   acknowledgement anywhere, and `Sent` is documented as "handed to the transport".

Tests added to the list: an immediate reply lands after its prompt on the timeline; two concurrent
sends each name their own event; an identical retry gets a new id; a Codex `exec` Thread launched empty
takes its first prompt; Board's Send back still recovers a session that ended mid-send.

## Confirming review (2026-11-07, Codex): five closed, amendment 3 settled here

Closed: 1 (with the caveat built in: a `SessionEnded` from Claude's `write_line` or ACP's `write` after
emission is `PossiblySent`; Codex `exec` emits after a successful spawn and before its readers start, so
a failed spawn stays `NotSent`), 2, 4, 5 and 6.

**Amendment 3, settled.** reqwest's `send().await` resolves with the response headers and exposes no
request-written signal, so the local adapter's `Sent` waits for the response headers: `stream_turn`
reports through a oneshot once `send()` resolves, and the body streams asynchronously as it does now.
For a local model, `Sent` therefore means "the server answered the request", which is stronger than
"handed to the transport", and the documents say so. A `send()` error before headers is `PossiblySent`,
because the request may have reached the server.

## Built (2026-11-07), and one change to amendment 3

Built as planned in every adapter, with one deviation found by the existing test
`three_threads_on_three_runtimes_run_at_the_same_time_without_crossing_streams`: making the local
adapter's send wait for the response headers deadlocked a fixture server that holds its headers, and
showed the real cost, that every local-model send would block on how long the server takes to start
answering. So `Sent` carries `handed_over: bool`: true where the bytes were handed to the transport
(Claude, ACP, both Codex paths), false for the local adapter, whose prompt is only queued when the
call returns. A caller that must know, as 028's handoff will, reads `false` as possibly sent. Nothing
claims a hand-over Tervin cannot establish, which is what amendment 3 was for.

ACP refuses an ended session before emitting, the caveat the confirming review named. Tests:
`a_sent_prompt_names_the_one_event_it_produced` and `a_refused_send_emits_no_prompt_and_says_not_sent`
(ACP), `an_app_server_prompt_names_the_one_event_it_produced`,
`a_local_prompt_is_queued_not_claimed_as_handed_over`,
`a_shut_down_local_session_refuses_and_records_nothing`, `an_empty_codex_thread_takes_its_first_prompt`,
and the updated `an_ended_acp_pipe_refuses_delivery_before_returning_success`. Not written: the
concurrency cases (two sends at once, an immediate reply ordering test per adapter).

Review of the built change (Codex): one P2, fixed. Two first prompts to an empty Codex `exec` Thread
read "never started" before taking the spawn lock, so both could start a conversation. The choice of
first turn, resume or refusal (`Resume::Next`) is now made inside `run_turn` under that lock. The test
`two_first_prompts_at_once_start_one_conversation_not_two` holds the outcome only: with the decision
moved back outside the lock it still passed, because the window needs a turn to exit and be reaped
between the second prompt taking the lock and reading the state. The fix rests on its construction,
and this says so. The review found the `handed_over` deviation honest and sufficient for 028, provided
`handed_over: false` never yields a "handed over" receipt and only `NotSent` puts a snapshot back.
