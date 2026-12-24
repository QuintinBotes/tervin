/**
 * Saying in the notice rail that a trigger matched.
 *
 * The real store, so what is asserted is the list the rail actually renders. The clock
 * and the window are vitest's fake timers, because the whole behaviour under test is
 * *when* the rail is written and how often.
 *
 * ## What this file can and cannot claim
 *
 * It can claim that a trigger that did not ask for this says nothing, that a build
 * matching a thousand lines costs one row and a bounded number of store writes, and that
 * the sentence a single match produces is the one `api.capturedMatch` parses out of the
 * note on a Block.
 *
 * It cannot claim anything about which lines matched — that is the scanner's, over a real
 * PTY in `crates/tervin-app/tests/triggers_over_a_pty.rs` — nor that the rail draws what
 * the store holds, which is `app.triggers.dom.test.tsx` against the mounted workspace.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { useWorkspace } from "./store";
import {
  forgetTriggerRuns,
  reportTriggerMatch,
  TRIGGER_NOTICE_WINDOW_MS,
  type TriggerNoticePorts,
} from "./triggers";

/** Every store write the rail took, so a per-match write is countable rather than felt. */
let writes: number;

/** `App.tsx`'s wiring, copied rather than reduced: the store call is the real one. */
const ports = (): TriggerNoticePorts => ({
  show: (previous, next, blockId) => {
    writes += 1;
    useWorkspace.getState().replaceNotice(previous, next, blockId);
  },
  now: () => Date.now(),
});

beforeEach(() => {
  // The window is a `setTimeout`, so the clock is the test's.
  vi.useFakeTimers();
  writes = 0;
  // What each trigger has matched outlives any component — that is the point of it — so
  // it has to be cleared or one test's tally becomes the next one's count.
  forgetTriggerRuns();
  useWorkspace.setState({ notices: [], dismissedNotices: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const notices = () => useWorkspace.getState().notices;

/** A match, in the shape and on the event the host actually sends. */
function fired(over: Partial<api.TriggerFired> = {}): api.TriggerFired {
  return {
    paneId: "backend_pane",
    blockId: "block_1",
    triggerId: "t_rust_error",
    triggerName: "Rust error",
    line: 12,
    text: "error[E0308]: mismatched types",
    notify: true,
    run: [],
    startThread: [],
    withheld: null,
    match: null,
    project: null,
    ...over,
  };
}

describe("a trigger that asked to say so", () => {
  it("says_the_first_match_in_the_turn_it_arrived", async () => {
    // The ordinary case, and the one that must not be delayed: a person runs one command,
    // one line matches, and the rail says so while they are still looking at it.
    expect(reportTriggerMatch(fired(), ports())).toBe(true);

    expect(notices()).toEqual(["Trigger “Rust error” matched: error[E0308]: mismatched types"]);
    expect(writes).toBe(1);
  });

  it("the_single_match_sentence_is_the_one_the_note_on_the_block_carries", () => {
    // `capture_note` writes this wording onto the Block for the same match and
    // `api.capturedMatch` reads it back. Two accounts of one event worded differently is
    // exactly what a reader finding the note later cannot reconcile.
    reportTriggerMatch(fired(), ports());

    expect(api.capturedMatch(notices()[0]!)).toEqual({
      trigger: "Rust error",
      text: "error[E0308]: mismatched types",
    });
  });

  it("the_row_acts_on_the_block_its_drawn_line_was_printed_in", async () => {
    reportTriggerMatch(fired(), ports());
    reportTriggerMatch(fired({ blockId: "block_2", text: "error: another" }), ports());
    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);
    expect(useWorkspace.getState().noticeBlocks).toEqual({ [notices()[0]!]: "block_2" });
  });

  it("gathers_a_burst_onto_one_row_instead_of_one_row_per_matched_line", async () => {
    // `cc -Wall` over three thousand warnings. The host caps *reporting* at a thousand a
    // second and the rail used to accumulate every one of them: a store write and a
    // `notices.includes` scan of a list that only grows, then a DOM row that could only
    // be dismissed by hand.
    for (let i = 0; i < 3000; i++) {
      reportTriggerMatch(fired({ line: i, text: `warning: unused variable ${i}` }), ports());
    }
    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);

    expect(notices()).toEqual([
      "Trigger “Rust error” has matched 3000 lines. The most recent: warning: unused variable 2999",
    ]);
    // The leading edge and one rewrite. Not three thousand, which is the claim: the cost
    // of a matching build on the thread that draws the terminal is fixed.
    expect(writes).toBe(2);
  });

  it("rewrites_the_row_at_most_twice_a_second_however_fast_output_arrives", async () => {
    // Three seconds of a build that never stops matching. A row whose number changed per
    // frame would be unreadable and would re-render the workspace at the rate the pane
    // prints, which is the rule this module exists on the renderer side to keep.
    for (let second = 0; second < 3; second++) {
      for (let i = 0; i < 500; i++) reportTriggerMatch(fired({ text: `warning: ${i}` }), ports());
      await vi.advanceTimersByTimeAsync(1000);
    }

    expect(notices()).toHaveLength(1);
    expect(writes).toBeLessThanOrEqual(2 * 3 + 1);
  });

  it("gives_each_trigger_its_own_row", async () => {
    // Two triggers matching one build are two things a person wants to see, and merging
    // them would leave the rail unable to say which pattern is firing.
    reportTriggerMatch(fired(), ports());
    reportTriggerMatch(
      fired({ triggerId: "t_warning", triggerName: "Warning", text: "warning: unused" }),
      ports(),
    );
    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);

    expect(notices()).toHaveLength(2);
    expect(notices()[0]).toContain("Rust error");
    expect(notices()[1]).toContain("Warning");
  });

  it("keeps_a_row_in_its_place_while_it_is_being_rewritten", async () => {
    // A row that jumped to the bottom on every rewrite would walk past whatever is under
    // it for as long as a build was matching, including a question waiting to be answered.
    useWorkspace.setState({ notices: ["Something else Tervin said."] });
    reportTriggerMatch(fired(), ports());
    reportTriggerMatch(fired({ text: "error[E0433]: no such module" }), ports());
    useWorkspace.getState().pushNotice("Something Tervin said after it.");
    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);

    expect(notices()).toEqual([
      "Something else Tervin said.",
      "Trigger “Rust error” has matched 2 lines. The most recent: error[E0433]: no such module",
      "Something Tervin said after it.",
    ]);
  });

  it("brings_the_row_back_when_the_trigger_matches_again_after_a_dismissal", async () => {
    // Dismissing is the user saying they have read a sentence, and it is remembered so
    // the backend's own list does not raise it again. A trigger that goes on matching is
    // new information, so the row comes back rather than being suppressed for the session.
    reportTriggerMatch(fired(), ports());
    useWorkspace.getState().dismissNotice(0);
    expect(notices()).toEqual([]);

    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);
    reportTriggerMatch(fired({ text: "error[E0433]: no such module" }), ports());

    expect(notices()).toEqual([
      "Trigger “Rust error” has matched 2 lines. The most recent: error[E0433]: no such module",
    ]);
  });

  it("cuts_a_matched_line_too_long_to_draw_rather_than_filling_the_rail", () => {
    // A matched line is whatever the pane printed, and the scanner reads up to 8 KiB of
    // one. The rail is one line per row, so the rest could never be drawn anyway.
    reportTriggerMatch(fired({ text: `error: ${"x".repeat(4000)}` }), ports());

    expect(notices()[0]!.length).toBeLessThan(300);
    expect(notices()[0]).toContain("…");
  });
});

describe("a trigger that did not ask to say so", () => {
  it("puts_nothing_on_the_rail_and_keeps_no_tally", async () => {
    // The `notify` action, read as written. It used to be a switch that changed nothing:
    // every match got a line whatever the trigger asked for. On the user's own triggers
    // that made a checkbox this codebase would not allow; on a committed
    // `.tervin/triggers.toml` it put a repository author's name and a line of the reader's
    // own output on screen, on a path whose listing never mentioned it.
    for (let i = 0; i < 100; i++) {
      expect(reportTriggerMatch(fired({ notify: false, text: `warning: ${i}` }), ports())).toBe(
        false,
      );
    }
    await vi.advanceTimersByTimeAsync(TRIGGER_NOTICE_WINDOW_MS);

    expect(notices()).toEqual([]);
    expect(writes).toBe(0);
  });
});
