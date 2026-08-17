/**
 * @vitest-environment jsdom
 *
 * What gets written when a binding changes, and what a stored binding does at startup.
 *
 * `keymap.test.ts` proves the merge: an override replaces one binding and every other
 * default survives, including ones added after the override was stored. What it cannot
 * prove is that anything ever stores or loads one — until this slice, `App` built its
 * keymap with `new Keymap()` and the module's own header said bindings were persisted.
 * The two claims below are the ones that sentence was making.
 *
 * The settings database is the only thing stubbed, and it is stubbed the way
 * `app.clipboard.dom.test.tsx` already stubs it: `settingsSet` records, `settingsGet`
 * answers from a map. Everything else is real — the real store, the real `App`, the
 * real window key handler, the real `Keymap`. Whether the value survives the process
 * ending is a claim about SQLite, which has no backend in this lane at all; the desktop
 * lane under `tests/e2e` is where a relaunch happens.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import { useWorkspace } from "./store";
import { keymapFor } from "./keymap";

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** What the settings database answers with, by key. Empty means a fresh profile. */
let stored: Record<string, string>;

function backend(): void {
  saved = [];
  stored = {};

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
}

/** The most recent value written under a settings key, or undefined if nothing was. */
function written(key: string): string | undefined {
  return saved.filter(([k]) => k === key).at(-1)?.[1];
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; width is somebody else's claim.
  setWindowWidth(1400);
});

beforeEach(() => {
  backend();
  resetWorkspace();
});

// `App` registers its keydown listener on `window` with capture, so an instance left
// mounted would answer the next test's keys with the previous test's keymap.
afterEach(cleanup);

describe("writing a binding", () => {
  it("an_override_is_written_as_an_override_and_not_as_a_snapshot", async () => {
    await act(async () => {
      useWorkspace.getState().setKeybinding("palette.open", "mod+shift+k");
    });

    // Exactly the one action that changed. A snapshot of the merged table would also
    // pass an "is the palette on the right chord" test and would quietly stop this
    // user receiving every binding added afterwards, which is the failure that only
    // shows up months later in someone else's release.
    expect(written("keybindings")).toBe('{"palette.open":"mod+shift+k"}');
    expect(useWorkspace.getState().keybindings).toEqual({ "palette.open": "mod+shift+k" });
  });

  it("an_action_unbound_on_purpose_is_stored_as_null_rather_than_forgotten", async () => {
    await act(async () => {
      useWorkspace.getState().setKeybinding("palette.open", null);
    });

    // An absent override means "use the default", so forgetting the entry would hand
    // the chord straight back on the next launch. `null` is how the store says the
    // user took it away.
    expect(written("keybindings")).toBe('{"palette.open":null}');
  });
});

describe("loading bindings at startup", () => {
  it("a_stored_override_is_in_force_after_startup", async () => {
    stored.keybindings = '{"palette.open":"mod+shift+k"}';

    await mountApp();
    expect(useWorkspace.getState().keybindings).toEqual({ "palette.open": "mod+shift+k" });

    // The default chord first. It has to have moved, not merely acquired a second
    // spelling: a keymap built from the defaults would open the palette here, and the
    // key has to reach the program in the pane now that nothing claims it.
    const plain = pressKey(document.body, "k", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(plain.reachedTarget).toBe(true);

    const moved = pressKey(document.body, "k", { meta: true, shift: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(moved.reachedTarget).toBe(false);
  });

  it("a_rebound_surface_keeps_its_chord_when_the_default_moves_underneath_it", async () => {
    // The claim spec 21 rests its keyboard renumbering on, made real rather than argued.
    // History was `mod+5` until Debug and Tasks went into the nav ahead of it; the
    // default is now `mod+7`. A user who had already moved History to ⌘9 must keep ⌘9,
    // and must *not* acquire ⌘7 as well — an override is a replacement, and a merge that
    // added the new default beside the old override would leave the surface on two
    // chords, one of which the user never asked for.
    stored.keybindings = '{"surface.history":"mod+9"}';

    await mountApp();
    expect(useWorkspace.getState().keybindings).toEqual({ "surface.history": "mod+9" });

    const rebound = pressKey(document.body, "9", { meta: true });
    expect(useWorkspace.getState().surface).toBe("history");
    expect(rebound.reachedTarget).toBe(false);

    // Back to a surface that is not History, so the next press has somewhere to move
    // from and cannot pass by having changed nothing.
    act(() => {
      useWorkspace.getState().setSurface("terminal");
    });

    const movedDefault = pressKey(document.body, "7", { meta: true });
    expect(
      useWorkspace.getState().surface,
      "the new default reached History as well as the user's own chord",
    ).toBe("terminal");
    // And the keystroke went to the program, because nothing in the keymap claims it.
    expect(movedDefault.reachedTarget).toBe(true);
  });

  it("a_stored_value_that_is_not_a_chord_is_left_out_rather_than_handed_to_the_parser", async () => {
    // This file can be edited by hand, and an older build could have written a shape
    // this one does not read. A number reaching `parseChord` comes back null and sits
    // in `Keymap.invalid` looking like a chord the user mistyped.
    stored.keybindings = '{"palette.open":42,"search.open":null,"pane.new":"mod+shift+y"}';

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    expect(useWorkspace.getState().keybindings).toEqual({
      "search.open": null,
      "pane.new": "mod+shift+y",
    });
  });

  it("settings_that_are_not_an_object_at_all_leave_the_defaults_alone", async () => {
    stored.keybindings = '["palette.open","mod+shift+k"]';

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    // A truncated write, or a file someone edited into a list. Startup continues on
    // `DEFAULT_BINDINGS` rather than on half a keymap.
    expect(useWorkspace.getState().keybindings).toEqual({});
  });
});

describe("the keymap the overrides are compiled into", () => {
  it("equal_overrides_get_the_same_keymap_rather_than_a_fresh_one_per_reader", () => {
    // The palette, the status rail and the reference sheet each ask for the keymap,
    // and none of them is a child of the others. Recompiling forty chords per reader
    // per render is the cost this cache exists to avoid.
    const first = keymapFor({ "palette.open": "mod+shift+k" });
    expect(keymapFor({ "palette.open": "mod+shift+k" })).toBe(first);

    const moved = keymapFor({ "palette.open": "mod+shift+j" });
    expect(moved).not.toBe(first);
    expect(moved.all().find((b) => b.id === "palette.open")?.keys).toBe("mod+shift+j");
    // The rest of the table came along, which is the whole reason only overrides are
    // stored. Asserted on the keymap the app actually resolves against, not on the
    // merge in isolation.
    expect(moved.all().find((b) => b.id === "pane.new")?.keys).toBe("mod+t");
  });
});
