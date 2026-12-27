import { describe, expect, it } from "vitest";
import { byLastUsed, movedTogether, pinnedFirst, rangeTo, toggled } from "./taborder";

const strip = (ids: string, pinned = "") =>
  ids.split("").map((id) => ({ id, ...(pinned.includes(id) ? { pinned: true } : {}) }));
const ids = (tabs: { id: string }[]) => tabs.map((t) => t.id).join("");

describe("the order of tabs", () => {
  it("a_pinned_tab_stands_before_every_other_and_neither_half_is_shuffled", () => {
    expect(ids(pinnedFirst(strip("abcd", "bd")))).toBe("bdac");
  });

  it("several_tabs_move_as_one_block_and_never_past_a_pin", () => {
    expect(ids(movedTogether(strip("abcde"), ["b", "d"], 0))).toBe("bdace");
    expect(ids(movedTogether(strip("abcde"), ["b", "d"], 5))).toBe("acebd");
    expect(ids(movedTogether(strip("abcde"), ["a", "b"], 3))).toBe("cabde");
    expect(ids(movedTogether(strip("abcde", "a"), ["c", "d"], 0))).toBe("acdbe");
  });

  it("lists_a_tab_nobody_has_looked_at_after_the_ones_somebody_has", () => {
    expect(byLastUsed(["c", "gone", "a"], ["a", "b", "c", "d"])).toEqual(["c", "a", "b", "d"]);
  });

  it("picks_the_tab_in_front_with_the_first_one_clicked", () => {
    expect(toggled([], "a", "c")).toEqual(["a", "c"]);
    expect(toggled(["a", "c"], "a", "a")).toEqual(["c"]);
    expect(rangeTo(["a", "b", "c", "d"], "c", "a")).toEqual(["a", "b", "c"]);
    // The one in front is not in a filtered list, so there is no range to it.
    expect(rangeTo(["a", "b", "c"], "x", "c")).toEqual(["c"]);
  });
});
