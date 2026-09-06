/**
 * @vitest-environment jsdom
 *
 * The Timeline, as `Tervin.dc.html`'s run track and `Components.dc.html`'s *Track with
 * playhead, scrubbed*.
 *
 * **The dot assertions are the accessibility half and they are the interesting ones.** A
 * dot on a 48px track has no word beside it, so each one is the whole statement and carries
 * `role="img"` with a name saying its kind and its time. `design/dots.test.ts` requires
 * every dot in the product to declare which of the two it is, and this is the rarer answer.
 *
 * **The playhead is a slider and `aria-valuenow` is why this file is named in
 * `indication.dom.test.tsx`'s exemption.** That scan refuses the attribute anywhere outside
 * the criteria meter, because it is looking for a progress bar over work in flight. A
 * playhead is a position the reader set: dragging it does not undo work, it re-renders the
 * graph as it was at that moment.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Timeline, type TimelineEvent } from "./Timeline";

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

/** The design's own seven dots, at its own positions. */
const EVENTS: TimelineEvent[] = [
  { t: 0.04, kind: "start", at: "0m 04s" },
  { t: 0.18, kind: "handoff", at: "1m 48s" },
  { t: 0.32, kind: "completion", at: "3m 12s" },
  { t: 0.48, kind: "approval", at: "4m 48s" },
  { t: 0.62, kind: "handoff", at: "6m 12s" },
  { t: 0.78, kind: "failure", at: "7m 48s" },
  { t: 0.92, kind: "completion", at: "9m 12s" },
];

const TICKS = ["0m", "2m", "4m", "6m", "8m", "10m"];

function timeline(props: Partial<Parameters<typeof Timeline>[0]> = {}) {
  return render(
    <Timeline
      events={EVENTS}
      position={0.62}
      onScrub={() => {}}
      playing={false}
      onPlayPause={() => {}}
      speed={1}
      onSpeed={() => {}}
      live={false}
      // Seven events on the fixture's track, so the default answer to "is anything
      // arriving" is yes. The pill's own scenario below hands both answers in.
      activity={true}
      onLive={() => {}}
      stamp="14:22:07"
      ticks={TICKS}
      {...props}
    />,
  );
}

describe("the Glow timeline", () => {
  it("draws_one_dot_per_stored_event_in_its_own_kind", () => {
    const { container } = timeline();
    const dots = [...container.querySelectorAll(".glow-timeline-dot")];
    expect(dots).toHaveLength(7);
    expect(dots.map((dot) => dot.className.split(" ")[2])).toEqual([
      "is-start",
      "is-handoff",
      "is-completion",
      "is-approval",
      "is-handoff",
      "is-failure",
      "is-completion",
    ]);
  });

  it("makes_every_dot_the_statement_rather_than_the_colour_on_one", () => {
    // There is no word beside an event on a 48px track, so a dot that were only decorative
    // would leave its kind carried by colour alone, which `docs/DESIGN.md` refuses. This is
    // the rarer of the two answers `design/dots.test.ts` accepts.
    const { container } = timeline();
    for (const dot of container.querySelectorAll(".glow-timeline-dot")) {
      expect(dot.getAttribute("role")).toBe("img");
      expect(dot.getAttribute("aria-hidden")).toBeNull();
    }
    expect(
      [...container.querySelectorAll(".glow-timeline-dot")].map((dot) =>
        dot.getAttribute("aria-label"),
      ),
    ).toEqual([
      "started at 0m 04s",
      "handoff at 1m 48s",
      "completed at 3m 12s",
      "approval requested at 4m 48s",
      "handoff at 6m 12s",
      "failed at 7m 48s",
      "completed at 9m 12s",
    ]);
  });

  it("draws_a_dot_the_playhead_has_passed_larger_than_one_ahead_of_it", () => {
    // The design's way of saying *this already happened* without a second colour, which
    // would collide with the five the kinds already use.
    const { container } = timeline();
    const passed = [...container.querySelectorAll(".glow-timeline-dot")].map((dot) =>
      dot.className.includes("is-passed"),
    );
    expect(passed).toEqual([true, true, true, true, true, false, false]);
  });

  it("is_a_slider_that_reports_where_the_reader_put_it", () => {
    const { container } = timeline();
    const head = container.querySelector(".glow-timeline-playhead")!;
    expect(head.getAttribute("role")).toBe("slider");
    expect(head.getAttribute("aria-valuenow")).toBe("62");
    // The value a person can act on is the moment, not the percentage, so the stamp is what
    // is read out.
    expect(head.getAttribute("aria-valuetext")).toBe("14:22:07");
    expect(head.getAttribute("tabindex")).toBe("0");
  });

  it("moves_the_playhead_by_transform_on_a_carriage_that_spans_the_track", () => {
    // `translateX(62%)` is 62% of the translated element's own width, and the playhead is
    // 2px wide, so a percentage on it would move it a pixel and a quarter. The carriage is
    // the track's width, so a percentage on that is a percentage of the run.
    const { container } = timeline();
    const carriage = container.querySelector<HTMLElement>(".glow-timeline-head")!;
    expect(carriage.style.transform).toBe("translateX(62.00%)");
    // The playhead's own percentage is of its own 2px, which is what insets it at the ends;
    // see the case below. At 62% of the run it is a pixel and a quarter left of the
    // carriage's edge, which is a rule centred on the moment.
    expect(container.querySelector<HTMLElement>(".glow-timeline-playhead")!.style.transform).toBe(
      "translateX(-62.00%)",
    );
    expect(rule(".glow-timeline-head")).toContain("right: 0");
  });

  it("keeps_every_mark_inside_the_track_at_both_ends_of_the_run", () => {
    // The carriage spans the track and is translated by up to a whole track width, so at
    // Live it sits entirely to the right of it: 326px of box in a 326px track, and the
    // shell's scrollable area 289px wider than the window it was in. It is clipped rather
    // than narrowed, because a layer whose width is the playhead's has to be positioned by
    // `left`, and a `left` written on every pointer move relays the panel out sixty times a
    // second, which is what the carriage exists to avoid.
    //
    // `overflow: clip` and not `hidden`: `hidden` is a scroll container, so the clipped
    // carriage stays in its scrolling area and a focus inside the track could scroll to it,
    // which is the defect this whole pass is about one box up. `clip` has no scrollable
    // overflow region at all.
    //
    // **And a clip means nothing drawn may be outside.** Every mark on this track is
    // positioned by its own percentage of the run and inset by that same percentage of its
    // own width, so a mark at 0 sits with its left edge on the track's left edge and one at
    // 1 with its right edge on the right, and one in the middle is centred on its moment.
    // The playhead's `translateX(-50%)` at the midpoint is that law rather than an exception
    // to it. jsdom performs no layout, so what is asserted here is the law as the component
    // and the stylesheet write it; `tests/e2e/shell-width.e2e.ts` measures the box in a real
    // window.
    expect(rule(".glow-timeline")).toContain("overflow: clip");

    const live = timeline({ position: 1 });
    expect(
      live.container.querySelector<HTMLElement>(".glow-timeline-head")!.style.transform,
    ).toBe("translateX(100.00%)");
    expect(
      live.container.querySelector<HTMLElement>(".glow-timeline-playhead")!.style.transform,
    ).toBe("translateX(-100.00%)");
    expect(live.container.querySelector<HTMLElement>(".glow-timeline-grip")!.style.transform).toBe(
      "translateX(-100.00%)",
    );
    cleanup();

    const start = timeline({ position: 0 });
    expect(
      start.container.querySelector<HTMLElement>(".glow-timeline-head")!.style.transform,
    ).toBe("translateX(0.00%)");
    expect(
      start.container.querySelector<HTMLElement>(".glow-timeline-playhead")!.style.transform,
    ).toBe("translateX(-0.00%)");

    // The dots obey the same law, because `useFleet` maps the first stored event to 0 and
    // the last to 1: half of each would otherwise be on the other side of the clip.
    const dots = [...start.container.querySelectorAll<HTMLElement>(".glow-timeline-dot")];
    expect(dots.map((dot) => dot.style.transform)).toEqual([
      "translateX(-4.00%)",
      "translateX(-18.00%)",
      "translateX(-32.00%)",
      "translateX(-48.00%)",
      "translateX(-62.00%)",
      "translateX(-78.00%)",
      "translateX(-92.00%)",
    ]);
  });

  it("moves_with_the_arrow_keys_and_stops_at_both_ends", () => {
    const onScrub = vi.fn();
    const { container } = timeline({ onScrub });
    const head = container.querySelector(".glow-timeline-playhead")!;

    fireEvent.keyDown(head, { key: "ArrowRight" });
    expect(onScrub).toHaveBeenLastCalledWith(0.64);
    fireEvent.keyDown(head, { key: "ArrowLeft" });
    expect(onScrub).toHaveBeenLastCalledWith(0.6);

    cleanup();
    // Clamped rather than wrapped: a playhead that jumped from the end of a run to the
    // beginning would show the reader a moment ten minutes from the one they were looking at.
    const at = timeline({ onScrub, position: 1 });
    fireEvent.keyDown(at.container.querySelector(".glow-timeline-playhead")!, {
      key: "ArrowRight",
    });
    expect(onScrub).toHaveBeenLastCalledWith(1);
  });

  it("jumps_to_where_the_track_was_pressed", () => {
    const onScrub = vi.fn();
    const { container } = timeline({ onScrub });
    const track = container.querySelector(".glow-timeline")!;
    // jsdom lays nothing out, so every box is zero and the arithmetic clamps to 0. What is
    // asserted is that a press on the track scrubs at all: the position it computes needs a
    // real layout and is a screenshot's claim.
    fireEvent.pointerDown(track, { clientX: 120 });
    expect(onScrub).toHaveBeenCalledTimes(1);
  });

  it("does_not_also_jump_when_the_press_landed_on_the_playhead_itself", () => {
    // The press that starts a drag has already put the playhead where the reader wants it,
    // and a jump on top of it would send the graph to wherever the pointer happened to be
    // inside the 2px rule.
    const onScrub = vi.fn();
    const { container } = timeline({ onScrub });
    fireEvent.pointerDown(container.querySelector(".glow-timeline-playhead")!, { clientX: 120 });
    expect(onScrub).not.toHaveBeenCalled();
  });

  it("offers_play_and_pause_as_one_control_that_says_which_it_will_do", () => {
    const onPlayPause = vi.fn();
    const paused = timeline({ playing: false, onPlayPause });
    const button = [...paused.container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.getAttribute("aria-label") === "Play",
    )!;
    fireEvent.click(button);
    expect(onPlayPause).toHaveBeenCalledTimes(1);
    cleanup();

    const running = timeline({ playing: true, onPlayPause });
    expect(
      [...running.container.querySelectorAll("button")].some(
        (el) => el.getAttribute("aria-label") === "Pause",
      ),
    ).toBe(true);
  });

  it("cycles_the_speed_through_the_three_the_design_offers", () => {
    const onSpeed = vi.fn();
    for (const [from, to] of [
      [1, 2],
      [2, 4],
      [4, 1],
    ] as const) {
      const { container } = timeline({ speed: from, onSpeed });
      const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) =>
        el.textContent?.endsWith("x"),
      )!;
      expect(button.textContent).toBe(`${from}x`);
      fireEvent.click(button);
      expect(onSpeed).toHaveBeenLastCalledWith(to);
      cleanup();
    }
  });

  it("says_live_or_scrubbed_in_a_word_rather_than_in_a_colour", () => {
    // The single most misreadable state in this panel: a reader looking at the graph beside
    // it has to know whether they are seeing now or a moment they dragged to.
    const scrubbed = timeline({ live: false });
    expect(scrubbed.container.querySelector(".glow-pill")!.textContent).toBe("Scrubbed");
    expect(scrubbed.container.querySelector(".glow-pill")!.hasAttribute("data-live")).toBe(false);
    cleanup();

    const live = timeline({ live: true });
    const pill = live.container.querySelector(".glow-pill")!;
    expect(pill.textContent).toBe("Live");
    expect(pill.hasAttribute("data-live")).toBe(true);
  });

  it("pulses_the_live_pill_on_the_fleet_rather_than_on_the_playheads_mode", () => {
    // "Live" here is the playhead sitting on the present, which is as true of a run that
    // ended an hour ago as of one under way. The loop is the claim that has to be earned:
    // a dot pulsing over a track nothing is arriving on is ambient motion.
    const { container } = timeline({ live: true, activity: false });
    const pill = container.querySelector(".glow-pill")!;
    expect(pill.textContent).toBe("Live");
    expect(pill.hasAttribute("data-live")).toBe(false);
  });

  it("returns_to_the_present_when_the_live_control_is_pressed", () => {
    const onLive = vi.fn();
    const { container } = timeline({ onLive });
    fireEvent.click(container.querySelector<HTMLButtonElement>(".glow-timeline-live")!);
    expect(onLive).toHaveBeenCalledTimes(1);
  });

  it("prints_the_stamp_and_the_ticks_it_was_given", () => {
    const { container } = timeline();
    expect(container.querySelector(".glow-timeline-stamp")!.textContent).toBe("14:22:07");
    expect(
      [...container.querySelectorAll(".glow-timeline-ticks span")].map((el) => el.textContent),
    ).toEqual(TICKS);
  });

  it("draws_the_track_at_the_row_height_and_the_elapsed_part_as_a_proportion", () => {
    // 48 is `--glow-row-h`, the same rung the table row and the rail item take, because the
    // track is read as a row of the panel it sits in. The elapsed part wears
    // `.glow-bar-fill`, which is the criteria meter's own class and the one selector
    // `design/live.ts` allows to carry the gradient at rest: a proportion drawn in the
    // accent run is what the element *is*.
    expect(rule(".glow-timeline")).toContain("height: var(--glow-row-h)");
    const { container } = timeline();
    const elapsed = container.querySelector<HTMLElement>(".glow-timeline-elapsed")!;
    expect(elapsed.className).toContain("glow-bar-fill");
    // cssstyle normalises the value it stores, so the two trailing zeros the component
    // wrote are gone by the time this reads it back. The percentage is what matters.
    expect(elapsed.style.width).toBe("62%");
    expect(rule(".glow-bar-fill")).toContain("background: var(--tervin-gradient)");
  });
});
