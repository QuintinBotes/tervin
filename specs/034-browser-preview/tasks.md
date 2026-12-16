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
- [ ] T002 [US1] AS1, the title bar as macOS draws it. Not seen: line 105, "this session may not read another process's windows". BLOCKED: observing in the real app
- [x] T003 [US1] AS2: a page calling `window.__TAURI_INTERNALS__.invoke("pty_write", …)` or posting to `ipc://localhost` reaches nothing of Tervin's. Built by construction: the process never starts Tauri, and the web view is built with no IPC handler and no custom protocol (`preview::show`). Observed (line 101): `__TAURI_INTERNALS__` was undefined in the page. Test: `a_page_may_go_only_to_this_machine_in_any_frame`, which refuses navigation to `ipc://localhost/pty_write` and `tauri://localhost/`. wry still defines `window.ipc` in every page; with no handler registered nothing receives what is posted to it (`docs/ARCHITECTURE.md`, which cites wry's source). There is no host in that process to refuse a call or log one, so the scenario's "the host refuses and logs the refusal" has nothing to happen in. The e2e test the story names is T009.
- [x] T004 [US1] AS3: a page issuing `plugin:__TAURI_CHANNEL__|fetch` receives none of the main window's terminal output. Built by construction: the main window's Channel replies are held in Tervin's process, and the preview is another process with no Tauri and so no Channel queue to ask. Observed (line 101): `__TAURI_INTERNALS__` undefined. No hostile page has tried ids 0 to 10 000; that test is T009.
- [x] T005 [US1] AS4, the refusal: a link to `https://example.com` does not navigate, and the window says so. Built: `with_navigation_handler(may_navigate)`, the `Told::Refused` event and `title(…, Some(…))` in `preview::show`, and a line on stderr. Tests: `a_page_may_go_only_to_this_machine_in_any_frame`, `the_title_is_tervins_words_and_the_address_and_names_a_refusal`. Observed (line 101): the link was refused and said so.
- [ ] T006 [US1] AS4, the offer: Tervin's bar offers "Open in your browser" for the refused link. Not built (line 103): the window has no bar beside its title and no menu, so there is nowhere to draw the offer. DEFERRED: needs drawn chrome in the preview's window, which the separate process does not have; the owner decides whether it is wanted (#135)
- [x] T007 [US1] AS5, `file://`: a `file:` address is refused, typed or navigated to. Built: `address`, `on_this_machine`, `may_navigate`. Tests: `an_address_off_this_machine_is_refused_before_any_window_opens` (`file:///etc/passwd` typed), `a_page_may_go_only_to_this_machine_in_any_frame` (`file:` and `data:` navigated to).
- [ ] T008 [US1] AS5, `window.open` and downloads are refused. Built: `preview_window.rs`'s delegate, which makes no window and cancels a download. `window.open` has been seen refused in a real window (`a_page_asking_for_the_camera_or_a_file_is_refused_and_nobody_is_asked`); no test asks for a download. BLOCKED: observing a download in the real app
- [ ] T009 [US1] The independent tests the stories name, and SC-001's hostile page: `a_page_in_the_preview_cannot_invoke_or_listen`, `a_page_in_the_preview_cannot_fetch_a_channel_reply_meant_for_the_main_window`, `a_link_off_this_machine_is_refused_and_offered_to_the_system_browser`, `a_cookie_set_in_one_preview_is_gone_in_the_next`, and a page that tries every transport. None is written (line 105), and the spec gives no reason; `tests/e2e` drives Tervin's own Tauri window, and nothing in it starts the preview's process. DEFERRED: not written; the owner schedules it (#135)

---

## Phase 2: User Story 2 - Nothing kept, nothing brought in (P1)

- [x] T010 [US2] AS1, FR-003's data store and SC-002: a cookie and a `localStorage` value set by a page are absent from the next preview on the same address. Built: the non-persistent `WKWebsiteDataStore` that `preview_window.rs` makes, as wry 0.55.1's `with_incognito(true)` did before spec 044's step A (confirmed from wry's source: spec FR-003, and Codex in the plan's revision 2). No test in the tree; observed (line 101): both were set in one run and absent in the next.
- [ ] T011 [US2] AS2 and FR-003's "no import": no cookie, history or session import, and no setting that adds one. True of the code as read on 2026-11-19: `preview.rs` reads no file, no setting and no other browser's profile. The unit test the story names, that no code path reads another browser's profile, is not written. DEFERRED: not written; the owner schedules it (#135)

---

## Phase 3: User Story 3 - An agent sees the page only when the person attaches it (P2)

Not built. Each read is a request the person answers in the main window, single-use and bound to
what was captured; spec 044, an agent acting on the preview, is built on it.

- [ ] T012 [US3] AS1: `browser-screenshot` draws "`<agent>` asks for a screenshot of `localhost:3000`" in the main window with Attach once and Refuse, and the verb blocks. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T013 [US3] AS2: Attach once returns the PNG captured when the request was drawn, as base64, labelled as a picture of the page; no file is written. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T014 [US3] AS3: with no answer within the hold, the verb fails with "the person did not attach it". Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T015 [US3] AS4: `browser-snapshot` and `browser-console` replies are labelled `observer: "page"`, with the text in `untrusted_page_text`. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T016 [US3] AS5: an answer given after the page navigated or reloaded is refused as stale and nothing is sent. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T017 [US3] AS6: `browser-list` returns ids and Tervin's own addresses only; a page-controlled title needs the same attach. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T018 [US3] AS7: no `ctl` verb, MCP tool or IPC command can answer an attach request. Not built (there is no attach request yet). DEFERRED: wave 7, with spec 044 (#149)

---

## Phase 4: Requirements

- [x] T019 FR-001: a preview page cannot reach the host by any transport. Met by the arm the requirement allows when the Channel cannot be closed: "the preview runs in a process of its own", the owner's choice (line 99). Built: `preview.rs`, with no IPC handler and no custom protocol, dispatched in `main.rs` before Tauri starts. Observed (line 101): `__TAURI_INTERNALS__` undefined. Test: `a_page_may_go_only_to_this_machine_in_any_frame` (the `ipc:` and `tauri:` schemes refused). The attack test from a real page is T009.
- [x] T020 FR-002, as built: the preview is not a Tauri window, so there is no `browser-<n>` label and no capability that could name or glob one, and Tervin's words are in the title, outside the page. Tests: `every_capability_file_is_in_the_audit_and_bound_to_its_one_window` (`crates/tervin-app/tests/capability_surface.rs`: each capability file binds exactly one of `main` and `quick`), `the_title_is_tervins_words_and_the_address_and_names_a_refusal` (the title never carries the page's own title).
- FR-003 is T010 (the store) and T011 (no import).
- [x] T021 FR-004: navigation is loopback only, `localhost`, `127.0.0.1` and `[::1]`, asked of every frame. Since spec 044's step A, on the port it was opened on and any named with `--also`, and held of everything the page loads (T022). Built: `on_this_machine`, `may_navigate`. Tests: `a_page_may_go_only_to_this_machine_in_any_frame`, `an_address_off_this_machine_is_refused_before_any_window_opens` (including `localhost.example.com` and `127.0.0.1.example.com`), `a_port_a_host_and_a_whole_address_all_open_this_machine` (a user name before `@` is not taken as the host). Observed (line 101): `tervin preview open https://example.com` exited 1 with the sentence.
- [x] T022 FR-005: subresource loads off this machine blocked by a content rule list installed before the first load. Built by spec 044's step A, with a proxy and WebRTC turned off beside it: `preview_window.rs`, `preview_guard.rs`. Tests: `a_local_window_loads_nothing_from_off_this_machine`, `the_view_loads_nothing_until_the_guard_and_both_delegates_are_in`. Below macOS 14 it is not blocked and the title says so.
- [x] T023 FR-006: the person opens a preview through `browser_open` and the palette; no agent path opens one. Built by spec 044 T008 as `preview_open` (`commands.rs`, `drive.rs`) and the palette's Open preview; no `ctl` verb, MCP tool or other command opens one (`an_agent_cannot_start_a_drive_session_for_itself`, `tests/preview_drive.rs`). A preview typed at a prompt still opens, with no channel, and is not listed.
- [ ] T024 FR-007: agent reads attached by the person, per read, single-use, bound to the captured result, the connection, the read kind and the document generation. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T025 FR-008: every read and every refusal an audit row naming the agent and the address. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [x] T026 FR-009: at most four previews, the constant carrying the measured cost. `drive::MOST_PREVIEWS`, measured on 2026-12-16: about 160 MB a preview with WebKit's three processes. Test: `at_most_four_previews_are_open_at_once`. Counts the previews the window opened; one typed at a prompt is not the app's and is not counted.
- [x] T027 FR-010: the plan was written and adversarially reviewed before code, and two rounds are on record. A process requirement; the record stands in for a test: `docs/superpowers/plans/2026-11-14-attention-quick-browser.md`, unit D, "Revision 2" and "Open on D, from round 2", both NO-GO for the in-process design. The built form adds no IPC command; nobody has reviewed it adversarially (plan.md, "Protected areas").

---

## Phase 5: Success criteria

- SC-001 is T009. SC-002 is T010.
- [ ] T028 SC-003: an agent's read with nobody at the window is refused and sends nothing; with Attach once it returns exactly what was captured. Not built. DEFERRED: wave 7, with spec 044 (#149)
- [ ] T029 SC-004: `nothing_leaves_this_machine.rs` and `SECURITY.md` name the preview's reads as attached by the person. Neither names the preview, since there are no reads. DEFERRED: wave 7, with spec 044 (#149)

---

## Phase 6: Decisions for the owner, and the gaps the spec records

- [x] T030 In process or out. Decided by the owner on 2026-11-14 (line 99): a process of its own. Built and tested as T019.
- [ ] T031 **Decided 2026-12-10 by the owner: yes, the internet, agents included; a security design first.** [was BLOCKED: owner] Whether reading docs on the internet is wanted at all, which is the difference between a preview and a browser. Default built on: no, loopback only (T021). BLOCKED: owner decision, spec "Decisions for the owner"
- [ ] T032 The window has no menu, so ⌘C, ⌘V, ⌘W and ⌘Q do nothing in it; the red button closes it (line 105). DEFERRED: a known gap, not scheduled; the owner decides whether the preview gets a menu (#135)

---

## Summary

32 tasks: 14 ticked, 3 `BLOCKED`, 15 `DEFERRED`. Of the deferred, 11 are US3 and what serves it
(T012 to T018, T024, T025, T028, T029), `DEFERRED: wave 7, with spec 044`; the other four wait on
the owner to schedule them (#135). Of the blocked, two are observations in the real app (T002,
T008), one is an owner decision (T031). T023 and T026 were built with spec 044's step A.
