/**
 * @vitest-environment jsdom
 *
 * The Panel, in every state the design sheet draws it in.
 *
 * `Components.dc.html`'s Panel row is five swatches: elevation 0, 1, 2 and 3, and one
 * drawn over the well with the blur visible. Four of those are the same rule with a
 * different shadow and the fifth is the material, so what this file checks is the two
 * things a source read cannot settle: that the elevation the caller asked for is the
 * class that arrives, and that glass is opt-in rather than a property of the class.
 *
 * **What it cannot say.** jsdom resolves no `var()` and performs no layout, so nothing
 * here knows what `--tervin-elevation-2` is or that the corner is 12 device-independent
 * pixels. Those are `design/token-values.test.ts`'s and a screenshot's. What a mounted
 * test adds over reading the stylesheet is the join: the prop, the class and the rule are
 * the same three names.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Panel } from "./Panel";

afterEach(cleanup);

describe("the Glow panel", () => {
  it("draws_a_flat_panel_with_no_elevation_and_no_blur_by_default", () => {
    const { container } = render(<Panel>content</Panel>);
    const panel = container.querySelector(".glow-panel")!;
    expect(panel).toBeTruthy();
    expect(panel.className).toBe("glow-panel");
    expect(panel.textContent).toBe("content");
  });

  it("wears_the_class_for_each_of_the_three_elevation_rungs", () => {
    for (const rung of [1, 2, 3] as const) {
      const { container } = render(<Panel elevation={rung}>x</Panel>);
      expect(
        container.querySelector(`.glow-panel.is-elevated-${rung}`),
        `elevation ${rung} did not reach a class`,
      ).toBeTruthy();
      cleanup();
    }
  });

  it("treats_elevation_zero_as_the_flat_panel_rather_than_as_a_rung", () => {
    // The design's first swatch is "Elevation 0, flat", which is the absence of a shadow
    // and not a fourth value of one. A `.is-elevated-0` class would be a rule with nothing
    // in it that a later reader would try to fill.
    const { container } = render(<Panel elevation={0}>x</Panel>);
    expect(container.querySelector(".glow-panel")!.className).toBe("glow-panel");
  });

  it("blurs_its_backdrop_only_where_the_caller_says_there_is_something_behind_it", () => {
    // The design's own sentence: glass reads on overlays and the dock, and over the flat
    // ground it is near opaque. So the modifier is the caller's claim that this panel is
    // over the well, and a panel on the page pays for no compositing layer.
    const { container } = render(
      <Panel glass>
        <span>over the well</span>
      </Panel>,
    );
    expect(container.querySelector(".glow-panel.is-glass")).toBeTruthy();
  });

  it("keeps_a_class_the_caller_passes_beside_its_own_rather_than_instead_of_it", () => {
    const { container } = render(
      <Panel elevation={2} glass className="board-column">
        x
      </Panel>,
    );
    const panel = container.querySelector(".glow-panel")!;
    expect([...panel.classList].sort()).toEqual([
      "board-column",
      "glow-panel",
      "is-elevated-2",
      "is-glass",
    ]);
  });
});
