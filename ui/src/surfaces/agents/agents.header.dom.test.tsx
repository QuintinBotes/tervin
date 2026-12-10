/**
 * @vitest-environment jsdom
 *
 * The Agents surface's header: what it counts, and where its one control leaves you.
 *
 * The header sits above both middle zones, the inbox of held decisions and the table of
 * agents, because inside the list it was drawn under the queue and the surface opened with
 * a band saying `needs your answer` and no title over it. It also has to survive the table
 * being replaced by a Thread's timeline, or the count of what is waiting goes off screen at
 * the moment somebody is reading one of them.
 *
 * New Thread used to switch surfaces through `setInspectorTab("thread")`, a survivor of the
 * rail-and-inspector model that mapped an inspector tab name onto a `Surface`, and reading
 * the call site told you nothing about where it went. These two claims are what make the
 * `setSurface("agents")` that replaced it a claim about behaviour rather than a rename, and
 * they start from a surface the agents are *not* on, because a test that started on Agents
 * would pass against a control that navigates nowhere at all.
 *
 * ## What used to be here
 *
 * The Deck's own row claims, about the three right-aligned answers a row carried: state,
 * stoppable, cost. Those moved with the Thread list into
 * `surfaces/terminal/threads.card.dom.test.tsx`, where that list is drawn now.
 */

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { AgentsSurface } from "./AgentsSurface";

/** A Thread as the surface receives one: a row it can rank, name and open. */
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

beforeAll(() => {
  // The surface draws a Thread's timeline where one is selected, and jsdom implements
  // neither call. They exist in every real browser and in the WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  // The terminal surface, so every assertion below is about a control that moved the
  // workspace rather than about one that found it already where it wanted it.
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    threadsLoaded: "loaded",
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    agents: null,
    keybindings: {},
  });
});

describe("the surface header's Start agent button", () => {
  it("clears_the_composer_and_lands_on_the_surface_that_holds_it", () => {
    useWorkspace.setState({ activeThreadId: "thr_deck", threads: { thr_deck: thread() } });
    const { getByRole } = render(<AgentsSurface />);

    getByRole("button", { name: "Start agent" }).click();

    // Deselected, which is what makes the composer start a Thread instead of
    // continuing one. It is useless from the terminal surface, where it is not drawn.
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("still_navigates_when_the_workspace_is_empty_and_the_deck_shows_no_rows", () => {
    // The header is drawn whatever the table under it holds, and the button is the same
    // one in both. Asserting only the populated case would leave the empty one, which is
    // the state of a fresh install, untested.
    const { getByRole } = render(<AgentsSurface />);

    getByRole("button", { name: "Start agent" }).click();

    expect(useWorkspace.getState().surface).toBe("agents");
  });
});

describe("the Agents surface header", () => {
  it("counts_agents_and_says_how_many_are_stopped_at_a_question", () => {
    // Agents, not decisions. The inbox above draws that number and says so, and both are
    // on screen at once, which is why each says what it counts.
    useWorkspace.setState({
      threads: {
        thr_a: thread({ id: "thr_a", state: "waiting_for_permission" }),
        thr_b: thread({ id: "thr_b", state: "executing" }),
      },
    });
    // The line under the header, which says what the design's one-word title cannot: the
    // title is "Agents" since spec 048, and this sentence is the count it used to carry.
    expect(
      render(<AgentsSurface />).container.querySelector('[data-testid="agents-summary"]')?.textContent,
      // "needs", singular, because the subject of the sentence is the one that is
      // waiting rather than the two that exist. The reference build never inflects this,
      // because it was counting held requests there rather than agents.
    ).toBe("1 of 2 agents needs you");
  });

  it("does_not_say_none_are_waiting_over_a_record_it_has_not_read", () => {
    // Three sentences at zero rather than one. "No agents yet" over a database holding
    // ten of them is a false sentence in the largest type on the surface, and a read that
    // has not come back is no evidence about what is stored.
    useWorkspace.setState({ threads: {}, threadsLoaded: "failed" });
    expect(
      render(<AgentsSurface />).container.querySelector('[data-testid="agents-summary"]')?.textContent,
    ).toBe("What this project has run could not be read");
  });

  it("draws_no_count_the_workspace_did_not_answer_for", () => {
    // The reference build's title is "2 of 4 agents need you", and both numbers are
    // seeded into the prototype. Neither is a literal here: an empty workspace that has
    // been read says so rather than naming a number nothing counted.
    useWorkspace.setState({ threads: {}, threadsLoaded: "loaded" });
    expect(
      render(<AgentsSurface />).container.querySelector('[data-testid="agents-summary"]')?.textContent,
    ).toBe("No agents yet");
  });
});
