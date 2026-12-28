/**
 * What a Ghostty config means to Tervin (#968).
 *
 * The host's half, the files and what is withheld from them, is tested in
 * `crates/tervin-app/src/ghostty_config.rs` against real files. The lines here are in the shape
 * it answers with, and everything after that is the real store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPalette, resolvePalette } from "../design/themes";
import * as api from "./api";
import { GHOSTTY_OFF, ghosttyLayer, keymapInForce, ownAppearance, readGhosttyConfig } from "./ghostty";
import { historyFromStored, ordinarySettings } from "./settingshistory";
import { DEFAULT_APPEARANCE, useWorkspace } from "./store";
import { mergeLikeTheHost } from "../settingsrows.harness";

type Theme = api.GhosttyConfig["themes"][number];

/** `key = value` lines as the host hands them over; a key binding's is `trigger=action`. */
const rowsOf = (lines: string[], file: number): api.GhosttyLine[] =>
  lines.map((text, index) => {
    const [key = "", rest = ""] = text.split(/ = ?(.*)/s);
    const bind = key === "keybind" ? /^(.+?)=([a-z_].*)$/.exec(rest) : null;
    return {
      file,
      line: index + 1,
      key,
      value: bind ? bind[1]! : rest,
      action: bind ? bind[2]! : null,
      problem: null,
    };
  });

/** A theme, its file's lines written as they stand in it. */
type ThemeFile = Partial<Omit<Theme, "lines">> & { lines?: string[] };

function config(lines: string[], themes: ThemeFile[] = []): api.GhosttyConfig {
  return {
    files: ["config", "themes/T"].map((name) => ({ path: `~/.config/ghostty/${name}`, problem: null })),
    lines: rowsOf(lines, 0),
    themes: themes.map((theme) => ({
      name: "T", light: true, dark: true, problem: null, ...theme, lines: rowsOf(theme.lines ?? [], 1),
    })),
  };
}

const read = (lines: string[], themes?: ThemeFile[]) =>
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
      "minimum-contrast = 1.1",
      "focus-follows-mouse = true",
      "window-padding-x = 8",
      "window-padding-y = 0",
      "font-style = Extra Light",
      "font-variation-bold = wght=650",
      "copy-on-select = clipboard",
      "right-click-action = context-menu",
      "macos-option-as-alt = left",
      "unfocused-split-opacity = 0.7",
    ]);
    expect(values).toEqual({
      fontFamily: `"Fira Code", "Symbols", ${DEFAULT_APPEARANCE.fontFamily}`,
      fontSize: 13.5,
      cursorStyle: "bar",
      cursorBlink: false,
      scrollback: 50_000,
      minimumContrast: 1.1,
      focusFollowsMouse: true,
      terminalPaddingX: 8,
      terminalPaddingY: 0,
      fontWeight: 200,
      fontWeightBold: 650,
      copyOnSelect: true,
      pasteOnClick: "off",
      optionAsMeta: "left",
      inactivePaneDim: 0.3,
    });
    expect(unused).toEqual([]);
  });

  it("a_choice_ghostty_has_and_tervin_does_not_is_said_and_is_not_the_nearest_one_in_silence", () => {
    const one = (line: string) => {
      const r = read([line]);
      const field = Object.keys(r.sources)[0] as keyof typeof r.values | undefined;
      return field ? [r.values[field], r.sources[field]![0]!.why] : r.unused[0]!.why;
    };
    // Ghostty's own second clipboard on macOS: the system's is left alone there, so here too.
    for (const value of ["true", "primary"]) {
      expect(one(`copy-on-select = ${value}`)).toEqual([false, expect.stringContaining("nothing is copied")]);
    }
    expect(one("copy-on-select = both")).toEqual([true, expect.stringContaining("no second one")]);
    expect(one("right-click-action = paste")).toEqual(["right", expect.stringContaining("asks first")]);
    expect(one("right-click-action = copy-or-paste")).toContain("opens the pane's menu");
    expect(one("unfocused-split-opacity = 0.15")).toEqual([0.5, expect.stringContaining("the most")]);
    expect(one("unfocused-split-opacity = 1")).toEqual([0, ""]);
    expect(one("font-variation = slnt=-10")).toContain("no other");
    expect(read(["font-family = A", "font-style = constructor", "cursor-style-blink = toString"]).values).toEqual({
      fontFamily: expect.any(String),
    });
    // A valid value Tervin cannot do still ends the line before it.
    const r = read(["right-click-action = paste", "right-click-action = ignore"]);
    expect(r.values).toEqual({});
    expect(Object.keys(reasons(r))).toEqual(["1", "2"]);
  });

  it("a_weight_by_axis_wins_over_one_by_name_which_needs_a_font", () => {
    const both = read(["font-family = Inter", "font-variation = wght=350", "font-style = Bold"]);
    expect(both.values.fontWeight).toBe(350);
    expect(reasons(both)[3]).toContain("font-variation");
    const none = read(["font-style = Bold"]);
    expect(none.values).toEqual({});
    expect(reasons(none)[1]).toContain("font-family");
  });

  it("nothing_in_a_config_changes_what_a_program_may_do_with_the_clipboard_or_the_mouse", () => {
    const r = read([
      "clipboard-write = allow",
      "clipboard-read = allow",
      "clipboard-paste-protection = false",
      "clipboard-paste-bracketed-safe = true",
      "mouse-reporting = false",
    ]);
    expect(r.values).toEqual({});
    expect(Object.values(reasons(r)).filter((why) => !why.includes("no setting"))).toHaveLength(5);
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
    const r = read(["font-size = 80", "scrollback-limit-lines = unlimited", "minimum-contrast = 0"]);
    expect(r.values).toEqual({ fontSize: 32, scrollback: 100_000, minimumContrast: 1 });
    expect(r.sources.fontSize![0]!.why).toContain("32");
    expect(r.sources.scrollback![0]!.why).toContain("100");
  });

  it("a_padding_of_two_numbers_gives_the_first_to_both_sides_and_says_so", () => {
    const r = read(["window-padding-x = 6, 12", "window-padding-y = 90,4"]);
    expect(r.values).toEqual({ terminalPaddingX: 6, terminalPaddingY: 40 });
    expect(r.sources.terminalPaddingX![0]!.why).toBe("Used as 6 for both: Tervin has one number for the left and the right.");
    expect(r.sources.terminalPaddingY![0]!.why).toContain("Used as 40 for both");
    expect(read(["window-padding-x = 5,5"]).sources.terminalPaddingX![0]!.why).toBe("");
    const bad = read(["window-padding-x = -4", "window-padding-y = 1,2,3"]);
    expect(bad.values).toEqual({});
    expect(bad.unused).toHaveLength(2);
  });

  it("a_line_that_cannot_be_used_is_listed_with_why_and_changes_nothing", () => {
    const r = read([
      "font-size = big",
      "cursor-style = block_hollow",
      'font-family = x"; } body { color: red',
      "window-padding-balance = true",
      "scrollback-limit = 1000",
      "maximize = true",
    ]);
    expect(r.values).toEqual({});
    const why = reasons(r);
    expect(Object.keys(why)).toHaveLength(6);
    expect(why[4]).toContain("whole columns and rows");
    expect(why[5]).toContain("bytes");
  });

  it("a_theme_is_drawn_with_the_configs_own_colours_over_it_and_ghosttys_under_it", () => {
    const { themes, unused, sources, values } = read(
      ["theme = Night", "palette = 1=#ff0000", "palette = 20=#00ff00"],
      [{ name: "Night", lines: ["palette = 1=#111111", "palette = 2=#222222", "background = #000000", "font-size = 17"] }],
    );
    expect(themes.dark!.ansi.red).toBe("#ff0000");
    expect(themes.dark!.ansi.green).toBe("#222222");
    // Neither sets blue, so it is the colour Ghostty itself would draw.
    expect(themes.dark!.ansi.blue).toBe("#81a2be");
    expect(themes.dark!.name).toBe("Night");
    // A theme is a config file to Ghostty, so what else is in it is said like any other line.
    expect(values.fontSize).toBeUndefined();
    expect(unused.filter((n) => n.at.includes("themes/T")).map((n) => n.line)).toEqual([
      "font-size = 17",
    ]);
    expect(themes.dark!.background).toBe("#000000");
    // Every line the palette came from, for when Tervin's own setting stops them.
    expect(sources.themeId!.map((n) => n.line)).toEqual(["theme = Night", "palette = 1=#ff0000"]);
  });

  it("the_background_text_and_cursor_of_a_config_are_used_and_the_last_line_for_each_stands", () => {
    const { themes, unused, sources } = read(
      ["background = #101010", "theme = Night", "background = #202020", "foreground = #eeeeee"],
      [{ name: "Night", lines: ["background = #000000", "foreground = #999999", "cursor-color = #ff0000", "cursor-text = #00ff00"] }],
    );
    expect(themes.dark).toMatchObject({ background: "#202020", foreground: "#eeeeee", cursor: "#ff0000" });
    expect(sources.themeId!.map((n) => n.line)).toEqual(["theme = Night", "background = #202020", "foreground = #eeeeee"]);
    expect(unused.map((n) => [n.line, n.why])).toEqual([
      ["background = #101010", "A later line replaces it."],
      ["cursor-text = #00ff00", "Tervin takes the background, the text, the cursor and the colours 0 to 15 from a theme."],
    ]);
    // Cleared is the theme's again.
    const cleared = read(["theme = Night", "background = #202020", "background ="], [{ name: "Night", lines: ["background = #000000"] }]);
    expect(cleared.themes.dark!.background).toBe("#000000");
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
    expect(key("a>b>c=new_tab")).toContain("no modifier");
    expect(key("ctrl+a>escape=new_tab")).toContain("Escape lets go");
    expect(key("ctrl+a=activate_key_table:vi")).toContain("no key tables");
    expect(key("vi/n=new_tab")).toContain("no key tables");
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

  it("a_sequence_replaces_the_key_it_starts_with_and_a_key_the_sequences_it_starts", () => {
    const inForce = (...lines: string[]) => read(lines.map((l) => `keybind = ${l}`)).keys.map((k) => k.keys);
    expect(inForce("cmd+u=close_surface", "cmd+u>n=new_tab")).toEqual(["mod+u n"]);
    expect(inForce("cmd+u>n=new_tab", "cmd+u>m=new_tab", "cmd+u=close_surface")).toEqual(["mod+u"]);
    expect(inForce("cmd+u=new_tab", "cmd+u>n=new_tab", "cmd+u>n>m=new_tab")).toEqual(["mod+u n m"]);
    // Also when the later line is one Tervin cannot take: the first is no longer what Ghostty does.
    expect(inForce("cmd+u=new_tab", "cmd+u>catch_all=new_tab")).toEqual([]);
    expect(inForce("cmd+u=new_tab", "unconsumed:cmd+u=text:")).toEqual([]);
    expect(inForce("cmd+u=new_tab", "cmd+i=new_tab", "chain=text:")).toEqual(["mod+u"]);
    // Unbinding a sequence leaves the key, and an unbound key takes its sequences along.
    expect(inForce("cmd+u=new_tab", "cmd+u>n=unbind")).toEqual(["mod+u"]);
    expect(inForce("cmd+u>n=new_tab", "cmd+u=unbind")).toEqual([]);
  });

  it("a_chain_adds_actions_to_the_key_before_it_and_one_that_types_ends_the_whole_key", () => {
    const binds = [
      "ctrl+a>n>s=new_split:right",
      "chain=goto_tab:2",
      "chain=toggle_split_zoom",
      "cmd+u=new_tab",
      "chain=text:",
      "chain=new_tab",
      "cmd+i=new_window",
      "chain=new_tab",
      "performable:cmd+o=close_tab",
      "chain=new_tab",
    ];
    const r = read(binds.map((bind) => `keybind = ${bind}`));
    expect(r.keys).toHaveLength(1);
    expect(r.keys[0]).toMatchObject({
      keys: "ctrl+a n s",
      action: "pane.split.right",
      also: [{ action: "tab.goto", arg: "2" }, { action: "pane.zoom" }],
    });
    const why = reasons(r);
    expect(Object.keys(why)).toEqual(["4", "5", "6", "7", "8", "9", "10"]);
    expect(why[5]).toContain("send something to the terminal");
    expect(why[6]).toContain("is not used");
    expect(why[8]).toContain("just opened");
    expect(ghosttyLayer(r.keys, {}, []).used[0]!.label).toBe("Split right, then Go to tab 2, then Zoom pane");
    // Every line of a key that is stopped is listed, its chain lines too.
    const stopped = ghosttyLayer(r.keys, { "palette.open": "ctrl+a" }, []);
    expect(stopped.used).toEqual([]);
    expect(stopped.unused).toHaveLength(3);
  });

  it("the_persons_own_longer_sequence_stops_the_one_that_starts_it", () => {
    const { keys } = read(["keybind = ctrl+a>n=new_tab", "keybind = ctrl+a>m>n=new_tab"]);
    const mine = [{ id: "c", action: "palette.open", keys: "ctrl+a n x", when: "global" as const }];
    expect(ghosttyLayer(keys, {}, mine).used.map((u) => u.key.keys)).toEqual(["ctrl+a m n"]);
  });

  it("an_action_ghostty_refuses_is_no_key_and_replaces_none", () => {
    const r = read([
      "keybind = cmd+u=new_tab",
      "keybind = cmd+u=close_surface:",
      "keybind = cmd+u=increase_font_size:bad",
    ]);
    expect(r.keys.map((k) => k.action)).toEqual(["tab.new"]);
    expect(Object.keys(reasons(r))).toEqual(["2", "3"]);
  });

  it("a_key_that_does_not_do_quite_what_ghosttys_does_says_so", () => {
    const { keys } = read(["keybind = cmd+digit_9=goto_tab:9", "keybind = cmd+u=move_tab:1"]);
    expect(keys.map((k) => k.notes[0]!.why)).toEqual([
      expect.stringContaining("goes to the last one"),
      expect.stringContaining("goes round to the first"),
    ]);
  });

  it("one_press_that_is_two_chords_runs_the_persons_own", () => {
    // QWERTZ: the key named Y writes z, so this press is both ⌘Y by its place and ⌘Z by its letter.
    const press = { key: "z", code: "KeyY", metaKey: true, shiftKey: false, altKey: false, ctrlKey: false };
    vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "Macintosh" });
    const { keys } = read(["keybind = cmd+key_z=clear_screen"]);
    const keymap = keymapInForce({
      keybindings: { "palette.open": "mod+y" },
      customKeybindings: [],
      ghostty: { ...GHOSTTY_OFF, read: { ...read([]), keys } },
      appearance: { tmuxKeys: false, commandField: false },
    });
    expect(keymap.resolve(press as KeyboardEvent, "terminal")).toBe("palette.open");
    vi.unstubAllGlobals();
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
        { name: "Day", dark: false, lines: ["palette = 1=#aa0000"] },
        { name: "Night", light: false, lines: ["palette = 1=#ff5555"] },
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
    mergeLikeTheHost();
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

  it("a_background_edited_in_the_file_tells_programs_the_other_way_round", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    const theme = (ground: string) => [{ name: "Both", lines: ["palette = 1=#ff5555", `background = ${ground}`] }];
    answer = config(["theme = Both"], theme("#000000"));
    await s().loadAppearance();
    expect(vi.mocked(api.colorSchemeSet).mock.lastCall).toEqual([true, {}]);
    // The same palette id, so only its colours say that anything moved.
    answer = config(["theme = Both"], theme("#ffffff"));
    await s().readGhostty();
    expect(vi.mocked(api.colorSchemeSet).mock.lastCall).toEqual([false, {}]);
  });

  it("another_setting_made_before_there_was_a_config_does_not_answer_the_switch", async () => {
    rows.firstRun = "false";
    const later = answer;
    answer = { files: [], lines: [], themes: [] };
    await s().loadAppearance();
    s().setAppearance({ lineHeight: 1.6 });
    await vi.waitFor(() => expect(stored().lineHeight).toBe(1.6));
    expect(stored()).not.toHaveProperty("ghosttyConfig");

    answer = later;
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, ghostty: GHOSTTY_OFF });
    await s().loadAppearance();
    expect(s().notices.join()).toContain("can use your Ghostty config");
  });

  it("the_switch_and_a_size_written_together_in_settings_toml_keep_the_size", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true, fontSize: DEFAULT_APPEARANCE.fontSize });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(DEFAULT_APPEARANCE.fontSize);
    expect(s().appearance.themeId).toBe("ghostty:dark");
  });

  it("the_switch_written_into_a_file_tervin_filled_with_defaults_uses_ghosttys", async () => {
    rows.appearance = JSON.stringify({ ...DEFAULT_APPEARANCE, ghosttyConfig: true, cursorStyle: "bar" });
    await s().loadAppearance();
    expect(s().appearance.fontSize).toBe(18);
    // Left in the record only what is set in Tervin, so from here a line in the file is a choice.
    expect(stored()).not.toHaveProperty("fontSize");
    expect(stored().cursorStyle).toBe("bar");
  });

  it("a_default_an_older_tervin_stored_for_a_newer_field_is_not_taken_for_a_choice", async () => {
    rows.ghosttyUsed = "true";
    rows.appearance = JSON.stringify({ ghosttyConfig: true, copyOnSelect: false, optionAsMeta: "right" });
    answer = config(["copy-on-select = clipboard", "macos-option-as-alt = left"]);
    await s().loadAppearance();
    expect(s().appearance).toMatchObject({ copyOnSelect: true, optionAsMeta: "right" });
    expect(stored()).toEqual({ ghosttyConfig: true, optionAsMeta: "right" });
    // Off again in Tervin is a choice, also after a restart.
    s().setAppearance({ copyOnSelect: false });
    await vi.waitFor(() => expect(stored().copyOnSelect).toBe(false));
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, ghostty: GHOSTTY_OFF, settingsHistory: null });
    await s().loadAppearance();
    expect(s().appearance.copyOnSelect).toBe(false);
  });

  it("a_config_that_never_answers_does_not_hold_the_launch_back", async () => {
    vi.mocked(api.ghosttyConfig).mockReturnValue(new Promise(() => {}));
    await s().loadAppearance();
    expect(s().appearance).toEqual(DEFAULT_APPEARANCE);
  });

  it("putting_a_change_back_puts_back_that_ghosttys_was_used", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    await s().loadAppearance();
    useWorkspace.setState({ settingsHistory: [] });
    s().setAppearance({ fontSize: 16 });
    expect(s().settingsHistory![0]).toMatchObject({ setting: "appearance.fontSize", before: undefined, after: 16 });
    // As the row is after a restart, where an undefined value was not stored.
    const again = historyFromStored(JSON.parse(JSON.stringify(s().settingsHistory)), s());
    expect(again).toHaveLength(1);
    s().takeFromGhostty("fontSize");
    expect(s().appearance.fontSize).toBe(18);
    expect(s().settingsHistory).toHaveLength(2);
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
    await vi.waitFor(() => expect(stored()).not.toHaveProperty("fontSize"));
  });

  it("a_contrast_given_back_to_ghostty_leaves_tervins_default_when_the_config_is_switched_off", async () => {
    rows.appearance = JSON.stringify({ ghosttyConfig: true });
    await s().loadAppearance();
    s().setAppearance({ minimumContrast: 7 });
    s().takeFromGhostty("minimumContrast");
    s().setAppearance({ ghosttyConfig: false });
    expect(s().appearance.minimumContrast).toBe(DEFAULT_APPEARANCE.minimumContrast);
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
    await vi.waitFor(() => expect(stored().copyOnSelect).toBe(true));
    expect(stored()).not.toHaveProperty("fontSize");
    expect(ordinarySettings(s()).get("appearance.fontSize")).toBeUndefined();

    s().setAppearance({ ghosttyConfig: false });
    await vi.waitFor(() => expect(s().ghostty.read).toBeNull());
    expect(s().appearance).toEqual({ ...DEFAULT_APPEARANCE, copyOnSelect: true });
    // A terminal profile that names one of its palettes has nothing to find any more.
    expect(resolvePalette("ghostty:dark").matched).toBe(false);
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
