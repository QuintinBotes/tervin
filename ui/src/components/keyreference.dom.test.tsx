/**
 * @vitest-environment jsdom
 *
 * The reference sheet, driven through the whole mounted workspace.
 *
 * The sheet is a document about the keyboard, so the two things worth proving about it
 * are both about the keyboard rather than about the markup. First, that it is complete:
 * a list of shortcuts missing one is worse than no list, because it is read as an
 * answer. Second, that it behaves like an overlay — it is in `overlayOpen`, so the pane
 * underneath gives up the keyboard while it is up, and Escape has to hand that back
 * rather than leaving a workspace where nothing types anywhere.
 *
 * Mounted through `App` rather than rendered on its own, and that is what the second
 * claim needs: `overlayOpen`, `keyContextFor` and the window handler are three separate
 * pieces, and a sheet rendered alone would pass a keyboard test that the shipped
 * product fails. Nothing behind the IPC boundary is stubbed — see `app.harness.tsx` for
 * why the backend is simply absent here.
 *
 * What this does not prove: that a chord it prints fires. That is
 * `app.keybindings.dom.test.tsx`'s claim, made by pressing every binding in the context
 * it applies to; this file reads what is on screen and never presses a listed chord, so
 * the two cannot agree by accident.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import { useWorkspace } from "../lib/store";
import { ACTION_STATUS, DEFAULT_BINDINGS, formatChord } from "../lib/keymap";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// `App` puts its keydown listener on `window`, so an instance left mounted would answer
// the next test's keys.
afterEach(cleanup);

/** Open the workspace with the sheet showing, the way ⌘/ does. */
async function sheet(): Promise<RenderResult> {
  const view = await mountApp();
  act(() => {
    useWorkspace.getState().setReference(true);
  });
  return view;
}

/** Where a keystroke in a pane lands: xterm reads the terminal's input from it. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

describe("the keyboard reference sheet", () => {
  it("every_default_binding_appears_in_the_reference_sheet", async () => {
    // The text field's key is bound only while that setting is on (#1032).
    useWorkspace.setState((s) => ({ appearance: { ...s.appearance, commandField: true } }));
    const view = await sheet();

    // Every id in the table, with the label and the chord read out of the row itself
    // rather than out of the document — a chord found anywhere on screen could be a
    // neighbour's, and the pairing is the whole claim a shortcut list makes.
    const missing: string[] = [];
    const noChord: string[] = [];
    for (const binding of DEFAULT_BINDINGS) {
      const row = view.queryByTestId(`key-reference-row-${binding.id}`);
      if (!row) {
        missing.push(`${binding.id}: no row`);
        continue;
      }
      if (!row.textContent?.includes(binding.label)) {
        missing.push(`${binding.id}: row does not name “${binding.label}”`);
      }
      // An action with no default chord, `keys: ""`, is still a row: the sheet lists
      // every binding, and leaving these out would hide that the action exists and can
      // be bound. What it may not draw is an empty cell, which reads as a rendering fault.
      if (binding.keys === "") noChord.push(binding.id);
      const expected = binding.keys === "" ? "Not bound" : formatChord(binding.keys);
      const chord = view.queryByTestId(`key-reference-chord-${binding.id}`);
      if (chord?.textContent !== expected) {
        missing.push(`${binding.id}: chord reads “${chord?.textContent}”, not “${expected}”`);
      }
    }
    // The five places under More in the sidebar, which spec 048 left without a digit (spec
    // 010 added Graph, spec 011 built Usage), and New pane and Swap pane with next, whose
    // chords spec 051 gave to New tab and Next tab. Copy with lines joined and the mouse
    // switch (#977) and showing a covered value (#981) are reached from the menu and the palette,
    // and so are the three for tabs in a split (#1030), the three docks (#930) and another window for a tab or a pane (#980). The Git
    // worktree tab (#982) is from the palette.
    expect(noChord.sort()).toEqual([
      "pane.dock.bottom",
      "pane.dock.left",
      "pane.dock.right",
      "pane.new",
      "pane.swap",
      "pane.tab.join",
      "pane.tab.leave",
      "pane.tab.new",
      "pane.window",
      "surface.diagnostics",
      "surface.graph",
      "surface.history",
      "surface.settings",
      "surface.usage",
      "tab.window",
      "tab.worktree",
      "tabstrip.toggle",
      "terminal.copyJoined",
      "terminal.mouse",
      "terminal.showCovered",
    ]);

    expect(
      missing,
      `The sheet says it lists every binding. A shortcut list missing one is read as an ` +
        `answer and is wrong, which is worse than having no list.`,
    ).toEqual([]);

    // The scopes are groups rather than one flat list, because a chord can mean two
    // things in two of them and a row that did not say where it applied would be
    // describing half a binding. No default does that since spec 048 took Clear terminal
    // off ⌘K, but an override can put it back, and Clear terminal on ⇧⌘K is still a
    // chord that answers in a pane and nowhere else.
    expect(view.getByTestId("key-reference-group-global")).toBeTruthy();
    expect(view.getByTestId("key-reference-group-terminal")).toBeTruthy();
    expect(view.getByTestId("key-reference-group-overlay")).toBeTruthy();
    expect(view.getByTestId("key-reference-group-composer")).toBeTruthy();
  });

  it("it_shows_the_chord_the_user_bound_rather_than_the_default", async () => {
    // Without this the test above would pass on a sheet that read `DEFAULT_BINDINGS`
    // directly, which is the defect the whole spec exists to remove: a document that
    // tells a user who rebound half their keys to press the other half's.
    useWorkspace.setState({
      keybindings: { "palette.open": "mod+shift+k", "search.next": null },
    });
    const view = await sheet();

    expect(view.getByTestId("key-reference-chord-palette.open").textContent).toBe(
      formatChord("mod+shift+k"),
    );
    // An action unbound on purpose keeps its row and says so. Dropping it would leave
    // somebody hunting for a shortcut that is missing from the one document that
    // claims to list them all.
    expect(view.getByTestId("key-reference-chord-search.next").textContent).toBe(
      "Not bound",
    );
  });

  it("the_palette_opens_the_reference_sheet", async () => {
    const view = await mountApp();
    act(() => {
      useWorkspace.getState().setPalette(true);
    });

    fireEvent.change(view.getByTestId("palette-input"), {
      target: { value: "keyboard reference" },
    });
    const first = view.getAllByTestId("palette-result")[0];
    if (!first) throw new Error("the palette matched nothing for “keyboard reference”");
    // The hint is the sheet's own chord, looked up rather than written beside the entry:
    // finding it here is how somebody stops needing to come back.
    expect(first.textContent).toContain(formatChord("mod+/"));

    fireEvent.click(first);

    expect(useWorkspace.getState().referenceOpen).toBe(true);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(view.getByTestId("key-reference")).toBeTruthy();
  });

  it("escape_closes_it_and_gives_the_keyboard_back", async () => {
    const view = await sheet();
    const input = paneInput(view.container);

    // While it is up, the pane has given up the keyboard: `overlayOpen` includes the
    // sheet, so a keystroke resolves in `overlay` context and Escape is Close overlay
    // there. Aimed at `document.body`, which is where a key lands when the search field
    // has not been clicked into.
    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);

    expect(useWorkspace.getState().referenceOpen).toBe(false);
    expect(view.queryByTestId("key-reference")).toBeNull();

    // And the keyboard is the pane's again, which is the half that would be missed by
    // asserting the flag alone: a sheet left in `overlayOpen` would keep every context
    // reading `overlay`, and Escape — a keystroke vim depends on — would be swallowed
    // by an overlay that is no longer on screen.
    expect(pressKey(input, "Escape")).toEqual({ reachedTarget: true });
    expect(pressKey(input, "w", { ctrl: true })).toEqual({ reachedTarget: true });
  });

  it("an_action_this_keymap_does_not_carry_out_says_so", async () => {
    const view = await sheet();

    // Three ids reach nothing through this keymap and one is answered by the component
    // that has focus. They are listed rather than dropped — the sheet claims to be
    // complete — so each has to carry the sentence saying what its chord actually does,
    // or the row is a working shortcut as far as anyone reading can tell.
    const silent = DEFAULT_BINDINGS.flatMap((binding) => {
      const status = ACTION_STATUS[binding.id];
      if (!status || status.where === "window") return [];
      return [
        { id: binding.id, sentence: status.where === "component" ? status.note : status.reason },
      ];
    });
    // Guards the filter: a table where every entry became `window` would make the loop
    // below assert nothing at all and still pass.
    expect(silent.length).toBeGreaterThan(0);

    for (const { id, sentence } of silent) {
      const row = view.getByTestId(`key-reference-row-${id}`);
      expect(row.textContent, `${id} names no reason its chord reaches nothing`).toContain(
        sentence,
      );
    }

    // The control, and it is what makes the loop above a claim about these rows rather
    // than about every row carrying some prose: an action the window handler does
    // dispatch says nothing beyond its label and its chord.
    //
    // Chord first, which is the redesign's order and the reverse of what this sheet
    // drew. Written out rather than loosened to `toContain` on the two pieces: the claim
    // is that the row holds *nothing else*, and a containment check would pass over a row
    // that had grown a sentence between them.
    const ordinary = view.getByTestId("key-reference-row-tab.new");
    expect(ordinary.textContent).toBe(`${formatChord("mod+t")}New tab`);
  });

  it("filtering_narrows_to_the_action_or_the_chord_and_says_when_nothing_matches", async () => {
    const view = await sheet();
    const field = view.getByTestId("key-reference-search");

    // By what it does, which is how somebody arrives knowing the outcome and not the key.
    fireEvent.change(field, { target: { value: "split" } });
    expect(view.queryByTestId("key-reference-row-pane.split.right")).toBeTruthy();
    expect(view.queryByTestId("key-reference-row-pane.new")).toBeNull();
    // A scope with nothing left in it goes whole. Four empty headings would push the
    // matches off the screen.
    expect(view.queryByTestId("key-reference-group-composer")).toBeNull();

    // And by the chord as it is drawn, which is the other direction: a user reads ⇧⌘I
    // off the screen with no idea what it is and no way to type "mod+shift+i".
    fireEvent.change(field, { target: { value: formatChord("mod+shift+i") } });
    expect(view.queryByTestId("key-reference-row-thread.new")).toBeTruthy();
    expect(view.queryByTestId("key-reference-row-pane.new")).toBeNull();

    fireEvent.change(field, { target: { value: "zzzz" } });
    expect(view.queryByTestId("key-reference-row-pane.new")).toBeNull();
    // Said rather than left as an empty box, and it says what the sheet covers: a key
    // the shell answers is not a Tervin binding and will never be found here.
    expect(view.getByTestId("key-reference").textContent).toContain(
      "This lists Tervin's own bindings",
    );
  });

  it("a_rebound_action_is_found_by_the_chord_it_has_now_and_not_by_the_one_it_lost", async () => {
    // The filter searched `DEFAULT_BINDINGS`' chord while the row drew the override, so
    // the sheet printed ⇧⌘K beside Command palette and then answered "mod+shift+k" with
    // nothing — while "mod+k", which then cleared the terminal, still produced the
    // palette's row. A search box is a printed instruction in the same way the chord
    // beside a label is, and it was pointing at the key the action used to have.
    //
    // The arrangement that showed it was the default one: the palette moved off ⌘K and
    // the pane's own ⌘K was left holding it. Spec 048 moved Clear terminal to ⇧⌘K, so
    // the same arrangement is made here with two overrides, the palette onto a chord
    // nothing has and Clear terminal back onto the one the palette gave up.
    useWorkspace.setState({
      keybindings: { "palette.open": "mod+shift+y", "terminal.clear": "mod+k" },
    });
    const view = await sheet();
    const field = view.getByTestId("key-reference-search");

    // Both forms of the chord in force, because a user arrives holding either one: the
    // written form from Settings, and the drawn form off the screen.
    for (const query of ["mod+shift+y", formatChord("mod+shift+y")]) {
      fireEvent.change(field, { target: { value: query } });
      expect(
        view.queryByTestId("key-reference-row-palette.open"),
        `“${query}” is the chord the palette has and it found nothing`,
      ).toBeTruthy();
    }

    // And the chord it lost now answers with the action that has it. Clear terminal is
    // ⌘K in a pane under these overrides, which is exactly why a stale hit here would
    // be the wrong key.
    fireEvent.change(field, { target: { value: "mod+k" } });
    expect(view.queryByTestId("key-reference-row-terminal.clear")).toBeTruthy();
    expect(view.queryByTestId("key-reference-row-palette.open")).toBeNull();
  });

  it("a_binding_the_user_authored_is_listed_in_its_scope_with_its_sequence_formatted", async () => {
    // The sheet claims to list every binding in force, and a row someone made is the
    // one they are most likely to come looking for. The chord cell goes through the
    // same `keysFor` as the stock rows, so a sequence is drawn as it is pressed —
    // two key caps in order — rather than as one impossible chord.
    useWorkspace.setState({
      customKeybindings: [
        { id: "c-seq", action: "palette.open", keys: "mod+y mod+p", when: "global" },
      ],
    });
    const view = await sheet();

    const row = view.getByTestId("key-reference-row-c-seq");
    expect(row.textContent).toContain("Command palette");
    expect(view.getByTestId("key-reference-chord-c-seq").textContent).toBe(
      formatChord("mod+y mod+p"),
    );
    // In the scope group its `when` names, beside the stock rows that share it.
    expect(
      view.getByTestId("key-reference-group-global").contains(row),
      "the user-authored row is not grouped under its own scope",
    ).toBe(true);
  });

  it("opens_with_the_one_line_that_says_why_a_row_can_have_no_chord", async () => {
    // The sheet's whole argument, and the redesign put it under the title rather than
    // leaving it to be inferred from a handful of dimmed rows. Without it a reader who
    // meets "Approve" with a sentence where its chord should be has to work out whether
    // the document is broken or the chord is.
    const view = await sheet();
    const card = view.getByTestId("key-reference");
    expect(card.textContent).toContain("Where nothing answers a keystroke, the row says why.");

    // And it is one sentence, not two. A second line here is the surface admitting the
    // first one did not do the job.
    const line = [...card.querySelectorAll("p")].find(
      (d) => d.textContent === "Where nothing answers a keystroke, the row says why.",
    );
    expect(line, "the line is drawn as part of something larger rather than on its own")
      .toBeTruthy();
  });

  it("puts_the_chord_first_and_in_a_key_cap_so_the_column_can_be_scanned", async () => {
    // Somebody arrives holding ⇧⌘I and wanting to know what it does far more often than
    // the other way round, so the chord is what the eye walks down. Right-aligned against
    // fifty labels of different lengths it was ragged and could not be walked at all.
    //
    // The chord is drawn as a key cap, the design's mark for a key; the words are still
    // the whole of the row's meaning, which is what the two tests above assert.
    const view = await sheet();
    const chord = view.getByTestId("key-reference-chord-tab.new");
    expect(chord.textContent).toBe(formatChord("mod+t"));
    expect(chord.getAttribute("data-slot")).toBe("kbd");

    const row = view.getByTestId("key-reference-row-tab.new");
    expect(row.firstElementChild?.contains(chord), "the chord is no longer the first thing in the row")
      .toBe(true);
  });
});
