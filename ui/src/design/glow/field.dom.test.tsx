/**
 * @vitest-environment jsdom
 *
 * The Field, in the four states `Components.dc.html` draws it in.
 *
 * Idle, resolved-and-masked, unset, and focused. Focus is the browser's; the other three
 * are the component's, and the middle one carries the rule the design sheet puts in its own
 * caption above the row:
 *
 * > A secret field takes the name of an environment variable, never a value. Nothing is
 * > stored.
 *
 * That is a *component* rule for the reason `docs/COMPONENTS.md` gives about the permission
 * card: the plausible, well-meant change is to show what the name resolves to so the reader
 * can check it, and it puts a credential on screen and into every screenshot of that
 * screen. So the assertions below are about what the field holds and about the shape of the
 * note beside it, and one of them is a refusal: the note is the caller's masked string and
 * this component has no path that could produce an unmasked one.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Field } from "./Field";

afterEach(cleanup);

describe("the Glow field", () => {
  it("draws_a_text_field_with_no_note_and_no_state_class", () => {
    const { container } = render(
      <Field label="Branch prefix" value="task/" onChange={() => {}} kind="text" />,
    );
    const input = container.querySelector<HTMLInputElement>("input.glow-field")!;
    expect(input.value).toBe("task/");
    expect(container.querySelector(".glow-field-note")).toBeNull();
  });

  it("labels_the_field_so_it_is_not_announced_as_an_unnamed_edit_box", () => {
    const { container } = render(
      <Field label="Branch prefix" value="task/" onChange={() => {}} kind="text" />,
    );
    const input = container.querySelector<HTMLInputElement>("input.glow-field")!;
    const label = container.querySelector("label")!;
    expect(label.textContent).toBe("Branch prefix");
    expect(label.getAttribute("for")).toBe(input.id);
    expect(input.id).toBeTruthy();
  });

  it("gives_two_fields_on_one_screen_two_different_ids", () => {
    // A fixed id puts a duplicate in the document and points both labels at the first
    // field, which is a failure `for` reports in no way at all.
    const { container } = render(
      <>
        <Field label="One" value="a" onChange={() => {}} kind="text" />
        <Field label="Two" value="b" onChange={() => {}} kind="text" />
      </>,
    );
    const ids = [...container.querySelectorAll("input")].map((node) => node.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("reports_what_was_typed", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Field label="Branch prefix" value="task/" onChange={onChange} kind="text" />,
    );
    fireEvent.change(container.querySelector("input")!, { target: { value: "feat/" } });
    expect(onChange).toHaveBeenCalledWith("feat/");
  });

  it("holds_the_name_of_an_environment_variable_and_never_a_value", () => {
    // The design's own caption. What is asserted is the whole of what a test can assert
    // here: the field's value is the name the caller passed, and the masked form arrives
    // separately as a note rather than through anything this component could resolve.
    const { container } = render(
      <Field
        label="API key"
        value="ANTHROPIC_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="resolved"
        note="resolves to sk-ant-••••4f2a"
      />,
    );
    const input = container.querySelector<HTMLInputElement>("input.glow-field")!;
    expect(input.value).toBe("ANTHROPIC_API_KEY");
    // A password input would be the wrong control: this holds a name, and hiding a name
    // makes it unreadable without protecting anything.
    expect(input.type).toBe("text");
  });

  it("draws_a_resolved_secrets_masked_note_in_green_mono", () => {
    const { container } = render(
      <Field
        label="API key"
        value="ANTHROPIC_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="resolved"
        note="resolves to sk-ant-••••4f2a"
      />,
    );
    const note = container.querySelector(".glow-field-note.is-resolved")!;
    expect(note.textContent).toBe("resolves to sk-ant-••••4f2a");
  });

  it("says_an_unset_variable_is_not_in_the_environment_and_marks_the_edge", () => {
    // The default sentence, because "unset" has exactly one thing to say and a caller
    // writing it out per field is a sentence that drifts. `is-unset` on the field is what
    // the red edge is keyed on; the note is what actually carries the fact.
    const { container } = render(
      <Field
        label="API key"
        value="OPENAI_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="unset"
      />,
    );
    expect(container.querySelector("input.glow-field.is-unset")).toBeTruthy();
    expect(container.querySelector(".glow-field-note.is-unset")!.textContent).toBe(
      "not set in your environment",
    );
  });

  it("lets_a_caller_say_something_more_specific_than_the_default_refusal", () => {
    const { container } = render(
      <Field
        label="API key"
        value="OPENAI_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="unset"
        note="not set in the environment this shell was launched from"
      />,
    );
    expect(container.querySelector(".glow-field-note.is-unset")!.textContent).toBe(
      "not set in the environment this shell was launched from",
    );
  });

  it("points_the_field_at_its_note_so_the_two_are_announced_together", () => {
    const { container } = render(
      <Field
        label="API key"
        value="OPENAI_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="unset"
      />,
    );
    const input = container.querySelector("input")!;
    const note = container.querySelector(".glow-field-note")!;
    expect(input.getAttribute("aria-describedby")).toBe(note.id);
  });
});
