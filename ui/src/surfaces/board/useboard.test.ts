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
import { COLUMNS, columnFor, type TaskStatus } from "../../lib/board";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { useBoard } from "./useBoard";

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
    const drawn: TaskStatus[] = [
      "backlog",
      "ready",
      "ready_for_agent",
      "in_progress",
      "blocked",
      "in_review",
    ];
    const view = await board(drawn.map((status, i) => card(`t${i}`, status)));

    expect(view.result.current.columns.map((column) => column.id)).toEqual(
      COLUMNS.map((column) => column.id),
    );
    expect(view.result.current.columns.map((column) => column.title)).toEqual(
      COLUMNS.map((column) => column.title),
    );

    for (const [index, status] of drawn.entries()) {
      const expected = columnFor(status)!;
      const found = view.result.current.columns.find((column) =>
        column.cards.some((c) => c.id === `t${index}`),
      );
      expect(found?.id, `a ${status} card landed in the wrong column`).toBe(expected.id);
    }
  });

  it("keeps_a_finished_or_cancelled_card_off_the_board_and_says_how_many_rather_than_dropping_them", async () => {
    // `columnFor` answers `null` for the two terminal statuses, and a board that simply
    // did not draw them would be quietly incomplete about somebody's own cards. The
    // sentence is the difference between "these are elsewhere" and "these are gone".
    const view = await board([
      card("a", "backlog"),
      card("b", "done"),
      card("c", "cancelled"),
    ]);

    const drawn = view.result.current.columns.flatMap((column) => column.cards.map((c) => c.id));
    expect(drawn).toEqual(["a"]);
    expect(view.result.current.offBoard).toContain("2");
    expect(view.result.current.offBoard).toContain("merges");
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

  it("names_the_two_chips_it_cannot_compute_rather_than_drawing_a_number_nobody_measured", async () => {
    // The design's strip is five chips and this tree can compute three. Nothing reports
    // what a Task cost, and no command reads a Task's transitions, so a cost of $0.00 and
    // a cycle time of 0h would both be measurements that were never taken.
    const view = await board([card("a", "backlog")], [spec("s", true)]);

    expect(view.result.current.stats.map((chip) => chip.label)).toEqual([
      "Agents active",
      "Specs approved",
      "Blocked",
    ]);
    const absent = view.result.current.absences.map((entry) => entry.what);
    expect(absent).toContain("Cost this week, where reported");
    expect(absent).toContain("Average cycle time");
    expect(absent).not.toContain("Moving a card");
    for (const entry of view.result.current.absences) {
      expect(entry.because.trim().length, `${entry.what} has no reason`).toBeGreaterThan(0);
    }
  });

  it("drops_the_specs_approved_chip_when_the_spec_read_failed_rather_than_counting_zero", async () => {
    vi.spyOn(api, "taskList").mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockRejectedValue(new Error("no project is open"));
    const view = renderHook(() => useBoard());
    await waitFor(() => expect(view.result.current.loaded).toBe(true));

    expect(view.result.current.stats.map((chip) => chip.label)).not.toContain("Specs approved");
    expect(view.result.current.absences.map((entry) => entry.what)).toContain("Specs approved");
  });
});

describe("the counts the chips carry", () => {
  it("counts_only_the_threads_this_window_can_see_working_as_agents_active", async () => {
    // A card in `in_progress` is the board's record and not an observation: the Thread
    // may be in another window, or over. What is observable here is the Threads this
    // window holds, so that is what the chip counts and what its label has to mean.
    useWorkspace.setState({
      threads: {
        one: thread("one", "executing"),
        two: thread("two", "completed"),
        three: thread("three", "waiting_for_permission"),
      },
    });
    // **Two cards in progress and one Thread working**, and the two numbers have to differ
    // for this to be testing anything: with one of each, a chip that counted cards would
    // pass on the number a chip counting Threads produces. That is entry 1 of
    // `recurring-defects.md` arriving in this file's own fixture, and the assertion under
    // it is what keeps the fixture able to pose the question.
    const view = await board([card("a", "in_progress"), card("b", "in_progress")]);
    expect(
      view.result.current.columns.find((c) => c.id === "in_progress")!.cards,
      "the fixture can no longer tell a count of cards from a count of Threads",
    ).toHaveLength(2);

    const chip = view.result.current.stats.find((entry) => entry.label === "Agents active")!;
    expect(chip.value).toBe("1");
    expect(chip.live).toBe(true);
  });

  it("counts_the_blocked_cards_and_leaves_the_chip_still_because_a_blocked_card_is_not_moving", async () => {
    // `CLAUDE.md` rejects an ambient glow on anything idle, and a blocked card is stopped
    // by definition. The count is amber and says the word; nothing about it is happening.
    const view = await board([card("a", "blocked"), card("b", "blocked"), card("c", "backlog")]);

    const chip = view.result.current.stats.find((entry) => entry.label === "Blocked")!;
    expect(chip.value).toBe("2");
    expect(chip.live).toBeFalsy();
  });

  it("counts_a_spec_as_approved_only_where_an_approval_was_recorded", async () => {
    // Three Specs and two approvals, and the third row is what gives the test teeth: a
    // Spec that has been approved and has since started is `executing`, so a count keyed
    // on the status word answers 1 and a count of recorded approvals answers 2. Without it
    // both implementations agree and this asserts nothing.
    const started = spec("three", true);
    started.status = "executing";
    const view = await board([], [spec("one", true), spec("two", false), started]);
    expect(
      view.result.current.stats.find((entry) => entry.label === "Specs approved")!.value,
    ).toBe("2");
    expect(
      started.status,
      "the fixture no longer tells an approval apart from the word `approved`",
    ).not.toBe("approved");
  });
});

describe("what one card says", () => {
  it("lights_a_card_in_progress_only_while_this_window_holds_a_working_thread_for_it", async () => {
    useWorkspace.setState({ threads: { thr_live: thread("thr_live", "editing") } });
    const view = await board([
      card("seen", "in_progress", { thread_id: "thr_live" }),
      card("unseen", "in_progress", { thread_id: "thr_gone" }),
    ]);

    const cards = view.result.current.columns.find((c) => c.id === "in_progress")!.cards;
    const seen = cards.find((c) => c.id === "seen")!;
    const unseen = cards.find((c) => c.id === "unseen")!;
    expect(seen.pill.state).toBe("running");
    expect(seen.pill.live).toBe(true);
    // The same status, the same word, and no glow: this window cannot see the Thread, so
    // it cannot say anything is happening now.
    expect(unseen.pill.state).toBe("running");
    expect(unseen.pill.live).toBe(false);
  });

  it("drops_a_metadata_item_it_has_no_value_for_rather_than_drawing_it_blank", async () => {
    const view = await board([
      card("bare", "in_progress"),
      card("launched", "in_progress", { port: 4001 }),
    ]);

    const cards = view.result.current.columns.find((c) => c.id === "in_progress")!.cards;
    expect(cards.find((c) => c.id === "bare")!.meta).toEqual([]);
    expect(cards.find((c) => c.id === "launched")!.meta).toEqual(["Port 4001"]);
  });

  it("carries_the_criteria_somebody_wrote_as_the_only_denominator_on_the_card", async () => {
    const withCriteria = card("a", "backlog");
    withCriteria.criteria = [criterion("a", true), criterion("a", true), criterion("a", false)];
    const view = await board([withCriteria, card("b", "backlog")]);

    const cards = view.result.current.columns.find((c) => c.id === "backlog")!.cards;
    expect(cards.find((c) => c.id === "a")!.criteria).toEqual({ met: 2, written: 3 });
    expect(cards.find((c) => c.id === "b")!.criteria).toEqual({ met: 0, written: 0 });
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
});

/**
 * Ruling R5's one link, from the side that writes it.
 *
 * Nothing in the event vocabulary carries a Role, so a Thread only ever has one because
 * this hook put it there. Two facts have to meet for that: the board's `task.role_id`,
 * which is on every card it reads, and the Role's *name*, which exists on this side only
 * in a launch preview. The second is why `launched` carries the Role — and it is also why
 * every claim below about *not* writing one matters more than the claim about writing it.
 * The absence is the ordinary state and R5 draws nothing for it.
 */
describe("the role a launch puts on its Thread", () => {
  /** A Role as the host's launch preview names one. */
  function role(id: string, name: string): api.LaunchRole {
    return { id, name, colour: "#22D3EE", default_mode: "single_agent" };
  }

  it("carries_the_role_a_launch_reported_onto_the_thread_that_launch_started", async () => {
    const launched = card("a", "in_progress", { role_id: "role_x", thread_id: "thr_x" });
    const view = await board([launched]);
    await act(async () => {
      useWorkspace.setState({ threads: { thr_x: thread("thr_x", "executing") } });
    });

    await act(async () => {
      view.result.current.launched(launched.task, role("role_x", "Tester"));
    });

    await waitFor(() =>
      expect(useWorkspace.getState().threads.thr_x?.role).toEqual({
        id: "role_x",
        name: "Tester",
      }),
    );
  });

  it("writes_the_role_onto_a_thread_that_arrives_after_the_task_claimed_it", async () => {
    // Why this seam and not the launch modal. `task_launch` answers with a `Task`; the
    // Thread reaches this window separately, through `thread://launched` and `upsertThread`,
    // and often after. A write made at the moment of consent would land on nothing and the
    // card would never carry a word.
    const launched = card("a", "in_progress", { role_id: "role_x", thread_id: "thr_x" });
    const view = await board([launched]);
    await act(async () => {
      view.result.current.launched(launched.task, role("role_x", "Reviewer"));
    });
    expect(useWorkspace.getState().threads.thr_x, "the fixture stopped posing the question")
      .toBeUndefined();

    await act(async () => {
      useWorkspace.setState({ threads: { thr_x: thread("thr_x", "executing") } });
    });

    await waitFor(() =>
      expect(useWorkspace.getState().threads.thr_x?.role).toEqual({
        id: "role_x",
        name: "Reviewer",
      }),
    );
  });

  it("writes_no_role_at_all_where_this_window_has_never_heard_the_role_named", async () => {
    // **The commonest case, and the one R5 is actually about.** A card read back from a
    // board this window did not launch from carries `role_id` and nothing else: the id is
    // not a label, and the board's own listing has no names in it. So nothing is written,
    // and `usethreads.test.ts` is where the consequence — no role element on the card — is
    // held. Writing `{ id, name: role_id }` here would put an internal identifier on screen
    // as if it were a word somebody chose.
    await board([card("a", "in_progress", { role_id: "role_x", thread_id: "thr_x" })]);
    await act(async () => {
      useWorkspace.setState({ threads: { thr_x: thread("thr_x", "executing") } });
    });

    expect(useWorkspace.getState().threads.thr_x?.role ?? null).toBeNull();
  });

  it("writes_nothing_onto_the_thread_of_a_task_that_names_no_role", async () => {
    const launched = card("a", "in_progress", { role_id: null, thread_id: "thr_x" });
    const view = await board([launched]);
    await act(async () => {
      useWorkspace.setState({ threads: { thr_x: thread("thr_x", "executing") } });
    });

    // A launch under no Role, which is every launch this tree can currently make: nothing
    // in the product creates a Role, so `preview.roles` is empty and the modal reports null.
    await act(async () => {
      view.result.current.launched(launched.task, null);
    });

    expect(useWorkspace.getState().threads.thr_x?.role ?? null).toBeNull();
  });

  it("forgets_the_role_names_it_learned_when_the_project_moves", async () => {
    // Role ids are the board's and a board is a project's, so a name learned here is a
    // claim about this project only. Two projects whose Roles share an id would otherwise
    // label one project's Thread with the other project's word.
    const here = card("a", "in_progress", { role_id: "role_x", thread_id: "thr_x" });
    const view = await board([here]);
    await act(async () => {
      view.result.current.launched(here.task, role("role_x", "Tester"));
    });

    vi.mocked(api.taskList).mockResolvedValue([
      card("z", "in_progress", { role_id: "role_x", thread_id: "thr_z" }),
    ]);
    await act(async () => {
      openProject("/other");
    });
    await waitFor(() => expect(view.result.current.loaded).toBe(true));
    await act(async () => {
      useWorkspace.setState({ threads: { thr_z: thread("thr_z", "executing") } });
    });

    expect(useWorkspace.getState().threads.thr_z?.role ?? null).toBeNull();
  });
});

describe("the column feet", () => {
  it("opens_review_from_its_foot_while_the_other_two_explain_why_they_cannot_create", async () => {
    const view = await board([card("a", "backlog")]);
    const feet = view.result.current.columns.map((column) => column.add);
    expect(feet.map((foot) => foot.label)).toEqual(["Add spec", "Add task", "Open verdict bar"]);
    expect(feet[0]!.because).toContain("writes no Spec");
    expect(feet[1]!.because).toContain("does not create Tasks");
    expect(feet[2]!.because).toBeNull();
    const open = vi.spyOn(useWorkspace.getState(), "setSurface");
    act(() => feet[2]!.onPress!());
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
    // Board is a static import and the surface every launch opens on, so it is never
    // unmounted: a mount-only read left the previous project's cards drawn, counted and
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
      view.result.current.stats.find((chip) => chip.label === "Blocked")!.value,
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
    expect(view.result.current.stats.find((chip) => chip.label === "Blocked")!.value).toBe("0");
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
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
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

  it("copies_the_acceptance_criteria_with_it_with_fresh_ids_and_none_met", async () => {
    // The criteria meter is the one fraction this product allows on a card, on the grounds
    // that a person wrote the denominator. A copy that quietly lost them would draw no bar,
    // and a card with no bar is how this board says nobody wrote criteria for this one.
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    const setCriteria = vi.spyOn(api, "taskCriteriaSet").mockResolvedValue(copyOf("copy"));
    const source = card("a", "backlog");
    source.criteria = [criterion("a", true), criterion("a", false)];
    source.criteria[0]!.text = "The scanner is off its per-read buffer";
    source.criteria[0]!.test_name = "a_marker_split_across_reads_is_still_read";
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(setCriteria).toHaveBeenCalledTimes(1);
    const [taskId, drafts] = setCriteria.mock.calls[0]!;
    expect(taskId).toBe("copy");
    expect(drafts).toEqual([
      {
        text: "The scanner is off its per-read buffer",
        testName: "a_marker_split_across_reads_is_still_read",
      },
      { text: "It works", testName: undefined },
    ]);
    // Fresh ids and nothing met, both by omission: the host mints an id for a draft that
    // carries none and leaves `met_at` null for one that does not say it was met. A copy
    // inheriting the moment somebody met the original would claim work done on another Task.
    for (const draft of drafts) {
      expect(draft).not.toHaveProperty("id");
      expect(draft.met).toBeUndefined();
    }
  });

  it("files_no_half_copy_when_the_criteria_cannot_be_written", async () => {
    // No host command files a Task and its criteria in one transaction, so the
    // compensation is here: the new card goes back, and the notice says the copy was not
    // filed rather than reporting a success that is half a card.
    vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    vi.spyOn(api, "taskCriteriaSet").mockRejectedValue(new Error("board.db is locked"));
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const source = card("a", "backlog");
    source.criteria = [criterion("a", false)];
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(remove).toHaveBeenCalledWith("copy");
    expect(notices.join(" ")).toContain("was not copied");
    expect(notices.join(" ")).toContain("board.db is locked");
  });

  it("says_the_half_copy_is_on_the_board_when_it_could_not_be_taken_back", async () => {
    // The one case where the compensation itself fails. A card on the board without the
    // criteria it was supposed to carry is a fact the reader has to know, so the sentence
    // names it rather than reporting the first failure and going quiet about the second.
    vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    vi.spyOn(api, "taskCriteriaSet").mockRejectedValue(new Error("criteria refused"));
    vi.spyOn(api, "taskDelete").mockRejectedValue(new Error("and the removal too"));
    const notices: string[] = [];
    useWorkspace.setState({ pushNotice: (text: string) => void notices.push(text) });
    const source = card("a", "backlog");
    source.criteria = [criterion("a", false)];
    const view = await board([source]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(notices.join(" ")).toContain("is on the board without");
    expect(notices.join(" ")).toContain("and the removal too");
  });

  it("writes_no_criteria_call_at_all_for_a_card_that_has_none", async () => {
    const create = vi.spyOn(api, "taskCreate").mockResolvedValue(copyOf("copy"));
    const setCriteria = vi.spyOn(api, "taskCriteriaSet");
    const view = await board([card("a", "backlog")]);

    await act(async () => {
      view.result.current.columns[0]!.cards[0]!.kebab.find((r) => r.label === "Duplicate")!
        .onSelect();
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(setCriteria).not.toHaveBeenCalled();
  });
});

describe("deleting a card", () => {
  it("asks_before_it_deletes_and_names_the_task_and_how_much_goes_with_it", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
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
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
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
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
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
      view.result.current.stats.find((chip) => chip.label === "Blocked")!.value,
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
      "Cannot drop into Review and approval: review is unavailable. No destination column is available right now.",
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
