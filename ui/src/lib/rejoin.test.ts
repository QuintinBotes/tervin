import { describe, expect, it } from "vitest";
import { rejoin } from "./rejoin";

const width = (s: string) => [...s].reduce((n, c) => n + (c > "\u2fff" ? 2 : 1), 0);
const at10 = (lines: string[], lead = 0) => rejoin(lines, 10, width, lead);

describe("lines a program broke at the edge", () => {
  it("joins_a_line_that_fills_the_width_to_the_text_that_goes_on_after_it", () => {
    expect(at10(["https://ex", "ample.com/", "abc", "next"])).toEqual({
      text: "https://example.com/abc\nnext",
      joined: 2,
    });
  });

  it("counts_cells_and_the_column_a_selection_began_at", () => {
    expect(at10(["日本語日本", "go"]).joined).toBe(1);
    expect(at10(["456789", "0"], 4)).toEqual({ text: "4567890", joined: 1 });
    // Only the first line has a lead.
    expect(at10(["a", "456789", "0"], 4).joined).toBe(0);
  });

  it.each([
    ["a line short of the edge", ["123456789", "0"]],
    ["a line longer than the width, which the terminal wrapped", ["12345678901234567890", "x"]],
    ["an indented next line", ["1234567890", " x"]],
    ["an empty next line", ["1234567890", ""]],
    ["the last line", ["x", "1234567890"]],
    ["a rule", ["----------", "x"]],
    ["a drawn rule", ["──────────", "x"]],
    ["the edge of a box", ["│ 123456 │", "│ x      │"]],
    ["a table's row", ["| a | bc |", "| d | e  |"]],
  ])("leaves_%s_as_it_is", (_what, lines) => {
    expect(at10(lines)).toEqual({ text: lines.join("\n"), joined: 0 });
  });
});
