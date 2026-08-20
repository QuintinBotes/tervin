# Documentation drift since the gap programme

Written 2026-08-20 against the tree at `f770a11`. Audience: whoever runs slices 33.2,
33.3 and 33.4, who should be able to fix every entry here without re-deriving it.

The last two documentation passes — `docs/v1/specs/12-docs-truth.md` and
`docs/v1/specs/24-docs-describe-what-exists.md` — made the documentation true as of
`4dabba7` (2026-08-17). Thirty-one commits have landed since. Six of them shipped
user-facing surfaces: `128038b` (plans, handoff, reasoning, subagents), `0061d52` (file
explorer, notification rows), `7ef6a49` (update check, man page, completions, guarded
npm publish), `3b94b1c` (tmux control mode, OSC 9;4, keybinding depth, scrollback
control, `.terminal` import, Unicode picker, theme from an image), `ed3411f`
(`tervin ctl`, AppleScript, Universal Input decided, SSH forwarding), and `cbed970`
(zellij verbs and layout import). Twenty-seven findings follow — twenty-six from the
read below, and D-27, which the guard 33.2 built found afterwards in a document this
survey had only grepped.

## How to read a finding

Each carries four things, and a finding missing any of them is not one:

- **The claim** — the sentence as written, or the absence, quoted or located exactly.
- **Where** — `file:line` at `f770a11`. A line number is a snapshot; the quoted text is
  the thing to search for if the file has moved under you.
- **Staled by** — the commit that made it false. For an absence, the commit that shipped
  the thing the document does not name. Where a defect predates the programme and was
  merely *repeated* by a later commit, both are given, because "this is not new" is what
  argues for the guard rather than the correction.
- **Fixed by** — the slice of `docs/v1/specs/33-docs-sweep.md` that owns it. Every
  finding here is claimed; nothing is left to a reader's judgement about who should do it.

Three markers are used. **[ABSENCE]** is a document that does not name something that
ships — a silence, which the honesty rule treats as a defect rather than as neutral.
**[FALSE]** is a sentence that states something the tree contradicts. **[UNSOUND]** is a
sentence that is still true and whose stated reason is not.

---

## 1. `README.md` — five things a stranger cannot find

The README is the only document with a machine check for *coverage*
(`ui/src/lib/docs.readme.test.ts`), and it stayed green through all five of these. See
finding D-26 for why.

**D-01 · The file explorer is not in the README. [ABSENCE]**
- The claim: `grep -ci explorer README.md` returns 0. The README's feature sections run
  from `README.md:71` to `README.md:550` and the explorer is in none of them, while
  `docs/DESIGN.md:571` counts its width into the layout budget and `docs/MANUAL-TEST.md`
  gives it a whole section at `docs/MANUAL-TEST.md:1548`.
- Where: `README.md` — the gap is between `## Seven surfaces, on ⌘1 to ⌘7`
  (`README.md:176`) and `## Tabs and panes` (`README.md:209`).
- Staled by: `0061d52`.
- Fixed by: **33.2**.

**D-02 · Seven power-terminal surfaces are not in the README. [ABSENCE]**
- The claim: `grep -ci` over `README.md` returns 0 for each of `Unicode`, `9;4`,
  `control mode`, `send-text`, `.terminal`, and returns nothing about a scrollback
  control in Settings or a theme built from an image. All seven ship: tmux control mode
  (`docs/MANUAL-TEST.md:1081`), OSC 9;4 progress (`docs/MANUAL-TEST.md:1050`,
  `ui/src/components/BlocksPanel.tsx:1201`), keybinding sequences and parameterized
  actions and send-text, the Unicode picker (`ui/src/components/UnicodePicker.tsx`), the
  scrollback control, `.terminal` import, and theme-from-an-image.
- Where: `README.md` — `## Every binding is editable, and ⌘/ prints the ones that work`
  (`README.md:258`) and `## Themes, terminal profiles, and a hotkey the OS answered`
  (`README.md:275`) are the two sections that would have grown and did not.
- Staled by: `3b94b1c`.
- Fixed by: **33.2**.

**D-03 · The automation surfaces are not in the README. [ABSENCE]**
- The claim: `grep -ci` over `README.md` returns 0 for `tervin ctl`, `AppleScript` and
  `Universal Input`. All three ship and are documented one layer in — `tervin ctl` at
  `docs/AGENTS.md:542`, AppleScript at `docs/MANUAL-TEST.md:3649`, the Universal Input
  decision in `docs/UNIVERSAL-INPUT.md`. SSH port forwarding is likewise absent from
  `## Blocks over SSH and inside nested shells` (`README.md:300`).
- Where: `README.md` — `## macOS integration` (`README.md:526`) is where the AppleScript
  and `ctl` paragraphs belong.
- Staled by: `ed3411f`.
- Fixed by: **33.2**.

**D-04 · The update check appears in the README only as a privacy sentence. [ABSENCE]**
- The claim: `README.md:117` — "The update check is the one call in that enumeration
  whose destination Tervin chose rather than you, and it ships off". That sentence is
  correct and it is inside `## The one promise`, the privacy section. It is the only
  mention: `grep -ni 'update\|upgrade' README.md` returns three lines, of which one is
  about the Homebrew cask being updated at release time and one is this. A reader
  looking for "does this thing tell me when a new version exists" finds a disclosure
  about an outbound call and no feature.
- Where: `README.md:117`; the missing paragraph belongs under `## Installing`
  (`README.md:551`), beside the routes it is about.
- Staled by: `7ef6a49`.
- Fixed by: **33.2**.

**D-05 · The README's Documentation list names seven documents and the tree has thirteen. [ABSENCE]**
- The claim: `README.md:764`–`README.md:779` lists ARCHITECTURE, DESIGN, CONTRIBUTING,
  AGENTS, PERFORMANCE, SECURITY and COMPETITIVE-SPEC. `docs/COMPONENTS.md`,
  `docs/INDICATION.md`, `docs/TESTING.md`, `docs/MANUAL-TEST.md`, `docs/HANDOFF.md`,
  `docs/EXTENSIBILITY.md` and `docs/UNIVERSAL-INPUT.md` are not in it. The last two are
  the acute case and are finding D-25.
- Where: `README.md:764`.
- Staled by: `ed3411f` for the two new documents; the older five have been missing since
  the list was written, which is the "not new" half of the argument for a guard.
- Fixed by: **33.2**.

---

## 2. `CHANGELOG.md` — four spec-loads of work with no entry under Unreleased

`## Unreleased` runs from `CHANGELOG.md:6` and its headings are the ledger. Four of spec
30's five outputs *are* already there and are correct — `### The npm publish is one
guarded command` (`CHANGELOG.md:56`), `### The binary documents itself: tervin(1) and
shell completions` (`CHANGELOG.md:76`), `### The Homebrew formula route was run as a
route, and it found two things` (`CHANGELOG.md:92`), `### A release starts when the
version changes, not when a build passes` (`CHANGELOG.md:114`) — and so is spec 35's
(`CHANGELOG.md:7`) and spec 28's (`CHANGELOG.md:486`). What follows is what is missing.

**D-06 · No entry for the file explorer or the notification rows. [ABSENCE]**
- The claim: no heading under `## Unreleased` names the explorer, and none names the
  Notification Center rows that stopped saying *Partly*.
- Where: `CHANGELOG.md:6` onward.
- Staled by: `0061d52`.
- Fixed by: **33.3**.

**D-07 · No entry for the update check. [ABSENCE]**
- The claim: the four spec-30 entries above cover distribution and documentation; none
  covers the check itself, which is the one output of that spec a user of the next build
  can see and consent to. `grep -n 'update check' CHANGELOG.md` returns nothing.
- Where: `CHANGELOG.md:56`–`CHANGELOG.md:130`, where its siblings are.
- Staled by: `7ef6a49`.
- Fixed by: **33.3**.

**D-08 · No entry for anything in the power-terminal spec. [ABSENCE]**
- The claim: nothing under `## Unreleased` names tmux control mode, OSC 9;4 progress,
  keybinding sequences or parameterized actions, the scrollback control, `.terminal`
  import, the Unicode picker, or theme-from-an-image.
- Where: `CHANGELOG.md:6` onward.
- Staled by: `3b94b1c`.
- Fixed by: **33.3**.

**D-09 · No entry for anything in the automation spec. [ABSENCE]**
- The claim: nothing names `tervin ctl`, the AppleScript verbs, Blocks proven over a
  real sshd, SSH forwarding, the memory measurement, or the plugin question being
  closed.
- Where: `CHANGELOG.md:6` onward.
- Staled by: `ed3411f`.
- Fixed by: **33.3**.

---

## 3. `docs/ARCHITECTURE.md` — the event count, twice, and a name no document has

**D-10 · "the 27 event names". [FALSE]**
- The claim: `docs/ARCHITECTURE.md:31` — "Everything shared, the 27 event names,
  `Tier`, `CapabilityLevel`, `RiskAssessment`, lives there". `EventPayload::kind()` at
  `crates/tervin-core/src/events.rs:544` has 32 arms and 32 distinct wire names.
- Where: `docs/ARCHITECTURE.md:31`.
- Staled by: `128038b` (`reasoning.progress`) and `d56da0f` (`subagent.progress`,
  `subagent.finished`). `d56da0f` predates `4dabba7`, so two of the three were already
  wrong when the last truth pass ran and it did not catch them — which is the case for
  making this a measured number rather than a typed one.
- Fixed by: **33.2**.

**D-11 · "Two events exist beyond the specified 27". [FALSE]**
- The claim: `docs/ARCHITECTURE.md:53` — "Two events exist beyond the specified 27.
  `thread.state` … and `runtime.unclassified`". There are five: `thread.state`,
  `runtime.unclassified`, `reasoning.progress`, `subagent.progress` and
  `subagent.finished`. The paragraph goes on to explain, correctly, that
  `runtime.unclassified` was filtered out of the timeline and that this is how "subagent
  `task_progress` stayed invisible" (`docs/ARCHITECTURE.md:59`) — so the document
  narrates the fix for subagents two sentences after asserting a count that excludes the
  events the fix added.
- Where: `docs/ARCHITECTURE.md:53`.
- Staled by: `128038b`, `d56da0f`.
- Fixed by: **33.2**.

**D-12 · `reasoning.progress` is named in no document at all. [ABSENCE]**
- The claim: `grep -rn 'reasoning.progress' docs/` returns nothing. It is an event the
  vocabulary carries, it is deliberately excluded from `is_notable` for a reason worth
  writing down — `crates/tervin-core/src/events.rs:585` calls it "a heartbeat — hundreds
  a turn in an ordinary session" — and the vocabulary section of ARCHITECTURE is where a
  reader would look for that and find nothing.
- Where: `docs/ARCHITECTURE.md:36` (`## The event vocabulary is the product`).
- Staled by: `128038b`.
- Fixed by: **33.2**.

**D-13 · A Rust doc comment carries the same stale count. [FALSE]**
- The claim: `crates/agent-runtime/src/handoff.rs:10` — "Every Thread, whichever agent
  produced it, is the same 27 events."
- Where: `crates/agent-runtime/src/handoff.rs:10`.
- Staled by: `128038b`, `d56da0f`.
- Fixed by: **33.2**. Recorded here because a guard that reads only `*.md` would leave
  it, and because it is the second copy of one number — the thing the vocabulary lives in
  `tervin-core` to prevent.

---

## 4. `docs/INDICATION.md` — a refusal that survives, and a reason that does not

**D-14 · "neither producer can be asked how far through it is". [UNSOUND]**
- The claim: `docs/INDICATION.md:401`, the timers table's `AgentDeck`, `BlocksPanel` row
  — "a running task or Block has no progress to report, so what ticks is how long it has
  been going. Deliberately not a bar or a spinner: neither producer can be asked how far
  through it is, and both would claim otherwise." `BlocksPanel` now draws a percentage:
  `ui/src/components/BlocksPanel.tsx:391` renders `progressLabel(pane.progress)` and
  `ui/src/components/BlocksPanel.tsx:1204` returns `${progress.percent}%`. The producer
  was not asked — it volunteered, over OSC 9;4 — which is a different fact and makes the
  clause false as written.
- Where: `docs/INDICATION.md:401`.
- Staled by: `3b94b1c`.
- Fixed by: **33.2**. The correction is not "a bar is now allowed": the code is careful
  that the number is the *program's* claim about *the pane*, not Tervin's about a Block,
  and `ui/src/components/BlocksPanel.tsx:388` says so in a comment. What has to change is
  the reason.

**D-15 · "No progress bar, anywhere. … Nothing Tervin runs can be asked how far through it is". [UNSOUND]**
- The claim: `docs/INDICATION.md:427`, in the section headed "What this sweep decided
  not to indicate" — "**No progress bar, anywhere.** Not for a background task, not for a
  Block, not for an agent turn. Nothing Tervin runs can be asked how far through it is,
  and a bar is a claim that it can. Elapsed time is what is true, and it is what is
  drawn." The refusal is intact — no bar is drawn — but "nothing can be asked" is now
  false for a program speaking OSC 9;4, and "elapsed time is what is true" is no longer
  the only true thing on that row.
- Where: `docs/INDICATION.md:427`.
- Staled by: `3b94b1c`.
- Fixed by: **33.2**. This one matters more than its size: the section exists so "the
  next sweep does not 'fix' them" (`docs/INDICATION.md:412`), and a refusal defended by a
  reason that has stopped being true is a refusal somebody will overturn on the first
  correct objection. `crates/tervin-core/src/tasks.rs` still has no denominator to draw
  from, and `progress_is_a_count_that_no_bar_can_be_drawn_from` still holds that on the
  wire format — so the rewritten paragraph has a stronger argument available than the one
  it currently makes.

---

## 5. `docs/HANDOFF.md` — the count and the tail

**D-16 · "Twenty-seven of its twenty-nine entries have run." [FALSE]**
- The claim: `docs/HANDOFF.md:23`. `docs/v1/ORDER.json` holds 35 entries. Thirty-three
  have run; the two that have not are `33-docs-sweep.md` and `34-security-review.md`,
  which are this spec and the one after it. The sentence continues "The last three of
  those were … `13-security-sweep.md` (25th, `33d0dd4`), `25-install-routes.md` (26th)
  and `27-local-runtimes.md` (27th)", which is now eight specs behind.
- Where: `docs/HANDOFF.md:23`–`docs/HANDOFF.md:27`.
- Staled by: `128038b`, `0061d52`, `7ef6a49`, `3b94b1c`, `ed3411f`, `cbed970` — six
  commits, each of which moved the count by one and none of which touched this line.
- Fixed by: **33.2**.

**D-17 · "The tail of `ORDER.json` is what has not run", naming three specs that have. [FALSE]**
- The claim: `docs/HANDOFF.md:29` — "**The tail of `ORDER.json` is what has not run**,
  and none of it came from the original plan. `specs/30-reach.md`,
  `specs/31-power-terminal.md` and `specs/32-automation.md` … were written on 2026-08-19
  from the competitive review's own priority list". All three ran: `7ef6a49`, `3b94b1c`,
  `ed3411f`. `35-zellij.md`, which the tail does not mention at all, also ran
  (`2b886e6`, `cbed970`), and it sits between 32 and 33 in `ORDER.json` rather than at
  the end, which is worth saying because a reader who assumes filename order will get the
  sequence wrong.
- Where: `docs/HANDOFF.md:29`–`docs/HANDOFF.md:41`.
- Staled by: `7ef6a49`, `3b94b1c`, `ed3411f`, `cbed970`.
- Fixed by: **33.2**.

---

## 6. `docs/TESTING.md` — six real-thing lanes the suite has and the document does not

**D-18 · `docs/TESTING.md` §2 names none of the six new integration lanes. [ABSENCE]**
- The claim: `## 2. The automated suite` begins at `docs/TESTING.md:44` and is the
  document's account of what the tests actually exercise. `grep -c` over the whole file
  returns 0 for each of `tmux_control`, `external_control`, `update_check`,
  `scripting_dictionary`, `real_ssh` and `man_and_completions`. All six exist:
  `crates/session-manager/tests/tmux_control.rs`,
  `crates/tervin-app/tests/external_control.rs`,
  `crates/tervin-app/tests/update_check.rs`,
  `crates/tervin-app/tests/scripting_dictionary.rs`,
  `crates/session-manager/tests/real_ssh.rs`,
  `crates/tervin-app/tests/man_and_completions.rs`. These are exactly the lanes the
  testing standard is proudest of — a real sshd, a real control-mode stream, a real
  socket — and the document that exists to say what is proven does not know they are
  there.
- Where: `docs/TESTING.md:44`.
- Staled by: `7ef6a49` (`update_check.rs`, `man_and_completions.rs`), `3b94b1c`
  (`tmux_control.rs`), `ed3411f` (`external_control.rs`, `scripting_dictionary.rs`,
  `real_ssh.rs`).
- Fixed by: **33.2**. Counts in that document follow the spec's own rule: measured or
  read from `test-counts.json`, never typed.

---

## 7. `docs/COMPONENTS.md` — an eleventh dialog outside the set that proves the rule

**D-19 · "the one surface every dialog in the product draws", proven against ten of eleven. [UNSOUND]**
- The claim: `docs/COMPONENTS.md:28`–`docs/COMPONENTS.md:31` — "The overlay has a pair
  of its own, because it is the one surface every dialog in the product draws:
  `ui/src/design/overlays.test.ts` walks the sources and the stylesheet, and
  `ui/src/components/overlays.dom.test.tsx` mounts ten dialogs under each chrome". The
  count of ten is accurate — `OVERLAYS` in that file has exactly ten entries — and
  `ui/src/components/UnicodePicker.tsx:68` is an eleventh `.overlay-surface` dialog that
  is not among them. The sentence's *claim* is about every dialog; its *evidence* stops
  at the set enumerated before the picker existed.
- Where: `docs/COMPONENTS.md:28`; the set is
  `ui/src/components/overlays.dom.test.tsx` (`OVERLAYS`).
- Staled by: `3b94b1c`.
- Fixed by: **33.2**. The cheap fix is a sentence; the right fix is adding the picker to
  `OVERLAYS` and letting the number move with it, since a hand-maintained list of
  dialogs is the same defect as a hand-maintained list of surfaces that `SURFACES`
  exists to prevent.

---

## 8. `docs/MANUAL-TEST.md` — four boxes, and no way through the book

The manual pass is in better shape than the spec assumed. It already has sections for
tmux control mode (`docs/MANUAL-TEST.md:1081`), OSC 9;4 (`:1050`), the zellij layout
import (`:1115`), the zellij verbs (`:1162`), the file explorer (`:1548`), subagents
(`:2645`), driving Tervin from outside (`:2800`), AppleScript (`:3649`), and the
`.terminal` and SSH-forwarding checks inside their own sections. What follows is what is
genuinely missing.

**D-20 · Four human-observable behaviours have no box. [ABSENCE]**
- The claim, measured over the whole file: `Unicode` returns 0, so the picker has no
  box; `scrollback lines`/`scrollback limit` returns 0, so the Settings scrollback
  control has no box; `Universal Input`/`composer route` returns 0, so the two explicit
  composer routes have no box; and `grep -ni update` returns three lines, all about
  Homebrew or `NSUpdateDynamicServices`, so the update check's consent and its sentence
  have no box. The update check is the one of the four that a person must exercise by
  hand, since the whole point is that nothing calls out until they turn it on.
- Where: `docs/MANUAL-TEST.md` — natural homes are section 1e for the picker, 9d for
  scrollback, 6 for the composer route, and a new section under 11.
- Staled by: `7ef6a49` (update check), `3b94b1c` (picker, scrollback control),
  `ed3411f` (composer routes).
- Fixed by: **33.4**.

**D-21 · The document has 78 sections and no ordered walkthrough. [ABSENCE]**
- The claim: `grep -c '^## ' docs/MANUAL-TEST.md` returns 78, running `0` to `11` with
  lettered sub-passes, and `## Before you start` (`docs/MANUAL-TEST.md:94`) tells a
  reader what to have ready but not what order to do it in. Several sections depend on
  state an earlier one creates: section 0 wants a profile that has never run Tervin,
  section 10d wants the daemon started before any pane is opened, and sections 9g, 9m
  and 9n want a built `.app` because no test can reach a notification, a menu bar
  extra or an AppleScript verb. Nothing says so, so the order has to be re-derived by
  whoever sits down with it.
- Where: `docs/MANUAL-TEST.md:94`.
- Staled by: nothing — this has never existed, and spec 33.4 is where it was asked for.
  Recorded as an absence rather than as drift so that 33.4 is not read as optional.
- Fixed by: **33.4**.

---

## 9. `docs/v1/research/competitive-review.md` — a gap list with no status markers

The review is a dated research artefact and should not be rewritten into a different
document; what it needs is a status pass appended to it, in its own terms. Both of its
gap lists are in the present tense with no marker on any row.

**D-22 · The five most important gaps: four of five are closed or partly closed. [FALSE]**
- The claim: `docs/v1/research/competitive-review.md:64`, "The five most important real
  gaps, across all ten". Row 1, "**No update mechanism of any kind.**" — closed by
  `7ef6a49`, in the form the honesty rule permits: a check that is off by default and
  downloads nothing. Row 2, "**Distribution does not actually work yet.**" — partly
  closed by `7ef6a49` and `1e7d9c2`; the npm publish is one guarded command and the
  Homebrew route was run, and the package is still unpublished, so this row wants a
  narrowing rather than a strike-through. Row 3, "**tmux control mode.**" — stage one
  closed by `3b94b1c`. Row 4, "**No external scripting or remote-control surface.**" —
  closed by `ed3411f`, and closed in the gated form the row itself asked for. Row 5,
  "**Platform reach.**" — open, unchanged, still a deferral rather than a refusal.
- Where: `docs/v1/research/competitive-review.md:66`–`:86`.
- Staled by: `7ef6a49`, `1e7d9c2`, `3b94b1c`, `ed3411f`.
- Fixed by: **33.2**.

**D-23 · The fifteen-item list in §3: twelve rows have moved. [FALSE]**
- The claim: `docs/v1/research/competitive-review.md:444`, "What is actually missing".
  Reading the rows against the tree at `f770a11`:

  | Row | Line | Status now | Commit |
  |---|---|---|---|
  | 1. An update mechanism | `:448` | closed, off by default | `7ef6a49` |
  | 2. Working distribution | `:451` | partly closed; npm still unpublished | `7ef6a49`, `1e7d9c2` |
  | 3. tmux control mode | `:454` | stage one closed | `3b94b1c` |
  | 4. External scripting surface | `:456` | closed, gated | `ed3411f` |
  | 5. Platform reach | `:459` | open | — |
  | 6. Blocks over SSH against a real host | `:461` | closed | `ed3411f` |
  | 7. Universal Input | `:463` | closed differently, and the decision is on record | `ed3411f` |
  | 8. Memory footprint | `:465` | measured; permanent by the renderer refusal | `ed3411f` |
  | 9. Keybinding depth | `:468` | partly closed | `3b94b1c` |
  | 10. Plugin/extension API | `:471` | closed as a refusal, with the reasoning written down | `ed3411f` |
  | 11. SSH client depth | `:473` | partly closed (forwarding) | `ed3411f` |
  | 12. Scripting the app from macOS | `:476` | closed | `ed3411f` |
  | 13. OSC 9;4 progress | `:479` | closed | `3b94b1c` |
  | 14. Embeddable engine | `:481` | open, and refused in effect | — |
  | 15. Minor: man pages, completions, unicode picker, theme generation, `.terminal` import, telnet, portable mode | `:483` | five of seven closed; telnet and portable mode open | `7ef6a49`, `3b94b1c` |

  Rows 7, 8 and 10 are the ones to be careful with: each was closed by a *decision*
  rather than by a feature, and writing "closed" against them without the qualifier is
  exactly the fake parity the review was written to prevent.
- Where: `docs/v1/research/competitive-review.md:444`–`:484`.
- Staled by: `7ef6a49`, `1e7d9c2`, `3b94b1c`, `ed3411f`.
- Fixed by: **33.2**.

---

## 10. Chord spelling, across seven files

**D-24 · Twenty-three chords are written in an order the product does not print. [FALSE]**
- The claim: `formatChord` (`ui/src/lib/keymap.ts:1588`) pushes modifiers in a fixed
  order at `ui/src/lib/keymap.ts:1606`–`:1609` — control, alt, shift, then command — so
  every chord the interface prints ends in the command glyph. The keyboard reference sheet, the palette rows, the hint bar
  and Settings all read from it. Twenty-three chords in the documentation are written the
  other way round, so the document names a chord that appears nowhere on screen in that
  form. The reversed spelling and the shipped spelling, by file:

  | File and lines | Written | Printed |
  |---|---|---|
  | `docs/DESIGN.md:600`, `:601`, `:611`, `:616` | `⌘⇧E`, `⌘⇧P`, `⌘⇧A`, `⌘⇧P` | `⇧⌘E`, `⇧⌘P`, `⇧⌘A`, `⇧⌘P` |
  | `docs/MANUAL-TEST.md:57`, `:1367`, `:2863`, `:3412`, `:4498` | `⌘⇧S`, `⌘⇧O`, `⌘⇧I`, `⌘⇧V`, `⌘⇧W` | `⇧⌘S`, `⇧⌘O`, `⇧⌘I`, `⇧⌘V`, `⇧⌘W` |
  | `docs/MANUAL-TEST.md:503`, `:4502` (two each) | `⌘⌥←`, `⌘⌥→` | `⌥⌘←`, `⌥⌘→` |
  | `docs/TESTING.md:1792`, `:1938` | `⌘⇧S`, `⌘⇧O` | `⇧⌘S`, `⇧⌘O` |
  | `docs/COMPETITIVE-SPEC.md:1220` | `⌘⇧S` | `⇧⌘S` |
  | `CHANGELOG.md:151` (two), `:1187`, `:1308` | `⌘⌥←`, `⌘⌥→`, `⌘⇧S`, `⌘⇧O` | `⌥⌘←`, `⌥⌘→`, `⇧⌘S`, `⇧⌘O` |
  | `docs/v1/specs/01-terminal-hygiene.md:53` | `⌘⌥←/→` | `⌥⌘←/→` |
  | `docs/v1/specs/08-input-parity.md:25`, `:51` | `⌘⇧Space`, `⌘⇧S` | `⇧⌘Space`, `⇧⌘S` |

- Where: as tabulated. `README.md` has none, which is not luck: it is the only document
  with a chord guard.
- Staled by: `formatChord`'s order has been in place since `c9883c1`, the initial commit,
  so most of these were wrong before the gap programme began. `0061d52` is the one that
  matters for this sweep — `docs/DESIGN.md:600` is a *new* row, written on 2026-08-19,
  in the wrong order, into the authoritative design document. A defect that reproduces
  itself into new lines is the definition of a class worth guarding.
- Fixed by: **33.2**.
- **One exclusion, and it is a real one.** `docs/v1/specs/19-onboarding-disclosure.md:30`
  writes `⌘P` and `⌘⇧P` describing *VS Code's* chords in a paragraph about importing VS
  Code settings. That is how VS Code prints them and it is correct as written. Any guard
  33.2 adds has to be able to tell a quoted foreign chord from one of Tervin's own, or it
  will be loosened until it catches nothing — the failure mode `356fedd` already fixed
  once, when the evidence guard had to learn that a competitive brief quotes other
  products' names. **This file is a second exclusion**, of a different kind: a survey of
  a spelling defect necessarily contains the wrong spelling, so a guard must skip
  `docs/v1/research/docs-drift.md` by name and say why.

---

## 11. Two documents nothing points to

**D-25 · `docs/EXTENSIBILITY.md` and `docs/UNIVERSAL-INPUT.md` are reachable from one document. [ABSENCE]**
- The claim: both were written by `ed3411f` and both are decisions rather than features —
  the plugin question closed, and the merged command/prompt box refused with a route
  toggle instead. `grep -rn` over the repository finds `EXTENSIBILITY.md` named in
  `docs/COMPETITIVE-SPEC.md:79`, `:193` and `:1310`, and `UNIVERSAL-INPUT.md` in
  `docs/COMPETITIVE-SPEC.md:103` plus four source comments
  (`ui/src/components/ThreadPanel.tsx:39`, `:88`, `:455`, `ui/src/lib/keymap.ts:274`).
  Neither is in `README.md`'s Documentation list (finding D-05) and neither is in
  `CLAUDE.md`'s Further reading. A refusal nobody can find is a refusal that gets
  re-litigated, which is the one cost these documents exist to avoid.
- Where: `README.md:764`, `CLAUDE.md`'s Further reading section.
- Staled by: `ed3411f`.
- Fixed by: **33.2**.

---

## 12. The recurrence, and why nothing caught any of this

**D-26 · Both documentation guards accept a prose excuse as an answer, permanently. [FALSE]**
- The claim: `SPECS_IN_THE_README` (`ui/src/lib/docs.readme.test.ts:119`) and
  `SPECS_IN_THE_CHANGELOG` (`ui/src/lib/docs.changelog.test.ts:88`) each map a spec
  filename to *either* a `RegExp` the document must match *or* a string saying why it
  carries nothing. The design is sound and the failure is in the second half: a string
  is accepted unconditionally, so once a spec is recorded as "not built" no subsequent
  build can turn the entry red. Four specs then landed against prose values that still
  read as if they had not:
  - `docs/v1/specs/29-explorer-and-notifications.md` — `ui/src/lib/docs.readme.test.ts:171`
    and `ui/src/lib/docs.changelog.test.ts:126`: "written down on 2026-08-18 and not
    built. A README line for it would describe a file explorer nobody can open". Built by
    `0061d52`.
  - `docs/v1/specs/31-power-terminal.md` — `ui/src/lib/docs.readme.test.ts:180` and
    `ui/src/lib/docs.changelog.test.ts:139`: "would describe a tmux control mode nobody
    can attach". Built by `3b94b1c`.
  - `docs/v1/specs/32-automation.md` — `ui/src/lib/docs.readme.test.ts:191` and
    `ui/src/lib/docs.changelog.test.ts:142`: "would describe an external control surface
    nobody can call". Built by `ed3411f`.
  - `docs/v1/specs/30-reach.md` — `ui/src/lib/docs.changelog.test.ts:136` is prose
    ("announces nothing until code lands") for a spec whose four other outputs *do* have
    changelog entries; and `ui/src/lib/docs.readme.test.ts:179` is a regex,
    `/run as a route on 2026-08-19/`, which matches only slice 30.2's Homebrew sentence.
    That one is the subtler defect: a regex narrow enough to be satisfied by one slice
    reads as coverage of the spec.
- Where: `ui/src/lib/docs.readme.test.ts:119`, `ui/src/lib/docs.changelog.test.ts:88`.
- Staled by: `0061d52`, `3b94b1c`, `ed3411f`.
- Fixed by: **33.2** for the mechanism, **33.3** for the four entries. The mechanism is
  the important half. A prose value has to become falsifiable — the obvious shape is to
  make it carry the evidence of not-built, so that it fails when the thing exists, the
  same way `KNOWN_WRONG` in `ui/src/lib/docs.references.test.ts` is asserted to be
  *exactly* the broken set and therefore fails both ways. `36bacb8` shows the current
  design's cost from the other side: spec 35 landed mid-run and somebody had to remember
  to go and tell the guard.

---

## 13. Two chords that reach no handler, and a third that is another product's

Found by 33.2g's scan rather than by the read that produced sections 1-12, which is
recorded here as a limit of the survey rather than as an aside: the Method register below
says `docs/MANUAL-TEST.md` was read by targeted search and that no section was read for
internal accuracy. A guard reading every chord in every document is what found these, and
that is the argument for the guard.

**D-27 · Two chords in `docs/MANUAL-TEST.md` reach no handler at all. [FALSE]**
- The claim, first: `docs/MANUAL-TEST.md:3412` tells the reader to "open the paste picker
  (`⌘⇧V`)". Nothing is bound to that chord in either order. Paste history is
  `mod+shift+h` (`ui/src/lib/keymap.ts:193`) and this same document already presses
  **⇧⌘H** for it at `docs/MANUAL-TEST.md:951`, so the page contradicts itself two
  thousand lines apart — and the box it is in is the `sudo` credential box, one of the
  ones a person is most likely to run.
- The claim, second: `docs/MANUAL-TEST.md:4499` says the keyboard route to a background
  tab is "⌃Tab, or ⌘1…⌘9". Neither reaches a tab. ⌘1 to ⌘7 are the **surfaces**, ⌘8 and
  ⌘9 are bound to nothing, and ⌃Tab is in no row of `DEFAULT_BINDINGS`, so it goes to the
  program in the pane. `ui/src/lib/keymap.ts:675` states the hole in its own words —
  "⌘1–7 belong to the surfaces, so without this no tab has a numbered chord at all" —
  where "this" is `tab.goto`, a parameterized action a user has to bind themselves.
  Nothing focuses a background tab by default, which is the fact the box was written to
  work around and is the fact it should carry.
- A third, smaller: `docs/MANUAL-TEST.md:4519` offers "⌘P-style file search" as the way
  to reach a file. That is an editor's idiom rather than a chord here; Tervin's answer is
  universal search on ⇧⌘F, which indexes the project's paths.
- Where: `docs/MANUAL-TEST.md:3412`, `docs/MANUAL-TEST.md:4499`, `docs/MANUAL-TEST.md:4519`.
- Staled by: nothing. Both were false when they were written. `e5d69f8` added the paste
  picker line and no `mod+shift+v` was in the table that day either; `c918c11` added the
  tab line when the digits ran ⌘1 to ⌘5, all five of them surfaces, and `tab.goto` did
  not exist at all. This is the difference D-24 does not cover: a reversed spelling still
  presses the right keys, and a chord nobody bound presses nothing, so a page of
  instructions quietly stops being runnable in the two places a person would notice last.
- Fixed by: **33.2**, in the same slice as D-24, because the scan that catches one
  catches the other and a document should not be corrected twice.

---

## 14. Checked and found not stale

Recorded so 33.2 does not spend its time re-deriving these. Each was read against the
tree, not assumed.

- **`docs/COMPETITIVE-SPEC.md` §2 and §3 are current on the rows the programme moved.**
  `docs/COMPETITIVE-SPEC.md:103` marks Universal Input "**Closed differently**" and
  points at the decision document; `docs/COMPETITIVE-SPEC.md:529` describes tmux control
  mode as built, and `:1366` says plainly that stage one is what is built and names what
  remains; `:1310` records the plugin decision. Its §5 refusals are unchanged. The
  document was updated by the same commits that closed the gaps, which is why the drift
  landed in the *review* and not in the spec.
- **`docs/AGENTS.md` learned the external control surface.** `docs/AGENTS.md:542`,
  `## Driving Tervin from outside`, is accurate down to the exit codes and the
  `external tool "tervin ctl"` actor. Its capability statements were spot-checked
  against `unsupportedCapabilities` in `ui/src/lib/docs.changelog.test.ts` and nothing
  contradicted. **Not exhaustively read** — see the method note.
- **`docs/DESIGN.md` learned the explorer.** `docs/DESIGN.md:571`, `:575` and `:577`
  count the explorer's width into the layout budget and into the 45-column outcome. Only
  the chord's spelling is wrong (D-24).
- **`docs/COMPONENTS.md`'s "ten dialogs" and "nineteen overlays" are both accurate.**
  `OVERLAYS` has exactly ten entries; the "two of nineteen overlays" sentence at
  `docs/COMPONENTS.md:506` is past-tense about what spec 20 found and is not a live
  count. The `File explorer` row label at `docs/COMPONENTS.md:586` was updated with the
  feature.
- **`docs/HANDOFF.md:40` hedges where the paragraph above it does not.** The sentence
  naming spec 29 as "the file explorer sidebar and the Notification Center rows that
  still read *Partly*" is followed by "Whether either has landed since is `git log`'s
  answer and not this paragraph's" — so that clause is a description of what the spec
  says, not a claim about the tree, and it survives the explorer landing. It is the one
  place in that document where the hedge was written in advance, and it is the pattern
  the two counts in D-16 and D-17 should have followed.
- **`CHANGELOG.md` has entries for specs 28 and 35.** `CHANGELOG.md:486` and
  `CHANGELOG.md:7`. The gap is 29, 31, 32 and the updater half of 30, and nothing else.
- **The `⌘⇧P` at `docs/v1/specs/19-onboarding-disclosure.md:30` is VS Code's, not
  Tervin's**, and is correct as written.
- **No NUL-damaged source files.** The sweep in `CLAUDE.md` was run over all tracked
  `.rs`, `.ts` and `.tsx` files and reported only the two documented non-damage cases.
- **The working tree is clean at `f770a11`**, so every line number here is a line number
  in a committed file. `git diff --stat` is empty; the `git status` shown at the start of
  this session was a stale snapshot.

---

## 15. Method and limits

- **The tree at `f770a11` was read; the app was not run.** Every finding rests on a file
  in the repository, a `git log` entry, or a `grep` over the checkout — never on an
  observed session. Where a finding says a feature "ships", what was observed is the
  code and the test that drives it, not the feature working in a window. `docs/AGENTS.md`
  and `docs/MANUAL-TEST.md` describe several behaviours only a person at the machine can
  confirm, and 33.4 is where that is owed.
- **Commit attribution is by content, not by blame.** Each "staled by" names the commit
  that shipped the contradicting behaviour, found by reading `git log --oneline` between
  `4dabba7` and `f770a11` and matching subjects to features. Two lines were confirmed with
  `git log -L`: `docs/DESIGN.md:600` (`0061d52`) and `ui/src/lib/keymap.ts:1606`
  (`c9883c1`). The rest were not individually blamed, so a "staled by" is the commit that
  made the sentence false and not necessarily the last commit to touch the sentence.
- **Every count in this document was measured at `f770a11`**, and three of them disagree
  with the working notes this survey started from. The reversed-chord occurrences are 4
  in `docs/DESIGN.md`, 9 in `docs/MANUAL-TEST.md`, 2 in `docs/TESTING.md`, 1 in
  `docs/COMPETITIVE-SPEC.md`, 4 in `CHANGELOG.md` and 3 across the specs — 23 in all, not
  the 20 the notes projected across four files. The event-kind count is 32, taken by
  reading `EventPayload::kind()` rather than by counting `=>` arms, which also matches
  `subagent.progress` and `subagent.finished` in the enum above it. `ORDER.json` was
  parsed rather than eyeballed. Where a number here is wrong, it is wrong because the
  measurement was, and the command that took it is stated so it can be re-run.
- **What was read completely:** `README.md`, `CHANGELOG.md`'s `## Unreleased`,
  `docs/ARCHITECTURE.md`'s crate list and event-vocabulary sections, `docs/INDICATION.md`
  §7 and §8, `docs/HANDOFF.md`'s first two sections, `docs/COMPONENTS.md`,
  `docs/v1/research/competitive-review.md` §1 and §3, `docs/v1/ORDER.json`,
  `ui/src/lib/docs.readme.test.ts`, `ui/src/lib/docs.changelog.test.ts`,
  `ui/src/lib/docs.references.test.ts`, `crates/tervin-core/src/events.rs`'s `kind()`,
  and `ui/src/components/overlays.dom.test.tsx`'s `OVERLAYS`.
- **What was read only by targeted search:** `docs/AGENTS.md` (578 lines — the external
  control section was read in full; the capability statements were spot-checked, not
  audited line by line), `docs/TESTING.md` (the six absent lane names were confirmed by
  `grep -c`; the rest of §2 was not read against the suite), `docs/MANUAL-TEST.md` (4,800
  lines — its section list was read in full and eight feature names were searched; no
  section was read for internal accuracy), `docs/DESIGN.md`, and
  `docs/COMPETITIVE-SPEC.md` (§2's ten per-terminal passes were not read row by row, so a
  stale sentence inside one of them would not appear here).
- **What was not read at all:** `docs/PERFORMANCE.md`, `SECURITY.md`,
  `CONTRIBUTING.md`, `docs/EXTENSIBILITY.md`, `docs/UNIVERSAL-INPUT.md`'s body,
  `docs/v1/ROADMAP.md`, `docs/v1/research/terminal-briefs.md`, and thirty-one of the
  thirty-five specs under `docs/v1/specs/` — the exceptions being `33-docs-sweep.md`,
  read in full, and `01`, `08` and `19`, grepped for chord spellings only.
  `docs/PERFORMANCE.md` is the one of those most likely to hold drift: `ed3411f` measured
  memory, and whether that measurement reached the performance document was not checked.
  **33.2 should check it first, because this survey did not.**
- **This file is itself unlinked, which D-25 would call a defect.** It is not one yet:
  `docs/v1/research/` holds working artefacts rather than product documentation, and
  `docs/v1/research/competitive-review.md` is not in `README.md`'s Documentation list
  either. It is reachable at all only because `docs/HANDOFF.md:32` names it. The natural
  place for this survey to be named is the same paragraph, which D-17 already sends 33.2
  to rewrite — so if that correction lands without a line pointing here, the next sweep
  starts by not knowing this one happened.
- **Absence is reported as absence.** Fourteen of the twenty-seven findings are things a
  document does not say rather than something it says wrongly. A silence is harder to
  find than a false sentence and is the reason a coverage guard exists at all — which is
  the same reason finding D-26 is the one that decides whether this list is written again
  in six weeks.
