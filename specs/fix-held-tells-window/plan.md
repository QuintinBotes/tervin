# A held request is told to the window (#175)

**Seen** on 2026-12-22 in the real window, with a stand-in for Claude Code: a `can_use_tool` request was held by the
host for 15 seconds while the window said "Nothing is waiting on you". The next unrelated event made it appear.

**Cause.** The window reads the pending set when an adapter's `permission.requested` event arrives. ACP, Codex and
Muse send one; Claude Code's control request and its hooks send none while the request is held. The macOS banner and Slack
were not affected, because they are posted from `TervinArbiter::decide_with`, where every adapter's request is held.

**Change.** `Holds` is given one closure at startup, and the arbiter calls it where it posts the banner: after the engine
has listed the request and before it waits. The closure emits `ctl://requests` with no notice, which the window
already answers by reading the pending set, and which the menu bar now follows too.

**Not changed.** What is asked, held, allowed, refused, recorded or timed. The closure is given nothing about the
request, returns nothing, and is called with no lock held. It hands the event to another thread, so no hold waits for it. A state built without a window has none, and holds as before.

**Why not an event from the Claude adapter.** Each new adapter could leave it out again, and an adapter's event is sent
before the request is listed, so a window that reads at once can find nothing.

## Review

One Codex round (`gpt-6.3-astra`, read-only, on 3b763989): NO-GO, 2 P1 and 1 P3.

| Finding | What was done |
| --- | --- |
| P1: the event is sent inside the decision, and can use up a hook's hold | Fixed: sent from another thread. No test: a slow window is not something the tests here can make |
| P1: a window opened or reloaded after the hold never reads what waits | Fixed: read once when it starts to listen. `a_request_held_before_the_window_listened_is_read_when_it_starts` |
| P3: no test of the registration itself, nor of a Claude control request in a window | Half: `a_request_the_host_says_it_holds_is_read_with_no_event_from_the_agent` holds the event's name to its effect in the window. The registration in `lib.rs` has no test |
