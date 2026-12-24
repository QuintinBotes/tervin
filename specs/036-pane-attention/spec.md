# Feature Specification: A pane that wants you says so, and a program's notification may reach macOS when the person asks

**Feature Branch**: `036-pane-attention`
**Created**: 2026-11-14 (written against `c1a352a` plus the uncommitted attention work)
**Status**: US1 to US4 built on 2026-11-14 and uncommitted (see the foot of this file). Plan reviewed, Codex round 2: banners GO, the built part NO-GO on one P2 (US2)
**Input**: Owner, 2026-11-14: what cmux has that Tervin lacks. cmux rings the pane an agent is waiting in, lights its tab, jumps to the latest unread on a chord and raises a macOS alert.

## Context

**Built on 2026-11-14, uncommitted** (`docs/superpowers/plans/2026-11-14-attention-quick-browser.md`, unit A). Plain OSC 9 and kitty's OSC 99 become `ShellSignal::Notification` beside OSC 777 (`crates/terminal-core/src/signals.rs`, `Osc99Accumulator` owned by `ChunkAssembler` in `pty.rs`); this is spec 029 US7, tasks T056 to T058. The `pane://notification` listener translates the backend session id and marks the pane as a bell does (`ui/src/App.tsx`). `paneWantsYou` and `nextPaneWantingYou` (`ui/src/lib/store.ts`) drive `[data-pane][data-wants-you]` (`ui/src/design/base.css`) and `pane.focus.waiting`, ⌥⌘U (`ui/src/lib/keymap.ts`). Tests: `signals.rs` (27), `pty_roundtrip.rs::three_notification_sequences_yield_two_notifications_and_one_progress`, `ui/src/app.attention.dom.test.tsx` (6).

**What the tree decided before.** A program's notification never becomes a system banner: "a process asking for a notification is not the same as the person wanting one" (`crates/tervin-app/src/macos.rs:1480-1483`; also `commands.rs:1331-1333`, `signals.rs`). `NotificationPrefs` has three switches, `long_command`, `approval`, `thread_end` (`macos.rs:1526-1534`), stored under `notifications.enabled` (`state.rs:1890`). A `Notification` carries `title, body, category, group, id` and names no pane (`macos.rs:1645-1677`); the click responder handles approval categories only (`:2064-2075`). The tab marker reads `pane.bell` alone (`App.tsx:2220`).

**Related.** Spec 029 T059 and spec 015 FR-009 own the bell's OSC 777 row and its PTY test, which does not exist yet.

## User Scenarios & Testing

### User Story 1 - The pane that wants you is ringed, and one chord goes there (Priority: P1) — built

**Independent Test**: `ui/src/app.attention.dom.test.tsx`.

**Acceptance Scenarios**:

1. **Given** a notification from a pane without the keyboard, **Then** that pane draws the ring until it is looked at.
2. **Given** ⌥⌘U with a pane waiting in another tab, **Then** that tab and pane take the keyboard.
3. **Given** ⌥⌘U with nothing waiting, **Then** the chord is consumed and Tervin says "No other pane is waiting on you."

### User Story 2 - The tab says the same thing the chord acts on (Priority: P1)

Codex round 2, P2: a Thread waiting in an inactive tab is reachable by ⌥⌘U and has no marker on its tab, because the marker reads `pane.bell` and the chord reads `paneWantsYou`.

**Independent Test**: `app.zones.dom.test.tsx`: `a_tab_holding_a_waiting_thread_is_marked_and_says_which`.

**Acceptance Scenarios**:

1. **Given** a Thread in a pane of an unselected tab is waiting on the person, **Then** that tab's marker shows and its sentence reads "A Thread in this tab is waiting on you", distinct from the bell's.
2. **Given** both a bell and a waiting Thread, **Then** the sentence names both.

### User Story 3 - The ring is not told apart by colour alone (Priority: P2)

In a split the focus ring and the waiting ring have the same weight and inset and differ only in colour, which `docs/DESIGN.md` rejects. A label in the pane bar would resize the terminal on every notification and send the program a `SIGWINCH`.

**Independent Test**: `accessibility.dom.test.tsx`: `a_waiting_pane_is_named_as_waiting_to_a_screen_reader_and_marked_without_colour`; a DOM test that the terminal's row count is unchanged when the mark appears.

**Acceptance Scenarios**:

1. **Given** a waiting pane in a split, **Then** it carries a mark that is a shape or a glyph, not only a colour, drawn without changing the well's size.
2. **Given** a screen reader enters the pane, **Then** its name includes that it is waiting.

### User Story 4 - A program's notification as a macOS banner, when the person switched it on (Priority: P2)

**Independent Test**: `crates/tervin-app/tests/notification_policy.rs`: `a_program_banner_is_off_until_the_person_turns_it_on`, `a_program_cannot_put_its_words_in_the_banners_title`, `a_program_banner_carries_no_buttons`, `a_second_banner_from_one_pane_inside_ten_seconds_stays_on_the_rail`, `bidi_and_control_characters_are_removed_and_each_field_is_capped`. A settings DOM test for the fourth switch.

**Acceptance Scenarios**:

1. **Given** the default settings and `printf '\e]9;done\a'` in an unfocused pane, **Then** the notice rail and the ring show and no banner is raised.
2. **Given** the switch is on, **Then** the banner's title is "A program in Tervin asked to notify you", with no program text in it; the body starts with the tab and pane Tervin numbers, then the program's title and body.
3. **Given** a program sets its title to a long "Approval required" sentence, **Then** the banner's title is unchanged and the banner has no action buttons.
4. **Given** the pane was launched from an SSH profile, **Then** the body says "launched from the SSH profile `<name>`"; otherwise it says nothing about the host and never "local".
5. **Given** the banner is clicked, **Then** that pane takes the keyboard (`pane://focus-request`).
6. **Given** macOS has denied Tervin notifications, **Then** Settings says "macOS is not delivering these" rather than drawing a switch that does nothing.
7. **Given** the notice rail shows a program's text, **Then** it carries the same provenance prefix, which it lacks today (`App.tsx:831`).

### Edge Cases

- The pane is visible and focused: no banner, no ring.
- A notification for a session no open pane holds: the rail shows it; nothing is ringed.
- ⌥⌘U while History is on screen and the only waiting pane is the focused one: it returns to that pane rather than saying nothing waits.
- An OSC 99 held past its bounds is refused whole; nine open at once evicts the oldest (a recorded shortcut in `signals.rs`).

## Requirements

### Functional Requirements

- **FR-001**: One derivation, `paneWantsYou`, is read by the ring, the tab marker and the chord.
- **FR-002**: The waiting mark is distinguishable without colour and does not change the terminal's size.
- **FR-003**: A fourth `NotificationPrefs` switch, `program`, default off, decided in Rust by a pure `should_notify_program`; the webview has no route to the decision.
- **FR-004**: A program banner's title is Tervin's fixed sentence; `category: None`; sanitised and capped fields; at most one per pane per 10 s, the constant carrying its reason.
- **FR-005**: Provenance is what was observed: the SSH profile a pane was launched from, or nothing.
- **FR-006**: `pane://focus-request` is a new emitted event, not a command; the pane id travels in the notification id.
- **FR-007**: The comments at `macos.rs:1480-1483`, `commands.rs:1331-1333` and the `Notification` variant in `signals.rs` are rewritten to say what is now true: surfaced always, performed only on the person's switch.
- **FR-008**: `Osc99Accumulator` is `pub(crate)`.

### Key Entities

- **Program notification**: pane, the program's title and body, when it arrived.
- **NotificationPrefs**: four switches.

## Success Criteria

- **SC-001**: With default settings, three notification sequences into a real PTY raise no banner (spec 029 SC-006 holds).
- **SC-002**: No test input makes a program banner's title differ from the fixed sentence.
- **SC-003**: The tab marker and ⌥⌘U agree on every pane in `app.attention.dom.test.tsx`'s cases.

## State on 2026-11-14

US4 is built with no new command: `NotificationPrefs.program` (off, and off for a stored row without the field), `macos::notify::program` (`TITLE`, `QUIET_FOR`, `FIELD_CHARS`, `should_notify_program`, `clean`, `banner`), `notify_program` in `commands.rs`, `pane://focus-request`, the rail prefix "A program in a pane: …", the fourth switch in Settings, and FR-007's three comments. `Osc99Accumulator` is `pub(crate)`. Each of the five policy tests and the DOM tests was made to fail by breaking the code, then restored.

Where it does less than the stories say, because the host does not know it:
- **AS2 and AS4** (built 2026-12-10, #151; tasks.md T011 and T013 say how). As of this date, the host was told neither a pane's tab and number nor the profile it was launched from (`pty_spawn` receives neither). The body begins "From a pane in Tervin. Clicking this goes to that pane." and never names an SSH profile. Sending both means extending `SpawnRequest` and every attach path.
- **The focused pane.** The host cannot see which pane has the keyboard, so a banner is withheld when any Tervin window is focused, the quick terminal's included, and raised otherwise.

**Not observed:** a real banner, a click on one, macOS's grouping. A test binary has no bundle and posts nothing. The capability row `notify_program` is `Partial` and says so.

US2 and US3 are built, UI only. A tab holding a waiting Thread draws `[?]` in amber and says "A Thread in this tab is waiting on you"; with a bell as well it draws `[!]` and the sentence names both (`App.tsx`, `strings.ts`). The waiting ring is dashed where the focused ring is solid, and "waiting on you" joins the pane's spoken name through a `hidden` span while it waits (`PaneTree.tsx`, `base.css`). Tests are the three under "a Thread waiting on you in a pane" in `ui/src/app.attention.dom.test.tsx`, not the two files the stories name; each was seen failing with the code broken.

**Not checked for US3:** the row count staying the same. jsdom lays nothing out, so the claim rests on an outline taking no room. Nobody has looked at the dashed ring on screen or heard the name read.

## Decisions for the owner

- The `[?]` glyph, the two sentences and the dashed ring were chosen without you; each changes in one place.
- US4 reverses a decision the code states three times. It is opt-in and off by default; say no and US4 is dropped with the rest standing.
- The sentence for a tab holding a waiting Thread (US2).
- The shape of the non-colour mark (US3): a glyph in the pane's existing head, or a second stroke.
