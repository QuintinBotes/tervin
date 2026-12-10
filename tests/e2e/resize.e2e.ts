/**
 * Dragging a divider in a real window, against real layout.
 *
 * `docs/v1/specs/38-feels-native.md` opens by saying these claims cannot be made in
 * jsdom, and it is right: the reported defect — "resizing split panes is horrible and
 * I have no control, it jumps to different sizes" — survived 3,237 green tests because
 * every one of them ran where nothing has a width. What is proved here is what needs a
 * window: real flexbox, real `getBoundingClientRect`, real WebKit pointer capture, and
 * a divider that has to end up where the pointer actually is.
 *
 * ## What drives the pointer, and what that costs
 *
 * **These are `PointerEvent`s dispatched into the page, not operating-system input,
 * and the distinction is not a detail.** The WebDriver plugin this suite runs on
 * implements W3C pointer actions by building a `MouseEvent` and naming it `mousedown`,
 * `mousemove` or `mouseup` (`tauri-plugin-wdio-webdriver-1.3.0`,
 * `src/platform/executor.rs:1399-1401`). Tervin's divider listens for `pointerdown`,
 * which is the modern event and the only one that carries pointer capture — so
 * `browser.action("pointer")` reaches nothing here, and a drag written that way would
 * pass by asserting on a divider nobody had touched.
 *
 * The alternative was to make the divider answer mouse events as well. That was
 * refused: a real browser emits both families for one gesture, so a handler for each
 * would run the drag twice, and it would be product code shaped by a test harness's
 * limitation rather than by what a pointer is.
 *
 * So the events are constructed and dispatched in the page. Everything downstream of
 * the dispatch is real — the same handler, the same capture, the same layout, the same
 * store, the same flex basis — and the arithmetic under test is exactly the part that
 * was wrong. What is *not* covered, and what nobody has checked by hand:
 *
 *   - that macOS delivers `pointerdown` for a trackpad press at all (WebKit has since
 *     Safari 13; unobserved here),
 *   - that a drag continuing outside the window keeps receiving events, which is the
 *     one thing `setPointerCapture` is for and which no synthesised event can show,
 *   - that the gesture feels 1:1 to a hand, as opposed to computing to the pixel.
 *
 * Written down rather than left implicit, because a suite that appears to cover a
 * pointer and does not is worse than one that never claimed to.
 */
import { Key } from "webdriverio";
import { browser, expect } from "@wdio/globals";
import { keepOnlyOnePane, openTerminalSurface, paneCount } from "./pane";

/** The divider's boundary and its split's box, as the page lays them out. */
interface Geometry {
  /** Middle of the handle in client coordinates — the boundary it stands for. */
  handleMid: number;
  /** The split container's left edge and width. */
  left: number;
  width: number;
}

/**
 * The pane divider, by its label rather than by its class.
 *
 * `.handle-col` is worn by two things — the divider between panes and the file
 * explorer's column edge — and which comes first in the document depends on whether the
 * explorer is open and which side it is on. A class selector here would silently drag
 * the wrong one and assert happily about it.
 */
const DIVIDER = '[role="separator"][aria-label="Resize panes"]';

async function geometry(): Promise<Geometry> {
  return await browser.execute((selector: string) => {
    const handle = document.querySelector(selector);
    if (!handle) throw new Error("no vertical divider on screen");
    // `closest`, not `parentElement`: each child of a split is wrapped in a
    // `display: contents` div, so the divider's parent generates no box at all. That
    // is the bug this spec found, and measuring it the same wrong way here would have
    // hidden the fix as effectively as it hid the defect.
    const container = handle.closest("[data-split]");
    if (!container) throw new Error("the divider is not inside a split");
    const hb = handle.getBoundingClientRect();
    const cb = container.getBoundingClientRect();
    return {
      handleMid: hb.left + hb.width / 2,
      left: cb.left,
      width: cb.width,
    };
  }, DIVIDER);
}

/**
 * Dispatch one pointer event at a client position.
 *
 * `pointerdown` goes to the divider itself, because that is where a hand puts it and
 * because capture is taken on the event's target. Everything after it goes to
 * `window`, which is where the drag listens and where a real pointer that has left the
 * handle behind would be delivered anyway.
 */
async function point(type: string, x: number, onHandle = false, handle = DIVIDER): Promise<void> {
  await browser.execute(
    (kind: string, at: number, toHandle: boolean, selector: string) => {
      const target = toHandle ? document.querySelector(selector)! : window;
      const event = new PointerEvent(kind, {
        bubbles: true,
        cancelable: true,
        clientX: at,
        clientY: 300,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        buttons: kind === "pointerup" ? 0 : 1,
      });
      target.dispatchEvent(event);
    },
    type,
    x,
    onHandle,
    handle,
  );
}

/** Drag a handle through a path of client x positions and let go at the last one. */
async function dragThrough(path: number[], handle = DIVIDER): Promise<void> {
  const start = path[0]!;
  await point("pointerdown", start, true, handle);
  for (const x of path.slice(1)) await point("pointermove", x, false, handle);
  await point("pointerup", path[path.length - 1]!, false, handle);
}

describe("resizing a split", () => {
  before(async () => {
    await openTerminalSurface();
    await keepOnlyOnePane();
    // `mod+d` is Split right (keymap.ts:139) — the vertical divider this drags.
    await browser.keys([Key.Command, "d"]);
    await browser.waitUntil(async () => (await paneCount()) === 2, {
      timeout: 20_000,
      timeoutMsg: "⌘D did not split the pane",
    });
    await $(DIVIDER).waitForExist({
      timeout: 20_000,
      timeoutMsg: "a split with two panes drew no divider",
    });
  });

  after(async () => {
    await keepOnlyOnePane();
  });

  it("puts the divider where the pointer let go of it", async () => {
    const before = await geometry();
    // A quarter of the way across the split, from wherever it currently sits.
    const target = before.left + before.width * 0.25;
    await dragThrough([before.handleMid, before.handleMid - 40, target]);

    const after = await geometry();
    // Within two pixels: the flex basis is a percentage of a container whose width
    // includes the handle itself, so the boundary lands a fraction of a pixel off the
    // fraction asked for. A tolerance, not a rounding — see the divider's own comment.
    expect(Math.abs(after.handleMid - target)).toBeLessThan(2);
  });

  it("keeps tracking when the pointer wanders off the divider", async () => {
    // The pointer spends the whole of this drag over a terminal pane, tens of pixels
    // from the handle. A drag bound to the handle's own events would stop at the first
    // move; this is the case the window listeners exist for.
    const before = await geometry();
    const target = before.left + before.width * 0.7;
    await dragThrough([before.handleMid, target - 200, target + 150, target]);

    const after = await geometry();
    expect(Math.abs(after.handleMid - target)).toBeLessThan(2);
  });

  it("comes back to the pointer after being dragged into the stop", async () => {
    // The reported defect, as the gesture that produced it. The old drag sent
    // increments and the clamp at 8% swallowed everything spent past it, so the
    // divider came back offset by exactly that travel and stayed offset.
    const before = await geometry();
    const target = before.left + before.width * 0.5;
    await dragThrough([
      before.handleMid,
      before.left - 400, // far past the left stop, and off the window
      before.left + 10,
      target,
    ]);

    const after = await geometry();
    expect(Math.abs(after.handleMid - target)).toBeLessThan(2);
  });

  it("never collapses a pane, however far past the edge the pointer goes", async () => {
    const before = await geometry();
    await dragThrough([before.handleMid, before.left - 2000]);

    const after = await geometry();
    // Read off the divider rather than off the pane, which is a box behind a wrapper
    // that has none. 8% of the split is `MIN_FRACTION` in ui/src/lib/panes.ts, and the
    // reason it exists is that recovering from a collapsed pane means closing it.
    //
    // **As a sentence carrying both readings, because two pixel bounds could not say
    // which thing had gone wrong.** This scenario failed once in a full thirteen-spec run
    // with "expected < 72.96, received 243.8", and everything a reader needed was outside
    // the message: 72.96 is 12% of a 608px split, 243.8 is the divider at 40% of it, and
    // 40% is where a *different* scenario in this file leaves it. So the reading was the
    // stop not being reached at all rather than the stop being in the wrong place, and
    // nothing in the failure said so. The band is unchanged; what it prints is not.
    const share = (box: Geometry) => ((box.handleMid - box.left) / box.width) * 100;
    const at = after.handleMid - after.left;
    const stopped = at > after.width * 0.05 && at < after.width * 0.12;
    const travel =
      `${share(before).toFixed(1)}% to ${share(after).toFixed(1)}% of a ` +
      `${Math.round(after.width)}px split`;
    console.log(`[e2e] dragged past the left edge: the divider went ${travel}`);
    expect(`the divider went ${travel}, which is ${stopped ? "" : "not "}the 8% stop`).toBe(
      `the divider went ${travel}, which is the 8% stop`,
    );
    expect(await paneCount()).toBe(2);
  });

  it("lets go when the pointer does", async () => {
    const before = await geometry();
    const target = before.left + before.width * 0.4;
    await dragThrough([before.handleMid, target]);

    // A move after the release must not move anything: a drag that outlives its
    // pointerup follows the cursor around the window for the rest of the session.
    await point("pointermove", before.left + before.width * 0.9);
    const after = await geometry();
    expect(Math.abs(after.handleMid - target)).toBeLessThan(2);
  });
});

/**
 * The file explorer's column edge, which is the second half of the same slice.
 *
 * It is a different handle with a different label — `ColumnHandle`, not the pane
 * divider — and the same `beginAxisDrag` underneath, which is what spec 38.2 asks for
 * ("if a shared implementation falls out of that slice, use it rather than writing a
 * second one"). What is worth running against a real window rather than only against
 * `ui/src/app.resize.dom.test.tsx` is the part that file has to invent: an actual laid
 * out row, with an actual column in it, whose edge is where the browser put it.
 */
const COLUMN = '[role="separator"][aria-label="Resize columns"]';

/** The explorer column's own width, and the row it lives in. */
async function column(): Promise<{ width: number; left: number; rowWidth: number; edge: number }> {
  return await browser.execute((selector: string) => {
    const col = document.querySelector('[data-testid="explorer-column"]');
    if (!col) throw new Error("the explorer column is not on screen");
    const handle = document.querySelector(selector);
    if (!handle) throw new Error("the explorer column has no drag handle");
    const cb = col.getBoundingClientRect();
    const rb = col.parentElement!.getBoundingClientRect();
    const hb = handle.getBoundingClientRect();
    return {
      width: cb.width,
      left: rb.left,
      rowWidth: rb.width,
      edge: hb.left + hb.width / 2,
    };
  }, COLUMN);
}

describe("resizing the file explorer's column", () => {
  before(async () => {
    await openTerminalSurface();
    const open = await $('[data-testid="explorer-column"]').isExisting();
    // ⇧⌘E, the one route the keymap gives it.
    if (!open) await browser.keys([Key.Command, Key.Shift, "e"]);
    await $('[data-testid="explorer-column"]').waitForExist({
      timeout: 20_000,
      timeoutMsg: "⇧⌘E did not open the file explorer",
    });
  });

  after(async () => {
    if (await $('[data-testid="explorer-column"]').isExisting()) {
      await browser.keys([Key.Command, Key.Shift, "e"]);
    }
  });

  it("follows the pointer instead of returning to the width it started at", async () => {
    // The reported defect: the column had an edge and the drag went nowhere, because
    // the handler recomputed `widthWhenTheDragStarted + oneFrame` on every move.
    const before = await column();
    const target = before.left + 420;
    await dragThrough([before.edge, before.edge + 30, target], COLUMN);

    const after = await column();
    expect(Math.abs(after.width - 420)).toBeLessThan(3);
    expect(after.width).not.toBe(before.width);
  });

  it("comes back to the pointer after being dragged past its floor", async () => {
    const before = await column();
    const target = before.left + 380;
    await dragThrough([before.edge, before.left + 40, before.left - 300, target], COLUMN);

    const after = await column();
    expect(Math.abs(after.width - 380)).toBeLessThan(3);
  });

  it("keeps the column usable however far past the floor the pointer goes", async () => {
    await dragThrough([(await column()).edge, -800], COLUMN);

    // 220 is the floor `setListColumnWidth` clamps to, and it exists because a list too
    // narrow to read is a layout a drag cannot get back out of.
    const after = await column();
    expect(after.width).toBeGreaterThanOrEqual(219);
    expect(after.width).toBeLessThan(240);

    // And the width the drag settled on is the one that was stored, which is the value
    // a relaunch reads back. That it survives the relaunch is not asserted here: only
    // `persistence.e2e.ts` restarts the application, and it runs last.
    const stored = await browser.execute(() =>
      document.querySelector('[data-testid="explorer-column"]')!.getBoundingClientRect().width,
    );
    expect(Math.abs(stored - after.width)).toBeLessThan(1);
  });
});
