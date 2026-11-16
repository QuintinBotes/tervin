import { describe, expect, it } from "vitest";
import {
  ARRANGE_PRESETS,
  arrange,
  closePane,
  detachPane,
  deserialise,
  dividerPosition,
  evenSizes,
  leaf,
  listPanes,
  movePane,
  neighbour,
  nextPane,
  paneCount,
  paneRects,
  prevPane,
  RESIZE_STEP,
  resizeSplit,
  resizeToward,
  serialise,
  setDividerPosition,
  splitPane,
  swapPanes,
  type PaneNode,
} from "./panes";

/** Render the tree's shape as a string, for readable assertions. */
function shape(node: PaneNode): string {
  if (node.type === "leaf") return node.paneId;
  const sep = node.direction === "row" ? " | " : " / ";
  return `(${node.children.map(shape).join(sep)})`;
}

/** Every split's sizes must sum to 1, or the layout drifts as panes change. */
function assertSizesSumToOne(node: PaneNode) {
  if (node.type === "leaf") return;
  const total = node.sizes.reduce((a, b) => a + b, 0);
  expect(total).toBeCloseTo(1, 6);
  expect(node.sizes).toHaveLength(node.children.length);
  node.children.forEach(assertSizesSumToOne);
}

/**
 * A split wrapping one child is invisible on screen and breaks dragging, so it is the
 * failure `normalise` exists for — and `shape` renders it as `(a)`, which is easy to read
 * past. Checked as structure rather than as a string.
 */
function assertNoLoneSplit(node: PaneNode) {
  if (node.type === "leaf") return;
  expect(node.children.length).toBeGreaterThan(1);
  node.children.forEach(assertNoLoneSplit);
}

describe("splitting", () => {
  it("splits a single pane in two", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(shape(tree)).toBe("(a | b)");
    assertSizesSumToOne(tree);
  });

  it("supports mixed horizontal and vertical splits", () => {
    // The case a flat list cannot express: a beside a stacked pair.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(shape(tree)).toBe("(a | (b / c))");
    assertSizesSumToOne(tree);
  });

  it("adds a sibling instead of nesting when the direction matches", () => {
    // Three side-by-side panes should share one row of dividers.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    expect(shape(tree)).toBe("(a | b | c)");
    if (tree.type !== "split") throw new Error("expected a split");
    expect(tree.children).toHaveLength(3);
    assertSizesSumToOne(tree);
  });

  it("splitting an unknown pane leaves the tree untouched", () => {
    const tree = splitPane(leaf("a"), "nope", "row", "b");
    expect(shape(tree)).toBe("a");
  });

  it("keeps the split proportional to the pane it replaced", () => {
    // Splitting the small half of an uneven split must not enlarge it.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = resizeSplit(tree, (tree as never as { id: string }).id, 0, -0.25);
    if (tree.type !== "split") throw new Error("expected a split");
    const before = tree.sizes[0]!;
    const after = splitPane(tree, "a", "column", "c");
    if (after.type !== "split") throw new Error("expected a split");
    expect(after.sizes[0]).toBeCloseTo(before, 6);
  });
});

describe("closing", () => {
  it("collapses the parent split when one child remains", () => {
    // Otherwise an invisible single-child split accumulates and breaks dragging.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    const closed = closePane(tree, "b")!;
    expect(shape(closed)).toBe("a");
    expect(closed.type).toBe("leaf");
  });

  it("returns null when the last pane closes", () => {
    expect(closePane(leaf("a"), "a")).toBeNull();
  });

  it("keeps the rest of the layout when closing a middle pane", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    const closed = closePane(tree, "b")!;
    expect(shape(closed)).toBe("(a | c)");
    assertSizesSumToOne(closed);
  });

  it("redistributes the closed pane's space", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    const closed = closePane(tree, "c")!;
    assertSizesSumToOne(closed);
  });

  it("collapses nested splits correctly", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(shape(tree)).toBe("(a | (b / c))");

    const closed = closePane(tree, "c")!;
    expect(shape(closed)).toBe("(a | b)");
    assertSizesSumToOne(closed);
  });

  it("closing an unknown pane changes nothing", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(shape(closePane(tree, "zzz")!)).toBe("(a | b)");
  });
});

describe("detaching", () => {
  it("hands back the pane and normalises the layout it left", () => {
    // The spec's case: a pane out of the stacked half of `a | (b / c)`. The column that
    // held it has one child left and must collapse, or the tab that stays keeps a split
    // nothing can be dragged in.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(shape(tree)).toBe("(a | (b / c))");

    const moved = detachPane(tree, "b")!;

    expect(shape(moved.remaining!)).toBe("(a | c)");
    assertNoLoneSplit(moved.remaining!);
    assertSizesSumToOne(moved.remaining!);
    // One pane arrives, not a split carrying the shape it came out of.
    expect(moved.detached.type).toBe("leaf");
    expect(listPanes(moved.detached)).toEqual(["b"]);
  });

  it("hands back the node that was in the tree, not a rebuilt one", () => {
    // The pane is moving, not closing and reopening: nothing about it changed, so the
    // value handed back is the one that was removed. It is also what makes the operation
    // unable to produce a pane the tree never held.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    // `a | (b / c)`: the column is the second child and `c` is its second.
    if (tree.type !== "split") throw new Error("expected a split");
    const column = tree.children[1]!;
    if (column.type !== "split") throw new Error("expected a column");
    const leafForC = column.children[1]!;
    expect(leafForC).toMatchObject({ type: "leaf", paneId: "c" });

    expect(detachPane(tree, "c")!.detached).toBe(leafForC);
  });

  it("leaves the tree it was given untouched", () => {
    // The store keeps the pre-detach tree to mark the panes whose components are about
    // to be rebuilt, and reads it after the state change. A mutating detach would have
    // it marking the tree it produced.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");

    detachPane(tree, "b");

    expect(shape(tree)).toBe("(a | b | c)");
    expect(listPanes(tree)).toEqual(["a", "b", "c"]);
  });

  it("redistributes the detached pane's space across the panes that stay", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    const moved = detachPane(tree, "a")!;
    expect(shape(moved.remaining!)).toBe("(b | c)");
    assertSizesSumToOne(moved.remaining!);
  });

  it("reports an empty tree when the pane was the only one in it", () => {
    // The tree-level truth. The store refuses this case higher up for a different
    // reason — the tab would come back under a new id, having lost its name and its
    // place in the strip — but a tree with nothing left in it is `null`, as it is for
    // a close.
    const moved = detachPane(leaf("a"), "a")!;
    expect(moved.remaining).toBeNull();
    expect(listPanes(moved.detached)).toEqual(["a"]);
  });

  it("declines a pane the tree does not contain", () => {
    // There is no leaf to hand back. Inventing one would put a pane into a tab that
    // never held it, and the caller would have no way to tell.
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(detachPane(tree, "zzz")).toBeNull();
  });
});

describe("focus order", () => {
  it("cycles left to right, depth first", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(listPanes(tree)).toEqual(["a", "b", "c"]);
  });

  it("wraps at both ends", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    expect(nextPane(tree, "c")).toBe("a");
    expect(prevPane(tree, "a")).toBe("c");
    expect(nextPane(tree, "a")).toBe("b");
  });

  it("falls back sensibly for an unknown pane", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(nextPane(tree, "gone")).toBe("a");
    expect(prevPane(tree, "gone")).toBe("b");
  });
});

describe("swapping", () => {
  it("exchanges two panes without changing the layout", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    const swapped = swapPanes(tree, "a", "c");
    expect(shape(swapped)).toBe("(c | (b / a))");
  });

  it("swapping a pane with itself is a no-op", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(shape(swapPanes(tree, "a", "a"))).toBe("(a | b)");
  });
});

describe("resizing", () => {
  it("moves a divider between two neighbours", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const resized = resizeSplit(tree, tree.id, 0, 0.2);
    if (resized.type !== "split") throw new Error("expected a split");
    expect(resized.sizes[0]).toBeCloseTo(0.7, 6);
    expect(resized.sizes[1]).toBeCloseTo(0.3, 6);
    assertSizesSumToOne(resized);
  });

  it("never collapses a pane to nothing", () => {
    // Recovering from a zero-width pane means closing it, which loses the session.
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const resized = resizeSplit(tree, tree.id, 0, -10);
    if (resized.type !== "split") throw new Error("expected a split");
    expect(resized.sizes[0]).toBeGreaterThan(0.05);
    expect(resized.sizes[1]).toBeLessThan(0.95);
    assertSizesSumToOne(resized);
  });

  it("ignores a resize of an unknown split", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(shape(resizeSplit(tree, "no-such-split", 0, 0.3))).toBe("(a | b)");
  });

  it("evens out every split", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    if (tree.type !== "split") throw new Error("expected a split");
    const even = evenSizes(resizeSplit(tree, tree.id, 0, 0.3));
    if (even.type !== "split") throw new Error("expected a split");
    even.sizes.forEach((s) => expect(s).toBeCloseTo(1 / 3, 6));
  });
});

describe("dragging a divider", () => {
  /**
   * An even three-way split.
   *
   * Splitting `b` gives it half of its own share, not a third of the whole — sizes
   * come out `[0.5, 0.25, 0.25]` — so these tests even them first and say so, rather
   * than carrying that asymmetry through every expectation.
   */
  function threeEven(): PaneNode {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    return evenSizes(tree);
  }

  /** The pointer positions a drag passes through, applied the way a drag applies them. */
  function drag(tree: PaneNode, splitId: string, dividerIndex: number, path: number[]): PaneNode {
    return path.reduce(
      (node, position) => setDividerPosition(node, splitId, dividerIndex, position),
      tree,
    );
  }

  it("puts the divider where the pointer is", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const moved = setDividerPosition(tree, tree.id, 0, 0.3);
    if (moved.type !== "split") throw new Error("expected a split");
    expect(moved.sizes[0]).toBeCloseTo(0.3, 6);
    expect(moved.sizes[1]).toBeCloseTo(0.7, 6);
    assertSizesSumToOne(moved);
  });

  it("reports where a divider currently is", () => {
    const tree = threeEven();
    if (tree.type !== "split") throw new Error("expected a split");
    // Three even children: the boundaries are at a third and two thirds.
    expect(dividerPosition(tree, 0)).toBeCloseTo(1 / 3, 6);
    expect(dividerPosition(tree, 1)).toBeCloseTo(2 / 3, 6);
    expect(dividerPosition(tree, 2)).toBeNull();
    expect(dividerPosition(leaf("a"), 0)).toBeNull();
  });

  it("a drag that reaches the stop and comes back follows the pointer again", () => {
    // The reported defect, as the sequence that produced it: drag the divider hard
    // into the left stop, then bring the pointer back to where it started.
    //
    // The old drag sent increments and the clamp swallowed the travel spent past the
    // stop — 0.5 -> 0.02 was applied as -0.48 and kept only -0.42, so coming back
    // +0.48 finished at 0.56 with the pointer at 0.5. Every further move stayed 0.06
    // out. Absolute positions cannot carry that error between frames.
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");

    const dragged = drag(tree, tree.id, 0, [0.5, 0.35, 0.12, 0.02, 0.15, 0.35, 0.5]);
    if (dragged.type !== "split") throw new Error("expected a split");
    expect(dragged.sizes[0]).toBeCloseTo(0.5, 6);
    assertSizesSumToOne(dragged);
  });

  it("never collapses a pane however far past the stop the pointer goes", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const dragged = drag(tree, tree.id, 0, [0.5, 0, -5, -100]);
    if (dragged.type !== "split") throw new Error("expected a split");
    expect(dragged.sizes[0]).toBeCloseTo(0.08, 6);
    expect(dragged.sizes[1]).toBeCloseTo(0.92, 6);
    assertSizesSumToOne(dragged);
  });

  it("moves only the pair either side of the divider", () => {
    // Dragging the first of two dividers must leave the third pane where the user put
    // it, or resizing one boundary silently rearranges the whole split.
    const tree = threeEven();
    if (tree.type !== "split") throw new Error("expected a split");
    const last = tree.sizes[2]!;

    const moved = setDividerPosition(tree, tree.id, 0, 0.2);
    if (moved.type !== "split") throw new Error("expected a split");
    expect(moved.sizes[0]).toBeCloseTo(0.2, 6);
    expect(moved.sizes[1]).toBeCloseTo(2 / 3 - 0.2, 6);
    expect(moved.sizes[2]).toBeCloseTo(last, 6);
    assertSizesSumToOne(moved);
  });

  it("measures the position against the whole split, not against the pair", () => {
    // The second divider of a three-way split sits at two thirds. A pointer asking for
    // 0.5 is asking for the boundary at half the split's width, which takes from the
    // middle pane and gives to the last one — not for half of the pair.
    const tree = threeEven();
    if (tree.type !== "split") throw new Error("expected a split");

    const moved = setDividerPosition(tree, tree.id, 1, 0.5);
    if (moved.type !== "split") throw new Error("expected a split");
    expect(dividerPosition(moved, 1)).toBeCloseTo(0.5, 6);
    expect(moved.sizes[0]).toBeCloseTo(1 / 3, 6);
    assertSizesSumToOne(moved);
  });

  it("ignores a drag on an unknown split or a divider that is not there", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    expect(shape(setDividerPosition(tree, "no-such-split", 0, 0.3))).toBe("(a | b)");
    const untouched = setDividerPosition(tree, tree.id, 7, 0.3);
    if (untouched.type !== "split") throw new Error("expected a split");
    expect(untouched.sizes[0]).toBeCloseTo(0.5, 6);
  });

  it("a keyboard nudge steps from wherever the divider is", () => {
    // The arrow keys keep their relative form, and land on the same clamp, because
    // "a step further than it is now" is an absolute position once the position is read.
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const nudged = resizeSplit(resizeSplit(tree, tree.id, 0, 0.02), tree.id, 0, 0.02);
    if (nudged.type !== "split") throw new Error("expected a split");
    expect(nudged.sizes[0]).toBeCloseTo(0.54, 6);
    assertSizesSumToOne(nudged);
  });
});

describe("structure", () => {
  it("counts panes", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(paneCount(tree)).toBe(3);
  });
});

describe("geometry", () => {
  /** `a | (b / c)`, uneven, so no answer below can fall out of a symmetric layout. */
  function besideStacked(): PaneNode {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    if (tree.type !== "split") throw new Error("expected a split");
    tree = setDividerPosition(tree, tree.id, 0, 0.3);
    const column = (tree as Extract<PaneNode, { type: "split" }>).children[1]!;
    return setDividerPosition(tree, column.id, 0, 0.6);
  }

  /** Three panes stacked at the given shares, beside `c` filling the right half. */
  function stackedBeside(shares: number[]): PaneNode {
    const names = ["a", "b", "d"].slice(0, shares.length);
    let tree = splitPane(leaf(names[0]!), names[0]!, "row", "c");
    for (let i = 1; i < names.length; i++) {
      tree = splitPane(tree, names[i - 1]!, "column", names[i]!);
    }
    if (tree.type !== "split") throw new Error("expected a split");
    const column = tree.children[0]!;
    if (column.type !== "split") throw new Error("expected the left half to be a column");
    return { ...tree, children: [{ ...column, sizes: shares }, tree.children[1]!] };
  }

  it("every_pane_has_a_rectangle_and_they_tile_the_unit_square_without_overlap", () => {
    // The tab is the unit square, and the panes are the whole of it: a gap would be a
    // place focus could never go, and an overlap two panes claiming one place.
    let tree = besideStacked();
    tree = splitPane(tree, "c", "row", "e");
    const rects = paneRects(tree);

    expect(rects.map((r) => r.paneId).sort()).toEqual(listPanes(tree).sort());
    const area = rects.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(area).toBeCloseTo(1, 9);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    for (const [i, p] of rects.entries()) {
      for (const q of rects.slice(i + 1)) {
        const wide = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        const tall = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
        expect(Math.max(0, wide) * Math.max(0, tall)).toBeCloseTo(0, 9);
      }
    }
    // And the shares are the ones the tree holds: `a` is the 30% the divider was put at.
    expect(rects.find((r) => r.paneId === "a")).toMatchObject({ x: 0, y: 0, h: 1 });
    expect(rects.find((r) => r.paneId === "a")!.w).toBeCloseTo(0.3, 9);
    expect(rects.find((r) => r.paneId === "b")!.h).toBeCloseTo(0.6, 9);
  });

  it("a_pane_hidden_by_a_zoom_still_has_its_rectangle", () => {
    // A zoom is the tab's, not the tree's, so the geometry does not change under one.
    // That is the reason it is read from the fractions: a measured box for a pane behind
    // a zoom is `display: none` and measures zero, and a neighbour computed from zeros
    // would be no neighbour at all.
    const rects = paneRects(besideStacked());
    expect(rects).toHaveLength(3);
    for (const r of rects) {
      expect(r.w).toBeGreaterThan(0);
      expect(r.h).toBeGreaterThan(0);
    }
  });

  it("the_neighbour_to_the_left_is_the_adjacent_pane_that_overlaps_it", () => {
    const rects = paneRects(besideStacked());
    expect(neighbour(rects, "b", "left")).toBe("a");
    expect(neighbour(rects, "c", "left")).toBe("a");
    expect(neighbour(rects, "b", "down")).toBe("c");
    expect(neighbour(rects, "c", "up")).toBe("b");
  });

  it("with_two_neighbours_the_one_crossing_the_centre_line_wins", () => {
    // `b` is the smallest of the three to `c`'s left and the only one its centre line
    // crosses, so overlap alone would choose `a` or `d` and land somewhere the eye was
    // not looking.
    const rects = paneRects(stackedBeside([0.4, 0.2, 0.4]));
    expect(neighbour(rects, "c", "left")).toBe("b");
  });

  it("there_is_no_neighbour_past_the_edge_of_the_tab", () => {
    const rects = paneRects(besideStacked());
    expect(neighbour(rects, "a", "left")).toBeNull();
    expect(neighbour(rects, "a", "up")).toBeNull();
    expect(neighbour(rects, "a", "down")).toBeNull();
    expect(neighbour(rects, "b", "right")).toBeNull();
    expect(neighbour(rects, "c", "down")).toBeNull();
    expect(neighbour(paneRects(leaf("a")), "a", "right")).toBeNull();
    // A pane the tab does not hold has no edge to look past.
    expect(neighbour(rects, "zzz", "left")).toBeNull();
  });

  it("equal_overlaps_resolve_to_the_top_left_pane_every_time", () => {
    // `c`'s centre line is exactly the boundary between `a` and `b`, which overlap it
    // equally. The answer must not depend on the order the rectangles arrive in.
    const rects = paneRects(stackedBeside([0.5, 0.5]));
    expect(neighbour(rects, "c", "left")).toBe("a");
    expect(neighbour([...rects].reverse(), "c", "left")).toBe("a");

    let stacked = splitPane(leaf("a"), "a", "column", "c");
    stacked = splitPane(stacked, "a", "row", "b");
    const across = paneRects(stacked);
    expect(neighbour(across, "c", "up")).toBe("a");
    expect(neighbour([...across].reverse(), "c", "up")).toBe("a");
  });
});

describe("resizing by direction", () => {
  /** `a | b | c` at even shares, so every change below is read against a third. */
  function threeAcross(): Extract<PaneNode, { type: "split" }> {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");
    tree = evenSizes(tree);
    if (tree.type !== "split") throw new Error("expected a split");
    return tree;
  }

  function sizes(node: PaneNode): number[] {
    if (node.type !== "split") throw new Error("expected a split");
    return node.sizes;
  }

  it("resize_right_moves_the_divider_on_the_panes_far_side_to_the_right", () => {
    // `b`'s right edge goes right: `b` grows into `c`, and `a`, on the other side of the
    // divider that did not move, keeps its share.
    const [a, b, c] = sizes(resizeToward(threeAcross(), "b", "right"));
    expect(a).toBeCloseTo(1 / 3, 9);
    expect(b).toBeCloseTo(1 / 3 + RESIZE_STEP, 9);
    expect(c).toBeCloseTo(1 / 3 - RESIZE_STEP, 9);
  });

  it("resize_right_on_the_rightmost_pane_moves_its_near_divider_to_the_right", () => {
    // `c` has no right edge to move, so the divider on its left moves instead, and still
    // the way the arrow points: the key names where the divider goes, not which pane grows.
    const [a, b, c] = sizes(resizeToward(threeAcross(), "c", "right"));
    expect(a).toBeCloseTo(1 / 3, 9);
    expect(b).toBeCloseTo(1 / 3 + RESIZE_STEP, 9);
    expect(c).toBeCloseTo(1 / 3 - RESIZE_STEP, 9);
    // And the mirror: the leftmost pane's left has no divider either.
    const [a2, b2] = sizes(resizeToward(threeAcross(), "a", "left"));
    expect(a2).toBeCloseTo(1 / 3 - RESIZE_STEP, 9);
    expect(b2).toBeCloseTo(1 / 3 + RESIZE_STEP, 9);
  });

  it("resize_with_no_split_on_that_axis_changes_nothing", () => {
    // Up and down in a row of panes: nothing divides them that way.
    // The same value back, not an equal one, so a caller can tell nothing happened.
    const tree = threeAcross();
    expect(resizeToward(tree, "b", "up")).toBe(tree);
    expect(resizeToward(tree, "b", "down")).toBe(tree);
    const single = leaf("a");
    expect(resizeToward(single, "a", "right")).toBe(single);
    // A pane the tree does not hold has nothing to resize.
    expect(resizeToward(tree, "zzz", "right")).toBe(tree);
  });

  it("resize_by_direction_is_clamped_as_a_drag_is", () => {
    // Fifty presses is a whole extent's worth of steps, and `c` still keeps the 8% a drag
    // cannot take from it: one clamp for the pointer and the key.
    let tree: PaneNode = splitPane(leaf("a"), "a", "row", "b");
    for (let i = 0; i < 50; i++) tree = resizeToward(tree, "a", "right");
    const [a, b] = sizes(tree);
    expect(b).toBeCloseTo(0.08, 9);
    expect(a).toBeCloseTo(0.92, 9);
    assertSizesSumToOne(tree);
  });

  it("finds_the_nearest_split_along_the_axis_through_one_running_the_other_way", () => {
    // `a | (b / c)`, `c` focused. Its own parent is the column, which cannot move a
    // left-right divider; the row above it can, and does.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    const [a, column] = sizes(resizeToward(tree, "c", "left"));
    expect(a).toBeCloseTo(0.5 - RESIZE_STEP, 9);
    expect(column).toBeCloseTo(0.5 + RESIZE_STEP, 9);
    // And the column's own divider answers up and down.
    const resized = resizeToward(tree, "c", "up");
    if (resized.type !== "split") throw new Error("expected a split");
    const [b, c] = sizes(resized.children[1]!);
    expect(b).toBeCloseTo(0.5 - RESIZE_STEP, 9);
    expect(c).toBeCloseTo(0.5 + RESIZE_STEP, 9);
  });

  it("even_out_gives_every_split_equal_shares", () => {
    // `a | (b / c / d)`, every divider dragged somewhere uneven first.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    tree = splitPane(tree, "c", "column", "d");
    for (let i = 0; i < 7; i++) tree = resizeToward(tree, "a", "right");
    for (let i = 0; i < 4; i++) tree = resizeToward(tree, "b", "down");
    const even = evenSizes(tree);
    const [left, right] = sizes(even);
    expect(left).toBeCloseTo(0.5, 9);
    expect(right).toBeCloseTo(0.5, 9);
    if (even.type !== "split") throw new Error("expected a split");
    for (const share of sizes(even.children[1]!)) expect(share).toBeCloseTo(1 / 3, 9);
    // The panes and their order are what they were: evening out is sizes only.
    expect(listPanes(even)).toEqual(listPanes(tree));
  });
});

describe("arranging", () => {
  /** `n` panes made the way a person makes them: alternate splits right and down. */
  function made(n: number): PaneNode {
    let tree = leaf("p1");
    for (let i = 2; i <= n; i++) {
      tree = splitPane(tree, `p${i - 1}`, i % 2 === 0 ? "row" : "column", `p${i}`);
    }
    return tree;
  }

  function shares(node: PaneNode): number[] {
    if (node.type !== "split") throw new Error("expected a split");
    return node.sizes;
  }

  it("side_by_side_is_one_row_of_equal_shares", () => {
    const tree = arrange(made(3), "side-by-side", "p2");
    expect(shape(tree)).toBe("(p1 | p2 | p3)");
    for (const share of shares(tree)) expect(share).toBeCloseTo(1 / 3, 9);
    expect(shape(arrange(made(3), "stacked", "p2"))).toBe("(p1 / p2 / p3)");
  });

  it("grid_of_four_is_two_rows_of_two_in_focus_order", () => {
    const tree = arrange(made(4), "grid", "p1");
    expect(shape(tree)).toBe("((p1 | p2) / (p3 | p4))");
    expect(shares(tree)).toEqual([0.5, 0.5]);
    if (tree.type !== "split") throw new Error("expected a split");
    for (const row of tree.children) expect(shares(row)).toEqual([0.5, 0.5]);
  });

  it("grid_of_five_puts_the_remainder_in_the_last_row", () => {
    // Three columns because ceil(sqrt(5)) is 3, two rows of them, and the last row holds
    // the two left over at half each rather than leaving a hole where a third would be.
    const tree = arrange(made(5), "grid", "p1");
    expect(shape(tree)).toBe("((p1 | p2 | p3) / (p4 | p5))");
    if (tree.type !== "split") throw new Error("expected a split");
    expect(shares(tree.children[1]!)).toEqual([0.5, 0.5]);
  });

  it("main_and_stack_gives_the_focused_pane_the_left_half", () => {
    const tree = arrange(made(4), "main-and-stack", "p3");
    expect(shape(tree)).toBe("(p3 | (p1 / p2 / p4))");
    expect(shares(tree)).toEqual([0.5, 0.5]);
    // Two panes are a main and a stack of one.
    expect(shape(arrange(made(2), "main-and-stack", "p2"))).toBe("(p2 | p1)");
  });

  it("every_preset_keeps_exactly_the_panes_it_was_given", () => {
    // Two to nine, the range US5 names, through every preset: the same panes, each once,
    // and a tree `normalise` would leave as it is.
    for (let n = 2; n <= 9; n++) {
      const tree = made(n);
      for (const { id } of ARRANGE_PRESETS) {
        const arranged = arrange(tree, id, "p1");
        expect(listPanes(arranged).sort(), `${id} of ${n}`).toEqual(listPanes(tree).sort());
        assertSizesSumToOne(arranged);
        assertNoLoneSplit(arranged);
      }
    }
  });

  it("every_preset_leaves_one_pane_alone", () => {
    const single = leaf("p1");
    for (const { id } of ARRANGE_PRESETS) expect(arrange(single, id, "p1")).toBe(single);
  });
});

describe("moving a pane", () => {
  function threeAcross(): PaneNode {
    return splitPane(splitPane(leaf("a"), "a", "row", "b"), "b", "row", "c");
  }

  it("moving_left_swaps_with_the_left_neighbour", () => {
    // US5 AS3: `b` moved left in `a | b | c` is `b | a | c`. By direction a move is a swap
    // with the neighbour, so the layout keeps its shape and two panes trade places.
    const tree = threeAcross();
    const target = neighbour(paneRects(tree), "b", "left")!;
    expect(shape(movePane(tree, "b", target, "centre"))).toBe("(b | a | c)");
  });

  it("a_drop_on_an_edge_splits_the_target_on_that_side", () => {
    const tree = threeAcross();
    // Above `a`: `a`'s place becomes a column with `c` on top.
    expect(shape(movePane(tree, "c", "a", "top"))).toBe("((c / a) | b)");
    expect(shape(movePane(tree, "c", "a", "bottom"))).toBe("((a / c) | b)");
    // Beside it in the row's own direction joins the row rather than nesting one.
    expect(shape(movePane(tree, "c", "a", "left"))).toBe("(c | a | b)");
    const moved = movePane(tree, "a", "c", "right");
    expect(shape(moved)).toBe("(b | c | a)");
    assertSizesSumToOne(moved);
    assertNoLoneSplit(moved);
  });

  it("a_drop_on_the_centre_swaps", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");
    expect(shape(movePane(tree, "a", "c", "centre"))).toBe("(c | (b / a))");
  });

  it("a_pane_moved_onto_itself_changes_nothing", () => {
    const tree = threeAcross();
    for (const edge of ["left", "right", "top", "bottom", "centre"] as const) {
      expect(movePane(tree, "b", "b", edge)).toBe(tree);
    }
    // Nor onto a pane the tree does not hold, nor a pane it does not hold onto one it does.
    expect(movePane(tree, "b", "zzz", "left")).toBe(tree);
    expect(movePane(tree, "zzz", "b", "left")).toBe(tree);
  });
});

describe("session restore", () => {
  it("round-trips a layout with fresh pane ids", () => {
    // The shape survives a restart; the processes do not.
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "column", "c");

    const restored = deserialise(serialise(tree), (old) => `new-${old}`)!;
    expect(shape(restored)).toBe("(new-a | (new-b / new-c))");
    assertSizesSumToOne(restored);
  });

  it("preserves divider positions across a restart", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    if (tree.type !== "split") throw new Error("expected a split");
    const resized = resizeSplit(tree, tree.id, 0, 0.2);

    const restored = deserialise(serialise(resized), (old) => old)!;
    if (restored.type !== "split") throw new Error("expected a split");
    expect(restored.sizes[0]).toBeCloseTo(0.7, 6);
  });

  it("drops panes the caller declines to recreate", () => {
    let tree = splitPane(leaf("a"), "a", "row", "b");
    tree = splitPane(tree, "b", "row", "c");

    // A pane whose session cannot be restored is simply left out.
    const restored = deserialise(serialise(tree), (old) => (old === "b" ? null : old))!;
    expect(shape(restored)).toBe("(a | c)");
    assertSizesSumToOne(restored);
  });

  it("returns null when nothing can be restored", () => {
    const tree = splitPane(leaf("a"), "a", "row", "b");
    expect(deserialise(serialise(tree), () => null)).toBeNull();
  });

  it("rejects malformed input instead of throwing", () => {
    expect(deserialise("not json", (id) => id)).toBeNull();
    expect(deserialise('{"type":"nonsense"}', (id) => id)).toBeNull();
    expect(deserialise("null", (id) => id)).toBeNull();
  });

  it("repairs a saved tree with a single-child split", () => {
    // An older or hand-edited layout must not resurrect the invariant violation.
    const malformed = JSON.stringify({
      type: "split",
      id: "s1",
      direction: "row",
      sizes: [1],
      children: [{ type: "leaf", id: "l1", paneId: "a" }],
    });
    const restored = deserialise(malformed, (id) => id)!;
    expect(restored.type).toBe("leaf");
  });
});

/**
 * Every share a rebuilt tree holds is finite and strictly positive, and each split's sum to
 * one (spec 051 review round 2, finding 30 and (b)6).
 *
 * Finite positive inputs were not enough: `[1e308, 1e308]` summed to Infinity and divided
 * to `[0, 0]`, `[5e-324, 1e308]` divided to `[0, 1]`, and flattening a same-direction split
 * multiplies shares, which can underflow. Driven through `deserialise`, the path every
 * saved session and layout takes, because `normalise` is private.
 */
describe("a share is never zero, negative or infinite", () => {
  /** A two-leaf row split whose `sizes` are written as `sizes`, as a file writes them. */
  function two(sizes: string, first: string = '{"type":"leaf","paneId":"a"}'): string {
    return `{"type":"split","direction":"row","sizes":${sizes},"children":[${first},{"type":"leaf","paneId":"z"}]}`;
  }

  /** Every split's shares, depth first. */
  function shares(node: PaneNode): number[][] {
    return node.type === "leaf" ? [] : [node.sizes, ...node.children.flatMap(shares)];
  }

  /** The claim, for every split in the tree. */
  function assertUsable(node: PaneNode, input: string): void {
    const all = shares(node);
    expect(all.length, input).toBeGreaterThan(0);
    for (const sizes of all) {
      for (const share of sizes) {
        expect(Number.isFinite(share), `${input}: ${sizes}`).toBe(true);
        expect(share, `${input}: ${sizes}`).toBeGreaterThan(0);
      }
      expect(Math.abs(sizes.reduce((a, b) => a + b, 0) - 1), `${input}: ${sizes}`).toBeLessThan(1e-9);
    }
  }

  function rebuilt(json: string): PaneNode {
    const tree = deserialise(json, (id) => id);
    if (!tree) throw new Error(`${json} did not rebuild`);
    return tree;
  }

  it("two_shares_at_the_largest_double_keep_their_proportion_rather_than_dividing_to_zero", () => {
    const tree = rebuilt(two("[1e308,1e308]"));
    assertUsable(tree, "[1e308,1e308]");
    expect(tree.type === "split" && tree.sizes).toEqual([0.5, 0.5]);

    // Scaled, not merely rescued: unequal large shares keep their ratio.
    // (3e308 would be past `Number.MAX_VALUE` and parse as Infinity.)
    const uneven = rebuilt(two("[1e308,1.5e308]"));
    assertUsable(uneven, "[1e308,1.5e308]");
    expect(uneven.type === "split" && uneven.sizes[0]).toBeCloseTo(0.4, 12);
  });

  it("a_share_too_small_to_survive_division_lays_the_split_out_equally", () => {
    // 5e-324 against 1e308 is a fraction no double can hold. Equal shares are the fallback,
    // and they are asserted as the value, not only as "something positive".
    const tree = rebuilt(two("[5e-324,1e308]"));
    assertUsable(tree, "[5e-324,1e308]");
    expect(tree.type === "split" && tree.sizes).toEqual([0.5, 0.5]);
  });

  it("a_share_that_is_negative_zero_or_infinite_lays_the_split_out_equally", () => {
    // JSON cannot write a NaN; `1e400` is how a file writes Infinity.
    for (const sizes of ["[-1,2]", "[0,1]", "[1e400,1]", '["x",1]', "[]", "null"]) {
      const tree = rebuilt(two(sizes));
      assertUsable(tree, sizes);
      expect(tree.type === "split" && tree.sizes, sizes).toEqual([0.5, 0.5]);
    }
  });

  it("flattening_a_nested_split_cannot_underflow_a_share_to_zero", () => {
    // A same-direction split inside one whose own share is 1e-300: the products are 1e-600,
    // which is zero as a double.
    const inner = '{"type":"split","direction":"row","sizes":[1e-300,1],"children":[{"type":"leaf","paneId":"a"},{"type":"leaf","paneId":"b"}]}';
    const tree = rebuilt(two("[1e-300,1]", inner));
    expect(listPanes(tree)).toEqual(["a", "b", "z"]);
    assertUsable(tree, "nested [1e-300,1]");

    // Three levels, each multiplying the last.
    const deeper = two("[1e-200,1]", two("[1e-200,1]", inner).replace('"paneId":"z"', '"paneId":"y"'));
    const three = rebuilt(deeper);
    expect(listPanes(three)).toEqual(["a", "b", "y", "z"]);
    assertUsable(three, "three levels");
  });

  it("an_ordinary_tree_keeps_its_shares", () => {
    // The fix is for shares no person drags to; a split saved at 30/70 reopens at 30/70.
    const tree = rebuilt(two("[0.3,0.7]"));
    expect(tree.type === "split" && tree.sizes[0]).toBeCloseTo(0.3, 12);
    expect(tree.type === "split" && tree.sizes[1]).toBeCloseTo(0.7, 12);
    assertUsable(tree, "[0.3,0.7]");
  });
});
