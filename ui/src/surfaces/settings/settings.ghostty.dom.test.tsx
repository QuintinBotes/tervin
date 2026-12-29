/**
 * @vitest-environment jsdom
 *
 * Settings, Appearance says what came from the Ghostty config, what of it is not used and why,
 * and has the one switch (#968).
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { GHOSTTY_OFF } from "../../lib/ghostty";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { KeyReference } from "../../components/KeyReference";
import { formatChord } from "../../lib/keymap";
import { ChangesSection } from "./changes";
import { FromGhostty, GhosttySection } from "./ghostty";
import { KeysSection } from "./keyboard";

const line = (n: number, key: string, value: string | null, action: string | null = null) => ({
  file: 0, line: n, key, value, action, problem: null,
});

beforeEach(() => {
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    ghostty: GHOSTTY_OFF,
    keybindings: {},
    customKeybindings: [],
  });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "ghosttyConfig").mockResolvedValue({
    files: [{ path: "~/.config/ghostty/config", problem: null }],
    lines: [
      line(1, "font-size", "18"),
      line(2, "keybind", "cmd+k", "new_tab"),
      line(3, "window-padding-color", null),
      line(4, "keybind", "cmd+u", "text"),
    ],
    themes: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the_switch_shows_where_each_value_and_key_came_from_and_every_line_not_used", async () => {
  const view = render(<><GhosttySection /><FromGhostty field="fontSize" /></>);
  expect(view.queryByTestId("ghostty-files")).toBeNull();
  fireEvent.click(view.getByRole("switch", { name: "Use my Ghostty config" }));

  const size = await view.findByTestId("ghostty-value-fontSize");
  expect(size.textContent).toContain("font-size = 18");
  expect(size.textContent).toContain("~/.config/ghostty/config, line 1");
  expect(size.textContent).toContain("From Ghostty");
  expect(view.getByTestId("from-ghostty-fontSize").textContent).toContain("line 1");
  expect(view.getByTestId("ghostty-key").textContent).toContain("In place of Tervin's key for Command palette");

  const unused = view.getAllByTestId("ghostty-unused").map((row) => row.textContent);
  expect(unused).toHaveLength(2);
  expect(unused[0]).toContain("the terminal's own background");
  expect(unused[1]).toContain("send something to the terminal");

  fireEvent.click(view.getByRole("switch", { name: "Use my Ghostty config" }));
  await waitFor(() => expect(view.queryByTestId("ghostty-files")).toBeNull());
  expect(useWorkspace.getState().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);
});

it("a_value_set_in_tervin_is_said_to_win_and_can_be_given_back", async () => {
  const view = render(<GhosttySection />);
  fireEvent.click(view.getByRole("switch", { name: "Use my Ghostty config" }));
  await view.findByTestId("ghostty-value-fontSize");
  useWorkspace.getState().setAppearance({ fontSize: 15 });
  await waitFor(() =>
    expect(view.getByTestId("ghostty-value-fontSize").textContent).toContain("Set in Tervin, which wins"),
  );
  fireEvent.click(
    within(view.getByTestId("ghostty-value-fontSize")).getByRole("button", { name: /Use Ghostty's value/ }),
  );
  expect(useWorkspace.getState().appearance.fontSize).toBe(18);
});

it("a_change_put_back_is_ghosttys_value_again_and_not_tervins_default", async () => {
  useWorkspace.getState().setAppearance({ ghosttyConfig: true });
  await waitFor(() => expect(useWorkspace.getState().ghostty.read).not.toBeNull());
  useWorkspace.setState({ settingsHistory: [] });
  useWorkspace.getState().setAppearance({ fontSize: 16 });
  const view = render(<ChangesSection />);
  expect(view.getByTestId("settings-change").textContent).toContain("not set in Tervin to 16");
  fireEvent.click(within(view.getByTestId("settings-change")).getByRole("button"));
  expect(useWorkspace.getState().appearance.fontSize).toBe(18);
  useWorkspace.setState({ settingsHistory: null });
});

it("the_shortcut_sheet_lists_a_key_from_ghostty", async () => {
  useWorkspace.getState().setAppearance({ ghosttyConfig: true });
  await waitFor(() => expect(useWorkspace.getState().ghostty.read).not.toBeNull());
  render(<KeyReference />);
  // Tervin's own row for a new tab, the one in a Git worktree, the one in a split (#1030), and Ghostty's with the key it took.
  const text = document.body.textContent!;
  expect(text.split("New tab").length - 1).toBe(4);
  expect(text).toContain(formatChord("mod+k"));
});

it("the_keyboard_table_says_which_of_tervins_keys_ghostty_took", async () => {
  useWorkspace.getState().setAppearance({ ghosttyConfig: true });
  await waitFor(() => expect(useWorkspace.getState().ghostty.read).not.toBeNull());
  const view = render(<KeysSection />);
  expect(view.getByTestId("keybinding-ghostty-palette.open").textContent).toContain("New tab");
});
