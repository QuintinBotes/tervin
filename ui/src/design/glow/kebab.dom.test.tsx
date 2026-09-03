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

describe("the keyboard the menu role promises", () => {
  /** The sheet's rows, in document order. */
  function rows(container: HTMLElement): HTMLButtonElement[] {
    return [...container.querySelectorAll<HTMLButtonElement>(".glow-kebab-row")];
  }

  /**
   * The rows a walk can land on.
   *
   * `ITEMS` opens with a disabled row, which is the design file's own state and is what
   * makes these assertions worth writing against it rather than against a tidy list: the
   * first row of the sheet and the first row of the walk are different rows.
   */
  function walkable(container: HTMLElement): HTMLButtonElement[] {
    return rows(container).filter((row) => !row.disabled);
  }

  /** A menu open with the keyboard already inside it. */
  function opened(items = ITEMS) {
    const view = render(<Kebab items={items} />);
    const trigger = view.container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    // `detail: 0` is what a click produced by Enter or Space on a button carries: there is
    // no pointer, so there is no click count. It is how the component tells the two apart.
    fireEvent.click(trigger, { detail: 0 });
    return { ...view, trigger };
  }

  it("lands_on_the_first_row_when_the_menu_is_opened_from_the_keyboard", () => {
    const view = opened();
    expect(document.activeElement).toBe(walkable(view.container)[0]);
    // And exactly one row is in the tab order, which is the other half of the roving
    // pattern: six rows that each stopped Tab would make the menu a corridor.
    const stops = rows(view.container).filter((row) => row.tabIndex === 0);
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBe(document.activeElement);
  });

  it("leaves_the_keyboard_where_it_was_when_the_menu_is_opened_with_a_pointer", () => {
    // The platform's behaviour, and the reason the focused row is a state rather than a
    // constant: moving the keyboard into a sheet somebody opened with the mouse takes it
    // away from wherever they were typing.
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    trigger.focus();
    fireEvent.click(trigger, { detail: 1 });
    expect(document.activeElement).toBe(trigger);
  });

  it("opens_on_arrow_down_from_a_closed_trigger_and_lands_on_the_first_row", () => {
    const { container } = render(<Kebab items={ITEMS} />);
    const trigger = container.querySelector<HTMLButtonElement>(".glow-kebab-trigger")!;
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(container.querySelector(".glow-kebab")).toBeTruthy();
    expect(document.activeElement).toBe(walkable(container)[0]);
  });

  it("walks_down_the_rows_and_wraps_at_the_bottom", () => {
    const view = opened();
    const all = walkable(view.container);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(all[1]);
    for (let i = 1; i < all.length; i++) {
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    }
    // Round to the top rather than stopping: a walk that stops at the end makes the last
    // row a dead end, and the reader cannot tell a menu that ended from a key that failed.
    expect(document.activeElement).toBe(all[0]);
  });

  it("walks_up_the_rows_and_wraps_at_the_top", () => {
    const view = opened();
    const all = walkable(view.container);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(all[all.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(all[all.length - 2]);
  });

  it("reaches_the_ends_with_home_and_end", () => {
    const view = opened();
    const all = walkable(view.container);
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement).toBe(all[all.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(document.activeElement).toBe(all[0]);
  });

  it("steps_over_a_disabled_row_because_a_disabled_row_cannot_take_focus_at_all", () => {
    // The refusal is the native `disabled` attribute, which is what makes the browser
    // decline the press rather than a promise this component keeps itself; a disabled
    // button is not focusable, so the walk has no choice. What that costs is that a reader
    // never lands on the dimmed row and so never hears its `aria-describedby` - and what
    // pays for it is that the reason is the sheet's own footer, on screen the whole time.
    const view = opened([
      { label: "Edit spec", onSelect: () => {} },
      { label: "Start agent run", disabled: true, onSelect: () => {} },
      { label: "Duplicate", onSelect: () => {} },
    ]);
    const all = rows(view.container);
    expect(document.activeElement).toBe(all[0]);
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(all[2]);
    // And the row it stepped over is not a tab stop either, so Tab cannot reach what the
    // arrows will not.
    expect(all[1]!.tabIndex).toBe(-1);
  });
});
