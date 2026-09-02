/**
 * @vitest-environment jsdom
 *
 * The wire between the operating system and the theme.
 *
 * `store.themesync.test.ts` owns what happens when a change is observed, and
 * `crates/tervin-app/tests/system_color_scheme.rs` owns what the resulting report does
 * to a running program. Between them is a single line in `App.tsx`, and it is the kind
 * of line that is invisible when it is missing: without the subscription every test in
 * both of those files still passes, the toggle still moves, the pair still saves — and
 * nothing ever happens when the user changes their system setting.
 *
 * So what is asserted here is the subscription itself, on the real mounted app, by
 * delivering the event through the handler `api.on` was actually given. The payload is
 * the string Tauri emits (`Theme` serialises through its `Display`, which writes
 * "light" and "dark"), not a shape invented for the test.
 *
 * What this cannot reach: that macOS emits the event at all. Nobody has changed the
 * system setting and watched.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { activeChromeId, useWorkspace } from "./lib/store";
import { GLOW_CHROME_ID, PAPER_CHROME_ID, findChrome } from "./design/themes";

/** Every handler the app registered, by event name. */
let listeners: Map<string, (payload: unknown) => void>;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  listeners = new Map();
  resetWorkspace();

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  // The rest of the boundary is absent rather than stubbed, which is this harness's
  // whole arrangement — every other call rejects on its own and the app carries on.
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-themesync",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Deliver one `tauri://theme-changed`, as the host emits it. */
function systemChangesTo(theme: string) {
  const handler = listeners.get("tauri://theme-changed");
  if (!handler) throw new Error("the app never subscribed to tauri://theme-changed");
  act(() => handler(theme));
}

/** The chrome the workspace is painted with right now. */
function inForce(): string {
  const s = useWorkspace.getState();
  return activeChromeId(s.appearance, s.systemAppearance);
}

describe("the system appearance reaching the app", () => {
  it("a_theme_changed_event_moves_the_workspace_onto_the_matching_chrome", async () => {
    await mountApp();
    act(() => {
      useWorkspace.getState().setAppearance({ themeSync: true, themeId: "ember" });
      useWorkspace.getState().observeSystemAppearance("dark");
    });
    // Dark is Glow, the default chrome, rather than Graphite: there are two dark chromes
    // and sync names the product's own.
    expect(inForce()).toBe(GLOW_CHROME_ID);

    systemChangesTo("light");

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe(PAPER_CHROME_ID);

    // And the chrome is actually repainted, not merely the store updated. These are the
    // custom properties the whole interface is drawn from, read off the real root
    // element — `data-appearance` is what a light chrome flips, and the panel colour is
    // Paper's own rather than Glow's.
    const root = document.documentElement;
    expect(root.dataset.appearance).toBe("light");
    expect(root.style.getPropertyValue("--tervin-panel")).toBe(
      findChrome(PAPER_CHROME_ID).tokens.panel,
    );
    // The terminal palette did not move with it, which is the whole of spec 20.4: the
    // sixteen colours a prompt draws itself out of are not the operating system's to
    // change.
    expect(useWorkspace.getState().appearance.themeId).toBe("ember");
  });

  it("a_payload_neither_branch_recognises_leaves_the_last_observation_standing", async () => {
    await mountApp();
    act(() => useWorkspace.getState().observeSystemAppearance("dark"));

    // A theme name a later Tauri might add. Dropped rather than guessed at: the app
    // stays on what it last actually saw, which is the honest reading of not knowing —
    // and it is the same rule the host command follows, where an unrecognised `Theme`
    // is refused by name instead of being rounded to one of the two.
    systemChangesTo("sepia");

    expect(useWorkspace.getState().systemAppearance).toBe("dark");
  });
});
