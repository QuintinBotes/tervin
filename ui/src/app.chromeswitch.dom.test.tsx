/**
 * @vitest-environment jsdom
 *
 * Paper to Graphite moves custom properties and nothing else.
 *
 * Spec 20.4's exit criterion, and the reason it is worth a test rather than a
 * convention: *"a component never branches on theme — only tokens do"* is the kind of
 * rule that holds until the first `appearance === "light" ? … : …` in a `style` prop,
 * and that line looks completely reasonable in review. What it costs is not obvious
 * either — it is that every surface has to be re-checked under both chromes for ever,
 * because any of them might now be drawing something the tokens do not describe.
 *
 * So the whole mounted workspace is walked twice, under each chrome, and every element's
 * class list and inline style is compared. The only element allowed to differ is
 * `document.documentElement`, which is where `applyChrome` writes.
 *
 * What this cannot reach: whether the *values* it wrote look right. There is no headless
 * browser here, so nothing verifies that Paper's panel is a pleasant off-white. That is
 * `chrome.test.ts` for the measurable half and a screenshot for the rest.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { GRAPHITE_CHROME_ID, PAPER_CHROME_ID, findChrome } from "./design/themes";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-chromeswitch",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Every element under `document.body`, as "what it is drawn with".
 *
 * `className` and `cssText` together are the whole of what a component can say about
 * colour without going through a token: a class carries a stylesheet rule and an inline
 * style carries a literal. A `var(--tervin-panel)` is the same string under both
 * chromes, which is exactly what makes this comparison the right one — a component
 * reading tokens is invisible to it and a component branching is not.
 */
function drawnWith(): string[] {
  return [...document.body.querySelectorAll("*")]
    // xterm's own viewport is the one element that has to move, and it is not a
    // component of Tervin: xterm paints it from the `background` in `toXtermTheme`,
    // which is the chrome's well. It gets its own assertion below rather than an
    // exemption — the well *is* the difference between the two chromes inside the
    // terminal, and a test that let it pass unexamined would be excusing the only
    // colour there.
    .filter((el) => !el.classList.contains("xterm-viewport"))
    .map((el) => `${el.tagName}.${el.className} {${(el as HTMLElement).style.cssText}}`);
}

/** The colour xterm actually painted its viewport, as `rgb(r, g, b)`. */
function viewportBackground(): string {
  const viewport = document.querySelector(".xterm-viewport");
  if (!viewport) throw new Error("no terminal is mounted, so nothing was painted");
  return (viewport as HTMLElement).style.backgroundColor;
}

/** `#rrggbb` as jsdom reports it back. */
function rgb(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}

describe("switching the chrome", () => {
  it("changes_custom_properties_on_the_root_and_no_components_class_or_inline_style", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setAppearance({ chromeId: GRAPHITE_CHROME_ID }));
    const underGraphite = drawnWith();
    // Enough of a workspace for the comparison to mean something: an empty body would
    // make two empty lists equal and the test would pass while checking nothing.
    expect(underGraphite.length).toBeGreaterThan(50);

    expect(viewportBackground()).toBe(rgb(findChrome(GRAPHITE_CHROME_ID).tokens.well));

    act(() => useWorkspace.getState().setAppearance({ chromeId: PAPER_CHROME_ID }));
    const underPaper = drawnWith();

    expect(
      underPaper,
      `A surface draws itself differently under Paper than under Graphite. Paper Chrome ` +
        `is one layout and one type scale with a different token set — a component that ` +
        `branches on the chrome is a surface that has to be judged twice for ever.`,
    ).toEqual(underGraphite);

    // The one thing that did move, and it moved to the right place: xterm repaints its
    // viewport in the new chrome's well. A pane still showing the old well would be the
    // failure that hides behind the assertion above passing.
    expect(viewportBackground()).toBe(rgb(findChrome(PAPER_CHROME_ID).tokens.well));
  });

  it("repaints_the_root_rather_than_only_moving_the_stored_id", async () => {
    await mountApp();
    const root = document.documentElement;

    act(() => useWorkspace.getState().setAppearance({ chromeId: GRAPHITE_CHROME_ID }));
    expect(root.dataset.appearance).toBe("dark");
    expect(root.style.getPropertyValue("--tervin-panel")).toBe(
      findChrome(GRAPHITE_CHROME_ID).tokens.panel,
    );

    act(() => useWorkspace.getState().setAppearance({ chromeId: PAPER_CHROME_ID }));
    expect(root.dataset.appearance).toBe("light");
    expect(root.style.getPropertyValue("--tervin-panel")).toBe(
      findChrome(PAPER_CHROME_ID).tokens.panel,
    );
  });

  it("leaves_the_palette_exactly_where_it_was", async () => {
    // The failure the split exists to prevent, stated as a claim about the record: a
    // user's prompt is drawn out of the sixteen ANSI colours, and before 20.4 the OS
    // going dark swapped a whole theme and took those with it.
    await mountApp();
    act(() =>
      useWorkspace.getState().setAppearance({ themeId: "nocturne", chromeId: GRAPHITE_CHROME_ID }),
    );

    act(() => useWorkspace.getState().setAppearance({ chromeId: PAPER_CHROME_ID }));
    expect(useWorkspace.getState().appearance.themeId).toBe("nocturne");

    // And through the route the operating system takes, which is the one nobody
    // presses: sync on, the system flips, and the palette still does not move.
    act(() => useWorkspace.getState().setAppearance({ themeSync: true }));
    act(() => useWorkspace.getState().observeSystemAppearance("light"));
    expect(useWorkspace.getState().appearance.themeId).toBe("nocturne");
    expect(document.documentElement.dataset.appearance).toBe("light");
  });
});
