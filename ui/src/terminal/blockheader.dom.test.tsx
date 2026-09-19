/**
 * @vitest-environment jsdom
 *
 * The Block card's header, mounted through the portal it is really drawn through.
 *
 * The header does not live in the React tree that renders it: it is drawn into a DOM
 * element xterm created for a decoration, through `createPortal`. So this mounts it the
 * same way rather than rendering it directly, which is what makes the pointer-events claim
 * checkable at all: the split is between the element the portal writes into and the one
 * control inside it, and a direct render would put the header in a container this test
 * invented.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { createPortal } from "react-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BlockHeader } from "./BlockHeader";
import type { BlockHeaderProps } from "./BlockHeader";

afterEach(cleanup);

/** The header, portalled into a host that stands in for the decoration's element. */
function draw(props: Partial<BlockHeaderProps> = {}) {
  const host = document.createElement("div");
  host.className = "block-card-header-slot";
  document.body.appendChild(host);
  const onToggle = props.onToggle ?? vi.fn();
  render(
    createPortal(
      <BlockHeader
        command="pnpm test"
        status="running"
        durationMs={null}
        collapsed={false}
        agent={false}
        beganBeforeScrollback={false}
        rows={4}
        filledRows={null}
        {...props}
        onToggle={onToggle}
      />,
      host,
    ),
  );
  return { host, onToggle };
}

describe("the Block card's header", () => {
  it("names_the_command_the_status_and_the_duration_and_nothing_it_was_not_told", () => {
    draw({ status: "succeeded", durationMs: 1_250 });

    expect(screen.getByText("pnpm test")).toBeTruthy();
    // The state reads as a word. A colour on its own is the one thing DESIGN.md refuses
    // outright for a state, and the dot beside the word is the colour.
    expect(screen.getByText("done")).toBeTruthy();
    expect(screen.getByText("1.3s")).toBeTruthy();
    // No role badge, because nothing said a Thread ran this. An avatar here would be
    // Tervin drawing a fact it does not have.
    expect(screen.queryByText("agent")).toBeNull();
  });

  it("draws_no_duration_for_a_command_that_has_not_ended", () => {
    draw({ status: "running", durationMs: null });
    expect(screen.getByText("running")).toBeTruthy();
    // Nothing counting up: a Block that has not ended has no duration, and a figure that
    // moved every frame would be a loop beside output somebody is reading.
    expect(document.querySelector(".block-card-duration")).toBeNull();
  });

  it("draws_the_role_pair_only_where_a_role_is_known", () => {
    // **This test used to be `draws_the_role_pair_only_for_a_block_a_thread_ran` and its
    // claim is overturned by R5.** It required the word `agent` in grey for every Block a
    // Thread ran, which is not a role: it is "an agent, and we cannot say which". A role
    // is now drawn from a role or not at all, and the colour comes from the role's own
    // class rather than from anything this row writes.
    draw({ role: { icon: "tester", label: "Tester" } });
    const label = screen.getByText("Tester");
    expect(label.className).toContain("glow-role-tester");
    // The avatar is a picture beside the word rather than the word itself, which is why
    // it is hidden from the accessibility tree. It carries the same class, because the
    // design fills it with the role's colour and it fills in `currentColor`.
    const avatar = document.querySelector(".block-card-avatar");
    expect(avatar?.getAttribute("aria-hidden")).toBe("true");
    expect(avatar?.className).toContain("glow-role-tester");
  });

  it("draws_no_role_element_at_all_for_a_block_that_has_no_role_behind_it", () => {
    // A Thread ran it and nothing said what for. The absence of the element is the
    // answer: an empty label is a claim, and a grey `agent` is a word that was never true
    // of the five roles the design names.
    draw({ agent: true, role: null });
    expect(document.querySelector(".block-card-role")).toBeNull();
    expect(document.querySelector(".block-card-avatar")).toBeNull();
    expect(document.body.textContent).not.toContain("agent");
  });

  it("closes_the_card_on_this_row_when_there_is_no_body_under_it", () => {
    // The card's other three edges are drawn over the rows below the header, and a Block
    // that is only its own prompt row has none — nor has a collapsed one, whose rows are
    // under a curtain. Both mark the row, because the stylesheet closes the card here in
    // exactly the same way for both.
    draw({ rows: 1 });
    expect(document.querySelector(".block-card-header")?.getAttribute("data-closed")).toBe("true");

    cleanup();
    document.body.innerHTML = "";
    draw({ rows: 40, collapsed: true });
    expect(document.querySelector(".block-card-header")?.getAttribute("data-closed")).toBe("true");

    cleanup();
    document.body.innerHTML = "";
    draw({ rows: 40, collapsed: false });
    expect(document.querySelector(".block-card-header")?.getAttribute("data-closed")).toBeNull();
  });

  it("gives_the_keyboard_and_the_pointer_one_control_and_says_which_way_it_is", () => {
    const { onToggle } = draw({ collapsed: false });
    const toggle = screen.getByTestId("block-card-toggle");

    // The command is the control's name. A pane holds a column of these and eleven
    // controls all named "collapse" is a list a screen reader cannot tell apart.
    expect(toggle.getAttribute("aria-label")).toBe("pnpm test");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    cleanup();
    draw({ collapsed: true });
    expect(screen.getByTestId("block-card-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  it("puts_one_control_in_the_row_so_a_drag_through_the_rest_still_selects", () => {
    // Half of the pointer-events split, and the half a stylesheet cannot state: nothing in
    // this row is a control except the chevron. The other half is the rules themselves,
    // `pointer-events: none` on the slot and `auto` on the toggle, and it is asserted in
    // `design/terminal-surfaces.test.ts`'s
    // `takes_the_pointer_only_where_the_one_control_is_and_nowhere_else`, over `base.css`
    // as text. **It cannot be asserted here**: `vitest.config.ts` leaves `css` off, so
    // jsdom applies no stylesheet at all and `getComputedStyle` would report the initial
    // value for every element in this file whatever the sheet says.
    const { host } = draw({ agent: true, status: "failed", durationMs: 90 });
    const interactive = host.querySelectorAll("button, a, input, select, textarea, [tabindex]");
    expect([...interactive].map((el) => el.getAttribute("data-testid"))).toEqual([
      "block-card-toggle",
    ]);
  });

  it("lets_a_press_on_the_row_reach_the_terminal_underneath_it", () => {
    // The other thing that could break a drag through the header, and the one jsdom *can*
    // answer: a handler in this component calling `preventDefault` or `stopPropagation` on
    // the way past. `pointer-events: none` is what the browser does with a press on the
    // row; this is what the component does with one, and the two have to agree or the CSS
    // rule is undone in JavaScript.
    //
    // The listener is on the host, which stands in for the decoration's element, and the
    // press is dispatched on the row inside it. xterm's own selection handler is a
    // `mousedown` listener on `.xterm-screen`, an ancestor of that element, so this is the
    // same route a real drag takes.
    const { host } = draw();
    const row = host.querySelector<HTMLElement>(".block-card-header")!;
    let reached = 0;
    let defaultPrevented = true;
    host.addEventListener("mousedown", (event) => {
      reached += 1;
      defaultPrevented = event.defaultPrevented;
    });

    fireEvent.mouseDown(row, { bubbles: true, cancelable: true });
    expect(reached, "the header swallowed a press meant for the grid under it").toBe(1);
    expect(defaultPrevented, "the header cancelled a press meant for the grid").toBe(false);
  });

  it("says_a_block_began_before_the_scrollback_and_how_many_of_its_rows_are_here", () => {
    draw({ beganBeforeScrollback: true, rows: 480, status: "succeeded", durationMs: 90 });

    const note = document.querySelector<HTMLElement>(".block-card-note");
    expect(note, "a Block whose first row was trimmed said nothing about it").not.toBeNull();
    expect(note!.textContent).toBe("began before the scrollback; the last 480 rows are here");
    // The count of what was lost is nowhere in the row, because nobody has one: a marker
    // disposed by a trim reports no line, and `BlockSummary` carries bytes and a flag.
    // A card that guessed would be the honesty rule broken in a clause.
    expect(note!.textContent).not.toMatch(/lost|trimmed|dropped|missing/);
    // The whole sentence is reachable when the row is too narrow to draw it, which the
    // command already does the same way.
    expect(note!.getAttribute("title")).toBe(note!.textContent);
  });

  it("counts_one_retained_row_as_one_row", () => {
    // The plural is the sentence's own and not the caller's, and one row is the count a
    // Block gets when all but its last row has gone.
    draw({ beganBeforeScrollback: true, rows: 1 });
    expect(document.querySelector(".block-card-note")?.textContent).toBe(
      "began before the scrollback; the last row is here",
    );
  });

  it("says_only_where_the_block_began_when_no_rows_are_drawn_under_it", () => {
    // Form B's alternate-screen card: the rows were drawn on a buffer the card does not
    // copy, so the body says so and the header must not count them.
    draw({ beganBeforeScrollback: true, rows: 0 });
    expect(document.querySelector(".block-card-note")?.textContent).toBe(
      "began before the scrollback",
    );
  });

  it("says_nothing_about_the_scrollback_for_a_block_the_buffer_holds_whole", () => {
    // The ordinary card, which is nearly every card: its rows are under the header and the
    // header says nothing about them. A note on every Block would be furniture.
    draw({ beganBeforeScrollback: false, rows: 480 });
    expect(document.querySelector(".block-card-note")).toBeNull();
    expect(document.body.textContent).not.toContain("scrollback");
  });

  it("says_how_far_a_blocks_fill_reached_when_the_row_limit_stopped_it_short", () => {
    // A Block longer than the whole row-tint budget. The card is drawn over all of its
    // rows and only the first of them carry a fill, so the row says where the fill stops:
    // a body that looks unlike every other card's with nothing said about it is a state
    // the reader has to guess at.
    draw({ rows: 9_500, filledRows: 2_000 });
    expect(document.querySelector(".block-card-note")?.textContent).toBe(
      "row fill stops at 2000 of 9500 rows",
    );
  });

  it("says_a_blocks_fill_was_dropped_when_the_limit_took_all_of_it", () => {
    // The other end of the same ceiling: this card's rows were evicted whole to make room
    // for a newer Block. Zero is an answer rather than the absence of one, which is why the
    // prop is nullable and this is not spelled as a count of none.
    draw({ rows: 40, filledRows: 0 });
    expect(document.querySelector(".block-card-note")?.textContent).toBe(
      "row fill dropped at the window's limit",
    );
  });

  it("says_nothing_about_the_row_limit_for_a_card_it_never_decided", () => {
    // Every ordinary card, and every card in form B, which has no such ceiling at all.
    draw({ rows: 40, filledRows: null });
    expect(document.querySelector(".block-card-note")).toBeNull();
    expect(document.body.textContent).not.toContain("row fill");
  });

  it("draws_a_word_for_every_status_a_block_can_report", () => {
    // No fallback anywhere in the component, so a status with no word is a compile error
    // rather than an empty chip. Asserted over the union's members, because the record is
    // the thing that could go stale.
    for (const [status, word] of [
      ["running", "running"],
      ["succeeded", "done"],
      ["failed", "failed"],
      ["interrupted", "interrupted"],
      ["unknown", "unknown"],
    ] as const) {
      cleanup();
      document.body.innerHTML = "";
      draw({ status });
      expect(screen.getByText(word), `${status} draws no word`).toBeTruthy();
    }
  });
});
