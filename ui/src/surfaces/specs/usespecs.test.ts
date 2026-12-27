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
import { useWorkspace, type ThreadView } from "../../lib/store";
import { SPEC_STATUS_WORD, proposedPlan, resolvedNotice, specsHeader, useSpecs } from "./useSpecs";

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
  useWorkspace.setState({ projectSwitches: 0 });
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
    expect(line).not.toContain("edits the files");
  });

  it("names_the_directory_it_shares_which_need_not_be_the_project_in_this_window", () => {
    const { line } = specsHeader(thread({ kind: "shared", path: "/repo/a", reason: "" }), "Claude Code");
    expect(line).toContain("/repo/a; it edits the files there");
  });

  it("says_the_runtime_reports_another_directory_rather_than_calling_it_its_own_copy", () => {
    const placed = thread({ kind: "isolated", worktree: { path: "/wt/t", branch: "tervin/thr_1" } });
    const { line } = specsHeader(
      { ...placed, info: { metadata: { cwd: "/repo" } } } as unknown as ThreadView,
      "Claude Code",
    );
    expect(line).toContain("reports working in /repo instead");
    expect(line).not.toContain("its own copy of the repo");
  });

  it("names_the_surface_and_what_a_spec_is_when_no_thread_is_selected", () => {
    // The Specs surface is a surface about files first. With no Thread on screen the
    // title is the surface's own name rather than an empty string, and the line says
    // where the files are and when Tervin writes one.
    const { title, line } = specsHeader(null, "Claude Code");
    expect(title).toBe("Specs");
    // Both folders `spec_list` reads.
    expect(line).toContain("under .tervin/specs in this project, and spec-kit's under specs");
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
      requirement_rows: [],
      trace: [],
      decided: [],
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
    // `SpecStatus` is five arms and is Tervin's own; SCF's eight include three review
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

const QUESTION_A: api.SpecQuestion = {
  id: "question_a",
  text: "Which store?",
  resolution: null,
  resolved_at: null,
  source: "tervin-spec",
  decision: null,
};

/** What `question_resolve` answers, with the Spec read again after it. */
function resolvedWith(spec: api.SpecDetail | null, problem: string | null = null): api.QuestionResolved {
  return {
    decision: { answer: "SQLite", chosen_option: null, decided_at: "2026-12-18T10:42:00Z", foreign_id: null, unblocks: [], written_to_file: false },
    spec,
    reread_problem: problem,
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
    requirement_rows: [],
    trace: [],
    decided: [],
    ...over,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("Specs belong to the project whose files were read", () => {
  const plan = proposedPlan("thr_a", "2026-09-18T09:00:00Z", [
    { description: "Implement the reviewed change", touches: [], skipped: false },
  ]);

  async function selected() {
    const a = detailOf();
    vi.spyOn(api, "specList").mockResolvedValue([a.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(a);
    const hook = renderHook(() => useSpecs());
    await act(async () => hook.result.current.select(a.summary.id));
    return { ...hook, a };
  }

  it("clears_the_selection_draft_refusal_and_pending_operation_when_a_project_switch_begins", async () => {
    const { result, a } = await selected();
    vi.spyOn(api, "specApprove").mockResolvedValue({
      approved: false,
      refused_because: "Resolve the question in project A",
      promoted: 0,
      spec: a,
    });
    const save = deferred<api.SpecDetail>();
    vi.spyOn(api, "specSave").mockReturnValue(save.promise);
    await act(async () => result.current.approve());
    await act(async () => result.current.edit("Project A's draft"));
    await act(async () => result.current.save());
    expect(result.current.busy).toBe(true);
    expect(result.current.refusal).not.toBeNull();

    act(() => useWorkspace.getState().beginProjectSwitch());

    expect(result.current.selectedId, "the previous project's Spec is still selected").toBeNull();
    expect(result.current.detail).toBeNull();
    expect(result.current.draft).toBeNull();
    expect(result.current.refusal).toBeNull();
    expect(result.current.busy).toBe(false);
    await act(async () => save.resolve(a));
  });

  it.each(["success", "failure"] as const)(
    "discards_a_previous_projects_list_%s_before_the_new_list_answers",
    async (outcome) => {
      const oldList = deferred<api.SpecSummary[]>();
      const newList = deferred<api.SpecSummary[]>();
      vi.spyOn(api, "specList").mockReturnValueOnce(oldList.promise).mockReturnValue(newList.promise);
      const { result } = renderHook(() => useSpecs());
      act(() => useWorkspace.getState().beginProjectSwitch());
      await act(async () => {
        if (outcome === "success") oldList.resolve([summary()]);
        else oldList.reject(new Error("Project A's list failed"));
      });
      expect(result.current.specs, "a previous project's list landed after the switch").toEqual([]);
      expect(result.current.problem, "a previous project's list error landed after the switch").toBeNull();
      expect(result.current.loaded).toBe(false);
      const b = summary({ id: "spec_b", project_root: "/other" });
      await act(async () => newList.resolve([b]));
      expect(result.current.specs).toEqual([b]);
      expect(result.current.loaded).toBe(true);
    },
  );

  it.each(["success", "failure"] as const)(
    "discards_a_previous_projects_selection_%s_without_a_new_selection",
    async (outcome) => {
      vi.spyOn(api, "specList").mockResolvedValue([]);
      const reading = deferred<api.SpecDetail>();
      vi.spyOn(api, "specRead").mockReturnValue(reading.promise);
      const { result } = renderHook(() => useSpecs());
      act(() => result.current.select("spec_1"));
      act(() => useWorkspace.getState().beginProjectSwitch());
      await act(async () => {
        if (outcome === "success") reading.resolve(detailOf());
        else reading.reject(new Error("Project A's read failed"));
      });
      expect(result.current.detail, "a previous project's document reappeared after the switch").toBeNull();
      expect(result.current.problem, "a previous project's read error appeared after the switch").toBeNull();
    },
  );

  for (const operation of ["save", "approve", "resolve", "revalidate", "fileProposedTasks"] as const) {
    for (const outcome of ["success", "failure"] as const) {
      it(`discards_the_old_projects_${operation}_${outcome}_without_finishing_the_new_projects_save`, async () => {
        const { result, a } = await selected();
        const oldOperation = deferred<void>();
        const newSave = deferred<api.SpecDetail>();
        const b = detailOf({ summary: summary({ id: "spec_b", project_root: "/other" }), text: "B on disk" });
        const save = vi.spyOn(api, "specSave").mockReturnValue(newSave.promise);
        if (operation === "save") {
          save.mockImplementationOnce(async () => { await oldOperation.promise; return a; });
          await act(async () => result.current.edit("A submitted"));
        } else if (operation === "approve") {
          vi.spyOn(api, "specApprove").mockImplementation(async () => {
            await oldOperation.promise;
            return { approved: false, refused_because: "A was refused", promoted: 0, spec: a };
          });
        } else if (operation === "resolve") {
          vi.spyOn(api, "questionResolve").mockImplementation(async () => {
            await oldOperation.promise;
            return resolvedWith(a);
          });
        } else if (operation === "revalidate") {
          vi.mocked(api.specRead).mockImplementationOnce(async () => {
            await oldOperation.promise;
            return a;
          });
        } else {
          vi.spyOn(api, "planGateApprove").mockImplementation(async () => {
            await oldOperation.promise;
            return { created: [], replayed: false, status: "backlog" };
          });
        }
        act(() => {
          if (operation === "resolve") result.current.resolve(QUESTION_A, "A's resolution");
          else if (operation === "fileProposedTasks") result.current.fileProposedTasks(plan);
          else result.current[operation]();
        });
        expect(result.current.busy).toBe(true);
        vi.mocked(api.specList).mockResolvedValue([b.summary]);
        vi.mocked(api.specRead).mockResolvedValue(b);
        await act(async () => useWorkspace.getState().beginProjectSwitch());
        await act(async () => result.current.select(b.summary.id));
        await act(async () => result.current.edit("B's unsaved text"));
        act(() => result.current.save());
        const readsBeforeOldAnswer = vi.mocked(api.specRead).mock.calls.length;
        await act(async () => {
          if (outcome === "success") oldOperation.resolve();
          else oldOperation.reject(new Error("A's operation failed"));
        });

        expect(result.current.busy, "the old operation's completion cleared the new project's pending save").toBe(true);
        expect(result.current.detail).toEqual(b);
        expect(result.current.draft).toBe("B's unsaved text");
        expect(result.current.refusal).toBeNull();
        expect(useWorkspace.getState().notices, "a previous project's operation announced itself in the new project").toEqual([]);
        expect(api.specRead, "filing in the previous project started a read against the new host root").toHaveBeenCalledTimes(readsBeforeOldAnswer);
        await act(async () => newSave.resolve({ ...b, text: "B's unsaved text" }));
        expect(result.current.busy).toBe(false);
        expect(result.current.draft).toBeNull();
      });
    }
  }

  it("a_save_names_the_text_the_edit_began_from_after_a_check_read_a_newer_file", async () => {
    // #246: a check keeps the reader's edit and draws the file as it is now. The save still
    // names what the edit was made from, so another editor's save since is refused.
    const { result, a } = await selected();
    await act(async () => result.current.edit("Mine."));
    vi.mocked(api.specRead).mockResolvedValue(detailOf({ text: "Theirs.\n" }));
    await act(async () => result.current.revalidate());
    expect(result.current.draft).toBe("Mine.");
    const save = vi.spyOn(api, "specSave").mockResolvedValue(detailOf());
    await act(async () => result.current.save());
    expect(save).toHaveBeenCalledWith(a.summary.id, "Mine.", a.text);
  });

  it("refuses_old_action_closures_as_soon_as_the_switch_begins_before_react_renders", async () => {
    const { result } = await selected();
    const clean = result.current;
    await act(async () => result.current.edit("A's unsaved text"));
    const dirty = result.current;
    const save = vi.spyOn(api, "specSave").mockResolvedValue(detailOf());
    const approve = vi.spyOn(api, "specApprove").mockResolvedValue({ approved: true, refused_because: null, promoted: 0, spec: detailOf() });
    const resolve = vi.spyOn(api, "questionResolve").mockResolvedValue(resolvedWith(detailOf()));
    const file = vi.spyOn(api, "planGateApprove").mockResolvedValue({ created: [], replayed: false, status: "backlog" });
    const reads = vi.mocked(api.specRead).mock.calls.length;
    await act(async () => {
      useWorkspace.getState().beginProjectSwitch();
      dirty.save();
      clean.approve();
      clean.resolve(QUESTION_A, "A's answer");
      clean.revalidate();
      clean.fileProposedTasks(plan);
      clean.select("spec_1");
      dirty.edit("A's late edit");
    });
    expect(save, "a stale Save closure crossed the project boundary").not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
    expect(file).not.toHaveBeenCalled();
    expect(api.specRead).toHaveBeenCalledTimes(reads);
    expect(result.current.draft).toBeNull();
  });

  it("forgets_filed_plan_state_when_the_reader_switches_away_and_back", async () => {
    const { result } = await selected();
    vi.spyOn(api, "planGateApprove").mockResolvedValue({ created: [], replayed: false, status: "backlog" });
    await act(async () => result.current.fileProposedTasks(plan));
    expect(result.current.planWasFiled(plan)).toBe(true);
    await act(async () => useWorkspace.getState().beginProjectSwitch());
    await act(async () => useWorkspace.getState().beginProjectSwitch());
    await act(async () => result.current.select("spec_1"));
    expect(result.current.planWasFiled(plan), "the new project's selection inherited stale filing state").toBe(false);
  });
});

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

  it("draws_the_questions_a_check_found_beside_the_findings_it_found_and_keeps_the_draft", async () => {
    // #247. Another window answered the question; this one checks the file again. The
    // findings say nothing is open, so the question has to stop being drawn open too.
    const open = QUESTION_A;
    const before = detailOf({
      summary: summary({ open_questions: 1 }),
      questions: [open],
      findings: [{ kind: "question", message: "Q open", blocks_approval: true }],
    });
    const after = detailOf({
      summary: summary({ open_questions: 0 }),
      questions: [{ ...open, resolution: "SQLite", resolved_at: "2026-09-14T10:00:00Z" }],
    });
    vi.spyOn(api, "specList").mockResolvedValue([before.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(before);
    vi.spyOn(api, "specValidate").mockResolvedValue(after.findings);
    const { result } = renderHook(() => useSpecs());
    await act(async () => result.current.select("spec_1"));
    await act(async () => result.current.edit("an unsaved revision"));

    vi.mocked(api.specRead).mockResolvedValue(after);
    await act(async () => result.current.revalidate());

    expect(result.current.detail?.findings).toEqual([]);
    expect(result.current.detail?.questions, "the check left an answered question drawn open").toEqual(after.questions);
    expect(result.current.specs[0]?.open_questions).toBe(0);
    expect(result.current.draft).toBe("an unsaved revision");
  });

  it("drops_a_check_that_was_sent_before_an_answer_this_window_has_since_drawn", async () => {
    // Check, then Resolve, and the check's read answers last. Drawn, it would put the
    // question just answered back up as open, with a Resolve control on it.
    const open = QUESTION_A;
    const stale = detailOf({ summary: summary({ open_questions: 1 }), questions: [open] });
    const resolved = detailOf({ questions: [{ ...open, resolution: "SQLite", resolved_at: "2026-09-14T10:00:00Z" }] });
    vi.spyOn(api, "specList").mockResolvedValue([stale.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(stale);
    vi.spyOn(api, "questionResolve").mockResolvedValue(resolvedWith(resolved));
    const { result } = renderHook(() => useSpecs());
    await act(async () => result.current.select("spec_1"));

    const check = deferred<api.SpecDetail>();
    vi.mocked(api.specRead).mockReturnValueOnce(check.promise);
    act(() => result.current.revalidate());
    await act(async () => result.current.resolve(QUESTION_A, "SQLite"));
    await act(async () => check.resolve(stale));

    expect(result.current.detail?.questions).toEqual(resolved.questions);
    expect(result.current.specs[0]?.open_questions).toBe(0);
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

    // The file now holds the first revision, so that is what the next save compares with:
    // the base the first save named is gone from disk, and no base at all only creates (#673).
    vi.mocked(api.specSave).mockResolvedValue(detailOf({ text: "typed while the save was in flight" }));
    await act(async () => {
      result.current.save();
    });
    expect(api.specSave).toHaveBeenLastCalledWith(
      "spec_1",
      "typed while the save was in flight",
      "first revision",
    );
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

describe("what a Resolve says when it lands (spec 032)", () => {
  it("names_how_many_are_left_and_never_says_the_spec_is_approved", async () => {
    const two = detailOf({ summary: summary({ open_questions: 2 }), questions: [QUESTION_A] });
    vi.spyOn(api, "specList").mockResolvedValue([two.summary]);
    vi.spyOn(api, "specRead").mockResolvedValue(two);
    const resolve = vi
      .spyOn(api, "questionResolve")
      .mockResolvedValue(resolvedWith(detailOf({ summary: summary({ open_questions: 1 }) })));
    const { result } = renderHook(() => useSpecs());
    await act(async () => result.current.select("spec_1"));
    await act(async () => result.current.resolve(QUESTION_A, "SQLite"));

    expect(resolve).toHaveBeenCalledWith({
      source: "tervin-spec",
      questionRef: "question_a",
      shownSha256: two.summary.hash ?? "",
      answer: "SQLite",
    });
    const said = useWorkspace.getState().notices;
    expect(said).toContain("Question resolved. 1 still open.");
    expect(said.join(" ")).not.toMatch(/approved/i);
  });

  it("says_nothing_is_open_or_why_the_spec_could_not_be_read_again", () => {
    const none = detailOf({ summary: summary({ open_questions: 0 }) });
    expect(resolvedNotice(none, null)).toBe("Question resolved. Nothing is open.");
    expect(resolvedNotice(null, "the board is busy")).toBe(
      "Question resolved. The Spec could not be read again: the board is busy",
    );
    expect(resolvedNotice(detailOf({ read_problem: "not a regular file" }), null)).toBe(
      "Question resolved. The Spec could not be read again: not a regular file",
    );
  });
});
