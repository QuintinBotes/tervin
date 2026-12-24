/**
 * Layout modes are compositions of the five zones, not designs of their own.
 *
 * Spec 15.7 says a mode is a surface plus an inspector state and nothing else, and the
 * value of saying so is negative: it is what stops four layouts existing. So the claims
 * here are as much about what a mode does *not* touch as about what it sets — the third
 * test walks the whole store and names every field that moved, which is the assertion
 * that fails the day somebody gives one mode a width, a dock or a component of its own.
 *
 * The real store and the real actions, with only `settingsSet` stubbed, the way
 * `store.themesync.test.ts` beside it does. Nothing is mounted: a mode is two store
 * writes, so the store is where it can be observed without a DOM in the way. That the
 * rows exist in the palette and run this is `components/palette.layouts.dom.test.tsx`,
 * through the real palette.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import {
  LAYOUT_MODES,
  inspectorVisible,
  useWorkspace,
  type LayoutMode,
  type Surface,
} from "./store";

/** Every settings write the store made, so "and nothing was persisted" is checkable. */
let written: [string, string][];

beforeEach(() => {
  written = [];
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    written.push([key, value]);
  });

  // A known starting arrangement. `panes` and `finishedBlocks` are emptied because
  // `setSurface` also answers the markers of panes that have become visible, and this
  // file is not the place that rule is asserted — with nothing marked those two fields
  // keep their identity, which is what lets the third test read the store by reference.
  useWorkspace.setState({
    surface: "terminal",
    inspectorOpen: false,
    inspectorPin: null,
    panes: {},
    finishedBlocks: {},
    notices: [],
  });
});

/** The mode by id, failing loudly rather than silently testing nothing. */
function mode(id: string): LayoutMode {
  const found = LAYOUT_MODES.find((m) => m.id === id);
  if (!found) throw new Error(`no layout mode is called “${id}”`);
  return found;
}

/** Everything the store holds that is not a function. */
function fields(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(useWorkspace.getState()).filter(([, value]) => typeof value !== "function"),
  );
}

/** The names of the store fields `run` replaced, by identity. */
function changedBy(run: () => void): string[] {
  const before = fields();
  run();
  const after = fields();
  return Object.keys(after)
    .filter((key) => !Object.is(before[key], after[key]))
    .sort();
}

describe("a layout mode arranges the zones that already exist", () => {
  it("terminal_first_shows_the_terminal_and_closes_the_inspector", () => {
    useWorkspace.setState({ surface: "review", inspectorOpen: true });

    useWorkspace.getState().applyLayoutMode(mode("terminal-first"));

    const s = useWorkspace.getState();
    expect({ surface: s.surface, drawn: inspectorVisible(s) }).toEqual({
      surface: "terminal",
      drawn: false,
    });
  });

  it("review_desk_shows_review_with_the_inspector_beside_it", () => {
    useWorkspace.getState().applyLayoutMode(mode("review-desk"));

    const s = useWorkspace.getState();
    expect({ surface: s.surface, drawn: inspectorVisible(s) }).toEqual({
      surface: "review",
      drawn: true,
    });
  });

  it("mission_control_shows_the_agents_surface", () => {
    useWorkspace.getState().applyLayoutMode(mode("mission-control"));

    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("mission_control_leaves_the_inspector_preference_alone_and_hands_it_back_intact", () => {
    // The Agents surface is the Thread, so there is no column beside it to arrange. A
    // mode that wrote `false` here would look like it had done nothing — and then close
    // the inspector on the next surface the user walked onto, which is a preference
    // discarded by a control that never appeared to touch it.
    useWorkspace.setState({ inspectorOpen: true });

    useWorkspace.getState().applyLayoutMode(mode("mission-control"));

    const onAgents = useWorkspace.getState();
    expect(inspectorVisible(onAgents)).toBe(false);
    expect(onAgents.inspectorOpen).toBe(true);
    expect(written).toEqual([]);

    // The half that proves the preference survived rather than merely being unread.
    useWorkspace.getState().setSurface("terminal");
    expect(inspectorVisible(useWorkspace.getState())).toBe(true);
  });

  it("a_mode_changes_the_surface_and_the_inspector_and_leaves_every_other_field_alone", () => {
    interface Case {
      id: string;
      /** An arrangement the mode has to move away from, so it cannot pass by agreeing. */
      from: { surface: Surface; inspectorOpen: boolean };
      changes: string[];
    }
    const cases: Case[] = [
      {
        id: "terminal-first",
        from: { surface: "review", inspectorOpen: true },
        changes: ["inspectorOpen", "surface"],
      },
      {
        id: "mission-control",
        from: { surface: "terminal", inspectorOpen: true },
        changes: ["surface"],
      },
      {
        id: "review-desk",
        from: { surface: "terminal", inspectorOpen: false },
        changes: ["inspectorOpen", "surface"],
      },
      {
        id: "debug-bench",
        from: { surface: "terminal", inspectorOpen: false },
        changes: ["inspectorOpen", "surface"],
      },
    ];

    for (const { id, from, changes } of cases) {
      // A pinned Thread and a selected one among the starting state, because "a mode is
      // an arrangement of zones, not a choice of subject" is a claim that can only fail
      // when there is a subject to lose. `activeThreadId` was left at its default here
      // and the default is `null`, so a mode that cleared it changed nothing this walk
      // could see — and the surface it left behind was the composer where the Thread had
      // been. `app.missioncontrol.dom.test.tsx` caught that on screen; this is the same
      // failure caught one level down, where the message names the field.
      useWorkspace.setState({
        ...from,
        inspectorPin: "thr_pinned",
        activeThreadId: "thr_selected",
      });

      const moved = changedBy(() => useWorkspace.getState().applyLayoutMode(mode(id)));

      expect({ id, moved }).toEqual({ id, moved: changes });
    }
  });

  it("a_modes_inspector_state_is_remembered_the_way_the_chord_s_is", () => {
    // Through `setInspectorOpen`, not through a bare `set`: a layout the user chose and
    // an inspector they opened with `⌘B` are the same preference, and one of them
    // surviving a restart while the other does not would be two answers to one question.
    useWorkspace.getState().applyLayoutMode(mode("review-desk"));

    expect(written).toEqual([["inspectorOpen", "true"]]);
  });

  it("a_mode_is_five_fields_and_none_of_them_is_a_geometry", () => {
    // The same claim as the walk above, made at the definition instead of at the store.
    // Spec 16.6 asks Mission Control for "a compact task timeline" and "a Deck summary",
    // and the tempting way to build either is a width, a dock or a component hung off
    // this table — at which point a mode is a fourth design and the two rows beside it
    // are the odd ones out. A mode names a surface and an inspector state; everything
    // else on the row is the label a reader picks it by.
    //
    // Read off the objects rather than off the type: `LayoutMode` is erased at runtime,
    // and an added field would compile.
    for (const mode of LAYOUT_MODES) {
      expect({ id: mode.id, fields: Object.keys(mode).sort() }).toEqual({
        id: mode.id,
        fields: ["hint", "id", "inspector", "label", "surface"],
      });
    }
  });

  it("no_two_modes_are_the_same_arrangement_under_two_names", () => {
    // This was the guard on the mode that used to be deliberately absent, and it is the
    // reason Debug Bench could not land before spec 21.3: Terminal with a log tab and a
    // diagnostics dock, added to this table without either, could only be `terminal`
    // with the inspector closed — Terminal First wearing a second name and promising a
    // bench it would not deliver. It names the Debug surface now, where both are drawn,
    // and this still fails the day two rows arrange the zones the same way.
    const arrangements = LAYOUT_MODES.map((m) => `${m.surface}/${m.inspector}`);

    expect(new Set(arrangements).size).toBe(LAYOUT_MODES.length);
  });

  it("debug_bench_is_the_surface_that_has_the_log_tab_and_the_dock_rather_than_the_terminal", () => {
    // The claim the absence used to stand in for. Paper Chrome describes Debug Bench as
    // "Terminal with a log tab plus the diagnostics dock", and the tempting reading of
    // that sentence is `surface: "terminal"` — which would put the plain terminal on
    // screen under a name promising a bench, with the log and the dock one surface away.
    // Both of them are on `debug`, so that is what the mode names.
    const bench = mode("debug-bench");

    expect({ surface: bench.surface, inspector: bench.inspector }).toEqual({
      surface: "diagnostics",
      // Open, because selecting a diagnostic moves zone 4's subject to the Thread whose
      // Block produced it — which is how spec 21.3 meets "selected Thread context"
      // without a sixth zone. A bench with the inspector closed has nowhere to put it.
      inspector: true,
    });
  });
});
