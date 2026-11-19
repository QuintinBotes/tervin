/**
 * Form A of the glass well: a Block drawn as a card, out of xterm.js decorations.
 *
 * The design draws each command as a card with an accent bar, a header row, a tinted
 * body and a collapse. `docs/research/2026-09-01-terminal-renderer-options.md` read the
 * decoration API against its own source and established what that costs in the terminal
 * Tervin already ships, and section 11 of the v3 specification made it decision 37's
 * first prototype. This module is that prototype's whole surface — the collapse excepted,
 * and R17 in `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is why it is not
 * here: the fold the design draws is one this mechanism cannot perform, and the curtain
 * that stood in for it is gone rather than kept as a control that promises it.
 *
 * **A decoration is two unrelated things and this uses both.** Every registration makes a
 * DOM element inside `.xterm-decoration-container`, positioned over the grid and above
 * the glyph canvases; a registration that also carries `backgroundColor` or
 * `foregroundColor` additionally overrides the colour of the cells on *the marker's own
 * row*, inside the renderer, under the glyphs. The tint is the second kind, one per row,
 * because `height` is read in exactly one place in xterm's tree and that place is the
 * element's pixel height. The header and the accent bar are the first kind.
 *
 * **What a decoration cannot do, and what this does instead.**
 *
 * - It cannot insert vertical space. There is no row between two buffer lines to put an
 *   18px header in, so the header is drawn *over* the row the shell drew its own prompt
 *   on, which is the row `block://started` marks. The prompt text stays in the buffer and
 *   is still what copy, search and `serialize` return. It does not stay visible: the
 *   header is opaque and full width on the top layer, so a selection covering the command
 *   line is painted over exactly as one under a card's header is.
 * - It cannot take a row's height away, **and that is why there is no collapse**. A
 *   decoration can only draw a curtain over the rows: one opaque element in the well's own
 *   colour, with the rows still in the buffer at their full height behind it. So collapsing
 *   a finished command hid its output and reclaimed none of the space it occupied, leaving a
 *   tall empty rectangle in the well — which the owner photographed on 2026-09-20. A chevron
 *   offering a fold this cannot perform is the fake feature parity `docs/DESIGN.md` rejects
 *   by name, so the control and the curtain both went on 2026-09-20. The alternative is a
 *   finished Block drawn as DOM, whose height is its own; it was built and measured, and
 *   `docs/PERFORMANCE.md`'s "The glass well, form C" is what it costs.
 * - It cannot carry an alpha or a gradient. `backgroundColor` takes `#RRGGBB`, and the
 *   renderer masks the alpha byte off anyway (`CellColorResolver`, `rgba >> 8 &
 *   RGB_MASK`). So the card's fill is flat, and the glass the design draws it in lives on
 *   the panel around the well instead.
 *
 * **Everything hangs off xterm's own markers.** A marker moves with its line through
 * scrolling and reflow and disposes itself when the line is trimmed out of scrollback,
 * and `DecorationService.registerDecoration` wires `marker.onDispose` to the decoration's
 * own dispose. A marker whose line reads `-1` has already been disposed, which is the
 * state a marker registered while `vim` held the alternate screen is in the moment `vim`
 * exits, because `BufferSet.activateNormalBuffer` clears the alt buffer's markers, and
 * `registerDecoration` answers `undefined` for it.
 *
 * **A Block longer than the scrollback keeps its card**, which is the one place this
 * module does not simply follow the marker down. Its first row is trimmed out of the
 * buffer while it is still running, and disposing the card there drew nothing at all for
 * a Block whose output is still on screen: no card, no header and no sentence, which is
 * the silent disabled control `docs/DESIGN.md` refuses. So the card is re-anchored to the
 * buffer's first retained row instead and its header says the Block began before the
 * scrollback. **How many rows were lost is never stated**, because nothing observed one:
 * a disposed marker has no line, and `api.BlockSummary` carries bytes rather than rows.
 * The retained count is read off the buffer and may be.
 *
 * **The per-row clock is the same mechanism a third time.** The design draws the time each
 * line arrived down the left of a Block's body, and R6 refused it on the grounds that
 * `BlockSummary` carries one timestamp for the whole Block. That was overturned on
 * 2026-09-19: the *stored* record has no field for it, but this window knows when it
 * received the bytes, which is a real measurement of a real event. Two conditions travel
 * with it and both are held here rather than in the stylesheet — it is the receive time
 * and never the program's own (`formatReceived`), and a row nothing observed arriving
 * draws nothing (`Tint.at`, and the `null` `reanchorCard` passes). Where it is drawn is
 * `paintRowTime`, at the row's trailing end and only where the row has room. That is R16's
 * own answer. The owner overturned R16 on 2026-09-19 and bought the design's leading
 * column out of the grid, then reversed that on 2026-11-14 after seeing the reserved
 * column empty beside a bare prompt. `paintRowBand` is the diff ground's job at the same
 * edge, and its docblock says why the two are separate elements.
 *
 * Module state rather than React state, for the invariant `TerminalPane` is built on:
 * what changes per frame does not live in React. The card list is published through
 * `subscribeCards`, and a notification is sent only when something a reader can see has
 * changed, never on the `onRender` that fires for every decoration on every frame. The
 * clock is on that same side of the line: a stamp is written from `onRender` onto the
 * element xterm made, and no row ever becomes a React child.
 */

import type {
  IBufferLine,
  IDecoration,
  IDecorationOptions,
  IMarker,
  Terminal,
} from "@xterm/xterm";
import type { BlockStatus } from "../lib/api";
import type { Role } from "../design/tervin/roles";
import { DIFF_SCAN_START, scanDiffRow } from "./difflines";
import type { DiffKind, DiffScan } from "./difflines";
import { frontTrimEvidence, frontTrimmed, watchFrontTrims } from "./fronttrim";

/**
 * The most cards one window holds at once, across every pane.
 *
 * 500, which is the bound `TerminalPane`'s `handles.marks` has carried since Blocks
 * existed and for the same stated reason: xterm's own disposal is not enough on its own,
 * because a session that never scrolls trims nothing and would accumulate markers without
 * limit. The plan's global constraint is that form A raises it only to a number a
 * measurement supports, and no measurement has been taken; Task 3's second row is where
 * one comes from.
 */
export const MAX_CARDS = 500;

/**
 * The most row tints registered at once, across every pane.
 *
 * A new bound, because a card is one decoration per row rather than one per Block, and
 * 500 Blocks of 20 rows is 10,000 of them. That is the order of magnitude xterm's own
 * tracker filed its decoration performance bugs at: #4911 ("Mass decoration registration
 * and disposable is slow") is about sixteen thousand, and #5176 records that raising
 * search's highlight limit to 20,000 decorations "ends up blocking the renderer pretty
 * significantly". 2,000 was first set an order below that range as a guess, and it has
 * since been measured against the running window rather than against those reports:
 * `docs/PERFORMANCE.md`, "The glass well, form A", measurement (2), times
 * `BufferDecorationRenderer._doRefreshDecorations`, which visits every decoration on the
 * terminal on every rendered viewport change whether or not it is on screen. It reads
 * 0.67 ms at the 2,988 decoration elements 500 real Blocks produce under this bound,
 * 1.02 ms at 4,988 and 1.55 ms at 7,988, which is a straight line at about 0.2
 * microseconds a decoration, and then 29.78 ms at 12,988, which is a cliff and is in
 * every run that reached it.
 *
 * **Every one of those numbers is a floor, and the section says so at the rows rather
 * than only in a caveat.** The machine's screen was locked for the whole run, WebKit
 * serves a locked session no animation frames, and the harness had to queue
 * `requestAnimationFrame` and flush it itself. So a "frame" there is the product's own
 * callbacks run in order with none of the compositing that would follow them, and a
 * window somebody is looking at would read higher. The populations are not all real
 * either: 500 Blocks produce 2,988 elements under this bound and the 4,988, 7,988 and
 * 12,988 rows were reached by registering more decorations with a tint's own options,
 * so what they time is the walk over a population rather than a state a user reached.
 *
 * So the number stays at 2,000, on what those readings can carry: the population this
 * bound actually produces is the first of the rows, the slope through the next two is
 * flat, and the cliff is four times further out than anything the bound can reach. What
 * they do not carry is a claim about the frame budget, because a floor cannot make one.
 *
 * What happens at the ceiling is a choice and not an accident: the *oldest* card's rows
 * are dropped, and its header is kept. A Block that has scrolled far above the viewport
 * is still marked, and what is given up is a fill nobody is looking at. Refusing to draw
 * the card in front of the user would be the other end to give up, and it is the wrong
 * one.
 *
 * **This is also a per-card ceiling, and that is the answer to what a bound does when one
 * card alone asks for more than the whole budget.** A Block of ten thousand rows is a Block
 * whose fill cannot fit under any policy, and the eviction above is written to make room
 * *for* a card: run for one that will not fit whatever it evicts, it walks the whole list,
 * takes the fill off every card on screen, reaches the asking card and takes that too. That
 * is measured rather than reasoned. `docs/PERFORMANCE.md`'s row 2 attributed 67,466 row
 * tints to 500 cards each spanning the buffer, and the registry it left behind held **no
 * row tints at all**: every reader lost their fill to serve one card that did not get one
 * either. Serving nobody is the one outcome a bound can reach that is worse than every
 * alternative, so a card takes at most `MAX_ROW_TINTS` rows of fill and the eviction never
 * reaches the card it is evicting for.
 *
 * What the reader sees instead is a fill that stops part-way down a very long Block, which
 * is why `CardView.fillBounded` exists: the card says the ceiling decided its fill rather
 * than leaving a difference on screen with nothing behind it.
 */
export const MAX_ROW_TINTS = 2_000;

/**
 * The role a Block's Thread was launched under, where one is known.
 *
 * The design's header opens on a role avatar and a role label in the role's own colour
 * (`Tervin.dc.html:221-222`, the five pinned at `:413-419`). R5 decides who may carry
 * one: a role is a claim about what an agent is for, phase 3 put a `role_id` on a Task
 * and nothing yet carries it onto the Thread the Task launched, so this is `null` for
 * every Block today and the header draws **no element at all** for it. An empty label or
 * a grey `agent` would be the claim made quietly instead of loudly.
 */
export interface BlockRole {
  /** Which of the design's five glyphs and colours the role is drawn in. */
  icon: Role;
  /** The role's own name, as whoever defined the role wrote it. */
  label: string;
}

/** What the registry was told about a Block when its card was opened. */
export interface CardMeta {
  command: string;
  /**
   * A Thread ran this command, rather than somebody typing it.
   *
   * Observed from `BlockSummary.thread_id` and kept because it is the one fact about
   * authorship the event vocabulary carries. It draws nothing on its own: under R5 the
   * header's role pair is decided by `role` below, and "an agent, we cannot say which"
   * is not a role.
   */
  agent: boolean;
  /**
   * The role behind this Block, or null where none is known.
   *
   * Optional because the caller that has the answer does not exist yet: see `BlockRole`.
   * Absent and explicitly null are the same answer and both draw nothing.
   */
  role?: BlockRole | null;
  /**
   * The marker this card is opened on lives on the normal buffer.
   *
   * A fact about the marker rather than about the moment the card was opened, which is why
   * the caller states it instead of this module reading it: whoever registered the marker
   * is the only thing that saw which buffer was active then, and a marker registered at the
   * shell's prompt can reach `openCard` milliseconds later with a full-screen program
   * already holding the grid. Reading the active buffer here took a fast `vim`'s card away
   * at the next scrollback trim, because that trim was then read as the program exiting.
   *
   * It is an observation on both sides and never a deduction. False is as real an answer as
   * true, for a shell left drawing its prompt on a screen a program never restored, and it
   * is the only guard `reanchorCard` has left by the time it runs.
   */
  onNormalBuffer: boolean;
  /**
   * The Block runs in a Thread's worktree, where the host writes a checkpoint when it ends
   * (spec 017). What `cp_live` is drawn from while it runs; absent is false.
   */
  checkpointed?: boolean;
}

/** A checkpoint the host wrote for a Block, as `block://checkpoint` named it. */
export interface CardCheckpoint {
  /** `cp_` and the commit's first seven hex digits. */
  id: string;
  /** The ref, which is what `git checkout <ref> -- .` would take. */
  reference: string;
}

/**
 * One decoration, read back off what xterm did with it rather than off what was asked for.
 *
 * This shape used to be built from literals at the call site below, which made every
 * assertion about it a sentence agreeing with itself: a test could say the tint is
 * bottom-layer and full width while the module registered something else entirely. So
 * every field here is either observed on the element `BufferDecorationRenderer` made, or
 * read out of the very `IDecorationOptions` object that was handed to
 * `registerDecoration`, and each says which it is.
 *
 * `IDecoration`'s public surface is `marker`, `onRender`, `element` and an `options` that
 * is only `Pick<IDecorationOptions, 'overviewRulerOptions'>`, so xterm reports none of
 * this back. The element does: `_createElement` toggles `xterm-decoration-top-layer` for
 * a top-layer decoration and writes `width` and `height` in pixels from its own measured
 * cell, and `_refreshStyle` rewrites both on every refresh.
 */
export interface DecorationView {
  /**
   * `"top"` or `"bottom"`, from the class on the element, or null before it exists.
   *
   * Observed. Null is not "no layer": it is a decoration whose row has never been inside
   * the viewport, so `BufferDecorationRenderer` has not made an element for it yet.
   */
  layer: "bottom" | "top" | null;
  /** The element's width in pixels, as xterm computed it from its own cell. Observed. */
  widthPx: number | null;
  /** The element's height in pixels, the same way. Observed. */
  heightPx: number | null;
  /**
   * The `backgroundColor` this decoration was registered with, or null for none.
   *
   * The argument rather than an observation, because there is nothing to observe: a
   * background override is resolved per cell inside the renderer and never reaches an
   * attribute, a class or a style. It is read from the options object that was passed, so
   * it cannot disagree with what xterm holds.
   */
  backgroundColor: string | null;
  /** The `foregroundColor` it was registered with, the same way. */
  foregroundColor: string | null;
  /** The element itself, for a caller that has to portal into it. */
  element: HTMLElement | null;
}

/** A card, as the header portal and the tests read it. */
export interface CardView {
  blockId: string;
  command: string;
  agent: boolean;
  /** The role behind this Block, or null where none is known. See `BlockRole`. */
  role: BlockRole | null;
  status: BlockStatus;
  durationMs: number | null;
  /** The shell's exit status, or null while running or when none was reported. */
  exitCode: number | null;
  /**
   * The checkpoint the host named, `"live"` while the Block runs in a Thread worktree, or
   * null: before the host answers, outside a worktree, and after a refused write.
   */
  checkpoint: CardCheckpoint | "live" | null;
  /** Rows this Block occupies, its own prompt row included. At least one. */
  rows: number;
  /**
   * This Block's own first row has left the buffer, so `rows` is what is left of it.
   *
   * The card is anchored to the buffer's first retained row and the header says so. What
   * is not said anywhere is how many rows went: nothing observed a count.
   */
  beganBeforeScrollback: boolean;
  /**
   * Fewer of this Block's rows are filled than it has, and `MAX_ROW_TINTS` is why.
   *
   * Two ways to reach it and one sentence for both, because what a reader can act on is
   * the same either way: the ceiling evicted this card's fill to make room for a newer
   * one, or the Block is longer than the whole budget and its fill stops at the budget.
   * False while a running card is still catching up with its own output, which is a frame
   * rather than a decision.
   */
  fillBounded: boolean;
  /** The buffer line the Block starts on, right now. */
  startLine: number;
  tints: DecorationView[];
  /**
   * When this window received each of the rows `tints` covers, in the same order.
   *
   * `null` for a row nothing observed arriving: a card rebuilt on rows a scrollback trim
   * or a supervisor's replay put under it has no such moment, and this says so rather than
   * offering the moment the rebuild happened. See `formatReceived` for what the number is,
   * which is not the time the program wrote the line.
   */
  times: (number | null)[];
  header: DecorationView | null;
  accent: DecorationView | null;
  /**
   * The element xterm drew the header decoration into, or null.
   *
   * The same element `header.element` holds, lifted to the top of the view because the
   * portal is what most callers want and reaching through a nullable decoration for it
   * reads as an accident. Null until the Block's own row has been inside the viewport
   * once: `BufferDecorationRenderer._refreshStyle` creates the element lazily and leaves
   * `decoration.element` undefined for a decoration that has only ever been off screen.
   */
  element: HTMLElement | null;
}

/**
 * A decoration and the options it was registered with, kept together.
 *
 * The options object is the one that was passed, not a copy: a copy is a second record
 * free to drift from the first, which is the whole defect this shape was rewritten to
 * close.
 */
interface Held {
  decoration: IDecoration;
  options: IDecorationOptions;
}

interface Tint extends Held {
  marker: IMarker;
  /**
   * The diff scan's state entering this row, so the row can be read a second time.
   *
   * The last tint of a growing card is registered on the row the cursor is on, which may
   * hold nothing yet and hold `+ const x = 1` a frame later. `settleLastRow` reads it
   * again from here rather than from the start of the Block, which is what keeps the
   * re-read a constant rather than a walk.
   */
  enter: DiffScan;
  /** The `backgroundColor` this row was registered with: the card's fill, or a diff's. */
  ground: string;
  /**
   * That ground is a diff's rather than the card's, so the stamp draws it behind itself.
   *
   * **This is a decision about the selection and not about colour.** A decoration's
   * element is `z-index: 6` and xterm's selection layer is `z-index: 1`, so anything
   * opaque on this element covers the highlight under it. On an ordinary row the band
   * would run from a short line's last character to the right edge and swallow most of
   * that row's highlight for nothing: the cells there are already the card's fill.
   *
   * On a diff row it is worth the trailing columns, because it is the only thing that
   * carries the ground past the last glyph under xterm's DOM renderer:
   * `DomRendererRowFactory` trims the row to `getNoBgTrimmedLength()` and emits no span
   * after it, where WebGL's `RectangleRenderer` walks every column of every row. What it
   * costs is the highlight over blank cells at the end of a *diff* row, which hold no text
   * to read.
   */
  banded: boolean;
  /**
   * When *this window* received this row, or null where nothing observed it arriving.
   *
   * See `formatReceived` for what the number is and, just as importantly, what it is not.
   */
  at: number | null;
  /**
   * Columns of this row that hold text, right-hand padding removed, at the last read.
   *
   * Columns and not code units, which is what it counted until the stamp came back to the
   * trailing edge: a row of wide glyphs is two columns a character, and a count that was
   * half the truth would draw the time over the end of a line of them. `usedColumns` walks
   * the row's cells from the right for it. Two readers: `paintRowTime`, which asks whether
   * the figure fits after it, and `paintRowBand`, which starts a diff's ground there.
   */
  used: number;
  /**
   * This row has been read a second time and is not the row the cursor is filling.
   *
   * False for the newest row of a growing card, which is being written a character at a
   * time: `used` is a frame out of date there, and a time or a band placed from it would
   * sit over the glyphs the next frame writes. `settleLastRow` is what turns it true, on the pass
   * that adds a row below this one or seals the Block.
   */
  settled: boolean;
}

interface Card {
  blockId: string;
  term: Terminal;
  meta: CardMeta;
  start: IMarker;
  /**
   * The Block's last row, on the shell's own `133;D`, or null when none was seen.
   *
   * Null while the command runs, because a running Block's last row is the cursor's and
   * `growOpenCards` reads that every frame. It stops being null at the mark the shell
   * writes when the command ends, which is parsed in the byte stream and so cannot arrive
   * after the next command's output; `block://finished` crosses a different transport and
   * can, which is the whole reason this is not read off the cursor there.
   *
   * **Null after the command has ended is an answer rather than a gap.** A pane with no
   * shell integration writes no `133;D` and `on_session_end` closes a Block with no mark at
   * all. Nothing then observed where this Block stopped, so the card keeps the rows it had
   * and no later end is invented for it: a re-anchor with no end lets the card go rather than
   * measuring to a cursor that is the next command's. A mark the pairing let go of at its
   * bound arrives here as a null too, and the card it would have closed has already been
   * sealed by that same mark, which is where its rows came from.
   *
   * When this marker is disposed it is set back to null, because a Block whose last row has
   * left the buffer has no observed end any more. One marker per card, against the up to
   * `MAX_ROW_TINTS` its rows already cost, and it is what lets a card *shrink*: without it
   * a finished card would go on drawing an accent bar over the rows the next command wrote.
   */
  end: IMarker | null;
  /**
   * An end was observed for this Block once, whatever became of the marker.
   *
   * The difference between "nothing has said where this Block stops" and "the row it stopped
   * on has since left the buffer", which `end` alone cannot hold because a disposed marker
   * sets it back to null. Only the first of those two may be measured to the cursor, and
   * only while the Block is still running: once the shell has said where a Block ended, the
   * cursor is the next command's and a card that followed it would grow over that command's
   * rows on the next frame.
   *
   * `sealCard` reads this and not `end`, for the same reason one step on: a card whose end
   * row was erased while its `block://finished` was still crossing has `end` back at null and
   * a status still reading running, and taking it as open again would seal it a second time
   * on the *next* command's `133;D`.
   */
  sealed: boolean;
  /**
   * This card's marker lives on the normal buffer, as `CardMeta.onNormalBuffer` stated it.
   *
   * A marker registered while a full-screen program held the grid is disposed wholesale by
   * `BufferSet.activateNormalBuffer` when the program exits, and the rows under it then
   * belong to the shell rather than to the Block. Re-anchoring one of those would put a
   * card over somebody else's output, so only a card on the normal buffer chases.
   */
  onNormalBuffer: boolean;
  /** The frame callback that will re-anchor this card, or null when none is pending. */
  reanchor: number | null;
  /**
   * This card's own row was trimmed off the front of the buffer, or null before it is known.
   *
   * Written from a microtask scheduled at the marker's disposal and read from the frame the
   * re-anchor is deferred to, which is always the later of the two. Null is "no disposal has
   * been classified", which is the state every live card is in and the state a card whose
   * classification never ran is left in: a re-anchor reads it as "not a trim", because a
   * card that cannot say its rows moved down has nothing to move down to.
   */
  trimmed: boolean | null;
  beganBeforeScrollback: boolean;
  status: BlockStatus;
  durationMs: number | null;
  exitCode: number | null;
  checkpoint: CardCheckpoint | null;
  rows: number;
  header: Held | null;
  element: HTMLElement | null;
  accent: Held | null;
  accentRows: number;
  tints: Tint[];
  /**
   * The diff scan's state entering the first row this card has not read yet.
   *
   * Per card, because a hunk is inside one command's output and the command after it
   * starts outside every hunk. Kept here rather than derived, because deriving it means
   * reading every row of the Block again on every frame that adds one.
   */
  diffScan: DiffScan;
  /**
   * The bound took this card's rows, and they are not coming back.
   *
   * Without it the drop is a live-lock rather than an eviction: `enforceBounds` disposes
   * the oldest card's tints, the next `extendCard` on it registers them again, and the
   * registry spends every frame trading the same two thousand decorations. Permanent is
   * also the honest reading of what the ceiling means.
   */
  tintsDropped: boolean;
}

/** Every open card, in the order they were opened. Insertion order is `Map`'s own. */
const cards = new Map<string, Card>();

/**
 * The `onRender` subscription that grows a running Block's card, one per terminal.
 *
 * `open` is the running cards on that terminal, held as a set rather than derived from
 * the global map, and it is what makes the per-frame path cheap enough to justify: with
 * nothing running, a frame is one map lookup and one size check, and with a command
 * running it walks that command rather than every card in the window.
 */
const growers = new Map<
  Terminal,
  { dispose: () => void; cards: number; open: Set<Card> }
>();

const listeners = new Set<() => void>();

/**
 * Bumped whenever something a reader can see has changed.
 *
 * A number rather than the array, because `useSyncExternalStore` compares snapshots by
 * identity and a fresh array each call is an infinite render. `cardsOn` builds the array
 * on demand and this is what says it is worth rebuilding.
 */
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** Subscribe to card changes. Returns the unsubscribe. */
export function subscribeCards(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The value that changes when the cards do. */
export function cardsVersion(): number {
  return version;
}

/**
 * Register a decoration and keep the options object that was handed to xterm.
 *
 * One function, so no call site can hold a decoration without the arguments it was made
 * from. `cardsOn` reads those arguments for the two facts the DOM cannot report, and a
 * second copy of them anywhere would be a record free to drift from the registration.
 */
function register(term: Terminal, options: IDecorationOptions): Held | null {
  const decoration = term.registerDecoration(options);
  return decoration ? { decoration, options } : null;
}

/**
 * One decoration, as much of it as anything outside this module can actually check.
 *
 * The layer and the geometry come off the element, which is where xterm wrote them; the
 * two colours come off the options object, which is where xterm read them. Nothing here
 * is a value this module made up for the occasion.
 */
function viewOf(held: Held | null): DecorationView | null {
  if (!held) return null;
  const element = held.decoration.element ?? null;
  return {
    layer: element
      ? element.classList.contains("xterm-decoration-top-layer")
        ? "top"
        : "bottom"
      : null,
    widthPx: pixels(element?.style.width),
    heightPx: pixels(element?.style.height),
    backgroundColor: held.options.backgroundColor ?? null,
    foregroundColor: held.options.foregroundColor ?? null,
    element,
  };
}

/** A CSS length xterm wrote, as a number, or null when it has written none yet. */
function pixels(value: string | undefined): number | null {
  if (!value) return null;
  const measure = Number.parseFloat(value);
  return Number.isFinite(measure) ? measure : null;
}

/**
 * A colour the chrome wrote, as the `#RRGGBB` xterm insists on, or null.
 *
 * Null rather than a fallback literal, and the two callers act on it differently: a tint
 * with no colour is not registered at all, because a card drawn in a guessed colour is a
 * card that could be light-on-light. The header has no such problem, because it colours
 * itself from the stylesheet, where a missing property drops the declaration rather than
 * painting the wrong thing.
 *
 * The inline read first, because a property written inline on the root costs nothing to
 * read back; `theme.css` is where these come from, through `getComputedStyle`.
 */
function chromeColour(name: string): string | null {
  const root = document.documentElement;
  const inline = root.style.getPropertyValue(name).trim();
  const value = inline || getComputedStyle(root).getPropertyValue(name).trim();
  return /^#[0-9A-Fa-f]{6}$/.test(value) ? value : null;
}

/**
 * The alpha the design tints a diff row with, over whatever ground the row is on.
 *
 * The design's green at 14% and its red at 14%, at `Tervin.dc.html:485-491`, and the same
 * alpha is already in `themes.ts` as `diffAdd` and `diffDel`. Those two are
 * `color-mix(... , transparent)` and cannot be used here: `IDecorationOptions.background
 * Color` takes `#RRGGBB` and the renderer masks the alpha byte off regardless
 * (`CellColorResolver`, which shifts the colour right by eight bits and masks it). So the
 * composite is done here, over the card's own fill, which is what the row would otherwise
 * have been painted.
 */
const DIFF_GROUND_ALPHA = 0.14;

/**
 * One colour laid over another at an alpha, as the `#RRGGBB` xterm insists on.
 *
 * Computed rather than pinned, so that the two tokens it reads stay the authority: the
 * design's literal falls out of it the moment `--success` is the design's green and
 * `--terminal-card` is the design's card, and a table of composites here would be
 * a second copy of both free to drift from them.
 */
function over(top: string, alpha: number, bottom: string): string {
  const channel = (at: number): string => {
    const a = Number.parseInt(top.slice(at, at + 2), 16);
    const b = Number.parseInt(bottom.slice(at, at + 2), 16);
    return Math.round(b + (a - b) * alpha)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/**
 * The ground one row of a Block is painted with: the card's fill, or a diff's.
 *
 * Falls back to the card's fill when the chrome has written no state colour, rather than
 * to a literal: a diff row drawn in a colour nothing declared is a row claiming a fact in
 * a colour the reader cannot map back to anything.
 */
function groundFor(kind: DiffKind, card: string): string {
  if (!kind) return card;
  const state = chromeColour(kind === "add" ? "--success" : "--destructive");
  return state ? over(state, DIFF_GROUND_ALPHA, card) : card;
}

/** One row of a Block, read once for both of the things a tint needs from it. */
interface RowRead {
  /** The diff scan's state after this row. */
  exit: DiffScan;
  /** How much of the row holds text. See `Tint.used`. */
  used: number;
}

/**
 * Read one row of a Block: the diff scan's state after it, and how wide its text is.
 *
 * `translateToString(true)` allocates the row, which is a string per row of output. It is
 * paid on the same path that already registers a marker and a decoration for that row —
 * both of which cost more — and it is paid once per row rather than once per frame,
 * because a row is only read when its tint is registered and once again when it stops
 * being the row the cursor is on. The width is a second walk of the same row, cells this
 * time, for the reason `Tint.used` gives.
 */
function readRow(term: Terminal, line: number, enter: DiffScan): RowRead {
  const row = term.buffer.active.getLine(line);
  if (!row) return { exit: { inHunk: enter.inHunk, last: null }, used: 0 };
  const text = row.translateToString(true);
  return { exit: scanDiffRow(enter, text, row.isWrapped), used: usedColumns(term, row) };
}

/**
 * How many columns of a row hold text, trailing blanks left out.
 *
 * From the right, stopping at the first cell that holds something, so a short line in a
 * wide pane costs the blank cells after it and no more. One cell object is reused for the
 * whole walk: `getCell` allocates one per call otherwise, and this runs for every row of
 * output. A wide glyph's own cell reports a width of two and the cell after it holds
 * nothing, which is why the answer is the cell's column plus its width.
 */
function usedColumns(term: Terminal, row: IBufferLine): number {
  const cell = term.buffer.active.getNullCell();
  for (let x = row.length - 1; x >= 0; x--) {
    if (row.getCell(x, cell)?.getChars().trim()) return x + cell.getWidth();
  }
  return 0;
}

/**
 * A received-at time, as a row's trailing end writes it.
 *
 * **This is the time the bytes reached this window, and it is not the time the program
 * wrote them.** The two differ by however long the program's own buffering held the line,
 * which under a pipe is not milliseconds: `cargo test` behind a pipe can hand over a
 * screenful at once, and every row of it is stamped with the moment Tervin saw it rather
 * than with the moment each test finished. Nothing in the tree times a line at the source
 * — `BlockSummary` carries one timestamp for the whole Block — so the figure about the
 * *command* stays where it was, which is the duration in the card's own header, and this
 * one is only ever about the arrival.
 *
 * Local time and seconds only, which is what the design draws (`Tervin.dc.html:482-496`).
 * A row from a session that ran yesterday keeps a wall-clock time with no date on it; that
 * is not a case this column can reach, because a row Tervin did not receive draws nothing
 * at all.
 */
function formatReceived(at: number): string {
  const when = new Date(at);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(when.getHours())}:${pad(when.getMinutes())}:${pad(when.getSeconds())}`;
}

/**
 * Find or make one of this row's two children on the decoration xterm handed back.
 *
 * A class check rather than a `querySelector`, because this runs for every decoration on
 * the terminal on every refresh and there are exactly two children to walk. A child that
 * is not either of them is left alone, so a third one day is a miss rather than a stamp
 * written into somebody else's element.
 */
function childFor(element: HTMLElement, className: string): HTMLElement {
  for (const child of element.children) {
    if (child.classList.contains(className)) return child as HTMLElement;
  }
  const made = document.createElement("span");
  made.className = className;
  element.appendChild(made);
  return made;
}

/**
 * The blank columns a row needs at its end before its received-at time is drawn there.
 *
 * `10:42:11` is eight glyphs at 11.5px, in a mono face advancing about
 * 0.6em: 55.2px, and the stylesheet puts the design's 10px gap before it, so 65.2px. A
 * terminal cell is about 0.618 of the font size (8.0361px measured at 13), and the
 * smallest size Settings offers is 9, a cell of 5.56px: 65.2 / 5.56 is 11.7. Twelve is
 * that rounded up, so the figure clears the text at every size the product can be set to,
 * with room to spare at the larger ones. A count of columns rather than a measurement of
 * the element, on purpose: this runs on every refresh of every decoration, and reading a
 * width there is a layout per row per frame.
 */
const STAMP_COLUMNS = 12;

/**
 * Draw the row's received-at time at its trailing end, where the row has room for it.
 *
 * **The time costs no column, and that is the owner's decision of 2026-11-14.** The design
 * draws it down the leading edge of a Block's body. R16 put it at the trailing end, because
 * a terminal has no column to give; the owner overturned that on 2026-09-19 and the grid
 * was inset by a reserved gutter, about eleven columns of every pane; and the owner then
 * reversed the overturn after seeing it, because beside a bare prompt the reserved column
 * is empty and reads as a layout bug. So this is R16's shape again: the figure sits over
 * the blank cells after a row's text.
 *
 * **Three things have to be true and the absence of any one draws nothing.** This window
 * saw the row arrive (`Tint.at`, the second of R6's two honesty conditions); the row is not
 * the one the cursor is still filling (`Tint.settled`), whose width is a frame out of date;
 * and `STAMP_COLUMNS` blank columns follow its text. A row with no room has no figure and
 * no hover: the arrival of a line that fills the pane is not shown anywhere, which is what
 * taking the column back costs. The Block's own duration is in its header.
 *
 * Fired by `BufferDecorationRenderer` on every refresh for every decoration on the
 * terminal, on screen or not, so everything here is idempotent writes: no buffer is read,
 * nothing is allocated for a row whose stamp has not changed, and no element is made for a
 * row that draws none.
 */
function paintRowTime(term: Terminal, tint: Tint, element: HTMLElement): void {
  const at = tint.at;
  const room = tint.settled && term.cols - tint.used >= STAMP_COLUMNS;
  if (at === null || !room) {
    // Removed rather than emptied: an empty element with pointer events is a hover target
    // that says nothing. One lookup, for the reason the band's removal is.
    [...element.children].find((child) => child.classList.contains("block-card-time"))?.remove();
    return;
  }
  const drawn = childFor(element, "block-card-time");
  const text = formatReceived(at);
  if (drawn.textContent === text) return;
  drawn.textContent = text;
  // **The naming R6's overturn made a condition, on the figure itself.** Eight digits in
  // a terminal read as the program's own clock unless something says otherwise, and this
  // is the only surface in the well that can say it where the figure is. The stylesheet
  // gives this element pointer events back so the sentence is reachable; `mousedown`
  // still reaches xterm, which listens on `.xterm` and therefore on every ancestor of
  // this, so a selection that starts on it works as it does over a bare row.
  drawn.title = `Tervin received this line at ${text}. That is when it reached this window, not when the program wrote it.`;
}

/**
 * Carry a diff row's ground from its last glyph to the card's trailing edge.
 *
 * **A second element beside the stamp, and never the same one.** A
 * diff row's ground is a cell colour override, and xterm's DOM renderer trims each row to
 * `getNoBgTrimmedLength()` and emits no span after it — so under that renderer, which is
 * the rung the GPU fallback ladder actually lands on, a diff's green stops at the text
 * where WebGL's `RectangleRenderer` paints every column. The stamp is drawn over it,
 * above it in the stacking order, on a diff row that has room for one.
 *
 * **Only on a diff row**, and only once the row has been read a second time. See
 * `Tint.banded` for the first — an opaque band over an ordinary row's trailing cells would
 * swallow that row's selection for nothing — and `Tint.settled` for the second: the row the
 * cursor is filling has a width a frame out of date, and a band placed from it would sit
 * over the glyph the next frame writes.
 *
 * It asks nothing about the time. A re-anchored row whose arrival this window never saw
 * still had its diff scanned, and a ground that stops short is a defect either way.
 */
function paintRowBand(term: Terminal, tint: Tint, element: HTMLElement): void {
  const cols = term.cols;
  if (!tint.banded || !tint.settled || cols <= 0) {
    // `children` is live, so the removal is found first and done after: taking an element
    // out from under the walk moves every one behind it up an index and skips the next.
    // There is only ever one, which is what makes a single lookup right rather than a loop.
    const found = [...element.children].find((child) =>
      child.classList.contains("block-card-band"),
    );
    found?.remove();
    return;
  }
  const drawn = childFor(element, "block-card-band");
  const left = `${((tint.used / cols) * 100).toFixed(4)}%`;
  if (drawn.style.left !== left) drawn.style.left = left;
  if (drawn.dataset.ground !== tint.ground) {
    drawn.dataset.ground = tint.ground;
    drawn.style.background = tint.ground;
  }
}

/** Draw this row's time and its trailing band whenever xterm refreshes its decoration. */
function watchRowTime(term: Terminal, tint: Tint): void {
  tint.decoration.onRender((element) => {
    paintRowTime(term, tint, element);
    paintRowBand(term, tint, element);
  });
}

/**
 * A marker on an absolute buffer line, or null.
 *
 * `registerMarker` counts from the terminal's own cursor rather than from the top of the
 * buffer, so the offset is the distance between the two. The same arithmetic
 * `TerminalPane`'s vi-mode cursor does, and the same reason it is written out: there is
 * no API that takes a line.
 */
function markerAt(term: Terminal, line: number): IMarker | null {
  const buffer = term.buffer.active;
  if (line < 0 || line >= buffer.length) return null;
  return term.registerMarker(line - (buffer.baseY + buffer.cursorY)) ?? null;
}

/**
 * Row tints held right now, across every terminal.
 *
 * A counter rather than a walk, because `enforceBounds` asks this once per `openCard` and
 * once per `extendCard`, and `extendCard` runs from a frame callback.
 */
let tints = 0;

function disposeTints(card: Card): void {
  for (const tint of card.tints) {
    tint.decoration.dispose();
    // Row zero's tint sits on the Block's *own* marker, so that a card that has only its
    // prompt row costs one marker rather than two. Disposing it here would take the whole
    // card down through `start.onDispose`, which is what dropping a card's rows at the
    // ceiling did until this line existed: the eviction removed the Block instead of its
    // fill, and then removed the next one, and the next.
    if (tint.marker !== card.start) tint.marker.dispose();
  }
  tints -= card.tints.length;
  card.tints = [];
  // Back to the state a Block's first row is read in, because the rows that carried the
  // scan this far have gone. Without it the next row registered on this card would be
  // read as though it were still inside whatever hunk the evicted rows ended in.
  card.diffScan = DIFF_SCAN_START;
}

function disposeCard(card: Card): void {
  // Out of the registry first, so the `start.onDispose` below finds no card under this id
  // and neither runs this function a second time nor re-anchors what is being let go.
  cards.delete(card.blockId);
  if (card.reanchor !== null) {
    cancelAnimationFrame(card.reanchor);
    card.reanchor = null;
  }
  disposeTints(card);
  card.header?.decoration.dispose();
  card.accent?.decoration.dispose();
  card.header = null;
  card.accent = null;
  card.element = null;
  if (card.end && !card.end.isDisposed) card.end.dispose();
  card.end = null;
  if (!card.start.isDisposed) card.start.dispose();
  releaseGrower(card.term, card);
}

/**
 * Watch this card's own marker, so the card outlives the row it was opened on.
 *
 * Re-registered on every re-anchor, because the marker it follows is a new one each time
 * and a marker's `onDispose` cannot be moved.
 */
function watchStart(card: Card): void {
  card.start.onDispose(() => {
    // The registry has already let this card go: `disposeCard` removes it from the map
    // before it disposes this marker, so that path is not a trim and draws nothing again.
    if (cards.get(card.blockId) !== card) return;
    // Captured here because here is the only moment the buffer is in the state that killed
    // this row, and settled in a microtask because the verdict needs the whole parse run to
    // have finished. See `fronttrim.ts` for both halves of that.
    const at = frontTrimEvidence(card.term);
    card.trimmed = null;
    queueMicrotask(() => {
      if (cards.get(card.blockId) !== card) return;
      card.trimmed = frontTrimmed(card.term, at);
    });
    scheduleReanchor(card);
  });
}

/**
 * Re-anchor at most once an animation frame, however many lines were trimmed in it.
 *
 * The row a re-anchored card sits on is the buffer's first, which the very next line
 * trims out again while the Block is still running, so the chase is as fast as the output
 * is. A header re-created per trimmed line is ten thousand React renders a second at ten
 * thousand lines a second, because the header is the one piece of a card that is a React
 * portal. One per frame is the bound `growOpenCards` and the row tints already live under,
 * and it is the rate a person can see anyway.
 */
function scheduleReanchor(card: Card): void {
  if (card.reanchor !== null) return;
  card.reanchor = requestAnimationFrame(() => {
    card.reanchor = null;
    reanchorCard(card);
  });
}

/** Drop the tints whose rows have left the buffer, and give their places back to the bound. */
function pruneTints(card: Card): void {
  const live = card.tints.filter((tint) => !tint.marker.isDisposed);
  tints -= card.tints.length - live.length;
  // The survivors are the Block's retained rows in order, which is what lets `refreshTints`
  // go on treating a tint's index as its row: a trim takes rows off the front, so the rows
  // that are left are the last ones and they are still contiguous from the new first row.
  card.tints = live;
}

/**
 * The Block's first row has been trimmed, so move the whole card down to the buffer's.
 *
 * Everything a card draws hangs off `card.start`, and xterm disposed all of it with the
 * marker. This registers a marker on absolute line 0 and builds the card again on it: the
 * rows still in the buffer are the Block's last ones, because a trim takes rows off the
 * front and everything above this Block went before it did.
 */
function reanchorCard(card: Card): void {
  if (cards.get(card.blockId) !== card) return;
  const term = card.term;
  const buffer = term.buffer.active;
  // Not every disposed marker is a trimmed row, and each of the ways it is not would put
  // this card over rows that are not the Block's. `onNormalBuffer` and the buffer type are
  // the alternate screen from both ends; `card.trimmed` is the sentinel on the buffer's own
  // first line, which is what tells a trim from the `\x1b[2J` a full-screen program opens
  // with and from the `CSI M` a program deletes a line with. It used to be "the buffer holds
  // every row it can", which both of those are also true of.
  //
  // The first of the three is where a Block gets nothing at all rather than a header with
  // no rows under it, and that follows from what a card here *is*: the header is a
  // decoration on a row of the live terminal, and a Block whose only row was on a screen the
  // program took away has no row of its own to hang one on. Absolute line 0 is the only row
  // available and it belongs to other commands, which is the claim this branch exists to
  // refuse. So the card goes, and the Block is one the well says nothing about rather than
  // one it misplaces.
  if (!card.onNormalBuffer || buffer.type !== "normal" || card.trimmed !== true) {
    disposeCard(card);
    notify();
    return;
  }
  const start = markerAt(term, 0);
  if (!start) {
    disposeCard(card);
    notify();
    return;
  }

  // What is left of the Block, counted from the buffer's first row: the marker the shell's
  // own `133;D` left on its last row, or the cursor's row while it is still running. A
  // Block that has ended with no such marker has nothing here that can say where it
  // stopped, and the cursor by then is whatever the command after it has written, so the
  // card goes rather than claiming a count off another command's output. An end that was
  // trimmed too is the same answer arrived at from the other side: no row of this Block is
  // in the buffer at all.
  const last = card.end
    ? card.end.line
    : !card.sealed && card.status === "running"
      ? buffer.baseY + buffer.cursorY
      : -1;
  if (last < 0) {
    start.dispose();
    disposeCard(card);
    notify();
    return;
  }

  card.start = start;
  // Back to "no disposal has been classified", so the next one is decided on its own
  // evidence rather than on this one's. A card that has been trimmed once is not a card
  // every later disposal may be read as a trim for.
  card.trimmed = null;
  card.beganBeforeScrollback = true;
  card.rows = Math.max(1, last + 1);
  watchStart(card);

  // The header's element went with the decoration, so React is told to stop portalling
  // into one xterm has already detached.
  card.header?.decoration.dispose();
  card.header = null;
  card.element = null;
  card.accentRows = 0;
  pruneTints(card);
  if (!openHeader(card)) {
    disposeCard(card);
    notify();
    return;
  }
  refreshAccent(card);
  // **Null, and it is the second of R6's two honesty conditions.** The rows this card is
  // being rebuilt on were received before the trim that brought it here — and after a
  // supervisor handed a session back, they may have been received by the process that is
  // gone rather than by this window at all. `pruneTints` keeps the survivors and their own
  // times with them; anything re-created from here draws no clock. The card goes on
  // stamping ordinary growth, because `extendCard` passes the frame it grew in.
  refreshTints(card, null);
  enforceBounds(card);
  notify();
}

/**
 * Register the header on the card's current marker.
 *
 * `layer: "top"` so the header's own controls take clicks: the class raises the element's
 * `z-index` from 6 to 7, above the bottom-layer tints it sits on.
 */
function openHeader(card: Card): boolean {
  const header = register(card.term, {
    marker: card.start,
    x: 0,
    width: card.term.cols,
    height: 1,
    layer: "top",
  });
  if (!header) return false;
  card.header = header;
  header.decoration.onRender((element) => {
    // Fired on every refresh with the same element, so the class is idempotent and the
    // notification is not: React is told when the element it portals into appears, and
    // never again for the same one.
    element.classList.add("block-card-header-slot");
    if (card.element === element) return;
    card.element = element;
    notify();
  });
  return true;
}

/**
 * Bring both counts back under their ceilings, oldest first.
 *
 * The card bound is enforced before the tint bound so that a card evicted whole takes its
 * own rows with it and is not counted twice.
 *
 * `serving` is the card whose own registration brought the count here, and it is the one
 * card the tint loop may not take the fill off. Every caller has one, because a bound is
 * only ever enforced after something asked for room. Without it the loop is not an eviction
 * at all in the case that matters: it walks from the oldest, and the oldest card is the
 * newest card whenever the newest card is the only one there is, or whenever a long-running
 * Block at the top of the list is the one still growing. `MAX_ROW_TINTS` argues why a card
 * that asks for more than the budget still gets the budget rather than nothing.
 */
function enforceBounds(serving: Card): void {
  for (const card of [...cards.values()]) {
    if (cards.size <= MAX_CARDS) break;
    disposeCard(card);
  }
  if (tints <= MAX_ROW_TINTS) return;
  for (const card of cards.values()) {
    if (tints <= MAX_ROW_TINTS) break;
    if (card === serving || card.tints.length === 0) continue;
    disposeTints(card);
    card.tintsDropped = true;
  }
}

/**
 * Watch this terminal's frames so a running Block's card grows with its output.
 *
 * One subscription per terminal, reference-counted by the cards on it, because the
 * alternative is a card that shows a header and one tinted row until the command ends.
 * `onRender` fires at most once per animation frame, and on the common path, which is a
 * shell sitting at a prompt, the work inside it is a map lookup and a size check.
 */
function holdGrower(term: Terminal, card: Card): void {
  const held = growers.get(term);
  if (held) {
    held.cards += 1;
    held.open.add(card);
    return;
  }
  const subscription = term.onRender(() => growOpenCards(term));
  growers.set(term, {
    dispose: () => subscription.dispose(),
    cards: 1,
    open: new Set([card]),
  });
}

function releaseGrower(term: Terminal, card: Card): void {
  const held = growers.get(term);
  if (!held) return;
  held.open.delete(card);
  held.cards -= 1;
  if (held.cards > 0) return;
  held.dispose();
  growers.delete(term);
}

/** This card has stopped running, so no frame need look at it again. */
function closeGrower(card: Card): void {
  growers.get(card.term)?.open.delete(card);
}

/** Extend every still-running card on this terminal to the rows its output now covers. */
function growOpenCards(term: Terminal): void {
  // The two reads the comment on `holdGrower` claims, and they are what a frame costs on a
  // terminal whose shell is sitting at a prompt: this used to walk every card in the
  // window on every frame of every pane.
  const held = growers.get(term);
  if (!held || held.open.size === 0) return;
  const buffer = term.buffer.active;
  // Nothing grows while a full-screen program owns the grid. `block-engine` counts rather
  // than captures there, the decoration elements are hidden anyway, and a marker
  // registered against the alternate buffer dies when the program exits.
  if (buffer.type === "alternate") return;
  for (const card of [...held.open]) {
    const line = card.start.line;
    if (line < 0) continue;
    const rows = buffer.baseY + buffer.cursorY - line + 1;
    if (rows > card.rows) extendCard(card.blockId, rows);
  }
}

/**
 * Open a card for a Block that has just started.
 *
 * Answers false when there is nothing to draw on: a marker the terminal has already
 * disposed, or a Block already open under this id. Both are silent rather than thrown,
 * because both are ordinary: a `vim` that exits between the event and the write callback
 * produces the first, and a duplicate event produces the second.
 */
export function openCard(
  term: Terminal,
  blockId: string,
  start: IMarker,
  meta: CardMeta,
): boolean {
  if (start.isDisposed || start.line < 0) return false;
  if (cards.has(blockId)) return false;
  // Armed before the card's own marker can die, because the sentinel is only evidence about
  // the trims that happen after it is registered.
  watchFrontTrims(term);

  const card: Card = {
    blockId,
    term,
    meta,
    start,
    end: null,
    sealed: false,
    onNormalBuffer: meta.onNormalBuffer,
    reanchor: null,
    trimmed: null,
    beganBeforeScrollback: false,
    status: "running",
    checkpoint: null,
    durationMs: null,
    exitCode: null,
    rows: 1,
    header: null,
    element: null,
    accent: null,
    accentRows: 0,
    tints: [],
    diffScan: DIFF_SCAN_START,
    tintsDropped: false,
  };

  if (!openHeader(card)) return false;

  cards.set(blockId, card);
  holdGrower(term, card);
  // Everything the card owns hangs off this marker, so xterm trimming the Block's first
  // row out of scrollback takes all of it. The decorations dispose themselves, which
  // `DecorationService` wires; what this watches for is the card that has rows left.
  watchStart(card);

  refreshAccent(card);
  // The Block's own prompt row, which this window has this moment been told about.
  refreshTints(card, Date.now());
  enforceBounds(card);
  notify();
  return true;
}

/**
 * Grow a card to cover `rows` of the buffer.
 *
 * Only upwards. A Block's rows do not un-happen, and a shrink would mean disposing tints
 * on rows the user can still see the command's output on.
 */
export function extendCard(blockId: string, rows: number): void {
  const card = cards.get(blockId);
  if (!card || rows <= card.rows) return;
  card.rows = rows;
  refreshAccent(card);
  // One number for every row this pass adds, because a burst of output is one frame and
  // the rows in it did arrive together. This is the path the times come down on: the
  // grower calls it from `onRender` for each frame that puts the cursor on a new row.
  refreshTints(card, Date.now());
  enforceBounds(card);
  notify();
}

/**
 * Set the card's rows to a count something observed, up or down.
 *
 * Down as well as up, which `extendCard` deliberately cannot do: a card whose end was
 * marked while the finish event was still in flight has already grown to the cursor, and
 * the rows past the mark belong to the command after it. The tints are the only handle
 * that has to be taken back by hand, because they are one decoration per row and are only
 * ever appended; the accent bar is re-registered from `card.rows`.
 */
function setRows(card: Card, rows: number): void {
  if (rows === card.rows) return;
  card.rows = rows;
  if (card.tints.length > rows) {
    for (const tint of card.tints.splice(rows)) {
      tint.decoration.dispose();
      // Row zero's tint sits on the card's own marker, as `disposeTints` says at length.
      if (tint.marker !== card.start) tint.marker.dispose();
      tints -= 1;
    }
  }
  refreshAccent(card);
  // The rows a shell's own `133;D` reveals this card to have, which is a mark in the byte
  // stream and so arrives with the bytes rather than behind them.
  refreshTints(card, Date.now());
  enforceBounds(card);
}

/**
 * Take the marker on the Block's last row, and stop the frames growing the card past it.
 *
 * The marker is this module's from here on: it is disposed with the card, and replaced
 * rather than kept if a second one arrives for the same Block.
 */
function setEnd(card: Card, end: IMarker): void {
  if (card.end === end) return;
  if (card.end && !card.end.isDisposed) card.end.dispose();
  card.end = end;
  card.sealed = true;
  end.onDispose(() => {
    // The Block's last row has left the buffer, so there is no observed end any more and
    // nothing may be measured to one. Back to null rather than to a line of `-1`, because
    // the two are the same fact and only one of them reads as it.
    if (card.end === end) card.end = null;
  });
  // Off the grower's list, because the shell has said where this Block stops and a frame
  // that went on extending it would be drawing over the next command's rows.
  closeGrower(card);
  if (card.start.line < 0 || end.line < 0) return;
  setRows(card, Math.max(1, end.line - card.start.line + 1));
}

/**
 * The card an end mark on this terminal belongs to, or null when there is none.
 *
 * The newest still-running card that has no end yet, which is the command the shell has just
 * reported on: a pane runs one command at a time, and an older card still marked running is
 * one whose own finish event never arrived. Null is the ordinary answer for a command whose
 * whole Block is written before its `block://started` crosses.
 *
 * `card.sealed` and not `card.end` alone, because the two say different things and only the
 * first of them is about this question. `setEnd`'s own `onDispose` puts `card.end` back to
 * null the moment the end row leaves the buffer, which a full-screen program's `\x1b[2J` or a
 * `CSI M` does without touching the start, so a card that *has* been told where it stops
 * would otherwise look open again while its `block://finished` was still crossing, and the
 * next command's `133;D` would seal it a second time across the rows in between. Nothing
 * disposed its start, so the re-anchor guard never sees that.
 *
 * One function and not a rule written twice, because `sealCard` is now its only caller and
 * the second one went with the cursor on 2026-09-13: two readers disagreeing about which
 * Block just ended is a defect one level down from this one.
 */
function endMarkBelongsTo(term: Terminal): Card | null {
  let open: Card | null = null;
  for (const card of cards.values()) {
    if (card.term !== term || card.sealed || card.status !== "running") continue;
    open = card;
  }
  return open;
}

/**
 * The shell's own `133;D`: the row the command that is open here ended on.
 *
 * Called from the pane's parser hook, where the mark sits in the byte stream, so it cannot
 * arrive after the next command's output the way `block://finished` can.
 *
 * Answers false when there is no such card, which is the ordinary case for a command whose
 * whole Block is written before its `block://started` crosses: the pane holds the row in
 * its own queue instead and hands it to `closeCard`.
 */
export function sealCard(term: Terminal, line: number): boolean {
  const open = endMarkBelongsTo(term);
  if (!open) return false;
  const end = markerAt(term, line);
  if (!end) return false;
  setEnd(open, end);
  notify();
  return true;
}

/**
 * The shell reported how this command went.
 *
 * `marker` is the row this Block's own `133;D` was marked on, and null is "this pane observed
 * none". A nullable marker and not a wider type: every way of having no end row now costs
 * the same thing, because nothing is measured to a cursor on any of them. A pane with no
 * shell integration writes no mark, `on_session_end` closes a Block with no mark at all, a
 * mark written with the shell at the buffer's first row has no row above it to register on,
 * a mark written while a full-screen program held the grid is on a buffer no card is drawn
 * from, and a mark the pairing let go of at its bound had already sealed this card before it
 * went. In every one of them the card keeps the rows it has and stops growing.
 *
 * This module takes ownership of a marker either way, including when there is no card left
 * to give it to.
 *
 * The row count is settled from that marker and from nothing else. It used to be settled
 * from the cursor, and the cursor is only this Block's last row while the event has beaten
 * the next command's bytes: the backend emits `block://finished` from a detached
 * persistence thread, so a Block whose rows a later command has already replaced took a
 * header over that command's output and a retained count to state it with.
 */
export function closeCard(
  blockId: string,
  status: BlockStatus,
  durationMs: number | null,
  marker: IMarker | null,
  exitCode: number | null = null,
): void {
  const card = cards.get(blockId);
  if (!card) {
    if (marker && !marker.isDisposed) marker.dispose();
    return;
  }
  // Neither end of this Block is known: its own first row was trimmed away while it ran, so
  // the card is anchored to a row the scrollback gave it rather than to one the Block wrote,
  // and nothing observed where it stopped. The rows it is holding were measured to a cursor
  // that has moved on since, and both of the things a card states here would be about the
  // command after this one. So it goes: a gap a reader can see beats a header on a row the
  // Block never wrote.
  if (!marker && card.beganBeforeScrollback) {
    disposeCard(card);
    notify();
    return;
  }
  card.status = status;
  card.durationMs = durationMs;
  card.exitCode = exitCode;
  // Off the grower's list the moment it stops running, so a finished Block costs no frame.
  closeGrower(card);
  paintStatus(card);
  if (marker && !marker.isDisposed && marker.line >= 0) setEnd(card, marker);
  else if (marker && !marker.isDisposed) marker.dispose();
  // The Block's last row stops being the row the cursor is on here, and this is the last
  // moment anything looks at it: no frame will grow this card again. Without it a diff
  // whose final row arrived in the same frame as the close keeps the ground it had while
  // that row was still empty. It is also what settles that row's width, and so the last
  // row of a Block is the one this pass gives a time to.
  refreshTints(card, Date.now());
  notify();
}

/**
 * The host's answer about a finished Block's checkpoint: the one it wrote, or null for a
 * refused write. A card that is gone has nothing to draw it on.
 */
export function noteCheckpoint(blockId: string, checkpoint: CardCheckpoint | null): void {
  const card = cards.get(blockId);
  if (!card) return;
  card.checkpoint = checkpoint;
  notify();
}

/** Every card on one terminal, oldest first. */
export function cardsOn(term: Terminal): CardView[] {
  const out: CardView[] = [];
  for (const card of cards.values()) {
    if (card.term !== term) continue;
    out.push({
      blockId: card.blockId,
      command: card.meta.command,
      agent: card.meta.agent,
      // Absent and null are one answer, so a caller that has no role to give says nothing
      // rather than choosing between two spellings of the same silence.
      role: card.meta.role ?? null,
      status: card.status,
      durationMs: card.durationMs,
      exitCode: card.exitCode,
      checkpoint:
        card.checkpoint ?? (card.status === "running" && card.meta.checkpointed ? "live" : null),
      rows: card.rows,
      beganBeforeScrollback: card.beganBeforeScrollback,
      // The two ways the ceiling decides a card's fill, read rather than remembered: the
      // eviction took this card's rows, or the Block is longer than the whole budget and
      // `refreshTints` stopped at it. A card still catching up with its own output has
      // neither and is not making a statement about the bound.
      fillBounded: card.tintsDropped || card.rows > MAX_ROW_TINTS,
      startLine: card.start.line,
      tints: card.tints.map((tint) => viewOf(tint)!),
      times: card.tints.map((tint) => tint.at),
      header: viewOf(card.header),
      accent: viewOf(card.accent),
      element: card.element,
    });
  }
  return out;
}

/** Let go of every card on every terminal. The pane's teardown, and the tests' reset. */
export function disposeAll(): void {
  for (const card of [...cards.values()]) disposeCard(card);
  cards.clear();
  for (const held of growers.values()) held.dispose();
  growers.clear();
  // Set rather than decremented, because this is the one path that empties the registry
  // outright and a counter that drifted here would drift for the life of the window.
  tints = 0;
  notify();
}

/** Let go of every card on one terminal, for a pane being torn down. */
export function disposeCardsOn(term: Terminal): void {
  let removed = false;
  for (const card of [...cards.values()]) {
    if (card.term !== term) continue;
    disposeCard(card);
    removed = true;
  }
  if (removed) notify();
}

/**
 * The card's box: one decoration a cell wide and the Block tall, painting no cell.
 *
 * The height is the Block's row count rather than a pixel figure, because there is no way
 * to ask a decoration for a height in pixels and a number computed here would be stale
 * the moment the font size moved. xterm multiplies it by its own measured cell height and
 * keeps doing so on every refresh since 6.0.0's #5088, which is the fix that makes
 * this shape work at all: under 5.5 the element kept its first size forever.
 *
 * **That is why this element is the card and not only its accent bar.** It is already
 * registered over the Block's whole row span and already tracks its real pixel height, so
 * the border, the corner and the running glow the design draws (`Tervin.dc.html:216`,
 * `:602-603`) are a *second child* of it rather than a mechanism of their own. Nothing
 * about the terminal changes for them: scrollback stays inside xterm and nothing that
 * moves per frame enters React.
 *
 * Two children rather than one box with a bar drawn on its edge, and the order is load
 * bearing: `.block-card-box` is appended first so the bar paints over it, which is what
 * the design's `overflow: hidden` does to a 3px flex child at the card's own left edge.
 *
 * No `backgroundColor`, deliberately. The bar has to be three pixels rather than a cell,
 * and a decoration that coloured cells would repaint column zero of every row of the
 * Block, over glyphs the program drew. So the colour is on the child elements in the
 * stylesheet, offset into the pane's own padding, and the decoration is only the box that
 * follows the rows. The card's *fill* is the row tints for the same reason: a filled
 * element here would paint over the output.
 *
 * Re-registered rather than resized: nothing on an `IDecoration` can be changed after
 * registration except the overview ruler's options.
 */
function refreshAccent(card: Card): void {
  if (card.accentRows === card.rows && card.accent) return;
  card.accent?.decoration.dispose();
  card.accent = register(card.term, {
    marker: card.start,
    x: 0,
    width: 1,
    height: card.rows,
    layer: "bottom",
  });
  card.accentRows = card.rows;
  card.accent?.decoration.onRender((element) => {
    element.classList.add("block-card-accent-slot");
    paintCardState(card, element);
    if (element.firstElementChild) return;
    const box = document.createElement("span");
    box.className = "block-card-box";
    element.appendChild(box);
    const bar = document.createElement("span");
    bar.className = "block-card-accent";
    element.appendChild(bar);
  });
  paintStatus(card);
}

/**
 * Publish onto the element everything the stylesheet keys the card's paint off.
 *
 * Three things and none of them a colour: the status the bar and the border are drawn
 * from, whether the Block is live, and how many columns wide the grid is.
 *
 * **The column count is here because a decoration one cell wide has to draw a card the
 * width of the pane.** The element's own width is xterm's measured cell, so the box
 * reaches the right edge as `calc(100% * cols)` and stays relative to that measurement
 * through a font-size change, which a pixel figure written from here would not. Re-set on
 * every render, which is also the refresh a resize produces.
 *
 * `data-live` rather than reading the status in the glow's own selector: a bloom is
 * permitted on something live and on nothing else, and the attribute is what says which
 * of the five statuses that is in the one place the answer is known.
 */
function paintCardState(card: Card, element: HTMLElement): void {
  element.dataset.status = card.status;
  element.toggleAttribute("data-live", card.status === "running");
  element.style.setProperty("--block-card-cols", String(card.term.cols));
}

/** Publish the Block's status onto the element the stylesheet keys its colours off. */
function paintStatus(card: Card): void {
  const element = card.accent?.decoration.element;
  if (element) paintCardState(card, element);
}

/**
 * One bottom-layer `backgroundColor` decoration per row of the Block.
 *
 * `layer: "bottom"` so the selection stays visible above it: a top-layer override is
 * applied *after* the selection colour in `CellColorResolver` and would paint over it.
 * `width: term.cols` because the override is resolved per cell against `x .. x + width`
 * counted from the left, so a card that stops short of the right edge is a card with a
 * ragged edge on every line that is shorter than the grid.
 *
 * One decoration per row and one marker per row, because `height` does nothing to the
 * colour override: the lookup is by the marker's own line and the rows beneath a tall
 * decoration get nothing.
 */
function refreshTints(card: Card, at: number | null): void {
  if (card.tintsDropped) return;
  // The card token `design/theme.css` writes per theme.
  const colour = chromeColour("--terminal-card");
  if (!colour) return;
  // Before anything is appended, because the row this reads is the one the next row's
  // scan state comes out of.
  settleLastRow(card, colour);
  // Never more of the budget than the budget holds. A Block longer than `MAX_ROW_TINTS` is
  // one no policy can fill whole, and registering its rows anyway means registering them,
  // counting them, and then walking the list to throw them and everybody else's away; the
  // ceiling's own comment argues why the answer is the first rows of the asking card rather
  // than none of anybody's.
  const wanted = Math.min(card.rows, MAX_ROW_TINTS);
  if (card.tints.length >= wanted) return;
  const start = card.start.line;
  if (start < 0) return;

  for (let row = card.tints.length; row < wanted; row++) {
    const marker = row === 0 ? card.start : markerAt(card.term, start + row);
    if (!marker) break;
    const enter = card.diffScan;
    const read = readRow(card.term, start + row, enter);
    const ground = groundFor(read.exit.last, colour);
    const tint = register(card.term, {
      marker,
      x: 0,
      width: card.term.cols,
      height: 1,
      layer: "bottom",
      backgroundColor: ground,
    });
    if (!tint) {
      if (marker !== card.start) marker.dispose();
      break;
    }
    const held: Tint = {
      ...tint,
      marker,
      enter,
      ground,
      banded: ground !== colour,
      at,
      used: read.used,
      settled: false,
    };
    // A row with a row below it has been written, so the row this one is going under is
    // settled whatever it was when its own tint was registered. `settleLastRow` alone is
    // not enough for that: it re-reads one row, and a burst of output appends a screenful
    // in a single pass, of which only the last is the row the cursor is filling.
    const above = card.tints[card.tints.length - 1];
    if (above) above.settled = true;
    card.tints.push(held);
    watchRowTime(card.term, held);
    card.diffScan = read.exit;
    tints += 1;
  }
}

/**
 * Read the last row this card filled a second time, now that it may have stopped moving.
 *
 * The row a tint is registered on is the row the cursor is on, and a program writes it a
 * character at a time: `+ const x = 1` is an empty row at the frame the tint is registered
 * in and a diff line at the next one. So the newest row is read again on the next pass —
 * the frame that adds a row below it, or the close that seals the Block — and its ground
 * corrected. Nothing older is re-read, because a row with another row under it has been
 * written.
 *
 * Nothing on an `IDecoration` can be changed after registration, so a correction is a
 * dispose and a fresh registration on the same marker. It is not a leak of the bound: the
 * count is unchanged, because one row still holds one tint.
 */
function settleLastRow(card: Card, colour: string): void {
  const tint = card.tints[card.tints.length - 1];
  if (!tint || tint.marker.isDisposed || tint.marker.line < 0) return;
  const read = readRow(card.term, tint.marker.line, tint.enter);
  const exit = read.exit;
  // The state the next row enters with, whether or not this row's own ground moved: a
  // `@@` that arrived after the tint did still opens the hunk the rows below it are in.
  card.diffScan = exit;
  // The row has been read a second time, so how wide its text is is settled and the time
  // may be drawn beside it. Written before the ground is compared, because a row whose
  // ground did not move is still a row that has stopped being the cursor's.
  tint.used = read.used;
  tint.settled = true;
  const ground = groundFor(exit.last, colour);
  if (ground === tint.ground) return;
  tint.decoration.dispose();
  const again = register(card.term, {
    marker: tint.marker,
    x: 0,
    width: card.term.cols,
    height: 1,
    layer: "bottom",
    backgroundColor: ground,
  });
  if (!again) {
    // The marker died between the two calls. The row keeps no fill rather than a handle to
    // a decoration that has been disposed, and the bound gets its place back.
    card.tints.pop();
    if (tint.marker !== card.start) tint.marker.dispose();
    tints -= 1;
    return;
  }
  tint.decoration = again.decoration;
  tint.options = again.options;
  tint.ground = ground;
  tint.banded = ground !== colour;
  // The element the stamp was drawn into went with the decoration above, so the row's
  // time is re-hung on the registration that replaced it. Without this a diff row that
  // arrived a frame after its tint loses its time for the life of the Block.
  watchRowTime(card.term, tint);
}
