/**
 * @vitest-environment jsdom
 *
 * The Kebab, in the states `Components.dc.html`'s "Kebab, first item disabled with its
 * reason" draws.
 *
 * The design sheet shows one menu: six rows, the first of them disabled, the last of them
 * destructive, and a reason at the foot in amber, "Resolve open questions in this spec
 * first". Every one of those is a decision this component makes rather than a style, so
 * every one is asserted.
 *
 * **The reason is in the footer rather than beside the row, and that is the deviation from
 * the product's usual rule.** Every other disabled control in the Glow set renders its
 * reason as text beside itself; a menu row is 32px of a 240px sheet with no space beside
 * it, so the sentence moves to the foot of the same sheet, where it is on screen at the
 * moment the row is read. `aria-describedby` from the row to the footer is what keeps the
 * two joined for somebody who is not reading them as a picture.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Kebab, type KebabItem } from "./Kebab";

afterEach(cleanup);

const ITEMS: KebabItem[] = [
  { label: "Start agent run", key: "⌘⏎", disabled: true, onSelect: () => {} },
  { label: "Edit spec", onSelect: () => {} },
  { label: "View trail", onSelect: () => {} },
  { label: "Duplicate", onSelect: () => {} },
  { label: "Archive", onSelect: () => {} },
  { label: "Delete", danger: true, onSelect: () => {} },
];

describe("the Glow kebab", () => {
  it("is_a_closed_trigger_until_it_is_pressed", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector(".glow-kebab-trigger")!;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(container.querySelector(".glow-kebab")).toBeNull();
  });

  it("names_itself_so_a_glyph_is_not_the_whole_of_what_a_reader_is_told", () => {
    // The trigger draws `⋮` and nothing else. Without a name it is announced as "button"
    // and a reader has no way to know what it opens.
    const { container } = render(<Kebab items={ITEMS} />);
    expect(container.querySelector(".glow-kebab-trigger")!.getAttribute("aria-label")).toBe(
      "More actions",
    );
  });

  it("opens_a_menu_of_every_item_in_the_order_it_was_given", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);

    const menu = container.querySelector(".glow-kebab")!;
    expect(menu.getAttribute("role")).toBe("menu");
    const rows = [...menu.querySelectorAll(".glow-kebab-row")];
    expect(rows.map((row) => row.textContent)).toEqual([
      "Start agent run⌘⏎",
      "Edit spec",
      "View trail",
      "Duplicate",
      "Archive",
      "Delete",
    ]);
  });

  it("draws_a_rows_chord_where_it_has_one_and_nothing_where_it_does_not", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    const keys = [...container.querySelectorAll(".glow-kebab-key")];
    expect(keys.map((key) => key.textContent)).toEqual(["⌘⏎"]);
  });

  it("marks_a_destructive_row_so_it_is_not_the_same_as_the_five_above_it", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    const danger = container.querySelectorAll(".glow-kebab-row.is-danger");
    expect(danger.length).toBe(1);
    expect(danger[0]!.textContent).toBe("Delete");
  });

  it("calls_back_for_the_row_that_was_chosen_and_closes_the_menu_behind_it", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <Kebab items={[{ label: "Edit spec", onSelect }, ...ITEMS.slice(1)]} />,
    );
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    fireEvent.click(container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")[0]!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".glow-kebab")).toBeNull();
  });

  it("puts_the_first_disabled_rows_reason_in_the_menus_footer_in_the_designs_own_words", () => {
    const { container } = render(
      <Kebab items={ITEMS} disabledReason="Resolve open questions in this spec first" />,
    );
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);

    const footer = container.querySelector(".glow-kebab-reason.glow-reason")!;
    expect(footer.textContent).toBe("Resolve open questions in this spec first");

    // And the row it belongs to points at it, so the reason is not merely nearby.
    const first = container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")[0]!;
    expect(first.disabled).toBe(true);
    expect(first.getAttribute("aria-describedby")).toBe(footer.id);
  });

  it("draws_no_footer_where_no_row_is_disabled", () => {
    const { container } = render(<Kebab items={ITEMS.slice(1)} />);
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    expect(container.querySelector(".glow-kebab-reason")).toBeNull();
  });

  it("does_not_run_a_disabled_row_and_leaves_the_menu_open_if_one_is_pressed", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <Kebab
        items={[{ label: "Start agent run", disabled: true, onSelect }, ...ITEMS.slice(1)]}
        disabledReason="Resolve open questions in this spec first"
      />,
    );
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    fireEvent.click(container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")[0]!);
    expect(onSelect).not.toHaveBeenCalled();
    expect(container.querySelector(".glow-kebab")).toBeTruthy();
  });

  it("closes_on_escape_from_a_row_and_puts_the_keyboard_back_on_the_trigger", () => {
    // The defect this is written for: the handler was on the trigger, and the rows are
    // siblings of it rather than descendants, so the moment focus was in a row the key
    // event reached nothing. Pressing Escape from the trigger passed the whole time.
    //
    // The second half matters as much as the first. Closing removes the element the
    // keyboard is on, and a browser drops focus on `<body>` when that happens, which is
    // the far end of the tab order from where the reader was.
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    fireEvent.click(trigger);

    const row = container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")[2]!;
    row.focus();
    expect(document.activeElement).toBe(row);

    fireEvent.keyDown(row, { key: "Escape" });
    expect(container.querySelector(".glow-kebab")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes_on_escape_because_a_menu_that_only_a_pointer_can_dismiss_is_a_trap", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    fireEvent.click(trigger);
    expect(container.querySelector(".glow-kebab")).toBeTruthy();

    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(container.querySelector(".glow-kebab")).toBeNull();
  });
});

describe("the same sheet behind something other than the glyph", () => {
  it("draws_the_callers_trigger_and_names_it_rather_than_calling_it_more_actions", () => {
    // The shell's identity is this menu opened from an avatar and a name. The alternative
    // was a second menu: two implementations of rows, chords, Escape and focus return, one
    // of which would get the next fix.
    const { container, getByText } = render(
      <Kebab items={ITEMS} trigger={<span>Quintin Botes</span>} triggerLabel="Tervin" />,
    );

    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    expect(getByText("Quintin Botes")).toBeTruthy();
    expect(trigger.getAttribute("aria-label")).toBe("Tervin");
    // The 24px square is undone rather than overridden piecemeal: a trigger holding an
    // avatar, a name and a chevron is a control with a shape of its own.
    expect(trigger.className).toContain("is-custom");
  });

  it("keeps_the_glyph_and_its_own_name_when_no_trigger_is_given", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    expect(trigger.getAttribute("aria-label")).toBe("More actions");
    expect(trigger.className).not.toContain("is-custom");
    // The kebab glyph is a character in a fixed slot rather than a path: `⋮` is in
    // neither bundled subset, so the platform supplies it.
    expect(trigger.querySelector(".glow-glyph-kebab")).toBeTruthy();
  });

  it("draws_a_footer_that_is_about_the_menu_under_the_reason_that_is_about_a_row", () => {
    // Two kinds of sentence, and the order is the argument: a reason is joined to the row
    // it explains by `aria-describedby`, so it stays next to the rows; a fact about the
    // application has no row and goes last.
    const { container } = render(
      <Kebab
        items={ITEMS}
        disabledReason="Resolve open questions in this spec first"
        footer={<span>Version 2.2.0</span>}
      />,
    );
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);

    const sheet = container.querySelector(".glow-kebab")!;
    const reason = sheet.querySelector(".glow-kebab-reason")!;
    const footer = sheet.querySelector(".glow-kebab-footer")!;
    expect(footer.textContent).toBe("Version 2.2.0");
    expect(
      reason.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the application's own line was drawn above a row's reason",
    ).toBeTruthy();
  });

  it("draws_no_footer_when_the_caller_passes_none", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!);
    expect(container.querySelector(".glow-kebab-footer")).toBeNull();
  });
});
