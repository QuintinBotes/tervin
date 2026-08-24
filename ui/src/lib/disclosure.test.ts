/**
 * @vitest-environment jsdom
 *
 * The disclosure level: what a stored row means, and what survives a restart.
 *
 * Two claims, and the second is the one this slice exists to make true. The level is
 * chosen once — onboarding's third step asks for it, Settings changes it — and it is
 * read on every launch afterwards. A level that is not stored is a question the user is
 * asked twice; a stored value that is quietly replaced with the default is worse, since
 * nothing on screen says the answer went away.
 *
 * The settings database is the only thing stubbed, and it is stubbed the way
 * `keybindings.store.test.ts` stubs it: `settingsSet` writes into a map and
 * `settingsGet` reads back out of the same one, so a round trip here is a real round
 * trip through the same two calls the app makes, with SQLite standing in as a
 * `Record<string, string>`. Whether the row survives the process ending is a claim
 * about SQLite, which has no backend in this lane at all.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import * as api from "./api";
import { useWorkspace } from "./store";
import {
  DEFAULT_DISCLOSURE,
  DISCLOSURE_KEY,
  DISCLOSURE_LEVELS,
  disclosureRailLabel,
  isDisclosureLevel,
  parseDisclosure,
} from "./disclosure";

/** The settings table, as one map both calls agree about. */
let stored: Record<string, string>;

beforeEach(() => {
  stored = {};
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    stored[key] = value;
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
  // `loadAppearance` also reads the system appearance, the theme list and half a dozen
  // other rows. Only the first would otherwise reach a Tauri command that is not there.
  vi.spyOn(api, "systemAppearance").mockResolvedValue("dark");
  useWorkspace.setState({ disclosure: DEFAULT_DISCLOSURE, notices: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reading a stored level", () => {
  it("an_unreadable_disclosure_level_lands_on_standard_and_says_so", async () => {
    // `bypass` is the value worth testing rather than a random string, and it is the
    // one most likely to be typed into this row by hand: the design assets keep asking
    // for a fourth mode that removes confirmations, and the product refuses it. A row
    // holding it must not be read as "the nearest thing we do have".
    stored[DISCLOSURE_KEY] = "bypass";

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    const s = useWorkspace.getState();
    expect(s.disclosure).toBe("standard");
    // One sentence, on the rail, naming the value that was refused — not a silent
    // default. And it says outright that no level does what `bypass` asks for, because
    // being put on Standard is not an answer to the question that value was asking.
    const notices = s.notices.filter((n) => n.includes("disclosure level"));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("bypass");
    expect(notices[0]).toContain("Standard is in force");
    expect(notices[0]).toContain("no level that removes a safety confirmation");
  });

  it("a_stored_level_nobody_recognises_is_named_rather_than_summarised", () => {
    // Garbage rather than a near-miss: a truncated write, or a row from a build that
    // stored something else here. The value is quoted back so the user can recognise
    // what they are looking at in `sqlite3`, and it is capped so a corrupt row holding
    // a megabyte cannot put a megabyte on the notice rail.
    const long = "x".repeat(4096);
    const { level, refused } = parseDisclosure(long);

    expect(level).toBe(DEFAULT_DISCLOSURE);
    expect(refused).not.toBeNull();
    expect(refused!.length).toBeLessThan(300);
    expect(refused).toContain("…");
    // The bypass clause belongs only to the value that asked for it.
    expect(refused).not.toContain("no level that removes a safety confirmation");
  });

  it("a_profile_that_has_never_chosen_a_level_is_not_told_anything", () => {
    // An absent row is not a failure — it is a profile that was never asked — and a
    // notice about it at every launch would be the rail saying something about nothing.
    expect(parseDisclosure(null)).toEqual({ level: "standard", refused: null });
  });

  it("a_hand_edited_row_with_whitespace_is_read_rather_than_refused", () => {
    // This row can be edited in `sqlite3`, and a trailing newline is a typo rather than
    // a different answer. Refusing it would report a level the user did choose as one
    // Tervin does not have.
    expect(parseDisclosure(" expert\n")).toEqual({ level: "expert", refused: null });
  });

  it("every_level_the_picker_offers_reads_back_as_itself", () => {
    // The picker maps over `DISCLOSURE_LEVELS` and the store writes the bare word, so a
    // level added to that list without a parser that knows it would appear as a button
    // that puts the workspace on Standard at the next launch.
    for (const level of DISCLOSURE_LEVELS) {
      expect(isDisclosureLevel(level)).toBe(true);
      expect(parseDisclosure(level)).toEqual({ level, refused: null });
    }
  });
});

describe("storing a chosen level", () => {
  it("a_level_chosen_in_settings_is_still_in_force_after_a_restart", async () => {
    await act(async () => {
      useWorkspace.getState().setDisclosure("guided");
    });
    expect(useWorkspace.getState().disclosure).toBe("guided");
    // The bare word, so a row read in `sqlite3` is legible and `parseDisclosure` reads
    // exactly what was written.
    expect(stored[DISCLOSURE_KEY]).toBe("guided");

    // The restart: the store forgets, and startup reads the same table back. Nothing
    // else is reset, because nothing else is the claim.
    useWorkspace.setState({ disclosure: DEFAULT_DISCLOSURE, notices: [] });
    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    const s = useWorkspace.getState();
    expect(s.disclosure).toBe("guided");
    expect(disclosureRailLabel(s.disclosure)).toBe("Guided mode");
    // A level that was read back correctly says nothing. The notice rail is for what
    // Tervin could not do.
    expect(s.notices).toEqual([]);
  });

  it("a_settings_write_that_fails_leaves_the_chosen_level_on_screen", async () => {
    // The choice is in force in the store before the write is attempted, and a refused
    // write costs the memory of it after a restart rather than the choice itself —
    // which is the same bargain every other settings write in this store makes.
    vi.spyOn(api, "settingsSet").mockRejectedValue(new Error("database is locked"));

    await act(async () => {
      useWorkspace.getState().setDisclosure("expert");
    });

    expect(useWorkspace.getState().disclosure).toBe("expert");
  });
});
