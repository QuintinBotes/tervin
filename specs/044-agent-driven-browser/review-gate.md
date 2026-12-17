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

# Step B: an agent acts in a granted preview (T010 to T019, T022, T023)

One read-only Codex review (gpt-6.3-astra, reasoning high) of `89bda035..dc1a5cfc`, the brief a
design and correctness review: **NO-GO**, nine P1s and twelve P2s. The verdict is
`reviews/step-b-round1.md`. What was done, each with a test seen failing first (a mutation of the
fix fails it again):

| Finding | What was done | Test |
| --- | --- | --- |
| P1.1 approved text and full addresses kept in the audit through `risk` | the sentence shown while it waits starts `SHOWN_NOT_KEPT`; `resolve_request` drops it from the risk it records | `typing_and_an_address_the_agent_gives_are_put_to_the_person_even_where_a_rule_allows_them` (every kept column) |
| P1.2 the person was shown 80 cleaned characters | text and target shown whole, escaped | same test (96 bytes, two spaces, a newline) |
| P1.3 refused addresses and selectors kept | the action string keeps no target; a refused address names no part of it; a preview's refusal is kept without its reason | `a_refused_address_or_field_is_not_kept_in_full` |
| P1.5 shadow-root focus; check before first key | the field read is the innermost focused element's, and focus must be on or inside the target | `an_agents_type_into_a_password_field_is_refused_and_nothing_is_typed` (`#shadow`) |
| P1.7 a token outlived its Thread's launch; no liveness at delivery | each launch issues a new token; `browser-act` and approved delivery ask whether the Thread runs | `a_relaunch_hands_a_fresh_token_and_the_old_one_names_nothing`, `a_thread_that_is_not_running_reaches_nothing_with_its_token` |
| P1.8 judged without the Thread's terms | the context is made in `state.rs` by `AppState::drive_context`, beside every other agent's, with the Thread's level and token limit | `a_thread_at_its_token_limit_is_asked_about_even_a_click` |
| P1.9 a grant still opening survived a project switch | `stop_all` bumps a project count; a grant begun before it is not taken | `a_grant_still_opening_when_the_project_switches_is_not_taken` |
| P2 held actions could not be followed under the default access mode | `request-status` with a token Tervin handed is admitted; the CLI sends it | `a_held_action_is_followed_by_its_token_under_the_default_access_mode` |
| P2 document numbers reused across windows | a window numbers from a random start | `two_previews_do_not_number_their_documents_alike` |
| P2 clicks bound to coordinates | the centre must hit the target or inside it | `a_click_on_a_covered_element_is_refused_and_nothing_is_pressed` |
| P2 reads attributed to the wrong document | every action carries the document it began on; a new document answers every action in flight as stale, once | `a_read_that_outlives_its_document_is_refused_as_stale` |
| P2 page text past its bound | `control::rows` keeps at most `MOST_PAGE_TEXT` bytes | `page_rows_stop_at_the_page_text_bound_and_say_how_many_were_left_out` |
| P2 a denied action left the last outcome standing | `Previews::noted` | `a_denied_click_does_not_reach_the_page_and_the_agent_is_told_why` |
| P3 space runs in the help sentences; FR-014 prose | fixed | `the_tables_sentences_fit_the_quoting_the_scripts_carry_them_in` |

Standing, not fixed here (posted on #145):

- P1.4 (introduced route, pre-existing recording): an agent calling `browser-act` through its shell
  tool has the whole command line recorded by the hook as that tool call. Needs an owner decision
  (a structured MCP tool, or recording a Bash line that names `browser-act` as its length).
- P1.6 D4, pause on the person's input: needs spike S3 in a real window. Step D's shipping row
  already requires S3.
- P1.5's remainder: the page runs in another process, so it can move focus or retype a field
  between the check and the keys.
- P2 network rows carry no method or status; a redirect refused after a click is not in the reply.
- Pre-existing: the 500-action bound races; app exit does not record each session's end.
- Fixed in the second round below: a timed-out action could still run; a held question outlived
  its session; an unrecorded approval of a held action was delivered; flags read anywhere.
- Deviation from D11: built as two `ControlEffect`s under `Subject::Control` rather than a new
  `ActionKind::Browser`; "always ask" is `Answering::HumanOnce`.

## Step B, second round (`48650626..8e5f7ae7`, then the fixes after it)

The coordinator's four fixes went into `8e5f7ae7`, each with a test seen failing first:

| Fix | What was done | Test |
| --- | --- | --- |
| P2 a timed-out action could still run | every message carries the app's deadline (`Told::deadline_ms`); the preview does nothing past it; an answer the app no longer waits for that says it was done is recorded as `late` | `an_action_the_app_gave_up_on_carries_its_deadline_and_a_late_answer_is_recorded`, `a_click_past_its_deadline_is_not_pressed` |
| P2 a held question outlived its session | the control socket watches every session end and ends the questions asked in it, shown as `ended`; a relaunch with a new token ends the Thread's session | `an_approval_after_the_session_ended_sends_nothing`, `a_held_action_ends_with_its_session_and_says_so` |
| Pre-existing: an unrecorded approval was delivered | for a held `browser-act`, an approval row that cannot be written denies it; other approvals stand unrecorded (#587) | `an_approval_whose_row_cannot_be_written_is_not_done` |
| P3 flags read anywhere | the act's words are taken by count | `browser_act_reads_its_flags_only_after_the_acts_own_words` |

One read-only Codex review (gpt-6.3-astra, reasoning high) of that diff: **NO-GO**, two P1s and eight
P2s, mostly races in the same paths. The verdict is `reviews/step-b-round2.md`. Fixed after it,
each with a test that a mutation of the fix fails:

| Finding | What was done | Test |
| --- | --- | --- |
| P1.1 a grant opening survived a relaunch | `end_thread` bumps the same count a project switch does | `a_grant_still_opening_when_its_thread_is_launched_again_is_not_taken` |
| P1.2 a queued page reply escaped after Stop | `act_in` checks the session again on every answer it takes; only a `dispatched`, which did happen, is still said | none: the window between the reader and the taker cannot be held open from a test; reviewed |
| P2 a held question missed a Stop before it was registered | after the question is put, the session is checked again and the question ended | `a_question_held_as_its_session_ends_is_ended_too` |
| P2 the window kept an ended question | the watcher tells the window (`News::Ended`) | `a_held_action_ends_with_its_session_and_says_so` |
| P2 the resolver said `approved` for an unrecorded browse approval | it answers `denied` | `an_approval_whose_row_cannot_be_written_is_not_done` |
| P2 a shell line `browser-act --help` was held to its row | only a tool call is | `only_a_browser_act_request_is_held_to_its_approval_row` |
| P2 typing ran past the deadline; capture, network and navigation ignored it; equality accepted | every action is refused past its deadline, typing is checked per key, `>=` | `a_capture_past_its_deadline_writes_no_picture`, `a_click_past_its_deadline_is_not_pressed` |
| P2 Stop could drop a dispatched answer | each sent action is kept until answered; an answer nobody takes that says done (or a picture) is recorded `late` | `a_dispatch_answered_after_the_app_gave_up_and_after_stop_is_recorded` |
| P2 a late record named no action; a timeout had no row | `late` names the act's word; a write failure is logged; an unanswered act other than a wait is refused to the agent and recorded as not answered in time | same, and `an_action_the_preview_never_answers_is_recorded_as_not_done` |
| P3 help put flags first; duplicates; `--seconds` on any act | flags go before the act or after its words, once each; `--seconds` only with `wait-for-text` | `browser_act_reads_its_flags_only_after_the_acts_own_words` |
| P3 watchers accumulated; wrong withdrawal text; deadline test bound; weak negative tests | a watcher that has gone is let go; its own text; the bound is two-sided; the tests assert the reply and the resolver result | the tests above |

Standing after this round (posted on #145): the deadline is wall-clock time, so a clock moved back
during an action can let the preview act after the app gave up (the late record still says so);
typing stopped at the deadline part-way is recorded `late` as dispatched, not as partial.
