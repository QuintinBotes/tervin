/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { installBrowserGaps, resetWorkspace } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { CommandPalette } from "./CommandPalette";
import saver from "./sleepy-mode.html?raw";

beforeAll(installBrowserGaps);
afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
});

it("the_palette_offers_sleepy_mode_and_requests_it_on_selection", async () => {
  resetWorkspace();
  useWorkspace.setState({ paletteOpen: true, layouts: { configurations: [], unreadable: [] } });
  vi.spyOn(api, "connections").mockResolvedValue({
    shells: [], ssh_hosts: [], ssh_warnings: [], multiplexers: [], wsl: [],
    tmux_control_mode: { level: "supported" },
  });
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "gitBranches").mockResolvedValue([]);
  vi.spyOn(api, "gitLog").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "variableSets").mockResolvedValue([]);
  const invoke = vi.fn();
  mockIPC(invoke);
  const view = render(<CommandPalette onNewPane={() => {}} />);
  const input = view.getByTestId("palette-input");
  await act(async () => {
    fireEvent.change(input, { target: { value: "Sleepy Mode" } });
  });
  const row = view.getByText("Sleepy Mode", { exact: true });
  await act(async () => {
    fireEvent.click(row);
  });
  expect(invoke).toHaveBeenCalledWith("plugin:event|emit", { event: "sleepy-mode://start", payload: undefined });
  expect(useWorkspace.getState().paletteOpen).toBe(false);
});

it("reduce_motion_draws_the_saver_without_any_animation", () => {
  const page = new DOMParser().parseFromString(saver, "text/html");
  const style = document.importNode(page.querySelector("style")!, true);
  document.head.append(style);
  try {
    expect(page.querySelector("svg")).not.toBeNull();
    const rules = Array.from(style.sheet!.cssRules);
    const animates = (rule: CSSRule) => rule instanceof CSSStyleRule
      && rule.style.getPropertyValue("animation") !== "";
    expect(rules.some(animates)).toBe(false);
    const motion = rules.filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule);
    expect(motion.map((rule) => rule.conditionText)).toEqual(["(prefers-reduced-motion: no-preference)"]);
    expect(Array.from(motion[0]!.cssRules).some(animates)).toBe(true);
  } finally {
    style.remove();
  }
});
