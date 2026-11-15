/**
 * @vitest-environment jsdom
 *
 * Switching between any two of the three chromes moves custom properties and nothing else.
 *
 * Spec 20.4's exit criterion, and the reason it is worth a test rather than a
 * convention: *"a component never branches on theme — only tokens do"* is the kind of
 * rule that holds until the first `appearance === "light" ? … : …` in a `style` prop,
 * and that line looks completely reasonable in review. What it costs is not obvious
 * either: it is that every surface has to be re-checked under every chrome for ever,
 * because any of them might now be drawing something the tokens do not describe.
 *
 * So the whole mounted workspace is walked once per chrome, and every element's class list
 * and inline style is compared against the first. Every chrome rather than a pair: with
 * three of them a comparison of two would leave the third free to branch, and a walk that
 * covers all of them fails naming the one that differed. The only element allowed to
 * differ is `document.documentElement`, which is where `applyChrome` writes.
 *
 * What this cannot reach: whether the *values* it wrote look right. There is no headless
 * browser here, so nothing verifies that Paper's panel is a pleasant off-white or that
 * Glow's glass reads as glass. That is
 * `chrome.test.ts` for the measurable half and a screenshot for the rest.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { CHROMES, GRAPHITE_CHROME_ID, PAPER_CHROME_ID } from "./design/themes";
import { installThemeSheet, terminalPainted } from "./design/themesheet.testkit";

beforeAll(() => {
  installThemeSheet();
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
    // xterm's own scrollable element is the one that has to move, and it is not a
    // component of Tervin: xterm paints it from the `background` in `toXtermTheme`,
    // which is the theme's `--terminal`. It gets its own assertion below rather than an
    // exemption, because the terminal's surface is the difference between a light and a
    // dark chrome inside the terminal, and a test that let it pass unexamined would be
    // excusing the only colour there. `.xterm-viewport` carried this until xterm.js 6.0.0, which left it
    // an empty div and moved the paint one element down.
    .filter((el) => !el.classList.contains("xterm-scrollable-element"))
    .map((el) => `${el.tagName}.${el.className} {${(el as HTMLElement).style.cssText}}`);
}

/** The colour xterm actually painted the well, as `rgb(r, g, b)`. */
function viewportBackground(): string {
  const painted = document.querySelector(".xterm-scrollable-element");
  if (!painted) throw new Error("no terminal is mounted, so nothing was painted");
  return (painted as HTMLElement).style.backgroundColor;
}

describe("switching the chrome", () => {
  it("changes_custom_properties_on_the_root_and_no_components_class_or_inline_style", async () => {
    await mountApp();

    const first = CHROMES[0]!;
    act(() => useWorkspace.getState().setAppearance({ chromeId: first.id }));
    const reference = drawnWith();
    // Enough of a workspace for the comparison to mean something: an empty body would
    // make two empty lists equal and the test would pass while checking nothing.
    expect(reference.length).toBeGreaterThan(50);
    expect(viewportBackground()).toBe(terminalPainted());

    // Every chrome against the first, rather than one pair. Three chromes ship and the
    // rule is about all of them; a walk that compared two would leave the third free to
    // branch on which chrome is in force with nothing to say so.
    for (const chrome of CHROMES.slice(1)) {
      act(() => useWorkspace.getState().setAppearance({ chromeId: chrome.id }));

      expect(
        drawnWith(),
        `A surface draws itself differently under ${chrome.name} than under ` +
          `${first.name}. The one rule of this design system is that a chrome is one ` +
          `layout and one type scale with a different token set: a component that ` +
          `branches on the chrome is a surface that has to be judged three times for ever.`,
      ).toEqual(reference);

      // The one thing that did move, and it moved to the right place: xterm repaints its
      // viewport in the `--terminal` the new chrome's theme selects. A pane still showing
      // the old one would be the failure that hides behind the assertion above passing.
      expect(viewportBackground(), chrome.name).toBe(terminalPainted());
    }

    // And the light theme's terminal and the dark theme's really are two colours, so the
    // repaint above could have been observed rather than being comparisons against one
    // value. Paper is the light chrome.
    const painted = new Set<string>();
    for (const chrome of CHROMES) {
      act(() => useWorkspace.getState().setAppearance({ chromeId: chrome.id }));
      painted.add(viewportBackground());
    }
    expect(painted.size).toBe(2);

    // **One class does change, and it is on the root, which `drawnWith` does not read.**
    // Since spec 048 `applyChrome` puts `dark` on the document element under a dark
    // chrome, because that class is how the redrawn components' theme is selected. It is
    // the one class a switch may move, it is not a component's, and it is asserted here
    // so that "no class" above is read as "no component's class" rather than as untrue.
    for (const chrome of CHROMES) {
      act(() => useWorkspace.getState().setAppearance({ chromeId: chrome.id }));
      expect([...document.documentElement.classList], chrome.name).toEqual(
        chrome.appearance === "dark" ? ["dark"] : [],
      );
    }
  });

  it("repaints_the_root_rather_than_only_moving_the_stored_id", async () => {
    await mountApp();
    const root = document.documentElement;

    for (const chrome of CHROMES) {
      act(() => useWorkspace.getState().setAppearance({ chromeId: chrome.id }));
      expect(root.dataset.appearance, chrome.id).toBe(chrome.appearance);
      expect(root.style.getPropertyValue("--tervin-panel"), chrome.id).toBe(
        chrome.tokens.panel,
      );
      // One of the superset's tokens as well, so a switch that repainted the colours and
      // left the material behind would fail here rather than inside a component.
      expect(root.style.getPropertyValue("--tervin-glass-blur"), chrome.id).toBe(
        chrome.tokens.glassBlur,
      );
    }
    // Two dark chromes and one light one, so `data-appearance` above is not one answer
    // repeated three times.
    expect(new Set(CHROMES.map((c) => c.appearance)).size).toBe(2);
  });

  it("leaves_the_palette_exactly_where_it_was", async () => {
    // The failure the split exists to prevent, stated as a claim about the record: a
    // user's prompt is drawn out of the sixteen ANSI colours, and before 20.4 the OS
    // going dark swapped a whole theme and took those with it.
    await mountApp();
    act(() =>
      useWorkspace.getState().setAppearance({ themeId: "nocturne", chromeId: GRAPHITE_CHROME_ID }),
    );

    for (const chrome of CHROMES) {
      act(() => useWorkspace.getState().setAppearance({ chromeId: chrome.id }));
      expect(useWorkspace.getState().appearance.themeId, chrome.id).toBe("nocturne");
    }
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
