/**
 * @vitest-environment jsdom
 *
 * The diff Review draws, from the hunks `git_diff` returns.
 *
 * The fixture is the hunk `design/screens/Review.html` draws, with git's numbers. jsdom
 * loads no Tailwind and lays nothing out, so the claims about tint, face, surface and
 * scrolling are claims about which utilities the rows carry; whether those utilities draw
 * what the screen shows is a real-window check (`seen.md`).
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { DiffLine, Hunk } from "@/lib/api";
import { DiffView } from "./DiffView";

afterEach(cleanup);

const line = (kind: DiffLine["kind"], content: string, old: number | null, now: number | null): DiffLine => ({
  kind,
  content,
  old_lineno: old,
  new_lineno: now,
});

const HUNK: Hunk = {
  old_start: 14,
  digest: "d26",
  old_lines: 7,
  new_start: 14,
  new_lines: 7,
  section: "export async function createSession(order: Order)",
  lines: [
    line("context", "  const amount = toMinorUnits(order.total);", 14, 14),
    line("removed", "  const intent = await gateway.paymentIntents.create({", 15, null),
    line("added", "  const session = await gateway.paymentSessions.create({", null, 15),
    line("context", "    amount,", 16, 16),
    line("no_newline", "No newline at end of file", null, null),
  ],
};

/** Every drawn row as its four columns: old number, new number, sign, text. */
function rows(container: HTMLElement) {
  return [...container.querySelectorAll("[data-diff-row]")].map((row) => ({
    kind: row.getAttribute("data-diff-row"),
    cells: [...row.children].map((cell) => cell.textContent ?? ""),
    className: row.className,
  }));
}

describe("the diff view", () => {
  it("a_diff_line_says_added_or_removed_in_a_sign_and_not_only_a_colour", () => {
    const drawn = rows(render(<DiffView hunks={[HUNK]} />).container);
    const sign = (kind: string) => drawn.find((row) => row.kind === kind)!.cells[2];

    expect(sign("removed")).toBe("−");
    expect(sign("added")).toBe("+");
    expect(sign("context")).toBe(" ");
    // git's own marker for a missing final newline survives as a line of its own.
    expect(sign("no_newline")).toBe("\\");
    // The tint is the second statement of the same fact, from the theme's two diff tokens.
    expect(drawn.find((row) => row.kind === "removed")!.className).toContain("bg-del");
    expect(drawn.find((row) => row.kind === "added")!.className).toContain("bg-add");
    expect(drawn.find((row) => row.kind === "context")!.className).not.toMatch(/bg-(add|del)/);
  });

  it("old_and_new_line_numbers_are_drawn_for_every_line", () => {
    const drawn = rows(render(<DiffView hunks={[HUNK]} />).container).filter((row) => row.kind !== "hunk");

    expect(drawn.map((row) => [row.cells[0], row.cells[1], row.cells[3]])).toEqual([
      ["14", "14", "  const amount = toMinorUnits(order.total);"],
      ["15", "", "  const intent = await gateway.paymentIntents.create({"],
      ["", "15", "  const session = await gateway.paymentSessions.create({"],
      ["16", "16", "    amount,"],
      ["", "", "No newline at end of file"],
    ]);
  });

  it("a_hunk_header_is_drawn_as_git_wrote_it", () => {
    const one: Hunk = { ...HUNK, old_start: 3, old_lines: 1, new_start: 3, new_lines: 2, section: null };
    const drawn = rows(render(<DiffView hunks={[HUNK, one]} />).container).filter((row) => row.kind === "hunk");

    expect(drawn.map((row) => row.cells[3])).toEqual([
      "@@ -14,7 +14,7 @@ export async function createSession(order: Order)",
      // git leaves the count out of a one-line range, and an ASCII hyphen is what it writes.
      "@@ -3 +3,2 @@",
    ]);
  });

  it("a_long_line_scrolls_inside_the_diff_and_not_the_page", () => {
    const { getByTestId } = render(<DiffView hunks={[HUNK]} />);
    const box = getByTestId("diff");

    expect(box.className).toContain("overflow-x-auto");
    // As wide as its longest line, and never narrower than the box or 560px, so a long line
    // is scrolled to rather than cut off at the box's edge.
    expect((box.firstElementChild as HTMLElement).className).toContain("w-max");
    expect((box.firstElementChild as HTMLElement).className).toContain("min-w-[max(100%,560px)]");
    for (const row of box.querySelectorAll("[data-diff-row]")) expect(row.className).toContain("whitespace-pre");
  });

  it("the_diff_sits_on_the_terminals_surface_in_its_face", () => {
    const box = render(<DiffView hunks={[HUNK]} />).getByTestId("diff");

    expect(box.className).toContain("bg-terminal");
    expect(box.className).toContain("text-terminal-foreground");
    expect((box.firstElementChild as HTMLElement).className).toContain("font-mono");
  });
  it("a_line_handler_is_optional_and_a_diff_without_one_is_unchanged", () => {
    const plain = render(<DiffView hunks={[HUNK]} />);
    expect(plain.container.querySelector("button")).toBeNull();
    const before = rows(plain.container);
    cleanup();

    const onLine = vi.fn();
    const taking = render(<DiffView hunks={[HUNK]} onLine={onLine} />);
    // The same rows and the same text in every cell: the handler adds buttons, not words.
    expect(rows(taking.container).map((row) => row.cells)).toEqual(before.map((row) => row.cells));
    // A removed line is addressed on the old side, an added or context line on the new, and
    // git's no-newline marker has no number and takes no comment.
    fireEvent.click(taking.getByRole("button", { name: "Comment on old line 15" }));
    fireEvent.click(taking.getByRole("button", { name: "Comment on new line 15" }));
    fireEvent.click(taking.getByRole("button", { name: "Comment on new line 16" }));
    expect(onLine.mock.calls.map(([hunk, side, line]) => [hunk === HUNK, side, line])).toEqual([
      [true, "old", 15],
      [true, "new", 15],
      [true, "new", 16],
    ]);
    expect(taking.queryByRole("button", { name: "Comment on old line 14" })).toBeNull();
    expect(taking.getAllByRole("button")).toHaveLength(4);
  });
});
