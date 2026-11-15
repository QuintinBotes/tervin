/**
 * The mirrored exit duration, compared against the class it mirrors.
 *
 * The reason it is a test rather than a comment is the failure it prevents: a toast retimed
 * in its class string and a constant left behind in TypeScript produce a card that is
 * removed before its animation finishes, which reads as a flicker and looks like a rendering
 * bug rather than like a number somebody forgot.
 *
 * Since spec 048 the toast animates through Tailwind's `animate-out` with one `duration-N`
 * for both directions, so the number is read off `Toast.tsx`'s own class string.
 * The dialog is shadcn's, which waits for its own animation, so only the toast is checked.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TOAST_EXIT_MS } from "./exit-timing";

const TOAST = readFileSync(join(new URL("./", import.meta.url).pathname, "Toast.tsx"), "utf8");

/** Every `duration-N` the toast's class strings carry, in milliseconds. */
function durations(source: string): number[] {
  return [...source.matchAll(/(?:^|[\s"'`:])duration-(\d+)(?=[\s"'`])/g)].map((m) => Number(m[1]));
}

describe("the exit duration a component has to know", () => {
  it("mirrors_the_duration_the_toast_animates_over_rather_than_drifting_from_it", () => {
    expect(
      durations(TOAST),
      "TOAST_EXIT_MS no longer matches the toast's duration class. The host removes the " +
        "card before or after its own exit animation, which reads as a flicker.",
    ).toEqual([TOAST_EXIT_MS]);
  });

  it("reads_a_duration_at_all_so_a_broken_parse_cannot_agree_with_anything", () => {
    expect(durations(`<i className="duration-120 data-[x]:animate-out" />`)).toEqual([120]);
    expect(durations(`<i className="transition-durations" />`)).toEqual([]);
  });
});
