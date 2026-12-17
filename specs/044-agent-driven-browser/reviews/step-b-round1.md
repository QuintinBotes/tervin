Reviewed `git diff 89bda035..HEAD` through `dc1a5cfc`, the changed files, the security design, and the supporting Rules, approval, and audit paths. This was a static review only. I made no edits, ran no builds or tests, and opened no windows.

## P1 — Merge blockers

### 1. Approved text and full addresses are persisted in the audit

**Introduced by this diff. D10.**

`ctl/browse.rs:109–128`, `ctl/ask.rs:323`, `commands.rs:4533–4544`

Consider an approved `type #name secret` or a navigation to `http://localhost:5173/next?q=secret`.

The first mistake is putting the approval-only material into `request.risk.reasons`. The existing approval resolver serializes the entire `request.risk` into the approved audit row. `recorder.rs:52–65` passes that JSON straight to SQLite.

Consequently, the audit retains both typed text and navigation paths and queries. The length-only rendering of `request.action` does not prevent this.

The new test at `external_control.rs:5034–5101` misses the disclosure because it checks `action` and `detail`, omitting `risk`.

**Required fix:** Separate ephemeral approval content from the persisted risk assessment. Check every persisted column after approving both actions.

### 2. The person can approve less text than the preview actually receives

**Introduced by this diff. D3, D11.**

`ctl/browse.rs:96–128`, `ctl.rs:1742–1743`, `macos.rs:2259,2299–2331`

Submit 100 ordinary characters to a text field. The first 80 appear in the approval reason, followed by an ellipsis. All 100 are delivered.

`clean(text)` is a notification formatter with an 80-character ceiling. It also collapses whitespace and removes control characters. The original, unchanged text remains in `Message::Type`.

This contradicts the new `SECURITY.md` promise that the person sees everything the agent types. The selector is shortened too, which can hide the actual destination of the approved text.

**Required fix:** Render the complete, exact input and target in an ephemeral literal display, with whitespace and nonprinting characters represented unambiguously.

### 3. Refused addresses and field selectors disclose sensitive content

**Introduced by this diff through existing helpers. D10.**

`ctl/browse.rs:94–129,222–230,314–323`, `preview.rs:33–41`, `preview_window.rs:1113–1124`, `disclosure.rs:353–368`

There are three independent paths.

- A navigation to `https://example.com/private?q=secret` fails in `preview::address`, whose error includes the original address. `refused_unread` records that error and the CLI prints it to stderr.
- A selector containing a sensitive field name or attribute value is copied into the action string. That string reaches the audit and `list-approvals`.
- A missing or unfocusable element produces a refusal containing the **uncut** selector. The refusal is subsequently recorded and can appear in the last-action display or request status.

The first mistake is using display-oriented strings as durable audit material. D10 explicitly identifies field names as potentially secret.

**Required fix:** Give browser actions and refusals a separate redacted representation. Keep selector contents and full addresses out of audit records and externally listed approvals.

### 4. The documented CLI route exposes browser operands to the existing shell audit

**Introduced by this diff through a pre-existing recording path. D10.**

`ctl.rs:3067–3112`, `state.rs:4222–4229,4377–4382`, `rules-engine/src/classify.rs:8980–8983`

When a gated agent invokes `tervin ctl browser-act type …` through its Bash tool, the agent arbiter receives the entire shell command and records it as the requested action before the browser handler runs.

That command contains the typed text. The same applies to a navigation address. The browser handler's redaction cannot repair an earlier audit entry.

This matters even if finding 1 is fixed.

**Required fix:** Provide a supported input route that keeps sensitive browser operands out of the recorded shell command, and verify it through an actual agent arbitration path.

### 5. The secret-field check does not establish which element receives the keys

**Introduced by this diff. FR-007, SC-004.**

`preview_window.rs:732–740,985–990,1092–1117,1287–1299`

Consider a focusable custom element which delegates focus to a password input in its shadow tree.

`FOCUS` reads the selected outer element's attributes and checks `document.activeElement === e`. The outer element can be the document's active element while its internal password input receives keyboard events.

There is also a separate timing gap. The field information is captured in JavaScript, returned through WebKit, posted to the event loop, and only then examined before native keys are sent. Focus or the declaration can change before the **first** key. That is broader than the documented limitation concerning changes while keys are arriving.

**Required fix:** Establish the actual editable recipient, refuse ambiguous focus, and address the gap between validation and delivery. A synchronous `onfocus` fixture alone does not establish this guarantee.

### 6. Human interaction never pauses the agent

**Introduced as an actionable defect by this diff. D4, D11.**

`preview_window.rs:1225–1318`, `drive.rs:219–223`, `ctl/browse.rs:264–301`

Grant a preview, sign in manually in that window, and then have the agent request a click, console read, or capture.

There is no native-input pause transition, no Carry on state, and no subsequent requirement for a human decision on reads and clicks. The existing session remains eligible for the default Low-risk allowance.

The security design explicitly applies this requirement to local windows. The fresh window at grant time covers only the beginning of the session.

This is a missing prerequisite for enabling agent actions, even if the remaining signed-in-session work was intended for a later implementation step.

### 7. A Thread's token survives its lifetime, and delivery does not check Thread liveness

**Introduced token lifetime defect, compounded by a pre-existing sweep interval. D8, D9.**

`drive.rs:61–105,612–623,681–703`, `commands.rs:7792,8106–8122`, `lib.rs:1061–1069`

A Thread ends while a process it started still holds the environment token. Before the next five-second sweep, that process can still ask for an action because neither `driven_by` nor `act_in` checks whether the Thread remains running.

In addition, `TOKENS` has no retirement path. `token_for` returns the previous token for the same Thread ID, including on an in-process resume. A surviving holder can therefore acquire access to a later grant for that ID.

The first error is treating the permanent token map and the periodically swept session as proof of current authorization.

**Required fix:** Retire credentials with the live launch, issue fresh credentials on resume, and revalidate the launch at delivery, including approved actions.

### 8. Browser actions are evaluated without the requesting Thread's policy context

**Introduced by this diff. FR-004, T010.**

`ctl/browse.rs:258–259`, `ctl.rs:597–603`, `rules-engine/src/policy.rs:626–641`, `state.rs:4318–4370`

A Task Thread with a restrictive permission level or an active token-limit hold requests a browser click.

`browse::act` constructs `ActionContext::external` and replaces only its actor string. The resulting context has no Thread ID, default terms, and the currently open project's directory. It does not carry the Thread's permission level, limit, or worktree mapping.

The Rules engine is called, but its Thread-specific restrictions have not been supplied. A click can therefore receive Low-risk allowance where the Thread's actual context would require a decision or deny it.

**Required fix:** Construct the browser context from the live Thread's enforcement state while retaining the truthful token-holder attribution.

### 9. A project switch can miss a grant already being created

**Introduced by this diff's project-switch implementation. D9.**

`commands.rs:8135–8151,11578–11586`, `drive.rs:478–495,504–527,627–636`

Start granting a preview in project A. While its fresh window is starting, switch to project B.

`stop_all` snapshots only sessions that already exist. The new window has not reached `grant_on`, so it is absent from that snapshot. Once startup finishes, `grant_on` creates the session without checking the originating project.

The resulting session survives the switch and subsequent actions are evaluated using project B's root.

**Required fix:** Bind grant creation to a project generation and validate it atomically when installing the session. Invalidate pending grants when switching projects.

## P2 — Correctness and guarantee failures

| Finding | Origin | Concrete input and first failure |
|---|---|---|
| **Held actions cannot be followed under default access** | Introduced | A Thread outside every pane submits a `type` and receives a request ID. Its subsequent `request-status` goes through ordinary peer admission and is refused. `ctl.rs:1458–1488,2802–2805`. The documented agent workflow therefore fails in the mode that motivated token admission. |
| **Document numbers can be reused across sessions** | Introduced | Read document 1, Stop, grant the same Thread a different preview, then submit an action addressed using the old document 1. The client supplies no session identity, `driven_by` selects the new session, and each preview starts its generation at zero. `ctl/browse.rs:210,311`, `preview_window.rs:1224–1244`. The internal session check protects an already-decided action, but cannot distinguish these two client observations. |
| **Clicks are bound to coordinates, not target identity** | Introduced | A button becomes obscured or is replaced after lookup without a navigation. `CENTRE` returns the box, and `Finish::Click` sends a native event to its centre without confirming what occupies that point. `preview_window.rs:722–729,1044–1068,1105`. The spec's stale-target edge case is unimplemented. |
| **Reads can be attributed to the wrong document** | Introduced | A capture or console read starts on document 1 and completes after document 2 commits. Only click and type retain their starting generation. The reply is stamped with the current generation. `preview_window.rs:1176–1178,1227–1235,1293–1299`. An agent can receive old content labelled as the new document. |
| **A timed-out action can still execute** | Introduced for asynchronous browser actions | A slow WebKit callback outlasts `ANSWER_WAIT`. `drive.rs:715–734` returns `TimedOut` and releases serialization. The eventual callback still passes the session and document checks and executes in `preview_window.rs:1287–1299`. Sequence matching discards its late reply but does not cancel its effect. |
| **Page text exceeds the stated bound and uses the wrong envelope** | Introduced delivery path, pre-existing protocol gap | One hundred console rows containing 500 multibyte characters each exceed 64 KiB. `page_rows` collects the rows before `control::rows` truncates their count. Neither enforces `MOST_PAGE_TEXT`, and `PageRows` exposes `rows` rather than `untrusted_page_text`. `preview_window.rs:701–718,843–849`, `preview_control.rs:26–27,103–108,231–239`. |
| **The approval record can fail without preventing delivery** | Pre-existing resolver semantics applied to this new verb | If SQLite rejects the person's `approved` row but accepts the subsequent `allowed` row, `commands.rs:4590–4608` still releases the approved answer. `ctl/ask.rs:537–541` checks only its separate delivery record. The browser action can proceed despite the missing human-decision record. |
| **Stopped sessions leave pending questions and can return queued replies** | Introduced approval integration, pre-existing reply race | Stop a session with a held type. Its sheet remains actionable until answered or expired. Separately, a reply already placed into the receiver before Stop can be returned afterward because the final session check only controls `open.last`. `drive.rs:369–383,734–746`, `ctl/ask.rs:410–454`. D9 requires outstanding questions and replies to be dropped. |
| **The 500-action limit has a serialization race** | Pre-existing, newly agent-reachable | Queue another action behind action 500. `drive.rs:698–700,734–745` releases the per-preview lock before calling `stop`, and there is no maximum-count check before the next send. The next caller can acquire the lock and dispatch action 501. |
| **Audit cardinality and last-action reporting disagree with the actual outcome** | Introduced | A stale click first writes an allowed pair and then a second denied pair. A Rules-denied click never updates `open.last`, leaving the previous successful outcome visible. `ctl/browse.rs:305–330`, `drive.rs:735–742`. This fails SC-002 and makes the window misleading. |
| **Network and redirect results omit promised information** | Introduced | A page performs a POST or a click causes a refused redirect. `NETWORK` returns initiator type and address, without HTTP method or status. A refused navigation changes the title and stderr after the click has already returned `Dispatched`. `preview_window.rs:753–756,822–840,1252–1261`. US2 and US3 promise more. |
| **Normal app exit does not record every session end** | Pre-existing | Quit while a session stands. The exit handler stops several services but never ends the previews through the recorder. `Previews::drop` only shuts down channels. `lib.rs:1608–1630`, `drive.rs:768–774`. The child hearing EOF cannot write the missing main-app audit pair. |

## P3 — Smaller defects

- **Introduced.** `ctl.rs:3072–3094` interprets `--document` and `--seconds` anywhere among operands. A person cannot ask the agent to type either literal string using the documented CLI syntax. There is no end-of-options marker.
- **Introduced.** The new help strings contain long runs of literal spaces in `cli.rs:674,695` and `ctl.rs:3097`.
- **Introduced omission.** `SECURITY.md` was updated, but the corresponding prose in `nothing_leaves_this_machine.rs` required by FR-014 and T022 was not.

## Tests that overstate their evidence

| Test | What it actually establishes |
|---|---|
| `typing_and_an_address_the_agent_gives_are_put_to_the_person_even_where_a_rule_allows_them` | **Introduced.** Exercises a short type against an allow rule. The navigation has no matching allow rule, and the audit assertion ignores `risk`. It passes despite finding 1. |
| `every_action_leaves_one_audit_pair_naming_the_thread_the_address_and_the_action` | **Introduced.** Counts two successful actions against a stand-in. It never counts a preview refusal, held action, or delivery failure. |
| `an_agents_type_into_a_password_field_is_refused_and_recorded` | **Introduced.** The stand-in hardcodes the password refusal. The test checks request status but never reads the audit. The separate real-preview test provides useful field coverage. |
| `an_allowed_click_reaches_the_page_as_a_press_of_its_button` | **Introduced.** Its stale-document assertion supplies `document + 1` while remaining on the original page. It proves numeric inequality, not a document transition during an action. |
| `a_hostile_page_receives_nothing_from_the_control_channel` | **Introduced.** Checks a small set of globals and unsuccessful connection attempts. It neither places a distinctive value in the isolated-world arguments nor checks whether page script can observe it. It also ignores every action's result. |
| `a_project_switch_ends_every_session_and_says_so` | **Introduced.** Directly calls `stop_all` on one established session. It does not exercise `open_project`, an in-progress grant, or concurrent delivery. |
| `the_last_action_is_drawn_as_dispatched_refused_or_timed_out` | **Introduced.** Renders a mocked refusal string only. It does not exercise dispatched or timed-out outcomes, or the backend paths that fail to update the row. |
| `the_app_exiting_ends_the_session_and_the_preview_says_so` | **Pre-existing.** Reads stderr from a separate undriven preview after dropping the registry. It does not establish that the granted session's end was recorded. |

## Checks that held under static inspection

- I found no alternate production caller that grants a session or dispatches browser actions around the new Rules path.
- `Answering::HumanOnce` skips grants and allow rules, preserves deny rules, and restricts resolution to once-only approval. The socket's `answer` route remains denial-only.
- The socket admission exception is evaluated per request using the same parsed JSON value subsequently deserialized into `Request`. I found no cross-verb admission carryover or direct route from an unknown token to a preview.
- Once an action has been decided for a specific preview and session, `act_in` checks that binding again under the registry lock. The ordinary approval-after-Stop case is handled.
- The isolated WebKit calls use fixed function bodies and separate arguments. The console wrapper is intentionally page-visible and forgeable, but I found no registered host bridge through it.
- WebKit operations remain on the preview event-loop path. Completion ownership and sequence matching appear sound for ordinary callbacks. The outstanding problem is cancellation and freshness.
- Capture creation uses a random filename, exclusive creation, and mode `0600`.

**NO-GO — Do not merge step B into the integration branch until the audit disclosures, incomplete human consent, secret-field delivery, and authorization lifetime defects are resolved.**