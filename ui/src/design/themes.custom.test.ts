/**
 * The theme registry: what `findTheme` will answer with, and what it refuses to.
 *
 * `findTheme` used to be a lookup over one module-level array with a silent fallback
 * to `THEMES[0]`. That is correct while the only source of a theme id is a picker
 * drawn from the same array — the id cannot fail to resolve, so nothing is hidden by
 * not saying it did. It stops being correct the moment a theme id is *stored*: a
 * terminal profile or a light/dark pair names a theme, the theme is deleted, and the
 * profile silently becomes the default with nothing anywhere reporting it.
 *
 * So the claims below are about both halves. Registered themes resolve; unknown ids
 * are answerable as unknown rather than only paintable; and a stored list that has
 * been edited by hand cannot put something unmeasurable where a colour goes.
 *
 * The store half runs the real `loadAppearance` against the real store with only the
 * settings database stubbed, the way `keybindings.store.test.ts` does — the ordering
 * claim it makes (custom themes registered before the colour scheme is reported)
 * cannot be checked any other way.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { themeContrast } from "./contrast";
import {
  ANSI_ORDER,
  ANSI_REQUIRED,
  DEFAULT_LIGHT_THEME_ID,
  DEFAULT_THEME_ID,
  MAX_CUSTOM_THEMES,
  THEMES,
  allThemes,
  describeThemeProblem,
  findTheme,
  registerCustomThemes,
  resolveTheme,
  themeExists,
  type Theme,
} from "./themes";

/**
 * A whole, valid custom theme.
 *
 * Built by copying a shipped one and renaming it rather than by hand-writing 30
 * colours, so a field added to `Theme` later cannot leave this fixture quietly
 * incomplete while the tests still pass.
 */
function custom(id: string, patch: Partial<Theme> = {}): Theme {
  const base = THEMES[0]!;
  return {
    ...base,
    id,
    name: `Custom ${id}`,
    note: "Authored in the theme editor.",
    surface: { ...base.surface },
    ansi: { ...base.ansi },
    ...patch,
  };
}

beforeEach(() => {
  // Module state, so it survives between tests in this file. An empty list is what a
  // fresh profile has.
  registerCustomThemes([]);
});

describe("resolving an id", () => {
  it("a_registered_custom_theme_is_returned_for_its_own_id", () => {
    registerCustomThemes([custom("midnight-oil", { appearance: "light" })]);

    const found = findTheme("midnight-oil");
    expect(found.id).toBe("midnight-oil");
    expect(found.name).toBe("Custom midnight-oil");
    // The half that matters outside React: `reportColorScheme` reads this to answer a
    // program's DEC 2031 query, and the fallback would have said "dark".
    expect(found.appearance).toBe("light");
  });

  it("an_id_nothing_defines_does_not_exist", () => {
    registerCustomThemes([custom("midnight-oil")]);

    expect(themeExists("midnight-oil")).toBe(true);
    expect(themeExists("tervin-dark")).toBe(true);
    expect(themeExists("deleted-last-week")).toBe(false);
    expect(themeExists("")).toBe(false);
  });

  it("an_unknown_id_still_paints_but_says_it_did_not_match", () => {
    const missing = resolveTheme("deleted-last-week");
    // Both halves. A workspace whose stored theme is gone still has to render, so the
    // default comes back — but the caller that stored the id can now report it rather
    // than showing the wrong theme and calling it the user's choice.
    expect(missing.matched).toBe(false);
    expect(missing.theme.id).toBe("tervin-dark");
    expect(findTheme("deleted-last-week").id).toBe("tervin-dark");

    const present = resolveTheme("porcelain");
    expect(present.matched).toBe(true);
    expect(present.theme.id).toBe("porcelain");
  });

  it("registering_a_second_list_replaces_the_first_rather_than_appending", () => {
    registerCustomThemes([custom("first")]);
    registerCustomThemes([custom("second")]);

    // `loadAppearance` can run more than once in a session. Appending would leave a
    // deleted theme resolving forever, which is the exact bug this registry exists to
    // make impossible.
    expect(themeExists("first")).toBe(false);
    expect(themeExists("second")).toBe(true);
    expect(allThemes()).toHaveLength(THEMES.length + 1);
  });

  it("the_shipped_fifteen_come_first_and_are_all_still_there", () => {
    registerCustomThemes([custom("mine")]);

    const all = allThemes();
    expect(all.slice(0, THEMES.length).map((t) => t.id)).toEqual(THEMES.map((t) => t.id));
    expect(all.at(-1)!.id).toBe("mine");
  });
});

describe("what the registry refuses", () => {
  it("an_entry_that_is_not_a_theme_is_refused_with_a_sentence_saying_which_and_why", () => {
    const result = registerCustomThemes([
      custom("good"),
      { ...custom("half-written"), surface: {} },
      null,
      "tervin-dark",
    ]);

    expect(result.registered.map((t) => t.id)).toEqual(["good"]);
    expect(result.rejected).toHaveLength(3);
    // The sentence has to name the theme and the field, because the user is going to
    // have to find it in a file. "3 themes could not be loaded" is not that.
    expect(result.rejected[0]).toContain("half-written");
    expect(result.rejected[0]).toContain("surface.bg");
    expect(themeExists("half-written")).toBe(false);
  });

  it("a_colour_that_is_not_a_colour_is_refused_rather_than_written_to_the_document", () => {
    // `applyTheme` writes these straight into CSS custom properties. A number, a CSS
    // function or an empty string would land on `--tervin-ink` and produce a workspace
    // with invisible text and nothing anywhere explaining it.
    for (const bad of [42, "", "red", "var(--tervin-ink)", "#12345", null]) {
      const entry = custom("bad");
      (entry.surface as unknown as Record<string, unknown>).ink = bad;
      const result = registerCustomThemes([entry]);
      expect(result.registered).toHaveLength(0);
      expect(result.rejected[0]).toContain("surface.ink");
    }
  });

  it("an_optional_token_may_be_absent_but_may_not_be_nonsense", () => {
    const derived = custom("derived");
    // The fourteen non-default themes leave these out and `applyTheme` derives them
    // with `color-mix`, so absent has to stay legal.
    delete derived.surface.ink2;
    delete derived.surface.blockHover;
    expect(registerCustomThemes([derived]).registered).toHaveLength(1);

    const wrong = custom("wrong");
    wrong.surface.dim = "grey";
    expect(registerCustomThemes([wrong]).rejected[0]).toContain("surface.dim");
  });

  it("a_palette_missing_one_of_its_sixteen_colours_is_refused", () => {
    const gap = custom("gap");
    delete (gap.ansi as Partial<Theme["ansi"]>).brightMagenta;

    const result = registerCustomThemes([gap]);
    expect(result.registered).toHaveLength(0);
    // Fifteen out of sixteen is not a palette. xterm would fall back to its own colour
    // for the sixteenth, which is a colour from no theme at all.
    expect(result.rejected[0]).toContain("ansi.brightMagenta");
  });

  it("a_custom_theme_cannot_take_the_id_of_a_built_in_one", () => {
    const result = registerCustomThemes([custom("tervin-dark")]);

    expect(result.registered).toHaveLength(0);
    expect(result.rejected[0]).toContain("built-in");
    // The default has to stay reachable. Shadowing it would leave a workspace with no
    // way back from a theme it cannot read.
    expect(findTheme("tervin-dark").name).toBe("Tervin Dark");
  });

  it("the_same_id_twice_registers_once_and_reports_the_duplicate", () => {
    const result = registerCustomThemes([custom("twice"), custom("twice")]);

    expect(result.registered).toHaveLength(1);
    expect(result.rejected[0]).toContain("listed twice");
  });

  it("more_themes_than_the_cap_are_refused_rather_than_registered", () => {
    const many = Array.from({ length: MAX_CUSTOM_THEMES + 3 }, (_, i) => custom(`t${i}`));

    const result = registerCustomThemes(many);
    expect(result.registered).toHaveLength(MAX_CUSTOM_THEMES);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toContain(String(MAX_CUSTOM_THEMES));
  });

  it("everything_the_registry_accepts_can_be_measured_for_contrast", () => {
    // The seam between the two modules. `themeContrast` throws on a colour it cannot
    // read, so a theme editor that warned about legibility would crash on a theme the
    // registry had let through — unless registration guarantees measurability, which
    // is what requiring hex values is for.
    registerCustomThemes([custom("measurable")]);

    for (const t of allThemes()) {
      const pairs = themeContrast(t);
      expect(pairs).toHaveLength(19);
    }
  });

  it("describeThemeProblem_says_nothing_about_a_whole_theme", () => {
    expect(describeThemeProblem(custom("fine"))).toBeNull();
    for (const shipped of THEMES) expect(describeThemeProblem(shipped)).toBeNull();
    expect(describeThemeProblem({ ...custom("no-note"), note: "  " })).toContain("note");
    expect(describeThemeProblem({ ...custom("x"), appearance: "sepia" })).toContain(
      "dark",
    );
    expect(describeThemeProblem([])).toBe("not an object");
  });
});

describe("loading the stored list at startup", () => {
  /** What the settings database answers with, by key. Empty means a fresh profile. */
  let stored: Record<string, string>;
  /** Whether the backend was told the current theme is dark. */
  let reportedDark: boolean | null;

  beforeEach(() => {
    stored = {};
    reportedDark = null;
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
    vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    vi.spyOn(api, "colorSchemeSet").mockImplementation(async (dark) => {
      reportedDark = dark;
      // The real command answers with how many panes it notified. Nothing here reads
      // it; it is returned so the stub has the signature the caller compiles against.
      return 0;
    });
    useWorkspace.setState({ notices: [] });
  });

  it("a_stored_custom_theme_is_in_force_before_the_colour_scheme_is_reported", async () => {
    stored.customThemes = JSON.stringify([custom("daylight", { appearance: "light" })]);
    stored.appearance = JSON.stringify({ themeId: "daylight" });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().appearance.themeId).toBe("daylight");
    expect(themeExists("daylight")).toBe(true);
    // The ordering claim. Registering after the appearance record would leave
    // `reportColorScheme` resolving `daylight` to the default and answering a
    // program's DEC 2031 query with "dark" for a light workspace.
    expect(reportedDark).toBe(false);
  });

  it("a_stored_entry_that_is_not_a_theme_is_reported_rather_than_dropped", async () => {
    stored.customThemes = JSON.stringify([custom("good"), { id: "broken" }]);

    await useWorkspace.getState().loadAppearance();

    expect(themeExists("good")).toBe(true);
    expect(themeExists("broken")).toBe(false);
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("broken");
    expect(notices[0]).toContain("1 custom theme loaded");
  });

  it("a_stored_list_that_is_not_a_list_leaves_the_shipped_themes_alone", async () => {
    // A truncated write, or a file edited into an object. Startup continues on the
    // fifteen rather than on half a registry.
    stored.customThemes = '{"midnight-oil":{}}';

    await useWorkspace.getState().loadAppearance();

    expect(allThemes()).toHaveLength(THEMES.length);
    expect(useWorkspace.getState().notices).toHaveLength(0);
  });

  it("a_stored_theme_id_naming_nothing_leaves_the_workspace_paintable", async () => {
    stored.appearance = JSON.stringify({ themeId: "deleted-last-week" });

    await useWorkspace.getState().loadAppearance();

    // The id is kept rather than rewritten: the theme may come back when the file that
    // defines it is restored, and overwriting it here would lose the user's choice for
    // good. What must not happen is the colour scheme going unanswered.
    expect(useWorkspace.getState().appearance.themeId).toBe("deleted-last-week");
    expect(reportedDark).toBe(true);
  });
});

/**
 * A palette read out of another terminal, and what happens to it.
 *
 * The claim these hold in place is "offered, never adopted". The colours come from a
 * file on the user's disk that they have not been asked about, so an import that also
 * *applied* the theme would be a workspace that changed colour because another terminal
 * is installed — which is the same shape of wrong as the fake-parity failures elsewhere:
 * something happened that nobody chose.
 */
describe("importing a palette from another terminal", () => {
  /** Tomorrow Night, in ANSI order — the palette the Rust fixtures also carry. */
  const IMPORTED = [
    "#1d1f21",
    "#cc6666",
    "#b5bd68",
    "#f0c674",
    "#81a2be",
    "#b294bb",
    "#8abeb7",
    "#c5c8c6",
    "#969896",
    "#d54e53",
    "#b9ca4a",
    "#e7c547",
    "#7aa6da",
    "#c397d8",
    "#70c0b1",
    "#eaeaea",
  ];

  const ITERM2 = {
    source: "iTerm2",
    path: "~/Library/Preferences/com.googlecode.iterm2.plist",
    profile: "Solarised Work",
    colors: IMPORTED,
  };

  beforeEach(() => {
    vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    // Set rather than assumed: the tests above run `loadAppearance` and leave the record
    // holding whatever they stored, and this block's whole claim is about that field not
    // moving.
    useWorkspace.setState({
      customThemes: [],
      appearance: {
        ...useWorkspace.getState().appearance,
        themeId: DEFAULT_THEME_ID,
        themeSync: false,
      },
    });
  });

  it("an_imported_palette_registers_as_a_custom_theme_and_is_not_applied_until_it_is_chosen", () => {
    expect(useWorkspace.getState().importPalette(ITERM2)).toBeNull();

    const imported = allThemes().find((t) => t.id === "imported-iterm2");
    expect(imported).toBeDefined();

    // The sixteen are the user's, exactly and in order. A prompt framework draws itself
    // out of these, so one shifted index is a prompt in the wrong colours.
    for (const [index, key] of ANSI_ORDER.entries()) {
      expect(imported!.ansi[key]).toBe(IMPORTED[index]);
    }

    // Named with its source, and carrying the file as evidence — a theme claiming to be
    // the user's own colours has to say where it read them.
    const base = findTheme(DEFAULT_THEME_ID);
    expect(imported!.name).toContain("iTerm2");
    expect(imported!.name).toContain("Solarised Work");
    expect(imported!.note).toContain("com.googlecode.iterm2.plist");
    // And saying what did *not* come across, which is everything but the palette: a user
    // whose terminal background is unchanged after an import must be able to read why.
    expect(imported!.surface).toEqual(base.surface);
    expect(imported!.note).toContain(base.name);

    // The claim in the name of this test. Nothing about the workspace moved.
    expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_THEME_ID);
    // Persisted, so the offer survives a restart rather than having to be made again.
    expect(api.settingsSet).toHaveBeenCalledWith(
      "customThemes",
      expect.stringContaining("imported-iterm2"),
    );
    // Measurable, which is what going through the registry guarantees and what a theme
    // editor opened on this theme depends on.
    expect(themeContrast(imported!)).toHaveLength(19);
  });

  it("a_palette_imported_on_a_light_workspace_arrives_with_light_chrome", () => {
    useWorkspace.setState({
      appearance: { ...useWorkspace.getState().appearance, themeId: DEFAULT_LIGHT_THEME_ID },
    });

    expect(useWorkspace.getState().importPalette(ITERM2)).toBeNull();

    const imported = findTheme("imported-iterm2");
    // Both halves, because `appearance` is what `reportColorScheme` answers a program's
    // DEC 2031 query with: light surfaces tagged "dark" would tell a TUI to draw light
    // text on a light background.
    expect(imported.appearance).toBe("light");
    expect(imported.surface).toEqual(findTheme(DEFAULT_LIGHT_THEME_ID).surface);
    expect(imported.ansi.red).toBe("#cc6666");
  });

  it("importing_the_same_terminal_twice_replaces_the_theme_rather_than_adding_a_second", () => {
    useWorkspace.getState().importPalette(ITERM2);
    const retuned = [...IMPORTED];
    retuned[1] = "#ff5f5f";
    useWorkspace.getState().importPalette({ ...ITERM2, colors: retuned });

    // A picker holding "iTerm2 · Solarised Work" twice, one of them stale, is a list
    // nobody can choose from.
    expect(allThemes().filter((t) => t.id === "imported-iterm2")).toHaveLength(1);
    expect(findTheme("imported-iterm2").ansi.red).toBe("#ff5f5f");
  });

  it("a_palette_that_is_not_sixteen_colours_is_refused_and_nothing_is_registered", () => {
    const problem = useWorkspace.getState().importPalette({
      source: "Ghostty",
      path: "~/.config/ghostty/config",
      colors: IMPORTED.slice(0, 15),
    });

    // Fifteen is not a palette: the terminal would draw the sixteenth out of whatever
    // theme is underneath, which is a colour from no terminal the user has ever used.
    expect(problem).toContain("Ghostty");
    expect(problem).toContain("~/.config/ghostty/config");
    expect(themeExists("imported-ghostty")).toBe(false);
  });

  it("a_colour_that_is_not_a_colour_is_refused_with_the_slot_it_was_going_to_fill", () => {
    const wrong = [...IMPORTED];
    wrong[5] = "magenta";

    const problem = useWorkspace.getState().importPalette({
      source: "Alacritty",
      path: "~/.config/alacritty/alacritty.toml",
      colors: wrong,
    });

    // Through the registry's own validator, so an import cannot put a value on
    // `--tervin-ansi-magenta` that a hand-written theme would have been refused for.
    expect(problem).toContain("ansi.magenta");
    expect(problem).toContain("alacritty.toml");
    expect(themeExists("imported-alacritty")).toBe(false);
  });

  it("the_order_a_palette_arrives_in_holds_the_same_sixteen_names_the_registry_requires", () => {
    // The seam. `ANSI_ORDER` is what an index from the host is read through and
    // `ANSI_REQUIRED` is what validation walks; a colour in one and not the other would
    // be either an import that cannot pass or a field nothing imports.
    expect([...ANSI_ORDER].sort()).toEqual([...ANSI_REQUIRED].sort());
  });
});
