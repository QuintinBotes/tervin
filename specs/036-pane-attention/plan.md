# Implementation Plan: A pane that wants you says so, and a program's notification may reach macOS when the person asks

**Branch**: built in `5a8bd6d` ("Wave 0: attention, quick terminal, preview, ...", 2026-11-15), now in
`origin/v3-p4-models`; this file written on `wave-0-plans-034-036` at `e902fd54` | **Date**:
2026-11-19, after the code | **Spec**: [spec.md](spec.md)

**Input**: `specs/036-pane-attention/spec.md`; the plan reviewed before the code,
`docs/superpowers/plans/2026-11-14-attention-quick-browser.md` (units A and B, "Revision 2"
findings 5 to 7, and "Round 2, and what unit A became"); issues #137, #151 and #204;
`docs/superpowers/TODO.md` ("The ring does not paint"); the tree at `e902fd54`.

## What this file is

Retrospective. The four stories were built on 2026-11-14 and committed in `5a8bd6d`; spec 039
(`c474b93`) added a third source of "wants you", and spec 048 redrew the tab marker and moved the
stylesheet. This plan says what the tree holds now and where. It plans no new work; `tasks.md`
holds one line per scenario, requirement and success criterion.

## Summary, as built

A program's OSC 9, OSC 99 or OSC 777 notification (spec 029 US7) marks the pane it came from.
`paneWantsYou` decides whether a pane wants the person: a bell or notification, a Thread in it
waiting on the person, or (since spec 039) a program reporting it is blocked. The ring on the pane,
⌥⌘U (`pane.focus.waiting`) and spec 050's menu item act on that decision; the tab marker states the
same three clauses itself, because it has to say which one. A waiting pane's spoken name says it
is waiting. A program's notification can become a macOS banner only when the person turns on a
fourth switch, `NotificationPrefs.program`, off by default; the banner's title is Tervin's fixed
sentence, it carries no buttons, at most one per pane in ten seconds, and a click on it puts the
keyboard in the pane through `pane://focus-request`. No new Tauri command.

What has not been seen: the ring painting (it does not, #204), a real banner, a click on one, and
the spoken name read aloud.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript (React 19).

**Primary Dependencies**: none new.

**Storage**: `NotificationPrefs` gains `program`, stored with the other three switches in the
existing `notifications.enabled` settings row; a row written before the field existed reads as off
(`#[serde(default)]`). No SQLite schema change.

**Testing**: the policy and banner text in `crates/tervin-app/tests/notification_policy.rs`; the
parser through a real PTY in `crates/terminal-core/tests/pty_roundtrip.rs`; DOM tests in
`ui/src/app.attention.dom.test.tsx` and `ui/src/surfaces/settings/settings.notifyprogram.dom.test.tsx`.
No test posts a banner: a test binary has no application bundle, and macOS gives such a process no
notification centre.

**Target Platform**: macOS.

## Stories to modules

| Story | Where it is built |
|---|---|
| US1 The pane that wants you is ringed, and one chord goes there | `crates/terminal-core/src/signals.rs` (OSC 9 and 99 as `ShellSignal::Notification`, `Osc99Accumulator`, owned by `ChunkAssembler` in `pty.rs`); the `pane://notification` listener in `ui/src/App.tsx` (backend id through `paneIdForBackendPane`, then `markPaneBell`); `paneWantsYou` and `nextPaneWantingYou` in `ui/src/lib/store.ts`; `data-wants-you` in `ui/src/components/PaneTree.tsx`; the rule `[data-pane][data-wants-you]` in `ui/src/design/tervin/app.css`; `pane.focus.waiting`, ⌥⌘U, in `ui/src/lib/keymap.ts` |
| US2 The tab says the same thing the chord acts on | the tab marker in `ui/src/App.tsx` (`anyBell`, `anyThreadWaiting`, and spec 039's `anyProgramBlocked`); the sentences in `ui/src/lib/strings.ts` |
| US3 The ring is not told apart by colour alone | a dashed waiting ring against the solid focus ring (`tervin/app.css`); a `hidden` span joined to the pane's `aria-labelledby` while it waits (`PaneTree.tsx`) |
| US4 A program's notification as a macOS banner, opt-in | `macos::notify::program` in `crates/tervin-app/src/macos.rs` (`TITLE`, `PROVENANCE`, `QUIET_FOR`, `FIELD_CHARS`, `should_notify_program`, `clean`, `banner`, `pane_from_notification_id`); `NotificationPrefs.program`; `notify_program` and `PANE_FOCUS_REQUEST_EVENT` in `commands.rs`; the program arm of `commands::answer_from_banner` and its emit in `lib.rs`; the `pane://focus-request` listener and the rail's prefix in `App.tsx`; the fourth switch in `ui/src/surfaces/settings/macos.tsx`; the capability row `notify_program` (`Partial`) |

## Protected areas

| Area | Touched? | Where the review is |
|---|---|---|
| IPC command surface in `tervin-app` | No new command. The existing `notification_settings_save` carries one more field, `program`. `pane://focus-request` is a new emitted event, not a command. | The plan, unit B and revision 2 (findings 6 and 7): **B GO** in round 2. |
| Rules engine policy, approvals, audit | Not the rules engine. Next to it: `commands::answer_from_banner`, which turns a banner response into an approval answer, gained an arm, read before the approval categories, that turns a program banner's click into `BannerAnswer::FocusPane` and decides nothing. | Planned in unit B ("the responder gains a branch"), GO. No review of the built arm is on record, and it has no test of its own. |
| The ledger's seal | No | |
| SQLite schema in `block-engine` | No | |
| Shell-integration hooks | No. The notifications come from programs, not the shell hooks. | |

Unit A was NO-GO in round 2 on one P2, that the tab marker read only `pane.bell`. US2 is the
answer to it. No round 3 is on record for unit A or for the built US2 and US3.

## What the spec says that the tree does differently

- **The ring does not paint.** Seen on 2026-11-16 in spec 039's real-window run: the outline on
  `[data-pane]` is covered by the pane's opaque `.terminal-surface` (#204, open;
  `docs/superpowers/TODO.md`). The rule now lives in `ui/src/design/tervin/app.css`, not
  `ui/src/design/base.css` as the spec says; it has not been photographed since spec 048 moved it.
- **The tab marker states the clauses of `paneWantsYou` rather than calling it**, because it must
  say which source it is (spec 039 plan.md, finding 4). FR-001's "one derivation" holds for the
  ring, the chord and the menu item; for the tab it is held by tests that the two agree.
- **The waiting tab's glyph is a pause icon, not `[?]`.** Spec 048 drew it from
  `design/screens/Approval.html`; the sentence is the spec's, and the tab's label adds " · waiting".
- **US2 and US3's tests are in `ui/src/app.attention.dom.test.tsx`**, not in
  `app.zones.dom.test.tsx` and `accessibility.dom.test.tsx` as the stories name; the spec's foot
  records it. The two named tests do not exist.
- **US4 AS2 and AS4 were not built here** (they were on 2026-12-10, #151). The host was told neither the pane's tab and number nor the SSH
  profile it was launched from, so the banner body began "From a pane in Tervin. Clicking this
  goes to that pane." and named no profile.
- **The banner is withheld while any Tervin window has focus**, the quick terminal's included,
  because the host cannot see which pane has the keyboard.
- **The handover of 2026-11-19 lists the program banner as observed through spec 039 T046 (#207).**
  #207 and spec 039's foot record no banner, and spec 039 raises none by design. This file does not
  count it as observed.
- The Context section's line numbers are `c1a352a`'s; FR-007's comment in `macos.rs` is now in the
  `notify` module's header, near line 1760.

## What could not be found

- A test of `answer_from_banner`'s program arm, or of the `pane://focus-request` emit in `lib.rs`.
  The pane id's round trip through the notification id and the window's listener are tested; the
  three lines between them are not.
- A test that drives a notification from a real PTY through the host's `NotificationRequested` arm
  to `notify_program`. SC-001 rests on the PTY test and the policy test separately.
- Any record of the dashed ring or the spoken name being seen or heard.

## Source files

```text
crates/terminal-core/src/signals.rs, src/pty.rs, tests/pty_roundtrip.rs   # OSC 9, 99 and 777 (spec 029 US7)
crates/tervin-app/
├── src/macos.rs                 # notify::program, NotificationPrefs.program, the notify_program row
├── src/commands.rs              # notify_program, PANE_FOCUS_REQUEST_EVENT, answer_from_banner's program arm
├── src/lib.rs                   # BannerAnswer::FocusPane emits pane://focus-request
└── tests/notification_policy.rs

ui/src/
├── App.tsx                      # pane://notification, pane://focus-request, the tab marker, the rail prefix
├── lib/store.ts                 # paneWantsYou, nextPaneWantingYou, markPaneBell
├── lib/keymap.ts                # pane.focus.waiting, mod+alt+u
├── lib/strings.ts               # the sentences
├── components/PaneTree.tsx      # data-wants-you, the spoken name
├── design/tervin/app.css        # the dashed ring
├── surfaces/settings/macos.tsx  # the fourth switch
├── app.attention.dom.test.tsx
└── surfaces/settings/settings.notifyprogram.dom.test.tsx
```
