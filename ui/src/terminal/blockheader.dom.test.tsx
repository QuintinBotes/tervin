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

  it("draws_the_role_pair_only_for_a_block_a_thread_ran", () => {
    draw({ agent: true });
    expect(screen.getByText("agent")).toBeTruthy();
    // The avatar is a picture beside the word rather than the word itself, which is why
    // it is hidden from the accessibility tree.
    const avatar = document.querySelector(".block-card-avatar");
    expect(avatar?.getAttribute("aria-hidden")).toBe("true");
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
    // The pointer-events split, at the level this test can see it: exactly one element in
    // the header is interactive, and it is not the row. `base.css` is what sets
    // `pointer-events: none` on the header and `auto` on the control, and
    // `design/terminal-surfaces.test.ts` reads the rules; what is asserted here is the
    // half a stylesheet cannot state, which is that nothing else in the row is a control.
    const { host } = draw({ agent: true, status: "failed", durationMs: 90 });
    const interactive = host.querySelectorAll("button, a, input, select, textarea, [tabindex]");
    expect([...interactive].map((el) => el.getAttribute("data-testid"))).toEqual([
      "block-card-toggle",
    ]);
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
