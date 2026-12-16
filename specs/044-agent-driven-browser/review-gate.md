# Review gate: spec 044, step A of tasks.md (T001 to T009)

**Branch**: `feat-browser-a`, cut from `v3-p4-models` at `77c4f16c`. **Date**: 2026-12-16.

One independent read-only review of the built diff, on the owner's rule of 2026-12-10, with
`codex exec -m gpt-6.3-astra --sandbox read-only`. Its verdict is recorded below with what was done
about each finding.

## What this step changes on a protected surface

The IPC command surface of `tervin-app` gains four commands, and the agent boundary gains the
machinery a later step will let an agent act through. No rules-engine policy, no SQLite schema, no
ledger seal and no shell-integration hook changes; T010 onward (the action kind, `browser-act`) is
not in this step.

## The brief, by T002's letters

- **(a) The action kind.** Not in this step. `drive::Previews::act` exists and has no caller outside
  the tests: no command, verb or tool reaches it. `browser-act` (T013) is to call it only after
  `RulesEngine` and the audit pair.
- **(b) The control channel.** `drive.rs` makes `UnixStream::pair`, clears close-on-exec on the
  child's end in `pre_exec`, closes every other descriptor above 2 that is not close-on-exec, and
  passes the number as `--control-fd`. There is no path and no port. The preview accepts the number
  only if it is a socket whose peer was created by its parent process (`LOCAL_PEERPID ==
  getppid()`); a number typed at a prompt is refused before a window opens. Limit: a program that
  starts `tervin preview` itself with a socket pair of its own passes this check, as it is the
  parent; it then drives a preview the app does not list and never granted, which it could do with
  any browser it starts, and the bar it can set says whatever it writes.
- **(c) No route from the page.** `preview.rs` and `preview_window.rs` still register no
  `with_ipc_handler`, no custom protocol, no script message handler and no URL scheme handler,
  held by `the_preview_registers_no_ipc_handler_and_no_custom_protocol` over every preview file. The
  channel is read on a thread of the preview's and posted to its `tao` loop.
- **(d) The commands.** `preview_open` (034 FR-006's `browser_open`), `drive_grant`, `drive_stop`,
  `drive_list` in `commands.rs`; sessions in `drive.rs`, in memory. Only `drive_grant` calls
  `grant_session` (`no_ctl_verb_mcp_tool_or_ipc_command_other_than_drive_grant_creates_a_session`),
  and the agent-facing sources name none of it (`an_agent_cannot_start_a_drive_session_for_itself`).
  A grant needs a Thread this Tervin launched and is running (D8), names it in Tervin's words, and
  is recorded as an audit pair before it takes effect; if the row cannot be written it is refused
  (D10). Stop is recorded too, and is never held back for want of a row.
- **(e) `browser-act` under the access rule.** Not in this step.
- **(f) Approvals drawn in the main window.** Not in this step; the grant sheet is in the main
  window, never in the preview.
- **(g) The secret-field rule.** `preview_control::is_secret_field` and its test; enforced at
  delivery with T018.
- **(h) What a session sends to the agent's runtime.** Nothing yet: no read reaches an agent in this
  step. `SECURITY.md` and `nothing_leaves_this_machine.rs` change with T022.
- **(i) T003.** Answered in `plan.md` ("Where the spec is wrong or stale", item 8). All four are
  "yes": a click and a key reach the page through the view without page-visible script, and a reply
  may say only that it was dispatched; the socket pair survives the spawn; WebKit's private resource
  load delegate sees loads outside the page; a native bar sits above the view.

Bounds (D9): four previews (`drive::MOST_PREVIEWS`), one session a preview, one preview a Thread, 30
minutes idle and 500 actions, each a constant with its reason. A session ends at Stop in either
place, at the preview closing, at the app exiting (the preview says so), when its Thread is found
ended, and at those bounds. Project switch does not end one yet (with T013, when one can act).

## Verdict and what was done

One read-only Codex review (gpt-6.3-astra, reasoning high) of the diff at `5f19b51a`: **NO-GO**, six
P2s introduced by this change, all fixed in `96a9eced` with a test each.

| Finding | What was done | Test |
| --- | --- | --- |
| P2: a Thread that ends leaves its session standing; only the window cleaned up | `drive::Previews::sweep`, run every 5 s from `lib.rs`, ends a session whose Thread is not running | `every_way_a_session_ends_is_recorded` |
| P2: the idle and action bounds held only when the next action came | the sweep ends a session idle 30 minutes; the 500th action ends it | `every_way_a_session_ends_is_recorded` |
| P2: a refused grant was recorded as allowed | the record is written inside `grant_on`, after the checks; one that cannot be written refuses the grant | `a_refused_grant_is_not_recorded_as_granted`, `a_grant_that_cannot_be_recorded_does_not_take_effect` |
| P2: not every end was recorded | every end path calls the recorder; Stop is sent even if the record fails, and the failure is logged | `every_way_a_session_ends_is_recorded`, `stop_in_the_preview_ends_the_session_and_is_recorded` |
| P2: two previews on one host drew the same sheet | a row carries the page it opened; the address keeps its scheme; a grant opens a new window on that page (D4) | `a_grant_opens_a_new_window_and_names_the_whole_address`, `agents.drive.dom.test.tsx` |
| P2: the palette said a preview was open before it was | the preview says `ready` or why it failed; `preview_open` waits up to 30 s | `a_preview_that_cannot_open_says_why_to_whoever_opened_it`, `a_preview_that_cannot_put_its_walls_up_tells_the_window_why` |
| P3: `act` held the registry while waiting; replies were not matched; a closed channel read as a timeout; ended sessions grew without bound | per-preview lock taken first; replies carry `seq`; disconnection is an error; 64 ends kept | `an_answer_is_taken_only_by_the_message_it_answers` |
| P3: a list error was hidden when no preview was shown | the error is shown alone | `a_list_that_cannot_be_read_says_so_even_with_no_preview_shown` |

Not changed: a project switch does not end a session (with T013, when one can act); `LOCAL_PEERPID`
proves the parent, not which of its windows asked, which is all this step needs.
