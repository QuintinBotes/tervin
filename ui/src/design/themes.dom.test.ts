/**
 * @vitest-environment jsdom
 *
 * What `applyTheme` actually writes, run against a real element.
 *
 * The static audit in `tokens.test.ts` proves a name is defined somewhere. It cannot
 * prove the value is usable, and for a selection fill the two are different claims:
 * `--tervin-hover` set to the same colour as the surface underneath it resolves
 * perfectly and still leaves the user unable to see which row Enter will act on.
 * That was the state these overlays shipped in — the name was undefined, so the
 * declaration was dropped and only a 2px teal left border marked the selection.
 *
 * Every theme is checked rather than the default, because the derivation is what
 * varies: a theme that pins its own surfaces and one that leaves them to `color-mix`
 * reach the same tokens by different routes.
 */

import { describe, expect, it } from "vitest";
import { THEMES, applyTheme } from "./themes";

describe("a selected row in an overlay list", () => {
  for (const t of THEMES) {
    it(`is filled with a colour distinct from the overlay behind it in ${t.name}`, () => {
      const root = document.createElement("div");
      applyTheme(t, root);

      const fill = root.style.getPropertyValue("--tervin-hover");
      const behind = root.style.getPropertyValue("--tervin-panel");

      // Command History, Saved Commands and Directory Jump paint their body with
      // `--tervin-panel` and the selected row with `--tervin-hover`. Equal values
      // would not be a broken token; they would be an invisible selection, which is
      // the defect this token was added to close.
      expect(fill, "no theme may leave the selected row unfilled").not.toBe("");
      expect(fill, "the selected row would vanish into the overlay body").not.toBe(behind);
    });
  }

  it("uses the same fill as every other selected control", () => {
    // `.segment[aria-selected="true"]` and `.btn:hover` are both `--tervin-raised`.
    // A selection fill of its own would make an overlay row the one selected thing
    // in the product that looks different from the rest.
    const root = document.createElement("div");
    applyTheme(THEMES[0]!, root);

    expect(root.style.getPropertyValue("--tervin-hover")).toBe(
      root.style.getPropertyValue("--tervin-raised"),
    );
  });
});
