/**
 * @vitest-environment jsdom
 *
 * The keybinding editor, driven the way a person drives it.
 *
 * Every claim here is made against the whole mounted workspace rather than against
 * `SettingsSurface` on its own, and that is the point of the file. The editor's hard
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
import { act, cleanup, fireEvent, waitFor, within, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace, type Pane } from "../../lib/store";
import { DEFAULT_BINDINGS, PARAMETERIZED_ACTIONS, formatChord } from "../../lib/keymap";
import { mergeLikeTheHost } from "../../settingsrows.harness";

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
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  // What was written is what is read back, as the host's settings table answers.
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => written(key) ?? stored[key] ?? null);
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
    useWorkspace.getState().setSurface("settings");
  });
  // Settings is fetched when it is opened, so the first frame is the empty fallback.
  // The suite's 30-second deadline also allows that first fetch to finish under load.
  await view.findByTestId("settings-surface", {}, { timeout: 30_000 });
  fireEvent.click(view.getByTestId("settings-nav-keys"));
  return view;
}

/**
 * Choose an action in the composer, the way a reader chooses one.
 *
 * The picker is the stock `Select` rather than a native one since phase 2c, so a `change`
 * event on it names nothing: the field opens a listbox and a row is pressed. The row is
 * found by the name it announces, which is the name it draws, and that name is looked up
 * in the same two tables the component builds the list from rather than written here.
 */
async function chooseAction(view: RenderResult, id: string): Promise<void> {
  const name =
    PARAMETERIZED_ACTIONS.find((a) => a.id === id)?.name ??
    DEFAULT_BINDINGS.find((b) => b.id === id)!.label;
  fireEvent.click(within(view.getByTestId("keybinding-custom-action")).getByRole("combobox"));
  // Base UI commits a row on a click that follows a pointer press on the same row.
  const row = await view.findByRole("option", { name });
  fireEvent.pointerDown(row);
  fireEvent.click(row);
}

/**
 * Ask the composer for a two-chord sequence.
 *
 * The flag is Glow's `Toggle` since phase 2c, so the row carries the test id and the
 * switch inside it is what a press lands on. The claim is unchanged.
 */
function askForASequence(view: RenderResult): void {
  fireEvent.click(within(view.getByTestId("keybinding-custom-two")).getByRole("switch"));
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

    act(() => useWorkspace.getState().setSurface("terminal"));

    // The chord it used to answer now reaches nothing: no global binding matches it
    // outside a pane, which is what "moved" has to mean for the move to be real.
    pressKey(document.body, "k", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(false);

    pressKey(document.body, "k", { meta: true, shift: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("recording_a_chord_does_not_run_the_action_it_is_recording", async () => {
    const view = await keyboardSection();

    // The control, and the reason it is pressed from Settings: this is the exact
    // situation the recording has to survive. The editor is on screen and the window
    // handler answers the chord from the global bindings anyway. ⌘T takes the workspace
    // to the Terminal surface as well as opening a tab, which is what a live chord
    // doing its whole job looks like, and is why the editor has to be reopened before
    // the half this test is about.
    const before = Object.keys(useWorkspace.getState().panes).length;
    pressKey(document.body, "t", { meta: true });
    expect(Object.keys(useWorkspace.getState().panes).length).toBe(before + 1);
    expect(useWorkspace.getState().surface).toBe("terminal");

    act(() => useWorkspace.getState().setSurface("settings"));
    fireEvent.click(view.getByTestId("settings-nav-keys"));

    const opened = Object.keys(useWorkspace.getState().panes).length;
    record(view, "tab.new");
    pressKey(document.body, "t", { meta: true });

    expect(Object.keys(useWorkspace.getState().panes).length).toBe(opened);
    // The whole action, not just its pane: a handler that ran `tab.new` and swallowed
    // only the count would have moved the workspace off Settings, which is where the
    // editor being read is.
    expect(useWorkspace.getState().surface).toBe("settings");
    // And it was read as a name rather than merely swallowed, which is the other half:
    // a handler that dropped every key while recording would pass the count above.
    expect(overrides()["tab.new"]).toBe("mod+t");
    expect(view.getByTestId("keybinding-record-tab.new").textContent).toBe("Record");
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

    const writes = () => saved.filter(([key]) => key === "keybindings").length;
    const writesBefore = writes();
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
    await act(async () => {});
    expect(writes() - writesBefore).toBe(1);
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
    await act(async () => {});
    expect(written("keybindings")).toBe(
      '{"palette.open":"mod+shift+k","pane.new":"mod+shift+y"}',
    );

    fireEvent.click(view.getByTestId("keybinding-reset-palette.open"));

    // The claim this whole slice exists for. `{"palette.open":"mod+k"}` would look
    // identical on screen and would pin this user to today's chord for good — the
    // merge cannot tell a stored default from a chosen one, so the action would stop
    // following a default that changes later. The entry has to be gone.
    expect("palette.open" in overrides()).toBe(false);
    await waitFor(() => expect(written("keybindings")).toBe('{"pane.new":"mod+shift+y"}'));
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
    await waitFor(() => expect(written("keybindings")).toBe("{}"));

    // And the default is in force, not merely printed. A reset that updated the list
    // and left the keymap holding the old chord would pass every assertion above.
    act(() => useWorkspace.getState().setSurface("terminal"));
    pressKey(document.body, "p", { meta: true });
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
    await waitFor(() => expect(written("keybindings")).toBe("{}"));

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

    act(() => useWorkspace.getState().setSurface("terminal"));
    pressKey(document.body, "p", { meta: true });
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
    await waitFor(() => expect(written("keybindings")).toBe("{}"));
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
      useWorkspace.getState().setSurface("settings");
    });
    fireEvent.click(view.getByTestId("settings-nav-about"));

    // The group's own body, which is what `aria-controls` names. About is a group under
    // Advanced now rather than a page of its own, so the element the row reveals is the
    // one to read the chords back out of.
    const about = view
      .getByTestId("settings-surface")
      .querySelector("#settings-group-body-about")!;
    expect(about.textContent).toContain(formatChord("mod+shift+j"));
    // The label comes from the same binding, so the pair cannot drift apart either.
    expect(about.textContent).toContain("Pin the Agents panel");
    // And the label this row carried while ⌘B switched the workspace to Agents — the
    // honest label for the chord as it was then — is gone with the behaviour.
    expect(about.textContent).not.toContain("Toggle Agents surface");
    // ⌘I was the literal, and it is bound to nothing at all.
    expect(about.textContent).not.toContain(formatChord("mod+i"));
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
function secondTab(): void {
  act(() => {
    const s = useWorkspace.getState();
    const tabId = s.addTab();
    s.addPane(barePane(`pane-${tabId}`), tabId);
    s.setActiveTab(s.tabs[0]!.id);
  });
}

describe("commands not suggested (#972)", () => {
  it("lists_each_ignored_command_and_brings_one_back", async () => {
    stored["suggestions.ignored"] = '["git status","rm -rf build"]';
    const view = await keyboardSection();
    const list = await view.findByTestId("ignored-suggestions");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    fireEvent.click(within(list).getByRole("button", { name: "Suggest git status again" }));

    await waitFor(() => expect(written("suggestions.ignored")).toBe('["rm -rf build"]'));
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });
});

describe("bindings the user authors whole", () => {
  it("a_sequence_binding_recorded_in_settings_round_trips_to_dispatch", async () => {
    // The spec's own exit for sequences: Settings → stored → keymap → dispatch, with
    // nothing seeded — the sequence exists only because it was recorded here.
    const view = await keyboardSection();

    await chooseAction(view, "palette.open");
    askForASequence(view);
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "y", { meta: true });

    // The half-recorded sequence is on screen rather than a silent wait for a second
    // chord that the person may not know is expected.
    expect(view.getByTestId("keybinding-custom-recording").textContent).toContain(
      formatChord("mod+y"),
    );

    pressKey(document.body, "p", { meta: true });
    expect(view.getByTestId("keybinding-custom-keys").textContent).toBe(
      formatChord("mod+y mod+p"),
    );

    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    // Stored as one row carrying the sequence, under its own key: the stock overrides
    // are untouched.
    await act(async () => {});
    const rows = JSON.parse(written("keybindings.custom") ?? "[]") as {
      action: string;
      keys: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("palette.open");
    expect(rows[0]!.keys).toBe("mod+y mod+p");
    expect(written("keybindings")).toBeUndefined();

    // And in force: the first chord alone opens nothing, the pair opens the palette.
    act(() => useWorkspace.getState().setSurface("terminal"));
    pressKey(document.body, "y", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    pressKey(document.body, "p", { meta: true });
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("a_parameterized_binding_recorded_in_settings_goes_to_the_tab_it_names", async () => {
    // The spec's other exit: an argument-carrying binding, made in Settings, dispatched
    // by its chord.
    const view = await keyboardSection();
    secondTab();

    // "Go to a tab by its position" is the composer's opening selection; it needs its
    // argument and its chord. A letter chord, because the recorder reads the physical
    // key from `event.code` and the harness's `pressKey` only synthesises codes for
    // letters — which keys the recorder accepts is `keymap.test.ts`'s claim.
    fireEvent.change(view.getByTestId("keybinding-custom-arg"), { target: { value: "2" } });
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "g", { meta: true, alt: true });
    expect(view.getByTestId("keybinding-custom-keys").textContent).toBe(
      formatChord("mod+alt+g"),
    );

    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    await act(async () => {});
    const rows = JSON.parse(written("keybindings.custom") ?? "[]") as {
      id: string;
      action: string;
      arg: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("tab.goto");
    expect(rows[0]!.arg).toBe("2");
    // The row's label carries the argument, so the list reads as what each row does.
    expect(view.getByTestId(`keybinding-custom-${rows[0]!.id}`).textContent).toContain(
      "Go to tab 2",
    );

    act(() => useWorkspace.getState().setSurface("terminal"));
    pressKey(document.body, "g", { meta: true, alt: true });
    const s = useWorkspace.getState();
    expect(s.activeTabId).toBe(s.tabs[1]!.id);
  });

  it("an_argument_that_is_not_a_position_is_refused_in_words_and_nothing_is_stored", async () => {
    const view = await keyboardSection();

    fireEvent.change(view.getByTestId("keybinding-custom-arg"), { target: { value: "two" } });
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "g", { meta: true, alt: true });
    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    expect(view.getByTestId("keybinding-custom-note").textContent).toContain("whole number");
    expect(written("keybindings.custom")).toBeUndefined();
    expect(useWorkspace.getState().customKeybindings).toEqual([]);
  });

  it("a_send_text_argument_with_an_unknown_escape_is_refused_in_words_and_nothing_is_stored", async () => {
    // The same door as the tab position above, for the other parameterized action:
    // `parseSendText` enumerates its escapes, so `\q` is refused by name here rather
    // than stored and guessed at on every press for years.
    const view = await keyboardSection();

    await chooseAction(view, "terminal.sendText");
    fireEvent.change(view.getByTestId("keybinding-custom-arg"), {
      target: { value: "echo \\q" },
    });
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "g", { meta: true, alt: true });
    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    expect(view.getByTestId("keybinding-custom-note").textContent).toContain("\\q");
    expect(written("keybindings.custom")).toBeUndefined();
    expect(useWorkspace.getState().customKeybindings).toEqual([]);
  });

  it("keys_another_binding_holds_are_refused_and_the_rival_is_named", async () => {
    const view = await keyboardSection();

    await chooseAction(view, "explorer.toggle");
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    // ⌘P, which `palette.open.previous` holds globally. It has been ⌘K and it is not
    // again: ⌘K is `palette.open` globally *and* `terminal.clear` in a pane, and a
    // global binding on the same chord as a pane-scoped one is shadowing rather than a
    // clash, so a custom binding on ⌘K would collide with the palette and the question
    // would be about the wrong one of the two. A collision is the same keys in the same
    // scope, and ⌘P is a chord with exactly one holder in that scope.
    pressKey(document.body, "p", { meta: true });
    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    const note = view.getByTestId("keybinding-custom-note");
    expect(note.textContent).toContain("Palette, previous chord");
    expect(note.textContent).toContain("nothing was stored");
    expect(written("keybindings.custom")).toBeUndefined();
  });

  it("a_sequence_whose_prefix_a_lone_chord_shadows_is_refused_with_the_reason", async () => {
    // ⇧⌘K is Clear terminal in a pane, so a sequence starting with it could never begin
    // there: the lone chord answers first. Storing it anyway would be a binding that
    // silently never fires, decided by resolution order.
    //
    // The named rival is Clear terminal, and that is the interesting case: the shadowing
    // chord is scoped to a pane and the sequence is global, so this asserts the check
    // reaches across scopes rather than only within one. It was ⌘K until spec 048 gave ⌘K
    // to the palette everywhere and moved Clear to ⇧⌘K; the claim moved with the chord.
    const view = await keyboardSection();

    await chooseAction(view, "explorer.toggle");
    askForASequence(view);
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "k", { meta: true, shift: true });
    pressKey(document.body, "b");
    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    const note = view.getByTestId("keybinding-custom-note");
    expect(note.textContent).toContain("Clear terminal");
    expect(note.textContent).toContain("would never fire");
    expect(written("keybindings.custom")).toBeUndefined();
  });

  it("a_bare_first_chord_is_refused_and_a_bare_second_chord_is_allowed", async () => {
    // The first chord is consumed from the terminal like any binding's; the second is
    // read only while the first is pending, so it takes nothing from anything.
    const view = await keyboardSection();

    askForASequence(view);
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "q");
    expect(view.getByTestId("keybinding-custom-note").textContent).toContain(
      "no modifier is ordinary typing",
    );
    expect(view.queryByTestId("keybinding-custom-keys")).toBeNull();

    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "y", { meta: true });
    pressKey(document.body, "b");
    expect(view.getByTestId("keybinding-custom-keys").textContent).toBe(
      formatChord("mod+y b"),
    );
  });

  it("fall_through_is_offered_only_for_actions_that_can_answer_it", async () => {
    const view = await keyboardSection();

    // "Go to a tab by its position" reports when the position is empty, so the flag
    // is real for it.
    expect(view.queryByTestId("keybinding-custom-performable")).not.toBeNull();

    // The palette always opens; a fall-through flag on it would be a control that
    // changes nothing, so there is no control.
    await chooseAction(view, "palette.open");
    expect(view.queryByTestId("keybinding-custom-performable")).toBeNull();
  });

  it("removing_a_row_stops_its_keys_and_writes_the_list_without_it", async () => {
    stored["keybindings.custom"] = JSON.stringify([
      { id: "c-gone", action: "palette.open", keys: "mod+y mod+p", when: "global" },
    ]);
    const view = await keyboardSection();

    expect(view.getByTestId("keybinding-custom-chord-c-gone").textContent).toBe(
      formatChord("mod+y mod+p"),
    );
    fireEvent.click(view.getByTestId("keybinding-custom-remove-c-gone"));

    await waitFor(() => expect(written("keybindings.custom")).toBe("[]"));
    expect(view.queryByTestId("keybinding-custom-c-gone")).toBeNull();

    // The keys are dead, not merely unlisted: the first chord is no longer a prefix,
    // so it is not consumed while it waits for a second key that means nothing now.
    act(() => useWorkspace.getState().setSurface("terminal"));
    const press = pressKey(document.body, "y", { meta: true });
    expect(press.reachedTarget).toBe(true);
    expect(useWorkspace.getState().pendingKeyPrefix).toBeNull();
  });
});

describe("Option as Meta (#562)", () => {
  it("option_as_meta_is_both_until_chosen_and_the_choice_is_stored", async () => {
    const view = await keyboardSection();
    expect(useWorkspace.getState().appearance.optionAsMeta).toBe("both");

    fireEvent.click(view.getByRole("button", { name: "Left" }));

    expect(useWorkspace.getState().appearance.optionAsMeta).toBe("left");
    await waitFor(() => expect(JSON.parse(written("appearance") ?? "{}").optionAsMeta).toBe("left"));
    view.getByText(/right Option types the character/);
  });
});
