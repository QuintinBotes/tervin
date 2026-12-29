/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from "vitest";
import { contrastRatio } from "../design/contrast";
import { cardInk, ensureContrast } from "./cardcontrast";
import type { CellRun } from "./wellc";

const run = (over: Partial<CellRun>): CellRun => ({
  text: "x",
  fg: null,
  bg: null,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  strike: false,
  ...over,
});

const root = document.documentElement.style;
afterEach(() => {
  root.removeProperty("--terminal-card");
  root.removeProperty("--terminal-foreground");
});

describe("the smallest contrast on a finished command's card", () => {
  it("moves_a_colour_until_it_reads_and_leaves_one_that_does", () => {
    expect(ensureContrast("#ffffff", "#000000", 4.5)).toBe("#ffffff");
    for (const [fg, bg] of [["#222222", "#090d16"], ["#eeeeee", "#ffffff"], ["#808080", "#808080"], ["#123", "#111"]]) {
      expect(contrastRatio(ensureContrast(fg!, bg!, 4.5), bg!)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("changes_nothing_at_the_default", () => {
    expect(cardInk(1)).toBeUndefined();
  });

  it("measures_a_run_against_the_card_or_its_own_background", () => {
    root.setProperty("--terminal-card", "#090d16");
    root.setProperty("--terminal-foreground", "#e5e8e5");
    const ink = cardInk(7)!;
    expect(contrastRatio(ink(run({ fg: "#222222" }))!, "#090d16")).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(ink(run({ fg: "#dddddd", bg: "#ffffff" }))!, "#ffffff")).toBeGreaterThanOrEqual(7);
    // The terminal's own ink already reads, so the run goes on naming none.
    expect(ink(run({}))).toBeNull();
    // Faint text is held to half, as xterm holds it.
    const faint = contrastRatio(ink(run({ fg: "#222222", dim: true }))!, "#090d16");
    expect(faint).toBeGreaterThanOrEqual(3.5);
    expect(faint).toBeLessThan(7);
  });
});
