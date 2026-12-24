/**
 * Dragging a boundary along one axis, the way a native window does it.
 *
 * One implementation for both boundaries a user can drag — the divider between panes
 * and the file explorer's column edge — because they are the same gesture and the
 * defect this module exists to remove was in the arithmetic rather than in either
 * caller. `docs/v1/specs/38-feels-native.md` asks for the second one to reuse whatever
 * falls out of the first; this is that.
 *
 * ## Absolute, never accumulated
 *
 * The divider's old drag sent *increments*: each `pointermove` added `current - last`
 * to the pane ahead of it and advanced `last`. Any part of an increment that a clamp
 * refused — and both callers clamp, so a pane cannot collapse and a column cannot
 * swallow the window — was discarded by the receiver and kept by the pointer. The two
 * drifted apart by exactly the travel spent against the stop, and never came back
 * together, so a drag that touched either end finished somewhere the cursor was not.
 * That is the whole of "resizing is horrible and I have no control, it jumps to
 * different sizes".
 *
 * So `onMove` is handed a position rather than a change: where the boundary should be
 * *now*, in pixels from the container's leading edge. A clamp then costs only the
 * frames it happens on, because the next frame is computed from the pointer again
 * rather than from what the last frame was allowed to keep.
 *
 * ## Why the pointer is captured *and* the listeners are on `window`
 *
 * They answer different failures and neither is redundant.
 *
 * `setPointerCapture` keeps events coming while the pointer is outside the window —
 * drag a divider off the left edge of the screen and let go there, and without capture
 * the `pointerup` is never delivered, so the drag is still live when the pointer comes
 * back and the boundary jumps to meet it. It is also what makes `lostpointercapture` a
 * usable end-of-drag signal.
 *
 * The listeners stay on `window` because a captured event still propagates up from its
 * target, so one set of handlers covers both the captured case and the case where
 * capture is unavailable — `setPointerCapture` is absent under jsdom and throws for a
 * pointer id the element never saw. There is no fallback branch to keep in step with
 * the real one; there is one path, and capture makes it better where it exists.
 *
 * ## Ending
 *
 * `cancel()` is returned rather than assumed, because a handle can be unmounted
 * mid-drag — zooming a pane removes every divider in the tab — and listeners left on
 * `window` by an element that no longer exists go on resizing a split the user is not
 * touching.
 */

/** Which axis a boundary moves along. `x` for a vertical edge, `y` for a horizontal one. */
export type DragAxis = "x" | "y";

export interface AxisDragOptions {
  /** The `pointerdown` that started it. */
  event: PointerEvent;
  /** The handle being dragged. Pointer capture is taken on this. */
  handle: Element;
  /** The box the boundary moves within; positions are measured from its leading edge. */
  container: Element;
  axis: DragAxis;
  /**
   * Where the boundary should be now.
   *
   * `position` is pixels from the container's leading edge, already corrected for
   * where within the handle the drag started, so a boundary does not jump to centre
   * itself under the cursor on the first move. `extent` is the container's own size
   * along the axis, passed alongside because a caller working in fractions needs the
   * denominator and re-reading it per frame would force a layout.
   */
  onMove: (position: number, extent: number) => void;
  /** Called once when the drag finishes, however it finishes. */
  onEnd?: () => void;
}

/**
 * Start dragging a boundary. Returns a function that ends the drag early.
 *
 * Safe to call the returned function after the drag has already ended; ending is
 * idempotent because `pointerup`, `pointercancel`, `lostpointercapture` and an unmount
 * can all arrive for the same drag and the first one is the one that counts.
 */
export function beginAxisDrag({
  event,
  handle,
  container,
  axis,
  onMove,
  onEnd,
}: AxisDragOptions): () => void {
  const coordOf = (e: { clientX: number; clientY: number }) =>
    axis === "x" ? e.clientX : e.clientY;

  const handleBox = handle.getBoundingClientRect();
  // The middle of the handle is the boundary it stands for. Grabbing it near an edge
  // must not move the boundary, so the offset between the two is held for the drag.
  const handleMid =
    axis === "x"
      ? handleBox.left + handleBox.width / 2
      : handleBox.top + handleBox.height / 2;
  const grab = coordOf(event) - handleMid;

  // Read once. The container cannot change size during a drag that is only changing
  // what is inside it, and reading it per frame would force a layout on every move.
  const containerBox = container.getBoundingClientRect();
  const start = axis === "x" ? containerBox.left : containerBox.top;
  const extent = Math.max(axis === "x" ? containerBox.width : containerBox.height, 1);

  let live = true;
  const body = typeof document === "undefined" ? null : document.body;
  const previousCursor = body?.style.cursor ?? "";
  // A drag that selects the text it passes over is the clearest sign the window is not
  // native. Restored rather than cleared, so a caller that had its own is not robbed.
  const previousSelect = body?.style.userSelect ?? "";

  const move = (e: PointerEvent) => {
    if (!live || e.pointerId !== event.pointerId) return;
    onMove(coordOf(e) - grab - start, extent);
  };

  const end = () => {
    if (!live) return;
    live = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("lostpointercapture", end);
    if (body) {
      body.style.cursor = previousCursor;
      body.style.userSelect = previousSelect;
    }
    releasePointer(handle, event.pointerId);
    onEnd?.();
  };

  capturePointer(handle, event.pointerId);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  window.addEventListener("lostpointercapture", end);
  if (body) {
    // Hold the resize cursor for the whole drag, even over a child that has its own.
    body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
    body.style.userSelect = "none";
  }

  return end;
}

/**
 * Take pointer capture, where there is such a thing.
 *
 * Absent under jsdom, and specified to throw `NotFoundError` for a pointer id that is
 * not active — which a synthesised `pointerdown` produces. Neither is a reason for the
 * drag not to happen: the `window` listeners carry it either way, and capture is the
 * improvement rather than the mechanism.
 */
export function capturePointer(handle: Element, pointerId: number): void {
  try {
    handle.setPointerCapture?.(pointerId);
  } catch {
    // Unsupported or not an active pointer. The drag proceeds without it.
  }
}

export function releasePointer(handle: Element, pointerId: number): void {
  try {
    if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture?.(pointerId);
  } catch {
    // Already released, or never captured.
  }
}
