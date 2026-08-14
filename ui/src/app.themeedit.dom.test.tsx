/**
 * @vitest-environment jsdom
 *
 * A theme saved in the editor reaches the screen, including while sync is on.
 *
 * `settings.themes.dom.test.tsx` owns what the editor stores and what it flags. This
 * file owns the step after: that the workspace and the terminals in it are actually
 * repainted. The two are separate because the store can be completely right while
 * nothing moves — the registry is module state, and `set({ customThemes })` changes no
 * field that `App`'s theme effect or `TerminalPane`'s appearance effect key on. Both
 * bugs this covers looked like a save that did nothing, with no message anywhere.
 *
 * Asserted on the real mounted app, through the custom properties the whole interface
 * is drawn from and the background xterm's DOM renderer writes onto its viewport.
 * Neither is the store: they are the closest thing jsdom has to a pixel.
 *
 * With sync off, both cases already worked, so both tests here are written with sync on
 * — which is the configuration in which `appearance.themeId` is not the theme on screen
 * and every shortcut through it goes wrong.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { activeThemeId, useWorkspace } from "./lib/store";
import { findTheme, registerCustomThemes } from "./design/themes";
import { draftFrom, themeFromDraft } from "./design/theme-file";
import type { Theme } from "./design/themes";

/** A custom theme, built through the editor's own draft path rather than cast. */
function customTheme(id: string, name: string, patch: (d: ReturnType<typeof draftFrom>) => void): Theme {
  const draft = draftFrom(findTheme("tervin-dark"), id, name);
  patch(draft);
  const built = themeFromDraft(draft);
  if ("problem" in built) throw new Error(built.problem);
  return built.theme;
}

/** `#RRGGBB` as the `rgb(r, g, b)` jsdom reports back. */
function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  resetWorkspace();
  // Both copies of the list. The registry is module state and outlives `cleanup()`, so
  // one test's theme would otherwise be resolvable in the next one.
  registerCustomThemes([]);
  useWorkspace.setState({ customThemes: [], settingsOpen: false });

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-themeedit",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  registerCustomThemes([]);
  vi.restoreAllMocks();
});

/** The chrome's own accent, read off the element every panel inherits it from. */
function chromeAccent(): string {
  return document.documentElement.style.getPropertyValue("--tervin-accent");
}

/**
 * One control, or a failure naming the selector.
 *
 * `getByTestId` is not usable here: the app is mounted through the harness rather than
 * rendered by this file, and Settings is a fixed-position dialog outside the render
 * container. A bare `querySelector!` would fail two lines later on `null`, which reads
 * as the assertion being wrong rather than the control being absent.
 */
function required(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  expect(found, `no ${selector} on screen`).not.toBeNull();
  return found!;
}

describe("saving a theme while the workspace follows the system", () => {
  it("an_edit_to_the_theme_on_screen_repaints_the_chrome_and_the_open_pane", async () => {
    const mine = customTheme("mine", "Mine", (d) => {
      d.surface.accent = "#3a7d74";
      d.surface.terminalBg = "#0d0f12";
    });
    registerCustomThemes([mine]);

    await mountApp();
    act(() => {
      useWorkspace.setState({ customThemes: [mine], systemAppearance: "dark" });
      // The theme on screen is the dark half of the pair, and `themeId` deliberately
      // names something else: it is the theme sync would go back to. Every version of
      // this bug came from reading that field as "the theme in use".
      useWorkspace.getState().setAppearance({
        themeSync: true,
        themeId: "ember",
        lightThemeId: "tervin-light",
        darkThemeId: "mine",
      });
    });
    expect(activeThemeId(useWorkspace.getState().appearance, "dark")).toBe("mine");

    await act(async () => {
      useWorkspace.setState({ settingsOpen: true });
    });

    // Through the real Settings route: Edit is offered because the applied theme is one
    // the user wrote, which is the only case that reaches this editor with `editing`.
    act(() => fireEvent.click(required('[data-testid="theme-edit"]')));

    const viewport = await waitFor(() => required(".xterm-viewport"));
    expect(viewport.style.backgroundColor).toBe(rgb("#0d0f12"));

    act(() => {
      fireEvent.change(required('[data-testid="theme-colour-accent"]'), {
        target: { value: "#c2703a" },
      });
      fireEvent.change(required('[data-testid="theme-colour-terminalBg"]'), {
        target: { value: "#1b1408" },
      });
    });
    act(() => fireEvent.click(required('[data-testid="theme-save"]')));

    // The registry holds the edit — and so does the screen. The second half is the whole
    // claim: `saveCustomTheme` changes module state and no `appearance` field, so an
    // effect that did not name the registry as an input would leave both of these on the
    // old colours with Save looking like it had done nothing.
    expect(findTheme("mine").surface.accent).toBe("#c2703a");
    await waitFor(() => expect(chromeAccent()).toBe("#c2703a"));
    // The pane is the same element throughout: repainted in place, not rebuilt, because
    // rebuilding it would kill the shell.
    await waitFor(() => expect(viewport.style.backgroundColor).toBe(rgb("#1b1408")));
    expect(document.querySelector(".xterm-viewport")).toBe(viewport);

    // And nothing moved. An edit is not an apply: the theme was already the dark half,
    // and rewriting either field would be a second change nobody asked for.
    const after = useWorkspace.getState().appearance;
    expect(after.darkThemeId).toBe("mine");
    expect(after.themeId).toBe("ember");
  });

  it("save_and_apply_puts_a_new_theme_on_screen_rather_than_only_in_the_picker", async () => {
    await mountApp();
    act(() => {
      useWorkspace.setState({ systemAppearance: "dark" });
      useWorkspace.getState().setAppearance({
        themeSync: true,
        themeId: "ember",
        lightThemeId: "tervin-light",
        darkThemeId: "tervin-dark",
      });
    });

    await act(async () => {
      useWorkspace.setState({ settingsOpen: true });
    });
    act(() => fireEvent.click(required('[data-testid="theme-new"]')));

    // Said before the press, because applying under sync replaces one of two themes and
    // which one depends on what the OS is doing at that moment.
    expect(required('[data-testid="theme-apply-target"]').textContent).toContain(
      "while the system is dark",
    );

    act(() => {
      fireEvent.change(required('[data-testid="theme-colour-accent"]'), {
        target: { value: "#7fd4c8" },
      });
    });
    act(() => fireEvent.click(required('[data-testid="theme-save"]')));

    // Applied, in the sense the button's label claims: it is the theme in force and the
    // chrome is drawn in it. Writing `themeId` here — the pre-fix behaviour — stored a
    // choice nothing reads and left the workspace on Tervin Dark.
    const s = useWorkspace.getState();
    expect(s.customThemes.map((t) => t.id)).toEqual(["tervin-dark-copy"]);
    expect(activeThemeId(s.appearance, s.systemAppearance)).toBe("tervin-dark-copy");
    expect(s.appearance.darkThemeId).toBe("tervin-dark-copy");
    await waitFor(() => expect(chromeAccent()).toBe("#7fd4c8"));

    // Only the half in force. The light half is the theme for the appearance the system
    // is *not* on, and applying a theme now says nothing about what to show after the OS
    // flips; `themeId` is untouched for the same reason.
    expect(s.appearance.lightThemeId).toBe("tervin-light");
    expect(s.appearance.themeId).toBe("ember");
  });
});
