# Implementation Plan: Command cards drawn as DOM, folding and nesting

**Branch**: `049-dom-command-cards` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/049-dom-command-cards/spec.md`, checked against the tree at `95f5eca` (`redesign-shadcn`).

## Summary

A finished Block stops being decorations over the grid and becomes a DOM card in a column above
it. The running command stays in xterm with form A's header, unchanged. At each `133;A` on the
normal buffer, inside the parser handler that already reads that mark, the rows above the cursor
line are read into cards with the `wellc.ts` reader (rows no Block owns become one card that says
where they came from), and only then is the grid cleared. The card's body is then redrawn from the
Block's stored bytes, fetched in pages over a new raw-bytes command and parsed by an xterm
`Terminal` that is never opened. The grid's terminal keeps its full size; its box is as tall as
the rows in use, so a card never resizes the PTY. Cards fold to their last lines. An agent's Blocks
nest inside the pane Block they started in, by Thread and time, and nowhere else.

This is form C with its measured losses answered one by one:

| Loss measured in `docs/PERFORMANCE.md` (form C) | Answer here |
|---|---|
| `term.clear()` destroyed 10,000 replayed rows | No row is cleared until a card holds it (FR-002), tested as SC-001 |
| Selection cannot cross into the grid | Accepted and stated (Q7); selection across cards works because they are all DOM |
| ⌘F searches the grid only | One find bar over the store's FTS, the cards' text and the grid (FR-008) |
| Vi-mode stops at the boundary | Accepted for the grid; ⌘↑ and ⌘↓ walk cards (Q3) |
| Column empty after reattach | The replay becomes a card at the first release (US4 AS5) |
| Styled output, 500 cards, paint cost unmeasured | The spike and US6 measure them on the real window |

Protected, each covered by `review-gate.md` (T010): the new IPC command returning raw output pages,
and the release's interaction with Block pairing in `TerminalPane.tsx` (not a protected file by
`CLAUDE.md`'s list, but the OSC 133 handler and the pairing queues are the Block capture boundary
on the window's side, so it goes to the same review). No Block schema change. No shell-hook change.

## Technical Context

**Language/Version**: TypeScript (React 19, `@xterm/xterm` 6.0.0); Rust 1.82 MSRV, verified on 1.97.1, for one command and one store read.

**Primary Dependencies**: none new. `@xterm/addon-unicode11` for the offscreen parser's widths, as the pane loads it. Virtualisation is `content-visibility: auto` with `contain-intrinsic-size` first (a platform feature, which keeps off-screen cards in the DOM for find and screen readers); a windowing library is added only if US6's measurement says the platform feature is not enough.

**Not used, and why**: `SerializeAddon.serializeAsHTML` would put program-controlled output into the page as an HTML string and gives no logical lines or runs to fold and search over. `block_output` strips escape sequences, so colours would be lost. `block_get`'s inline base64 is JSON, against "terminal bytes never become JSON", and stops at 256 KiB; the spike uses it read-only to prove rendering before the reviewed command exists, and nothing shipped does.

**Storage**: none new. Line counts are taken on demand by the host, cached per Block in memory, and taken only up to `LINE_COUNT_BYTES` of spill; beyond it the control names the byte size.

**Testing**: jsdom tests drive real OSC 133 bytes into a real `Terminal`, as `ui/src/terminal/pairingbytes.dom.test.ts` does; Rust tests read real spill files in a temporary directory; real-window scenarios in `tests/e2e/well.e2e.ts` with a real shell, `vim`, a real daemon and a real `SIGKILL`, as form C's six rows were taken.

**Constraints**: the invariants in `CLAUDE.md` under "Load-bearing invariants": per-frame state outside React; bytes as `ArrayBuffer`; the alternate screen pauses capture and pauses release; nothing writes to a pane; the renderer fallback is untouched because no card and no offscreen parser opens a renderer.

**Scale/Scope**: about six UI modules, one design component, one command, one store function, four documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | A snapshot card says its rows were read from the screen; an unattributed card names its source; a nested agent card says it is an excerpt; no line count is invented for a spill; "allowed by your rule" is not drawn without a record |
| II Real-thing testing | Pass | Real xterm parser, real OSC 133 bytes, real spill files, real shell, `vim`, daemon and `SIGKILL` in the window |
| III Consent | Pass | No card control writes to a pane (FR-012) |
| IV Gate integrity | Pass with required review | The raw-page command and the release in the OSC 133 handler go through T010 first |
| VII One list | Pass | One reader (`wellc.ts`), one link matcher (`findLinks`), one search entry point |
| VIII Smallest change | Pass | Form A keeps drawing the running Block; the prototype's reader is promoted, not rewritten; platform virtualisation before a library |

## Spec claims checked against the tree

Verified by symbol at `95f5eca`:

- `BlockOutput { inline, spill_path, total_bytes, truncated }`, `MAX_INLINE_OUTPUT = 256 * 1024`, `DEFAULT_MAX_SPILL = 64 * 1024 * 1024` in `crates/block-engine/src/model.rs`; `Block.thread_id: Option<ThreadId>`, "Set when an agent ran this command rather than the user".
- `Store::read_full_output` (`store.rs:818`) reads the spill or the inline bytes; the `blocks` table has `output_inline`, `output_spill`, `output_total`, `output_truncated` (`store.rs:274, 721`); block-engine `SCHEMA_VERSION` is 2.
- `block_output` strips ANSI and returns a `String` (`crates/tervin-app/src/commands.rs:1906-1916`); `blockOutput` and `blocksQuery` in `ui/src/lib/api.ts:1412, 1428`. Raw bytes cross IPC today only through `Channel<InvokeResponseBody>` with `InvokeResponseBody::Raw` (`commands.rs:255, 509, 1846`).
- `BlockFilter` has `pane_id`, `thread_id` and `text` (FTS5 over command and output) (`crates/block-engine/src/query.rs:20-50`).
- The alternate-screen pause and `alt_screen_bytes` sentence (`builder.rs:329-332, 900-905, 1069-1075`).
- `TerminalPane.tsx`: `registerOscHandler(133, …)` reading `A`, `C`, `D` at the byte (`:4971-5010`); `clearPane` disposing cards before `term.clear()` (`:1994-2006`); `serialisePane` at 2,000 lines (`:1966`); `forgetBlockStarts` on reattach (`:3821`); `anchorToBottom` (`:4212`); `screenReaderMode` applied from settings (`:7226`); `SearchAddon` per pane (`:108, 440`).
- `wellc.ts` exports `paletteColor`, `runsOfLine`, `readCard`, `textOf`, `spansIn`, handles inverse (`:163, 195`) and skips zero-width cells (`:189`); it does not join wrapped rows. `WellColumn.tsx` and `wellc-probe.ts` are imported by nothing shipped.
- `AgentBlocks::observe` and the synthetic `thread:<id>` pane id (`crates/tervin-app/src/agent_blocks.rs:94-124`), `MAX_OUTPUT = 64 * 1024` (`:49`), truncated always set (`:272`); `CommandStarted { command, block_id }` and `CommandCompleted` with no `tool_use_id` (`crates/tervin-core/src/events.rs:369-392`).
- `session.ts` gives a restored pane a fresh id and keeps the saved one as `restoreKey`.
- `block.prev` and `block.next` on ⌘↑ and ⌘↓ (`ui/src/lib/keymap.ts:367-368`).
- `Main.html` draws `article.tc` cards with a `.tch` header and `.tco` body, a `button.tlink` "Show 41 more lines", and a nested `article.tc` for `npm test -- checkout` inside the running `claude` card (`specs/048-redesign-shadcn/design/screens/Main.html:79-94`).

### Where the request or earlier documents are wrong or stale

1. **"Reuses xterm's serializer or Block storage."** Neither alone. The serializer's text form is escape sequences and its HTML form is an injection surface; Block storage holds bytes that still need a terminal parser to become cells. The answer is storage, parsed by xterm's own parser, read by the prototype's reader.
2. **"The live command still in xterm"** is exactly right, but the design draws the running `claude` card as a DOM card with a nested card inside it. A running agent's interface is the grid, so that half of `Main.png` cannot be matched while the agent runs (Q6).
3. **`docs/PERFORMANCE.md` says form C is not recommended.** That recommendation stays true of the prototype. The document gains a section for this design, and the old one is not edited.
4. **`gaps.md` item 3** says "whether a subcommand can be tied to a rule is a data question". It is: no `tool_use_id` on `command.*` events (T050).
5. **The agent's steps** ("Read tests/checkout.test.ts", "Edited …") in the design's agent card are Thread events, not terminal output. Drawing them is not in this spec; the nested commands are.

## Design notes

**The release, step by step** (inside the `133;A` arm of the existing parser handler, or in a `term.write("", cb)` callback at that point if the spike shows `term.clear()` may not run inside a handler):

1. If the active buffer is alternate, or the pane has no paired Block and no rows above the cursor, return.
2. Read rows `[releasedTo, cursorLine)` with the reader, joining wrapped rows into logical lines.
3. Split them by the paired start and end rows already recorded: each Block's rows go to its card as a snapshot body; rows owned by none go to one unattributed card with its source.
4. Publish the cards to the column store (outside React state's per-frame path).
5. Dispose the decorations for those Blocks, then `term.clear()`, as `clearPane` orders it.
6. Request the stored page for each new Block card; on arrival, swap the body in place.

**The grid box.** The bottom-anchoring offset generalises: the box around `.xterm-screen` gets a height of rows in use times cell height, the terminal's rows and columns do not change, and wheel events over the grid scroll xterm's viewport until its top and then the column.

**Constants** (each carries its reason in the code):

- `FOLD_ROWS = 10`: owner default (Q1).
- `FOLD_MIN_HIDDEN = 3`: a control to reveal one or two lines costs more than the lines.
- `PAGE_LINES = 500`: one page is about a screenful times ten, small enough to parse in one frame on the spike's measurement (adjusted to it).
- `LINE_COUNT_BYTES = 8 MiB`: counting newlines in more than that is a full read of a spill on first view.
- `MAX_PANE_CARDS`: set by US6's measurement, not before.

## Where each interface task lands (`ui/src/design/tervin/`)

| Slot | Component | File |
|---|---|---|
| Card frame, header band, body, fold control, nested slot | `CommandCard` (new) | `ui/src/design/tervin/CommandCard.tsx`, styles in `cards.css` |
| Status in the header (`✓ exit 0 · 0.1 s`) | `StateGlyph`, `exit-timing.ts` (existing) | `ui/src/design/tervin/` |
| Running agent's command count | `PaneHeader` (existing) | `ui/src/design/tervin/PaneHeader.tsx` |
| The column and the grid box | `HistoryColumn` (new, not a design component) | `ui/src/terminal/HistoryColumn.tsx` |

## Open questions

Q1 to Q7 in the spec, each a `[BLOCKED: owner]` task (T043 to T049) with its default built.

## Project Structure

### Documentation (this feature)

```text
specs/049-dom-command-cards/
├── spec.md
├── plan.md          # this file
├── spike.md         # written by T009
├── review-gate.md   # written by T010
└── tasks.md
```

### Source Code (repository root)

```text
ui/src/terminal/wellc.ts            # promoted: logical lines, the reader for both bodies
ui/src/terminal/outputparse.ts      # NEW: bytes -> logical lines through an unopened Terminal
ui/src/terminal/history.ts          # NEW: release, card store, pages, no React
ui/src/terminal/HistoryColumn.tsx   # NEW: the column and the grid box
ui/src/terminal/historyfind.ts      # NEW: one find over store, cards, grid
ui/src/terminal/nesting.ts          # NEW: the agent join, pure
ui/src/design/tervin/CommandCard.tsx  # NEW
ui/src/components/TerminalPane.tsx  # release in the 133 handler, grid box, find, keys
ui/src/terminal/WellColumn.tsx, wellc-probe.ts   # deleted once superseded
crates/block-engine/src/store.rs    # read_output_page, line count
crates/block-engine/src/parse.rs    # sgr_state_at
crates/tervin-app/src/commands.rs, lib.rs   # block_output_page [REVIEW]
docs/ARCHITECTURE.md, docs/DESIGN.md, docs/PERFORMANCE.md, docs/COMPONENTS.md, docs/ACCESSIBILITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Two bodies per card for a moment (snapshot, then stored) | `term.clear()` is all or nothing, and the stored bytes arrive after the next prompt | Waiting for the store before clearing leaves the previous command in the grid until the one after it finishes, because the clear cannot keep one Block and drop another |
| Raw-bytes page command | Colours need the bytes; `block_output` strips them and `block_get` is JSON | Reading the snapshot only loses everything the grid trimmed and cannot rebuild after relaunch |
| A grid box shorter than the terminal | Cards must be visible above a prompt without resizing the PTY | Resizing the terminal per release sends every program a `SIGWINCH` |

## The page command as built (2026-12-22, T010 to T017)

Written before the code, for the one Codex review of the built diff.

- **One command, not two.** `block_output_page(block_id, before)` returns
  `tauri::ipc::Response` raw bytes: the page's byte offset (`u64`, little-endian), the number of
  lines above it (`u64`), then the SGR prefix and the bytes. `before` is the offset of the page
  below, or absent for the end of the output. `block_output_lines` is not built: the fold shows
  the *last* lines, so a page is asked for from the end, and counting to the page's first line is
  the same read as finding the SGR state there.
- **Bounds are the host's**, not arguments: `PAGE_LINES` lines or `PAGE_BYTES` bytes, whichever is
  less. A page is whole lines, so output with a line longer than a page has none (below).
- **The prefix is written by the host from numbers it parsed**, never copied out of the output, so
  it can hold `ESC [ digits ; : m` and nothing else.
- **A page is an error, never a guess**, when the spill file is missing or holds less than the
  Block says it wrote without having hit the capture ceiling.
- **No schema change, no shell-hook change.** A page can read any Block in this store, which
  `block_output` can already.
- **When the window asks.** A finished card whose output is at most `LINE_COUNT_BYTES` asks for its
  last page as soon as its record says it finished; a larger one asks only when it is opened, and
  until then its fold names a size. The rows read from the screen stay in the card until the page
  has been drawn, and stay for good when the read fails, when the output was cut at the ceiling
  (the screen has the end and the store does not), or when the host answers that only the pane it
  ran in can draw it.
- **`pane_only`, a third `u64` in the header, after the review.** Pages were cut from output that
  was judged a page at a time, in the window. The host reads the whole output to find a page's
  first line anyway, so it judges it all there, by a list of the sequences known to stay on their
  own line. Anything else, a sequence left open and a line longer than a page have no pages.
- **The two `block://` events carry a `BlockSummary`.** Found in the real window: the host sent a
  whole `Block`, the window read it as a `BlockSummary`, and `output_total` was undefined, so no
  card ever asked for a page while every unit test passed on fixtures of the declared type.
