/**
 * @vitest-environment jsdom
 *
 * Named sets of settings (#1015): saved, renamed, deleted and switched, with nothing in one that
 * guards anything, and every value a switch changed still in the settings history.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { GHOSTTY_OFF } from "../../lib/ghostty";
import { DEFAULT_BINDINGS } from "../../lib/keymap";
import { SETTINGS_HISTORY_CAP, historyFromStored } from "../../lib/settingshistory";
import { MAX_SETS, deleteSet, loadSettingsSets, saveSet, switchToSet } from "../../lib/settingssets";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { ChangesSection } from "./changes";
import { SettingsSetsSection } from "./settingssets";
import { mergeLikeTheHost } from "../../settingsrows.harness";

const s = () => useWorkspace.getState();
let row: string | null;
const stored = () => JSON.parse(row!) as { name: string; settings: Record<string, unknown> }[];

beforeEach(() => {
  row = null;
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    ghostty: GHOSTTY_OFF,
    keybindings: {},
    customKeybindings: [],
    disclosure: "guided",
    settingsHistory: [],
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => (key === "settingsSets" ? row : null));
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    if (key === "settingsSets") row = value;
  });
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  loadSettingsSets();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({ settingsHistory: null });
});

it("a_set_is_saved_switched_to_renamed_and_deleted", async () => {
  const view = render(<SettingsSetsSection />);
  s().setAppearance({ fontSize: 20, readouts: { ...DEFAULT_APPEARANCE.readouts, cost: true } });
  s().setKeybindings({ "tab.new": "mod+ctrl+j" });
  fireEvent.change(view.getByTestId("settings-set-name"), { target: { value: " Big " } });
  fireEvent.click(view.getByTestId("settings-set-save"));
  expect((await view.findByTestId("settings-set")).textContent).toContain("BigIn use");
  expect(stored()[0]!.name).toBe("Big");

  s().setAppearance({ fontSize: 12, readouts: DEFAULT_APPEARANCE.readouts });
  s().setKeybindings({ "tab.new": undefined, "tab.next": "mod+ctrl+k" });
  expect(s().keybindings).toEqual({ "tab.next": "mod+ctrl+k" });
  fireEvent.click(await view.findByRole("button", { name: "Switch to Big" }));
  expect(s().appearance.fontSize).toBe(20);
  expect(s().appearance.readouts.cost).toBe(true);
  expect(s().keybindings).toEqual({ "tab.new": "mod+ctrl+j" });
  expect(view.getByTestId("settings-sets-status").textContent).toContain("Settings changed: 4.");
  const history = s().settingsHistory!;
  expect(history.slice(0, 4).map((c) => [c.setting, c.before])).toEqual(
    expect.arrayContaining([
      ["appearance.fontSize", 12], ["readouts.cost", false],
      ["keybindings.tab.new", undefined], ["keybindings.tab.next", "mod+ctrl+k"],
    ]),
  );

  fireEvent.click(view.getByRole("button", { name: "Rename Big" }));
  fireEvent.change(view.getByTestId("settings-set-rename"), { target: { value: "Large" } });
  fireEvent.keyDown(view.getByTestId("settings-set-rename"), { key: "Enter" });
  await waitFor(() => expect(stored()[0]!.name).toBe("Large"));
  fireEvent.click(await view.findByRole("button", { name: "Delete Large" }));
  await waitFor(() => expect(stored()).toEqual([]));
  expect(s().appearance.fontSize).toBe(20);
});

it("nothing_that_guards_anything_is_in_a_set_or_comes_out_of_an_edited_one", async () => {
  await saveSet("Now");
  const settings = stored()[0]!.settings;
  for (const kept of [
    "disclosure", "appearance.ghosttyConfig", "appearance.keepTerminals", "appearance.pauseAgentsAfter", "appearance.clipboardWrites",
    "appearance.pasteHistory", "appearance.restoreSession", "appearance.hideSecretPatterns",
  ]) {
    expect(settings).not.toHaveProperty([kept]);
  }

  row = JSON.stringify([{
    name: "Edited",
    settings: {
      "appearance.clipboardWrites": "allow", "appearance.keepTerminals": !DEFAULT_APPEARANCE.keepTerminals,
      disclosure: "expert", "keybindings.agent.approve": "a", "appearance.fontSize": "big",
      "appearance.__proto__": 1, "appearance.cursorBlink": !DEFAULT_APPEARANCE.cursorBlink,
    },
  }]);
  loadSettingsSets();
  const view = render(<SettingsSetsSection />);
  fireEvent.click(await view.findByRole("button", { name: "Switch to Edited" }));
  expect(s().appearance).toEqual({ ...DEFAULT_APPEARANCE, cursorBlink: !DEFAULT_APPEARANCE.cursorBlink });
  expect(s().keybindings).toEqual({});
  expect(s().disclosure).toBe("guided");
});

it("a_switch_of_more_settings_than_the_history_holds_is_kept_whole_and_put_back_with_one_press", () => {
  const ids = DEFAULT_BINDINGS.map((b) => b.id).filter((id) => !["agent.approve", "agent.mode", "dictation.toggle"].includes(id));
  const many = [...new Set(ids)].slice(0, SETTINGS_HISTORY_CAP + 20);
  switchToSet({ name: "Keys", settings: Object.fromEntries(many.map((id) => [`keybindings.${id}`, null])) });
  expect(s().settingsHistory).toHaveLength(many.length);
  expect(historyFromStored(JSON.parse(JSON.stringify(s().settingsHistory)), s())).toHaveLength(many.length);
  s().setAppearance({ cursorBlink: !s().appearance.cursorBlink });
  expect(s().settingsHistory).toHaveLength(many.length + 1);

  const view = render(<ChangesSection />);
  fireEvent.click(view.getByTestId("settings-change-press"));
  expect(s().keybindings).toEqual({});
  expect(s().appearance.cursorBlink).toBe(!DEFAULT_APPEARANCE.cursorBlink);
});

it("a_switch_straight_after_a_change_keeps_the_value_that_change_gave", () => {
  s().setAppearance({ fontSize: 14 });
  switchToSet({ name: "Big", settings: { "appearance.fontSize": 20 } });
  s().setAppearance({ fontSize: 21 });
  expect(s().settingsHistory!.map((c) => [c.before, c.after])).toEqual([[20, 21], [14, 20], [13, 14]]);
});

it("two_actions_that_exchange_keys_are_put_back_together_and_a_key_of_yours_is_left_alone", () => {
  const stock = (id: string) => DEFAULT_BINDINGS.find((b) => b.id === id)!.keys;
  const swap = { "keybindings.tab.new": stock("window.new"), "keybindings.window.new": stock("tab.new") };
  switchToSet({ name: "Swap", settings: swap });
  expect(s().keybindings).toEqual({ "tab.new": stock("window.new"), "window.new": stock("tab.new") });
  const view = render(<ChangesSection />);
  fireEvent.click(view.getByTestId("settings-change-press"));
  expect(s().keybindings).toEqual({});

  useWorkspace.setState({
    customKeybindings: [{ id: "custom:1", action: "tab.close", keys: "mod+ctrl+j", when: "global" }],
  });
  const said = switchToSet({ name: "J", settings: { "keybindings.tab.new": "mod+ctrl+j", "appearance.fontSize": 15 } });
  expect(s().keybindings).toEqual({});
  expect(s().appearance.fontSize).toBe(15);
  expect(said).toContain("The key for New tab was left as it is");
  expect(said).toContain("Settings changed: 1.");
});

it("a_name_is_needed_and_is_used_once_and_the_list_has_an_end", async () => {
  expect(await saveSet("  ")).toBe("Give the set a name first.");
  await saveSet("One");
  expect(await saveSet("One")).toBe("There is a set named One already.");
  for (let n = 2; n <= MAX_SETS; n++) await saveSet(String(n));
  expect(await saveSet("More")).toContain("Delete one first");
  await deleteSet("One");
  expect(await saveSet("More")).toBe("Saved as More.");
});

it("a_palette_that_is_gone_is_said_and_yours_stays", () => {
  const said = switchToSet({ name: "Old", settings: { "appearance.themeId": "not-there", "appearance.fontSize": 21 } });
  expect(said).toContain("Its terminal palette is no longer there");
  expect(s().appearance.themeId).toBe(DEFAULT_APPEARANCE.themeId);
  expect(s().appearance.fontSize).toBe(21);
});
