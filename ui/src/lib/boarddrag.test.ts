/**
 * @vitest-environment jsdom
 *
 * These pointer paths are evidence about arithmetic and the callback contract only.
 * jsdom has no native drag model: green tests cannot establish that a drag works in the
 * Tauri window. Capture is absent here unless a test supplies it; real capture and the
 * platform's interception of HTML5 drag need observation in the product.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLUMNS, columnFor, type TaskStatus } from "./board";
import { beginBoardDrag } from "./boarddrag";

const cancellations: Array<() => void> = [];

function fixture(status: TaskStatus = "in_progress", emptyBacklog = false) {
  const board = document.createElement("div");
  for (const [index, column] of COLUMNS.entries()) {
    const element = document.createElement("section");
    element.dataset.columnId = column.id;
    // Adjacent, 100px wide columns make the shared edge an exact test input.
    element.getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 200);
    board.append(element);
  }
  const handle = document.createElement("div");
  handle.dataset.taskId = "task_a";
  handle.dataset.taskStatus = status;
  const source = COLUMNS.indexOf(columnFor(status)!);
  expect(source, "the source status must have a drawn column").toBeGreaterThanOrEqual(0);
  board.children[source]!.append(handle);
  if (!emptyBacklog) {
    const other = document.createElement("div");
    other.dataset.taskId = "task_b";
    other.getBoundingClientRect = () => new DOMRect(0, 0, 100, 200);
    board.children[0]!.append(other);
  }
  document.body.append(board);
  const callbacks = {
    onStart: vi.fn(), onOver: vi.fn(), onDrop: vi.fn(), onRefuse: vi.fn(), onCancel: vi.fn(),
  };
  const cancel = beginBoardDrag({
    origin: { clientX: source * 100 + 50, clientY: 50, pointerId: 1 },
    handle, container: board, status, ...callbacks,
  });
  cancellations.push(cancel);
  return { board, handle, cancel, ...callbacks };
}

function pointer(type: string, x: number, y = 50, pointerId = 1) {
  window.dispatchEvent(new PointerEvent(type, { pointerId, clientX: x, clientY: y, bubbles: true }));
}

afterEach(() => {
  for (const cancel of cancellations.splice(0)) cancel();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("the four board drag paths", () => {
  it("a_pointer_path_between_columns_reports_the_target_column", () => {
    const drag = fixture();
    pointer("pointermove", 50);
    pointer("pointerup", 50);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
    expect(drag.onCancel).not.toHaveBeenCalled();
  });

  it("a_path_ending_outside_every_column_reports_a_cancel", () => {
    const drag = fixture();
    pointer("pointermove", 50);
    pointer("pointermove", 350);
    pointer("pointerup", 350);
    expect(drag.onCancel).toHaveBeenCalledExactlyOnceWith();
    expect(drag.onDrop).not.toHaveBeenCalled();
  });

  it("a_drop_into_an_empty_column_is_expressible", () => {
    const drag = fixture("in_progress", true);
    expect(drag.board.children[0]!.querySelectorAll("[data-task-id]"), "Backlog must be empty").toHaveLength(0);
    pointer("pointermove", 50);
    pointer("pointerup", 50);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
  });

  it("an_illegal_column_refuses_with_its_reason_and_the_legal_statuses", () => {
    const drag = fixture("backlog");
    pointer("pointermove", 250);
    pointer("pointerup", 250);
    expect(drag.onRefuse).toHaveBeenCalledExactlyOnceWith({
      column: COLUMNS[2],
      reason: "work nobody has started has nothing to review",
      legalStatuses: ["ready", "ready_for_agent", "blocked", "cancelled", "in_progress"],
    });
    expect(drag.onDrop).not.toHaveBeenCalled();
  });
});

describe("the gesture boundaries", () => {
  it("three_pixels_remain_a_click_and_four_pixels_begin_exactly_one_drag", () => {
    const drag = fixture();
    pointer("pointermove", 153);
    expect(drag.onStart).not.toHaveBeenCalled();
    pointer("pointermove", 154);
    expect(drag.onStart).toHaveBeenCalledTimes(1);
    pointer("pointermove", 160);
    expect(drag.onStart).toHaveBeenCalledTimes(1);
  });

  it("a_release_without_crossing_the_threshold_cancels", () => {
    const drag = fixture();
    pointer("pointermove", 153);
    pointer("pointerup", 153);
    expect(drag.onCancel).toHaveBeenCalledTimes(1);
    expect(drag.onDrop).not.toHaveBeenCalled();
  });

  it("a_shared_edge_belongs_to_one_column_rather_than_to_both", () => {
    const drag = fixture();
    pointer("pointermove", 99);
    expect(drag.onOver.mock.lastCall?.[0]?.column.id).toBe("backlog");
    pointer("pointermove", 100);
    expect(drag.onOver.mock.lastCall?.[0]?.column.id).toBe("in_progress");
    pointer("pointermove", 100, 200);
    expect(drag.onOver.mock.lastCall?.[0]).toBeNull();
  });

  it("returning_to_the_source_column_is_an_accepted_drop", () => {
    const drag = fixture();
    pointer("pointermove", 50);
    pointer("pointermove", 150);
    pointer("pointerup", 150);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[1]);
    expect(drag.onCancel).not.toHaveBeenCalled();
  });

  it("handoffs_report_columns_and_null_only_when_the_target_changes", () => {
    const drag = fixture();
    pointer("pointermove", 50);
    pointer("pointermove", 55);
    pointer("pointermove", 250);
    pointer("pointermove", 350);
    expect(drag.onOver.mock.calls.map(([target]) => target?.column.id ?? null))
      .toEqual(["backlog", "review", null]);
  });

  it("release_hit_tests_its_own_coordinates_instead_of_the_last_move", () => {
    const drag = fixture();
    pointer("pointermove", 250);
    pointer("pointerup", 50);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
  });

  it("a_second_pointer_cannot_steer_release_or_cancel_the_first", () => {
    const drag = fixture();
    pointer("pointermove", 50, 50, 2);
    expect(drag.onStart).not.toHaveBeenCalled();
    pointer("pointermove", 50);
    pointer("pointerup", 250, 50, 2);
    pointer("pointercancel", 250, 50, 2);
    expect(drag.onDrop).not.toHaveBeenCalled();
    expect(drag.onCancel).not.toHaveBeenCalled();
    pointer("pointerup", 50);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
  });

  for (const ending of ["Escape", "pointercancel", "lostpointercapture", "dispose"] as const) {
    it(`${ending}_cancels_once_and_stops_pointer_reports`, () => {
      const drag = fixture();
      pointer("pointermove", 50);
      if (ending === "Escape") {
        const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      } else if (ending === "dispose") drag.cancel();
      else if (ending === "lostpointercapture") {
        drag.handle.dispatchEvent(new PointerEvent(ending, { pointerId: 1 }));
      } else pointer(ending, 50);
      const reported = drag.onOver.mock.calls.length;
      pointer("pointermove", 250);
      pointer("pointerup", 250);
      drag.cancel();
      expect(drag.onCancel).toHaveBeenCalledTimes(1);
      expect(drag.onDrop).not.toHaveBeenCalled();
      expect(drag.onOver).toHaveBeenCalledTimes(reported);
    });
  }

  it("capture_is_taken_at_pickup_and_released_at_the_end", () => {
    const drag = fixture();
    const take = vi.fn();
    const release = vi.fn();
    drag.handle.setPointerCapture = take;
    drag.handle.releasePointerCapture = release;
    pointer("pointermove", 153);
    expect(take).not.toHaveBeenCalled();
    pointer("pointermove", 50);
    expect(take).toHaveBeenCalledExactlyOnceWith(1);
    pointer("pointerup", 50);
    expect(release).toHaveBeenCalledExactlyOnceWith(1);
  });

  for (const method of ["setPointerCapture", "releasePointerCapture"] as const) {
    it(`${method}_throwing_keeps_window_delivery_and_the_drop_callback`, () => {
      const drag = fixture();
      const errors: string[] = [];
      const uncaught = (event: ErrorEvent) => { errors.push(event.message); event.preventDefault(); };
      window.addEventListener("error", uncaught);
      drag.handle[method] = () => { throw new DOMException("No active pointer", "NotFoundError"); };
      try {
        pointer("pointermove", 50);
        pointer("pointerup", 50);
      } finally {
        window.removeEventListener("error", uncaught);
      }
      expect(errors, "capture failure must not escape into window event delivery").toEqual([]);
      expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
    });
  }

  it("columns_outside_this_board_are_not_hit_targets", () => {
    const drag = fixture();
    const foreign = document.createElement("section");
    foreign.dataset.columnId = "review";
    foreign.getBoundingClientRect = () => new DOMRect(0, 0, 100, 200);
    document.body.prepend(foreign);
    expect(foreign.parentElement, "the decoy must be outside the dragged board").toBe(document.body);
    pointer("pointermove", 50);
    pointer("pointerup", 50);
    expect(drag.onDrop).toHaveBeenCalledExactlyOnceWith(COLUMNS[0]);
  });
});
