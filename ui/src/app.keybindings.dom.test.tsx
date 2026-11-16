/**
 * @vitest-environment jsdom
 *
 * The keys the terminal keeps, the keys that reach nothing at all, and the chords the
 * interface says out loud.
 *
 * The first two blocks are about what a *keystroke* does rather than about what a table
 * says. The second is the one that checks `ACTION_STATUS`: the map says, per action,
 * whether the window handler dispatches it, and a map like that is worth exactly as much
 * as the last time someone pressed the keys. So it is pressed — every binding, in the
 * context it applies to.
 *
 * The third block is the mirror of that, and it exists because settings can now move any
 * chord: a hint written as a literal keeps its shape after the binding moves, and the
 * product then tells a user to press a key that does something else. One was already
 * wrong before anything could be rebound — Zoom pane offered ⇧⌘Z while `pane.zoom` was
 * bound to ⇧⌘↵ — so these press nothing and read what is on screen instead.
 *
 * The fourth is the same claim made about the hint bar, which is the largest number of
 * chords the product names at once and the only place it names them without being asked
 * about a specific control. Its rows are read, never pressed: what a keystroke does is
 * the first two blocks' question, and this one is about whether the bar is describing
 * the context the keyboard is actually in.
 *
 * `ARCHITECTURE.md:225-228` is the constraint this spec runs under: unhandled keys
 * reach the terminal, `runAction` returns a bool, and only a handled action calls
 * `preventDefault`. `app.keys.dom.test.tsx` proves that for `DEFAULT_BINDINGS`. The
 * question this file exists for is the one an editor makes real — whether the same
 * holds when a *custom* set is in force, because a merge that leaves a stale binding
 * behind, or a matcher that stops distinguishing Control from Command, would take
 * Ctrl-A, Ctrl-E, Ctrl-K and Ctrl-W away from readline and say nothing about it.
 *
 * ## What these prove, and what they do not
 *
 * They prove that Tervin's own window handler does not consume the key, and that the
 * keystroke arrives at `.xterm-helper-textarea` — the element a real keystroke in a
 * Tervin pane lands on, and the one xterm reads the terminal's input from.
 *
 * They do not drive a PTY. There is no backend in this lane at all (see
 * `app.harness.tsx`), so nothing here observes a shell receiving `\x01`. The desktop
 * lane cannot make that assertion either, and for a measured reason rather than a
 * missing one: `tauri-plugin-wdio-webdriver` implements a key action by dispatching a
 * synthetic keydown *and* appending the character to the focused element, so every
 * keystroke it sends arrives twice — see the header of `tests/e2e/pane.ts`. A
 * Ctrl-A-reaches-the-shell assertion made through `browser.keys` would be measuring
 * the plugin. What is left is a manual pass nobody has run: open `vim` and confirm
 * Ctrl-W still works.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { SURFACES } from "./App";
import { useWorkspace, type Surface } from "./lib/store";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  formatChord,
  parseChord,
  type BindingOverrides,
  type Chord,
  type KeyBinding,
} from "./lib/keymap";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// `App` registers its keydown listener on `window` with capture, so an instance left
// mounted would answer the next test's keys under the previous test's bindings.
afterEach(cleanup);

/**
 * A set of overrides in the shape a real one takes.
 *
 * Two actions moved and one deliberately unbound, which is every kind of entry
 * `BindingOverrides` has. `palette.open` off ⌘P is the rebinding this spec exists to
 * make possible; `pane.new` is here because its effect is visible in the store, which
 * is what lets the last assertion below prove the set is actually in force.
 */
const CUSTOM_BINDINGS: BindingOverrides = {
  "palette.open": "mod+shift+k",
  "pane.new": "mod+shift+m",
  "search.next": null,
};

/** Put a binding set in force before `App` reads it. */
function withBindings(overrides: BindingOverrides): void {
  useWorkspace.setState({ keybindings: overrides });
}

/**
 * Where a keystroke in a pane actually lands.
 *
 * xterm puts a hidden textarea inside the surface and reads the terminal's input from
 * it, so this is the real target rather than a stand-in for one.
 */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

describe("the keys a custom binding set does not get to take", () => {
  it("ctrl_a_ctrl_e_ctrl_k_ctrl_w_escape_and_tab_reach_the_pane_under_a_custom_binding_set", async () => {
    withBindings(CUSTOM_BINDINGS);
    const { container } = await mountApp();
    const input = paneInput(container);

    // The four Control chords readline owns: start of line, end of line, kill to end of
    // line, and delete the word behind the cursor. Tervin binds none of them, and the
    // point of asserting it under a custom set is that a user's overrides are merged
    // over `DEFAULT_BINDINGS` on every load — so a merge that reintroduced a binding, or
    // a matcher that stopped telling ⌃ from ⌘, would surface here.
    for (const key of ["a", "e", "k", "w"]) {
      expect(pressKey(input, key, { ctrl: true })).toEqual({ reachedTarget: true });
    }

    // Escape and Tab, which are not chords at all: they are keystrokes vim and the
    // shell's completion depend on. Escape is bound in `overlay` context alone, and no
    // overlay is open, so the binding must not reach into the pane.
    expect(pressKey(input, "Escape")).toEqual({ reachedTarget: true });
    expect(pressKey(input, "Tab")).toEqual({ reachedTarget: true });

    // And the control, without which every assertion above would pass just as well on a
    // build that ignored the overrides entirely: the moved chord fires, and the one it
    // was moved from is now the pane's.
    const before = Object.keys(useWorkspace.getState().panes).length;
    expect(pressKey(input, "m", { meta: true, shift: true }).reachedTarget).toBe(false);
    expect(Object.keys(useWorkspace.getState().panes).length).toBe(before + 1);
  });

  it("a_control_chord_the_user_bound_deliberately_is_consumed", async () => {
    // The other half, and the reason the test above says "unless explicitly rebound".
    // Nothing here is stopping a user from taking Ctrl-A: `reservedByTerminal` warns
    // that Ctrl-A moves to the start of the line and then allows the binding, because
    // the constraint is that a user be *told* what they are taking. Once they have
    // taken it, the chord has to work — a warning followed by a binding that silently
    // did nothing would be the worse of the two failures.
    withBindings({ "palette.open": "ctrl+a" });
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "a", { ctrl: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });
});

/**
 * The `key` a browser reports for a chord's key, for the names that differ.
 *
 * `parseChord` normalises what a binding is written in — `up` becomes `arrowup`, `esc`
 * becomes `escape` — and a real event carries `ArrowUp` and `Escape`, so this is that
 * normalisation read backwards. Letters, digits and punctuation are their own key and
 * need no entry, because `matchesChord` lowercases before comparing. Every alias
 * `normaliseKey` produces is here, including the six no default uses yet: a binding
 * added on `pageup` would otherwise be pressed as the literal string "pageup", fail to
 * match anything, and be reported as an action nobody implemented.
 */
const EVENT_KEY_BY_CHORD_KEY: Record<string, string> = {
  escape: "Escape",
  enter: "Enter",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  " ": " ",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  pageup: "PageUp",
  pagedown: "PageDown",
};

/** The Thread composer, which is where a `composer` binding is pressed. */
function composerInput(container: HTMLElement): Element {
  const input = container.querySelector('[data-testid="thread-composer"]');
  // Deliberately not `querySelector("textarea")`: the terminal surface is only
  // hidden on the Agents surface, so xterm's own helper textarea is still the first
  // one in the document and a composer claim would be made against a pane.
  if (!input) throw new Error("the Agents surface rendered no composer to press into");
  return input;
}

/**
 * Press a binding's chord where that binding applies, in a workspace nothing has
 * touched yet.
 *
 * A mount per binding, which is the expensive way and the only honest one: these
 * actions have effects. ⌘W removes the pane the next press would be aimed at, ⌘P
 * opens an overlay that changes which context the next press resolves in, ⇧⌘W closes
 * the tab. Sharing one workspace across every press would let one press decide
 * another's answer, and the suite would be measuring its own order.
 *
 * A fresh workspace also has the one pane `mountApp` opens, which matters for the
 * actions that decline when there is nothing to act on — ⇧⌘T with no pane reaches the
 * program rather than duplicating nothing, and would read here as unimplemented.
 */
async function pressWhereItApplies(binding: KeyBinding): Promise<boolean> {
  const chord: Chord | null = parseChord(binding.keys);
  if (!chord) {
    throw new Error(`${binding.id} is bound to “${binding.keys}”, which does not parse`);
  }

  cleanup();
  resetWorkspace();
  // The composer lives on the Agents surface, and `App` reads the surface as it mounts.
  if (binding.when === "composer") useWorkspace.setState({ surface: "agents" });
  const { container } = await mountApp();

  const target =
    binding.when === "terminal"
      ? paneInput(container)
      : binding.when === "composer"
        ? composerInput(container)
        : // Outside any pane and any input, which is what `global` means to `App`'s
          // context check — and what an overlay binding needs too, since `overlayOpen`
          // decides that one rather than the element the key came from.
          document.body;

  if (binding.when === "overlay") useWorkspace.getState().setPalette(true);

  const { reachedTarget } = pressKey(
    target,
    EVENT_KEY_BY_CHORD_KEY[chord.key] ?? chord.key,
    { meta: chord.mod, ctrl: chord.ctrl, alt: chord.alt, shift: chord.shift },
  );
  return reachedTarget;
}

/**
 * A deadline rather than an expected duration.
 *
 * One mount of the whole workspace per binding measures around two seconds for the
 * table as it stands, which leaves the 5s default failing on a loaded machine rather
 * than on a defect. Twenty times the measured cost, so reaching it means something is
 * genuinely wrong — and the failure then names the binding it was on.
 */
const EVERY_BINDING_TIMEOUT_MS = 45_000;

/**
 * A permission request waiting on an answer, in the shape `rules_pending` returns.
 *
 * Interceptable and high risk, which is the case a chord answering it would be worst
 * in: a decision here really does stop the command.
 */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

describe("which bindings actually do something", () => {
  it("an_action_marked_window_consumes_its_chord_and_one_marked_none_does_not", async () => {
    let dispatched = 0;
    let inert = 0;

    for (const binding of DEFAULT_BINDINGS) {
      const status = ACTION_STATUS[binding.id];
      // That every binding has one is `keymap.test.ts`'s claim, not this file's.
      if (!status) throw new Error(`${binding.id} has no ACTION_STATUS entry`);
      // Asserted below instead: what it reaches is not the window handler, so the
      // press proves nothing about whether the action works.
      if (status.where === "component") continue;

      const reached = await pressWhereItApplies(binding);

      if (status.where === "window") {
        dispatched++;
        expect(
          reached,
          `${binding.id} (${binding.keys}) is marked as dispatched by the window ` +
            `handler, and the keystroke reached the ${binding.when} instead`,
        ).toBe(false);
      } else {
        inert++;
        expect(
          reached,
          `${binding.id} (${binding.keys}) is marked as reaching nothing, and the ` +
            `keystroke was consumed — so something now implements it, and the row ` +
            `should say so`,
        ).toBe(true);
      }
    }

    // Both halves were exercised. Without this, a map that had lost its `none` entries
    // would pass by never making the claim they exist to make.
    expect(dispatched).toBeGreaterThan(0);
    expect(inert).toBeGreaterThan(0);
  }, EVERY_BINDING_TIMEOUT_MS);

  it("mod_1_to_mod_0_and_the_two_shifted_chords_reach_the_twelve_surfaces", async () => {
    // The loop above proves each of these chords is consumed. It cannot prove they are
    // consumed by the *right* surface, and that is the half every renumbering moves. This
    // is the fourth: Debug and Tasks went in at 5 and 6, then the Ledger arrived, then the
    // redesign put Agents second, and now the v3 shell numbers ten digits and two shifted
    // chords across twelve surfaces. A binding table with them in the wrong order, or a
    // dispatch pasted from the row above it, would pass every other assertion in this
    // file.
    //
    // **The digits are the specification's, not the switcher's order.** ⌘1 to ⌘5 are the
    // five the top bar's tab row drew until it was removed, in that row's order, and the
    // chords outlived the row on purpose; ⌘6 to ⌘0 are the rest in the list's order. The run
    // has no hole in it any more: ⌘6 was empty for as long as Tasks was out of the dock,
    // and Overview took it.
    //
    // **⌘, is the thirteenth press and is not a digit.** It is a second action id,
    // `settings.open`, reaching the same surface ⌘5 reaches, and it is here rather than
    // taken on trust because two ids landing on one surface is exactly the arrangement
    // where one of them can quietly stop landing. It is pressed last, from Debug, so the
    // move it makes is a real one rather than a surface that was already showing.
    const order: [string, Surface, boolean][] = [
      ["1", "terminal", false],
      ["2", "board", false],
      ["3", "agents", false],
      ["4", "specs", false],
      ["5", "settings", false],
      ["6", "overview", false],
      ["7", "runs", false],
      ["8", "insights", false],
      ["9", "review", false],
      ["0", "ledger", false],
      ["8", "history", true],
      ["9", "debug", true],
      [",", "settings", false],
    ];

    await mountApp();
    for (const [key, surface, shift] of order) {
      const chord = `mod+${shift ? "shift+" : ""}${key}`;
      const { reachedTarget } = pressKey(document.body, key, { meta: true, shift });
      expect(
        { chord, surface: useWorkspace.getState().surface, reachedTarget },
        `${formatChord(chord)} did not land on ${surface}`,
      ).toEqual({ chord, surface, reachedTarget: false });
    }
  });

  it("every_surface_in_the_one_list_has_a_chord_and_a_status_and_no_other_id_does", () => {
    // The two files this claim spans cannot see each other: `App.tsx` imports
    // `lib/keymap.ts`, so the keymap writes the twelve ids a second time and something
    // outside both has to hold them together. This is that something, and it is the
    // guard CLAUDE.md's one-list rule needs where a literal was unavoidable.
    const ids = SURFACES.map((surface) => `surface.${surface.id}`).sort();
    expect(
      DEFAULT_BINDINGS.filter((b) => b.id.startsWith("surface.")).map((b) => b.id).sort(),
      "a surface in the one list with no chord, or a chord naming a surface that is gone",
    ).toEqual(ids);
    expect(
      Object.keys(ACTION_STATUS).filter((id) => id.startsWith("surface.")).sort(),
      "a surface in the one list with no ACTION_STATUS row, or a row for a surface " +
        "that is gone",
    ).toEqual(ids);
  });

  it("every_surface_binding_is_labelled_for_the_surface_the_one_list_names", () => {
    // The ids agree above; this is the words. A binding's label is the sentence a person
    // reads in the keyboard reference and in the palette, so "Plan surface" over a rail
    // item saying Specs is two names for one place in front of the same reader.
    //
    // It has a second reader that cannot say this for itself. `tests/e2e/visual.ts`'s
    // `surfaceRoute` takes the name the rail draws off this label, because `App.tsx`
    // cannot be imported into a WebDriver spec without pulling the whole application into
    // a Node process, and it takes the chord off the same row. That derivation is sound
    // exactly while this passes.
    expect(
      DEFAULT_BINDINGS.filter((b) => b.id.startsWith("surface."))
        .map((b) => `${b.id} is "${b.label}"`)
        .sort(),
    ).toEqual(
      SURFACES.map((surface) => `surface.${surface.id} is "${surface.label} surface"`).sort(),
    );
  });

  it("no_chord_answers_a_pending_permission_request", async () => {
    // The claim the loop above cannot make. ⇧⌘A is labelled "Approve pending request",
    // and it was marked as dispatched by the window handler while `runAction` only
    // switched surface — under the approval sheet, which is a full-screen modal mounted
    // for as long as anything is pending, so the redraw was invisible. The keystroke was
    // consumed either way, which is all a "was it consumed" assertion can see.
    //
    // So this presses it with a request actually pending and asks the two questions that
    // matter in the one product surface whose whole point is that a gate is real: was
    // anything resolved, and does the request still need an answer.
    const resolve = vi.spyOn(api, "rulesResolve");
    useWorkspace.setState({ pendingApprovals: [pendingRequest()] });
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "a", {
      meta: true,
      shift: true,
    });

    expect(resolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    // And it is not swallowed on the way past. A chord that answers nothing has to reach
    // the program in the pane, which is what `ACTION_STATUS` now says about this one.
    expect(reachedTarget).toBe(true);
    // The sheet is what answers, and it is on screen without anybody pressing anything —
    // which is why there is nothing for the chord to reveal either.
    expect(container.querySelector('[data-testid="approval-sheet"]')).toBeTruthy();
  });

  it("the_profile_chord_opens_the_menu_its_key_cap_is_drawn_in", async () => {
    // ⇧⌘P is drawn as a key cap inside the agent-profile menu and in the tooltip of the
    // button that opens it, which is a promise about what the key does. It opened
    // Settings on the Appearance section, and the menu never appeared.
    const { container } = await mountApp();
    expect(container.querySelector('[data-testid="agent-profile-menu"]')).toBeNull();

    const { reachedTarget } = pressKey(paneInput(container), "p", {
      meta: true,
      shift: true,
    });

    expect(reachedTarget).toBe(false);
    const menu = container.querySelector('[data-testid="agent-profile-menu"]');
    expect(menu).toBeTruthy();
    // The key cap in the menu names the chord that opened it, rather than a literal.
    expect(menu!.textContent).toContain(formatChord("mod+shift+p"));
    // Settings is not what it opened, which is the whole defect.
    expect(useWorkspace.getState().surface).not.toBe("settings");

    // A menu opened from the keyboard has a keyboard way out: it is in `overlayOpen`, so
    // Escape resolves as Close overlay rather than reaching the pane.
    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(container.querySelector('[data-testid="agent-profile-menu"]')).toBeNull();
    // And the pane has the keyboard back.
    expect(pressKey(paneInput(container), "Escape")).toEqual({ reachedTarget: true });
  });

  it("escape_closes_the_workflows_panel_rather_than_being_swallowed", async () => {
    // The panel's first screen is a list with no text field in it, so Escape has
    // nowhere else to be handled: `overlay.close` runs on `window` in capture and
    // consumes the key, and an overlay left out of that list turns Escape into a key
    // that does nothing at all while the terminal underneath has already given up the
    // keyboard.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.getState().setWorkflowsOpen(true);
    });
    expect(container.querySelector('[data-testid="workflows-close"]')).toBeTruthy();

    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().workflowsOpen).toBe(false);
    expect(container.querySelector('[data-testid="workflows-close"]')).toBeNull();
    // And the pane has the keyboard back, rather than Escape still being answered here.
    expect(pressKey(paneInput(container), "Escape")).toEqual({ reachedTarget: true });
  });

  it("escape_closes_the_project_directory_panel_rather_than_being_swallowed", async () => {
    // The same claim for the panel `.tervin/` is enabled from. It is in `overlayOpen`,
    // so opening it takes the keyboard from the pane, and it has no keydown handler of
    // its own — one button and a list of command lines to read before pressing it. An
    // overlay in one list and not the other is a panel with no keyboard way out.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.getState().setWorkspaceDirOpen(true);
    });
    expect(container.querySelector('[aria-label="Project directory"]')).toBeTruthy();

    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().workspaceDirOpen).toBe(false);
    expect(container.querySelector('[aria-label="Project directory"]')).toBeNull();
    expect(pressKey(paneInput(container), "Escape")).toEqual({ reachedTarget: true });
  });

  it("the_send_chord_marked_component_still_sends_when_the_binding_is_moved", async () => {
    // The other kind of entry, and the one an editor would otherwise present as a
    // working row: `composer.send` is bound in the keymap and implemented nowhere near
    // it — `ThreadPanel` reads the keystroke through `isSubmit`. So the binding is
    // moved to a chord nothing presses, and ⌘⏎ is pressed anyway.
    withBindings({ "composer.send": "mod+shift+enter" });
    useWorkspace.setState({ surface: "agents" });
    const { container } = await mountApp();
    const composer = composerInput(container);
    // Startup already raised the sentence an absent backend produces, and `pushNotice`
    // ignores a message it is already showing — so with that one still on screen a
    // second failure could not move the count, and the assertion below would be
    // measuring nothing.
    useWorkspace.setState({ notices: [] });

    fireEvent.change(composer, { target: { value: "run the tests" } });
    const { reachedTarget } = pressKey(composer, "Enter", { meta: true });

    // Declined by the window handler, which is the mechanism the note describes.
    expect(reachedTarget).toBe(true);
    // And it sent regardless of where the binding was moved to. `threadStart` has no
    // backend in this lane, so the rejection the composer turns into a notice is the
    // observable end of a send that was attempted — a keystroke that had done nothing
    // would leave the notices empty.
    await waitFor(() => expect(useWorkspace.getState().notices).not.toEqual([]));
  });
});

/**
 * A palette row, read the way it is drawn: category, label, and a hint only when the
 * entry has one.
 *
 * The hint is read as its own element rather than out of the row's text, because the
 * claim below is about an exact chord. `⌥⌘T` contains `⌘T`, so a substring search over
 * the row would report Detach pane as New pane's old binding still being on screen.
 */
function paletteRows(container: HTMLElement): { label: string; hint: string | null }[] {
  const rows = [...container.querySelectorAll('[data-testid="palette-result"]')];
  if (rows.length === 0) throw new Error("the palette rendered no rows to read");
  return rows.map((row) => {
    const spans = [...row.querySelectorAll("span")];
    if (spans.length < 2 || spans.length > 3) {
      throw new Error(`a palette row has ${spans.length} spans; this reader assumes 2 or 3`);
    }
    return {
      label: spans[1]!.textContent ?? "",
      hint: spans.length === 3 ? (spans[2]!.textContent ?? "") : null,
    };
  });
}

/** Open the palette the way the Search button does, rather than through a chord. */
async function openPalette(): Promise<void> {
  await act(async () => {
    useWorkspace.getState().setPalette(true);
  });
}


describe("the chords the interface names", () => {
  it("the_palette_shows_the_chord_the_user_actually_bound", async () => {
    // ⇧⌘Y is bound to nothing by default, so a hint reading it can only have come from
    // the override in force.
    withBindings({ "pane.new": "mod+shift+y" });
    const { container } = await mountApp();
    await openPalette();

    const rows = paletteRows(container);
    const hintFor = (label: string) => rows.find((r) => r.label === label)?.hint;

    expect(hintFor("New pane")).toBe(formatChord("mod+shift+y"));
    // And the chord it moved off is nowhere: an exact-element check, so ⌥⌘T on Detach
    // pane — which is still correct — is not mistaken for it.
    expect(rows.map((r) => r.hint)).not.toContain(formatChord("mod+t"));

    // The three entries the palette names differently from the keymap. Their hints are
    // the binding's, looked up across the gap, and a lookup that silently found nothing
    // would leave these null rather than wrong.
    expect(hintFor("Split right")).toBe(formatChord("mod+d"));
    expect(hintFor("Split down")).toBe(formatChord("mod+shift+d"));
    expect(hintFor("Open settings")).toBe(formatChord("mod+,"));
    // The one the palette had wrong in a second way: ⇧⌘↵, which is `pane.zoom`.
    expect(hintFor("Zoom pane")).toBe(formatChord("mod+shift+enter"));

    // Modifier order, which is the other half of "comes from the keymap". `formatChord`
    // emits ⌃⌥⇧⌘ in that order and never puts Command first; two of the literals it
    // replaced were written ⌘⇧, so a single one left behind fails here by shape rather
    // than by anyone noticing it.
    expect(container.textContent).not.toContain("⌘⇧");
  });

  it("an_action_left_unbound_has_no_chord_beside_it", async () => {
    // `null` is a deliberate unbinding, and `keysFor` answers null for it. The row has
    // to stay — the palette is how the action is reached once its chord is gone — and it
    // has to stop naming a key. A stale hint here would be the worst of the three
    // outcomes: an instruction to press something that now reaches the shell.
    withBindings({ "pane.new": null });
    const { container } = await mountApp();
    await openPalette();

    const row = paletteRows(container).find((r) => r.label === "New pane");
    expect(row, "the unbound action lost its palette entry as well as its chord").toBeTruthy();
    expect(row!.hint).toBeNull();
  });

  it("a_hint_outside_the_palette_follows_its_binding_too", async () => {
    // Two more sentences that named a chord as a literal, in the two places a user is
    // most likely to read one: the notice on a pane whose process has ended, and the
    // Deck's own New Thread button — which was written ⌘⇧I, an order `formatChord` does
    // not emit, so it was already spelling a chord nobody would find in settings.
    withBindings({ "pane.close": "mod+shift+x", "thread.new": "mod+alt+i" });
    const { container } = await mountApp();

    const paneId = Object.keys(useWorkspace.getState().panes)[0]!;
    await act(async () => {
      const panes = useWorkspace.getState().panes;
      useWorkspace.setState({ panes: { ...panes, [paneId]: { ...panes[paneId]!, exited: true } } });
    });

    const exited = container.querySelector('[data-testid="pane-exited"]');
    expect(exited?.textContent).toBe(
      `Process exited. ${formatChord("mod+shift+x")} closes this pane.`,
    );

    await act(async () => {
      useWorkspace.getState().setSurface("agents");
    });
    const deck = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "New Thread",
    );
    expect(deck?.title).toContain(formatChord("mod+alt+i"));
  });

  it("the_zoom_hint_names_the_chord_that_zooms", async () => {
    // This was read off the tab strip's Zoom control until spec 15.3 replaced that
    // strip's three ghost buttons with a keyboard hint; the palette is where the action
    // is named now, and the claim is unchanged — the chord beside a label comes from the
    // binding in force, not from a literal written next to it. ⇧⌘↵, the default, is
    // asserted by `the_palette_shows_the_chord_the_user_actually_bound` above; what is
    // here is the half that a corrected literal would also have passed.
    withBindings({ "pane.zoom": "mod+alt+z" });
    const { container } = await mountApp();
    await openPalette();

    const row = paletteRows(container).find((r) => r.label === "Zoom pane");
    expect(row?.hint).toBe(formatChord("mod+alt+z"));
  });
});

/** Turn the hint bar on the way Settings does, before `App` first renders. */
function withHintBar(): void {
  useWorkspace.setState((s) => ({ appearance: { ...s.appearance, keyHints: true } }));
}

/**
 * The bar's rows, read as the pairs they are drawn as.
 *
 * By action id rather than by position, because the claims below are about which
 * bindings are named and with which chord — not about the order, which is
 * `DEFAULT_BINDINGS`' and is asserted where that order is decided.
 */
function keyHints(container: HTMLElement): { id: string; chord: string }[] {
  const bar = container.querySelector('[data-testid="key-hints"]');
  if (!bar) throw new Error("the hint bar is not on screen");
  return [...bar.querySelectorAll('[data-testid^="key-hint-"]')].map((entry) => ({
    id: entry.getAttribute("data-testid")!.slice("key-hint-".length),
    chord: entry.querySelector("kbd")?.textContent ?? "",
  }));
}

/**
 * Put the keyboard where a real one would be.
 *
 * The bar reads `document.activeElement`, so a claim about the terminal context has to
 * make the pane actually hold focus rather than assert about a workspace where nothing
 * does. `focus()` dispatches the `focusin` the bar listens for.
 */
function focusPane(container: HTMLElement): void {
  act(() => {
    (paneInput(container) as HTMLElement).focus();
  });
}

describe("the bar that names the bindings in force", () => {
  // One test below opens a wider window than the file's default, because the bindings
  // it is about sit past where the bar stops drawing at 1400px. Put back afterwards, so
  // a width chosen for one claim does not quietly decide another.
  afterEach(() => setWindowWidth(1400));

  it("the_hint_bar_is_absent_until_it_is_asked_for", async () => {
    const { container } = await mountApp();

    expect(container.querySelector('[data-testid="key-hints"]')).toBeNull();
    // "Absent" has to mean this row and not the whole shell having failed to render, which
    // would pass the line above. The surface area is what the bar sits under now: it was
    // the footer, and the footer went with the status rail.
    expect(container.querySelector('[data-testid="surface-area"]')).toBeTruthy();

    // And it appears on the one thing that asks for it, which is what makes the
    // absence above a default rather than a feature that is not wired up.
    cleanup();
    resetWorkspace();
    withHintBar();
    const asked = await mountApp();
    expect(asked.container.querySelector('[data-testid="key-hints"]')).toBeTruthy();
  });

  it("the_bar_changes_scope_when_an_overlay_opens", async () => {
    withHintBar();
    const { container } = await mountApp();
    focusPane(container);

    const inPane = keyHints(container).map((hint) => hint.id);
    // The pane's own bindings, which exist in no other context.
    expect(inPane).toContain("terminal.clear");
    expect(inPane).toContain("terminal.selectAll");
    // And not the overlay's: Escape reaches the shell while no overlay is open, and a
    // bar naming it as Close overlay would be telling the user to press a key that
    // does something else entirely.
    expect(inPane).not.toContain("overlay.close");

    await act(async () => {
      useWorkspace.getState().setPalette(true);
    });

    const inOverlay = keyHints(container).map((hint) => hint.id);
    expect(inOverlay).toContain("overlay.close");
    expect(inOverlay).not.toContain("terminal.clear");
    expect(inOverlay).not.toContain("terminal.selectAll");
  });

  it("the_bar_shows_the_chord_the_user_bound", async () => {
    // ⇧⌘Y is bound to nothing by default, so a cap reading it can only have come from
    // the override in force rather than from the table.
    withBindings({ "terminal.clear": "mod+shift+y" });
    withHintBar();
    const { container } = await mountApp();
    focusPane(container);

    const hints = keyHints(container);
    expect(hints.find((hint) => hint.id === "terminal.clear")?.chord).toBe(
      formatChord("mod+shift+y"),
    );
    // The chord it moved off is not still on screen beside the old label.
    expect(hints.map((hint) => hint.chord)).not.toContain(formatChord("mod+k"));
  });

  it("a_global_binding_the_pane_has_taken_is_not_named", async () => {
    // The reason the bar asks the keymap which bindings are active rather than
    // filtering the table itself: `resolve` checks the pane's bindings before the
    // global ones, so a global whose chord a pane binding already has never fires
    // there. Listing it would be a printed instruction to press a key that does
    // something else — the same defect as a literal chord written beside a control.
    //
    // No shipped chord is bound in two contexts any more — ⌘K was the last one and the
    // palette moving to ⌘P retired it, which `keymap.test.ts` asserts. So the shadow
    // here is made with an override: Select all owns ⌘A in a pane and New pane is moved
    // onto it, which means it has to be computed from the bindings in force rather than
    // from anything written down about a default. It also puts
    // the shadowed binding at the front of the global table, where the bar's own
    // truncation cannot be what hid it.
    withBindings({ "pane.new": "mod+a" });
    withHintBar();
    const { container } = await mountApp();
    focusPane(container);

    const named = keyHints(container).map((hint) => hint.id);
    expect(named).not.toContain("pane.new");
    // Non-vacuity: `pane.new` is the first global in the table and Split right is the
    // second, so a bar that had simply run out of room would have dropped this too.
    expect(named).toContain("pane.split.right");
    expect(named).toContain("terminal.selectAll");
  });

  it("an_action_this_keymap_does_not_carry_out_is_not_named", async () => {
    // The bar is the one place a wrong row is a printed instruction rather than a
    // tooltip nobody reads, so the two kinds of binding that reach nothing through this
    // keymap are left out of it. The composer holds one of each: ⇧⇥ is bound to an
    // agent-mode cycle nothing implements, and ⌘↵ does send — but the composer reads
    // that keystroke itself, so the chord this keymap holds for `composer.send` is not
    // what makes it work and would go on being drawn after somebody moved it.
    //
    // A wide window, and that is load-bearing rather than incidental: the bar draws as
    // many hints as it estimates will fit, and Find in terminal is the seventeenth global
    // in the table, having been the sixteenth until the palette's previous chord took a
    // row of its own. At the 1400px this file otherwise runs at the bar stops long before it,
    // and every absence asserted below would hold because the row ran out of room.
    setWindowWidth(2600);
    withHintBar();
    useWorkspace.setState({ surface: "agents" });
    const { container } = await mountApp();
    act(() => {
      (composerInput(container) as HTMLElement).focus();
    });

    const named = keyHints(container).map((hint) => hint.id);
    expect(named).not.toContain("agent.mode");
    expect(named).not.toContain("composer.send");
    // Find next is the third: bound to ⌘G, dispatched by nothing, and next to Find in
    // terminal in the table — which is what makes the pair a control on the filter
    // rather than on the bar having drawn nothing at all.
    expect(named).not.toContain("search.next");
    expect(named).toContain("search.open");
  });

  it("hiding_the_bar_is_a_setting_rather_than_a_session", async () => {
    withHintBar();
    const { container } = await mountApp();

    const hide = container.querySelector('[data-testid="key-hints-hide"]');
    if (!hide) throw new Error("the bar rendered no way to dismiss it");
    await act(async () => {
      (hide as HTMLButtonElement).click();
    });

    expect(container.querySelector('[data-testid="key-hints"]')).toBeNull();
    // Written to the appearance record, which is what is persisted and reloaded. A
    // dismissal held in component state would pass the line above and bring the bar
    // back on the next launch, which is a control that does nothing lasting.
    expect(useWorkspace.getState().appearance.keyHints).toBe(false);
  });
});
