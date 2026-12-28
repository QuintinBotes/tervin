/**
 * @vitest-environment jsdom
 *
 * Cyan paths, against a real terminal and the product's own matcher.
 *
 * The claims are the four things a `foregroundColor` decoration has to get right for this
 * to be worth drawing at all: it covers the path's cells and no others, it is the same
 * matcher the link provider and the context menu already answer with, it lets go of a row
 * that has scrolled away, and it refuses the cases where a string offset is not a cell
 * offset instead of colouring the wrong columns.
 *
 * `findLinks` is not stubbed. What is asserted is the span it reports, on real line text
 * written through a real parser, so a change to the matcher shows up here as a changed
 * span rather than as a green test over a decoration nobody would see.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { installMeasuredCell } from "../app.harness";
import { findLinks } from "../lib/links";
import {
  MAX_PATH_SPANS,
  disposeAllPaths,
  disposePathsOn,
  pathSpansOn,
  refreshPaths,
} from "./pathdecorations";

function terminal(rows = 10, cols = 80): { term: Terminal; host: HTMLElement } {
  const term = new Terminal({ allowProposedApi: true, cols, rows, scrollback: 1_000 });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  return { term, host };
}

function write(term: Terminal, text: string): Promise<void> {
  return new Promise((resolve) => term.write(text, () => resolve()));
}

beforeAll(() => {
  installMeasuredCell();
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
  // jsdom loads no stylesheet, so `--path` is written inline at the value `design/theme.css`
  // gives it; the module reads an inline value before the computed one.
  document.documentElement.style.setProperty("--path", "#22d3ee");
});

afterEach(() => {
  disposeAllPaths();
  document.body.innerHTML = "";
});

describe("colouring a path in the well", () => {
  it("covers_exactly_the_cells_the_link_matcher_claimed_and_no_others", async () => {
    const { term } = terminal();
    const line = "  error in src/lib/store.ts:12 while building";
    await write(term, `${line}\r\n`);
    refreshPaths(term);

    // The matcher's own answer, taken from the same function the context menu calls, so
    // this asserts the decoration agrees with the product rather than with a number
    // somebody typed here.
    const expected = findLinks(line).filter((m) => m.kind === "file" || m.kind === "stack-frame");
    expect(expected.length, "the matcher finds no path in this line at all").toBe(1);

    const spans = pathSpansOn(term);
    expect(spans).toHaveLength(1);
    expect(spans[0]!.x).toBe(expected[0]!.start);
    expect(spans[0]!.width).toBe(expected[0]!.end - expected[0]!.start);
    expect(spans[0]!.line).toBe(0);
    // Under the selection, so selecting a path draws it in the selection's colours.
    expect(spans[0]!.layer).toBe("bottom");
    // `#RRGGBB`, because that is the only form `IDecorationOptions.foregroundColor` takes.
    expect(spans[0]!.foregroundColor).toBe(
      document.documentElement.style.getPropertyValue("--path").trim(),
    );
    term.dispose();
  });

  it("takes_the_colour_of_the_pane_it_is_in_where_a_palette_brought_a_background", async () => {
    const { term, host } = terminal();
    host.className = "terminal-surface";
    host.style.setProperty("--path", "#004050");
    await write(term, "./README.md\r\n");
    refreshPaths(term);
    expect(pathSpansOn(term)[0]!.foregroundColor).toBe("#004050");
    term.dispose();
  });

  it("colours_a_path_and_leaves_a_url_and_a_port_to_the_link_provider", async () => {
    const { term } = terminal();
    await write(term, "see https://example.com and :3000 and ./README.md\r\n");
    refreshPaths(term);

    // One span, and it is the path. The other two are links and are not paths: the
    // exception the design grants is cyan on *file paths*, and widening it to everything
    // the matcher recognises would repaint a program's own colours on every URL it prints.
    expect(pathSpansOn(term).map((s) => s.text)).toEqual(["./README.md"]);
    term.dispose();
  });

  it("lets_go_of_a_row_that_has_scrolled_out_of_the_viewport", async () => {
    const { term } = terminal(4);
    await write(term, "./src/a.ts\r\n");
    refreshPaths(term);
    expect(pathSpansOn(term)).toHaveLength(1);

    // Enough blank rows to push the path above the viewport. The row is still in the
    // buffer, and its span is not held: only what is on screen costs a decoration.
    await write(term, "\r\n\r\n\r\n\r\n\r\n\r\n");
    refreshPaths(term);
    expect(pathSpansOn(term)).toEqual([]);

    // And it comes back when the row does.
    term.scrollToTop();
    refreshPaths(term);
    expect(pathSpansOn(term).map((s) => s.text)).toEqual(["./src/a.ts"]);
    term.dispose();
  });

  it("drops_every_span_on_a_resize_rather_than_leaving_one_over_the_wrong_cells", async () => {
    const { term } = terminal(6, 80);
    await write(term, "look at ./src/lib/store.ts now\r\n");
    refreshPaths(term);
    expect(pathSpansOn(term)).toHaveLength(1);

    // A reflow moves text between rows and `x` and `width` are cell counts that are not
    // re-derived, so the honest answer is to forget them. The caller is what re-runs the
    // refresh; this asserts the forgetting.
    disposePathsOn(term);
    term.resize(20, 6);
    expect(pathSpansOn(term)).toEqual([]);

    refreshPaths(term);
    // The path wrapped onto a second row at twenty columns, so the span is re-derived from
    // whatever the new first row holds rather than kept from the old one.
    for (const span of pathSpansOn(term)) {
      const row = term.buffer.active.getLine(span.line)!.translateToString(false);
      expect(row.slice(span.x, span.x + span.width)).toBe(span.text);
    }
    term.dispose();
  });

  it("leaves_a_line_with_a_double_width_character_uncoloured_rather_than_misaligned", async () => {
    const { term } = terminal();
    // Two cells, one code point. Every string offset after it is one less than the cell
    // offset, so a span taken from the string would be drawn a column to the left and
    // would get shorter than the path it is under.
    await write(term, "\u4f60 ./src/lib/store.ts\r\n");
    refreshPaths(term);
    expect(
      pathSpansOn(term),
      "a path on a line with a wide character was coloured, which means it was coloured " +
        "at the wrong columns: the decoration takes cells and the matcher answers in " +
        "string offsets, and the two stop agreeing at the first double-width cell.",
    ).toEqual([]);
    term.dispose();
  });

  it("colours_nothing_when_no_theme_has_written_a_path_colour", async () => {
    document.documentElement.style.removeProperty("--path");
    const { term } = terminal();
    await write(term, "./src/lib/store.ts\r\n");
    refreshPaths(term);
    expect(pathSpansOn(term)).toEqual([]);
    term.dispose();
  });

  it("holds_no_more_spans_than_the_bound_the_module_names", async () => {
    // Sixty rows with ten paths each is six hundred matches on screen at once, which is
    // past the ceiling. What the ceiling buys is that the count is a property of the
    // module rather than of the output somebody ran.
    const { term } = terminal(60, 200);
    const line = Array.from({ length: 10 }, (_, i) => `./src/f${i}.ts`).join(" ");
    await write(term, `${line}\r\n`.repeat(60));
    refreshPaths(term);
    expect(pathSpansOn(term).length).toBeLessThanOrEqual(MAX_PATH_SPANS);
    expect(pathSpansOn(term).length).toBeGreaterThan(0);
    term.dispose();
  });

  it("keeps_two_terminals_spans_apart", async () => {
    const a = terminal();
    const b = terminal();
    await write(a.term, "./src/a.ts\r\n");
    await write(b.term, "./src/b.ts\r\n");
    refreshPaths(a.term);
    refreshPaths(b.term);

    expect(pathSpansOn(a.term).map((s) => s.text)).toEqual(["./src/a.ts"]);
    expect(pathSpansOn(b.term).map((s) => s.text)).toEqual(["./src/b.ts"]);

    disposePathsOn(a.term);
    expect(pathSpansOn(a.term)).toEqual([]);
    expect(pathSpansOn(b.term)).toHaveLength(1);
    a.term.dispose();
    b.term.dispose();
  });
});
