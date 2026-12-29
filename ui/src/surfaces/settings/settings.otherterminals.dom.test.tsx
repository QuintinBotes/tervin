/**
 * @vitest-environment jsdom
 *
 * Settings from iTerm2, Terminal and Alacritty are shown before any is taken, and only the ticked
 * lines are (#1015). The host's half, which reads the files, is tested in `other_terminals.rs`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { GHOSTTY_OFF } from "../../lib/ghostty";
import { DEFAULT_BINDINGS } from "../../lib/keymap";
import { CUSTOM_THEMES_KEY, DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { DEFAULT_PALETTE_ID, findPalette, registerCustomPalettes, resolvePalette } from "../../design/themes";
import { ChangesSection } from "./changes";
import { OtherTerminalsSection } from "./otherterminals";
import { mergeLikeTheHost } from "../../settingsrows.harness";

const colours = (red: string): api.OtherTerminalColours => ({
  ansi: [null, red, ...Array<null>(14).fill(null)],
  foreground: "#dddddd",
  cursor: null,
  background: "#101010",
  other_space: false,
});
const profile = (over: Partial<api.OtherTerminalFound["profiles"][number]>) => ({
  name: "Work", main: false, opens: true, font_family: null, font_size: null, cwd: null,
  command: null, colours: null, ...over,
});

const FOUND: api.OtherTerminalFound = {
  files: [{ path: "~/Library/Preferences/com.googlecode.iterm2.plist", problem: null }],
  settings: [
    { name: "Normal Font", field: "fontFamily", value: "Menlo-Regular", note: "" },
    { name: "Normal Font", field: "fontSize", value: 17, note: "" },
    { name: "Cursor Type", field: "cursorStyle", value: DEFAULT_APPEARANCE.cursorStyle, note: "" },
    { name: "Silence Bell", field: "audibleBell", value: !DEFAULT_APPEARANCE.audibleBell, note: "" },
  ],
  keys: [
    { name: "Next tab", keys: "mod+ctrl+j", action: "tab.next", note: "" },
    { name: "Previous tab", keys: "mod+k", action: "tab.prev", note: "" },
    { name: "New tab", keys: "mod+ctrl+u", action: "tab.new", note: "" },
  ],
  profiles: [
    profile({ name: "Default", main: true, colours: colours("#ff0000") }),
    profile({
      font_size: 40,
      font_family: "Monaco",
      cwd: "/srv",
      colours: colours("#00ff00"),
      command: { shown: "ssh build.example", program: "ssh", args: ["build.example"], why: null },
    }),
    profile({ colours: colours("#0000ff"), command: { shown: "a | b", program: null, args: [], why: "It is written for a shell." } }),
  ],
  left: [{ at: "Default", names: ["Triggers", "Badge Text"], why: "It can run something." }],
};

const s = () => useWorkspace.getState();
let saved: ReturnType<typeof vi.spyOn>;
let onDisk: api.TerminalProfileConfig;

beforeEach(() => {
  registerCustomPalettes([]);
  onDisk = { path: "p", default_profile: "work", profiles: [{ id: "work", name: "Mine" }] };
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    ghostty: GHOSTTY_OFF,
    keybindings: {},
    customKeybindings: [{ id: "custom:1", action: "tab.close", keys: "mod+ctrl+u", when: "global" }],
    customPalettes: [],
    terminalProfiles: onDisk,
    settingsHistory: [],
  });
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "otherTerminalSettings").mockResolvedValue(FOUND);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "terminalProfiles").mockImplementation(async () => onDisk);
  saved = vi.spyOn(api, "terminalProfilesSave").mockResolvedValue("p");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({ settingsHistory: null });
});

async function read(): Promise<RenderResult> {
  const view = render(<OtherTerminalsSection />);
  fireEvent.click(view.getByTestId("other-read-iterm2"));
  await view.findByTestId("other-files");
  return view;
}
const box = (view: RenderResult, id: string) =>
  within(view.getByTestId(`other-${id}`)).queryByRole("checkbox") as HTMLInputElement | null;
const text = (view: RenderResult, id: string) => view.getByTestId(`other-${id}`).textContent;
async function take(view: RenderResult): Promise<string> {
  fireEvent.click(view.getByTestId("other-take"));
  await waitFor(() => expect(view.getByTestId("other-status").textContent).not.toBe(""));
  return view.getByTestId("other-status").textContent!;
}

it("nothing_is_read_until_a_press_and_nothing_is_changed_by_reading", async () => {
  const view = render(<OtherTerminalsSection />);
  expect(api.otherTerminalSettings).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId("other-choose-terminal"));
  await view.findByTestId("other-files");
  expect(api.otherTerminalSettings).toHaveBeenCalledWith("terminal", true);
  expect(s().appearance).toEqual(DEFAULT_APPEARANCE);
  expect(s().keybindings).toEqual({});
  expect(saved).not.toHaveBeenCalled();
});

it("each_line_says_what_it_becomes_and_every_other_one_why_it_is_not_taken", async () => {
  const view = await read();
  expect(text(view, "setting:fontSize")).toContain("17");
  expect(text(view, "setting:cursorStyle")).toContain("The same as now.");
  expect(box(view, "setting:cursorStyle")).toBeNull();
  expect(text(view, "palette")).toContain("The file has 1 of the 16 colours.");
  // Taking a key from another action is not assumed.
  expect(box(view, "key:tab.next")!.checked).toBe(true);
  expect(box(view, "key:tab.prev")!.checked).toBe(false);
  expect(text(view, "key:tab.prev")).toContain("In place of Tervin's key for Command palette");
  // Neither a profile nor what it would run.
  expect(box(view, "profile:1")!.checked).toBe(false);
  expect(box(view, "command:1")!.checked).toBe(false);
  expect(text(view, "command:1")).toContain("ssh build.example");
  expect(box(view, "command:2")).toBeNull();
  expect(text(view, "command:2")).toContain("It is written for a shell.");
  const left = view.getAllByTestId("other-left").map((row) => row.textContent);
  expect(left[0]).toBe("Triggers, Badge TextDefault. It can run something.");
  expect(left[1]).toMatch(/^New tab on .*You gave that key to .* in Tervin\.$/);
});

it("a_press_takes_only_the_ticked_lines_and_the_history_puts_them_back", async () => {
  const view = await read();
  fireEvent.click(box(view, "setting:audibleBell")!);
  fireEvent.click(box(view, "key:tab.prev")!);
  await take(view);

  expect(s().appearance).toEqual({
    ...DEFAULT_APPEARANCE,
    fontFamily: `"Menlo-Regular", ${DEFAULT_APPEARANCE.fontFamily}`,
    fontSize: 17,
    themeId: "default-iterm2",
  });
  expect(resolvePalette("default-iterm2").palette.ansi.red).toBe("#ff0000");
  expect(s().keybindings).toEqual({ "tab.next": "mod+ctrl+j", "tab.prev": "mod+k", "palette.open": null });
  expect(saved).not.toHaveBeenCalled();
  // All of it is the same now, and what was unticked is still there to take.
  expect(box(view, "setting:fontSize")).toBeNull();
  expect(box(view, "setting:audibleBell")).not.toBeNull();

  cleanup();
  const changes = render(<ChangesSection />);
  const names = changes.getAllByRole("button").map((b) => b.getAttribute("aria-label")!)
    .filter((name) => name !== null);
  expect(names).toHaveLength(6);
  // In the order listed: the key taken away comes back once the one that has it is gone.
  for (const name of names) fireEvent.click(changes.getByRole("button", { name }));
  expect(s().appearance).toEqual(DEFAULT_APPEARANCE);
  expect(s().keybindings).toEqual({});
});

it("a_profile_is_added_beside_the_others_and_its_command_only_with_its_own_tick", async () => {
  const view = await read();
  for (const id of ["setting:fontFamily", "setting:fontSize", "setting:audibleBell", "palette", "key:tab.next"]) {
    fireEvent.click(box(view, id)!);
  }
  expect(await take(view)).toBe("Nothing is ticked.");
  fireEvent.click(box(view, "profile:1")!);
  fireEvent.click(box(view, "profile:2")!);
  await take(view);
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  const [profiles, byDefault] = saved.mock.calls[0] as [api.TerminalProfile[], string];
  expect(byDefault).toBe("work");
  expect(profiles.map((p) => [p.id, p.name, p.program ?? null])).toEqual([
    ["work", "Mine", null], ["work-2", "Work", null], ["work-3", "Work", null],
  ]);
  expect(profiles[1]).toMatchObject({ cwd: "/srv", font_size: 24, theme_id: "work-iterm2" });
  // Two profiles of one name keep their own colours.
  expect(resolvePalette(profiles[1]!.theme_id!).palette.ansi.red).toBe("#00ff00");
  expect(resolvePalette(profiles[2]!.theme_id!).palette.ansi.red).toBe("#0000ff");
  expect(s().appearance).toEqual(DEFAULT_APPEARANCE);
  await waitFor(() => expect(text(view, "profile:2")).toContain("is there already"));
});

it("ticking_a_command_ticks_its_profile_and_takes_what_was_shown", async () => {
  const view = await read();
  fireEvent.click(box(view, "command:1")!);
  expect(box(view, "profile:1")!.checked).toBe(true);
  await take(view);
  await waitFor(() => expect(saved).toHaveBeenCalled());
  const [profiles] = saved.mock.calls[0] as [api.TerminalProfile[]];
  expect(profiles[1]).toMatchObject({ program: "ssh", args: ["build.example"] });

  cleanup();
  saved.mockClear();
  useWorkspace.setState({ terminalProfiles: onDisk });
  const again = await read();
  fireEvent.click(box(again, "command:1")!);
  fireEvent.click(box(again, "profile:1")!);
  expect(box(again, "command:1")!.checked).toBe(false);
});

it("what_another_window_saved_since_is_not_written_over", async () => {
  const theirs = { ...findPalette(DEFAULT_PALETTE_ID), id: "theirs", name: "Theirs" };
  vi.mocked(api.settingsGet).mockImplementation(async (key) => (key === CUSTOM_THEMES_KEY ? JSON.stringify([theirs]) : null));
  const view = await read();
  fireEvent.click(box(view, "profile:1")!);
  onDisk = { ...onDisk, profiles: [...onDisk.profiles, { id: "home", name: "Home" }] };
  await take(view);
  await waitFor(() => expect(saved).toHaveBeenCalled());
  const [profiles] = saved.mock.calls[0] as [api.TerminalProfile[]];
  expect(profiles.map((p) => p.id)).toEqual(["work", "home", "work-2"]);
  expect(s().customPalettes.map((p) => p.id)).toEqual(expect.arrayContaining(["theirs", "default-iterm2", "work-iterm2"]));
});

it("a_profile_that_opens_something_else_is_not_the_one_that_is_there", async () => {
  const view = await read();
  fireEvent.click(box(view, "profile:1")!);
  await take(view);
  // Taken without its command, so the one with it is still to take.
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(box(view, "command:1")).not.toBeNull();
});

it("a_key_that_ends_tmuxs_prefix_or_takes_one_from_the_shell_says_so_and_is_not_ticked", async () => {
  vi.mocked(api.otherTerminalSettings).mockResolvedValue({
    ...FOUND,
    keys: [
      { name: "CreateNewTab", keys: "ctrl+b", action: "tab.new", note: "" },
      { name: "SelectNextTab", keys: "ctrl+c", action: "tab.next", note: "" },
    ],
  });
  s().setAppearance({ tmuxKeys: true });
  const view = await read();
  expect(box(view, "key:tab.new")!.checked).toBe(false);
  expect(text(view, "key:tab.new")).toContain("tmux keys, which stop with it");
  expect(box(view, "key:tab.next")!.checked).toBe(false);
  expect(text(view, "key:tab.next")).toContain("at a shell prompt");
});

it("a_command_that_is_covered_cannot_be_ticked_unread", async () => {
  s().setAppearance({ hideSecrets: true });
  const args = ["API_TOKEN=notarealvalue", "node"];
  vi.mocked(api.otherTerminalSettings).mockResolvedValue({
    ...FOUND,
    profiles: [FOUND.profiles[0]!, profile({ command: { shown: `env ${args.join(" ")}`, program: "env", args, why: null } })],
  });
  const view = await read();
  expect(text(view, "command:1")).toContain("[covered]");
  expect(box(view, "command:1")).toBeNull();
});

it("every_action_the_host_can_name_is_one_tervin_has", () => {
  const all = readFileSync(join(__dirname, "../../../../crates/tervin-app/src/other_terminals.rs"), "utf8");
  const source = all.slice(0, all.indexOf("#[cfg(test)]"));
  const known = new Set(DEFAULT_BINDINGS.map((b) => b.id));
  const named = [...source.matchAll(/"((?:tab|pane|window|terminal|scrollback|search|palette|app|settings)\.[a-z.]+)"/g)]
    .map((m) => m[1]!)
    // Alacritty's own names for what is not a key.
    .filter((id) => !/^(window\.padding|terminal\.shell)/.test(id));
  expect(named.length).toBeGreaterThan(20);
  expect(named.filter((id) => !known.has(id))).toEqual([]);
});
