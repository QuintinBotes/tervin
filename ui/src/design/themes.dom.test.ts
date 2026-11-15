/**
 * @vitest-environment jsdom
 *
 * What `applyChrome` actually writes, run against a real element.
 *
 * The static audit in `tokens.test.ts` proves a name is defined somewhere. It cannot
 * prove the value is usable, and for a selection fill the two are different claims:
 * `--tervin-hover` set to the same colour as the surface underneath it resolves
 * perfectly and still leaves the user unable to see which row Enter will act on.
 * That was the state these overlays shipped in — the name was undefined, so the
 * declaration was dropped and only a 2px teal left border marked the selection.
 *
 * Every chrome is checked rather than the default. Three is a small enough number that
 * "the light one was never run" is an easy thing to leave behind, and Paper moves every
 * one of these relationships in the opposite direction from the two dark chromes: a raised
 * surface gets *darker* rather than lighter, so a rule that happened to hold by arithmetic
 * under one of them could fail under another.
 */

import { describe, expect, it } from "vitest";
import { CHROMES, applyChrome } from "./themes";

describe("a selected row in an overlay list", () => {
  for (const c of CHROMES) {
    it(`is filled with a colour distinct from the overlay behind it in ${c.name}`, () => {
      const root = document.createElement("div");
      applyChrome(c, root);

      const fill = root.style.getPropertyValue("--tervin-hover");
      const behind = root.style.getPropertyValue("--tervin-panel");

      // Command History, Saved Commands and Directory Jump paint their body with
      // `--tervin-panel` and the selected row with `--tervin-hover`. Equal values
      // would not be a broken token; they would be an invisible selection, which is
      // the defect this token was added to close.
      expect(fill, "no chrome may leave the selected row unfilled").not.toBe("");
      expect(fill, "the selected row would vanish into the overlay body").not.toBe(behind);
    });
  }

  it("uses the same fill as every other selected control", () => {
    // `.segment[aria-selected="true"]` and `.btn:hover` are both `--tervin-raised`.
    // A selection fill of its own would make an overlay row the one selected thing
    // in the product that looks different from the rest.
    for (const c of CHROMES) {
      const root = document.createElement("div");
      applyChrome(c, root);

      expect(root.style.getPropertyValue("--tervin-hover")).toBe(
        root.style.getPropertyValue("--tervin-raised"),
      );
    }
  });

  it("answers a program's light or dark from the chrome and not from the well", () => {
    // `colorScheme` and `data-appearance` are about the *window*: they decide what a
    // native scrollbar and a `prefers-color-scheme` rule do, and both of those live in
    // the chrome. The well's own light or dark is a different question with a different
    // answer under Paper, and `wellIsDark` is what carries it — see `chrome.test.ts`.
    for (const c of CHROMES) {
      const root = document.createElement("div");
      applyChrome(c, root);
      expect(root.dataset.appearance).toBe(c.appearance);
      expect(root.style.colorScheme).toBe(c.appearance);
    }
  });
});

describe("the theme the redrawn components follow", () => {
  it("a_dark_chrome_puts_dark_on_the_root_and_paper_takes_it_off", () => {
    // Spec 048's components read `theme.css`, whose dark tokens are under `.dark`. Until
    // the Theme setting exists the old chrome picker is the only choice a person has
    // made, so the class follows the chrome's appearance: one root, one answer.
    const root = document.createElement("div");
    const seen = new Set<boolean>();
    // Twice round, so the class is shown to come off as well as go on.
    for (const c of [...CHROMES, ...CHROMES]) {
      applyChrome(c, root);
      expect(root.classList.contains("dark"), c.name).toBe(c.appearance === "dark");
      seen.add(root.classList.contains("dark"));
    }
    expect(seen.size, "the chromes are all one appearance, so nothing was switched").toBe(2);
  });

  it("leaves_every_other_class_on_the_root_alone", () => {
    const root = document.createElement("div");
    root.className = "platform-macos";
    for (const c of CHROMES) {
      applyChrome(c, root);
      expect(root.classList.contains("platform-macos")).toBe(true);
    }
  });
});
