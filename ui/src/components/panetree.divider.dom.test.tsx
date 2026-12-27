/**
 * @vitest-environment jsdom
 *
 * Which box a divider is a fraction of.
 *
 * This file exists because the e2e lane caught something no jsdom test could have, and
 * the fix is only safe if a jsdom test can catch it *next* time.
 *
 * A divider's position is a fraction of its split's own extent, so the drag has to find
 * the split's flex box. The obvious way to reach it is `parentElement`, and it is wrong
 * here: `PaneTree` wraps each child of a split in a `display: contents` div so a divider
 * and the pane after it share one `key`. Such an element generates no box at all, and
 * `getBoundingClientRect` on it answers with an empty rect or with the union of whatever
 * it happens to hold — neither of which is the split. In a real window that put the
 * divider up to 129px from the pointer.
 *
 * Every jsdom test written before it passed, and the reason is worth stating plainly: a
 * test that stubs `handle.parentElement` stubs *the wrapper*, so it agrees with the bug.
 * These stub the element carrying `data-split` and assert the drag measured against that
 * one — which is a claim about the DOM the component builds rather than about a box the
 * test invented.
 *
 * The gesture itself, against real layout, stays in `tests/e2e/resize.e2e.ts`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { leaf, splitPane, type PaneNode } from "../lib/panes";
import { PaneTree } from "./PaneTree";

vi.mock("./TerminalPane", () => ({
  // The panes are irrelevant here and expensive to mount: what is under test is the
  // box the divider between them measures against.
  TerminalPane: ({ paneId }: { paneId: string }) => <div data-pane={paneId} />,
  writeToPane: vi.fn(),
  paneObservability: () => ({ kind: "observed" }),
}));

const TAB = "tab_divider";
const LEFT = "pane_left";
const RIGHT = "pane_right";

/** A container 1000px wide starting at 100. */
const SPLIT = { left: 100, top: 0, width: 1000, height: 600 };

function boxed(el: Element, rect: { left: number; top: number; width: number; height: number }) {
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

function pane(id: string): Pane {
  return {
    id,
    title: "Shell",
    cwd: `/fixture/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** A row split in two, with the store holding both panes. */
function twoPanes(): PaneNode {
  const root = splitPane(leaf(LEFT), LEFT, "row", RIGHT);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    panes: { [LEFT]: pane(LEFT), [RIGHT]: pane(RIGHT) },
    tabs: [
      {
        id: TAB,
        title: "Shell",
        titlePinned: false,
        root,
        activePaneId: LEFT,
        zoomedPaneId: null,
      },
    ],
    activeTabId: TAB,
  });
  return root;
}

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  cleanup();
});

afterEach(() => {
  cleanup();
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
});

describe("the divider between two panes", () => {
  it("is separated from its split by an element with no box of its own", async () => {
    // Not a claim about the drag — a claim about the tree the component builds, which is
    // what makes `parentElement` the wrong answer. If this ever stops being true the
    // `closest` below is merely redundant rather than wrong, and this test says which.
    const root = twoPanes();
    const view = render(
      <PaneTree
        node={root}
        activePaneId={LEFT}
        zoomedPaneId={null}
        onFocus={() => {}}
        onResize={() => {}}
        onMoveDivider={() => {}}
      />,
    );

    const handle = view.container.querySelector<HTMLElement>('[aria-label="Resize panes"]')!;
    expect(handle).not.toBeNull();
    expect(handle.parentElement!.style.display).toBe("contents");
    expect(handle.closest("[data-split]")).not.toBe(handle.parentElement);
    expect(handle.closest("[data-split]")!.getAttribute("data-split")).toBe(
      (root as { id: string }).id,
    );
  });

  it("reports a fraction of the split, not of the box it happens to sit in", async () => {
    const root = twoPanes();
    const moves: Array<{ splitId: string; index: number; position: number }> = [];
    const view = render(
      <PaneTree
        node={root}
        activePaneId={LEFT}
        zoomedPaneId={null}
        onFocus={() => {}}
        onResize={() => {}}
        onMoveDivider={(splitId, index, position) => moves.push({ splitId, index, position })}
      />,
    );

    const handle = view.container.querySelector<HTMLElement>('[aria-label="Resize panes"]')!;
    const split = handle.closest("[data-split]")!;
    // The split gets the box; the wrapper between them is deliberately left with jsdom's
    // own zeroes, which is what the bug measured against.
    boxed(split, SPLIT);
    boxed(handle, { left: 597.5, top: 0, width: 5, height: SPLIT.height });

    act(() => {
      fireEvent.pointerDown(handle, { clientX: 600, clientY: 300, pointerId: 1 });
    });
    for (const clientX of [700, 350, 1100]) {
      act(() => {
        fireEvent.pointerMove(window, { clientX, clientY: 300, pointerId: 1 });
      });
    }
    act(() => {
      fireEvent.pointerUp(window, { clientX: 1100, clientY: 300, pointerId: 1 });
    });

    // 700 is 600px into a 1000px split that starts at 100; 350 is 250; 1100 is 1000.
    expect(moves.map((m) => m.position)).toEqual([0.6, 0.25, 1]);
    expect(moves.every((m) => m.splitId === (root as { id: string }).id)).toBe(true);
    expect(moves.every((m) => m.index === 0)).toBe(true);
  });

  it("keeps the arrow keys on the relative action, which knows no position", async () => {
    const root = twoPanes();
    const nudges: number[] = [];
    const moves: number[] = [];
    const view = render(
      <PaneTree
        node={root}
        activePaneId={LEFT}
        zoomedPaneId={null}
        onFocus={() => {}}
        onResize={(_split, _index, delta) => nudges.push(delta)}
        onMoveDivider={(_split, _index, position) => moves.push(position)}
      />,
    );

    const handle = view.container.querySelector<HTMLElement>('[aria-label="Resize panes"]')!;
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });

    expect(nudges).toEqual([0.02, -0.02]);
    expect(moves, "a key press must not be routed through the pointer's absolute path").toEqual(
      [],
    );
  });

  it("stops dragging when the divider is unmounted mid-gesture", async () => {
    // Zooming a pane removes every divider in the tab. A drag whose listeners survive
    // that goes on resizing a split nobody is touching.
    const root = twoPanes();
    const moves: number[] = [];
    const props = {
      node: root,
      activePaneId: LEFT,
      onFocus: () => {},
      onResize: () => {},
      onMoveDivider: (_s: string, _i: number, position: number) => moves.push(position),
    };
    const view = render(<PaneTree {...props} zoomedPaneId={null} />);

    const handle = view.container.querySelector<HTMLElement>('[aria-label="Resize panes"]')!;
    boxed(handle.closest("[data-split]")!, SPLIT);
    boxed(handle, { left: 597.5, top: 0, width: 5, height: SPLIT.height });
    act(() => {
      fireEvent.pointerDown(handle, { clientX: 600, clientY: 300, pointerId: 1 });
    });
    act(() => {
      fireEvent.pointerMove(window, { clientX: 700, clientY: 300, pointerId: 1 });
    });
    expect(moves).toEqual([0.6]);

    // Zoom one pane: the divider goes, and so must the drag.
    act(() => {
      view.rerender(<PaneTree {...props} zoomedPaneId={LEFT} />);
    });
    expect(view.container.querySelector('[aria-label="Resize panes"]')).toBeNull();

    act(() => {
      fireEvent.pointerMove(window, { clientX: 900, clientY: 300, pointerId: 1 });
    });
    expect(moves).toEqual([0.6]);
    // And the cursor it borrowed for the drag is back.
    expect(document.body.style.cursor).toBe("");
  });

  it("evens_the_panes_on_a_double_click", () => {
    twoPanes();
    useWorkspace.getState().moveFocusedDivider(useWorkspace.getState().tabs[0]!.root!.id, 0, 0.8);
    const root = () => useWorkspace.getState().tabs[0]!.root! as Extract<PaneNode, { type: "split" }>;
    expect(root().sizes).not.toEqual([0.5, 0.5]);
    const view = render(
      <PaneTree
        node={root()}
        activePaneId={LEFT}
        zoomedPaneId={null}
        onFocus={() => {}}
        onResize={() => {}}
        onMoveDivider={() => {}}
      />,
    );
    fireEvent.doubleClick(view.getByRole("separator"));
    expect(root().sizes).toEqual([0.5, 0.5]);
  });
});
