/**
 * @vitest-environment jsdom
 *
 * The Block card registry, against a real terminal.
 *
 * Form A draws a Block as a card by asking xterm.js for decorations, and every claim
 * below is about what the decoration service actually did with the request. So this
 * drives a real `Terminal`, opened on a real element, fed the OSC 133 bytes a shell hook
 * emits, and reads the registry's answers back out of `term.buffer` and out of the
 * decoration elements xterm created. Nothing about xterm is mocked; the only thing
 * standing in for a browser is `installMeasuredCell`, because jsdom lays nothing out and
 * xterm measures a cell by reading `offsetWidth` off a span.
 *
 * **The renderer is xterm's DOM one**, which is what jsdom can construct and what the
 * fallback ladder ends at. The decoration *element* is renderer-independent, because
 * `BufferDecorationRenderer` creates it whatever is drawing the glyphs, so what is
 * checked here is the half that is the same under WebGL.
 *
 * **What is observed and what is only recorded, said plainly, because the difference is
 * what makes these assertions worth reading.** The layer is observed: `_createElement`
 * toggles `xterm-decoration-top-layer` for a top-layer decoration and nothing else in the
 * tree writes that class. The geometry is observed: the same function writes `width` and
 * `height` in pixels from xterm's own measured cell, and `_refreshStyle` rewrites both on
 * every refresh. **The two colours cannot be observed at all**, because a colour override
 * is resolved per cell inside the renderer and reaches no attribute, no class and no
 * style, and `IDecoration` reports back only `overviewRulerOptions`; so `DecorationView`
 * carries the argument that was handed to `registerDecoration`, read off the very options
 * object that was passed, and the assertions below say which of the two they are making.
 *
 * The pixel claims are written as *relations* rather than against 8 by 15, which is what
 * `installMeasuredCell` gives jsdom. A test that asserted the header is fifteen pixels
 * tall would be asserting the harness; asserting that the accent bar is exactly the
 * header's height times the Block's rows is a claim about the registry that holds at any
 * cell size.
 *
 * What is checked, and each is a claim form A rests on:
 *
 * - a Block's rows get one bottom-layer tint each, at the full width of the grid, and the
 *   header is one top-layer decoration on the row the prompt was drawn on;
 * - the marker is xterm's, so a Block whose row leaves the buffer takes every handle it
 *   owns with it and leaves nothing behind in the registry;
 * - a marker at `-1` registers nothing, which is the state a marker registered on the
 *   alternate screen is in the moment `vim` exits;
 * - a collapse draws one curtain over the rows below the header and takes no height;
 * - the number of row tints is bounded, and past the bound the oldest card's rows are
 *   dropped rather than the newest card's refused.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { installMeasuredCell } from "../app.harness";
import { CHROMES, applyChrome } from "../design/themes";
import {
  MAX_CARDS,
  MAX_ROW_TINTS,
  cardsOn,
  closeCard,
  collapse,
  disposeAll,
  extendCard,
  openCard,
} from "./blockcards";

/**
 * The prompt marks a shell hook writes, as `crates/shell-integration` emits them.
 *
 * `\x1b]133;A\x07` opens the prompt, `B` ends it and the command line begins, `C` is the
 * command's output starting and `D` carries the exit status. Written out rather than
 * imported because the bytes are the interface: a helper that assembled them from a
 * constant would pass just as happily against a constant that had drifted from the hook.
 */
const PROMPT_START = "\x1b]133;A\x07";
const PROMPT_END = "\x1b]133;B\x07";
const OUTPUT_START = "\x1b]133;C\x07";

/** A terminal that has been opened on a real element, with proposed API on. */
function terminal(rows = 24, scrollback = 1_000): { term: Terminal; host: HTMLElement } {
  // `allowProposedApi` because `registerDecoration` is proposed API and
  // `Terminal.registerDecoration` throws without it. `TerminalPane` sets the same flag.
  const term = new Terminal({ allowProposedApi: true, cols: 80, rows, scrollback });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  return { term, host };
}

/**
 * Let xterm's own refresh run.
 *
 * A decoration's DOM element is not created at registration. `BufferDecorationRenderer`
 * queues a refresh through `RenderService.addRefreshCallback` and creates the element
 * inside it, and only for a decoration whose row is in the viewport, so an assertion
 * about elements taken immediately after `registerDecoration` measures an empty
 * container. Two frames rather than one, because the registration's refresh and the
 * render that follows it are separate callbacks.
 */
async function frames(count = 2): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** Hand bytes to the terminal and wait for its own write queue to drain. */
function write(term: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => term.write(text, () => resolve()));
}

/** A marker on the row the cursor is on, the way `block://started` registers one. */
function markHere(term: Terminal) {
  const marker = term.registerMarker(0);
  if (!marker) throw new Error("the terminal refused a marker on its own cursor row");
  return marker;
}

/** Every decoration element xterm has drawn into this terminal's screen. */
function elements(host: HTMLElement): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>(".xterm-decoration")];
}

beforeAll(() => {
  installMeasuredCell();
  // xterm's CoreBrowserService watches the device pixel ratio through a media query and
  // jsdom implements none. The same gap `app.harness` fills for a mounted workspace.
  (window as unknown as { matchMedia: unknown }).matchMedia = (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
});

beforeEach(() => {
  // The card's fill is read off the properties `applyChrome` writes, because xterm takes
  // a `#RRGGBB` string and a `var()` is not one. Without a chrome applied there is no
  // colour to read and the registry declines to tint, which is a state this file also
  // asserts on rather than one it stumbles into.
  applyChrome(CHROMES[0]!, document.documentElement);
});

afterEach(() => {
  disposeAll();
  document.body.innerHTML = "";
});

describe("opening a Block's card", () => {
  it("tints_every_row_of_the_block_under_the_selection_and_puts_the_header_above_it", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}user@host $ ${PROMPT_END}pnpm test\r\n${OUTPUT_START}`);
    const start = markHere(term);
    // The prompt row, not the row output starts on: the header overlays the row the shell
    // drew its own prompt on, which is what `block://started` marks.
    const startLine = start.line - 1;
    expect(startLine).toBeGreaterThanOrEqual(0);

    openCard(term, "block-1", term.registerMarker(-1)!, { command: "pnpm test", agent: false });
    await write(term, "ok\r\nok\r\n");
    extendCard("block-1", 3);
    // Closed before the frames below run, and the reason is a behaviour rather than a
    // convenience: a *running* card grows to whatever its output now covers on every
    // frame, so a geometry claim made after a frame on an open card would be measuring
    // the buffer's cursor rather than the three rows this test set up.
    closeCard("block-1", "succeeded", 20);
    // The elements are what every claim below is read off, and xterm makes them inside a
    // refresh rather than at registration.
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1");
    expect(card, "the registry has no card for a Block it was asked to open").toBeDefined();
    expect(card!.rows).toBe(3);
    expect(card!.startLine).toBe(startLine);

    // The header first, because the two pixel figures every other claim here is relative
    // to are its own: it is registered one row tall and the full width of the grid.
    const header = card!.header!;
    expect(header, "the card registered no header at all").not.toBeNull();
    // Observed, off the class `BufferDecorationRenderer` toggles: above the selection, so
    // the header's own control takes clicks.
    expect(header.layer).toBe("top");
    expect(header.heightPx, "the header has no measured height yet").toBeGreaterThan(0);
    expect(header.widthPx).toBeGreaterThan(0);
    // The header paints no cell: it is an opaque DOM element over the prompt row, and a
    // background override there would repaint the shell's own prompt text.
    expect(header.backgroundColor).toBeNull();
    expect(header.foregroundColor).toBeNull();

    // One tint per row, each the full width of the grid and each under the selection.
    expect(card!.tints).toHaveLength(3);
    for (const tint of card!.tints) {
      expect(tint.layer).toBe("bottom");
      // One row tall and as wide as the header, which is `term.cols` cells. Relative
      // rather than absolute: what matters is that a tint spans the same width the header
      // does, because a card that stopped short of the right edge would be ragged on
      // every line shorter than the grid.
      expect(tint.widthPx).toBe(header.widthPx);
      expect(tint.heightPx).toBe(header.heightPx);
      // The argument rather than an observation, and it is the design's card fill,
      // opaque, because `IDecorationOptions.backgroundColor` accepts `#RRGGBB` and the
      // renderer masks any alpha off regardless.
      expect(tint.backgroundColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(tint.foregroundColor).toBeNull();
    }

    // The elements really exist in the screen xterm drew, which is what a portal needs.
    expect(elements(host).length).toBeGreaterThanOrEqual(4);
    term.dispose();
  });

  it("draws_the_accent_bar_as_one_decoration_the_height_of_the_whole_block", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}make\r\nout\r\nout\r\nout\r\nout\r\nout\r\n`);
    openCard(term, "block-1", term.registerMarker(-6)!, { command: "make", agent: false });
    extendCard("block-1", 6);
    // Closed for the reason the test above gives: a running card grows on every frame.
    closeCard("block-1", "succeeded", 20);
    await frames();

    const card = cardsOn(term)[0]!;
    const header = card.header!;
    const accent = card.accent!;
    expect(accent, "the card registered no accent bar").not.toBeNull();

    // Six rows tall, measured against the header's one row. xterm multiplies the row count
    // by its own cell height, which is the whole reason the decoration is sized in rows: a
    // pixel figure computed in this module would be stale the moment the font size moved.
    expect(accent.heightPx).toBe(header.heightPx! * 6);
    // And one cell wide, measured against the header's `term.cols` of them.
    expect(accent.widthPx).toBe(header.widthPx! / term.cols);
    expect(accent.layer).toBe("bottom");
    // No colour argument at all, which is what "it paints no cell" means here. A
    // `backgroundColor` would recolour column zero on every row of the Block, over glyphs
    // the program drew. This one is the recorded argument: an override reaches no
    // attribute, so there is nothing on the element for a test to look at.
    expect(accent.backgroundColor).toBeNull();
    expect(accent.foregroundColor).toBeNull();
    term.dispose();
  });

  it("registers_nothing_for_a_marker_the_terminal_has_already_disposed", async () => {
    const { term } = terminal();
    await write(term, "before\r\n");
    const marker = markHere(term);
    marker.dispose();
    // `-1` is what `IMarker.line` reads after disposal, and it is the state a marker
    // registered while `vim` held the alternate screen is in the moment `vim` exits:
    // `BufferSet.activateNormalBuffer` clears the alt buffer's markers.
    expect(marker.line).toBe(-1);

    expect(openCard(term, "block-1", marker, { command: "vim", agent: false })).toBe(false);
    expect(cardsOn(term)).toEqual([]);
    term.dispose();
  });

  it("declines_to_tint_when_no_chrome_has_written_a_card_colour", async () => {
    // The honest answer to "there is no colour to draw this in", and the state a card
    // would be opened in if the registry ran before `applyChrome`. The header still
    // draws, because it colours itself from the stylesheet rather than from a string.
    document.documentElement.style.removeProperty("--tervin-well-card");
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\n`);
    openCard(term, "block-1", markHere(term), { command: "ls", agent: false });
    extendCard("block-1", 3);

    const card = cardsOn(term)[0]!;
    expect(card.tints).toEqual([]);
    expect(card.header).not.toBeNull();
    term.dispose();
  });
});

describe("closing and collapsing", () => {
  it("carries_the_status_the_shell_reported_onto_the_card", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}false\r\n`);
    openCard(term, "block-1", markHere(term), { command: "false", agent: false });
    expect(cardsOn(term)[0]!.status).toBe("running");

    closeCard("block-1", "failed", 1_250);
    const card = cardsOn(term)[0]!;
    expect(card.status).toBe("failed");
    expect(card.durationMs).toBe(1_250);
    term.dispose();
  });

  it("draws_a_curtain_over_the_rows_below_the_header_and_takes_no_row_away", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}seq 5\r\n1\r\n2\r\n3\r\n4\r\n5\r\n`);
    openCard(term, "block-1", term.registerMarker(-6)!, { command: "seq 5", agent: false });
    extendCard("block-1", 6);
    closeCard("block-1", "succeeded", 12);

    const before = term.buffer.active.length;
    collapse("block-1");
    await frames();

    const card = cardsOn(term)[0]!;
    expect(card.collapsed).toBe(true);
    // One element over the five rows under the header, above the selection so it covers
    // them, and it colours no cell: a curtain is a thing drawn over rows, not a change to
    // what is in them. The height is measured against the header's own row, so the claim
    // is "the whole Block less its header" rather than a pixel figure.
    const curtain = card.curtain!;
    expect(curtain, "the collapse registered no curtain").not.toBeNull();
    expect(curtain.layer).toBe("top");
    expect(curtain.heightPx).toBe(card.header!.heightPx! * 5);
    expect(curtain.widthPx).toBe(card.header!.widthPx);
    // The recorded argument again: no override, so nothing under it is recoloured and the
    // rows are covered rather than changed.
    expect(curtain.backgroundColor).toBeNull();
    expect(curtain.foregroundColor).toBeNull();

    // The rows are still in the buffer, which is the whole of what a curtain is: copy,
    // search and `serialize` all read this and none of them is told a Block is collapsed.
    expect(term.buffer.active.length).toBe(before);
    expect(term.buffer.active.getLine(card.startLine + 3)?.translateToString(true)).toBe("3");

    // And expanding takes it away again.
    collapse("block-1");
    expect(cardsOn(term)[0]!.curtain).toBeNull();
    term.dispose();
  });

  it("draws_no_curtain_for_a_block_that_is_only_its_own_prompt_row", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}true\r\n`);
    openCard(term, "block-1", markHere(term), { command: "true", agent: false });
    closeCard("block-1", "succeeded", 3);
    collapse("block-1");
    // There is nothing under the header to cover, and a zero-height decoration is one
    // xterm would refuse: `_verifyPositiveIntegers` throws on it.
    expect(cardsOn(term)[0]!.curtain).toBeNull();
    expect(cardsOn(term)[0]!.collapsed).toBe(true);
    term.dispose();
  });
});

describe("what the registry gives back to the terminal", () => {
  it("disposes_every_handle_a_card_holds_when_its_own_marker_goes", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\nout\r\nout\r\n`);
    const marker = term.registerMarker(-3)!;
    openCard(term, "block-1", marker, { command: "ls", agent: false });
    extendCard("block-1", 4);
    collapse("block-1");

    await frames();
    const drawn = elements(host).length;
    expect(drawn).toBeGreaterThan(4);

    // A marker disposes itself when its line is trimmed out of scrollback, and this is
    // the same event by hand. Everything the card registered hangs off markers of its
    // own, so nothing may survive it.
    marker.dispose();

    expect(cardsOn(term)).toEqual([]);
    expect(elements(host)).toHaveLength(0);
    term.dispose();
  });

  it("lets_go_of_every_card_on_a_terminal_that_is_being_torn_down", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\n`);
    openCard(term, "block-1", markHere(term), { command: "ls", agent: false });
    expect(cardsOn(term)).toHaveLength(1);

    disposeAll();
    expect(cardsOn(term)).toEqual([]);
    expect(elements(host)).toHaveLength(0);
    term.dispose();
  });

  it("keeps_the_row_tints_under_their_bound_by_dropping_the_oldest_cards_rows_first", async () => {
    // Forty rows a card and two cards past the bound, so the *tint* ceiling is what binds
    // rather than the card ceiling: at four rows a card, five hundred cards reach two
    // thousand tints exactly, the card bound evicts first, and this would be asserting on
    // an arithmetic coincidence instead of on the rule it is about. The scrollback is
    // large enough to hold every line, because a trim would dispose the markers and take
    // the cards with them, which is a different mechanism and has its own test.
    const rows = 40;
    const cards = Math.ceil(MAX_ROW_TINTS / rows) + 2;
    const { term } = terminal(24, rows * cards + 100);
    for (let i = 0; i < cards; i++) {
      // The rows have to exist in the buffer: a tint is a decoration on a marker, and
      // there is no marker for a line the terminal has not reached.
      await write(term, `${PROMPT_START}$ ${PROMPT_END}cmd ${i}\r\n`);
      const start = term.registerMarker(0)!;
      await write(term, "out\r\n".repeat(rows - 1));
      openCard(term, `block-${i}`, start, { command: `cmd ${i}`, agent: false });
      extendCard(`block-${i}`, rows);
      // Closed, because a running card grows with the buffer on every frame and fifty-two
      // of them running at once is a shape no pane produces: a shell runs one command at
      // a time. What is under test is the ceiling, not that behaviour.
      closeCard(`block-${i}`, "succeeded", 1);
    }

    const live = cardsOn(term);
    const tints = live.reduce((sum, card) => sum + card.tints.length, 0);
    expect(tints).toBeLessThanOrEqual(MAX_ROW_TINTS);

    // The oldest cards lost their rows and kept their headers, which is the trade: a Block
    // that has scrolled far above the viewport is still marked, and the thing that is
    // dropped is the fill nobody is looking at. The newest card keeps its rows, because
    // refusing the card in front of the user would be the wrong end to give up.
    expect(live.at(-1)!.tints).toHaveLength(rows);
    expect(live[0]!.tints).toEqual([]);
    expect(live[0]!.header).not.toBeNull();
    term.dispose();
  });

  it("keeps_the_card_count_itself_under_a_bound_the_module_names", async () => {
    // The second ceiling, and it is the one `handles.marks` has carried at 500 since
    // before this existed. A session that never scrolls cannot accumulate cards without
    // limit, and xterm's own disposal is not enough on its own for exactly that case.
    const count = MAX_CARDS + 5;
    const { term } = terminal(8, count + 100);
    // Every row written in one go and the markers registered against it afterwards. A
    // write per card is the same terminal state and cost twenty seconds of promise
    // round-trips for a claim about a counter.
    await write(term, `${PROMPT_START}$ ${PROMPT_END}cmd\r\n`.repeat(count));
    for (let i = 0; i < count; i++) {
      const marker = term.registerMarker(i - count);
      if (!marker) throw new Error(`no marker ${count - i} rows above the cursor`);
      openCard(term, `block-${i}`, marker, { command: `cmd ${i}`, agent: false });
    }
    expect(cardsOn(term).length).toBeLessThanOrEqual(MAX_CARDS);
    // And it is the oldest that went, so the Blocks on screen are the ones still drawn.
    expect(cardsOn(term).at(-1)!.blockId).toBe(`block-${MAX_CARDS + 4}`);
    term.dispose();
  });

  it("keeps_two_terminals_cards_apart", async () => {
    const a = terminal();
    const b = terminal();
    await write(a.term, `${PROMPT_START}$ ${PROMPT_END}one\r\n`);
    await write(b.term, `${PROMPT_START}$ ${PROMPT_END}two\r\n`);
    openCard(a.term, "block-a", markHere(a.term), { command: "one", agent: false });
    openCard(b.term, "block-b", markHere(b.term), { command: "two", agent: false });

    expect(cardsOn(a.term).map((c) => c.blockId)).toEqual(["block-a"]);
    expect(cardsOn(b.term).map((c) => c.blockId)).toEqual(["block-b"]);
    a.term.dispose();
    b.term.dispose();
  });
});
