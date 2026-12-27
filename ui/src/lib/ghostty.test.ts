/**
 * What a Ghostty config means to Tervin (#968).
 *
 * The host's half, the files and what is withheld from them, is tested in
 * `crates/tervin-app/src/ghostty_config.rs` against real files. The lines here are in the shape
 * it answers with, and everything after that is the real store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPalette } from "../design/themes";
import * as api from "./api";
import { GHOSTTY_OFF, ghosttyLayer, keymapInForce, ownAppearance, readGhosttyConfig } from "./ghostty";
import { ordinarySettings } from "./settingshistory";
import { DEFAULT_APPEARANCE, useWorkspace } from "./store";

type Theme = api.GhosttyConfig["themes"][number];

/** `key = value` lines as the host hands them over; a key binding's is `trigger=action`. */
function config(lines: string[], themes: Partial<Theme>[] = []): api.GhosttyConfig {
  return {
    files: [{ path: "~/.config/ghostty/config", problem: null }],
    lines: lines.map((text, index) => {
      const [key = "", rest = ""] = text.split(/ = ?(.*)/s);
      const bind = key === "keybind" ? /^(.+?)=([a-z_].*)$/.exec(rest) : null;
      return {
        file: 0,
        line: index + 1,
        key,
        value: bind ? bind[1]! : rest,
        action: bind ? bind[2]! : null,
        problem: null,
      };
    }),
    themes: themes.map((theme) => ({ name: "T", light: true, dark: true, colours: [], problem: null, ...theme })),
  };
}

const read = (lines: string[], themes?: Partial<Theme>[]) =>
  readGhosttyConfig(config(lines, themes), DEFAULT_APPEARANCE);
/** Line number to the reason it is not used. */
const reasons = (r: ReturnType<typeof read>) =>
  Object.fromEntries(r.unused.map((n) => [Number(/line (\d+)/.exec(n.at)![1]), n.why]));

describe("the values of a Ghostty config", () => {
  it("each_setting_tervin_has_takes_ghosttys_value", () => {
    const { values, unused } = read([
      "font-family = Fira Code",
      "font-family = Symbols",
      "font-size = 13.5",
      "cursor-style = bar",
      "cursor-style-blink = false",
      "scrollback-limit-lines = 50_000",
    ]);
    expect(values).toEqual({
      fontFamily: `"Fira Code", "Symbols", ${DEFAULT_APPEARANCE.fontFamily}`,
      fontSize: 13.5,
      cursorStyle: "bar",
      cursorBlink: false,
      scrollback: 50_000,
    });
    expect(unused).toEqual([]);
  });

  it("the_last_line_stands_and_an_empty_value_clears_and_both_are_said", () => {
    const r = read([
      "font-size = 10",
      "font-size = 11",
      "font-family = Old",
      "font-family = ",
      "font-family = New",
      "cursor-style = bar",
      "cursor-style = ",
    ]);
    expect(r.values.fontSize).toBe(11);
    expect(r.values.fontFamily).toMatch(/^"New", "JetBrains/);
    expect(r.values.cursorStyle).toBeUndefined();
    expect(r.sources.cursorStyle).toBeUndefined();
    expect(Object.keys(reasons(r))).toEqual(["1", "3", "6"]);
  });

  it("a_value_past_what_tervin_allows_is_the_nearest_it_does_and_says_so", () => {
    const r = read(["font-size = 80", "scrollback-limit-lines = unlimited"]);
    expect(r.values).toEqual({ fontSize: 32, scrollback: 100_000 });
    expect(r.sources.fontSize!.why).toContain("32");
    expect(r.sources.scrollback!.why).toContain("100");
  });

  it("a_line_that_cannot_be_used_is_listed_with_why_and_changes_nothing", () => {
    const r = read([
      "font-size = big",
      "cursor-style = block_hollow",
      'font-family = x"; } body { color: red',
      "window-padding-x = 8",
      "scrollback-limit = 1000",
      "maximize = true",
    ]);
    expect(r.values).toEqual({});
    const why = reasons(r);
    expect(Object.keys(why)).toHaveLength(6);
    expect(why[4]).toContain("padding");
    expect(why[5]).toContain("bytes");
  });

  it("a_theme_is_drawn_with_the_configs_own_colours_over_it_and_ghosttys_under_it", () => {
    const { themes } = read(
      ["theme = Night", "palette = 1=#ff0000", "palette = 20=#00ff00"],
      [{ name: "Night", colours: [["palette", "1=#111111"], ["palette", "2=#222222"], ["background", "#000000"]] }],
    );
    expect(themes.dark!.ansi.red).toBe("#ff0000");
    expect(themes.dark!.ansi.green).toBe("#222222");
    // Neither sets blue, so it is the colour Ghostty itself would draw.
    expect(themes.dark!.ansi.blue).toBe("#81a2be");
    expect(themes.dark!.name).toBe("Night");
  });

  it("a_theme_that_was_not_found_is_said_and_no_palette_is_made_up", () => {
    const r = read(["theme = Gone"], [{ name: "Gone", problem: "no theme of that name was found" }]);
    expect(r.themes).toEqual({});
    expect(reasons(r)[1]).toContain("no theme of that name");
  });
});

describe("the keys of a Ghostty config", () => {
  const key = (line: string) => {
    const r = read([`keybind = ${line}`]);
    return r.keys[0] ? [r.keys[0].keys, r.keys[0].action, r.keys[0].arg] : r.unused[0]!.why;
  };

  it("a_key_whose_action_tervin_has_is_taken_over", () => {
    expect(key("super+shift+KeyD=new_split:right")).toEqual(["mod+shift+d", "pane.split.right", undefined]);
    expect(key("opt+cmd+arrow_left=goto_split:left")).toEqual(["mod+alt+left", "pane.focus.left", undefined]);
    expect(key("cmd+digit_3=goto_tab:3")).toEqual(["mod+3", "tab.goto", "3"]);
    expect(key("ctrl+a>n=new_tab")).toEqual(["ctrl+a n", "tab.new", undefined]);
    expect(key("performable:cmd+w=close_surface")).toEqual(["mod+w", "pane.close", undefined]);
  });

  it("a_key_that_would_type_or_send_something_is_never_taken_over", () => {
    for (const action of ["text", "csi", "esc", "cursor_key", "paste_from_clipboard", "write_screen_file"]) {
      expect(key(`cmd+u=${action}`), action).toContain("send something to the terminal");
    }
  });

  it("a_key_tervin_cannot_hold_as_ghostty_does_says_which_part", () => {
    expect(key("global:cmd+u=new_tab")).toContain("system-wide");
    expect(key("unconsumed:cmd+u=new_tab")).toContain("pass it on");
    expect(key("performable:ctrl+h=goto_split:left")).toContain("back when nothing happens");
    expect(key("a>b>c=new_tab")).toContain("two keys");
    expect(key("cmd+catch_all=new_tab")).toContain("cannot name");
    expect(key("n=new_tab")).toContain("no modifier");
    expect(key("cmd+u=inspector:toggle")).toContain("no action");
  });

  it("a_later_line_for_a_key_stands_also_when_it_only_unbinds", () => {
    const r = read([
      "keybind = cmd+u=new_tab",
      "keybind = cmd+u=unbind",
      "keybind = cmd+i=new_tab",
      "keybind = cmd+i=text:x",
      "keybind = cmd+o=new_tab",
      "keybind = clear",
      "keybind = cmd+y=new_tab",
    ]);
    expect(r.keys.map((k) => k.keys)).toEqual(["mod+y"]);
    expect(Object.keys(reasons(r))).toEqual(["1", "3", "4", "5", "6"]);
  });

  it("takes_a_chord_from_a_default_and_never_from_one_the_person_chose", () => {
    const { keys } = read(["keybind = cmd+k=new_tab", "keybind = cmd+j=new_window", "keybind = cmd+y=close_tab"]);
    const free = ghosttyLayer(keys, {}, []);
    expect(free.taken["palette.open"]).toBe("New tab");
    expect(free.overrides["palette.open"]).toBeNull();

    const chosen = ghosttyLayer(keys, { "pane.zoom": "mod+k", "tab.close": "mod+u" }, [
      { id: "c", action: "tab.goto", arg: "2", keys: "mod+j", when: "global" },
    ]);
    expect(chosen.used).toEqual([]);
    expect(chosen.unused.map((n) => n.why)).toEqual([
      expect.stringContaining("Zoom pane"),
      expect.stringContaining("Go to tab 2"),
      expect.stringContaining("You chose the key for Close tab"),
    ]);
  });

  it("the_chord_that_refuses_an_agents_request_keeps_its_key", () => {
    const { keys } = read(["keybind = cmd+.=new_tab"]);
    expect(ghosttyLayer(keys, {}, []).overrides).not.toHaveProperty("approval.deny");
  });
});

describe("the switch", () => {
  let rows: Record<string, string>;
  let answer: api.GhosttyConfig;
  const s = () => useWorkspace.getState();
  const stored = () => JSON.parse(rows.appearance ?? "{}") as Record<string, unknown>;

  beforeEach(() => {
    rows = {};
    answer = config(
      ["font-size = 18", "theme = Both", "keybind = cmd+y=new_tab"],
      [
        { name: "Day", dark: false, colours: [["palette", "1=#aa0000"]] },
        { name: "Night", light: false, colours: [["palette", "1=#ff5555"]] },
      ],
    );
    useWorkspace.setState({
      appearance: DEFAULT_APPEARANCE,
      ghostty: GHOSTTY_OFF,
      settingsHistory: null,
      keybindings: {},
      customKeybindings: [],
      notices: [],
    });
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows[key] ?? null);
    vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => void (rows[key] = value));
    vi.spyOn(api, "extensionList").mockResolvedValue([]);
    vi.spyOn(api, "systemAppearance").mockResolvedValue("dark");
    vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
    vi.spyOn(api, "ghosttyConfig").mockImplementation(async () => answer);
  });
  afterEach(() => vi.restoreAllMocks());

  it("a_first_launch_with_a_config_uses_it_and_says_so", async () => {
    rows.firstRun = "true";
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(18);
    expect(findPalette(s().appearance.themeId).ansi.red).toBe("#ff5555");
    expect(s().notices.join()).toContain("is using your Ghostty config");
    expect(keymapInForce(s()).all().some((b) => b.keys === "mod+y")).toBe(true);
    // Only the switch is stored: nothing of Ghostty's becomes a setting of Tervin's.
    expect(stored()).toEqual({ ghosttyConfig: true });
  });

  it("somebody_who_already_used_tervin_is_told_once_and_nothing_changes", async () => {
    rows.firstRun = "false";
    rows.appearance = JSON.stringify({ lineHeight: 1.6 });
    await s().loadAppearance();
    expect(s().appearance).toEqual({ ...DEFAULT_APPEARANCE, lineHeight: 1.6 });
    expect(s().notices.join()).toContain("can use your Ghostty config");
    expect(stored()).toEqual({ lineHeight: 1.6, ghosttyConfig: false });

    useWorkspace.setState({ notices: [] });
    await s().loadAppearance();
    expect(s().notices).toEqual([]);
  });

  it("without_a_config_nothing_is_said_or_stored", async () => {
    rows.firstRun = "true";
    answer = { files: [], lines: [], themes: [] };
    await s().loadAppearance();
    expect(s().notices).toEqual([]);
    expect(rows).toEqual({ firstRun: "true" });
  });

  it("a_first_launch_keeps_what_the_persons_own_settings_file_says", async () => {
    rows.firstRun = "true";
    // Tervin's default, written out: a choice, because only their `settings.toml` can have put it here.
    rows.appearance = JSON.stringify({ fontSize: DEFAULT_APPEARANCE.fontSize });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);
    expect(s().appearance.themeId).toBe("ghostty:dark");
  });

  it("a_setting_made_in_tervin_wins_also_when_it_is_the_default_and_after_a_restart", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(18);
    s().setAppearance({ fontSize: DEFAULT_APPEARANCE.fontSize });
    expect(s().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);

    await vi.waitFor(() => expect(stored().fontSize).toBe(DEFAULT_APPEARANCE.fontSize));
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, ghostty: GHOSTTY_OFF, settingsHistory: null });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);

    s().takeFromGhostty("fontSize");
    expect(s().appearance.fontSize).toBe(18);
    expect(JSON.parse(rows.ghosttyKept!)).toEqual([]);
  });

  it("a_size_written_in_settings_toml_while_it_runs_wins_too", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    await s().loadAppearance();
    rows.appearance = JSON.stringify({ ghosttyConfig: true, fontSize: 15 });
    await s().loadAppearance();
    rows.appearance = JSON.stringify({ ghosttyConfig: true, fontSize: DEFAULT_APPEARANCE.fontSize });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);
  });

  it("switching_it_off_puts_everything_back_and_another_setting_never_stores_ghosttys", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    await s().loadAppearance();
    s().setAppearance({ copyOnSelect: true });
    expect(s().appearance.fontSize).toBe(18);
    expect(stored().fontSize).toBe(DEFAULT_APPEARANCE.fontSize);
    expect(ordinarySettings(s()).get("appearance.fontSize")).toBe(DEFAULT_APPEARANCE.fontSize);

    s().setAppearance({ ghosttyConfig: false });
    await vi.waitFor(() => expect(s().ghostty.read).toBeNull());
    expect(s().appearance).toEqual({ ...DEFAULT_APPEARANCE, copyOnSelect: true });
    expect(keymapInForce(s()).all().some((b) => b.keys === "mod+y")).toBe(false);
  });

  it("the_light_theme_is_drawn_when_the_terminal_turns_light", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true, theme: "system" });
    await s().loadAppearance();
    expect(s().appearance.themeId).toBe("ghostty:dark");
    s().observeSystemAppearance("light");
    expect(findPalette(s().appearance.themeId).ansi.red).toBe("#aa0000");
    expect(ownAppearance(s()).themeId).toBe(DEFAULT_APPEARANCE.themeId);
  });

  it("a_config_that_cannot_be_read_is_said_and_changes_nothing", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    vi.mocked(api.ghosttyConfig).mockRejectedValue({ code: "x", message: "no home folder" });
    await s().loadAppearance();
    expect(s().notices.join()).toContain("no home folder");
    expect(s().appearance).toEqual({ ...DEFAULT_APPEARANCE, ghosttyConfig: true });
  });
});
