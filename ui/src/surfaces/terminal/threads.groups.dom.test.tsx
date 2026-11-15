/**
 * @vitest-environment jsdom
 *
 * The Threads column groups by state, and the top bar counts the same group.
 *
 * Moved from `components/agentdeck.groups.dom.test.tsx` with the list. Every claim is the
 * one it was, and the surface it is made on is the Terminal one: the column stands beside
 * the well, so nothing here switches surface to reach it any more.
 *
 * Spec 16.4's exit criterion is two claims in one sentence: *the Deck groups by state and
 * updates live; "1 agent is waiting on you" in the top bar matches what the Deck shows*. The
 * second half is the one worth a test, because it is the one that can go wrong quietly —
 * the chip and the Deck used to file states into groups from two hand-written lists, and
 * a list that has fallen behind renders a chip saying one and a group holding two with
 * nothing on screen to say which is right.
 *
 * They are asserted after a single store update, from a single mounted workspace, for
 * that reason: two surfaces that agree because they were both told separately is a
 * different property from two surfaces that agree because they read one derivation, and
 * only the second survives someone editing one of them.
 *
 * The whole app is mounted rather than the Deck on its own, because the count the bar
 * draws lives in the top bar and comes from `App`, so this is the real Deck inside the
 * real Agents surface with the real bar above it. `app.harness` explains what stands
 * behind the IPC boundary here, which is nothing; none of these claims cross it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";

/** A Thread as the store holds one. */
function thread(id: string, state: api.ThreadState, title: string): ThreadView {
  return {
    id,
    profileId: "p1",
    runtimeId: "claude-code",
    title,
    state,
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  };
}

/** Five Threads, one per group, keyed as the store keys them. */
function fiveStates(): Record<string, ThreadView> {
  return {
    thr_waiting: thread("thr_waiting", "waiting_for_permission", "apply the migration"),
    thr_working: thread("thr_working", "executing", "run the test suite"),
    thr_failed: thread("thr_failed", "failed", "port the linter config"),
    thr_done: thread("thr_done", "completed", "update the changelog"),
    thr_idle: thread("thr_idle", "idle", "draft the release notes"),
  };
}

/**
 * The Deck as a reader goes down it: headings and the state on each row, in order.
 *
 * One selector for both, so the sequence is document order rather than two lists stitched
 * together — which is what makes it a claim about rows sitting *under* their heading and
 * not merely about a heading existing somewhere on the surface.
 */
function deck(): string[] {
  const nodes = document.querySelectorAll(
    '[data-testid^="threads-group-"], [data-testid="threads-state"]',
  );
  return Array.from(nodes, (n) => n.textContent ?? "");
}

/**
 * What the bar says about agents waiting on you, or null while it says nothing.
 *
 * The top bar's live region since the v3 cluster replaced the waiting chip with the
 * bell's badge. The badge is a count of a longer list; the sentence is still one
 * derivation, `waitingPhrase`, and it is the claim this file is about.
 */
function waitingSentence(): string | null {
  const el = document.querySelector('[data-testid="waiting-announcement"]');
  const said = el?.textContent ?? "";
  return said === "" ? null : said;
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that the Terminal surface keeps all three of its columns.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  // The column is closed when the Terminal opens (spec 048, T054); every claim here is
  // about the column, so it is opened the way a person would leave it.
  useWorkspace.setState({ threadsColumnOpen: true });
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

describe("the Threads column", () => {
  it("puts_every_thread_under_a_heading_for_its_state_with_the_count_in_it", async () => {
    await mountApp();

    act(() => {
      useWorkspace.setState({ threads: fiveStates() });
    });

    // Headings in the order the Deck draws them, each row directly under its own. The
    // order is by how soon a reader has to act: a question first, then live work, then
    // the two ways of being over, then the Threads there is nothing to say about.
    expect(deck()).toEqual([
      "Waiting on you · 1",
      "waiting for permission",
      "Working · 1",
      "executing",
      "Failed · 1",
      "failed",
      "Done · 1",
      "completed",
      "Idle or unknown · 1",
      "idle",
    ]);
  });

  it("draws_no_heading_for_a_group_with_nothing_in_it", async () => {
    // A heading that is always present and sometimes says nothing teaches the eye to
    // stop reading it, which is the same reasoning that keeps the bell's badge absent
    // rather than zeroed, applied one surface down.
    await mountApp();

    act(() => {
      useWorkspace.setState({
        threads: {
          a: thread("a", "editing", "rename the columns"),
          b: thread("b", "reading", "read the schema"),
        },
      });
    });

    expect(deck()).toEqual(["Working · 2", "editing", "reading"]);
  });

  it("moves_its_waiting_count_and_the_top_bar_s_together_on_one_state_change", async () => {
    await mountApp();
    act(() => {
      useWorkspace.setState({ threads: fiveStates() });
    });
    expect(document.querySelector('[data-testid="threads-group-waiting"]')?.textContent).toBe(
      "Waiting on you · 1",
    );
    expect(waitingSentence()).toBe("1 agent is waiting on you");

    // One update, of the kind a runtime actually sends: the working Thread stops and
    // asks for permission.
    act(() => useWorkspace.getState().setThreadState("thr_working", "waiting_for_permission"));

    // Both moved, and to the same number. They match because they are one derivation:
    // the chip counts `deckGroup(state) === "waiting"` and so does the heading.
    expect(document.querySelector('[data-testid="threads-group-waiting"]')?.textContent).toBe(
      "Waiting on you · 2",
    );
    expect(waitingSentence()).toBe("2 agents are waiting on you");
    // And the group it left is gone rather than left behind saying nothing.
    expect(document.querySelector('[data-testid="threads-group-working"]')).toBeNull();
  });

  it("says_nothing_is_waiting_in_either_place_when_the_last_one_answers", async () => {
    // The other direction, because a count that only ever grows is a count that is
    // never read again. The chip is absent rather than zero, and the heading with it.
    await mountApp();
    act(() => {
      useWorkspace.setState({ threads: fiveStates() });
    });

    act(() => useWorkspace.getState().setThreadState("thr_waiting", "executing"));

    expect(document.querySelector('[data-testid="threads-group-waiting"]')).toBeNull();
    expect(waitingSentence()).toBeNull();
  });
});

/**
 * The two counts the Deck kept apart, and the clock that is one clock.
 *
 * The gap this closes is spec 16.5's, and it is a counting bug rather than a display one.
 * Every count in this product read `threadsNeedingUser`, which filters *Threads* — so a
 * Thread holding three unanswered requests was one row and one number, and a request with
 * `thread_id: null` (a command you typed that a rule held, a trigger's command) was
 * counted nowhere at all. The heading still counts Threads, because that is what its rows
 * are; the badge beside it counts decisions, because that is the number with a deadline
 * attached. Neither replaces the other — "3" over one row would read as three agents.
 */
describe("what the column counts, and how long a card has been in its state", () => {
  /** A request as the host sends one, optionally belonging to no Thread. */
  function request(id: string, threadId: string | null): api.ApprovalRequest {
    return {
      id,
      action: "rm -rf ./build",
      kind: "command",
      cwd: "/Users/dev/proj",
      host: "local",
      thread_id: threadId,
      actor: "claude-code",
      risk: {
        level: "high",
        categories: ["filesystem_write"],
        reasons: ["Removes a directory tree"],
        side_effects: [],
        matched_rule: null,
        enforceable: true,
      },
      reason: "Deletes files.",
      interceptable: true,
      created_at: "2026-01-01T00:00:00Z",
      available_scopes: [{ scope: "once" }],
    };
  }

  const decisions = () =>
    document.querySelector('[data-testid="threads-decisions"]')?.textContent ?? null;

  it("counts_three_decisions_on_one_waiting_thread_without_claiming_three_agents", async () => {
    await mountApp();
    act(() =>
      useWorkspace.setState({
        surface: "terminal",
        threads: { thr_waiting: thread("thr_waiting", "waiting_for_permission", "apply it") },
        pendingApprovals: [
          request("a", "thr_waiting"),
          request("b", "thr_waiting"),
          request("c", "thr_waiting"),
        ],
      }),
    );

    // The heading is unchanged and still counts rows, which is the half a replacement
    // would have broken.
    expect(
      document.querySelector('[data-testid="threads-group-waiting"]')?.textContent,
    ).toBe("Waiting on you · 1");
    expect(decisions()).toBe("3 decisions");
  });

  it("counts_a_decision_that_belongs_to_no_thread_which_nothing_used_to_count", async () => {
    // The other half of the gap. A command you typed that a rule held has no Thread, so
    // every count that filtered Threads missed it entirely — the Deck said nothing was
    // waiting while something was.
    await mountApp();
    act(() =>
      useWorkspace.setState({
        surface: "terminal",
        threads: { thr_waiting: thread("thr_waiting", "waiting_for_permission", "apply it") },
        pendingApprovals: [request("a", "thr_waiting"), request("loose", null)],
      }),
    );
    expect(decisions()).toBe("2 decisions");
  });

  it("says_nothing_about_decisions_where_there_are_none", async () => {
    // A badge that is always present and sometimes says nothing teaches the eye to stop
    // reading it, which is the same argument the bell's badge is absent under.
    await mountApp();
    act(() =>
      useWorkspace.setState({
        surface: "terminal",
        threads: { thr_working: thread("thr_working", "executing", "run the tests") },
        pendingApprovals: [],
      }),
    );
    expect(decisions()).toBeNull();
  });

  it("ages_a_working_row_from_its_last_event_and_leaves_a_finished_one_alone", async () => {
    // Measured from the last event rather than from a start time, because a `ThreadView`
    // has no start time — what it has is events with a `ts`. For a waiting row that is
    // how long the question has gone unanswered; for a working row it is how long since
    // the last sign of life. Neither is "how long has this run", and the row does not
    // claim it is.
    await mountApp();
    const spoke = (id: string, state: api.ThreadState, ago: number): ThreadView => ({
      ...thread(id, state, "a thread that has spoken"),
      events: [
        {
          id: `${id}-e1`,
          thread_id: id,
          ts: new Date(Date.now() - ago).toISOString(),
          agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "full" },
          project: null,
          cwd: null,
          summary: "ran something",
          raw: null,
          payload: { type: "runtime.text", text: "hello" },
        } as unknown as api.TervinEvent,
      ],
    });

    act(() =>
      useWorkspace.setState({
        surface: "terminal",
        threads: { thr_working: spoke("thr_working", "executing", 95_000) },
        pendingApprovals: [],
      }),
    );
    expect(document.querySelector('[data-testid="threads-elapsed"]')?.textContent).toBe(
      "1m 35s",
    );

    // A finished Thread's age is a fact about the past, and the row's width belongs to
    // the sentence saying how it ended — the same rule the background task rows follow.
    act(() =>
      useWorkspace.setState({
        threads: { thr_done: spoke("thr_done", "completed", 95_000) },
      }),
    );
    expect(document.querySelector('[data-testid="threads-elapsed"]')).toBeNull();
  });

  it("draws_no_age_on_a_thread_that_has_not_spoken_yet_rather_than_a_zero", async () => {
    // A real state — a Thread that has started and said nothing — and `0s` would be a
    // claim about a clock that has not started rather than a reading from one.
    await mountApp();
    act(() =>
      useWorkspace.setState({
        surface: "terminal",
        threads: { thr_working: thread("thr_working", "executing", "just started") },
        pendingApprovals: [],
      }),
    );
    expect(document.querySelector('[data-testid="threads-elapsed"]')).toBeNull();
  });
});
