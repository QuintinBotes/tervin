/**
 * The palette registry: what `findPalette` will answer with, and what it refuses to.
 *
 * `findPalette` used to be a lookup over one module-level array with a silent fallback
 * to the first entry. That is correct while the only source of an id is a picker drawn
 * from the same array — the id cannot fail to resolve, so nothing is hidden by not
 * saying it did. It stops being correct the moment an id is *stored*: a terminal profile
 * or the appearance record names one, it is deleted, and the profile silently becomes
 * the default with nothing anywhere reporting it.
 *
 * So the claims below are about both halves. Registered palettes resolve; unknown ids
 * are answerable as unknown rather than only paintable; and a stored list that has been
 * edited by hand cannot put something unmeasurable where a colour goes.
 *
 * Spec 20.4 added a third half. A stored entry can be a *fused theme* — chrome colours
 * and palette in one object, which is what every workspace that predates the split has
 * on disk — and the rule for those is neither "refuse" nor "accept quietly". The sixteen
 * colours, the foreground and the cursor come across, the chrome colours are dropped,
 * and the drop is reported through `migrated` beside `rejected`.
 *
 * The store half runs the real `loadAppearance` against the real store with only the
 * settings database stubbed, the way `keybindings.store.test.ts` does — the ordering
 * claim it makes (custom palettes registered before the record that names one) cannot be
 * checked any other way.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "../lib/store";
import { paletteContrast } from "./contrast";
import {
  ANSI_ORDER,
  ANSI_REQUIRED,
  DEFAULT_PALETTE_ID,
  GRAPHITE_CHROME_ID,
  MAX_CUSTOM_PALETTES,
  PALETTES,
  PAPER_CHROME_ID,
  RENAMED_PALETTES,
  allPalettes,
  describePaletteProblem,
  findChrome,
  findPalette,
  paletteExists,
  registerCustomPalettes,
  resolvePalette,
  type TerminalPalette,
} from "./themes";

/**
 * A whole, valid custom palette.
 *
 * Built by copying a shipped one and renaming it rather than by hand-writing eighteen
 * colours, so a field added to `TerminalPalette` later cannot leave this fixture quietly
 * incomplete while the tests still pass.
 */
function custom(id: string, patch: Partial<TerminalPalette> = {}): TerminalPalette {
  const base = PALETTES[0]!;
  return {
    ...base,
    id,
    name: `Custom ${id}`,
    note: "Authored in the palette editor.",
    ansi: { ...base.ansi },
    ...patch,
  };
}

/**
 * A palette in the shape a workspace stored before the chrome and the palette split.
 *
 * The fields are the ones the fused `Theme` actually carried, so this is the migration's
 * real input rather than a shape invented to make it pass.
 */
function fused(id: string, appearance: "dark" | "light" = "dark"): Record<string, unknown> {
  const base = PALETTES[0]!;
  return {
    id,
    name: `Fused ${id}`,
    appearance,
    note: "Written before the split.",
    surface: {
      bg: "#141514",
      panel: "#1B1D1C",
      raised: "#232624",
      line: "#323634",
      ink: "#E5E8E5",
      muted: "#909894",
      accent: "#68AEA5",
      green: "#85BC7E",
      amber: "#D5AB68",
      red: "#D77D79",
      terminalBg: "#FFFFFF",
      terminalFg: "#123456",
      cursor: "#654321",
      selection: "#2F4B47",
    },
    ansi: { ...base.ansi },
  };
}

beforeEach(() => {
  // Module state, so it survives between tests in this file. An empty list is what a
  // fresh profile has.
  registerCustomPalettes([]);
});

describe("resolving an id", () => {
  it("a_registered_custom_palette_is_returned_for_its_own_id", () => {
    registerCustomPalettes([custom("midnight-oil", { drawnFor: "light" })]);

    const found = findPalette("midnight-oil");
    expect(found.id).toBe("midnight-oil");
    expect(found.name).toBe("Custom midnight-oil");
    expect(found.drawnFor).toBe("light");
  });

  it("an_id_nothing_defines_does_not_exist", () => {
    registerCustomPalettes([custom("midnight-oil")]);

    expect(paletteExists("midnight-oil")).toBe(true);
    expect(paletteExists("tervin-dark")).toBe(true);
    expect(paletteExists("deleted-last-week")).toBe(false);
    expect(paletteExists("")).toBe(false);
  });

  it("an_unknown_id_still_paints_but_says_it_did_not_match", () => {
    const missing = resolvePalette("deleted-last-week");
    // Both halves. A workspace whose stored palette is gone still has to render, so the
    // default comes back — but the caller that stored the id can now report it rather
    // than showing the wrong colours and calling it the user's choice.
    expect(missing.matched).toBe(false);
    expect(missing.palette.id).toBe("tervin-dark");
    expect(findPalette("deleted-last-week").id).toBe("tervin-dark");

    const present = resolvePalette("porcelain");
    expect(present.matched).toBe(true);
    expect(present.palette.id).toBe("porcelain");
  });

  it("the_renamed_paper_palette_reports_as_unmatched_rather_than_resolving_quietly", () => {
    // `paper` names a chrome now, so the palette that held the id became `parchment`.
    // A workspace that stored the old id has to be answerable as wrong: it is the one
    // id in the product that used to resolve and deliberately no longer does.
    expect(resolvePalette("paper").matched).toBe(false);
    expect(paletteExists("paper")).toBe(false);
    expect(resolvePalette("parchment").matched).toBe(true);
    expect(findChrome(PAPER_CHROME_ID).name).toBe("Paper");
  });

  it("registering_a_second_list_replaces_the_first_rather_than_appending", () => {
    registerCustomPalettes([custom("first")]);
    registerCustomPalettes([custom("second")]);

    // `loadAppearance` can run more than once in a session. Appending would leave a
    // deleted palette resolving forever, which is the exact bug this registry exists to
    // make impossible.
    expect(paletteExists("first")).toBe(false);
    expect(paletteExists("second")).toBe(true);
    expect(allPalettes()).toHaveLength(PALETTES.length + 1);
  });

  it("the_shipped_fifteen_come_first_and_are_all_still_there", () => {
    registerCustomPalettes([custom("mine")]);

    const all = allPalettes();
    expect(all.slice(0, PALETTES.length).map((p) => p.id)).toEqual(PALETTES.map((p) => p.id));
    expect(all.at(-1)!.id).toBe("mine");
  });
});

describe("what the registry refuses", () => {
  it("an_entry_that_is_not_a_palette_is_refused_with_a_sentence_saying_which_and_why", () => {
    const result = registerCustomPalettes([
      custom("good"),
      { ...custom("half-written"), ansi: {} as TerminalPalette["ansi"] },
      null,
      "tervin-dark",
    ]);

    expect(result.registered.map((p) => p.id)).toEqual(["good"]);
    expect(result.rejected).toHaveLength(3);
    // The sentence has to name the palette and the field, because the user is going to
    // have to find it in a file. "3 palettes could not be loaded" is not that.
    expect(result.rejected[0]).toContain("half-written");
    expect(result.rejected[0]).toContain("ansi.black");
    expect(paletteExists("half-written")).toBe(false);
  });

  it("a_colour_that_is_not_a_colour_is_refused_rather_than_handed_to_the_terminal", () => {
    // These reach xterm.js as colour values. A number, a CSS function or an empty string
    // would land on the terminal's foreground and produce a pane with invisible text and
    // nothing anywhere explaining it.
    for (const bad of [42, "", "red", "var(--tervin-ink)", "#12345", null]) {
      const entry = custom("bad") as unknown as Record<string, unknown>;
      entry.foreground = bad;
      const result = registerCustomPalettes([entry]);
      expect(result.registered).toHaveLength(0);
      expect(result.rejected[0]).toContain("foreground");
    }
  });

  it("a_palette_missing_one_of_its_sixteen_colours_is_refused", () => {
    const gap = custom("gap");
    delete (gap.ansi as Partial<TerminalPalette["ansi"]>).brightMagenta;

    const result = registerCustomPalettes([gap]);
    expect(result.registered).toHaveLength(0);
    // Fifteen out of sixteen is not a palette. xterm would fall back to its own colour
    // for the sixteenth, which is a colour from no palette at all.
    expect(result.rejected[0]).toContain("ansi.brightMagenta");
  });

  it("a_palette_that_does_not_say_what_it_was_drawn_for_is_refused", () => {
    // Not defaulted to "dark". The field is what the picker prints beside a palette
    // whose hues read low on the well, and a guess there would be Tervin claiming to
    // know something about somebody else's colours that it does not.
    const result = registerCustomPalettes([{ ...custom("silent"), drawnFor: undefined }]);
    expect(result.registered).toHaveLength(0);
    expect(result.rejected[0]).toContain("drawn for");
  });

  it("a_custom_palette_cannot_take_the_id_of_a_built_in_one", () => {
    const result = registerCustomPalettes([custom("tervin-dark")]);

    expect(result.registered).toHaveLength(0);
    expect(result.rejected[0]).toContain("built-in");
    // The default has to stay reachable. Shadowing it would leave a workspace with no
    // way back from a palette it cannot read.
    expect(findPalette("tervin-dark").name).toBe("Tervin Dark");
  });

  it("the_same_id_twice_registers_once_and_reports_the_duplicate", () => {
    const result = registerCustomPalettes([custom("twice"), custom("twice")]);

    expect(result.registered).toHaveLength(1);
    expect(result.rejected[0]).toContain("listed twice");
  });

  it("more_palettes_than_the_cap_are_refused_rather_than_registered", () => {
    const many = Array.from({ length: MAX_CUSTOM_PALETTES + 3 }, (_, i) => custom(`t${i}`));

    const result = registerCustomPalettes(many);
    expect(result.registered).toHaveLength(MAX_CUSTOM_PALETTES);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toContain(String(MAX_CUSTOM_PALETTES));
  });

  it("everything_the_registry_accepts_can_be_measured_for_contrast", () => {
    // The seam between the two modules. `paletteContrast` throws on a colour it cannot
    // read, so an editor that warned about legibility would crash on a palette the
    // registry had let through — unless registration guarantees measurability, which is
    // what requiring hex values is for.
    registerCustomPalettes([custom("measurable")]);

    for (const p of allPalettes()) {
      expect(paletteContrast(p, findChrome(GRAPHITE_CHROME_ID))).toHaveLength(17);
    }
  });

  it("describePaletteProblem_says_nothing_about_a_whole_palette", () => {
    expect(describePaletteProblem(custom("fine"))).toBeNull();
    for (const shipped of PALETTES) expect(describePaletteProblem(shipped)).toBeNull();
    expect(describePaletteProblem({ ...custom("no-note"), note: "  " })).toContain("note");
    expect(describePaletteProblem([])).toBe("not an object");
  });
});

describe("a theme stored before the chrome and the palette were separate", () => {
  it("keeps_its_sixteen_colours_and_loses_its_chrome_and_says_so", () => {
    const result = registerCustomPalettes([fused("old-favourite")]);

    expect(result.rejected).toEqual([]);
    expect(result.registered).toHaveLength(1);
    const kept = result.registered[0]!;

    // The two colours that were ever the palette's business come across exactly.
    expect(kept.foreground).toBe("#123456");
    expect(kept.cursor).toBe("#654321");
    expect(kept.ansi.brightMagenta).toBe(PALETTES[0]!.ansi.brightMagenta);
    // And nothing else does. `terminalBg` was `#FFFFFF` — a light well, which is what
    // spec 20.4 forbids outright — and it is gone rather than kept and ignored.
    expect((kept as unknown as Record<string, unknown>).surface).toBeUndefined();
    expect(JSON.stringify(kept)).not.toContain("FFFFFF");

    // Reported, not swallowed. A user who set a terminal background and finds it gone
    // has one sentence saying where it went and why.
    expect(result.migrated).toHaveLength(1);
    expect(result.migrated[0]).toContain("old-favourite");
    expect(result.migrated[0]).toContain("chrome colours were");
  });

  it("carries_its_light_or_dark_across_as_what_the_hues_were_drawn_for", () => {
    // The old `appearance` was one flag doing two jobs: which chrome the workspace was
    // in, and which background the sixteen colours were picked against. The chrome half
    // is the chrome's now; this is the half that was always about the palette.
    const result = registerCustomPalettes([fused("daylight", "light")]);
    expect(result.registered[0]!.drawnFor).toBe("light");

    expect(registerCustomPalettes([fused("nightshift", "dark")]).registered[0]!.drawnFor).toBe(
      "dark",
    );
  });

  it("a_fused_theme_missing_the_two_fields_that_matter_is_refused_by_name", () => {
    // Nothing is guessed. A theme whose `surface` has no `terminalFg` fails validation
    // like any other malformed entry and says which field it was, rather than arriving
    // with a foreground somebody invented for it.
    const broken = fused("truncated");
    delete (broken.surface as Record<string, unknown>).terminalFg;

    const result = registerCustomPalettes([broken]);
    expect(result.registered).toHaveLength(0);
    expect(result.rejected[0]).toContain("foreground");
  });
});

describe("an appearance record stored before the split", () => {
  it("moves_a_light_theme_user_onto_the_light_chrome_rather_than_defaulting_them_dark", () => {
    // The upgrade a user actually experiences. Before 20.4 `themeId: "tervin-light"`
    // *was* the light workspace; after it, the palette and the chrome are separate and
    // the chrome has to be carried across or every light-theme user opens in Graphite.
    const migrated = appearanceFromStored({
      themeId: "tervin-light",
      themeSync: false,
      lightThemeId: "paper",
      darkThemeId: "nocturne",
      fontSize: 15,
    });

    expect(migrated.chromeId).toBe(PAPER_CHROME_ID);
    expect(migrated.themeId).toBe("tervin-light");
    // Everything else in the record survives untouched — this is a colour change, not a
    // reset of the appearance row.
    expect(migrated.fontSize).toBe(15);
    // And the two fields that named whole themes are gone rather than carried as dead
    // keys the next writer would persist again.
    expect("lightThemeId" in migrated).toBe(false);
    expect("darkThemeId" in migrated).toBe(false);
  });

  it("leaves_a_dark_theme_user_on_the_dark_chrome", () => {
    expect(appearanceFromStored({ themeId: "nocturne" }).chromeId).toBe(GRAPHITE_CHROME_ID);
  });

  it("moves_the_user_of_the_one_renamed_light_palette_onto_the_light_chrome_too", () => {
    // `paper` is the single id spec 20.4 took away, and it was one of the four light
    // themes. Because it no longer resolves, `findPalette` handed back `tervin-dark` and
    // the derivation read *its* `drawnFor` — so the one migration written to keep light
    // users out of a dark workspace put this user into one, and the notice they got
    // named only the palette. The test above passed throughout: it used `tervin-light`,
    // an id that still resolves.
    expect(appearanceFromStored({ themeId: "paper" }).chromeId).toBe(PAPER_CHROME_ID);
  });

  it("derives_the_chrome_from_what_the_stored_palette_was_drawn_for_for_every_shipped_id", () => {
    // The general form, so a future rename cannot reintroduce this one palette at a
    // time. Every id a pre-split record could hold is either a shipped palette or one
    // this build renamed, and both have to land on the chrome matching what they were
    // drawn for.
    for (const palette of PALETTES) {
      const want = palette.drawnFor === "light" ? PAPER_CHROME_ID : GRAPHITE_CHROME_ID;
      expect(
        appearanceFromStored({ themeId: palette.id }).chromeId,
        `a workspace stored on ${palette.id} (drawn for a ${palette.drawnFor} background)`,
      ).toBe(want);
    }
    for (const [before, after] of Object.entries(RENAMED_PALETTES)) {
      const renamed = findPalette(after);
      expect(renamed.id, `${before} was renamed to an id nothing defines`).toBe(after);
      const want = renamed.drawnFor === "light" ? PAPER_CHROME_ID : GRAPHITE_CHROME_ID;
      expect(
        appearanceFromStored({ themeId: before }).chromeId,
        `a workspace stored on ${before}, which this build calls ${after}`,
      ).toBe(want);
    }
  });

  it("leaves_an_id_naming_nothing_on_the_default_chrome_because_nothing_says_otherwise", () => {
    // The limit of what the migration can honestly claim. A custom palette deleted on
    // another machine could have been drawn for either background, so there is no
    // evidence to carry and the default stands. That user is told the palette is gone,
    // which is the part they can act on.
    expect(appearanceFromStored({ themeId: "deleted-last-week" }).chromeId).toBe(
      DEFAULT_APPEARANCE.chromeId,
    );
  });

  it("a_record_that_already_names_a_chrome_is_taken_at_its_word", () => {
    // Someone who chose Paper while on a dark palette must not be moved back by the
    // migration reading their palette and deciding it knows better.
    const stored = appearanceFromStored({ themeId: "nocturne", chromeId: PAPER_CHROME_ID });
    expect(stored.chromeId).toBe(PAPER_CHROME_ID);
  });

  it("a_row_that_is_not_a_record_at_all_is_the_default_rather_than_a_crash", () => {
    expect(appearanceFromStored(null)).toEqual(DEFAULT_APPEARANCE);
    expect(appearanceFromStored("tervin-dark")).toEqual(DEFAULT_APPEARANCE);
  });
});

describe("loading the stored list at startup", () => {
  /** What the settings database answers with, by key. Empty means a fresh profile. */
  let stored: Record<string, string>;
  /** Whether the backend was told a program in a pane is drawing on a dark background. */
  let reportedDark: boolean | null;

  beforeEach(() => {
    stored = {};
    reportedDark = null;
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
    // Writes land back in the same map reads come from, so a test can call
    // `loadAppearance` twice and the second call is a genuine second launch rather than
    // a repeat of the first against untouched storage.
    vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
      stored[key] = value;
    });
    vi.spyOn(api, "colorSchemeSet").mockImplementation(async (dark) => {
      reportedDark = dark;
      // The real command answers with how many panes it notified. Nothing here reads
      // it; it is returned so the stub has the signature the caller compiles against.
      return 0;
    });
    useWorkspace.setState({ notices: [] });
  });

  it("a_stored_custom_palette_is_registered_before_the_record_that_names_it_lands", async () => {
    stored.customThemes = JSON.stringify([custom("daylight", { drawnFor: "light" })]);
    stored.appearance = JSON.stringify({ themeId: "daylight" });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().appearance.themeId).toBe("daylight");
    expect(paletteExists("daylight")).toBe(true);
    // Registering after the record would leave the picker naming the default against
    // the user's own id for one paint, and `appearanceFromStored` reading `drawnFor`
    // off a palette that did not exist yet — which is what decides their chrome.
    expect(useWorkspace.getState().appearance.chromeId).toBe(PAPER_CHROME_ID);
  });

  it("a_program_is_told_the_background_is_dark_under_the_light_chrome_too", async () => {
    // The one place the chrome's own light/dark is the wrong answer. Paper is a light
    // chrome around a `#141514` well; a TUI told "light" would draw dark text into a
    // black rectangle.
    stored.appearance = JSON.stringify({ chromeId: PAPER_CHROME_ID });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().appearance.chromeId).toBe(PAPER_CHROME_ID);
    expect(reportedDark).toBe(true);
  });

  it("a_stored_entry_that_is_not_a_palette_is_reported_rather_than_dropped", async () => {
    stored.customThemes = JSON.stringify([custom("good"), { id: "broken" }]);

    await useWorkspace.getState().loadAppearance();

    expect(paletteExists("good")).toBe(true);
    expect(paletteExists("broken")).toBe(false);
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("broken");
    expect(notices[0]).toContain("1 custom palette loaded");
  });

  it("a_stored_theme_from_before_the_split_is_reported_as_brought_forward", async () => {
    stored.customThemes = JSON.stringify([fused("old-favourite")]);

    await useWorkspace.getState().loadAppearance();

    expect(paletteExists("old-favourite")).toBe(true);
    // Loaded *and* reported, which is the pair `migrated` exists for: a rejection notice
    // would be wrong because the palette is in the picker, and silence would be wrong
    // because a colour the user set is not.
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("old-favourite");
    expect(notices[0]).toContain("chrome colours were");
  });

  it("a_theme_brought_forward_is_written_back_so_the_next_launch_is_quiet", async () => {
    // Reported once, because it happened once. The migration ran in memory and was never
    // persisted, so the fused entry stayed on disk and every launch brought it forward
    // again and said so — a notice about a completed one-time event, on the rail,
    // forever, with nothing the user could do to clear it.
    stored.customThemes = JSON.stringify([fused("old-favourite")]);

    await useWorkspace.getState().loadAppearance();
    expect(useWorkspace.getState().notices).toHaveLength(1);

    // What is on disk now is the palette, not the theme: the `surface` block that
    // triggers the migration is gone, which is what makes the second launch quiet.
    expect(stored.customThemes).not.toContain("surface");

    useWorkspace.setState({ notices: [] });
    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().notices).toEqual([]);
    expect(paletteExists("old-favourite")).toBe(true);
  });

  it("a_refused_entry_beside_a_migrated_one_is_left_on_disk_rather_than_written_away", async () => {
    // The limit on the write-back, and it is a data question rather than a tidiness one.
    // `registered` is the list minus whatever failed to validate, so persisting it here
    // would delete the broken entry — which the user can still open and repair, and
    // which the rejection notice is telling them to. Repeating one resolvable notice is
    // the smaller cost than destroying the file it is about.
    const broken = { ...fused("half-written"), foreground: "not-a-colour" };
    stored.customThemes = JSON.stringify([fused("old-favourite"), broken]);
    const before = stored.customThemes;

    await useWorkspace.getState().loadAppearance();

    expect(stored.customThemes).toBe(before);
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(2);
    expect(notices.some((n) => n.includes("half-written"))).toBe(true);
  });

  it("a_stored_list_that_is_not_a_list_leaves_the_shipped_palettes_alone", async () => {
    // A truncated write, or a file edited into an object. Startup continues on the
    // fifteen rather than on half a registry.
    stored.customThemes = '{"midnight-oil":{}}';

    await useWorkspace.getState().loadAppearance();

    expect(allPalettes()).toHaveLength(PALETTES.length);
    expect(useWorkspace.getState().notices).toHaveLength(0);
  });

  it("a_stored_palette_id_naming_nothing_is_paintable_and_is_said_out_loud", async () => {
    stored.appearance = JSON.stringify({ themeId: "deleted-last-week" });

    await useWorkspace.getState().loadAppearance();

    // The id is kept rather than rewritten: the palette may come back when the file that
    // defines it is restored, and overwriting it here would lose the user's choice for
    // good. What must not happen is the colour scheme going unanswered.
    expect(useWorkspace.getState().appearance.themeId).toBe("deleted-last-week");
    expect(reportedDark).toBe(true);
    // And the substitution is reported. `findPalette` paints the default either way —
    // a workspace that cannot resolve its palette still has to render — but silently
    // would leave the picker showing nothing selected against colours nobody chose.
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("deleted-last-week");
    expect(notices[0]).toContain("Tervin Dark");
  });

  it("a_workspace_stored_on_the_old_paper_palette_is_told_where_it_went", async () => {
    // The one shipped id spec 20.4 took away: `paper` names a chrome now, and the
    // palette that held it is `parchment`. An alias would have been quieter and wrong —
    // it would silently choose for the user between a chrome and a palette that were
    // never the same thing. So the id fails to resolve, the workspace still paints, and
    // the rail says so.
    stored.appearance = JSON.stringify({ themeId: "paper" });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().notices[0]).toContain('"paper"');
    expect(useWorkspace.getState().notices[0]).toContain("Settings");
    // And the workspace around it stays the brightness it was. The notice is about the
    // palette; a user who also found their whole workspace had gone dark would have no
    // sentence anywhere explaining the larger of the two changes.
    expect(useWorkspace.getState().appearance.chromeId).toBe(PAPER_CHROME_ID);
  });
});

/**
 * A palette read out of another terminal, and what happens to it.
 *
 * The claim these hold in place is "offered, never adopted". The colours come from a
 * file on the user's disk that they have not been asked about, so an import that also
 * *applied* it would be a workspace that changed colour because another terminal is
 * installed — which is the same shape of wrong as the fake-parity failures elsewhere:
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
      customPalettes: [],
      appearance: {
        ...useWorkspace.getState().appearance,
        themeId: DEFAULT_PALETTE_ID,
        themeSync: false,
      },
    });
  });

  it("an_imported_palette_registers_and_is_not_applied_until_it_is_chosen", () => {
    expect(useWorkspace.getState().importPalette(ITERM2)).toBeNull();

    const imported = allPalettes().find((p) => p.id === "imported-iterm2");
    expect(imported).toBeDefined();

    // The sixteen are the user's, exactly and in order. A prompt framework draws itself
    // out of these, so one shifted index is a prompt in the wrong colours.
    for (const [index, key] of ANSI_ORDER.entries()) {
      expect(imported!.ansi[key]).toBe(IMPORTED[index]);
    }

    // Named with its source, and carrying the file as evidence — a palette claiming to
    // be the user's own colours has to say where it read them.
    const base = findPalette(DEFAULT_PALETTE_ID);
    expect(imported!.name).toContain("iTerm2");
    expect(imported!.name).toContain("Solarised Work");
    expect(imported!.note).toContain("com.googlecode.iterm2.plist");
    // And saying what did *not* come across: the foreground and the cursor are the
    // base's, and the background is nobody's — it belongs to the chrome now, which is
    // why an import can no longer bring one and there is nothing to explain away.
    expect(imported!.foreground).toBe(base.foreground);
    expect(imported!.cursor).toBe(base.cursor);
    expect(imported!.note).toContain(base.name);
    expect(imported!.note).toContain("chrome");

    // The claim in the name of this test. Nothing about the workspace moved.
    expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_PALETTE_ID);
    // Persisted, so the offer survives a restart rather than having to be made again.
    expect(api.settingsSet).toHaveBeenCalledWith(
      "customThemes",
      expect.stringContaining("imported-iterm2"),
    );
    // Measurable, which is what going through the registry guarantees and what an editor
    // opened on this palette depends on.
    expect(paletteContrast(imported!, findChrome(GRAPHITE_CHROME_ID))).toHaveLength(17);
  });

  it("an_import_builds_on_the_default_rather_than_on_whatever_is_in_force", () => {
    // Before the split this branched on the workspace's light or dark, because the
    // fourteen chrome colours it borrowed had to match. It borrows two colours now and
    // both have to be ones measured against the well, so the default is the answer under
    // either chrome — and building on an imported palette would compound borrowed text.
    useWorkspace.setState({
      appearance: {
        ...useWorkspace.getState().appearance,
        themeId: "tervin-light",
        chromeId: PAPER_CHROME_ID,
      },
    });

    expect(useWorkspace.getState().importPalette(ITERM2)).toBeNull();

    const imported = findPalette("imported-iterm2");
    expect(imported.foreground).toBe(findPalette(DEFAULT_PALETTE_ID).foreground);
    expect(imported.ansi.red).toBe("#cc6666");
  });

  it("importing_the_same_terminal_twice_replaces_it_rather_than_adding_a_second", () => {
    useWorkspace.getState().importPalette(ITERM2);
    const retuned = [...IMPORTED];
    retuned[1] = "#ff5f5f";
    useWorkspace.getState().importPalette({ ...ITERM2, colors: retuned });

    // A picker holding "iTerm2 · Solarised Work" twice, one of them stale, is a list
    // nobody can choose from.
    expect(allPalettes().filter((p) => p.id === "imported-iterm2")).toHaveLength(1);
    expect(findPalette("imported-iterm2").ansi.red).toBe("#ff5f5f");
  });

  it("a_palette_that_is_not_sixteen_colours_is_refused_and_nothing_is_registered", () => {
    const problem = useWorkspace.getState().importPalette({
      source: "Ghostty",
      path: "~/.config/ghostty/config",
      colors: IMPORTED.slice(0, 15),
    });

    // Fifteen is not a palette: the terminal would draw the sixteenth out of whatever is
    // underneath, which is a colour from no terminal the user has ever used.
    expect(problem).toContain("Ghostty");
    expect(problem).toContain("~/.config/ghostty/config");
    expect(paletteExists("imported-ghostty")).toBe(false);
  });

  it("a_colour_that_is_not_a_colour_is_refused_with_the_slot_it_was_going_to_fill", () => {
    const wrong = [...IMPORTED];
    wrong[5] = "magenta";

    const problem = useWorkspace.getState().importPalette({
      source: "Alacritty",
      path: "~/.config/alacritty/alacritty.toml",
      colors: wrong,
    });

    // Through the registry's own validator, so an import cannot put a value in the
    // magenta slot that a hand-written palette would have been refused for.
    expect(problem).toContain("ansi.magenta");
    expect(problem).toContain("alacritty.toml");
    expect(paletteExists("imported-alacritty")).toBe(false);
  });

  it("the_order_a_palette_arrives_in_holds_the_same_sixteen_names_the_registry_requires", () => {
    // The seam. `ANSI_ORDER` is what an index from the host is read through and
    // `ANSI_REQUIRED` is what validation walks; a colour in one and not the other would
    // be either an import that cannot pass or a field nothing imports. Unchanged by the
    // split: `session_manager::palette` only ever spoke about the sixteen.
    expect([...ANSI_ORDER].sort()).toEqual([...ANSI_REQUIRED].sort());
  });
});
