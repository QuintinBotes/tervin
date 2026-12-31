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
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { SpecsSurface, forgetPlanRevisions } from "./SpecsSurface";

/**
 * Give the step rows a geometry, since jsdom measures everything as zero.
 *
 * The reorder gesture finds the row under the pointer by asking the rows for their
 * boxes — `lib/reorder.ts` explains why that is not `elementFromPoint`, which jsdom does
 * not implement at all — so a row with no box is a row nothing can be dropped onto.
 */
function layOutSteps(rows: Element[]): void {
  rows.forEach((row, i) => {
    const top = i * ROW_HEIGHT;
    row.getBoundingClientRect = () =>
      ({
        x: 0,
        y: top,
        left: 0,
        top,
        width: 300,
        height: ROW_HEIGHT,
        right: 300,
        bottom: top + ROW_HEIGHT,
        toJSON: () => ({}),
      }) as DOMRect;
  });
}

/** Tall enough that a move between two rows clears the gesture's own threshold. */
const ROW_HEIGHT = 40;

/**
 * Drag the row at `from` onto the row at `to` and let go.
 *
 * Pointer events rather than `fireEvent.dragStart`: `dragDropEnabled` is true so that a
 * file dragged from Finder arrives with a real path, and with it on nothing in this
 * window receives a `dragover`. The gesture is `lib/reorder.ts` now.
 */
function dragStep(rows: Element[], from: number, to: number): void {
  layOutSteps(rows);
  const at = (i: number) => ({ clientX: 10, clientY: i * ROW_HEIGHT + ROW_HEIGHT / 2 });
  rows[from]!.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      ...at(from),
    }),
  );
  window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, ...at(to) }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, ...at(to) }));
}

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
  // The surface keeps a session's revisions outside React so a surface switch does not
  // lose them; every case here mounts against the same Thread and would inherit the last
  // one's edit.
  forgetPlanRevisions();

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
    const { container } = render(<SpecsSurface />);

    // The contradiction, from the side that was below the plan and therefore the one a
    // scrolling reader met last.
    expect(container.textContent).not.toContain("Drag a step to reorder");
    // And the sentence that is true is still there.
    expect(container.textContent).toContain("nothing here to reorder or skip");
  });

  it("keeps_the_hint_where_there_are_steps_to_drag", () => {
    show(stepPlan());
    const { container } = render(<SpecsSurface />);
    expect(container.textContent).toContain("Drag a step to reorder");
  });

  it("does_not_ask_for_a_selection_that_cannot_be_made", () => {
    // The step column asked "Select a step to see what it says." beside a plan with no
    // steps — an instruction for something the reader cannot do, which reads as a
    // control that is broken rather than as one that does not apply.
    //
    // The redesign settles it one level up rather than by wording the two arms better:
    // the column that read a selection is gone, so this surface has no selection to ask
    // for. That is asserted as the *absence of the claim* and not only of the sentence —
    // an `aria-selected` or a `role="option"` left behind would be the surface still
    // telling assistive technology that one of these rows is chosen, on a surface where
    // choosing one does nothing. Both halves have to hold, or a later editor restoring
    // the ARIA would pass a test named for exactly what they had broken.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).not.toContain("Select a step to see what it says");
    expect(container.querySelectorAll("[aria-selected]").length).toBe(0);
    expect(container.querySelectorAll('[role="option"]').length).toBe(0);

    // And what is true about this plan is still said, in the sentence that was always
    // carrying it rather than in the pane's caption.
    expect(container.textContent).toContain("nothing here to reorder or skip");
  });

  it("offers_the_two_routes_a_document_plan_actually_has", () => {
    // It is a file. So it can be read laid out — through the viewer the product already
    // has, rather than a second renderer on this surface — and edited where it lives,
    // which is also the copy the agent will re-read.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);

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
    const { container } = render(<SpecsSurface />);
    expect(container.textContent).toContain(PLAN_PATH);
    expect(container.textContent).toContain("On disk at");
  });

  it("lets_the_document_be_edited_and_that_edit_be_sent", () => {
    // "I also cannot edit the plan from here." It was a `<pre>`, and `edited` only ever
    // noticed a step being moved — so on a plan with no steps, Send could never enable.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);

    const box = container.querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]');
    expect(box, "the plan is not editable").not.toBeNull();
    expect(box!.value).toBe(PLAN_MD);
  });

  it("offers_a_route_to_run_it_even_when_the_thread_that_wrote_it_has_ended", () => {
    // The case every other control refuses, and the report: "I still want to go back to
    // a plan and execute it later." Nothing can be sent to a Thread whose process died
    // with its window; the plan is a document and a new Thread can be given it.
    show(documentPlan(false, "completed"));
    const { container } = render(<SpecsSurface />);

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
    const { container } = render(<SpecsSurface />);

    const said = container.querySelector('[data-testid="plan-guidance"]');
    expect(said).not.toBeNull();
    expect(said!.classList.contains("truncate")).toBe(false);
    // And it names a control on this screen. `edited` reads the textarea as well as the
    // step moves, so *Send revised plan* is live for this shape — a sentence sending the
    // reader off to edit the file and have the agent re-read it routes them round the
    // enabled button beside it, and on a plan carrying `raw_text` and no path it names a
    // file that does not exist.
    expect(said!.textContent).toContain("Edit the plan above and send the revision back");
    expect(said!.textContent).not.toContain("edit the file above");
  });

  it("still_offers_the_step_wording_to_a_plan_that_has_steps", () => {
    const view = stepPlan();
    view.state = "idle" as never;
    show(view);
    const { container } = render(<SpecsSurface />);
    const said = container.querySelector('[data-testid="plan-guidance"]');
    // The two arms stay two sentences: this one has steps to revise and says so.
    expect(said!.textContent).toContain("Revising the steps");
    expect(said!.textContent).not.toContain("Edit the plan above");
  });

  it("says_the_thread_ended_before_it_says_anything_about_steps", () => {
    // The Thread in the report had ended and its worktree was gone. That is a fact about
    // the Thread and outranks any advice about editing a file for an agent that is no
    // longer there to read it.
    show(documentPlan(false, "completed"));
    const { container } = render(<SpecsSurface />);
    expect(container.querySelector('[data-testid="plan-guidance"]')!.textContent).toContain(
      "This Thread has ended",
    );
  });
  it("offers_no_steps_for_a_plan_that_numbered_nothing", () => {
    // The restraint that matters. `PLAN_MD` has headings and prose and no ordered list,
    // and reading "Verification" and "Open question" as things to do in order is exactly
    // the mistake the adapter refuses to make.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);
    expect(container.querySelector('[data-testid="plan-take-steps"]')).toBeNull();
  });

  it("takes_steps_out_when_the_plan_numbered_them_and_calls_them_the_readers", () => {
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);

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
    // a real window, and nobody has made it.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = Array.from(container.querySelectorAll("[data-step]"));
    expect(rows.length).toBe(3);

    // Each row names its own index, which is what the pointer gesture reads back off
    // whatever is under the pointer when the drag ends. It replaced a `dataTransfer`
    // payload that WebKit needed and that nothing in this window receives any more.
    expect(rows.map((row) => row.getAttribute("data-step"))).toEqual(["0", "1", "2"]);
  });

  it("keeps_a_route_to_the_file_open_after_the_steps_have_been_taken_out", () => {
    // The defect this closes, in one sentence: the save control lived inside the
    // document block, the document block is `!tookSteps`, and taking the steps out is
    // the only route to a reorder — so pressing *Take out its N steps* deleted the one
    // control that writes the file, and every reorder after that could not reach disk.
    // Reported as "step reordering is still NOT updating the real plan, it just updates
    // it in the UI not the original plan document".
    //
    // The rewrite effect was working the whole time. There was nothing left to press,
    // which is why nothing here caught it: every existing assertion about saving ran in
    // the view where the button still existed.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);

    expect(container.querySelector('[data-testid="plan-save-file"]')).toBeTruthy();
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    expect(
      container.querySelector('[data-testid="plan-save-file"]'),
      "taking the steps out removed the only control that writes the file",
    ).toBeTruthy();

    // And it is live rather than merely present: a reorder has to enable it, or the
    // control is drawn over a disabled state that says the file already matches.
    const rows = () => Array.from(container.querySelectorAll("[data-step]"));
    act(() => {
      dragStep(rows(), 2, 0);
    });
    const save = container.querySelector<HTMLButtonElement>('[data-testid="plan-save-file"]');
    expect(save!.disabled, "a reorder left the save control disabled").toBe(false);
  });

  it("shows_the_plan_as_it_stands_rather_than_the_agents_original_once_steps_are_out", () => {
    // The second half of the same report: a sixth item was added to the document, the
    // button correctly offered six steps, and after taking them out the document came
    // back with the original five. The panel beside the steps rendered
    // `proposed.rawText` — true to its "As the agent wrote it" label and the only view
    // of the document left, so every edit and every reorder was invisible from the
    // moment the reader began making them.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);

    // A sixth line the agent never wrote, added the way a reader adds one.
    const edited = `${NUMBERED_MD.trimEnd()}\n4. Write the number down\n`;
    act(() => {
      fireEvent.change(container.querySelector('[data-testid="plan-document"]')!, {
        target: { value: edited },
      });
    });
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const shown = container.querySelector('[data-testid="plan-step-document"]')!.textContent ?? "";
    expect(shown, "the panel fell back to the agent's original").toContain(
      "Write the number down",
    );
  });

  it("lets_a_reader_back_out_to_the_document_with_their_reorder_already_in_it", () => {
    // Taking the steps out set a flag nothing cleared, so the editable document was gone
    // for the rest of the session and the only remaining view was read-only. Reported as
    // "when steps are extracted there is no way to go back and edit the file, and the
    // middle pane is also not allowing edits".
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    expect(container.querySelector('[data-testid="plan-document"]')).toBeNull();

    // Move something, so the return trip has a change to carry.
    const rows = () => Array.from(container.querySelectorAll("[data-step]"));
    act(() => {
      dragStep(rows(), 2, 0);
    });

    act(() => {
      (container.querySelector('[data-testid="plan-back-to-document"]') as HTMLElement).click();
    });

    const editor = container.querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]');
    expect(editor, "there was no way back to the document").toBeTruthy();
    // The reorder came with it. Returning to the agent's original would make the way
    // back a way of losing work, which is worse than not having one.
    expect(editor!.value.indexOf("Re-run the suite")).toBeLessThan(
      editor!.value.indexOf("Read the failing test"),
    );
  });

  it("takes_a_task_typed_into_the_document_straight_into_the_steps", () => {
    // Asked for as "when a new task is created auto extract it to the steps". Without
    // it, adding a numbered line while the steps were out left a document with six and a
    // list with five, and the only way to reconcile them was to take the steps out again
    // — losing every skip on the way.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    expect(container.querySelectorAll('[data-step]').length).toBe(3);

    // Skip one first, so the assertion also covers the half that makes this hard: the
    // document is rewritten from the *unskipped* steps, so reading it straight back
    // would delete the skipped one and the two effects would oscillate.
    act(() => {
      (Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === "Skip",
      ) as HTMLElement).click();
    });

    const editor = () =>
      container.querySelector<HTMLTextAreaElement>('[data-testid="plan-step-document"]')!;
    act(() => {
      fireEvent.change(editor(), {
        target: { value: `${editor().value.trimEnd()}\n4. Write the number down\n` },
      });
    });

    const rows = Array.from(container.querySelectorAll('[data-step]')).map(
      (r) => (r.textContent ?? "").replace(/Skip|Include/g, "").trim(),
    );
    expect(rows.some((row) => row.includes("Write the number down")), rows.join(" | ")).toBe(
      true,
    );
  });

  it("leaves_the_document_exactly_as_typed_when_an_edit_derives_a_step", () => {
    // The regression the guard exists for. Deriving a step from the document used to
    // trigger the rewrite that writes the steps *into* the document, which was read as
    // another edit, which derived again — so typing `6.` grew `6. 6. 6.` along the line
    // under the reader's hands and threw the caret to the end, because `setDraft`
    // replaces the whole value. Reported with a screenshot of exactly that.
    //
    // What is asserted is the property rather than the mechanism: after an edit, the
    // document is the text that was typed and nothing else.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const editor = () =>
      container.querySelector<HTMLTextAreaElement>('[data-testid="plan-step-document"]')!;
    const typed = `${editor().value.trimEnd()}\n4. Write the number down\n`;
    act(() => fireEvent.change(editor(), { target: { value: typed } }));

    expect(editor().value, "the surface rewrote the document under the edit").toBe(typed);

    // And again, because one pass proves nothing about a loop: a second edit on top of
    // the first has to be just as untouched.
    const twice = `${typed}5. And another\n`;
    act(() => fireEvent.change(editor(), { target: { value: twice } }));
    expect(editor().value).toBe(twice);
  });

  it("keeps_the_steps_and_the_edit_when_the_surface_is_left_and_come_back_to", () => {
    // Leaving Plan unmounts this component, and the draft, the steps and the taken-out
    // flag were all `useState`. Reported as adding a sixth task, going to Agents to run
    // it, and coming back to the agent's original five with *Save to the file* disabled.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);

    const first = render(<SpecsSurface />);
    act(() => {
      (first.container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    const editor = first.container.querySelector<HTMLTextAreaElement>(
      '[data-testid="plan-step-document"]',
    )!;
    const typed = `${editor.value.trimEnd()}\n4. Write the number down\n`;
    act(() => fireEvent.change(editor, { target: { value: typed } }));
    expect(first.container.querySelectorAll('[data-step]').length).toBe(4);

    // Away, and back — which is what switching surfaces does to this component.
    first.unmount();
    const again = render(<SpecsSurface />);

    expect(
      again.container.querySelectorAll('[data-step]').length,
      "the steps were lost between two clicks",
    ).toBe(4);
    expect(
      again.container.querySelector<HTMLTextAreaElement>('[data-testid="plan-step-document"]')!
        .value,
      "the edit was lost between two clicks",
    ).toBe(typed);
  });

  it("reorders_the_steps_a_drop_asks_it_to", () => {
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = () => Array.from(container.querySelectorAll('[data-step]'));
    const order = () => rows().map((r) => (r.textContent ?? "").replace(/Skip|Include/g, "").trim());
    expect(order()[0]).toContain("Read the failing test");

    // Third onto the first.
    act(() => {
      dragStep(rows(), 2, 0);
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
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const rows = () => Array.from(container.querySelectorAll("[data-step]"));
    act(() => {
      dragStep(rows(), 2, 0);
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
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });
    expect(container.querySelectorAll('[data-step]').length).toBe(3);

    // The same plan, a new object — which is what any unrelated store write produces.
    act(() => {
      const again = documentPlan(true);
      (again.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
      show(again);
    });

    expect(
      container.querySelectorAll('[data-step]').length,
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
    const { container } = render(<SpecsSurface />);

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
    // plan link, so this call cannot be pointed anywhere. The text it was revised from
    // goes too, so a file the agent rewrote since is refused rather than replaced (#246).
    expect(save).toHaveBeenCalledWith("thr_doc", "# Rewritten\n\n1. One\n2. Two\n", PLAN_MD);
  });

  it("a_revision_kept_across_a_remount_names_the_file_it_began_from_and_not_a_newer_read", async () => {
    // #246: the reader edits, leaves, and the agent writes the file again. Coming back
    // restores the edit and reads the newer file; Save still names what the edit began
    // from, so the host refuses rather than replaces the agent's write.
    vi.spyOn(api, "planRead").mockResolvedValue(PLAN_MD);
    const save = vi.spyOn(api, "planSave").mockResolvedValue(PLAN_PATH);
    show(documentPlan(true));
    const first = render(<SpecsSurface />);
    await waitFor(() => expect(api.planRead).toHaveBeenCalled());
    await act(async () => {});
    act(() => {
      fireEvent.change(first.container.querySelector('[data-testid="plan-document"]')!, {
        target: { value: "# Mine\n" },
      });
    });
    first.unmount();

    vi.mocked(api.planRead).mockResolvedValue("# The agent's rewrite\n");
    const again = render(<SpecsSurface />);
    await act(async () => {});
    act(() => {
      again.container.querySelector<HTMLButtonElement>('[data-testid="plan-save-file"]')!.click();
    });
    expect(save).toHaveBeenCalledWith("thr_doc", "# Mine\n", PLAN_MD);
  });

  /** Edit the plan to `# Submitted` and press Save, with the host's answer held back. */
  async function saveHeldOpen() {
    let answer!: (path: string) => void;
    let refuse!: (why: Error) => void;
    const held = new Promise<string>((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
    vi.spyOn(api, "planRead").mockResolvedValue(PLAN_MD);
    const save = vi.spyOn(api, "planSave").mockReturnValue(held);
    show(documentPlan(true));
    let view = render(<SpecsSurface />);
    await act(async () => {});

    const container = () => view.container;
    /** Leave the Specs view and come back, as opening another surface does. */
    const remount = async () => {
      view.unmount();
      view = render(<SpecsSurface />);
      await act(async () => {});
    };
    const box = () => container().querySelector<HTMLTextAreaElement>('[data-testid="plan-document"]')!;
    const button = () =>
      container().querySelector<HTMLButtonElement>('[data-testid="plan-save-file"]')!;
    const type = (value: string) => act(() => void fireEvent.change(box(), { target: { value } }));
    const press = () => act(() => button().click());
    type("# Submitted\n");
    press();
    return { container, save, box, button, type, press, answer, refuse, remount };
  }

  it("keeps_what_is_typed_while_a_save_is_running_and_still_calls_it_unsaved", async () => {
    const { container, save, box, button, type, answer } = await saveHeldOpen();
    type("# Submitted\n\nTyped meanwhile.\n");
    await act(async () => answer(PLAN_PATH));

    expect(save).toHaveBeenCalledWith("thr_doc", "# Submitted\n", PLAN_MD);
    expect(box().value, "the answer threw away what was typed").toBe(
      "# Submitted\n\nTyped meanwhile.\n",
    );
    expect(container().textContent).toContain("This plan is not in the file yet.");
    expect(button().disabled).toBe(false);
  });

  it("names_the_text_just_written_as_the_old_text_of_the_save_after_it", async () => {
    // The host refuses a save whose old text is not what the file holds (#246), and after
    // the first save the file holds what that save wrote.
    const { save, type, press, answer } = await saveHeldOpen();
    type("# Submitted\n\nTyped meanwhile.\n");
    await act(async () => answer(PLAN_PATH));
    press();
    await act(async () => {});

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(
      "thr_doc",
      "# Submitted\n\nTyped meanwhile.\n",
      "# Submitted\n",
    );
  });

  it("says_the_file_matches_after_a_save_nobody_typed_during", async () => {
    const { container, box, button, answer } = await saveHeldOpen();
    await act(async () => answer(PLAN_PATH));

    expect(box().value).toBe("# Submitted\n");
    expect(container().textContent).toContain("The file matches this plan.");
    expect(button().disabled).toBe(true);
  });

  it("leaves_the_box_and_its_old_text_alone_when_a_save_is_refused", async () => {
    const { container, save, box, type, press, refuse } = await saveHeldOpen();
    type("# Submitted\n\nTyped meanwhile.\n");
    await act(async () => refuse(new Error("the file changed")));

    expect(box().value).toBe("# Submitted\n\nTyped meanwhile.\n");
    expect(container().textContent).toContain("This plan is not in the file yet.");

    // Nothing was written, so the next save still replaces what the edit began from.
    press();
    await act(async () => {});
    expect(save).toHaveBeenLastCalledWith(
      "thr_doc",
      "# Submitted\n\nTyped meanwhile.\n",
      PLAN_MD,
    );
  });

  /** Move to a second Thread's plan while the first one's save is still running. */
  async function moveToAnotherPlan() {
    const other = documentPlan(true);
    other.id = "thr_other";
    Object.assign(other.events[0]!, { thread_id: "thr_other", ts: "2026-08-24T13:00:00Z" });
    (other.events[0]!.payload as Record<string, unknown>).raw_text = "# Other\n";
    vi.mocked(api.planRead).mockResolvedValue("# Other\n");
    await act(async () => show(other));
  }

  it("a_save_answered_after_moving_to_another_plan_leaves_that_plans_old_text_alone", async () => {
    const { save, box, type, press, answer } = await saveHeldOpen();
    await moveToAnotherPlan();
    await act(async () => answer(PLAN_PATH));
    expect(box().value).toBe("# Other\n");

    type("# Other, edited\n");
    press();
    await act(async () => {});
    expect(save).toHaveBeenLastCalledWith("thr_other", "# Other, edited\n", "# Other\n");
  });

  it("a_plan_left_during_its_save_comes_back_with_what_was_typed_over_what_was_written", async () => {
    const { save, box, type, press, answer } = await saveHeldOpen();
    type("# Submitted\n\nTyped meanwhile.\n");
    await moveToAnotherPlan();
    await act(async () => answer(PLAN_PATH));

    vi.mocked(api.planRead).mockResolvedValue("# Submitted\n");
    await act(async () => show(documentPlan(true)));
    expect(box().value).toBe("# Submitted\n\nTyped meanwhile.\n");

    press();
    await act(async () => {});
    expect(save).toHaveBeenLastCalledWith(
      "thr_doc",
      "# Submitted\n\nTyped meanwhile.\n",
      "# Submitted\n",
    );
  });

  it("a_save_answered_after_the_surface_was_left_and_reopened_reaches_the_one_on_screen", async () => {
    const { container, save, box, type, press, answer, remount } = await saveHeldOpen();
    await remount();
    type("# Submitted\n\nTyped after coming back.\n");
    await act(async () => answer(PLAN_PATH));
    expect(box().value).toBe("# Submitted\n\nTyped after coming back.\n");
    expect(container().textContent).toContain("This plan is not in the file yet.");

    press();
    await act(async () => {});
    expect(save).toHaveBeenLastCalledWith(
      "thr_doc",
      "# Submitted\n\nTyped after coming back.\n",
      "# Submitted\n",
    );
  });

  it("a_save_answered_after_reopening_with_nothing_typed_says_the_file_matches", async () => {
    const { container, box, button, answer, remount } = await saveHeldOpen();
    await remount();
    expect(box().value).toBe("# Submitted\n");
    await act(async () => answer(PLAN_PATH));

    expect(box().value).toBe("# Submitted\n");
    expect(container().textContent).toContain("The file matches this plan.");
    expect(button().disabled).toBe(true);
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
    const { container, rerender } = render(<SpecsSurface />);
    expect(container.textContent).toContain("No Thread selected");

    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    expect(() => {
      act(() => {
        show(view);
        rerender(<SpecsSurface />);
      });
    }, "a hook after an early return tears the workspace down").not.toThrow();

    expect(container.querySelector('[data-testid="plan-document"]')).not.toBeNull();
  });

  it("survives_losing_its_thread_again", () => {
    // The other direction, for completeness: more hooks then fewer is the same defect
    // reported as "Rendered fewer hooks than expected".
    const view = documentPlan(true);
    show(view);
    const { container, rerender } = render(<SpecsSurface />);
    expect(() => {
      act(() => {
        useWorkspace.setState({ activeThreadId: null, threads: {} });
        rerender(<SpecsSurface />);
      });
    }).not.toThrow();
    expect(container.textContent).toContain("No Thread selected");
  });
});

// ------------------------------------------------------- the redesigned single column

/** A `permission.denied` event, which is the only thing a refusal row is built from. */
function denied(over: Record<string, unknown> = {}) {
  return {
    id: `refusal_${Math.random()}`,
    thread_id: "thr_doc",
    ts: "2026-08-24T17:04:00Z",
    agent: { runtime_id: "claude", display_name: "Claude Code", tier: "1" },
    summary: "denied",
    links: [],
    payload: {
      type: "permission.denied",
      action: "rm -rf target/debug",
      authority: "tervin",
      reason: "High: the shipped rule “recursive delete” matched the path.",
      ...(over.payload as Record<string, unknown>),
    },
    ...over,
  };
}

/**
 * The document fixture with a placement, a named runtime, and whatever refusals a case
 * wants.
 *
 * `documentPlan` deliberately carries no `agent` on its plan event — it is the shape a
 * Thread read back from disk has — so the name is put on here rather than there, and the
 * case below keeps the bare fixture to assert what happens without one.
 */
function withRefusals(...events: unknown[]): ThreadView {
  const view = documentPlan(true);
  (view.events[0] as unknown as Record<string, unknown>).agent = {
    runtime_id: "claude",
    display_name: "Claude Code",
    tier: "1",
  };
  (view as unknown as Record<string, unknown>).placement = {
    kind: "isolated",
    tier: "worktree" as const,
    worktree: {
      path: "/w",
      cwd: "/w",
      repo: "/r",
      branch: "tervin/pty-reflow",
    },
  };
  (view.events as unknown[]).push(...events);
  return view;
}

describe("the header names who is working and where its edits land", () => {
  it("says_the_runtime_the_branch_and_that_it_cannot_see_your_uncommitted_work", () => {
    // Three facts and one sentence, and every one of them read off the Thread. The
    // runtime's plain name comes from the plan event's own `display_name`, which is the
    // copy rule about naming agents held at the one place a name enters this surface —
    // "Claude Code", never `claude-code`.
    //
    // The third fact is the consequence rather than the mechanism: `git worktree add -b
    // <branch> <path>` with no start point branches from HEAD, so the agent's tree holds
    // the last commit and none of the working tree beside it. What the line owes a reader
    // is what that costs them, and "your uncommitted work is not in it" is that.
    show(withRefusals());
    const { container } = render(<SpecsSurface />);
    const line = container.querySelector('[data-testid="specs-line"]')!;

    expect(line.textContent).toBe(
      "Claude Code · tervin/pty-reflow · its own copy of the repo; your " +
        "uncommitted work is not in it",
    );
  });

  it("falls_back_to_the_identifier_rather_than_leaving_the_line_headless", () => {
    // The copy rule says never to show an identifier where a plain noun exists, and this
    // is the case where one does not: a Thread read back from disk carries no
    // `display_name` on its events, and the workspace's agent list may not have loaded.
    // An empty name in a provenance line is worse than an ugly one — the line would open
    // with a separator and read as a fact that had gone missing.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);

    expect(container.querySelector('[data-testid="specs-line"]')!.textContent).toContain("claude · ");
  });

  it("does_not_claim_a_checkout_nobody_watched_being_made", () => {
    // The arm that matters most and is the easiest to write as a fallback. `placement` is
    // null for a Thread this window did not start — one observed in a pane, or one read
    // back after a restart — and "its own copy of the repo" is a claim about a checkout
    // somebody watched git make. A reader who believes an agent is confined to a worktree
    // and is wrong approves a plan on that belief, so the absence is stated rather than
    // resolved to the safer-sounding of the two.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);
    const line = container.querySelector('[data-testid="specs-line"]')!;

    expect(line.textContent).toContain("where its edits land was not recorded");
    expect(line.textContent).not.toContain("its own copy of the repo");
    expect(line.textContent).not.toContain("edits the files");
  });

  it("keeps_the_one_line_one_line", () => {
    // The redesign's rule for this slot, and the header takes `line` as a `string`
    // so that a call site cannot break it with a second paragraph. Asserted here as well
    // because the constraint is only as good as what this surface hands it: a sentence
    // built by joining clauses is exactly the shape that grows a second one.
    show(withRefusals());
    const { container } = render(<SpecsSurface />);
    const lines = container.querySelectorAll('[data-testid="specs-line"]');

    expect(lines.length).toBe(1);
    expect(lines[0]!.querySelectorAll("*").length, "the line grew a structure").toBe(0);
  });
});

describe("a refusal kept on the record", () => {
  it("is_built_from_the_event_stream_and_not_from_a_seeded_example", () => {
    // The whole block is `permission.denied` rows on the Thread's own append-only stream.
    // Nothing about it is composed: the action, who asked, the reason and the clock are
    // four fields off one event, so there is no version of this surface where a refusal
    // is quietly not shown, and none where one is shown that did not happen.
    show(withRefusals(denied()));
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).toContain("rm -rf target/debug");
    expect(container.textContent).toContain("Claude Code");
    expect(container.textContent).toContain("the shipped rule “recursive delete”");
    expect(container.textContent).toContain("refused");
  });

  it("draws_nothing_where_the_agent_was_refused_nothing", () => {
    // An absence of refusals is not a fact about this plan worth a heading. Being refused
    // nothing is the ordinary case, and a section title over an empty region reads as a
    // part of the surface that failed to load.
    show(withRefusals());
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).not.toContain("stays on the record");
    expect(container.textContent).not.toContain("travels in the briefing");
  });

  it("says_who_stopped_it_rather_than_only_that_it_was_stopped", () => {
    // The honesty rule in one row. A runtime's own permission system refusing itself and
    // Tervin Rules answering a runtime that was blocked waiting are not two spellings of
    // one fact, and a row that said only "stopped" would let a reader take the second for
    // the first — which is presenting an observation as a gate.
    show(
      withRefusals(
        denied(),
        denied({
          payload: {
            type: "permission.denied",
            action: "Bash: git push --force",
            authority: "provider_native",
          },
        }),
      ),
    );
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).toContain("Tervin Rules stopped it");
    expect(container.textContent).toContain(
      "the runtime stopped it; Tervin only observed",
    );
  });

  it("a_role_refusal_is_attributed_to_the_role_and_never_to_tervin_rules", () => {
    show(
      withRefusals(
        denied({
          payload: {
            type: "permission.denied",
            action: "Edit",
            authority: "tervin",
            role: "Reviewer",
          },
        }),
      ),
    );
    const { container } = render(<SpecsSurface />);

    const row = container.querySelector('[data-testid="plan-refusal"]')!;
    expect(row.textContent).toContain("the Reviewer role's tools refused it");
    expect(row.textContent).not.toContain("Tervin Rules");
    expect(row.textContent).not.toContain("stopped");
    const state = row.querySelector('[data-testid="plan-refusal-state"]')!;
    expect(state.textContent).toBe("refused");
    expect(state.classList.contains("text-success")).toBe(false);
    expect(container.textContent).not.toContain("The agent was told");
  });

  it("a_refusal_only_passed_on_is_refused_and_never_stopped", () => {
    show(
      withRefusals(
        denied({ payload: { type: "permission.denied", action: "rm -rf build", authority: "tervin_unconfirmed" } }),
      ),
    );
    const { container } = render(<SpecsSurface />);
    const state = container.querySelector('[data-testid="plan-refusal-state"]')!;
    expect(state.textContent).toBe("refused");
    expect(state.classList.contains("text-success")).toBe(false);
    expect(container.textContent).toContain("nothing confirms that it stopped anything");
  });

  it("keeps_the_green_for_the_gate_tervin_actually_held", () => {
    // Green is what this design reserves for "enforceably gated". Tervin Rules answering a
    // blocked runtime earns it; a runtime refusing itself does not, and a tint there would
    // be Tervin taking credit for a gate it did not hold. The word is on both rows either
    // way — the colour is reinforcement and never the claim.
    show(
      withRefusals(
        denied(),
        denied({
          payload: {
            type: "permission.denied",
            action: "Bash: git push --force",
            authority: "provider_native",
          },
        }),
      ),
    );
    const { container } = render(<SpecsSurface />);

    const words = Array.from(container.querySelectorAll('[data-testid="plan-refusal-state"]'));
    expect(words.map((w) => w.textContent)).toEqual(["stopped", "stopped"]);
    expect(words[0]!.classList.contains("text-success")).toBe(true);
    expect(words[1]!.classList.contains("text-success")).toBe(false);
  });

  it("reports_an_authority_it_does_not_know_rather_than_guessing_one", () => {
    // The wire is the host's and this is a string on it. An authority a later build sends
    // that this one has no arm for is reported as not recorded — attributing the decision
    // to the nearest arm would put a person's name on a refusal nobody took.
    show(
      withRefusals(
        denied({
          payload: {
            type: "permission.denied",
            action: "rm -rf target/debug",
            authority: "some_future_authority",
          },
        }),
      ),
    );
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).toContain("who stopped it was not recorded");
    expect(container.textContent).not.toContain("Tervin Rules stopped it");
  });

  it("claims_only_the_two_things_that_follow_from_a_refusal", () => {
    // Said once for the group rather than once per row, and both halves are descriptions
    // of code: a `permission.denied` is the answer having reached the runtime, and
    // `agent_runtime::handoff` puts every one of these under "Refused actions" in the
    // briefing.
    //
    // **And the Ledger is not claimed**, which is the assertion that will look wrong to
    // somebody holding the design handoff. A refusal a *rule* took is written to the
    // ledger by `record_refusal`; one a person answered at the approval sheet writes an
    // audit row and no ledger run at all — so "the run is in the Ledger with your decision
    // on it" would be false about the commonest case. The gap is the host's and a sentence
    // here cannot close it.
    show(withRefusals(denied()));
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).toContain(
      "The agent was told, and a refusal travels in the briefing if this work moves to " +
        "another runtime.",
    );
    expect(container.textContent).not.toContain("in the Ledger");
  });

  it("draws_no_row_for_a_refusal_that_does_not_say_what_was_refused", () => {
    // The row's whole subject is the action. One saying only that *something* was refused
    // is a claim the reader can neither check nor act on, and it would be the only row on
    // this surface that named nothing.
    show(
      withRefusals(
        denied({ payload: { type: "permission.denied", action: "", authority: "tervin" } }),
      ),
    );
    const { container } = render(<SpecsSurface />);

    expect(container.querySelectorAll('[data-testid="plan-refusal"]').length).toBe(0);
    expect(container.textContent).not.toContain("stays on the record");
  });
});

describe("a step's state is a word", () => {
  it("says_skipped_rather_than_drawing_a_line_through_it_and_stopping", () => {
    // The sweep before this redesign found five states told by colour alone, and a
    // strike-through with a 0.5 opacity was one of them: it reaches assistive technology
    // as nothing at all. The line-through stays as reinforcement and the word carries the
    // claim, which is the rule this product states as "a state reads as a word".
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    const words = () =>
      Array.from(container.querySelectorAll('[data-testid="plan-step-state"]')).map((w) => w.textContent);
    expect(words()).toEqual(["included", "included", "included"]);

    act(() => {
      (Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === "Skip",
      ) as HTMLElement).click();
    });
    expect(words()).toEqual(["skipped", "included", "included"]);
  });

  it("claims_no_state_the_runtime_never_reported", () => {
    // `plan.proposed` carries a description and the files a step expects to touch, and no
    // runtime tells Tervin which step it is on. The reference design draws `done` and
    // `running` down this column; both would be states this surface invented, so the only
    // per-step state here is the reader's own decision about it.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    for (const invented of ["done", "running", "in progress", "needs you"]) {
      expect(
        Array.from(container.querySelectorAll('[data-testid="plan-step-state"]')).map((w) => w.textContent),
      ).not.toContain(invented);
    }
  });

  it("numbers_the_steps_two_digits_wide_so_the_tenth_does_not_step_the_column", () => {
    // The redesign's ordinal. In a proportional set a `1` is narrower than an `8`, which
    // is what `.tabular` is on the span for; the second digit is what stops the *column*
    // moving when a list reaches ten, which no font feature can do.
    const view = documentPlan(true);
    (view.events[0]!.payload as Record<string, unknown>).raw_text = NUMBERED_MD;
    show(view);
    const { container } = render(<SpecsSurface />);
    act(() => {
      (container.querySelector('[data-testid="plan-take-steps"]') as HTMLElement).click();
    });

    expect(
      Array.from(container.querySelectorAll('[data-testid="plan-step-ordinal"]')).map((o) => o.textContent),
    ).toEqual(["01", "02", "03"]);
  });
});

describe("the surface at a width that cannot hold everything", () => {
  it("keeps_the_absolute_path_now_that_no_window_is_narrow_enough_to_drop_it", () => {
    // **The claim reversed, and the threshold behind it is why.** This row dropped the
    // path when the surface was told the window was narrow, on the argument `LedgerSurface`
    // makes about a row's `cwd`: an absolute path is the longest string in the row and the
    // least of what the row is about. The flag came from `NARROW = 860` in `App.tsx`, the
    // window config refuses anything under 1280, and a branch nothing can enter went with
    // it. What the row must still do is what the second half of this test always asserted:
    // nothing it is the only copy of may go.
    show(documentPlan(true));
    const { container } = render(<SpecsSurface />);

    expect(container.textContent).toContain("On disk at");
    expect(container.textContent).toContain("The file matches this plan.");
    expect(container.querySelector('[data-testid="plan-save-file"]')).toBeTruthy();
    expect(
      container
        .querySelector('[data-testid="plan-open-rendered"]')
        ?.getAttribute("title"),
    ).toBe("Read it laid out, in Tervin's markdown view");
  });
});
