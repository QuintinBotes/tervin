/**
 * @vitest-environment jsdom
 *
 * The pinned Agents panel beside the Terminal (`design/screens/Wide.png`): the same rows as
 * the Agents surface, and a close mark that is the only thing on it besides Review changes.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { PinnedAgents } from "./PinnedAgents";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_pin",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "Cart summary shows wrong tax",
    state: "editing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

beforeEach(() => {
  cleanup();
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    threadsLoaded: "loaded",
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    agents: null,
    agentsPanelPinned: true,
  });
});

describe("the pinned Agents panel", () => {
  it("draws_each_agent_the_agents_surface_lists_and_closes_from_its_own_mark", () => {
    useWorkspace.setState({
      threads: {
        thr_pin: thread(),
        thr_done: thread({ id: "thr_done", title: "Rename PaymentIntent", state: "completed" }),
      },
    });
    const view = render(<PinnedAgents />);

    const cards = view.getAllByTestId("pinned-agent").map((card) => card.textContent ?? "");
    expect(cards).toHaveLength(2);
    expect(cards.join("\n")).toContain("Cart summary shows wrong tax");
    expect(cards.join("\n")).toContain("Rename PaymentIntent");
    // Nothing finished claims it can be stopped, and nothing here offers to.
    expect(cards.join("\n")).not.toContain("can be stopped");
    expect(view.queryByRole("button", { name: "Stop" })).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Close the pinned Agents panel" }));
    expect(useWorkspace.getState().agentsPanelPinned).toBe(false);
  });
});
