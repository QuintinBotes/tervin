/**
 * @vitest-environment jsdom
 *
 * The column edge follows the pointer, on whichever side the column is.
 *
 * `docs/v1/specs/38-feels-native.md` finding #3 is "file explorer pane cannot resize",
 * and the column has had a draggable edge the whole time. What it did not have was a
 * drag that went anywhere: `ColumnHandle` read the width out of the render that started
 * the gesture and added one frame's movement to it, so every `pointermove` recomputed
 * `widthWhenTheDragStarted + aFewPixels` and the edge twitched around its starting size
 * however far the pointer went. From outside, a column that will not move.
 *
 * The arithmetic of the drag itself belongs to `lib/drag.test.ts`. What is here is the
 * half only this file can say: that the real `ExplorerColumn`, mounted in the real
 * application, turns a pointer position into the width it stores — including the
 * mirrored case, where the explorer sits on the right and a pointer moving right makes
 * the column *narrower*. That inversion has no other test and is a sign error waiting
 * to happen.
 *
 * jsdom lays nothing out, so the row and the handle are given boxes; everything above
 * them is the application's own. Whether the edge tracks a real pointer against real
 * flexbox is `tests/e2e/resize.e2e.ts`, and the spec is explicit that it cannot be
 * claimed here.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

/** The row the explorer and the well share, as a box jsdom will report. */
const ROW = { left: 0, top: 0, width: 1200, height: 800 };

/** Give an element a fixed box, since jsdom measures nothing. */
function box(el: Element, rect: { left: number; top: number; width: number; height: number }) {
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
}

/**
 * The explorer's handle, with its row and itself measured.
 *
 * The handle sits at the column's edge, which is where the application has just drawn
 * it, so its box is derived from the stored width rather than invented — a handle
 * placed anywhere else would make the grab offset a fiction.
 */
function explorerHandle(container: HTMLElement, onLeft: boolean): HTMLElement {
  const column = container.querySelector('[data-testid="explorer-column"]');
  if (!column) throw new Error("the explorer column is not on screen");
  const row = column.parentElement!;
  box(row, ROW);

  const handle = onLeft
    ? (column.nextElementSibling as HTMLElement)
    : (column.previousElementSibling as HTMLElement);
  if (!handle?.classList.contains("handle-col")) {
    throw new Error("the explorer column has no drag handle beside it");
  }

  const width = useWorkspace.getState().listColumnWidth;
  const edge = onLeft ? ROW.left + width : ROW.left + ROW.width - width;
  box(handle, { left: edge - 2.5, top: 0, width: 5, height: ROW.height });
  return handle;
}

/** Press on the handle, move the pointer through each x, and let go. */
function drag(handle: HTMLElement, path: number[]) {
  act(() => {
    fireEvent.pointerDown(handle, { clientX: path[0], clientY: 400, pointerId: 1 });
  });
  for (const clientX of path.slice(1)) {
    act(() => {
      fireEvent.pointerMove(window, { clientX, clientY: 400, pointerId: 1 });
    });
  }
  act(() => {
    fireEvent.pointerUp(window, { clientX: path[path.length - 1], clientY: 400, pointerId: 1 });
  });
}

async function showExplorer(side: "left" | "right") {
  await act(async () => {
    useWorkspace.setState((s) => ({
      appearance: { ...s.appearance, explorerVisible: true, explorerSide: side },
      listColumnWidth: 320,
    }));
  });
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  resetWorkspace();
  setWindowWidth(1200);
});

afterEach(() => {
  cleanup();
});

describe("resizing the file explorer's column", () => {
  it("takes the width from where the pointer is, not from where it started", async () => {
    const { container } = await mountApp();
    await showExplorer("left");

    const handle = explorerHandle(container, true);
    // Grab the edge at 320 and take it out to 500. The old drag would have answered
    // with 320 plus the last hop — a column that refuses to move.
    drag(handle, [320, 380, 440, 500]);

    expect(useWorkspace.getState().listColumnWidth).toBe(500);
  });

  it("comes back to the pointer after being dragged past the stop", async () => {
    // `setListColumnWidth` clamps to 220, and an accumulated drag would keep the travel
    // spent below it: the edge would come back offset by exactly that and stay offset.
    const { container } = await mountApp();
    await showExplorer("left");

    const handle = explorerHandle(container, true);
    drag(handle, [320, 220, 100, -50, 200, 320, 420]);

    expect(useWorkspace.getState().listColumnWidth).toBe(420);
  });

  it("never lets the column be dragged away entirely", async () => {
    const { container } = await mountApp();
    await showExplorer("left");

    const handle = explorerHandle(container, true);
    drag(handle, [320, -900]);

    // 220 is the floor in `setListColumnWidth`, and it exists because a list too narrow
    // to read is a layout the user cannot get back out of by dragging.
    expect(useWorkspace.getState().listColumnWidth).toBe(220);
  });

  it("widens to the left when the explorer is on the right", async () => {
    // The mirrored case. The column runs from the handle to the row's trailing edge, so
    // a pointer moving *right* takes width away — the one place a sign error hides.
    const { container } = await mountApp();
    await showExplorer("right");

    const handle = explorerHandle(container, false);
    // The edge starts at 1200 - 320 = 880. Push it left to 700: a 500-wide column.
    drag(handle, [880, 800, 700]);

    expect(useWorkspace.getState().listColumnWidth).toBe(500);

    drag(explorerHandle(container, false), [700, 900]);
    expect(useWorkspace.getState().listColumnWidth).toBe(300);
  });

  it("stops moving once the pointer is released", async () => {
    const { container } = await mountApp();
    await showExplorer("left");

    const handle = explorerHandle(container, true);
    drag(handle, [320, 460]);
    expect(useWorkspace.getState().listColumnWidth).toBe(460);

    // A drag that outlives its release follows the cursor for the rest of the session.
    act(() => {
      fireEvent.pointerMove(window, { clientX: 900, clientY: 400, pointerId: 1 });
    });
    expect(useWorkspace.getState().listColumnWidth).toBe(460);
  });

  it("keeps the arrow keys, which know a direction and not a position", async () => {
    const { container } = await mountApp();
    await showExplorer("left");

    const handle = explorerHandle(container, true);
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(useWorkspace.getState().listColumnWidth).toBe(336);

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(useWorkspace.getState().listColumnWidth).toBe(320);
  });
});
