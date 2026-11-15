/**
 * What the contrast maths says, and what the three chromes and fifteen palettes measure.
 *
 * Three halves, and they check different things.
 *
 * The first checks the implementation against numbers published *outside* this
 * repository — 21:1 for white on black, 4.48:1 for `#777777` on white, 4.54:1 for
 * `#767676` on white, 4.0:1 for pure red on white. A contrast function tested only
 * against its own output is a function that agrees with itself; these four are the
 * values every published checker returns, so a wrong exponent or a wrong channel weight
 * fails here rather than shipping as a slightly optimistic ratio.
 *
 * The second is the chrome's own text. It used to be a per-theme claim across fifteen;
 * since spec 20.4 a chrome is not a theme, and there are three of them now, so there are
 * six numbers and all six are pinned. A chrome is not authorable, which means a regression here is somebody editing
 * a constant rather than a user's own choice, and the number is what stops it.
 *
 * The third is the palette on the well, and it is **re-measured per pair** rather than
 * carried over. That is the whole change: a palette had one background and now has two,
 * `#0F0E13` under Graphite and `#0A0A0C` under Paper, neither of which the palette owns.
 * The old floors (12.20 for `ink`, 4.51 for `muted`, 2.90 named for nocturne's
 * `brightBlack`) were measured against backgrounds that no longer exist, so they are
 * replaced by the table below rather than adjusted toward it — and the table has since
 * been re-measured once more, when the redesign lifted Graphite's well to make room for a
 * second, darker one under a full-screen program.
 *
 * The four palettes drawn for a light page are the interesting rows, and the numbers
 * are the point rather than an embarrassment: their sixteen hues are ink colours for
 * white paper, `brightWhite` in particular lands near 1.2:1 on the well, and Tervin says
 * so in the picker instead of pretending otherwise. Their *foreground* is a different
 * matter and was re-picked in 20.4 — a palette whose default text measures 1.1:1 is a
 * terminal that is switched off, which is not a preference anybody has.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHROMES,
  PALETTES,
  applyChrome,
  findChrome,
  wellFor,
  type BufferKind,
  type ChromeTheme,
  type TerminalPalette,
} from "./themes";
import {
  WCAG,
  chromeContrast,
  composite,
  contrastGroups,
  contrastRatio,
  isHexColor,
  paletteContrast,
  relativeLuminance,
  requiredRatio,
  wcagLevel,
  weakestPair,
} from "./contrast";

/** The measured ratio for one named chrome pair, or a failure naming the pair. */
function chromeRatio(c: ChromeTheme, name: string): number {
  const pair = chromeContrast(c).find((p) => p.name === name);
  if (!pair) throw new Error(`${c.id} has no pair called ${JSON.stringify(name)}`);
  return pair.ratio;
}

/**
 * The panel as a reader receives it: the glass resolved over the page behind it.
 *
 * Under Paper and Graphite this is `panel` exactly, because their glass *is* their
 * panel and an opaque colour composited over anything is itself. Under Glow it is not:
 * the panel is `rgba(23,25,34,0.82)`, so the colour on screen is a fifth of a point
 * darker than the opaque value the token carries and every ratio taken on it is
 * slightly different from the one `chromeContrast` returns.
 *
 * Both readings are kept and neither is dropped, because they answer different
 * questions. This one is what a person sees. `chromeContrast`'s is what the stylesheet
 * paints, and today those agree under every chrome for a reason worth stating: nothing
 * in `base.css` reads `--tervin-glass` yet, so a Glow panel is currently drawn opaque
 * and the glass is a claim about what the components in `ui/src/design/glow/` will do.
 */
function panelSeen(c: ChromeTheme): string {
  return composite(c.tokens.glass, c.tokens.bg);
}

/** The weakest of the fifteen slots a program can pick, ignoring `black`. */
function weakestSlot(p: TerminalPalette, c: ChromeTheme): number {
  return Math.min(...contrastGroups(p, c).palette.map((x) => x.ratio));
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

  it("resolves_glows_own_glass_to_the_colour_the_page_shows_through_it", () => {
    // The value this function exists for, worked by hand: 0.82 * 23 + 0.18 * 10 is 20.66,
    // 0.82 * 25 + 0.18 * 11 is 22.48, 0.82 * 34 + 0.18 * 15 is 30.58, which rounds to
    // 21, 22, 31 and is `#15161F`.
    const glow = findChrome("glow");
    expect(composite(glow.tokens.glass, glow.tokens.bg)).toBe("#15161F");
    // And it is a fifth of a point darker than the opaque token, which is the difference
    // `CHROME_FLOORS` below is measured across.
    expect(relativeLuminance("#15161F")).toBeLessThan(relativeLuminance(glow.tokens.panel));
  });

  it("passes_an_opaque_colour_through_because_nothing_shows_behind_it", () => {
    // What lets a caller composite every token of every chrome without first asking which
    // chrome it is holding: Paper's glass is `#FFFFFF` and stays `#FFFFFF` over anything.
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
 * The chrome's own text, measured. Three chromes, two pairs each, all six written out.
 *
 * `ink` is primary text and `muted` is secondary information, and between them they
 * decide whether the workspace itself can be read. All three clear AAA on `ink`. Two of
 * the three clear AA on `muted` and **Glow does not**, at 4.47 against the 4.5 the size
 * requires.
 *
 * **That miss was the design's own pair, and the ink is the half of it that moved.** Both
 * mockups write `--panel: rgba(23,25,34,0.82)` and `--mut: #7C7E8C`, and those two on that
 * page measure 4.4752 where AA asks for 4.5. This test used to record the miss and argue
 * that it could not be fixed without leaving the design, because "a brighter grey is a
 * third ink the design does not have". **That argument was wrong about the size of the
 * fix.** Two steps per channel — `#7E808E` — reads 4.5998, and is not a colour anybody can
 * tell apart from `#7C7E8C` at any size the product draws.
 *
 * Which half moves is the whole argument. The panel is a large field the reader is looking
 * at and its fill is the thing that made every card read as the page; the ink is a
 * hairline of text whose entire job is this ratio. A lighter panel takes the pair further
 * down, and carrying the written spec's darker panel would clear AA at 4.68 by not being
 * the design at all. So the pixel stays the design's and the ink goes where it does its
 * job. `mutedClearsAA` in the table below is still the fact stated as data, asserted in
 * both directions, so a chrome that drops under reddens here.
 *
 * The opaque reading of the same pair is a different number and is still under AA at 4.48;
 * it stays named in `BELOW_AA` below, because what a reader receives is the composited
 * glass and the opaque token is bookkeeping.
 *
 * **Glow's two are taken on the composited glass and not on the opaque token**, which is
 * the one thing that changed here when the third chrome arrived. Its panel carries an
 * alpha, so the colour a reader receives is the glass over the page rather than the hex
 * in `ChromeTokens`, and a ratio taken on the hex would be a claim about a surface
 * nobody sees. The difference is four tenths of a point on `ink` and a tenth on `muted`,
 * and it is measured rather than waved at: the glass is the design's material and every
 * later surface is drawn on it.
 */
describe("what the three chromes measure", () => {
  const CHROME_FLOORS: Record<string, { ink: number; muted: number; mutedClearsAA: boolean }> = {
    glow: { ink: 16.24, muted: 4.6, mutedClearsAA: true },
    graphite: { ink: 17.67, muted: 5.92, mutedClearsAA: true },
    paper: { ink: 18.63, muted: 5.93, mutedClearsAA: true },
  };

  for (const chrome of CHROMES) {
    it(`${chrome.id}_reads_at_the_level_a_workspace_has_to`, () => {
      const floors = CHROME_FLOORS[chrome.id]!;
      const seen = panelSeen(chrome);
      const ink = contrastRatio(chrome.tokens.ink, seen);
      const muted = contrastRatio(chrome.tokens.muted, seen);
      expect(ink).toBeCloseTo(floors.ink, 1);
      expect(muted).toBeCloseTo(floors.muted, 1);
      expect(ink).toBeGreaterThanOrEqual(WCAG.aaa);
      // Read off the table rather than branched on the chrome's id, and asserted in both
      // directions: a `true` that stopped being true and a `false` that stopped being
      // false are the same kind of drift and both redden here.
      expect(
        muted >= WCAG.aa,
        `${chrome.name}'s muted measures ${muted.toFixed(2)} on the panel a reader sees`,
      ).toBe(floors.mutedClearsAA);

      // And `chromeContrast`, which is the function the interface calls, still reports
      // the same two pairs off the opaque token. Under the flat chromes the two readings
      // are identical because their glass is their panel; under Glow they differ by the
      // alpha, which is the whole reason the composited reading is taken above.
      expect(chromeContrast(chrome).map((p) => p.name)).toEqual([
        "ink on panel",
        "muted on panel",
      ]);
      // Derived from the token rather than from the chrome's id: a chrome whose glass is
      // its panel has no alpha to lose, so the two readings are identical, and one whose
      // glass carries an alpha may differ by up to half a point. It was three tenths
      // while the glass was `rgba(18,19,26,0.72)`; the mockup's `rgba(23,25,34,0.82)` is a
      // lighter base, and the same eighteen percent of a near-black page taken out of a
      // lighter fill is a bigger drop in ratio, 0.44 on `ink`. Naming Glow here would be
      // this file branching on the chrome, which is the rule the whole design system
      // rests on.
      const opaque = chrome.tokens.glass === chrome.tokens.panel ? 0 : 0.5;
      expect(Math.abs(chromeRatio(chrome, "ink on panel") - ink)).toBeLessThanOrEqual(opaque);
      expect(Math.abs(chromeRatio(chrome, "muted on panel") - muted)).toBeLessThanOrEqual(opaque);
    });
  }

  it("every_chrome_the_product_ships_is_in_the_table_above", () => {
    // The table is written out, so a fourth chrome would otherwise be measured by
    // nothing at all and this file would go on reporting success.
    expect(Object.keys(CHROME_FLOORS).sort()).toEqual(CHROMES.map((c) => c.id).sort());
  });
});

/**
 * The fifteen palettes against the well each chrome paints, re-measured.
 *
 * One row per palette, two numbers each: the weakest of the fifteen slots a program can
 * pick, on Graphite's `#0F0E13` and on Paper's `#0A0A0C`.
 *
 * **The columns changed places, and that is the whole of what moved here.** Paper's well
 * used to be the lighter of the two and every light-on-dark number was a little lower on
 * it; the redesign lifted Graphite's ordinary well off the floor so that a second, darker
 * well has somewhere to be, and Graphite is now the lighter ground and the harder case.
 * Every graphite figure below fell by roughly a quarter of a point.
 *
 * The violet pass then gave a little of that back. Graphite's well went from `#101014` to
 * `#0F0E13` — a tint of the accent's own hue rather than a neutral near-black, and two
 * levels darker with it — so every graphite figure rose by three to five hundredths. That
 * is not enough to move any palette across a threshold and it is written down anyway,
 * because a table of measurements that is only corrected when a test fails stops being a
 * table of measurements.
 *
 * These are measurements and not thresholds — nothing here was rounded to make a claim
 * survive. What the earlier lift cost is three entries in `BELOW_AA_LARGE`, and they are
 * listed there with the reason rather than absorbed.
 *
 * Both wells rather than one, still: `contrastGroups` measures against `tokens.well`, the
 * ordinary one, because that is the ground a shell's output is read on for the whole of a
 * session. The alt-screen well is darker, so every one of these numbers is *better* there
 * — a program that owns the grid is easier to read, not harder, and a floor measured on
 * the easier ground would be the wrong floor.
 */
describe("the palettes, measured against every well", () => {
  const SLOT_FLOORS: Record<string, { glow: number; graphite: number; paper: number }> = {
    // The one row that moved for a reason other than the well: `tervin-dark` took the
    // spec's sixteen when the product went violet, and its weakest slot rose from 3.89
    // to 4.11 as a result. See its entry in `themes.ts` for why the default palette is
    // the one of the fifteen the product may restate.
    "tervin-dark": { glow: 4.12, graphite: 4.11, paper: 4.23 },
    "tervin-light": { glow: 1.26, graphite: 1.26, paper: 1.29 },
    "tervin-contrast": { glow: 5.98, graphite: 5.96, paper: 6.14 },
    "graphite-mono": { glow: 3.99, graphite: 3.98, paper: 4.09 },
    slate: { glow: 4.03, graphite: 4.02, paper: 4.14 },
    ember: { glow: 3.62, graphite: 3.61, paper: 3.71 },
    moss: { glow: 4.11, graphite: 4.1, paper: 4.22 },
    "ink-blue": { glow: 3.61, graphite: 3.6, paper: 3.7 },
    parchment: { glow: 1.35, graphite: 1.34, paper: 1.38 },
    porcelain: { glow: 1.26, graphite: 1.26, paper: 1.29 },
    nocturne: { glow: 2.91, graphite: 2.9, paper: 2.99 },
    sandstone: { glow: 1.45, graphite: 1.45, paper: 1.49 },
    carbon: { glow: 3.59, graphite: 3.59, paper: 3.69 },
    "solar-dim": { glow: 3.73, graphite: 3.72, paper: 3.83 },
    monochrome: { glow: 3.78, graphite: 3.77, paper: 3.88 },
  };

  for (const palette of PALETTES) {
    it(`${palette.id.replace(/-/g, "_")}_measures_what_the_table_says_under_every_chrome`, () => {
      const floors = SLOT_FLOORS[palette.id]!;
      for (const chrome of CHROMES) {
        expect(
          weakestSlot(palette, chrome),
          `${palette.id} on ${chrome.id}'s well`,
        ).toBeCloseTo(floors[chrome.id as keyof typeof floors], 1);
      }
    });
  }

  it("every_palette_the_product_ships_is_in_the_table_above", () => {
    expect(Object.keys(SLOT_FLOORS).sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  it("the_default_text_of_every_palette_clears_AAA_on_every_ground_a_chrome_paints", () => {
    // The claim the four light palettes could not make before 20.4 re-picked their
    // foreground: `tervin-light` used to read its terminal in `#1B1D1C`, which on the
    // well is 1.1:1 — a palette you cannot see anything in. Nocturne on the *Graphite*
    // well is now the narrowest that ships at 12.20 — it was the Paper one before the
    // wells swapped which is lighter — and it is still comfortably AAA.
    //
    // **Four grounds rather than two, and the two that arrived are the point.** This used
    // to walk the chromes and measure `contrastGroups`, which reads `tokens.well` — so the
    // alt-screen well, a ground the product paints on every `vim`, was measured by nothing
    // at all. It passes comfortably today because both alt wells are darker than both
    // ordinary ones, and a claim that passes for a reason nobody checked is a claim that
    // stops holding the day the reason changes. It is the *polarity* of a ground that
    // decides whether a palette can be read on it, and `wellFor` is the one function that
    // says which ground a pane is on, so this walks its answers rather than one token.
    //
    // This is also the assertion that prices the white well `docs/DESIGN.md` still owes
    // the light chrome: on `#FFFFFF` every one of the fifteen lands between 1.00 and
    // 1.58:1. The block at the foot of this file has the fifteen numbers.
    const BUFFERS: BufferKind[] = ["normal", "alternate"];
    let narrowest = Infinity;
    for (const palette of PALETTES) {
      for (const chrome of CHROMES) {
        for (const buffer of BUFFERS) {
          const well = wellFor(chrome, buffer);
          const ratio = contrastRatio(palette.foreground, well);
          expect(
            ratio,
            `${palette.id} on the ${chrome.id} ${buffer} well ${well}: default text at ` +
              `${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(WCAG.aaa);
          narrowest = Math.min(narrowest, ratio);
        }
      }
    }
    // Still Graphite's ordinary well, which is the lightest of the four grounds.
    expect(narrowest).toBeCloseTo(12.2, 1);
  });

  /**
   * Palette entries measured below AA large on the well they are drawn on, as
   * `palette:slot:chrome`.
   *
   * Named rather than absorbed into a lower threshold, and the list grew for a reason
   * that is recorded rather than smoothed over: most of it belongs to the four palettes
   * drawn for a light page, whose ink colours are dark by design and are now drawn on a
   * dark well. That is the cost of keeping them selectable, which spec 20.4 chose
   * deliberately — the alternative was deleting four palettes, and a palette is
   * somebody's prompt. Nocturne's `brightBlack` is the entry that predates the split: it
   * is what a shell draws comments and hints in, and the palette's note says "low
   * luminance throughout" and means it.
   *
   * **Three entries are the two-well change's, and they are the price of it.** Lifting
   * Graphite's ordinary well from `#050506` to `#101014` moved `nocturne:brightBlack`
   * from 3.08 to 2.87 and took `porcelain:magenta` and `sandstone:magenta` under 3 with
   * it. Two of the three are in palettes whose own notes already say they read low on the
   * well; the third is nocturne, which is the standing exception below. None of them is a
   * threshold that was moved — the number the test compares against is still WCAG's 3 —
   * and the picker prints each palette's weakest slot beside its name, so what changed is
   * a measurement the interface already publishes rather than a claim it makes.
   *
   * **Six entries are Glow's, and they are the same palettes again rather than new ones.**
   * Glow's well is `#0D0E14`, between Graphite's `#0F0E13` and Paper's `#0A0A0C`, so every
   * figure lands within a hundredth of the graphite column and the same five palettes are
   * the ones under the line. `porcelain:magenta` is the one that did not follow: it misses
   * on Graphite's lighter well and clears on Glow's, which is the width of this whole band
   * and is why each entry is per chrome rather than per palette.
   *
   * The list failing because it grew is the point; the list failing because an entry was
   * *fixed* is also correct, and means deleting a line.
   */
  const BELOW_AA_LARGE = [
    "nocturne:brightBlack:glow",
    "nocturne:brightBlack:graphite",
    "nocturne:brightBlack:paper",
    "parchment:brightWhite:glow",
    "parchment:brightWhite:graphite",
    "parchment:brightWhite:paper",
    "porcelain:brightWhite:glow",
    "porcelain:brightWhite:graphite",
    "porcelain:brightWhite:paper",
    "porcelain:magenta:graphite",
    "sandstone:brightWhite:glow",
    "sandstone:brightWhite:graphite",
    "sandstone:brightWhite:paper",
    "sandstone:magenta:glow",
    "sandstone:magenta:graphite",
    "tervin-light:brightWhite:glow",
    "tervin-light:brightWhite:graphite",
    "tervin-light:brightWhite:paper",
  ];

  it("only_the_palette_entries_named_here_fall_below_AA_large", () => {
    const found: string[] = [];
    for (const chrome of CHROMES) {
      for (const palette of PALETTES) {
        for (const pair of contrastGroups(palette, chrome).palette) {
          const slot = pair.name.match(/^ansi (\w+) on the well$/)?.[1];
          if (!slot) continue;
          if (pair.ratio < WCAG.aaLarge) found.push(`${palette.id}:${slot}:${chrome.id}`);
        }
      }
    }
    expect(found.sort()).toEqual([...BELOW_AA_LARGE].sort());
  });

  it("every_low_entry_belongs_to_a_palette_that_says_what_it_was_drawn_for", () => {
    // The honesty half of the list above. A palette whose slots read low on the well is
    // fine as long as the product says why *at the point of choice*; a palette marked
    // `drawnFor: "dark"` with entries in that list would be a palette that reads low for
    // no stated reason, which is the case worth failing on.
    const allowed = new Set(["nocturne"]);
    for (const entry of BELOW_AA_LARGE) {
      const id = entry.split(":")[0]!;
      const palette = PALETTES.find((p) => p.id === id)!;
      if (allowed.has(id)) continue;
      expect(palette.drawnFor, `${id} reads low on the well and does not say why`).toBe(
        "light",
      );
      expect(palette.note.toLowerCase()).toContain("read low");
    }
  });

  it("ansi_black_is_never_the_well_itself", () => {
    // Excluded from the check above because on a dark well it is a background swatch,
    // not a foreground — every terminal ever shipped measures around 1.1 here. What it
    // must not be is *identical* to the well: a program painting a block with `setab 0`
    // would then paint nothing at all, and the workspace would look correct in every
    // screenshot that did not contain one.
    for (const chrome of CHROMES) {
      for (const palette of PALETTES) {
        expect(contrastRatio(palette.ansi.black, chrome.tokens.well)).toBeGreaterThan(1);
      }
    }
  });

  it("the_high_contrast_palette_is_the_highest_contrast_palette_it_ships", () => {
    // The claim its name makes. A palette called "High Contrast" that some other palette
    // beats on its weakest slot is mislabelled even if every threshold above passes.
    const graphite = findChrome("graphite");
    const best = Math.max(...PALETTES.map((p) => weakestSlot(p, graphite)));
    expect(weakestSlot(PALETTES.find((p) => p.id === "tervin-contrast")!, graphite)).toBe(best);
  });

  it("the_weakest_pair_a_palette_has_is_the_one_a_warning_would_name", () => {
    // What the picker prints under every card. `ansi black` is left out of the ranking
    // for the reason the test above states — it is a fill measuring around 1.1 in every
    // palette — and leaving it *in* is what this pins against. It was the minimum of
    // every palette's pairs under every chrome, so the picker printed the same 1.0–1.3
    // for all fifteen and ranked them by which black was darkest.
    const dark = PALETTES.find((p) => p.id === "tervin-dark")!;
    const graphite = findChrome("graphite");
    expect(weakestPair(dark, graphite).name).toBe("ansi brightBlack on the well");
    expect(weakestPair(dark, graphite).ratio).toBeCloseTo(4.11, 2);
    expect(weakestPair(dark, graphite).ratio).toBe(weakestSlot(dark, graphite));
  });

  it("no_palettes_weakest_pair_is_the_background_slot", () => {
    for (const chrome of CHROMES) {
      for (const palette of PALETTES) {
        expect(
          weakestPair(palette, chrome).name,
          `${palette.id} under ${chrome.id} is ranked by a colour nothing reads text in`,
        ).not.toBe("ansi black on the well");
      }
    }
  });

  it("the_number_under_a_palette_card_ranks_the_palettes_the_way_a_reader_would", () => {
    // The picker's whole claim. `weakestPair` is printed under all fifteen cards and is
    // the only quantity a user comparing them has, so it has to put the palette drawn
    // for legibility at the top and the four drawn for a light page at the bottom. It
    // did the exact opposite while `ansi black` was in the ranking: `tervin-contrast`
    // showed the *lowest* number of the fifteen and `sandstone` the highest.
    for (const chrome of CHROMES) {
      const ranked = [...PALETTES].sort(
        (a, b) => weakestPair(a, chrome).ratio - weakestPair(b, chrome).ratio,
      );
      expect(ranked.at(-1)!.id, `${chrome.id} does not rank the contrast palette first`).toBe(
        "tervin-contrast",
      );
      // The four drawn for a light page are the four lowest, which is what the card's
      // comment says the number does. Nothing here asserts a threshold — only that the
      // ordering separates them, because that is the judgement the user is making.
      expect(
        ranked.slice(0, 4).map((p) => p.drawnFor),
        `${chrome.id} does not sort the light-drawn palettes to the bottom`,
      ).toEqual(["light", "light", "light", "light"]);
    }
  });
});

/**
 * What the white well would cost, priced instead of estimated.
 *
 * The redesign gives Paper an ordinary well of `#FFFFFF` with a near-black card above it,
 * and the product has not taken it. Both `themes.ts` and `docs/DESIGN.md` said why in a
 * sentence — it *"inverts every one of the fifteen palettes' sixteen light-on-dark slots"*
 * and *"needs all 240 re-picked against white"* — and that sentence was an estimate with
 * no measurement under it, which is the shape of claim the rest of this file exists to
 * refuse. So the table below is the measurement, and it says something narrower and worse
 * than the estimate did.
 *
 * **Worse: it is not the sixteen slots that stop the change, it is the foreground.** Every
 * palette that ships lands between 1.00 and 1.58:1 on white — including the four drawn for
 * a light page, whose foreground spec 20.4 replaced with a light neutral precisely because
 * the only well was dark. `tervin-contrast` is the exact 1.00, because its foreground *is*
 * `#FFFFFF`: the palette named for legibility is the one that would render an empty
 * rectangle. There is no threshold to argue about here and nothing marginal — the terminal
 * is off.
 *
 * **Narrower: nothing needs 240 colours re-picked, and the four that could move are two
 * fields each.** The sixteen hues of the four light-drawn palettes clear AA large on white
 * at 3.06–3.32:1, where on the dark well they are the four worst that ship; and the dark
 * ink each of them was drawn with is still in the tree as its own `brightWhite`, measuring
 * 13.24–15.31:1 on white. The eleven drawn for a dark page are the ones that cannot follow,
 * and not because they were picked badly: a colour at 7:1 on white must sit below 0.086
 * relative luminance and a colour at 7:1 on `#0F0E13` must sit above 0.347, so **no single
 * palette can be read on a white well and a near-black one at once.** That is arithmetic
 * rather than taste, and it is why a white ordinary well cannot be a property of the chrome
 * alone: the ground a pane paints would have to follow the palette's own `drawnFor`, which
 * is a decision about who owns the well and not a colour anybody can re-pick.
 *
 * Kept as a test rather than as a paragraph because the paragraph is what went stale. Each
 * number below moves when a palette moves, so the price of the change is re-quoted by the
 * suite instead of by whoever last remembered to.
 */
describe("the white well the design specifies, priced", () => {
  /**
   * The redesign's `--paper`, and the ground the whole block is measured against.
   *
   * Written out rather than read off `findChrome("paper").tokens.panel`, which holds the
   * same six digits today. The equality is a coincidence of two decisions — the lightest
   * panel a light chrome paints, and the well the design asks for — and a table that
   * derived one from the other would silently re-price this change the day a panel moved.
   */
  const WHITE = "#FFFFFF";

  /** Default text, and the weakest of the fifteen slots a program picks, on white. */
  const ON_WHITE: Record<string, { text: number; weakestSlot: number }> = {
    "tervin-dark": { text: 1.45, weakestSlot: 1.06 },
    "tervin-light": { text: 1.21, weakestSlot: 3.06 },
    "tervin-contrast": { text: 1.0, weakestSlot: 1.0 },
    "graphite-mono": { text: 1.27, weakestSlot: 1.13 },
    slate: { text: 1.29, weakestSlot: 1.14 },
    ember: { text: 1.29, weakestSlot: 1.14 },
    moss: { text: 1.28, weakestSlot: 1.12 },
    "ink-blue": { text: 1.32, weakestSlot: 1.15 },
    parchment: { text: 1.23, weakestSlot: 3.32 },
    porcelain: { text: 1.21, weakestSlot: 3.12 },
    nocturne: { text: 1.58, weakestSlot: 1.3 },
    sandstone: { text: 1.28, weakestSlot: 3.32 },
    carbon: { text: 1.34, weakestSlot: 1.15 },
    "solar-dim": { text: 1.33, weakestSlot: 1.17 },
    monochrome: { text: 1.25, weakestSlot: 1.1 },
  };

  /** The weakest of the fifteen slots a program can pick, ignoring `black`, on a ground. */
  function weakestSlotOn(p: TerminalPalette, ground: string): number {
    const slots = Object.entries(p.ansi).filter(([name]) => name !== "black");
    return Math.min(...slots.map(([, hex]) => contrastRatio(hex, ground)));
  }

  it("every_palette_the_product_ships_is_priced_in_the_table_above", () => {
    expect(Object.keys(ON_WHITE).sort()).toEqual(PALETTES.map((p) => p.id).sort());
  });

  for (const palette of PALETTES) {
    it(`${palette.id.replace(/-/g, "_")}_measures_what_the_table_says_on_a_white_well`, () => {
      const priced = ON_WHITE[palette.id]!;
      expect(contrastRatio(palette.foreground, WHITE)).toBeCloseTo(priced.text, 1);
      expect(weakestSlotOn(palette, WHITE)).toBeCloseTo(priced.weakestSlot, 1);
    });
  }

  it("not_one_palette_that_ships_has_readable_default_text_on_a_white_well", () => {
    // The finding, stated as the thing that fails rather than as a range. AA is the floor
    // 1.4.3 sets for body text and nothing on Tervin's type scale is large text, so this
    // is the plainest bar there is — and every palette is under a third of it.
    for (const palette of PALETTES) {
      const ratio = contrastRatio(palette.foreground, WHITE);
      expect(
        ratio,
        `${palette.id} would read at ${ratio.toFixed(2)}:1 on a white well`,
      ).toBeLessThan(WCAG.aa);
    }
    const spread = PALETTES.map((p) => contrastRatio(p.foreground, WHITE));
    expect(Math.min(...spread)).toBeCloseTo(1.0, 2);
    expect(Math.max(...spread)).toBeCloseTo(1.58, 2);

    // The one worth naming on its own: `tervin-contrast`'s foreground is `#FFFFFF`, so on
    // a white well the palette the picker ranks first for legibility is the identity pair.
    const contrast = PALETTES.find((p) => p.id === "tervin-contrast")!;
    expect(contrast.foreground.toUpperCase()).toBe(WHITE);
  });

  it("only_the_four_drawn_for_a_light_page_keep_their_sixteen_hues_on_white", () => {
    // The half of the change that would work, and the half that would not, from the same
    // measurement. On the dark well these four are the four the picker sorts to the bottom;
    // on white they are the only four whose slots a program could pick from.
    for (const palette of PALETTES) {
      const weakest = weakestSlotOn(palette, WHITE);
      if (palette.drawnFor === "light") {
        expect(weakest, `${palette.id} on white`).toBeGreaterThanOrEqual(WCAG.aaLarge);
      } else {
        // Not "below AA large" but a long way below it: eleven palettes whose weakest
        // slot on white is under 1.31 are eleven palettes with no slot to fix.
        expect(weakest, `${palette.id} on white`).toBeLessThan(1.31);
      }
    }
  });

  it("the_dark_ink_those_four_would_need_is_still_in_each_of_them_as_brightWhite", () => {
    // What makes the scoped version of this change small, and it is the fact the "240
    // colours" estimate hid. Spec 20.4 replaced these four palettes' foreground with a
    // light neutral so their terminal was not black-on-black; it did not touch the sixteen,
    // and for a palette drawn for a light page `brightWhite` *is* the ink it was drawn
    // with. So a white well under Paper needs one field restored per palette, not sixteen
    // re-picked — and the value to restore it to is already in the file.
    const light = PALETTES.filter((p) => p.drawnFor === "light");
    expect(light).toHaveLength(4);
    for (const palette of light) {
      const ratio = contrastRatio(palette.ansi.brightWhite, WHITE);
      expect(ratio, `${palette.id}: brightWhite ${palette.ansi.brightWhite} on white`)
        .toBeGreaterThanOrEqual(WCAG.aaa);
      // And it is genuinely a near-black rather than a pale slot that happens to pass:
      // the four measure 13.24, 14.29, 15.28 and 15.31 against white.
      expect(ratio).toBeGreaterThan(13);
    }
  });

  it("no_palette_could_serve_a_white_well_and_a_near_black_one_at_once", () => {
    // The arithmetic the block's docblock states, exercised rather than asserted in prose.
    // AAA against white puts a ceiling on a foreground's luminance; AAA against Graphite's
    // ordinary well puts a floor on it; the floor is above the ceiling, so the set of
    // colours satisfying both is empty and no amount of re-picking reaches it.
    //
    // The two bounds come out of the ratio definition itself — `(L+0.05)/(l+0.05) >= 7`
    // — rather than being typed in, so they follow `WCAG.aaa` and the well if either moves.
    const white = relativeLuminance(WHITE);
    const well = relativeLuminance(findChrome("graphite").tokens.well);
    const ceilingOnWhite = (white + 0.05) / WCAG.aaa - 0.05;
    const floorOnTheWell = WCAG.aaa * (well + 0.05) - 0.05;
    expect(ceilingOnWhite).toBeLessThan(floorOnTheWell);

    // Which is why this is a question about who owns the well and not about colour: a
    // pane on a white ground has to be drawn from a palette that was drawn for one, and
    // `drawnFor` is the field that already says which. Every shipped palette declares it.
    expect(new Set(PALETTES.map((p) => p.drawnFor))).toEqual(new Set(["dark", "light"]));
  });
});

describe("what the measurement covers", () => {
  it("every_palette_reports_its_foreground_and_all_sixteen_slots_under_each_chrome", () => {
    for (const chrome of CHROMES) {
      for (const palette of PALETTES) {
        const pairs = paletteContrast(palette, chrome);
        // The foreground plus sixteen ANSI slots. A slot silently missing from the
        // measurement is a colour nothing would ever warn about.
        expect(pairs).toHaveLength(17);
        expect(new Set(pairs.map((p) => p.name)).size).toBe(17);
        for (const p of pairs) {
          expect(p.ratio).toBeGreaterThanOrEqual(1);
          expect(p.ratio).toBeLessThanOrEqual(21);
        }
      }
    }
  });

  it("the_high_contrast_palette_earns_its_name_under_both_chromes_and_not_only_one", () => {
    // Spec 20.12 asks for the high-contrast theme "measured rather than eyeballed".
    // After the chrome split it is a *palette* rather than a theme, so what its name
    // claims is a claim about the sixteen slots — and the claim above was checked
    // against Graphite alone. The two wells are one step apart — Graphite's is the
    // lighter since the redesign lifted it — and a palette that led on one and not the
    // other would be a name that is true half the time.
    const contrast = PALETTES.find((p) => p.id === "tervin-contrast")!;
    for (const chrome of CHROMES) {
      const best = Math.max(...PALETTES.map((p) => weakestSlot(p, chrome)));
      expect(weakestSlot(contrast, chrome), `on the ${chrome.id} well`).toBe(best);
    }

    // And the numbers the name is worth, written out rather than left as "the best of
    // fifteen" — which is a ranking and would still hold if every palette got worse.
    // Its weakest slot is above AA on both wells, which no other palette manages, and
    // its own text is white.
    expect(weakestSlot(contrast, findChrome("graphite"))).toBeCloseTo(5.96, 2);
    expect(weakestSlot(contrast, findChrome("paper"))).toBeCloseTo(6.14, 2);
    for (const chrome of CHROMES) {
      expect(weakestSlot(contrast, chrome)).toBeGreaterThanOrEqual(WCAG.aa);
    }

    // The note is a claim in words and this is the sentence it is allowed to make.
    // "Meets WCAG AAA for body text" used to sit here and was a claim about the chrome,
    // which the palette does not own; anything naming a level has to be measured, and
    // the wording below names a comparison this test performs.
    expect(contrast.note).toBe("The widest separation between slots of the fifteen.");
  });

  it("a_pair_carries_the_colours_it_measured_so_a_warning_can_show_them", () => {
    const graphite = findChrome("graphite");
    const ink = chromeContrast(graphite).find((p) => p.name === "ink on panel")!;
    expect(ink.foreground).toBe(graphite.tokens.ink);
    expect(ink.background).toBe(graphite.tokens.panel);
    expect(ink.ratio).toBeCloseTo(17.67, 2);

    const dark = PALETTES.find((p) => p.id === "tervin-dark")!;
    const cyan = paletteContrast(dark, graphite).find((p) => p.name === "ansi cyan on the well")!;
    expect(cyan.foreground).toBe(dark.ansi.cyan);
    // The background is the *chrome's*, which is the split's one visible consequence
    // here: nothing about the palette decided this number.
    expect(cyan.background).toBe(graphite.tokens.well);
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
    // rather than a colour a program picks, it measures 1.06:1 on the well, and it sits
    // 13° from the accent *because* it is a violet-black drawn to match it.
    //
    // `wellAcc` rather than `acc`, though they currently hold the same hex: the accent
    // that matters here is the one drawn *inside* the well — a focused pane's hairline,
    // the vi cursor — because that is the one sharing a surface with the prompt.
    //
    // Neutrals are excluded too, and by saturation rather than by name: `white`,
    // `brightWhite` and `brightBlack` all carry a violet cast under 0.10 saturation, and
    // a hue angle on a colour that has no hue is a number about rounding error.
    const accent = hueSat(findChrome("graphite").tokens.wellAcc).hue;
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
    const graphite = findChrome("graphite");
    const failed = { ...dark.ansi, blue: "#9065FD" };
    const before = paletteContrast({ ...dark, ansi: failed }, graphite).find(
      (p) => p.name === "ansi blue on the well",
    )!;
    // Legible, and over the AA floor for the large text a terminal draws.
    expect(before.ratio).toBeGreaterThan(WCAG.aaLarge);
    expect(before.ratio).toBeCloseTo(5.0, 2);
    // And indistinguishable from the chrome, which is the thing the ratio cannot say.
    const accent = hueSat(graphite.tokens.wellAcc).hue;
    expect(Math.round(apart(hueSat(failed.blue).hue, accent))).toBe(1);
  });
});

/**
 * Spec 20.12's exit criterion: the chrome's text, measured at the size it is drawn.
 *
 * `chromeContrast` above measures two pairs — `ink` and `muted` on `panel` — and those
 * two were the whole of what this repository knew about its own legibility. They are
 * not the interface. Spec 20.6 moved the section label to the 10.5px rung in the mono
 * face, spec 20.8 repainted the status rail in `panel2`, spec 20.10.6 moved a whole
 * dialog's navigation onto a `panel2` row, and after all of that nothing anywhere had
 * measured a 10.5px label against the surface it now sits on under a light chrome. That
 * pair is 4.58:1 under Paper. It clears AA by eight hundredths, and until this block
 * existed nobody could have said so.
 *
 * **Everything below is derived from `base.css` and `applyChrome`, not written here.**
 * The rungs come from the `--text-*` declarations with aliases followed; the text
 * colours come from every rule in the stylesheet that declares a `color`; the surfaces
 * come from every rule that declares a `background`; and the hex values come from
 * running the shipped `applyChrome` and reading back what it wrote. Only two things are
 * written by hand, and both are things a stylesheet genuinely cannot answer:
 *
 * 1. **Which surface a given ink is drawn on.** A CSS rule says `color: var(--tervin-dim)`
 *    and says nothing at all about the box behind it. So the inks are grouped into four
 *    families, each family naming the surfaces its members can land on, and every colour
 *    the stylesheet draws text in has to be in exactly one — a new one fails the census
 *    until somebody writes down where it goes.
 * 2. **The list of pairs that fall below the threshold.** Enumerated with its ratios, the
 *    way `BELOW_AA_LARGE` above enumerates the palettes', because a threshold quietly
 *    lowered to fit is the failure mode this whole file exists against.
 *
 * **What this slice did with the sixteen below-AA pairs it found: reported them.** It did
 * not re-pick a chrome colour. Three reasons, in the order they matter. `docs/DESIGN.md`
 * already states the rule — *contrast is measured and reported, never enforced* — and it
 * would be an odd reading of that to have the measurement's first act be an enforcement.
 * The values are Paper Chrome's own, pinned into `ChromeTokens` by spec 20.4 from the
 * design brief, and a slice whose job is to measure does not get to overrule the brief on
 * the strength of the number it just produced. And the fix is not small: `dim` is what
 * every timestamp, key cap and placeholder in the product is drawn in, and moving it far
 * enough to clear 4.5:1 is moving it to within a step of `muted`, which is a design
 * decision about whether the chrome has three greys or two. What this file can do — and
 * now does — is make the number impossible to lose.
 */
describe("the chrome's text at the size it is drawn", () => {
  const DESIGN = new URL("./", import.meta.url).pathname;

  /**
   * Comments blanked rather than stripped, so a reported line number still points at
   * the line the reader opens. `base.css` carries a paragraph above nearly every rule
   * and several of them quote a declaration; a scan that read comments would measure
   * the prose about a colour as well as the colour.
   */
  const CSS = readFileSync(join(DESIGN, "base.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    (block) => block.replace(/[^\n]/g, " "),
  );

  /** Every custom property `base.css` declares, by name. */
  const DECLARED = new Map<string, string>(
    [...CSS.matchAll(/^[ \t]*(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);/gm)].map((m) => [
      m[1]!,
      m[2]!.trim(),
    ]),
  );

  /**
   * The pixel value a `--text-*` token holds, following aliases.
   *
   * `--text-tag` is `var(--text-chip)` is `10.5px`. Spec 20.6 wrote the scale that way
   * deliberately — two literals holding one value are what drifted apart the last time —
   * so a scan that stopped at the first `var()` would report the tag rung as unmeasurable
   * and quietly leave the smallest type in the product out of the table.
   */
  function resolvePx(value: string, depth = 0): number | null {
    if (depth > 8) return null;
    const literal = /^(\d+(?:\.\d+)?)px$/.exec(value.trim());
    if (literal) return Number(literal[1]);
    const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value.trim());
    const next = alias ? DECLARED.get(alias[1]!) : undefined;
    return next === undefined ? null : resolvePx(next, depth + 1);
  }

  /** Every rule in the stylesheet, as a selector and a body. */
  const RULES = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1]!.trim().replace(/\s+/g, " "),
    body: m[2]!,
  }));

  /** `var(--tervin-x)` as `--tervin-x`, or null for anything that is not one. */
  function token(value: string): string | null {
    return /^var\(\s*(--tervin-[\w-]+)\s*\)$/.exec(value.trim())?.[1] ?? null;
  }

  /**
   * Every chrome's custom properties, by running the shipped `applyChrome`.
   *
   * A recording object rather than a real element, and that is the point: the mapping
   * from a design name to a CSS property name lives in exactly one place — the body of
   * `applyChrome` — and a table copied out of it here would be a second copy that could
   * disagree with the first. Running the function records what it actually writes. The
   * two non-property assignments it makes at the end (`dataset.appearance` and
   * `style.colorScheme`) land on the recorder harmlessly and are not colours.
   */
  function propertiesOf(chrome: ChromeTheme): Map<string, string> {
    const written = new Map<string, string>();
    const recorder = {
      style: { setProperty: (k: string, v: string) => void written.set(k, v) },
      dataset: {} as Record<string, string>,
      // `applyChrome` also sets the `dark` class (spec 048); a recorder has no classes to set.
      classList: { toggle: () => false },
    };
    applyChrome(chrome, recorder as unknown as HTMLElement);
    return written;
  }

  const PROPERTIES = new Map(CHROMES.map((c) => [c.id, propertiesOf(c)]));

  /** The hex a property holds under one chrome, or a failure naming the property. */
  function colourOf(chrome: ChromeTheme, property: string): string {
    const value = PROPERTIES.get(chrome.id)!.get(property);
    if (value === undefined) {
      throw new Error(`${chrome.id} writes no ${property}; applyChrome is the authority`);
    }
    return value;
  }

  /**
   * The type scale as `base.css` declares it, smallest last.
   *
   * Pinned as a whole rather than one rung at a time: a ninth rung is exactly the kind
   * of arrival this slice's measurement has to see, because a new size is a new place
   * for a colour to be too small to read at.
   */
  const SCALE: Record<string, number> = {
    // The redesign's surface title, and the tenth name on this scale. It is the largest
    // rung the product draws and it changes nothing below: 22px at 600 is still under
    // WCAG's large-text allowance in both of its forms, which the test after next
    // derives rather than assumes, so every colour here is still held to 4.5:1. That
    // holds at 600 as well as at the 500 it shipped at: the bold form of the allowance
    // starts at 18.66px and this is above it either way, so the weight moves nothing here.
    "--text-surface": 22,
    "--text-section": 17,
    "--text-title": 16,
    "--text-subsection": 15,
    "--text-body": 14,
    "--text-control": 12.5,
    "--text-secondary": 12,
    "--text-meta": 11.5,
    "--text-chip": 10.5,
    // An alias of `--text-chip`, and in the table under its own name because it is the
    // rung `.tag` reads: the smallest type the product draws, which is the rung the exit
    // criterion is pointed at. `.nav-badge` read it too until the rule went with the dock.
    "--text-tag": 10.5,
  };

  /** The smallest rung, which is the one every unsized colour rule is judged at. */
  const FLOOR = Math.min(...Object.values(SCALE));

  it("the_type_scale_this_is_measured_against_is_the_one_base_css_declares", () => {
    const declared: Record<string, number> = {};
    for (const [name, value] of DECLARED) {
      if (!name.startsWith("--text-")) continue;
      const px = resolvePx(value);
      if (px !== null) declared[name] = px;
    }
    expect(declared).toEqual(SCALE);
    // `type-floor.test.ts` owns the floor as a rule about call sites. It is repeated
    // here as a number because every ratio below is measured at it: if the floor moved
    // down, every unsized colour rule in the product would be judged at the wrong size.
    expect(FLOOR).toBe(10.5);
  });

  it("no_rung_on_this_scale_reaches_wcags_large_text_allowance_so_one_threshold_covers_all_of_them", () => {
    // The reason the table below carries one threshold rather than one per rung, and it
    // is derived rather than assumed. WCAG relaxes 4.5:1 to 3:1 at 24px, or at 18.67px
    // when the weight is bold. Every rung is under 24, so at the weights this product
    // draws them every text colour in the chrome is held to 4.5:1.
    for (const [name, px] of Object.entries(SCALE)) {
      expect(requiredRatio(px), `${name} at ${px}px`).toBe(WCAG.aa);
    }

    // **One rung is over the bold bar and it is not drawn bold, so the exemption is tied
    // to the declaration rather than to a sentence.** This used to assert that the whole
    // scale stayed under 4.5:1 even if somebody set all of it in bold, which was true
    // while the top rung was the 18px section. The redesign's 23px surface title is over
    // 18.67, so bold *would* reach the large-text allowance — and it is set at 500, which
    // is not bold, in one rule. Asserting the weight is a stronger claim than the
    // hypothetical it replaces: it fails if somebody moves `.surface-title` to 700, which
    // is the change that would actually let a colour under 4.5:1 onto this rung.
    const BOLD_BAR = 18.67;
    for (const [name, px] of Object.entries(SCALE)) {
      if (px < BOLD_BAR) {
        expect(requiredRatio(px, 700), `${name} at ${px}px bold`).toBe(WCAG.aa);
      }
    }

    const overTheBar = Object.entries(SCALE).filter(([, px]) => px >= BOLD_BAR);
    expect(overTheBar.map(([name]) => name)).toEqual(["--text-surface"]);
    const weight = /\n\.surface-title\s*\{[^}]*font-weight:\s*(\d+)/.exec(CSS);
    expect(weight, "base.css declares no font-weight on .surface-title").not.toBeNull();
    expect(Number(weight![1]), ".surface-title is drawn bold, which reaches WCAG's large-text allowance")
      .toBeLessThan(700);

    // The rule itself exercised at both of its edges, so a green run above is a fact
    // about the scale rather than about a function that always answers 4.5.
    expect(requiredRatio(24)).toBe(WCAG.aaLarge);
    expect(requiredRatio(23.99)).toBe(WCAG.aa);
    expect(requiredRatio(18.67, 700)).toBe(WCAG.aaLarge);
    expect(requiredRatio(18.67, 600)).toBe(WCAG.aa);
    expect(requiredRatio(18.66, 700)).toBe(WCAG.aa);
  });

  /**
   * The three families, and the surfaces each one's inks can land on.
   *
   * This is the one thing here a stylesheet cannot answer, so it is written down with
   * its reasoning rather than derived from something that does not know it. The
   * alternative — measuring every ink against every surface — reports `accent-ink` on
   * `panel` at 1.1:1, which is not a defect but the definition of the token: it is the
   * hole in a filled button and drawing it anywhere else would be the bug.
   */
  const FAMILIES: Array<{
    name: string;
    why: string;
    inks: string[];
    surfaces: string[];
  }> = [
    {
      name: "the chrome",
      why:
        "Every surface any chrome paints behind ordinary interface text. A panel, " +
        "the page under it, the raised rail and rows, a dialog's card, a hovered Block.",
      inks: [
        "--tervin-ink",
        "--tervin-ink-2",
        "--tervin-muted",
        "--tervin-dim",
        "--tervin-accent",
        "--tervin-accent-hi",
        "--tervin-green",
        "--tervin-red",
        "--tervin-amber",
      ],
      surfaces: [
        "--tervin-bg",
        "--tervin-panel",
        "--tervin-raised",
        "--tervin-overlay",
        "--tervin-block-hover",
      ],
    },
    {
      name: "the accent",
      why:
        "`accent-ink` is text drawn *on* the accent — the label of a filled primary " +
        "button, and the only place it appears. Measuring it on a panel would report " +
        "the token's own definition as a fault. The second surface is the hover, and " +
        "it is `accent-fill-hover` rather than `accent-hi` because those parted: a " +
        "fill under a light label darkens where accent text lifts, and while one token " +
        "did both this pair measured 3.07:1.",
      inks: ["--tervin-accent-ink"],
      surfaces: ["--tervin-accent", "--tervin-accent-fill-hover"],
    },
    {
      name: "the role tile",
      why:
        "One ink on five grounds, and both halves are the role's rather than the " +
        "chrome's. A role tile is filled with the role's own colour and the glyph is " +
        "drawn on it in `--tervin-role-ink`, so neither side of this pair moves when a " +
        "chrome does — which is why the ink lives beside the five colours in " +
        "`ROLE_COLOURS` and reads the same under all three.\n\n" +
        "It was `--tervin-well` and that cleared too, but a ground used as an ink is a " +
        "coupling nobody could have stated: the glyph would have changed colour whenever " +
        "a well moved, and on a Block card it would have followed the alt-screen swap. " +
        "`--tervin-accent-ink` is the other candidate and is worse — white under " +
        "Graphite and Paper, about 1.7:1 on the coder's cyan.\n\n" +
        "A glyph is a graphic, so 1.4.11's 3:1 is the floor rather than 4.5. The " +
        "narrowest of the five is the reviewer's violet at 4.65, which clears the " +
        "stricter one anyway.",
      inks: ["--tervin-role-ink"],
      surfaces: [
        "--tervin-role-planner",
        "--tervin-role-coder",
        "--tervin-role-tester",
        "--tervin-role-reviewer",
        "--tervin-role-custom",
      ],
    },
    {
      name: "the well",
      why:
        "The well's interior is the same graphite under every chrome, which is spec " +
        "20.5's rule and what makes a screenshot of output one artefact rather than " +
        "two. `design/well.test.ts` refuses a chrome colour inside a `.well-strip`, so " +
        "these inks and those surfaces genuinely never meet the set above.\n\n" +
        "The four state inks and `well-muted` arrived with the v3 Block card, which " +
        "draws the design's header: the duration a rung under `ink-2`, the per-row time " +
        "on that same rung, and the state word in the state's own colour. The chevron was " +
        "a third reader of `well-muted` until the collapse was deleted on 2026-09-20 " +
        "(R17). `--tervin-well` is here " +
        "as an ink as well as a ground, and that is the one entry worth pausing on: the " +
        "role tile is filled with the role's colour and its glyph is punched out of it, " +
        "so what reads as ink is the ground showing through a hole. Measured, because a " +
        "glyph on a role tile is measured in the role-tile family below rather than " +
        "here, because its ink and its grounds are both the role's.\n\n" +
        "The state word is *not* a sixth ink here. It is drawn in " +
        "`var(--block-card-status)`, a local property the card sets per status, so what " +
        "this scan sees is that name and not the four tokens behind it. " +
        "`the_state_word_measures_against_the_card_under_every_status` below is where " +
        "those four are measured.",
      inks: [
        "--tervin-well-ink",
        "--tervin-well-ink-2",
        "--tervin-well-muted",
        "--tervin-well-accent",
      ],
      surfaces: [
        "--tervin-well",
        "--tervin-well-alt",
        "--tervin-well-raised",
        // The Block card, phase 2d. A fourth ground rather than a variant of the well:
        // the card's header draws the command in `well-ink` and the state word beside
        // it, so it is a surface with text on it and is measured like the other three.
        "--tervin-well-card",
      ],
    },
  ];

  /** Every colour `base.css` draws text in, with the smallest rung it draws it at. */
  function textColours(): Map<string, { px: number; where: string }> {
    const found = new Map<string, { px: number; where: string }>();
    for (const rule of RULES) {
      const declared = /(?:^|[;\s])color:\s*([^;]+)/.exec(rule.body)?.[1];
      if (declared === undefined) continue;
      const ink = token(declared);
      if (ink === null) continue;
      const size = /font-size:\s*([^;]+)/.exec(rule.body)?.[1];
      // A rule that sets a colour and no size inherits whatever size it lands in, so it
      // is judged at the floor — the worst case, and the only honest one. `.tone-amber`
      // is applied to a `<dd>` at 11.5 in one place and could be applied to a `.tag` at
      // 10.5 in the next, and neither the rule nor this scan can tell which.
      const px = (size === undefined ? null : resolvePx(size)) ?? FLOOR;
      const previous = found.get(ink);
      if (previous === undefined || px < previous.px) {
        found.set(ink, { px, where: rule.selector });
      }
    }
    return found;
  }

  const TEXT_COLOURS = textColours();

  it("every_colour_the_stylesheet_draws_text_in_belongs_to_exactly_one_family", () => {
    // The census that makes the measurement complete. A new `color:` rule naming a
    // token nobody has placed fails here rather than being silently unmeasured, which
    // is the failure this file could otherwise have: a table that looks exhaustive and
    // is a subset.
    const placed = FAMILIES.flatMap((f) => f.inks);
    expect(placed.length, "an ink is in two families").toBe(new Set(placed).size);
    expect([...TEXT_COLOURS.keys()].sort()).toEqual([...placed].sort());
  });

  it("the_only_text_colour_base_css_writes_outside_the_token_set_is_an_inherit", () => {
    // The other half of the census, from the direction a hardcoded colour would arrive
    // from. Three rules write a `color` that is not a token and none of them names a
    // colour at all: `button` resets the user agent's; `.bar-link` is the status bar's
    // field that is also a route, so the word keeps the tone of the state it is saying and
    // takes its ink from the element; and `.block-card-state` is the Block card's state
    // word, drawn in `--block-card-status`, the local property the card sets per status.
    //
    // **A local property is not an escape from the census, and this is where that is
    // enforced.** The four tokens behind that name are measured against the card by
    // `the_state_word_measures_against_the_card_under_every_status` below, so the pair a
    // reader actually sees has a number. A literal here would be a colour no chrome owns
    // and no measurement could reach, which is the thing this test exists to catch.
    const outside: string[] = [];
    for (const rule of RULES) {
      const declared = /(?:^|[;\s])color:\s*([^;]+)/.exec(rule.body)?.[1];
      if (declared !== undefined && token(declared) === null) {
        outside.push(`${rule.selector} { color: ${declared.trim()} }`);
      }
    }
    expect(outside.sort()).toEqual([
      ".bar-link { color: inherit }",
      ".block-card-state { color: var(--block-card-status) }",
      "button { color: inherit }",
    ]);
  });

  it("the_state_word_measures_against_the_card_under_every_status", () => {
    // The four colours `--block-card-status` can hold, on the ground it is drawn on. The
    // test above lets that local property through the census on the condition that this
    // one exists: a name the scanner cannot follow is only acceptable while something
    // follows it by hand.
    //
    // 10.5px, the chip rung the word is set at, so 4.5 is the floor. The word is also the
    // statement of the state rather than the colour beside it — `.block-card-state` draws
    // the text — so this is not colour carrying a fact on its own.
    const measured = CHROMES.flatMap((chrome) =>
      (["wellRunning", "wellGreen", "wellRed", "wellAmber"] as const).map((ink) => ({
        name: `${chrome.id} ${ink}`,
        ratio: contrastRatio(chrome.tokens[ink], chrome.tokens.wellCard),
      })),
    );
    for (const { name, ratio } of measured) {
      expect(`${name} ${ratio >= WCAG.aa}`).toBe(`${name} true`);
    }
    // The narrowest is red, and it is the same under every chrome because the well's
    // interior does not move between them.
    expect(Math.min(...measured.map((m) => m.ratio))).toBeCloseTo(6.53, 2);
  });

  it("every_surface_the_stylesheet_paints_is_measured_or_says_why_no_text_sits_on_it", () => {
    /**
     * Backgrounds `base.css` paints that carry no text, each with the reason. Written
     * out rather than filtered by a pattern, because "this box has no text in it" is a
     * fact about what the product draws and a filter would only be a guess with a
     * regular expression in front of it.
     */
    const NO_TEXT_SITS_ON: Record<string, string> = {
      "--tervin-line": "the scrollbar thumb, which is a bar",
      "--tervin-muted": "the scrollbar thumb on hover, and the fill of a 7px `.dot`",
      "--tervin-green": "a `.dot`, 7px, beside the word that says the state",
      "--tervin-amber": "a `.dot`, as above",
      "--tervin-red": "a `.dot`, as above",
      "--tervin-well-ink-2": "a `.dot` inside a well strip",
      "--tervin-well-amber": "a `.dot` inside a well strip, and a Block card's accent bar",
      // The Block card's three other state colours. Each paints a 6px dot beside the word
      // that says the state, and a 3px bar down the side of the Block. Neither carries
      // text, and `--tervin-well-accent` is measured as an *ink* in the well family above,
      // which is a different question about the same token.
      "--tervin-well-accent": "a `.dot` and a Block card's 3px accent bar",
      "--tervin-well-green": "a `.dot` and a Block card's accent bar, beside the word",
      "--tervin-well-red": "a `.dot` and a Block card's accent bar, beside the word",
      "--tervin-hairline":
        "a rule rather than a surface: the divider inside the repo and model chips, " +
        "the one between the dock's surfaces and Settings, and the 2px seam beside a " +
        "run that is not running",
      // It joined this list when `.overlay-scrim` stopped writing its own literal and
      // started reading the chrome's token, which is the first time a scrim has been
      // visible to this scan at all. Nothing is drawn on it by construction: the wash is
      // full-bleed and the dialog is a card above it, so every string in a modal is
      // measured against `--tervin-overlay` instead.
      "--tervin-scrim": "the wash under a dialog, which the dialog's card sits above",
    };

    const painted = new Set<string>();
    for (const rule of RULES) {
      for (const m of rule.body.matchAll(/background(?:-color)?:\s*([^;]+)/g)) {
        const surface = token(m[1]!);
        if (surface !== null) painted.add(surface);
      }
    }

    const measured = new Set(FAMILIES.flatMap((f) => f.surfaces));
    const unaccounted = [...painted].filter(
      (s) => !measured.has(s) && !(s in NO_TEXT_SITS_ON),
    );
    expect(unaccounted.sort()).toEqual([]);

    // And nothing in the excuse list has quietly become a text surface, which is the
    // way this table goes stale: a `.dot` grows a count inside it and the entry stays.
    for (const surface of Object.keys(NO_TEXT_SITS_ON)) {
      expect(measured.has(surface), `${surface} is both measured and excused`).toBe(false);
    }
  });

  /**
   * The worst ratio each text colour reaches under each chrome, at the size it is drawn.
   *
   * The worst rather than every combination, because the worst is what bounds the rest:
   * a colour that clears AA on the surface it reads weakest against clears it on all of
   * them. The surface that produces it is in the message when one of these fails, so a
   * broken number still names the pair to open.
   *
   * The three columns are not variations on one number. The weakest ground is whichever
   * surface sits closest in luminance to the ink, and under each chrome that is a
   * different one: `overlay` under Graphite and `panel` under Glow, the *lightest*
   * thing each dark chrome paints, and `raised` under Paper, the *darkest*. That inversion is
   * the chrome split doing what it was built to do, and it is why nothing here derives one
   * chrome's floor from another's.
   *
   * **Glow's weakest ground moved from `block-hover` to `panel` when the panel took the
   * mockup's own fill**, `rgba(23,25,34,0.82)` in place of the written spec's
   * `rgba(18,19,26,0.72)`. Every number in this column went down by about two tenths for
   * that one reason, and the pairs to read it against are all in `BELOW_AA` below.
   *
   * **Glow's column is the quietest of the three, and three of its own inks are under
   * AA.** `dim` reaches only 3.42 on the surface it reads weakest against, where the flat
   * chromes reach 4.59 and 4.71; the accent at 4.14 does not clear it either; and
   * `accent-ink`, a primary button's label, is 3.88 on the hover fill. `muted` used to be
   * a fourth and is not: it was the design's `#7C7E8C` at 4.36, and the v3 fidelity pass
   * moved the ink two steps rather than ship the design's own miss on the one colour whose
   * job is a ratio. A fourth entry in this column is under AA and is not Glow's:
   * `--tervin-well-accent` at 4.34 is the well's interior, one pinned set shared by all
   * three chromes, so it reads the same everywhere. That is a finding rather than a fix:
   * the design pins `ink`, `ink2` and `muted`, this file measures them, and `BELOW_AA` at
   * the foot of this block enumerates every pair with its number.
   */
  const WORST: Record<string, { glow: number; graphite: number; paper: number }> = {
    "--tervin-ink": { glow: 15.8, graphite: 16.73, paper: 16.97 },
    "--tervin-ink-2": { glow: 9.07, graphite: 10.82, paper: 10.04 },
    // The narrowest `muted` of the three, and the number that decided Glow's `panel2`.
    // Still narrow: this ink is a step quieter than either flat chrome's secondary, so on
    // a surface a rung above the page it has very little room. On the opaque form of the
    // design's own glass it is 4.48 and misses AA; on the composited glass a reader
    // actually receives it is 4.60 and clears; on the recess this chrome paints the rail
    // with it is 4.88. The opaque reading is this column's number because this table
    // measures tokens, and the composited one is what `CHROME_FLOORS` gates on.
    //
    // It was 4.36 on the design's own `#7C7E8C`, which missed on every one of the three.
    "--tervin-muted": { glow: 4.48, graphite: 5.6, paper: 5.4 },
    "--tervin-dim": { glow: 3.42, graphite: 4.71, paper: 4.59 },
    // The violet's cost, and the only entry in this table that went *down* far enough to
    // change which side of a threshold it is on. `#6E7BFF` measured 5.20 under Graphite;
    // `#625CFF` measures 3.93, because the hue is reached by taking the green channel
    // from 123 to 92 and green carries 0.7152 of relative luminance. Paper's went the
    // other way — 5.29 to 6.52 — because a light chrome takes the accent toward black and
    // the violet starts darker.
    "--tervin-accent": { glow: 4.14, graphite: 3.93, paper: 6.52 },
    "--tervin-accent-hi": { glow: 6.44, graphite: 5.99, paper: 8.31 },
    "--tervin-green": { glow: 10.05, graphite: 10.54, paper: 4.92 },
    "--tervin-red": { glow: 6.07, graphite: 6.21, paper: 4.99 },
    "--tervin-amber": { glow: 9.93, graphite: 8.62, paper: 2.83 },
    // A primary button's label, drawn as the hole in the accent's fill. It moves with the
    // accent under Graphite and Paper in opposite directions: 5.66 to 4.28 under Graphite,
    // 5.57 to 6.86 under Paper. Glow's is the near-black page, which is the reading
    // Graphite had to give up: it clears AA on the resting fill and misses on the hover
    // fill at 3.88, and that one pair is enumerated in `BELOW_AA` below.
    "--tervin-accent-ink": { glow: 3.88, graphite: 4.67, paper: 6.86 },
    // The three that are the same under every chrome by construction: the well's
    // interior is one pinned set, and the surface that produces the worst of them is
    // `--tervin-well-raised`, which is that set's own. Whichever well is under it, the bar
    // is the harder ground.
    "--tervin-well-ink": { glow: 16.73, graphite: 16.73, paper: 16.73 },
    "--tervin-well-ink-2": { glow: 10.82, graphite: 10.82, paper: 10.82 },
    // The design's own `--mut`, and the well is where that hex belongs: on the chrome's
    // panel `#7C7E8C` measures 4.4752 and misses AA, which is why `ChromeTokens.muted` is
    // two steps brighter, and here it clears on every ground because the well is darker
    // than the chrome around it. The narrowest is the raised bar.
    "--tervin-well-muted": { glow: 4.57, graphite: 4.57, paper: 4.57 },
    // The glyph punched out of a filled role tile, measured on the five role colours
    // rather than on a well: see the role-tile family above. The narrowest is the
    // planner's violet, and a glyph is a graphic, so 3:1 is its floor.
    // The same under all three, and that is the point rather than a coincidence: the ink
    // and the five grounds are all `ROLE_COLOURS`, so no chrome can move this pair. It
    // read 4.55/4.55/4.67 while the ink was `--tervin-well`, and the spread was the well
    // varying underneath a mark that had nothing to do with it.
    "--tervin-role-ink": { glow: 4.65, graphite: 4.65, paper: 4.65 },
    // `WELL_INTERIOR.wellAcc` is Glow's own `#8B5CF6` since the v3 fidelity pass, and no
    // longer `BRAND.accent`'s `#625CFF` — a violet no chrome wrote, which measured 3.93
    // here and dragged six more pairs under AA on the ordinary and alternate wells. Those
    // six now clear and have left `BELOW_AA`. Arrives three times because the well's
    // interior is one set shared by every chrome.
    "--tervin-well-accent": { glow: 4.34, graphite: 4.34, paper: 4.34 },
  };

  /** Every (ink, surface) pair one family puts together, measured under one chrome. */
  function familyPairs(chrome: ChromeTheme): Array<{
    ink: string;
    surface: string;
    px: number;
    ratio: number;
  }> {
    const out = [];
    for (const family of FAMILIES) {
      for (const ink of family.inks) {
        const px = TEXT_COLOURS.get(ink)!.px;
        for (const surface of family.surfaces) {
          out.push({
            ink,
            surface,
            px,
            ratio: contrastRatio(colourOf(chrome, ink), colourOf(chrome, surface)),
          });
        }
      }
    }
    return out;
  }

  for (const chrome of CHROMES) {
    it(`${chrome.id}_measures_what_the_table_says_for_every_colour_it_draws_text_in`, () => {
      for (const [ink, floors] of Object.entries(WORST)) {
        const pairs = familyPairs(chrome).filter((p) => p.ink === ink);
        const worst = pairs.reduce((a, b) => (b.ratio < a.ratio ? b : a));
        expect(
          worst.ratio,
          `${ink} on ${worst.surface} under ${chrome.id}, at ${worst.px}px`,
        ).toBeCloseTo(floors[chrome.id as keyof typeof floors], 1);
      }
      // The table covers the census, so a new ink cannot land unmeasured on this side
      // either.
      expect(Object.keys(WORST).sort()).toEqual([...TEXT_COLOURS.keys()].sort());
    });
  }

  it("the_ten_and_a_half_pixel_section_label_on_the_raised_surface_is_the_narrowest_pair_that_clears_AA", () => {
    // The pair spec 20.12's exit criterion names, measured rather than described.
    // `.label` is `--tervin-muted` at `--text-chip`; `--tervin-raised` is Paper Chrome's
    // `panel2`, which is the status rail, a hovered row and the whole left rail of the
    // Settings dialog. Both halves are read out of the stylesheet so that moving either
    // one moves this number.
    const label = RULES.find((r) => r.selector === ".label")!;
    expect(resolvePx(/font-size:\s*([^;]+)/.exec(label.body)![1]!)).toBe(10.5);
    const ink = token(/(?:^|[;\s])color:\s*([^;]+)/.exec(label.body)![1]!)!;
    expect(ink).toBe("--tervin-muted");

    const measured = CHROMES.map((c) => ({
      chrome: c.id,
      ratio: contrastRatio(colourOf(c, ink), colourOf(c, "--tervin-raised")),
    }));
    expect(measured.map((m) => `${m.chrome} ${m.ratio.toFixed(2)}`)).toEqual([
      "glow 4.88",
      "graphite 6.03",
      "paper 5.40",
    ]);

    // AA at 10.5px, because nothing on this scale is large text.
    //
    // **This block used to record a near miss, then the opposite, and now records a near
    // miss again under a different chrome.** Paper Chrome's `muted` was `#5F6B66` and the
    // narrowest pair on the whole scale cleared AA by 0.08, about two 8-bit steps of
    // lightness. The redesign's `#63636E` cleared by 0.90 and the graphite side by 1.53,
    // and the margin stopped being the interesting fact. Glow's `#7C7E8C` on `#0E0F16`
    // clears by 0.25, which is the narrowest this pair has been since it was first
    // measured, and the ink is the design's own rather than one this repository chose.
    //
    // The pair is worth keeping because the narrowest pair on the scale is the one that
    // goes under first, and it is now a quarter of a point from doing so. What that buys
    // is written in `themes.ts` beside Glow's `panel2`: the obvious value for that grey
    // took this to 4.36 and under AA, and it was rejected for a different reason.
    for (const m of measured) {
      expect(m.ratio, `${m.chrome}`).toBeGreaterThanOrEqual(requiredRatio(10.5));
    }
    expect(Math.min(...measured.map((m) => m.ratio))).toBeCloseTo(4.88, 2);
  });

  /**
   * Every chrome text pair below the ratio its size requires, as
   * `ink on surface under chrome`, with the measurement.
   *
   * **Thirty-two, in six groups by ink, and the groups are the finding rather than the
   * list.** Twelve are Glow's, seven Graphite's and seven Paper's. The counts and the
   * split are asserted against the array in the test below, because this paragraph is
   * exactly the kind that goes quietly wrong: it read "twenty-seven, in four groups" over
   * a sixteen-entry list for a whole release, describing a `dim` census that had since
   * been fixed and a `green` pair that had left, and nothing failed.
   *
   * **`--tervin-muted`, one entry, Glow only, at 4.48.** The sixth group, and the newest:
   * it arrived when `panel` took the mockup's `rgba(23,25,34,0.82)` in place of the
   * written spec's darker `rgba(18,19,26,0.72)`, which was a fill a reader could not tell
   * from the page.
   *
   * **This entry is the opaque reading only, and the pair a reader receives now clears.**
   * On the design's own `#7C7E8C` it was 4.36 opaque and 4.47 composited and both missed;
   * the ink moved two steps per channel to `#7E808E`, which is 4.48 opaque and 4.60
   * composited. The composited number is the one `CHROME_FLOORS` gates on, because a
   * panel carrying an alpha shows the reader the glass and not the token. The opaque
   * reading stays listed here so that a number which misses is findable from
   * `ChromeTokens`, where somebody reads the hex.
   *
   * **`--tervin-accent` as text, eight entries, 3.93 to 4.48.** Five under Graphite and
   * three under Glow, on the chrome surfaces a link, `.tone-teal` or a focus ring's own
   * colour lands on. Graphite's arrived when the brand moved from `#6E7BFF` to `#625CFF`,
   * which cost 1.27 of ratio because violet is reached from indigo by dropping the green
   * channel and green carries 0.7152 of relative luminance. Glow's violet is the
   * gradient's second stop and the design's own value, and it lands in the same band.
   * Under Paper the same move went the other way, 5.29 to 6.52, so no Paper entry arrived.
   *
   * **`--tervin-well-accent`, six entries, two under each chrome, 4.34 to 4.37.** Not two
   * separate findings: `WELL_INTERIOR` pins one set of colours for every chrome, so the
   * accent inside the well produces the same two misses three times over. That is what a
   * shared well interior costs.
   *
   * **It was twelve entries at 3.93 to 4.36, and half of them left when the token stopped
   * being `BRAND.accent`.** `#625CFF` was a violet no chrome wrote — not Glow's `#8B5CF6`,
   * not Graphite's, not Paper's — and it was the worst-contrast ink in the well. On the
   * ordinary well and the alternate well it missed under every chrome; on Glow's own
   * accent it clears both. What still misses is the Block card at 4.37 and the raised bar
   * at 4.34, the two grounds nearest the accent's own lightness. What is *not* affected is
   * the state word on a card: it is `--tervin-well-ink` at 15.85 there, and the accent is
   * the dot beside it, which is a mark and clears 1.4.11's 3:1.
   *
   * **A running Block's bar is not in this group at all.** It is `--tervin-well-running`,
   * the design's `#22D3EE`, which measures 10.25 on the card — and which could not be
   * `wellAcc` because it sits three degrees from the palette's `brightCyan`. See
   * `no_slot_a_program_can_pick_is_painted_the_hue_of_the_chrome_around_it` above.
   *
   * **`--tervin-dim`, five entries, Glow only, 3.55 to 3.83.** The ink every timestamp,
   * key cap, placeholder and directory prefix is drawn in, at 10.5px in `kbd`, which is the
   * worst combination of a low ratio and a small size the product has under any chrome.
   * `.nav-badge` was the second rule at that size and went with the footer dock, which
   * moves nothing here: `kbd` still draws this ink at the floor. The design gives three inks and the product needs four,
   * so Glow's `dim` is a grey chosen in `themes.ts` a step below the design's `muted` and
   * it recedes further than WCAG allows text to. The flat chromes are **not** here: their
   * `dim` was `#5E5E6A` and `#93939F` and sat under AA until both moved to `#80808B` and
   * `#6E6E79`, and the two now measure 4.71 and 4.59 on their worst surface, which the
   * `WORST` table above asserts. What they read before that move is not printed here: the
   * colours are gone, so nothing in this file can measure the claim, and a ratio nobody
   * can re-derive from the tree is the shape of number this file exists to refuse.
   *
   * **`--tervin-amber`, five entries, Paper only, 2.83 to 3.11.** `#B98A3A` on a light
   * page, and the only group here under AA *large* as well. The reader who cares is
   * `.tone-amber`, every amber sentence in the product; `.chip-waiting` used to be the
   * pair that mattered, was moved on to the amber block instead, and then left the tree
   * altogether with the v3 cluster. Under Graphite the same token measures 9.28. There is a dark amber
   * in the chrome already, `--tervin-amber-ink` at 6.69 on its own block, which is what a
   * fix would reach for; that is a decision for whoever owns the state colours.
   *
   * **`--tervin-accent-ink` on `--tervin-accent-fill-hover` under Glow, one entry at
   * 3.88.** A primary button's own label on the fill it is drawn on, and the only entry
   * here that is new to this product rather than a third copy of something. Graphite had
   * exactly this miss and fixed it by taking its label white; Glow's label is the
   * near-black page, which is the reading Graphite gave up. It clears AA on the resting
   * fill and misses on the hover, so the miss is a state rather than the control.
   *
   * **Everything here is recorded rather than corrected**, which is `docs/DESIGN.md`'s own
   * rule about contrast applied to the chrome: the values are the design's, they were
   * chosen with this cost visible, and the honest act is to publish the number. What would
   * *not* be honest is raising `requiredRatio` or rounding any of these to 4.5.
   *
   * An entry leaving this list because it was fixed is correct and means deleting a
   * line. An entry arriving is a colour somebody moved.
   */
  const BELOW_AA = [
    "--tervin-accent on --tervin-bg under graphite = 4.28",
    "--tervin-accent on --tervin-block-hover under glow = 4.29",
    "--tervin-accent on --tervin-block-hover under graphite = 4.06",
    "--tervin-accent on --tervin-overlay under glow = 4.48",
    "--tervin-accent on --tervin-overlay under graphite = 3.93",
    "--tervin-accent on --tervin-panel under glow = 4.14",
    "--tervin-accent on --tervin-panel under graphite = 4.15",
    "--tervin-accent on --tervin-raised under graphite = 4.23",
    "--tervin-accent-ink on --tervin-accent-fill-hover under glow = 3.88",
    "--tervin-well-accent on --tervin-well-card under glow = 4.45",
    "--tervin-well-accent on --tervin-well-card under graphite = 4.45",
    "--tervin-well-accent on --tervin-well-card under paper = 4.45",
    "--tervin-well-accent on --tervin-well-raised under glow = 4.34",
    "--tervin-well-accent on --tervin-well-raised under graphite = 4.34",
    "--tervin-well-accent on --tervin-well-raised under paper = 4.34",
    "--tervin-dim on --tervin-bg under glow = 3.83",
    "--tervin-dim on --tervin-block-hover under glow = 3.55",
    "--tervin-dim on --tervin-overlay under glow = 3.70",
    "--tervin-dim on --tervin-panel under glow = 3.42",
    "--tervin-dim on --tervin-raised under glow = 3.73",
    "--tervin-muted on --tervin-panel under glow = 4.48",
    "--tervin-amber on --tervin-bg under paper = 2.98",
    "--tervin-amber on --tervin-block-hover under paper = 2.83",
    "--tervin-amber on --tervin-overlay under paper = 2.91",
    "--tervin-amber on --tervin-panel under paper = 3.11",
    "--tervin-amber on --tervin-raised under paper = 2.83",
  ];

  it("only_the_chrome_text_pairs_named_here_fall_below_the_ratio_their_size_requires", () => {
    // The numbers the docblock above prints, held against the array itself. Without this
    // the prose is the one part of this file nothing checks, and it had already drifted a
    // whole release: "twenty-seven, in four groups" over sixteen entries, naming a census
    // that had been fixed. A count in a comment beside the list it counts is worth an
    // assertion, because the two are edited by different hands at different times.
    expect(BELOW_AA).toHaveLength(26);
    expect(
      CHROMES.map((c) => BELOW_AA.filter((e) => e.includes(` under ${c.id} = `)).length),
      "the per-chrome split the docblock prints",
    ).toEqual([12, 7, 7]);
    const inGroup = (ink: string) => BELOW_AA.filter((e) => e.startsWith(`${ink} on `)).length;
    expect(
      [
        inGroup("--tervin-accent"),
        inGroup("--tervin-well-accent"),
        inGroup("--tervin-dim"),
        inGroup("--tervin-amber"),
        inGroup("--tervin-accent-ink"),
        inGroup("--tervin-muted"),
      ],
      "the six groups the docblock names, in the order it names them",
    ).toEqual([8, 6, 5, 5, 1, 1]);
    // And the six account for the whole list, so a seventh ink could not arrive unnamed
    // while the counts above still added up.
    expect(8 + 6 + 5 + 5 + 1 + 1).toBe(BELOW_AA.length);

    const found: string[] = [];
    for (const chrome of CHROMES) {
      for (const pair of familyPairs(chrome)) {
        if (pair.ratio >= requiredRatio(pair.px)) continue;
        found.push(
          `${pair.ink} on ${pair.surface} under ${chrome.id} = ${pair.ratio.toFixed(2)}`,
        );
      }
    }
    expect(found.sort()).toEqual([...BELOW_AA].sort());
  });

  it("the_one_state_colour_that_is_unreadable_under_a_chrome_is_amber_under_paper", () => {
    // The headline of the list above, asserted on its own so it cannot be lost inside a
    // sorted array of sixteen strings.
    //
    // **The control this named has been fixed twice over, and the finding has not.** It
    // used to be `.chip-waiting`, drawn in `--tervin-amber` at `--text-secondary`: the
    // control the product used to say an agent has stopped and wants an answer, at 2.83
    // under Paper. It was moved on to Paper Chrome's amber *block*, whose ink measures
    // 6.69, and then the v3 cluster replaced the pill with the bell's badge and the rule
    // went out of the sheet.
    //
    // What remains is `.tone-amber`, the utility, which is every other amber sentence in
    // the product and is the same 2.83 wherever it lands on `--tervin-raised`. So the
    // token is still the one state colour that is unreadable under a chrome, and the
    // measurement below is unchanged; the difference is that no single control now
    // carries it as its whole message. Whoever fixes the token: this test is the record
    // of the finding, and `.tone-amber` is the reader to check afterwards.
    const utility = RULES.find((r) => r.selector === ".tone-amber")!;
    expect(token(/(?:^|[;\s])color:\s*([^;]+)/.exec(utility.body)![1]!)).toBe("--tervin-amber");
    // **The half that used to name the pill is an absence now, and it is a wider claim
    // than the one it replaces.** It read the rule and asserted its ink was the block's;
    // with the rule gone there is nothing to read, so what is asserted instead is that
    // *no* rule in this sheet draws `--tervin-amber` on the block's fill. A revert, or a
    // new pending chip written from memory, re-creates the 2.70 the census caught and
    // fails here rather than passing because the selector it was pinned to is not there.
    const onTheBlock = RULES.filter(
      (rule) =>
        token(/background(?:-color)?:\s*([^;]+)/.exec(rule.body)?.[1] ?? "") ===
          "--tervin-amber-bg" &&
        token(/(?:^|[;\s])color:\s*([^;]+)/.exec(rule.body)?.[1] ?? "") === "--tervin-amber",
    );
    expect(
      onTheBlock.map((rule) => rule.selector),
      "a rule draws --tervin-amber on the amber block, which is 2.70 under Paper",
    ).toEqual([]);

    const paper = findChrome("paper");
    const onRail = contrastRatio(
      colourOf(paper, "--tervin-amber"),
      colourOf(paper, "--tervin-raised"),
    );
    expect(onRail).toBeCloseTo(2.83, 2);
    expect(wcagLevel(onRail)).toBe("below AA large");
    // Under Graphite the identical rule measures three times as well, which is what
    // makes this a chrome finding and not a token that was always wrong.
    expect(
      contrastRatio(
        colourOf(findChrome("graphite"), "--tervin-amber"),
        colourOf(findChrome("graphite"), "--tervin-raised"),
      ),
    ).toBeCloseTo(9.28, 2);
  });

  it("the_amber_block_arrived_readable_because_it_was_measured_before_it_was_drawn", () => {
    // **This test did its job and the name now says so.** It was written while
    // `--tervin-amber-bg`, `--tervin-amber-line` and `--tervin-amber-ink` were written
    // by `applyChrome` and read by nothing — measuring the pair years before a surface
    // needed it, so the block could not arrive already unreadable under one chrome the
    // way `--tervin-amber` did.
    //
    // The redesign's pending pill is that surface, and the measurement was waiting for
    // it. The first attempt drew the pill as `--tervin-amber` on `--tervin-amber-bg`,
    // which is 2.70 under Paper, and the family census caught it in the same run; these
    // two numbers are what said which ink the block's fill actually takes.
    //
    // **It is the only measurement of this pair again, and that is why it was kept.** It
    // was kept once because a headline number should not be readable only as one row of a
    // sorted array of fifty-four, while `familyPairs` measured the pair as well. The v3
    // cluster took the pending pill out of the sheet, so nothing in `base.css` draws the
    // block today, the family left the census with it, and this is the whole of what
    // stands between the block and arriving unreadable the next time a surface wants one.
    for (const [chrome, expected] of [
      [findChrome("glow"), 9.65],
      [findChrome("graphite"), 9.76],
      [findChrome("paper"), 6.69],
    ] as const) {
      const ratio = contrastRatio(
        colourOf(chrome, "--tervin-amber-ink"),
        colourOf(chrome, "--tervin-amber-bg"),
      );
      expect(ratio, `the amber block under ${chrome.id}`).toBeCloseTo(expected, 2);
      expect(ratio).toBeGreaterThanOrEqual(requiredRatio(FLOOR));
    }
  });

  it("the_scan_reads_enough_of_the_stylesheet_that_an_empty_walk_cannot_pass", () => {
    // Every assertion above compares derived sets, and two empty sets are equal. A path
    // mistake or a regex that stopped matching would turn this whole block green while
    // measuring nothing at all.
    expect(RULES.length).toBeGreaterThan(120);
    expect(DECLARED.size).toBeGreaterThan(50);
    // 13, and it was 14 while `.chip-waiting` existed: that rule was the only thing in
    // this sheet drawing text on Paper Chrome's amber block, and it left with the v3
    // cluster. The block is still measured, by
    // `the_amber_block_arrived_readable_because_it_was_measured_before_it_was_drawn`,
    // which reads the two tokens directly rather than through a rule.
    expect(TEXT_COLOURS.size).toBe(15);
    for (const chrome of CHROMES) {
      // 56, not 31: the Glow superset added twenty-three properties to every chrome, and
      // the mark's two glow opacities followed it. The pair count did *not* move with it, and
      // that is the interesting half rather than an oversight. `familyPairs` measures
      // what `base.css` actually draws text on, and no rule in the stylesheet reads a
      // glass, a gradient, a glow, a role colour, an elevation or a radius yet: those
      // arrive with the components in `ui/src/design/glow/`. So the two numbers moving
      // apart here is the truthful reading of this commit, and the day a Glow component
      // draws text on a role colour the second number moves and this comment is wrong.
      //
      // `accent-fill-hover` is the exception that proves it, and it is worth a line so
      // the next reader is not confused by a property arriving with no pair behind it.
      // It moved the property count and not the pair count, because it did not join a
      // family: it *replaced* `accent-hi` as the accent family's second surface when a
      // filled button's hover stopped lifting. One surface out, one in.
      //
      // The property count was 54 until `--tervin-mark-glow` and `--tervin-mark-glow-hover`
      // arrived with the two-bar mark. Neither is a colour and neither is drawn on, so the
      // pair count below is unmoved by them, which is the same reading as the paragraph
      // above: a chrome property is not a surface until a rule paints text on it.
      //
      // The pair count is 56, and it was 57: the amber block's one pair left the census
      // with `.chip-waiting`, which was the only rule in this sheet drawing text on that
      // fill. The chrome still writes all three block tokens and the pair is still
      // measured, in the test named at `TEXT_COLOURS.size` above.
      //
      // The property count is 63 and was 61: the v3 fidelity pass split the well's accent
      // in two, because `wellAcc` was doing focus and state at once and the design's cyan
      // for the state sits three degrees from the palette's own `brightCyan` — so
      // `wellRunning` carries the state and `wellAcc` stays a hue no program can print.
      // `wellMuted` is the other, a third well ink for the Block header's quietest rung.
      // Before that it was 60, and the wordmark's blend mode joined them when the design's
      // own asset began shipping unkeyed, two keyed versions having lost colour in
      // opposite directions. Before that it was 56: phase 2d's Block card added four well
      // colours, `card`, `green`, `red` and `path`. The pair count moved by three rather
      // than four, because only one of them is a *surface*: the card is a ground with a
      // command and a state word on it, and the other three are a dot and a 3px bar.
      //
      // The pair count is 68 and was 59. Two of the nine are `wellMuted` on the two well
      // grounds it is drawn on; the other seven are the role tile, a family of its own:
      // one ink on five grounds, plus `wellMuted` and `well` reaching the card and the
      // raised bar. A glyph punched out of a filled tile is a pair nothing measured before
      // the Block card drew one.
      //
      // And it is 63 again, from 64: the wordmark's blend mode left on 2026-11-15, when the
      // lockup stopped being an image of the old mark and became the mark and a word, and
      // a word needs no blend to sit on its ground.
      expect(PROPERTIES.get(chrome.id)!.size).toBe(63);
      expect(familyPairs(chrome)).toHaveLength(68);
    }
  });
});
