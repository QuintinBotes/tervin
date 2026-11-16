/**
 * @vitest-environment jsdom
 *
 * A palette saved in the editor reaches the screen.
 *
 * `settings.themes.dom.test.tsx` owns what the editor stores and what it flags. This
 * file owns the step after: that the open terminals are actually repainted. The two are
 * separate because the store can be completely right while nothing moves — the registry
 * is module state, and `set({ customPalettes })` changes no field that `TerminalPane`'s
 * appearance effect keys on. The bug this covers looked like a save that did nothing,
 * with no message anywhere.
 *
 * Asserted on the real mounted app, through the colour object the live `Terminal` holds
 * and the custom properties the interface is drawn from. Neither is the store: they are
 * the closest thing jsdom has to a pixel.
 *
 * **Spec 20.4 halved the claim and added a second one.** An edit used to be able to
 * repaint the chrome, because a theme carried the workspace's furniture as well as the
 * terminal's colours; a palette cannot, and "the chrome did not move" is now the thing
 * worth asserting beside "the pane did". Sync is still switched on throughout, because
 * that is the configuration in which the two used to be confused for each other.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { paneRenderedColours } from "./components/TerminalPane";
import {
  DEFAULT_CHROME_ID,
  GLOW_CHROME_ID,
  findChrome,
  findPalette,
  registerCustomPalettes,
} from "./design/themes";
import { draftFrom, paletteFromDraft } from "./design/theme-file";
import type { TerminalPalette } from "./design/themes";

/** A custom palette, built through the editor's own draft path rather than cast. */
function customPalette(
  id: string,
  name: string,
  patch: (d: ReturnType<typeof draftFrom>) => void,
): TerminalPalette {
  const draft = draftFrom(findPalette("tervin-dark"), id, name);
  patch(draft);
  const built = paletteFromDraft(draft);
  if ("problem" in built) throw new Error(built.problem);
  return built.palette;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  resetWorkspace();
  // Both copies of the list. The registry is module state and outlives `cleanup()`, so
  // one test's palette would otherwise be resolvable in the next one.
  registerCustomPalettes([]);
  useWorkspace.setState({ customPalettes: [], surface: "terminal" });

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
  registerCustomPalettes([]);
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

/** The one open pane's id, which the harness spawns on mount. */
function onlyPaneId(): string {
  const ids = Object.keys(useWorkspace.getState().panes);
  expect(ids, "the harness should have opened exactly one pane").toHaveLength(1);
  return ids[0]!;
}

describe("saving a palette while the workspace follows the system", () => {
  it("an_edit_to_the_palette_on_screen_repaints_the_open_pane", async () => {
    const mine = customPalette("mine", "Mine", (d) => {
      d.text.foreground = "#c8d4d2";
      d.ansi.magenta = "#a06fc0";
    });
    registerCustomPalettes([mine]);

    await mountApp();
    act(() => {
      useWorkspace.setState({ customPalettes: [mine], systemAppearance: "dark" });
      useWorkspace.getState().setAppearance({ themeSync: true, themeId: "mine" });
    });
    const paneId = onlyPaneId();
    await waitFor(() => expect(paneRenderedColours(paneId)!.foreground).toBe("#c8d4d2"));
    const accentBefore = chromeAccent();

    await act(async () => {
      useWorkspace.setState({ surface: "settings" });
    });

    // Through the real Settings route: Edit is offered because the applied palette is
    // one the user wrote, which is the only case that reaches this editor with `editing`.
    // Waited for, because Settings is fetched when it is opened.
    // The first fetch of the chunk outlasts waitFor's one second on a loaded machine.
    await waitFor(() => required('[data-testid="theme-edit"]'), { timeout: 30_000 });
    act(() => fireEvent.click(required('[data-testid="theme-edit"]')));

    const viewport = await waitFor(() => required(".xterm-scrollable-element"));

    act(() => {
      fireEvent.change(required('[data-testid="theme-colour-foreground"]'), {
        target: { value: "#e8d8b0" },
      });
      fireEvent.change(required('[data-testid="theme-colour-magenta"]'), {
        target: { value: "#c2703a" },
      });
    });
    act(() => fireEvent.click(required('[data-testid="theme-save"]')));

    // The registry holds the edit — and so does the pane. The second half is the whole
    // claim: `saveCustomPalette` changes module state and no `appearance` field, so an
    // effect that did not name the registry as an input would leave the terminal on the
    // old colours with Save looking like it had done nothing.
    expect(findPalette("mine").ansi.magenta).toBe("#c2703a");
    await waitFor(() => expect(paneRenderedColours(paneId)!.foreground).toBe("#e8d8b0"));
    expect(paneRenderedColours(paneId)!.magenta).toBe("#c2703a");
    // The same element throughout: repainted in place, not rebuilt, because rebuilding
    // it would kill the shell.
    expect(document.querySelector(".xterm-scrollable-element")).toBe(viewport);

    // And the chrome did not move, which since 20.4 is half of what a palette *is*. The
    // furniture is Glow's under a dark system whatever the sixteen colours do, Glow being
    // the chrome "follow the system" resolves dark to.
    expect(chromeAccent()).toBe(accentBefore);
    expect(chromeAccent()).toBe(findChrome(GLOW_CHROME_ID).tokens.acc);
    // Nothing else moved either. An edit is not an apply.
    expect(useWorkspace.getState().appearance.themeId).toBe("mine");
  });

  it("save_and_apply_puts_a_new_palette_in_force_rather_than_only_in_the_picker", async () => {
    await mountApp();
    act(() => {
      useWorkspace.setState({ systemAppearance: "dark" });
      useWorkspace.getState().setAppearance({ themeSync: true, themeId: "ember" });
    });
    const paneId = onlyPaneId();

    await act(async () => {
      useWorkspace.setState({ surface: "settings" });
    });
    // Waited for, because Settings is fetched when it is opened.
    await waitFor(() => required('[data-testid="theme-new"]'));
    act(() => fireEvent.click(required('[data-testid="theme-new"]')));

    // The sentence that used to be needed here is gone with the pair it was about:
    // applying under sync used to replace one of two themes and which one depended on
    // what the OS was doing. A palette is one choice now, so a warning about which half
    // it lands on would be describing machinery the product no longer has.
    expect(document.querySelector('[data-testid="theme-apply-target"]')).toBeNull();

    act(() => {
      fireEvent.change(required('[data-testid="theme-colour-foreground"]'), {
        target: { value: "#7fd4c8" },
      });
    });
    act(() => fireEvent.click(required('[data-testid="theme-save"]')));

    // Applied, in the sense the button's label claims: it is the palette in force and
    // the open pane is drawn in it.
    const s = useWorkspace.getState();
    // A copy of `ember`, because that is the palette in force — and with the pair gone
    // there is no second answer to what "the palette in force" means under sync.
    expect(s.customPalettes.map((p) => p.id)).toEqual(["ember-copy"]);
    expect(s.appearance.themeId).toBe("ember-copy");
    await waitFor(() => expect(paneRenderedColours(paneId)!.foreground).toBe("#7fd4c8"));

    // Sync is still on and is still about the chrome alone. Applying a palette says
    // nothing about what to show after the OS flips.
    expect(s.appearance.themeSync).toBe(true);
    expect(s.appearance.chromeId).toBe(DEFAULT_CHROME_ID);
  });
});
