/**
 * @vitest-environment jsdom
 *
 * What the Specs surface says about the project's spec files.
 *
 * Section 6 of the v3 spec gives this surface one honesty clause and it is the first
 * claim below: *unparsed lines shown raw*. `block-engine`'s `spec_file.rs` keeps every
 * line it could not classify in `ParsedSpec::raw` for exactly this, and a surface that
 * dropped them would be quietly incomplete about somebody's own committed document while
 * looking complete.
 *
 * The rest are the same rule pointed at the other absences this region can have: a file
 * too large to read, a list that could not be read at all, an approval that was refused,
 * and a board with no Tasks on it. Each of those is a different fact, and none of them is
 * the empty list.
 *
 * The whole surface is rendered rather than `SpecFiles` alone, because the region and
 * the hook are the thing under test together: a view object written by hand here would
 * be a fixture of the answer.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace } from "../../app.harness";
import * as api from "../../lib/api";
import { SpecsSurface, forgetPlanRevisions } from "./SpecsSurface";

/** What a disabled Glow `Button` says, which is an element on screen and not a tooltip. */
function reasonFor(container: HTMLElement, control: HTMLButtonElement): string {
  const id = control.getAttribute("aria-describedby");
  expect(id, "a disabled control with no reason pointed at").not.toBeNull();
  return container.querySelector(`#${CSS.escape(id!)}`)?.textContent ?? "";
}

function summary(over: Partial<api.SpecSummary> = {}): api.SpecSummary {
  return {
    id: "spec_1",
    project_root: "/proj",
    declared_id: null,
    hash: "digest-on-disk",
    approved_hash: null,
    slug: "work-model",
    title: "The work model and the board",
    status: "draft",
    path: "/proj/.tervin/specs/work-model.md",
    repos: ["tervin"],
    execution_mode: "single_agent",
    skill_profile: null,
    open_questions: 1,
    criteria_total: 2,
    criteria_met: 1,
    unparsed_lines: 0,
    problem: null,
    listing_truncated: false,
    updated_at: "2026-09-14T09:00:00Z",
    approved_at: null,
    ...over,
  };
}

function detail(over: Partial<api.SpecDetail> = {}): api.SpecDetail {
  return {
    summary: summary(),
    text: "## Requirements\n\nA Spec is a file with state in SQLite.\n",
    requirements: "A Spec is a file with state in SQLite.",
    criteria: [
      { text: "The parser reads every section", met: true, test_name: "a_file_with_every_section_parses" },
      { text: "Unclassified lines are kept", met: false, test_name: null },
    ],
    questions: [
      { id: "specq_1", text: "Should Runs share the Ledger's own command?", resolution: null, resolved_at: null },
    ],
    constraints: "",
    decisions: "",
    raw: [],
    read_problem: null,
    frontmatter_problem: null,
    findings: [],
    task_count: 0,
    ...over,
  };
}

/** Mount the surface with the six commands answered, and wait for the list. */
async function mount(rows: api.SpecSummary[]) {
  vi.spyOn(api, "specList").mockResolvedValue(rows);
  const view = render(<SpecsSurface />);
  await waitFor(() => expect(view.container.querySelector('[data-testid="specs-files"]')).not.toBeNull());
  return view;
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  forgetPlanRevisions();
  resetWorkspace();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("the spec files a project holds", () => {
  it("shows_the_lines_the_parser_could_not_classify_rather_than_leaving_them_out", async () => {
    // Section 6's clause for this surface. The file is somebody's own document and the
    // parser reads five headings; everything else is kept verbatim, and a region that
    // dropped it would be showing a complete-looking Spec with a section missing.
    const raw = ["## Threat model", "A hostile .tervin/ is untrusted input."];
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ raw, summary: summary({ unparsed_lines: 2 }) }));
    const { container } = await mount([summary({ unparsed_lines: 2 })]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-raw"]')).not.toBeNull());

    const block = container.querySelector('[data-testid="spec-raw"]')!;
    for (const line of raw) expect(block.textContent).toContain(line);
    expect(block.textContent).toContain("could not say which part of the Spec these lines are");
    // And the row says it before the reader has opened anything, because a list is what
    // they are scanning.
    expect(container.querySelector('[data-testid="spec-row-work-model"]')!.textContent).toContain(
      "2 lines shown raw",
    );
  });

  it("names_a_file_it_could_not_read_and_says_why_rather_than_leaving_it_off_the_list", async () => {
    // A file left out of a list looks exactly like a file that is not there, which is the
    // one answer this must not give about somebody's committed Spec.
    const { container } = await mount([
      summary({
        slug: "huge",
        title: "huge",
        problem: "This file is 300000 bytes, which is too large to read",
      }),
    ]);
    const row = container.querySelector('[data-testid="spec-row-huge"]')!;
    expect(row.textContent).toContain("too large to read");
  });

  it("says_a_read_failed_rather_than_drawing_a_project_with_no_specs_in_it", async () => {
    // The two facts a single empty list would collapse: this project has no Specs, and
    // Tervin could not find out.
    vi.spyOn(api, "specList").mockRejectedValue(new Error("the board could not be opened"));
    const { container } = render(<SpecsSurface />);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-problem"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-problem"]')!.textContent).toContain(
      "the board could not be opened",
    );
    expect(container.querySelector('[data-testid="specs-empty"]')).toBeNull();
  });

  it("draws_the_empty_state_only_once_the_read_has_answered", async () => {
    // Nothing is claimed before the answer. An empty state drawn while the first read is
    // in flight says this project has no Specs on the strength of not having looked.
    let answer: (rows: api.SpecSummary[]) => void = () => {};
    vi.spyOn(api, "specList").mockReturnValue(
      new Promise<api.SpecSummary[]>((resolve) => {
        answer = resolve;
      }),
    );
    const { container } = render(<SpecsSurface />);
    expect(container.querySelector('[data-testid="specs-empty"]')).toBeNull();

    await act(async () => {
      answer([]);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-empty"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-empty"]')!.textContent).toContain(
      ".tervin/specs/",
    );
  });

  it("says_a_refused_approval_was_refused_and_why_rather_than_reporting_success", async () => {
    // The refusal is an answer and not a failure: the reader is looking at the open
    // question and can resolve it without leaving the screen, so the sentence stays on
    // screen beside the control that was refused.
    const open = detail();
    vi.spyOn(api, "specRead").mockResolvedValue(open);
    vi.spyOn(api, "specApprove").mockResolvedValue({
      approved: false,
      refused_because: "One open question has no resolution: Should Runs share the Ledger's own command?",
      promoted: 0,
      spec: open,
    });
    const { container } = await mount([summary()]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-approve"]')).not.toBeNull());
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-approve"]')!);
    });

    await waitFor(() => expect(container.querySelector('[data-testid="spec-refusal"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="spec-refusal"]')!.textContent).toContain(
      "Should Runs share the Ledger's own command?",
    );
  });

  it("writes_the_file_only_when_save_is_pressed_and_never_on_a_keystroke", async () => {
    // Spec section 8.2: the file is written by `spec_save` on an explicit Save and at no
    // other moment. `.tervin/` arrives with `git clone`, so an edit box that wrote as you
    // typed would be Tervin rewriting somebody's committed document unasked.
    const save = vi.spyOn(api, "specSave").mockResolvedValue(detail());
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-document"]')).not.toBeNull());

    const box = container.querySelector('[data-testid="spec-document"]') as HTMLTextAreaElement;
    await act(async () => {
      fireEvent.change(box, { target: { value: "## Requirements\n\nRevised.\n" } });
    });
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-save"]')!);
    });
    expect(save).toHaveBeenCalledWith("spec_1", "## Requirements\n\nRevised.\n");
  });

  it("offers_no_save_while_the_box_still_holds_what_the_file_holds", async () => {
    // A control that is live over a file that already matches is a control that claims a
    // write is outstanding when none is. Dim with the reason beside it, rather than dim
    // and silent.
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() => expect(container.querySelector('[data-testid="spec-save"]')).not.toBeNull());

    const save = container.querySelector('[data-testid="spec-save"]') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // Read off the element the button points a screen reader at rather than off a
    // tooltip: `Empty`'s sibling is the reason on screen, and a browser is not obliged to
    // open a tooltip over a disabled control at all.
    expect(reasonFor(container, save)).toContain("Nothing has been changed");
  });

  it("says_a_resolution_goes_to_the_board_rather_than_into_the_committed_file", async () => {
    // The other half of section 8.2's rule, and the one a reader would otherwise assume
    // wrongly: answering a question here does not edit the markdown anybody else pulls.
    const resolve = vi.spyOn(api, "specResolveQuestion").mockResolvedValue(detail());
    vi.spyOn(api, "specRead").mockResolvedValue(detail());
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-question-specq_1"]')).not.toBeNull(),
    );

    const question = container.querySelector('[data-testid="spec-question-specq_1"]')!;
    const box = question.querySelector("input") as HTMLInputElement;
    const button = question.querySelector("button") as HTMLButtonElement;
    // Blank is refused with the reason, rather than sending an answer that says nothing.
    expect(button.disabled).toBe(true);
    expect(reasonFor(container, button)).toContain("cannot be blank");

    await act(async () => {
      fireEvent.change(box, { target: { value: "No, section 6 keeps them apart." } });
    });
    const live = question.querySelector("button") as HTMLButtonElement;
    expect(live.title).toContain("The file is written only by Save");
    await act(async () => {
      fireEvent.click(live);
    });
    expect(resolve).toHaveBeenCalledWith("spec_1", "specq_1", "No, section 6 keeps them apart.");
  });

  it("draws_the_board_as_an_absence_rather_than_a_control_that_files_nothing", async () => {
    // Ruling R10. Nothing in this task turns a plan into Tasks, so the sentence names
    // what does rather than a dim button implying this screen could.
    vi.spyOn(api, "specRead").mockResolvedValue(detail({ task_count: 0 }));
    const { container } = await mount([summary()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="spec-row-work-model"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="spec-tasks-absent"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="spec-tasks-absent"]')!.textContent ?? "";
    expect(said).toContain("No Tasks are filed under this Spec");
    expect(said).toContain("plan_gate_approve is not built in this tree");
  });

  it("counts_criteria_as_a_fraction_of_what_somebody_wrote_and_draws_no_bar_from_it", async () => {
    // The only denominator on this surface, and it is a real one. Every other count here
    // is a count, and none of them is a track with a fill in it.
    const { container } = await mount([summary({ criteria_met: 1, criteria_total: 2 })]);
    const row = container.querySelector('[data-testid="spec-row-work-model"]')!;
    expect(row.textContent).toContain("1 of 2 criteria met");
    expect(row.querySelector(".glow-bar, progress, [role='progressbar']")).toBeNull();
  });

  it("says_the_status_in_a_word_rather_than_only_in_a_colour", async () => {
    const { container } = await mount([summary({ status: "clarifying" })]);
    expect(container.querySelector('[data-testid="spec-row-work-model"]')!.textContent).toContain(
      "clarifying",
    );
  });

  it("says_when_the_listing_was_cut_short_rather_than_presenting_part_of_it_as_all_of_it", async () => {
    const { container } = await mount([summary({ listing_truncated: true })]);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="specs-truncated"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-testid="specs-truncated"]')!.textContent).toContain(
      "more spec files than Tervin lists",
    );
  });

  it("keeps_the_plan_gate_beside_the_files_rather_than_replacing_it", async () => {
    // R8's whole claim about this task: the plan review is migrated, not deleted. With no
    // Thread selected the gate still says what is absent and how to reach a Thread.
    const { container } = await mount([summary()]);
    const gate = container.querySelector('[data-testid="specs-plan-gate"]')!;
    expect(gate).not.toBeNull();
    expect(gate.textContent).toContain("No Thread selected");
  });
});
