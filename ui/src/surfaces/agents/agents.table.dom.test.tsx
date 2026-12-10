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
 * **A row draws Open, and Stop where it works, and keeps everything else in one menu.**
 * That is the design's row since spec 048. The Deck's rows once carried Rename, Forget and
 * Plan in the lane the eye runs down; the menu is still where those go.
 *
 * **A route to a plan is still offered only where there is a plan.** The reveal changed and
 * the condition did not: a route to an empty surface is the control this product spends its
 * time removing.
 *
 * The band claim these two used to sit beside moved with the Thread list into
 * `surfaces/terminal/threads.chrome.dom.test.tsx`, where that list is drawn now.
 *
 * The narrowing bar left with spec 048's phase 4: the design groups the agents under
 * Waiting on you, Running and Finished and draws no search or filter over them.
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
  it("draws_open_on_every_row_and_keeps_the_rest_in_one_kebab", () => {
    // The design draws Open and, where it works, Stop on a row. Everything else a row can
    // do (its terminal, its plan, forgetting it) stays in one menu, the same on every row.
    useWorkspace.setState({ threads: busy() });
    const view = render(<AgentsSurface />);

    const rows = view.container.querySelectorAll('[data-testid="agents-row"]');
    expect(rows, "the surface drew no agent rows").toHaveLength(6);
    for (const row of rows) {
      const controls = [...row.querySelectorAll("button")];
      expect(controls.map((b) => b.textContent)).toContain("Open");
      // Stored records: nothing is running, so nothing is offered to stop.
      expect(row.querySelector('[data-testid="agents-stop"]')).toBeNull();
      expect(row.querySelectorAll('[data-slot="row-menu-trigger"]')).toHaveLength(1);
    }
  });

  it("still_draws_plan_only_where_there_is_a_plan_to_open", () => {
    // The reveal changed and the condition did not. A route to an empty surface is the
    // control this product spends its time removing, so a Thread that proposed nothing gets
    // no row in the menu, hidden or otherwise.
    useWorkspace.setState({ threads: { thr_deck: thread({ hasPlan: false }) } });
    const view = render(<AgentsSurface />);

    act(() => {
      fireEvent.click(view.container.querySelector('[data-slot="row-menu-trigger"]')!);
    });
    const rows = [...document.querySelectorAll('[role="menuitem"]')].map(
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
      fireEvent.click(withPlan.container.querySelector('[data-slot="row-menu-trigger"]')!);
    });
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent),
    ).toContain("Plan");
  });
});

describe("a row's words", () => {
  it("keeps_the_whole_of_a_name_nobody_measured_on_screen_rather_than_clipping_it", () => {
    // Neither string in this cell is Tervin's to bound. A profile is named by whoever made
    // it and a runtime id can be an ACP agent registered under any id at all. The row wraps
    // rather than clipping since spec 048, and the title's tooltip still carries where it
    // works, which the row does not draw.
    useWorkspace.setState({
      threads: {
        thr_long: thread({
          title: "preserve the scroll region across a reattach without replaying the tail",
          info: { metadata: { cwd: "/Users/dev/Projects/tervin" } } as ThreadView["info"],
        }),
      },
    });
    const view = render(<AgentsSurface />);

    const title = view.container.querySelector('[data-testid="agents-title"]')!;
    expect(title.textContent).toBe(
      "preserve the scroll region across a reattach without replaying the tail",
    );
    expect(title.className, "the title clips").not.toContain("text-ellipsis");
    expect(title.getAttribute("title") ?? "", "the directory left the tooltip").toContain(
      "/Users/dev/Projects/tervin",
    );
  });
});

describe("the Role a row names (spec 005, US4)", () => {
  it("a_thread_with_a_role_draws_its_tile_and_name", () => {
    useWorkspace.setState({
      threads: {
        thr_deck: thread({
          role: { id: "role_7f", name: "Tester", glyph: "tester", colour: "#4ADE80" },
        }),
      },
    });
    const view = render(<AgentsSurface />);
    const role = view.getByTestId("agents-role");
    expect(role.textContent).toBe("Tester");
    expect(role.querySelector<HTMLElement>('[data-role="tester"]')!.style.color).toBe("rgb(74, 222, 128)");
  });

  it("a_thread_launched_plan_only_says_so_and_what_that_covers", () => {
    useWorkspace.setState({
      threads: {
        thr_deck: thread({
          role: { id: "r", name: "Reviewer", glyph: null, colour: "#4ADE80", permission: "plan" },
        }),
      },
    });
    const role = render(<AgentsSurface />).getByTestId("agents-role");
    expect(role.textContent).toBe("Reviewer · plan only");
    expect(role.title).toContain("asks Tervin about");
  });

  it("a_thread_without_one_draws_no_tile_and_the_words_no_role", () => {
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const view = render(<AgentsSurface />);
    const role = view.getByTestId("agents-role");
    expect(role.textContent).toBe("no role");
    expect(role.querySelector("[data-role]")).toBeNull();
  });

  it("nothing_in_agents_draws_custom_for_a_thread_with_no_role", () => {
    // `custom` is a shape somebody picks; a Thread with no Role is not one (R5).
    useWorkspace.setState({ threads: busy() });
    const view = render(<AgentsSurface />);
    expect(view.container.querySelector('[data-role="custom"]')).toBeNull();
    expect(document.querySelector('[data-role="custom"]')).toBeNull();
  });
});
