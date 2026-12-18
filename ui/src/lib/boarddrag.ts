/**
 * A Board card chooses a column with pointer events; the column owns its dropStatus.
 *
 * HTML5 dragover never fires in this window: dragDropEnabled is true so Finder drops
 * arrive with real paths, wry installs the platform drag destination, and the runtime's
 * listener returns a hardcoded true. Turning it off lets WebKit navigate to a dropped
 * file (filedrop.ts records that failure). Synthetic HTML5 tests would still pass.
 *
 * Green drag tests in jsdom are evidence about arithmetic and the callback contract
 * only. They observe neither the native drag layer nor real pointer capture. The
 * product gesture still needs a person dragging a card in the Tauri window.
 *
 * Reorder's gesture cannot hand off between containers or target an empty column. Its
 * measured threshold is shared, however: 2px misfired on clicks and 8px felt ignored;
 * REORDER_THRESHOLD_PX records why 4px survived. Window listeners cover unavailable
 * capture, and capture keeps delivering outside the window where the platform allows it.
 */
import { COLUMNS, columnFor, dropTargets, type Column, type TaskStatus } from "./board";
import { REORDER_THRESHOLD_PX } from "./reorder";

/** A column's answer and the columns with a legal drop and an available workflow. */
export interface BoardDragTarget {
  column: Column;
  reason: string | null;
  availableColumns: readonly Column[];
}

interface BoardDragOptions {
  origin: { clientX: number; clientY: number; pointerId: number };
  handle: Element;
  container: Element;
  status: TaskStatus;
  refuseColumn?: (column: Column) => string | null;
  onStart: (targets: readonly BoardDragTarget[]) => void;
  onOver: (target: BoardDragTarget | null) => void;
  onDrop: (column: Column) => void;
  onRefuse: (target: BoardDragTarget) => void;
  onCancel: () => void;
}

/** Returns cancellation for unmount, a changed card, or a project switch. */
export function beginBoardDrag(options: BoardDragOptions): () => void {
  const { origin, handle, container, status } = options;
  const legality = dropTargets(status);
  const source = columnFor(status);
  const answers = COLUMNS.map((column) => ({
    column,
    reason: legality.accepted.includes(column.id)
      ? options.refuseColumn?.(column) ?? null
      : legality.refused.find((entry) => entry.column === column.id)!.reason,
  }));
  // Ruling V's advertised destinations need both legality and capability. U's no-op
  // exemption is applied afterwards, so a return never advertises a missing workflow.
  const availableColumns = answers.filter((answer) => answer.reason === null)
    .map((answer) => answer.column);
  const targets: BoardDragTarget[] = answers.map((answer) => ({
    ...answer,
    // Returning is not an arrival and never requires a launch or review workflow.
    reason: answer.column === source ? null : answer.reason,
    availableColumns,
  }));
  let started = false;
  let live = true;
  let over: BoardDragTarget | null = null;

  function under(event: PointerEvent): BoardDragTarget | null {
    // Column boxes, scoped to this board. Cards use data-task-id at the press site:
    // querying both levels with one attribute would select the ancestor every time.
    for (const element of container.querySelectorAll("[data-column-id]")) {
      const box = element.getBoundingClientRect();
      // Half-open: adjacent columns cannot both claim the same pixel column or row.
      if (event.clientX < box.left || event.clientX >= box.right) continue;
      if (event.clientY < box.top || event.clientY >= box.bottom) continue;
      return targets.find((target) => target.column.id === element.getAttribute("data-column-id")) ?? null;
    }
    return null;
  }

  function finish(target: BoardDragTarget | null) {
    if (!live) return;
    live = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", abandon);
    window.removeEventListener("keydown", key);
    handle.removeEventListener("lostpointercapture", abandon);
    // Release can throw if the pointer has already ended. Remove the loss listener first
    // and keep the completion outside the try: neither failure may swallow the drop.
    try {
      if (started) handle.releasePointerCapture?.(origin.pointerId);
    } catch { /* The window listeners have already been removed. */ }
    if (!started || target === null) options.onCancel();
    else if (target.reason !== null) options.onRefuse(target);
    else options.onDrop(target.column);
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== origin.pointerId) return;
    if (!started) {
      const travelled = Math.hypot(event.clientX - origin.clientX, event.clientY - origin.clientY);
      if (travelled < REORDER_THRESHOLD_PX) return;
      started = true;
      try {
        handle.setPointerCapture?.(origin.pointerId);
      } catch { /* Window listeners also serve a platform that refuses capture. */ }
      options.onStart(targets);
    }
    event.preventDefault();
    const next = under(event);
    if (next === over) return;
    over = next;
    options.onOver(next);
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== origin.pointerId) return;
    // The final event can have a position for which no move was delivered.
    finish(under(event));
  }

  function abandon(event: Event) {
    if ((event as PointerEvent).pointerId !== origin.pointerId) return;
    finish(null);
  }

  function key(event: KeyboardEvent) {
    // Escape abandons the press even before pickup, so later motion cannot revive it.
    if (event.key !== "Escape") return;
    event.preventDefault();
    finish(null);
  }

  window.addEventListener("pointermove", move, { passive: false });
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", abandon);
  window.addEventListener("keydown", key);
  handle.addEventListener("lostpointercapture", abandon);
  return () => finish(null);
}
