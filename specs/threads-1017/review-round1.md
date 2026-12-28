# Codex review, round 1 (#1017)

gpt-6.3-astra, read only, on 5761d8bf. The review as it came; what was done about each finding is at the end.

## P1

1. **The fork watch can detect damage, but cannot protect the original.** `crates/agent-runtime/src/claude/mod.rs:361–389`, `claude/fork.rs:104–129`. Start a fork, send its first prompt, have Claude announce a new session and append the prompt to the original transcript before returning `result`. Tervin stops the process after the write. The original remains changed. The `writes` fixture in `tests/claude_fork.rs:37–53` already demonstrates this. The requirement that the original never change needs isolation before the first prompt, or a narrower product promise.

2. **A missing `init` bypasses verification altogether.** `crates/agent-runtime/src/claude/mod.rs:363–382,1897–1905`. Have the peer emit a successful `result` naming the original session without a preceding `system/init`. `take_if` returns `None`, the result reaches the normalizer, and the Thread completes normally. The transcript is never checked. An empty `session_id` in `init` also counts as a new session at `claude/fork.rs:86–95`. Require a valid, distinct session identity before accepting the first result.

3. **The watch can certify an original that has changed.** `crates/agent-runtime/src/claude/fork.rs:109–127`. Start with a large transcript. After `metadata` returns its original length, append a line from the copy while `digest` is reading the original prefix. The digest matches, the stale length comparison returns `Unchanged`, and `claude/mod.rs:388–393` sets `fork_seen`. Neither the diagnostic nor the capability note is justified. The same issue exists for writes flushed after the first result.

4. **The timeline hides the warning that the original may contain the prompt.** `crates/agent-runtime/src/claude/normalize.rs:2254–2265`, `ui/src/components/ThreadPanel.tsx:3693–3704,3753`. Run either the `same` or `writes` fixture. The failure reason contains the warning on a single line. The timeline displays only the summary and any text *after a newline* in the reason. Consequently the person sees “Not a copy, so it was stopped” without the warning promised in `docs/AGENTS.md:170–172`.

5. **The page’s full address becomes externally readable attachment metadata.** `ui/src/components/WebPage.tsx:41–44`, `crates/tervin-app/src/disclosure.rs:662–665`. Attach a page whose final address contains a private query value, then send it to Claude Code. The complete address becomes the attachment label and subsequently `ContextAttached.kinds`. The external timeline projection returns those strings regardless of the prompt-text disclosure setting. Keep the externally readable label generic, with the reviewed address confined to the attachment itself.

## P2

6. **Codex releases the compact claim before the turn starts.** `crates/agent-runtime/src/codex/app_server.rs:2476–2498,2172–2179`. Have the peer acknowledge `thread/compact/start`, pause before `turn/started`, and submit another prompt. The guard has cleared the unnamed claim, so the prompt starts another turn. A second compact can also get through. Once the compact turn is named, `send_input` instead attempts to steer into it at lines 2464–2466. Represent pending and running compaction explicitly, with a bounded recovery path if no turn arrives.

7. **Claude accepts another prompt while shortening, and the busy check is not atomic.** `crates/tervin-app/src/commands.rs:10920–10928`, `crates/agent-runtime/src/claude/mod.rs:1546–1551,1573–1585`. Confirm Shorten and send a prompt before Claude returns its result. `turn_active()` remains false, and both messages go down the same input stream. Conversely, an ordinary prompt can start between `mid_turn()` and `compact()`. The compact operation needs a claim shared with ordinary sends. Claude’s usual mid-turn prompt behavior does not establish that it is safe during compaction.

8. **Shutdown can defeat the immediate halt, and reaping can overtake verification.** `crates/agent-runtime/src/claude/mod.rs:1190–1225,1759–1775`. Press End Thread just before the reader detects the original session. If `stop_rx` wins, the child gets up to three seconds of grace and nobody listens for `halt` anymore. Separately, have the child emit `result` and exit while the transcript check takes over two seconds. The reaper publishes disconnection and sets `over`, then the surviving reader can report a successful copy while suppressing the actual result, or publish a second failure. Coordinate the terminal outcome with the outstanding verification.

9. **The capability can claim a successful copy after a failed turn.** `crates/agent-runtime/src/claude/mod.rs:377–393`. Return a distinct `init` followed by `{"type":"result","subtype":"error","is_error":true}` without changing the original. The global observation becomes positive before the normalizer handles the error. A new session ID and an unchanged original establish neither that the conversation was copied nor that the first turn succeeded.

10. **The 15-second deadline does not cover the whole operation.** `crates/tervin-app/src/web_page.rs:86–100,270–298,351–369`. Have a plain-text response finish just inside the deadline while the blocking pool is busy. `get` completes within the timeout, but `read` can start well after it and still return success. Only HTML reduction checks the deadline, and only between pieces. This contradicts `SECURITY.md:213`.

11. **The AGENTS.md request can disappear into a composer that is never drawn.** `ui/src/components/ProjectInstructions.tsx:89–96`. Select a Thread observed in a terminal pane, or an SCF Thread, then choose the palette action in a project without AGENTS.md. `ThreadPanel.tsx:502–510` consumes the handoff, but lines 1291–1294 replace the composer with a notice. The request lands in an inaccessible draft. The existing attachment route handles both cases at `ui/src/lib/attach.ts:129–135`.

## P3

- **The fork success message is premature.** `ui/src/lib/strings.ts:1790–1794` and `surfaces/terminal/useThreads.ts:718–726` announce a completed fork immediately after launch. Claude has not yet named a copy. Similarly, `commands.rs:9368` promises an unchanged original on every launch failure without inspecting it.
- **The HTTPS test cannot establish production address pinning.** `web_page.rs:502–513,670–678` records the supplied addresses and then replaces the resolver mapping with the test server. Removing the production `resolve_to_addrs` call would leave those assertions passing.
- **The quotation test accepts missing markers.** `web_page.rs:652–655` compares two `Option` values. Both can be `None`. It also accepts a constant marker. Assert the presence, format, equality and per-fetch variation of the marks.
- **The fork-stop test stops the process itself.** `tests/claude_fork.rs:182–193` calls `shutdown_and_wait` before establishing that the watch actually killed the child. Removing `halt.notify_one()` would leave the test passing.
- **The Codex test misses the claim race.** `tests/codex_app_server.rs:2255–2290` drains the completed compact turn before submitting the next prompt. It also checks only that the send succeeded, without asserting that the peer received a new `turn/start`.
- **The ACP test covers withdrawal only.** `tests/acp_session.rs:974–985` never exercises successful compaction or checks the transmitted prompt.
- **Compaction deduplication loses distinct reports.** `codex/normalize.rs:436–442` suppresses every subsequent compaction in the same turn, even with a different item ID. The deduplication state is also absent from `Saved` at lines 109–139.
- **The network documentation overstates the bounds.** `SECURITY.md:213` says nothing is sent twice, but a redirect loop deliberately repeats requests. The 2 MiB limit bounds the retained final response body, not all transferred bytes.

I traced the page preview and attachment through to `Attachment::Text`. Both use the same packed string, and the quotation marker is generated after reading the page. The fetch checks each redirect and configures the client with the checked addresses.

This was a static, local review of `origin/batch-4...HEAD`. I made no changes, ran no tests or agents, and made no external requests. Live provider behavior remains unverified.

CHANGES REQUESTED
## What was done

| Finding | Action |
| --- | --- |
| 1 the watch detects and does not protect | Promise narrowed: the capability note, the question on the card and docs/AGENTS.md say that the prompt may be in the original by the time Tervin stops the copy. Claude Code makes the copy with its first prompt, so Tervin has nothing to check before it. Protection rests on Claude Code's documented `--fork-session`. |
| 2 no `init` skips the check | Fixed: the first result is checked by its own session id, and an id that is no UUID is none. `a_copy_that_is_the_original_is_stopped_and_says_where_the_prompt_may_be` (`mute`). |
| 3 the length is read before the digest | Fixed: what follows the old end is read after the digest. A write after the first turn is not looked for, and the note says "when that turn ended". |
| 4 the timeline hides the warning | Fixed: it is below the first line, which the timeline draws. Same test. |
| 5 the address in the label | Fixed: the label holds the site alone. `is_fetched_on_a_press_shown_and_attached_only_on_the_next`. |
| 6 Codex's claim ends before the turn begins | Fixed: a prompt, a steer and a second request are refused from the press to the end of that turn, or for 10 seconds if none begins. `no_prompt_starts_a_turn_between_codex_taking_a_shortening_and_beginning_it`. |
| 7 Claude Code takes a prompt while shortening | Fixed: both are decided under the lock a prompt goes on the timeline under. `no_prompt_goes_beside_a_shortening_and_none_is_asked_for_in_a_turn`. |
| 8 halt during the grace, and the reaper overtaking | First half fixed: the grace ends at a halt; no test drives that instant. Second half left: it takes a transcript that needs more than two seconds to hash and a process that exits at once, and what is lost is the row of a turn whose process is gone. |
| 9 a failed turn counts as a copy seen | Fixed: looked at again after the next turn. `a_copys_failed_turn_is_not_counted_as_a_copy_seen_and_the_next_one_is`. |
| 10 the 15 seconds | Fixed: reading the page has what is left of them. No test holds the blocking pool. |
| 11 the request in a composer that is not drawn | Fixed: `toAPromptBox`, shared with attaching. `leaves_a_thread_that_has_no_prompt_box_to_show_it_in`. |
| P3 | Changed: the message after a fork, the pinning, marker, process-end, Codex turn and ACP tests, two shortenings in one Codex turn, and SECURITY.md's two sentences. Left: `Saved` does not hold what was last reported, so a taken-back Codex Thread could draw one shortening twice; a failed fork's message is #915's. |
