/**
 * @vitest-environment jsdom
 *
 * tmux's keys behind Ctrl-b (#986), pressed in a pane of the mounted app: off until Settings turns
 * them on, under the person's own bindings, and with Ctrl-b itself still reachable.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { ACTION_STATUS, Keymap, PARAMETERIZED_ACTIONS, parseSequence } from "./lib/keymap";
import { keymapInForce } from "./lib/ghostty";
import { listPanes } from "./lib/panes";
import { useWorkspace } from "./lib/store";
import { TMUX_KEYS, TMUX_KEYS_ABSENT } from "./lib/tmuxkeys";
import { KeyReference } from "./components/KeyReference";
import { KeysSection } from "./surfaces/settings/keyboard";

const s = () => useWorkspace.getState();
const front = () => s().tabs.find((tab) => tab.id === s().activeTabId)!;
let written: number[][];

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});
beforeEach(() => {
  resetWorkspace();
  written = [];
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
    written.push([...data]);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const on = () => act(async () => s().setAppearance({ tmuxKeys: true, commandField: false }));
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}
async function press(key: string, mods: Parameters<typeof pressKey>[2] = {}): Promise<boolean> {
  let reached = false;
  await act(async () => {
    const input = document.querySelector(".terminal-surface .xterm-helper-textarea")!;
    reached = pressKey(input, key, mods).reachedTarget;
  });
  await settle();
  return reached;
}

it("ctrl_b_belongs_to_the_program_until_the_keys_are_turned_on", async () => {
  await mountApp();
  await settle();
  expect(await press("b", { ctrl: true })).toBe(true);
  await on();
  expect(await press("b", { ctrl: true })).toBe(false);
  expect(s().pendingKeyPrefix).toBe("ctrl+b");
});

it("a_split_by_tmuxs_key_is_a_split_and_the_shift_pressed_first_does_not_end_the_prefix", async () => {
  await mountApp();
  await settle();
  await on();
  await press("b", { ctrl: true });
  await press("Shift", { shift: true });
  expect(await press("%", { shift: true })).toBe(false);
  expect(front().root).toMatchObject({ type: "split", direction: "row" });
  await press("b", { ctrl: true });
  await press('"', { shift: true });
  expect(listPanes(front().root!)).toHaveLength(3);
});

it("ctrl_b_twice_sends_one_to_the_program_and_no_return", async () => {
  await mountApp();
  await settle();
  await on();
  await press("b", { ctrl: true });
  await press("b", { ctrl: true });
  expect(written).toEqual([[2]]);
});

it("a_key_tmux_has_and_tervin_does_not_reaches_the_program", async () => {
  await mountApp();
  await settle();
  await on();
  await press("b", { ctrl: true });
  expect(await press("d")).toBe(true);
  expect(s().pendingKeyPrefix).toBeNull();
});

it("a_binding_the_person_made_comes_before_tmuxs", () => {
  const held = { key: "b", code: "KeyB", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };
  const second = { ...held, key: "c", code: "KeyC", ctrlKey: false };
  const keymap = keymapInForce({
    keybindings: {},
    // Global, which a pane's own rows would otherwise answer before.
    customKeybindings: [{ id: "mine", action: "palette.open", keys: "ctrl+b c", when: "global" }],
    ghostty: s().ghostty,
    appearance: { tmuxKeys: true, commandField: false },
  });
  expect(keymap.resolveWithPrefix("ctrl+b", second as KeyboardEvent, "terminal")?.id).toBe("mine");
});

it("every_tmux_key_names_an_action_the_window_answers_and_no_two_share_a_key", () => {
  for (const row of TMUX_KEYS) {
    expect(parseSequence(row.keys), row.keys).toHaveLength(2);
    const parameterized = PARAMETERIZED_ACTIONS.find((each) => each.id === row.action);
    if (parameterized) expect(parameterized.refuseArg(row.arg ?? "")).toBeNull();
    else expect(ACTION_STATUS[row.action]?.where, row.action).toBe("window");
  }
  const rows = TMUX_KEYS.map((row) => ({ ...row, label: row.id }));
  expect(new Keymap(rows).conflicts()).toEqual([]);
});

it("settings_and_the_key_list_say_what_the_keys_are_and_which_do_nothing", async () => {
  const settings = render(<KeysSection />);
  expect(settings.queryByTestId("tmux-keys-absent")).toBeNull();
  await on();
  const absent = settings.getByTestId("tmux-keys-absent").textContent ?? "";
  for (const key of TMUX_KEYS_ABSENT) expect(absent).toContain(key);
  cleanup();
  const list = render(<KeyReference />);
  expect(list.baseElement.textContent).toContain("⌃B ⇧%");
});

it("the_key_list_leaves_out_tmuxs_keys_behind_a_ctrl_b_the_person_gave_something_else", async () => {
  await on();
  await act(async () =>
    useWorkspace.setState({
      customKeybindings: [{ id: "mine", action: "palette.open", keys: "ctrl+b", when: "global" }],
    }),
  );
  const list = render(<KeyReference />);
  expect(list.baseElement.textContent).toContain("⌃B");
  expect(list.baseElement.textContent).not.toContain("⌃B ⇧%");
});
