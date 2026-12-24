/**
 * The grid's ligature joiner (#564): which ranges it hands xterm, and that the switch adds and
 * removes exactly one joiner.
 */

import { describe, expect, it, vi } from "vitest";
import type { Terminal } from "@xterm/xterm";
import { ligatureRanges, setGridLigatures } from "./ligatures";

describe("ligatureRanges", () => {
  it("joins_the_longest_sequence_and_leaves_plain_text_alone", () => {
    expect(ligatureRanges("a === b")).toEqual([[2, 5]]);
    expect(ligatureRanges("x => y != z")).toEqual([[2, 4], [7, 9]]);
    expect(ligatureRanges("<!-- -->")).toEqual([[0, 4], [5, 8]]);
    expect(ligatureRanges("ls -la ~/proj")).toEqual([]);
  });
});

describe("setGridLigatures", () => {
  it("registers_one_joiner_when_on_and_removes_it_when_off", () => {
    const element = { style: { fontVariantLigatures: "" } };
    const term = {
      element,
      registerCharacterJoiner: vi.fn(() => 7),
      deregisterCharacterJoiner: vi.fn(),
    } as unknown as Terminal;

    setGridLigatures(term, true);
    setGridLigatures(term, true);
    expect(term.registerCharacterJoiner).toHaveBeenCalledTimes(1);
    expect(term.registerCharacterJoiner).toHaveBeenCalledWith(ligatureRanges);
    expect(element.style.fontVariantLigatures).toBe("");

    setGridLigatures(term, false);
    setGridLigatures(term, false);
    expect(term.deregisterCharacterJoiner).toHaveBeenCalledTimes(1);
    expect(term.deregisterCharacterJoiner).toHaveBeenCalledWith(7);
    // The DOM renderer draws runs of text, which the font joins with no joiner registered.
    expect(element.style.fontVariantLigatures).toBe("none");
  });
});
