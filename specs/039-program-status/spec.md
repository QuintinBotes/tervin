# Feature Specification: A program's own status report is read from the terminal and drawn as the program's, never as Tervin's

**Feature Branch**: `039-program-status`
**Created**: 2026-11-14 (written against `c1a352a`)
**Status**: Built 2026-11-15 from `plan.md` and `tasks.md`, committed as `c474b93`, and run in the real application on 2026-11-16 (T046, `tests/e2e/program-status.e2e.ts`). The grammar is in `research.md`, read from the specification on 2026-11-15. The foot of this file says what is not claimed.
**Input**: Owner, 2026-11-14: every unbuilt feature captured as a spec. `docs/superpowers/plans/2026-11-14-road-to-standard.md`, gap 10: "Program status from the terminal itself (OSC 7501)", shipped by kitty 0.50.0 and parsed by libghostty 1.4.0.

## Context

**What the protocol is, and what this spec does not know.** The plan's market survey records OSC 7501 as the Program Status Protocol: a program in a terminal reports that it is working, finished, failed, blocked on input, or idle. **The byte grammar is unverified here.** This spec did not read kitty's protocol documentation. The field separators, the spelling of each state, whether a report carries text, an identifier or a number, whether a query form exists, and how a report is cleared are all to be confirmed from that document before a parser is written. The five state names used below are this spec's working vocabulary, not the wire's. The release numbers and the date 2026-11-03 are the survey's and were not re-checked.

**What the tree has.** `7501` appears in no source file; the only mention is the plan's row.

- `crates/terminal-core/src/signals.rs`: `parse` (`:214`) dispatches on the OSC number to `parse_osc7`, `parse_osc8`, `parse_osc9`, `parse_osc52`, `parse_osc133`, `parse_osc777` and Tervin's own `7373` (`:219-230`). An unknown number returns `None` and the bytes reach the renderer untouched.
- The closest precedent is OSC 9;4. `ShellSignal::Progress { progress: ProgressState }` (`:74-80`) has one variant per state the sequence defines (`:90-102`), refuses an out-of-range number whole instead of clamping (`:392-404`), and refuses a state it does not model (`:419-421`): "a later revision of the sequence, not licence to guess".
- `crates/terminal-core/src/pty.rs`: `ChunkAssembler` (`:453`) feeds each OSC hit to `signals::parse`, except `99;`, which goes to the `Osc99Accumulator` it owns across chunks (`:468`, `:507-510`).
- `crates/tervin-app/src/commands.rs:519-540`: progress is read off the live chunk before the Block engine, because the alternate screen pauses Block capture; replayed bytes return earlier (`:511-513`); only the last state in a chunk travels; it is emitted as `pane://progress`.
- `ui/src/lib/store.ts`: a pane holds `progress` only while the claim stands (`:304-313`) and drops it when the process ends (`:5666-5670`). `paneWantsYou` (`:8118-8121`) is true for a pane with `bell` set or a Thread waiting in it, and is read by the ring (`ui/src/components/PaneTree.tsx:154`), the tab marker (`ui/src/App.tsx:2238`) and the chord (`App.tsx:3888`).

**Why this is an observation.** The report is bytes any program can print, including one on a remote host over SSH. Tervin can see it and cannot check it. CLAUDE.md: "Never present an observation as a gate." So the status is drawn with its source in words, changes no Thread state, and answers nothing to the rules engine.

**Related.** Spec 036 (pane attention) built the derivation this feeds. Spec 029 US7 owns OSC 9, 99 and 777.

**Corrected on 2026-11-15, after the document was read and the tree re-read.** The wire's states are `idle`, `working`, `done`, `blocked` and `error`: this spec's "finished" is `done` and its "failed" is `error`, and `clear` is a withdrawal and not a state. A malformed *pair* is skipped and an unknown key ignored, so FR-003's "malformed report" is a report with no readable `state`; a trailing unknown field does not refuse it. The protocol also has records addressed by `id`, a feature-detection query, text fields and a lifetime rule at the shell prompt, none of which this spec knew about; `research.md` says what was done with each. In the tree: `paneWantsYou` is at `ui/src/lib/store.ts`, not at `:8118`; the `pane://progress` listener, and so the new one, is in `ui/src/components/TerminalPane.tsx`; a new `ShellSignal` variant costs a daemon protocol version (now 4) and an arm in `crates/block-engine/src/builder.rs`. FR-006 gained one more place the status is dropped: a shell prompt ends `working`, `blocked` and `idle`.

## User Scenarios & Testing

### User Story 1 - A status report is parsed, or refused whole (Priority: P1)

**Independent Test**: unit tests in `crates/terminal-core/src/signals.rs`: `each_state_the_protocol_defines_parses_to_its_own_variant`, `a_state_this_build_does_not_model_is_refused_and_not_guessed`, `a_malformed_status_report_yields_no_signal`. In `crates/terminal-core/tests/pty_roundtrip.rs`, through a real PTY and `/bin/sh`: `a_status_report_split_across_two_reads_yields_one_signal`, `a_status_report_leaves_the_bytes_around_it_untouched`.

**Acceptance Scenarios**:

1. **Given** a well-formed report for each state the protocol defines, **When** it passes through a real PTY, **Then** one `ShellSignal::ProgramStatus` with the matching variant is produced.
2. **Given** a report naming a state this build does not model, **Then** no signal is produced and the pane's standing status is unchanged.
3. **Given** a report split across two reads, **Then** one signal is produced, positioned as `ChunkAssembler` positions every other.
4. **Given** bytes replayed from a supervisor, **Then** no status is announced from them.

### User Story 2 - The pane and its tab show the status as the program's own claim (Priority: P1)

**Independent Test**: `ui/src/app.programstatus.dom.test.tsx`: `a_reported_status_is_drawn_with_the_words_reported_by_the_program`, `a_reported_status_changes_no_thread_state`, `the_status_goes_when_the_process_ends`, `a_reported_failure_is_stated_in_words_and_not_by_colour_alone`.

**Acceptance Scenarios**:

1. **Given** a program reports working, **Then** the pane's head and its tab carry the state in words followed by "reported by the program".
2. **Given** a Thread is attached to the pane, **Then** the Thread's own state, the Agents surface and the top bar's waiting count are unchanged by any report.
3. **Given** the process exits or the supervisor is lost, **Then** the status is removed, and on a lost supervisor nothing says the program finished.
4. **Given** a reported failure, **Then** it is a word and a glyph, and no gradient or glow is drawn for an idle or finished report.
5. **Given** a screen reader enters the pane, **Then** its name includes the reported state and that the program reported it.

### User Story 3 - A program that says it is blocked on input is a pane that wants you (Priority: P2)

**Independent Test**: `ui/src/app.attention.dom.test.tsx`: `a_pane_whose_program_reports_blocked_is_ringed_and_reached_by_the_chord`, `a_blocked_report_withdrawn_by_the_program_removes_the_ring`, `the_ring_the_tab_marker_and_the_chord_agree_on_a_blocked_pane`.

**Acceptance Scenarios**:

1. **Given** an unfocused pane whose program reports blocked, **Then** `paneWantsYou` is true for it, the ring and the tab marker show, and ⌥⌘U goes there.
2. **Given** the program then reports working, **Then** the ring goes without the pane being visited.
3. **Given** the tab marker's sentence, **Then** it reads "A program in this tab says it is waiting for input", distinct from the bell's and the Thread's.
4. **Given** a blocked report, **Then** no macOS banner is raised by this spec.

### Edge Cases

- Many reports in one chunk: only the last travels, as with progress, because this is current state and not history.
- A report inside the alternate screen: read, because it is taken off the chunk before the Block engine.
- A report from a program on a remote host: drawn the same way; the provenance words do not change and never say "local".
- A program that reports blocked and is killed: the status goes with the process.
- If the protocol defines a query a terminal should answer, Tervin answers none until the plan has read what the answer discloses.
- Text carried in a report, if the protocol allows any: capped and stripped of control and bidirectional characters as spec 036 FR-004 does, or not drawn. The cap is set in the plan with its reason once the grammar is known.

## Requirements

### Functional Requirements

- **FR-001**: Before any code, the plan records the grammar of OSC 7501 from kitty's protocol documentation with the URL and the date read, and a `VERIFIED_AGAINST`-style note sits beside the parser. Nothing in this spec is to be read as the wire format.
- **FR-002**: `parse` gains a `"7501"` arm and `ShellSignal` gains `ProgramStatus { status }`, where `status` has exactly one variant per state the protocol defines and no catch-all. The variant set is the document's, which may differ from the five named here.
- **FR-003**: A malformed report, an unknown state, or an out-of-range value yields `None`. Nothing is clamped or defaulted.
- **FR-004**: If the protocol splits a report across sequences, the accumulator is owned by `ChunkAssembler` beside `osc99` and is bounded in open reports and bytes, each bound a constant with its reason. If it does not, no accumulator is added.
- **FR-005**: The host reads the last `ProgramStatus` off each live chunk where it reads progress (`commands.rs:519-540`) and emits `pane://program-status` with the pane id and the status. This is an emitted event and not a command. If the plan finds a command is needed, that is a change to the IPC surface and requires a plan and an adversarial review first.
- **FR-006**: The pane's record holds the status only while it stands and drops it where it drops `progress`.
- **FR-007**: Every place the status is drawn carries "reported by the program" as text. One string in `ui/src/lib/strings.ts`, read by the pane head, the tab and the accessible name.
- **FR-008**: `paneWantsYou` gains one clause: the pane's standing status is the blocked variant. No second derivation is written.
- **FR-009**: No report changes a `ThreadView`, a Block, an audit row, a rules decision or a capability level. The shell-integration hooks are not touched; if the plan finds they must be, a plan and an adversarial review are required first.
- **FR-010**: No loop or glow is drawn for a report unless the state is the working variant, and `motion.test.ts` and `chrome.test.ts` hold with the new selectors.
- **FR-011**: A capability or settings row describing this says "Tervin shows what a program reports about itself and cannot confirm it".

### Key Entities

- **Program status**: pane, the state the program reported, when it arrived. No denominator and no Tervin-made state.
- **Pane attention**: `paneWantsYou`, now with three sources: a bell or notification not yet seen, a Thread waiting, a program reporting blocked.

## Success Criteria

- **SC-001**: Every state in the protocol document has a parser test and a PTY round-trip test, and the count of variants equals the count of states the document defines.
- **SC-002**: No input makes Tervin draw a state the program did not report.
- **SC-003**: In every case of `app.attention.dom.test.tsx`, the ring, the tab marker and the chord agree, including the blocked cases.
- **SC-004**: With a Thread attached, a sequence of reports leaves the Thread's state and the waiting count identical to a run without them.

## Assumptions

- The protocol is an OSC with the number 7501 and a small closed set of states. Both are the survey's claim.
- A report is a standing state replaced by the next one, not an event stream. If the document says otherwise, US2 and FR-006 are rewritten in the plan.
- No program on the owner's machine is known to emit it today, so the PTY tests print the sequence with `printf` and the claim "observed from a real program" stays unmade until one is seen.

## Decisions for the owner

- Whether a blocked report keeps the ring after the pane has been visited and left. This spec says yes, while the claim stands, because the program is still waiting; a bell clears on a visit because it is an event.
- Whether a blocked report may raise the opt-in program banner of spec 036 US4. This spec says no.
- The words for each state, and the tab sentence in US3.
- Whether Tervin's own adapters should emit the sequence for agents they host. Not proposed here: Tervin already knows those states first-hand.

## What is not claimed (2026-11-15)

- No program on this machine is known to emit OSC 7501. Every test printed the sequence itself, and "observed from a real program" is unmade.
- Run in the real application on 2026-11-16 (T046): `tests/e2e/program-status.e2e.ts` drives the e2e build with a real zsh and vim and crosses the host's `emit` of `pane://program-status`, which still has no unit test of its own. What it did not reach: the daemon (no `tervin` is on this machine's PATH), `ssh` (no `sshd` listens here), and a key pressed through macOS (the chords are dispatched in the page).
- The ring of US3 AS1 is set and does not paint: a photograph on 2026-11-16 showed none, because the pane's positioned, opaque `.terminal-surface` is painted over the pane's inset outline. The tab's `[>]` mark and sentence do paint. Spec 036's drawing; recorded in `docs/superpowers/TODO.md`.
- On the pane head of a half-width pane in a 1440px window, the label is elided (`[>] b…`), so the provenance words are whole on the tab and in the spoken name and not on the head.
- The two sources read, the specification and Ghostty's parser, were found to agree; `research.md` T002 lists the three points the second one settles.
- The feature-detection query is not answered, so a program that asks first and waits will report nothing to Tervin.
- A report addressed to a child record (`id=`) is refused whole. `msg`, `title`, `kind`, `progress` and `app` are not drawn.
- Without shell integration, a killed program's `working` or `blocked` stands until the pane's process ends.
- A single pane draws no head, so US2 AS1's "the pane's head" holds in a split; alone, the status is on the tab and in the pane's spoken name.
- US3 AS4's interface half has no test: the interface has no call that raises a program banner, so there is nothing for one to spy on. The host's half is `a_program_status_is_never_a_reason_for_a_banner`.
