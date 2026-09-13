/**
 * Form B of the glass well: one read-only xterm instance per finished Block, with the
 * live shell last.
 *
 * Decision 37 of the v3 specification is *decorations first, measured, with the
 * two-instance variant as the second prototype*, and this is the second prototype. Form A
 * draws a Block by asking one terminal for decorations over its own rows, which buys a
 * card that cannot insert a header row and cannot take a collapsed Block's height away.
 * Form B buys both of those by making each finished Block a terminal of its own: the
 * header is an ordinary DOM row above the instance, and a collapse unmounts the instance,
 * so the rows really stop taking space.
 *
 * **Nothing is removed from the live terminal's scrollback.** That is the phase's own
 * ruling and it is the reason three of the four pane-spanning features cost this form
 * nothing: vi-mode scrollback, the replay a reattach writes back, and every scan that
 * walks a pane's buffer all read the live terminal, and the live terminal still holds
 * every row. What it costs instead is memory, because a Block's rows are then held twice,
 * once in the live buffer and once in the instance that copies them. The measurement is
 * Task 5's and `docs/PERFORMANCE.md` is where it lands.
 *
 * **How the rows are copied.** `@xterm/addon-serialize` 0.14.0 takes a range, and the
 * range is exactly what this needs: `serialize({ range: { start, end } })` accepts an
 * `IMarker` or an absolute line for each end, both inclusive, and it reads
 * `terminal.buffer.normal` rather than the active buffer, so a Block can be copied out
 * even while a full-screen program holds the grid. Two options are set with it and each
 * one is load-bearing. `excludeAltBuffer` keeps `\x1b[?1049h` out of the answer, which
 * would otherwise put the card itself on the alternate screen. `excludeModes` keeps
 * bracketed paste and the mouse modes out, which are the live shell's state and are not
 * facts about a Block that has ended.
 *
 * **What is not drawn is as deliberate as what is.** An instance that cannot honestly show
 * what the live terminal showed is not drawn at all: a Block a full-screen program ran
 * inside has no rows in the normal buffer to copy, because the program drew on the
 * alternate one and `block-engine` counts rather than captures there, so the card carries
 * the header and a sentence saying where those rows were drawn. A Block that is still
 * running has no card at all; the live terminal is where it is being drawn, which is the
 * one place it is true.
 *
 * **And a Block longer than the pane's scrollback gets the rows it has left.** Its own
 * first row is trimmed out of the live buffer before it ends, so there is no marker to
 * start the range at; the copy runs from absolute line 0 instead, which is the first of
 * the Block's rows still in the buffer, and `beganBeforeScrollback` puts the sentence in
 * the header. Drawing nothing there was the third card-less Block and the only one that
 * said nothing about itself. **The count of what was lost is stated nowhere**, because
 * nothing observed one: a marker disposed by a trim reports no line, and
 * `api.BlockSummary` carries bytes and a flag rather than rows.
 *
 * **Module state rather than React state**, for the invariant `TerminalPane` is built on:
 * what changes per frame does not live in React. Nothing here changes per frame, but the
 * terminals themselves must outlive a render and be reachable from `searchInPane`, which
 * runs outside React entirely.
 */

import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import { Terminal } from "@xterm/xterm";
import { WebglAddon } from "@xterm/addon-webgl";
import type { SearchAddon } from "@xterm/addon-search";
import type { BlockStatus } from "../lib/api";
import { chooseRenderer } from "../lib/renderer";
import { findChrome, findPalette, toXtermTheme } from "../design/themes";
import { BlockHeader } from "./BlockHeader";

/**
 * The most finished Blocks one pane draws an instance for.
 *
 * Form A's ceiling is 500 cards across the window, because a card there is a handful of
 * decorations. A card here is a whole `Terminal`: its own buffer, its own DOM, its own
 * renderer, and on the WebGL rung its own GPU context. WebKit keeps a per-page limit on
 * those and drops the oldest when it is passed, which arrives as a context loss the
 * instance below handles by falling to xterm's own renderer for that card. So the bound
 * is not what makes the page correct; it is what keeps a long session from holding a
 * hundred terminals it is not looking at.
 *
 * 50 is an order below form A's and no measurement supports it yet; Task 5's per-instance
 * mount cost is what should move it. Past the ceiling the oldest card goes whole, and
 * *nothing is lost by that*, which is the ruling's own payoff: those rows are still in the
 * live terminal, where they were never removed from.
 */
export const MAX_BLOCK_INSTANCES = 50;

/**
 * The most rows one instance opens with.
 *
 * A Block is not bounded: a build log is thousands of rows, and a terminal opened at that
 * height is thousands of rows of DOM or one canvas nothing can draw. So the instance opens
 * at this many and carries the rest of the Block in its own scrollback, which keeps every
 * row reachable inside the card rather than dropping any.
 *
 * 200 rather than a rounder number because it is comfortably more than the tallest pane a
 * laptop draws, which is what makes it "taller than you can look at in one go" rather than
 * a figure chosen for the look of it. A card that hits it says so under its header, in the
 * same note the alternate-screen case uses, so the scroll is announced rather than
 * discovered: a card that quietly showed the first two hundred rows of a build would be a
 * claim that the build was two hundred rows long.
 */
export const MAX_INSTANCE_ROWS = 200;

/** What a pane is drawn with, resolved by `TerminalPane` and handed down. */
export interface WellLook {
  paletteId: string;
  chromeId: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
}

/** A finished Block, as the column draws it. */
export interface FinishedBlock {
  blockId: string;
  command: string;
  /** A Thread ran it. The same fact `CardMeta.agent` carries, for the same header. */
  agent: boolean;
  status: BlockStatus;
  durationMs: number | null;
  /**
   * Rows the Block covered in the live terminal, its own prompt row included.
   *
   * Zero when none of them were in that buffer at all, which is a Block whose start was
   * marked on a full-screen program's own screen. That card draws no rows, so a count taken
   * off the live buffer would be a number for rows the reader cannot see.
   */
  rows: number;
  /** Columns those rows were laid out at, which is the width they are replayed at. */
  cols: number;
  /**
   * What the live terminal would replay for exactly those rows, or null.
   *
   * Null is an answer rather than a gap, and it has one cause: a full-screen program held
   * the grid during this Block, so the rows it drew were never in the buffer this copies
   * from. The card says that instead of drawing an empty terminal.
   */
  content: string | null;
  /** A full-screen program held the grid at some point while this Block ran. */
  altScreen: boolean;
  /**
   * This Block's own first row was trimmed out of the live buffer before it ended.
   *
   * The card is then the rows that are left, copied from the buffer's first, and the
   * header says so. `rows` is what was retained and is read off the buffer; how many rows
   * went is not carried here because nothing observed a count.
   */
  beganBeforeScrollback: boolean;
  collapsed: boolean;
}

/**
 * One instance, reachable from outside React.
 *
 * `term` is the terminal the card mounted; `search` is its own search addon, attached by
 * the first search that reaches it and held here so the second one does not attach a
 * second. The object is mutable on purpose: `TerminalPane.searchInPane` is the writer and
 * runs from the keymap, outside any render.
 */
export interface BlockInstance {
  blockId: string;
  term: Terminal;
  search: SearchAddon | null;
}

interface Held {
  record: FinishedBlock;
  instance: BlockInstance | null;
}

/** Every pane's finished Blocks, oldest first. Insertion order is `Map`'s own. */
const wells = new Map<string, Map<string, Held>>();

const listeners = new Set<() => void>();

/**
 * Bumped whenever something a reader can see has changed.
 *
 * A number rather than the list, for `useSyncExternalStore`'s reason: `blocksOn` builds a
 * fresh array and identity comparison over one of those is an infinite render.
 */
let version = 0;

function notify(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** Subscribe to the column's changes. Returns the unsubscribe. */
export function subscribeWellB(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The value that changes when the column does. */
export function wellBVersion(): number {
  return version;
}

/**
 * Record a Block that has just finished, so the column draws a card for it.
 *
 * Answers false when there is nothing to add: a Block already recorded under this id,
 * which a duplicate event produces, or a card with rows to draw and a count below one,
 * which a marker disposed between the event and the write callback produces.
 *
 * The row count is only asked of a card that has content, and that is the whole of what
 * the refusal was ever about: a terminal cannot be opened at zero rows. A card whose
 * content is null opens no terminal and draws no rows, so zero is the honest count for it
 * rather than a defect, and it is what a Block marked on a full-screen program's own screen
 * reports. Counting the live buffer's rows there instead would put a number on the header
 * for rows the reader cannot see.
 */
export function recordFinishedBlock(
  paneId: string,
  block: Omit<FinishedBlock, "collapsed">,
): boolean {
  if (block.content !== null && block.rows < 1) return false;
  let well = wells.get(paneId);
  if (!well) {
    well = new Map();
    wells.set(paneId, well);
  }
  if (well.has(block.blockId)) return false;
  well.set(block.blockId, { record: { ...block, collapsed: false }, instance: null });
  // Oldest first, and the oldest goes whole. Its rows are still in the live terminal, so
  // what an eviction costs is the card and not the output.
  for (const oldest of [...well.keys()]) {
    if (well.size <= MAX_BLOCK_INSTANCES) break;
    well.delete(oldest);
  }
  notify();
  return true;
}

/**
 * Draw or hide a Block's body.
 *
 * A toggle with no argument, because the header's chevron is a toggle and a second
 * spelling of the same state is a second thing to keep in step. Hiding it unmounts the
 * instance, which is what makes this a collapse rather than a curtain: the terminal is
 * disposed and its rows stop taking height.
 */
export function collapseBlock(paneId: string, blockId: string, collapsed?: boolean): void {
  const held = wells.get(paneId)?.get(blockId);
  if (!held) return;
  held.record = { ...held.record, collapsed: collapsed ?? !held.record.collapsed };
  notify();
}

/** Every finished Block on one pane, oldest first. */
export function blocksOn(paneId: string): FinishedBlock[] {
  const well = wells.get(paneId);
  if (!well) return [];
  return [...well.values()].map((held) => held.record);
}

/**
 * Every mounted instance on one pane, oldest first.
 *
 * The door `searchInPane` comes through. A collapsed Block and a Block whose rows were
 * never captured have no terminal, so neither appears here: what this returns is what
 * something can actually be found in.
 */
export function instancesOn(paneId: string): BlockInstance[] {
  const well = wells.get(paneId);
  if (!well) return [];
  const out: BlockInstance[] = [];
  for (const held of well.values()) if (held.instance) out.push(held.instance);
  return out;
}

/**
 * Let go of one pane's column.
 *
 * The records only. The terminals belong to the components that opened them, and clearing
 * the records is what unmounts those components, whose own cleanup disposes them. Doing it
 * here as well would be a second disposal of the same terminal from a second owner.
 */
export function disposeWell(paneId: string): void {
  if (!wells.delete(paneId)) return;
  notify();
}

/** Let go of every pane's column. The tests' reset. */
export function disposeAllWells(): void {
  if (wells.size === 0) return;
  wells.clear();
  notify();
}

/**
 * Publish an instance, once its rows are in it.
 *
 * Called from the write's own callback rather than beside `term.open`, and it notifies.
 * Both halves are about the same thing: until the bytes have drained the terminal is a box
 * of the right row count with nothing in it, so a reader taking its measurements then takes
 * them from an empty card. `TerminalPane` scrolls the column to keep the live shell in
 * view on exactly this notification, and it used to do it against a card that had not drawn
 * yet and so was short.
 */
function holdInstance(paneId: string, instance: BlockInstance): void {
  const held = wells.get(paneId)?.get(instance.blockId);
  // Gone already: the card was collapsed, evicted or torn down while the write drained.
  // Publishing it now would put a terminal nobody will dispose into the registry.
  if (!held) return;
  held.instance = instance;
  notify();
}

function releaseInstance(paneId: string, blockId: string): void {
  const held = wells.get(paneId)?.get(blockId);
  if (held) held.instance = null;
}

/**
 * A colour the chrome wrote, as the `#RRGGBB` xterm insists on, or null.
 *
 * The same reader `blockcards.ts` keeps privately, and the duplication is deliberate. One
 * of the two prototypes is going to be deleted, and the instruction the phase carries is
 * that deleting it should be a directory rather than a diff through the survivor. Six
 * lines each is what that costs here.
 */
function wellColour(name: string): string | null {
  const root = document.documentElement;
  const inline = root.style.getPropertyValue(name).trim();
  const value = inline || getComputedStyle(root).getPropertyValue(name).trim();
  return /^#[0-9A-Fa-f]{6}$/.test(value) ? value : null;
}

/** The theme an instance draws in: the pane's own, on the card's ground. */
function instanceTheme(look: WellLook): Record<string, string> {
  const theme = toXtermTheme(findPalette(look.paletteId), findChrome(look.chromeId));
  const card = wellColour("--tervin-well-card");
  // The card's fill when a chrome has written one, so form B's body and form A's tinted
  // rows are the same colour and the owner is comparing two shapes rather than two
  // grounds. Without a chrome applied there is nothing to read and the well's own
  // background stays, which is the honest fallback: a guessed literal could be light.
  return card ? { ...theme, background: card } : theme;
}

/**
 * The column of finished Blocks, above the live terminal.
 *
 * Rendered only on form B, by `TerminalPane`, and it draws nothing at all until a Block in
 * this pane has finished.
 */
export function WellB({
  paneId,
  look,
  onInstance,
}: {
  paneId: string;
  look: WellLook;
  /**
   * Called once for each instance, with its rows already in it.
   *
   * The door `TerminalPane` reaches a card's terminal through, and the reason it is a
   * callback rather than something this module does itself: what a pane does with a
   * selection made inside a card is clipboard policy, and this module is a column of
   * cards. Anything subscribed here dies with the terminal, so there is nothing to
   * return and nothing to undo.
   */
  onInstance?: (instance: BlockInstance) => void;
}) {
  // Subscribed for the notification rather than for a value: `blocksOn` reads the module
  // state directly and this is what says when to read it again.
  useSyncExternalStore(subscribeWellB, wellBVersion, () => 0);
  const blocks = blocksOn(paneId);
  if (blocks.length === 0) return null;
  return (
    <div className="block-card-column" data-testid="well-b">
      {blocks.map((block) => (
        <BlockCard
          key={block.blockId}
          paneId={paneId}
          block={block}
          look={look}
          onInstance={onInstance}
        />
      ))}
    </div>
  );
}

/**
 * What a card says instead of, or above, its rows.
 *
 * Null for the ordinary card, which says nothing because its rows are the statement. The
 * other three are the honesty rule in a sentence: two where there is nothing to draw, and
 * one where what is drawn is only part of the Block and the card would otherwise be a
 * claim about its length.
 *
 * The fourth of those sentences is not here. A Block that began before the scrollback has
 * rows to draw and its clause belongs to the header, which is the one piece both forms
 * share; a Block that is both that and a full-screen program's says both, one in each
 * place.
 */
function noteFor(block: FinishedBlock): string | null {
  if (block.content === null) {
    return block.altScreen
      ? "A full-screen program held the grid while this ran, so these rows were never in " +
          "the buffer a card copies from. They were drawn in the live terminal below."
      : "Tervin recorded no rows for this command.";
  }
  if (block.rows > MAX_INSTANCE_ROWS) {
    return (
      `${block.rows} rows; the first ${MAX_INSTANCE_ROWS} are drawn here, ` +
      "the rest scroll inside the card."
    );
  }
  return null;
}

/** One card: an accent bar, a header row, and a body that is a terminal or a sentence. */
const BlockCard = memo(function BlockCard({
  paneId,
  block,
  look,
  onInstance,
}: {
  paneId: string;
  block: FinishedBlock;
  look: WellLook;
  onInstance?: (instance: BlockInstance) => void;
}) {
  const note = noteFor(block);
  return (
    <div
      className="block-card-b"
      data-status={block.status}
      data-block-id={block.blockId}
      data-testid="well-b-block"
    >
      {/* The bar the design draws down the side of a card. In form A it is a decoration
          bleeding into the pane's padding, because a decoration has no margin; here it is
          an element inside the card, which is one of the two things this form buys. */}
      <span className="block-card-b-accent" aria-hidden="true" />
      <div className="block-card-b-main">
        {/* The header is the shared one, drawn as an ordinary row rather than portalled
            into an element xterm made. Same component, same states, one rung tall. */}
        <div className="block-card-b-head">
          <BlockHeader
            command={block.command}
            status={block.status}
            durationMs={block.durationMs}
            collapsed={block.collapsed}
            agent={block.agent}
            beganBeforeScrollback={block.beganBeforeScrollback}
            // A card with nothing to draw (a full-screen program held the grid) says only
            // where the Block began; a count of rows that are not under the header would
            // contradict the body's note that they were never in the buffer this copies.
            rows={block.content === null ? 0 : block.rows}
            // Form B draws a Block's rows as its own elements rather than as one decoration
            // per row, so there is no window-wide tint ceiling here and nothing for one to
            // have decided. Null is that, and it is not a count of zero.
            filledRows={null}
            onToggle={() => collapseBlock(paneId, block.blockId)}
          />
        </div>
        {!block.collapsed && note !== null && (
          <p className="block-card-b-note">{note}</p>
        )}
        {!block.collapsed && block.content !== null && (
          <BlockInstanceView
            paneId={paneId}
            block={block}
            look={look}
            onInstance={onInstance}
          />
        )}
      </div>
    </div>
  );
});

/**
 * One finished Block's own terminal.
 *
 * Created on mount and disposed on unmount, which is the whole of the lifetime: a collapse
 * unmounts this component, and so does the pane closing, the form switching and the card
 * falling off the end of the bound.
 */
function BlockInstanceView({
  paneId,
  block,
  look,
  onInstance,
}: {
  paneId: string;
  block: FinishedBlock;
  look: WellLook;
  onInstance?: (instance: BlockInstance) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  // Read from the mount effect, which runs once, so the pane may hand a fresh closure on
  // every render without the terminal being rebuilt for it.
  const onInstanceRef = useRef(onInstance);
  onInstanceRef.current = onInstance;
  /** This card's terminal while it is mounted, for the appearance effect below. */
  const termRef = useRef<Terminal | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const a = lookRef.current;
    // Opened at the Block's own row count, so the card is the height of what it holds and
    // nothing scrolls that does not have to. A Block past the ceiling opens at the ceiling
    // and keeps the rest in scrollback, which is why `scrollback` is the whole Block.
    const rows = Math.max(1, Math.min(block.rows, MAX_INSTANCE_ROWS));
    const term = new Terminal({
      // Proposed API for the same reason the pane sets it, and because a future reader of
      // this file will reach for a decoration on a card as the first thing they try.
      allowProposedApi: true,
      // No PTY is behind this and there never will be. The rows have already happened;
      // there is nothing for a keystroke here to mean, and `disableStdin` is xterm's own
      // way of saying so rather than a handler that swallows keys.
      disableStdin: true,
      // A cursor is a claim that something is waiting for you to type. Nothing is.
      cursorInactiveStyle: "none",
      cursorBlink: false,
      rows,
      cols: Math.max(1, block.cols),
      scrollback: Math.max(0, block.rows - rows),
      fontFamily: a.fontFamily,
      fontSize: a.fontSize,
      lineHeight: a.lineHeight,
      theme: instanceTheme(a),
      convertEol: false,
    });

    // The same ladder the live terminal is on, and deliberately not a hand-picked `dom`
    // for the cards. A WebGL context per instance is precisely the cost Task 5 measures,
    // and choosing the floor here would answer that question by refusing to ask it.
    //
    // No `markRendererAttempt`: the crash marker is one key for the whole application and
    // it is the *pane's* protocol, written before a pane's first paint and cleared when it
    // survives. A card opens inside a run a pane has already recorded as survived, and a
    // mark and a clear per finished command would trade a real signal for noise.
    const { mode } = chooseRenderer();
    host.replaceChildren();
    term.open(host);
    if (mode === "webgl") {
      try {
        const webgl = new WebglAddon();
        // Context loss is ordinary here in a way it is not for a pane: a page holds a
        // limited number of WebGL contexts and a long session opens one card after
        // another, so the oldest card is the one the browser drops. Dropping the addon
        // leaves that card drawing through xterm's own renderer, which is slower and
        // correct.
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch {
        // xterm's built-in renderer stays. There is no rung between the two since 6.0.0.
      }
    }

    termRef.current = term;
    const instance: BlockInstance = { blockId: block.blockId, term, search: null };
    term.write(block.content ?? "", () => {
      // The top of the Block, not the bottom of it. A card is read from its command
      // downwards, which is the opposite of a live terminal.
      term.scrollToTop();
      // Published here rather than beside `term.open`, so a card is never in the registry
      // without its rows: the pane scrolls the column on this notification, and a card
      // that had not drawn yet is a card with no height to scroll past.
      holdInstance(paneId, instance);
      onInstanceRef.current?.(instance);
    });

    return () => {
      termRef.current = null;
      releaseInstance(paneId, block.blockId);
      term.dispose();
      // xterm's dispose is not guaranteed to detach its own element.
      host.replaceChildren();
    };
    // Built once. A theme or font change is applied in place by the effect below, for the
    // reason the pane gives: rebuilding would throw the rows away and copy them again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The pane's face and colours, applied in place. A card is on the pane's own appearance
  // rather than on a snapshot of whatever was in force when the command ended.
  //
  // Off the ref rather than out of the registry, because the registry holds the instance
  // only once its rows have drained and an appearance change during that gap would
  // otherwise be dropped on the floor.
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = instanceTheme(look);
    term.options.fontFamily = look.fontFamily;
    term.options.fontSize = look.fontSize;
    term.options.lineHeight = look.lineHeight;
  }, [look]);

  return (
    <div
      className="block-card-b-body"
      data-testid="well-b-instance"
      data-block-id={block.blockId}
      ref={hostRef}
    />
  );
}
