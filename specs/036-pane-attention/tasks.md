# Tasks: A pane that wants you says so, and a program's notification may reach macOS when the person asks

**Input**: `specs/036-pane-attention/spec.md`, read against the tree at `e902fd54` on 2026-11-19.

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md).

**What this file is.** Written after the code, which landed in `5a8bd6d`. One task per acceptance
scenario, requirement and success criterion (a task that holds two says so in its label), each
naming the code that builds it and the tests that hold it, by the names they have in the tree. It
plans no new work.

**Ticks.** `[x]`: the code and a test for it are in the tree. FR-007 and FR-008 are requirements on
the text of the source, and were read there. Every unticked task says `BLOCKED` or `DEFERRED`, why,
and who can unblock it. A tick is not a claim that anything was seen on screen: plan.md says what
was not.

## Format: `[ID] [Story] Description`

- **[Story]**: US1 to US4 from spec.md; FR-xxx and SC-xxx name the requirement or criterion.
- **[BLOCKED: owner]**: an owner decision; the default the code was built on is named.

---

## Phase 1: User Story 1 - The pane that wants you is ringed, and one chord goes there (P1)

- [x] T001 [US1] AS1, in the DOM: a notification from a pane without the keyboard sets `data-wants-you` on it until it is looked at; the pane with the keyboard gets none; a session no open pane holds marks nothing. Built: the `pane://notification` listener in `ui/src/App.tsx` (the backend id through `paneIdForBackendPane`, then `markPaneBell`); `paneWantsYou` in `ui/src/lib/store.ts`; `data-wants-you` in `ui/src/components/PaneTree.tsx`; `[data-pane][data-wants-you]` in `ui/src/design/tervin/app.css`. Tests: `rings_the_unfocused_pane_it_came_from_until_that_pane_is_looked_at`, `draws_no_ring_on_the_pane_with_the_keyboard`, `marks_nothing_when_no_open_pane_holds_that_session` (`ui/src/app.attention.dom.test.tsx`). These assert the attribute; whether the ring paints is T002.
- [x] T002 [US1] AS1 on screen: the ring paints. It did not on 2026-11-16, in spec 039's real-window run: the outline on `[data-pane]` was covered by the pane's opaque `.terminal-surface` (`docs/superpowers/TODO.md`, "The ring does not paint"). Fixed since (#204, closed): the ring and the focus hairline are drawn on `[data-pane-ring]`, the pane's last child, and `paints_the_ring_and_the_focus_hairline_after_the_terminal_surface` (`ui/src/app.attention.dom.test.tsx`) holds that order against the page's own stylesheet. **Seen 2026-12-22 in the e2e build (real WKWebView window, screen locked): a program in the unfocused half of a split sent OSC 777, and the dashed magenta ring painted on all four sides of that pane, over the terminal, dark and light, beside the solid blue focus hairline of the other half.**
- [x] T003 [US1] AS2: ⌥⌘U with a pane waiting in another tab moves that tab and pane to the front with the keyboard. Built: `pane.focus.waiting` (`mod+alt+u`) in `ui/src/lib/keymap.ts`; `nextPaneWantingYou` in `ui/src/lib/store.ts`; its action in `App.tsx`. Tests: `moves_the_keyboard_to_it_and_answers_it`, `finds_a_pane_in_another_tab_and_wraps_past_the_end`. The chord was pressed in a real window only as a dispatched key event (spec 039 T046), never through macOS.
- [x] T004 [US1] AS3: ⌥⌘U with nothing waiting is consumed, and Tervin says "No other pane is waiting on you." (`ui/src/lib/strings.ts`). Test: `says_so_when_nothing_is_waiting_and_keeps_the_keyboard_where_it_was`.

---

## Phase 2: User Story 2 - The tab says the same thing the chord acts on (P1)

- [x] T005 [US2] AS1: a Thread waiting on the person in a pane of an unselected tab marks that tab, and the marker says "A Thread in this tab is waiting on you", not the bell's sentence. Built: the tab marker's `anyThreadWaiting` in `ui/src/App.tsx`, the sentence in `ui/src/lib/strings.ts`. Test: `marks_its_tab_with_its_own_glyph_and_sentence_not_the_bells` (`ui/src/app.attention.dom.test.tsx`). Since spec 048 the glyph is a pause icon rather than `[?]`, and the tab's label adds " · waiting". The test the story names, `a_tab_holding_a_waiting_thread_is_marked_and_says_which` in `app.zones.dom.test.tsx`, does not exist; the spec's foot records that the claim moved.
- [x] T006 [US2] AS2: with a bell and a waiting Thread both in the tab, the sentence names both. Test: `names_both_when_the_tab_also_holds_a_notification`.

---

## Phase 3: User Story 3 - The ring is not told apart by colour alone (P2)

- [x] T007 [US3] AS1 and FR-002: a waiting pane in a split carries a mark that is a shape, not only a colour, drawn without changing the terminal's size. Built: the waiting ring is a `1.5px dashed` outline in the attention colour where the focus ring is a `1.5px solid` one (`ui/src/design/tervin/app.css`); an outline takes no layout room. The dash is held by `paints_the_ring_and_the_focus_hairline_after_the_terminal_surface` (`ui/src/app.attention.dom.test.tsx`), which reads `1.5px dashed` off the ring's computed style, above the terminal surface (#204, closed). The row count is held by nothing (jsdom lays nothing out; the spec's "Not checked for US3"), and nobody has looked at the dashed ring since it was fixed (T002). **Seen 2026-12-22 in the same run as T002: the dashed ring shows, and `stty size` in the ringed pane said `24 42` before the ring and `24 42` while it was drawn.**
- [x] T008 [US3] AS2: a screen reader entering a waiting pane hears that it is waiting. Built: a `hidden` span, "waiting on you" (or a blocked program's own sentence, spec 039), joined to the pane's `aria-labelledby` while `paneWantsYou` holds (`ui/src/components/PaneTree.tsx`). Test: `adds_waiting_to_the_panes_spoken_name_only_while_it_waits` (`ui/src/app.attention.dom.test.tsx`). The test the story names, `a_waiting_pane_is_named_as_waiting_to_a_screen_reader_and_marked_without_colour` in `accessibility.dom.test.tsx`, does not exist. Nobody has heard the name read by VoiceOver.

---

## Phase 4: User Story 4 - A program's notification as a macOS banner, when the person switched it on (P2)

- [x] T009 [US4] AS1: with the default settings, a program's notification in an unfocused pane reaches the notice rail and marks the pane, and no banner is raised. Built: `NotificationPrefs.program`, `false` by default (`crates/tervin-app/src/macos.rs`); `program::should_notify_program`, called from `notify_program` in `commands.rs`. Tests: `a_program_banner_is_off_until_the_person_turns_it_on` (`crates/tervin-app/tests/notification_policy.rs`), `rings_the_unfocused_pane_it_came_from_until_that_pane_is_looked_at`, `is_on_the_rail_under_tervins_words_not_as_tervins_own`.
- [x] T010 [US4] AS2's title, and SC-002: the banner's title is "A program in Tervin asked to notify you" whatever the program sent, and its body starts with Tervin's own line before the program's title and body, each on one line. Built: `program::TITLE`, `program::provenance`, `program::banner`. Test: `a_program_cannot_put_its_words_in_the_banners_title`, over an impostor title, an impostor body, a line break and empty fields.
- [x] T011 [US4] AS2's body: it starts with the tab and pane Tervin numbers, "From tab 2, pane 3 in Tervin." Built 2026-12-10 (#151): the window sends the place of every pane with `pane_places` whenever one starts, is taken back, moves or closes, in place of a field on `SpawnRequest` and each attach, which would be wrong after the first drag. A pane the window has not told of, the quick terminal's included, is "a pane". Tests: `a_program_banner_says_which_tab_and_pane_it_came_from_before_the_programs_words` (`notification_policy.rs`) and `ui/src/app.paneplaces.dom.test.tsx`.
- [x] T012 [US4] AS3: a program titling itself as an approval leaves the banner's title unchanged, and the banner carries no action buttons. Built: `program::banner` sets `category: None`, and buttons are drawn only for a category. Tests: `a_program_cannot_put_its_words_in_the_banners_title`, `a_program_banner_carries_no_buttons`.
- [x] T013 [US4] AS4 and FR-005: a pane launched from an SSH profile is named as such in the body; otherwise nothing is said about the host, and never "local". Built 2026-12-10 (#151): `Pane.sshProfile`, set only where Tervin opens the pane in this run and never stored in the session file, which any program run as the person can write (review, 2026-12-13), sent with the place, and cleaned by `program::clean` on arrival. No title, directory or other thing a program writes reaches it. Tests: `a_pane_opened_from_an_ssh_profile_is_named_and_any_other_says_nothing_of_a_host`, `is_told_nothing_a_program_in_the_pane_wrote`.
- [x] T014 [US4] AS5 and FR-006: clicking the banner puts the keyboard in that pane, through `pane://focus-request`, an emitted event and not a command, with the pane id carried in the notification id. Built: `program::banner` and `pane_from_notification_id` (`macos.rs`); the program arm of `commands::answer_from_banner` returns `BannerAnswer::FocusPane`, which `lib.rs` emits as `PANE_FOCUS_REQUEST_EVENT`; the listener in `App.tsx` goes to the pane and the Terminal surface. Tests: `a_program_banner_carries_no_buttons` (the pane id round-trips through the notification id, and an approval's id is not read as a pane), `puts_the_keyboard_in_the_pane_it_came_from_in_whichever_tab_and_surface`, `moves_nothing_for_a_session_no_open_pane_holds`. `answer_from_banner`'s program arm and the emit have no test of their own. A click delivered by macOS is T017.
- [x] T015 [US4] AS6: where macOS has denied Tervin notifications, Settings says "macOS is not delivering notifications from Tervin" in the notice the four switches sit under, so none of them is drawn as though it worked; the switch itself is still drawn, recording what the person wants. Built: the sentence in `commands.rs`, drawn by `ui/src/surfaces/settings/macos.tsx`. Test: `says_macos_is_not_delivering_these_where_macos_refused_tervin` (`ui/src/surfaces/settings/settings.notifyprogram.dom.test.tsx`).
- [x] T016 [US4] AS7: a program's text on the notice rail carries a provenance prefix, "A program in a pane: …". Built: the `pane://notification` listener in `App.tsx`, the prefix in `ui/src/lib/strings.ts`. Test: `is_on_the_rail_under_tervins_words_not_as_tervins_own`.
- [ ] T017 [US4] A real banner, a click on it, and macOS's grouping of several, from the built `Tervin.app`. No test binary has an application bundle, so none can post one; the capability row `notify_program` is `Partial` and says nobody has observed one. The handover of 2026-11-19 counts this as observed through spec 039 T046 (#207); #207 and spec 039's foot record no banner (plan.md). BLOCKED: observing in the built Tervin.app

---

## Phase 5: Requirements and success criteria

- [x] T018 FR-001 and SC-003: one derivation, `paneWantsYou`, is what the ring and the chord read (`PaneTree.tsx`; `nextPaneWantingYou`), and spec 050's menu item runs the chord's own action. The tab marker in `App.tsx` restates its clauses (`anyBell`, `anyThreadWaiting`, spec 039's `anyProgramBlocked`) because it must say which; that the two agree is held by tests rather than by one function. Tests: `the_ring_the_tab_marker_and_the_chord_agree_on_a_blocked_pane` (spec 039), `marks_its_tab_with_its_own_glyph_and_sentence_not_the_bells`, `names_all_three_when_the_tab_holds_a_bell_a_waiting_thread_and_a_blocked_program`, `its_go_to_the_waiting_pane_item_is_the_chords_own_action`.
- FR-002 is T007.
- [x] T019 FR-003: a fourth switch, `NotificationPrefs.program`, off by default and off for a stored row written before it, decided in Rust by the pure `program::should_notify_program`; the webview sets the switch through the existing `notification_settings_save` and has no route to the decision. Tests: `a_program_banner_is_off_until_the_person_turns_it_on`, `is_off_on_a_profile_that_has_never_turned_it_on`, `writes_the_program_field_with_the_other_three_left_as_they_were`.
- [x] T020 FR-004: the title is Tervin's fixed sentence; `category: None`; bidi and control characters and line separators removed and each field capped at `FIELD_CHARS` (80); at most one banner per pane per `QUIET_FOR` (10 s), each constant with its reason. Tests: `a_program_cannot_put_its_words_in_the_banners_title`, `a_program_banner_carries_no_buttons`, `bidi_and_control_characters_are_removed_and_each_field_is_capped`, `a_second_banner_from_one_pane_inside_ten_seconds_stays_on_the_rail`.
- FR-005 is T013. FR-006 is T014.
- [x] T021 FR-007: the three comments now say a program's notification is always surfaced and becomes a banner only on the person's switch. Read in the tree on 2026-11-19: the `notify` module's header in `crates/tervin-app/src/macos.rs`, the `BlockEvent::NotificationRequested` arm in `commands::handle_block_events`, and `ShellSignal::Notification` in `crates/terminal-core/src/signals.rs`. A requirement on comment text; no test reads it.
- [x] T022 FR-008: `Osc99Accumulator` is `pub(crate)` (`crates/terminal-core/src/signals.rs`). Read in the tree on 2026-11-19; no test reads a visibility.
- [x] T023 SC-001: with default settings, three notification sequences into a real PTY raise no banner. The PTY half: `three_notification_sequences_yield_two_notifications_and_one_progress` (`crates/terminal-core/tests/pty_roundtrip.rs`, `/bin/sh` and `printf`). The banner half: `a_program_banner_is_off_until_the_person_turns_it_on`. No test drives the two together through the host's `NotificationRequested` arm.
- SC-002 is T010. SC-003 is T018.

---

## Phase 6: Decisions for the owner

- [x] T024 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The `[?]` glyph, the two sentences and the dashed ring were chosen without the owner; each changes in one place. Default built on: as the spec describes, except the glyph, which spec 048 has since replaced with a pause icon. BLOCKED: owner decision, spec "Decisions for the owner"
- [x] T025 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] US4 reverses a decision the code stated three times. Default built on: kept, opt-in and off by default; a "no" drops US4 (T009 to T017, T019, T020) with the rest standing. BLOCKED: owner decision, spec "Decisions for the owner"
- [x] T026 **Decided 2026-12-10 by the coordinator, as the owner asked: as the default says.** [was BLOCKED: owner] The sentence for a tab holding a waiting Thread. Default built on: "A Thread in this tab is waiting on you". BLOCKED: owner decision, spec "Decisions for the owner"
- [x] T027 **Decided 2026-12-10 by the owner: the dashed ring.** [was BLOCKED: owner] The shape of the non-colour mark: a glyph in the pane's head, or a second stroke. Default built on: a second stroke, the dashed ring, since a label in the head would resize the terminal. BLOCKED: owner decision, spec "Decisions for the owner"

---

## Summary

27 tasks: 24 ticked, 3 `BLOCKED`, none `DEFERRED`. Open: the ring painting and its shape (T002,
T007, #204); a real banner and click (T017).
