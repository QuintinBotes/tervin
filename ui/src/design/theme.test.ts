/**
 * The two themes, held to the design pack they were copied from.
 *
 * `theme.css` is the one file in `ui/src` where the new interface writes a colour, and
 * `specs/048-redesign-shadcn/design/tervin-theme.css` is where each of those colours was
 * decided. Nothing else ties the two together: a token edited here to make a surface look
 * right is a design change nobody made, and it would pass every other test in the tree.
 *
 * The rules the brief keeps about the palette are here too, measured rather than read:
 * the terminal is the darkest thing the dark theme paints, text clears 4.5:1 on the
 * surface it sits on, and there is one radius.
 *
 * What is not checked: that any of this is what the window draws. jsdom computes no
 * cascade through `@layer`, so whether a token reaches an element is a claim for the real
 * window, and `specs/048-redesign-shadcn/seen.md` says what was looked at.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { composite, contrastRatio, relativeLuminance } from "./contrast";
import { TERMINAL_SURFACES } from "./themes";

const DESIGN = new URL("./", import.meta.url).pathname;
const REPO = join(DESIGN, "..", "..", "..");
const PACK_DIR = join(REPO, "specs", "048-redesign-shadcn", "design");

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const THEME = strip(readFileSync(join(DESIGN, "theme.css"), "utf8"));
const PACK = strip(readFileSync(join(PACK_DIR, "tervin-theme.css"), "utf8"));

/** The declarations of the one block a stylesheet opens with `selector {`. */
function block(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  if (found.length !== 1) {
    throw new Error(`expected one \`${selector}\` block and found ${found.length}`);
  }
  const out = new Map<string, string>();
  for (const [, name, value] of found[0]![1]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out.set(name!, value!.replace(/\s+/g, " ").trim());
  }
  return out;
}

const THEMES = [
  { name: "light", selector: ":root" },
  { name: "dark", selector: ".dark" },
] as const;

/**
 * What the screens define and the pack's theme file leaves out, with the screens' values
 * (the token line at the top of `design/screens/Main.html`). Written here as well as in
 * `theme.css` so that a fourth addition is a decision somebody made in two places.
 */
const FROM_THE_SCREENS: Record<string, Record<string, string>> = {
  // `--attention-item` is the waiting block's item panel, `rgba(255,255,255,.4)` in
  // `design/screens/Approval.html` and `ApprovalLight.html` alike.
  light: {
    "--add": "#dcfce7",
    "--del": "#fee2e2",
    "--scrim": "rgba(12, 20, 36, 0.35)",
    "--attention-item": "rgba(255, 255, 255, 0.4)",
  },
  dark: {
    "--attention-item": "rgba(255, 255, 255, 0.4)",
    "--add": "rgba(74, 222, 128, 0.12)",
    "--del": "rgba(248, 113, 113, 0.12)",
    "--scrim": "rgba(2, 4, 10, 0.6)",
  },
};

/**
 * Two colours neither the pack nor the screens' token line has, kept at the values the
 * interface drew before the redesign because the screens draw them: a file path in
 * terminal output, and the tab strip's mark for a command running in a tab not in front.
 * The foot of `theme.css` says why each is not `--primary`.
 */
const KEPT_FROM_BEFORE: Record<string, Record<string, string>> = {
  light: { "--path": "#22d3ee", "--activity": "#4442d0" },
  dark: { "--path": "#22d3ee", "--activity": "#8b5cf6" },
};

/**
 * Not colours, so not the pack's to decide: the terminal's face and size, which `App.tsx`
 * and `quick.tsx` rewrite on the root from the stored appearance, the key cap's face, and
 * the inspector column's width. Light block only; the dark one inherits them.
 */
const NOT_COLOURS_ON_THE_ROOT: Record<string, string> = {
  "--font-mono":
    '"JetBrains Mono", "Berkeley Mono", "Iosevka", ui-monospace, SFMono-Regular, Menlo, monospace',
  "--font-mono-size": "14px",
  "--font-mono-line-height": "1.5",
  "--font-keycap": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--inspector-w": "330px",
};

/** Tokens whose value is a length, a shadow or a filter, so there is no colour to measure. */
const NOT_A_COLOUR = new Set(["--radius", "--live-glow", "--live-filter"]);

describe("the theme the new interface is drawn in", () => {
  it("every_token_holds_the_value_the_design_pack_gives_it", () => {
    for (const { name, selector } of THEMES) {
      const ours = block(THEME, selector);
      const theirs = block(PACK, selector);
      expect(theirs.size, `the pack's ${name} block parsed empty`).toBeGreaterThan(30);

      const expected = new Map([
        ...theirs,
        ...Object.entries(FROM_THE_SCREENS[name]!),
        ...Object.entries(KEPT_FROM_BEFORE[name]!),
        ...Object.entries(name === "light" ? NOT_COLOURS_ON_THE_ROOT : {}),
      ]);
      expect(
        Object.fromEntries(ours),
        `theme.css and the design pack disagree about the ${name} theme. The pack is ` +
          `where a colour is decided; change it there and copy it, or not at all.`,
      ).toEqual(Object.fromEntries(expected));
    }

    // The pack's own `@theme inline` entries, which are what make `bg-terminal` a class.
    const mapped = block(THEME, "@theme inline");
    for (const [name, value] of block(PACK, "@theme inline")) {
      expect(mapped.get(name), name).toBe(value);
    }
  });

  it("the_terminal_is_the_darkest_colour_the_dark_theme_writes", () => {
    const dark = block(THEME, ".dark");
    const page = dark.get("--background")!;
    const terminal = relativeLuminance(dark.get("--terminal")!);

    const measured = [...dark]
      .filter(([name]) => !NOT_A_COLOUR.has(name) && name !== "--terminal")
      // A translucent token is whatever shows through it, so it is measured as the page
      // would paint it, which is what `chrome.test.ts` does for the old wells.
      .map(([name, value]) => ({ name, luminance: relativeLuminance(composite(value, page)) }));

    expect(measured.length).toBeGreaterThan(30);
    expect(
      measured.filter(({ luminance }) => luminance <= terminal).map(({ name }) => name),
      `A dark-theme token is as dark as the terminal or darker. The terminal is its own ` +
        `surface and the darkest one, so that a full-screen program has somewhere to be.`,
    ).toEqual([]);
  });

  it("the_terminal_is_light_under_the_light_theme_and_dark_under_the_dark", () => {
    // The owner's call for spec 048, and what `terminalIsDark` in `store.ts` answers a
    // program's colour-scheme query with: it reads the theme, so the two tokens have to
    // sit on the sides of the midpoint the theme names.
    expect(relativeLuminance(block(THEME, ":root").get("--terminal")!)).toBeGreaterThan(0.5);
    expect(relativeLuminance(block(THEME, ".dark").get("--terminal")!)).toBeLessThan(0.5);
  });

  it("the_terminal_surfaces_a_palette_is_measured_on_are_the_two_terminal_tokens", () => {
    // `TERMINAL_SURFACES` is what the palette picker and editor preview and measure on; a
    // hex there that drifted from `--terminal` would be a number about no surface drawn.
    const byName = new Map(TERMINAL_SURFACES.map((s) => [s.name, s.background.toLowerCase()]));
    expect(byName.get("Dark")).toBe(block(THEME, ".dark").get("--terminal")!.toLowerCase());
    expect(byName.get("Light")).toBe(block(THEME, ":root").get("--terminal")!.toLowerCase());
    expect(TERMINAL_SURFACES).toHaveLength(2);
  });

  it("always_dark_holds_the_dark_themes_terminal_tokens_and_nothing_else", () => {
    const dark = block(THEME, ".dark");
    const always = block(THEME, ":root.terminal-dark");
    expect([...always.keys()].sort()).toEqual(
      [...dark.keys()].filter((name) => name.startsWith("--terminal")).sort(),
    );
    for (const [name, value] of always) expect(value, name).toBe(dark.get(name));
  });

  it("foreground_on_each_surface_meets_contrast_in_both_themes", () => {
    // Text on the surface it is actually drawn on. The terminal has its own ink, so its
    // two surfaces are paired with that and not with the chrome's foreground.
    const PAIRS: Array<[text: string, surface: string]> = [
      ["--foreground", "--background"],
      ["--foreground", "--card"],
      ["--foreground", "--sidebar"],
      ["--muted-foreground", "--background"],
      ["--muted-foreground", "--card"],
      ["--muted-foreground", "--sidebar"],
      ["--terminal-foreground", "--terminal"],
      ["--terminal-foreground", "--terminal-card"],
      ["--terminal-muted", "--terminal"],
      ["--terminal-muted", "--terminal-card"],
      ["--primary-foreground", "--primary"],
      ["--attention-foreground", "--attention"],
    ];

    const low: string[] = [];
    for (const { name, selector } of THEMES) {
      const tokens = block(THEME, selector);
      for (const [text, surface] of PAIRS) {
        const ratio = contrastRatio(tokens.get(text)!, tokens.get(surface)!);
        if (ratio < 4.5) low.push(`${name}: ${text} on ${surface} is ${ratio.toFixed(2)}`);
      }
    }
    expect(
      low,
      `A text token is under 4.5:1 on a surface it is drawn on. Do not move the token ` +
        `here: write the pair and the ratio in specs/048-redesign-shadcn/seen.md and ` +
        `raise it, because the colour was decided in the design pack.`,
    ).toEqual([]);
  });

  it("the_radius_is_one_value", () => {
    // One length, written once, and every rung Tailwind offers derived from it. The old
    // system had five corners and a test per corner; this is what replaces all of them.
    expect([...THEME.matchAll(/--radius\s*:/g)]).toHaveLength(1);
    const rungs = [...block(THEME, "@theme inline")].filter(([name]) =>
      name.startsWith("--radius-"),
    );
    expect(rungs.length).toBeGreaterThan(3);
    for (const [name, value] of rungs) {
      expect(value, `${name} is a length of its own`).toContain("var(--radius)");
      expect(value, `${name} writes a length`).not.toMatch(/\d(px|rem|em)\b/);
    }
  });

  it("the_logo_file_is_the_one_in_the_design_pack", () => {
    const ours = readFileSync(join(DESIGN, "..", "assets", "tervin-logo.svg"));
    const theirs = readFileSync(join(PACK_DIR, "tervin-logo.svg"));
    expect(ours.equals(theirs)).toBe(true);
  });
});
