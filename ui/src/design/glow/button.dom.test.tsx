/**
 * @vitest-environment jsdom
 *
 * The Button, in the nine states `Components.dc.html` draws it in.
 *
 * Five of the nine are the browser's (hover, focus and pressed on each variant) and are
 * the stylesheet's to answer, so `design/motion.test.ts` and `design/chrome.test.ts` hold
 * those. What is left for a mounted test is the four a component decides: which variant,
 * which rung, whether the press happens, and the one the design sheet puts in its own
 * caption above the row: *a disabled control is never silent; the reason sits beside it in
 * a sentence.*
 *
 * That caption is the reason this file exists rather than being folded into a source scan.
 * A `title` attribute passes every grep for "does the reason exist" and is invisible to a
 * reader who never hovers, unreachable from a keyboard and absent on a touch device. So the
 * assertions below are on rendered text, on the accessible relationship between the reason
 * and the control, and on the *absence* of the tooltip that would have looked like a fix.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Button } from "./Button";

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

describe("the Glow button", () => {
  it("draws_a_primary_button_with_the_class_the_gradient_and_the_glow_are_keyed_on", () => {
    // `.is-primary` is one of the three selectors `design/live.ts` lets carry the gradient
    // at rest, and it is the whole of why a primary button may be filled and may glow
    // while nothing is happening. Losing the class loses both, silently.
    const { container } = render(
      <Button variant="primary" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector<HTMLButtonElement>(".glow-button.is-primary")!;
    expect(button.textContent).toBe("Launch agent");
    expect(button.disabled).toBe(false);
  });

  it("draws_a_ghost_button_with_no_fill_class_at_all", () => {
    const { container } = render(
      <Button variant="ghost" onClick={() => {}}>
        Cancel
      </Button>,
    );
    const button = container.querySelector(".glow-button.is-ghost")!;
    expect(button.classList.contains("is-primary")).toBe(false);
  });

  it("draws_a_danger_button_filled_with_the_state_red_and_no_glow_on_it", () => {
    // The third variant, and it is a vocabulary decision rather than a value: a press that
    // *stops* something already under way, drawn by swapping a primary's fill in place —
    // `Tervin.dc.html:626-637` turns the composer's Send into a red Stop on the same square.
    //
    // The glow is asserted absent rather than left unmentioned. A primary carries
    // `--tervin-glow-violet` at rest, and a danger button that inherited it would be a red
    // control with a violet halo saying two things at once; the design's own `sendGlow` goes
    // to `"none"` at exactly this moment.
    const { container } = render(
      <Button variant="danger" onClick={() => {}}>
        Stop
      </Button>,
    );
    const button = container.querySelector(".glow-button.is-danger")!;
    expect(button.textContent).toBe("Stop");
    expect(button.classList.contains("is-primary")).toBe(false);

    const danger = rule(".glow-button.is-danger");
    expect(danger).toContain("background: var(--tervin-red)");
    expect(danger).not.toContain("box-shadow");
    // The page and not `--tervin-accent-ink`: each chrome picks its red to read against its
    // own page, so the page is what reads back on it in all three. `accent-ink` is the ink
    // for the *accent* and is white under Graphite, which on that chrome's light red is
    // about 2.3:1.
    expect(danger).toContain("color: var(--tervin-bg)");
  });

  it("gives_danger_the_primarys_own_hover_press_and_disabled_rather_than_a_second_set", () => {
    // The two are one control with two fills, and a destructive button that answered the
    // pointer differently would be a second control that happens to look alike. The
    // disabled treatment in particular has to be the primary's: a red at 40% is still red,
    // which is the same argument `replaces_a_disabled_primarys_fill_rather_than_dimming_it`
    // makes one variant over.
    expect(rule(".glow-button.is-danger:hover:not(:disabled)")).toContain("brightness(1.08)");
    expect(rule(".glow-button.is-danger:active:not(:disabled)")).toContain(
      "transform: scale(0.98)",
    );
    const off = rule(".glow-button.is-danger:disabled");
    expect(off).toContain("opacity: 1");
    expect(off).toContain("color-mix(in srgb, var(--tervin-ink) 6%, transparent)");
  });

  it("takes_the_form_rung_by_default_and_the_other_three_when_asked", () => {
    // Roles rather than sizes: 28 is a control inside a chrome band, 32 is a control inside
    // a row of content, 36 is a form control, 44 is the action that ends a dialog. The
    // default is the form rung because that is where most of them live.
    const rungs: Array<[undefined | "band" | "inline" | "form" | "modal", string]> = [
      [undefined, "is-form"],
      ["band", "is-band"],
      ["inline", "is-inline"],
      ["form", "is-form"],
      ["modal", "is-modal"],
    ];
    for (const [size, expected] of rungs) {
      const { container } = render(
        <Button variant="ghost" size={size} onClick={() => {}}>
          x
        </Button>,
      );
      expect(container.querySelector(`.glow-button.${expected}`), `${size} rung`).toBeTruthy();
      cleanup();
    }
  });

  it("calls_back_when_it_is_pressed", () => {
    const onClick = vi.fn();
    const { container } = render(
      <Button variant="primary" onClick={onClick}>
        Launch agent
      </Button>,
    );
    container.querySelector<HTMLButtonElement>(".glow-button")!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders_a_disabled_primary_buttons_reason_beside_it_as_a_sentence", () => {
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model to launch" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector<HTMLButtonElement>(".glow-button")!;
    expect(button.disabled).toBe(true);
    // The tooltip is the thing this rule exists to refuse, so its absence is asserted
    // rather than assumed.
    expect(button.getAttribute("title")).toBeNull();
    expect(container.querySelector(".glow-reason")!.textContent).toBe("Pick a model to launch");
  });

  it("renders_a_disabled_ghost_buttons_reason_the_same_way", () => {
    // Both variants, because the two disabled treatments differ in the stylesheet: the
    // primary's fill is replaced and the ghost's opacity drops. A rule written for one is
    // exactly how the other ends up silent.
    const { container } = render(
      <Button
        variant="ghost"
        disabled
        disabledReason="Write a note before sending this back"
        onClick={() => {}}
      >
        Send back
      </Button>,
    );
    expect(container.querySelector(".glow-reason")!.textContent).toBe(
      "Write a note before sending this back",
    );
  });

  it("points_the_button_at_its_reason_so_a_screen_reader_reads_the_two_together", () => {
    // Text beside a control is not automatically part of it. `aria-describedby` is what
    // makes "Launch agent, dimmed" arrive as "Launch agent, Pick a model to launch" rather
    // than as two unrelated announcements a reader has to connect.
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model to launch" onClick={() => {}}>
        Launch agent
      </Button>,
    );
    const button = container.querySelector(".glow-button")!;
    const reason = container.querySelector(".glow-reason")!;
    expect(reason.id).toBeTruthy();
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
  });

  it("gives_two_disabled_buttons_on_one_screen_two_different_reason_ids", () => {
    // A fixed id would make the second reason unreachable and would put a duplicate id in
    // the document, which is the failure `aria-describedby` fails at silently.
    const { container } = render(
      <>
        <Button variant="primary" disabled disabledReason="Pick a model" onClick={() => {}}>
          Launch
        </Button>
        <Button variant="ghost" disabled disabledReason="Write a note" onClick={() => {}}>
          Send back
        </Button>
      </>,
    );
    const ids = [...container.querySelectorAll(".glow-reason")].map((node) => node.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("does_not_call_back_while_it_is_disabled", () => {
    const onClick = vi.fn();
    const { container } = render(
      <Button variant="primary" disabled disabledReason="Pick a model" onClick={onClick}>
        Launch
      </Button>,
    );
    container.querySelector<HTMLButtonElement>(".glow-button")!.click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("brightens_the_primary_fill_on_hover_and_shrinks_it_on_press_at_the_designs_figures", () => {
    // Two numbers nothing else in the repository holds. They are the design file's own,
    // `filter: brightness(1.08)` and `transform: scale(0.98)`, and they are the kind of
    // value that drifts because either one still looks deliberate at any figure. jsdom
    // applies no hover and no active state, so the claim is read off the stylesheet as
    // text, which is what `design/motion.test.ts` and `design/accent.test.ts` do with the
    // declarations they hold.
    //
    // The hover is brightness rather than a second fill because the fill is a gradient and
    // a gradient has no hover token: `--tervin-accent-fill-hover` is one colour and would
    // flatten the control at the moment somebody is pointing at it.
    expect(rule(".glow-button.is-primary:hover:not(:disabled)")).toContain(
      "filter: brightness(1.08)",
    );
    expect(rule(".glow-button.is-primary:active:not(:disabled)")).toContain(
      "transform: scale(0.98)",
    );
  });

  it("replaces_a_disabled_primarys_fill_rather_than_dimming_it", () => {
    // The other half of the disabled treatment, and the reason the two variants differ.
    // `base.css` dims a disabled control with opacity, which is right for an outlined one
    // and wrong here: a gradient at 40% is still a gradient, so the loudest control in the
    // view would go on looking like the thing to press. The ghost keeps the dim.
    const primary = rule(".glow-button.is-primary:disabled");
    expect(primary).toContain("opacity: 1");
    expect(primary).toContain("box-shadow: none");
    expect(primary).toContain("color-mix(in srgb, var(--tervin-ink) 6%, transparent)");
    expect(rule(".glow-button.is-ghost:disabled")).toContain("opacity: 0.4");
  });

  it("draws_no_reason_element_while_it_is_enabled", () => {
    const { container } = render(
      <Button variant="primary" onClick={() => {}}>
        Launch
      </Button>,
    );
    expect(container.querySelector(".glow-reason")).toBeNull();
  });

  it("takes_a_name_for_a_button_whose_child_is_a_glyph_and_none_otherwise", () => {
    // The prop arrived with the run timeline's transport, which is the library's first
    // icon-only button: a `<button>` containing one `aria-hidden` SVG has no accessible name
    // at all and is announced as "button" and nothing else.
    //
    // Both halves, because the second is the mistake the first invites. A button with
    // visible words already has a name, and an `aria-label` beside them *replaces* what the
    // reader sees with what the author wrote, which is how a control comes to be announced
    // as something other than what it says. So the attribute is absent unless asked for.
    const named = render(
      <Button variant="ghost" size="inline" label="Pause" onClick={() => {}}>
        <svg aria-hidden="true" />
      </Button>,
    );
    expect(named.container.querySelector("button")!.getAttribute("aria-label")).toBe("Pause");
    cleanup();

    const worded = render(
      <Button variant="ghost" onClick={() => {}}>
        Cancel
      </Button>,
    );
    expect(worded.container.querySelector("button")!.getAttribute("aria-label")).toBeNull();
  });

  it("draws_the_band_rung_at_the_filter_chips_height_and_the_metadata_type_rung", () => {
    // The rung the shell's 28px bands needed, and it is a rung rather than a squeeze: 28 is
    // `--h-28`, which the filter chip already stands at. The type drops with it, to the
    // 11.5px the metadata around such a band is set in, which is the same decision
    // `base.css` records at `.btn-xs`, and the reason this is not simply "a short button".
    const band = rule(".glow-button.is-band");
    expect(band).toContain("height: var(--h-28)");
    expect(band).toContain("font-size: var(--text-meta)");

    // And it is not the chip's own rule wearing a button's name: a chip takes no pressed
    // state, and this rung exists because two toggles in the shell live in 28px bands.
    expect(band).not.toContain("border-radius");
  });

  it("announces_a_disclosure_as_one_rather_than_as_a_two_position_switch", () => {
    // A disclosure is not a toggle, and the difference is what a screen reader is told:
    // `aria-pressed` announces a control with two positions and `aria-expanded` announces
    // a control that reveals something, with `aria-controls` naming what. Settings files
    // eight sections behind one of these each.
    const { container } = render(
      <Button variant="ghost" size="band" expanded={false} controls="body-keys" onClick={() => {}}>
        Show
      </Button>,
    );
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-controls")).toBe("body-keys");
    // Not a toggle as well: two announcements of one state is one of them being wrong.
    expect(button.getAttribute("aria-pressed")).toBeNull();
  });

  it("refuses_half_a_disclosure_in_the_type_and_draws_neither_half_if_one_gets_past_it", () => {
    // `aria-controls` without `aria-expanded` is a claim a reader cannot follow, and the
    // props are a union so that the pair cannot be written apart at all. The
    // `@ts-expect-error` *is* the assertion for that half: it fails the build if the
    // combination ever compiles again, which is the only way a type rule can be tested from
    // here.
    const { container } = render(
      // @ts-expect-error `controls` without `expanded` is not a ButtonProps.
      <Button variant="ghost" controls="body-keys" onClick={() => {}}>
        Reload
      </Button>,
    );
    // And the runtime keeps the guard, which is not redundant with the union: a caller who
    // casts to `ButtonProps` is past the type and still may not put an `aria-controls` on a
    // button that discloses nothing.
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-expanded")).toBeNull();
    expect(button.getAttribute("aria-controls")).toBeNull();
  });

  it("passes_a_title_a_pressed_state_a_description_and_a_test_id_straight_through", () => {
    // Four attributes the shell needs and none of them a style decision. The status bar's
    // inspector toggle is the control they arrived for: it is found by a test id in four
    // files, it carries the whole of a refusal in its tooltip, and it says whether the
    // column it toggles is open.
    const { container } = render(
      <Button
        variant="ghost"
        size="band"
        title="The context inspector · ⌘B"
        pressed
        describedBy="why-not"
        testId="bar-inspector"
        onClick={() => {}}
      >
        hide inspector
      </Button>,
    );
    const button = container.querySelector("button")!;
    expect(button.getAttribute("title")).toBe("The context inspector · ⌘B");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("why-not");
    expect(button.getAttribute("data-testid")).toBe("bar-inspector");
    // Absent rather than empty on a button that asks for none of them, so a control with
    // nothing to add does not acquire an attribute a screen reader has to read past.
    cleanup();
    const plain = render(
      <Button variant="ghost" onClick={() => {}}>
        Cancel
      </Button>,
    ).container.querySelector("button")!;
    for (const attribute of ["title", "aria-pressed", "aria-expanded", "aria-describedby", "data-testid"]) {
      expect(plain.hasAttribute(attribute), `a plain button carries ${attribute}`).toBe(false);
    }
  });

  it("announces_whether_a_disclosures_content_is_expanded", () => {
    // `controls` on both arms because the type admits no disclosure without one, and the
    // id is asserted across the rerender: the region a button names must not change when
    // only its open state does.
    const { getByRole, rerender } = render(
      <Button variant="ghost" expanded={false} controls="dock-diagnostics" onClick={() => {}}>
        Diagnostics
      </Button>,
    );
    expect(getByRole("button").getAttribute("aria-expanded")).toBe("false");
    expect(getByRole("button").getAttribute("aria-controls")).toBe("dock-diagnostics");
    rerender(
      <Button variant="ghost" expanded={true} controls="dock-diagnostics" onClick={() => {}}>
        Diagnostics
      </Button>,
    );
    expect(getByRole("button").getAttribute("aria-expanded")).toBe("true");
    expect(getByRole("button").getAttribute("aria-controls")).toBe("dock-diagnostics");
  });

  it("gives_way_only_where_a_caller_asks_and_refuses_to_by_default", () => {
    // `flex: 0 0 auto` is the library's rule and `is-shrinkable` is the one exception to
    // it, so both arms are the claim: a label that wrapped inside a 28px control would be
    // worse than a row that overflows, and what earns the exception is a control whose
    // content is a name. `design/columns.test.ts` measures the top bar's floor on exactly
    // this class being present, so a prop that stopped emitting it would leave that
    // measurement asserting a bar that gives way when nothing does.
    const shrinks = render(
      <Button variant="ghost" size="band" shrink onClick={() => {}}>
        main
      </Button>,
    ).container.querySelector("button")!;
    expect(shrinks.className).toContain("is-shrinkable");

    const rigid = render(
      <Button variant="ghost" size="band" onClick={() => {}}>
        main
      </Button>,
    ).container.querySelector("button")!;
    expect(rigid.className).not.toContain("is-shrinkable");
  });

  it("lets_a_disabled_controls_own_reason_win_over_a_description_the_caller_passed", () => {
    // The rule this component exists to guarantee is that a disabled control is never
    // silent, and a caller's `describedBy` replacing the reason would take it away at
    // exactly the moment it matters.
    const { container } = render(
      <Button
        variant="primary"
        disabled
        disabledReason="No agent profile is configured."
        describedBy="something-else"
        onClick={() => {}}
      >
        Launch agent
      </Button>,
    );
    const button = container.querySelector("button")!;
    const described = button.getAttribute("aria-describedby")!;
    expect(described).not.toBe("something-else");
    expect(container.querySelector(`#${described}`)!.textContent).toBe(
      "No agent profile is configured.",
    );
  });
});
