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
 * powerlevel10k change colour. The theme and the palette are separate now, so the claims
 * below are "the theme moves" and "the palette does not", and the second is the one that
 * was previously impossible to make.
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
import {
  DEFAULT_APPEARANCE,
  terminalIsDark,
  themeIsDark,
  useWorkspace,
  type Appearance,
} from "./store";
import { DEFAULT_PALETTE_ID, findPalette, registerCustomPalettes } from "../design/themes";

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

/** The theme the window is actually painted in right now. */
function inForce(): "dark" | "light" {
  const s = useWorkspace.getState();
  return themeIsDark(s.appearance.theme, s.systemAppearance) ? "dark" : "light";
}

/** The palette in force, which no observation of the system may move. */
function paletteInForce(): string {
  return useWorkspace.getState().appearance.themeId;
}

it("a_pane_whose_palette_brings_a_background_is_reported_for_itself", () => {
  given({ theme: "dark" }, "dark");
  registerCustomPalettes([{ ...findPalette(DEFAULT_PALETTE_ID), id: "day", name: "Day", background: "#ffffff" }]);
  const { panes } = useWorkspace.getState();
  const pane = { ...Object.values(panes)[0]!, id: "p", backendId: "host-1", themeId: "day" };
  useWorkspace.setState({ panes: { p: pane } });
  expect(vi.mocked(api.colorSchemeSet).mock.lastCall).toEqual([true, { "host-1": false }]);
  // Something else about a pane is no reason to say it again.
  reported = [];
  useWorkspace.setState({ panes: { p: { ...pane, title: "vim" } } });
  expect(reported).toEqual([]);
  useWorkspace.setState({ panes });
  expect(vi.mocked(api.colorSchemeSet).mock.lastCall).toEqual([true, {}]);
  registerCustomPalettes([]);
});

describe("an observed change in the system setting", () => {
  it("on_system_moves_the_theme_and_leaves_the_palette_alone", () => {
    given({ theme: "system", themeId: "ember" }, "dark");
    expect(inForce()).toBe("dark");

    useWorkspace.getState().observeSystemAppearance("light");

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe("light");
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
    expect(inForce()).toBe("dark");
    expect(reported).toEqual([]);
  });

  it("that_repeats_the_last_one_is_not_reported_again", () => {
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");

    // One report for one change. Programs redraw on this, macOS emits its appearance
    // notification more than once per switch, and three redraws for one change is a
    // visible flicker. The second and third observations move no theme, so nothing
    // downstream is asked anything.
    expect(reported).toHaveLength(1);
  });

  it("never_writes_what_the_system_said_into_the_record", () => {
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("dark");
    expect(inForce()).toBe("dark");

    // Still System after two switches: what is in force is computed, not stored, so a
    // later choice of Light or Dark is the person's and not the room's.
    expect(useWorkspace.getState().appearance.theme).toBe("system");
    useWorkspace.getState().setAppearance({ theme: "light" });
    expect(inForce()).toBe("light");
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
    // a light background.
    given({ theme: "system" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    expect(inForce()).toBe("light");
    expect(reported).toEqual([false]);
  });

  it("tells_a_program_the_background_is_dark_under_always_dark", () => {
    given({ theme: "system", terminalColours: "dark" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    // The window went light; the terminal did not, and the question is about the terminal.
    expect(inForce()).toBe("light");
    expect(reported).toEqual([true]);
  });

  it("the_report_follows_the_terminal_so_it_is_not_a_constant", () => {
    // Both answers occur, so the call is doing something. `theme.test.ts` measures the
    // two terminal tokens the answer stands for.
    const asked = (a: Partial<Appearance>) =>
      terminalIsDark({ ...DEFAULT_APPEARANCE, ...a }, "light");
    expect(asked({ theme: "dark" })).toBe(true);
    expect(asked({ theme: "light" })).toBe(false);
    expect(asked({ theme: "system" })).toBe(false);
    expect(asked({ theme: "light", terminalColours: "dark" })).toBe(true);
  });
});

describe("the theme row itself", () => {
  it("choosing_system_follows_the_system_and_choosing_a_theme_stops_following_it", () => {
    given({ theme: "dark" }, "light");

    useWorkspace.getState().setAppearance({ theme: "system" });
    expect(inForce()).toBe("light");

    useWorkspace.getState().setAppearance({ theme: "dark" });
    expect(inForce()).toBe("dark");
  });

  it("system_unobserved_is_dark_rather_than_a_guess_at_light", () => {
    // Nothing observed is not evidence of light. Dark is the design's default and the
    // window a launch on a machine that cannot answer opens in.
    given({ theme: "system" }, null);
    expect(inForce()).toBe("dark");
    useWorkspace.setState({ systemAppearance: "unreadable" });
    expect(inForce()).toBe("dark");
  });

  it("choosing_a_palette_does_not_move_the_theme_and_the_reverse", () => {
    given({ theme: "light", themeId: "ember" }, "dark");

    useWorkspace.getState().setAppearance({ themeId: "nocturne" });
    expect(inForce()).toBe("light");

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
    expect(inForce()).toBe("light");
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
    expect(inForce()).toBe("dark");
  });

  it("a_host_that_cannot_answer_does_not_cost_the_rest_of_the_record", async () => {
    hostAppearance = () => Promise.reject(new Error("no"));
    stored.appearance = JSON.stringify({ ...DEFAULT_APPEARANCE, fontSize: 17 });

    await useWorkspace.getState().loadAppearance();

    // The two are read in separate `try` blocks for this reason. One failing IPC call
    // must not take a font size, a clipboard answer and a saved column width with it.
    expect(useWorkspace.getState().appearance.fontSize).toBe(17);
  });

  it("a_fresh_profile_starts_on_the_dark_theme_and_a_palette_that_resolves", () => {
    // A chosen theme rather than System, so a fresh window does not repaint at sunset.
    expect(DEFAULT_APPEARANCE.theme).toBe("dark");
    expect(DEFAULT_APPEARANCE.themeId).toBe(DEFAULT_PALETTE_ID);
    expect(findPalette(DEFAULT_APPEARANCE.themeId).id).toBe(DEFAULT_PALETTE_ID);
  });

  it("an_older_stored_record_arrives_on_the_theme_it_was_showing", async () => {
    // What a workspace written before 20.4 holds: a fused theme id, a pair, and no
    // `chromeId` at all. `appearanceFromStored` is what carries the theme across, and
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
    // `porcelain` was drawn for a light page, so the workspace it was in was the light one.
    expect(a.theme).toBe("light");
    expect(a.themeId).toBe("porcelain");
    expect(a.fontSize).toBe(15);
    expect("lightThemeId" in a).toBe(false);
  });
});
