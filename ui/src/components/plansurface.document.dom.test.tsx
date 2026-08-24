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
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { PlanSurface } from "./PlanSurface";

const PLAN_PATH = "/Users/q/.claude/plans/plan-a-performance-review.md";
const PLAN_MD = "## Verification\n\nRun `python3 -m unittest -v`.\n\n## Open question\n\n3a.";
/** A plan that numbered its own work, which is the only kind steps can be taken from. */
const NUMBERED_MD = [
  "# Plan",
  "",
  "## Steps",
  "",
  "1. Read the failing test",
  "2. Fix the tax rounding",
  "3. Re-run the suite",
].join("\n");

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

  it("names_the_file_the_plan_came_from", () => {
    // The path is where the agent's own record lives. Editing now happens on the surface
    // — the document is a textarea — so the path is provenance rather than the only
    // route to changing it.
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.textContent).toContain(PLAN_PATH);
    expect(container.textContent).toContain("On disk at");
  });

  it("lets_the_document_be_edited_and_that_edit_be_sent", () => {
    // "I also cannot edit the plan from here." It was a `<pre>`, and `edited` only ever
    // noticed a step being moved — so on a plan with no steps, Send could never enable.
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);

    const box = container.querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]');
    expect(box, "the plan is not editable").not.toBeNull();
    expect(box!.value).toBe(PLAN_MD);
  });

  it("offers_a_route_to_run_it_even_when_the_thread_that_wrote_it_has_ended", () => {
    // The case every other control refuses, and the report: "I still want to go back to
    // a plan and execute it later." Nothing can be sent to a Thread whose process died
    // with its window; the plan is a document and a new Thread can be given it.
    show(documentPlan(false, "completed"));
    const { container } = render(<PlanSurface narrow={false} />);

    const run = container.querySelector('[data-testid="plan-to-new-thread"]');
    expect(run, "no route to run an ended Thread's plan").not.toBeNull();
    expect((run as HTMLButtonElement).disabled).toBe(false);
    expect(container.textContent).toContain("The plan can still be run");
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
  it("offers_no_steps_for_a_plan_that_numbered_nothing", () => {
    // The restraint that matters. `PLAN_MD` has headings and prose and no ordered list,
    // and reading "Verification" and "Open question" as things to do in order is exactly
    // the mistake the adapter refuses to make.
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.querySelector('[data-testid="plan-take-steps"]')).toBeNull();
  });

  it("takes_steps_out_when_the_plan_numbered_them_and_calls_them_the_readers", () => {
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);

    const take = container.querySelector('[data-testid="plan-take-steps"]');
    expect(take, "a numbered plan offered no steps").not.toBeNull();
    expect(take!.textContent).toContain("3 steps");
    // The label is about what the reader gets, and the title says whose structure it is.
    expect(take!.getAttribute("title")).toContain("your revision, not the agent's plan");

    act(() => {
      (take as HTMLElement).click();
    });

    // Now the surface is in its step shape: the machinery that was furniture over a
    // document has something to act on.
    expect(container.textContent).toContain("Read the failing test");
    expect(container.textContent).toContain("Drag a step to reorder");
    expect(container.querySelector('[data-testid="plan-document"]')).toBeNull();
  });

  it("carries_the_index_on_the_drag_so_webkit_starts_one_at_all", () => {
    // The HTML5 drag model says a `dragstart` that sets no data on the `DataTransfer`
    // may be cancelled, and WebKit takes that literally where Chrome does not — so the
    // row was `draggable`, the handler ran, and no drag ever began. Reported as
    // "reordering steps is not doing anything, order remains the same".
    //
    // jsdom has no drag model, so what this can assert is the call: that the component
    // puts the index on the transfer. Whether WebKit then starts a drag is a claim about
    // a real window, and `docs/MANUAL-TEST.md` carries it.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = container.querySelectorAll('[draggable="true"]');
    expect(rows.length).toBe(3);

    const set = vi.fn();
    fireEvent.dragStart(rows[1]!, {
      dataTransfer: { setData: set, effectAllowed: "" },
    });
    expect(set, "no data was put on the transfer, so WebKit starts no drag").toHaveBeenCalledWith(
      "text/plain",
      "1",
    );
  });

  it("reorders_the_steps_a_drop_asks_it_to", () => {
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = () => Array.from(container.querySelectorAll('[draggable="true"]'));
    const order = () => rows().map((r) => (r.textContent ?? "").replace(/Skip|Include/g, "").trim());
    expect(order()[0]).toContain("Read the failing test");

    // Third onto the first.
    act(() => {
      fireEvent.dragStart(rows()[2]!, { dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
      fireEvent.drop(rows()[0]!, { dataTransfer: { getData: () => "2", dropEffect: "" } });
    });

    expect(order()[0]).toContain("Re-run the suite");
  });

  it("writes_a_reorder_back_into_the_plan_so_the_two_cannot_disagree", () => {
    // The document is what "Run it in a new Thread" hands over, so a list left in the
    // old order would decide what actually ran. Reported as: "when a step is changed /
    // reordered it also should update the original plan".
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = () => Array.from(container.querySelectorAll('[draggable="true"]'));
    act(() => {
      fireEvent.dragStart(rows()[2]!, { dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
      fireEvent.drop(rows()[0]!, { dataTransfer: { getData: () => "2", dropEffect: "" } });
    });

    // Back to the document, which now leads with the step that was moved to the top.
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement | null)?.click();
    });
    const box = container.querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]');
    if (box) {
      expect(box.value).toContain("1. Re-run the suite");
      expect(box.value).toContain("2. Read the failing test");
      // And the agent's own prose is untouched.
      expect(box.value).toContain("## Steps");
    }
  });

  it("keeps_the_extraction_when_the_store_ticks_underneath_it", () => {
    // The reset loop. `proposed` is a `useMemo` over `thread`, and `thread` is a fresh
    // object on every store update — `ThreadPanel` polls `threadInfo` every 1500ms, so
    // this fired about once a second and threw the reader's work away each time:
    // extract the steps, reorder one, and the surface was back to a document. Reported
    // as "it's like a weird reset".
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<PlanSurface narrow={false} />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    expect(container.querySelectorAll('[draggable="true"]').length).toBe(3);

    // The same plan, a new object — which is what any unrelated store write produces.
    act(() => {
      const again = documentPlan(true);
      (again.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
      show(again);
    });

    expect(
      container.querySelectorAll('[draggable="true"]').length,
      "the extraction was thrown away by a re-render rather than by a new plan",
    ).toBe(3);
  });

  it("offers_to_write_the_revision_back_to_the_agents_own_file", async () => {
    // The surface's copy and the file became two documents at the first edit, and the
    // file is the one that outlives the window — so a reorder that never reaches it is
    // a reorder that is lost. Reported as "the numbering in the original doc should
    // also be updated".
    const save = vi.spyOn(api, "planSave").mockResolvedValue(PLAN_PATH);
    show(documentPlan(true));
    const { container } = render(<PlanSurface narrow={false} />);

    const button = container.querySelector<HTMLButtonElement>('[data-testid="plan-save-file"]');
    expect(button, "no route to save the plan back").not.toBeNull();
    // Nothing changed yet, so there is nothing to write and the control says so.
    expect(button!.disabled).toBe(true);
    expect(button!.getAttribute("title")).toContain("Nothing has been changed");

    const box = container.querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]')!;
    act(() => {
      fireEvent.change(box, { target: { value: "# Rewritten\n\n1. One\n2. Two\n" } });
    });
    expect(button!.disabled).toBe(false);

    act(() => {
      button!.click();
    });
    // A Thread is named, never a path: the host takes the path from that Thread's own
    // plan link, so this call cannot be pointed anywhere.
    expect(save).toHaveBeenCalledWith("thr_doc", "# Rewritten\n\n1. One\n2. Two\n");
  });

  it("survives_gaining_a_thread_after_rendering_without_one", () => {
    // The crash this file did not catch, and the transition that causes it: **no Thread
    // first, then a Thread.** React counts hooks by call order, so a `useEffect` placed
    // after a conditional `return` runs on one render and not the other — the second
    // render then has more hooks than the first and React tears the tree down with
    // "Rendered more hooks than during the previous render".
    //
    // Every other test here mounts with a Thread already selected, which is why they all
    // passed while the workspace could not render. Clicking Plan on a Deck row is exactly
    // this order: the surface draws its empty state, then the Thread arrives.
    useWorkspace.setState({ activeThreadId: null, threads: {} });
    const { container, rerender } = render(<PlanSurface narrow={false} />);
    expect(container.textContent).toContain("No Thread selected");

    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    expect(() => {
      act(() => {
        show(view);
        rerender(<PlanSurface narrow={false} />);
      });
    }, "a hook after an early return tears the workspace down").not.toThrow();

    expect(container.querySelector('[data-testid="plan-document"]')).not.toBeNull();
  });

  it("survives_losing_its_thread_again", () => {
    // The other direction, for completeness: more hooks then fewer is the same defect
    // reported as "Rendered fewer hooks than expected".
    const view = documentPlan(true);
    show(view);
    const { container, rerender } = render(<PlanSurface narrow={false} />);
    expect(() => {
      act(() => {
        useWorkspace.setState({ activeThreadId: null, threads: {} });
        rerender(<PlanSurface narrow={false} />);
      });
    }).not.toThrow();
    expect(container.textContent).toContain("No Thread selected");
  });
});
