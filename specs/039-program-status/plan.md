# Implementation Plan: Program status (OSC 7501)

**Branch**: `wave-0-land-what-exists` (the spec names `039-program-status`) | **Date**: 2026-11-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/039-program-status/spec.md`

## Summary

A program in a pane can report its own status through OSC 7501. Tervin reads the report from the
PTY stream, keeps it on the pane while the claim stands, and draws it everywhere with the words
"reported by the program". A report that says the program is blocked on input makes the pane one
that wants you: `paneWantsYou` gains one clause, and the ring, the tab marker and the ⌥⌘U chord
follow. No report changes a Thread, a Block, an audit row, a rules decision or a capability.

**The byte grammar of OSC 7501 is not known to this plan and is not written here.** The spec did
not read kitty's protocol document and neither did this plan. T001 fetches it and records it, with
its URL and the date read, in `specs/039-program-status/research.md`. Every parser task depends on
T001, and where this plan says "the working state", "the blocked state" or "five states" it is
using the spec's working vocabulary, not the wire's. If the document cannot be found, or does not
define OSC 7501, the feature stops at T001 and says so.

Technical approach, following the one precedent in the tree, OSC 9;4 (`ShellSignal::Progress`):

1. `crates/terminal-core/src/signals.rs`: a `"7501"` arm in `parse`, `parse_osc7501`, and
   `ShellSignal::ProgramStatus { status: ProgramStatus }` with one variant per state the document
   defines and no catch-all. Malformed, unknown and out-of-range reports are `None`.
2. `crates/terminal-core/src/daemon/protocol.rs`: `PROTOCOL_VERSION` takes a step, because
   `ShellSignal` is tag-dispatched and an older app would fail to parse a whole chunk that carries
   the new variant. The spec does not mention this; the comment on version 3 in that file is the
   precedent.
3. `crates/block-engine/src/builder.rs`: one arm that does nothing, beside `ShellSignal::Progress`.
   The match there is exhaustive, so the variant does not compile without it. No `BlockEvent` is
   added: the status is read off the live chunk, before the Block engine, because the alternate
   screen pauses Block capture.
4. `crates/tervin-app/src/commands.rs`: beside the progress read in the PTY sink, the last
   `ProgramStatus` in a live chunk is emitted as `pane://program-status`. Replayed bytes return
   earlier, as they do for progress.
5. `ui/src`: the pane record holds `programStatus` while it stands and drops it where it drops
   `progress`; the listener sits in `TerminalPane.tsx` beside the `pane://progress` one; one string
   carries the provenance; `paneWantsYou` gains its clause and the tab marker gains the matching
   one.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript (React 19).

**Primary Dependencies**: none new.

**Storage**: none. The status lives in the pane's record in the UI store and nowhere else. No
SQLite schema change in `block-engine` or `tervin-work`.

**Testing**: unit tests in `crates/terminal-core/src/signals.rs`; a real PTY and `/bin/sh` in
`crates/terminal-core/tests/pty_roundtrip.rs`, the sequence printed with `printf`; a real socket in
`crates/terminal-core/tests/daemon_server.rs` for the version step; DOM tests in
`ui/src/app.programstatus.dom.test.tsx` (new) and `ui/src/app.attention.dom.test.tsx`;
`chrome.test.ts` and `motion.test.ts` for the new selectors. The four repository gates at the end.

**Target Platform**: macOS.

**Project Type**: desktop app (Tauri host, Rust crates, React UI).

**Performance Goals**: none new. Only the last report in a chunk travels, as with progress; the
store setter returns the same state when the report repeats, so a program that re-reports on every
redraw re-renders nothing.

**Constraints**: the honesty rule ("Never present an observation as a gate"); nothing in this
feature is `Supported` on the strength of a `printf`; colour is never the only statement of a
state; no loop or glow except under the working state's selector; body text at or above 12px; the
shell-integration hooks are not touched.

**Scale/Scope**: 3 Rust source files and 3 Rust test files edited, about 8 UI files, 1 new DOM test
file, 3 documents, and `research.md` written by T001. 48 tasks.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | The status is the program's claim and is labelled so in the pane head, the tab and the accessible name, from one string. A lost supervisor removes it without saying the program finished. No state is drawn that the program did not report: an unknown state is `None`, never a nearest match. "Observed from a real program" is not claimed, because the tests print the sequence themselves; T047 says so. |
| II Real-thing testing | Pass | The parser is driven through a real PTY and `/bin/sh`. The daemon step is tested over a real socket. The host's `emit` line has no test of its own, as `pane://progress` has none; that is written down in T024 rather than covered by a mock. |
| III Consent | Pass | Nothing is sent anywhere. If the protocol defines a query, Tervin answers none (T004). |
| IV Gate integrity | Pass, no review required as planned | See "Protected areas" below. Two tripwires are tasks: T004 (a query form) and T025 (a command or a hook turning out to be needed). Either stops the work for a brief and an adversarial review. |
| V Out-of-process | Pass | Unchanged. |
| VI Host neutrality | Pass | The parser knows nothing about the UI or any agent. |
| VII One list | Pass | One derivation, `paneWantsYou`. One provenance string. The variant set is the document's and is counted against it by a test (SC-001). |
| VIII Smallest change | Pass | No new module, crate, command, table or dependency. No accumulator unless the document splits a report across sequences. |

## Protected areas

| Area | Touched? | Why |
|---|---|---|
| Rules engine policy, approvals, audit | No | FR-009. A test pins that a report writes no audit row and changes no pending request. |
| The ledger's seal | No | |
| SQLite schema (`block-engine`, `tervin-work`) | No | Nothing is stored. |
| IPC command surface in `tervin-app` | No | `pane://program-status` is an emitted event. `ui/src/lib/ipc.registered.test.ts` binds `invoke("…")` call sites to `generate_handler![…]` in `crates/tervin-app/src/lib.rs` and reads no event name; `docs/ARCHITECTURE.md` does not enumerate `pane://` events (`pane://progress` appears in no document). So no consistency test treats an emitted event as command surface, and no `[REVIEW]` task follows from it. |
| Shell-integration hooks | No | The report comes from the program, not the shell. |

The daemon's `PROTOCOL_VERSION` step is not one of the five. It has its own refusal test (T011).

## Spec claims checked against the tree

Read on 2026-11-14 at `b7f5fe6` plus the working tree. `crates/tervin-app/src/commands.rs` is being
edited by other agents and is cited by name only.

Confirmed:

- `7501` appears in no source file.
- `signals.rs`: `parse` dispatches on the OSC number (`:214-232`) and returns `None` for an unknown
  one; `ShellSignal::Progress { progress: ProgressState }` (`:74-80`) has one variant per state
  (`:88-101`); `OSC99_MAX_OPEN` is 8 and `OSC99_MAX_BYTES` is 4096, each with its reason
  (`:498`, `:504`).
- `pty.rs`: `ChunkAssembler` (`:453`) owns `osc99` across chunks (`:468`) and routes `99;` to it,
  everything else to `signals::parse` (`:507-510`).
- `osc.rs`: one OSC payload is capped at `MAX_OSC_PAYLOAD`, 64 KiB (`:23`), so a single report is
  already bounded in bytes before the parser sees it.
- The host's PTY sink in `commands.rs` returns early for replayed bytes, then reads the last
  `ShellSignal::Progress` off the live chunk and emits `pane://progress`. `pane://notification` is
  emitted from the `BlockEvent::NotificationRequested` arm, which `block-engine/src/builder.rs`
  makes from `ShellSignal::Notification` (`:752-757`).
- `ui/src/lib/store.ts`: `Pane.progress` is held only while the claim stands (`:304-313`), set by
  `setPaneProgress` (`:5840`), and dropped when the process exits (`markPaneExited`, `:5685`) and
  when the supervisor is lost (`:5739`).
- `ui/src/app.attention.dom.test.tsx` exists (untracked, from spec 036) with four `describe`
  blocks; the US3 tests go in a fifth.

Found false, drifted or incomplete (each is handled in tasks.md):

1. **Adding a `ShellSignal` variant is a daemon protocol change, and the spec does not say so.**
   `PROTOCOL_VERSION` is 3 (`crates/terminal-core/src/daemon/protocol.rs`), and its comment
   records that 3 was taken for exactly this: `ShellSignal::Progress` in the chunk metadata.
   This plan takes the next number (T011 to T013). Spec 037 US7.3 also takes one; whichever lands
   second takes the one after and its own refusal test.
2. **The variant does not compile without an arm in `block-engine`.** The match in
   `crates/block-engine/src/builder.rs` is exhaustive (`ShellSignal::Progress { .. } => {}` at
   `:785`). No `BlockEvent` is needed or added.
3. **The `pane://progress` listener is in `ui/src/components/TerminalPane.tsx`, not `App.tsx`**,
   because that component is the one place holding both the backend's pane id and the UI's. The new
   listener goes beside it. `pane://notification` is the one in `App.tsx`, and it resolves the id
   with `paneIdForBackendPane`.
4. **`paneWantsYou` is at `store.ts:8159-8162`, not `:8118-8121`**, and the tab marker in `App.tsx`
   does not call it: it computes `anyBell` and `anyThreadWaiting` itself (near `:2229-2235`), since
   it has to say which. FR-008's "one clause, no second derivation" therefore needs a matching
   third clause in the tab marker, and SC-003's agreement test is what holds the two together.
5. **FR-011 has no row to attach to.** Nothing in Settings or in the capability surface describes
   OSC 9;4 either; it is described in `docs/INDICATION.md`. This plan adds no switch (there is
   nothing to switch off: the status raises no banner and sends nothing), and puts FR-011's
   sentence in `docs/INDICATION.md` and `docs/ACCESSIBILITY.md`. If a later task adds a row, the
   sentence goes on it.
6. **Text sanitising, if the protocol carries text, already exists in the host.** Spec 036 FR-004's
   cleaner is the `clean` function in `crates/tervin-app/src/macos.rs` (C0 and C1 controls and the
   bidi overrides removed, line breaks to spaces, capped at `FIELD_CHARS`). T005 decides whether it
   is reused or the text is not drawn.
7. **The host's emit has no test today and gets none here.** `pane://progress` is covered by the
   harness in `crates/terminal-core/tests/harness/mod.rs` (which signal is last) and by
   `ui/src/app.progress.dom.test.tsx` (what the UI does with the event). The same two halves are
   written for the status; the one line between them is stated as unverified until T046 drives the
   real application.

## Open questions

The first four are the spec's "Decisions for the owner". Each is a `[BLOCKED: owner]` task in
tasks.md with the default built on; none blocks the work.

- **Q1 (owner)** Does a blocked report keep the ring after the pane has been visited and left?
  Default: yes, while the claim stands. A bell clears on a visit because it is an event; a blocked
  report is a state.
- **Q2 (owner)** May a blocked report raise the opt-in program banner of spec 036 US4? Default:
  no. This spec raises no banner.
- **Q3 (owner)** The words for each state and the tab sentence. Default: the tab sentence is the
  spec's, "A program in this tab says it is waiting for input"; each state's word is the plainest
  reading of the document's own name for it, followed by "reported by the program".
- **Q4 (owner)** Should Tervin's own adapters emit the sequence for agents they host? Default: no.
- **Q5** If the document defines a query a terminal answers. Default: Tervin answers none; T004
  records what an answer would disclose, and answering is a separate change with its own review.
- **Q6** If the document splits one report across several sequences. Default per FR-004: an
  accumulator owned by `ChunkAssembler` beside `osc99`, bounded in open reports and bytes with the
  same care as `OSC99_MAX_OPEN` and `OSC99_MAX_BYTES`. If it does not split, no accumulator.
- **Q7** If a report is an event stream and not a standing state. The spec says US2 and FR-006 are
  then rewritten; T006 is where that is decided, before any UI task starts.

## Project Structure

### Documentation (this feature)

```text
specs/039-program-status/
├── spec.md
├── plan.md        # This file
├── research.md    # T001 to T006: the grammar, its URL, the date read, and what follows from it
└── tasks.md
```

### Source Code (repository root)

```text
crates/terminal-core/
├── src/signals.rs              # edit: "7501" arm, parse_osc7501, ProgramStatus, VERIFIED_AGAINST note
├── src/pty.rs                  # edit only if Q6 says an accumulator is needed
├── src/daemon/protocol.rs      # edit: PROTOCOL_VERSION step, with its paragraph
├── tests/pty_roundtrip.rs      # edit: real-PTY tests
├── tests/harness/mod.rs        # edit: last-status helper beside the progress one
└── tests/daemon_server.rs      # edit: the refusal test for the previous version

crates/block-engine/src/builder.rs   # edit: one no-op arm, with its reason
crates/tervin-app/src/commands.rs    # edit: emit pane://program-status beside pane://progress
crates/tervin-app/tests/daemon_lifecycle.rs, daemon_failure_modes.rs   # stay green on the new number

ui/src/
├── lib/api.ts                  # edit: ProgramStatus, PaneProgramStatusEvent
├── lib/store.ts                # edit: Pane.programStatus, setPaneProgramStatus, the two drops, paneWantsYou
├── lib/strings.ts              # edit: the provenance string, the state words, the tab sentence
├── components/TerminalPane.tsx # edit: the listener; the pane head's label
├── components/PaneTree.tsx     # edit: the accessible name
├── App.tsx                     # edit: the tab marker's third clause and the tab's label
├── design/base.css (or the pane's stylesheet)   # edit: selectors, glow only under the working state
├── app.programstatus.dom.test.tsx   # NEW
└── app.attention.dom.test.tsx  # edit: a fifth describe block

docs/INDICATION.md, docs/ACCESSIBILITY.md, docs/ARCHITECTURE.md   # edit
```

**Structure Decision**: the status follows OSC 9;4's path exactly, file for file, because that path
already answers the three hard questions: the alternate screen, replayed bytes, and which pane id
the UI knows. No new module, so `docs.cratemap.test.ts` binds nothing new.

## Complexity Tracking

| Addition | Why it is needed | Simpler alternative rejected because |
|---|---|---|
| A `PROTOCOL_VERSION` step | An older app would fail to parse any chunk that carries the new variant, and the pane would go quiet mid-stream | Leaving the number alone is the failure the version exists to refuse |
| A third clause in the tab marker as well as in `paneWantsYou` | The marker says which kind of waiting it is, so it cannot read a boolean | Calling `paneWantsYou` there would draw the bell's sentence for a blocked program |
