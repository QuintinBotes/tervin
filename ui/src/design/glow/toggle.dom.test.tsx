/**
 * @vitest-environment jsdom
 *
 * The Toggle, in the five states `Components.dc.html` draws it in.
 *
 * Off, off-hovered, on, focused and disabled. Hover and focus are the browser's, so what a
 * mounted test settles is the switch's own three facts: which class carries "on", what a
 * screen reader is told, and what a disabled switch says instead of nothing.
 *
 * **The class is `.is-selected` and not `.is-on`, which is the one surprise in this file.**
 * `design/live.ts` closes the class vocabulary at three live states, and the gradient track
 * and the thumb's violet glow may only be read from that list, so a switch that is on
 * takes the *chosen* class, because being on is the chosen one of its two positions. The
 * alternative was a ninth entry in that array, in `base.css`'s reduced-motion block and in
 * both scans that read them, for one control. `role="switch"` with `aria-checked` is where
 * the meaning actually lives, and that is asserted here beside the class so the two cannot
 * come apart.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Toggle } from "./Toggle";

afterEach(cleanup);

describe("the Glow toggle", () => {
  it("is_a_switch_that_says_it_is_off", () => {
    const { container } = render(<Toggle on={false} onChange={() => {}} label="Desktop alerts" />);
    const toggle = container.querySelector(".glow-toggle")!;
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.classList.contains("is-selected")).toBe(false);
  });

  it("is_a_switch_that_says_it_is_on_in_the_class_and_in_aria_at_once", () => {
    const { container } = render(<Toggle on onChange={() => {}} label="Desktop alerts" />);
    const toggle = container.querySelector(".glow-toggle.is-selected")!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  });

  it("carries_its_own_label_because_the_track_has_no_text_in_it", () => {
    // A switch is a 40 by 22 rectangle with nothing written on it, so without a name it is
    // announced as "switch, on" and nothing else. Which of the fourteen switches in
    // Settings this one is becomes a question the reader cannot answer.
    const { container } = render(<Toggle on={false} onChange={() => {}} label="Desktop alerts" />);
    expect(container.querySelector(".glow-toggle")!.getAttribute("aria-label")).toBe(
      "Desktop alerts",
    );
  });

  it("reports_the_position_it_is_being_moved_to_rather_than_the_one_it_is_in", () => {
    const onChange = vi.fn();
    const { container } = render(<Toggle on={false} onChange={onChange} label="Desktop alerts" />);
    container.querySelector<HTMLButtonElement>(".glow-toggle")!.click();
    expect(onChange).toHaveBeenCalledWith(true);
    cleanup();

    const off = vi.fn();
    const second = render(<Toggle on onChange={off} label="Desktop alerts" />);
    second.container.querySelector<HTMLButtonElement>(".glow-toggle")!.click();
    expect(off).toHaveBeenCalledWith(false);
  });

  it("renders_a_disabled_switchs_reason_beside_it_and_not_as_a_title", () => {
    const { container } = render(
      <Toggle
        on={false}
        onChange={() => {}}
        label="Email on approval"
        disabled
        disabledReason="Set an SMTP host before turning this on"
      />,
    );
    const toggle = container.querySelector<HTMLButtonElement>(".glow-toggle")!;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("title")).toBeNull();
    const reason = container.querySelector(".glow-reason")!;
    expect(reason.textContent).toBe("Set an SMTP host before turning this on");
    expect(toggle.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("does_not_change_position_while_it_is_disabled", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Toggle
        on={false}
        onChange={onChange}
        label="Email on approval"
        disabled
        disabledReason="Set an SMTP host before turning this on"
      />,
    );
    container.querySelector<HTMLButtonElement>(".glow-toggle")!.click();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("draws_no_reason_element_while_it_can_be_used", () => {
    const { container } = render(<Toggle on onChange={() => {}} label="Desktop alerts" />);
    expect(container.querySelector(".glow-reason")).toBeNull();
  });

  it("points_at_the_sentence_a_row_draws_beside_it_without_taking_it_into_the_name", () => {
    // A settings row draws the switch's name and, under most of them, a sentence saying
    // what turning it on costs. The name is what a rotor lists and what a voice-control
    // user has to say, so the sentence has to be a *description* rather than part of it;
    // `describedBy` is where the row hands it over, exactly as `Button`'s is.
    const { container } = render(
      <Toggle
        on={false}
        onChange={() => {}}
        label="Jump to the bottom when you type"
        describedBy="why-jump"
      />,
    );
    const toggle = container.querySelector(".glow-toggle")!;
    expect(toggle.getAttribute("aria-label")).toBe("Jump to the bottom when you type");
    expect(toggle.getAttribute("aria-describedby")).toBe("why-jump");
  });

  it("lets_a_disabled_switchs_own_reason_outrank_the_description_it_was_given", () => {
    // The one sentence this component exists to guarantee is heard is the refusal, so a
    // caller's description must not replace it at the moment it matters.
    const { container } = render(
      <Toggle
        on={false}
        onChange={() => {}}
        label="Email on approval"
        describedBy="why-email"
        disabled
        disabledReason="Set an SMTP host before turning this on"
      />,
    );
    const toggle = container.querySelector(".glow-toggle")!;
    const reason = container.querySelector(".glow-reason")!;
    expect(toggle.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("is_a_button_rather_than_a_checkbox_so_the_thumb_can_be_a_pseudo_element", () => {
    // The thumb is `::after` on the track, which a replaced element like `<input>` cannot
    // carry, and a hidden input with a styled label beside it is two elements where the
    // focus ring lands on the wrong one. `role="switch"` on a button is the spelling that
    // keeps one element, one ring and one accessible name.
    const { container } = render(<Toggle on onChange={() => {}} label="Desktop alerts" />);
    expect(container.querySelector(".glow-toggle")!.tagName).toBe("BUTTON");
  });
});
