/**
 * @vitest-environment jsdom
 *
 * The Toast, as `Tervin.dc.html`'s bottom-centre rail draws one.
 *
 * One toast and never the stack: the rail that positions them and the host that reads the
 * store arrive in phase 2b. What this component owns is the sentence, the tone on the dot
 * and the edge, the one action, and the two pointer events that stop and restart somebody
 * else's clock.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Toast } from "./Toast";
import type { ToastTone } from "../../lib/toasts";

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

const LAUNCHED = "Agent launched: Coder on Implement auth service";

describe("the Glow toast", () => {
  it("says_the_sentence_and_reports_itself_as_a_status_rather_than_an_alert", () => {
    // `status` is polite: it is read when the screen reader next pauses. `alert` interrupts
    // whatever is being said, which is right for a failure somebody has to act on and wrong
    // for a report that an agent started.
    const { container } = render(<Toast tone="info" text={LAUNCHED} />);
    const toast = container.querySelector(".glow-toast")!;
    expect(toast.getAttribute("role")).toBe("status");
    expect(container.querySelector(".glow-toast-text")!.textContent).toBe(LAUNCHED);
  });

  it("wears_one_class_per_tone_and_the_dot_takes_its_colour_from_that", () => {
    for (const tone of ["info", "good", "warn", "bad"] as ToastTone[]) {
      const { container } = render(<Toast tone={tone} text="x" />);
      expect(container.querySelector(`.glow-toast.is-${tone}`), tone).toBeTruthy();
      cleanup();
    }
    // The dot reads the tone through one custom property rather than four rules of its own,
    // which is the same recipe the pill uses and is what keeps a fifth tone one line.
    expect(rule(".glow-toast-dot")).toContain("background: var(--toast-ink)");
    expect(rule(".glow-toast.is-warn")).toContain("--toast-ink: var(--tervin-amber)");
  });

  it("declares_its_dot_decorative_because_the_sentence_beside_it_is_the_statement", () => {
    // `design/dots.test.ts` requires every dot in the product to say which of the two it is.
    // This one is the colour on a sentence, so announcing it would say the same thing twice
    // in a less useful way.
    const { container } = render(<Toast tone="bad" text="Worktree could not be created" />);
    const dot = container.querySelector(".glow-toast-dot")!;
    expect(dot.getAttribute("aria-hidden")).toBe("true");
    expect(dot.textContent).toBe("");
    // And it wears the shared `dot` class, which is what puts it inside that scan at all.
    expect(dot.className).toContain("dot ");
  });

  it("offers_the_action_it_was_given_and_calls_back", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <Toast tone="info" text={LAUNCHED} action={{ label: "View", onSelect }} />,
    );
    const action = container.querySelector<HTMLButtonElement>(".glow-toast-action")!;
    expect(action.textContent).toBe("View");
    fireEvent.click(action);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("names_its_action_by_the_test_id_it_was_given_and_by_nothing_when_it_was_not", () => {
    const { container } = render(
      <Toast
        tone="info"
        text={LAUNCHED}
        action={{ label: "Dismiss", testId: "notice-dismiss", onSelect: () => {} }}
      />,
    );
    expect(container.querySelector('[data-testid="notice-dismiss"]')).not.toBeNull();
    cleanup();
    const bare = render(
      <Toast tone="info" text={LAUNCHED} action={{ label: "View", onSelect: () => {} }} />,
    );
    expect(bare.container.querySelector(".glow-toast-action")!.hasAttribute("data-testid")).toBe(
      false,
    );
  });

  it("draws_no_control_at_all_where_there_is_nothing_to_do_about_it", () => {
    // And in particular no close button. A toast takes itself away, so a control offering
    // to do the one thing it was going to do is a control asking the reader for nothing.
    const { container } = render(<Toast tone="good" text="Worktree created" />);
    expect(container.querySelector("button")).toBeNull();
  });

  it("tells_the_caller_when_the_pointer_arrives_and_when_it_leaves", () => {
    // The clock belongs to the store, which cannot see a pointer. This is the half the
    // component owns, and without it a long sentence is taken away mid-read.
    const onHold = vi.fn();
    const onRelease = vi.fn();
    const { container } = render(
      <Toast tone="info" text={LAUNCHED} onHold={onHold} onRelease={onRelease} />,
    );
    const toast = container.querySelector(".glow-toast")!;
    fireEvent.pointerEnter(toast);
    expect(onHold).toHaveBeenCalledTimes(1);
    fireEvent.pointerLeave(toast);
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it("wears_is_leaving_only_while_the_store_says_it_is_going", () => {
    const { container, rerender } = render(<Toast tone="info" text={LAUNCHED} />);
    expect(container.querySelector(".glow-toast")!.className).not.toContain("is-leaving");
    rerender(<Toast tone="info" text={LAUNCHED} leaving />);
    expect(container.querySelector(".glow-toast")!.className).toContain("is-leaving");
  });

  it("draws_at_the_designs_height_elevation_and_two_timings", () => {
    // jsdom lays nothing out, so the geometry is read off the stylesheet: 44 tall,
    // elevation 3 because it floats over everything including the dialog that raised it,
    // and the two toast rungs on the enter and the exit.
    const toast = rule(".glow-toast");
    expect(toast).toContain("min-height: var(--h-44)");
    expect(toast).toContain("box-shadow: var(--tervin-elevation-3)");
    expect(toast).toContain("animation: glow-toast-in var(--motion-toast-in)");
    expect(rule(".glow-toast.is-leaving")).toContain(
      "animation: glow-toast-out var(--motion-toast-out)",
    );
    // The action is 28 rather than 32: a 32px control inside a 44px toast leaves six pixels
    // above and below, which reads as a button in a box rather than as an offer at the end
    // of a sentence.
    expect(rule(".glow-toast-action")).toContain("height: var(--h-28)");
  });
});
