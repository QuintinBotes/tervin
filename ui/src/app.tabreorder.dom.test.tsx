/**
 * @vitest-environment jsdom
 *
 * Putting the tabs in the order you want them, and keeping it.
 *
 * Two routes, one store action. `moveTab` splices the `tabs` array, and that array is the
 * only copy of the order there is: the strip maps over it, and `buildSnapshot` walks the
 * same array with the active tab recorded as an index into it. So "the order survives a
 * restart" is not a second feature — it is a claim about there being no second ordering,
 * and the last test here is what holds it to that.
 *
 * The drag is the part that can be wrong in a way nobody notices. The strip renders on
 * all four sides, so the axis the drop-side test reads has to follow `tabBarPosition`:
 * a left strip stacks its tabs top to bottom, and comparing `clientX` against a
 * horizontal midpoint there is not a smaller mistake than comparing nothing at all — it
 * is a strip where every drop lands on the same side. Both arrangements are driven here,
 * and the coordinates are chosen so that reading the wrong axis produces a *different*
 * order rather than an untidy one.
 *
 * jsdom performs no layout: every element measures zero and every midpoint sits at the
 * origin, which would make either axis pass. So the boxes are supplied — see `layOut`
 * below — for the same reason `installBrowserGaps` supplies a `ResizeObserver`. What is
 * under test is which coordinate the code compares, not whether jsdom can lay out a row.
 *
 * Nothing here crosses IPC except the session file, which is spied on directly at the two
 * calls the store makes; the rest of the backend is absent rather than mocked, as
 * `app.harness.tsx` explains.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";
import type { SavedPane } from "./lib/session";

/** A tab's length along the strip, in pixels. Any number does; this one divides evenly. */
const TAB_SIZE = 100;
/** The width of a vertical strip, so an x coordinate inside one is a realistic one. */
const STRIP_WIDTH = 160;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the next
// test's keys as well as its own.
afterEach(cleanup);

/** Every tab element in the strip, in the order the strip draws them. */
function tabs(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-testid="pane-tab-strip"] [role="tab"]')];
}

/** The names on the tabs, read off the strip rather than out of the store. */
function shownOrder(container: HTMLElement): string[] {
  return tabs(container).map((tab) => tab.querySelector(".truncate")?.textContent ?? "");
}

/** The order the store holds, which is the order a snapshot is built from. */
function storedOrder(): string[] {
  return useWorkspace.getState().tabs.map((t) => t.title);
}

/** The name on the tab that is selected. */
function activeTitle(): string | undefined {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)?.title;
}

/**
 * A workspace of three named tabs, each holding one pane.
 *
 * Panes rather than bare tabs because a tab with no pane tree is left out of a session
 * snapshot entirely, and the last test would then be asserting the order of nothing.
 * The names are pinned through `renameTab`, which is how a tab gets a name a person
 * chose — and the same field the snapshot carries.
 */
async function threeTabs(): Promise<void> {
  const store = useWorkspace.getState();
  const first = store.tabs[0];
  if (!first) throw new Error("the app mounted with no tab, so there is nothing to reorder");

  await act(async () => {
    useWorkspace.getState().renameTab(first.id, "A");
    for (const name of ["B", "C"]) {
      const s = useWorkspace.getState();
      const tabId = s.addTab();
      s.addPane(pane(`pane-${name}`, `/${name}`), tabId);
      s.renameTab(tabId, name);
    }
    useWorkspace.getState().setActiveTab(first.id);
  });
}

function pane(id: string, cwd: string): Pane {
  return { id, title: "Shell", cwd, threadId: null, exited: false, exitCode: null, bell: false };
}

/**
 * Give the strip a geometry, laid out the way it lays itself out.
 *
 * Only the tabs are measured, because only the tabs are drop targets. A vertical strip
 * stacks them down one column; a horizontal one runs them along a row.
 */
function layOut(container: HTMLElement, vertical: boolean): void {
  tabs(container).forEach((tab, i) => {
    const left = vertical ? 0 : i * TAB_SIZE;
    const top = vertical ? i * TAB_SIZE : 0;
    const width = vertical ? STRIP_WIDTH : TAB_SIZE;
    const height = vertical ? TAB_SIZE : 26;
    tab.getBoundingClientRect = () =>
      ({
        x: left,
        y: top,
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        toJSON: () => ({}),
      }) as DOMRect;
  });
}

/**
 * Where a press starts, so that the move away from it clears the gesture's threshold.
 *
 * The first tab's own middle in the cross axis, and a point inside the tab being picked
 * up. `beginReorderDrag` ignores travel below `REORDER_THRESHOLD_PX`, so a test that
 * pressed and released at the same coordinates would be testing a click.
 */
function pressPoint(from: HTMLElement): { clientX: number; clientY: number } {
  const box = from.getBoundingClientRect();
  return { clientX: box.left + 1, clientY: box.top + 1 };
}

/**
 * Pick a tab up and hold it over a point, without letting go.
 *
 * Pointer events rather than the HTML5 drag model, and not by preference:
 * `dragDropEnabled` is true so that a file dragged from Finder arrives with a real path,
 * and with it on wry's drag destination takes every drag before the page — `dragstart`
 * fires, `dragover` never does. `ui/src/lib/reorder.ts` carries that argument in full.
 *
 * `onto` is no longer the element the events are aimed at: the move and the release go to
 * `window`, which is where the gesture listens, and which tab they are over is decided
 * from the coordinates against the boxes `layOut` gave the tabs.
 */
async function dragOver(
  from: HTMLElement,
  _onto: HTMLElement,
  x: number,
  y: number,
): Promise<void> {
  await act(async () => {
    from.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        ...pressPoint(from),
      }),
    );
    window.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: x, clientY: y }),
    );
  });
}

/** Let go at the point named, ending whatever `dragOver` started. */
async function dropOn(_onto: HTMLElement, x: number, y: number): Promise<void> {
  await act(async () => {
    window.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: x, clientY: y }),
    );
  });
}

/** Move tab earlier and later: ⌃⇧⌘ and an arrow since spec 051 gave ⌥⌘ to focus. */
const MOVE = { meta: true, ctrl: true, shift: true };

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

describe("moving the focused tab with the keyboard", () => {
  it("moves_it_one_place_and_leaves_it_focused", async () => {
    // The tab moves and the selection goes with it. If the chord acted on whatever tab
    // ended up at the new index instead, a second press would move a different tab and
    // the strip would shuffle rather than the tab travelling through it.
    const { container } = await mountApp();
    await threeTabs();
    expect(shownOrder(container)).toEqual(["A", "B", "C"]);

    const { reachedTarget } = pressKey(paneInput(container), "ArrowRight", MOVE);

    expect(storedOrder()).toEqual(["B", "A", "C"]);
    expect(shownOrder(container)).toEqual(["B", "A", "C"]);
    expect(activeTitle()).toBe("A");
    // Consumed rather than handed on: ⌃⇧→ can mean something to a program in the pane,
    // and a tab that moved *and* moved the cursor would be two things on one keystroke.
    expect(reachedTarget).toBe(false);
  });

  it("stops_at_the_end_of_the_strip_rather_than_wrapping", async () => {
    // Wrapping is the tempting implementation and the wrong one: a tab that jumps from
    // the end of the strip to the start has travelled the whole strip on the keystroke
    // that was meant to move it one place, and the way back is not the same key.
    const { container } = await mountApp();
    await threeTabs();

    for (let i = 0; i < 3; i++) {
      pressKey(paneInput(container), "ArrowRight", MOVE);
    }

    expect(storedOrder()).toEqual(["B", "C", "A"]);
    expect(activeTitle()).toBe("A");
  });

  it("moves_it_the_other_way_and_stops_at_the_first_place", async () => {
    const { container } = await mountApp();
    await threeTabs();
    await act(async () => {
      const s = useWorkspace.getState();
      s.setActiveTab(s.tabs[2]!.id);
    });

    pressKey(paneInput(container), "ArrowLeft", MOVE);
    expect(storedOrder()).toEqual(["A", "C", "B"]);

    pressKey(paneInput(container), "ArrowLeft", MOVE);
    pressKey(paneInput(container), "ArrowLeft", MOVE);

    expect(storedOrder()).toEqual(["C", "A", "B"]);
    expect(activeTitle()).toBe("C");
  });
});

describe("dragging a tab in a top strip", () => {
  it("lands_past_the_tab_it_was_released_over", async () => {
    const { container } = await mountApp();
    await threeTabs();
    layOut(container, false);
    const [a, b] = tabs(container);

    // x=160 is past B's horizontal midpoint at 150, so the drop is on its trailing side.
    await dragOver(a!, b!, 160, 10);
    await dropOn(b!, 160, 10);

    expect(shownOrder(container)).toEqual(["B", "A", "C"]);
    expect(activeTitle()).toBe("A");
  });

  it("draws_the_insertion_line_on_the_edge_the_drop_will_use", async () => {
    // A drag with no insertion point drawn is a guess about where the tab will land, and
    // the guess is wrong exactly at the midpoint, which is where the pointer spends its
    // time. Held rather than dropped, because the line is what is under test.
    const { container } = await mountApp();
    await threeTabs();
    layOut(container, false);
    const [a, b] = tabs(container);

    await dragOver(a!, b!, 160, 10);
    // The trailing edge, which in a row is the right-hand one. Inset, so the box the tab
    // is laid out in does not change and the strip does not shift while the pointer moves.
    expect(b!.style.boxShadow).toBe("inset -2px 0 0 0 var(--primary)");

    // Back across the midpoint, and the line moves with it.
    await dragOver(a!, b!, 120, 10);
    expect(b!.style.boxShadow).toBe("inset 2px 0 0 0 var(--primary)");
    expect(a!.style.boxShadow).toBe("");
  });

  it("leaves_the_strip_alone_when_the_tab_is_dropped_back_where_it_started", async () => {
    const { container } = await mountApp();
    await threeTabs();
    layOut(container, false);
    const [a] = tabs(container);

    await dragOver(a!, a!, 40, 10);
    await dropOn(a!, 40, 10);

    expect(shownOrder(container)).toEqual(["A", "B", "C"]);
    // And the line is gone: a marker left drawn after the drag ends reads as a tab that
    // is still being moved.
    expect(a!.style.boxShadow).toBe("");
  });
});

describe("dragging a tab in a left strip", () => {
  it("decides_the_side_from_the_vertical_midpoint_rather_than_the_horizontal_one", async () => {
    // The coordinates are the assertion. In a left strip B occupies y 100–200 and the
    // full width 0–160, so releasing at (10, 160) is past its vertical midpoint of 150
    // and well short of its horizontal one of 80. An implementation that read `clientX`
    // here would call this the leading side, insert A before B, and leave the order
    // exactly as it was — which is why this asserts a changed order rather than a
    // rendered edge.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.getState().setAppearance({ tabBarPosition: "left" });
    });
    await threeTabs();
    layOut(container, true);
    const [a, b] = tabs(container);

    await dragOver(a!, b!, 10, 160);
    expect(b!.style.boxShadow).toBe("inset 0 -2px 0 0 var(--primary)");

    await dropOn(b!, 10, 160);

    expect(shownOrder(container)).toEqual(["B", "A", "C"]);
    expect(activeTitle()).toBe("A");
  });

  it("moves_a_tab_backwards_when_it_is_released_above_a_midpoint", async () => {
    // The other direction, because the index a drop lands on is computed differently
    // depending on which way the tab is travelling — the gap is named against the strip
    // as it stands, and a tab moving forwards has to account for its own removal.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.getState().setAppearance({ tabBarPosition: "left" });
    });
    await threeTabs();
    layOut(container, true);
    const [a, , c] = tabs(container);

    // y=10 is above A's midpoint of 50: the leading side of the first tab. x=120 is past
    // its horizontal midpoint of 80, so the two axes disagree here as well and the wrong
    // one would put C between A and B.
    await dragOver(c!, a!, 120, 10);
    expect(a!.style.boxShadow).toBe("inset 0 2px 0 0 var(--primary)");
    await dropOn(a!, 120, 10);

    expect(shownOrder(container)).toEqual(["C", "A", "B"]);
  });
});

describe("the order after a restart", () => {
  it("reopens_the_tabs_in_the_order_the_strip_was_left_in_with_the_same_tab_active", async () => {
    // The whole chain, and the reason `moveTab` needs nothing else: drag, store, snapshot,
    // JSON, and back through the parse and the restore plan. The saved active tab is an
    // *index* into the same array, so a reorder that failed to move it would restore the
    // right strip with the wrong tab in front.
    let onDisk: string | null = null;
    vi.spyOn(api, "workspaceSave").mockImplementation(async (_id, _name, json) => {
      onDisk = json;
    });
    vi.spyOn(api, "workspaceLoad").mockImplementation(async () => onDisk);

    const { container } = await mountApp();
    await threeTabs();
    layOut(container, false);
    const [a, , c] = tabs(container);

    // C to the front, by hand, leaving C A B.
    await dragOver(c!, a!, 10, 10);
    await dropOn(a!, 10, 10);
    await act(async () => {
      const s = useWorkspace.getState();
      s.setActiveTab(s.tabs[1]!.id);
    });
    expect(storedOrder()).toEqual(["C", "A", "B"]);
    expect(activeTitle()).toBe("A");

    // Quitting: the debounced save is flushed on `pagehide`, and this is that call.
    await act(async () => {
      await useWorkspace.getState().saveSession(() => null);
    });
    expect(onDisk).toBeTruthy();

    // A fresh launch. Nothing is left in memory, so the file is the only thing carrying
    // the order — which is the point of restoring from it rather than asserting the store
    // still holds what it held a line ago.
    await act(async () => {
      resetWorkspace();
    });
    let restored = false;
    await act(async () => {
      restored = await useWorkspace
        .getState()
        .restoreSession((saved: SavedPane) => pane(`restored-${saved.id}`, saved.cwd));
    });

    expect(restored).toBe(true);
    expect(storedOrder()).toEqual(["C", "A", "B"]);
    expect(activeTitle()).toBe("A");
    expect(shownOrder(container)).toEqual(["C", "A", "B"]);
  });
});
