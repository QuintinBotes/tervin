/**
 * @vitest-environment jsdom
 *
 * The Card, in the five states `Components.dc.html` draws it in, plus the sixth the
 * stylesheet answers.
 *
 * The design sheet's Card row is Idle, Hover, Focus, "Running, selected" and "Disabled,
 * held". Hover and Focus are the browser's and are the stylesheet's to answer, so what is
 * asserted here is the four a component decides: the state class, the selection, the
 * disabled treatment, and the one that matters most, which is that a disabled card says
 * why in words rather than in a `title`.
 *
 * **The kebab is part of the card's state and not an afterthought.** A card that offers
 * actions while it is disabled offers actions that will not run, so the affordance is
 * asserted present when it is offered and absent when it is not.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Card } from "./Card";

afterEach(cleanup);

describe("the Glow card", () => {
  it("is_idle_with_no_state_class_when_nothing_is_happening_to_it", () => {
    const { container } = render(<Card>Implement auth service</Card>);
    const card = container.querySelector(".glow-card")!;
    expect(card.className).toBe("glow-card");
    expect(card.textContent).toContain("Implement auth service");
  });

  it("wears_is_running_while_an_agent_is_working_on_it", () => {
    const { container } = render(<Card state="running">x</Card>);
    expect(container.querySelector(".glow-card.is-running")).toBeTruthy();
  });

  it("wears_is_waiting_while_it_is_waiting_on_a_person", () => {
    const { container } = render(<Card state="waiting">x</Card>);
    expect(container.querySelector(".glow-card.is-waiting")).toBeTruthy();
  });

  it("wears_is_selected_and_says_so_to_a_screen_reader_as_well", () => {
    // The class is what the stylesheet keys the violet ring on; `aria-selected` is what a
    // screen reader is told. Both, because a selection carried only by a class is a
    // selection only sighted readers have.
    const { container } = render(<Card state="selected">x</Card>);
    const card = container.querySelector(".glow-card.is-selected")!;
    expect(card.getAttribute("aria-selected")).toBe("true");
  });

  it("is_reachable_from_the_keyboard_so_the_focus_ring_the_design_draws_can_happen", () => {
    // The design draws a Focus state for this card, and an element with no `tabindex` can
    // never be in it. `:focus-visible` is the stylesheet's; being focusable is the
    // component's, and without it that swatch would be unreachable.
    const { container } = render(<Card>x</Card>);
    expect(container.querySelector(".glow-card")!.getAttribute("tabindex")).toBe("0");
  });

  it("renders_a_disabled_cards_reason_as_text_beside_it_and_not_as_a_title", () => {
    // The design prompt's 2.6 and CLAUDE.md's instant rejects both refuse a silent
    // disabled control. A `title` is invisible without a pointer, unreachable from a
    // keyboard and absent on a touch device, so the assertion is on the text and on the
    // absence of the tooltip rather than on either alone.
    const { container } = render(
      <Card state="disabled" disabledReason="This spec has open questions">
        x
      </Card>,
    );
    const card = container.querySelector(".glow-card.is-disabled")!;
    expect(card.getAttribute("aria-disabled")).toBe("true");
    expect(card.getAttribute("title")).toBeNull();
    const reason = container.querySelector(".glow-reason")!;
    expect(reason.textContent).toBe("This spec has open questions");
  });

  it("draws_no_reason_element_at_all_when_there_is_nothing_to_explain", () => {
    // An empty `.glow-reason` would reserve 11.5px of amber-coloured air under every
    // enabled card in a board, which is the shape of defect a "render it always and leave
    // it blank" fix produces.
    const { container } = render(<Card>x</Card>);
    expect(container.querySelector(".glow-reason")).toBeNull();
  });

  it("is_not_focusable_while_it_is_disabled", () => {
    const { container } = render(
      <Card state="disabled" disabledReason="Held by its owner">
        x
      </Card>,
    );
    expect(container.querySelector(".glow-card")!.getAttribute("tabindex")).toBeNull();
  });

  it("offers_the_kebab_only_where_the_caller_gave_it_something_to_open", () => {
    const bare = render(<Card>x</Card>);
    expect(bare.container.querySelector(".glow-kebab-trigger")).toBeNull();
    cleanup();

    const onKebab = vi.fn();
    const withMenu = render(<Card onKebab={onKebab}>x</Card>);
    const trigger = withMenu.container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    expect(trigger.getAttribute("aria-label")).toBe("Card actions");
    trigger.click();
    expect(onKebab).toHaveBeenCalledTimes(1);
  });

  it("does_not_offer_an_action_it_would_refuse_to_run", () => {
    // A disabled card with a kebab is a menu of things that will not happen. The
    // affordance goes rather than being drawn greyed, because the reason is already on
    // screen beside the card and a second greyed control would say the same thing twice.
    const { container } = render(
      <Card state="disabled" disabledReason="Held by its owner" onKebab={() => {}}>
        x
      </Card>,
    );
    expect(container.querySelector(".glow-kebab-trigger")).toBeNull();
  });
});
