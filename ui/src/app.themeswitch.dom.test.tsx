/**
 * @vitest-environment jsdom
 *
 * Switching the theme moves custom properties and two classes on the root, and nothing in
 * any component.
 *
 * Spec 048 replaced the three chromes with two themes, and the rule the chrome switch was
 * held to holds over the themes: *"a component never branches on theme, only tokens do"*.
 * So the whole mounted workspace is walked once per theme and every element's class list
 * and inline style is compared against the first. The only element allowed to differ is
 * `document.documentElement`, which is where `applyTheme` writes.
 *
 * The migration from a stored chrome is here as well, because it is what decides which of
 * the two a person who upgraded opens in.
 *
 * What this cannot reach: whether the values look right. jsdom paints nothing; that is
 * `theme.test.ts` for the measurable half and the window for the rest.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import {
  DEFAULT_APPEARANCE,
  appearanceFromStored,
  themeFromStored,
  useWorkspace,
  type Theme,
} from "./lib/store";
import { installThemeSheet, terminalPainted } from "./design/themesheet.testkit";
import { mergeLikeTheHost } from "./settingsrows.harness";

beforeAll(() => {
  installThemeSheet();
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-themeswitch",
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

const THEMES: Theme[] = ["light", "dark", "system"];

describe("switching the theme", () => {
  it("a_switch_changes_one_class_on_the_root_and_no_component", async () => {
    await mountApp();

    act(() => useWorkspace.getState().setAppearance({ theme: "light" }));
    const reference = drawnWith();
    // An empty body would make two empty lists equal and check nothing.
    expect(reference.length).toBeGreaterThan(50);
    expect(viewportBackground()).toBe(terminalPainted());
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    act(() => useWorkspace.getState().setAppearance({ theme: "dark" }));
    expect(
      drawnWith(),
      "A surface draws itself differently under the dark theme than under the light one. " +
        "A theme is a token set; a component that branches on it has to be judged twice for ever.",
    ).toEqual(reference);
    // The one thing that moved inside the window: xterm repainted in the dark `--terminal`.
    expect(viewportBackground()).toBe(terminalPainted());
    expect([...document.documentElement.classList]).toEqual(["dark"]);

    // And the two terminals really are two colours, so the repaint was observed.
    const painted = new Set<string>();
    for (const theme of ["light", "dark"] as const) {
      act(() => useWorkspace.getState().setAppearance({ theme }));
      painted.add(viewportBackground());
    }
    expect(painted.size).toBe(2);
  });

  it("system_follows_the_system_and_changes_when_it_does", async () => {
    await mountApp();
    const root = document.documentElement;
    act(() => useWorkspace.getState().setAppearance({ theme: "system" }));
    act(() => useWorkspace.getState().observeSystemAppearance("light"));
    expect(root.classList.contains("dark")).toBe(false);
    // The WebView's own controls and scrollbars, and a `prefers-color-scheme` rule.
    expect(root.style.colorScheme).toBe("light");
    expect(root.dataset.appearance).toBe("light");
    act(() => useWorkspace.getState().observeSystemAppearance("dark"));
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
    expect(root.dataset.appearance).toBe("dark");
    // A system that cannot be read is the design's default, dark, and not a guess at light.
    act(() => useWorkspace.getState().observeSystemAppearance("unreadable"));
    expect(root.classList.contains("dark")).toBe(true);
    // A chosen theme is not moved by the system.
    act(() => useWorkspace.getState().setAppearance({ theme: "light" }));
    act(() => useWorkspace.getState().observeSystemAppearance("dark"));
    expect(root.classList.contains("dark")).toBe(false);
  });

  it("always_dark_keeps_the_terminal_dark_under_the_light_theme", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setAppearance({ theme: "dark" }));
    const dark = viewportBackground();
    act(() =>
      useWorkspace.getState().setAppearance({ theme: "light", terminalColours: "dark" }),
    );
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("terminal-dark")).toBe(true);
    expect(viewportBackground()).toBe(dark);
    act(() => useWorkspace.getState().setAppearance({ terminalColours: "follow" }));
    expect(viewportBackground()).not.toBe(dark);
  });

  it("leaves_the_palette_exactly_where_it_was", async () => {
    // A prompt is drawn out of the sixteen ANSI colours; a theme switch must not take them.
    await mountApp();
    act(() => useWorkspace.getState().setAppearance({ themeId: "nocturne" }));
    for (const theme of THEMES) {
      act(() => useWorkspace.getState().setAppearance({ theme }));
      expect(useWorkspace.getState().appearance.themeId, theme).toBe("nocturne");
    }
    act(() => useWorkspace.getState().observeSystemAppearance("light"));
    expect(useWorkspace.getState().appearance.themeId).toBe("nocturne");
  });
});

describe("a stored chrome, read by this build", () => {
  it("a_stored_chrome_becomes_the_theme_of_the_same_appearance", () => {
    const from = (stored: Record<string, unknown>) => appearanceFromStored(stored).theme;
    expect(from({ chromeId: "paper" })).toBe("light");
    expect(from({ chromeId: "glow" })).toBe("dark");
    expect(from({ chromeId: "graphite" })).toBe("dark");
    expect(from({ chromeId: "glow", themeSync: true })).toBe("system");
    expect(from({ chromeId: "paper", themeSync: true })).toBe("system");
    // An id this build never shipped is dark, and the caller is told which id it was.
    expect(from({ chromeId: "aurora" })).toBe("dark");
    expect(themeFromStored({ chromeId: "aurora" }).unknownChrome).toBe("aurora");
    expect(themeFromStored({ chromeId: "paper" }).unknownChrome).toBeNull();
    // A record that already chose a theme keeps it whatever its old chrome says.
    expect(from({ chromeId: "paper", theme: "dark" })).toBe("dark");
    expect(from({ theme: "system" })).toBe("system");
    // Nothing stored is the design's default.
    expect(DEFAULT_APPEARANCE.theme).toBe("dark");
    expect(appearanceFromStored(null).theme).toBe("dark");
  });

  it("an_unknown_stored_chrome_is_said_out_loud_at_startup", async () => {
    vi.spyOn(api, "settingsGet").mockImplementation(async (key: string) =>
      key === "appearance" ? JSON.stringify({ chromeId: "aurora" }) : null,
    );
    await useWorkspace.getState().loadAppearance();
    expect(useWorkspace.getState().appearance.theme).toBe("dark");
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("aurora");
  });

  it("a_stored_palette_and_custom_palettes_survive_the_migration", () => {
    const a = appearanceFromStored({
      chromeId: "paper",
      themeId: "nocturne",
      fontFamily: "Iosevka",
      fontSize: 15,
    });
    expect(a.theme).toBe("light");
    expect(a.themeId).toBe("nocturne");
    expect(a.fontFamily).toBe("Iosevka");
    expect(a.fontSize).toBe(15);
    // A custom palette id is kept as written: it is resolved against the registry later,
    // and the migration is not where a palette is judged.
    expect(appearanceFromStored({ chromeId: "glow", themeId: "custom-mine" }).themeId).toBe(
      "custom-mine",
    );
  });

  it("the_three_chrome_keys_are_read_once_and_never_again", async () => {
    const a = appearanceFromStored({ chromeId: "graphite", themeSync: false, quietChrome: false });
    expect(a.theme).toBe("dark");
    // Quiet chrome off drew the four readouts there were, so those start on.
    expect(a.readouts).toEqual({
      tokens: true, cost: true, load: true, versions: true, python: false, node: false, kube: false,
    });
    for (const key of ["chromeId", "themeSync", "quietChrome"]) {
      expect(Object.keys(a), key).not.toContain(key);
    }

    // And what is persisted after the next change carries none of them either.
    vi.spyOn(api, "settingsGet").mockImplementation(async (key: string) =>
      key === "appearance" ? JSON.stringify({ chromeId: "paper", quietChrome: true }) : null,
    );
    mergeLikeTheHost();
    const saved = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    await useWorkspace.getState().loadAppearance();
    act(() => useWorkspace.getState().setAppearance({ fontSize: 14 }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    // The old ones stay in the row, which is merged (#1022), and are read no more once these are there.
    const written = JSON.parse(saved.mock.calls.at(-1)![1]) as Record<string, unknown>;
    expect(written).toMatchObject({ theme: "light", readouts: { tokens: false }, fontSize: 14 });
    expect(appearanceFromStored({ ...written, theme: "dark", quietChrome: false })).toMatchObject({
      theme: "dark",
      readouts: { tokens: false },
    });
  });
});
