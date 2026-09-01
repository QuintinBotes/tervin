/**
 * Dragging one item of a list into a different place in it, using the pointer.
 *
 * ## Why this is not the HTML5 drag model
 *
 * It was, in both places that use this — the tab strip and the plan surface — and it had
 * to stop being. `dragDropEnabled` is now **true** in `tauri.conf.json`, because that is
 * the only way a file dragged in from Finder arrives with a real path
 * (`lib/filedrop.ts` measures what the page gets instead, which is a filename and no
 * location). With that setting on, wry installs the platform's drag destination on the
 * webview and `tauri-runtime-wry`'s listener ends in a hardcoded `true`, so it never
 * falls through to WebKit: `dragstart` fires, `dragover` never does, and **no HTML5 drag
 * inside this window works at all**. One or the other, and the file drop won.
 *
 * So the gesture is rebuilt on pointer events, which nothing intercepts. The arithmetic
 * that decides *where* a drop lands did not move and is still at each call site; what is
 * here is only the gesture — when a drag has begun, what is under the pointer, and how it
 * ends.
 *
 * ## The threshold, and what it protects
 *
 * A `pointerdown` on a tab is a click until it has travelled far enough not to be one.
 * Without that, selecting a tab would begin a drag of it, and a hand that moves a pixel
 * between press and release — which is most hands — would reorder the strip on every
 * click. [`REORDER_THRESHOLD_PX`] is the distance, and the drag does not exist before it
 * is crossed: no mark is drawn, and letting go early reports a cancel rather than a drop
 * onto whatever happens to be under the pointer.
 *
 * ## Where the listeners live, which is the same answer `drag.ts` gives
 *
 * On `window`, and the pointer is captured as well. They answer different failures.
 * Capture keeps events coming while the pointer is outside the window, and makes
 * `lostpointercapture` a usable end-of-drag signal; the `window` listeners cover both
 * that case and the one where capture is unavailable — `setPointerCapture` is absent
 * under jsdom, which is where these are tested, and throws for a pointer id the element
 * never saw. There is no fallback branch to keep in step: there is one path, and capture
 * makes it better where it exists.
 *
 * The item under the pointer is found by asking the container's own items for their
 * boxes, rather than by `document.elementFromPoint`. That is not a preference either:
 * jsdom does not implement `elementFromPoint`, and calling it *throws* rather than
 * returning null, so a gesture built on it could not be tested at all. Boxes are what the
 * existing tests already stub.
 */

/**
 * How far the pointer must travel before a press becomes a drag.
 *
 * Four pixels, which is the distance a click survives on a trackpad. Two was tried first
 * and a deliberate click on an already-active tab intermittently reordered the strip;
 * eight is far enough that a short, decisive drag of a 26px tab feels like it was
 * ignored. It is measured from the press in both axes together, because a drag along a
 * vertical strip is vertical travel and the same number has to mean the same gesture on
 * either edge.
 */
export const REORDER_THRESHOLD_PX = 4;

/** An item the pointer is over, and which side of it a drop would go. */
export interface ReorderPoint {
  /** The value of the item attribute — a tab id, or a step's index as written. */
  id: string;
  /** Whether a drop lands before this item rather than after it. */
  before: boolean;
}

/**
 * Which item in `container` the pointer is over, and which half of it.
 *
 * The axis follows the strip rather than the screen: a left or right strip stacks its
 * items top to bottom, so the question there is whether the pointer is above the item's
 * middle, not whether it is left of it. Reading the wrong axis puts the insertion line on
 * an edge the drop will not use, and does so only in the two arrangements a hand test on
 * a top strip never reaches.
 *
 * Null for a pointer outside every item — the gap past the last tab, or the strip's own
 * padding — which a caller must treat as "nowhere to drop" rather than as the nearest
 * item.
 */
export function itemUnderPointer(
  container: Element,
  attribute: string,
  clientX: number,
  clientY: number,
  vertical: boolean,
): ReorderPoint | null {
  for (const item of container.querySelectorAll(`[${attribute}]`)) {
    const box = item.getBoundingClientRect();
    // Half-open, so two items sharing an edge cannot both claim the pixels between them.
    if (clientX < box.left || clientX >= box.right) continue;
    if (clientY < box.top || clientY >= box.bottom) continue;
    const id = item.getAttribute(attribute);
    if (id === null) continue;
    const before = vertical
      ? clientY < box.top + box.height / 2
      : clientX < box.left + box.width / 2;
    return { id, before };
  }
  return null;
}

export interface ReorderDragOptions {
  /** Where the press happened, and which pointer made it. */
  origin: { clientX: number; clientY: number; pointerId: number };
  /** The item pressed. Pointer capture is taken on this. */
  handle: Element;
  /** The element whose items are candidates. */
  container: Element;
  /** The attribute naming an item, such as `data-tab`. */
  attribute: string;
  /** True for a strip that stacks its items down a column. */
  vertical: boolean;
  /** Called once, when the press has travelled far enough to be a drag. */
  onStart?: () => void;
  /** Called as the pointer moves, with what is under it — null included. */
  onOver: (point: ReorderPoint | null) => void;
  /** Called on release over an item, and only after a drag actually began. */
  onDrop: (point: ReorderPoint) => void;
  /** Called for every other ending: a click, Escape, a release over nothing. */
  onCancel: () => void;
}

/**
 * Watch a press, and report what it turns into.
 *
 * Returns its own cancellation, which is not optional politeness: a row can be unmounted
 * mid-drag — the plan surface re-keys its rows as the list reorders — and listeners left
 * on `window` by an element that no longer exists go on reordering a list nobody is
 * touching.
 */
export function beginReorderDrag(options: ReorderDragOptions): () => void {
  const { origin, handle, container, attribute, vertical } = options;
  let started = false;
  let over: ReorderPoint | null = null;
  let live = true;

  const finish = (dropped: boolean) => {
    if (!live) return;
    live = false;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", abandon);
    window.removeEventListener("keydown", key);
    handle.releasePointerCapture?.(origin.pointerId);
    // A drop needs both halves: a drag that began, and somewhere to put it. A release
    // over the strip's padding is a cancel, not a move to the nearest tab.
    if (dropped && started && over) options.onDrop(over);
    else options.onCancel();
  };

  function move(event: PointerEvent) {
    if (event.pointerId !== origin.pointerId) return;
    if (!started) {
      const travelled = Math.hypot(
        event.clientX - origin.clientX,
        event.clientY - origin.clientY,
      );
      if (travelled < REORDER_THRESHOLD_PX) return;
      started = true;
      // Taken here rather than on the press, so that an ordinary click never captures a
      // pointer it is about to release.
      handle.setPointerCapture?.(origin.pointerId);
      options.onStart?.();
    }
    const next = itemUnderPointer(container, attribute, event.clientX, event.clientY, vertical);
    // Guarded because `pointermove` fires while the pointer is still, and an
    // unconditional report would re-render the whole strip per event.
    if (next?.id === over?.id && next?.before === over?.before) return;
    over = next;
    options.onOver(next);
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== origin.pointerId) return;
    finish(true);
  }

  function abandon(event: PointerEvent) {
    if (event.pointerId !== origin.pointerId) return;
    finish(false);
  }

  function key(event: KeyboardEvent) {
    // Escape abandons a drag in progress, the way it abandons every other gesture in this
    // product. It does not consume the key when nothing has begun.
    if (event.key !== "Escape" || !started) return;
    event.preventDefault();
    finish(false);
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", abandon);
  window.addEventListener("keydown", key);

  return () => finish(false);
}
