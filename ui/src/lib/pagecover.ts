/**
 * Where a browser page may be on the screen now (#1029).
 *
 * A page in a pane is a window of another process, over Tervin's own. Nothing Tervin draws can lie
 * on top of it, so it is taken off the screen for as long as anything would: that is decided here,
 * by looking at what is drawn and not from a list of the things that can be, which the next one
 * added would be missing from.
 *
 * `page_place` in `crates/tervin-app/src/page_pane.rs` is what puts it there and takes it off.
 */

import * as api from "./api";
import { overlayOpen, useWorkspace } from "./store";

/** The gap between two points looked at: smaller than any button, menu row or notice Tervin draws. */
const GRID = 24;

/** How often every point is looked at. The corners, and what is drawn outside the app, each frame. */
const LOOK_MS = 100;

/** How often a page is told that it is still where it was: its lease is 1500 ms (`PLACE_LEASE`). */
const STILL_HERE_MS = 400;

/** How soon a page that could not be put there is tried again: its window was moving, or hidden. */
const AGAIN_MS = 120;

const points = (from: number, to: number, gap: number): number[] => {
  const inner: number[] = [];
  for (let at = from + 1 + gap; at < to - 1; at += gap) inner.push(at);
  return [from + 1, ...inner, to - 1];
};

/** Something drawn outside the app's root is over `box`: a menu, a sheet, a tooltip, a picker. */
function underLayer(el: Element, box: DOMRect): boolean {
  return [...document.body.children].some(
    (layer) =>
      !layer.contains(el) &&
      [layer, ...layer.querySelectorAll("*")].some((one) => {
        const at = one.getBoundingClientRect();
        // One pixel is what is drawn for a screen reader alone.
        return (
          at.width > 1 && at.height > 1 &&
          at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top
        );
      }),
  );
}

/**
 * Where `el` is, as parts of the window, or null unless all of it is on screen with nothing over
 * it. `every` looks at every point; without it, at the corners and the middle.
 */
function whereSeen(el: Element, every: boolean): api.PaneRect | null {
  const box = el.getBoundingClientRect();
  const { innerWidth: width, innerHeight: height } = window;
  if (box.width < 4 || box.height < 4) return null;
  if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) return null;
  const across = points(box.left, box.right, every ? GRID : box.width / 2);
  const down = points(box.top, box.bottom, every ? GRID : box.height / 2);
  const mine = (x: number, y: number) => {
    const hit = document.elementFromPoint(x, y);
    return hit !== null && el.contains(hit);
  };
  if (!down.every((y) => across.every((x) => mine(x, y)))) return null;
  if (underLayer(el, box)) return null;
  return { x: box.left / width, y: box.top / height, width: box.width / width, height: box.height / height };
}

/** Counts what is asked of the host. From the clock, so that a window that was reloaded goes on from there. */
let turn = Date.now();
export const nextTurn = (): number => ++turn;

/** The questions on screen, or waiting to be. No page is put anywhere meanwhile. */
let questions = 0;
const following = new Set<() => void>();

/** Take every page away in this turn, and keep them away until the answer is called. */
export function holdPages(): () => void {
  questions += 1;
  for (const takeOff of following) takeOff();
  let held = true;
  return () => {
    if (held) questions -= 1;
    held = false;
  };
}

/** The pointer is held down and moving: a divider, a pane or a selection being dragged. */
let dragging = false;
const dragEnds = () => {
  dragging = false;
};
if (typeof window !== "undefined") {
  window.addEventListener("pointermove", (e) => (dragging = e.buttons !== 0), true);
  window.addEventListener("dragstart", () => (dragging = true), true);
  for (const end of ["pointerup", "pointercancel", "dragend", "drop", "blur"]) window.addEventListener(end, dragEnds, true);
}

/**
 * Keep the page of `paneId` over `el` until the answer is called, which takes it off the screen.
 * `onShown` hears whether it is there. Each frame and outside React, as anything per frame is.
 */
export function followPane(paneId: string, el: Element, onShown: (shown: boolean) => void): () => void {
  let frame = 0;
  let shown = false;
  /** Counts each thing asked, so an answer that comes late is not taken for the last one's. */
  let asked = 0;
  let saidAt = -Infinity;
  let lookedAt = -Infinity;
  let before = "";

  const say = (now: boolean) => {
    if (shown === now) return;
    shown = now;
    onShown(now);
  };
  const place = (rect: api.PaneRect | null) => {
    const mine = ++asked;
    saidAt = performance.now();
    if (!rect) say(false);
    void api.pagePlace(paneId, rect, nextTurn()).then(
      (there) => mine === asked && say(there),
      () => mine === asked && say(false),
    );
  };
  /** Said even where no page was seen to arrive: one may be on its way. */
  let on = false;
  const takeOff = () => {
    if (!on) return;
    on = false;
    place(null);
  };

  const look = () => {
    frame = requestAnimationFrame(look);
    const now = performance.now();
    const every = !on || now - lookedAt >= LOOK_MS;
    if (every) lookedAt = now;
    const rect = dragging || questions > 0 || overlayOpen(useWorkspace.getState()) ? null : whereSeen(el, every);
    const at = JSON.stringify(rect);
    // Off while its place is changing, and back once two frames agree.
    const still = at === before;
    before = at;
    if (!rect || !still) return takeOff();
    if (now - saidAt < (shown ? STILL_HERE_MS : on ? AGAIN_MS : 0)) return;
    on = true;
    place(rect);
  };
  // In the turn that opens it, and not a frame later.
  const off = useWorkspace.subscribe((s) => {
    if (on && overlayOpen(s)) takeOff();
  });
  following.add(takeOff);
  frame = requestAnimationFrame(look);
  return () => {
    following.delete(takeOff);
    cancelAnimationFrame(frame);
    off();
    takeOff();
  };
}
