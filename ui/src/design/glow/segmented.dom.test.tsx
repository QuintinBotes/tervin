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
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Segmented } from "./Segmented";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The two candidate roots the other readers in this directory try, and for their reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's body, read as text: jsdom resolves no `var()` and lays nothing out. */
function rule(selector: string): string {
  const found = new RegExp(
    `${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  expect(found, `no rule for ${selector}`).not.toBeNull();
  return found![1]!.replace(/\s+/g, " ").trim();
}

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

  it("renders_at_the_form_rung_unless_a_caller_asks_for_the_band", () => {
    // Two rungs, named as roles the way `Button`'s four are. `form` is a control in a form
    // and stays the default, because that is what Settings and the launch modal's isolation
    // picker are. `chip` is the design's own figure for this control in a *band*:
    // `Tervin.dc.html:255` draws the composer's route toggle and `:314` the dock's view
    // switch, both 28 tall at the chip corner with 11.5px labels.
    const form = render(<Segmented options={ISOLATION} value="worktree" onChange={() => {}} />);
    expect(form.container.querySelector(".glow-segmented.is-form")).toBeTruthy();
    cleanup();

    const chip = render(
      <Segmented options={ISOLATION} value="worktree" onChange={() => {}} size="chip" />,
    );
    expect(chip.container.querySelector(".glow-segmented.is-chip")).toBeTruthy();
  });

  it("moves_the_height_the_corner_and_the_type_together_at_the_band_rung", () => {
    // All three, because a rung is the three of them: a 28px control at the button corner
    // is a squashed form control, and one whose label is still at the control type rung is
    // the largest text in a row of metadata. That is the same argument `.glow-button.is-band`
    // makes, reached here from the design's own numbers rather than from ours.
    const chip = rule(".glow-segmented.is-chip");
    expect(chip).toContain("height: var(--h-28)");
    expect(chip).toContain("border-radius: var(--radius-chip)");
    expect(rule(".glow-segmented.is-chip .glow-segmented-option:not(.is-unmet)")).toContain(
      "font-size: var(--text-meta)",
    );

    // And the unmet option keeps its own smaller rung, which is what `:not()` is for: that
    // label is a *sentence* rather than a word, and this selector would otherwise outrank
    // it and put a reason back up at the label's size in the narrowest control here.
    expect(rule(".glow-segmented-option.is-unmet")).toContain("font-size: var(--text-chip)");
  });
});
