/**
 * The instrument behind `docs/PERFORMANCE.md`'s section "The glass well, form C".
 *
 * **Temporary, and it is not in the shipped build.** It reaches the window through one
 * import line in `ui/src/main.tsx` which is reverted after the measured run, exactly as
 * form A's `window.__tervinWell` and form B's `window.__tervinWellB` were: a measurement
 * hook that stays in the tree is a product surface nobody designed. Run against the tree as
 * committed, `tests/e2e/well.e2e.ts`'s form C scenarios find no hook and record every row
 * as not taken, naming it.
 *
 * It does three things and nothing else:
 *
 *  1. **Finds the terminals.** `Terminal.prototype.open` is wrapped so every instance the
 *     page opens is remembered. Wrapping the prototype rather than editing `TerminalPane`
 *     is what keeps this out of a file another agent is writing in, and it is also the
 *     honest way round: a pane that opens detached has no pane id at `open` time, so the id
 *     is resolved from `term.element` when a reading is taken rather than recorded early.
 *  2. **Builds form C's column**, out of the Blocks form A already paired, and times each
 *     half of it: the read out of xterm's buffer, and React's commit of the cards.
 *  3. **Answers the four questions the grid gives form A for free** — selection, search,
 *     vi-mode scrollback and reattach — by reading the running window rather than by
 *     reasoning about it.
 *
 * `window.__tervinWell` is published here too, in the shape form A's scenarios expect, so
 * the two forms are read through one hook in one run on one machine. That is what made form
 * B's comparison trustworthy and it is the only reason this file exposes it.
 */

import { Terminal } from "@xterm/xterm";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { createElement } from "react";

// The product's own vi-mode, imported rather than re-implemented, for the reason form B's
// row (2) gives: the chord ⇧⌘Space is not deliverable by this WebDriver implementation, and
// the function the chord's action calls is. Read-only use of a module this instrument does
// not otherwise touch.
import { toggleScrollback } from "../components/TerminalPane";
import { cardsOn, disposeCardsOn } from "./blockcards";
import { pathSpansOn } from "./pathdecorations";
import { WELLC_CSS, WellC } from "./WellColumn";
import { readCard, textOf, spansIn, type CardC } from "./wellc";

/** Every terminal this page has opened, oldest first. */
const opened: Terminal[] = [];

const originalOpen = Terminal.prototype.open;
Terminal.prototype.open = function patchedOpen(this: Terminal, parent: HTMLElement) {
  const result = originalOpen.call(this, parent);
  opened.push(this);
  return result;
};

/** The pane a terminal is drawn in, or null while its element is still detached. */
function paneOf(term: Terminal): string | null {
  const host = term.element?.closest("[data-pane]") as HTMLElement | null;
  return host?.dataset.pane ?? null;
}

/** The handles map form A's scenarios read, rebuilt on every access. */
function handles(): Map<string, { term: Terminal }> {
  const map = new Map<string, { term: Terminal }>();
  for (const term of opened) {
    const pane = paneOf(term);
    // Last one wins: a pane whose terminal was disposed and reopened has two entries here
    // and the live one is the later.
    if (pane) map.set(pane, { term });
  }
  return map;
}

function termOf(paneId: string): Terminal {
  const found = handles().get(paneId);
  if (!found) throw new Error(`no terminal is open in pane ${paneId}`);
  return found.term;
}

/** What one pane's column is, while it exists. */
interface Column {
  container: HTMLElement;
  root: Root;
  cards: CardC[];
  /** What the host's own style said before the column took space from it. */
  restore: () => void;
}

const columns = new Map<string, Column>();

/** The prototype's stylesheet, added once. */
function installCss(): void {
  if (document.getElementById("wellc-css")) return;
  const style = document.createElement("style");
  style.id = "wellc-css";
  style.textContent = WELLC_CSS;
  document.head.appendChild(style);
}

/**
 * Put a scrolling column above the pane's grid.
 *
 * The same geometry form B had — a column above a live shell, both inside the pane — and
 * for the same reason: the question is what happens *across* that boundary, and a column
 * somewhere else in the window is a different question. The height is taken once, before
 * any card exists, so the terminal resizes once at setup rather than on every Block; a
 * column that grew the grid smaller per card would price a reflow per Block that a real
 * form C, sharing one scroller with the grid, would not pay.
 */
function attach(paneId: string, fraction: number): Record<string, unknown> {
  installCss();
  const term = termOf(paneId);
  const host = term.element!.parentElement as HTMLElement;
  const stack = host.parentElement as HTMLElement;
  const before = {
    stackDisplay: stack.style.display,
    stackDirection: stack.style.flexDirection,
    hostHeight: host.style.height,
    hostFlex: host.style.flex,
    hostMinHeight: host.style.minHeight,
  };
  const wellHeight = stack.getBoundingClientRect().height;
  const container = document.createElement("div");
  container.className = "wellc-column";
  container.dataset.testid = "wellc-column";
  container.style.flex = `0 0 ${Math.round(wellHeight * fraction)}px`;
  // The face and the row are the terminal's own, read off the element xterm sized rather
  // than written into the prototype's stylesheet: a card whose rows are a different height
  // from the grid's is a different measurement, and no constant in a stylesheet knows what
  // the user set their font to.
  const screen = term.element!.querySelector(".xterm-screen") as HTMLElement;
  // The terminal's own options and not any element's computed style: xterm draws its glyphs
  // on a canvas out of `options.fontFamily`, and the CSS face on `.xterm` and on
  // `.xterm-screen` is the window's UI sans one. Both were tried and both answered "Geist",
  // which would have had the cards drawn in a proportional face beside a monospaced grid.
  // The row height is the screen's, because that element is the one xterm sized to the grid.
  const rowHeight = screen.clientHeight / term.rows;
  const face = term.options.fontFamily ?? "monospace";
  const size = term.options.fontSize ?? 13;
  container.style.fontFamily = face;
  container.style.fontSize = `${size}px`;
  container.style.lineHeight = `${rowHeight}px`;
  stack.style.display = "flex";
  stack.style.flexDirection = "column";
  host.style.height = "auto";
  host.style.flex = "1 1 auto";
  host.style.minHeight = "0";
  stack.insertBefore(container, host);
  const root = createRoot(container);
  columns.set(paneId, {
    container,
    root,
    cards: [],
    restore: () => {
      stack.style.display = before.stackDisplay;
      stack.style.flexDirection = before.stackDirection;
      host.style.height = before.hostHeight;
      host.style.flex = before.hostFlex;
      host.style.minHeight = before.hostMinHeight;
      container.remove();
    },
  });
  return {
    wellHeight,
    columnHeight: Math.round(wellHeight * fraction),
    gridRowsAfter: term.rows,
    gridColsAfter: term.cols,
    rowHeightPx: rowHeight,
    fontFamily: face,
    fontSize: size,
  };
}

/**
 * Read every card form A paired, draw them all, and time both halves.
 *
 * The wall clock is the whole of it from the first buffer read to React's commit returning,
 * which is the figure form B published for its column, so the two are the same measurement
 * of the same thing. The two halves are published beside it because they answer different
 * questions: the read is what xterm's buffer API costs and the commit is what React costs,
 * and only one of those is a thing a different implementation could avoid.
 */
function build(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const column = columns.get(paneId);
  if (!column) throw new Error(`pane ${paneId} has no form C column attached`);
  const wallStart = performance.now();
  const readStart = performance.now();
  const cards: CardC[] = [];
  for (const view of cardsOn(term)) {
    cards.push(
      readCard(
        term,
        {
          blockId: view.blockId,
          command: view.command,
          status: view.status,
          durationMs: view.durationMs,
        },
        view.startLine,
        view.rows,
      ),
    );
  }
  const readMs = performance.now() - readStart;
  const renderStart = performance.now();
  // `flushSync` rather than `root.render` alone: React 19 commits asynchronously and a
  // clock read after an asynchronous render times the scheduling rather than the work.
  flushSync(() => {
    column.root.render(createElement(WellC, { cards }));
  });
  const renderMs = performance.now() - renderStart;
  const wallMs = performance.now() - wallStart;
  column.cards = cards;
  let spans = 0;
  let cells = 0;
  let rows = 0;
  for (const card of cards) {
    spans += spansIn(card);
    cells += card.cells;
    rows += card.rows.length;
  }
  return {
    cards: cards.length,
    rows,
    cells,
    spans,
    readMs,
    renderMs,
    wallMs,
    elements: column.container.querySelectorAll("*").length,
    textBytes: cards.reduce((total, card) => total + textOf(card).length, 0),
  };
}

/**
 * Take the finished Blocks out of the live grid, which is the half of form C that is not
 * the cards.
 *
 * `term.clear()` is the only call xterm's public surface has that removes scrollback, and
 * what it leaves is the cursor's own row. That is exactly form C's ruling — only the live
 * Block is in the grid — and it is also the whole of why the four rows below are worth
 * measuring: form B copied the rows and kept them, so vi-mode, search and a drag still had
 * them to reach. Here they are gone from the grid and exist only as DOM.
 */
function clearGrid(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const before = term.buffer.active.length;
  disposeCardsOn(term);
  term.clear();
  return { linesBefore: before, linesAfter: term.buffer.active.length, cards: cardsOn(term).length };
}

/**
 * Let go of form A's cards without touching the grid.
 *
 * The reset between populations, and it is deliberately *not* `clearGrid`: a population has
 * to start with a registry holding nothing, and the measured run found that `term.clear()`
 * leaves the pane unable to register a card for anything typed afterwards. That finding is
 * row (1)'s and is in `docs/PERFORMANCE.md`; what it means here is that a reset which used
 * the clear would measure a form A that had stopped drawing.
 */
function forget(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  disposeCardsOn(term);
  return { cards: cardsOn(term).length, bufferLines: term.buffer.active.length };
}

/** Everything a row wants to know about the state of the two halves. */
function stats(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const column = columns.get(paneId);
  return {
    bufferLines: term.buffer.active.length,
    bufferChars: (() => {
      let total = 0;
      for (let line = 0; line < term.buffer.active.length; line++) {
        total += term.buffer.active.getLine(line)?.translateToString(true).length ?? 0;
      }
      return total;
    })(),
    formACards: cardsOn(term).length,
    columnCards: column?.cards.length ?? 0,
    columnElements: column?.container.querySelectorAll("*").length ?? 0,
    columnScrollHeight: column?.container.scrollHeight ?? 0,
    columnClientHeight: column?.container.clientHeight ?? 0,
    gridRows: term.rows,
    gridCols: term.cols,
  };
}

/**
 * One query, two places to look, and the count each gives.
 *
 * The live grid is asked the way the product asks it, through the buffer it owns; the cards
 * are asked with `String.indexOf` over the text they were built from, because a DOM card has
 * no search addon and the browser's own find is not reachable from a page. What the row
 * publishes is both counts and the fact that nothing in the product adds them together.
 */
function search(paneId: string, needle: string): Record<string, unknown> {
  const term = termOf(paneId);
  const column = columns.get(paneId);
  const gridStart = performance.now();
  let inGrid = 0;
  for (let line = 0; line < term.buffer.active.length; line++) {
    const text = term.buffer.active.getLine(line)?.translateToString(true) ?? "";
    let at = text.indexOf(needle);
    while (at !== -1) {
      inGrid += 1;
      at = text.indexOf(needle, at + needle.length);
    }
  }
  const gridMs = performance.now() - gridStart;
  const cardStart = performance.now();
  let inCards = 0;
  for (const card of column?.cards ?? []) {
    const text = textOf(card);
    let at = text.indexOf(needle);
    while (at !== -1) {
      inCards += 1;
      at = text.indexOf(needle, at + needle.length);
    }
  }
  const cardsMs = performance.now() - cardStart;
  // What the *browser* can find in the column, which is the other half: a DOM card is text
  // nodes, so `window.find` exists on WebKit and is what a "find in cards" would be built
  // out of if anything were.
  return { needle, inGrid, inCards, total: inGrid + inCards, gridMs, cardsMs };
}

/**
 * What a selection that crosses the boundary actually does.
 *
 * Three routes, each recorded with what it found, because they fail differently and the
 * difference is the finding:
 *
 *  - `domRange`: the Selection API asked to span from a text node inside a card to whatever
 *    the live grid offers. What it answers depends entirely on whether xterm's rows are
 *    text at all, which on the WebGL renderer they are not, and that is read here rather
 *    than assumed.
 *  - `xtermSelection`: what the terminal itself thinks is selected afterwards.
 *  - `clipboardText`: what `document.execCommand('copy')` would put on the clipboard for
 *    the DOM selection, read back through the copy event rather than from the clipboard,
 *    which a WebDriver session cannot read.
 */
function selectAcross(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const column = columns.get(paneId);
  const card = column?.container.querySelector<HTMLElement>(".wellc-card:last-of-type");
  const screen = term.element!.querySelector<HTMLElement>(".xterm-screen")!;
  const rows = term.element!.querySelector<HTMLElement>(".xterm-rows");
  const accessibility = term.element!.querySelector<HTMLElement>(".xterm-accessibility");
  const canvases = term.element!.querySelectorAll("canvas").length;

  const firstText = (root: Element | null): Text | null => {
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    return walker.nextNode() as Text | null;
  };
  const lastText = (root: Element | null): Text | null => {
    if (!root) return null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    let node = walker.nextNode();
    while (node) {
      last = node as Text;
      node = walker.nextNode();
    }
    return last;
  };

  const start = firstText(card?.querySelector(".wellc-rows") ?? null);
  const gridText = lastText(rows) ?? lastText(accessibility);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  term.clearSelection();

  let spanned: string | null = null;
  let reason: string | null = null;
  if (start && gridText) {
    try {
      selection?.setBaseAndExtent(start, 0, gridText, gridText.length);
      spanned = selection?.toString() ?? null;
    } catch (error) {
      reason = String(error);
    }
  } else if (start) {
    // The honest half: there is a card end and no grid end, so a range cannot be asked for.
    selection?.setBaseAndExtent(start, 0, start, start.length);
    spanned = selection?.toString() ?? null;
    reason = "the live grid offers no text node to end a range on";
  } else {
    reason = "the column has no card to start a range in";
  }

  // What a copy of that selection would carry, read off the event rather than the clipboard.
  let copied: string | null = null;
  const onCopy = (event: ClipboardEvent): void => {
    copied = event.clipboardData?.getData("text/plain") ?? null;
  };
  document.addEventListener("copy", onCopy, true);
  let copyRan = false;
  try {
    copyRan = document.execCommand("copy");
  } catch {
    copyRan = false;
  }
  document.removeEventListener("copy", onCopy, true);

  return {
    cardStartFound: start !== null,
    cardStartText: start?.data.slice(0, 40) ?? null,
    gridEndFound: gridText !== null,
    gridEndText: gridText?.data.slice(0, 40) ?? null,
    xtermRowsPresent: rows !== null,
    xtermRowsTextLength: rows?.textContent?.length ?? null,
    accessibilityLayerPresent: accessibility !== null,
    canvases,
    screenChildren: screen.children.length,
    domSelection: spanned,
    domSelectionLength: spanned?.length ?? 0,
    xtermSelection: term.getSelection(),
    copyRan,
    clipboardText: copied,
    reason,
  };
}

/**
 * Which rung of the renderer ladder this pane's terminal is actually on.
 *
 * Read off the DOM, with form B's own argument behind it: a terminal is on the WebGL rung
 * exactly while it has a canvas, because xterm's DOM renderer makes none and
 * `WebglAddon.dispose()` — which is what a context loss runs — puts that renderer back and
 * takes the canvas away. Form B could read the pane's own `Handles.renderer`; this hook
 * cannot, because that record lives in `TerminalPane` and this instrument deliberately does
 * not go there. So the answer is an observation of the element rather than the product's own
 * word for it, and the row says which.
 */
function renderer(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const element = term.element!;
  const rows = element.querySelector<HTMLElement>(".xterm-rows");
  return {
    canvases: element.querySelectorAll("canvas").length,
    rung: element.querySelectorAll("canvas").length > 0 ? "webgl" : "dom",
    xtermRowsChildren: rows?.children.length ?? 0,
    xtermRowsTextLength: rows?.textContent?.length ?? 0,
  };
}

/** Turn the product's own vi-mode scrollback on, and say what the buffer under it holds. */
function viMode(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const outcome = toggleScrollback(paneId);
  const buffer = term.buffer.active;
  return {
    outcome,
    bufferLines: buffer.length,
    baseY: buffer.baseY,
    viewportY: buffer.viewportY,
    cursorY: buffer.cursorY,
    rowsAboveTheViewport: buffer.baseY,
    firstLine: buffer.getLine(0)?.translateToString(true) ?? null,
    lastLine: buffer.getLine(buffer.length - 1)?.translateToString(true) ?? null,
  };
}

/**
 * What it costs to scroll the column, which is the cost a pumped frame cannot see.
 *
 * A DOM card does no JavaScript per frame at all — it is a static subtree and the harness's
 * flushed `requestAnimationFrame` queue is empty for it — so a reading taken the way form
 * A's frame cost is taken would publish a zero that means "this instrument was not looking".
 * What a column of cards can actually cost is layout, and this is what provokes it: a scroll
 * position is written and then a geometry property is read, which is what makes the browser
 * do the work before the clock is read again instead of at a frame nobody is pumping.
 */
function scrollCost(paneId: string, steps: number): Record<string, unknown> {
  const column = columns.get(paneId);
  if (!column) return { steps: [] as number[] };
  const container = column.container;
  const travel = Math.max(0, container.scrollHeight - container.clientHeight);
  const costs: number[] = [];
  for (let step = 0; step < steps; step++) {
    const top = steps > 1 ? Math.round((travel * step) / (steps - 1)) : 0;
    const start = performance.now();
    container.scrollTop = top;
    void container.getBoundingClientRect().height;
    void (container.lastElementChild as HTMLElement | null)?.getBoundingClientRect().top;
    costs.push(performance.now() - start);
  }
  container.scrollTop = 0;
  return { steps: costs, travel, scrollHeight: container.scrollHeight, clientHeight: container.clientHeight };
}

/** Where a DOM card and the live grid are on screen, for a real pointer to be driven at. */
function boxes(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const column = columns.get(paneId);
  // The top of the column and its first card, because a rectangle is only somewhere a
  // pointer can be put if it is inside the column's own clip: the first reading of this row
  // took the *last* card's box, which was 928 pixels down a window 900 pixels tall, and
  // drove a real pointer at a point outside the window.
  if (column) column.container.scrollTop = 0;
  const card = column?.container.querySelector<HTMLElement>(".wellc-card");
  const rowsInCard = card?.querySelectorAll<HTMLElement>(".wellc-row") ?? [];
  const screen = term.element!.querySelector<HTMLElement>(".xterm-screen")!;
  const rect = (element: Element | null | undefined) => {
    if (!element) return null;
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  };
  return {
    card: rect(card),
    firstRow: rect(rowsInCard[0]),
    // A second row inside the same card, which is the control: a drag that cannot select
    // *within* one card says nothing about a boundary.
    thirdRow: rect(rowsInCard[2] ?? rowsInCard[rowsInCard.length - 1]),
    lastRow: rect(rowsInCard[rowsInCard.length - 1]),
    screen: rect(screen),
    column: rect(column?.container),
  };
}

/** What the DOM selection says now, after something outside the page has driven a pointer. */
function selectionNow(paneId: string): Record<string, unknown> {
  const term = termOf(paneId);
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const focus = selection?.focusNode;
  const nameOf = (node: Node | null | undefined): string | null => {
    if (!node) return null;
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
    if (!element) return null;
    const classes =
      typeof element.className === "string" && element.className.trim().length > 0
        ? `.${element.className.trim().split(/\s+/).join(".")}`
        : "";
    return `${element.tagName.toLowerCase()}${classes}`;
  };
  return {
    domSelection: selection?.toString() ?? null,
    domSelectionLength: selection?.toString().length ?? 0,
    anchor: nameOf(anchor),
    focus: nameOf(focus),
    crossesTheBoundary:
      nameOf(anchor) !== null && nameOf(focus) !== null && nameOf(anchor) !== nameOf(focus),
    xtermSelection: term.getSelection(),
  };
}

/** Put the pane back the way it was found. */
function detach(paneId: string): Record<string, unknown> {
  const column = columns.get(paneId);
  if (!column) return { detached: false };
  column.root.unmount();
  column.restore();
  columns.delete(paneId);
  return { detached: true, columns: columns.size };
}

const api = {
  attach,
  build,
  clearGrid,
  forget,
  stats,
  search,
  selectAcross,
  selectionNow,
  boxes,
  renderer,
  viMode,
  scrollCost,
  detach,
  paneOf: (paneId: string) => paneOf(termOf(paneId)),
};

declare global {
  interface Window {
    __tervinWell?: {
      handles: Map<string, { term: Terminal }>;
      cardsOn: typeof cardsOn;
      pathSpansOn: typeof pathSpansOn;
    };
    __tervinWellC?: typeof api;
  }
}

// A getter rather than a fixed object, because the map is derived from whichever terminals
// are open when a reading is taken: a pane opened after this line would otherwise be absent
// from a hook that already existed.
Object.defineProperty(window, "__tervinWell", {
  configurable: true,
  get: () => ({ handles: handles(), cardsOn, pathSpansOn }),
});
window.__tervinWellC = api;

export {};
