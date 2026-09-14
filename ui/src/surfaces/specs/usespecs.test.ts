/**
 * @vitest-environment jsdom
 *
 * The Specs hook: what it keeps, and what it refuses to claim.
 *
 * Two things are checked here that the region's dom tests cannot reach from the markup.
 * The header line is one sentence assembled from facts about a Thread, and the clause
 * that matters is the one that is *absent*: a Thread this window did not start records no
 * placement, and a reader who believes an agent is confined to a worktree, and is wrong,
 * approves a plan on that belief. The other is the difference between a list that is
 * empty and a list that could not be read.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { resetWorkspace } from "../../app.harness";
import type { ThreadView } from "../../lib/store";
import { SPEC_STATUS_WORD, proposedPlan, specsHeader, useSpecs } from "./useSpecs";

function thread(placement: unknown): ThreadView {
  return {
    id: "thr_1",
    profileId: "p1",
    runtimeId: "claude",
    title: "Plan a performance review",
    state: "executing",
    events: [],
    placement,
  } as unknown as ThreadView;
}

beforeEach(() => {
  resetWorkspace();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("the one line under the Specs title", () => {
  it("says_where_an_agents_edits_land_when_the_window_watched_the_checkout_being_made", () => {
    const { line } = specsHeader(
      thread({ kind: "isolated", worktree: { branch: "tervin/thr_1" } }),
      "Claude Code",
    );
    expect(line).toContain("Claude Code");
    expect(line).toContain("tervin/thr_1");
    expect(line).toContain("its own copy of the repo");
  });

  it("says_where_they_land_was_not_recorded_rather_than_guessing_at_a_worktree", () => {
    // The arm this line exists for. `placement` is null for a Thread this window did not
    // start, and "its own copy of the repo" is a claim about a checkout somebody watched
    // being made. Guessing it is the one thing the sentence must not do.
    const { line } = specsHeader(thread(null), "Claude Code");
    expect(line).toContain("was not recorded for this Thread");
    expect(line).not.toContain("its own copy of the repo");
    expect(line).not.toContain("your project directory");
  });

  it("names_the_surface_and_what_a_spec_is_when_no_thread_is_selected", () => {
    // The Specs surface is a surface about files first. With no Thread on screen the
    // title is the surface's own name rather than an empty string, and the line says
    // where the files are and when Tervin writes one.
    const { title, line } = specsHeader(null, "Claude Code");
    expect(title).toBe("Specs");
    expect(line).toContain(".tervin/specs");
    expect(line).toContain("writes one only when you press Save");
    expect(line).not.toContain("Claude Code");
  });
});

describe("the Specs hook", () => {
  it("keeps_a_read_that_failed_rather_than_reporting_a_project_with_no_specs", async () => {
    vi.spyOn(api, "specList").mockRejectedValue(new Error("the board could not be opened"));
    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.specs).toEqual([]);
    // The two facts one empty list would collapse. `problem` is what tells them apart.
    expect(result.current.problem).toContain("the board could not be opened");
  });

  it("claims_nothing_at_all_until_the_first_read_has_answered", async () => {
    let answer: (rows: api.SpecSummary[]) => void = () => {};
    vi.spyOn(api, "specList").mockReturnValue(
      new Promise<api.SpecSummary[]>((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = renderHook(() => useSpecs());
    expect(result.current.loaded).toBe(false);
    expect(result.current.problem).toBeNull();
    await act(async () => {
      answer([]);
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.problem).toBeNull();
  });

  it("keeps_a_refused_approval_as_a_refusal_rather_than_as_a_write_that_happened", async () => {
    const row: api.SpecSummary = {
      id: "spec_1",
      project_root: "/proj",
      declared_id: null,
      hash: "digest-on-disk",
      approved_hash: null,
      slug: "s",
      title: "S",
      status: "draft",
      path: "/proj/.tervin/specs/s.md",
      repos: [],
      execution_mode: "single_agent",
      skill_profile: null,
      open_questions: 1,
      criteria_total: 0,
      criteria_met: 0,
      unparsed_lines: 0,
      problem: null,
      listing_truncated: false,
      updated_at: "2026-09-14T09:00:00Z",
      approved_at: null,
    };
    const detail: api.SpecDetail = {
      summary: row,
      text: "",
      requirements: "",
      criteria: [],
      questions: [],
      constraints: "",
      decisions: "",
      raw: [],
      read_problem: null,
      frontmatter_problem: null,
      findings: [],
      task_count: 0,
    };
    vi.spyOn(api, "specList").mockResolvedValue([row]);
    vi.spyOn(api, "specRead").mockResolvedValue(detail);
    vi.spyOn(api, "specApprove").mockResolvedValue({
      approved: false,
      refused_because: "One open question has no resolution: which store?",
      promoted: 0,
      spec: detail,
    });

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_1");
    });
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    await act(async () => {
      result.current.approve();
    });
    await waitFor(() => expect(result.current.refusal).not.toBeNull());

    expect(result.current.refusal).toContain("which store?");
    // The Spec is where it stood. A status the hook moved on its own would be the
    // interface deciding an approval the host refused.
    expect(result.current.detail?.summary.status).toBe("draft");
  });
});

describe("the identity a proposed plan is approved under", () => {
  const steps = [
    { description: "Read the failing test", touches: [], skipped: false },
    { description: "Fix the tax rounding", touches: ["src/inventory.py"], skipped: false },
  ];

  it("is_the_same_identity_for_the_same_list_so_a_retry_is_the_same_approval", () => {
    // What makes a retry after a failure replay rather than file a second set of cards.
    const first = proposedPlan("thr_1", "2026-09-14T09:00:00Z", steps);
    const again = proposedPlan("thr_1", "2026-09-14T09:00:00Z", [...steps]);
    expect(again.id).toBe(first.id);
    expect(first.id).toMatch(/^thr_1@2026-09-14T09:00:00Z#[0-9a-f]{8}$/);
  });

  it("changes_when_the_list_changes_so_a_revised_plan_is_a_new_plan", () => {
    // **The half a review had to add.** The Thread and the proposal's moment do not move
    // when the reader edits the document or skips a different step, and `plan_save`
    // appends no proposal event, so without the list in the identity a revised plan
    // carried the original's id: approving it replayed the original cards and dropped the
    // work that had been added, silently.
    const original = proposedPlan("thr_1", "2026-09-14T09:00:00Z", steps);

    const added = proposedPlan("thr_1", "2026-09-14T09:00:00Z", [
      ...steps,
      { description: "Re-run the suite", touches: [], skipped: false },
    ]);
    expect(added.id).not.toBe(original.id);
    expect(added.tasks).toHaveLength(3);

    // Skipping a step is a revision too, and it is the one the moment cannot see at all.
    const skipped = proposedPlan("thr_1", "2026-09-14T09:00:00Z", [
      steps[0]!,
      { ...steps[1]!, skipped: true },
    ]);
    expect(skipped.id).not.toBe(original.id);
    expect(skipped.tasks).toHaveLength(1);

    // And a step whose text was edited, which is a revision the list length cannot see.
    const reworded = proposedPlan("thr_1", "2026-09-14T09:00:00Z", [
      { ...steps[0]!, description: "Read the failing test again" },
      steps[1]!,
    ]);
    expect(reworded.id).not.toBe(original.id);
  });

  it("keeps_the_thread_and_the_moment_so_two_threads_proposing_one_list_are_two_plans", () => {
    // A digest alone would have made them one plan, and the second Thread's approval
    // would have replayed the first Thread's cards.
    const mine = proposedPlan("thr_1", "2026-09-14T09:00:00Z", steps);
    const theirs = proposedPlan("thr_2", "2026-09-14T09:00:00Z", steps);
    const later = proposedPlan("thr_1", "2026-09-14T10:00:00Z", steps);
    expect(new Set([mine.id, theirs.id, later.id]).size).toBe(3);
  });
});

describe("the word a spec status is drawn as", () => {
  it("has_one_for_each_of_the_five_and_none_that_forge_adds", () => {
    // `SpecStatus` is five arms and is Tervin's own; Forge's eight include three review
    // decisions a Tervin Spec does not route through. A word here for one of those would
    // be a state the product claims and does not have.
    expect(Object.keys(SPEC_STATUS_WORD).sort()).toEqual(
      ["approved", "clarifying", "done", "draft", "executing"].sort(),
    );
    for (const forbidden of ["changes_requested", "rejected", "implementing", "validated", "closed"]) {
      expect(Object.keys(SPEC_STATUS_WORD)).not.toContain(forbidden);
    }
  });
});

/** A summary with everything the surface reads, overridable per case. */
function summary(over: Partial<api.SpecSummary> = {}): api.SpecSummary {
  return {
    id: "spec_1",
    project_root: "/proj",
    declared_id: null,
    hash: "digest-on-disk",
    approved_hash: null,
    slug: "one",
    title: "One",
    status: "draft",
    path: "/proj/.tervin/specs/one.md",
    repos: [],
    execution_mode: "single_agent",
    skill_profile: null,
    open_questions: 0,
    criteria_total: 0,
    criteria_met: 0,
    unparsed_lines: 0,
    problem: null,
    listing_truncated: false,
    updated_at: "2026-09-14T09:00:00Z",
    approved_at: null,
    ...over,
  };
}

function detailOf(over: Partial<api.SpecDetail> = {}): api.SpecDetail {
  return {
    summary: summary(),
    text: "## Requirements\n\nAs it is on disk.\n",
    requirements: "As it is on disk.",
    criteria: [],
    questions: [],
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

describe("what the Specs hook does with two answers and one reader", () => {
  it("does_not_let_an_earlier_read_land_on_a_later_selection", async () => {
    // Select A, select B, and A answers last. The surface then shows B as selected with
    // A's document under it, and Save and Approve act on A: a write aimed at a Spec the
    // reader is not looking at.
    const a = detailOf({ summary: summary({ id: "spec_a", slug: "a", title: "A" }) });
    const b = detailOf({ summary: summary({ id: "spec_b", slug: "b", title: "B" }) });
    let answerA: (d: api.SpecDetail) => void = () => {};
    vi.spyOn(api, "specList").mockResolvedValue([a.summary, b.summary]);
    vi.spyOn(api, "specRead").mockImplementation((id: string) =>
      id === "spec_a"
        ? new Promise<api.SpecDetail>((resolve) => {
            answerA = resolve;
          })
        : Promise.resolve(b),
    );

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_a");
    });
    await act(async () => {
      result.current.select("spec_b");
    });
    await waitFor(() => expect(result.current.detail?.summary.id).toBe("spec_b"));

    await act(async () => {
      answerA(a);
    });
    expect(result.current.selectedId).toBe("spec_b");
    expect(
      result.current.detail?.summary.id,
      "a superseded read replaced the Spec the reader had moved on to",
    ).toBe("spec_b");
  });

  it("keeps_text_typed_while_a_save_was_in_flight_rather_than_discarding_it", async () => {
    // The unconditional clear in `adopt`. A save answers, the draft is thrown away, and
    // whatever was typed in the meantime goes with it.
    const disk = detailOf();
    let finish: (d: api.SpecDetail) => void = () => {};
    vi.spyOn(api, "specList").mockResolvedValue([disk.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(disk);
    vi.spyOn(api, "specSave").mockReturnValue(
      new Promise<api.SpecDetail>((resolve) => {
        finish = resolve;
      }),
    );

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_1");
    });
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    await act(async () => {
      result.current.edit("first revision");
    });
    await act(async () => {
      result.current.save();
    });
    await act(async () => {
      result.current.edit("typed while the save was in flight");
    });
    await act(async () => {
      finish(detailOf({ text: "first revision" }));
    });

    expect(
      result.current.draft,
      "text typed during a save was discarded when the save answered",
    ).toBe("typed while the save was in flight");
  });

  it("names_the_digest_of_the_text_it_was_shown_when_it_approves", async () => {
    // Ruling R17 from this side. The host refuses a digest that is not what is on disk,
    // and it can only do that if the surface says which text it drew.
    const disk = detailOf();
    const approve = vi.spyOn(api, "specApprove").mockResolvedValue({
      approved: true,
      refused_because: null,
      promoted: 0,
      spec: disk,
    });
    vi.spyOn(api, "specList").mockResolvedValue([disk.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(disk);

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_1");
    });
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    await act(async () => {
      result.current.approve();
    });

    expect(approve).toHaveBeenCalledWith("spec_1", "digest-on-disk");
  });

  it("refuses_an_approval_of_a_spec_whose_file_could_not_be_read", async () => {
    // A Spec with no readable file has no text to approve, and the sentence says that
    // rather than letting the host refuse a digest that does not exist.
    const gone = detailOf({
      summary: summary({ hash: null, problem: "No such file or directory" }),
      text: "",
      read_problem: "No such file or directory",
    });
    vi.spyOn(api, "specList").mockResolvedValue([gone.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(gone);

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_1");
    });
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    expect(result.current.approvable).toBe(false);
    expect(result.current.notApprovable).toContain("could not be read");
  });

  it("refuses_an_approval_while_the_box_holds_an_edit_nobody_saved", async () => {
    // Approve sends an id and the host rereads the file, so approving with a dirty box
    // approves the disk contents and then throws the edit away. The control says no
    // instead, and the sentence says what to do about it.
    const disk = detailOf();
    const approve = vi.spyOn(api, "specApprove");
    vi.spyOn(api, "specList").mockResolvedValue([disk.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(disk);

    const { result } = renderHook(() => useSpecs());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      result.current.select("spec_1");
    });
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    await act(async () => {
      result.current.edit("an unsaved revision");
    });

    expect(
      result.current.approvable,
      "a Spec with unsaved text in the box was offered for approval",
    ).toBe(false);
    await act(async () => {
      result.current.approve();
    });
    expect(approve, "approve reached the host with an edit unsaved").not.toHaveBeenCalled();
  });
});
