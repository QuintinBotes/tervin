/**
 * The two mirrored exit durations, compared against the rungs they mirror.
 *
 * This is `design/bell-pulse.test.ts`'s shape at a second site, and the reason it is a test
 * rather than a comment is the failure it prevents: a rung retimed in `base.css` and a
 * constant left behind in TypeScript produce a card that is removed before its animation
 * finishes, which reads as a flicker and looks like a rendering bug rather than like a
 * number somebody forgot.
 *
 * It also asserts the direction, because "the two agree" is satisfied by both being wrong
 * together and the design's own rule is that a surface leaves faster than it arrives.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MODAL_EXIT_MS, TOAST_EXIT_MS } from "./exit-timing";

/** The vocabulary stylesheet, found the two ways every design test finds it. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/** A `--motion-*` rung's value in milliseconds, as `base.css` declares it. */
function rung(name: string): number {
  const found = new RegExp(`${name}\\s*:\\s*(\\d+(?:\\.\\d+)?)(ms|s)\\s*;`).exec(baseCss());
  if (!found) throw new Error(`base.css declares no ${name}`);
  return found[2] === "s" ? Number(found[1]) * 1000 : Number(found[1]);
}

describe("the exit durations a component has to know", () => {
  it("mirrors_the_two_rungs_the_stylesheet_declares_rather_than_drifting_from_them", () => {
    expect(
      MODAL_EXIT_MS,
      "MODAL_EXIT_MS no longer matches --motion-modal-out. The modal is removed before or " +
        "after its own exit animation, which reads as a flicker rather than as a number " +
        "somebody forgot.",
    ).toBe(rung("--motion-modal-out"));
    expect(
      TOAST_EXIT_MS,
      "TOAST_EXIT_MS no longer matches --motion-toast-out.",
    ).toBe(rung("--motion-toast-out"));
  });

  it("leaves_faster_than_it_arrives_which_is_the_tables_own_rule", () => {
    // Both agreeing is satisfied by both being wrong, so the relationship is asserted as
    // well: a dismissal is not something anybody waits to watch, and an exit longer than its
    // enter is a surface arguing with the reader who dismissed it.
    expect(MODAL_EXIT_MS).toBeLessThan(rung("--motion-modal-in"));
    expect(TOAST_EXIT_MS).toBeLessThan(rung("--motion-toast-in"));
  });

  it("reads_a_rung_at_all_so_a_broken_parse_cannot_agree_with_anything", () => {
    // Both assertions above compare against whatever `rung` returned, and a regex that
    // matched nothing throws rather than returning zero, which is the right direction. This
    // is the guard for the other one: a pattern that started matching some other number
    // would compare two wrong values quietly.
    expect(rung("--motion-fast")).toBe(120);
    expect(rung("--motion-node")).toBe(320);
  });
});
