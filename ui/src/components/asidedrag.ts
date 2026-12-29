/**
 * Where a carried pane can stand outside its tab's tree (#930): docked at an edge of the well,
 * floating over the tab, or in another space. `PaneTree`'s drag asks here before and after its own
 * targets, and the bar on a docked or floating pane carries the whole of it with the same zones.
 */

import { listPanes } from "../lib/panes";
import { movePaneToSpace, setAside, standAt } from "../lib/asides";
import { FIRST_BOX, FIRST_DOCK, fitted, frontTab, type Box, type DockSide } from "../lib/spaces";
import { useWorkspace, type Tab } from "../lib/store";
import { beginPointerDrag } from "../lib/reorder";

export interface Zone {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AsideTarget {
  box: Zone;
  /** What the zone says it is, for the element that draws it. */
  zone: "dock" | "float" | "space";
  /** Two answers with one key are one place. */
  key: string;
  drop: () => void;
}

/**
 * How near the well's edge a drop docks, in pixels. Thin, because the panes' own edge zones begin
 * at the same line, and wide enough to hit with a trackpad.
 */
const DOCK_WITHIN = 16;

const inside = (box: DOMRect, x: number, y: number) =>
  x >= box.left && x < box.right && y >= box.top && y < box.bottom;

const holding = (paneId: string): Tab | undefined =>
  useWorkspace.getState().tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));

const wellBox = () => document.querySelector("[data-well]")?.getBoundingClientRect();

type Press = { clientX: number; clientY: number };

/** A space's name, an edge of the well, or with ⌥ held the place under the pointer. */
export function asideTargetAt(
  paneId: string,
  press: Press,
  x: number,
  y: number,
  alt: boolean,
  whole = false,
): AsideTarget | null {
  const s = useWorkspace.getState();
  const tab = holding(paneId);
  if (!tab?.root) return null;
  for (const el of document.querySelectorAll("[data-space]")) {
    const box = el.getBoundingClientRect();
    const space = el.getAttribute("data-space")!;
    if (!inside(box, x, y)) continue;
    if (space === tab.space) return null;
    return { box, zone: "space", key: `space ${space}`, drop: () => movePaneToSpace(useWorkspace, paneId, space, whole) };
  }
  const well = wellBox();
  if (!well || !inside(well, x, y)) return null;
  const side: DockSide | null =
    x - well.left < DOCK_WITHIN
      ? "left"
      : well.right - x < DOCK_WITHIN
        ? "right"
        : well.bottom - y < DOCK_WITHIN
          ? "bottom"
          : null;
  if (side) {
    const width = side === "bottom" ? well.width : well.width * FIRST_DOCK;
    const height = side === "bottom" ? well.height * FIRST_DOCK : well.height;
    return {
      box: {
        left: side === "right" ? well.right - width : well.left,
        top: side === "bottom" ? well.bottom - height : well.top,
        width,
        height,
      },
      zone: "dock",
      key: `dock ${side}`,
      drop: () => {
        // Where it is docked already, a drop there is not a new size.
        if (tab.aside?.kind === "dock" && tab.aside.side === side && (whole || listPanes(tab.root!).length === 1)) return;
        standAt(useWorkspace, paneId, { kind: "dock", side, size: FIRST_DOCK }, !whole);
      },
    };
  }
  if (!alt) return null;
  const over = tab.aside ? frontTab({ ...s, activeTabId: tab.id }) : tab;
  return over ? floating(paneId, tab, over.id, well, press, x, y, whole) : null;
}

/** A docked or floating pane let go over the well, where nothing else takes it, floats there. */
export function floatTargetAt(
  paneId: string,
  press: Press,
  x: number,
  y: number,
  whole = false,
): AsideTarget | null {
  const tab = holding(paneId);
  const well = wellBox();
  if (!tab?.aside || !well || !inside(well, x, y)) return null;
  const over = frontTab({ ...useWorkspace.getState(), activeTabId: tab.id });
  return over ? floating(paneId, tab, over.id, well, press, x, y, whole) : null;
}

function floating(
  paneId: string,
  tab: Tab,
  over: string,
  well: DOMRect,
  press: Press,
  x: number,
  y: number,
  whole: boolean,
): AsideTarget {
  const all = whole || listPanes(tab.root!).length === 1;
  const from = tab.aside?.kind === "float" && all ? tab.aside.box : null;
  // One that floats keeps its size and the place it was taken by. Any other is held by its head.
  const box: Box = fitted(
    from
      ? { ...from, x: from.x + (x - press.clientX) / well.width, y: from.y + (y - press.clientY) / well.height }
      : { ...FIRST_BOX, x: (x - well.left) / well.width - FIRST_BOX.w / 2, y: (y - well.top) / well.height },
  );
  return {
    box: {
      left: well.left + box.x * well.width,
      top: well.top + box.y * well.height,
      width: box.w * well.width,
      height: box.h * well.height,
    },
    zone: "float",
    key: `float ${box.x} ${box.y}`,
    drop: () => {
      if (from) setAside(useWorkspace, tab.id, { kind: "float", over, box });
      else standAt(useWorkspace, paneId, { kind: "float", over, box }, !whole);
    },
  };
}

/** Resize a floating box by its corner. Returns what ends the drag early. */
export function beginBoxResize(
  tabId: string,
  press: { clientX: number; clientY: number; pointerId: number },
  handle: Element,
): () => void {
  const well = wellBox();
  const aside = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.aside;
  if (!well || aside?.kind !== "float") return () => {};
  const { box } = aside;
  const at = (x: number, y: number): Box =>
    fitted({
      ...box,
      w: Math.min(box.w + (x - press.clientX) / well.width, 1 - box.x),
      h: Math.min(box.h + (y - press.clientY) / well.height, 1 - box.y),
    });
  let last = box;
  const put = (to: Box) => setAside(useWorkspace, tabId, { ...aside, box: to });
  return beginPointerDrag<Box>({
    origin: press,
    handle,
    locate: at,
    same: (a, b) => a.w === b.w && a.h === b.h,
    onOver: (to) => to && put((last = to)),
    onDrop: put,
    onCancel: () => {
      // Escape gives the size back; a press that never moved changed nothing.
      const now = useWorkspace.getState().tabs.find((tab) => tab.id === tabId)?.aside;
      if (now?.kind === "float" && now.box !== box) put(box);
    },
    // Pulled past the window's edge is as wide as it goes, and not a cancel.
    onOutside: () => put(last),
  });
}
