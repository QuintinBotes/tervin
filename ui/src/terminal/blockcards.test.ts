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
 * - the number of row tints is bounded, and past the bound the oldest card's rows are
 *   dropped rather than the newest card's refused.
 *
 * **A collapse used to be the fourth of those and is not a claim any more.** A decoration
 * cannot take a row's height away, so the only fold form A could draw was a curtain over
 * rows that kept theirs — which hid a finished command's output and left the space it
 * occupied empty. The control and the curtain went on 2026-09-20 rather than go on offering
 * a fold this mechanism cannot perform; R17 in
 * `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is the ruling and
 * `docs/PERFORMANCE.md`'s "The glass well, form C" is the measured alternative it refuses.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Terminal } from "@xterm/xterm";
import type { IDecorationOptions } from "@xterm/xterm";
import { installMeasuredCell } from "../app.harness";
import { DEFAULT_APPEARANCE } from "../lib/store";
import { terminalSpace } from "../lib/terminallook";
import {
  MAX_CARDS,
  MAX_ROW_TINTS,
  cardsOn,
  closeCard,
  disposeAll,
  extendCard,
  openCard,
  retintCards,
} from "./blockcards";
import type { CardMeta } from "./blockcards";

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

/**
 * What a card is opened with here: a command, nobody's agent, and a normal-buffer marker.
 *
 * The third is constant in this file because every marker in it is registered against a
 * terminal no full-screen program has ever claimed. It is stated rather than read, because
 * which buffer a marker lives on is a fact about the marker and only the caller that
 * registered it knows; `TerminalPane` is the caller in the product and this is the caller
 * here. The one case about an alternate-screen marker,
 * `disposes_every_handle_a_card_holds_when_its_marker_goes_with_no_row_trimmed`, hands over
 * a marker already disposed, which `openCard` refuses before it reads any of this.
 */
function meta(command: string): CardMeta {
  return { command, agent: false, onNormalBuffer: true };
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
  // The card's fill is read off theme tokens, because xterm takes a `#RRGGBB` string and a
  // `var()` is not one. jsdom loads no stylesheet, so the dark values `design/theme.css`
  // gives them are written inline. Without them there is no colour to read and the registry
  // declines to tint, which is a state this file also asserts on rather than one it
  // stumbles into.
  const root = document.documentElement.style;
  root.setProperty("--terminal-card", "#090d16");
  root.setProperty("--success", "#4ade80");
  root.setProperty("--destructive", "#f87171");
});

afterEach(() => {
  disposeAll();
  vi.restoreAllMocks();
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

    openCard(term, "block-1", term.registerMarker(-1)!, meta("pnpm test"));
    await write(term, "ok\r\nok\r\n");
    extendCard("block-1", 3);
    // Closed before the frames below run, and the reason is a behaviour rather than a
    // convenience: a *running* card grows to whatever its output now covers on every
    // frame, so a geometry claim made after a frame on an open card would be measuring
    // the buffer's cursor rather than the three rows this test set up.
    closeCard("block-1", "succeeded", 20, null);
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
    openCard(term, "block-1", term.registerMarker(-6)!, meta("make"));
    extendCard("block-1", 6);
    // Closed for the reason the test above gives: a running card grows on every frame.
    closeCard("block-1", "succeeded", 20, null);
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

  it("hangs_the_cards_box_and_its_accent_bar_off_that_one_decoration", async () => {
    // R1's claim, asserted on the element rather than argued: the decoration that is
    // already the Block's height *is* the card's box, and the border, the corner and the
    // running glow are a second child of it. Nothing new is registered for them — the
    // count of decorations a card costs is what it was.
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}make\r\nout\r\nout\r\n`);
    openCard(term, "block-1", term.registerMarker(-3)!, meta("make"));
    extendCard("block-1", 3);
    await frames();

    const element = cardsOn(term)[0]!.accent!.element!;
    expect(element, "xterm made no element for the card's box").not.toBeNull();
    // The box first, so the bar paints over it. That is what the design's `overflow:
    // hidden` does to a 3px child at the card's own left edge, and a reversed order would
    // put the card's border through the middle of the bar.
    expect([...element.children].map((child) => child.className)).toEqual([
      "block-card-box",
      "block-card-accent",
    ]);

    // Live while it runs, and only then. The bloom is drawn off this and off nothing
    // else, because a glow on an idle card is the one thing docs/DESIGN.md refuses
    // outright.
    expect(element.hasAttribute("data-live")).toBe(true);
    expect(element.dataset.status).toBe("running");

    closeCard("block-1", "succeeded", 20, null);
    await frames();
    expect(element.hasAttribute("data-live")).toBe(false);
    expect(element.dataset.status).toBe("succeeded");
    term.dispose();
  });

  it("no_card_is_drawn_on_the_alternate_screen", async () => {
    const { term } = terminal();
    await write(term, "before\r\n");
    const marker = markHere(term);
    marker.dispose();
    // `-1` is what `IMarker.line` reads after disposal, and it is the state a marker
    // registered while `vim` held the alternate screen is in the moment `vim` exits:
    // `BufferSet.activateNormalBuffer` clears the alt buffer's markers.
    expect(marker.line).toBe(-1);

    expect(openCard(term, "block-1", marker, meta("vim"))).toBe(false);
    expect(cardsOn(term)).toEqual([]);
    term.dispose();
  });

  it("the_cards_ground_leaves_a_full_screen_programs_rows_and_comes_back_after_it", async () => {
    // A cell colour is looked up by line number in whichever buffer is drawn, so a running
    // card's ground was painted behind the first rows of vim and less. Seen in the real
    // window on 2026-12-22.
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}work\r\n`);
    openCard(term, "block-1", term.registerMarker(-1)!, meta("work"));
    await write(term, "one\r\ntwo\r\n");
    await frames();
    const before = cardsOn(term)[0]!.tints.length;
    expect(before).toBeGreaterThan(1);

    await write(term, "\x1b[?1049h\x1b[Hprogram");
    await frames();
    expect(cardsOn(term)[0]!.tints).toHaveLength(0);

    await write(term, "\x1b[?1049l");
    await frames();
    expect(cardsOn(term)[0]!.tints).toHaveLength(before);
    term.dispose();
  });

  it("a_running_card_is_filled_whole_after_its_lines_rewrap", async () => {
    const { term } = terminal();
    const sub = term.onResize(() => retintCards(term));
    await write(term, `${PROMPT_START}$ ${PROMPT_END}work\r\n${"x".repeat(60)}\r\n`);
    openCard(term, "block-1", term.registerMarker(-2)!, meta("work"));
    await frames();
    term.resize(40, 24);
    await write(term, "more\r\n");
    await frames();
    const card = cardsOn(term)[0]!;
    // The prompt, two rows of x, one of more, and the cursor's own.
    expect(card.rows).toBe(5);
    // One tint per row: a wrapped line's second row is one no marker was ever put on.
    expect(card.tints).toHaveLength(5);
    // And back: a line that unwraps takes its row with it.
    term.resize(80, 24);
    await frames();
    expect(cardsOn(term)[0]!.rows).toBe(4);
    expect(cardsOn(term)[0]!.tints).toHaveLength(4);
    sub.dispose();
    term.dispose();
  });

  it("a_running_cards_ground_follows_a_theme_switch", async () => {
    // The old ground under the new ink: seen in the real window on 2026-12-22, a
    // command running across a switch to Light could not be read.
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}work\r\none\r\n`);
    openCard(term, "block-1", term.registerMarker(-2)!, meta("work"));
    extendCard("block-1", 3);
    const root = document.documentElement.style;
    const was = root.getPropertyValue("--terminal-card");
    try {
      // As the built stylesheet spells it: a card with no ground was what Light had.
      root.setProperty("--terminal-card", "#fff");
      retintCards(term);
      expect(cardsOn(term)[0]!.tints.map((t) => t.backgroundColor)).toEqual(["#ffffff", "#ffffff", "#ffffff"]);
    } finally {
      root.setProperty("--terminal-card", was);
      term.dispose();
    }
  });

  it("declines_to_tint_when_no_theme_has_written_a_card_colour", async () => {
    // The honest answer to "there is no colour to draw this in", and the state a card
    // would be opened in if the registry ran before the theme loaded. The header still
    // draws, because it colours itself from the stylesheet rather than from a string.
    document.documentElement.style.removeProperty("--terminal-card");
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\n`);
    openCard(term, "block-1", markHere(term), meta("ls"));
    extendCard("block-1", 3);

    const card = cardsOn(term)[0]!;
    expect(card.tints).toEqual([]);
    expect(card.header).not.toBeNull();
    term.dispose();
  });
});

/**
 * The grounds a diff's own rows are painted on.
 *
 * The design draws an added line on `rgba(74,222,128,0.14)` and a removed one on
 * `rgba(240,113,107,0.14)` (`Tervin.dc.html:485-491`). A row tint is already a
 * `backgroundColor` decoration on that row, so a row that is a diff line can carry the
 * design's ground without anything new being registered for it. R6 refused the other half
 * of the same finding — the per-line clock — because nothing in the tree times a line.
 *
 * `difflines.test.ts` holds the grammar. What is held here is the wiring: real diff bytes
 * into a real terminal, and the colour read back off the very options object the registry
 * handed `registerDecoration`.
 */
describe("a diff's rows inside a Block", () => {
  /** The three channels of a `#RRGGBB`, as numbers. */
  function rgb(hex: string): [number, number, number] {
    return [
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
    ];
  }

  /** How far one colour travelled from a ground towards a state colour, per channel. */
  function travelled(ground: string, drawn: string, state: string): number[] {
    const [gr, gg, gb] = rgb(ground);
    const [dr, dg, db] = rgb(drawn);
    const [sr, sg, sb] = rgb(state);
    return [
      [gr, dr, sr],
      [gg, dg, sg],
      [gb, db, sb],
      // A channel the ground and the state agree on cannot report a ratio, and dropping it
      // is not a gap: the other two decide the claim and a zero denominator would be an
      // answer this arithmetic never had.
    ]
      .filter(([g, , s]) => g !== s)
      .map(([g, d, s]) => (d! - g!) / (s! - g!));
  }

  function property(name: string): string {
    return document.documentElement.style.getPropertyValue(name).trim();
  }

  it("grounds_a_diffs_added_and_removed_rows_and_leaves_every_other_row_alone", async () => {
    const { term } = terminal();
    // What `git diff --no-color` writes, in order. The two rows before the hunk header
    // open with the very characters the ground keys off, which is the case that decides
    // whether this is an observation or a guess about a leading `-`.
    const diff = [
      "diff --git a/a.txt b/a.txt",
      "@@ -1,3 +1,3 @@",
      " context",
      "-gone",
      "+here",
    ];
    await write(
      term,
      `${PROMPT_START}$ ${PROMPT_END}git diff\r\n${OUTPUT_START}${diff.join("\r\n")}\r\n`,
    );
    openCard(term, "block-1", term.registerMarker(-(diff.length + 1))!, meta("git diff"));
    extendCard("block-1", diff.length + 1);
    closeCard("block-1", "succeeded", 20, null);

    const grounds = cardsOn(term)[0]!.tints.map((tint) => tint.backgroundColor!);
    expect(grounds).toHaveLength(diff.length + 1);
    const card = property("--terminal-card");
    // The prompt row, the `diff --git` line, the hunk header and the context line: the
    // card's own fill and nothing else. A ground on the `diff --git` row would be Tervin
    // colouring a file name as a change to it.
    expect(grounds.slice(0, 4)).toEqual([card, card, card, card]);

    // And the two rows that are the change. Read as *how far the ground moved towards the
    // state colour*, which is the design's 14% measured rather than the module's own
    // arithmetic restated: the composite is opaque because xterm's `backgroundColor` takes
    // `#RRGGBB` and the renderer masks any alpha off regardless.
    for (const ratio of travelled(card, grounds[4]!, property("--destructive"))) {
      expect(ratio).toBeCloseTo(0.14, 2);
    }
    for (const ratio of travelled(card, grounds[5]!, property("--success"))) {
      expect(ratio).toBeCloseTo(0.14, 2);
    }
    expect(grounds[4]).not.toBe(grounds[5]);
    term.dispose();
  });

  it("reads_a_row_again_once_it_is_no_longer_the_row_the_cursor_is_on", async () => {
    // The row a tint is registered on is the row the cursor is on, and a program writes it
    // a character at a time: an empty row at the frame the tint is registered in is a diff
    // line at the next one. Without the second read the ground would be decided by whether
    // a frame happened to land mid-line.
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}git diff\r\n${OUTPUT_START}@@ -1,2 +1,2 @@\r\n`);
    openCard(term, "block-1", term.registerMarker(-2)!, meta("git diff"));
    extendCard("block-1", 3);

    const card = property("--terminal-card");
    // Three rows, and the third of them is the cursor's: empty, inside the hunk, so a
    // context line as far as anything can see.
    expect(cardsOn(term)[0]!.tints.map((t) => t.backgroundColor)).toEqual([card, card, card]);

    await write(term, "+here\r\n");
    extendCard("block-1", 4);

    const grounds = cardsOn(term)[0]!.tints.map((tint) => tint.backgroundColor!);
    expect(grounds).toHaveLength(4);
    expect(grounds[2], "the row was left with the ground it had while it was empty").not.toBe(card);
    for (const ratio of travelled(card, grounds[2]!, property("--success"))) {
      expect(ratio).toBeCloseTo(0.14, 2);
    }
    // And one tint per row still, which is what makes the re-read a correction rather than
    // a second decoration on the same row.
    expect(new Set(grounds).size).toBeLessThanOrEqual(2);
    term.dispose();
  });

  it("starts_every_block_outside_every_hunk_so_one_commands_diff_cannot_tint_the_next", async () => {
    // The scan is per card, because a hunk is inside one command's output. A `-` on the
    // first row of the command after a `git diff` is a character, not a removal.
    const { term } = terminal();
    await write(
      term,
      `${PROMPT_START}$ ${PROMPT_END}git diff\r\n${OUTPUT_START}@@ -1,2 +1,2 @@\r\n-gone\r\n`,
    );
    openCard(term, "block-1", term.registerMarker(-3)!, meta("git diff"));
    extendCard("block-1", 3);
    closeCard("block-1", "succeeded", 20, null);

    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls -l\r\n${OUTPUT_START}-rw-r--r-- a.txt\r\n`);
    openCard(term, "block-2", term.registerMarker(-2)!, meta("ls -l"));
    extendCard("block-2", 2);
    closeCard("block-2", "succeeded", 20, null);

    const card = property("--terminal-card");
    const second = cardsOn(term).find((c) => c.blockId === "block-2")!;
    expect(second.tints.map((tint) => tint.backgroundColor)).toEqual([card, card]);
    term.dispose();
  });
});

/**
 * The gutter R6 refused, the 2026-09-19 overturn licensed, and the owner moved.
 *
 * Two honesty conditions travel with it and both are asserted here rather than read off
 * the stylesheet: the figure is when *this window* received the row, and a row nothing
 * observed arriving draws no figure at all.
 *
 * **The third claim has changed sides twice and these tests changed with it both times.**
 * R16 drew this figure at the *trailing* end of the row and let a long line push it off.
 * On 2026-09-19 the owner bought the design's leading gutter out of the grid, about eleven
 * of eighty-six columns for every pane, and the room test went. On 2026-11-14 the owner
 * reversed that after seeing it, because beside a bare prompt the reserved column is empty
 * and reads as a layout bug. So the figure is at the trailing end again, the room test is
 * back, and the grid's leading inset is asserted to hold no stamp column.
 */
describe("when each of a Block's rows reached this window", () => {
  /** The received-at figure drawn on one row's tint, or null where that row draws none. */
  function stamp(view: { element: HTMLElement | null }): HTMLElement | null {
    return view.element?.querySelector<HTMLElement>(".block-card-time") ?? null;
  }

  /** The trailing band drawn on one row's tint, or null where that row draws none. */
  function band(view: { element: HTMLElement | null }): HTMLElement | null {
    return view.element?.querySelector<HTMLElement>(".block-card-band") ?? null;
  }

  it("stamps_every_row_with_the_moment_this_window_received_it", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}pnpm test\r\n${OUTPUT_START}`);
    // The window between them is the whole of what this column may claim: nothing in the
    // tree times a line at the source, so the assertion is about arrival and is written
    // against the clock this module reads rather than against a fixture.
    const before = Date.now();
    openCard(term, "block-1", term.registerMarker(-1)!, meta("pnpm test"));
    await write(term, "ok\r\nok\r\n");
    extendCard("block-1", 3);
    closeCard("block-1", "succeeded", 20, null);
    const after = Date.now();
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1")!;
    expect(card.times).toHaveLength(3);
    for (const at of card.times) {
      expect(at, "a row the card grew onto has no arrival recorded").not.toBeNull();
      expect(at!).toBeGreaterThanOrEqual(before);
      expect(at!).toBeLessThanOrEqual(after);
    }
    // And it is drawn, in the hours, minutes and seconds the design writes.
    for (const tint of card.tints) {
      expect(stamp(tint)?.textContent).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    }
    term.dispose();
  });

  it("says_on_the_figure_itself_that_it_is_an_arrival_and_not_the_programs_clock", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}pnpm test\r\n${OUTPUT_START}`);
    openCard(term, "block-1", term.registerMarker(-1)!, meta("pnpm test"));
    await write(term, "ok\r\nok\r\n");
    extendCard("block-1", 3);
    closeCard("block-1", "succeeded", 20, null);
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1")!;
    const drawn = stamp(card.tints[1]!)!;
    // The sentence R6's overturn made a condition. Eight digits beside a line of output
    // read as the program's own clock unless something says otherwise, and this is the
    // only surface in the well that can say it where the figure is.
    expect(drawn.title).toContain(drawn.textContent!);
    expect(drawn.title).toContain("reached this window");
    expect(drawn.title).toContain("not when the program wrote it");

    // And the sentence is reachable, which is the other half of it: a `title` on an
    // element nothing can hover is a claim with no reader. What that costs is checked
    // rather than assumed — xterm listens for `mousedown` on `.xterm`, which is an
    // ancestor of every decoration, so a press on the stamp still reaches the terminal
    // and a selection that starts on these columns behaves as it does over a bare row.
    const root = host.querySelector<HTMLElement>(".xterm")!;
    let reached = 0;
    root.addEventListener("mousedown", () => (reached += 1));
    drawn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(reached, "a press on the stamp never reached the terminal").toBe(1);
    term.dispose();
  });

  it("draws_no_figure_on_a_row_whose_text_leaves_no_room_and_still_records_its_arrival", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}pnpm test\r\n${OUTPUT_START}`);
    openCard(term, "block-1", term.registerMarker(-1)!, meta("pnpm test"));
    // One row filling every column the grid has and one that stops well short of it. The
    // figure is drawn over the blank cells after a row's text, so the full row has nowhere
    // to put one. Its arrival is still recorded: what is missing is the drawing.
    await write(term, `${"x".repeat(80)}${"short"}\r\n`);
    extendCard("block-1", 3);
    closeCard("block-1", "succeeded", 20, null);
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1")!;
    expect(card.times[1]).not.toBeNull();
    expect(card.times[2]).not.toBeNull();
    expect(stamp(card.tints[1]!), "a figure was drawn over a row with no blank cells").toBeNull();
    expect(stamp(card.tints[2]!)?.textContent).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    term.dispose();
  });

  it("counts_a_wide_glyph_as_the_two_columns_it_takes_before_deciding_the_figure_fits", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}cat notes\r\n${OUTPUT_START}`);
    openCard(term, "block-1", term.registerMarker(-1)!, meta("cat notes"));
    // Thirty-six characters and seventy-two columns of an eighty-column grid. Counted as
    // characters the row has forty-four columns free and takes a figure, drawn over the
    // second half of the line; counted as columns it has eight, which is not room.
    await write(term, `${"\u6f22".repeat(36)}\r\n`);
    extendCard("block-1", 2);
    closeCard("block-1", "succeeded", 20, null);
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1")!;
    expect(card.times[1]).not.toBeNull();
    expect(stamp(card.tints[1]!)).toBeNull();
    term.dispose();
  });

  it("the_grids_leading_inset_is_the_persons_space_and_the_accent_bar_and_no_stamp_column", () => {
    // The reserved gutter was about 86px of every pane's left edge, and beside a bare
    // prompt it was an empty strip that read as a layout bug. Read off the source because
    // jsdom lays nothing out: what can be held here is that the padding is two terms, 16 and
    // the bar's 3 until a person changes the first, that the token which was the third is gone, and that the card's edges and its bar start
    // three pixels left of column zero, which is the bar's own width.
    const read = (file: string): string => {
      for (const root of ["ui/src", "src"]) {
        const path = resolve(process.cwd(), root, file);
        if (existsSync(path)) return readFileSync(path, "utf8");
      }
      throw new Error(`${file} was not found from ${process.cwd()}`);
    };
    const pane = read("components/TerminalPane.tsx");
    const css = read("design/tervin/cards.css");

    expect(terminalSpace(DEFAULT_APPEARANCE, false).padding).toBe("14px 16px 16px 19px");
    for (const source of [pane, css, read("terminal/blockcards.ts")]) {
      expect(source).not.toContain("--block-card-gutter");
      expect(source).not.toContain("--block-card-stamp");
    }
    const rule = (selector: string): string => {
      const found = new RegExp(`\\n  ${selector.replace(".", "\\.")} \\{([^}]*)\\}`).exec(css);
      if (!found) throw new Error(`tervin/cards.css has no rule for ${selector}`);
      return found[1]!.replace(/\/\*[\s\S]*?\*\//g, "");
    };
    // The bar itself is hidden; its three pixels stay, as the card box's
    // leading edge, so the box starts where the bar did.
    expect(rule(".block-card-box")).toMatch(/\bleft: -3px;/);
    // And the figure is anchored to the grid's last column, not to a column of its own.
    expect(rule(".block-card-time")).toMatch(/\bright: 0;/);
    expect(rule(".block-card-time")).not.toMatch(/(?:^|\s)left:/);
  });

  it("bands_a_diff_row_to_the_grids_edge_and_leaves_an_ordinary_rows_selection_alone", async () => {
    const { term } = terminal();
    const diff = ["@@ -1,2 +1,2 @@", " context", "+here", "done"];
    await write(
      term,
      `${PROMPT_START}$ ${PROMPT_END}git diff\r\n${OUTPUT_START}${diff.join("\r\n")}\r\n`,
    );
    openCard(term, "block-1", term.registerMarker(-(diff.length + 1))!, meta("git diff"));
    extendCard("block-1", diff.length + 1);
    closeCard("block-1", "succeeded", 20, null);
    await frames();

    const card = cardsOn(term).find((c) => c.blockId === "block-1")!;
    // The added row, and the row after it, which is outside the hunk.
    const added = card.tints[3]!;
    const plain = card.tints[4]!;
    expect(added.backgroundColor).not.toBe(plain.backgroundColor);
    // **The band is a second element beside the figure.** It carries the diff row's own
    // ground past the last glyph, which is what xterm's DOM renderer will not do: it stops
    // a row's cell colours at `getNoBgTrimmedLength()` and paints none of the columns after
    // it, where WebGL's `RectangleRenderer` paints them all.
    expect(band(added)?.dataset.ground).toBe(added.backgroundColor);
    expect(band(added)?.style.left).toMatch(/%$/);
    // And the row that is not a diff draws no band at all, because the cells there are
    // already the card's fill and an opaque band would cover the selection highlight under
    // it: a decoration's element is above xterm's selection layer, not below it.
    expect(band(plain)).toBeNull();
    term.dispose();
  });

  it("draws_no_band_on_the_row_the_cursor_is_still_filling", async () => {
    const { term } = terminal();
    await write(
      term,
      `${PROMPT_START}$ ${PROMPT_END}git diff\r\n${OUTPUT_START}@@ -1,2 +1,2 @@\r\n`,
    );
    openCard(term, "block-1", term.registerMarker(-2)!, meta("git diff"));
    await write(term, "+her");
    extendCard("block-1", 3);
    await frames();

    // The row the cursor is on is written a character at a time, so how wide its text is is
    // a frame out of date and a band placed from it would sit over the glyph the next frame
    // writes. The figure waits for the same reason: it is placed after the row's text, and
    // on this row nobody knows yet where that ends.
    const growing = cardsOn(term).find((c) => c.blockId === "block-1")!;
    expect(band(growing.tints[2]!)).toBeNull();
    expect(stamp(growing.tints[2]!)).toBeNull();

    await write(term, "e\r\ndone\r\n");
    extendCard("block-1", 4);
    closeCard("block-1", "succeeded", 20, null);
    await frames();

    const settled = cardsOn(term).find((c) => c.blockId === "block-1")!;
    expect(band(settled.tints[2]!)?.dataset.ground).toBe(settled.tints[2]!.backgroundColor);
    expect(stamp(settled.tints[2]!)?.textContent).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    term.dispose();
  });
});

describe("closing", () => {
  it("carries_the_status_the_shell_reported_onto_the_card", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}false\r\n`);
    openCard(term, "block-1", markHere(term), meta("false"));
    expect(cardsOn(term)[0]!.status).toBe("running");

    closeCard("block-1", "failed", 1_250, null, 130);
    const card = cardsOn(term)[0]!;
    expect(card.status).toBe("failed");
    expect(card.durationMs).toBe(1_250);
    expect(card.exitCode).toBe(130);
    term.dispose();
  });

  it("invents_no_exit_status_for_a_card_that_was_closed_without_one", async () => {
    const { term } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}sleep 9\r\n`);
    openCard(term, "block-1", markHere(term), meta("sleep 9"));
    expect(cardsOn(term)[0]!.exitCode).toBeNull();

    closeCard("block-1", "interrupted", 4_000, null);
    expect(cardsOn(term)[0]!.exitCode).toBeNull();
    term.dispose();
  });
});

describe("what the registry gives back to the terminal", () => {
  it("disposes_every_handle_a_card_holds_when_its_marker_goes_with_no_row_trimmed", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\nout\r\nout\r\n`);
    const marker = term.registerMarker(-3)!;
    openCard(term, "block-1", marker, meta("ls"));
    extendCard("block-1", 4);

    await frames();
    const drawn = elements(host).length;
    expect(drawn).toBeGreaterThan(4);

    // A marker dying is not on its own a trimmed row: this buffer holds three lines of a
    // thousand it may hold, so nothing has been trimmed out of it and nothing can be. The
    // card goes whole, which is what it did for every disposal before a Block longer than
    // the scrollback got one of its own. Everything it registered hangs off markers, so
    // nothing may survive it.
    marker.dispose();
    // On the frame rather than in the same turn, because the disposal is answered in a
    // `requestAnimationFrame`: one card is re-anchored at most once a frame however many
    // lines were trimmed in it, and the answer to "was this a trim" is taken there.
    await frames();

    expect(cardsOn(term)).toEqual([]);
    expect(elements(host)).toHaveLength(0);
    term.dispose();
  });

  it("lets_go_of_every_card_on_a_terminal_that_is_being_torn_down", async () => {
    const { term, host } = terminal();
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\n`);
    openCard(term, "block-1", markHere(term), meta("ls"));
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
      openCard(term, `block-${i}`, start, meta(`cmd ${i}`));
      extendCard(`block-${i}`, rows);
      // Closed, because a running card grows with the buffer on every frame and fifty-two
      // of them running at once is a shape no pane produces: a shell runs one command at
      // a time. What is under test is the ceiling, not that behaviour.
      closeCard(`block-${i}`, "succeeded", 1, null);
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
    // And the card that lost its fill says so, because a Block drawn with no body under a
    // header beside Blocks that have one is otherwise a difference with nothing behind it.
    expect(live[0]!.fillBounded).toBe(true);
    expect(live.at(-1)!.fillBounded).toBe(false);
    term.dispose();
  });

  it(
    "fills_a_card_that_asks_for_more_than_the_whole_budget_up_to_the_budget_and_no_further",
    async () => {
      // 2,500 rows written and 2,000 decorations registered, against a five-second default
      // that a loaded machine reaches on the existing bound case beside this one. Thirty
      // seconds is the bound the tripwire cases in `terminal-blockcards.dom.test.tsx` carry
      // for the same reason, and it is a ceiling on a healthy run rather than an estimate.
      const asked = MAX_ROW_TINTS + 500;
      const others = 3;
      const rows = 10;
      const { term } = terminal(24, asked + others * rows + 200);
      for (let i = 0; i < others; i++) {
        await write(term, `${PROMPT_START}$ ${PROMPT_END}cmd ${i}\r\n`);
        const start = term.registerMarker(0)!;
        await write(term, "out\r\n".repeat(rows - 1));
        openCard(term, `block-${i}`, start, meta(`cmd ${i}`));
        extendCard(`block-${i}`, rows);
        closeCard(`block-${i}`, "succeeded", 1, null);
      }

      // One Block longer than the whole ceiling, which `docs/PERFORMANCE.md`'s row 2 met at
      // 10,001 rows. The eviction used to walk from the oldest card to this one and drop
      // this one too, and the registry then held no row tints at all: every card on screen
      // lost its fill to serve a card that did not get one either.
      await write(term, `${PROMPT_START}$ ${PROMPT_END}seq ${asked}\r\n`);
      const start = term.registerMarker(0)!;
      await write(term, "out\r\n".repeat(asked - 1));
      openCard(term, "block-long", start, meta(`seq ${asked}`));
      extendCard("block-long", asked);
      closeCard("block-long", "succeeded", 1, null);

      const live = cardsOn(term);
      const held = live.reduce((sum, card) => sum + card.tints.length, 0);
      expect(held).toBeLessThanOrEqual(MAX_ROW_TINTS);

      // The card in front of the user is filled for as much of itself as the budget holds,
      // and it is filled from its own first row, so what the reader sees is a fill that
      // stops rather than a card drawn somewhere it is not.
      const long = live.find((card) => card.blockId === "block-long")!;
      expect(long.tints).toHaveLength(MAX_ROW_TINTS);
      expect(long.rows).toBe(asked);
      expect(long.fillBounded).toBe(true);
      // The whole budget is spent on it and none of it is wasted, which is the half of the
      // defect a ceiling check alone cannot see: `0` is also under the bound.
      expect(held).toBe(MAX_ROW_TINTS);
      for (const card of live) expect(card.header).not.toBeNull();
      term.dispose();
    },
    30_000,
  );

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
      openCard(term, `block-${i}`, marker, meta(`cmd ${i}`));
    }
    expect(cardsOn(term).length).toBeLessThanOrEqual(MAX_CARDS);
    // And it is the oldest that went, so the Blocks on screen are the ones still drawn.
    expect(cardsOn(term).at(-1)!.blockId).toBe(`block-${MAX_CARDS + 4}`);
    term.dispose();
  });

  it("says_nothing_about_the_scrollback_for_a_block_the_buffer_still_holds_whole", async () => {
    // The negative claim, and the one that keeps the sentence rare: an ordinary command in
    // an ordinary pane has every one of its rows in the buffer, and a card that said
    // anything about the scrollback there would be a note on every Block in the window.
    const { term } = terminal(24, 1_000);
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\nout\r\n`);
    openCard(term, "block-1", term.registerMarker(-2)!, meta("ls"));
    extendCard("block-1", 2);
    closeCard("block-1", "succeeded", 5, null);
    await frames();

    expect(cardsOn(term)[0]!.beganBeforeScrollback).toBe(false);
    expect(term.buffer.active.length).toBeLessThan(term.rows + 1_000);
    term.dispose();
  });

  it("keeps_two_terminals_cards_apart", async () => {
    const a = terminal();
    const b = terminal();
    await write(a.term, `${PROMPT_START}$ ${PROMPT_END}one\r\n`);
    await write(b.term, `${PROMPT_START}$ ${PROMPT_END}two\r\n`);
    openCard(a.term, "block-a", markHere(a.term), meta("one"));
    openCard(b.term, "block-b", markHere(b.term), meta("two"));

    expect(cardsOn(a.term).map((c) => c.blockId)).toEqual(["block-a"]);
    expect(cardsOn(b.term).map((c) => c.blockId)).toEqual(["block-b"]);
    a.term.dispose();
    b.term.dispose();
  });
});

describe("a Block longer than the pane's scrollback", () => {
  /**
   * A card whose Block has outgrown the buffer it is drawn in.
   *
   * Eight rows and two of scrollback, so ten lines is everything this terminal can hold
   * and the eleventh trims the first. The disposal is therefore xterm's own and by the
   * real mechanism: `Buffer.addMarker` decrements every marker on a trim and disposes the
   * ones that go below zero. A marker disposed by hand is a different event and is what
   * `disposes_every_handle_a_card_holds_when_its_marker_goes_with_no_row_trimmed` above
   * asks about.
   */
  async function blockPastTheBuffer(lines: number) {
    const { term, host } = terminal(8, 2);
    await write(term, `${PROMPT_START}$ ${PROMPT_END}pnpm build\r\n${OUTPUT_START}`);
    const start = term.registerMarker(-1)!;
    openCard(term, "block-1", start, meta("pnpm build"));
    await write(term, "out\r\n".repeat(lines));
    await frames();
    return { term, host, start };
  }

  /** This terminal's one card, or a failure naming what is missing. */
  function theCard(term: Terminal) {
    const card = cardsOn(term).find((c) => c.blockId === "block-1");
    expect(card, "the Block lost its card when its own first row left the buffer").toBeDefined();
    return card!;
  }

  it("keeps_a_card_anchored_to_the_buffers_first_row_when_the_blocks_own_row_is_trimmed", async () => {
    const { term, start } = await blockPastTheBuffer(40);
    // The row really went, and xterm is what took it.
    expect(start.isDisposed).toBe(true);

    const card = theCard(term);
    // Anchored to absolute line 0, which is the first of this Block's rows still in the
    // buffer: a trim takes rows off the front, and everything above the Block went first.
    expect(card.startLine).toBe(0);
    expect(card.beganBeforeScrollback).toBe(true);
    // The rows that are here, counted off the buffer. Nothing states the rows that went,
    // and nothing could: the marker that knew where they began reports no line once it is
    // disposed, and the payload carries bytes rather than rows.
    const buffer = term.buffer.active;
    expect(card.rows).toBe(buffer.baseY + buffer.cursorY + 1);
    expect(card.rows).toBeLessThanOrEqual(buffer.length);
    // And the card is drawn rather than merely recorded. The header is registered on the
    // very marker `startLine` is read from, so a header on any other row would be a
    // different start line; the accent bar and the tints hang off the same one.
    expect(card.header).not.toBeNull();
    expect(card.accent).not.toBeNull();
    expect(card.tints.length).toBeGreaterThan(0);

    // Drawn where a person can see it, too: the header's element is made by xterm's own
    // refresh and only for a row inside the viewport, so scrolling to the top is what asks
    // whether row zero is really where this card now is.
    term.scrollToTop();
    await frames();
    expect(theCard(term).element).not.toBeNull();
    term.dispose();
  });

  it("re_registers_the_header_once_a_frame_however_many_rows_leave_in_it", async () => {
    const { term } = await blockPastTheBuffer(40);
    expect(theCard(term).beganBeforeScrollback).toBe(true);

    // Counted off what the card asked xterm for rather than off what this module says it
    // asked for. The header is the only top-layer decoration an expanded card registers,
    // so the layer is what separates it from the accent bar and the row tints.
    const registered: IDecorationOptions[] = [];
    const real = term.registerDecoration.bind(term);
    vi.spyOn(term, "registerDecoration").mockImplementation((options) => {
      registered.push(options);
      return real(options);
    });

    // Twenty more lines in one write, each of them trimming the row the card was just
    // re-anchored to. A header re-created per trimmed line is twenty React portals for one
    // frame of output, and at ten thousand lines a second it is ten thousand.
    await write(term, "more\r\n".repeat(20));
    await frames();

    expect(registered.filter((options) => options.layer === "top")).toHaveLength(1);
    const card = theCard(term);
    expect(card.startLine).toBe(0);
    expect(card.beganBeforeScrollback).toBe(true);
    term.dispose();
  });

  it("still_carries_the_status_the_shell_reported_and_goes_on_chasing_after_it", async () => {
    const { term } = await blockPastTheBuffer(40);
    const buffer = term.buffer.active;
    const rowsAtTheEnd = buffer.baseY + buffer.cursorY + 1;
    // The marker the shell's own `133;D` would have left, on the row the Block ended on.
    // `closeCard` takes the end from a mark in the byte stream now rather than a row count
    // computed at the event, so a test that wants a Block's own last row states it as one.
    closeCard("block-1", "failed", 9_000, term.registerMarker(0)!);
    await frames();

    const finished = theCard(term);
    expect(finished.status).toBe("failed");
    expect(finished.durationMs).toBe(9_000);
    expect(finished.rows).toBe(rowsAtTheEnd);
    expect(finished.beganBeforeScrollback).toBe(true);

    // Five more rows leave, and the card follows them down: a finished Block whose rows
    // keep going is the same claim as a running one's, so the count it states is the count
    // that is still here rather than the one it ended with.
    await write(term, "after\r\n".repeat(5));
    await frames();
    const later = theCard(term);
    expect(later.startLine).toBe(0);
    expect(later.rows).toBe(rowsAtTheEnd - 5);
    expect(later.status).toBe("failed");

    // And when the last of its rows goes, so does the card. A card over rows that are not
    // the Block's would be the wrong answer to the same question.
    await write(term, "later\r\n".repeat(20));
    await frames();
    expect(cardsOn(term).find((c) => c.blockId === "block-1")).toBeUndefined();
    term.dispose();
  });

  it("stops_at_the_blocks_own_last_row_when_it_ends_before_the_re_anchor_frame_runs", async () => {
    // No frame between the trim and the close, which is the window a `block://finished`
    // arrives in: the start marker has been disposed and the re-anchor is still queued.
    const { term } = terminal(8, 2);
    await write(term, `${PROMPT_START}$ ${PROMPT_END}pnpm build\r\n${OUTPUT_START}`);
    const start = term.registerMarker(-1)!;
    openCard(term, "block-1", start, meta("pnpm build"));
    await write(term, "out\r\n".repeat(40));
    expect(start.isDisposed).toBe(true);

    // A marker of this test's own on the row the Block really ended on. It follows the
    // trims exactly as the card's does, so what it reads at the end is the answer the card
    // has to match, and it is registered before the close so it cannot be the card's.
    const lastRow = term.registerMarker(0)!;
    closeCard("block-1", "succeeded", 20, term.registerMarker(0)!);

    // The next prompt and three rows of the next command, each of them trimming one more
    // row off the front. This is what a card that took the cursor at re-anchor time would
    // measure to instead.
    await write(term, `${PROMPT_START}$ ${PROMPT_END}ls\r\n${OUTPUT_START}`);
    await write(term, "next\r\n".repeat(3));
    await frames();

    const card = theCard(term);
    expect(card.startLine).toBe(0);
    expect(card.beganBeforeScrollback).toBe(true);
    // The accent bar covers the Block's own rows and stops: row zero through its last one.
    expect(card.rows).toBe(lastRow.line + 1);
    const buffer = term.buffer.active;
    expect(card.rows).toBeLessThan(buffer.baseY + buffer.cursorY + 1);
    term.dispose();
  });

  it("draws_no_time_on_a_row_it_had_to_rebuild_under_a_re_anchored_card", async () => {
    // The second of R6's two honesty conditions, taken at the one place in this module
    // that can reach it. A re-anchor rebuilds the card on rows the buffer handed it rather
    // than on rows it watched arrive, and after a supervisor replays a session those rows
    // were received by a process that is gone. `refreshTints` is passed no moment there,
    // so the rebuilt rows carry none — while the ones that survived the trim keep theirs,
    // because `pruneTints` keeps the tint rather than making a new one.
    const { term } = await blockPastTheBuffer(40);
    const card = theCard(term);
    expect(card.beganBeforeScrollback).toBe(true);

    const rebuilt = card.times.filter((at) => at === null);
    expect(
      rebuilt.length,
      "every row of a re-anchored card claimed a moment this window never observed",
    ).toBeGreaterThan(0);
    // And no figure is drawn for them: a plausible number on a row nobody timed is the one
    // outcome the overturn ruled out by name.
    //
    // No element at all now that the figure has no ground to carry: what must be absent
    // is the claim, which is the text and the sentence that names it.
    card.times.forEach((at, row) => {
      if (at !== null) return;
      const drawn = card.tints[row]!.element?.querySelector<HTMLElement>(".block-card-time");
      expect(drawn?.textContent ?? "").toBe("");
      expect(drawn?.getAttribute("title") ?? null).toBeNull();
    });
    term.dispose();
  });
});
