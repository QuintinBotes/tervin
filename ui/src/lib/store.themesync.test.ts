/**
 * Following the system light/dark setting.
 *
 * The real store, the real `loadAppearance`, the real `observeSystemAppearance`, with
 * only the two IPC calls stubbed — the settings database and the colour-scheme report —
 * the way `themes.custom.test.ts` and `keybindings.store.test.ts` do. Nothing here
 * asserts that a component rendered; what is under test is the decision, and the
 * decision lives in the store.
 *
 * **Spec 20.4 changed what follows.** The setting used to swap a whole theme, which
 * carried the terminal's sixteen colours with it: a user whose room got dark watched
 * powerlevel10k change colour. Chrome and palette are separate now, there is exactly one
 * light chrome and one dark one, and the pair of pickers is gone — so the claims below
 * are "the chrome moves" and "the palette does not", and the second is the one that was
 * previously impossible to make.
 *
 * Two things this file cannot reach, said plainly rather than implied:
 *
 * - **Nothing here toggles macOS's appearance.** `tauri://theme-changed` is a real
 *   event from a real window, and jsdom has neither. What arrives at
 *   `observeSystemAppearance` is what App.tsx passes it; that the event is subscribed to
 *   at all is `App.tsx`'s wiring, and nobody has watched it fire.
 * - **Nothing here proves a program was told.** `colorSchemeSet` is stubbed, so what is
 *   asserted is that the host is called with the right answer. That the call reaches a
 *   running program's input is `crates/tervin-app/tests/system_color_scheme.rs`, over a
 *   real PTY — including the part where a report that repeats the last one writes to
 *   nothing.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { DEFAULT_APPEARANCE, activeChromeId, useWorkspace, type Appearance } from "./store";
import {
  CHROMES,
  DEFAULT_CHROME_ID,
  DEFAULT_PALETTE_ID,
  GLOW_CHROME_ID,
  PAPER_CHROME_ID,
  findChrome,
  findPalette,
  wellIsDark,
} from "../design/themes";

/** What the settings database answers with, by key. Empty means a fresh profile. */
let stored: Record<string, string>;
/** Every `colorSchemeSet` call, in order, so "exactly once" is checkable. */
let reported: boolean[];
/** What the host answers when asked which way round the system is set. */
let hostAppearance: () => Promise<api.SystemAppearance>;

beforeEach(() => {
  stored = {};
  reported = [];
  hostAppearance = () => Promise.resolve("dark");

  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    stored[key] = value;
  });
  vi.spyOn(api, "colorSchemeSet").mockImplementation(async (dark) => {
    reported.push(dark);
    // The real command answers with how many panes it notified. Nothing here reads it;
    // it is returned so the stub has the signature the caller compiles against.
    return 0;
  });
  vi.spyOn(api, "systemAppearance").mockImplementation(() => hostAppearance());

  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    systemAppearance: null,
    notices: [],
  });
});

/** Put the store in a known state without going through the loader. */
function given(appearance: Partial<Appearance>, system: api.SystemAppearance | null) {
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, ...appearance },
    systemAppearance: system,
  });
  // Only what the setup itself caused; the assertions below are about what the call
  // under test causes.
  reported = [];
}

/** The chrome the workspace is actually painted with right now. */
function inForce(): string {
  const s = useWorkspace.getState();
  return activeChromeId(s.appearance, s.systemAppearance);
}

/** The palette in force, which no observation of the system may move. */
function paletteInForce(): string {
  return useWorkspace.getState().appearance.themeId;
}

describe("an observed change in the system setting", () => {
  it("on_system_moves_the_theme_and_leaves_the_palette_alone", () => {
    // Since spec 048 the theme is System, Dark or Light, and the chrome the old interface
    // still reads is derived from it: dark gives Glow and light gives Paper.
    given({ theme: "system", themeId: "ember" }, "dark");
    expect(inForce()).toBe(GLOW_CHROME_ID);

    useWorkspace.getState().observeSystemAppearance("light");

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe(PAPER_CHROME_ID);
    // The claim the split exists for. Nothing about the sixteen colours a prompt
    // framework draws itself out of is a function of what the room is doing.
    expect(paletteInForce()).toBe("ember");
  });

  it("on_a_chosen_theme_applies_nothing_and_reports_nothing", () => {
    given({ theme: "dark" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    // The observation is still recorded: Settings shows what Tervin saw whether or not
    // it acted on it, and a sync toggle switched on later needs it already known.
    expect(useWorkspace.getState().systemAppearance).toBe("light");
    // What must not have happened.
    expect(inForce()).toBe(GLOW_CHROME_ID);
    expect(reported).toEqual([]);
  });

  it("that_repeats_the_last_one_is_not_reported_again", () => {
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");

    // One report for one change. Programs redraw on this, macOS emits its appearance
    // notification more than once per switch, and three redraws for one change is a
    // visible flicker. The second and third observations move no chrome, so nothing
    // downstream is asked anything.
    expect(reported).toHaveLength(1);
  });

  it("never_writes_what_the_system_said_into_the_record", () => {
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("dark");
    expect(inForce()).toBe(GLOW_CHROME_ID);

    // Still System after two switches: what is in force is computed, not stored, so a
    // later choice of Light or Dark is the person's and not the room's.
    expect(useWorkspace.getState().appearance.theme).toBe("system");
    useWorkspace.getState().setAppearance({ theme: "light" });
    expect(inForce()).toBe(PAPER_CHROME_ID);
  });

  it("is_not_written_to_the_settings_database", () => {
    given({ theme: "system" }, "dark");
    delete stored.appearance;

    useWorkspace.getState().observeSystemAppearance("light");

    // The record holds preferences; this is a fact about the machine, and it is asked
    // for again at every startup. Persisting it would mean a workspace opened on a
    // different display setting starting from a stale answer.
    expect(stored.appearance).toBeUndefined();
  });

  it("tells_a_program_the_background_is_light_when_the_theme_goes_light", () => {
    // Since spec 048 the terminal is drawn on the theme's `--terminal`, which is light
    // under the light theme. Telling a TUI "dark" there would have it draw light text on
    // a light background, which is the failure this report used to prevent in the other
    // direction when Paper's well was near-black.
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    expect(inForce()).toBe(PAPER_CHROME_ID);
    expect(reported).toEqual([false]);
  });

  it("tells_a_program_the_background_is_dark_under_always_dark", () => {
    given({ theme: "system", terminalColours: "dark" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    // The window went light; the terminal did not, and the question is about the terminal.
    expect(inForce()).toBe(PAPER_CHROME_ID);
    expect(reported).toEqual([true]);
  });

  it("the_report_follows_each_chrome_so_it_is_not_a_constant", () => {
    // Both answers occur, so the call is doing something. `theme.test.ts` measures the
    // two terminal tokens the answer stands for.
    for (const chrome of CHROMES) {
      expect(wellIsDark(chrome), chrome.id).toBe(chrome.appearance === "dark");
    }
    expect(new Set(CHROMES.map(wellIsDark)).size).toBe(2);
  });
});

describe("the theme row itself", () => {
  it("choosing_system_follows_the_system_and_choosing_a_theme_stops_following_it", () => {
    given({ theme: "dark" }, "light");

    useWorkspace.getState().setAppearance({ theme: "system" });
    expect(inForce()).toBe(PAPER_CHROME_ID);

    useWorkspace.getState().setAppearance({ theme: "dark" });
    expect(inForce()).toBe(GLOW_CHROME_ID);
  });

  it("system_unobserved_is_dark_rather_than_a_guess_at_light", () => {
    // Nothing observed is not evidence of light. Dark is the design's default and the
    // window a launch on a machine that cannot answer opens in.
    given({ theme: "system" }, null);
    expect(inForce()).toBe(GLOW_CHROME_ID);
    useWorkspace.setState({ systemAppearance: "unreadable" });
    expect(inForce()).toBe(GLOW_CHROME_ID);
  });

  it("choosing_a_palette_does_not_move_the_theme_and_the_reverse", () => {
    given({ theme: "light", themeId: "ember" }, "dark");

    useWorkspace.getState().setAppearance({ themeId: "nocturne" });
    expect(inForce()).toBe(PAPER_CHROME_ID);

    useWorkspace.getState().setAppearance({ theme: "dark" });
    expect(paletteInForce()).toBe("nocturne");
  });
});

describe("startup", () => {
  it("asks_the_system_before_reporting_what_the_stored_record_resolves_to", async () => {
    hostAppearance = () => Promise.resolve("light");
    stored.appearance = JSON.stringify({
      ...DEFAULT_APPEARANCE,
      theme: "system",
    });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe(PAPER_CHROME_ID);
    // The ordering claim, and the reason the system is read first. Asking afterwards
    // would resolve System against an unobserved system, which is dark, for one whole
    // startup, so a report taken before the system was read would be `true` here.
    expect(reported).toEqual([false]);
  });

  it("a_host_that_cannot_answer_leaves_system_on_the_dark_theme", async () => {
    hostAppearance = () => Promise.reject(new Error("the window theme is not available"));
    stored.appearance = JSON.stringify({
      ...DEFAULT_APPEARANCE,
      theme: "system",
    });

    await useWorkspace.getState().loadAppearance();

    // Recorded as unreadable rather than left null or rounded to a guess: Settings tells
    // the user this machine cannot be followed instead of showing a switch that would
    // never move.
    expect(useWorkspace.getState().systemAppearance).toBe("unreadable");
    expect(inForce()).toBe(GLOW_CHROME_ID);
  });

  it("a_host_that_cannot_answer_does_not_cost_the_rest_of_the_record", async () => {
    hostAppearance = () => Promise.reject(new Error("no"));
    stored.appearance = JSON.stringify({ ...DEFAULT_APPEARANCE, fontSize: 17 });

    await useWorkspace.getState().loadAppearance();

    // The two are read in separate `try` blocks for this reason. One failing IPC call
    // must not take a font size, a clipboard answer and a saved column width with it.
    expect(useWorkspace.getState().appearance.fontSize).toBe(17);
  });

  it("a_fresh_profile_starts_on_a_chrome_and_a_palette_that_both_resolve", () => {
    expect(DEFAULT_APPEARANCE.themeSync).toBe(false);
    expect(DEFAULT_APPEARANCE.chromeId).toBe(DEFAULT_CHROME_ID);
    expect(DEFAULT_APPEARANCE.themeId).toBe(DEFAULT_PALETTE_ID);
    // Both have to resolve to something that is actually what it claims, or the first
    // observed change would paint a workspace nobody chose.
    expect(findChrome(DEFAULT_APPEARANCE.chromeId).id).toBe(DEFAULT_CHROME_ID);
    expect(findPalette(DEFAULT_APPEARANCE.themeId).id).toBe(DEFAULT_PALETTE_ID);
  });

  it("an_older_stored_record_arrives_on_the_chrome_it_was_showing", async () => {
    // What a workspace written before 20.4 holds: a fused theme id, a pair, and no
    // `chromeId` at all. `appearanceFromStored` is what carries the chrome across, and
    // `themes.custom.test.ts` owns the detail; what is asserted here is that the loader
    // actually runs it rather than spreading the raw record.
    stored.appearance = JSON.stringify({
      themeId: "porcelain",
      lightThemeId: "paper",
      darkThemeId: "nocturne",
      fontSize: 15,
    });

    await useWorkspace.getState().loadAppearance();

    const a = useWorkspace.getState().appearance;
    expect(a.themeSync).toBe(false);
    // `porcelain` was drawn for a light page, so the workspace it was in was the light
    // one — which is Paper.
    expect(a.chromeId).toBe(PAPER_CHROME_ID);
    expect(a.themeId).toBe("porcelain");
    expect(a.fontSize).toBe(15);
    expect("lightThemeId" in a).toBe(false);
  });
});
