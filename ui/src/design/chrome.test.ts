/**
 * @vitest-environment jsdom
 *
 * The two claims spec 20.4 makes about the chrome/palette split, asserted rather than
 * described.
 *
 * Paper Chrome has one idea — *the terminal well is always the darkest surface on
 * screen; chrome is furniture around it* — and before this split that idea was false in
 * the code. `SurfaceTokens.terminalBg` was documented "usually equal to `panel`", the
 * default theme set it to the very same value as the chrome panel, and four themes
 * shipped a *light* well. So the two things worth testing are the two things that were
 * wrong:
 *
 * 1. The well is the darkest colour either chrome writes. Measured through
 *    `relativeLuminance` off the properties `applyChrome` actually set on an element,
 *    so it keeps holding when a token moves and fails when a new one is added below
 *    the well — which is exactly the erosion this invariant is exposed to.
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

describe("the well against the chrome around it", () => {
  for (const chrome of CHROMES) {
    it(`the_well_is_the_darkest_colour_${chrome.id}_writes`, () => {
      const properties = written(chrome.id);
      const well = properties.get("--tervin-well");
      expect(well, "applyChrome must write the well").toBeTruthy();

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
          `${name} is not a hex colour, so nothing can check it against the well`,
        ).toMatch(/^#[0-9a-fA-F]{6}$/);
      }

      const wellLuminance = relativeLuminance(well!);
      for (const [name, value] of measured) {
        const luminance = relativeLuminance(value);
        expect(
          luminance,
          `${name} is darker than the well, so the well is no longer the darkest surface`,
        ).toBeGreaterThanOrEqual(wellLuminance);
        // Strictly below everything except its own outline. Under Paper `--tervin-well`
        // and `--tervin-well-line` are deliberately the same colour: against light
        // chrome the value gap already draws the edge, and a lighter rim around a dark
        // rectangle reads as a bevel.
        if (name !== "--tervin-well" && name !== "--tervin-well-line") {
          expect(
            luminance,
            `${name} is exactly as dark as the well, which makes the well a patch of ` +
              `chrome rather than a recess in it`,
          ).toBeGreaterThan(wellLuminance);
        }
      }
    });
  }

  it("the_well_is_dark_under_both_chromes_including_the_light_one", () => {
    // What a program asking about its background is told, and the one place the chrome's
    // own light/dark is the *wrong* answer: Paper is a light chrome with a `#141514`
    // well, so a TUI told "light" would draw dark text into a black rectangle.
    for (const chrome of CHROMES) expect(wellIsDark(chrome)).toBe(true);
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
    // One token is deliberately not a custom property, and it is named here rather than
    // left as a gap somebody would later "fix" by writing it: `selection` is composited
    // by xterm.js over the cell underneath, so it is translucent — and no stylesheet
    // reads it. One custom property has no token of its own for the reverse reason:
    // `--tervin-hover` is the raised surface, so it tracks `panel2` rather than being a
    // fourth near-identical value somebody has to keep in step.
    const notWritten = new Set(["selection"]);
    const withoutAToken = 1;

    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      const declared = CHROME_REQUIRED.filter((k) => !notWritten.has(k));
      expect(properties.size).toBe(declared.length + withoutAToken);
      expect(properties.get("--tervin-hover")).toBe(properties.get("--tervin-raised"));
      expect(chrome.tokens.selection).toMatch(/^rgba\(/);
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
