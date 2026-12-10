/**
 * Whether the state pill fits inside a terminal row, at the font sizes R4 asks about.
 *
 * R4 decided the pill takes the row's height rather than the design's 20px, because a
 * terminal row here is 18.2px and the design's figure cannot be met inside the grid. It
 * also set the condition: *measure it at 12px, 14px and 16px terminal font before calling
 * it done; if it clips at any of them, keep today's dot and word.*
 *
 * **This is a derivation from the declarations rather than a rendered measurement, and
 * that difference is stated rather than glossed.** Nothing in this checkout lays anything
 * out: `vitest.config.ts` leaves `css` off, so jsdom applies no stylesheet and reports
 * zero for every box; the only browser on the machine is Safari and the only harness that
 * drives a real window is the e2e suite, which needs the app built. So the arithmetic is
 * done here over the values the two sheets that draw the card declare (`design/tervin/app.css`
 * for the box, `design/tervin/cards.css` for the redesign's restyle, which wins) and the row
 * height the appearance default actually produces, and `task-t2-report.md` says plainly that
 * no pixel was photographed.
 *
 * Since spec 048 the state is a glyph and a word with no box of its own (`cards.css` zeroes
 * the pill's margin and border), so the word's room is the row less the header's two
 * borders. The arithmetic still reads the margin and the border, so a box coming back is a
 * floor moving here.
 *
 * What makes the derivation sound rather than a guess is `line-height: 1` on the pill.
 * With it the word's line box is exactly its font size whatever the user's mono face is,
 * so the pill's fit stops being a property of the font's ascent and descent and becomes
 * six numbers this file can read. Without it there would be nothing here worth asserting,
 * which is why its absence fails first.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_APPEARANCE } from "../lib/store";

const DESIGN = join(dirname(fileURLToPath(import.meta.url)), "..", "design", "tervin");

/** The box first and the restyle second, which is the order the cascade layers them in. */
const CSS = ["app.css", "cards.css"]
  .map((name) => readFileSync(join(DESIGN, name), "utf8"))
  .join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** One selector's declarations, every rule that carries it exactly, the later winning. */
function rule(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.[\]"^$*+?()|{}\\]/g, "\\$&");
  const found = [...CSS.matchAll(new RegExp(`(^|[,{}])\\s*${escaped}\\s*\\{([^}]*)\\}`, "gm"))];
  if (found.length === 0) throw new Error(`no rule for ${selector} in tervin/app.css or cards.css`);
  const out = new Map<string, string>();
  for (const match of found) {
    for (const line of match[2]!.split(";")) {
      const at = line.indexOf(":");
      if (at === -1) continue;
      out.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
  }
  return out;
}

/**
 * The leading length of a declaration, in pixels.
 *
 * A bare `0` is zero and a `Npx` is N. Anything else throws rather than defaulting,
 * because a value this file cannot read is a value the arithmetic below would be silently
 * wrong about — a `padding: 0.4em` would report as a zero and the clearance would be a
 * number for a box that is not there.
 */
function px(declaration: string | undefined, what: string): number {
  if (declaration === undefined) return 0;
  const first = declaration.trim().split(/\s+/)[0]!;
  if (first === "0") return 0;
  const measure = /^(-?[\d.]+)px$/.exec(first);
  if (!measure) throw new Error(`${what} is "${declaration}", which this file cannot measure`);
  return Number.parseFloat(measure[1]!);
}

const HEADER = rule(".block-card-header");
const PILL = rule(".block-card-state");
/** The word's own line box, which `line-height: 1` makes exactly its font size. */
const WORD = px(PILL.get("font-size"), "the state word's font size");

/**
 * What the pill's word has to fit inside, at one terminal font size.
 *
 * Six numbers between the row and the word: the header's own two borders, the header's
 * vertical padding twice, the pill's two margins and the pill's two borders. The header's
 * padding is in there because the design's 8px is what the row cannot afford and a later
 * change that put it back would show up here rather than on somebody's screen.
 */
function clearance(fontSize: number): number {
  const row = fontSize * DEFAULT_APPEARANCE.lineHeight;
  const headerEdges =
    px(HEADER.get("border"), "the header's border") * 2 +
    px(HEADER.get("padding"), "the header's vertical padding") * 2;
  const pillEdges =
    px(PILL.get("margin"), "the pill's vertical margin") * 2 +
    px(PILL.get("border"), "the pill's border") * 2;
  return row - headerEdges - pillEdges - WORD;
}

describe("the state pill inside a terminal row", () => {
  it("pins_the_words_line_box_to_the_type_rung_so_the_fit_is_not_the_users_fonts", () => {
    // Everything below rests on this one declaration. A mono face with a tall ascent
    // would otherwise decide whether the pill fits, and no test could say which.
    expect(PILL.get("line-height"), "the pill's fit became a property of the user's font").toBe(
      "1",
    );
    expect(WORD).toBeGreaterThan(0);
    // The pill is sized to the row rather than to the design's 20px, which is R4's whole
    // decision: `--h-20` does not exist inside an 18.2px row.
    expect(PILL.get("align-self")).toBe("stretch");
    expect(PILL.get("height"), "a fixed height would be the figure R4 refused").toBeUndefined();
  });

  it("leaves_the_word_room_at_twelve_fourteen_and_sixteen_pixel_terminal_font", () => {
    // R4's three sizes. The row is the font times the line height the appearance default
    // ships, which is where 18.2px comes from at the default 13.
    for (const fontSize of [12, 14, 16]) {
      expect(
        clearance(fontSize),
        `at a ${fontSize}px terminal font the pill's word has ${clearance(fontSize).toFixed(1)}px ` +
          `of room, so it meets its own border. R4's answer for that is the dot and the ` +
          `word without the box.`,
      ).toBeGreaterThanOrEqual(0);
    }
  });

  it("says_where_the_pill_stops_fitting_rather_than_leaving_it_to_be_discovered", () => {
    // The floor, recorded as a number rather than as a reassurance. Below this the word
    // meets the pill's border, and the honest drawing there is the dot and the word alone.
    // It is asserted so that a change which moves the floor up has to move this line too.
    // 12 while the pill had a margin and a border; 10 since spec 048 took the box away.
    const floors = [8, 9, 10, 11, 12].filter((size) => clearance(size) >= 0);
    expect(
      floors,
      "the terminal font size at which the pill starts fitting has moved; say so in the sheet",
    ).toEqual([10, 11, 12]);
  });
});
