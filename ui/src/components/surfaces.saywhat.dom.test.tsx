/**
 * @vitest-environment jsdom
 *
 * A surface saying what it is, to a reader who did not write the code.
 *
 * Spec 39.2, from finding #14. It is not about the words being wrong: the surface
 * already said something true. What was wrong was where it sat, since a correct paragraph in
 * the top-left corner of a blank window reads as content that happened to be short.
 *
 * Spec 39.4's half of this file was the Tasks surface, which put its list above its
 * provenance so rows a repository had committed read as rows Tervin had found. That
 * surface is retired and its claims went with it; the finding stands on the record.
 *
 * The surface here is drawn on Specs from phase 2b. `SpecsSurface` is the component
 * since phase 3 moved `PlanSurface` into the Specs folder, and the empty state's route is
 * the one it had.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../app.harness";
import { useWorkspace, type ThreadView } from "../lib/store";
import { SpecsSurface } from "../surfaces/specs/SpecsSurface";

function thread(): ThreadView {
  return {
    id: "thr_plan",
    profileId: "p1",
    runtimeId: "claude",
    title: "port the parser",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  } as unknown as ThreadView;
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

describe("an empty plan review, which the Specs surface draws", () => {
  it("centres_the_sentence_as_a_block_rather_than_leaving_it_in_a_corner", () => {
    // The whole finding. `.empty` is right for a panel drawing one instead of its rows —
    // it sits where the first row would, and the panel's frame says what the region is.
    // A full-screen surface has no frame, so the same paragraph reads as a short plan.
    const { container } = render(<SpecsSurface />);
    // Scoped to the plan gate: Specs draws two regions since phase 3, and the spec files
    // beside this one carry an empty state of their own.
    const empty = container.querySelector('[data-testid="specs-plan-gate"] [data-slot=empty]');
    expect(empty, "the plan review drew no empty state").not.toBeNull();
    expect(
      empty!.parentElement?.classList.contains("justify-center"),
      "the empty state is not placed as a surface's, so it sits top-left in a blank window",
    ).toBe(true);
  });

  it("keeps_the_sentence_it_already_had_right", () => {
    // The text was reported as good and is not the thing being changed. Asserted so a
    // layout fix cannot quietly become a rewrite.
    const { container } = render(<SpecsSurface />);
    expect(container.textContent).toContain("No Thread selected");
  });

  it("places_the_other_empty_state_the_same_way", async () => {
    // A Thread selected and no plan proposed — the arm the screenshot was taken of.
    await act(async () => {
      useWorkspace.setState({ activeThreadId: "thr_plan", threads: { thr_plan: thread() } });
    });
    const { container } = render(<SpecsSurface />);
    // Scoped to the plan gate: Specs draws two regions since phase 3, and the spec files
    // beside this one carry an empty state of their own.
    const empty = container.querySelector('[data-testid="specs-plan-gate"] [data-slot=empty]');
    expect(container.textContent).toContain("has not proposed a plan");
    expect(empty!.parentElement?.classList.contains("justify-center")).toBe(true);
  });
});
