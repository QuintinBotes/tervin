/**
 * @vitest-environment jsdom
 *
 * These pointer paths are evidence about arithmetic and the callback contract only.
 * jsdom has no native drag model: green tests cannot establish that a drag works in the
 * Tauri window. Capture is absent here unless a test supplies it; real capture and the
 * platform's interception of HTML5 drag need observation in the product.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { COLUMNS, columnFor, dropTargets, type Column, type TaskStatus } from "./board";
import { beginBoardDrag } from "./boarddrag";

const cancellations: Array<() => void> = [];

// The surface always supplies this option. The mounted cases below the reader bind its
// actual prose; this seam uses the same capability availability, including on returns.
const currentCapability = (column: Column): string | null => column.id === "backlog" ? null : "workflow not available";

function fixture(status: TaskStatus = "in_progress", emptyBacklog = false, refuseColumn = currentCapability) {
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
    handle, container: board, status, refuseColumn, ...callbacks,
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

  it("an_illegal_column_refuses_with_its_reason_and_only_available_destination_columns", () => {
    // Plan test (d) asked for legal statuses so a refusal would say what is possible.
    // Ruling V corrects that intent: unreachable statuses contradict the sibling refusals.
    // U keeps a return silent. V's advertised set still follows the exact legal-drop
    // and capability intersection: Backlog can accept this drop, including a return.
    const drag = fixture("backlog");
    pointer("pointermove", 250);
    pointer("pointerup", 250);
    expect(drag.onRefuse).toHaveBeenCalledExactlyOnceWith({
      column: COLUMNS[2],
      reason: "work nobody has started has nothing to review",
      availableColumns: [COLUMNS[0]],
    });
    expect(drag.onDrop).not.toHaveBeenCalled();
  });
});

describe("the gesture boundaries", () => {
  it("pickup_reads_the_measured_threshold_from_reorder_instead_of_declaring_another", () => {
    const filename = ["src/lib/boarddrag.ts", "ui/src/lib/boarddrag.ts"].map((path) => resolve(path)).find(existsSync);
    expect(filename, "find the shipped gesture from either Vitest working directory").toBeDefined();
    const source = readFileSync(filename!, "utf8")
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");
    expect(source, "the measured pickup threshold must be imported from reorder.ts")
      .toMatch(/import\s*\{[^}]*\bREORDER_THRESHOLD_PX\b[^}]*\}\s*from\s*["']\.\/reorder["']/);
  });

  it("diagonal_pickup_uses_the_distance_travelled_rather_than_the_largest_axis", () => {
    const drag = fixture();
    pointer("pointermove", 152, 52);
    expect(drag.onStart, "a two-by-two diagonal is still less than four pixels").not.toHaveBeenCalled();
    pointer("pointermove", 153, 53);
    expect(drag.onStart, "a three-by-three diagonal travels more than four pixels").toHaveBeenCalledTimes(1);
  });

  it("Escape_before_pickup_cancels_the_press_so_later_motion_cannot_write", () => {
    const drag = fixture();
    const escape = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    window.dispatchEvent(escape);
    expect(drag.onCancel, "Escape abandons the pending press as well as a picked-up card").toHaveBeenCalledTimes(1);
    expect(escape.defaultPrevented).toBe(true);
    pointer("pointermove", 50);
    pointer("pointerup", 50);
    expect(drag.onStart).not.toHaveBeenCalled();
    expect(drag.onDrop).not.toHaveBeenCalled();
  });

  it("available_destinations_follow_board_ts_for_each_status_and_current_capability", () => {
    // Bind the callback to the shared table over every drawn status and both capability
    // configurations. A literal Backlog answer misses both empty and multi-column cases.
    for (const source of COLUMNS) {
      for (const status of source.statuses) {
        for (const capability of [currentCapability, () => null, () => "workflow not available"]) {
          const drag = fixture(status, false, capability);
          pointer("pointermove", 350);
          const expected = COLUMNS.filter((column) => dropTargets(status).accepted.includes(column.id)
            && capability(column) === null);
          expect(drag.onStart).toHaveBeenCalledTimes(1);
          for (const answer of drag.onStart.mock.calls[0]![0]) {
            expect(answer.availableColumns, `${status} destinations must agree with board.ts and the supplied capability`)
              .toEqual(expected);
          }
          drag.cancel();
        }
      }
    }
  });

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

  for (const [index, column] of COLUMNS.entries()) {
    for (const status of column.statuses) {
      it(`${status}_returning_to_the_source_column_is_accepted_with_the_surfaces_capability_option`, () => {
        const drag = fixture(status);
        pointer("pointermove", 350);
        pointer("pointermove", index * 100 + 50);
        pointer("pointerup", index * 100 + 50);
        expect(drag.onDrop, "returning is accepted even when arriving would need a workflow")
          .toHaveBeenCalledExactlyOnceWith(column);
        expect(drag.onRefuse).not.toHaveBeenCalled();
        expect(drag.onCancel).not.toHaveBeenCalled();
      });
    }
  }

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
