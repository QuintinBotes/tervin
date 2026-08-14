/**
 * @vitest-environment jsdom
 *
 * A running terminal takes the theme sync chose, not the one in the picker.
 *
 * The half of "follow the system" that is easiest to leave behind. The chrome is drawn
 * from CSS custom properties and follows the moment `App.tsx` re-runs; a pane is drawn
 * by xterm from a palette pushed into it, so a pane still reading `appearance.themeId`
 * would keep the manual colours while everything around it went light — and it would
 * look like a rendering bug rather than like the missing line it is.
 *
 * Asserted off a real `Terminal`, opened, through the background colour xterm's DOM
 * renderer writes onto the viewport. Not the store, not the props: the pixels' own
 * source. `terminal-currentline.dom.test.tsx` sets the same stage for the same reason.
 *
 * One line these do *not* pin, said rather than left to be discovered: the palette the
 * `Terminal` constructor is handed. React runs the mount effect and the appearance
 * effect in one commit, so the constructor's theme is overwritten before anything
 * paints and reverting it to the manual theme leaves both tests green. It is written
 * correctly anyway — a terminal built with the wrong colours and corrected a
 * microtask later is right by accident — but the evidence below is about the applied
 * palette, not about that argument.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability } from "./TerminalPane";
import { findTheme } from "../design/themes";

const PANE = "pane_themesync";

beforeAll(() => {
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
      themeSync: true,
      themeId: "ember",
      lightThemeId: "paper",
      darkThemeId: "tervin-dark",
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

/** `#RRGGBB` as the `rgb(r, g, b)` jsdom reports back. */
function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

describe("a pane under a theme that follows the system", () => {
  it("is_painted_with_the_half_the_system_is_on_rather_than_the_manual_theme", async () => {
    const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));

    const viewport = view.container.querySelector(".xterm-viewport") as HTMLElement;
    // `tervin-dark`, the dark half — not `ember`, which is what the picker is on. A
    // pane whose appearance came from `appearance.themeId` would sit in ember's colours
    // inside a workspace drawn in the system's, which reads as a rendering fault.
    expect(viewport.style.backgroundColor).toBe(rgb(findTheme("tervin-dark").surface.terminalBg));
    expect(viewport.style.backgroundColor).not.toBe(rgb(findTheme("ember").surface.terminalBg));
  });

  it("repaints_in_place_when_the_system_changes_under_it", async () => {
    const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
    const viewport = view.container.querySelector(".xterm-viewport") as HTMLElement;

    // What arrives from `tauri://theme-changed`, through the store, exactly as App.tsx
    // passes it on.
    act(() => useWorkspace.getState().observeSystemAppearance("light"));

    await waitFor(() =>
      expect(viewport.style.backgroundColor).toBe(rgb(findTheme("paper").surface.terminalBg)),
    );
    // In place: the same element, so the session underneath it was not restarted. A
    // remount here would kill the shell, which is the reason appearance is applied to a
    // live terminal rather than by rebuilding one.
    expect(view.container.querySelector(".xterm-viewport")).toBe(viewport);
  });
});
