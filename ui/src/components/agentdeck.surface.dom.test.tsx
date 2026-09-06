/**
 * @vitest-environment jsdom
 *
 * Where the Deck's two controls leave you.
 *
 * The Deck is drawn inside the Agents surface, so its own reachability was never the
 * question — this is about the surface each control switches to. Both of them used to
 * do it through `setInspectorTab("thread")`, a survivor of the rail-and-inspector
 * model that mapped an inspector tab name onto a `Surface`. Reading either call site
 * told you nothing about where it went: the tab name and the surface name were
 * different words, and the mapping lived a thousand lines away.
 *
 * With the indirection gone the calls say `setSurface("agents")` outright, and these
 * are the tests that make that a claim about behaviour rather than a rename. They
 * start from a surface the Deck is *not* on, because a test that starts on Agents
 * would pass against a control that navigates nowhere at all.
 *
 * ## What used to be here
 *
 * The Deck's own row claims, about the three right-aligned answers a row carries: state,
 * stoppable, cost. Those moved with the Thread list into
 * `surfaces/terminal/threads.card.dom.test.tsx`, where the list is drawn now. What is left
 * is the surface header, which is the Agents surface's own and is Task 3's to re-compose.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../lib/store";
import { AgentsHeader } from "./AgentDeck";

/** A Thread as the Deck receives one: a row it can rank, name and click. */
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

beforeEach(() => {
  cleanup();
  // The terminal surface, so every assertion below is about a control that moved the
  // workspace rather than about one that found it already where it wanted it.
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    keybindings: {},
  });
});

/**
 * `AgentsHeader` and not `AgentDeck`, since the redesign made the surface one column.
 *
 * The button and the title are the surface's header now rather than the Deck's opening
 * rows, because the header sits above *both* zones — the accent-edged queue of decisions
 * and the list of agents — and inside the Deck it was drawn under the queue. Same markup,
 * same derivation, same claims; what moved is which component draws it.
 */
describe("the surface header's New Thread button", () => {
  it("clears_the_composer_and_lands_on_the_surface_that_holds_it", () => {
    useWorkspace.setState({ activeThreadId: "thr_deck", threads: { thr_deck: thread() } });
    const { getByRole } = render(<AgentsHeader />);

    getByRole("button", { name: "New Thread" }).click();

    // Deselected, which is what makes the composer start a Thread instead of
    // continuing one — and useless from the terminal surface, where it is not drawn.
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("still_navigates_when_the_workspace_is_empty_and_the_deck_shows_no_rows", () => {
    // The header is drawn whatever the list under it holds, and the button is the same
    // one in both. Asserting only the populated case would leave the empty one — the
    // state of a fresh install — untested.
    const { getByRole } = render(<AgentsHeader />);

    getByRole("button", { name: "New Thread" }).click();

    expect(useWorkspace.getState().surface).toBe("agents");
  });
});

describe("the Agents surface header", () => {
  it("counts_agents_and_says_how_many_are_stopped_at_a_question", () => {
    // Agents, not decisions — the queue below draws that number and says so. Both are on
    // screen at once, which is why each says what it counts.
    useWorkspace.setState({
      threads: {
        thr_a: thread({ id: "thr_a", state: "waiting_for_permission" }),
        thr_b: thread({ id: "thr_b", state: "executing" }),
      },
    });
    // The surface title itself, not "a heading": the Deck's group headings are also
    // level two — a rotor has to find them — so a role query would match six things.
    expect(
      render(<AgentsHeader />).container.querySelector(".surface-title")?.textContent,
      // "needs", singular, because the subject of the sentence is the one that is
      // waiting rather than the two that exist. The reference build never inflects this
      // — it was counting held requests there rather than agents.
    ).toBe("1 of 2 agents needs you");
  });

  it("does_not_say_none_are_waiting_over_a_record_it_has_not_read", () => {
    // Three sentences at zero rather than one. "No agents yet" over a database holding
    // ten of them is a false sentence in the largest type on the surface, and a read that
    // has not come back is no evidence about what is stored.
    useWorkspace.setState({ threads: {}, threadsLoaded: "failed" });
    expect(
      render(<AgentsHeader />).container.querySelector(".surface-title")?.textContent,
    ).toBe("What this project has run could not be read");
  });

  it("draws_no_count_the_workspace_did_not_answer_for", () => {
    // The reference build's title is "2 of 4 agents need you", and both numbers are
    // seeded into the prototype. Neither is a literal here: an empty workspace that has
    // been read says so rather than naming a number nothing counted.
    useWorkspace.setState({ threads: {}, threadsLoaded: "loaded" });
    expect(
      render(<AgentsHeader />).container.querySelector(".surface-title")?.textContent,
    ).toBe("No agents yet");
  });
});
