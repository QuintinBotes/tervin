/**
 * @vitest-environment jsdom
 *
 * What the Board decides, read off the hook rather than off the markup.
 *
 * Every word the surface says is decided here, which is the rule the surfaces phase 2c
 * re-composed are built to. What that buys is this file: the column a card lands in, the
 * counts the chips carry, and the absences the surface states are all answerable without
 * rendering anything, so the markup tests beside this one are free to be about markup.
 *
 * **The claims worth reading twice are the two about *not* saying something.** A read that
 * failed is not an empty board, and a number nobody measured is not a chip. Both are the
 * honesty rule pointed at a surface whose whole job is to summarise.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { COLUMNS, DRAWN_COLUMNS, TASK_STATUSES, drawnColumnFor, type TaskStatus } from "../../lib/board";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { sliceState, useBoard } from "./useBoard";

/** One card, with everything the board reads off it and nothing it does not. */
function card(id: string, status: TaskStatus, over: Partial<api.Task> = {}): api.TaskCard {
  return {
    task: {
      id,
      project_root: "/repo",
      spec_id: "spec_1",
      key: `TERV-${id}`,
      title: `Task ${id}`,
      body: "What the Task asks for",
      status,
      role_id: null,
      execution_mode: "single_agent",
      isolation: "worktree",
      branch: null,
      worktree: null,
      port: null,
      thread_id: null,
      created_at: "2026-09-01T09:00:00Z",
      updated_at: "2026-09-01T09:00:00Z",
      archived_at: null,
      ...over,
    },
    criteria: [],
  };
}

/** A criterion, met or not, so the meter has a numerator and a denominator. */
function criterion(taskId: string, met: boolean): api.Criterion {
  return {
    id: `crit_${taskId}_${met}`,
    task_id: taskId,
    text: "It works",
    test_name: null,
    met_at: met ? "2026-09-01T10:00:00Z" : null,
  };
}

/** A Spec row, with only the fields the approved count reads. */
function spec(id: string, approved: boolean): api.SpecSummary {
  return {
    id,
    project_root: "/repo",
    slug: id,
    declared_id: null,
    title: id,
    status: approved ? "approved" : "clarifying",
    path: `/repo/.tervin/specs/${id}.md`,
    repos: [],
    execution_mode: "single_agent",
    skill_profile: null,
    open_questions: 0,
    criteria_total: 0,
    criteria_met: 0,
    unparsed_lines: 0,
    problem: null,
    listing_truncated: false,
    hash: "a",
    approved_hash: approved ? "a" : null,
    updated_at: "2026-09-01T09:00:00Z",
    approved_at: approved ? "2026-09-01T09:30:00Z" : null,
  };
}

/** A Thread this window holds, in the state the caller names. */
function thread(id: string, state: api.ThreadState): ThreadView {
  return {
    id,
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: id,
    state,
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    paneId: null,
  };
}

/** The project the board is of, as the host would have reported it. */
function openProject(root: string): void {
  useWorkspace.setState({
    environment: { project_root: root } as unknown as api.ShellEnvironment,
  });
}

/**
 * The gap between the host moving and the window learning, forced exactly.
 *
 * This *is* the state `App.tsx` is in between `await api.setProjectRoot(picked)` and
 * `await s.refreshEnvironment()`: the switch has been announced, the host is elsewhere, and
 * `environment.project_root` still names the project being left. No timing is involved and
 * nothing is mocked into an unreachable shape, which is why this can be asserted rather
 * than described: it is the same two store writes the real route makes, stopped between
 * them.
 */
function switchBegins(): void {
  useWorkspace.getState().beginProjectSwitch();
}

/** The hook, with both reads answered, settled. */
async function board(cards: api.TaskCard[], specs: api.SpecSummary[] = []) {
  vi.spyOn(api, "taskList").mockResolvedValue(cards);
  vi.spyOn(api, "specList").mockResolvedValue(specs);
  const view = renderHook(() => useBoard());
  await waitFor(() => expect(view.result.current.loaded).toBe(true));
  return view;
}

beforeEach(() => {
  useWorkspace.setState({ threads: {}, projectSwitches: 0 });
  openProject("/repo");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("where a card is drawn", () => {
  it("puts_every_card_in_the_column_the_shared_table_names_and_writes_no_table_of_its_own", async () => {
    // The defect this is written against shipped in task 5: a board offering a drop the
    // transition table forbade, because the one test in the area compared a column with
    // itself. So the expectation is built from `lib/board.ts`, the mirror of the Rust,
    // and never from a list written here.
    const view = await board(TASK_STATUSES.map((status, i) => card(`t${i}`, status)));

    expect(view.result.current.columns.map((column) => column.id)).toEqual(
      DRAWN_COLUMNS.map((column) => column.id),
    );
    expect(view.result.current.columns.map((column) => column.title)).toEqual([
      "To do",
      "In progress",
      "In review",
      "Done",
    ]);

    for (const [index, status] of TASK_STATUSES.entries()) {
      const expected = drawnColumnFor(status)!;
      const found = view.result.current.columns.find((column) =>
        column.cards.some((c) => c.id === `t${index}`),
      );
      expect(found?.id, `a ${status} card landed in the wrong column`).toBe(expected.id);
    }
  });

  it("draws_a_finished_or_cancelled_card_in_done_with_its_own_word", async () => {
    // Until spec 048 these two were in no column and counted in a sentence. The redesign
    // draws a Done column, so they are cards again, and a cancelled one says so.
    const view = await board([
      card("a", "backlog"),
      card("b", "done"),
      card("c", "cancelled"),
    ]);

    const done = view.result.current.columns.find((column) => column.id === "done")!;
    expect(done.cards.map((c) => [c.id, c.ended])).toEqual([
      ["b", "done"],
      ["c", "cancelled"],
    ]);
    expect(done.drop, "Done must take no drop: a verdict moves a card there").toBeNull();
    expect(view.result.current.offBoard).toBeNull();
  });

  it("counts_and_names_a_status_no_column_holds_rather_than_dropping_the_card", async () => {
    // A host newer than this build can send a status the table has never heard of.
    const view = await board([
      card("a", "backlog"),
      card("b", "parked" as TaskStatus),
    ]);
    expect(view.result.current.columns.flatMap((column) => column.cards.map((c) => c.id))).toEqual(["a"]);
    expect(view.result.current.offBoard).toContain("One card");
    expect(view.result.current.offBoard).toContain("parked");
  });

  it("says_nothing_about_cards_being_off_the_board_when_none_are", async () => {
    const view = await board([card("a", "backlog")]);
    expect(view.result.current.offBoard).toBeNull();
  });
});

describe("what the board will not claim", () => {
  it("does_not_report_an_empty_board_when_the_read_failed", async () => {
    // The empty state's sentence is a claim about the project: there is nothing here.
    // A failed read is a claim about Tervin: it does not know. Drawing the first for the
    // second is the honesty rule broken in the direction a reader cannot detect.
    vi.spyOn(api, "taskList").mockRejectedValue(new Error("board.db is locked"));
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    expect(view.result.current.problem).toContain("board.db is locked");
    expect(view.result.current.empty).toBe(false);
  });

  it("reports_an_empty_board_only_once_the_read_has_answered_with_nothing", async () => {
    const view = await board([]);
    expect(view.result.current.problem).toBeNull();
    expect(view.result.current.empty).toBe(true);
  });

  it("hands_the_surface_no_list_of_absences_to_draw", async () => {
    // The design draws none, so what the board cannot supply is named in gaps.md, which
    // `board.dom.test.tsx` reads; a list here would be a second copy nothing draws.
    const view = await board([card("a", "backlog")], [spec("s", true)]);
    expect("absences" in view.result.current).toBe(false);
  });

  it("reads_no_spec_list_because_no_chip_counts_specs_any_more", async () => {
    const list = vi.spyOn(api, "specList");
    await board([card("a", "backlog")]);
    expect(list).not.toHaveBeenCalled();
  });
});

describe("what one card says", () => {
  it("names_the_agent_and_its_state_only_where_this_window_holds_the_thread", async () => {
    useWorkspace.setState({ threads: { thr_live: thread("thr_live", "editing") } });
    const view = await board([
      card("seen", "in_progress", { thread_id: "thr_live" }),
      card("unseen", "in_progress", { thread_id: "thr_gone" }),
      card("nobody", "in_progress"),
    ]);

    const cards = view.result.current.columns.find((c) => c.id === "in_progress")!.cards;
    const seen = cards.find((c) => c.id === "seen")!;
    expect(seen.agent.kind === "thread" && seen.agent.glyph).toBe("running");
    // The same status and no state: this window cannot see the Thread, so it cannot say
    // anything is happening now, and "No agent" would be false.
    expect(cards.find((c) => c.id === "unseen")!.agent).toEqual({ kind: "unseen" });
    expect(cards.find((c) => c.id === "nobody")!.agent).toEqual({ kind: "none" });
  });

  it("says_observed_where_tervin_sees_the_agent_working_and_cannot_stop_it", async () => {
    const watched = thread("thr_w", "executing");
    watched.permissions = { tervin_can_intercept: false, explanation: "x" } as api.PermissionState;
    useWorkspace.setState({ threads: { thr_w: watched } });
    const view = await board([card("a", "in_progress", { thread_id: "thr_w" })]);
    const only = view.result.current.columns.find((c) => c.id === "in_progress")!.cards[0]!;
    expect(only.agent.kind === "thread" && only.agent.glyph).toBe("observed");
  });

  it("draws_no_port_for_a_task_with_none_rather_than_drawing_it_blank", async () => {
    const view = await board([
      card("bare", "in_progress"),
      card("launched", "in_progress", { port: 4001 }),
    ]);

    const cards = view.result.current.columns.find((c) => c.id === "in_progress")!.cards;
    expect(cards.find((c) => c.id === "bare")!.port).toBeNull();
    expect(cards.find((c) => c.id === "launched")!.port).toBe("Port 4001");
  });

  it("carries_the_criteria_somebody_wrote_as_the_only_denominator_on_the_card", async () => {
    const withCriteria = card("a", "backlog");
    withCriteria.criteria = [criterion("a", true), criterion("a", true), criterion("a", false)];
    const view = await board([withCriteria, card("b", "backlog")]);

    const cards = view.result.current.columns.find((c) => c.id === "backlog")!.cards;
    expect(cards.find((c) => c.id === "a")!.criteria).toBe("2 of 3 criteria met");
    expect(cards.find((c) => c.id === "b")!.criteria).toBeNull();
  });

  it("offers_actions_and_opens_launch_consent_before_starting_a_run", async () => {
    // Opening launch is a request for consent and writes no status.
    const view = await board([card("a", "backlog")]);
    const only = view.result.current.columns.find((c) => c.id === "backlog")!.cards[0]!;

    const refused = only.kebab.filter((row) => row.disabled);
    expect(refused).toEqual([]);
    act(() => only.kebab.find((row) => row.label === "Start agent run")!.onSelect());
    expect(view.result.current.pendingLaunch).toEqual({ id: "a", source: "menu" });
    for (const row of only.kebab.filter((r) => !r.disabled)) {
      expect(typeof row.onSelect, `${row.label} has nothing to run`).toBe("function");
    }
  });

  it("offers_assign_agent_only_where_a_launch_is_the_next_step", async () => {
    const view = await board([
      card("todo", "ready_for_agent"),
      card("busy", "in_progress", { thread_id: "thr_x" }),
      card("review", "in_review"),
      card("over", "done"),
    ]);
    const all = view.result.current.columns.flatMap((c) => c.cards);
    const offered = all.filter((c) => c.assign !== null).map((c) => c.id);
    expect(offered).toEqual(["todo"]);
    act(() => all.find((c) => c.id === "todo")!.assign!());
    expect(view.result.current.pendingLaunch).toEqual({ id: "todo", source: "card" });
  });
});

/**
 * The Role on a Thread is the host's record now (spec 005): `task_launch` writes it onto the
 * Thread row and `thread://launched` carries it, so the board neither learns a Role's name
 * from a launch nor writes one onto a Thread.
 */
describe("a launch leaves the Thread's Role to the host", () => {
  it("the_board_never_writes_a_role_onto_a_thread", async () => {
    const launched = card("a", "in_progress", { role_id: "role_x", thread_id: "thr_x" });
    const view = await board([launched]);
    const recorded = { id: "role_x", name: "Tester", glyph: "tester" as const, colour: "#4ADE80" };
    await act(async () => {
      useWorkspace.setState({
        threads: {
          thr_x: { ...thread("thr_x", "executing"), role: recorded },
          thr_y: thread("thr_y", "executing"),
        },
      });
    });
    await act(async () => {
      view.result.current.launched(launched.task);
    });
    expect(useWorkspace.getState().threads.thr_x?.role).toEqual(recorded);
    expect(useWorkspace.getState().threads.thr_y?.role ?? null).toBeNull();
  });
});

describe("the way into Review", () => {
  it("opens_review_from_a_card_waiting_on_a_verdict_and_from_no_other", async () => {
    const view = await board([card("a", "backlog"), card("b", "in_review")]);
    const all = view.result.current.columns.flatMap((column) => column.cards);
    expect(all.filter((c) => c.openReview !== null).map((c) => c.id)).toEqual(["b"]);
    const open = vi.spyOn(useWorkspace.getState(), "setSurface");
    act(() => all.find((c) => c.id === "b")!.openReview!());
    expect(open).toHaveBeenCalledWith("review");
  });
});

describe("reading the board again", () => {
  it("replaces_a_failure_with_the_cards_when_the_second_read_answers", async () => {
    const list = vi
      .spyOn(api, "taskList")
      .mockRejectedValueOnce(new Error("board.db is locked"))
      .mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);

    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.problem).not.toBeNull());

    await act(async () => {
      view.result.current.reload();
    });
    await waitFor(() => expect(view.result.current.problem).toBeNull());
    expect(view.result.current.columns[0]!.cards.map((c) => c.id)).toEqual(["a"]);
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe("the project the board is of", () => {
  it("clears_the_previous_projects_cards_before_the_new_projects_read_answers", async () => {
    // A mount-only read is not enough here: the project can change while Board is up,
    // and a mount-only read left the previous project's cards drawn, counted and
    // actionable after a switch.
    //
    // **The second read is held open on purpose**, and without that this test asserts
    // nothing: a hook that cleared nothing and simply re-read would answer with the same
    // fixture inside the same `act`, and the assertion below would pass over a board that
    // had never been cleared at all. That is entry 1 of `recurring-defects.md`, and the
    // `pending` guard under the change is what keeps the fixture able to pose the question.
    let release: ((cards: api.TaskCard[]) => void) | null = null;
    const list = vi
      .spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "blocked")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    expect(view.result.current.columns[0]!.cards).toHaveLength(1);

    list.mockImplementation(
      () => new Promise<api.TaskCard[]>((resolve) => (release = resolve)),
    );
    await act(async () => {
      openProject("/other");
    });

    expect(release, "the new project's read already answered, so nothing is being held")
      .not.toBeNull();
    expect(view.result.current.columns.flatMap((c) => c.cards)).toEqual([]);
    expect(view.result.current.loaded, "the board claims to be read while it is not").toBe(
      false,
    );
    expect(
      String(view.result.current.columns.flatMap((c) => c.cards).filter((c) => c.status === "blocked").length),
      "the previous project's blocked count survived the switch",
    ).toBe("0");
  });

  it("reads_the_board_again_when_the_project_changes", async () => {
    const list = vi.spyOn(api, "taskList").mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue([card("z", "backlog")]);
    await act(async () => {
      openProject("/other");
    });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    expect(list).toHaveBeenCalledTimes(2);
    expect(view.result.current.columns[0]!.cards.map((c) => c.id)).toEqual(["z"]);
  });

  it("discards_an_answer_about_the_project_that_was_open_when_the_read_started", async () => {
    // The half the render-phase clear cannot do: a read that was already in flight answers
    // *after* the switch, with a generation that is still perfectly current, and its cards
    // are the previous project's. Two guards for two failures, and this one is the reason
    // the clear deliberately leaves the generation alone: a bump there would catch this
    // case too and leave the project comparison passing on the generation's evidence.
    let answer: ((cards: api.TaskCard[]) => void) | null = null;
    vi.spyOn(api, "taskList").mockImplementationOnce(
      () => new Promise<api.TaskCard[]>((resolve) => (answer = resolve)),
    );
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    expect(view.result.current.loaded).toBe(false);

    // Switched while the first read is still out, and the second read answers with the new
    // project's board, which is empty.
    vi.mocked(api.taskList).mockResolvedValue([]);
    await act(async () => {
      openProject("/other");
    });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    // Now the first project's read comes back.
    expect(answer, "the first read was never held, so nothing is being tested").not.toBeNull();
    await act(async () => {
      answer!([card("a", "backlog"), card("b", "blocked")]);
    });

    expect(view.result.current.columns.flatMap((c) => c.cards)).toEqual([]);
    expect(String(view.result.current.columns.flatMap((c) => c.cards).filter((c) => c.status === "blocked").length)).toBe("0");
  });

  it("cannot_let_a_slow_read_land_on_top_of_a_newer_one_in_the_same_project", async () => {
    // The generation guard's own case, with the project standing still, so it is asserted
    // on its own evidence rather than on the project comparison's. Nothing else in this
    // hook would stop the first answer arriving after the second.
    let first: ((cards: api.TaskCard[]) => void) | null = null;
    vi.spyOn(api, "taskList").mockImplementationOnce(
      () => new Promise<api.TaskCard[]>((resolve) => (first = resolve)),
    );
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    expect(view.result.current.loaded).toBe(false);

    vi.mocked(api.taskList).mockResolvedValue([card("new", "backlog")]);
    await act(async () => {
      view.result.current.reload();
    });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    expect(first, "the first read was never held, so nothing is being tested").not.toBeNull();
    await act(async () => {
      first!([card("stale", "backlog")]);
    });

    expect(view.result.current.columns[0]!.cards.map((c) => c.id)).toEqual(["new"]);
  });

  it("files_no_duplicate_from_a_card_the_project_has_since_moved_away_from", async () => {
    // The harmful half of the same defect, and the reason the guard is on the write as
    // well as on the render. `taskCreate` takes *content*, not an id, and the host scopes
    // it to whatever project is open now, so a Duplicate chosen from a stale card files
    // one project's Task into another. Archive and Delete fail the host's own scope check
    // and are the harmless half; this one succeeds against the wrong board.
    const create = vi.spyOn(api, "taskCreate");
    const view = await board([card("a", "backlog")]);
    // Captured while the card is still the open project's, which is the menu a reader has
    // on screen at the moment the project moves under them.
    const stale = view.result.current.columns[0]!.cards[0]!.kebab.find(
      (row) => row.label === "Duplicate",
    )!;

    await act(async () => {
      openProject("/other");
    });
    await act(async () => {
      stale.onSelect();
    });

    expect(create).not.toHaveBeenCalled();
  });

  it("deletes_nothing_from_a_card_the_project_has_since_moved_away_from", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const view = await board([card("a", "backlog")]);
    const stale = view.result.current.columns[0]!.cards[0]!.kebab.find(
      (row) => row.label === "Delete",
    )!;

    await act(async () => {
      openProject("/other");
    });
    await act(async () => {
      stale.onSelect();
    });

    // Not even the question: a dialog about a card in a project nobody is looking at is a
    // confirmation somebody could answer yes to.
    expect(view.result.current.pendingDelete).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("duplicating a card", () => {
  /** What `taskCreate` answers with, so the copy has an id and a key of its own. */
  function copyOf(id: string): api.TaskCard {
    const made = card(id, "backlog");
    made.task.key = `TERV-${id}`;
    return made;
  }

  it("copies_the_acceptance_criteria_with_it_in_the_one_write_and_claims_none_met", async () => {
    // The criteria meter is the one fraction this product allows on a card, on the grounds
    // that a person wrote the denominator. A copy that quietly lost them would draw no bar,
    // and a card with no bar is how this board says nobody wrote criteria for this one.
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    const source = card("a", "backlog");
    source.criteria = [criterion("a", true), criterion("a", false)];
    source.criteria[0]!.text = "The scanner is off its per-read buffer";
    source.criteria[0]!.test_name = "a_marker_split_across_reads_is_still_read";
    source.criteria[0]!.spec_criterion = "C1";
    source.task.spec_id = "spec_1";
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(create).toHaveBeenCalledTimes(1);
    const [project, , drafts] = create.mock.calls[0]!;
    // The card's own project, so the host can refuse a copy of one it has moved away from.
    expect(project).toBe(source.task.project_root);
    expect(drafts).toEqual([
      {
        text: "The scanner is off its per-read buffer",
        testName: "a_marker_split_across_reads_is_still_read",
        specCriterion: "C1",
      },
      { text: "It works", testName: undefined },
    ]);
  });

  it("leaves_out_the_link_of_an_imported_tasks_criterion_which_the_host_would_refuse", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    const source = card("a", "backlog");
    source.task.spec_id = null;
    source.criteria = [criterion("a", false)];
    source.criteria[0]!.spec_criterion = "SC-001";
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(create.mock.calls[0]![2]).toEqual([{ text: "It works", testName: undefined }]);
  });

  it("says_the_hosts_own_words_when_the_copy_is_refused", async () => {
    vi.spyOn(api, "taskCreate").mockRejectedValue(new Error("board.db is locked"));
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const view = await board([card("a", "backlog")]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(notices).toEqual(["board.db is locked"]);
  });
});

describe("deleting a card", () => {
  it("asks_before_it_deletes_and_names_the_task_and_how_much_goes_with_it", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const source = card("a", "backlog");
    source.criteria = [criterion("a", true), criterion("a", false)];
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Delete")!
        .onSelect();
    });

    expect(remove, "the menu row deleted without asking").not.toHaveBeenCalled();
    expect(view.result.current.pendingDelete).toEqual({
      id: "a",
      key: "TERV-a",
      criteria: 2,
    });
  });

  it("writes_nothing_at_all_when_the_confirmation_is_cancelled", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const view = await board([card("a", "backlog")]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Delete")!
        .onSelect();
    });
    await act(async () => {
      view.result.current.cancelDelete();
    });

    expect(remove).not.toHaveBeenCalled();
    expect(view.result.current.pendingDelete).toBeNull();
    expect(view.result.current.columns[0]!.cards).toHaveLength(1);
  });

  it("deletes_once_the_confirmation_is_answered_and_says_what_did_not_go", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const view = await board([card("a", "backlog")]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Delete")!
        .onSelect();
    });
    await act(async () => {
      view.result.current.confirmDelete();
    });

    expect(remove).toHaveBeenCalledWith("a");
    expect(notices.join(" ")).toContain("Its Ledger rows are not.");
  });
});

describe("the gap between the host moving and the window learning", () => {
  it("clears_the_board_when_the_switch_begins_and_not_when_the_window_finds_out", async () => {
    // The falsification round 2 found, asserted from the inside. `beginProjectSwitch` is
    // everything `App.tsx` does before it awaits `setProjectRoot`; the root is deliberately
    // left naming the old project, because that is what the window still says. A board that
    // only watched the root would still be holding these cards here.
    //
    // **The second read is held open**, for the reason the sibling test in "the project the
    // board is of" holds its own: a board that cleared nothing and simply re-read would
    // answer with the same fixture inside the same `act`, and every assertion below would
    // pass over a board that was never cleared. That is the fixture-blindness class, and it
    // reappeared here the first time this test was written.
    let release: ((cards: api.TaskCard[]) => void) | null = null;
    vi.spyOn(api, "taskList").mockResolvedValueOnce([
      card("a", "backlog"),
      card("b", "blocked"),
    ]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    expect(view.result.current.columns[0]!.cards).toHaveLength(1);

    vi.mocked(api.taskList).mockImplementation(
      () => new Promise<api.TaskCard[]>((resolve) => (release = resolve)),
    );
    await act(async () => {
      switchBegins();
    });

    expect(
      useWorkspace.getState().environment?.project_root,
      "the fixture stopped modelling the gap: the window already knows about the move",
    ).toBe("/repo");
    expect(release, "the read after the switch already answered, so nothing is being held")
      .not.toBeNull();
    expect(view.result.current.columns.flatMap((c) => c.cards)).toEqual([]);
    expect(view.result.current.loaded, "the board claims to be read while it is not")
      .toBe(false);
    expect(
      String(view.result.current.columns.flatMap((c) => c.cards).filter((c) => c.status === "blocked").length),
    ).toBe("0");
  });

  it("files_no_duplicate_from_a_card_drawn_before_the_switch_began", async () => {
    // The harmful write, in the window where both roots agree. `taskCreate` takes content
    // and the host scopes it to whatever it is on now, so this is one project's Task filed
    // into another's board, which is ruling R16 from the interface side.
    const create = vi.spyOn(api, "taskCreate");
    const view = await board([card("a", "backlog")]);
    const stale = view.result.current.columns[0]!.cards[0]!.kebab.find(
      (row) => row.label === "Duplicate",
    )!;

    await act(async () => {
      switchBegins();
    });
    await act(async () => {
      stale.onSelect();
    });

    expect(create).not.toHaveBeenCalled();
  });

  it("archives_nothing_from_a_card_drawn_before_the_switch_began", async () => {
    // The harmless half, guarded anyway. The host would refuse this one on its own scope
    // check; what the guard buys is a sentence instead of a failure the reader has to
    // interpret, and a rule that does not depend on which commands happen to be scoped.
    const archive = vi.spyOn(api, "taskArchive");
    const view = await board([card("a", "backlog")]);
    const stale = view.result.current.columns[0]!.cards[0]!.kebab.find(
      (row) => row.label === "Archive",
    )!;

    await act(async () => {
      switchBegins();
    });
    await act(async () => {
      stale.onSelect();
    });

    expect(archive).not.toHaveBeenCalled();
  });

  it("reads_the_board_again_when_a_switch_begins_so_a_refused_one_recovers", async () => {
    // A switch the host refuses never changes the root, so a board keyed on the root alone
    // would stay blank for the life of the window. Keyed on the switch, it clears and reads
    // again, and the second read is the same project because nothing moved.
    const list = vi.spyOn(api, "taskList").mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => {
      switchBegins();
    });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    expect(list).toHaveBeenCalledTimes(2);
    expect(view.result.current.columns[0]!.cards.map((c) => c.id)).toEqual(["a"]);
  });
});

describe("the dialog's sentence is about the board as it is", () => {
  it("counts_the_criteria_that_are_on_the_card_now_rather_than_when_the_row_was_chosen", async () => {
    // The third instance of the same shape: a count copied at the click is a claim about a
    // board that has since moved. The dialog says what goes, so the number has to be the
    // one that is there.
    const source = card("a", "backlog");
    source.criteria = [criterion("a", false)];
    const grown = card("a", "backlog");
    grown.criteria = [criterion("a", false), criterion("a", true), criterion("a", false)];
    grown.criteria[1]!.id = "c2";
    grown.criteria[2]!.id = "c3";
    const list = vi.spyOn(api, "taskList").mockResolvedValue([source]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Delete")!
        .onSelect();
    });
    expect(view.result.current.pendingDelete!.criteria).toBe(1);

    // Somebody else adds two criteria, and the board re-reads while the dialog is open.
    list.mockResolvedValue([grown]);
    await act(async () => {
      view.result.current.reload();
    });

    expect(view.result.current.pendingDelete!.criteria).toBe(3);
  });

  it("closes_the_dialog_when_the_card_it_is_about_has_left_the_board", async () => {
    // A confirmation standing over a Task this board no longer holds is a question nobody
    // can answer usefully, and a Delete button under it is worse than an abrupt close.
    const list = vi.spyOn(api, "taskList").mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Delete")!
        .onSelect();
    });
    expect(view.result.current.pendingDelete).not.toBeNull();

    list.mockResolvedValue([]);
    await act(async () => {
      view.result.current.reload();
    });

    expect(view.result.current.pendingDelete).toBeNull();
  });
});

describe("the drop write", () => {
  it("a_refusal_with_no_available_columns_says_so_instead_of_advertising_another_refusal", async () => {
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice").mockClear();
    const view = await board([card("a", "in_progress")]);
    // Empty capability intersections are covered at the gesture seam; this public
    // callback tests the reader's sentence for that answer, without inventing a write.
    act(() => view.result.current.refuseCard({
      column: COLUMNS[2]!, reason: "review is unavailable", availableColumns: [],
    }));
    expect(notice).toHaveBeenCalledExactlyOnceWith(
      "Cannot drop into In review: review is unavailable. No destination column is available right now.",
    );
  });

  for (const change of ["switch announcement", "root change"] as const) {
    it(`a_stale_drag_cannot_write_after_a_${change.replaceAll(" ", "_")}`, async () => {
      const move = vi.spyOn(api, "taskMove");
      openProject("/repo");
      const view = await board([card("a", "in_progress")]);
      const drop = view.result.current.dropCard;
      act(() => {
        if (change === "switch announcement") switchBegins();
        else openProject("/other");
        drop("a", COLUMNS[0]!);
      });
      expect(move).not.toHaveBeenCalled();
    });
  }

  it("a_failed_drop_keeps_the_card_where_it_was_and_says_the_hosts_error", async () => {
    let reject!: (reason: unknown) => void;
    vi.spyOn(api, "taskMove").mockImplementation(() => new Promise((_, no) => { reject = no; }));
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
    const view = await board([card("a", "in_progress")]);
    act(() => view.result.current.dropCard("a", COLUMNS[0]!));
    expect(view.result.current.columns[1]!.cards.map((entry) => entry.id)).toEqual(["a"]);
    await act(async () => reject(new Error("the host refused this transition")));
    expect(view.result.current.columns[1]!.cards.map((entry) => entry.id)).toEqual(["a"]);
    expect(notice).toHaveBeenCalledWith("the host refused this transition");
  });

  it("a_drop_finishing_after_a_switch_cannot_supersede_the_new_boards_read", async () => {
    let finish!: (value: api.TaskCard) => void;
    vi.spyOn(api, "taskMove").mockImplementation(() => new Promise((yes) => { finish = yes; }));
    openProject("/repo");
    const view = await board([card("a", "in_progress")]);
    act(() => view.result.current.dropCard("a", COLUMNS[0]!));
    vi.mocked(api.taskList).mockResolvedValue([card("b", "backlog")]);
    await act(async () => { switchBegins(); openProject("/other"); });
    await waitFor(() => expect(view.result.current.columns[0]!.cards.map((entry) => entry.id)).toEqual(["b"]));
    const reads = vi.mocked(api.taskList).mock.calls.length;
    await act(async () => finish(card("a", "ready_for_agent")));
    expect(api.taskList).toHaveBeenCalledTimes(reads);
    expect(view.result.current.columns[0]!.cards.map((entry) => entry.id)).toEqual(["b"]);
  });
});

it("review_accepts_an_in_progress_drop_and_the_host_creates_its_gate", async () => {
  const moved = card("a", "in_review");
  const move = vi.spyOn(api, "taskMove").mockResolvedValue(moved);
  const view = await board([card("a", "in_progress")]);
  expect(view.result.current.refuseColumn(COLUMNS[2]!, "in_progress")).toBeNull();
  act(() => view.result.current.dropCard("a", COLUMNS[2]!));
  await waitFor(() => expect(move).toHaveBeenCalledWith("a", "in_review"));
});

it("all_drags_out_of_review_explain_the_pending_verdict_and_never_launch", async () => {
  const view = await board([card("a", "in_review")]);
  const move = vi.spyOn(api, "taskMove");
  for (const column of COLUMNS.filter((entry) => entry.id !== "review")) {
    expect(view.result.current.refuseColumn(column, "in_review")).toMatch(/verdict.*pending.*verdict bar/);
    act(() => view.result.current.dropCard("a", column));
  }
  expect(move).not.toHaveBeenCalled();
  expect(view.result.current.pendingLaunch).toBeNull();
});

it("a_review_cards_start_action_opens_review_without_a_launch_preview", async () => {
  const view = await board([card("a", "in_review")]);
  const open = vi.spyOn(useWorkspace.getState(), "setSurface");
  act(() => view.result.current.launchCard("a", "menu"));
  expect(open).toHaveBeenCalledWith("review");
  expect(view.result.current.pendingLaunch).toBeNull();
});

it("the_chip_state_is_joined_to_a_task_by_its_body_line", () => {
  const states = new Map([["UK-DB-0001", "PATCHING"], ["UK-0001", "ACCEPTED"]]);
  const line = "From Unknot slice UK-DB-0001 of CMP-3";
  expect(sliceState(`${line}\n\nWork on UK-0001`, states)).toBe("PATCHING");
  expect(sliceState(`Work on UK-0001\n${line}`, states)).toBeNull();
  expect(sliceState("From Unknot slice UK-0009 of CMP-3", states)).toBeNull();
});

describe("a card whose Spec has open questions (spec 032)", () => {
  const asking = (id: string, status: TaskStatus, open: number): api.TaskCard => ({
    ...card(id, status),
    open_questions: open,
    spec_slug: "glow-chrome",
  });

  it("is_clarifying_with_its_count_and_offers_no_agent_run_until_they_are_answered", async () => {
    const view = await board([asking("a", "backlog", 2), asking("b", "ready_for_agent", 1)]);
    const cards = view.result.current.columns.flatMap((column) => column.cards);
    const two = cards.find((c) => c.id === "a")!;
    const one = cards.find((c) => c.id === "b")!;
    expect(two.statusWord).toBe("Clarifying");
    expect(two.questions).toBe("2 open questions on glow-chrome");
    expect(one.questions).toBe("1 open question on glow-chrome");
    expect(one.statusWord).toBe("Clarifying");
    const start = two.kebab.find((row) => row.label === "Start agent run")!;
    expect(start.disabled).toBe(true);
    expect(two.kebabReason).toBe("Resolve open questions in this spec first");
  });

  it("a_grilled_card_is_clarifying_in_progress_for_its_own_grills_question_only", async () => {
    const view = await board([
      { ...asking("a", "in_progress", 1), grill_open: true },
      { ...asking("b", "in_progress", 1), grill_open: false },
    ]);
    const cards = view.result.current.columns.flatMap((column) => column.cards);
    const grilled = cards.find((c) => c.id === "a")!;
    expect(grilled.statusWord).toBe("Clarifying");
    expect(grilled.kebab.find((row) => row.label === "Start agent run")!.disabled).toBe(true);
    expect(grilled.kebabReason).toBe("Resolve open questions in this spec first");
    // One an agent is working on keeps its own word, whatever a Grill beside it asked.
    expect(cards.find((c) => c.id === "b")!.statusWord).toBeNull();
  });

  it("draws_none_of_it_with_nothing_open_and_keeps_a_review_cards_own_reason", async () => {
    const view = await board([asking("a", "backlog", 0), asking("b", "in_review", 2)]);
    const cards = view.result.current.columns.flatMap((column) => column.cards);
    const quiet = cards.find((c) => c.id === "a")!;
    const review = cards.find((c) => c.id === "b")!;
    expect(quiet.statusWord).toBe("Backlog");
    expect(quiet.questions).toBeNull();
    expect(quiet.kebab.find((row) => row.label === "Start agent run")!.disabled).toBeFalsy();
    expect(review.questions).toBeNull();
    expect(review.kebabReason).toContain("A verdict is pending");
  });
});

describe("an arena launch (spec 031)", () => {
  it("a_partly_started_arena_says_which_lane_did_not_start_and_why", async () => {
    // Before the mount: the hook takes the store's own function when it renders.
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice").mockImplementation(() => {});
    const toast = vi.spyOn(useWorkspace.getState(), "pushToast").mockReturnValue("toast_1");
    const view = await board([card("a", "backlog")]);
    await act(async () => view.result.current.launched(card("a", "in_progress").task, [
      { letter: "a", started: true, said: null },
      { letter: "b", started: false, said: "codex was not found on PATH" },
    ]));
    expect(toast.mock.calls.map(([sent]) => sent.text)).toEqual(["Arena launched: 1 lane on Task a"]);
    expect(notice.mock.calls.flat()).toContain("Lane B did not start: codex was not found on PATH");
  });
});
