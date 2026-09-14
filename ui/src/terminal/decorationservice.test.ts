/**
 * @vitest-environment jsdom
 *
 * What xterm.js does with a decoration after it has been disposed, read off a real one.
 *
 * Form A draws a Block out of decorations, and `docs/PERFORMANCE.md`'s row 2 prices the
 * walk `BufferDecorationRenderer._doRefreshDecorations` makes over `DecorationService`'s
 * own list on every rendered viewport change. That row's population was published as a
 * count of `.xterm-decoration` elements until 2026-09-13, when the elements on a measured
 * pane were attributed one by one: 977 of the 1,977 belonged to decorations the registry
 * had already disposed, and the list the walk iterates held 68,466 entries of which 1,000
 * were live. This file is the mechanism behind those numbers, taken against real xterm
 * rather than argued from its source.
 *
 * **The claim is about `@xterm/xterm@6.0.0` and not about Tervin**, which is why it is in
 * a file of its own. `DecorationService` keeps its decorations in a `SortedList` keyed on
 * `marker.line`, and `SortedList.delete` finds a value by binary search on that key.
 * `Marker.dispose()` sets `line` to `-1` before it fires `onDispose`, and the decoration's
 * removal runs from that handler, so the search looks for a key the list was never ordered
 * by. A miss returns false, `onDecorationRemoved` never fires, and the decoration stays in
 * the list for the life of the terminal. A stranded `-1` in the middle of the list then
 * breaks the search for the keys around it, which is how the misses spread.
 *
 * Two things follow and both are asserted below: the walk visits decorations nothing owns,
 * and a stuck decoration whose marker is still alive is handed a **fresh element** the next
 * time its row is inside the viewport. That element carries no class, because the class
 * every card's own element wears is added by an `onRender` listener and the emitter went
 * with the disposal, and nothing will ever remove it.
 *
 * It fails when xterm changes rather than when Tervin does, which is precisely the event
 * that would put the document's paragraph back in question. That is the same shape as
 * `a_suspended_boundary_hides_its_siblings_and_keeps_their_effects` in
 * `app.codesplit.dom.test.tsx`, and it is here for the same reason.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import type { IDecoration, IMarker } from "@xterm/xterm";
import { installMeasuredCell } from "../app.harness";

/**
 * The service the walk iterates, which xterm reports through no public surface.
 *
 * `IDecoration` carries `marker`, `onRender`, `element` and an `options` that is only the
 * overview ruler's, so there is no way to ask the terminal what it is still holding. The
 * two fields read here are the ones the claim is about: `isDisposed`, which `Decoration`
 * has because it extends `DisposableStore`, and the element it is holding.
 */
interface DecorationServiceView {
  _core: {
    _decorationService: {
      decorations: IterableIterator<{
        marker: { line: number; isDisposed: boolean };
        element?: HTMLElement;
        isDisposed: boolean;
      }>;
    };
  };
}

function held(term: Terminal): {
  marker: { line: number; isDisposed: boolean };
  element?: HTMLElement;
  isDisposed: boolean;
}[] {
  return [...(term as unknown as DecorationServiceView)._core._decorationService.decorations];
}

function terminal(): { term: Terminal; host: HTMLElement } {
  // `allowProposedApi` because `registerDecoration` is proposed API, and the same
  // scrollback a pane opens with, so the trimming this file provokes is the product's.
  const term = new Terminal({ allowProposedApi: true, cols: 72, rows: 16, scrollback: 1_000 });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  return { term, host };
}

function write(term: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => term.write(text, () => resolve()));
}

/**
 * Let xterm's own refresh run.
 *
 * A decoration's element is created inside a refresh and only for a row that is in the
 * viewport, so every claim about elements here is made after one.
 */
async function frames(count = 3): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

/** One full-width row decoration per other line of the buffer, the shape a card's fill has. */
function tintEveryOtherLine(term: Terminal): { marker: IMarker; decoration: IDecoration }[] {
  const buffer = term.buffer.active;
  const out: { marker: IMarker; decoration: IDecoration }[] = [];
  for (let line = 0; line < buffer.length; line += 2) {
    const marker = term.registerMarker(line - (buffer.baseY + buffer.cursorY));
    if (!marker) continue;
    const decoration = term.registerDecoration({
      marker,
      x: 0,
      width: term.cols,
      height: 1,
      layer: "bottom",
      backgroundColor: "#12131A",
    });
    if (decoration) out.push({ marker, decoration });
    else marker.dispose();
  }
  return out;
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

describe("a decoration xterm has disposed", () => {
  it("stays_in_the_list_the_refresh_walk_iterates_when_an_erase_takes_its_marker", async () => {
    const { term } = terminal();
    await write(term, "x\r\n".repeat(200));
    const registered = tintEveryOtherLine(term);
    expect(registered.length).toBeGreaterThan(50);
    await frames();
    expect(held(term).filter((one) => one.isDisposed)).toHaveLength(0);

    // `\x1b[2J` is what `clear` writes and what a full-screen program writes as it starts.
    // xterm blanks each row through `_resetBufferLine`, which calls `Buffer.clearMarkers`
    // on the row it blanks, so the markers under the grid die where they are rather than
    // at the front of the buffer the way a scrollback trim kills them.
    await write(term, "\x1b[2J");
    await frames();

    const stuck = held(term).filter((one) => one.isDisposed);
    expect(
      stuck.length,
      "xterm removed every decoration it disposed, so the document's paragraph about the " +
        "walk visiting decorations nothing owns no longer describes this version",
    ).toBeGreaterThan(0);
    // Disposed and still walked: `_doRefreshDecorations` iterates this list whole, so each
    // of these is work on every rendered viewport change for the life of the terminal.
    for (const one of stuck) expect(one.marker.isDisposed).toBe(true);
    term.dispose();
  });

  it("draws_a_second_element_with_no_class_when_its_row_comes_back_into_view", async () => {
    const { term, host } = terminal();
    await write(term, "x\r\n".repeat(200));
    const registered = tintEveryOtherLine(term);
    await frames();

    // The erase strands the markers under the grid, which are the highest lines in the
    // list, and a stranded key breaks the binary search for the keys beside it. So the
    // disposals that miss are the ones nearest the damage, which is why this disposes from
    // the bottom of the buffer upwards rather than from the top.
    await write(term, "\x1b[2J");
    await frames();
    let asked = 0;
    for (const one of [...registered].reverse()) {
      if (one.marker.isDisposed) continue;
      one.decoration.dispose();
      asked += 1;
      if (asked >= 20) break;
    }
    await frames();

    const stuck = held(term).filter((one) => one.isDisposed && !one.marker.isDisposed);
    expect(
      stuck.length,
      "every decoration disposed by hand was removed, so the elements row 2 attributed to " +
        "disposed decorations cannot be made this way on this version of xterm",
    ).toBeGreaterThan(0);
    // Nothing is holding an element yet: the disposal took the one it had.
    for (const one of stuck) expect(one.element?.isConnected ?? false).toBe(false);

    // The pass over the buffer `well.e2e.ts` makes before it measures, which is also what
    // a person scrolling through their scrollback does.
    term.scrollToTop();
    await frames(2);
    for (let top = 0; top < term.buffer.active.length; top += term.rows) {
      term.scrollToLine(top);
      await frames(1);
    }
    term.scrollToBottom();
    await frames(2);

    const drawn = stuck.filter((one) => one.element?.isConnected === true);
    expect(
      drawn.length,
      "no disposed decoration was handed an element, which is the half of the finding that " +
        "explains the elements on a measured pane rather than the walk's own length",
    ).toBeGreaterThan(0);
    for (const one of drawn) {
      // `_createElement` writes `xterm-decoration` and, for a top-layer decoration, the
      // class that raises it. Nothing else: the class a card's own element wears is added
      // by an `onRender` listener, and the emitter was disposed with the decoration, so an
      // element made after that carries no owner's mark at all.
      expect([...one.element!.classList].filter((name) => name !== "xterm-decoration")).toEqual(
        [],
      );
      expect(host.contains(one.element!)).toBe(true);
    }
    term.dispose();
  });
});
