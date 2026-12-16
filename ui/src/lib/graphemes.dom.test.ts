/**
 * @vitest-environment jsdom
 *
 * Grapheme clustering (#338), on a real xterm buffer: with the switch on, a flag, a ZWJ family,
 * a skin-toned hand and a VS16 emoji each take two cells, so the cursor lands where the shell
 * expects and a selection over the first three cells copies the flag whole.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { setGraphemes } from "./graphemes";

const LINE = "🇿🇦|👩‍👩‍👧|👍🏽|❤️|";

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = () => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  }
});

/** A terminal set up as the pane sets one up, with `LINE` written to it. */
async function written(graphemes: boolean): Promise<Terminal> {
  const term = new Terminal({ cols: 40, rows: 4, allowProposedApi: true });
  term.open(document.createElement("div"));
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  setGraphemes(term, graphemes);
  await new Promise<void>((done) => term.write(LINE, done));
  return term;
}

/** The columns the `|` separators landed in. */
function bars(term: Terminal): number[] {
  const row = term.buffer.active.getLine(0)!;
  const at: number[] = [];
  for (let x = 0; x < term.cols; x++) if (row.getCell(x)?.getChars() === "|") at.push(x);
  return at;
}

describe("setGraphemes", () => {
  it("measures_each_emoji_as_one_two_cell_character_so_cursor_and_selection_line_up", async () => {
    const term = await written(true);

    expect(bars(term)).toEqual([2, 5, 8, 11]);
    expect(term.buffer.active.cursorX).toBe(12);
    term.select(0, 0, 3);
    expect(term.getSelection()).toBe("🇿🇦|");
    term.select(3, 0, 3);
    expect(term.getSelection()).toBe("👩‍👩‍👧|");
    expect(term.buffer.active.getLine(0)!.translateToString(true)).toBe(LINE);
  });

  it("goes_back_to_unicode_11_widths_when_turned_off", async () => {
    const term = await written(false);

    // The drift the switch exists for: the family alone is wider than two cells here.
    expect(bars(term)).not.toEqual([2, 5, 8, 11]);
    setGraphemes(term, true);
    setGraphemes(term, false);
    expect(term.unicode.activeVersion).toBe("11");
  });
});
