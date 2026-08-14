/**
 * What the contrast maths says, and what the fifteen shipped themes actually measure.
 *
 * Two halves, and they check different things.
 *
 * The first half checks the implementation against numbers published *outside* this
 * repository — 21:1 for white on black, 4.48:1 for `#777777` on white, 4.54:1 for
 * `#767676` on white, 4.0:1 for pure red on white. A contrast function tested only
 * against its own output is a function that agrees with itself; these four are the
 * values every published checker returns, so a wrong exponent or a wrong channel
 * weight fails here rather than shipping as a slightly optimistic ratio.
 *
 * The second half is the point of the module. `themes.ts` carried the sentence
 * "Meets WCAG AAA for body text" on `tervin-contrast` and nothing in the tree could
 * check it. Every theme now has a test naming what its own `note` claims, measured.
 * One note was corrected rather than one assertion loosened — see `tervin-contrast`
 * below.
 */

import { describe, expect, it } from "vitest";
import { THEMES, type Theme } from "./themes";
import {
  WCAG,
  contrastRatio,
  isHexColor,
  relativeLuminance,
  themeContrast,
  wcagLevel,
  weakestPair,
} from "./contrast";

/** The measured ratio for one named pair of a theme, or a failure naming the pair. */
function ratioOf(t: Theme, name: string): number {
  const pair = themeContrast(t).find((p) => p.name === name);
  if (!pair) throw new Error(`${t.id} has no pair called ${JSON.stringify(name)}`);
  return pair.ratio;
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
    // which of the two is lighter, and a light theme reverses that.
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

/**
 * What each shipped theme's `note` claims, expressed as thresholds.
 *
 * Every theme in the picker makes the same baseline claim by being in the picker at
 * all: its own workspace can be read. `ink` is primary text and `muted` is secondary
 * information, so those are the two that carry it — and the measured floor across all
 * fifteen is 12.20 for `ink` and 4.51 for `muted`, which is why the baseline is stated
 * at AAA and AA rather than the other way round. A theme added later with grey-on-grey
 * chrome fails here instead of shipping.
 *
 * `tervin-contrast` is the only theme whose note makes a contrast claim in words, and
 * it is the reason this file exists.
 */
interface Claim {
  inkOnPanel: number;
  inkOnTerminal: number;
  mutedOnPanel: number;
}

const BASELINE: Claim = {
  inkOnPanel: WCAG.aaa,
  inkOnTerminal: WCAG.aaa,
  mutedOnPanel: WCAG.aa,
};

const CLAIMED: Record<string, Claim> = {
  // "Primary and secondary text meet WCAG AAA." The note used to read "Meets WCAG AAA
  // for body text", which measured true for the chrome and false for the palette: the
  // dimmest ANSI grey is 6.52 against the terminal background, AA rather than AAA. The
  // note was corrected to name the two colours; this line is what now holds it.
  "tervin-contrast": {
    inkOnPanel: WCAG.aaa,
    inkOnTerminal: WCAG.aaa,
    mutedOnPanel: WCAG.aaa,
  },
};

describe("what the shipped themes measure", () => {
  for (const t of THEMES) {
    const claim = CLAIMED[t.id] ?? BASELINE;

    it(`${t.id.replace(/-/g, "_")}_reads_at_the_level_its_note_claims`, () => {
      expect(ratioOf(t, "ink on panel")).toBeGreaterThanOrEqual(claim.inkOnPanel);
      expect(ratioOf(t, "ink on terminal background")).toBeGreaterThanOrEqual(
        claim.inkOnTerminal,
      );
      expect(ratioOf(t, "muted on panel")).toBeGreaterThanOrEqual(claim.mutedOnPanel);
    });
  }

  it("the_high_contrast_theme_is_the_highest_contrast_theme_it_ships", () => {
    // The claim its name makes, separate from the claim its note makes. A theme called
    // "High Contrast" that some other theme beats on primary text is mislabelled even
    // if every threshold above still passes.
    const contrast = THEMES.find((t) => t.id === "tervin-contrast")!;
    const best = Math.max(...THEMES.map((t) => ratioOf(t, "ink on terminal background")));
    expect(ratioOf(contrast, "ink on terminal background")).toBe(best);
    expect(ratioOf(contrast, "ink on terminal background")).toBeCloseTo(21, 2);
  });

  it("secondary_text_clears_AA_in_every_theme_with_nocturne_the_narrowest", () => {
    // Recorded because the margin is one hundredth of a ratio point. Nocturne's `muted`
    // is 4.51 against its panel; a single step darker on either colour drops it under
    // AA, and a change made for the look of it would do that without anyone noticing.
    const nocturne = THEMES.find((t) => t.id === "nocturne")!;
    expect(ratioOf(nocturne, "muted on panel")).toBeCloseTo(4.51, 2);
    for (const t of THEMES) {
      expect(wcagLevel(ratioOf(t, "muted on panel"))).not.toBe("below AA large");
      expect(ratioOf(t, "muted on panel")).toBeGreaterThanOrEqual(WCAG.aa);
    }
  });
});

describe("the ANSI palettes, measured against their own terminal background", () => {
  /**
   * Palette entries measured below AA large against the background they are drawn on,
   * as `theme:slot`, `black` excluded — see below.
   *
   * Named rather than absorbed into a lower threshold. Nocturne's `brightBlack` is
   * 2.90, which is what a shell draws comments and hints in, and the theme's note says
   * "very dark, low-luminance" and means it. Listing it keeps the fact visible; a
   * threshold of 2.9 would have hidden it and would have let the next theme sink to
   * 2.9 as well. The list failing because it grew is the point; the list failing
   * because an entry was *fixed* is also correct, and means deleting a line.
   */
  const BELOW_AA_LARGE = ["nocturne:brightBlack"];

  it("only_the_palette_entries_named_here_fall_below_AA_large", () => {
    const found: string[] = [];
    for (const t of THEMES) {
      for (const pair of themeContrast(t)) {
        const slot = pair.name.match(/^ansi (\w+) on terminal background$/)?.[1];
        if (!slot || slot === "black") continue;
        if (pair.ratio < WCAG.aaLarge) found.push(`${t.id}:${slot}`);
      }
    }
    expect(found.sort()).toEqual([...BELOW_AA_LARGE].sort());
  });

  it("ansi_black_is_never_the_terminal_background_itself", () => {
    // Excluded from the check above because in a dark theme it is a background swatch,
    // not a foreground — every terminal ever shipped measures around 1.1 here. What it
    // must not be is *identical* to the background: a program painting a block with
    // `setab 0` would then paint nothing at all, and the theme would look correct in
    // every screenshot that did not contain one.
    for (const t of THEMES) {
      expect(contrastRatio(t.ansi.black, t.surface.terminalBg)).toBeGreaterThan(1);
    }
  });

  it("the_weakest_pair_a_theme_has_is_the_one_a_warning_would_name", () => {
    // What a legibility warning in the theme editor will print. For every dark theme
    // that is `ansi black`, honestly, because it genuinely is the lowest ratio in the
    // theme — hiding it would make the warning agree with the screenshot instead of
    // with the screen.
    const dark = THEMES.find((t) => t.id === "tervin-dark")!;
    expect(weakestPair(dark).name).toBe("ansi black on terminal background");
    expect(weakestPair(dark).ratio).toBeCloseTo(1.11, 2);

    const light = THEMES.find((t) => t.id === "tervin-light")!;
    expect(weakestPair(light).name).toBe("ansi brightGreen on terminal background");
  });
});

describe("what themeContrast covers", () => {
  it("every_theme_reports_the_three_chrome_pairs_and_all_sixteen_palette_entries", () => {
    for (const t of THEMES) {
      const pairs = themeContrast(t);
      // Three chrome pairs plus sixteen ANSI slots. A palette entry silently missing
      // from the measurement is a colour nothing would ever warn about.
      expect(pairs).toHaveLength(19);
      expect(new Set(pairs.map((p) => p.name)).size).toBe(19);
      for (const p of pairs) {
        expect(p.ratio).toBeGreaterThanOrEqual(1);
        expect(p.ratio).toBeLessThanOrEqual(21);
      }
    }
  });

  it("a_pair_carries_the_colours_it_measured_so_a_warning_can_show_them", () => {
    const dark = THEMES.find((t) => t.id === "tervin-dark")!;
    const ink = themeContrast(dark).find((p) => p.name === "ink on panel")!;
    expect(ink.foreground).toBe(dark.surface.ink);
    expect(ink.background).toBe(dark.surface.panel);
    expect(ink.ratio).toBeCloseTo(13.72, 2);
  });
});
