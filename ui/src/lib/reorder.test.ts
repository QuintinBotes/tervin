/**
 * @vitest-environment jsdom
 *
 * Dragging one item of a list into a different place in it.
 *
 * These exist because the gesture changed underneath two features that were working.
 * `dragDropEnabled` is now true so that a file dragged from Finder arrives with a real
 * path, and with it on nothing in this window receives a `dragover` — so the tab strip
 * and the plan surface moved off the HTML5 drag model and onto pointer events.
 *
 * ## What this file cannot claim
 *
 * That the old model was actually broken by the setting. That is a fact about wry's drag
 * destination and a real window, and no test here can see it: jsdom dispatches whatever
 * it is told and has no drag model at all, which is why `app.tabreorder.dom.test.tsx`
 * went on passing while the gesture it names was dead in the product. The evidence is the
 * source — `tauri-runtime-wry` ends its listener in a hardcoded `true`, so wry never
 * falls through to WebKit — and a person dragging a tab.
 *
 * `setPointerCapture` is absent under jsdom, so the capture half of the gesture is
 * likewise unobserved here; the `window` listeners are the path these drive, and they are
 * the path that works when capture is unavailable.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { REORDER_THRESHOLD_PX, beginReorderDrag, itemUnderPointer } from "./reorder";

/** A row height comfortably past the threshold, so a move between rows is a drag. */
const ROW = 40;

/** A list of `count` items down a column, each with a real box. */
function column(count: number): HTMLElement {
  const container = document.createElement("div");
  for (let i = 0; i < count; i += 1) {
    const item = document.createElement("div");
    item.setAttribute("data-item", String(i));
    const top = i * ROW;
    item.getBoundingClientRect = () =>
      ({
        x: 0,
        y: top,
        left: 0,
        top,
        width: 200,
        height: ROW,
        right: 200,
        bottom: top + ROW,
        toJSON: () => ({}),
      }) as DOMRect;
    container.append(item);
  }
  document.body.append(container);
  return container;
}

/** The middle of row `i`, and a point in its top or bottom half. */
const middleOf = (i: number) => ({ clientX: 100, clientY: i * ROW + ROW / 2 });
const topHalfOf = (i: number) => ({ clientX: 100, clientY: i * ROW + 4 });

afterEach(() => {
  document.body.innerHTML = "";
});

describe("what is under the pointer", () => {
  it("a_point_inside_an_item_names_that_item", () => {
    const list = column(3);
    expect(itemUnderPointer(list, "data-item", 100, ROW + 20, true)?.id).toBe("1");
  });

  it("a_point_past_the_last_item_names_nothing_rather_than_the_nearest", () => {
    // The gap after the last tab is not the last tab. Reporting it as one would move a
    // tab the user was aiming past.
    const list = column(3);
    expect(itemUnderPointer(list, "data-item", 100, 500, true)).toBe(null);
  });

  it("a_shared_edge_belongs_to_one_item_rather_than_to_both", () => {
    const list = column(3);
    expect(itemUnderPointer(list, "data-item", 100, ROW - 1, true)?.id).toBe("0");
    expect(itemUnderPointer(list, "data-item", 100, ROW, true)?.id).toBe("1");
  });

  it("a_column_decides_the_side_from_the_vertical_midpoint", () => {
    const list = column(3);
    expect(itemUnderPointer(list, "data-item", 100, ROW + 4, true)?.before).toBe(true);
    expect(itemUnderPointer(list, "data-item", 100, ROW + 36, true)?.before).toBe(false);
  });

  it("a_row_decides_the_side_from_the_horizontal_midpoint_instead", () => {
    // The axis follows the strip rather than the screen, and reading the wrong one puts
    // the insertion line on an edge the drop will not use — visible only on the two
    // arrangements a hand test on a top strip never reaches.
    const list = column(3);
    expect(itemUnderPointer(list, "data-item", 50, ROW + 20, false)?.before).toBe(true);
    expect(itemUnderPointer(list, "data-item", 150, ROW + 20, false)?.before).toBe(false);
  });
});

/** Start a gesture on row `from`, and hand back the callbacks it will report through. */
function press(list: HTMLElement, from: number) {
  const handle = list.children[from]!;
  const onStart = vi.fn();
  const onOver = vi.fn();
  const onDrop = vi.fn();
  const onCancel = vi.fn();
  const cancel = beginReorderDrag({
    origin: { ...middleOf(from), pointerId: 1 },
    handle,
    container: list,
    attribute: "data-item",
    vertical: true,
    onStart,
    onOver,
    onDrop,
    onCancel,
  });
  return { cancel, onStart, onOver, onDrop, onCancel };
}

/** Move the pointer to a point, as the window sees it. */
function moveTo(point: { clientX: number; clientY: number }): void {
  window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, ...point }));
}

/** Release it there. */
function release(point: { clientX: number; clientY: number }): void {
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, ...point }));
}

describe("the gesture", () => {
  it("a_press_and_release_that_never_moved_is_a_click_and_not_a_reorder", () => {
    // Without the threshold, selecting a tab would begin a drag of it and a hand that
    // moves a pixel would reorder the strip on every click.
    const list = column(3);
    const { onStart, onDrop, onCancel } = press(list, 0);
    release(middleOf(0));
    expect(onStart).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("a_press_that_wanders_below_the_threshold_is_still_a_click", () => {
    const list = column(3);
    const { onStart, onDrop, onCancel } = press(list, 0);
    const nudged = middleOf(0);
    moveTo({ clientX: nudged.clientX, clientY: nudged.clientY + REORDER_THRESHOLD_PX - 1 });
    release({ clientX: nudged.clientX, clientY: nudged.clientY + REORDER_THRESHOLD_PX - 1 });
    expect(onStart).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("a_press_that_travels_far_enough_becomes_a_drag_exactly_once", () => {
    const list = column(3);
    const { onStart } = press(list, 0);
    moveTo(middleOf(1));
    moveTo(middleOf(2));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("a_release_over_an_item_drops_onto_it_and_says_which_side", () => {
    const list = column(3);
    const { onDrop } = press(list, 0);
    moveTo(topHalfOf(2));
    release(topHalfOf(2));
    expect(onDrop).toHaveBeenCalledWith({ id: "2", before: true });
  });

  it("a_release_over_nothing_leaves_the_order_alone", () => {
    // The strip's own padding, past the last tab. Falling back to the nearest item would
    // move a tab the user was deliberately aiming past.
    const list = column(3);
    const { onDrop, onCancel } = press(list, 0);
    moveTo({ clientX: 100, clientY: 500 });
    release({ clientX: 100, clientY: 500 });
    expect(onDrop).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("the_pointer_sitting_still_is_not_reported_over_and_over", () => {
    // `pointermove` fires while the pointer is still, and an unconditional report would
    // re-render the whole strip per event for the length of the drag.
    const list = column(3);
    const { onOver } = press(list, 0);
    moveTo(middleOf(2));
    moveTo(middleOf(2));
    moveTo(middleOf(2));
    expect(onOver).toHaveBeenCalledTimes(1);
  });

  it("escape_abandons_a_drag_in_progress", () => {
    const list = column(3);
    const { onDrop, onCancel } = press(list, 0);
    moveTo(middleOf(2));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    release(middleOf(2));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("escape_before_a_drag_has_begun_does_not_consume_the_key", () => {
    const list = column(3);
    press(list, 0);
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });

  it("a_second_pointer_cannot_steer_or_end_the_first_ones_drag", () => {
    const list = column(3);
    const { onDrop, onOver } = press(list, 0);
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 2, ...middleOf(2) }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2, ...middleOf(2) }));
    expect(onOver).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("cancelling_leaves_no_listener_on_the_window", () => {
    // A row can be unmounted mid-drag — the plan surface re-keys its rows as the list
    // reorders — and listeners left behind would go on reordering a list nobody is
    // touching.
    const list = column(3);
    const { cancel, onDrop, onOver, onCancel } = press(list, 0);
    cancel();
    expect(onCancel).toHaveBeenCalledTimes(1);
    moveTo(middleOf(2));
    release(middleOf(2));
    expect(onOver).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("an_ending_is_reported_once_however_many_times_it_is_asked_for", () => {
    const list = column(3);
    const { cancel, onDrop, onCancel } = press(list, 0);
    moveTo(middleOf(2));
    release(middleOf(2));
    cancel();
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });
});
