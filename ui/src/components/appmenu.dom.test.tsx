/**
 * @vitest-environment jsdom
 *
 * The application menu: the rows it refuses to have, and where the rest of them go.
 *
 * Warp's account menu carries *Log out · Upgrade · Invite a friend · Join our Slack*.
 * Tervin has no account, no login, no telemetry and no paid tier, and the hosted half is
 * refused permanently rather than deferred, so four of those eleven rows are absent on
 * purpose. A row implying one would be a capability claimed by a menu item, which is the
 * cheapest way there is to break the honesty rule, and that is the claim here worth a
 * test of its own. The others are that each row reaches the state it names.
 *
 * Driven through the real workspace rather than through a component mounted alone,
 * because what a row is asserted against is the shell state it moves: Settings open, the
 * keyboard reference open, the Debug surface selected.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";

/** The id the stubbed `ptySpawn` hands back when the window opens its pane. */
const BACKEND_PANE = "backend-pane-1";

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Open the menu and wait for the card. */
async function openMenu(view: RenderResult): Promise<HTMLElement> {
  fireEvent.click(await view.findByTestId("app-menu-button"));
  return view.findByTestId("app-menu");
}

describe("what the application menu is not", () => {
  it("offers_no_account_no_login_and_no_paid_tier", async () => {
    const view = await mountApp();
    const menu = await openMenu(view);
    const text = (menu.textContent ?? "").toLowerCase();

    // Four of Warp's eleven rows. Tervin has no account, no telemetry, no login and no
    // paid tier, and the hosted half is refused permanently rather than deferred — so a
    // row implying one would be a capability claimed by a menu item, which is the
    // cheapest way there is to break the honesty rule.
    for (const refused of ["log out", "sign in", "sign out", "upgrade to", "invite", "slack"]) {
      expect(text, `the menu offers "${refused}"`).not.toContain(refused);
    }
  });
});

describe("where the rest of the menu goes", () => {
  it("reaches_settings_the_keyboard_reference_and_the_log", async () => {
    const view = await mountApp();

    for (const [row, reached] of [
      ["app-menu-settings", () => useWorkspace.getState().surface === "settings"],
      ["app-menu-keyboard", () => useWorkspace.getState().referenceOpen],
      ["app-menu-log", () => useWorkspace.getState().surface === "debug"],
    ] as const) {
      await openMenu(view);
      fireEvent.click(await view.findByTestId(row));
      // Each destination is a state the shell already has, which is the point: this menu
      // is a home for routes rather than new machinery, and a row wired to nothing would
      // sit there silently instead.
      expect(reached(), `${row} reached nothing`).toBe(true);
      act(() => useWorkspace.setState({ surface: "terminal", referenceOpen: false }));
    }
  });

  it("closes_on_escape_without_reaching_for_an_overlay_that_is_not_there", async () => {
    const view = await mountApp();
    const menu = await openMenu(view);

    fireEvent.keyDown(menu, { key: "Escape" });

    await waitFor(() => expect(view.queryByTestId("app-menu")).toBeNull());
  });
});
