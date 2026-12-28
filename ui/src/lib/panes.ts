/**
 * The pane tree.
 *
 * "Arbitrary horizontal and vertical splits" means a tree, not a list. A list can
 * express `a | b | c`; it cannot express `a | (b / c)`, which is what you get the
 * moment someone splits one half of an existing split — and that is the second
 * thing anyone does in a terminal.
 *
 * The tree is a plain value with pure operations, so layouts serialise for
 * session restore, and every operation is testable without a renderer.
 *
 * Two invariants hold after every operation, enforced by `normalise`:
 *
 *  1. A split always has at least two children. Closing a pane collapses its
 *     parent rather than leaving a split wrapping one child, which would
 *     otherwise accumulate as invisible nesting that breaks resizing.
 *  2. A split's children are never a split of the same direction. Nested
 *     same-direction splits are flattened, so `a | (b | c)` becomes `a | b | c`
 *     and the divider between b and c behaves like the one between a and b.
 */

import { t } from "./strings";

export type SplitDirection = "row" | "column";

export type PaneNode =
  | { type: "leaf"; id: string; paneId: string }
  | {
      type: "split";
      id: string;
      direction: SplitDirection;
      children: PaneNode[];
      /** Fractions summing to 1, one per child. */
      sizes: number[];
      /**
       * Its children stand one behind the other, with tabs, and this is the pane in front (#1030).
       * They are leaves, and the direction and sizes are what a Tervin that knows no such tabs draws:
       * the same panes beside each other, so none is lost to it.
       */
      front?: string;
      /** A row whose children are each this many pixels wide, and which scrolls sideways (#1030). */
      columns?: number;
    };

type Split = Extract<PaneNode, { type: "split" }>;

/** Smallest fraction a pane may be dragged to, so it never disappears. */
const MIN_FRACTION = 0.08;

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;

/** 80 characters of the terminal's 13px default and its gutters. */
export const COLUMN_WIDTH = 660;
/** The least a pane's header can be read in, and the most a wide display has a use for. */
const COLUMN_LEAST = 240;
const COLUMN_MOST = 4000;
/** One key press: two characters or so, as `RESIZE_STEP` is in a split. */
const COLUMN_STEP = 16;

const columnWidth = (px: number): number => Math.round(Math.min(Math.max(px, COLUMN_LEAST), COLUMN_MOST));

/** A tree containing a single pane. */
export function leaf(paneId: string): PaneNode {
  return { type: "leaf", id: nextId("node"), paneId };
}

/**
 * The id of the element holding a pane's name, so the pane box can be labelled by it.
 *
 * `aria-labelledby` rather than a second `aria-label`, and one function rather than the
 * template string written in two files. The name a screen reader announces on entering a
 * pane has to be the name drawn at the top of it — WCAG 2.5.3, and the practical half of
 * it: "close pane 2" means one thing to somebody reading the head and something else to
 * somebody hearing a name composed elsewhere. Pointing at the element makes them one
 * string by construction, including while the pane is being renamed, when the element is
 * the field and the name is what is being typed into it.
 *
 * Here rather than in `TerminalPane`, which is where both users of it live, because
 * `PaneTree` is tested with `TerminalPane` mocked out: a helper exported from the mocked
 * module has to be restated in every mock's return, which is the string written twice
 * again with a `vi.mock` in between.
 */
export function paneNameId(paneId: string): string {
  return `pane-name-${paneId}`;
}

/** Every pane id, left-to-right, depth-first — the order focus cycles through. */
export function listPanes(node: PaneNode): string[] {
  if (node.type === "leaf") return [node.paneId];
  return node.children.flatMap(listPanes);
}

export function paneCount(node: PaneNode): number {
  return listPanes(node).length;
}

export function containsPane(node: PaneNode, paneId: string): boolean {
  return listPanes(node).includes(paneId);
}

/**
 * Split the pane containing `targetPaneId`, inserting `newPaneId` after it.
 *
 * When the target's parent already runs in the requested direction the new pane
 * joins that split as a sibling, rather than creating a nested split — which is
 * what makes three side-by-side panes share one row of dividers.
 */
export function splitPane(
  root: PaneNode,
  targetPaneId: string,
  direction: SplitDirection,
  newPaneId: string,
): PaneNode {
  const replaced = replaceLeaf(root, targetPaneId, (target) => ({
    type: "split",
    id: nextId("split"),
    direction,
    children: [target, leaf(newPaneId)],
    sizes: [0.5, 0.5],
  }));
  return normalise(replaced);
}

/** The panes behind one another in the split `paneId` stands in, in tab order; null where it has none. */
export function innerTabs(root: PaneNode, paneId: string): string[] | null {
  if (root.type === "leaf") return null;
  if (root.front !== undefined) return containsPane(root, paneId) ? listPanes(root) : null;
  for (const child of root.children) {
    const found = innerTabs(child, paneId);
    if (found) return found;
  }
  return null;
}

/** Put `newPaneId` in front of `targetPaneId`, in its tabs, right after it. */
export function addInnerTab(root: PaneNode, targetPaneId: string, newPaneId: string): PaneNode {
  return replaceLeaf(root, targetPaneId, (target) => {
    const children = leavesOf(target);
    const after = children.findIndex((one) => one.paneId === targetPaneId) + 1;
    children.splice(after, 0, leaf(newPaneId) as Leaf);
    return {
      type: "split",
      id: target.type === "split" ? target.id : nextId("split"),
      direction: "row",
      children,
      sizes: children.map(() => 1 / children.length),
      front: newPaneId,
    };
  });
}

/** Move a pane into the tabs of the split beside its own: the one before it, else the one after. */
export function joinInnerTabs(root: PaneNode, paneId: string): PaneNode {
  const places = placesOf(root);
  const at = places.findIndex((place) => containsPane(place, paneId));
  const target = places[at - 1] ?? places[at + 1];
  const moved = target && detachPane(root, paneId);
  if (!moved?.remaining) return root;
  return addInnerTab(moved.remaining, listPanes(target!).at(-1)!, paneId);
}

/** `root` with `paneId` in front wherever it stands behind another; the same tree where it already is. */
export function brought(root: PaneNode, paneId: string): PaneNode {
  if (root.type === "leaf") return root;
  if (root.front !== undefined) {
    return root.front !== paneId && containsPane(root, paneId) ? { ...root, front: paneId } : root;
  }
  const children = root.children.map((child) => brought(child, paneId));
  return children.every((child, i) => child === root.children[i]) ? root : { ...root, children };
}

/** Who has the keyboard once `paneId` is gone from `root`: the tab beside it in its split, else the first pane. */
export function heir(root: PaneNode, paneId: string): string | null {
  const tabs = innerTabs(root, paneId) ?? [];
  const at = tabs.indexOf(paneId);
  return tabs[at + 1] ?? tabs[at - 1] ?? listPanes(root).find((id) => id !== paneId) ?? null;
}

/** Set how wide the columns of one split are. */
export function setColumnWidth(root: PaneNode, splitId: string, px: number): PaneNode {
  if (root.type === "leaf") return root;
  if (root.id === splitId) return root.columns === undefined ? root : { ...root, columns: columnWidth(px) };
  return { ...root, children: root.children.map((child) => setColumnWidth(child, splitId, px)) };
}

/**
 * Remove a pane.
 *
 * Returns `null` when the tree becomes empty, which the caller treats as "close
 * the tab" rather than rendering nothing.
 */
export function closePane(root: PaneNode, paneId: string): PaneNode | null {
  if (root.type === "leaf") {
    return root.paneId === paneId ? null : root;
  }

  const kept: PaneNode[] = [];
  const keptSizes: number[] = [];

  root.children.forEach((child, index) => {
    const result = closePane(child, paneId);
    if (result) {
      kept.push(result);
      keptSizes.push(root.sizes[index] ?? 1 / root.children.length);
    }
  });

  if (kept.length === 0) return null;

  return normalise({
    ...root,
    children: kept,
    // Redistribute the closed pane's space across the survivors.
    sizes: rebalance(keptSizes),
  });
}

/** A split arranged by somebody else, its sizes in a unit of theirs. */
export type Arranged =
  | { type: "leaf"; paneId: string }
  | { type: "split"; direction: SplitDirection; children: Arranged[]; sizes: number[] };

/**
 * The tree for an arrangement tmux made (#967). Where `drawn` already has its shape the nodes keep
 * their ids and only the sizes change, so a resize over there moves dividers here and remounts no pane.
 */
export function treeOf(arranged: Arranged, drawn: PaneNode | null): PaneNode {
  const build = (node: Arranged): PaneNode =>
    node.type === "leaf"
      ? leaf(node.paneId)
      : {
          type: "split",
          id: nextId("split"),
          direction: node.direction,
          children: node.children.map(build),
          sizes: rebalance(node.sizes),
        };
  const resized = (was: PaneNode, now: PaneNode): PaneNode | null => {
    if (was.type === "leaf" || now.type === "leaf") {
      return was.type === "leaf" && now.type === "leaf" && was.paneId === now.paneId ? was : null;
    }
    if (was.direction !== now.direction || was.children.length !== now.children.length) return null;
    const children = was.children.map((child, i) => resized(child, now.children[i]!));
    return children.every((child) => child !== null)
      ? { ...was, children: children as PaneNode[], sizes: now.sizes }
      : null;
  };
  const built = normalise(build(arranged));
  return (drawn && resized(drawn, built)) ?? built;
}

/** What a detach hands back: the tree the pane left, and the pane. */
export interface DetachedPane {
  /** Normalised, and `null` when the pane was the only one in the tree. */
  remaining: PaneNode | null;
  /** The leaf that was in the tree — the same node, not a rebuilt one. */
  detached: PaneNode;
}

/**
 * Take a pane out of the tree and hand it back.
 *
 * `closePane` removes a leaf and normalises what is left, but says nothing about what
 * went, because a closed pane has nowhere to go. A pane being *moved* is still running,
 * so the caller needs the leaf itself to plant in another tree.
 *
 * It lives here rather than at the call site for the reason `normalise` is private: the
 * two invariants are this module's to keep, and a caller assembling a close and a
 * hand-built leaf is a caller maintaining them by hand. Carrying the node across rather
 * than building a fresh one also makes what is handed back provably what was removed —
 * a caller cannot plant a pane the tree never held.
 *
 * `null` when the pane is not in this tree, for the same reason: there is no leaf to hand
 * back, and inventing one would put a pane into a layout that never contained it.
 */
export function detachPane(root: PaneNode, paneId: string): DetachedPane | null {
  const detached = findLeaf(root, paneId);
  if (!detached) return null;
  return { remaining: closePane(root, paneId), detached };
}

/** Exchange two panes' positions, keeping the layout otherwise identical. */
export function swapPanes(root: PaneNode, a: string, b: string): PaneNode {
  if (a === b) return root;
  const map = (node: PaneNode): PaneNode => {
    if (node.type === "leaf") {
      if (node.paneId === a) return { ...node, paneId: b };
      if (node.paneId === b) return { ...node, paneId: a };
      return node;
    }
    // The one that comes in stands where the other stood, in front or behind. Two in the same tabs only change order.
    const both = containsPane(node, a) && containsPane(node, b);
    const front = both ? node.front : node.front === a ? b : node.front === b ? a : node.front;
    return { ...node, ...(front !== undefined ? { front } : {}), children: node.children.map(map) };
  };
  return map(root);
}

/** The pane after `paneId` in focus order, wrapping at the end. */
export function nextPane(root: PaneNode, paneId: string): string | null {
  const panes = listPanes(root);
  if (panes.length === 0) return null;
  const index = panes.indexOf(paneId);
  if (index === -1) return panes[0]!;
  return panes[(index + 1) % panes.length]!;
}

/** The pane before `paneId` in focus order, wrapping at the start. */
export function prevPane(root: PaneNode, paneId: string): string | null {
  const panes = listPanes(root);
  if (panes.length === 0) return null;
  const index = panes.indexOf(paneId);
  if (index === -1) return panes[panes.length - 1]!;
  return panes[(index - 1 + panes.length) % panes.length]!;
}

/**
 * Where a divider sits, as a fraction of its split's own extent.
 *
 * The boundary rather than either neighbour: the children before `dividerIndex`
 * occupy everything up to it, so this is the number a pointer position is directly
 * comparable to. `null` when the index names no divider, which is the same answer
 * `setDividerPosition` gives that case.
 */
export function dividerPosition(node: PaneNode, dividerIndex: number): number | null {
  if (node.type === "leaf") return null;
  if (node.sizes[dividerIndex] === undefined || node.sizes[dividerIndex + 1] === undefined) {
    return null;
  }
  return node.sizes.slice(0, dividerIndex + 1).reduce((sum, size) => sum + size, 0);
}

/**
 * Put a divider at an absolute position, as a fraction of the split's own extent.
 *
 * This is the form a pointer drag uses, and the reason is the defect it replaces.
 * The drag used to send *increments* — each move added `current - last` to the pane
 * before the divider — and the clamp below silently discarded any part of an
 * increment that would have collapsed a neighbour. The pointer kept the discarded
 * travel and the divider did not, so a drag that reached either stop came back
 * offset from the cursor by however far past it had gone, for the rest of the drag.
 * Reported as "it jumps to different sizes and I have no control".
 *
 * An absolute position cannot accumulate that error: every move recomputes the
 * boundary from where the pointer actually is, so a clamped drag re-attaches to the
 * cursor the moment it comes back inside the range.
 *
 * Both neighbours are still clamped to `MIN_FRACTION` so a drag can never collapse a
 * pane to nothing — recovering from that requires closing and reopening, which loses
 * the session. Only the pair either side of the divider moves; the rest of the split
 * keeps its shares, which is what makes dragging one divider of three leave the other
 * two where the user put them.
 */
export function setDividerPosition(
  root: PaneNode,
  splitId: string,
  dividerIndex: number,
  position: number,
): PaneNode {
  const map = (node: PaneNode): PaneNode => {
    if (node.type === "leaf") return node;
    if (node.id !== splitId) {
      return { ...node, children: node.children.map(map) };
    }

    const sizes = [...node.sizes];
    const before = sizes[dividerIndex];
    const after = sizes[dividerIndex + 1];
    if (before === undefined || after === undefined) return node;

    // What the children ahead of this pair already occupy. The pointer's fraction is
    // of the whole split, and the pair only owns the part of it past `head`.
    const head = sizes.slice(0, dividerIndex).reduce((sum, size) => sum + size, 0);
    const total = before + after;
    const nextBefore = Math.min(Math.max(position - head, MIN_FRACTION), total - MIN_FRACTION);
    sizes[dividerIndex] = nextBefore;
    sizes[dividerIndex + 1] = total - nextBefore;
    return { ...node, sizes };
  };
  return map(root);
}

/**
 * Nudge a divider by a fraction of its split's own extent.
 *
 * The keyboard's form of the same gesture, and expressed as a position so there is one
 * clamp rather than two: an arrow key asks for "a step further than wherever it is",
 * which is an absolute position the moment the current one is known.
 */
export function resizeSplit(
  root: PaneNode,
  splitId: string,
  dividerIndex: number,
  delta: number,
): PaneNode {
  const split = findSplit(root, splitId);
  if (!split) return root;
  if (split.columns !== undefined) {
    return setColumnWidth(root, splitId, split.columns + Math.sign(delta) * COLUMN_STEP);
  }
  const at = dividerPosition(split, dividerIndex);
  if (at === null) return root;
  return setDividerPosition(root, splitId, dividerIndex, at + delta);
}

/**
 * How far one keyboard step moves a divider, as a fraction of its split: 2%, which is
 * fifty presses across the whole extent, small enough to place a divider within a few
 * columns and large enough that holding the key crosses a pane in about a second at the
 * platform's repeat rate. The divider's own arrow keys and the resize chords share it.
 */
export const RESIZE_STEP = 0.02;

/**
 * Move the divider nearest a pane, one step the way an arrow points.
 *
 * The nearest split running along the arrow's axis: a row for left and right, a column
 * for up and down, so a pane inside a column still resizes left and right through the row
 * above it. The divider on the pane's side facing the arrow moves when there is one, and
 * the opposite one when the pane is at that end of its split, so the divider always goes
 * where the arrow points. That is tmux's `resize-pane`, and iTerm2's and Ghostty's.
 *
 * The tree it was given when there is no such split, which a caller can tell apart.
 */
export function resizeToward(root: PaneNode, paneId: string, dir: PaneDirection): PaneNode {
  const axis: SplitDirection = dir === "left" || dir === "right" ? "row" : "column";
  const forward = dir === "right" || dir === "down";
  // The splits from the root down to the pane, each with the child the pane is under.
  const pathTo = (
    node: PaneNode,
    path: { split: Split; index: number }[],
  ): typeof path | null => {
    if (node.type === "leaf") return node.paneId === paneId ? path : null;
    // No divider stands between panes that are behind one another.
    if (node.front !== undefined) return containsPane(node, paneId) ? path : null;
    for (const [index, child] of node.children.entries()) {
      const found = pathTo(child, [...path, { split: node, index }]);
      if (found) return found;
    }
    return null;
  };
  const nearest = pathTo(root, [])
    ?.filter((step) => step.split.direction === axis)
    .at(-1);
  if (!nearest) return root;
  const { split, index } = nearest;
  const last = split.children.length - 1;
  const divider = forward ? (index < last ? index : index - 1) : index > 0 ? index - 1 : index;
  return resizeSplit(root, split.id, divider, forward ? RESIZE_STEP : -RESIZE_STEP);
}

/** The split carrying `splitId`, or null when the tree does not hold one. */
function findSplit(node: PaneNode, splitId: string): Split | null {
  if (node.type === "leaf") return null;
  if (node.id === splitId) return node;
  for (const child of node.children) {
    const found = findSplit(child, splitId);
    if (found) return found;
  }
  return null;
}

/** Reset every split to equal shares, and columns to the width they start at. */
export function evenSizes(root: PaneNode): PaneNode {
  if (root.type === "leaf") return root;
  return {
    ...root,
    children: root.children.map(evenSizes),
    sizes: root.children.map(() => 1 / root.children.length),
    ...(root.columns !== undefined ? { columns: COLUMN_WIDTH } : {}),
  };
}

/** A pane's place in its tab, as a rectangle in the unit square the tab is. */
export interface PaneRect {
  paneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PaneDirection = "left" | "right" | "up" | "down";

/**
 * Two edges closer than this are the same edge. Every coordinate is a sum of products of
 * floating-point fractions, so a pane's right edge and its neighbour's left edge can differ
 * in the sixteenth digit while being one line on screen.
 */
const EPSILON = 1e-9;

/** How far a split's columns are scrolled and how wide one is, as fractions of what shows of them. */
export interface ColumnView {
  left: number;
  width: number;
}

/** Less of a column than this showing, and nobody has seen what is in it: a floating pane's own rule. */
const SEEN = 0.1;

/**
 * Every pane's rectangle, from the tree's fractions rather than from the DOM. A pane behind another
 * in its split has none.
 *
 * With `views`, a column is where it was last scrolled to, cut to what shows, and of no width where
 * it is out of sight. Without, it is its share of the row, which is the order they stand in.
 *
 * Measured boxes would make the answer depend on layout jsdom does not perform, and a pane
 * behind a zoom is `display: none` and measures zero. The fractions are the arrangement
 * itself, so they give the same rectangles in a test, in the window, and behind a zoom.
 */
export function paneRects(root: PaneNode, views?: Record<string, ColumnView>): PaneRect[] {
  const out: PaneRect[] = [];
  const walk = (node: PaneNode, x: number, y: number, w: number, h: number): void => {
    if (node.type === "leaf") {
      out.push({ paneId: node.paneId, x, y, w, h });
      return;
    }
    if (node.front !== undefined) {
      out.push({ paneId: node.front, x, y, w, h });
      return;
    }
    const view = node.columns === undefined ? undefined : views?.[node.id];
    if (view) {
      node.children.forEach((child, index) => {
        const from = Math.max(0, index * view.width - view.left);
        const to = Math.min(1, (index + 1) * view.width - view.left);
        const shows = to - from < view.width * SEEN ? 0 : to - from;
        walk(child, x + Math.min(from, 1) * w, y, shows * w, h);
      });
      return;
    }
    let offset = 0;
    node.children.forEach((child, index) => {
      const share = node.sizes[index] ?? 1 / node.children.length;
      if (node.direction === "row") walk(child, x + offset * w, y, share * w, h);
      else walk(child, x, y + offset * h, w, share * h);
      offset += share;
    });
  };
  walk(root, 0, 0, 1, 1);
  return out;
}

/**
 * The pane next to `from` in a direction, or null at the edge of the tab.
 *
 * A candidate lies wholly beyond `from`'s edge and overlaps it across the direction of
 * travel. The nearest wins; among those touching, the one `from`'s centre line crosses,
 * which is where the eye already is; then the most overlap; then the top-left, so a tie
 * has one answer whatever order the rectangles arrive in.
 */
export function neighbour(rects: PaneRect[], from: string, dir: PaneDirection): string | null {
  const origin = rects.find((r) => r.paneId === from);
  if (!origin) return null;
  const sideways = dir === "left" || dir === "right";
  const along = (r: PaneRect): [number, number] =>
    sideways ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
  const across = (r: PaneRect): [number, number] =>
    sideways ? [r.y, r.y + r.h] : [r.x, r.x + r.w];
  const [start, end] = along(origin);
  const [low, high] = across(origin);
  const centre = (low + high) / 2;
  const forward = dir === "right" || dir === "down";

  const candidates = rects
    .filter((r) => r.paneId !== from)
    .map((r) => {
      const [near, far] = along(r);
      const [from0, to0] = across(r);
      return {
        r,
        gap: forward ? near - end : start - far,
        overlap: Math.min(high, to0) - Math.max(low, from0),
        crosses: from0 <= centre + EPSILON && to0 >= centre - EPSILON,
      };
    })
    .filter((c) => c.gap > -EPSILON && c.overlap > EPSILON);

  const differ = (a: number, b: number) => Math.abs(a - b) > EPSILON;
  candidates.sort((p, q) => {
    if (differ(p.gap, q.gap)) return p.gap - q.gap;
    if (p.crosses !== q.crosses) return p.crosses ? -1 : 1;
    if (differ(p.overlap, q.overlap)) return q.overlap - p.overlap;
    if (differ(p.r.y, q.r.y)) return p.r.y - q.r.y;
    return p.r.x - q.r.x;
  });
  return candidates[0]?.r.paneId ?? null;
}

/** The panes that can be seen: not behind another in their split, and not scrolled out of sight. */
export const panesInSight = (root: PaneNode, views?: Record<string, ColumnView>): string[] =>
  paneRects(root, views).flatMap(({ paneId, w }) => (w > 0 ? [paneId] : []));

/** A shape a tab's panes can be put in at once. */
export type ArrangePreset = "side-by-side" | "stacked" | "grid" | "main-and-stack" | "columns";

/**
 * The presets, in the order they are offered: the one table the palette's rows and the
 * pane menu read, so the two cannot offer different shapes under the same words.
 */
export const ARRANGE_PRESETS: { id: ArrangePreset; label: string }[] = [
  { id: "side-by-side", get label() { return t("panes.sideBySide"); } },
  { id: "stacked", get label() { return t("panes.stacked"); } },
  { id: "grid", get label() { return t("panes.grid"); } },
  { id: "columns", get label() { return t("panes.columnsThatScroll"); } },
  { id: "main-and-stack", get label() { return t("panes.mainAndStack"); } },
];

/**
 * The same panes in a preset's shape, in focus order, every share equal.
 *
 * A tree operation over the panes the tab has, never a respawn: the leaves are the leaves
 * that were there, carried across, and only the splits are new. A grid is `ceil(sqrt(n))`
 * columns with the remainder in the last row at equal shares; main and stack is the
 * focused pane on the left half and the rest stacked on the right. One pane is already
 * every shape, so it comes back as it was given. Panes with tabs of their own in one split move
 * as one. A row that is made columns keeps what is stacked in each.
 */
export function arrange(root: PaneNode, preset: ArrangePreset, focused: string): PaneNode {
  const leaves = placesOf(root);
  if (leaves.length < 2) return root;
  const split = (direction: SplitDirection, children: PaneNode[]): PaneNode => ({
    type: "split",
    id: nextId("split"),
    direction,
    children,
    sizes: children.map(() => 1 / children.length),
  });
  switch (preset) {
    case "side-by-side":
      return normalise(split("row", leaves));
    case "stacked":
      return normalise(split("column", leaves));
    case "grid": {
      const columns = Math.ceil(Math.sqrt(leaves.length));
      const rows: PaneNode[] = [];
      for (let i = 0; i < leaves.length; i += columns) {
        rows.push(split("row", leaves.slice(i, i + columns)));
      }
      return normalise(split("column", rows));
    }
    case "columns": {
      const row = root.type === "split" && root.direction === "row" ? root : (split("row", leaves) as Split);
      return { ...row, columns: row.columns ?? COLUMN_WIDTH };
    }
    case "main-and-stack": {
      const main = leaves.find((l) => containsPane(l, focused)) ?? leaves[0]!;
      return normalise(split("row", [main, split("column", leaves.filter((l) => l !== main))]));
    }
  }
}

/** Where a pane goes relative to the one it is moved onto: beside it on a side, or into its place. */
export type DropEdge = "left" | "right" | "top" | "bottom" | "centre";

/**
 * Move a pane beside another, or into its place.
 *
 * `centre` is a swap: the layout keeps its shape and the two panes trade places. Any other
 * edge takes the pane out with `detachPane` and splits the target that way, the moved pane
 * first for `left` and `top`, so a drop beside a pane in its own row joins the row. A move
 * onto itself, or naming a pane the tree does not hold, is the tree it was given.
 */
export function movePane(
  root: PaneNode,
  paneId: string,
  targetId: string,
  edge: DropEdge,
): PaneNode {
  if (paneId === targetId || !findLeaf(root, targetId) || !findLeaf(root, paneId)) return root;
  if (edge === "centre") return swapPanes(root, paneId, targetId);
  const moved = detachPane(root, paneId);
  if (!moved?.remaining) return root;
  const first = edge === "left" || edge === "top";
  return normalise(
    replaceLeaf(moved.remaining, targetId, (target) => ({
      type: "split",
      id: nextId("split"),
      direction: edge === "left" || edge === "right" ? "row" : "column",
      children: first ? [moved.detached, target] : [target, moved.detached],
      sizes: [0.5, 0.5],
    })),
  );
}

/** Two whole trees side by side or one over the other, each with half: a docked or floating one put back (#930). */
export function joined(first: PaneNode, second: PaneNode, direction: SplitDirection): PaneNode {
  return normalise({
    type: "split",
    id: nextId("split"),
    direction,
    children: [first, second],
    sizes: [0.5, 0.5],
  });
}

type Leaf = Extract<PaneNode, { type: "leaf" }>;

/** Every leaf, in focus order. */
function leavesOf(node: PaneNode): Leaf[] {
  return node.type === "leaf" ? [node] : node.children.flatMap(leavesOf);
}

/**
 * Every place a pane can be seen in, in focus order: a leaf, or a split with tabs. The nodes
 * themselves, so an arrangement carries them across.
 */
function placesOf(node: PaneNode): PaneNode[] {
  return node.type === "leaf" || node.front !== undefined ? [node] : node.children.flatMap(placesOf);
}

/** The leaf holding `paneId`, or null when the tree does not contain it. */
function findLeaf(node: PaneNode, paneId: string): PaneNode | null {
  if (node.type === "leaf") return node.paneId === paneId ? node : null;
  for (const child of node.children) {
    const found = findLeaf(child, paneId);
    if (found) return found;
  }
  return null;
}

/** Replace the place `paneId` stands in, a leaf or the whole split it has tabs in, with whatever `build` returns. */
function replaceLeaf(
  node: PaneNode,
  paneId: string,
  build: (target: PaneNode) => PaneNode,
): PaneNode {
  if (node.type === "leaf") {
    return node.paneId === paneId ? build(node) : node;
  }
  if (node.front !== undefined) return containsPane(node, paneId) ? build(node) : node;
  return {
    ...node,
    children: node.children.map((child) => replaceLeaf(child, paneId, build)),
  };
}

/**
 * Restore the tree's invariants.
 *
 * Called after every structural change rather than trusting each operation to
 * maintain them, because the failure mode — invisible single-child splits that
 * silently break dragging — is hard to notice and harder to trace.
 *
 * Not exported: every operation in this module already calls it, so an outside caller
 * would be normalising a tree that is normalised. Export it again the moment something
 * builds a tree by hand.
 */
function normalise(node: PaneNode): PaneNode {
  if (node.type === "leaf") return node;

  if (node.front !== undefined) {
    // One left has nothing to stand behind.
    if (node.children.length === 1) return node.children[0]!;
    const front = containsPane(node, node.front) ? node.front : listPanes(node)[0]!;
    return { ...node, front, sizes: rebalance(node.sizes) };
  }

  const children: PaneNode[] = [];
  const sizes: number[] = [];
  let { columns } = node;

  node.children.forEach((rawChild, index) => {
    const child = normalise(rawChild);
    const size = node.sizes[index] ?? 1 / node.children.length;

    // Flatten a nested split of the same direction into this one.
    if (child.type === "split" && child.direction === node.direction && child.front === undefined) {
      // A pane put beside columns is one more of them.
      columns ??= child.columns;
      child.children.forEach((grandchild, gIndex) => {
        children.push(grandchild);
        sizes.push(size * (child.sizes[gIndex] ?? 1 / child.children.length));
      });
      return;
    }

    children.push(child);
    sizes.push(size);
  });

  // A split with one child is just that child.
  if (children.length === 1) return children[0]!;

  return { ...node, children, sizes: rebalance(sizes), ...(columns !== undefined ? { columns } : {}) };
}

/**
 * Scale shares so they sum to 1, every one finite and strictly positive.
 *
 * Shares past 1 are divided by the largest before they are summed: two near
 * `Number.MAX_VALUE` sum to Infinity, and dividing by that made `[1e308, 1e308]` into
 * `[0, 0]` (spec 051 review round 2, finding 30). Shares of 1 or less are summed as they
 * are, so an ordinary tree's fractions keep their exact values. Any result that is not
 * finite and positive (a negative, zero, NaN or infinite input, or a share too small to
 * survive the division, as `[5e-324, 1e308]` is) lays the split out in equal shares rather
 * than drawing a pane at zero width. `MIN_FRACTION` is not applied: it is a drag's clamp,
 * and a small share from a file is drawn small rather than wrong.
 */
function rebalance(sizes: number[]): number[] {
  const equal = sizes.map(() => 1 / Math.max(sizes.length, 1));
  const largest = sizes.reduce((max, s) => Math.max(max, s), -Infinity);
  if (!(Number.isFinite(largest) && largest > 0)) return equal;
  const scaled = largest > 1 ? sizes.map((s) => s / largest) : sizes;
  const total = scaled.reduce((a, b) => a + b, 0);
  const out = scaled.map((s) => s / total);
  return out.every((s) => Number.isFinite(s) && s > 0) ? out : equal;
}

/** Serialise a tree for session restore. */
export function serialise(node: PaneNode): string {
  return JSON.stringify(node);
}

/**
 * Restore a tree, remapping pane ids.
 *
 * Panes cannot be revived — the processes are gone — so restore takes a factory
 * that supplies a fresh pane id per saved leaf. The *shape* survives; the
 * sessions do not, which is the honest boundary of "session restore where safe".
 */
export function deserialise(
  json: string,
  freshPaneId: (savedPaneId: string) => string | null,
): PaneNode | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  return fromShape(parsed, freshPaneId);
}

/**
 * Build a tree from a value shaped like one, remapping pane ids.
 *
 * {@link deserialise} without the JSON, and separate from it because the parse and the
 * build fail for different reasons: a string that is not JSON and a value that is not a
 * tree are two answers, and one function returning null for both hides which happened
 * from anyone reading it.
 *
 * The input is unknown and anything it does not understand becomes null rather than a
 * half-built tree; every leaf goes through the caller's factory, which returns the pane
 * id this tree should hold or null to leave the pane out; and `normalise` runs on the
 * way up, so this cannot produce the single-child split or the same-direction nesting
 * the rest of this module's operations are careful never to leave behind. That is why
 * `normalise` is private and stays that way: every build from an outside shape goes
 * through here, and {@link deserialise} is this function's one caller.
 */
function fromShape(
  shape: unknown,
  freshPaneId: (savedPaneId: string) => string | null,
): PaneNode | null {
  const rebuild = (node: unknown): PaneNode | null => {
    if (!node || typeof node !== "object") return null;
    const n = node as Record<string, unknown>;

    if (n.type === "leaf" && typeof n.paneId === "string") {
      const id = freshPaneId(n.paneId);
      return id ? leaf(id) : null;
    }

    if (n.type === "split" && Array.isArray(n.children)) {
      const direction: SplitDirection = n.direction === "column" ? "column" : "row";
      const rawSizes = Array.isArray(n.sizes) ? (n.sizes as number[]) : [];
      const children: PaneNode[] = [];
      const sizes: number[] = [];
      let front: string | undefined;

      n.children.forEach((child, index) => {
        const built = rebuild(child);
        if (built) {
          // Under the id it has now.
          if (typeof n.front === "string" && built.type === "leaf" && (child as Leaf).paneId === n.front) {
            front = built.paneId;
          }
          children.push(built);
          // A share that is missing or not a number is NaN here, which `rebalance` answers
          // by laying the whole split out equally, as it does a negative or infinite one.
          sizes.push(typeof rawSizes[index] === "number" ? rawSizes[index]! : NaN);
        }
      });

      if (children.length === 0) return null;
      const tabs = typeof n.front === "string" && children.every((child) => child.type === "leaf");
      const columns =
        !tabs && direction === "row" && Number.isFinite(n.columns) ? columnWidth(n.columns as number) : undefined;
      return normalise({
        type: "split",
        id: nextId("split"),
        direction,
        children,
        sizes,
        ...(tabs ? { front: front ?? (children[0] as Leaf).paneId } : {}),
        ...(columns !== undefined ? { columns } : {}),
      });
    }

    return null;
  };

  return rebuild(shape);
}
