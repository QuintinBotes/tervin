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
import { innerTabs } from "./lib/panes";
import * as api from "./lib/api";
import { SURFACES } from "./App";
import { useWorkspace, type Surface } from "./lib/store";
import { t } from "./lib/strings";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  formatChord,
  mergeBindings,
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

/**
 * The Thread composer, which is where a `composer` binding is pressed.
 *
 * Waited for, because the Agents surface is a lazy module: `mountApp` waits for a tab, not
 * for it, and the first mount in a file pays for transforming it.
 */
async function composerInput(container: HTMLElement): Promise<Element> {
  return waitFor(() => {
    const input = container.querySelector('[data-testid="thread-composer"]');
    // Deliberately not `querySelector("textarea")`: the terminal surface is only
    // hidden on the Agents surface, so xterm's own helper textarea is still the first
    // one in the document and a composer claim would be made against a pane.
    if (!input) throw new Error("the Agents surface rendered no composer to press into");
    return input;
  });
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
 * actions that decline when there is nothing to act on — ⌥⇧⌘T with no pane reaches the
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
    binding.when === "terminal" || binding.when === "approval"
      ? paneInput(container)
      : binding.when === "composer"
        ? await composerInput(container)
        : // Outside any pane and any input, which is what `global` means to `App`'s
          // context check — and what an overlay binding needs too, since `overlayOpen`
          // decides that one rather than the element the key came from.
          document.body;

  if (binding.when === "overlay") useWorkspace.getState().setPalette(true);
  // A pane drawing a request Tervin is holding: its Thread runs there and asked.
  if (binding.when === "approval") {
    const state = useWorkspace.getState();
    const paneId = state.tabs[0]!.activePaneId!;
    act(() =>
      useWorkspace.setState({
        panes: { ...state.panes, [paneId]: { ...state.panes[paneId]!, threadId: "thr_keys" } },
        pendingApprovals: [{ ...pendingRequest(), thread_id: "thr_keys" }],
      }),
    );
  }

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

/**
 * The actions with an action and no default chord.
 *
 * `keys: ""` in `DEFAULT_BINDINGS`: the five places under More since spec 048 (spec 010
 * added Graph and spec 011 built Usage), where the digits stop at the four primary places,
 * New pane and Swap pane with next since spec 051, whose chords went to New tab and
 * Next tab, and the two of #978 a pane's menu already offers, the Git worktree tab of #982, and the three for tabs in a split of #1030. Each is bound by whoever
 * wants it bound. Written out so that another action
 * losing its chord is a failure here rather than one fewer press.
 */
const NO_DEFAULT_CHORD = [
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
];

/**
 * The chords spec 048 took away from surfaces and gave to nothing: ⌘5 to ⌘0, ⇧⌘8, ⇧⌘9.
 *
 * Each is a chord a person's hands may still know, and each is free for a user to put one
 * of the four unbound places on, which is what the tests below do with them.
 */
const FORMER_SURFACE_CHORDS: [string, boolean][] = [
  ["5", false],
  ["6", false],
  ["7", false],
  ["8", false],
  ["9", false],
  ["0", false],
  ["8", true],
  ["9", true],
];

describe("which bindings actually do something", () => {
  it("an_action_marked_window_consumes_its_chord_and_one_marked_none_does_not", async () => {
    let dispatched = 0;
    let inert = 0;
    const noChord: string[] = [];

    for (const binding of DEFAULT_BINDINGS) {
      const status = ACTION_STATUS[binding.id];
      // That every binding has one is `keymap.test.ts`'s claim, not this file's.
      if (!status) throw new Error(`${binding.id} has no ACTION_STATUS entry`);
      // A row with no default chord has nothing to press. It is counted, not skipped, and
      // `a_place_with_no_default_chord_answers_the_chord_a_user_gives_it` presses each of
      // them under an override, so "marked window" is still held for all of them.
      if (binding.keys === "") {
        noChord.push(binding.id);
        continue;
      }
      // Asserted below instead: what it reaches is not the window handler, so the
      // press proves nothing about whether the action works.
      if (status.where === "component") continue;

      const reached = await pressWhereItApplies(binding);
      // Answered only while an inline suggestion is drawn, and none is here: these two have to
      // reach the program. `terminal-suggest.dom.test.tsx` runs them with one drawn (#972).
      // The text field's is the same, with no field here: `terminal-commandfield.dom.test.tsx` (#1032).
      if (binding.id.startsWith("suggestion.") || binding.id === "terminal.commandField") {
        expect(reached, binding.id).toBe(true);
        continue;
      }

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
    expect(noChord.sort()).toEqual(NO_DEFAULT_CHORD);
  }, EVERY_BINDING_TIMEOUT_MS);

  it("a_place_with_no_default_chord_answers_the_chord_a_user_gives_it", async () => {
    // The half of the loop above that an empty chord cannot be pressed for. Each of the
    // five is marked as dispatched by the window handler, so each has to consume a chord
    // and land on its own surface once somebody binds one, or Settings is offering a row
    // that records a key and does nothing with it. Spec 051's two pane actions below hold 8
    // and 9, so Graph is given 0 and Usage a letter no default holds.
    const given: [string, string, Surface][] = [
      ["surface.history", "5", "history"],
      ["surface.graph", "0", "graph"],
      ["surface.diagnostics", "6", "diagnostics"],
      ["surface.settings", "7", "settings"],
      ["surface.usage", "y", "usage"],
    ];
    // And the two pane actions, each answered by its own change to the tab.
    const panes: [string, string][] = [
      ["pane.new", "8"],
      ["pane.swap", "9"],
      ["pane.tab.new", "q"],
    ];
    // And those a terminal answers, each of which says what came of it.
    const inTerminal: [string, string, string][] = [
      ["terminal.copyJoined", "u", t("pane.copy.joined.none")],
      ["terminal.mouse", "o", t("pane.mouse.kept")],
      ["terminal.showCovered", "l", t("cover.none")],
      // Docking the only pane there is (#930).
      ["pane.dock.bottom", ";", t("aside.onlyTab")],
      ["pane.dock.left", "i", t("aside.onlyTab")],
      ["pane.dock.right", "'", t("aside.onlyTab")],
      // The only pane there is (#1030).
      ["pane.tab.join", "h", t("innerTabs.noNeighbour")],
      ["pane.tab.leave", "s", t("innerTabs.none")],
      ["pane.window", "m", t("windowMove.starting")],
      ["tab.window", "x", t("windowMove.starting")],
    ];
    // Asks for a branch and opens nothing yet: what it opens is `templates.dom.test.tsx`'s.
    const asks: [string, string][] = [["tab.worktree", "j"]];
    // Hides and shows the strip: `app.hiddentabs.dom.test.tsx` holds what is drawn.
    const strip: [string, string][] = [["tabstrip.toggle", "z"]];
    const all = [...given, ...panes, ...inTerminal, ...asks, ...strip];
    expect(all.map(([id]) => id).sort()).toEqual(NO_DEFAULT_CHORD);
    for (const [id] of all) expect(ACTION_STATUS[id]?.where, id).toBe("window");

    withBindings(Object.fromEntries(all.map(([id, key]) => [id, `mod+${key}`])));
    const { container } = await mountApp();
    for (const [id, key, notice] of inTerminal) {
      expect(pressKey(paneInput(container), key, { meta: true }).reachedTarget, id).toBe(false);
      expect(useWorkspace.getState().notices, id).toContain(notice);
    }
    for (const [id, key, surface] of given) {
      const { reachedTarget } = pressKey(document.body, key, { meta: true });
      expect({ id, surface: useWorkspace.getState().surface, reachedTarget }).toEqual({
        id,
        surface,
        reachedTarget: false,
      });
    }

    for (const hidden of [true, false]) {
      expect(pressKey(document.body, "z", { meta: true }).reachedTarget).toBe(false);
      expect(useWorkspace.getState().appearance.tabStripHidden).toBe(hidden);
    }

    const tab = () => useWorkspace.getState().tabs[0]!;
    expect(pressKey(document.body, "8", { meta: true }).reachedTarget).toBe(false);
    const root = tab().root;
    expect(root?.type === "split" ? root.children.map((c) => c.type) : []).toEqual(["leaf", "leaf"]);
    const before = JSON.stringify(tab().root);
    expect(pressKey(document.body, "9", { meta: true }).reachedTarget).toBe(false);
    expect(JSON.stringify(tab().root)).not.toBe(before);
    expect(pressKey(document.body, "q", { meta: true }).reachedTarget).toBe(false);
    expect(innerTabs(tab().root!, tab().activePaneId!)).toHaveLength(2);
  });

  // Was `mod_1_to_mod_0_and_the_two_shifted_chords_reach_the_twelve_surfaces`. What it
  // proved is kept, the chord landing on the *right* surface; the list is five long now.
  it("mod_1_to_mod_4_and_mod_comma_reach_their_surfaces", async () => {
    // The loop above proves each of these chords is consumed. It cannot prove they are
    // consumed by the *right* surface, and that is the half every renumbering moves. This
    // is the fifth: Debug and Tasks went in at 5 and 6, then the Ledger arrived, then the
    // redesign put Agents second, then the v3 shell numbered ten digits and two shifted
    // chords across twelve surfaces, and spec 048 keeps four. A binding table with them
    // in the wrong order, or a dispatch pasted from the row above it, would pass every
    // other assertion in this file.
    //
    // **The digits are the sidebar's four primary places, in the sidebar's order.** The
    // places under More have no digit, which is the test above; the chords that used to
    // reach them are the test below.
    //
    // **⌘, is the fifth press and is not a digit.** It is a second action id,
    // `settings.open`, and since `surface.settings` has no default chord it is the only
    // default that reaches Settings at all. It is pressed last, from Review, so the move
    // it makes is a real one rather than a surface that was already showing.
    const order: [string, Surface][] = [
      ["1", "terminal"],
      ["2", "board"],
      ["3", "agents"],
      ["4", "review"],
      [",", "settings"],
    ];
    // The digits are the primary places and nothing else, read from the one list so a
    // fifth primary place without a digit fails here.
    expect(order.slice(0, 4).map(([, surface]) => surface)).toEqual(
      SURFACES.filter((s) => s.primary).map((s) => s.id),
    );

    await mountApp();
    for (const [key, surface] of order) {
      const chord = `mod+${key}`;
      const { reachedTarget } = pressKey(document.body, key, { meta: true });
      expect(
        { chord, surface: useWorkspace.getState().surface, reachedTarget },
        `${formatChord(chord)} did not land on ${surface}`,
      ).toEqual({ chord, surface, reachedTarget: false });
    }
  });

  it("the_chords_that_used_to_reach_a_surface_reach_the_program_in_the_pane", async () => {
    // ⌘5 to ⌘0, ⇧⌘8 and ⇧⌘9 were Settings, Overview, Runs, Insights, Review, the Ledger,
    // History and Debug. Nothing is bound to them now, and the load-bearing invariant is
    // that an unhandled key reaches the terminal: a dispatch left behind for an action
    // that no longer exists would swallow the key and move nothing.
    const { container } = await mountApp();
    const input = paneInput(container);
    const before = useWorkspace.getState().surface;

    for (const [key, shift] of FORMER_SURFACE_CHORDS) {
      const chord = `mod+${shift ? "shift+" : ""}${key}`;
      const { reachedTarget } = pressKey(input, key, { meta: true, shift });
      expect(
        { chord, surface: useWorkspace.getState().surface, reachedTarget },
        `${formatChord(chord)} is bound to nothing and did not reach the pane`,
      ).toEqual({ chord, surface: before, reachedTarget: true });
    }
  });

  it("a_stored_override_for_a_surface_that_is_gone_dispatches_nothing_and_is_kept", async () => {
    // A record written before spec 048 can hold a chord for Specs, which is a view of
    // Board now and has no action. The chord the user chose is not thrown away, because
    // dropping it would lose a decision without saying so, and it is not carried to some
    // other place either, because nobody chose that.
    const stored: BindingOverrides = { "surface.specs": "mod+shift+y" };
    withBindings(stored);
    const { container } = await mountApp();
    const before = useWorkspace.getState().surface;

    const { reachedTarget } = pressKey(paneInput(container), "y", { meta: true, shift: true });

    expect(reachedTarget).toBe(true);
    expect(useWorkspace.getState().surface).toBe(before);
    expect(useWorkspace.getState().keybindings).toEqual(stored);
    expect(mergeBindings(useWorkspace.getState().keybindings).orphans).toEqual(["surface.specs"]);
  });

  it("a_stored_override_for_debug_reaches_diagnostics_and_the_record_is_not_rewritten", async () => {
    // The one removed id that was a rename. The surface is the same place under a new
    // name, so the chord the user gave it follows; the stored record keeps the old id, so
    // an older build opened on the same settings still finds its binding.
    const stored: BindingOverrides = { "surface.debug": "mod+shift+y" };
    withBindings(stored);
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "y", { meta: true, shift: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().surface).toBe("diagnostics");
    expect(useWorkspace.getState().keybindings).toEqual(stored);
    expect(mergeBindings(stored).orphans).toEqual([]);
  });

  it("a_held_dictate_chord_is_one_press_and_never_reaches_the_program", async () => {
    const { container } = await mountApp();
    useWorkspace.setState({ notices: [] });
    const held = { shift: true, meta: true, repeat: true };
    expect(pressKey(paneInput(container), "M", held).reachedTarget).toBe(false);
    expect(useWorkspace.getState().notices).toEqual([]);
    // The first press says that it is off, which is how a press shows here.
    pressKey(paneInput(container), "M", { shift: true, meta: true });
    expect(useWorkspace.getState().notices).toEqual([t("dictation.off")]);
  });

  it("mod_k_opens_the_palette_with_a_pane_focused", async () => {
    // ⌘K cleared the screen in a pane and opened the palette everywhere else until spec
    // 048. The sidebar's Search row names ⌘K and is on screen beside the terminal, so
    // the chord has to mean the palette there too; clearing moved to ⇧⌘K.
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "k", { meta: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(DEFAULT_BINDINGS.find((b) => b.id === "terminal.clear")).toMatchObject({
      keys: "mod+shift+k",
      when: "terminal",
    });
  });

  // Was `every_surface_in_the_one_list_has_a_chord_and_a_status_and_no_other_id_does`. An
  // action rather than a chord, because five of them have no default chord. Every surface,
  // since spec 011 built Usage, the one that was hidden while it was not built.
  it("every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does", () => {
    // The two files this claim spans cannot see each other: `App.tsx` imports
    // `lib/keymap.ts`, so the keymap writes the surface ids a second time and something
    // outside both has to hold them together. This is that something, and it is the
    // guard CLAUDE.md's one-list rule needs where a literal was unavoidable.
    const ids = SURFACES.map((surface) => `surface.${surface.id}`).sort();
    expect(ids, "Usage is in the list and has an action").toContain("surface.usage");

    expect(
      DEFAULT_BINDINGS.filter((b) => b.id.startsWith("surface.")).map((b) => b.id).sort(),
      "a surface in the one list with no action, or an action naming a surface that is gone",
    ).toEqual(ids);
    expect(
      Object.keys(ACTION_STATUS).filter((id) => id.startsWith("surface.")).sort(),
      "a surface in the one list with no ACTION_STATUS row, or a row for a surface that is gone",
    ).toEqual(ids);
  });

  it("every_surface_binding_is_labelled_for_the_surface_the_one_list_names", () => {
    // The ids agree above; this is the words. A binding's label is the sentence a person
    // reads in the keyboard reference and in the palette, so "Plan surface" over a
    // sidebar row saying Review is two names for one place in front of the same reader.
    //
    // It has a second reader that cannot say this for itself. `tests/e2e/visual.ts`'s
    // `surfaceRoute` takes the name the navigation draws off this label, because `App.tsx`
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

  it("no_chord_without_command_answers_a_pending_request", async () => {
    // ⇧⌘A was labelled "Approve pending request" and approved nothing; it is gone from the
    // keymap (spec 048 T049), and no chord approves. The one chord that answers at all is
    // Cmd+. in a pane drawing the request, and it only denies
    // (`app.approval.inline.dom.test.tsx`). This presses the old chord with a request
    // pending and asks the two questions that matter: was anything resolved, and does the
    // request still need an answer.
    const resolve = vi.spyOn(api, "rulesResolve");
    useWorkspace.setState({ pendingApprovals: [pendingRequest()] });
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "a", {
      meta: true,
      shift: true,
    });

    expect(resolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    // And it is not swallowed on the way past: an unbound chord reaches the program.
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
    expect(document.querySelector('[data-testid="workflows-close"]')).toBeTruthy();

    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().workflowsOpen).toBe(false);
    expect(document.querySelector('[data-testid="workflows-close"]')).toBeNull();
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
    expect(document.querySelector('[aria-label="Project directory"]')).toBeTruthy();

    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().workspaceDirOpen).toBe(false);
    expect(document.querySelector('[aria-label="Project directory"]')).toBeNull();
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
    const composer = await composerInput(container);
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
function paletteRows(): { label: string; hint: string | null }[] {
  // Read from the document: the palette is a Base UI dialog since spec 048, and that is
  // portalled to `document.body` rather than drawn inside the app's container.
  const rows = [...document.querySelectorAll('[data-testid="palette-result"]')];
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

/**
 * The rows the palette draws for a query.
 *
 * Typed rather than read off the untyped list, because with nothing typed each of the
 * palette's four groups shows at most ten rows and most actions are past that.
 */
function paletteRowsFor(query: string): { label: string; hint: string | null }[] {
  const input = document.querySelector('[data-testid="palette-input"]');
  if (!input) throw new Error("the palette is not open, so there is nothing to type into");
  fireEvent.change(input, { target: { value: query } });
  return paletteRows();
}

/** Open the palette the way the Search button does, rather than through a chord. */
async function openPalette(): Promise<void> {
  await act(async () => {
    useWorkspace.getState().setPalette(true);
  });
}


it("resetting_the_font_size_goes_back_to_ghosttys_size_and_goes_on_following_it", async () => {
  vi.spyOn(api, "ghosttyConfig").mockResolvedValue({
    files: [{ path: "~/.config/ghostty/config", problem: null }],
    lines: [{ file: 0, line: 1, key: "font-size", value: "18", action: null, problem: null }],
    themes: [],
  });
  await mountApp();
  const s = () => useWorkspace.getState();
  await act(async () => s().setAppearance({ ghosttyConfig: true }));
  await waitFor(() => expect(s().appearance.fontSize).toBe(18));
  act(() => void pressKey(document.body, "=", { meta: true }));
  expect(s().appearance.fontSize).toBe(19);
  act(() => void pressKey(document.body, "0", { meta: true, shift: true }));
  expect(s().appearance.fontSize).toBe(18);
  expect(s().ghostty.kept).not.toContain("fontSize");
});

describe("the chords the interface names", () => {
  it("the_palette_shows_the_chord_the_user_actually_bound", async () => {
    // ⇧⌘Y is bound to nothing by default, so a hint reading it can only have come from
    // the override in force.
    withBindings({ "pane.new": "mod+shift+y" });
    await mountApp();
    await openPalette();

    // Every row read on the way, so the "nowhere" claim below is made over all of them.
    const seen: { label: string; hint: string | null }[] = [];
    const hintFor = (label: string) => {
      const rows = paletteRowsFor(label);
      seen.push(...rows);
      return rows.find((r) => r.label === label)?.hint;
    };

    expect(hintFor("New pane")).toBe(formatChord("mod+shift+y"));
    // The three entries the palette names differently from the keymap. Their hints are
    // the binding's, looked up across the gap, and a lookup that silently found nothing
    // would leave these null rather than wrong.
    expect(hintFor("Split right")).toBe(formatChord("mod+d"));
    expect(hintFor("Split down")).toBe(formatChord("mod+shift+d"));
    expect(hintFor("Open settings")).toBe(formatChord("mod+,"));
    // The one the palette had wrong in a second way: ⇧⌘↵, which is `pane.zoom`.
    expect(hintFor("Zoom pane")).toBe(formatChord("mod+shift+enter"));

    // And the chord New pane moved off is nowhere: an exact-element check, so ⌥⌘T on
    // Detach pane, which is still correct, is not mistaken for it. Over the rows of every
    // query above and of "pane", which is where a stale ⌘T would be.
    seen.push(...paletteRowsFor("pane"));
    expect(seen.map((r) => r.label)).toContain("Detach pane to new tab");
    expect(seen.map((r) => r.hint)).not.toContain(formatChord("mod+t"));

    // Modifier order, which is the other half of "comes from the keymap". `formatChord`
    // emits ⌃⌥⇧⌘ in that order and never puts Command first; two of the literals it
    // replaced were written ⌘⇧, so a single one left behind fails here by shape rather
    // than by anyone noticing it. The whole document, because the palette is portalled
    // out of the app's container.
    expect(document.body.textContent).not.toContain("⌘⇧");
  });

  it("an_action_left_unbound_has_no_chord_beside_it", async () => {
    // `null` is a deliberate unbinding, and `keysFor` answers null for it. The row has
    // to stay — the palette is how the action is reached once its chord is gone — and it
    // has to stop naming a key. A stale hint here would be the worst of the three
    // outcomes: an instruction to press something that now reaches the shell.
    withBindings({ "pane.new": null });
    await mountApp();
    await openPalette();

    const row = paletteRowsFor("New pane").find((r) => r.label === "New pane");
    expect(row, "the unbound action lost its palette entry as well as its chord").toBeTruthy();
    expect(row!.hint).toBeNull();
  });

  it("a_hint_outside_the_palette_follows_its_binding_too", async () => {
    // Two more sentences that named a chord as a literal, in the two places a user is
    // most likely to read one: the notice on a pane whose process has ended, and the
    // Deck's own New Thread button, Start agent since spec 048 — which was written ⌘⇧I, an order `formatChord` does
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
      (b) => b.textContent === "Start agent",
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
    await mountApp();
    await openPalette();

    const row = paletteRowsFor("Zoom pane").find((r) => r.label === "Zoom pane");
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
    // No shipped chord is bound in two contexts any more. ⌘K was the last one, and spec
    // 048 retired it by moving Clear terminal to ⇧⌘K, which `keymap.test.ts` asserts. So the shadow
    // here is made with an override: Select all owns ⌘A in a pane and New pane is moved
    // onto it, which means it has to be computed from the bindings in force rather than
    // from anything written down about a default. It also puts
    // the shadowed binding at the front of the global table, where the bar's own
    // truncation cannot be what hid it.
    withBindings({ "pane.new": "mod+a" });
    // Wide enough beside the sidebar for the split's row, which is past the pane's own.
    setWindowWidth(2600);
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
    // many hints as it estimates will fit, and Find in terminal comes after every pane and
    // tab row in the table, which since spec 051's directional rows is near thirty of
    // them. At the 1400px this file otherwise runs at the bar stops long before it, and
    // every absence asserted below would hold because the row ran out of room.
    setWindowWidth(6800);
    withHintBar();
    useWorkspace.setState({ surface: "agents" });
    const { container } = await mountApp();
    const composer = await composerInput(container);
    act(() => {
      (composer as HTMLElement).focus();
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

  it("the_bar_counts_the_room_beside_the_sidebar_and_never_clips_its_own_hide", async () => {
    setWindowWidth(1400);
    withHintBar();
    const { container } = await mountApp();
    act(() => useWorkspace.setState({ railExpanded: true }));
    const beside = keyHints(container).length;
    act(() => useWorkspace.setState({ railExpanded: false }));
    expect(beside).toBeLessThan(keyHints(container).length);

    // The hints are the part that clips, so a set wider than the estimate cannot take the
    // way out of the bar with it.
    const clipped = container.querySelector('[data-testid^="key-hint-"]')!.parentElement!;
    expect(clipped.className).toContain("overflow-hidden");
    expect(clipped.contains(container.querySelector('[data-testid="key-hints-hide"]'))).toBe(false);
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
