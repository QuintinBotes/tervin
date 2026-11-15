/**
 * @vitest-environment jsdom
 *
 * The Modal, and the two promises `aria-modal="true"` makes that nothing in a browser
 * keeps.
 *
 * The attribute tells a screen reader the rest of the window is inert. The keyboard walks
 * straight out of the card unless something stops it, and focus lands on `<body>` when the
 * card goes unless something returns it. Both are asserted here rather than described,
 * because both are the kind of behaviour that looks correct in a screenshot and is broken
 * for exactly the people the attribute was written for.
 *
 * **The exit is asserted as a delay rather than as a picture.** jsdom runs no animation, so
 * what can be checked is that the card stays in the tree wearing `.is-leaving` after `open`
 * goes false and is gone once the exit has had its time. The duration itself is
 * `exit-timing.test.ts`'s, which reads it back out of `base.css`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Modal } from "./Modal";
import { MODAL_EXIT_MS } from "../tervin/exit-timing";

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

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** Two controls, which is the least a focus ring can be walked around. */
function Body() {
  return (
    <>
      <button type="button">First</button>
      <button type="button">Second</button>
    </>
  );
}

describe("the Glow modal", () => {
  it("draws_nothing_at_all_while_it_is_closed", () => {
    const { container } = render(
      <Modal
        open={false}
        title="Start agent run"
        onClose={() => {}}
        returnFocusTo={null}
        footer={null}
      >
        <Body />
      </Modal>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("is_a_dialog_that_claims_the_window_and_names_itself", () => {
    const { container } = render(
      <Modal
        open
        title="Start agent run"
        subtitle="Implement auth service"
        onClose={() => {}}
        returnFocusTo={null}
        footer={<button type="button">Launch agent</button>}
      >
        <Body />
      </Modal>,
    );
    const card = container.querySelector(".glow-modal")!;
    expect(card.getAttribute("role")).toBe("dialog");
    expect(card.getAttribute("aria-modal")).toBe("true");
    expect(card.getAttribute("aria-label")).toBe("Start agent run");
    expect(container.querySelector(".glow-modal-title")!.textContent).toBe("Start agent run");
    expect(container.querySelector(".glow-modal-subtitle")!.textContent).toBe(
      "Implement auth service",
    );
    expect(container.querySelector(".glow-modal-footer")!.textContent).toBe("Launch agent");
  });

  it("draws_no_subtitle_chip_where_the_dialog_is_about_nothing_in_particular", () => {
    const { container } = render(
      <Modal open title="Settings" onClose={() => {}} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    expect(container.querySelector(".glow-modal-subtitle")).toBeNull();
  });

  it("is_a_child_of_the_one_scrim_rather_than_of_a_wash_of_its_own", () => {
    // One wash in this product and one fade on it. Thirteen dialogs each writing their own
    // is the defect `design/overlays.test.ts` exists for, and the Glow card is a second
    // *card* on the same scrim rather than a second scrim.
    const { container } = render(
      <Modal open title="Start agent run" onClose={() => {}} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    const scrim = container.querySelector(".overlay-scrim")!;
    expect(scrim.firstElementChild!.className).toContain("glow-modal");
  });

  it("takes_the_keyboard_on_arrival_without_pressing_anything", () => {
    // The card itself and not its first control: the heading is what should be read on
    // arrival, and a dialog that focused its primary action would announce "Launch agent"
    // before saying what the dialog is.
    const { container } = render(
      <Modal open title="Start agent run" onClose={() => {}} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    expect(document.activeElement).toBe(container.querySelector(".glow-modal"));
  });

  it("keeps_tab_inside_the_card_it_says_is_modal", () => {
    // The claim `aria-modal` makes, tested from the end of the ring: Tab from the last
    // control lands on the first rather than walking into the workspace behind, which is
    // where it goes without a trap and where the reader cannot see it.
    const { container } = render(
      <Modal
        open
        title="Start agent run"
        onClose={() => {}}
        returnFocusTo={null}
        footer={<button type="button">Launch agent</button>}
      >
        <Body />
      </Modal>,
    );
    const buttons = [...container.querySelectorAll("button")];
    const last = buttons[buttons.length - 1]!;
    last.focus();
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);

    // And backwards, from the first, which is the half a forward-only trap gets wrong.
    fireEvent.keyDown(buttons[0]!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("puts_the_keyboard_back_on_the_control_that_opened_it", () => {
    vi.useFakeTimers();
    try {
      const opener = document.createElement("button");
      document.body.append(opener);

      const view = render(
        <Modal open title="Start agent run" onClose={() => {}} returnFocusTo={opener} footer={null}>
          <Body />
        </Modal>,
      );
      expect(document.activeElement).not.toBe(opener);

      view.rerender(
        <Modal
          open={false}
          title="Start agent run"
          onClose={() => {}}
          returnFocusTo={opener}
          footer={null}
        >
          <Body />
        </Modal>,
      );
      // Not yet: the card is still on screen for its exit, and moving focus out from under
      // it would put the ring somewhere the reader cannot see for those milliseconds.
      expect(document.activeElement).not.toBe(opener);

      act(() => {
        vi.advanceTimersByTime(MODAL_EXIT_MS);
      });
      expect(document.activeElement).toBe(opener);
      opener.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does_not_move_the_keyboard_when_it_is_mounted_closed", () => {
    // How every caller will render one: mounted with `open` false and flipped later. The
    // effect that returns focus fires on the first render as well as on the last, so
    // without a guard a page with three dialogs on it would hand the keyboard to whichever
    // opener was declared last, before anybody had pressed anything.
    const elsewhere = document.createElement("button");
    const opener = document.createElement("button");
    document.body.append(elsewhere, opener);
    elsewhere.focus();

    render(
      <Modal
        open={false}
        title="Start agent run"
        onClose={() => {}}
        returnFocusTo={opener}
        footer={null}
      >
        <Body />
      </Modal>,
    );
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
    opener.remove();
  });

  it("stays_on_screen_wearing_is_leaving_until_the_exit_has_had_its_time", () => {
    vi.useFakeTimers();
    try {
      const view = render(
        <Modal open title="Start agent run" onClose={() => {}} returnFocusTo={null} footer={null}>
          <Body />
        </Modal>,
      );
      view.rerender(
        <Modal
          open={false}
          title="Start agent run"
          onClose={() => {}}
          returnFocusTo={null}
          footer={null}
        >
          <Body />
        </Modal>,
      );
      const card = view.container.querySelector(".glow-modal")!;
      expect(card.className).toContain("is-leaving");

      act(() => {
        vi.advanceTimersByTime(MODAL_EXIT_MS);
      });
      expect(view.container.querySelector(".glow-modal")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes_on_escape_on_the_close_control_and_on_the_wash", () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal open title="Start agent run" onClose={onClose} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    const scrim = container.querySelector(".overlay-scrim")!;

    fireEvent.keyDown(scrim, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-modal-close")!);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(scrim);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("does_not_close_when_the_click_was_inside_the_card", () => {
    // The card stops the event, so pressing a control inside a dialog is not also a press
    // on the wash behind it. Without this every button in the dialog would dismiss it.
    const onClose = vi.fn();
    const { container } = render(
      <Modal open title="Start agent run" onClose={onClose} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    fireEvent.click(container.querySelector(".glow-modal")!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("names_the_close_control_so_a_glyph_is_not_the_whole_of_what_a_reader_is_told", () => {
    const { container } = render(
      <Modal open title="Start agent run" onClose={() => {}} returnFocusTo={null} footer={null}>
        <Body />
      </Modal>,
    );
    expect(container.querySelector(".glow-modal-close")!.getAttribute("aria-label")).toBe("Close");
  });

  it("draws_the_card_at_the_designs_width_corner_and_elevation", () => {
    // jsdom resolves no `var()` and lays nothing out, so the four numbers the design pins
    // are read off the stylesheet as text. 560 wide, the modal corner, elevation 3, and the
    // enter timed at `--motion-modal-in`.
    const card = rule(".glow-modal");
    expect(card).toContain("width: 560px");
    expect(card).toContain("border-radius: var(--radius-modal)");
    expect(card).toContain("box-shadow: var(--tervin-elevation-3)");
    expect(card).toContain("animation: glow-modal-in var(--motion-modal-in)");
    expect(rule(".glow-modal.is-leaving")).toContain(
      "animation: glow-modal-out var(--motion-modal-out)",
    );
  });
});
