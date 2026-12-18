/**
 * @vitest-environment jsdom
 *
 * Moving a pane with the pointer (spec 051, US6).
 *
 * A press on an empty part of a pane's header, held past the strip's own threshold, picks
 * the pane up. Over another pane one of five zones is drawn, a quarter-deep band on each
 * edge or the centre; over a tab in the strip, that tab. Letting go applies it, and
 * Escape or a release over nothing puts it down where it was.
 *
 * Pointer events rather than the HTML5 drag model, for the reason `lib/reorder.ts` gives:
 * with `dragDropEnabled` on, nothing in this window receives a `dragover`. The move and the
 * release go to `window`, which is where the gesture listens.
 *
 * jsdom performs no layout, so the boxes are supplied, as `app.tabreorder.dom.test.tsx`
 * supplies the tabs'. Each pane's box is its rectangle from `paneRects` scaled to a well of
 * `WELL_W` by `WELL_H`, so the geometry follows the tree after every drop rather than a
 * picture drawn for one shape. What is under test is which zone a coordinate falls in and
 * what a drop does to the tree and the shells, not whether jsdom can lay out a split.
 *
 * The whole application is mounted with a real xterm per pane and only the PTY boundary is
 * stubbed, as `app.arrange.dom.test.tsx` stubs it: bytes arrive through the `onOutput`
 * callback `ptySpawn` is handed. The claims about a shell are the ones that file makes: no
 * `pty_close`, no `pty_spawn`, the same terminal element, the same backend pane id behind the
 * pane's input, and its history byte for byte.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { listPanes, paneRects, type DropEdge, type PaneNode } from "./lib/panes";
import { useWorkspace } from "./lib/store";
import { paneObservability, serialisePane, writeToPane } from "./components/TerminalPane";

/** The well the panes are laid out in, in pixels. Any size does; these divide evenly. */
const WELL_W = 1000;
const WELL_H = 600;
/** Where the well starts, below a strip of tabs this tall. */
const WELL_TOP = 40;
/** A tab's width along the strip. */
const TAB_W = 120;

/** Whatever each spawned pane was handed to deliver its shell's output through. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.clear();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    const paneId = `backend_${feeds.size + 1}`;
    feeds.set(paneId, onOutput);
    return {
      pane_id: paneId,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to press keys in");
  return input;
}

function activeTab() {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!;
}

function focusedPane(): string {
  return activeTab().activePaneId!;
}

/** The shell a pane's keystrokes go to, read the way the product reads it. */
function shellBehind(paneId: string): string | null {
  vi.mocked(api.ptyWrite).mockClear();
  writeToPane(paneId, "");
  return vi.mocked(api.ptyWrite).mock.calls.at(-1)?.[0] ?? null;
}

async function feedPane(paneId: string, text: string) {
  const feed = feeds.get(shellBehind(paneId) ?? "");
  if (!feed) throw new Error(`pane ${paneId} has no shell to deliver output from`);
  act(() => feed(new TextEncoder().encode(text)));
  await waitFor(() => expect(serialisePane(paneId)).toContain(text));
}

/** A split by chord, waiting until the new pane's shell is up; the new pane's id. */
async function split(view: RenderResult, shift: boolean): Promise<string> {
  pressKey(paneInput(view.container), "d", { meta: true, shift });
  const pane = focusedPane();
  await waitFor(() => expect(paneObservability(pane)).toEqual({ kind: "observed" }));
  return pane;
}

async function firstPane(): Promise<{ view: RenderResult; a: string }> {
  const view = await mountApp();
  const a = focusedPane();
  await waitFor(() => expect(paneObservability(a)).toEqual({ kind: "observed" }));
  return { view, a };
}

/** A second tab opened by ⌘T, with its pane's shell up, and the first tab put back in front. */
async function secondTab(view: RenderResult): Promise<{ tabId: string; pane: string }> {
  const first = activeTab().id;
  pressKey(paneInput(view.container), "t", { meta: true });
  const tabId = activeTab().id;
  const pane = focusedPane();
  await waitFor(() => expect(paneObservability(pane)).toEqual({ kind: "observed" }));
  await act(async () => useWorkspace.getState().setActiveTab(first));
  return { tabId, pane };
}

/** Everything about a pane that must come through a drop unchanged. */
function shellOf(container: HTMLElement, paneId: string) {
  return {
    terminal: container.querySelector(`[data-pane="${paneId}"] .xterm`),
    shell: shellBehind(paneId),
    history: serialisePane(paneId),
  };
}

/** A tree's shape with the node ids left out, so two trees of one shape read alike. */
function shapeOf(node: PaneNode): string {
  if (node.type === "leaf") return node.paneId;
  return `(${node.children.map(shapeOf).join(node.direction === "row" ? " | " : " / ")})`;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

function rectOf(box: Box): DOMRect {
  return {
    x: box.left,
    y: box.top,
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
    right: box.left + box.width,
    bottom: box.top + box.height,
    toJSON: () => ({}),
  } as DOMRect;
}

/**
 * Give the active tab's panes and the strip's tabs the boxes they would have.
 *
 * Re-run after every drop: a pane that moved was remounted, and its element is a new one
 * with no box on it.
 */
function layOut(container: HTMLElement): Map<string, Box> {
  const boxes = new Map<string, Box>();
  for (const r of paneRects(activeTab().root!)) {
    boxes.set(r.paneId, {
      left: r.x * WELL_W,
      top: WELL_TOP + r.y * WELL_H,
      width: r.w * WELL_W,
      height: r.h * WELL_H,
    });
  }
  for (const [paneId, box] of boxes) {
    const el = container.querySelector<HTMLElement>(`[data-pane="${paneId}"]`);
    if (el) el.getBoundingClientRect = () => rectOf(box);
  }
  container
    .querySelectorAll<HTMLElement>('[data-testid="pane-tab-strip"] [data-tab]')
    .forEach((tab, i) => {
      tab.getBoundingClientRect = () => rectOf({ left: i * TAB_W, top: 6, width: TAB_W, height: 28 });
    });
  return boxes;
}

/** A point inside one of a pane's five zones. */
function pointIn(box: Box, edge: DropEdge): { clientX: number; clientY: number } {
  const midX = box.left + box.width / 2;
  const midY = box.top + box.height / 2;
  switch (edge) {
    case "left":
      return { clientX: box.left + box.width * 0.1, clientY: midY };
    case "right":
      return { clientX: box.left + box.width * 0.9, clientY: midY };
    case "top":
      return { clientX: midX, clientY: box.top + box.height * 0.1 };
    case "bottom":
      return { clientX: midX, clientY: box.top + box.height * 0.9 };
    case "centre":
      return { clientX: midX, clientY: midY };
  }
}

/** The middle of the strip's `i`th tab. */
function tabPoint(i: number) {
  return { clientX: i * TAB_W + TAB_W / 2, clientY: 20 };
}

function header(container: HTMLElement, paneId: string): HTMLElement {
  const head = container.querySelector<HTMLElement>(`[data-pane="${paneId}"] [data-testid="pane-head"]`);
  if (!head) throw new Error(`pane ${paneId} has no header to pick it up by`);
  return head;
}

/** Press on `target`, a point inside the header of the pane it belongs to. */
function pressOn(target: Element, at: { clientX: number; clientY: number }) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...at }),
    );
  });
}

function moveTo(at: { clientX: number; clientY: number }) {
  act(() => {
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, ...at }));
  });
}

async function releaseAt(at: { clientX: number; clientY: number }) {
  await act(async () => {
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, ...at }));
  });
}

/** A press on an empty part of a pane's header: its top-left corner, clear of every control. */
function grab(boxes: Map<string, Box>, paneId: string) {
  const box = boxes.get(paneId)!;
  return { clientX: box.left + 2, clientY: box.top + 2 };
}

/** Pick `paneId` up by its header and drop it at `at`. */
async function drag(
  container: HTMLElement,
  paneId: string,
  at: { clientX: number; clientY: number },
) {
  const boxes = layOut(container);
  pressOn(header(container, paneId), grab(boxes, paneId));
  moveTo(at);
  await releaseAt(at);
}

function zone(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="pane-drop-zone"]');
}

/** Where the zone is drawn, and which zone it says it is. */
function zoneDrawn() {
  const z = zone();
  if (!z || z.hidden) return null;
  return {
    zone: z.dataset.zone,
    left: parseFloat(z.style.left),
    top: parseFloat(z.style.top),
    width: parseFloat(z.style.width),
    height: parseFloat(z.style.height),
  };
}

/** Two panes side by side, `a` and `b`, each with its shell up. */
async function twoPanes() {
  const { view, a } = await firstPane();
  const b = await split(view, false);
  return { view, a, b };
}

describe("picking a pane up", () => {
  it("a_press_on_the_headers_buttons_or_name_starts_no_drag", async () => {
    // The split and close buttons, the name a person typed and the directory are controls
    // and labels of their own: a press on one that wandered would otherwise move the pane.
    const { view, a, b } = await twoPanes();
    act(() => useWorkspace.getState().renamePane(a, "api"));
    const shape = shapeOf(activeTab().root!);
    const head = header(view.container, a);
    const presses = [
      head.querySelector('[data-testid="pane-head-split"]'),
      head.querySelector('[data-testid="pane-head-close"]'),
      head.querySelector('[data-testid="pane-head-name"]'),
      head.querySelector('[data-testid="pane-head-where"]'),
    ];
    expect(presses.every(Boolean), "every control under test is drawn").toBe(true);

    for (const target of presses) {
      const boxes = layOut(view.container);
      pressOn(target!, grab(boxes, a));
      moveTo(pointIn(boxes.get(b)!, "centre"));
      expect(zoneDrawn(), target!.getAttribute("data-testid")!).toBeNull();
      await releaseAt(pointIn(boxes.get(b)!, "centre"));
      expect(shapeOf(activeTab().root!)).toBe(shape);
    }
  });

  it("a_drag_shorter_than_the_threshold_is_a_click", async () => {
    // `REORDER_THRESHOLD_PX`, the strip's own: a hand that moves a pixel between press and
    // release is clicking the header, and the pane goes nowhere.
    const { view, a } = await twoPanes();
    const shape = shapeOf(activeTab().root!);
    const boxes = layOut(view.container);
    const at = grab(boxes, a);

    pressOn(header(view.container, a), at);
    moveTo({ clientX: at.clientX + 3, clientY: at.clientY });
    expect(zone()).toBeNull();
    await releaseAt({ clientX: at.clientX + 3, clientY: at.clientY });

    expect(shapeOf(activeTab().root!)).toBe(shape);
    expect(zone()).toBeNull();
  });
});

describe("where a drop would land", () => {
  it("the_zone_follows_the_pointer_across_a_panes_edges_and_centre", async () => {
    // A quarter-deep band on each edge, and the centre half: the band the pane would split
    // into, or the middle it would swap with. Over the pane being carried, nothing.
    const { view, a, b } = await twoPanes();
    const boxes = layOut(view.container);
    const target = boxes.get(b)!;
    pressOn(header(view.container, a), grab(boxes, a));

    const q = 0.25;
    const expected: Record<DropEdge, Box> = {
      left: { left: target.left, top: target.top, width: target.width * q, height: target.height },
      right: {
        left: target.left + target.width * (1 - q),
        top: target.top,
        width: target.width * q,
        height: target.height,
      },
      top: { left: target.left, top: target.top, width: target.width, height: target.height * q },
      bottom: {
        left: target.left,
        top: target.top + target.height * (1 - q),
        width: target.width,
        height: target.height * q,
      },
      centre: {
        left: target.left + target.width * q,
        top: target.top + target.height * q,
        width: target.width / 2,
        height: target.height / 2,
      },
    };
    for (const edge of ["left", "centre", "right", "top", "bottom"] as DropEdge[]) {
      moveTo(pointIn(target, edge));
      expect(zoneDrawn(), edge).toEqual({ zone: edge, ...expected[edge] });
    }

    moveTo(pointIn(boxes.get(a)!, "centre"));
    expect(zoneDrawn(), "over the pane being carried").toBeNull();

    // The zone is the drag's own element and leaves with it.
    await releaseAt(pointIn(boxes.get(a)!, "centre"));
    expect(zone()).toBeNull();
  });
});

describe("dropping", () => {
  it("dropping_on_an_edge_splits_the_target_on_that_side", async () => {
    const cases: [DropEdge, string][] = [
      ["left", "(A | B)"],
      ["right", "(B | A)"],
      ["top", "(A / B)"],
      ["bottom", "(B / A)"],
    ];
    for (const [edge, shape] of cases) {
      cleanup();
      resetWorkspace();
      const { view, a, b } = await twoPanes();
      const boxes = layOut(view.container);

      await drag(view.container, a, pointIn(boxes.get(b)!, edge));

      expect(shapeOf(activeTab().root!).replaceAll(a, "A").replaceAll(b, "B"), edge).toBe(shape);
      // The pane carried is the pane with the keyboard: it is what the person just moved.
      expect(focusedPane(), edge).toBe(a);
    }
  });

  it("dropping_on_the_centre_swaps", async () => {
    const { view, a } = await firstPane();
    const b = await split(view, false);
    const c = await split(view, true);
    const before = shapeOf(activeTab().root!);
    const boxes = layOut(view.container);

    await drag(view.container, a, pointIn(boxes.get(c)!, "centre"));

    // The tree keeps its shape and the two trade places.
    expect(shapeOf(activeTab().root!)).toBe(
      before.replaceAll(a, "@").replaceAll(c, a).replaceAll("@", c),
    );
    expect(listPanes(activeTab().root!)).toEqual([c, b, a]);
  });

  it("dropping_on_a_tab_joins_that_tab_and_selects_it", async () => {
    // The pane goes in beside the other tab's focused pane, the way a split right would
    // put a new one, and the tab it went to is the one in front.
    const { view, a, b } = await twoPanes();
    const source = activeTab().id;
    const { tabId, pane: c } = await secondTab(view);
    layOut(view.container);

    await drag(view.container, b, tabPoint(1));

    const s = useWorkspace.getState();
    expect(s.activeTabId).toBe(tabId);
    expect(shapeOf(activeTab().root!)).toBe(`(${c} | ${b})`);
    expect(focusedPane()).toBe(b);
    expect(shapeOf(s.tabs.find((t) => t.id === source)!.root!)).toBe(a);
  });

  it("the_last_pane_of_a_tab_dropped_on_another_tab_takes_its_tab_with_it", async () => {
    // A tab with no panes is not a tab. The pane's record stays: its shell only moved.
    const { view, a } = await firstPane();
    const source = activeTab().id;
    const { tabId, pane: c } = await secondTab(view);
    layOut(view.container);

    await drag(view.container, a, tabPoint(1));

    const s = useWorkspace.getState();
    expect(s.tabs.map((t) => t.id)).toEqual([tabId]);
    expect(s.tabs.some((t) => t.id === source)).toBe(false);
    expect(shapeOf(activeTab().root!)).toBe(`(${c} | ${a})`);
    expect(s.panes[a]).toBeDefined();
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("escape_cancels_and_changes_nothing", async () => {
    // Escape is the drag's while one is live, and does not reach the shell under the
    // pointer: an Escape typed into vim because a drag was abandoned is a second act.
    const { view, a, b } = await twoPanes();
    const shape = shapeOf(activeTab().root!);
    const boxes = layOut(view.container);
    pressOn(header(view.container, a), grab(boxes, a));
    moveTo(pointIn(boxes.get(b)!, "left"));
    expect(zoneDrawn()?.zone).toBe("left");

    const { reachedTarget } = pressKey(paneInput(view.container), "Escape");

    expect(reachedTarget).toBe(false);
    expect(zone()).toBeNull();
    await releaseAt(pointIn(boxes.get(b)!, "left"));
    expect(shapeOf(activeTab().root!)).toBe(shape);
  });

  it("a_drop_on_its_own_place_or_outside_every_zone_changes_nothing", async () => {
    const { view, a } = await twoPanes();
    const shape = shapeOf(activeTab().root!);
    const tabs = useWorkspace.getState().tabs.map((t) => t.id);
    const boxes = layOut(view.container);

    // Its own pane, its own tab, and a point below the well where nothing is.
    for (const at of [
      pointIn(boxes.get(a)!, "right"),
      tabPoint(0),
      { clientX: 500, clientY: WELL_TOP + WELL_H + 50 },
    ]) {
      await drag(view.container, a, at);
      expect(shapeOf(activeTab().root!)).toBe(shape);
      expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual(tabs);
    }
  });
});

describe("a drop keeps every shell", () => {
  it("no_drop_ends_or_restarts_a_shell", async () => {
    // SC-002 for the pointer: an edge drop, a centre drop and a drop on another tab, on
    // panes that each have a history of their own.
    const { view, a } = await firstPane();
    const b = await split(view, false);
    const c = await split(view, true);
    const { pane: d } = await secondTab(view);
    const panes = [a, b, c, d];
    for (const [i, pane] of panes.entries()) await feedPane(pane, `PANE-${i}-HISTORY`);
    // Read with every tab drawn once, so each terminal element exists to compare.
    const before = new Map(panes.map((p) => [p, shellOf(view.container, p)]));
    for (const [pane, shell] of before) expect(shell.terminal, pane).not.toBeNull();
    const spawned = vi.mocked(api.ptySpawn).mock.calls.length;

    const drops: [string, () => { clientX: number; clientY: number }, string][] = [
      ["edge", () => pointIn(layOut(view.container).get(c)!, "bottom"), a],
      ["centre", () => pointIn(layOut(view.container).get(a)!, "centre"), b],
      ["tab", () => tabPoint(1), c],
    ];
    for (const [kind, at, moved] of drops) {
      const shape = shapeOf(activeTab().root!);
      await drag(view.container, moved, at());
      await act(async () => {});
      expect(shapeOf(activeTab().root!), kind).not.toBe(shape);
      for (const pane of panes) {
        const after = shellOf(view.container, pane);
        // The same element, not an equal one: a rebuilt terminal would compare equal.
        expect(after.terminal, `${pane}'s terminal after the ${kind} drop`).toBe(
          before.get(pane)!.terminal,
        );
        expect(after, `${pane} after the ${kind} drop`).toEqual(before.get(pane));
      }
      expect(api.ptyClose, kind).not.toHaveBeenCalled();
      expect(vi.mocked(api.ptySpawn).mock.calls.length, kind).toBe(spawned);
    }
  });
});

describe("every drop has a keyboard twin", () => {
  it("moving_a_pane_into_another_tab_from_the_palette_is_the_tab_drop", async () => {
    // A drop on an edge or the centre has move by direction (⇧⌥⌘ arrows); a drop on a tab
    // has this row, so no arrangement needs a pointer.
    const { view, a, b } = await twoPanes();
    const { tabId, pane: c } = await secondTab(view);
    const named = useWorkspace.getState().tabs.find((t) => t.id === tabId)!;
    act(() => useWorkspace.getState().renameTab(named.id, "logs"));
    expect(focusedPane()).toBe(b);

    act(() => useWorkspace.getState().setPalette(true));
    const input = view.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "Move pane to tab: logs" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(useWorkspace.getState().activeTabId).toBe(tabId);
    expect(shapeOf(activeTab().root!)).toBe(`(${c} | ${b})`);
    expect(focusedPane()).toBe(b);
    expect(listPanes(useWorkspace.getState().tabs[0]!.root!)).toEqual([a]);
  });
});
