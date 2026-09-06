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
 *
 * The three claims under it are the narrowing bar, which nothing had driven: a filter with
 * no test is a control that can stop filtering without anything saying so, and the empty
 * state it produces is the one place in this surface where a reader can be left with a
 * blank table and no way back.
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

describe("narrowing the table, and the way back out of an empty one", () => {
  /** Every row's agent cell, which is what a filter or a query is judged on. */
  function shown(container: HTMLElement): string[] {
    return [...container.querySelectorAll('[data-testid="agents-title"]')].map(
      (cell) => cell.textContent ?? "",
    );
  }

  /** Three Threads across three states, so a chip and a query each have something to cut. */
  function mixed(): Record<string, ThreadView> {
    return {
      thr_run: thread({ id: "thr_run", title: "apply the migration", state: "executing" }),
      thr_ask: thread({
        id: "thr_ask",
        title: "delete the vendor tree",
        state: "waiting_for_permission",
      }),
      thr_done: thread({ id: "thr_done", title: "rename the columns", state: "completed" }),
    };
  }

  it("narrows_the_table_to_what_the_query_matches_and_leaves_the_rest_out", () => {
    // Case-insensitive substring over the title, the runtime and the directory, which are
    // the three things a row is actually scanned for. Not fuzzy: a list of a dozen rows
    // wants a query that either matches or plainly does not.
    useWorkspace.setState({ threads: mixed() });
    const view = render(<AgentsSurface />);
    expect(shown(view.container)).toHaveLength(3);

    act(() => {
      fireEvent.change(view.container.querySelector('[data-testid="agents-search"]')!, {
        target: { value: "MIGRATION" },
      });
    });
    expect(shown(view.container)).toEqual(["apply the migration"]);
    // And the count beside the box says what was cut, so a short table is a fact rather
    // than a surface that looks broken.
    expect(view.container.querySelector('[data-testid="agents-count"]')?.textContent).toBe(
      "1 of 3",
    );
  });

  it("filters_to_one_group_when_a_chip_is_pressed_and_says_which", () => {
    useWorkspace.setState({ threads: mixed() });
    const view = render(<AgentsSurface />);

    const chip = [...view.container.querySelectorAll<HTMLButtonElement>(".glow-chip")].find(
      (c) => c.textContent === "Waiting on you",
    );
    expect(chip, "the filter bar drew no Waiting on you chip").toBeDefined();
    act(() => fireEvent.click(chip!));

    expect(shown(view.container)).toEqual(["delete the vendor tree"]);
    // Pressed rather than merely selected in this component's own head: the chip says so
    // to anything that cannot see the fill.
    expect(chip!.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps_the_whole_of_a_name_nobody_measured_in_reach_of_the_cell_that_clips_it", () => {
    // Neither string in this cell is Tervin's to bound. A profile is named by whoever made
    // it and a runtime id can be an ACP agent registered under any id at all, so no width
    // is safe for either and the answer is an ellipsis with the whole of it in a tooltip.
    //
    // `AgentDeck.tsx` held this as a measurement of its own fixed columns, and 2c's
    // retirement task deleted the file with the columns: an agents row is a Glow `Table`
    // cell now and the browser sizes it. What did not change is the reason the tooltip is
    // there, so the claim is asserted here against what the cell actually carries. The
    // working directory rides along with the title because the row gives both one line,
    // and the line is what clips.
    useWorkspace.setState({
      threads: {
        thr_long: thread({
          title: "preserve the scroll region across a reattach without replaying the tail",
          info: { metadata: { cwd: "/Users/dev/Projects/tervin" } } as ThreadView["info"],
        }),
      },
    });
    const view = render(<AgentsSurface />);

    const agent = view.container.querySelector('[data-testid="agents-agent"]')!;
    expect(agent.className, "the agent cell no longer clips").toContain("truncate");

    const title = view.container.querySelector('[data-testid="agents-title"]')!;
    expect(title.className, "the title line no longer clips").toContain("truncate");
    const why = title.getAttribute("title") ?? "";
    expect(why, "the ellipsis eats the title and nothing keeps the rest").toContain(
      "preserve the scroll region across a reattach without replaying the tail",
    );
    expect(why, "the line clips and its directory is not in the tooltip").toContain(
      "/Users/dev/Projects/tervin",
    );
  });

  it("names_a_way_out_of_an_empty_table_and_the_control_performs_it", () => {
    // The claim the Deck's own empty state made and the one a filter bar can lose: a query
    // that matches nothing is said out loud rather than left as a blank table, which reads
    // identically to a workspace that has no agents, and the sentence names a control that
    // is on screen and works.
    useWorkspace.setState({ threads: mixed() });
    const view = render(<AgentsSurface />);
    act(() => {
      fireEvent.change(view.container.querySelector('[data-testid="agents-search"]')!, {
        target: { value: "nothing matches this" },
      });
    });

    const empty = view.container.querySelector('[data-testid="agents-nomatch"] .empty');
    expect(empty, "an empty table said nothing at all").not.toBeNull();
    expect(empty!.textContent).toContain("No Thread matches that.");
    expect(view.container.querySelector('[data-testid="agents-table"]')).toBeNull();

    const clear = empty!.querySelector("button")!;
    expect(clear.textContent).toBe("Clear");
    act(() => fireEvent.click(clear));

    expect(view.container.querySelector('[data-testid="agents-nomatch"]')).toBeNull();
    expect(shown(view.container)).toHaveLength(3);
  });

  it("clears_the_chip_as_well_as_the_query_because_either_can_have_emptied_it", () => {
    // The way out has to undo whatever emptied the table. A Clear that dropped the query
    // and left the chip in force would take a reader from one empty table to another,
    // which is a control that appears to do nothing.
    useWorkspace.setState({ threads: mixed() });
    const view = render(<AgentsSurface />);
    const chip = [...view.container.querySelectorAll<HTMLButtonElement>(".glow-chip")].find(
      (c) => c.textContent === "Failed",
    )!;
    act(() => fireEvent.click(chip));

    const empty = view.container.querySelector('[data-testid="agents-nomatch"] .empty');
    expect(empty, "a filter that matched nothing said nothing at all").not.toBeNull();
    act(() => fireEvent.click(empty!.querySelector("button")!));

    expect(shown(view.container)).toHaveLength(3);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
  });
});
