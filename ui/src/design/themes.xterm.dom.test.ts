/**
 * @vitest-environment jsdom
 *
 * The colours xterm.js is handed, read from the theme the redrawn interface is drawn in.
 *
 * `theme.css` is put into the document as it ships, so the values come through the same
 * computed style the WebView answers from. What jsdom does not do is paint, so whether the
 * well looks right is a claim for the window. The alternate screen takes the same theme,
 * because `toXtermTheme` is handed the palette and nothing about the buffer;
 * `terminal-altscreen.dom.test.tsx` holds the grid on the terminal surface across a switch.
 */

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { PALETTES, toXtermTheme } from "./themes";
import { relativeLuminance } from "./contrast";
import { THEME_CSS, installThemeSheet } from "./themesheet.testkit";

/** One token as the theme writes it under `selector`. */
function written(selector: ":root" | ".dark", name: string): string {
  const css = THEME_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = new RegExp(`(?:^|\\n)${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(css);
  if (!found) throw new Error(`theme.css has no ${selector} block`);
  const body = found[1]!;
  return new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)![1]!.trim();
}

const PALETTE = PALETTES.find((p) => p.id !== PALETTES[0]!.id) ?? PALETTES[0]!;

beforeAll(installThemeSheet);

afterEach(() => document.documentElement.classList.remove("dark", "terminal-dark"));

describe("toXtermTheme", () => {
  it("the_terminal_background_and_selection_come_from_the_terminal_tokens", () => {
    for (const [dark, selector] of [[false, ":root"], [true, ".dark"]] as const) {
      document.documentElement.classList.toggle("dark", dark);
      const theme = toXtermTheme(PALETTE);
      expect(theme.background, selector).toBe(written(selector, "--terminal"));
      expect(theme.cursorAccent, selector).toBe(written(selector, "--terminal"));
      expect(theme.foreground, selector).toBe(written(selector, "--terminal-foreground"));
      expect(theme.cursor, selector).toBe(written(selector, "--terminal-foreground"));
      expect(theme.selectionBackground, selector).toBe(written(selector, "--terminal-muted"));
    }
  });

  it("the_terminal_is_light_under_the_light_theme_and_the_darkest_surface_under_the_dark", () => {
    expect(relativeLuminance(toXtermTheme(PALETTE).background!)).toBeGreaterThan(0.5);
    document.documentElement.classList.add("dark");
    // The darkest is `theme.test.ts`'s claim about the token; this is that xterm gets it.
    expect(toXtermTheme(PALETTE).background).toBe("#05070c");
  });

  it("always_dark_uses_the_dark_terminal_tokens_under_the_light_theme", () => {
    document.documentElement.classList.add("terminal-dark");
    const theme = toXtermTheme(PALETTE);
    expect(theme.background).toBe(written(".dark", "--terminal"));
    expect(theme.foreground).toBe(written(".dark", "--terminal-foreground"));
    expect(relativeLuminance(theme.background!)).toBeLessThan(0.5);
  });

  it("a_stored_palette_still_supplies_the_sixteen_colours", () => {
    const theme = toXtermTheme(PALETTE);
    for (const [name, value] of Object.entries(PALETTE.ansi)) {
      expect(theme[name], name).toBe(value);
    }
    expect(Object.keys(PALETTE.ansi)).toHaveLength(16);
  });

  it("the_theme_is_read_when_asked_so_a_class_flip_is_seen_by_the_next_call", () => {
    const light = toXtermTheme(PALETTE).background;
    document.documentElement.classList.add("dark");
    expect(toXtermTheme(PALETTE).background).not.toBe(light);
  });
});
