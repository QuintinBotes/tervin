/** Hint mode's labels and what typing them picks out (#565). */

import { describe, expect, it } from "vitest";
import { hintLabels, hintTargets, resolveHint } from "./hints";

describe("hint labels", () => {
  it("are_single_letters_while_they_fit_and_never_the_start_of_another_label", () => {
    expect(hintLabels(3)).toEqual(["a", "s", "d"]);
    const many = hintLabels(30);
    expect(many.every((label) => label.length === 2)).toBe(true);
    expect(new Set(many).size).toBe(30);
  });
});

describe("hint targets", () => {
  it("label_each_link_path_and_hash_in_screen_order", () => {
    const targets = hintTargets([
      { row: 4, text: "see https://example.com/x and src/main.rs:42" },
      { row: 5, text: "commit 3f9a2c1d" },
    ]);
    expect(targets.map((t) => [t.label, t.row, t.match.kind])).toEqual([
      ["a", 4, "url"],
      ["s", 4, "file"],
      ["d", 5, "commit"],
    ]);
    expect(resolveHint(targets, "s")).toMatchObject({ kind: "target", target: { row: 4 } });
    expect(resolveHint(targets, "q")).toEqual({ kind: "none" });
  });
});
