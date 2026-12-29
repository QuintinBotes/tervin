/** The limit a picture behind the terminal is held to (#995), over the shipped themes and palettes. */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../design/contrast";
import { PALETTES } from "../design/themes";
import { extremesOf, strongestPicture, type Extremes } from "./terminalimage";
import { LOOK_BOUNDS } from "./terminallook";

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../design/theme.css"), "utf8");

/** What `toXtermTheme` gives xterm, from `theme.css` as it is written. */
function themeOf(selector: ":root" | ".dark", ansi: Record<string, string>): Record<string, string> {
  const block = css.slice(css.indexOf(`\n${selector} {`));
  const token = (name: string) => block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))![1]!;
  return {
    background: token("--terminal"),
    foreground: token("--terminal-foreground"),
    cursor: token("--terminal-foreground"),
    cursorAccent: token("--terminal"),
    selectionBackground: token("--terminal-muted"),
    ...ansi,
  };
}

const flat = (...levels: number[]): Extremes =>
  extremesOf(levels.flatMap((level) => [level, level, level, 255]));

/** What a screen shows of one grey of the picture at `percent`. */
function shown(ground: string, level: number, percent: number): string {
  const share = percent / 100;
  const channel = (i: number) =>
    Math.round(share * level + (1 - share) * parseInt(ground.slice(1 + 2 * i, 3 + 2 * i), 16));
  return `#${[0, 1, 2].map((i) => channel(i).toString(16).padStart(2, "0")).join("")}`;
}

const palette = (id: string) => PALETTES.find((p) => p.id === id)!.ansi as unknown as Record<string, string>;

describe("how strong a picture behind the terminal may be", () => {
  it("text_keeps_its_contrast_over_every_part_of_the_picture_at_the_limit", () => {
    for (const selector of [":root", ".dark"] as const) {
      for (const { id } of PALETTES) {
        const theme = themeOf(selector, palette(id));
        const { background: ground, foreground, selectionBackground: muted } = theme;
        for (const picture of [[0, 255], [255], [0], [128], [40, 200]]) {
          const limit = strongestPicture(theme, flat(...picture));
          for (const level of picture) {
            const under = shown(ground!, level, limit);
            const where = `${selector} ${id} over ${level} at ${limit}%`;
            expect(contrastRatio(foreground!, under), where).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(muted!, under), where).toBeGreaterThanOrEqual(4.5);
            for (const [slot, colour] of Object.entries(palette(id))) {
              if (contrastRatio(colour, ground!) < 3) continue;
              expect(contrastRatio(colour, under), `${where}, ${slot}`).toBeGreaterThanOrEqual(3);
            }
          }
        }
      }
    }
  });

  it("the_limit_is_the_last_step_that_holds_and_leaves_the_first_palette_room", () => {
    const dark = themeOf(".dark", palette("tervin-dark"));
    const light = themeOf(":root", palette("tervin-dark"));
    // The numbers `docs/DESIGN.md` gives, on the hardest picture for each theme.
    expect(strongestPicture(dark, flat(0, 255))).toBe(14);
    expect(strongestPicture(light, flat(0, 255))).toBe(11);
    // The brightest part decides on the dark terminal and the darkest on the light one.
    expect(strongestPicture(dark, flat(0))).toBe(LOOK_BOUNDS.terminalImageStrength[1]);
    expect(strongestPicture(light, flat(255))).toBe(LOOK_BOUNDS.terminalImageStrength[1]);
    // A palette with a colour already at the edge has none, and none is an answer.
    expect(strongestPicture(themeOf(":root", palette("tervin-light")), flat(0))).toBe(0);
  });

  it("a_pixel_that_does_not_show_is_not_measured_and_no_theme_is_no_picture", () => {
    expect(extremesOf([0, 0, 0, 0, 90, 100, 110, 255, 80, 120, 100, 1])).toEqual({
      low: [80, 100, 100],
      high: [90, 120, 110],
    });
    expect(strongestPicture({}, flat(0, 255))).toBe(0);
    expect(strongestPicture(themeOf(".dark", palette("tervin-dark")), extremesOf([9, 9, 9, 0]))).toBe(0);
  });
});
