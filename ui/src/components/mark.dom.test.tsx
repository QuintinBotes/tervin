/**
 * @vitest-environment jsdom
 *
 * The mark, rendered: the two bars of section 15, the blend they are filled with, and the
 * glow whose opacity is the chrome's answer rather than the component's.
 *
 * **Why this exists beside the two source scans rather than instead of them.**
 * `design/design-doc.test.ts` reads the geometry out of `Mark.tsx` as text and compares it
 * with the table in `docs/DESIGN.md`; `design/accent.test.ts` reads the gradient's stops
 * the same way and holds the rest of the product to painting nothing with the accent. Both
 * are claims about the file. This one is a claim about the element tree: that the two bars
 * are declared once and drawn twice, that the second drawing is the blurred one, and that
 * the three chromes write three different answers to whether it shows. A regex cannot see
 * a `<use>` resolve and cannot see `applyChrome` run.
 *
 * **What it cannot say.** jsdom lays nothing out and paints nothing, so the blur, the
 * blend and the composited result are unobserved here as everywhere else in this
 * repository. What is checked is structure and the values the chrome writes.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

import { Mark } from "./Mark";
import { CHROMES, applyChrome } from "../design/themes";

afterEach(cleanup);

/** The chrome by id, so a failure names the chrome rather than an index. */
function chrome(id: string) {
  const found = CHROMES.find((c) => c.id === id);
  expect(found, `no chrome is called ${id}`).toBeTruthy();
  return found!;
}

describe("the mark", () => {
  it("draws_the_asset_two_bars_once_and_uses_them_twice", () => {
    const { container } = render(<Mark />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 64 64");

    // Two rectangles, not four. The blurred copy and the crisp one are the same geometry
    // by construction, which is the whole reason the bars are a `<defs>` group: four
    // rectangles holding two sets of identical numbers is a drift waiting for the day
    // somebody edits one pair.
    const bars = [...container.querySelectorAll("rect")];
    expect(bars).toHaveLength(2);
    expect(container.querySelectorAll("use")).toHaveLength(2);

    // The stem first and the bar over it, which is the asset's own order and is what makes
    // two rounded rectangles read as one letter rather than as a cross.
    expect(bars.map((r) => r.getAttribute("width"))).toEqual(["11", "42"]);
    expect(bars.map((r) => r.getAttribute("transform"))).toEqual([
      "rotate(19 32.5 37)",
      "rotate(-7 33 17.5)",
    ]);
    for (const bar of bars) expect(bar.getAttribute("fill")).toBe("url(#tervin-mark-fill)");
  });

  it("names_the_product_once_in_the_lockup_and_not_twice", () => {
    // The mark is decorative because the wordmark beside it is the word. Asserted rather
    // than described, because the failure is silent in both directions: a second
    // `aria-label` here reads the product's name twice, and dropping the wordmark's `alt`
    // leaves the button with no name at all.
    const { container } = render(<Mark />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("aria-label")).toBeNull();
  });

  it("takes_the_size_it_is_given_and_keeps_the_box_the_geometry_is_in", () => {
    // The one prop. 16px is the size section 15 says the mark has to survive, and the
    // viewBox is what makes that a scale rather than a redraw.
    const { container } = render(<Mark size={16} />);
    const svg = container.querySelector("svg")!;
    expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["16", "16"]);
    expect(svg.getAttribute("viewBox")).toBe("0 0 64 64");
  });

  it("blends_between_the_running_colour_and_whichever_accent_the_chrome_has", () => {
    const { container } = render(<Mark />);
    const stops = [...container.querySelectorAll("stop")];
    expect(stops.map((s) => s.getAttribute("offset"))).toEqual(["0", "1"]);
    expect(stops.map((s) => s.getAttribute("stop-color"))).toEqual([
      "var(--tervin-role-coder)",
      "var(--tervin-accent)",
    ]);

    // And the two ends resolve to different colours under every chrome, which is what
    // makes the fill a blend rather than a flat field somewhere. Under Glow the accent is
    // the design's violet; under the flat chromes it is theirs, and cyan is the same value
    // under all three because a role's colour is the role's.
    for (const c of CHROMES) {
      expect(c.tokens.roleCoder).toBe("#22D3EE");
      expect(c.tokens.acc.toLowerCase(), `${c.id}'s mark is one flat colour`).not.toBe(
        c.tokens.roleCoder.toLowerCase(),
      );
    }
  });

  it("glows_at_nine_tenths_under_glow_and_not_at_all_under_a_flat_chrome", () => {
    // The rule that reads these is in `base.css` and jsdom applies no stylesheet here, so
    // what is asserted is the other half: that `applyChrome` writes the pair, and writes
    // the design's own two figures under the chrome the design was drawn in and zero under
    // the two that do not glow. `design/accent.test.ts` holds the rule that reads them.
    const root = document.createElement("div");

    applyChrome(chrome("glow"), root);
    expect(root.style.getPropertyValue("--tervin-mark-glow")).toBe("0.9");
    expect(root.style.getPropertyValue("--tervin-mark-glow-hover")).toBe("1");

    for (const flat of ["graphite", "paper"]) {
      applyChrome(chrome(flat), root);
      expect(
        [
          root.style.getPropertyValue("--tervin-mark-glow"),
          root.style.getPropertyValue("--tervin-mark-glow-hover"),
        ],
        `${flat} lights the mark. A flat chrome never glows, and it does not start ` +
          `glowing because a pointer arrived.`,
      ).toEqual(["0", "0"]);
    }
  });

  it("carries_the_glow_on_a_group_of_its_own_so_the_sheet_can_reach_it", () => {
    const { container } = render(<Mark />);
    const glow = container.querySelector(".tervin-mark-glow")!;
    expect(glow, "the blurred copy is not the class base.css draws").toBeTruthy();
    expect(glow.getAttribute("filter")).toBe("url(#tervin-mark-bloom)");
    // The hover rule is a descendant selector off the svg, so the class the rule starts
    // from has to be on the svg rather than on the group.
    expect(container.querySelector("svg")!.classList.contains("tervin-mark")).toBe(true);
  });
});
