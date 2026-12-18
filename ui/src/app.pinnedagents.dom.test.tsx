/**
 * @vitest-environment jsdom
 *
 * The pinned Agents panel's place in the window (spec 048 T066, `design/screens/Wide.html`).
 *
 * A 340px column at the Terminal's right, drawn only while the well beside it still holds
 * eighty columns: the inspector's arithmetic with the panel's width in place of its own.
 * ⌘B pins and unpins it, and the pin is remembered across a restart as `agentsPanelPinned`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { useWorkspace } from "./lib/store";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";

const panel = () => document.querySelector('[data-testid="pinned-agents"]');

beforeAll(installBrowserGaps);
beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setWindowWidth(1024);
});

describe("the pinned Agents panel", () => {
  it("the_pinned_panel_appears_only_when_eighty_columns_remain", async () => {
    // The full sidebar (256), the panel (340), the pane's chrome (32) and eighty columns at
    // the default 13px: 1271 holds them, 1270 does not.
    setWindowWidth(1271);
    useWorkspace.setState({ agentsPanelPinned: true, railExpanded: true });
    await mountApp();
    // Lazy, so its chunk is awaited once.
    await waitFor(() => expect(panel(), "the panel is not drawn where eighty columns remain").not.toBeNull());

    await act(async () => {
      setWindowWidth(1270);
      window.dispatchEvent(new Event("resize"));
    });
    expect(panel(), "the panel took the well under eighty columns").toBeNull();
    // The window decided, not the person: the pin is kept for when the window is wide again.
    expect(useWorkspace.getState().agentsPanelPinned).toBe(true);

    await act(async () => {
      setWindowWidth(1600);
      window.dispatchEvent(new Event("resize"));
    });
    expect(panel()).not.toBeNull();
  });

  it("unpinning_is_remembered", async () => {
    setWindowWidth(1600);
    const set = vi.mocked(api.settingsSet);
    const { container } = await mountApp();
    const input = container.querySelector(".terminal-surface .xterm-helper-textarea")!;

    // ⌘B pins it, and the pin is written where a restart will read it.
    let reached = true;
    act(() => {
      reached = pressKey(input, "b", { meta: true }).reachedTarget;
    });
    expect(reached).toBe(false);
    expect(useWorkspace.getState().agentsPanelPinned).toBe(true);
    await waitFor(() => expect(panel()).not.toBeNull());
    expect(set).toHaveBeenLastCalledWith("agentsPanelPinned", "true");

    act(() => {
      pressKey(input, "b", { meta: true });
    });
    expect(useWorkspace.getState().agentsPanelPinned).toBe(false);
    expect(panel()).toBeNull();
    expect(set).toHaveBeenLastCalledWith("agentsPanelPinned", "false");

    // A restart reads the stored answer back.
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "agentsPanelPinned" ? "true" : null,
    );
    await act(async () => {
      useWorkspace.setState({ agentsPanelPinned: false });
      await useWorkspace.getState().loadAppearance();
    });
    expect(useWorkspace.getState().agentsPanelPinned).toBe(true);
  });
});
