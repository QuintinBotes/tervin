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
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Field } from "./Field";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector, comments left in place. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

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

  it("sets_a_secret_name_in_mono_and_leaves_an_ordinary_text_field_in_the_interface_face", () => {
    // Two halves of one decision, and the second is the one that gets lost. A variable's
    // name reads as machine vocabulary because of the caps, the underscores and the fixed
    // advance; a branch prefix is not machine vocabulary, and a text input set in mono
    // looks like a terminal. The class is what carries it, so the class is what is
    // asserted on both sides.
    const secret = render(
      <Field
        label="API key"
        value="ANTHROPIC_API_KEY"
        onChange={() => {}}
        kind="secret-name"
        state="resolved"
        note="resolves to sk-ant-••••4f2a"
      />,
    );
    expect(secret.container.querySelector("input.glow-field.is-secret-name")).toBeTruthy();
    cleanup();

    const text = render(
      <Field label="Branch prefix" value="task/" onChange={() => {}} kind="text" />,
    );
    const plain = text.container.querySelector("input.glow-field")!;
    expect(plain.classList.contains("is-secret-name")).toBe(false);
  });

  it("puts_the_mono_face_on_the_secret_name_modifier_rather_than_on_every_field", () => {
    // The stylesheet's half of the same claim, read as text because jsdom resolves no
    // `var()`. `.glow-field` carried `--font-meta` when this component was written, which
    // set every text input in the product's settings in mono; the face belongs to the kind.
    expect(rule(".glow-field")).not.toContain("font-family");
    expect(rule(".glow-field.is-secret-name")).toContain("font-family: var(--font-meta)");
  });

  it("passes_a_placeholder_a_test_id_and_a_key_handler_straight_through", () => {
    // Three attributes a settings form needs and this component does not decide. The
    // placeholder is never the name, which is why `label` stays required: a placeholder
    // disappears the moment somebody types, so a field named only by one has no name at
    // all once it has a value in it.
    const submitted: string[] = [];
    const { container } = render(
      <Field
        label="Command"
        value=""
        onChange={() => {}}
        kind="text"
        placeholder="gemini --experimental-acp"
        testId="add-acp-command"
        onKeyDown={(event) => submitted.push(event.key)}
      />,
    );
    const input = container.querySelector("input")!;
    expect(input.getAttribute("placeholder")).toBe("gemini --experimental-acp");
    expect(input.getAttribute("data-testid")).toBe("add-acp-command");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(submitted).toEqual(["Enter"]);

    // And the name is still the label rather than the placeholder, which is the half the
    // three of them must not quietly take over.
    expect(container.querySelector("label")!.textContent).toBe("Command");
    expect(container.querySelector("label")!.getAttribute("for")).toBe(input.id);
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

  it("turns_the_browsers_own_helpers_off_where_the_content_is_not_english", () => {
    // A search box over paths, commands and identifiers is the case both props exist for.
    // Left on, the red underline reports every path segment as a spelling mistake, and the
    // autofill menu offers the reader's own address over a filter they are typing into.
    // Both are off by the call site asking rather than by this component deciding, because
    // a field taking a person's name wants both on and the component cannot tell which it
    // is: `kind` says what the value is for and not what language it is in.
    const { container } = render(
      <Field
        label="Filter"
        value=""
        onChange={() => {}}
        kind="text"
        spellCheck={false}
        autoComplete="off"
      />,
    );
    const input = container.querySelector("input")!;
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("autocomplete")).toBe("off");
  });

  it("leaves_both_helpers_to_the_browser_where_the_call_site_says_nothing", () => {
    // The other half, and it is what keeps the pair a decision rather than a default: a
    // field with prose in it should be spell-checked, and turning either off everywhere
    // would be this library overriding the browser for every caller on the strength of the
    // few that asked.
    const { container } = render(
      <Field label="Name" value="" onChange={() => {}} kind="text" />,
    );
    const input = container.querySelector("input")!;
    expect(input.getAttribute("spellcheck")).toBeNull();
    expect(input.getAttribute("autocomplete")).toBeNull();
  });
});
