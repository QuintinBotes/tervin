/**
 * The toast slice: what it holds, and when it stops holding it.
 *
 * Everything here is about time, so everything here runs on fake timers. The slice is
 * exercised against a tiny store of its own rather than against `useWorkspace`, because
 * `store.ts` does not know about toasts until phase 2b and a test that waited for that
 * would be a test written after the behaviour it checks.
 *
 * **The dwell is `lib/dwell.ts`'s and this file asserts that it is**, rather than asserting
 * a number of its own. Two copies of "how long a sentence stays" is the drift the module
 * exists to prevent, and a test that hard-coded 5000 would be the third copy.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_DWELL_MS, dwellFor } from "./dwell";
import { TOAST_EXIT_MS } from "../design/tervin/exit-timing";
import { createToastSlice, pushToast, type ToastSlice } from "./toasts";

/** The smallest thing that behaves like the store this slice will live in. */
function store(): { state: ToastSlice } {
  const box: { state: ToastSlice } = { state: null as unknown as ToastSlice };
  const set = (updater: (state: ToastSlice) => Partial<ToastSlice>) => {
    box.state = { ...box.state, ...updater(box.state) };
  };
  box.state = createToastSlice(set, () => box.state);
  return box;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const LAUNCHED = "Agent launched: Coder on Implement auth service";

describe("the toast slice", () => {
  it("starts_empty_so_a_fresh_workspace_says_nothing", () => {
    expect(store().state.toasts).toEqual([]);
  });

  it("holds_the_text_the_tone_and_the_action_it_was_given", () => {
    const box = store();
    const onSelect = vi.fn();
    box.state.pushToast({ text: LAUNCHED, tone: "info", action: { label: "View", onSelect } });

    expect(box.state.toasts).toHaveLength(1);
    const toast = box.state.toasts[0]!;
    expect(toast.text).toBe(LAUNCHED);
    expect(toast.tone).toBe("info");
    expect(toast.leaving).toBe(false);
    toast.action!.onSelect();
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("keeps_two_identical_sentences_as_two_toasts", () => {
    // The opposite call to the notice rail's, which de-duplicates on exact text. A notice is
    // a *condition* and saying it twice is saying it twice; a toast is an *event*, and two
    // agents launching in the same second is two things that happened.
    const box = store();
    box.state.pushToast({ text: LAUNCHED, tone: "info" });
    box.state.pushToast({ text: LAUNCHED, tone: "info" });
    expect(box.state.toasts).toHaveLength(2);
    expect(new Set(box.state.toasts.map((toast) => toast.id)).size).toBe(2);
  });

  it("keeps_a_toast_that_asks_for_an_answer_until_it_is_dismissed", () => {
    const box = store();
    const id = box.state.pushToast({ text: LAUNCHED, tone: "info", stays: true });

    // Neither the clock it would have had nor the pointer leaving it, which starts one.
    box.state.holdToast(id);
    box.state.releaseToast(id);
    vi.advanceTimersByTime(60 * 60_000);
    expect(box.state.toasts.map((toast) => toast.leaving)).toEqual([false]);

    box.state.dismissToast(id);
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(box.state.toasts).toEqual([]);
  });

  it("takes_itself_away_after_the_dwell_the_product_gives_a_sentence_of_that_length", () => {
    const box = store();
    box.state.pushToast({ text: LAUNCHED, tone: "info" });

    // One millisecond short: still there, and still not leaving.
    vi.advanceTimersByTime(dwellFor(LAUNCHED) - 1);
    expect(box.state.toasts).toHaveLength(1);
    expect(box.state.toasts[0]!.leaving).toBe(false);

    // The dwell is up: marked leaving, and still in the list, because the host has to keep
    // drawing it while `.glow-toast.is-leaving` runs.
    vi.advanceTimersByTime(1);
    expect(box.state.toasts).toHaveLength(1);
    expect(box.state.toasts[0]!.leaving).toBe(true);

    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(box.state.toasts).toEqual([]);
  });

  it("gives_a_two_word_toast_the_floor_rather_than_the_half_second_it_would_earn", () => {
    // "Copied." at 200 words a minute is about six hundred milliseconds, which reads as a
    // flicker rather than as an answer, so the derivation has a floor under it. That floor
    // is 5s and the design's toast says 4: one number for a rule the notice rail has kept
    // since before toasts existed, argued in `lib/dwell.ts`, rather than two numbers with
    // nothing to say which surface a sentence came from.
    const box = store();
    box.state.pushToast({ text: "Copied.", tone: "good" });
    vi.advanceTimersByTime(MIN_DWELL_MS - 1);
    expect(box.state.toasts[0]!.leaving).toBe(false);
    vi.advanceTimersByTime(1);
    expect(box.state.toasts[0]!.leaving).toBe(true);
  });

  it("reads_the_products_own_dwell_rule_rather_than_a_number_of_its_own", () => {
    // A long sentence stays longer than a short one, which is the whole reason the dwell is
    // derived rather than fixed, and it is a property of `lib/dwell.ts` that this slice
    // must not quietly stop using.
    const long = `${LAUNCHED} ${"and a great deal more besides ".repeat(20)}`;
    expect(dwellFor(long)).toBeGreaterThan(dwellFor(LAUNCHED));

    const box = store();
    box.state.pushToast({ text: long, tone: "info" });
    vi.advanceTimersByTime(dwellFor(LAUNCHED));
    expect(box.state.toasts[0]!.leaving).toBe(false);

    vi.advanceTimersByTime(dwellFor(long) - dwellFor(LAUNCHED));
    expect(box.state.toasts[0]!.leaving).toBe(true);
  });

  it("stops_the_clock_while_the_pointer_is_on_it", () => {
    const box = store();
    const id = box.state.pushToast({ text: LAUNCHED, tone: "info" });

    box.state.holdToast(id);
    vi.advanceTimersByTime(dwellFor(LAUNCHED) * 10);
    expect(box.state.toasts).toHaveLength(1);
    expect(box.state.toasts[0]!.leaving).toBe(false);
  });

  it("starts_the_clock_again_from_the_top_when_the_pointer_leaves", () => {
    // From the top rather than resuming a remainder nobody can see, which is the same call
    // `App.tsx`'s notice rail makes: a sentence somebody has just finished reading gets its
    // whole dwell back, not the two seconds that were left when they arrived.
    const box = store();
    const id = box.state.pushToast({ text: LAUNCHED, tone: "info" });
    vi.advanceTimersByTime(dwellFor(LAUNCHED) - 100);

    box.state.holdToast(id);
    box.state.releaseToast(id);
    vi.advanceTimersByTime(dwellFor(LAUNCHED) - 1);
    expect(box.state.toasts[0]!.leaving).toBe(false);

    vi.advanceTimersByTime(1);
    expect(box.state.toasts[0]!.leaving).toBe(true);
  });

  it("does_not_bring_back_a_toast_that_is_already_leaving", () => {
    // The pointer entering an element that is sliding away must not put a sentence back on
    // screen with nothing scheduled to take it off again, which is the shape of leak a
    // "restart the timer on every pointer leave" implementation has.
    const box = store();
    const id = box.state.pushToast({ text: LAUNCHED, tone: "info" });
    vi.advanceTimersByTime(dwellFor(LAUNCHED));
    expect(box.state.toasts[0]!.leaving).toBe(true);

    // Both halves, and both were wrong in the first version: each cancelled the pending
    // timer before asking what it was for, so the removal scheduled by the exit was thrown
    // away and the sentence stayed on screen wearing `.is-leaving` for the session.
    box.state.holdToast(id);
    box.state.releaseToast(id);
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(box.state.toasts).toEqual([]);
  });

  it("dismisses_one_by_id_and_leaves_the_others_where_they_were", () => {
    const box = store();
    const first = box.state.pushToast({ text: "First", tone: "info" });
    box.state.pushToast({ text: "Second", tone: "good" });

    box.state.dismissToast(first);
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(box.state.toasts.map((toast) => toast.text)).toEqual(["Second"]);
  });

  it("can_be_raised_by_a_caller_that_holds_only_a_set", () => {
    // `pushToast` is exported beside the slice creator so a raiser that is not a React
    // component, and does not want the store's whole shape, can still say something.
    const box = store();
    const set = (updater: (state: ToastSlice) => Partial<ToastSlice>) => {
      box.state = { ...box.state, ...updater(box.state) };
    };
    pushToast(set, { text: "Worktree created", tone: "good" });
    expect(box.state.toasts.map((toast) => toast.text)).toEqual(["Worktree created"]);
  });
});
