/**
 * @vitest-environment jsdom
 *
 * The Deck groups by state, and the top bar counts the same group.
 *
 * Spec 16.4's exit criterion is two claims in one sentence: *the Deck groups by state and
 * updates live; "1 agent waiting on you" in the top bar matches what the Deck shows*. The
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
 * The whole app is mounted rather than the Deck on its own — the waiting chip lives in
 * `App`'s top bar and takes its count from `App` — so this is the real Deck inside the
 * real Agents surface, with the real chip above it. `app.harness` explains what stands
 * behind the IPC boundary here, which is nothing; none of these claims cross it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import type * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";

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
    '[data-testid^="deck-group-"], [data-testid="deck-thread-state"]',
  );
  return Array.from(nodes, (n) => n.textContent ?? "");
}

/** What the top bar's waiting chip says, or null while it is absent. */
function chip(): string | null {
  return document.querySelector('[data-testid="waiting-chip"]')?.textContent ?? null;
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that the Agents surface keeps both its columns; a narrow window puts the
  // Deck behind a button, which is 15.8's subject rather than this one's.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

describe("the Deck", () => {
  it("puts_every_thread_under_a_heading_for_its_state_with_the_count_in_it", async () => {
    await mountApp();

    act(() => {
      useWorkspace.getState().setSurface("agents");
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
    // stop reading it — the same reasoning that keeps the waiting chip absent rather
    // than zeroed, applied one surface down.
    await mountApp();

    act(() => {
      useWorkspace.getState().setSurface("agents");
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
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({ threads: fiveStates() });
    });
    expect(document.querySelector('[data-testid="deck-group-waiting"]')?.textContent).toBe(
      "Waiting on you · 1",
    );
    expect(chip()).toBe("1 agent waiting on you");

    // One update, of the kind a runtime actually sends: the working Thread stops and
    // asks for permission.
    act(() => useWorkspace.getState().setThreadState("thr_working", "waiting_for_permission"));

    // Both moved, and to the same number. They match because they are one derivation:
    // the chip counts `deckGroup(state) === "waiting"` and so does the heading.
    expect(document.querySelector('[data-testid="deck-group-waiting"]')?.textContent).toBe(
      "Waiting on you · 2",
    );
    expect(chip()).toBe("2 agents waiting on you");
    // And the group it left is gone rather than left behind saying nothing.
    expect(document.querySelector('[data-testid="deck-group-working"]')).toBeNull();
  });

  it("says_nothing_is_waiting_in_either_place_when_the_last_one_answers", async () => {
    // The other direction, because a count that only ever grows is a count that is
    // never read again. The chip is absent rather than zero, and the heading with it.
    await mountApp();
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({ threads: fiveStates() });
    });

    act(() => useWorkspace.getState().setThreadState("thr_waiting", "executing"));

    expect(document.querySelector('[data-testid="deck-group-waiting"]')).toBeNull();
    expect(chip()).toBeNull();
  });
});
