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
 */

import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useWorkspace, type ThreadView } from "../lib/store";
import { AgentDeck } from "./AgentDeck";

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

describe("the Deck's New Thread button", () => {
  it("clears_the_composer_and_lands_on_the_surface_that_holds_it", () => {
    useWorkspace.setState({ activeThreadId: "thr_deck", threads: { thr_deck: thread() } });
    const { getByRole } = render(<AgentDeck />);

    getByRole("button", { name: "New Thread" }).click();

    // Deselected, which is what makes the composer start a Thread instead of
    // continuing one — and useless from the terminal surface, where it is not drawn.
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("still_navigates_when_the_deck_is_empty_and_shows_no_rows", () => {
    // The Deck renders a different tree with no Threads in it, and the button is
    // built once and placed into both. Asserting only the populated branch would
    // leave the empty one — the state of a fresh install — untested.
    const { getByRole } = render(<AgentDeck />);

    getByRole("button", { name: "New Thread" }).click();

    expect(useWorkspace.getState().surface).toBe("agents");
  });
});

describe("a row in the Deck", () => {
  it("selects_that_thread_and_shows_the_surface_it_is_read_on", () => {
    // The point of the Deck is that background work stays visible from anywhere, so
    // the row has to carry you to the Thread rather than only mark it as current.
    useWorkspace.setState({
      threads: {
        thr_deck: thread(),
        thr_other: thread({ id: "thr_other", title: "update the changelog" }),
      },
    });
    const { getByRole } = render(<AgentDeck />);

    getByRole("button", { name: /update the changelog/ }).click();

    expect(useWorkspace.getState().activeThreadId).toBe("thr_other");
    expect(useWorkspace.getState().surface).toBe("agents");
  });
});
