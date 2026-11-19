/**
 * @vitest-environment jsdom
 *
 * The Block card's header, mounted through the portal it is really drawn through.
 *
 * The header does not live in the React tree that renders it: it is drawn into a DOM
 * element xterm created for a decoration, through `createPortal`. So this mounts it the
 * same way rather than rendering it directly, which is what makes the pointer-events claim
 * checkable at all: the claim is about the element the portal writes into, and a direct
 * render would put the header in a container this test invented.
 *
 * **Since 2026-09-20 that claim has no exception in it.** The row carried one control, the
 * collapse chevron, and R17 in `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md`
 * deleted it: a decoration cannot take a row's height away, so the fold it offered was a
 * curtain over rows that kept theirs and reclaimed no space. What is asserted below is now
 * the stronger form — **no** element in this row is a control.
 */

import { afterEach, describe, expect, it } from "vitest";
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
  render(
    createPortal(
      <BlockHeader
        command="pnpm test"
        status="running"
        durationMs={null}
        agent={false}
        beganBeforeScrollback={false}
        rows={4}
        filledRows={null}
        {...props}
      />,
      host,
    ),
  );
  return { host };
}

describe("the Block card's header", () => {
  it("names_the_command_the_status_and_the_duration_and_nothing_it_was_not_told", () => {
    draw({ status: "succeeded", durationMs: 1_250 });

    expect(screen.getByText("pnpm test")).toBeTruthy();
    // The state reads as a glyph and a word, never a colour alone.
    expect(screen.getByText("exit 0")).toBeTruthy();
    // After the state, set off by a middle dot: `exit 0 · 1.3 s`, the design's order.
    expect(document.querySelector(".block-card-duration")?.textContent).toBe("· 1.3 s");
    // No role badge, because nothing said a Thread ran this. An avatar here would be
    // Tervin drawing a fact it does not have.
    expect(screen.queryByText("agent")).toBeNull();
  });

  it("draws_no_duration_for_a_command_that_has_not_ended", () => {
    draw({ status: "running", durationMs: null });
    expect(screen.getByText("Running")).toBeTruthy();
    // Nothing counting up: a Block that has not ended has no duration, and a figure that
    // moved every frame would be a loop beside output somebody is reading.
    expect(document.querySelector(".block-card-duration")).toBeNull();
  });

  it("draws_the_role_pair_only_where_a_role_is_known", () => {
    // **This test used to be `draws_the_role_pair_only_for_a_block_a_thread_ran` and its
    // claim is overturned by R5.** It required the word `agent` in grey for every Block a
    // Thread ran, which is not a role: it is "an agent, and we cannot say which". A role
    // is now drawn from a role or not at all. Role hues went in phase 7: a role is its
    // glyph and its word, so neither element carries a per-role class.
    draw({ role: { icon: "tester", label: "Tester" } });
    const label = screen.getByText("Tester");
    expect(label.className).toBe("block-card-role");
    // The avatar is a picture beside the word rather than the word itself, which is why
    // it is hidden from the accessibility tree.
    const avatar = document.querySelector(".block-card-avatar");
    expect(avatar?.getAttribute("aria-hidden")).toBe("true");
    expect(avatar?.querySelector("svg")).not.toBeNull();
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
    // that is only its own prompt row has none to draw them over, so the row closes the
    // card itself. A collapsed Block was the second reader of this and went with the
    // collapse on 2026-09-20; a command that wrote no output is the case that is left.
    draw({ rows: 1 });
    expect(document.querySelector(".block-card-header")?.getAttribute("data-closed")).toBe("true");

    cleanup();
    document.body.innerHTML = "";
    draw({ rows: 40 });
    expect(document.querySelector(".block-card-header")?.getAttribute("data-closed")).toBeNull();
  });

  it("puts_no_control_in_the_row_at_all_so_a_drag_through_it_still_selects", () => {
    // Half of the pointer-events claim, and the half a stylesheet cannot state: **nothing**
    // in this row is a control. It used to read "nothing except the chevron", and R17
    // deleted the exception with the chevron — the fold it offered was a curtain over rows
    // that kept their height, which reclaimed no space. The other half is the rule itself,
    // `pointer-events: none` on the slot, asserted in `design/terminal-surfaces.test.ts`'s
    // `takes_the_pointer_nowhere_in_the_row_because_nothing_in_it_is_a_control`, over
    // `base.css` as text. **It cannot be asserted here**: `vitest.config.ts` leaves `css`
    // off, so jsdom applies no stylesheet at all and `getComputedStyle` would report the
    // initial value for every element in this file whatever the sheet says.
    const { host } = draw({ agent: true, status: "failed", durationMs: 90 });
    const interactive = host.querySelectorAll("button, a, input, select, textarea, [tabindex]");
    expect([...interactive].map((el) => el.getAttribute("data-testid"))).toEqual([]);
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
      ["running", "Running"],
      ["succeeded", "exit 0"],
      ["failed", "Failed"],
      ["interrupted", "interrupted"],
      ["unknown", "unknown"],
    ] as const) {
      cleanup();
      document.body.innerHTML = "";
      draw({ status });
      expect(screen.getByText(word), `${status} draws no word`).toBeTruthy();
    }
  });

  it("a_finished_card_says_its_exit_in_a_glyph_and_a_word_and_its_duration", () => {
    for (const [status, exitCode, word, glyph] of [
      ["succeeded", 0, "exit 0", "lucide-check"],
      ["failed", 1, "exit 1", "lucide-x"],
      ["failed", 130, "exit 130", "lucide-x"],
    ] as const) {
      cleanup();
      document.body.innerHTML = "";
      const { host } = draw({ status, exitCode, durationMs: 1_250 });
      const state = host.querySelector(".block-card-state")!;
      expect(state.textContent, `${status} ${exitCode}`).toBe(word);
      expect(state.querySelector("svg")?.getAttribute("class")).toContain(glyph);
      expect(host.querySelector(".block-card-duration")?.textContent).toBe("· 1.3 s");
      // The state is read before the duration, as the design writes the pair.
      expect(host.querySelector(".block-card-state + .block-card-duration")).not.toBeNull();
      expect(host.querySelector(".block-card-prompt")?.textContent?.trim()).toBe("$");
    }
  });

  it("an_interrupted_or_unknown_end_says_so_and_invents_no_number", () => {
    for (const [status, word] of [
      ["interrupted", "interrupted"],
      ["unknown", "unknown"],
      ["failed", "Failed"],
    ] as const) {
      cleanup();
      document.body.innerHTML = "";
      // Interrupted carries 130 here on purpose: the word stands and the number is not drawn.
      const { host } = draw({ status, exitCode: status === "interrupted" ? 130 : null });
      expect(host.querySelector(".block-card-state")?.textContent).toBe(word);
      expect(host.textContent).not.toMatch(/exit \d/);
    }
  });

  it("only_a_running_card_carries_the_live_border", () => {
    for (const status of ["running", "succeeded", "failed", "interrupted", "unknown"] as const) {
      cleanup();
      document.body.innerHTML = "";
      const { host } = draw({ status });
      const live = host.querySelector(".block-card-header")!.hasAttribute("data-live");
      expect(live, status).toBe(status === "running");
    }
  });
});

describe("the checkpoint chip (spec 017 US3)", () => {
  it("draws_the_designs_title_for_a_written_checkpoint_and_its_own_sentence_for_cp_live", () => {
    draw({
      status: "succeeded",
      durationMs: 20,
      checkpoint: { id: "cp_4f2c1a0", reference: "refs/tervin/checkpoints/thr_1/blk_1" },
    });
    let chip = document.querySelector(".block-card-checkpoint")!;
    expect(chip.textContent).toBe("cp_4f2c1a0");
    expect(chip.getAttribute("title")).toBe(
      "Checkpoint cp_4f2c1a0, written when this Block finished. refs/tervin/checkpoints/thr_1/blk_1",
    );
    cleanup();

    draw({ status: "running", checkpoint: "live" });
    chip = document.querySelector(".block-card-checkpoint")!;
    expect(chip.textContent).toBe("cp_live");
    expect(chip.getAttribute("title")).toBe("No checkpoint until this Block finishes.");
    cleanup();

    draw({ status: "succeeded", durationMs: 20 });
    expect(document.querySelector(".block-card-checkpoint")).toBeNull();
  });
});
