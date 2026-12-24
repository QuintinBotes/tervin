/**
 * @vitest-environment jsdom
 *
 * Spec 049: a finished command as a card, and its fold. Rendered the way the column renders
 * it, with rows shaped as `terminal/wellc.ts` reads them off a grid.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CardRow } from "@/terminal/wellc";
import { CommandCard, FOLD_ROWS } from "./CommandCard";

afterEach(cleanup);

const plain = (text: string): CardRow => [
  { text, fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strike: false },
];
const numbered = (n: number) => Array.from({ length: n }, (_, i) => plain(`line ${i + 1}`));

function card(lines: CardRow[], over: Partial<Parameters<typeof CommandCard>[0]> = {}) {
  return render(
    <CommandCard command="npm test" status="failed" exitCode={1} durationMs={8400} lines={lines} {...over} />,
  );
}

const drawnLines = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-slot="command-card-body"] > div')].map((d) => d.textContent);

describe("a status nothing gave a number", () => {
  it("a_command_whose_exit_code_nobody_reported_says_finished_and_no_number", () => {
    // Claude Code reports success or failure and no code (`agent_blocks.rs`).
    const { container } = card(numbered(1), { status: "succeeded", exitCode: null });
    expect(container.textContent).toContain("Finished");
    expect(container.querySelector("article")!.getAttribute("aria-label")).not.toContain("exit");
    expect(container.textContent).not.toContain("exit 0");
  });
});

describe("CommandCard", () => {
  it("draws_a_header_band_a_padded_body_and_a_border_on_four_sides", () => {
    const { container } = card(numbered(2));
    const article = container.querySelector("article")!;
    expect(article.className).toMatch(/\bborder\b/);
    expect(article.className).toMatch(/\brounded-lg\b/);
    const header = container.querySelector('[data-slot="command-card-header"]')!;
    expect(header.className).toMatch(/\bborder-b\b/);
    expect(header.className).toMatch(/\bpx-3\b.*\bpy-1\.5\b/);
    const body = container.querySelector('[data-slot="command-card-body"]')!;
    expect(body.className).toMatch(/\bpx-3\b.*\bpy-2\b/);
    expect(drawnLines(article)).toEqual(["line 1", "line 2"]);
  });

  it("a_finished_card_says_exit_n_beside_its_glyph_and_its_duration", () => {
    const { container } = card(numbered(1));
    const header = container.querySelector('[data-slot="command-card-header"]')!;
    expect(header.textContent).toContain("npm test");
    expect(header.textContent).toContain("exit 1");
    expect(header.textContent).toContain("· 8.4 s");
    // The glyph and the word together: never the colour alone.
    expect(header.querySelector('[data-slot="state-glyph"] svg')).not.toBeNull();
    expect(container.querySelector("article")!.getAttribute("aria-label")).toBe("npm test, exit 1, 8.4 s");
  });

  it("a_card_whose_finish_has_not_arrived_says_so_rather_than_running", () => {
    const { container } = card(numbered(1), { status: "running", exitCode: null, durationMs: null });
    expect(container.textContent).toContain("Ended, no status reported yet");
    expect(container.textContent).not.toContain("Running");
  });

  it("reads_the_well_tokens_and_never_the_chrome_name", () => {
    const { container } = card(numbered(1), { nested: <CommandCard inner command="ls" status="succeeded" exitCode={0} durationMs={5} lines={[]} /> });
    const classes = [...container.querySelectorAll("*")].map((el) => el.getAttribute("class") ?? "").join(" ");
    expect(classes).toMatch(/bg-terminal-card/);
    expect(classes).toMatch(/border-terminal-border/);
    expect(classes).toMatch(/\bbg-terminal\b/);
    expect(classes).not.toMatch(/glow|paper|graphite/i);
  });

  it("a_block_longer_than_the_fold_shows_its_last_lines_and_names_the_rest", () => {
    const { container } = card(numbered(45));
    expect(drawnLines(container)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${36 + i}`));
    const toggle = screen.getByRole("button", { name: "Show 35 more lines" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // Said to a screen reader as what is shown, not only as what pressing does.
    expect(container.textContent).toContain(`Showing the last ${FOLD_ROWS} of 45 lines`);

    fireEvent.click(toggle);
    expect(drawnLines(container)).toHaveLength(45);
    expect(toggle.textContent).toBe("Show fewer lines");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("a_block_hiding_fewer_than_three_lines_draws_no_control", () => {
    const { container } = card(numbered(FOLD_ROWS + 2));
    expect(drawnLines(container)).toHaveLength(FOLD_ROWS + 2);
    expect(screen.queryByRole("button", { name: /more line/ })).toBeNull();
  });

  it("opening_a_card_keeps_the_readers_scroll_position", () => {
    const { container } = render(
      <div data-testid="scroller" style={{ overflowY: "auto" }}>
        <CommandCard command="npm test" status="failed" exitCode={1} durationMs={1} lines={numbered(45)} />
      </div>,
    );
    const scroller = screen.getByTestId("scroller");
    scroller.scrollTop = 500;
    const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    // Opening inserts 41 lines above the control, which in a real layout moves it down by
    // their height. jsdom lays nothing out, so the move is stated: read at 300 px when
    // pressed and at 1,100 px once the lines are in.
    const tops = [300, 1100];
    toggle.getBoundingClientRect = () => ({ top: tops.shift() ?? 1100 }) as DOMRect;
    fireEvent.click(toggle);
    // Scrolled by exactly the distance the control moved, so it stays where the reader was.
    expect(scroller.scrollTop).toBe(1300);
  });

  it("lines_loaded_above_do_not_move_the_ones_being_read", () => {
    const drawn = (lines: CardRow[], above: number) => (
      <div data-testid="scroller" style={{ overflowY: "auto" }}>
        <CommandCard command="seq" status="succeeded" exitCode={0} durationMs={1} lines={lines} above={above} onEarlier={() => {}} />
      </div>
    );
    const { container, rerender } = render(drawn(numbered(60).slice(40), 40));
    fireEvent.click(container.querySelector<HTMLButtonElement>("button[aria-expanded]")!);
    const scroller = screen.getByTestId("scroller");
    scroller.scrollTop = 30;
    // jsdom lays nothing out, so the layout is stated: 20 px a line, from the top of the body.
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: [...(this.parentElement?.children ?? [])].indexOf(this) * 20 } as DOMRect;
    });
    rerender(drawn(numbered(60).slice(10), 10));
    rect.mockRestore();
    // Thirty lines arrived above the ones on screen.
    expect(scroller.scrollTop).toBe(30 + 30 * 20);
  });
});
