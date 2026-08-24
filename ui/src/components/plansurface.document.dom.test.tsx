/**
 * @vitest-environment jsdom
 *
 * A plan that is a document, on a surface built for a list of steps.
 *
 * There are two routes a plan arrives by and they produce different shapes.
 * `ExitPlanMode` carries steps. A plan the agent *writes* — into the runtime's plans
 * directory, which is the only route open to a Thread not started in plan mode — is
 * markdown, and `plan.proposed` deliberately carries no steps for it, because splitting
 * the prose would attribute a structure the agent did not state.
 *
 * The surface drew its step machinery over that second shape anyway, and every piece of
 * it was a control that could not act. Reported while testing the plans-directory route:
 *
 *   - *"I see instructions to redrag but what should I redrag?"* — "Drag a step to
 *     reorder." sat under the plan while "there are no steps to reorder" sat above it,
 *     so which you believed depended on how far you had scrolled.
 *   - *"I also cannot edit the plan from here"* — both decision buttons are for step
 *     plans, and `edited` only becomes true when a step is moved or skipped.
 *   - The reason those buttons were inert was elided by `.truncate` and readable only
 *     on hover.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../app.harness";
import { useWorkspace, type ThreadView } from "../lib/store";
import { PlanSurface } from "./PlanSurface";

const PLAN_PATH = "/Users/q/.claude/plans/plan-a-performance-review.md";
const PLAN_MD = "## Verification\n\nRun `python3 -m unittest -v`.\n\n## Open question\n\n3a.";

/** A Thread whose plan arrived as a written file: no steps, raw markdown, a file link. */
function documentPlan(running: boolean, state = "executing"): ThreadView {
  return {
    id: "thr_doc",
    profileId: "p1",
    runtimeId: "claude",
    title: "Plan a performance review",
    state,
    events: [
      {
        id: "e1",
        thread_id: "thr_doc",
        ts: "2026-08-24T12:34:37Z",
        summary: "Plan written to plans/plan-a-performance-review.md",
        payload: { type: "plan.proposed", steps: [], raw_text: PLAN_MD },
        links: [{ target: "file", path: PLAN_PATH }],
      },
    ] as never,
    capabilities: null,
    permissions: null,
    paneId: null,
    info: { running, thread_id: "thr_doc" } as never,
  } as unknown as ThreadView;
}

/** The same surface with a real step list, which is the shape all that machinery is for. */
function stepPlan(): ThreadView {
  const view = documentPlan(true);
  (view.events[0]!.payload as Record<string, unknown>).steps = [
    { description: "Read the failing test", touches: [] },
    { description: "Fix the tax rounding", touches: ["src/inventory.py"] },
  ];
  (view.events[0]!.payload as Record<string, unknown>).raw_text = null;
  return view;
}

function show(view: ThreadView) {
  useWorkspace.setState({ activeThreadId: view.id, threads: { [view.id]: view } });
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  resetWorkspace();
  setWindowWidth(1400);
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("a plan the agent wrote as a document", () => {
  it("does_not_ask_the_reader_to_drag_a_step_it_has_not_drawn", () => {
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);

    // The contradiction, from the side that was below the plan and therefore the one a
    // scrolling reader met last.
    expect(container.textContent).not.toContain("Drag a step to reorder");
    // And the sentence that is true is still there.
    expect(container.textContent).toContain("nothing here to reorder or skip");
  });

  it("keeps_the_hint_where_there_are_steps_to_drag", () => {
    show(stepPlan());
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.textContent).toContain("Drag a step to reorder");
  });

  it("does_not_ask_for_a_selection_that_cannot_be_made", () => {
    // The step column asked "Select a step to see what it says." beside a plan with no
    // steps — an instruction for something the reader cannot do, which reads as a
    // control that is broken rather than as one that does not apply.
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);

    expect(container.textContent).not.toContain("Select a step to see what it says");
    expect(container.textContent).toContain("wrote this plan as a document");
    expect(container.textContent).toContain("This plan has no steps");
  });

  it("offers_the_two_routes_a_document_plan_actually_has", () => {
    // It is a file. So it can be read laid out — through the viewer the product already
    // has, rather than a second renderer on this surface — and edited where it lives,
    // which is also the copy the agent will re-read.
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);

    const read = container.querySelector('[data-testid="plan-open-rendered"]');
    expect(read, "no route to read the plan rendered").not.toBeNull();
    act(() => {
      (read as HTMLElement).click();
    });
    expect(useWorkspace.getState().markdownFile).toBe(PLAN_PATH);
  });

  it("names_the_file_so_it_can_be_edited_at_all", () => {
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.textContent).toContain(PLAN_PATH);
    expect(container.textContent).toContain("Edit it where it lives");
  });

  it("says_why_the_buttons_are_inert_without_asking_for_a_hover", () => {
    // `.truncate` elided it — "The agent has stopped and nothing here is gated. Revisi…"
    // — and the half that was cut is the half that says what to do instead. A `title`
    // asks a hover of a reader who is trying to find out why a button is dead.
    // `idle` rather than `executing`: the fourth arm is the one that mentions revising,
    // and `executing` groups as working, which is a different sentence.
    show(documentPlan(true, "idle"));
    const { container } = render(<PlanSurface narrow={false} />);

    const said = container.querySelector('[data-testid="plan-guidance"]');
    expect(said).not.toBeNull();
    expect(said!.classList.contains("truncate")).toBe(false);
    // And it is true for this shape: offering to revise steps that do not exist is the
    // same defect one sentence along.
    expect(said!.textContent).toContain("no steps to revise");
    expect(said!.textContent).toContain("edit the file above");
  });

  it("still_offers_the_step_wording_to_a_plan_that_has_steps", () => {
    const view = stepPlan();
    view.state = "idle" as never;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);
    const said = container.querySelector('[data-testid="plan-guidance"]');
    expect(said!.textContent).not.toContain("no steps to revise");
  });

  it("says_the_thread_ended_before_it_says_anything_about_steps", () => {
    // The Thread in the report had ended and its worktree was gone. That is a fact about
    // the Thread and outranks any advice about editing a file for an agent that is no
    // longer there to read it.
    show(documentPlan(false, "completed"));
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.querySelector('[data-testid="plan-guidance"]')!.textContent).toContain(
      "This Thread has ended",
    );
  });
});
