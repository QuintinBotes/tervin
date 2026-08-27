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
 * ## And what a row says once you are there
 *
 * The redesign gives the Deck three right-aligned answers per row — state, stoppable,
 * cost — and two of the three are claims Tervin has to be able to back. The second half
 * of this file is about those: that *stoppable* is a word rather than a colour and
 * carries its reason, and that a **cost is evidence and never an inference**. A runtime
 * that has priced nothing has reported nothing, and `$0.00` there would be Tervin saying
 * the work was free.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { AgentDeck, AgentsHeader } from "./AgentDeck";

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

/** A `cost.updated` event carrying whatever the runtime priced, or nothing at all. */
function costEvent(snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: "ev_cost",
    ts: "2026-01-01T09:41:07.000Z",
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

describe("what the Deck says about stopping an agent", () => {
  it("says_it_in_a_word_on_every_row_rather_than_only_where_the_answer_is_no", () => {
    // Both halves, because a marker that appears only in the bad case is one a reader has
    // to know the absence of. "I can stop this one" is exactly as load-bearing an answer.
    useWorkspace.setState({ threads: { thr_deck: thread() } });
    const { getByTestId } = render(<AgentDeck />);
    expect(getByTestId("deck-thread-gate").textContent).toBe("can be stopped");
  });

  it("carries_the_runtimes_own_reason_rather_than_a_sentence_of_its_own", () => {
    // The word is two words and the reason is the rest of what it means. Where the
    // runtime explained itself that explanation is what is shown — a second sentence
    // written here would be Tervin's opinion of somebody else's gate.
    const explanation = "This runtime answers its own permission prompts.";
    useWorkspace.setState({
      threads: {
        thr_deck: thread({
          permissions: {
            mode: "acceptEdits",
            tervin_can_intercept: false,
            explanation,
            denials: [],
          } as unknown as api.PermissionState,
        }),
      },
    });
    const { getByTestId } = render(<AgentDeck />);
    const gate = getByTestId("deck-thread-gate");
    expect(gate.textContent).toBe("cannot be stopped");
    expect(gate.getAttribute("title")).toBe(explanation);
    // And the colour is reinforcement rather than the whole message: the class is there,
    // and so is the word, and the assertion above is the one that matters.
    expect(gate.className).toContain("tone-teal");
  });
});

describe("the Deck's cost column", () => {
  it("draws_what_a_runtime_reported_and_nothing_where_none_has", () => {
    // Evidence rather than configuration. Nothing here consults
    // `capabilities.cost_reporting`: a runtime that declares cost reporting and has
    // reported none has nothing to draw.
    useWorkspace.setState({
      threads: {
        thr_priced: thread({ id: "thr_priced", events: [costEvent({ total_cost_usd: 0.8412 })] }),
      },
    });
    expect(render(<AgentDeck />).getByTestId("deck-thread-cost").textContent).toBe("$0.84");
  });

  it("says_not_reported_rather_than_drawing_a_zero_nobody_measured", () => {
    // The case this column is sized for, and the one it is easiest to get wrong. A
    // provider that does not price its turns omits the field; a Thread read back from
    // disk has no events loaded at all. `$0.00` in either place is Tervin saying the work
    // was free, which is a measurement nobody took.
    useWorkspace.setState({
      threads: {
        thr_tokens: thread({
          id: "thr_tokens",
          // A real snapshot with real token counts and no price on them, which is what
          // every adapter that cannot price a turn sends.
          events: [costEvent({ input_tokens: 12_400, output_tokens: 812 })],
        }),
      },
    });
    const cell = render(<AgentDeck />).getByTestId("deck-thread-cost");
    expect(cell.textContent).toBe("not reported");
    expect(cell.textContent).not.toContain("$");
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
