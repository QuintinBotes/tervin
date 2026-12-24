/**
 * What the contrast maths says, and what the fifteen palettes measure on the terminal.
 *
 * The first half checks the implementation against numbers published *outside* this
 * repository: 21:1 for white on black, 4.48:1 for `#777777` on white, 4.54:1 for `#767676`
 * on white, 4.0:1 for pure red on white. A contrast function tested only against its own
 * output is a function that agrees with itself.
 *
 * The second half is the palette on the terminal's two surfaces, `TERMINAL_SURFACES`,
 * which `theme.test.ts` holds equal to `--terminal` under each theme. A palette owns
 * neither background, so every palette has two measurements. The interface's own text is
 * measured in `theme.test.ts` against the tokens it is drawn on.
 *
 * The four palettes drawn for a light page read low on the dark surface, and the eleven
 * drawn for a dark page read lower still on the light one. The numbers are the point
 * rather than an embarrassment: the picker prints each palette's weakest slot on the
 * surface in force, and this file is what keeps that number honest.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PALETTES, TERMINAL_SURFACES, type TerminalPalette, type TerminalSurface } from "./themes";
import {
  WCAG,
  composite,
  contrastGroups,
  contrastRatio,
  isHexColor,
  paletteContrast,
  relativeLuminance,
  wcagLevel,
  weakestPair,
} from "./contrast";

const [DARK, LIGHT] = TERMINAL_SURFACES as [TerminalSurface, TerminalSurface];

/** The weakest of the fifteen slots a program can pick, ignoring `black`. */
function weakestSlot(p: TerminalPalette, s: TerminalSurface): number {
  return Math.min(...contrastGroups(p, s).palette.map((x) => x.ratio));
}

/** A dark-theme token from `theme.css`, the file the interface's colours are written in. */
function darkToken(name: string): string {
  const css = readFileSync(join(new URL("./", import.meta.url).pathname, "theme.css"), "utf8");
  const dark = /(?:^|\n)\.dark\s*\{([^}]*)\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  const found = dark && new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(dark[1]!);
  if (!found) throw new Error(`theme.css's .dark block has no ${name}`);
  return found[1]!.trim();
}

describe("the ratio itself", () => {
  it("white_on_black_is_the_maximum_ratio_of_21", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 10);
  });

  it("a_mid_grey_on_white_matches_the_ratio_every_published_checker_returns", () => {
    // 4.4772…, printed as 4.48 everywhere it is published. A `0.04045` knee instead of
    // WCAG's `0.03928`, or luminance weights in the wrong order, both land elsewhere.
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    // The canonical "darkest grey that still passes AA on white", one step darker.
    expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
  });

  it("pure_red_on_white_is_four_to_one_which_only_the_right_channel_weights_give", () => {
    // Red carries 0.2126 of luminance and blue 0.0722. Weighting the three channels
    // equally would put this near 5.25 and would still look plausible in a table.
    expect(contrastRatio("#FF0000", "#FFFFFF")).toBeCloseTo(4.0, 2);
  });

  it("a_colour_against_itself_is_one_rather_than_zero", () => {
    // The flare term is what keeps this finite and what makes 1 the floor.
    expect(contrastRatio("#141514", "#141514")).toBeCloseTo(1, 10);
    expect(contrastRatio("#000000", "#000000")).toBeCloseTo(1, 10);
  });

  it("the_ratio_does_not_depend_on_which_colour_is_named_first", () => {
    // A caller measuring a foreground against a background should not have to know
    // which of the two is lighter, and a light chrome reverses that.
    expect(contrastRatio("#E5E8E5", "#1B1D1C")).toBeCloseTo(
      contrastRatio("#1B1D1C", "#E5E8E5"),
      10,
    );
  });

  it("shorthand_hex_reads_as_the_colour_it_abbreviates", () => {
    // `#abc` is `#aabbcc`, not `#a0b0c0`. Padding with zero would darken every
    // shorthand colour and quietly overstate its contrast against a light background.
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 10);
    expect(relativeLuminance("#abc")).toBeCloseTo(relativeLuminance("#aabbcc"), 10);
  });

  it("a_colour_it_cannot_read_throws_rather_than_measuring_as_black", () => {
    // The failure this refuses: `rgb(0,0,0)` silently becoming black would report
    // 21:1 for a colour nobody can see, with total confidence.
    expect(() => contrastRatio("rgb(0,0,0)", "#FFFFFF")).toThrow(/rgb\(0,0,0\)/);
    expect(() => relativeLuminance("var(--tervin-ink)")).toThrow(/hex colour/);
    expect(() => relativeLuminance("#12345")).toThrow();
    expect(isHexColor("#12345")).toBe(false);
    expect(isHexColor("#123456")).toBe(true);
  });

  it("black_and_white_sit_at_the_ends_of_the_luminance_range", () => {
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 10);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 10);
  });

  it("a_ratio_is_named_by_the_band_it_falls_in_and_never_by_a_pass_or_fail", () => {
    expect(wcagLevel(21)).toBe("AAA");
    expect(wcagLevel(WCAG.aaa)).toBe("AAA");
    // Exactly on a threshold is inside it: WCAG says "at least".
    expect(wcagLevel(WCAG.aa)).toBe("AA");
    expect(wcagLevel(6.99)).toBe("AA");
    expect(wcagLevel(WCAG.aaLarge)).toBe("AA large");
    expect(wcagLevel(2.9)).toBe("below AA large");
  });
});

describe("compositing a translucent colour onto what is behind it", () => {
  it("half_white_over_black_is_the_mid_grey_a_reader_can_work_out_by_hand", () => {
    // The instrument checked against arithmetic anybody can do on paper, which is the
    // point: a compositor that returned its source unchanged would satisfy every
    // assertion that uses it, because the source is the colour the old census already
    // measured. 0.5 * 255 + 0.5 * 0 is 127.5, and 128 is `#80`.
    expect(composite("rgba(255,255,255,0.5)", "#000000")).toBe("#808080");
    // Per channel and not on luminance. Mid-grey's relative luminance is 0.2158, not the
    // 0.5 an average of the two ends would give.
    expect(relativeLuminance(composite("rgba(255,255,255,0.5)", "#000000"))).toBeLessThan(0.25);
  });

  it("passes_an_opaque_colour_through_because_nothing_shows_behind_it", () => {
    // What lets a caller composite every token without first asking which are translucent:
    // `#FFFFFF` stays `#FFFFFF` over anything.
    expect(composite("#FFFFFF", "#0A0B0F")).toBe("#FFFFFF");
    expect(composite("#abc", "#000000")).toBe("#AABBCC");
    // A bare `rgb()` is opaque too, which is CSS's own rule rather than a convenience.
    expect(composite("rgb(255, 0, 0)", "#000000")).toBe("#FF0000");
  });

  it("refuses_a_colour_it_cannot_read_rather_than_composing_something_plausible", () => {
    // The same refusal `parseHex` makes one level down, and for the same reason: a
    // silently substituted colour would report a ratio that has nothing to do with what
    // is on screen, which is worse than no ratio at all.
    expect(() => composite("color-mix(in srgb, #4ADE80 14%, transparent)", "#000000")).toThrow(
      TypeError,
    );
    expect(() => composite("none", "#000000")).toThrow(TypeError);
  });
});

/**
 * The palettes on the dark terminal, `#05070c`, which is the surface under the dark theme
 * and under "Always dark". These are measurements and not thresholds: nothing here was
 * rounded to make a claim survive.
 */
describe("the palettes, measured on the dark terminal", () => {
  const SLOT_FLOORS: Record<string, number> = {
    "tervin-dark": 4.31,
    "tervin-light": 1.32,
    "tervin-contrast": 6.25,
    "graphite-mono": 4.17,
    slate: 4.22,
    ember: 3.78,
    moss: 4.3,
    "ink-blue": 3.77,
    parchment: 1.41,
    porcelain: 1.32,
    nocturne: 3.04,
    sandstone: 1.52,
    carbon: 3.76,
    "solar-dim": 3.9,
    monochrome: 3.95,
  };

  for (const palette of PALETTES) {
    it(`${palette.id.replace(/-/g, "_")}_measures_what_the_table_says_on_the_dark_terminal`, () => {
      expect(weakestSlot(palette, DARK)).toBeCloseTo(SLOT_FLOORS[palette.id]!, 1);
    });
  }

  it("every_palette_the_product_ships_is_in_the_table_above", () => {
    expect(Object.keys(SLOT_FLOORS).sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  it("the_foreground_of_every_palette_clears_AAA_on_the_dark_terminal", () => {
    // The four light palettes' foregrounds were re-picked in spec 20.4 so that a palette
    // drawn for a light page is not black on black here. Nocturne is the narrowest.
    let narrowest = Infinity;
    for (const palette of PALETTES) {
      const ratio = contrastRatio(palette.foreground, DARK.background);
      expect(ratio, `${palette.id}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(WCAG.aaa);
      narrowest = Math.min(narrowest, ratio);
    }
    expect(narrowest).toBeCloseTo(12.79, 1);
  });

  /**
   * Slots below AA large on the dark terminal, as `palette:slot`. Named rather than absorbed
   * into a lower threshold: each is a light-drawn palette's `brightWhite`, which is the
   * dark ink that palette was drawn with. The list failing because an entry was *fixed* is
   * also correct, and means deleting a line.
   */
  const BELOW_AA_LARGE = [
    "parchment:brightWhite",
    "porcelain:brightWhite",
    "sandstone:brightWhite",
    "tervin-light:brightWhite",
  ];

  it("only_the_palette_entries_named_here_fall_below_AA_large", () => {
    const found: string[] = [];
    for (const palette of PALETTES) {
      for (const pair of contrastGroups(palette, DARK).palette) {
        const slot = pair.name.match(/^ansi (\w+) on the well$/)?.[1];
        if (slot && pair.ratio < WCAG.aaLarge) found.push(`${palette.id}:${slot}`);
      }
    }
    expect(found.sort()).toEqual([...BELOW_AA_LARGE].sort());
  });

  it("every_low_entry_belongs_to_a_palette_that_says_what_it_was_drawn_for", () => {
    // A palette whose slots read low is fine as long as the product says why at the point
    // of choice; one marked `drawnFor: "dark"` in the list would read low for no reason.
    for (const entry of BELOW_AA_LARGE) {
      const palette = PALETTES.find((p) => p.id === entry.split(":")[0])!;
      expect(palette.drawnFor, `${palette.id} reads low and does not say why`).toBe("light");
      expect(palette.note.toLowerCase()).toContain("read low");
    }
  });

  it("ansi_black_is_never_the_terminal_background_itself", () => {
    // A program painting a block with `setab 0` must paint something. On the dark surface
    // black measures about 1.1 in every palette, which is a fill and not a defect.
    for (const surface of TERMINAL_SURFACES) {
      for (const palette of PALETTES) {
        expect(contrastRatio(palette.ansi.black, surface.background)).toBeGreaterThan(1);
      }
    }
  });

  it("the_high_contrast_palette_is_the_highest_contrast_palette_it_ships", () => {
    // The claim its name makes, and the numbers it is worth: its weakest slot clears AA,
    // which no other palette manages.
    const contrast = PALETTES.find((p) => p.id === "tervin-contrast")!;
    const best = Math.max(...PALETTES.map((p) => weakestSlot(p, DARK)));
    expect(weakestSlot(contrast, DARK)).toBe(best);
    expect(weakestSlot(contrast, DARK)).toBeGreaterThanOrEqual(WCAG.aa);
    // The note is a claim in words, and this is the comparison it names.
    expect(contrast.note).toBe("The widest separation between slots of the fifteen.");
  });

  it("the_weakest_pair_a_palette_has_is_the_one_a_warning_would_name", () => {
    // `ansi black` is left out of the ranking: it is a fill measuring around 1.1 in every
    // palette, and while it was in, the picker printed the same 1.0-1.3 for all fifteen.
    const dark = PALETTES.find((p) => p.id === "tervin-dark")!;
    expect(weakestPair(dark, DARK).name).toBe("ansi brightBlack on the well");
    expect(weakestPair(dark, DARK).ratio).toBeCloseTo(4.31, 2);
    expect(weakestPair(dark, DARK).ratio).toBe(weakestSlot(dark, DARK));
    for (const surface of TERMINAL_SURFACES) {
      for (const palette of PALETTES) {
        expect(weakestPair(palette, surface).name, `${palette.id} on ${surface.name}`).not.toBe(
          "ansi black on the well",
        );
      }
    }
  });

  it("the_number_under_a_palette_card_ranks_the_palettes_the_way_a_reader_would", () => {
    // The picker's claim: the palette drawn for legibility at the top, the four drawn for a
    // light page at the bottom. Only the ordering is asserted, not a threshold.
    const ranked = [...PALETTES].sort(
      (a, b) => weakestPair(a, DARK).ratio - weakestPair(b, DARK).ratio,
    );
    expect(ranked.at(-1)!.id).toBe("tervin-contrast");
    expect(ranked.slice(0, 4).map((p) => p.drawnFor)).toEqual(["light", "light", "light", "light"]);
  });
});

/**
 * The palettes on the light terminal, `#f8fafd`, which is the surface under the light theme
 * with Terminal colours on "follow".
 *
 * This block used to price a white well the design asked for and the product had not
 * taken. Spec 048 took it, so these are now measurements of a surface that ships. What
 * they say: the eleven palettes drawn for a dark page have no slot a program can be read
 * in there, and the four drawn for a light page are the only ones that work. The palette's
 * own foreground is unreadable on it in every case; the terminal's default text is drawn in
 * `--terminal-foreground` rather than in the palette's, and `theme.test.ts` measures that.
 * "Always dark" is the Settings answer for a prompt written for a dark background.
 */
describe("the palettes, measured on the light terminal", () => {
  /** The palette's foreground, and the weakest of the fifteen slots a program picks. */
  const ON_LIGHT: Record<string, { text: number; weakestSlot: number }> = {
    "tervin-dark": { text: 1.38, weakestSlot: 1.02 },
    "tervin-light": { text: 1.16, weakestSlot: 2.93 },
    "tervin-contrast": { text: 1.05, weakestSlot: 1.05 },
    "graphite-mono": { text: 1.21, weakestSlot: 1.08 },
    slate: { text: 1.24, weakestSlot: 1.09 },
    ember: { text: 1.24, weakestSlot: 1.09 },
    moss: { text: 1.23, weakestSlot: 1.08 },
    "ink-blue": { text: 1.26, weakestSlot: 1.1 },
    parchment: { text: 1.18, weakestSlot: 3.18 },
    porcelain: { text: 1.16, weakestSlot: 2.98 },
    nocturne: { text: 1.51, weakestSlot: 1.24 },
    sandstone: { text: 1.22, weakestSlot: 3.18 },
    carbon: { text: 1.28, weakestSlot: 1.1 },
    "solar-dim": { text: 1.27, weakestSlot: 1.12 },
    monochrome: { text: 1.19, weakestSlot: 1.05 },
  };

  it("every_palette_the_product_ships_is_in_the_table_above", () => {
    expect(Object.keys(ON_LIGHT).sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  for (const palette of PALETTES) {
    it(`${palette.id.replace(/-/g, "_")}_measures_what_the_table_says_on_the_light_terminal`, () => {
      const measured = ON_LIGHT[palette.id]!;
      expect(contrastRatio(palette.foreground, LIGHT.background)).toBeCloseTo(measured.text, 1);
      expect(weakestSlot(palette, LIGHT)).toBeCloseTo(measured.weakestSlot, 1);
    });
  }

  it("only_the_four_drawn_for_a_light_page_have_slots_that_can_be_read_there", () => {
    // Two of the four sit just under AA large (tervin-light's brightGreen at 2.93 and
    // porcelain's brightBlack at 2.98); the eleven drawn for a dark page are under 1.25.
    for (const palette of PALETTES) {
      const weakest = weakestSlot(palette, LIGHT);
      if (palette.drawnFor === "light") {
        expect(weakest, `${palette.id} on light`).toBeGreaterThan(2.9);
      } else {
        expect(weakest, `${palette.id} on light`).toBeLessThan(1.25);
      }
    }
  });

  it("the_dark_ink_the_four_light_palettes_were_drawn_with_is_their_brightWhite", () => {
    // For a palette drawn for a light page `brightWhite` *is* the ink it was drawn with,
    // which is why it is that palette's weakest slot on the dark surface.
    const light = PALETTES.filter((p) => p.drawnFor === "light");
    expect(light).toHaveLength(4);
    for (const palette of light) {
      const ratio = contrastRatio(palette.ansi.brightWhite, LIGHT.background);
      expect(ratio, `${palette.id}: brightWhite on light`).toBeGreaterThanOrEqual(WCAG.aaa);
      expect(ratio).toBeGreaterThan(12);
    }
  });

  it("no_palette_could_serve_the_light_terminal_and_the_dark_one_at_once", () => {
    // AAA against the light surface puts a ceiling on a colour's luminance; AAA against the
    // dark one puts a floor on it; the floor is above the ceiling. Arithmetic rather than
    // taste, and why a palette says what it was drawn for.
    const light = relativeLuminance(LIGHT.background);
    const dark = relativeLuminance(DARK.background);
    const ceilingOnLight = (light + 0.05) / WCAG.aaa - 0.05;
    const floorOnDark = WCAG.aaa * (dark + 0.05) - 0.05;
    expect(ceilingOnLight).toBeLessThan(floorOnDark);
    expect(new Set(PALETTES.map((p) => p.drawnFor))).toEqual(new Set(["dark", "light"]));
  });
});

describe("what the measurement covers", () => {
  it("every_palette_reports_its_foreground_and_all_sixteen_slots_on_each_surface", () => {
    for (const surface of TERMINAL_SURFACES) {
      for (const palette of PALETTES) {
        const pairs = paletteContrast(palette, surface);
        // A slot silently missing from the measurement is a colour nothing would warn about.
        expect(pairs).toHaveLength(17);
        expect(new Set(pairs.map((p) => p.name)).size).toBe(17);
        for (const p of pairs) {
          expect(p.ratio).toBeGreaterThanOrEqual(1);
          expect(p.ratio).toBeLessThanOrEqual(21);
        }
      }
    }
  });

  it("a_pair_carries_the_colours_it_measured_so_a_warning_can_show_them", () => {
    const dark = PALETTES.find((p) => p.id === "tervin-dark")!;
    const cyan = paletteContrast(dark, DARK).find((p) => p.name === "ansi cyan on the well")!;
    expect(cyan.foreground).toBe(dark.ansi.cyan);
    // The background is the surface's: nothing about the palette decided this number.
    expect(cyan.background).toBe(DARK.background);
  });
});

/**
 * The property contrast does not have: two colours can both be legible and still be the
 * same colour.
 *
 * This block exists because a defect got past every number above. The redesign moved the
 * default palette onto the spec's sixteen, and the spec drew `blue` at hue 243° against a
 * chrome accent at 242°. It measured 5.08:1 on the well — comfortably over every floor
 * this file holds, and `weakestSlot` never looked at it, because the weakest slot was
 * `brightBlack` and still is. Nothing was unreadable. What broke was that a shell prompt
 * stopped having structure: oh-my-zsh's `kphoen` paints `user@host:path` as red, magenta
 * and blue, and the gap between `magenta` and `blue` had closed from 73° to 25° while the
 * path was painted the hue of the furniture around it. The report it produced was "my
 * theme is gone", which is what a prompt that has lost its fields looks like from the
 * outside.
 *
 * So the claim is hue separation, and it is deliberately **only about the default**. The
 * other fourteen are the user's, and a rule swept over all fifteen would be false rather
 * than strict: `monochrome` has 0° between every pair of slots, which is not a defect but
 * the entire point of it, and `ember` sits at 39° because it is a warm palette. Only the
 * default is the product's to restate, and only the default is the product's to check.
 */
describe("the sixteen as a prompt paints them", () => {
  /**
   * Hue in degrees and saturation in 0..1, for a slot that may be a neutral.
   *
   * The channels are read the way `contrast.ts` reads them — into a fixed tuple rather
   * than a mapped array — because an index into an array is `number | undefined` under
   * this tsconfig, and three `!`s to silence that would be three places a malformed hex
   * could pass through as `NaN` instead of failing.
   */
  function hueSat(hex: string): { hue: number; sat: number } {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const span = max - Math.min(r, g, b);
    // Achromatic: every channel equal, so there is no angle to compute and 0 is a
    // placeholder the saturation gate below is what actually rejects.
    let sextant = 0;
    if (span > 0) {
      sextant =
        max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
    }
    return { hue: (((sextant * 60) % 360) + 360) % 360, sat: max === 0 ? 0 : span / max };
  }

  /** The shorter way round the wheel: 350° and 10° are 20° apart, not 340°. */
  function apart(a: number, b: number): number {
    const d = Math.abs(a - b);
    return Math.min(d, 360 - d);
  }

  const dark = PALETTES.find((p) => p.id === "tervin-dark")!;

  it("the_three_slots_a_prompt_separates_its_fields_with_are_three_colours", () => {
    // red, magenta and blue, because that is what `kphoen` uses and it is not unusual:
    // agnoster, robbie-russell and most of the shipped oh-my-zsh themes separate user,
    // host and path the same way. 40° is the floor rather than the measurement — the
    // pinned numbers are below, and this is the bound that says how far they may drift.
    const trio = ["red", "magenta", "blue"] as const;
    for (const a of trio) {
      for (const b of trio) {
        if (a >= b) continue;
        const gap = apart(hueSat(dark.ansi[a]).hue, hueSat(dark.ansi[b]).hue);
        expect(`${a}/${b} ${Math.round(gap)}`).toBe(`${a}/${b} ${Math.round(gap)}`);
        expect(gap).toBeGreaterThanOrEqual(40);
      }
    }
    // The measurement, so a drift shows as a changed number and not only as a pass.
    expect(Math.round(apart(hueSat(dark.ansi.red).hue, hueSat(dark.ansi.magenta).hue))).toBe(66);
    expect(Math.round(apart(hueSat(dark.ansi.magenta).hue, hueSat(dark.ansi.blue).hue))).toBe(79);
    expect(Math.round(apart(hueSat(dark.ansi.red).hue, hueSat(dark.ansi.blue).hue))).toBe(145);
  });

  it("no_slot_a_program_can_pick_is_painted_the_hue_of_the_chrome_around_it", () => {
    // `black` is excluded for the reason `weakestSlot` excludes it: it is the ground
    // rather than a colour a program picks, it measures about 1.1:1 on the well, and it sits
    // 13° from the accent *because* it is a violet-black drawn to match it.
    //
    // The accent is the dark theme's `--activity`, the violet a running command is marked
    // in, which is the hex this was written against (`#8B5CF6`). Not `--primary`: spec
    // 048's neon blue sits within 25° of this palette's `blue`, a choice the redesign made
    // and this check does not hold it to.
    //
    // Neutrals are excluded too, and by saturation rather than by name: `white`,
    // `brightWhite` and `brightBlack` all carry a violet cast under 0.10 saturation, and
    // a hue angle on a colour that has no hue is a number about rounding error.
    const accent = hueSat(darkToken("--activity")).hue;
    const picked = Object.entries(dark.ansi).filter(
      ([slot, hex]) => slot !== "black" && hueSat(hex).sat >= 0.25,
    );
    // Twelve of sixteen: the sixteen less `black` and less the three neutrals. Pinned
    // because the filter is a saturation threshold — a slot desaturated past 0.25 would
    // otherwise drop out of the check silently rather than fail it.
    expect(picked).toHaveLength(12);
    for (const [slot, hex] of picked) {
      const gap = apart(hueSat(hex).hue, accent);
      expect([slot, gap >= 25]).toStrictEqual([slot, true]);
    }
    // `blue` and `brightBlue` are the nearest, and the pinned pair is what a future move
    // back toward the accent would have to change on purpose.
    expect(Math.round(apart(hueSat(dark.ansi.blue).hue, accent))).toBe(48);
    expect(Math.round(apart(hueSat(dark.ansi.brightBlue).hue, accent))).toBe(46);
  });

  it("the_hue_check_is_not_a_contrast_check_wearing_a_different_name", () => {
    // The guard on this whole block: the colour it was written for passed every ratio in
    // this file. If a future edit ever makes hue separation and contrast the same
    // measurement, this fails and says so.
    const failed = { ...dark.ansi, blue: "#9065FD" };
    const before = paletteContrast({ ...dark, ansi: failed }, DARK).find(
      (p) => p.name === "ansi blue on the well",
    )!;
    // Legible, and over the AA floor for the large text a terminal draws.
    expect(before.ratio).toBeGreaterThan(WCAG.aaLarge);
    expect(before.ratio).toBeCloseTo(5.24, 2);
    // And indistinguishable from the chrome, which is the thing the ratio cannot say.
    const accent = hueSat(darkToken("--activity")).hue;
    expect(Math.round(apart(hueSat(failed.blue).hue, accent))).toBe(1);
  });
});
