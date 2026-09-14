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
import { SPEC_STATUS_WORD, specsHeader, useSpecs } from "./useSpecs";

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
