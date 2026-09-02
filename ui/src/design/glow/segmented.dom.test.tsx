/**
 * @vitest-environment jsdom
 *
 * The Segmented control, in the five states `Components.dc.html` draws it in.
 *
 * Selected, hover, focus, "unmet need on its own face", and disabled. Two of those are the
 * browser's; the three a component decides are the selection, the unmet option and the
 * disabled group, and the middle one is the reason this component is not a radio group with
 * a `disabled` attribute on one option.
 *
 * **A segment whose need is unmet says so on its own face.** The design sheet's caption for
 * this row, and it is the honesty rule at the smallest scale the interface has: where
 * gVisor is not available the option does not read "gVisor" greyed out, it reads "runsc not
 * reported by docker". A greyed option with the original label is a control a reader will
 * keep pressing, and a hidden one is a capability the product has quietly stopped
 * mentioning. Both are worse than the sentence.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Segmented } from "./Segmented";

afterEach(cleanup);

const ISOLATION = [
  { id: "worktree", label: "Worktree" },
  { id: "container", label: "Container" },
  { id: "gvisor", label: "gVisor" },
];

describe("the Glow segmented control", () => {
  it("draws_one_option_per_entry_in_the_order_it_was_given", () => {
    const { container } = render(
      <Segmented options={ISOLATION} value="worktree" onChange={() => {}} />,
    );
    const options = [...container.querySelectorAll(".glow-segmented-option")];
    expect(options.map((node) => node.textContent)).toEqual(["Worktree", "Container", "gVisor"]);
  });

  it("marks_the_chosen_option_with_the_class_the_gradient_is_keyed_on_and_with_aria", () => {
    const { container } = render(
      <Segmented options={ISOLATION} value="container" onChange={() => {}} />,
    );
    const selected = container.querySelectorAll(".glow-segmented-option.is-selected");
    expect(selected.length).toBe(1);
    expect(selected[0]!.textContent).toBe("Container");
    expect(selected[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("tells_a_screen_reader_it_is_a_list_of_one_choice_rather_than_a_row_of_buttons", () => {
    const { container } = render(
      <Segmented options={ISOLATION} value="worktree" onChange={() => {}} />,
    );
    expect(container.querySelector(".glow-segmented")!.getAttribute("role")).toBe("tablist");
    expect(container.querySelector(".glow-segmented-option")!.getAttribute("role")).toBe("tab");
  });

  it("calls_back_with_the_id_of_the_option_that_was_chosen", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Segmented options={ISOLATION} value="worktree" onChange={onChange} />,
    );
    container.querySelectorAll<HTMLButtonElement>(".glow-segmented-option")[1]!.click();
    expect(onChange).toHaveBeenCalledWith("container");
  });

  it("puts_an_unmet_needs_reason_on_the_options_own_face_in_place_of_its_label", () => {
    const { container } = render(
      <Segmented
        options={[
          { id: "worktree", label: "Worktree" },
          { id: "gvisor", label: "gVisor", unmet: "runsc not reported by docker" },
        ]}
        value="worktree"
        onChange={() => {}}
      />,
    );
    const unmet = container.querySelector(".glow-segmented-option.is-unmet")!;
    expect(unmet.textContent).toBe("runsc not reported by docker");
    // Not hidden and not merely greyed: it is still in the document, and it is still the
    // option for gVisor, which is what `aria-label` keeps true for a screen reader.
    expect(unmet.getAttribute("aria-label")).toBe("gVisor: runsc not reported by docker");
  });

  it("refuses_to_choose_an_option_whose_need_is_unmet", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Segmented
        options={[
          { id: "worktree", label: "Worktree" },
          { id: "gvisor", label: "gVisor", unmet: "runsc not reported by docker" },
        ]}
        value="worktree"
        onChange={onChange}
      />,
    );
    const unmet = container.querySelector<HTMLButtonElement>(".is-unmet")!;
    expect(unmet.disabled).toBe(true);
    unmet.click();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("dims_the_whole_group_and_says_why_when_the_control_itself_cannot_be_used", () => {
    // The group's own reason, which is a different fact from an option's: "no Thread is
    // attached to this pane" is about the control, and "no image set in Settings" is about
    // one of its choices. Both are rendered; neither is a tooltip.
    const { container } = render(
      <Segmented
        options={[
          { id: "agent", label: "Agent" },
          { id: "terminal", label: "Terminal" },
        ]}
        value="agent"
        onChange={() => {}}
        disabled
        disabledReason="No Thread is attached to this pane"
      />,
    );
    expect(container.querySelector(".glow-segmented.is-disabled")).toBeTruthy();
    expect(container.querySelector(".glow-reason")!.textContent).toBe(
      "No Thread is attached to this pane",
    );
    for (const option of container.querySelectorAll<HTMLButtonElement>(".glow-segmented-option")) {
      expect(option.disabled).toBe(true);
    }
  });

  it("draws_no_reason_element_while_every_option_is_available", () => {
    const { container } = render(
      <Segmented options={ISOLATION} value="worktree" onChange={() => {}} />,
    );
    expect(container.querySelector(".glow-reason")).toBeNull();
  });
});
