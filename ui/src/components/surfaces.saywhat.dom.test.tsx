/**
 * @vitest-environment jsdom
 *
 * Two surfaces saying what they are, to a reader who did not write the code.
 *
 * Spec 39.2 and 39.4, from findings #14 and #15. Neither is about the words being
 * wrong — both surfaces already said something true. What was wrong was where it sat:
 * the Plan surface put a correct paragraph in the top-left corner of a blank window, so
 * it read as content that happened to be short; the Tasks surface put its list above its
 * provenance, so rows a repository had committed read as rows Tervin had found.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { useWorkspace, type ThreadView } from "../lib/store";
import { PlanSurface } from "./PlanSurface";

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

describe("an empty Plan surface", () => {
  it("centres_the_sentence_as_a_block_rather_than_leaving_it_in_a_corner", () => {
    // The whole finding. `.empty` is right for a panel drawing one instead of its rows —
    // it sits where the first row would, and the panel's frame says what the region is.
    // A full-screen surface has no frame, so the same paragraph reads as a short plan.
    const { container } = render(<PlanSurface narrow={false} />);
    const empty = container.querySelector(".empty");
    expect(empty, "the Plan surface drew no empty state").not.toBeNull();
    expect(
      empty!.parentElement?.classList.contains("empty-surface"),
      "the empty state is not placed as a surface's, so it sits top-left in a blank window",
    ).toBe(true);
  });

  it("keeps_the_sentence_it_already_had_right", () => {
    // The text was reported as good and is not the thing being changed. Asserted so a
    // layout fix cannot quietly become a rewrite.
    const { container } = render(<PlanSurface narrow={false} />);
    expect(container.textContent).toContain("No Thread selected");
  });

  it("places_the_other_empty_state_the_same_way", async () => {
    // A Thread selected and no plan proposed — the arm the screenshot was taken of.
    await act(async () => {
      useWorkspace.setState({ activeThreadId: "thr_plan", threads: { thr_plan: thread() } });
    });
    const { container } = render(<PlanSurface narrow={false} />);
    const empty = container.querySelector(".empty");
    expect(container.textContent).toContain("has not proposed a plan");
    expect(empty!.parentElement?.classList.contains("empty-surface")).toBe(true);
  });
});

/** The whole application, on the Tasks surface, with its two reads answered. */
async function onTasks(): Promise<HTMLElement> {
  const { container } = await mountApp();
  await act(async () => {
    useWorkspace.setState({ surface: "tasks" });
  });
  await act(async () => {});
  return container;
}

describe("the Tasks surface", () => {
  beforeEach(() => {
    vi.spyOn(api, "workflows").mockResolvedValue({
      project_root: "/Users/q/tervin-testbed",
      workflows: [],
      problem: null,
      // The consent record the surface reads to decide whether anything may run. A
      // sequence that has never been consented to is the case the provenance line is
      // written for, so it is the one these mount with.
      consent: { state: "never", at: null },
      problems: [],
    } as never);
    vi.spyOn(api, "triggersList").mockResolvedValue({
      triggers: [],
      project: [],
      problem: null,
    } as never);
  });

  it("says_where_the_rows_came_from_before_it_lists_them", async () => {
    // "Where the hell does the tasks feed from? It seems to be prepopulated with some
    // random shit." Everything needed to answer that was already on the surface and all
    // of it was under the list.
    const container = await onTasks();

    const said = container.querySelector('[data-testid="tasks-provenance"]')?.textContent ?? "";
    // Where: a directory, committed by somebody, in the project that is open.
    expect(said).toContain(".tervin/");
    expect(said).toContain("tervin-testbed");
    // And whether anything can run, which is the half that was buried.
    expect(said).toContain("runs none of them");
    expect(said).toContain("consent");
  });

  it("names_the_one_thing_on_it_that_tervin_did_start", async () => {
    // The surface holds three different things and the word "Tasks" covers all three.
    // Background work is the only one Tervin is responsible for, and not saying so is
    // what makes the other two read as Tervin's too.
    const container = await onTasks();

    const said = container.querySelector('[data-testid="tasks-provenance"]')?.textContent ?? "";
    expect(said).toContain("Background work");
    expect(said).toContain("this session");
  });

  it("still_answers_when_no_project_is_open", async () => {
    // A sentence naming a project it cannot name would be worse than the generic one.
    vi.spyOn(api, "workflows").mockResolvedValue({
      project_root: "",
      workflows: [],
      problem: null,
      consent: { state: "never", at: null },
      problems: [],
    } as never);
    const container = await onTasks();

    const said = container.querySelector('[data-testid="tasks-provenance"]')?.textContent ?? "";
    expect(said).toContain("the open project");
    expect(said).toContain("runs none of them");
  });
});
