/**
 * @vitest-environment jsdom
 *
 * The waiting slot: the one place in the window that says who is waiting on you.
 *
 * It is always drawn. Quiet, it is an outlined row with a check and a sentence; with
 * something waiting it is a solid block in the attention colour, one row per agent. The
 * colour is never the statement: the glyph and the words are, and these tests read those.
 * That the attention colour is read by this file and by no surface is held over the
 * sources by `design/tailwind-usage.test.ts`.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type * as api from "@/lib/api";
import { leaf } from "@/lib/panes";
import { threadsNeedingUser, useWorkspace, waitingItems, type ThreadView } from "@/lib/store";
import { WaitingBlock } from "./WaitingBlock";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_1",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "claude-1",
    state: "waiting_for_permission",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  };
}

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_1",
    thread_id: "thr_1",
    action: "git push --force-with-lease",
    cwd: "/Users/dev/code/shop-api",
    host: null,
    actor: "agent",
    risk: { level: "high", reasons: [], categories: [], matched_rule: null, enforceable: true },
    reason: "",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [],
    ...over,
  } as api.ApprovalRequest;
}

beforeEach(() => {
  useWorkspace.setState({
    surface: "board",
    boardView: "tasks",
    threads: {},
    pendingApprovals: [],
    panes: {
      pane_1: { id: "pane_1", title: "Shell", cwd: "/", threadId: "thr_1", exited: false, exitCode: null, bell: false },
      pane_2: { id: "pane_2", title: "Shell", cwd: "/", threadId: null, exited: false, exitCode: null, bell: false },
    },
    tabs: [
      { id: "tab_1", title: "one", titlePinned: false, root: leaf("pane_2"), activePaneId: "pane_2", zoomedPaneId: null },
      { id: "tab_2", title: "two", titlePinned: false, root: leaf("pane_1"), activePaneId: "pane_1", zoomedPaneId: null },
    ],
    activeTabId: "tab_1",
  });
});

afterEach(() => cleanup());

const two = () =>
  useWorkspace.setState({
    threads: {
      thr_1: thread({ windowPaneId: "pane_1" }),
      thr_2: thread({ id: "thr_2", title: "codex-1", state: "awaiting_input" }),
    },
    pendingApprovals: [request()],
  });

describe("the waiting slot", () => {
  it("nothing_waiting_is_an_outlined_row_with_a_check_and_the_sentence", () => {
    render(<WaitingBlock rail={false} />);
    const slot = screen.getByTestId("waiting-slot");
    expect(slot.textContent).toBe("Nothing is waiting on you");
    expect(slot.getAttribute("data-waiting")).toBeNull();
    // A glyph beside the words, and nothing to press: there is nowhere to go.
    expect(slot.querySelector("svg")).not.toBeNull();
    expect(within(slot).queryAllByRole("button")).toEqual([]);
  });

  it("two_waiting_is_a_solid_block_with_a_pause_glyph_and_one_row_each", () => {
    two();
    render(<WaitingBlock rail={false} />);
    const slot = screen.getByRole("region", { name: "Waiting on you" });
    expect(slot.getAttribute("data-waiting")).toBe("");
    expect(slot.querySelector("svg.lucide-pause")).not.toBeNull();
    expect(within(slot).getAllByRole("button")).toHaveLength(2);
  });

  it("a_row_names_the_agent_the_kind_and_what_it_needs", () => {
    two();
    render(<WaitingBlock rail={false} />);
    const rows = screen.getAllByRole("button").map((row) => row.textContent);
    expect(rows).toEqual([
      "claude-1 · approvalgit push --force-with-lease",
      "codex-1 · questionawaiting input",
    ]);
  });

  it("the_sentence_counts_agents_and_is_singular_for_one", () => {
    useWorkspace.setState({ threads: { thr_1: thread() } });
    render(<WaitingBlock rail={false} />);
    expect(screen.getByTestId("waiting-sentence").textContent).toBe("1 agent is waiting on you");

    act(() => two());
    expect(screen.getByTestId("waiting-sentence").textContent).toBe("2 agents are waiting on you");
    // The one derivation: the sentence's number is the Agents surface's and the Dock's.
    expect(threadsNeedingUser(useWorkspace.getState())).toHaveLength(2);
  });

  it("a_thread_holding_three_requests_is_one_row", () => {
    useWorkspace.setState({
      threads: { thr_1: thread() },
      pendingApprovals: [request(), request({ id: "req_2", action: "rm -rf build" }), request({ id: "req_3" })],
    });
    expect(waitingItems(useWorkspace.getState())).toHaveLength(1);
  });

  it("a_held_command_no_agent_is_behind_is_listed_and_is_not_counted_as_an_agent", () => {
    useWorkspace.setState({ pendingApprovals: [request({ thread_id: null, action: "rm -rf build" })] });
    render(<WaitingBlock rail={false} />);
    expect(screen.getByTestId("waiting-sentence").textContent).toBe("1 command is waiting on you");
    expect(screen.getByRole("button").textContent).toBe("A command you ran · approvalrm -rf build");
  });

  it("a_request_from_an_agent_still_shown_as_working_names_that_agent_once", () => {
    // Claude Code's held call leaves its Thread on "executing": seen on 2026-12-22, the slot
    // said "A command you ran" about the agent's own push.
    useWorkspace.setState({
      threads: { thr_1: thread({ state: "executing" }) },
      pendingApprovals: [request(), request({ id: "req_2" })],
    });
    render(<WaitingBlock rail={false} />);
    expect(screen.getByTestId("waiting-sentence").textContent).toBe("1 agent is waiting on you");
    expect(screen.getByRole("button").textContent).toBe("claude-1 · approvalgit push --force-with-lease");
  });

  it("a_plan_awaiting_approval_is_a_waiting_item", () => {
    useWorkspace.setState({
      threads: {
        thr_1: thread({
          events: [{ payload: { type: "plan.proposed" } }] as unknown as ThreadView["events"],
        }),
      },
    });
    expect(waitingItems(useWorkspace.getState()).map((item) => item.kind)).toEqual(["plan"]);

    render(<WaitingBlock rail={false} />);
    fireEvent.click(screen.getByRole("button"));
    // The plan review is Board's Specs view, which is where the Specs surface went.
    expect(useWorkspace.getState().surface).toBe("board");
    expect(useWorkspace.getState().boardView).toBe("specs");
  });

  it("a_click_on_an_agent_in_a_pane_goes_to_that_pane_and_answers_nothing", () => {
    two();
    render(<WaitingBlock rail={false} />);
    fireEvent.click(screen.getAllByRole("button")[0]!);

    const s = useWorkspace.getState();
    expect(s.surface).toBe("terminal");
    expect(s.activeTabId).toBe("tab_2");
    expect(s.tabs[1]!.activePaneId).toBe("pane_1");
    // Going to it is not answering it.
    expect(s.pendingApprovals).toHaveLength(1);
  });

  it("a_click_on_an_agent_with_no_pane_goes_to_agents", () => {
    two();
    render(<WaitingBlock rail={false} />);
    fireEvent.click(screen.getAllByRole("button")[1]!);
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("the_status_region_says_what_the_block_draws", () => {
    render(<WaitingBlock rail={false} />);
    const region = screen.getByTestId("waiting-announcement");
    // In the document while nothing waits, and empty, so the sentence arriving is a change
    // to a node a screen reader was already watching.
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");

    act(() => two());
    expect(region.textContent).toBe(screen.getByTestId("waiting-sentence").textContent);
  });

  it("in_the_rail_it_is_a_square_with_the_count_and_the_sentence_as_its_name", () => {
    two();
    render(<WaitingBlock rail />);
    const square = screen.getByRole("button", { name: "2 agents are waiting on you" });
    expect(square.textContent).toBe("2");
    expect(square.querySelector("svg.lucide-pause")).not.toBeNull();
    // The region is in the rail too: the arrival is announced at either width.
    expect(screen.getByTestId("waiting-announcement").textContent).toBe("2 agents are waiting on you");

    fireEvent.click(square);
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("in_the_rail_nothing_waiting_is_a_check_named_by_the_sentence", () => {
    render(<WaitingBlock rail />);
    expect(screen.getByRole("img", { name: "Nothing is waiting on you" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
