/**
 * @vitest-environment jsdom
 *
 * The two claims spec 20.4 makes about the chrome/palette split, asserted rather than
 * described — with the first one **replaced** rather than relaxed.
 *
 * Paper Chrome had one idea: *the terminal well is always the darkest surface on screen;
 * chrome is furniture around it.* Before the split that idea was false in the code —
 * `SurfaceTokens.terminalBg` was documented "usually equal to `panel`", the default theme
 * set it to the very same value as the chrome panel, and four themes shipped a *light*
 * well — and the first test here was what made it true.
 *
 * It is no longer the rule, and this file is where that was decided rather than where it
 * quietly stopped being enforced. **The design has two wells**: an ordinary one at
 * `#0F0E13` under Graphite and a darker one at `#050506` that takes over when a program
 * claims the alternate screen. Tervin painted `#050506` all the time — the alt-screen
 * value — so it was already at the bottom of its range with nowhere darker to go, and a
 * full-screen `vim` arrived on exactly the rectangle the shell had been on. A rule that
 * makes the ordinary well the floor is a rule that forbids the second well, and the
 * second well is the design.
 *
 * So the ordering claim moved down one surface rather than being deleted:
 *
 * 1. **The alt-screen well is the darkest colour either chrome writes**, strictly, with
 *    no exceptions — where the old rule needed two names allowed to tie with the well.
 *    Measured the same way, through `relativeLuminance` off the properties `applyChrome`
 *    actually set on an element, so it keeps holding when a token moves and fails when a
 *    new one is added below the floor. What is *given up* is asserted too, because a rule
 *    that is merely absent is a rule somebody re-adds: the ordinary well may now sit above
 *    `panel`, and `the_ordinary_well_is_free_to_sit_above_the_chrome_around_it` says which
 *    surfaces it is above under which chrome so that a change to either is a decision.
 * 2. No palette carries a background at all. Not a light one, not a defaulted one, not
 *    an optional one: the field is gone, and a palette that grew one back would be a
 *    palette able to break claim 1 from the other side.
 *
 * The third exit criterion — that switching chrome moves nothing but custom properties
 * — needs a mounted workspace and lives in `app.chromeswitch.dom.test.tsx`.
 */

import { describe, expect, it } from "vitest";
import {
  CHROMES,
  CHROME_REQUIRED,
  GRAPHITE_CHROME_ID,
  PALETTES,
  PAPER_CHROME_ID,
  allPalettes,
  applyChrome,
  registerCustomPalettes,
  wellIsDark,
} from "./themes";
import { relativeLuminance } from "./contrast";

/** Every custom property `applyChrome` wrote, as name → value. */
function written(chromeId: string): Map<string, string> {
  const root = document.createElement("div");
  applyChrome(CHROMES.find((c) => c.id === chromeId)!, root);
  const out = new Map<string, string>();
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--")) out.set(name, root.style.getPropertyValue(name));
  }
  return out;
}

describe("the two wells against the chrome around them", () => {
  for (const chrome of CHROMES) {
    it(`the_alt_screen_well_is_the_darkest_colour_${chrome.id}_writes`, () => {
      const properties = written(chrome.id);
      const floor = properties.get("--tervin-well-alt");
      expect(floor, "applyChrome must write the alt-screen well").toBeTruthy();

      const measured = [...properties]
        // Everything `applyChrome` writes is a hex colour by construction — the two
        // chromes pin their values rather than deriving them, which is what makes this
        // assertion possible at all. A `color-mix(…)` arriving here would be caught by
        // the check below rather than skipped, because a token nobody can measure is a
        // token nobody can hold to this rule.
        .map(([name, value]) => [name, value] as const);

      for (const [name, value] of measured) {
        expect(
          value,
          `${name} is not a hex colour, so nothing can check it against the floor`,
        ).toMatch(/^#[0-9a-fA-F]{6}$/);
      }

      const floorLuminance = relativeLuminance(floor!);
      for (const [name, value] of measured) {
        if (name === "--tervin-well-alt") continue;
        expect(
          relativeLuminance(value),
          `${name} is ${value}, which is not above the alt-screen well at ${floor}. ` +
            `A full-screen program going darker than the shell it came from is the ` +
            `whole of what the second well says, and it can only say it while nothing ` +
            `else the chrome writes is down there with it.`,
        ).toBeGreaterThan(floorLuminance);
      }
    });
  }

  it("the_ordinary_well_is_free_to_sit_above_the_chrome_around_it", () => {
    // The rule this file gave up, written as what it was traded for rather than left as
    // an absence. Under Graphite four distinct colours are below the well: `#050506`,
    // `#08080A`, `#0A0A0C` and `#0D0D10`, arriving under six property names because the
    // near-black ramp is shared, where the old rule said none could be.
    // Under Paper the well is still the floor of the chrome, because Paper's well has not
    // migrated to the design's white. Both are stated, so that either moving is a
    // decision somebody makes here.
    //
    // Six names and not seven: `--tervin-accent-ink` was here while it was `#08080A`,
    // and it left when a primary button's label went white to clear AA on its own fill.
    // It was never a surface, only the near-black ramp reused for a hole in the accent,
    // so its leaving says nothing about the well.
    const below = (chromeId: string) => {
      const properties = written(chromeId);
      const well = relativeLuminance(properties.get("--tervin-well")!);
      return [...properties]
        .filter(([name, value]) => name !== "--tervin-well" && relativeLuminance(value) < well)
        .map(([name]) => name)
        .sort();
    };

    expect(
      below(GRAPHITE_CHROME_ID),
      `Which of Graphite's colours are darker than its well changed. The well is the ` +
        `redesign's #0F0E13 and sits above the page, the panel and the sunk surface ` +
        `painted from it — it is identified by being a bounded surface with its own ink, ` +
        `not by being the darkest thing on screen.`,
    ).toEqual([
      "--tervin-bg",
      "--tervin-hover",
      "--tervin-panel",
      "--tervin-raised",
      "--tervin-well-alt",
      "--tervin-well-line",
    ]);

    // Paper's, and it is one name: the floor a program drops to. Nothing else the light
    // chrome writes goes under a near-black well, which is what makes the six pinned
    // well-interior colours legible on it under both chromes at once.
    expect(below(PAPER_CHROME_ID)).toEqual(["--tervin-well-alt"]);
  });

  it("both_wells_are_dark_under_both_chromes_including_the_light_one", () => {
    // What a program asking about its background is told, and the one place the chrome's
    // own light/dark is the *wrong* answer: Paper is a light chrome with a near-black
    // well, so a TUI told "light" would draw dark text into a black rectangle.
    //
    // Both wells, because `wellIsDark` takes no argument saying which — the program
    // asking is usually the one about to claim the grid, so the well it is answered about
    // and the well it will draw on are not the same rectangle. That is only sound while
    // every well is dark, which is asserted here rather than assumed there.
    for (const chrome of CHROMES) {
      expect(wellIsDark(chrome)).toBe(true);
      const properties = written(chrome.id);
      for (const name of ["--tervin-well", "--tervin-well-alt"]) {
        expect(relativeLuminance(properties.get(name)!), `${name} under ${chrome.name}`)
          .toBeLessThan(0.5);
      }
    }
    expect(CHROMES.find((c) => c.id === PAPER_CHROME_ID)!.appearance).toBe("light");
  });

  it("exactly_two_chromes_ship_and_one_is_light_and_one_is_dark", () => {
    // The brief's central claim, which the fifteen palettes below are deliberately not
    // an exception to. A third chrome is a product decision and would land here first.
    expect(CHROMES).toHaveLength(2);
    expect(CHROMES.map((c) => c.appearance).sort()).toEqual(["dark", "light"]);
    expect(new Set(CHROMES.map((c) => c.id)).size).toBe(2);
  });

  it("every_token_a_chrome_declares_reaches_a_custom_property_or_is_named_as_not", () => {
    // Two tokens are deliberately not custom properties, and they are named here rather
    // than left as a gap somebody would later "fix" by writing them: `selection` and
    // `selectionInactive` are composited by xterm.js over the cell underneath, so they are
    // translucent — and no stylesheet reads either. One custom property has no token of
    // its own for the reverse reason: `--tervin-hover` is the raised surface, so it tracks
    // `panel2` rather than being a fourth near-identical value somebody has to keep in
    // step.
    const notWritten = new Set(["selection", "selectionInactive"]);
    const withoutAToken = 1;

    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      const declared = CHROME_REQUIRED.filter((k) => !notWritten.has(k));
      expect(properties.size).toBe(declared.length + withoutAToken);
      expect(properties.get("--tervin-hover")).toBe(properties.get("--tervin-raised"));
      expect(chrome.tokens.selection).toMatch(/^rgba\(/);
      expect(chrome.tokens.selectionInactive).toMatch(/^rgba\(/);
    }
  });
});

describe("what a palette is allowed to own", () => {
  /**
   * Anything that could be a background, however it is spelled.
   *
   * Written as a pattern rather than as the one field that was deleted, because the
   * failure this guards against is somebody adding it back under a name that reads as
   * harmless — `bg`, `backdrop`, `terminalBg`, `well`. The rule is not "do not use the
   * old name", it is that the background is not the palette's to hold.
   */
  const BACKGROUNDISH = /bg|background|well|backdrop|canvas|surface/i;

  it("no_shipped_palette_carries_a_background_field_of_any_kind", () => {
    for (const palette of PALETTES) {
      const offending = Object.keys(palette).filter((k) => BACKGROUNDISH.test(k));
      expect(
        offending,
        `${palette.id} carries ${offending.join(", ")}. The well is chrome-owned by ` +
          `decree: a palette that can name a background can put a light rectangle in ` +
          `the middle of the workspace, which is the thing spec 20.4 exists to stop.`,
      ).toEqual([]);
      // The sixteen slots are a separate object and are *not* subject to this: `black`
      // is a background a program paints with, and every terminal ever shipped has one.
      expect(Object.keys(palette.ansi)).toContain("black");
    }
  });

  it("a_palette_a_user_registers_cannot_smuggle_one_in_either", () => {
    // The registry drops anything that is not a palette field, so a hand-edited file
    // with a `terminalBg` in it is loaded *without* it rather than refused — and the
    // background it names never reaches anything that paints.
    const { registered, migrated } = registerCustomPalettes([
      {
        id: "smuggler",
        name: "Smuggler",
        note: "Carries a background it is not allowed to have.",
        drawnFor: "dark",
        foreground: "#E5E8E5",
        cursor: "#68AEA5",
        surface: { terminalBg: "#FFFFFF", terminalFg: "#E5E8E5", cursor: "#68AEA5" },
        ansi: Object.fromEntries(
          Object.entries(PALETTES[0]!.ansi).map(([k, v]) => [k, v]),
        ),
      },
    ]);

    expect(registered).toHaveLength(1);
    const stored = registered[0]! as unknown as Record<string, unknown>;
    expect(Object.keys(stored).filter((k) => BACKGROUNDISH.test(k))).toEqual([]);
    // And it was said out loud rather than dropped quietly — the whole reason
    // `migrated` exists beside `rejected`.
    expect(migrated).toHaveLength(1);
    expect(migrated[0]).toContain("chrome colours were");

    registerCustomPalettes([]);
    expect(allPalettes()).toHaveLength(PALETTES.length);
  });
});
