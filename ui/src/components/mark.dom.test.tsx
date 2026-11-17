/**
 * @vitest-environment jsdom
 *
 * The mark, rendered: the logo's tile and its two upright bars, and the blend the bars are
 * filled with. Since phase 7 it has no glow: the redesign allows one on something running.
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
 * **What it cannot say.** jsdom lays nothing out and paints nothing, so the blend and the
 * composited result are unobserved here as everywhere else in this repository. What is
 * checked is structure and the tokens each paint names.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Mark } from "./Mark";

/**
 * The brand asset the mark is drawn from.
 *
 * `new URL("./", import.meta.url)` is rewritten under the jsdom transform, which is why
 * every scan in `ui/src/design` that reads a file runs in the node environment instead.
 * This file has to render, so it cannot; the path is resolved from vitest's root instead,
 * which is `ui/`, with the repository root as the fallback for a run started elsewhere.
 */
const ASSET = "docs/superpowers/specs/assets/tervin-mark.svg";
function asset(): string {
  for (const from of ["..", "."]) {
    try {
      return readFileSync(join(process.cwd(), from, ASSET), "utf8");
    } catch {
      continue;
    }
  }
  throw new Error(`${ASSET} was not found from ${process.cwd()}`);
}

afterEach(cleanup);

describe("the mark", () => {
  it("draws_the_asset_two_bars_once_with_the_one_blend", () => {
    const { container } = render(<Mark />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 512 512");

    // Two bars, drawn once: with no glow there is no second copy to keep in step.
    const bars = [...container.querySelectorAll('[data-slot="mark-bars"] rect')];
    expect(bars).toHaveLength(2);
    expect(container.querySelectorAll("use")).toHaveLength(0);
    for (const bar of bars) expect(bar.getAttribute("fill")).toBe("url(#tervin-mark-fill)");
  });

  it("stands_the_t_upright_with_the_crossbar_clear_of_the_stem", () => {
    // What the logo of 2026-11-15 changed about the letter, as the element tree: the mark
    // before it was the same two bars rotated, the crossbar by -7 degrees and the stem by
    // 19, and crossing where they met.
    const { container } = render(<Mark />);
    const [crossbar, stem] = [...container.querySelectorAll('[data-slot="mark-bars"] rect')];
    const n = (rect: Element, name: string) => Number(rect.getAttribute(name));

    for (const bar of [crossbar!, stem!]) expect(bar.getAttribute("transform")).toBeNull();
    expect(n(crossbar!, "width")).toBeGreaterThan(n(stem!, "width"));
    expect(
      n(stem!, "y"),
      "the stem starts inside the crossbar, which is the old mark's crossing",
    ).toBeGreaterThan(n(crossbar!, "y") + n(crossbar!, "height"));
    // Both bars centred on one axis, which is what upright means for a T.
    expect(n(crossbar!, "x") + n(crossbar!, "width") / 2).toBe(n(stem!, "x") + n(stem!, "width") / 2);
  });

  it("sets_the_bars_on_a_tile_that_follows_the_terminals_tokens", () => {
    // The tile is the terminal's ground, so it is near-black under the dark theme and
    // there is no colour literal anywhere in the mark.
    const { container } = render(<Mark />);
    const tile = container.querySelector('[data-slot="mark-tile"]')!;
    expect(tile, "the mark is drawn without its tile").toBeTruthy();
    expect(tile.getAttribute("fill")).toBe("var(--terminal)");
    expect(tile.getAttribute("stroke")).toBe("var(--terminal-border)");
    // Under the bars rather than over them, which in SVG is before them.
    const order = [...container.querySelector("svg")!.children].map((child) => child.tagName);
    expect(order).toEqual(["defs", "rect", "g"]);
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
    // The one prop. 16px is the smallest the product draws the mark at, and the viewBox
    // is what makes that a scale rather than a redraw.
    const { container } = render(<Mark size={16} />);
    const svg = container.querySelector("svg")!;
    expect([svg.getAttribute("width"), svg.getAttribute("height")]).toEqual(["16", "16"]);
    expect(svg.getAttribute("viewBox")).toBe("0 0 512 512");
  });

  it("blends_between_the_primary_colour_and_the_terminals_ink", () => {
    const { container } = render(<Mark />);
    const stops = [...container.querySelectorAll("stop")];
    expect(stops.map((s) => s.getAttribute("offset"))).toEqual(["0", "1"]);
    expect(stops.map((s) => s.getAttribute("stop-color"))).toEqual([
      "var(--primary)",
      "var(--terminal-foreground)",
    ]);
  });

  it("draws_no_glow_because_a_mark_is_not_running", () => {
    const { container } = render(<Mark />);
    expect(container.querySelector("filter")).toBeNull();
    expect(container.querySelector("[filter]")).toBeNull();
    expect(container.querySelector("svg")!.getAttribute("data-slot")).toBe("mark");
  });
});

/**
 * Every `<rect>` and every `<stop>` in one SVG, as attribute maps in source order.
 *
 * One parser for the asset and for the rendered component, so the two sides of the
 * comparison below cannot disagree about what an attribute is. The asset is plain SVG and
 * the component is a DOM tree, so the asset is read with a regular expression and the
 * component through `querySelectorAll`; what is compared is two lists of the same shape.
 */
function rectsIn(svg: string): Array<Record<string, string>> {
  return [...svg.matchAll(/<rect\b([^>]*)\/?>/g)].map(([, attributes]) => {
    const out: Record<string, string> = {};
    for (const [, name, value] of attributes!.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) {
      out[name!] = value!;
    }
    return out;
  });
}

describe("the mark against the asset it is drawn from", () => {
  const geometry = (rect: Record<string, string>) =>
    [rect.x, rect.y, rect.width, rect.height, rect.rx].join(" ");

  function drawn(selector: string): string[] {
    const { container } = render(<Mark />);
    return [...container.querySelectorAll(selector)].map((rect) => {
      const out: Record<string, string> = {};
      for (const name of ["x", "y", "width", "height", "rx"]) {
        out[name] = rect.getAttribute(name) ?? "";
      }
      return geometry(out);
    });
  }

  it("carries_the_ten_numbers_the_brand_asset_declares_for_its_two_bars", () => {
    // **The asset is the authority for the component and for the document.**
    // `design/design-doc.test.ts` holds `docs/DESIGN.md`'s geometry table against
    // `Mark.tsx`, which makes the two agree with each other and says nothing about whether
    // either agrees with the file both were copied from. Nothing bound them until this: a
    // redrawn asset would have left the component and the table agreeing on the old shape,
    // which is what happened to the menu bar on 2026-11-15.
    //
    // The asset draws the two bars twice, once inside the blurred group and once crisp,
    // and the component draws them once and uses them twice, so the asset's list is halved
    // before it is compared. That the two halves are identical is asserted first, because
    // an asset whose glow copy had drifted from its crisp one would otherwise be compared
    // against whichever half came first. A bar is a rectangle the gradient fills, which
    // is what tells the four of them from the tile's two.
    const bars = rectsIn(asset()).filter((rect) => rect.fill?.startsWith("url("));
    expect(bars.length, "the brand asset no longer draws its two bars twice").toBe(4);
    const glow = bars.slice(0, 2).map(geometry);
    const crisp = bars.slice(2).map(geometry);
    expect(glow).toEqual(crisp);
    for (const bar of bars) expect(bar.transform, "the asset's T is tilted").toBeUndefined();

    expect(
      drawn('[data-slot="mark-bars"] rect'),
      `The mark and docs/superpowers/specs/assets/tervin-mark.svg have parted. The asset ` +
        `is the authority: it is the logo, what docs/DESIGN.md's geometry table was written ` +
        `from, and what the app icon and the menu bar's template image are drawn from. A ` +
        `component that has drifted from it is a second mark.`,
    ).toEqual(crisp);
  });

  it("draws_the_tile_at_the_edge_the_brand_asset_draws_it_at", () => {
    // The asset draws the tile as two rectangles, a fill and a 2-unit hairline inset by
    // one so its outer edge is the fill's. The component draws the hairline's rectangle
    // once with both paints, which covers the same pixels, so that is the one compared.
    const edge = rectsIn(asset()).filter((rect) => rect.stroke !== undefined);
    expect(edge.length, "the brand asset no longer draws one tile edge").toBe(1);
    expect(drawn('[data-slot="mark-tile"]')).toEqual(edge.map(geometry));

    const { container } = render(<Mark />);
    const tile = container.querySelector('[data-slot="mark-tile"]')!;
    expect(tile.getAttribute("stroke-width")).toBe(edge[0]!["stroke-width"]);
    // The asset's fill is a literal near-black and the component's is a token, so only the
    // geometry and the hairline's weight are compared with the file.
  });

  it("runs_the_blend_along_the_asset_own_line_between_its_first_stop_and_its_last", () => {
    // The line and the ends, and not the colours or the middle. The asset writes the
    // logo's three hexes, because a standalone file cannot read a custom property, and the
    // component writes the two chrome tokens its blend runs between: no chrome token
    // carries the asset's middle blue, so the component does not draw a middle stop, and
    // that is a difference from the logo this test states rather than hides. What has to
    // match is where the blend starts and ends across the letter, which is what makes the
    // crossbar and the stem one gradient rather than two.
    const declared = /<linearGradient\b([^>]*)>/.exec(asset())![1]!;
    const attribute = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(declared)?.[1];
    const offsets = [...asset().matchAll(/<stop offset="([\d.]+)"/g)].map(([, offset]) => offset);
    expect(offsets, "the brand asset no longer declares three stops").toEqual(["0", ".55", "1"]);

    const { container } = render(<Mark />);
    const gradient = container.querySelector("linearGradient")!;
    for (const name of ["x1", "y1", "x2", "y2", "gradientUnits"]) {
      expect(gradient.getAttribute(name), `the blend's ${name}`).toBe(attribute(name));
    }
    expect([...container.querySelectorAll("stop")].map((s) => s.getAttribute("offset"))).toEqual([
      offsets[0],
      offsets[offsets.length - 1],
    ]);
  });
});
