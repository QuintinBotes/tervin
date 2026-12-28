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
import { useWorkspace, type Pane } from "./store";
import { keymapFor } from "./keymap";
import { mergeLikeTheHost } from "../settingsrows.harness";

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
  mergeLikeTheHost();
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
    // History has now moved three times: `mod+5` until Debug and Tasks went into the nav
    // ahead of it, `mod+7` until the redesign put Agents and the Ledger at the front,
    // `mod+8` until the v3 shell numbered twelve surfaces, and `mod+shift+8` now. That it
    // has moved three times is the point: a user who had already moved History to ⇧⌘7
    // must keep ⇧⌘7 through all of them, and must *not* acquire the new default as well.
    // An override is a replacement, and a merge that added the new default beside the old
    // override would leave the surface on two chords, one of which the user never asked
    // for.
    stored.keybindings = '{"surface.history":"mod+shift+7"}';

    await mountApp();
    expect(useWorkspace.getState().keybindings).toEqual({
      "surface.history": "mod+shift+7",
    });

    const rebound = pressKey(document.body, "7", { meta: true, shift: true });
    expect(useWorkspace.getState().surface).toBe("history");
    expect(rebound.reachedTarget).toBe(false);

    // Back to a surface that is not History, so the next press has somewhere to move
    // from and cannot pass by having changed nothing.
    act(() => {
      useWorkspace.getState().setSurface("terminal");
    });

    const movedDefault = pressKey(document.body, "8", { meta: true, shift: true });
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

/** The pane fields a tab needs to exist; everything else is optional. */
function barePane(id: string): Pane {
  return {
    id,
    title: "Shell",
    cwd: "/tmp",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** A second tab beside the one the app opened with, with the first left active. */
async function secondTab(): Promise<void> {
  await act(async () => {
    const s = useWorkspace.getState();
    const tabId = s.addTab();
    s.addPane(barePane(`pane-${tabId}`), tabId);
    s.setActiveTab(s.tabs[0]!.id);
  });
}

/** Where a keystroke in a pane lands: xterm reads the terminal's input from it. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to test against");
  return input;
}

describe("a default that moves under a chord somebody chose", () => {
  it("a_stored_override_of_a_moved_action_is_kept", async () => {
    // Spec 051 moved Move tab later from ⌥⌘→ to ⌃⇧⌘→ and gave ⌥⌘→ to Focus pane right, and
    // moved ⌘T from New pane to New tab. This person had set Move tab later on ⌥⌘→ and New
    // pane on ⌘T themselves, so the new table puts a default on each of their chords. Their
    // choice answers: a chord that changed meaning under someone who chose it is a
    // keystroke doing something they never asked for.
    stored.keybindings = '{"tab.move.next":"mod+alt+right","pane.new":"mod+t"}';
    const { container } = await mountApp();
    await secondTab();
    await secondTab();
    const input = paneInput(container);
    const [a, b, c] = useWorkspace.getState().tabs.map((t) => t.id);

    // Their Move tab later, not Focus pane right.
    expect(pressKey(input, "ArrowRight", { meta: true, alt: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([b, a, c]);

    // An override replaces a default rather than joining it: the new default chord does not
    // move the tab as well, and reaches the program because nothing else holds it.
    expect(
      pressKey(input, "ArrowRight", { meta: true, ctrl: true, shift: true }).reachedTarget,
    ).toBe(true);
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([b, a, c]);

    // Their New pane, not New tab: a pane in the tab that is open.
    const panes = Object.keys(useWorkspace.getState().panes).length;
    expect(pressKey(input, "t", { meta: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().tabs).toHaveLength(3);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(panes + 1);

    // And the collisions are still reported rather than hidden by the rule that settled
    // them, so the recorder in Settings names the rival as it would for any other.
    const ids = keymapFor(useWorkspace.getState().keybindings)
      .conflicts()
      .map((c) => c.ids.sort());
    expect(ids).toEqual(
      expect.arrayContaining([
        ["pane.focus.right", "tab.move.next"],
        ["pane.new", "tab.new"],
      ]),
    );
  });
});

describe("two-chord sequences at the window handler", () => {
  const sequence = JSON.stringify([
    { id: "c-seq", action: "palette.open", keys: "mod+y mod+p", when: "global" },
  ]);

  it("a_stored_sequence_dispatches_after_both_chords_and_the_held_prefix_is_visible", async () => {
    stored["keybindings.custom"] = sequence;
    const { container } = await mountApp();

    const first = pressKey(document.body, "y", { meta: true });
    // Consumed on the possibility of a sequence, and nothing has fired yet.
    expect(first.reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    // The wait is on screen, not a silent half-second: the focused pane's header holds
    // the prefix.
    expect(useWorkspace.getState().pendingKeyPrefix).toBe("mod+y");
    const held = container.querySelector('[data-testid="pane-head-key-prefix"]');
    expect(held?.textContent).toContain("pending");

    const second = pressKey(document.body, "p", { meta: true });
    expect(second.reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    // Settled, so the header's mark is gone with it.
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();
    expect(container.querySelector('[data-testid="pane-head-key-prefix"]')).toBeNull();
  });

  it("the_second_key_of_a_broken_sequence_reaches_the_terminal", async () => {
    // The load-bearing invariant, on the key most at risk of being swallowed: the
    // prefix consumed a keystroke, and the key that completes nothing must not be
    // consumed as well.
    stored["keybindings.custom"] = sequence;
    const { container } = await mountApp();
    const input = paneInput(container);

    expect(pressKey(input, "y", { meta: true }).reachedTarget).toBe(false);
    const broken = pressKey(input, "x", { meta: true });
    expect(broken.reachedTarget).toBe(true);
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("escape_lets_go_of_a_pending_prefix_and_is_consumed_doing_it", async () => {
    stored["keybindings.custom"] = sequence;
    const { container } = await mountApp();
    const input = paneInput(container);

    expect(pressKey(input, "y", { meta: true }).reachedTarget).toBe(false);
    // The cancel is consumed: an Escape that also reached the pane would be a
    // keystroke nobody meant to type into whatever is running there.
    expect(pressKey(input, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();

    // With nothing pending, Escape is the shell's again.
    expect(pressKey(input, "Escape").reachedTarget).toBe(true);
  });

  it("holding_the_prefix_chord_past_the_repeat_delay_does_not_spend_it", async () => {
    // A press held for half a second is a normal deliberate one, and past the OS
    // repeat delay it arrives as several keydowns rather than one. Read as second
    // chords they settle the sequence against itself, and the `p` that follows then
    // fires nothing — a binding that works when typed briskly and not when typed
    // carefully, which reads as the binding being broken.
    stored["keybindings.custom"] = sequence;
    const { container } = await mountApp();
    const input = paneInput(container);

    expect(pressKey(input, "y", { meta: true }).reachedTarget).toBe(false);
    for (let held = 0; held < 3; held++) {
      // Consumed, not merely ignored: the first press of this key was consumed, and a
      // repeat that reached the pane would type a chord the window had already taken.
      // With `ctrl+a` as the prefix — readline's own start-of-line — that is a 0x01 in
      // the shell for every repeat the hand paid for.
      expect(pressKey(input, "y", { meta: true, repeat: true }).reachedTarget).toBe(false);
      expect(useWorkspace.getState().pendingKeyPrefix).toBe("mod+y");
    }

    expect(pressKey(input, "p", { meta: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();
  });

  it("a_repeat_of_a_different_key_still_settles_the_pending_prefix", async () => {
    // The guard above is about the prefix chord alone. A held key that is not it is a
    // second chord like any other — it completes the sequence or it breaks it and
    // reaches the program, and a guard reading every repeat as "still the first press"
    // would swallow a held key for as long as the prefix stood.
    stored["keybindings.custom"] = sequence;
    const { container } = await mountApp();
    const input = paneInput(container);

    expect(pressKey(input, "y", { meta: true }).reachedTarget).toBe(false);
    expect(pressKey(input, "x", { meta: true, repeat: true }).reachedTarget).toBe(true);
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();
  });

  it("a_modifier_pressed_between_the_two_chords_does_not_spend_the_prefix", async () => {
    // ⌘Y then ⌘P arrives as `y`, `Meta`, `p` when the hand re-presses Command between
    // them, which is how sequences are typed at normal speed.
    stored["keybindings.custom"] = sequence;
    await mountApp();

    pressKey(document.body, "y", { meta: true });
    pressKey(document.body, "Meta", { meta: true });
    expect(useWorkspace.getState().pendingKeyPrefix).toBe("mod+y");

    pressKey(document.body, "p", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });
});

describe("parameterized bindings at the window handler", () => {
  it("a_stored_parameterized_binding_goes_to_the_tab_it_names", async () => {
    stored["keybindings.custom"] = JSON.stringify([
      { id: "c-goto", action: "tab.goto", arg: "2", keys: "mod+alt+2", when: "global" },
    ]);
    await mountApp();
    await secondTab();

    const press = pressKey(document.body, "2", { meta: true, alt: true });
    expect(press.reachedTarget).toBe(false);
    const s = useWorkspace.getState();
    expect(s.activeTabId).toBe(s.tabs[1]!.id);
  });
});

describe("per-binding fall-through", () => {
  it("a_performable_binding_lets_the_key_through_when_the_tab_it_names_is_absent", async () => {
    stored["keybindings.custom"] = JSON.stringify([
      {
        id: "c-perf",
        action: "tab.goto",
        arg: "9",
        keys: "mod+alt+9",
        when: "global",
        performable: true,
      },
    ]);
    const { container } = await mountApp();
    const input = paneInput(container);

    const noticesBefore = useWorkspace.getState().notices.length;
    const press = pressKey(input, "9", { meta: true, alt: true });

    // The key visibly reached the program, and nothing is also said about it: a
    // notice claiming the chord did nothing would describe a keystroke the user
    // just watched land.
    expect(press.reachedTarget).toBe(true);
    expect(useWorkspace.getState().notices.length).toBe(noticesBefore);
    expect(useWorkspace.getState().activeTabId).toBe(useWorkspace.getState().tabs[0]!.id);
  });

  it("the_same_binding_without_the_flag_consumes_the_key_and_says_why", async () => {
    stored["keybindings.custom"] = JSON.stringify([
      { id: "c-stock", action: "tab.goto", arg: "9", keys: "mod+alt+9", when: "global" },
    ]);
    const { container } = await mountApp();
    const input = paneInput(container);

    const press = pressKey(input, "9", { meta: true, alt: true });
    expect(press.reachedTarget).toBe(false);
    expect(useWorkspace.getState().notices.at(-1) ?? "").toContain("No tab 9 to go to");
  });

  it("a_stock_no_op_still_consumes_its_chord_rather_than_leaking_it_to_the_pane", async () => {
    // The other half of the flag's meaning: nothing changed for the stock table. One
    // tab, so moving it later has nothing to do — and ⌃⇧⌘→ stays consumed, because a
    // bound chord that sometimes reached the shell would send an arrow into whatever
    // is running there.
    const { container } = await mountApp();
    const input = paneInput(container);

    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(
      pressKey(input, "ArrowRight", { meta: true, ctrl: true, shift: true }).reachedTarget,
    ).toBe(false);
  });
});

describe("loading user-authored bindings at startup", () => {
  it("a_row_this_build_cannot_read_is_left_out_and_the_readable_rows_are_kept", async () => {
    stored["keybindings.custom"] = JSON.stringify([
      { id: "good", action: "palette.open", keys: "mod+y mod+p", when: "global" },
      { id: 7, action: "tab.goto", keys: "mod+alt+2", when: "global" },
      { id: "bad-when", action: "tab.goto", keys: "mod+alt+2", when: "everywhere" },
      "not even an object",
    ]);

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    expect(useWorkspace.getState().customKeybindings.map((b) => b.id)).toEqual(["good"]);
  });

  it("a_write_that_is_not_a_list_leaves_the_authored_bindings_alone", async () => {
    stored["keybindings.custom"] = '{"id":"x"}';

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    expect(useWorkspace.getState().customKeybindings).toEqual([]);
  });

  it("adding_writes_the_whole_list_and_removing_writes_it_without_the_row", async () => {
    await act(async () => {
      useWorkspace.getState().addCustomKeybinding({
        id: "c9",
        action: "tab.goto",
        arg: "2",
        keys: "mod+alt+2",
        when: "global",
      });
    });
    expect(written("keybindings.custom")).toBe(
      '[{"id":"c9","action":"tab.goto","arg":"2","keys":"mod+alt+2","when":"global"}]',
    );

    await act(async () => {
      useWorkspace.getState().removeCustomKeybinding("c9");
    });
    expect(written("keybindings.custom")).toBe("[]");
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
    expect(moved.all().find((b) => b.id === "tab.new")?.keys).toBe("mod+t");
  });
});
