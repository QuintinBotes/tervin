/**
 * @vitest-environment jsdom
 *
 * A running terminal follows the chrome sync chose, and keeps its own palette.
 *
 * The half of "follow the system" that is easiest to leave behind. The chrome is drawn
 * from CSS custom properties and follows the moment `App.tsx` re-runs; a pane is drawn
 * by xterm from an object pushed into it, so a pane that was never told would keep the
 * old well while everything around it went light — and it would look like a rendering
 * bug rather than like the missing line it is.
 *
 * Since spec 20.4 that is the *whole* of what the system setting moves. The sixteen
 * colours belong to the palette, which the OS has no business in: a user whose room gets
 * dark must not watch powerlevel10k change colour. So both claims are here: the well
 * follows, the palette does not. Since spec 048 the well is the theme's `--terminal`,
 * selected by the `dark` class `App` sets from the chrome sync resolves to, so the pane
 * is mounted under a stand-in for that one effect.
 *
 * Asserted off a real `Terminal`, opened: the well through the background colour xterm's
 * DOM renderer writes onto the viewport, and the palette through the colour object the
 * `Terminal` is actually holding. Not the store, not the props.
 * `terminal-currentline.dom.test.tsx` sets the same stage for the same reason.
 *
 * One line these do *not* pin, said rather than left to be discovered: the colours the
 * `Terminal` constructor is handed. React runs the mount effect and the appearance
 * effect in one commit, so the constructor's theme is overwritten before anything
 * paints and reverting it would leave both tests green. It is written correctly anyway
 * — a terminal built with the wrong colours and corrected a microtask later is right by
 * accident — but the evidence below is about the applied object, not that argument.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useLayoutEffect } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, activeChromeId, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability, paneRenderedColours } from "./TerminalPane";
import { PAPER_CHROME_ID, applyChrome, findChrome, findPalette } from "../design/themes";
import { THEME_CSS, installThemeSheet, terminalPainted } from "../design/themesheet.testkit";

const PANE = "pane_themesync";

beforeAll(() => {
  installThemeSheet();
  // jsdom gaps rather than product behaviour, exactly as in `terminal-select.dom.test.tsx`.
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  // No GPU and no 2D canvas here. The DOM renderer is the one that writes the
  // background onto an element this test can read.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(
    async () =>
      ({
        pane_id: "backend_themesync",
        shell: "zsh",
        integration_installed: true,
        integration_note: null,
      }) as Awaited<ReturnType<typeof api.ptySpawn>>,
  );

  useWorkspace.setState({
    appearance: {
      ...DEFAULT_APPEARANCE,
      theme: "system",
      themeId: "ember",
      chromeId: PAPER_CHROME_ID,
    },
    systemAppearance: "dark",
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** `App`'s chrome effect and nothing else of `App`, around one pane. */
function UnderTheChrome() {
  const appearance = useWorkspace((s) => s.appearance);
  const system = useWorkspace((s) => s.systemAppearance);
  useLayoutEffect(() => applyChrome(findChrome(activeChromeId(appearance, system))), [
    appearance,
    system,
  ]);
  return <TerminalPane paneId={PANE} active onFocus={() => {}} />;
}

/** The dark theme's `--terminal`, as jsdom reports a painted colour. */
const DARK = (() => {
  const hex = /\.dark\s*\{[^}]*--terminal\s*:\s*(#[0-9a-fA-F]{6})/.exec(THEME_CSS)![1]!;
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
})();

describe("a pane under a theme that follows the system", () => {
  it("takes_its_well_from_the_chrome_the_system_is_on_rather_than_the_stored_one", async () => {
    const view = render(<UnderTheChrome />);
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));

    const viewport = view.container.querySelector(".xterm-scrollable-element") as HTMLElement;
    // The dark theme's terminal, because the system is dark and Glow is the chrome sync
    // resolves dark to. Not Paper's light one, which is what the record holds for when
    // sync is off: a pane whose well came from `chromeId` would sit apart from the
    // workspace around it, which reads as a rendering fault.
    expect(viewport.style.backgroundColor).toBe(DARK);
    expect(viewport.style.backgroundColor).toBe(terminalPainted());
    // And the palette is the picker's, untouched by any of that.
    expect(paneRenderedColours(PANE)!.magenta).toBe(findPalette("ember").ansi.magenta);
  });

  it("repaints_in_place_when_the_system_changes_under_it", async () => {
    const view = render(<UnderTheChrome />);
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
    const viewport = view.container.querySelector(".xterm-scrollable-element") as HTMLElement;

    // What arrives from `tauri://theme-changed`, through the store, exactly as App.tsx
    // passes it on.
    act(() => useWorkspace.getState().observeSystemAppearance("light"));

    expect(findChrome(activeChromeId(useWorkspace.getState().appearance, "light")).id).toBe(
      PAPER_CHROME_ID,
    );
    await waitFor(() => expect(viewport.style.backgroundColor).not.toBe(DARK));
    expect(viewport.style.backgroundColor).toBe(terminalPainted());
    // The prompt did not move with it. This is the failure the split exists to prevent:
    // fifteen palettes exist because a prompt framework draws itself out of the sixteen,
    // and an OS setting repainting those would recolour a user's prompt at sunset.
    expect(paneRenderedColours(PANE)!.magenta).toBe(findPalette("ember").ansi.magenta);
    // In place: the same element, so the session underneath it was not restarted. A
    // remount here would kill the shell, which is the reason appearance is applied to a
    // live terminal rather than by rebuilding one.
    expect(view.container.querySelector(".xterm-scrollable-element")).toBe(viewport);
  });
});
