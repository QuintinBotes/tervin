/**
 * @vitest-environment jsdom
 *
 * The Button, in the nine states `Components.dc.html` draws it in.
 *
 * Five of the nine are the browser's (hover, focus and pressed on each variant) and are
 * the stylesheet's to answer, so `design/motion.test.ts` and `design/chrome.test.ts` hold
 * those. What is left for a mounted test is the four a component decides: which variant,
 * which rung, whether the press happens, and the one the design sheet puts in its own
 * caption above the row: *a disabled control is never silent; the reason sits beside it in
 * a sentence.*
 *
 * That caption is the reason this file exists rather than being folded into a source scan.
 * A `title` attribute passes every grep for "does the reason exist" and is invisible to a
 * reader who never hovers, unreachable from a keyboard and absent on a touch device. So the
 * assertions below are on rendered text, on the accessible relationship between the reason
 * and the control, and on the *absence* of the tooltip that would have looked like a fix.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Button } from "./Button";

afterEach(cleanup);

describe("the Glow button", () => {
  it("draws_a_primary_button_with_the_class_the_gradient_and_the_glow_are_keyed_on", () => {
    // `.is-primary` is one of the three selectors `design/live.ts` lets carry the gradient
    // at rest, and it is the whole of why a primary button may be filled and may glow
    // while nothing is happening. Losing the class loses both, silently.
    const { container } = render(
      <Button variant="primary" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector<HTMLButtonElement>(".glow-button.is-primary")!;
    expect(button.textContent).toBe("Launch agent");
    expect(button.disabled).toBe(false);
  });

  it("draws_a_ghost_button_with_no_fill_class_at_all", () => {
    const { container } = render(
      <Button variant="ghost" onClick={() => {}}>
        Cancel
      </Button>,
    );
    const button = container.querySelector(".glow-button.is-ghost")!;
    expect(button.classList.contains("is-primary")).toBe(false);
  });

  it("takes_the_form_rung_by_default_and_the_other_two_when_asked", () => {
    // Roles rather than sizes: 32 is a control inside a row of content, 36 is a form
    // control, 44 is the action that ends a dialog. The default is the form rung because
    // that is where most of them live.
    const rungs: Array<[undefined | "inline" | "form" | "modal", string]> = [
      [undefined, "is-form"],
      ["inline", "is-inline"],
      ["form", "is-form"],
      ["modal", "is-modal"],
    ];
    for (const [size, expected] of rungs) {
      const { container } = render(
        <Button variant="ghost" size={size} onClick={() => {}}>
          x
        </Button>,
      );
      expect(container.querySelector(`.glow-button.${expected}`), `${size} rung`).toBeTruthy();
      cleanup();
    }
  });

  it("calls_back_when_it_is_pressed", () => {
    const onClick = vi.fn();
    const { container } = render(
      <Button variant="primary" onClick={onClick}>
        Launch agent
      </Button>,
    );
    container.querySelector<HTMLButtonElement>(".glow-button")!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders_a_disabled_primary_buttons_reason_beside_it_as_a_sentence", () => {
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model to launch" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector<HTMLButtonElement>(".glow-button")!;
    expect(button.disabled).toBe(true);
    // The tooltip is the thing this rule exists to refuse, so its absence is asserted
    // rather than assumed.
    expect(button.getAttribute("title")).toBeNull();
    expect(container.querySelector(".glow-reason")!.textContent).toBe("Pick a model to launch");
  });

  it("renders_a_disabled_ghost_buttons_reason_the_same_way", () => {
    // Both variants, because the two disabled treatments differ in the stylesheet: the
    // primary's fill is replaced and the ghost's opacity drops. A rule written for one is
    // exactly how the other ends up silent.
    const { container } = render(
      <Button
        variant="ghost"
        disabled
        disabledReason="Write a note before sending this back"
        onClick={() => {}}
      >
        Send back
      </Button>,
    );
    expect(container.querySelector(".glow-reason")!.textContent).toBe(
      "Write a note before sending this back",
    );
  });

  it("points_the_button_at_its_reason_so_a_screen_reader_reads_the_two_together", () => {
    // Text beside a control is not automatically part of it. `aria-describedby` is what
    // makes "Launch agent, dimmed" arrive as "Launch agent, Pick a model to launch" rather
    // than as two unrelated announcements a reader has to connect.
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model to launch" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector(".glow-button")!;
    const reason = container.querySelector(".glow-reason")!;
    expect(reason.id).toBeTruthy();
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("gives_two_disabled_buttons_on_one_screen_two_different_reason_ids", () => {
    // A fixed id would make the second reason unreachable and would put a duplicate id in
    // the document, which is the failure `aria-describedby` fails at silently.
    const { container } = render(
      <>
        <Button variant="primary" disabled disabledReason="Pick a model" onClick={() => {}}>
          Launch
        </Button>
        <Button variant="ghost" disabled disabledReason="Write a note" onClick={() => {}}>
          Send back
        </Button>
      </>,
    );
    const ids = [...container.querySelectorAll(".glow-reason")].map((node) => node.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("does_not_call_back_while_it_is_disabled", () => {
    const onClick = vi.fn();
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model" onClick={onClick}>
        Launch
      </Button>,
    );
    container.querySelector<HTMLButtonElement>(".glow-button")!.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("draws_no_reason_element_while_it_is_enabled", () => {
    const { container } = render(
      <Button variant="primary" onClick={() => {}}>
        Launch
      </Button>,
    );
    expect(container.querySelector(".glow-reason")).toBeNull();
  });
});
