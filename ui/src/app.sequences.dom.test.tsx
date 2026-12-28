/**
 * @vitest-environment jsdom
 *
 * Longer key sequences and a key for several actions, from a Ghostty config (#1004), pressed in a
 * pane of the mounted app. What reaches the program is read from what is written to its PTY.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { GHOSTTY_OFF, readGhosttyConfig } from "./lib/ghostty";
import { listPanes } from "./lib/panes";
import { DEFAULT_APPEARANCE, useWorkspace } from "./lib/store";

const s = () => useWorkspace.getState();
const front = () => s().tabs.find((tab) => tab.id === s().activeTabId)!;
let written: string;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});
beforeEach(() => {
  resetWorkspace();
  written = "";
  let n = 0;
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: `backend-${++n}`,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_pane, data) => {
    written += new TextDecoder().decode(new Uint8Array(data));
  });
});
afterEach(() => {
  cleanup();
  useWorkspace.setState({ ghostty: GHOSTTY_OFF });
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}
/** Mount with these `keybind` lines, `trigger=action`, in force. */
async function withKeys(...binds: string[]) {
  const lines = binds.map((bind, index) => {
    const [value = "", action = ""] = bind.split("=");
    return { file: 0, line: index + 1, key: "keybind", value, action, problem: null };
  });
  const read = readGhosttyConfig({ files: [{ path: "config", problem: null }], lines, themes: [] }, DEFAULT_APPEARANCE);
  expect(read.unused).toEqual([]);
  const view = await mountApp();
  await settle();
  await act(async () => useWorkspace.setState({ ghostty: { ...GHOSTTY_OFF, read } }));
  return view;
}
const input = () => document.querySelector<HTMLTextAreaElement>(".terminal-surface .xterm-helper-textarea")!;
/** With the `keyCode` xterm reads. */
async function press(key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}, target: Element = input()) {
  const named: Record<string, [string, number]> = { " ": ["Space", 32], Escape: ["Escape", 27] };
  const [code, keyCode] = named[key] ?? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)];
  await act(async () => void fireEvent.keyDown(target, { key, code, keyCode, ...mods }));
  await settle();
}

it("a_sequence_of_three_runs_on_the_last_key_and_the_header_shows_the_keys_held", async () => {
  const view = await withKeys("ctrl+a>b>n=new_split:right");
  const held = () => view.container.querySelector('[data-testid="pane-head-key-prefix"]')?.textContent;
  await press("a", { ctrlKey: true });
  expect(held()).toBe("⌃A pending");
  await press("b");
  expect(held()).toBe("⌃A B pending");
  expect(listPanes(front().root!)).toHaveLength(1);
  await press("n");
  expect(listPanes(front().root!)).toHaveLength(2);
  expect(held()).toBeUndefined();
  expect(written).toBe("");
});

it("a_sequence_given_up_sends_the_program_every_key_in_the_order_pressed", async () => {
  await withKeys("ctrl+a>b>n=new_split:right", "ctrl+a>shift+g>space>n=new_tab");
  await press("a", { ctrlKey: true });
  await press("b");
  await press("x");
  expect(written).toBe("\x01bx");
  expect(s().pendingKeyPrefix).toBeNull();

  // A capital and a space, which xterm leaves to a `keypress` these keys no longer have.
  written = "";
  await press("a", { ctrlKey: true });
  await press("G", { shiftKey: true });
  await press(" ");
  await press("x");
  expect(written).toBe("\x01G x");
});

it("escape_lets_go_of_a_long_sequence_and_sends_nothing", async () => {
  await withKeys("ctrl+a>b>n=new_tab");
  await press("a", { ctrlKey: true });
  await press("b");
  await press("Escape");
  expect(s().pendingKeyPrefix).toBeNull();
  expect(written).toBe("");
});

it("keys_held_in_a_pane_are_not_typed_after_the_keyboard_has_left_it", async () => {
  await withKeys("ctrl+a>b>n=new_tab");
  await press("a", { ctrlKey: true });
  await press("x", {}, document.body);
  expect(written).toBe("");
});

it("one_key_does_each_of_its_actions_and_the_next_acts_where_the_keyboard_is_by_then", async () => {
  await withKeys("ctrl+a>n=new_split:right", "chain=toggle_split_zoom");
  const before = front().activePaneId;
  await press("a", { ctrlKey: true });
  await press("n");
  expect(listPanes(front().root!)).toHaveLength(2);
  expect(front().activePaneId).not.toBe(before);
  expect(front().zoomedPaneId).toBe(front().activePaneId);
});
