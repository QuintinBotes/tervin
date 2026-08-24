/**
 * @vitest-environment jsdom
 *
 * What `beginAxisDrag` promises, and what this file cannot say.
 *
 * jsdom has no layout and no pointer capture, so every box here is stubbed and every
 * event is synthesised. That is enough to prove the *arithmetic* — that a position is
 * absolute, that the grab offset is held, that a clamped caller re-attaches — which is
 * where the reported defect lived. It is not enough to prove the gesture: that a real
 * divider tracks a real pointer 1:1, and that a drag which leaves the window still
 * ends, are claims about a real window and belong to `tests/e2e/resize.e2e.ts`.
 *
 * `docs/v1/specs/38-feels-native.md` says so in its own words — "these cannot be
 * verified in jsdom" — and the reason 3,237 green tests never saw the bug is that
 * nothing here would have.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { beginAxisDrag } from "./drag";

/** An element with a fixed box, since jsdom lays nothing out. */
function boxed(rect: { left: number; top: number; width: number; height: number }): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () =>
    ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

function pointer(type: string, coords: { clientX?: number; clientY?: number }, id = 1) {
  // jsdom does not construct PointerEvent, and the code reads only these fields.
  const event = new MouseEvent(type, { bubbles: true, ...coords }) as unknown as PointerEvent;
  Object.defineProperty(event, "pointerId", { value: id });
  return event;
}

/** A container 1000px wide starting at 100, with a 10px handle in the middle of it. */
function scene() {
  const container = boxed({ left: 100, top: 0, width: 1000, height: 500 });
  const handle = boxed({ left: 595, top: 0, width: 10, height: 500 });
  container.appendChild(handle);
  const seen: Array<{ position: number; extent: number }> = [];
  return { container, handle, seen };
}

afterEach(() => {
  document.body.innerHTML = "";
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
});

describe("dragging a boundary", () => {
  it("reports where the boundary should be, not how far the pointer moved", () => {
    const { container, handle, seen } = scene();
    // Grab the exact middle of the handle: 595 + 5 = 600.
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    window.dispatchEvent(pointer("pointermove", { clientX: 700 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 300 }));

    // 700 is 600px from the container's left edge at 100; 300 is 200px from it.
    expect(seen.map((s) => s.position)).toEqual([600, 200]);
    expect(seen.every((s) => s.extent === 1000)).toBe(true);
    stop();
  });

  it("holds the offset between the pointer and the boundary it grabbed", () => {
    // Grabbing a 10px handle 4px off centre must not jerk the boundary under the
    // cursor on the first move; it must stay 4px away for the whole drag.
    const { container, handle, seen } = scene();
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 604 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    window.dispatchEvent(pointer("pointermove", { clientX: 604 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 704 }));

    // The boundary was at 500 within the container when grabbed, and stays 4px behind.
    expect(seen.map((s) => s.position)).toEqual([500, 600]);
    stop();
  });

  it("a caller that clamps re-attaches to the pointer on the way back", () => {
    // The defect this module was written for, expressed against a caller that refuses
    // to go below 200: the accumulated form kept the travel spent past the stop and
    // finished 300px out. Absolute positions cannot carry that between frames.
    const { container, handle } = scene();
    const applied: number[] = [];
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position) => applied.push(Math.max(position, 200)),
    });

    for (const x of [600, 400, 200, -200, 200, 400, 600]) {
      window.dispatchEvent(pointer("pointermove", { clientX: x }));
    }

    expect(applied).toEqual([500, 300, 200, 200, 200, 300, 500]);
    stop();
  });

  it("keeps tracking when the pointer wanders off the handle", () => {
    // The listeners are on `window` precisely so this holds: a fast drag outruns the
    // handle within a frame, and a divider that stopped there would stick.
    const { container, handle, seen } = scene();
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    document.body.dispatchEvent(pointer("pointermove", { clientX: 900 }));
    expect(seen.map((s) => s.position)).toEqual([800]);
    stop();
  });

  it("measures the other axis when asked to", () => {
    const container = boxed({ left: 0, top: 50, width: 500, height: 400 });
    const handle = boxed({ left: 0, top: 245, width: 500, height: 10 });
    container.appendChild(handle);
    const seen: number[] = [];

    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientY: 250 }),
      handle,
      container,
      axis: "y",
      onMove: (position) => seen.push(position),
    });

    window.dispatchEvent(pointer("pointermove", { clientY: 150 }));
    expect(seen).toEqual([100]);
    expect(document.body.style.cursor).toBe("row-resize");
    stop();
  });

  it("ignores a second pointer while one is dragging", () => {
    // A second finger on a trackpad must not drive a drag the first one owns.
    const { container, handle, seen } = scene();
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }, 1),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    window.dispatchEvent(pointer("pointermove", { clientX: 900 }, 2));
    expect(seen).toEqual([]);
    window.dispatchEvent(pointer("pointermove", { clientX: 900 }, 1));
    expect(seen.map((s) => s.position)).toEqual([800]);
    stop();
  });

  it("takes and releases pointer capture where the browser has it", () => {
    const { container, handle } = scene();
    const captured: number[] = [];
    handle.setPointerCapture = (id: number) => {
      captured.push(id);
    };
    handle.hasPointerCapture = () => true;
    const released = vi.fn();
    handle.releasePointerCapture = released;

    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }, 7),
      handle,
      container,
      axis: "x",
      onMove: () => {},
    });

    expect(captured).toEqual([7]);
    stop();
    expect(released).toHaveBeenCalledWith(7);
  });

  it("drags on when the browser has no pointer capture at all", () => {
    // jsdom is that browser, and so is any pointer id the element never saw — capture
    // is specified to throw for one. Neither may cost the user the gesture.
    const { container, handle, seen } = scene();
    handle.setPointerCapture = () => {
      throw new DOMException("NotFoundError");
    };

    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    window.dispatchEvent(pointer("pointermove", { clientX: 700 }));
    expect(seen.map((s) => s.position)).toEqual([600]);
    stop();
  });

  it("stops on pointerup and leaves no listener behind", () => {
    const { container, handle, seen } = scene();
    const ended = vi.fn();
    beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
      onEnd: ended,
    });

    window.dispatchEvent(pointer("pointerup", { clientX: 700 }));
    window.dispatchEvent(pointer("pointermove", { clientX: 900 }));

    expect(seen).toEqual([]);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("ends when the pointer is cancelled or capture is lost", () => {
    for (const type of ["pointercancel", "lostpointercapture"]) {
      const { container, handle, seen } = scene();
      beginAxisDrag({
        event: pointer("pointerdown", { clientX: 600 }),
        handle,
        container,
        axis: "x",
        onMove: (position, extent) => seen.push({ position, extent }),
      });

      window.dispatchEvent(pointer(type, { clientX: 700 }));
      window.dispatchEvent(pointer("pointermove", { clientX: 900 }));
      expect(seen).toEqual([]);
      document.body.innerHTML = "";
    }
  });

  it("a handle that is unmounted mid-drag stops resizing", () => {
    // Zooming a pane removes every divider in the tab. A drag whose listeners survive
    // that goes on resizing a split nobody is touching.
    const { container, handle, seen } = scene();
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: (position, extent) => seen.push({ position, extent }),
    });

    stop();
    window.dispatchEvent(pointer("pointermove", { clientX: 900 }));
    expect(seen).toEqual([]);
    // Ending twice is what an unmount after a pointerup looks like, and must be quiet.
    expect(() => stop()).not.toThrow();
  });

  it("gives the cursor and the selection back", () => {
    document.body.style.cursor = "wait";
    const { container, handle } = scene();
    const stop = beginAxisDrag({
      event: pointer("pointerdown", { clientX: 600 }),
      handle,
      container,
      axis: "x",
      onMove: () => {},
    });

    // Held for the whole drag, so crossing a pane with its own cursor does not flicker,
    // and text under the drag is not selected as it passes.
    expect(document.body.style.cursor).toBe("col-resize");
    expect(document.body.style.userSelect).toBe("none");

    stop();
    expect(document.body.style.cursor).toBe("wait");
    expect(document.body.style.userSelect).toBe("");
  });
});
