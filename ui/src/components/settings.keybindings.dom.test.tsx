/**
 * @vitest-environment jsdom
 *
 * The keybinding editor, driven the way a person drives it.
 *
 * Every claim here is made against the whole mounted workspace rather than against
 * `SettingsPanel` on its own, and that is the point of the file. The editor's hard
 * part is not the list: it is that recording a chord means pressing keys the
 * application is still listening for. `App` registers one capture-phase handler on
 * `window`, Settings is an overlay, and `Keymap.resolve` falls back to the global
 * bindings from any context — so a recorder mounted without that handler present
 * would pass a test that the shipped product fails on its first keystroke.
 *
 * So the panel is opened through the store, the section is clicked, and the chords are
 * dispatched at `document.body`, which is where a keypress lands when no pane and no
 * text field has focus.
 *
 * The settings database is the only thing stubbed — `settingsSet` records what was
 * written, `settingsGet` answers from a map, the same two stubs
 * `keybindings.store.test.ts` uses. The reset tests are what need them. A reset that
 * wrote today's default instead of deleting the entry would leave the screen looking
 * right and the database wrong, so the payload is read rather than inferred from the
 * store, and an override is seeded the way a returning profile has one: read back at
 * startup.
 *
 * What this does not prove: that any of it survives the process ending. That is
 * `tests/e2e/persistence.e2e.ts`'s claim, made against a real restarted process.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { formatChord } from "../lib/keymap";

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** What the settings database answers with, by key. Empty means a fresh profile. */
let stored: Record<string, string>;

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
});

beforeEach(() => {
  saved = [];
  stored = {};
  // Only the settings key-value store. Everything else behind the IPC boundary stays
  // absent, which is the harness's own arrangement and is a real state rather than a
  // fake of one.
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
  resetWorkspace();
});

/** The most recent value written under a settings key, or undefined if nothing was. */
function written(key: string): string | undefined {
  return saved.filter(([k]) => k === key).at(-1)?.[1];
}

// `App` puts its keydown listener on `window`, so an instance left mounted would
// answer the next test's keys — and a recorder left open would swallow them.
afterEach(cleanup);

/** Open the workspace with Settings showing the keyboard editor, as a user would. */
async function keyboardSection(): Promise<RenderResult> {
  const view = await mountApp();
  act(() => {
    useWorkspace.getState().setSettings(true);
  });
  fireEvent.click(view.getByTestId("settings-nav-keys"));
  return view;
}

/** Start recording the chord for an action. */
function record(view: RenderResult, id: string): void {
  fireEvent.click(view.getByTestId(`keybinding-record-${id}`));
}

/**
 * The user's stored changes.
 *
 * Read rather than asserted against a whole object, because most of these tests care
 * whether one id is present at all — an override that has not been stored is an
 * absent key, not a key holding the old chord.
 */
function overrides(): Record<string, string | null> {
  return useWorkspace.getState().keybindings;
}

describe("recording a chord in Settings", () => {
  it("rebinding_the_palette_moves_it", async () => {
    const view = await keyboardSection();

    record(view, "palette.open");
    pressKey(document.body, "k", { meta: true, shift: true });

    expect(overrides()["palette.open"]).toBe("mod+shift+k");
    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("mod+shift+k"),
    );

    fireEvent.click(view.getByTestId("settings-close-button"));

    // The chord it used to answer now reaches nothing: no global binding matches it
    // outside a pane, which is what "moved" has to mean for the move to be real.
    pressKey(document.body, "k", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(false);

    pressKey(document.body, "k", { meta: true, shift: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("recording_a_chord_does_not_run_the_action_it_is_recording", async () => {
    const view = await keyboardSection();

    // The control, and the reason it is pressed with Settings already open: this is
    // the exact situation the recording has to survive. An overlay is up, and the
    // window handler answers the chord from the global bindings anyway.
    const before = Object.keys(useWorkspace.getState().panes).length;
    pressKey(document.body, "t", { meta: true });
    expect(Object.keys(useWorkspace.getState().panes).length).toBe(before + 1);

    const opened = Object.keys(useWorkspace.getState().panes).length;
    record(view, "pane.new");
    pressKey(document.body, "t", { meta: true });

    expect(Object.keys(useWorkspace.getState().panes).length).toBe(opened);
    // And it was read as a name rather than merely swallowed, which is the other half:
    // a handler that dropped every key while recording would pass the count above.
    expect(overrides()["pane.new"]).toBe("mod+t");
    expect(view.getByTestId("keybinding-record-pane.new").textContent).toBe("Record");
  });

  it("a_chord_already_taken_names_the_action_that_has_it", async () => {
    const view = await keyboardSection();

    // Command-J is Jump to a directory, in the same scope as the palette.
    record(view, "palette.open");
    pressKey(document.body, "j", { meta: true });

    // Read from the conflict block rather than from the page: the row for Jump to a
    // directory is on screen anyway, so a whole-document search would pass without
    // the question ever having been asked.
    const conflict = view.getByTestId("keybinding-conflict");
    expect(conflict.textContent).toContain("Jump to a directory");
    expect(conflict.textContent).toContain(formatChord("mod+j"));

    // Nothing is stored while the question is open, and the row still shows what it
    // had. A conflict resolved by writing it anyway would be the silent one.
    expect("palette.open" in overrides()).toBe(false);
    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("mod+k"),
    );

    const writesBefore = saved.length;
    fireEvent.click(view.getByTestId("keybinding-conflict-take"));

    expect(overrides()["palette.open"]).toBe("mod+j");
    // The loser is unbound rather than left holding the chord: two bindings on one
    // chord in one scope resolve by list order, which a user cannot see.
    expect(overrides()["directory.jump"]).toBeNull();
    expect(view.getByTestId("keybinding-chord-directory.jump").textContent).toBe(
      "Not bound",
    );

    // One write, and the reason is the sentence the dialog just made: the move and the
    // unbinding are one decision. Issued as two, each serialising the whole map, they
    // reach `settings_set` on separate blocking tasks and land in whichever order the
    // pool gives them — and the first-issued map still has Jump to a directory on ⌘J.
    // Landing last, it stores both actions on one chord in one scope, which nothing
    // surfaces at load: after a relaunch the collision resolves by table order and one
    // of the two is silently dead.
    expect(saved.length - writesBefore).toBe(1);
    expect(written("keybindings")).toBe(
      '{"palette.open":"mod+j","directory.jump":null}',
    );
  });

  it("a_chord_the_terminal_needs_says_what_it_takes", async () => {
    const view = await keyboardSection();

    record(view, "palette.open");
    pressKey(document.body, "w", { ctrl: true });

    const note = view.getByTestId("keybinding-note");
    expect(note.textContent).toContain("deletes the word before the cursor");
    expect(note.textContent).toContain("takes that from the terminal");

    // Told, not stopped. `ARCHITECTURE.md`'s constraint is that a user must not take a
    // key the terminal needs *without being told what they are taking* — so the chord
    // commits, and a build that refused it here would be failing the constraint in the
    // other direction, by making the warning a gate it was never meant to be.
    expect(overrides()["palette.open"]).toBe("ctrl+w");
    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("ctrl+w"),
    );
  });

  it("a_chord_with_no_modifier_is_refused_in_words", async () => {
    const view = await keyboardSection();

    record(view, "palette.open");
    pressKey(document.body, "q");

    const note = view.getByTestId("keybinding-note");
    expect(note.textContent).toContain("no modifier is ordinary typing");
    expect(note.textContent).toContain("Add Command, Control, or Option");

    expect("palette.open" in overrides()).toBe(false);
    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("mod+k"),
    );

    // The refusal is a sentence and not a dead control: the button that was just
    // declined is still live, and pressing a chord that is allowed still works.
    const button = view.getByTestId("keybinding-record-palette.open") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    record(view, "palette.open");
    pressKey(document.body, "q", { meta: true, alt: true });
    expect(overrides()["palette.open"]).toBe("mod+alt+q");
  });

  it("a_bare_letter_is_refused_in_the_overlay_scope_too_because_an_overlay_has_a_field_in_it", async () => {
    // The scope was exempt from the rule entirely, on the grounds that an overlay holds
    // the keyboard already. It does — but `keyContextFor` answers `overlay` for a
    // keystroke aimed at the overlay's *own* search field as much as for one aimed past
    // it, so `q` on Close overlay was accepted with no note and then shut the palette
    // instead of typing a letter into its filter. The one scope where a bare chord is
    // supposedly harmless is the one where every surface in it is a box you type into.
    const view = await keyboardSection();

    record(view, "overlay.close");
    pressKey(document.body, "q");

    const note = view.getByTestId("keybinding-note");
    expect(note.textContent).toContain("no modifier is ordinary typing");
    expect(note.textContent).toContain("an overlay is a field with a list under it");
    expect("overlay.close" in overrides()).toBe(false);
    expect(view.getByTestId("keybinding-chord-overlay.close").textContent).toBe(
      formatChord("escape"),
    );

    // Escape keeps its own default, which is the line the rule has to stay on: a named
    // key is not a character, and refusing it would refuse the binding that ships.
    record(view, "overlay.close");
    pressKey(document.body, "Escape", { shift: true });
    expect(overrides()["overlay.close"]).toBe("shift+escape");
  });
});

describe("resetting a binding", () => {
  it("resetting_a_row_removes_the_stored_override_rather_than_writing_the_default", async () => {
    const view = await keyboardSection();

    record(view, "palette.open");
    pressKey(document.body, "k", { meta: true, shift: true });
    record(view, "pane.new");
    pressKey(document.body, "y", { meta: true, shift: true });
    expect(written("keybindings")).toBe(
      '{"palette.open":"mod+shift+k","pane.new":"mod+shift+y"}',
    );

    fireEvent.click(view.getByTestId("keybinding-reset-palette.open"));

    // The claim this whole slice exists for. `{"palette.open":"mod+k"}` would look
    // identical on screen and would pin this user to today's chord for good — the
    // merge cannot tell a stored default from a chosen one, so the action would stop
    // following a default that changes later. The entry has to be gone.
    expect("palette.open" in overrides()).toBe(false);
    expect(written("keybindings")).toBe('{"pane.new":"mod+shift+y"}');
    // The neighbour is untouched, which is what makes the assertion above about this
    // row rather than about the write happening at all.
    expect(overrides()["pane.new"]).toBe("mod+shift+y");

    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("mod+k"),
    );
    // Nothing left to undo, so no control offering to: the row reads exactly like the
    // thirty-nine nobody has touched.
    expect(view.queryByTestId("keybinding-reset-palette.open")).toBeNull();

    fireEvent.click(view.getByTestId("keybinding-reset-pane.new"));
    expect(overrides()).toEqual({});
    expect(written("keybindings")).toBe("{}");

    // And the default is in force, not merely printed. A reset that updated the list
    // and left the keymap holding the old chord would pass every assertion above.
    fireEvent.click(view.getByTestId("settings-close-button"));
    pressKey(document.body, "k", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("resetting_everything_leaves_nothing_stored", async () => {
    // A set with all three shapes in it: a rebound action, one deliberately unbound,
    // and one naming an action this version does not have.
    stored.keybindings =
      '{"palette.open":"mod+shift+k","search.open":null,"pane.teleport":"mod+9"}';
    const view = await keyboardSection();

    expect(view.getByTestId("keybindings-reset-all").parentElement?.textContent).toContain(
      "3 stored changes",
    );

    // The confirmation is a gate rather than a decoration: answering it the other way
    // has to leave the three exactly where they were.
    fireEvent.click(view.getByTestId("keybindings-reset-all"));
    fireEvent.click(view.getByTestId("keybindings-reset-all-cancel"));
    expect(Object.keys(overrides())).toHaveLength(3);
    expect(written("keybindings")).toBeUndefined();

    fireEvent.click(view.getByTestId("keybindings-reset-all"));
    fireEvent.click(view.getByTestId("keybindings-reset-all-confirm"));

    expect(overrides()).toEqual({});
    expect(written("keybindings")).toBe("{}");

    // Every shape went, including the one no row in the four groups could show.
    expect(view.getByTestId("keybinding-chord-palette.open").textContent).toBe(
      formatChord("mod+k"),
    );
    expect(view.getByTestId("keybinding-chord-search.open").textContent).toBe(
      formatChord("mod+f"),
    );
    expect(view.queryByTestId("keybinding-orphan-pane.teleport")).toBeNull();
    // The control goes with them rather than staying on as something to press that
    // would write the empty set it just wrote.
    expect(view.queryByTestId("keybindings-reset-all")).toBeNull();

    fireEvent.click(view.getByTestId("settings-close-button"));
    pressKey(document.body, "k", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("an_override_for_an_action_that_no_longer_exists_can_be_seen_and_removed", async () => {
    // What an upgrade leaves behind when an action is renamed or dropped. `Keymap` has
    // nothing to bind it to, so without a row of its own it would sit in the settings
    // database forever with no way to see it and no way to remove it.
    stored.keybindings = '{"pane.teleport":"mod+9"}';
    const view = await keyboardSection();

    const row = view.getByTestId("keybinding-orphan-pane.teleport");
    expect(row.textContent).toContain("pane.teleport");
    expect(row.textContent).toContain(formatChord("mod+9"));

    // Named, and not smuggled into the list of real bindings: a row among the working
    // ones would be claiming a shortcut that does nothing.
    expect(view.queryByTestId("keybinding-chord-pane.teleport")).toBeNull();

    fireEvent.click(view.getByTestId("keybinding-orphan-remove-pane.teleport"));

    expect(overrides()).toEqual({});
    expect(written("keybindings")).toBe("{}");
    expect(view.queryByTestId("keybinding-orphan-pane.teleport")).toBeNull();
  });

  it("the_short_list_in_about_names_the_same_chords_the_editor_does", async () => {
    // About carries a handful of shortcuts as a quick reference, and it carried them as
    // literals: three of the seven were wrong before anything could be rebound — ⌘I for
    // the inspector, which is ⌘B, ⌘B for the activity rail, which is ⇧⌘B, and ⇧⌘F for
    // search, which is ⌘F. A second table of chords maintained by hand is the defect,
    // not those three rows, so the ids are the list and the keymap fills it in.
    stored.keybindings = '{"inspector.toggle":"mod+shift+j"}';
    const view = await mountApp();
    act(() => {
      useWorkspace.getState().setSettings(true);
    });
    fireEvent.click(view.getByTestId("settings-nav-about"));

    const about = view.getByTestId("settings-nav-about").parentElement!.parentElement!;
    expect(about.textContent).toContain(formatChord("mod+shift+j"));
    // The label comes from the same binding, so the pair cannot drift apart either.
    expect(about.textContent).toContain("Toggle context inspector");
    // And the label this row carried while ⌘B switched the workspace to Agents — the
    // honest label for the chord as it was then — is gone with the behaviour.
    expect(about.textContent).not.toContain("Toggle Agents surface");
    // ⌘I was the literal, and it is bound to nothing at all.
    expect(about.textContent).not.toContain(formatChord("mod+i"));
  });
});
