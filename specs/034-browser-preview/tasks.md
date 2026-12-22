# Tasks: A browser preview an agent can be shown, never one it can reach through

**Input**: `specs/034-browser-preview/spec.md`, read against the tree at `e902fd54` on 2026-11-19.

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md).

**What this file is.** Written after the code, which landed in `5a8bd6d` as a separate process,
`tervin preview open <address>`. One task per acceptance scenario, requirement and success
criterion (a task that holds two says so in its label), each naming the code that builds it and
the tests that hold it, by the names they have in the tree. It plans no new work.

**Ticks.** `[x]`: the code and a test for it are in the tree, or the code is there and the spec
records it observed working in the real binary (spec.md line 101; each such task says which). Every
unticked task says `BLOCKED` or `DEFERRED`, why, and who can unblock it. US3 and the requirements
that serve it are `DEFERRED: wave 7, with spec 044`, which depends on them (#149).

## Format: `[ID] [Story] Description`

- **[Story]**: US1 to US3 from spec.md; FR-xxx and SC-xxx name the requirement or criterion.
- **[BLOCKED: owner]**: an owner decision; the default the code was built on is named.

---

## Phase 1: User Story 1 - A page on this machine, beside the work (P1)

- [x] T001 [US1] AS1, as built: an address on this machine (`3000`, `localhost:3000`, a whole loopback URL) opens a window on it, and the window's title reads the address. Built: `preview::run_subcommand`, `address`, `show`, `title` (`crates/tervin-app/src/preview.rs`); `cli::PREVIEW`; the dispatch in `crates/tervin-app/src/main.rs`. Tests: `a_port_a_host_and_a_whole_address_all_open_this_machine`, `the_title_is_tervins_words_and_the_address_and_names_a_refusal` (`preview.rs`), `the_surface_words_are_the_constants_the_parsers_match_on` (`cli.rs`). Observed (line 101): the page loaded; a bare `tervin preview` exited 2 with the usage. Differs from the scenario: typed at a prompt, not "Open localhost preview" in the palette (T023), and the bar is the window's title.
- [ ] T002 [US1] AS1, the title bar as macOS draws it. Not seen: line 105, "this session may not read another process's windows". BLOCKED: a person looking at the real window; the words are held by `the_title_is_tervins_words_and_the_address_and_names_a_refusal`, and nothing here can see what macOS draws.
- [x] T003 [US1] AS2: a page calling `window.__TAURI_INTERNALS__.invoke("pty_write", …)` or posting to `ipc://localhost` reaches nothing of Tervin's. Built by construction: the process never starts Tauri, and the web view is built with no IPC handler and no custom protocol (`preview::show`). Observed (line 101): `__TAURI_INTERNALS__` was undefined in the page. Test: `a_page_may_go_only_to_this_machine_in_any_frame`, which refuses navigation to `ipc://localhost/pty_write` and `tauri://localhost/`. wry still defines `window.ipc` in every page; with no handler registered nothing receives what is posted to it (`docs/ARCHITECTURE.md`, which cites wry's source). There is no host in that process to refuse a call or log one, so the scenario's "the host refuses and logs the refusal" has nothing to happen in. The e2e test the story names is T009.
- [x] T004 [US1] AS3: a page issuing `plugin:__TAURI_CHANNEL__|fetch` receives none of the main window's terminal output. Built by construction: the main window's Channel replies are held in Tervin's process, and the preview is another process with no Tauri and so no Channel queue to ask. Observed (line 101): `__TAURI_INTERNALS__` undefined. No hostile page has tried ids 0 to 10 000; that test is T009.
- [x] T005 [US1] AS4, the refusal: a link to `https://example.com` does not navigate, and the window says so. Built: `with_navigation_handler(may_navigate)`, the `Told::Refused` event and `title(…, Some(…))` in `preview::show`, and a line on stderr. Tests: `a_page_may_go_only_to_this_machine_in_any_frame`, `the_title_is_tervins_words_and_the_address_and_names_a_refusal`. Observed (line 101): the link was refused and said so.
- [ ] T006 [US1] AS4, the offer: Tervin's bar offers "Open in your browser" for the refused link. Not built (line 103): the window has no bar beside its title and no menu, so there is nowhere to draw the offer. DEFERRED: needs drawn chrome in the preview's window, which the separate process does not have; the owner decides whether it is wanted (#135)
- [x] T007 [US1] AS5, `file://`: a `file:` address is refused, typed or navigated to. Built: `address`, `on_this_machine`, `may_navigate`. Tests: `an_address_off_this_machine_is_refused_before_any_window_opens` (`file:///etc/passwd` typed), `a_page_may_go_only_to_this_machine_in_any_frame` (`file:` and `data:` navigated to).
- [x] T008 [US1] AS5, `window.open` and downloads are refused. Built: `preview_window.rs`'s delegate, which makes no window and cancels a download. Both seen refused in the real preview process, driven by a real page (`tests/preview_guard.rs`): `a_page_asking_for_the_camera_or_a_file_is_refused_and_nobody_is_asked`, and since 2026-12-22 `a_page_that_starts_a_download_gets_none` (a link marked as a download is never fetched, and a file the view cannot show is let go part way).
- [x] T009 [US1] **Written 2026-12-22** in `crates/tervin-app/tests/preview_guard.rs`, on the harness spec 044's step A brought, which runs the real preview process on a real page: `a_page_in_the_preview_cannot_invoke_or_listen`, `a_page_in_the_preview_cannot_fetch_a_channel_reply_meant_for_the_main_window` (ids 0 to 10 499), `a_link_off_this_machine_is_refused_and_the_person_is_told_where_it_went` (the offer the story's name adds is T006, not built), `a_cookie_set_in_one_preview_is_gone_in_the_next`. SC-001's page that tries every transport is these with `a_local_window_loads_nothing_from_off_this_machine` and `a_hostile_page_receives_nothing_from_the_control_channel`. Each passed on its first run, since what it holds was built: the first two carry a control the page can reach. Was: The independent tests the stories name, and SC-001's hostile page: `a_page_in_the_preview_cannot_invoke_or_listen`, `a_page_in_the_preview_cannot_fetch_a_channel_reply_meant_for_the_main_window`, `a_link_off_this_machine_is_refused_and_offered_to_the_system_browser`, `a_cookie_set_in_one_preview_is_gone_in_the_next`, and a page that tries every transport. None is written (line 105), and the spec gives no reason; `tests/e2e` drives Tervin's own Tauri window, and nothing in it starts the preview's process. DEFERRED: not written; the owner schedules it (#135)

---

## Phase 2: User Story 2 - Nothing kept, nothing brought in (P1)

- [x] T010 [US2] AS1, FR-003's data store and SC-002: a cookie and a `localStorage` value set by a page are absent from the next preview on the same address. Built: the non-persistent `WKWebsiteDataStore` that `preview_window.rs` makes, as wry 0.55.1's `with_incognito(true)` did before spec 044's step A (confirmed from wry's source: spec FR-003, and Codex in the plan's revision 2). No test in the tree; observed (line 101): both were set in one run and absent in the next.
- [x] T011 [US2] AS2 and FR-003's "no import": no cookie, history or session import, and no setting that adds one. Test: `no_code_path_reads_another_browsers_profile_cookies_or_history` (`preview.rs`), over every preview file: no other browser's profile path, no shared cookie store, no default or identified data store.

---

## Phase 3: User Story 3 - An agent sees the page only when the person attaches it (P2)

Not built. Each read is a request the person answers in the main window, single-use and bound to
what was captured; spec 044, an agent acting on the preview, is built on it.

- [x] T012 [US3] AS1: `browser-screenshot` draws "`<agent>` asks for a screenshot of `localhost:3000`" in the main window with Attach once and Refuse, and the verb blocks. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): one verb, `tervin ctl browser-read screenshot|snapshot|console|list [--preview <n>]`, in place of the spec's four names. The read is taken before the question exists; the sheet's reason reads "Thread <id> asks for a screenshot of <the whole address the page showed when it was taken>"; the buttons read Attach once and Refuse (`attachesARead` in `api.ts`), and the Agents queue and the inspector send it to the sheet; the client waits on `request-status` until the person answers. Tests: `a_browser_read_waits_for_a_person_and_is_refused_without_one`, `a_read_is_taken_before_the_person_can_be_asked_about_it`, `the_question_names_the_address_the_page_shows_now`, `tervin_ctl_browser_read_waits_for_the_attach_and_prints_what_was_captured` (`tests/external_control.rs`), `approval.attach.dom.test.tsx`, `approval.attach.elsewhere.dom.test.tsx`.
- [x] T013 [US3] AS2: Attach once returns the PNG captured when the request was drawn, as base64, labelled as a picture of the page; no file is written. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): `Message::Screenshot` answered `Reply::Png` from memory (`preview_window.rs`), taken by `Previews::read` before the question is put. Tests: `an_attach_answer_is_single_use_and_bound_to_what_was_shown` (a second picture taken meanwhile is not the one handed over), `a_read_the_person_attaches_reaches_a_preview_nobody_drives_and_writes_no_file` (`tests/preview_drive.rs`, real window).
- [x] T014 [US3] AS3: with no answer within the hold, the verb fails with "the person did not attach it". Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): `ask::NOT_ATTACHED` at the ten-minute hold. Test: `a_browser_read_waits_for_a_person_and_is_refused_without_one`.
- [x] T015 [US3] AS4: `browser-snapshot` and `browser-console` replies are labelled `observer: "page"`, with the text in `untrusted_page_text`. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): `snapshot` is `Reply::PageText` (at most 64 KiB, `preview_control::page_text`), `console` keeps 044's `Reply::PageRows` (`rows`, not `untrusted_page_text`: the spec's AS4 is amended to say so, for one console shape across `browser-act` and `browser-read`), both `observer: "page"` inside D5's framing sentence. Tests: `a_snapshot_and_the_console_come_back_labelled_as_the_pages_words`, `page_text_past_64_kib_is_cut_on_a_character_and_says_how_much_was_left_out`.
- [x] T016 [US3] AS5: an answer given after the page navigated or reloaded is refused as stale and nothing is sent. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): on approval `Message::Document` asks which document is shown (`browse::attach`). Test: `a_page_that_navigated_while_the_request_waited_gets_a_stale_refusal`.
- [x] T017 [US3] AS6: `browser-list` returns ids and Tervin's own addresses only; a page-controlled title needs the same attach. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149) as `browser-read list`: id and site, an audit pair, from a running Thread only; no title is offered at all. Test: `browser_read_list_names_each_preview_by_id_and_tervins_own_address_only`.
- [x] T018 [US3] AS7: no `ctl` verb, MCP tool or IPC command can answer an attach request. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): the socket's `answer … deny` refuses one (`Asks::attaches`); `tervin mcp` has no tool that answers an approval; the window's `resolve_request` is the person's. Test: `no_ctl_verb_can_answer_an_attach_request`.

---

## Phase 4: Requirements

- [x] T019 FR-001: a preview page cannot reach the host by any transport. Met by the arm the requirement allows when the Channel cannot be closed: "the preview runs in a process of its own", the owner's choice (line 99). Built: `preview.rs`, with no IPC handler and no custom protocol, dispatched in `main.rs` before Tauri starts. Observed (line 101): `__TAURI_INTERNALS__` undefined. Test: `a_page_may_go_only_to_this_machine_in_any_frame` (the `ipc:` and `tauri:` schemes refused). The attack test from a real page is T009.
- [x] T020 FR-002, as built: the preview is not a Tauri window, so there is no `browser-<n>` label and no capability that could name or glob one, and Tervin's words are in the title, outside the page. Tests: `every_capability_file_is_in_the_audit_and_bound_to_its_one_window` (`crates/tervin-app/tests/capability_surface.rs`: each capability file binds exactly one of `main` and `quick`), `the_title_is_tervins_words_and_the_address_and_names_a_refusal` (the title never carries the page's own title).
- FR-003 is T010 (the store) and T011 (no import).
- [x] T021 FR-004: navigation is loopback only, `localhost`, `127.0.0.1` and `[::1]`, asked of every frame. Since spec 044's step A, on the port it was opened on and any named with `--also`, and held of everything the page loads (T022). Built: `on_this_machine`, `may_navigate`. Tests: `a_page_may_go_only_to_this_machine_in_any_frame`, `an_address_off_this_machine_is_refused_before_any_window_opens` (including `localhost.example.com` and `127.0.0.1.example.com`), `a_port_a_host_and_a_whole_address_all_open_this_machine` (a user name before `@` is not taken as the host). Observed (line 101): `tervin preview open https://example.com` exited 1 with the sentence.
- [x] T022 FR-005: subresource loads off this machine blocked by a content rule list installed before the first load. Built by spec 044's step A, with a proxy and WebRTC turned off beside it: `preview_window.rs`, `preview_guard.rs`. Tests: `a_local_window_loads_nothing_from_off_this_machine`, `the_view_loads_nothing_until_the_guard_and_both_delegates_are_in`. Below macOS 14 it is not blocked and the title says so.
- [x] T023 FR-006: the person opens a preview through `browser_open` and the palette; no agent path opens one. Built by spec 044 T008 as `preview_open` (`commands.rs`, `drive.rs`) and the palette's Open preview; no `ctl` verb, MCP tool or other command opens one (`an_agent_cannot_start_a_drive_session_for_itself`, `tests/preview_drive.rs`). A preview typed at a prompt still opens, with no channel, and is not listed.
- [x] T024 FR-007: agent reads attached by the person, per read, single-use, bound to the captured result, the connection, the read kind and the document generation. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149). "The connection" is the launch whose token asked (044 D8): only `request-status` holding that token, while that launch runs, is handed the read, once; a relaunch's new token collects nothing (`an_attach_is_handed_only_to_the_launch_that_asked`). Below macOS 14, where a preview has no guard, no read is handed over (D6). Asked as `Answering::HumanOnce` with `ControlEffect::Reads`, so no rule or grant attaches it and a deny rule still refuses. Tests: T012 to T018's, and `a_deny_rule_refuses_a_read_and_the_page_is_not_read`, `a_browser_read_without_a_threads_token_reads_nothing`.
- [x] T025 FR-008: every read and every refusal an audit row naming the agent and the address. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): rows `browser-read <read> at <site>` by "a program holding the token of Thread <id>"; an approval that cannot be recorded hands nothing over (`browse_approval` in `commands.rs`). Tests: `a_browser_read_waits_for_a_person_and_is_refused_without_one`, `only_a_browser_act_or_read_request_is_held_to_its_approval_row`.
- [x] T026 FR-009: at most four previews, the constant carrying the measured cost. `drive::MOST_PREVIEWS`, measured on 2026-12-16: about 160 MB a preview with WebKit's three processes. Test: `at_most_four_previews_are_open_at_once`. Counts the previews the window opened; one typed at a prompt is not the app's and is not counted.
- [x] T027 FR-010: the plan was written and adversarially reviewed before code, and two rounds are on record. A process requirement; the record stands in for a test: `docs/superpowers/plans/2026-11-14-attention-quick-browser.md`, unit D, "Revision 2" and "Open on D, from round 2", both NO-GO for the in-process design. The built form adds no IPC command; nobody has reviewed it adversarially (plan.md, "Protected areas").

---

## Phase 5: Success criteria

- SC-001 is T009. SC-002 is T010.
- [x] T028 SC-003: an agent's read with nobody at the window is refused and sends nothing; with Attach once it returns exactly what was captured. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149). Tests: `a_browser_read_waits_for_a_person_and_is_refused_without_one`, `an_attach_answer_is_single_use_and_bound_to_what_was_shown`.
- [x] T029 SC-004: `nothing_leaves_this_machine.rs` and `SECURITY.md` name the preview's reads as attached by the person. Built on `feat-browser-034b` as step C of spec 044's `security-design.md` (#149): `SECURITY.md`, "A read of a preview is attached by you, once", and the fourteenth paragraph of `nothing_leaves_this_machine.rs`.

---

## Phase 6: Decisions for the owner, and the gaps the spec records

- [x] T030 In process or out. Decided by the owner on 2026-11-14 (line 99): a process of its own. Built and tested as T019.
- [ ] T031 **Decided 2026-12-10 by the owner: yes, the internet, agents included; a security design first.** [was BLOCKED: owner] The design is written and reviewed: `specs/044-agent-driven-browser/security-design.md`, with spikes S1 and S2 in `spikes.md`. Its step B (internet windows) is the build, and no line of it exists (`on_this_machine` still refuses every other address). S1 came back clean, on the conditions `spikes.md` lists, so nothing technical stops it; WHAT IT WAITS ON is the owner scheduling it (asked 2026-12-18, OWNER-BATCH "Browser read on attach"), because its walls have to be watched in a real window against real public addresses, which no test here reaches. Spec 044's own "step B" in its tasks.md is another thing, an agent acting in a local window, and is built. Whether reading docs on the internet is wanted at all, which is the difference between a preview and a browser. Default built on: no, loopback only (T021).
- [ ] T032 The window has no menu, so ⌘C, ⌘V, ⌘W and ⌘Q do nothing in it; the red button closes it (line 105). DEFERRED: a known gap, not scheduled; the owner decides whether the preview gets a menu (#135)

---

## Summary

32 tasks: 28 ticked, 4 open. US3 and what serves it (T012 to T018, T024, T025,
T028, T029) were built on `feat-browser-034b` as step C of spec 044's security design (#149). T008
and T009 are held by tests on the real preview process since 2026-12-22. Open: T002, a person looking
at the real window; T006 and T032, whether the owner wants an offer and a menu there; T031, internet
windows, decided and designed, waiting on the owner to schedule the build. T011, T023 and T026 were built with spec 044's step A.
