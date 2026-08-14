/**
 * Following the system light/dark setting.
 *
 * The real store, the real `loadAppearance`, the real `observeSystemAppearance`, with
 * only the two IPC calls stubbed — the settings database and the colour-scheme report —
 * the way `themes.custom.test.ts` and `keybindings.store.test.ts` do. Nothing here
 * asserts that a component rendered; what is under test is the decision, and the
 * decision lives in the store.
 *
 * Two things this file cannot reach, said plainly rather than implied:
 *
 * - **Nothing here toggles macOS's appearance.** `tauri://theme-changed` is a real
 *   event from a real window, and jsdom has neither. What arrives at
 *   `observeSystemAppearance` is what App.tsx passes it; that the event is subscribed to
 *   at all is `App.tsx`'s wiring, and that it fires is `docs/MANUAL-TEST.md` §9c.
 * - **Nothing here proves a program was told.** `colorSchemeSet` is stubbed, so what is
 *   asserted is that the host is called, once, with the right answer. That the call
 *   reaches a running program's input is `crates/tervin-app/tests/system_color_scheme.rs`,
 *   over a real PTY.
 *
 * The claim they meet on is the argument: this file asserts `false` is what gets sent
 * when the system goes light, and that file asserts what `false` does to a program.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { DEFAULT_APPEARANCE, activeThemeId, useWorkspace, type Appearance } from "./store";
import { DEFAULT_LIGHT_THEME_ID, DEFAULT_THEME_ID, findTheme } from "../design/themes";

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

/** The theme the workspace is actually painted with right now. */
function inForce(): string {
  const s = useWorkspace.getState();
  return activeThemeId(s.appearance, s.systemAppearance);
}

describe("an observed change in the system setting", () => {
  it("with_sync_on_applies_the_light_theme_and_reports_it_exactly_once", () => {
    given({ themeSync: true, lightThemeId: "paper", darkThemeId: "tervin-dark" }, "dark");
    expect(inForce()).toBe("tervin-dark");

    useWorkspace.getState().observeSystemAppearance("light");

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe("paper");
    // Once, and `false` — the light half of the pair is a light theme, so a program
    // that enabled DEC 2031 is told the background went light.
    expect(reported).toEqual([false]);
  });

  it("with_sync_off_applies_nothing_and_reports_nothing", () => {
    given({ themeSync: false, themeId: "tervin-dark", lightThemeId: "paper" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");

    // The observation is still recorded: Settings shows what Tervin saw whether or not
    // it acted on it, and a sync toggle switched on later needs it already known.
    expect(useWorkspace.getState().systemAppearance).toBe("light");
    // What must not have happened.
    expect(inForce()).toBe("tervin-dark");
    expect(reported).toEqual([]);
  });

  it("that_repeats_the_last_one_is_not_reported_again", () => {
    given({ themeSync: true, lightThemeId: "paper" }, "dark");

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("light");

    // Programs redraw on this report. macOS emits its appearance notification more than
    // once per switch, and three redraws for one change is a visible flicker.
    expect(reported).toEqual([false]);
  });

  it("never_overwrites_the_theme_the_user_picked_by_hand", () => {
    given(
      { themeSync: true, themeId: "ember", lightThemeId: "paper", darkThemeId: "carbon" },
      "dark",
    );

    useWorkspace.getState().observeSystemAppearance("light");
    useWorkspace.getState().observeSystemAppearance("dark");
    expect(inForce()).toBe("carbon");

    // The field is still `ember` after two switches, which is the whole reason the
    // effective theme is computed rather than stored: turning sync off has to give back
    // the theme the user chose, not whichever half the system last happened to be on.
    expect(useWorkspace.getState().appearance.themeId).toBe("ember");
    useWorkspace.getState().setAppearance({ themeSync: false });
    expect(inForce()).toBe("ember");
  });

  it("is_not_written_to_the_settings_database", () => {
    given({ themeSync: true, lightThemeId: "paper" }, "dark");
    delete stored.appearance;

    useWorkspace.getState().observeSystemAppearance("light");

    // The record holds preferences; this is a fact about the machine, and it is asked
    // for again at every startup. Persisting it would mean a workspace opened on a
    // different display setting starting from a stale answer.
    expect(stored.appearance).toBeUndefined();
  });

  it("reports_what_the_theme_says_rather_than_what_the_system_said", () => {
    // A pair of two dark themes, which is a legitimate thing to want — a dimmer one at
    // night. The system going light must not report "light" to a program that is about
    // to be painted in a dark palette.
    given({ themeSync: true, lightThemeId: "nocturne", darkThemeId: "tervin-dark" }, "dark");
    expect(findTheme("nocturne").appearance).toBe("dark");

    useWorkspace.getState().observeSystemAppearance("light");

    expect(inForce()).toBe("nocturne");
    // `true` — still dark. The system going light is not the fact a program asked to be
    // told about; the terminal's background is, and it is the theme that decides that.
    expect(reported).toEqual([true]);
  });
});

describe("the sync toggle itself", () => {
  it("switching_it_on_applies_the_pair_and_switching_it_off_restores_the_manual_theme", () => {
    given({ themeSync: false, themeId: "ember", lightThemeId: "paper" }, "light");

    useWorkspace.getState().setAppearance({ themeSync: true });
    expect(inForce()).toBe("paper");
    expect(reported).toEqual([false]);

    useWorkspace.getState().setAppearance({ themeSync: false });
    // Exactly what the user had, not whatever the system happened to be set to. This is
    // why `themeId` is never overwritten by sync.
    expect(inForce()).toBe("ember");
    expect(reported).toEqual([false, true]);
  });

  it("does_nothing_while_the_system_has_not_been_observed", () => {
    // The honesty half. A capability is upgraded by evidence, not by configuration: sync
    // switched on with nothing observed leaves the chosen theme exactly where it was,
    // rather than assuming dark because most themes are.
    given({ themeSync: false, themeId: "ember", lightThemeId: "paper" }, null);

    useWorkspace.getState().setAppearance({ themeSync: true });

    expect(inForce()).toBe("ember");
    // `true`, which is `ember` — the theme that was already in force. What matters is
    // that it is not `false`: sync switched on against an unobserved system did not
    // report a light workspace on the strength of a preference alone.
    expect(reported).toEqual([true]);
  });

  it("changing_the_half_that_is_not_in_force_does_not_change_what_is_on_screen", () => {
    given({ themeSync: true, lightThemeId: "paper", darkThemeId: "tervin-dark" }, "light");

    useWorkspace.getState().setAppearance({ darkThemeId: "carbon" });
    expect(inForce()).toBe("paper");

    useWorkspace.getState().setAppearance({ lightThemeId: "porcelain" });
    expect(inForce()).toBe("porcelain");

    // Both calls reported, and both reported `false`. `setAppearance` tells the host on
    // every write rather than only on a change — it predates this slice, it is how a
    // font-size change also reports — and what keeps that from reaching programs is the
    // host: `color_scheme_set` returns 0 without writing when the scheme has not moved,
    // which `crates/tervin-app/tests/system_color_scheme.rs` asserts. The claim being
    // made here is the one above it: editing the half you cannot see does not repaint.
    expect(reported).toEqual([false, false]);
  });
});

describe("startup", () => {
  it("asks_the_system_before_reporting_the_stored_theme", async () => {
    hostAppearance = () => Promise.resolve("light");
    stored.appearance = JSON.stringify({
      ...DEFAULT_APPEARANCE,
      themeSync: true,
      themeId: "tervin-dark",
      lightThemeId: "paper",
    });

    await useWorkspace.getState().loadAppearance();

    expect(useWorkspace.getState().systemAppearance).toBe("light");
    expect(inForce()).toBe("paper");
    // The ordering claim, and the reason the system is read first. Asking afterwards
    // would answer a program's DEC 2031 query with `tervin-dark` — the theme the user
    // goes back to when sync is off, not the one on screen — for one whole startup.
    expect(reported).toEqual([false]);
  });

  it("a_host_that_cannot_answer_leaves_the_chosen_theme_in_force", async () => {
    hostAppearance = () => Promise.reject(new Error("the window theme is not available"));
    stored.appearance = JSON.stringify({
      ...DEFAULT_APPEARANCE,
      themeSync: true,
      themeId: "ember",
      lightThemeId: "paper",
    });

    await useWorkspace.getState().loadAppearance();

    // Recorded as unreadable rather than left null or rounded to a guess: Settings tells
    // the user this machine cannot be followed instead of showing a switch that would
    // never move.
    expect(useWorkspace.getState().systemAppearance).toBe("unreadable");
    expect(inForce()).toBe("ember");
    expect(reported).toEqual([true]);
  });

  it("a_host_that_cannot_answer_does_not_cost_the_rest_of_the_record", async () => {
    hostAppearance = () => Promise.reject(new Error("no"));
    stored.appearance = JSON.stringify({ ...DEFAULT_APPEARANCE, fontSize: 17 });

    await useWorkspace.getState().loadAppearance();

    // The two are read in separate `try` blocks for this reason. One failing IPC call
    // must not take a font size, a clipboard answer and a saved column width with it.
    expect(useWorkspace.getState().appearance.fontSize).toBe(17);
  });

  it("a_fresh_profile_starts_on_the_pair_the_defaults_name", () => {
    expect(DEFAULT_APPEARANCE.themeSync).toBe(false);
    expect(DEFAULT_APPEARANCE.darkThemeId).toBe(DEFAULT_THEME_ID);
    expect(DEFAULT_APPEARANCE.lightThemeId).toBe(DEFAULT_LIGHT_THEME_ID);
    // Both halves have to resolve to a theme that is actually the way round it claims,
    // or the first observed change would paint a dark workspace on a light system.
    expect(findTheme(DEFAULT_APPEARANCE.darkThemeId).appearance).toBe("dark");
    expect(findTheme(DEFAULT_APPEARANCE.lightThemeId).appearance).toBe("light");
  });

  it("an_older_stored_record_picks_up_the_defaults_rather_than_arriving_half_formed", async () => {
    // What a workspace written before this slice holds: no `themeSync`, no pair. The
    // spread in `loadAppearance` is what fills them in, and without it `activeThemeId`
    // would resolve `undefined` and `findTheme` would fall back silently.
    stored.appearance = JSON.stringify({ themeId: "ember", fontSize: 15 });

    await useWorkspace.getState().loadAppearance();

    const a = useWorkspace.getState().appearance;
    expect(a.themeSync).toBe(false);
    expect(a.lightThemeId).toBe(DEFAULT_LIGHT_THEME_ID);
    expect(a.darkThemeId).toBe(DEFAULT_THEME_ID);
    expect(inForce()).toBe("ember");
  });
});
