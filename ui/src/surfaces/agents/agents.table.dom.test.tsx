/**
 * @vitest-environment jsdom
 *
 * What a row of the agents table carries that is not an answer, and how much of it a
 * reader has to pass.
 *
 * The table is a list somebody scans, and everything beside every row is something they
 * scan past. Neither of the two facts below is a rendering defect: every control worked,
 * and every existing test on this surface passed while both were true. They are facts
 * about the *arrangement*, which is the thing no test in this repository was measuring.
 *
 * **The three controls a Deck row carried followed two rules.** Rename and Forget waited
 * for the row to be hovered or focused; Plan was drawn permanently, so a dozen agents that
 * had each proposed a plan was a dozen buttons standing in the lane the eye runs down to
 * compare one row's state against the next's. The redesign's answer is not a better reveal
 * but one control: every row action is a kebab row, so the lane holds one glyph whatever a
 * Thread has been doing. The claim is the same one and it is asserted the same way, by
 * counting what stands in the row rather than by reading any word.
 *
 * **A route to a plan is still offered only where there is a plan.** The reveal changed and
 * the condition did not: a route to an empty surface is the control this product spends its
 * time removing.
 *
 * The band claim these two used to sit beside moved with the Thread list into
 * `surfaces/terminal/threads.chrome.dom.test.tsx`, where that list is drawn now.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { AgentsSurface } from "./AgentsSurface";

/** A Thread as the surface receives one. */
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
 * Six rather than five because the Deck's search box appeared at five, and a list sitting
 * exactly on a threshold is a test that passes on the boundary and says nothing about
 * either side of it. `storedOnly` is what puts Forget in the menu and `hasPlan` is what
 * puts Plan there, so this is the workspace in which every action a row has is offered at
 * once, which is the only one where their arrangement can be compared.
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

beforeAll(() => {
  // The surface draws a Thread's timeline where one is selected, and jsdom implements
  // neither call. They exist in every real browser and in the WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "agents",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    agents: null,
    keybindings: {},
    threadsLoaded: "loaded",
  });
});

describe("the controls a row of the agents table carries", () => {
  it("keeps_every_row_action_in_one_kebab_rather_than_three_controls_in_the_lane", () => {
    useWorkspace.setState({ threads: busy() });
    const view = render(<AgentsSurface />);

    const rows = view.container.querySelectorAll(".glow-row");
    expect(rows, "the surface drew no agent rows").toHaveLength(6);
    for (const row of rows) {
      // One control in the row, and it is the menu. Not "at most one": a row with no way
      // into its actions at all would also satisfy a ceiling, and the point of the kebab
      // is that every row has the same one whatever that Thread has done.
      const controls = row.querySelectorAll("button");
      expect(
        controls.length,
        `a row draws ${controls.length} controls in the lane the eye runs down`,
      ).toBe(1);
      expect(controls[0]!.className).toContain("glow-kebab-trigger");
    }
  });

  it("still_draws_plan_only_where_there_is_a_plan_to_open", () => {
    // The reveal changed and the condition did not. A route to an empty surface is the
    // control this product spends its time removing, so a Thread that proposed nothing gets
    // no row in the menu, hidden or otherwise.
    useWorkspace.setState({ threads: { thr_deck: thread({ hasPlan: false }) } });
    const view = render(<AgentsSurface />);

    act(() => {
      fireEvent.click(view.container.querySelector(".glow-kebab-trigger")!);
    });
    const rows = [...view.container.querySelectorAll(".glow-kebab-row")].map(
      (row) => row.textContent ?? "",
    );
    expect(rows).not.toContain("Plan");
    // And the menu is not empty, so the assertion above is about the plan rather than
    // about a menu that failed to open.
    expect(rows).toContain("Open in Terminal");

    cleanup();
    useWorkspace.setState({ threads: { thr_deck: thread({ hasPlan: true }) } });
    const withPlan = render(<AgentsSurface />);
    act(() => {
      fireEvent.click(withPlan.container.querySelector(".glow-kebab-trigger")!);
    });
    expect(
      [...withPlan.container.querySelectorAll(".glow-kebab-row")].map((row) => row.textContent),
    ).toContain("Plan");
  });
});
