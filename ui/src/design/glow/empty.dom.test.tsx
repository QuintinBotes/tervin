/**
 * @vitest-environment jsdom
 *
 * The Empty state, in the three shapes a route can take.
 *
 * `Components.dc.html`'s Empty-state swatch is one of them: an absence at 15/600, a
 * sentence under it, and a ghost button that is the way out. The other two come from the
 * rule `components/empty.dom.test.tsx` already enforces across the product, *an empty
 * state describes the next action in one sentence and offers the shortcut that performs
 * it*, and from the honest exception that file argues for at length: sometimes neither a
 * chord nor a control exists, because Tervin refuses to write the thing that would fill the
 * list, and then the sentence names the path and says why.
 *
 * So this component is the shape of that rule made into a type. The three routes are a
 * union rather than three optional props, which is what makes "an empty state with no way
 * out" unwritable rather than merely discouraged, and what makes a `path` route carry its
 * `because` by construction.
 *
 * **It draws `<div className="empty">` deliberately.** That is `base.css`'s box, and
 * wearing it is what keeps every site built from this component inside the product-wide
 * scan one directory over. A Glow class of its own would have taken forty empty states out
 * of that census in one commit.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Empty } from "./Empty";

afterEach(cleanup);

describe("the Glow empty state", () => {
  it("wears_the_products_own_empty_class_so_the_census_one_directory_over_still_sees_it", () => {
    const { container } = render(
      <Empty
        absent="Nothing on the board yet"
        route={{ kind: "control", label: "Add spec", onPress: () => {} }}
      />,
    );
    expect(container.querySelector("div.empty")).toBeTruthy();
  });

  it("draws_the_absence_first_and_the_route_beneath_it", () => {
    const { container } = render(
      <Empty
        absent="Nothing on the board yet"
        route={{ kind: "control", label: "Add spec", onPress: () => {} }}
      />,
    );
    expect(container.querySelector(".glow-empty-absent")!.textContent).toBe(
      "Nothing on the board yet",
    );
    const parts = [...container.querySelector(".empty")!.children].map((node) => node.className);
    expect(parts[0]).toBe("glow-empty-absent");
    expect(parts.at(-1)).toBe("glow-empty-route");
  });

  it("carries_a_sentence_between_the_absence_and_the_route_when_it_is_given_one", () => {
    // The design's own swatch has three lines, not two: the absence, a sentence saying
    // what a Task is, and the way in. The middle one is the caller's because it is the
    // only part of an empty state that is about the domain rather than about the shape.
    const { container } = render(
      <Empty
        absent="Nothing on the board yet"
        route={{ kind: "control", label: "Add spec", onPress: () => {} }}
      >
        A Task is one piece of delegated work.
      </Empty>,
    );
    expect(container.querySelector(".empty")!.textContent).toContain(
      "A Task is one piece of delegated work.",
    );
  });

  it("prints_the_users_own_chord_rather_than_a_literal_when_the_route_is_a_key", () => {
    // Through `Shortcut`, which reads the merged bindings, so a rebound chord prints as
    // whatever it was rebound to. A literal here would go stale the first time somebody
    // opened Settings, and it would do it silently: the sentence still reads correctly, it
    // just names the wrong key.
    const { container } = render(
      <Empty
        absent="No panes open"
        route={{
          kind: "chord",
          action: "pane.new",
          otherwise: "New pane in the palette",
          does: "opens a shell",
        }}
      />,
    );
    const cap = container.querySelector("kbd")!;
    expect(cap.textContent).toBeTruthy();
    expect(container.querySelector(".glow-empty-route")!.textContent).toContain("opens a shell");
  });

  it("falls_back_to_the_nouns_the_caller_chose_when_the_action_is_unbound", () => {
    // `Shortcut` requires an `otherwise` for exactly this, and the route carries it so a
    // caller cannot leave the sentence half-written for the path nobody testing on a stock
    // keymap will see.
    const { container } = render(
      <Empty
        absent="No panes open"
        route={{
          kind: "chord",
          action: "an.action.nothing.binds",
          otherwise: "New pane in the palette",
          does: "opens a shell",
        }}
      />,
    );
    expect(container.querySelector("kbd")).toBeNull();
    expect(container.querySelector(".glow-empty-route")!.textContent).toContain(
      "New pane in the palette",
    );
  });

  it("offers_a_ghost_button_when_the_route_is_a_control_and_calls_back_when_it_is_pressed", () => {
    const onPress = vi.fn();
    const { container } = render(
      <Empty
        absent="Nothing on the board yet"
        route={{ kind: "control", label: "Add spec", onPress }}
      />,
    );
    const button = container.querySelector<HTMLButtonElement>(".glow-button.is-ghost")!;
    expect(button.textContent).toBe("Add spec");
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("names_a_path_and_says_why_there_is_no_control_when_neither_exists", () => {
    // The route of last resort, and the reason is rendered rather than kept in a comment:
    // "Tervin reads this directory and never writes it" is the fact that explains why
    // there is no button, and an empty state that omitted it would look unfinished.
    const { container } = render(
      <Empty
        absent="This project has no workflows"
        route={{
          kind: "path",
          path: ".tervin/workflows/",
          because: "Tervin reads this directory and never writes it",
        }}
      />,
    );
    const way = container.querySelector(".glow-empty-route")!;
    expect(way.textContent).toContain(".tervin/workflows/");
    expect(way.textContent).toContain("Tervin reads this directory and never writes it");
    expect(container.querySelector("button")).toBeNull();
  });

  it("always_draws_a_route_because_the_type_admits_no_empty_state_without_one", () => {
    // The claim the union makes, checked at runtime as well: every one of the three
    // renders something under the absence, so "reports the absence and offers nothing",
    // the apology form the product-wide rule refuses, has no path through this component.
    const routes = [
      { kind: "chord", action: "pane.new", otherwise: "New pane in the palette", does: "opens a shell" },
      { kind: "control", label: "Add spec", onPress: () => {} },
      { kind: "path", path: ".tervin/", because: "read and never written" },
    ] as const;
    for (const route of routes) {
      const { container } = render(<Empty absent="Nothing yet" route={route} />);
      expect(container.querySelector(".glow-empty-route")!.textContent!.length).toBeGreaterThan(3);
      cleanup();
    }
  });
});
