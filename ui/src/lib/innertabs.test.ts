import { describe, expect, it } from "vitest";
// First: it and the modules it is built with import each other.
import "./store";
import { insteadOf } from "./innertabs";
import {
  addInnerTab,
  arrange,
  ARRANGE_PRESETS,
  brought,
  closePane,
  COLUMN_WIDTH,
  deserialise,
  detachPane,
  heir,
  innerTabs,
  joined,
  joinInnerTabs,
  leaf,
  listPanes,
  movePane,
  neighbour,
  paneRects,
  panesInSight,
  resizeToward,
  serialise,
  splitPane,
  swapPanes,
  type PaneNode,
} from "./panes";

/** `[b* c]` is a split with tabs and `b` in front; `{a | b}` is columns. */
function shape(node: PaneNode): string {
  if (node.type === "leaf") return node.paneId;
  if (node.front !== undefined) {
    return `[${listPanes(node).map((id) => (id === node.front ? `${id}*` : id)).join(" ")}]`;
  }
  const inside = node.children.map(shape).join(node.direction === "row" ? " | " : " / ");
  return node.columns === undefined ? `(${inside})` : `{${inside}}`;
}

/** `a | [b c*]` */
const tabbed = () => addInnerTab(splitPane(leaf("a"), "a", "row", "b"), "b", "c");
/** What a Tervin from before #1030 keeps of a node: the fields it knows. */
const older = (text: string) =>
  deserialise(JSON.stringify(JSON.parse(text), (key, value) => (key === "front" || key === "columns" ? undefined : value)), (id) => id)!;

describe("tabs in one split", () => {
  it("a_new_one_stands_in_front_after_the_pane_it_was_opened_from", () => {
    expect(shape(tabbed())).toBe("(a | [b c*])");
    expect(shape(addInnerTab(tabbed(), "b", "d"))).toBe("(a | [b d* c])");
    expect(innerTabs(tabbed(), "b")).toEqual(["b", "c"]);
    expect(innerTabs(tabbed(), "a")).toBeNull();
  });

  it("splitting_one_opens_beside_all_of_them", () => {
    expect(shape(splitPane(tabbed(), "c", "row", "d"))).toBe("(a | [b c*] | d)");
    expect(shape(splitPane(tabbed(), "c", "column", "d"))).toBe("(a | ([b c*] / d))");
  });

  it("closing_leaves_a_plain_pane_and_the_keyboard_stays_in_the_split", () => {
    expect(heir(tabbed(), "c")).toBe("b");
    expect(heir(tabbed(), "b")).toBe("c");
    expect(heir(tabbed(), "a")).toBe("b");
    expect(shape(closePane(tabbed(), "c")!)).toBe("(a | b)");
    expect(shape(closePane(addInnerTab(tabbed(), "c", "d"), "d")!)).toBe("(a | [b* c])");
  });

  it("join_and_leave_undo_each_other_and_a_swap_keeps_who_is_in_front", () => {
    const three = splitPane(splitPane(leaf("a"), "a", "row", "b"), "b", "column", "c");
    expect(shape(joinInnerTabs(three, "c"))).toBe("(a | [b c*])");
    expect(shape(joinInnerTabs(three, "a"))).toBe("([b a*] / c)");
    expect(joinInnerTabs(leaf("a"), "a")).toEqual(expect.objectContaining({ paneId: "a" }));
    expect(shape(movePane(tabbed(), "c", "b", "right"))).toBe("(a | b | c)");
    expect(shape(swapPanes(tabbed(), "a", "c"))).toBe("(c | [b a*])");
    expect(shape(swapPanes(tabbed(), "b", "c"))).toBe("(a | [c* b])");
    expect(shape(detachPane(tabbed(), "b")!.remaining!)).toBe("(a | c)");
    expect(shape(joined(tabbed(), leaf("d"), "row"))).toBe("(a | [b c*] | d)");
  });

  it("only_the_one_in_front_has_a_place_so_nothing_goes_to_one_behind_by_direction", () => {
    expect(paneRects(tabbed()).map((r) => r.paneId)).toEqual(["a", "c"]);
    expect(neighbour(paneRects(tabbed()), "a", "right")).toBe("c");
    expect(paneRects(brought(tabbed(), "b")).map((r) => r.paneId)).toEqual(["a", "b"]);
    const tree = tabbed();
    expect(brought(tree, "a")).toBe(tree);
    expect(brought(tree, "c")).toBe(tree);
  });

  it("an_arrangement_moves_them_as_one_and_loses_no_pane", () => {
    for (const { id } of ARRANGE_PRESETS) {
      const made = arrange(splitPane(tabbed(), "a", "column", "d"), id, "c");
      expect(listPanes(made).sort()).toEqual(["a", "b", "c", "d"]);
      expect(shape(made)).toContain("[b c*]");
    }
  });
});

describe("columns that scroll", () => {
  const columns = () => arrange(splitPane(splitPane(leaf("a"), "a", "row", "b"), "b", "column", "c"), "columns", "a");

  it("a_row_keeps_what_is_stacked_in_each_and_a_split_to_the_right_is_one_more", () => {
    expect(shape(columns())).toBe("{a | (b / c)}");
    expect(columns()).toMatchObject({ columns: COLUMN_WIDTH });
    expect(shape(splitPane(columns(), "a", "row", "d"))).toBe("{a | d | (b / c)}");
    expect(shape(joined(columns(), leaf("d"), "row"))).toBe("{a | (b / c) | d}");
    expect(shape(arrange(columns(), "side-by-side", "a"))).toBe("(a | b | c)");
  });

  it("the_resize_chord_changes_the_one_width_and_a_file_cannot_make_it_absurd", () => {
    const wider = resizeToward(columns(), "c", "right") as { columns: number };
    expect(wider.columns).toBeGreaterThan(COLUMN_WIDTH);
    expect(shape(wider as unknown as PaneNode)).toBe("{a | (b / c)}");
    for (const [bad, want] of [[1, 240], [1e9, 4000], ["660", undefined], [null, undefined]]) {
      const read = deserialise(JSON.stringify({ ...columns(), columns: bad }), (id) => id) as { columns?: number };
      expect(read.columns).toBe(want);
    }
  });

  it("a_column_scrolled_away_is_out_of_sight_and_the_keyboard_goes_to_the_one_that_shows_most", () => {
    const row = arrange(splitPane(splitPane(leaf("a"), "a", "row", "b"), "b", "row", "c"), "columns", "a");
    const at = (left: number) => ({ left, width: 0.6 });
    const seen = (left: number) => panesInSight(row, { [row.id]: at(left) });
    expect(seen(0)).toEqual(["a", "b"]);
    expect(seen(0.55)).toEqual(["b", "c"]);
    expect(insteadOf(row, "a", at(0.55))).toBe("b");
    expect(insteadOf(row, "b", at(0.55))).toBeNull();
    // Never scrolled: every column has its share, which is their order.
    expect(panesInSight(row)).toEqual(["a", "b", "c"]);
    const rects = paneRects(row, { [row.id]: at(0.3) });
    expect(rects.every((r) => r.x >= 0 && r.x + r.w <= 1 + 1e-9)).toBe(true);
  });
});

describe("a saved tree", () => {
  const both = () => arrange(tabbed(), "columns", "a");

  it("comes_back_under_new_ids_with_the_same_pane_in_front", () => {
    const read = deserialise(serialise(both()), (id) => `new-${id}`)!;
    expect(shape(read)).toBe("{new-a | [new-b new-c*]}");
    // The one in front did not come back.
    expect(shape(deserialise(serialise(addInnerTab(tabbed(), "b", "d")), (id) => (id === "d" ? null : id))!)).toBe("(a | [b* c])");
  });

  it("is_read_by_a_tervin_from_before_as_the_same_panes_beside_each_other", () => {
    expect(shape(older(serialise(both())))).toBe("(a | b | c)");
  });

  it("with_tabs_that_hold_a_split_is_read_as_a_split_and_loses_nothing", () => {
    const odd = { type: "split", direction: "row", sizes: [0.5, 0.5], front: "a", children: [leaf("a"), splitPane(leaf("b"), "b", "column", "c")] };
    expect(shape(deserialise(JSON.stringify(odd), (id) => id)!)).toBe("(a | (b / c))");
  });
});
