/**
 * @vitest-environment jsdom
 *
 * What the Deck draws that is not an agent, and how much of it a reader has to pass.
 *
 * The Deck is a list somebody scans, and everything above the first row and beside every
 * row is something they scan past. Neither of the two facts below is a rendering defect —
 * every control worked, and every existing test on this surface passed while both were
 * true. They are facts about the *arrangement*, which is the thing no test in this
 * repository was measuring:
 *
 * The band claim moved with the Thread list into
 * `surfaces/terminal/threads.chrome.dom.test.tsx`, where the list is drawn now. What is
 * left is the half about a row's own controls, which the Deck still draws on the Agents
 * surface until Task 3 re-composes it.
 *
 * - **The three controls a row can carry followed two rules.** Rename and Forget wait for
 *   the row to be hovered or focused; Plan was drawn permanently. A dozen agents that had
 *   each proposed a plan is a dozen buttons standing in the lane the eye runs down to
 *   compare one row's state against the next's.
 *
 * Both are asserted structurally — which element is whose parent, and which class each
 * control wears — because that is what the change actually is. The words are unchanged
 * and a claim about them would pass either way.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../lib/store";
import { AgentDeck } from "./AgentDeck";

/** A Thread as the Deck receives one. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_deck",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/**
 * Six rows, every one of them stored and every one of them carrying a plan.
 *
 * Six rather than five because the filter box's threshold is five and a list sitting
 * exactly on a threshold is a test that passes on the boundary and says nothing about
 * either side of it. `storedOnly` is what puts Forget all and the per-row Forget on
 * screen, and `hasPlan` is what puts Plan there — so this is the workspace in which every
 * control the Deck has is drawn at once, which is the only one where their arrangement
 * can be compared.
 */
function busy(): Record<string, ThreadView> {
  return Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      `thr_${i}`,
      thread({
        id: `thr_${i}`,
        title: `thread number ${i}`,
        storedOnly: true,
        hasPlan: true,
      }),
    ]),
  );
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "agents",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    keybindings: {},
    threadsLoaded: "loaded",
  });
});

describe("the controls a Deck row carries", () => {
  it("hides_all_three_until_the_row_is_hovered_or_focused_rather_than_two_of_three", () => {
    useWorkspace.setState({ threads: busy() });
    const view = render(<AgentDeck />);

    // `.deck-row .tree-row-action` is the rule that hides them and
    // `.deck-row:hover`/`:focus-within` is what reveals them, both in `base.css` and both
    // pinned by `design/components.test.ts`. What is asserted here is that each control
    // is in the group that rule names — jsdom lays nothing out, so the visibility itself
    // is the stylesheet's claim rather than this file's.
    for (const id of ["deck-open-plan", "deck-rename-thread", "deck-forget-thread"]) {
      const control = view.getAllByTestId(id)[0]!;
      expect(
        control.classList.contains("tree-row-action"),
        `${id} is drawn on every row rather than on the row being used`,
      ).toBe(true);
      // In the row and not in the row's button: a `<button>` may not contain another,
      // and a control folded into the row's accessible name is one a screen reader
      // cannot offer separately.
      expect(control.closest("button")).toBe(control);
      expect(control.closest(".deck-row")).not.toBeNull();
    }
  });

  it("still_draws_plan_only_where_there_is_a_plan_to_open", () => {
    // The reveal changed and the condition did not. A route to an empty surface is the
    // control this product spends its time removing, so a Thread that proposed nothing
    // gets no button — hidden or otherwise.
    useWorkspace.setState({ threads: { thr_deck: thread({ hasPlan: false }) } });
    const view = render(<AgentDeck />);
    expect(view.queryByTestId("deck-open-plan")).toBeNull();
  });
});
