/**
 * Two windows on one host (#1022).
 *
 * Each window is a store of its own, from a module registry of its own, as each webview has one.
 * The host between them is a stand-in: its merge is held to `settings_file.rs` by
 * `settingsrows.cases.json`, which a Rust test reads too, and the real one is called by two callers
 * at once in `commands.rs`.
 */

import { beforeEach, expect, it, vi } from "vitest";
import cases from "./settingsrows.cases.json";
import { changed } from "../settingsrows.harness";
import type { RowChange } from "./api";

let rows: Record<string, string>;
let open: Awaited<ReturnType<typeof openWindow>>[];
/** Held back from every window until this is run, as while a machine is busy. */
let untold: (() => Promise<unknown>)[] | null;

async function openWindow(label: string) {
  vi.resetModules();
  const api = await import("./api");
  const { useWorkspace, rereadSetting } = await import("./store");
  const sets = await import("./settingssets");
  const pasteboard = await import("./pasteboard");

  const tell = async (key: string, empties = false) => {
    for (const other of open.filter((w) => w.label !== label)) {
      const hears = async () => {
        other.sets.rereadSettingsSets(key);
        await other.rereadSetting(key, empties);
      };
      if (untold) untold.push(hears);
      else await hears();
    }
  };
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows[key] ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    rows[key] = value;
    void tell(key);
  });
  vi.spyOn(api, "settingsMerge").mockImplementation(async (key, change) => {
    const after = changed(rows[key] ?? null, change);
    if (after === rows[key]) return;
    rows[key] = after;
    void tell(key, "fields" in change && change.fields.set?.pasteHistory === false);
  });
  vi.spyOn(api, "extensionList").mockResolvedValue([]);
  vi.spyOn(api, "systemAppearance").mockResolvedValue("dark");
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "ghosttyConfig").mockResolvedValue({ files: [], lines: [], themes: [] } as never);
  await useWorkspace.getState().loadAppearance();
  return { label, api, useWorkspace, s: useWorkspace.getState, rereadSetting, sets, pasteboard };
}

const stored = (key = "appearance") => JSON.parse(rows[key] ?? "null");
const settle = () => new Promise((done) => setTimeout(done, 5));

beforeEach(async () => {
  rows = {
    appearance: JSON.stringify({ theme: "dark", pasteHistory: true, readouts: { cost: true } }),
    ghosttyUsed: "2",
  };
  open = [];
  untold = null;
  open.push(await openWindow("main"));
  open.push(await openWindow("main-2"));
});

it.each(cases)("$says", ({ row, change, after }) => {
  expect(JSON.parse(changed(row, change as RowChange))).toEqual(after);
});

it("a_window_that_has_not_heard_of_a_change_never_writes_the_old_value_back", async () => {
  const [a, b] = open;
  untold = [];
  a!.s().setAppearance({ pasteHistory: false, hideSecrets: true });
  a!.s().setAppearance({ readouts: { ...a!.s().appearance.readouts, cost: false } });
  a!.s().setKeybinding("palette.open", "mod+shift+k");
  await settle();
  expect(b!.s().appearance).toMatchObject({ pasteHistory: true, hideSecrets: false });

  b!.s().setAppearance({ fontSize: 17 });
  b!.s().setAppearance({ readouts: { ...b!.s().appearance.readouts, load: true } });
  b!.s().setKeybinding("tab.new", "mod+shift+y");
  await settle();
  expect(stored()).toMatchObject({
    pasteHistory: false,
    hideSecrets: true,
    fontSize: 17,
    readouts: { cost: false, load: true },
  });
  expect(stored("keybindings")).toEqual({ "palette.open": "mod+shift+k", "tab.new": "mod+shift+y" });

  for (const hears of untold) await hears();
  expect(a!.s().appearance).toEqual(b!.s().appearance);
  expect(a!.s().keybindings).toEqual(b!.s().keybindings);
});

it("a_change_in_one_window_is_in_force_in_the_other_and_paste_history_going_off_empties_both_lists", async () => {
  const [a, b] = open;
  for (const w of open) w.pasteboard.record("hunter2");
  a!.s().setAppearance({ pasteHistory: false, fontSize: 18 });
  a!.s().setDisclosure("expert");
  await settle();
  expect(b!.s().appearance).toMatchObject({ pasteHistory: false, fontSize: 18 });
  expect(b!.s().disclosure).toBe("expert");
  expect(open.map((w) => w.pasteboard.entries())).toEqual([[], []]);
});

it("paste_history_off_and_straight_on_again_still_empties_the_other_window", async () => {
  const [a, b] = open;
  b!.pasteboard.record("hunter2");
  untold = [];
  a!.s().setAppearance({ pasteHistory: false });
  a!.s().setAppearance({ pasteHistory: true });
  await settle();
  for (const hears of untold) await hears();
  expect(b!.s().appearance.pasteHistory).toBe(true);
  expect(b!.pasteboard.entries()).toEqual([]);
});

it("ghostty_switched_on_for_the_first_time_keeps_a_size_another_window_has_just_set", async () => {
  const { scrollback } = (await import("./store")).DEFAULT_APPEARANCE;
  delete rows.ghosttyUsed;
  rows.appearance = JSON.stringify({ theme: "dark", fontSize: 13, scrollback, readouts: {} });
  open = [];
  open.push(await openWindow("main"));
  open.push(await openWindow("main-2"));
  untold = [];
  open[0]!.s().setAppearance({ fontSize: 17 });
  await settle();
  open[1]!.s().setAppearance({ ghosttyConfig: true });
  await settle();
  expect(stored()).toMatchObject({ ghosttyConfig: true, fontSize: 17 });
  expect(stored()).not.toHaveProperty("scrollback");
});

it("ghostty_switched_off_while_the_record_is_read_stays_off_on_screen", async () => {
  delete rows.ghosttyUsed;
  rows.appearance = JSON.stringify({ theme: "dark", ghosttyConfig: true });
  const w = open[0]!;
  const get = vi.mocked(w.api.settingsGet).getMockImplementation()!;
  let arrive = () => {};
  vi.mocked(w.api.settingsGet).mockImplementation(async (key) => {
    const raw = await get(key);
    // The second read of the record is the one the switch is answered with.
    if (key === "appearance" && ++reads === 2) await new Promise<void>((go) => (arrive = go));
    return raw;
  });
  let reads = 0;
  w.useWorkspace.setState({ ghostty: { ...w.s().ghostty, kept: null } });
  const loaded = w.s().loadAppearance();
  await settle();
  w.s().setAppearance({ ghosttyConfig: false });
  await settle();
  arrive();
  await loaded;
  expect(reads).toBe(2);
  expect(stored().ghosttyConfig).toBe(false);
  expect(w.s().appearance.ghosttyConfig).toBe(false);
});

it("the_ghostty_switch_going_on_in_one_window_reads_the_config_in_the_other", async () => {
  const [a, b] = open;
  vi.mocked(b!.api.ghosttyConfig).mockClear();
  a!.s().setAppearance({ fontSize: 15 });
  await settle();
  expect(b!.api.ghosttyConfig).not.toHaveBeenCalled();
  a!.s().setAppearance({ ghosttyConfig: true });
  await settle();
  expect(b!.api.ghosttyConfig).toHaveBeenCalled();
  a!.s().setAppearance({ ghosttyConfig: false });
  await settle();
  expect(b!.s().appearance.ghosttyConfig).toBe(false);
  expect(b!.s().ghostty.read).toBeNull();
});

it("one_change_is_one_row_of_the_history_in_every_window_and_in_the_store", async () => {
  open.push(await openWindow("main-3"));
  open[0]!.s().setAppearance({ fontSize: 18 });
  await settle();
  open[1]!.s().setKeybinding("palette.open", "mod+shift+k");
  await settle();
  const said = ["keybindings.palette.open", "appearance.fontSize"];
  for (const w of open) expect(w.s().settingsHistory!.map((c) => c.setting)).toEqual(said);
  expect(stored("settingsHistory").map((c: { setting: string }) => c.setting)).toEqual(said);
});

it("a_saved_settings_toml_is_one_row_however_many_windows_read_it", async () => {
  rows.appearance = JSON.stringify({ ...stored(), fontSize: 20 });
  await Promise.all(open.map((w) => w.s().loadAppearance({ records: w.label === "main" })));
  await settle();
  for (const w of open) {
    expect(w.s().appearance.fontSize).toBe(20);
    expect(w.s().settingsHistory).toHaveLength(1);
  }
  expect(stored("settingsHistory")).toHaveLength(1);
});

it("two_windows_that_have_not_heard_of_each_other_keep_each_others_history", async () => {
  untold = [];
  open[0]!.s().setAppearance({ fontSize: 18 });
  open[1]!.s().setAppearance({ copyOnSelect: !open[1]!.s().appearance.copyOnSelect });
  await settle();
  expect(stored("settingsHistory")).toHaveLength(2);
});

it("a_window_keeps_its_own_newer_value_on_screen_while_its_write_is_under_way", async () => {
  const [a, b] = open;
  const send = vi.mocked(b!.api.settingsMerge).getMockImplementation()!;
  let arrive = () => {};
  vi.mocked(b!.api.settingsMerge).mockImplementation(async (key, change) => {
    if (key === "appearance") await new Promise<void>((go) => (arrive = go));
    return send(key, change);
  });
  const seen: number[] = [];
  b!.s().setAppearance({ fontSize: 22 });
  a!.s().setAppearance({ fontSize: 14, hideSecrets: true });
  for (let i = 0; i < 3; i++) {
    await settle();
    seen.push(b!.s().appearance.fontSize);
  }
  arrive();
  await settle();
  expect(seen).toEqual([22, 22, 22]);
  expect(b!.s().appearance).toMatchObject({ fontSize: 22, hideSecrets: true });
  expect(a!.s().appearance).toMatchObject({ fontSize: 22, hideSecrets: true });
});

it("an_entry_added_in_one_window_and_one_taken_out_in_another_are_both_so", async () => {
  const [a, b] = open;
  const key = (id: string) => ({ id, action: "pane.clear", keys: `mod+shift+${id}`, when: "terminal" as const });
  a!.s().addCustomKeybinding(key("a"));
  await settle();
  untold = [];
  a!.s().removeCustomKeybinding("a");
  b!.s().addCustomKeybinding(key("b"));
  // A host whose permission one window took back stays without it.
  rows.clipboardAllowedHosts = JSON.stringify(["old.example"]);
  await b!.rereadSetting("clipboardAllowedHosts");
  await a!.rereadSetting("clipboardAllowedHosts");
  a!.s().forgetClipboardHost("old.example");
  b!.s().requestClipboardWrite({ host: "new.example", text: "x", bytes: 1 } as never);
  b!.s().answerClipboardRequest(b!.s().clipboardRequests[0]!.id, true, true);
  const [day] = (await import("../design/themes")).allPalettes();
  a!.s().saveCustomPalette({ ...day!, id: "one", name: "One" });
  b!.s().saveCustomPalette({ ...day!, id: "two", name: "Two" });
  await Promise.all([a!.sets.saveSet("Day"), b!.sets.saveSet("Night")]);
  await settle();
  expect(stored("keybindings.custom").map((k: { id: string }) => k.id)).toEqual(["b"]);
  expect(stored("clipboardAllowedHosts")).toEqual(["new.example"]);
  expect(stored("customThemes").map((p: { id: string }) => p.id)).toEqual(["one", "two"]);
  expect(stored("settingsSets").map((x: { name: string }) => x.name)).toEqual(["Day", "Night"]);
});

it("a_palette_chosen_on_a_new_install_does_not_change_the_theme_at_the_next_launch", async () => {
  // A record with a palette and no theme is one from an old build, whose theme was the palette's.
  delete rows.appearance;
  const first = await openWindow("main-4");
  const { theme } = first.s().appearance;
  const light = (await import("../design/themes")).allPalettes().find((p) => p.drawnFor === "light")!;
  first.s().setAppearance({ themeId: light.id });
  await settle();
  expect((await openWindow("main-5")).s().appearance).toMatchObject({ theme, themeId: light.id });
});

it("a_read_that_failed_after_the_row_moved_is_made_again", async () => {
  const { readRow, rowMoved } = await import("./settingsrows");
  const get = vi.fn(async () => {
    if (get.mock.calls.length > 1) return "new";
    rowMoved("k");
    throw new Error("busy");
  });
  await expect(readRow("k", get)).resolves.toBe("new");
});
