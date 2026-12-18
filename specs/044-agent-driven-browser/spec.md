# Feature Specification: A preview an agent can act on, one gated action at a time, on this machine only

**Feature Branch**: `044-agent-driven-browser`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Draft, written 2026-11-14 against `c1a352a`; no plan or tasks yet
**Input**: Owner, 2026-11-14, `docs/superpowers/plans/2026-11-14-road-to-standard.md` gap 1 and wave 7: "A browser an agent can drive to check its own work, each action gated." This is the step spec 034 lists under "Out of scope": click, type and navigate by an agent.

## Context

**Depends on two things that are not built.** Spec 034 US3 (an agent reads the page only when the person attaches it; its attach request, its capture and its audit rows, FR-007 and FR-008) and spec 040 (a control surface that can act, every verb through Rules). `specs/040-gated-control-surface/` appeared on disk while this was being written and was not read; this spec relies only on what the plan's gap table, row 11, says of it. Nothing here is buildable before both.

**What the tree has.** The preview is a second process: `tervin preview open <address>` is answered by `crates/tervin-app/src/preview.rs` (`run_subcommand`, `:94`) before the app starts, with a `tao` window, a `wry` web view and no Tauri. The page has no route to the host by construction: "No `with_ipc_handler` and no custom protocol, on purpose" (`:150`). The store is non-persistent (`with_incognito(true)`, `:153`). Navigation is refused in every frame unless `may_navigate` (`:58`) says the address is on this machine (`on_this_machine`, `:48`: `localhost`, `127.0.0.1`, `[::1]`). The window's title is Tervin's words and the address, never the page's title (`title`, `:66`), and it says "this page may load from the internet" because subresource blocking (034 FR-005) is not built. `docs/ARCHITECTURE.md:2001-2017` records why it is a second process and that no command of the main window opens a preview yet.

**What that means for driving.** The main app did not start today's preview and holds nothing connected to it. The person typed a command; the two processes share no channel. An agent cannot act on a page until the main app is the preview's parent.

**The gate and the ledger this reuses.** `RulesEngine::evaluate(action, kind, ctx)` (`crates/rules-engine/src/policy.rs:503`). `ctl`'s `send_text` (`crates/tervin-app/src/ctl.rs:845`) is the precedent for one external action, one evaluation, one audit pair: `audit` (`:798`) writes through `Store::append_audit` (`crates/block-engine/src/store.rs:1853`) naming the actor. `ctl` reads are ungated and write no audit row (`:636-637`), which is the asymmetry this spec does not copy: a page read is content, not a list of ids.

**Sources.** cmux's PR #33066 rates as high risk an agent requesting a cookie import and clicking its own consent panel (cited in spec 034; not re-read today). Which engine or automation protocol Cursor, Antigravity and Codex use for their browsers is unverified.

## User Scenarios & Testing

### User Story 1 - The person hands one preview to one agent, and can take it back (Priority: P1)

Nothing in this spec lets an agent open a preview or begin driving one. The person opens it from the main app, and grants a drive session to a named agent for that preview. Tervin's bar on the preview and a row in the main window both say who is driving, and both carry Stop.

**Independent Test**: `crates/tervin-app/tests/external_control.rs`: `an_agent_cannot_start_a_drive_session_for_itself`, `a_stopped_session_refuses_the_next_action_and_says_who_stopped_it`, `closing_the_preview_ends_the_session_and_no_action_is_queued_for_the_next_one`. DOM: `the_main_window_names_the_agent_driving_and_draws_stop`.

**Acceptance Scenarios**:

1. **Given** no session, **When** an agent sends any `browser-act` verb, **Then** it is refused with "no drive session; the person starts one in Tervin", and the refusal is an audit row.
2. **Given** the person grants a session to `<agent>` on `localhost:3000`, **Then** the preview's bar reads "`<agent>` is driving this page" and the main window lists the session with its last action.
3. **Given** Stop is pressed in either place, **Then** the action in flight is abandoned, the next is refused, and the bar returns to its ordinary sentence.
4. **Given** any `ctl` verb, MCP tool or IPC command, **Then** none can grant a session or answer for the person (034 US3 AS7 holds here too).
5. **Given** a preview opened by typing `tervin preview open` at a prompt, **Then** it has no control channel and cannot be driven; the main window does not list it as drivable.

### User Story 2 - Each action is one Rules evaluation and one audit row (Priority: P1)

**Independent Test**: `external_control.rs`, against a hand-written HTTP server on a loopback port and the real preview process: `a_denied_click_does_not_reach_the_page_and_the_agent_is_told_why`, `every_action_leaves_one_audit_pair_naming_the_agent_the_address_and_the_action`, `an_action_on_a_document_that_changed_since_it_was_addressed_is_refused_as_stale`.

**Acceptance Scenarios**:

1. **Given** a session and `browser-act click` on a target, **Then** Rules evaluates it as the requesting agent before anything is sent to the preview, and the audit row names the agent, the address shown and "click `<target>`".
2. **Given** Rules denies, **Then** the page's click handler does not run (asserted by the test server receiving no request and a page-side counter the test reads staying at zero) and the agent receives the reason.
3. **Given** Rules holds the action for approval, **Then** the approval is drawn in the main window, never in the preview, and the verb blocks until it is answered or the hold ends.
4. **Given** `navigate` to an address on this machine, **Then** it goes through `preview::address` and the navigation handler; **Given** an address off this machine, **Then** it is refused before the preview is told, with the sentence `address` already returns.
5. **Given** `wait-for-text "Saved"`, **Then** it returns found or not found within the ceiling and never the page's text.

### User Story 3 - What comes back is the page's word, and is labelled so (Priority: P1)

**Independent Test**: `external_control.rs`: `console_and_network_summaries_are_labelled_as_the_pages_and_carry_no_body_and_no_header`, `a_page_that_forges_an_approval_sheet_changes_nothing_tervin_reports_as_its_own_state`, `a_summary_longer_than_the_row_bound_says_how_many_rows_were_left_out`.

**Acceptance Scenarios**:

1. **Given** `console` in a session, **Then** the reply is `observer: "page"` with the text in `untrusted_page_text`, as 034 US3 AS4 defines it.
2. **Given** `network` in a session, **Then** each row is method, address on this machine or the host name of one that is not, and status; no request body, response body, header or cookie.
3. **Given** a screenshot or snapshot in a session, **Then** it is labelled a picture of the page, captured by the preview process, and is never described as Tervin's state.
4. **Given** an action's result, **Then** "the click was dispatched" is Tervin's claim and "the page changed" is not made by Tervin at all.

### User Story 4 - Secrets are the person's to type, and nothing is brought in (Priority: P1)

**Independent Test**: `external_control.rs`: `an_agents_type_into_a_password_field_is_refused_and_nothing_is_typed`, `a_field_that_becomes_a_password_field_between_addressing_and_typing_is_refused`; a unit test over `preview.rs` and the control protocol that no message kind carries a cookie, a storage value or a profile path.

**Acceptance Scenarios**:

1. **Given** `type` targets an input whose `type` is `password`, or whose `autocomplete` is `current-password`, `new-password` or `one-time-code`, **Then** it is refused with "that field is yours to type in", an audit row is written, and no keystroke is delivered.
2. **Given** the person types into that field themselves, **Then** the session continues and no reply to the agent contains the field's value.
3. **Given** any session, **Then** there is no verb, setting or message that imports, exports or sets a cookie, a session, storage or a browser profile.

### Edge Cases

- A page moves a button under the pointer between Rules allowing a click and the click landing: the action is bound to the document generation and the target's identity when addressed; a mismatch is refused as stale.
- A page declares a secret field as `type="text"`. The refusal reads what the element declares, so it does not catch this; the capability note says so, and typed text is capped and audited in full.
- 034 FR-005 is unbuilt, so page script may send what an agent typed to the internet. Until a remote subresource has been observed refused, driving is `Partial` and the grant sheet says "this page may load from, and send to, the internet".
- A redirect off this machine after a click: the navigation handler refuses it as today; the action's reply says the navigation was refused.
- The main app exits while a session is open: the preview loses its channel, ends the session, and says so in its bar. It does not keep acting on queued messages.
- Two agents ask for one preview: one session per preview; the second is refused and named.

## Requirements

### Functional Requirements

- **FR-001**: A drivable preview is started by the main app as its child, with a control channel created before the spawn and inherited by the child: a connected, unnamed socket pair or pipe pair. It has no filesystem path and no port, so no other process can connect, and it is never exposed to page script: the preview still registers no `with_ipc_handler` and no custom protocol, and a test reads `preview.rs` and fails if either appears.
- **FR-002**: The control protocol is a closed list of message kinds (navigate, click, type, wait-for-text, console, network, capture, stop). An unknown kind is refused and logged by the preview, not ignored.
- **FR-003**: A drive session is granted by the person in the main window, for one preview and one agent, and ends at Stop, at the preview closing, or at the main app exiting. No verb grants or extends one.
- **FR-004**: Every action is one `RulesEngine` evaluation as the requesting agent, made in the main app before the message is written to the channel, and one audit pair naming the agent, the address shown and the action with its target. Refusals are rows too.
- **FR-005**: Actions are refused when the document shown is not on this machine by `preview::on_this_machine`, checked in the main app from the preview's last reported address and again in the preview before it acts.
- **FR-006**: No cookie, session, storage or profile import or export, ever, and no setting that adds one. This is permanent, as in spec 034.
- **FR-007**: `type` is refused into fields that declare themselves secret (US4 AS1). Typed text is at most 4096 bytes per action, the bound being a form field's worth of text and far below a pasted file.
- **FR-008**: `wait-for-text` holds at most 30 s, the reason being that it must outlast a dev server's rebuild after a save and must not hold an agent's turn open indefinitely on a page that will never say it.
- **FR-009**: Console and network summaries return at most 100 rows and name how many were left out, the same bound and reason as `mcp_server::MOST_ROWS` (`ctl.rs:649`): the answer goes into a model's context.
- **FR-010**: Everything read from the page is labelled `observer: "page"` with text in `untrusted_page_text`. A capture is labelled a picture of the page. Tervin reports only what it did (dispatched, refused, timed out).
- **FR-011**: The preview draws a bar of Tervin's own, outside the page, naming the driving agent and carrying Stop. Today the bar is the window title; a title cannot carry a control.
- **FR-012**: The verbs are exposed to agents only through spec 040's gated control surface. This spec adds no second socket, no MCP tool and no `ctl` verb of its own outside it.
- **FR-013**: The capability row for driving is `Partial` with a note until a real agent has been observed completing an action in the real binary, and stays `Partial` while 034 FR-005 is unobserved.
- **FR-014**: `SECURITY.md` and `nothing_leaves_this_machine.rs` name what a session sends to the agent's runtime (page text, summaries, captures) as attached by the person's grant.
- **FR-015**: Principle IV: this changes the rules engine's policy (a new kind of action to classify), the audit rows, and the IPC command surface (opening a drivable preview, granting and stopping a session). A plan and an adversarial review are required before any code.

### Key Entities

- **Drive session**: preview id, agent, when granted, document generation, last action; ended once.
- **Action**: session, kind, target, the Rules decision, what Tervin did.
- **Control channel**: the inherited descriptor pair between the main app and one preview.

## Success Criteria

- **SC-001**: With Rules denying, no action in the test suite reaches the page: the test server sees no request caused by it.
- **SC-002**: Every action and refusal in a session has an audit pair; the count of rows equals the count of verbs sent.
- **SC-003**: A hostile test page that enumerates `window`, posts to every scheme and opens every local socket path it can name receives nothing from the control channel.
- **SC-004**: No test input gets a keystroke into a declared password field.
- **SC-005**: After Stop, zero further actions are delivered, measured at the test server.

## Assumptions

- A descriptor can be inherited by the preview child and read on a thread that posts to the `tao` event loop through `EventLoopProxy`, as `Told` already does (`preview.rs:123`, `:148`). Unverified for a socket pair.
- Click and type are deliverable without page-visible script. If the only route wry 0.55.1 offers is `evaluate_script`, the page can observe and intercept the action, and "dispatched" is all Tervin may claim. Whether native input events can be synthesised into a `WKWebView` from the preview process is unverified.
- A network summary is observable outside the page. If it can only be built by script wrapping `fetch` and `XMLHttpRequest`, it misses subresources and is the page's word; unverified which.
- Spec 040 gives each agent an identity the audit row can name. Unverified, since 040 was not read.

## Decisions for the owner

- **Whether an agent may drive the browser at all.** The plan's decision 3 says yes for pages on this machine, each action through Rules, no import ever. Say no and this spec is dropped; 034 US3 stands alone.
- **Reads inside a session.** 034 FR-007 has the person attach every read. A session that needs an attach per console read is not a loop an agent can run. This spec proposes that the grant covers reads for that preview until Stop; the alternative keeps per-read attach and makes the feature a supervised one.
- **Whether a session may outlive a navigation** to another port on this machine, or is bound to the origin it was granted on. Proposed: bound to the origin.
- **Default policy for the new action kind**: ask on every `type` and `navigate`, or allow within a granted session. Proposed: allow click and wait, ask on the first `type` per session.
