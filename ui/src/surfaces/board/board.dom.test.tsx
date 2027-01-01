/**
 * @vitest-environment jsdom
 *
 * The Board as a reader meets it: four columns, the cards in them, and the absences.
 *
 * `useboard.test.ts` beside this file holds what the surface *decides*. What is asserted
 * here is what is on screen, and two of the claims are only checkable here:
 *
 * - **No bar is drawn anywhere.** The criteria are a count in words, and only where
 *   somebody wrote any. So the claim is about the element, not about the props.
 * - **No HTML5 drag attribute is written in the board or its gesture module.**
 *   `dragDropEnabled` prevents HTML5 `dragover` reaching the shipped window's document.
 *   jsdom has no drag model at all and
 *   dispatches whatever a test tells it to, so a board built on those attributes passes
 *   every mounted test in this repository and is dead in the product. A source scan is the
 *   only shape of test that can say this, which is why it is written as one.
 *
 * Green pointer paths here are evidence about arithmetic and the callback contract only,
 * including the IPC requests the reader makes. They do not observe a product drag, real
 * pointer capture, or how these styles paint in WebKit.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { status } from "@/design/unknot.testkit";
import { COLUMNS, TASK_STATUSES } from "../../lib/board";
import { useWorkspace } from "../../lib/store";
import { ToastHost } from "../../shell/ToastHost";
import { BoardSurface } from "./BoardSurface";
import { arena, lane } from "./lanes.testkit";

/** One card, with everything the board reads and nothing it does not. */
function card(id: string, status: api.TaskStatus, over: Partial<api.Task> = {}): api.TaskCard {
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

/** Mount with both reads answered, settled. */
async function open(cards: api.TaskCard[], specs: api.SpecSummary[] = []) {
  vi.spyOn(api, "taskList").mockResolvedValue(cards);
  vi.spyOn(api, "specList").mockResolvedValue(specs);
  const view = render(<BoardSurface />);
  await waitFor(() => expect(view.container.querySelector('[data-testid="board-surface"]')).not.toBeNull());
  // The surface draws before the Task list resolves, so a test that opened a card's menu
  // straight away found no card under load (the gate for 013 on 2026-11-19). One render
  // draws every card the list returned, so the first one is the wait.
  if (cards.length > 0) {
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid^="board-card-"]')).not.toBeNull(),
    );
  }
  return view;
}

/** `ui/src`, found from either working directory vitest may be started in. */
function uiSrc(): string {
  for (const candidate of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(resolve(path, "App.tsx"))) return path;
  }
  throw new Error(`ui/src was not found from ${process.cwd()}`);
}

beforeEach(() => {
  // Zustand copies action functions into its next snapshot, which can retain a spy
  // after its original snapshot was restored. Count only this test's notifications.
  vi.clearAllMocks();
  useWorkspace.setState({ threads: {}, boardView: "tasks" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what a sidecar put on a Task", () => {
  it("is_drawn_on_that_tasks_card_and_no_other", async () => {
    const badge = { target: "1", text: "3 todo", tone: "neutral" as const };
    const from = { sidecar: "indexer", status: null, badges: [badge], rows: [], forms: [], ended: null };
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    vi.spyOn(api, "sidecarContributions").mockResolvedValue({ seq: 1, groups: [from] });
    await open([card("1", "ready"), card("2", "ready")]);
    const drawn = await screen.findAllByTestId("board-card-contributed");
    expect(drawn.map((el) => el.closest("[data-task-id]")!.getAttribute("data-task-id"))).toEqual(["1"]);
    expect(drawn[0]!.textContent).toContain("From sidecar indexer: 3 todo");
  });
});

describe("the four columns", () => {
  it("draws_the_design_s_four_columns_in_its_order_and_none_of_its_own", async () => {
    // With a card on it: an empty board draws its own way in rather than empty columns.
    await open([card("a", "backlog")]);
    const headings = screen.getAllByTestId("board-column-title").map((el) => el.textContent);
    expect(headings).toEqual(["To do", "In progress", "In review", "Done"]);
  });

  it("a_slice_task_draws_its_unknot_state_as_a_chip_and_stays_in_its_column", async () => {
    const read = vi.spyOn(api, "unknotStatus").mockResolvedValue(status({ slices: [
      { id: "UK-0001", campaign_id: "CMP-1", risk: "low", state: "AWAITING_APPROVAL" },
      { id: "UK-0002", campaign_id: "CMP-1", risk: "low", state: "REVIEW_READY" },
    ] }));
    const move = vi.spyOn(api, "taskMove");
    (await open([card("plain", "backlog")])).unmount();
    expect(read).not.toHaveBeenCalled();
    await open([
      card("a", "backlog", { body: "From Unknot slice UK-0001 of CMP-1" }),
      card("b", "in_progress", { body: "From Unknot slice UK-0002 of CMP-1" }),
    ]);
    const first = screen.getByTestId("board-card-a");
    await within(first).findByText("AWAITING_APPROVAL per unknot");
    within(first).getByText("per unknot 0.4.0 at abc1234");
    expect(first.getAttribute("data-task-status")).toBe("backlog");
    expect(screen.getByTestId("board-column-backlog").contains(first)).toBe(true);
    within(screen.getByTestId("board-column-in_progress")).getByText("REVIEW_READY per unknot");
    expect(read).toHaveBeenCalledTimes(1);
    expect(move).not.toHaveBeenCalled();
  });

  it("every_stored_task_is_in_one_of_the_four_columns", async () => {
    const view = await open(TASK_STATUSES.map((status, i) => card(`t${i}`, status)));
    const drawn = [...view.container.querySelectorAll("[data-task-id]")].map((el) => el.getAttribute("data-task-status"));
    expect(drawn.sort()).toEqual([...TASK_STATUSES].sort());
    expect(view.container.querySelector('[data-testid="board-offboard"]')).toBeNull();
  });

  it("counts_the_cards_it_drew_in_each_column_rather_than_the_cards_it_was_given", async () => {
    await open([
      card("a", "backlog"),
      card("b", "ready"),
      card("c", "in_progress"),
      card("d", "done"),
    ]);
    expect(screen.getAllByTestId("board-column-count").map((el) => el.textContent)).toEqual([
      "2",
      "1",
      "0",
      "1",
    ]);
  });

  it("a_column_says_its_count_and_draws_no_bar", async () => {
    const measured = card("a", "backlog");
    measured.criteria = [
      { id: "c1", task_id: "a", text: "x", test_name: null, met_at: "2026-09-01T10:00:00Z" },
      { id: "c2", task_id: "a", text: "y", test_name: null, met_at: null },
    ];
    const view = await open([measured, card("b", "in_progress")]);
    expect(view.container.querySelector('[role="progressbar"], progress')).toBeNull();
    expect(screen.getAllByTestId("board-column-count").map((el) => el.textContent)).toEqual(["1", "1", "0", "0"]);
  });
});

describe("a card's checks", () => {
  const gate = (name: string, result: api.TaskGate["result"], said: string): api.TaskGate => ({
    position: 0,
    name,
    command: `run ${name}`,
    result,
    said,
    output: "1 failed, 3 passed",
    at: "2026-12-10T09:00:00Z",
  });
  const checked = (status: api.TaskStatus, over: Partial<api.TaskCard> = {}): api.TaskCard => ({
    ...card("a", status, { thread_id: "th_1", worktree: "/wt" }),
    gates: [gate("lint", "pass", "exit 0"), gate("test", "fail", "exit 1")],
    ...over,
  });

  it("say_what_was_seen_of_each_and_where_they_stopped", async () => {
    await open([checked("in_progress")]);
    const drawn = screen.getByTestId("board-card-checks").textContent;
    expect(drawn).toContain("lint: exit 0");
    expect(drawn).toContain("test: exit 1");
    expect(drawn).toContain("Stopped at test");
    // What it printed is not said as Tervin's own.
    expect(drawn).not.toContain("passed");
  });

  it("claim_no_stop_while_they_run_and_draw_nothing_once_the_task_has_ended", async () => {
    await open([
      checked("in_review", { gates_running: true }),
      { ...checked("done"), task: card("b", "done").task },
    ]);
    const drawn = screen.getAllByTestId("board-card-checks");
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.textContent).toContain("Checks running");
    expect(drawn[0]!.textContent).not.toContain("Stopped");
    expect(screen.queryByTestId("board-send-back")).toBeNull();
    expect(screen.queryByTestId("board-run-checks")).toBeNull();
  });

  it("send_the_work_back_with_what_they_found_once_a_person_has_read_it", async () => {
    const did: unknown[] = [];
    vi.spyOn(api, "taskMove").mockImplementation(async (...args) => {
      did.push(args);
      return checked("in_review");
    });
    vi.spyOn(api, "taskVerdict").mockImplementation(async (...args) => {
      did.push(args);
      return { ...checked("in_progress").task, host_run: "The run on box was not stopped." };
    });
    await open([checked("in_progress")]);
    fireEvent.click(screen.getByTestId("board-send-back"));
    const note = screen.getByLabelText("Note") as HTMLTextAreaElement;
    expect(note.value).toBe(
      'The check "test" did not pass: exit 1\n\nIts command: run test\n\n' +
        "The end of what it printed:\n1 failed, 3 passed",
    );
    expect(did).toEqual([]);
    fireEvent.change(note, { target: { value: "Fix the test." } });
    await act(async () => fireEvent.click(screen.getByTestId("board-send-back-confirm")));
    expect(did).toEqual([
      ["a", "in_review"],
      ["a", "send_back", "Fix the test."],
    ]);
    expect(useWorkspace.getState().notices.at(-1)).toContain("The run on box was not stopped.");
    expect(screen.queryByLabelText("Note")).toBeNull();
  });

  it("read_the_board_again_when_an_agent_is_launched_from_outside_it", async () => {
    // `tervin ctl launch-task` (spec 040 T020) launches with no dialog to reread the board.
    const heard = new Map<string, () => void>();
    vi.spyOn(api, "on").mockImplementation(async (name, hear) => {
      heard.set(name, hear as () => void);
      return () => {};
    });
    await open([checked("in_progress")]);
    const reads = vi.mocked(api.taskList).mock.calls.length;
    await act(async () => heard.get("thread://launched")!());
    expect(vi.mocked(api.taskList).mock.calls.length).toBe(reads + 1);
    // What a handoff is proposed from is read from the record, so this comes once it is written.
    await act(async () => heard.get("board://handoff")!());
    expect(vi.mocked(api.taskList).mock.calls.length).toBe(reads + 2);
  });

  it("keep_the_note_somebody_is_writing_and_send_it_to_no_other_agent", async () => {
    const heard = new Map<string, () => void>();
    vi.spyOn(api, "on").mockImplementation(async (name, hear) => {
      heard.set(name, hear as () => void);
      return () => {};
    });
    const move = vi.spyOn(api, "taskMove");
    const verdict = vi.spyOn(api, "taskVerdict");
    await open([checked("in_progress")]);
    fireEvent.click(screen.getByTestId("board-send-back"));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Fix the test." } });
    const other = checked("in_progress", { gates_running: true });
    other.task.thread_id = "th_2";
    vi.mocked(api.taskList).mockResolvedValue([other]);
    await act(async () => heard.get("board://checks")!());
    expect(screen.getByTestId("board-card-checks").textContent).toContain("Checks running");
    await act(async () => fireEvent.click(screen.getByTestId("board-send-back-confirm")));
    expect(move).not.toHaveBeenCalled();
    expect(verdict).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("Fix the test.");
    expect(useWorkspace.getState().notices.at(-1)).toContain("has moved on");
  });

  it("keep_the_note_of_a_send_back_that_was_refused", async () => {
    vi.spyOn(api, "taskVerdict").mockRejectedValue(new Error("The Task changed."));
    await open([checked("in_review")]);
    fireEvent.click(screen.getByTestId("board-send-back"));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Fix the test." } });
    await act(async () => fireEvent.click(screen.getByTestId("board-send-back-confirm")));
    expect((screen.getByLabelText("Note") as HTMLTextAreaElement).value).toBe("Fix the test.");
    expect(useWorkspace.getState().notices).toContain("The Task changed.");
  });

  it("offer_no_second_run_of_wardens_check_which_is_the_merge_queues", async () => {
    const command = "node scripts/warden.mjs --suite vitest,cargo,convert,ingest --warden /w.js";
    await open([checked("in_review", { gates: [{ ...gate("warden", "fail", "BLOCK: 1 test(s) failed"), command }] })]);
    expect(screen.getByTestId("board-card-checks").textContent).toContain("BLOCK: 1 test(s) failed");
    expect(screen.queryByTestId("board-run-checks")).toBeNull();
  });

  it("run_again_on_a_press_and_a_refusal_is_said", async () => {
    const run = vi.spyOn(api, "taskGatesRun").mockRejectedValue({
      code: "no_checks",
      message: "This project has no checks.",
    });
    await open([checked("in_review")]);
    await act(async () => fireEvent.click(screen.getByTestId("board-run-checks")));
    expect(run).toHaveBeenCalledWith("a");
    expect(useWorkspace.getState().notices).toContain("This project has no checks.");
  });
});

describe("the card", () => {
  it("says_what_it_waits_on_until_it_is_settled", async () => {
    const said = "T014 waits on T012, T013.";
    const waiting = card("a", "ready_for_agent");
    const done = card("b", "done");
    waiting.waits_on = said;
    done.waits_on = said;
    await open([waiting, done]);
    expect(screen.getAllByTestId("board-card-waits").map((el) => el.textContent)).toEqual([said]);
  });

  it("a_proposed_handoff_is_a_line_with_its_reason_and_a_launch_action", async () => {
    const ready = (id: string, because: api.HandoffReady["because"]) => ({
      ...card(id, "in_progress", { thread_id: `thr_${id}` }),
      handoff: { to_role: "Reviewer", because },
    });
    const at = new Date(2026, 8, 1, 10, 42).toISOString();
    const preview = vi.spyOn(api, "launchPreview").mockReturnValue(new Promise(() => {}));
    await open([
      ready("a", { kind: "tests_passed", block_id: "b12", passed: 3, at }),
      ready("b", { kind: "thread_completed", at }),
      card("c", "in_progress", { thread_id: "thr_c" }),
    ]);
    expect(screen.getAllByTestId("board-card-handoff").map((el) => el.firstChild?.textContent)).toEqual([
      "Handoff ready: to Reviewer, because tests passed in Block b12 at 10:42",
      "Handoff ready: to Reviewer, because its Thread's last turn ended at 10:42",
    ]);
    await act(async () => fireEvent.click(screen.getAllByRole("button", { name: "Launch handoff" })[0]!));
    // The modal reads its first preview 150ms after it opens.
    await waitFor(() => expect(preview).toHaveBeenCalledWith({ taskId: "a", purpose: "handoff" }));
    expect(screen.getByRole("dialog").textContent).toContain("Hand off this Task");
  });

  it("says_how_many_of_its_specs_questions_are_open_and_nothing_when_none_are", async () => {
    const asking = { ...card("a", "backlog"), open_questions: 2, spec_slug: "glow-chrome" };
    await open([asking, card("b", "backlog")]);
    expect(screen.getAllByTestId("board-card-questions").map((el) => el.textContent)).toEqual([
      "2 open questions on glow-chrome",
    ]);
  });

  it("an_issue_closed_on_github_draws_closed_on_github_and_the_card_does_not_move", async () => {
    const filed = card("a", "ready_for_agent");
    filed.issue = { number: 9, url: "https://github.com/o/r/issues/9", closed: true };
    // Nothing moves it: the host never does (`speckit_issues.rs`), and the card draws the words.
    await open([filed, card("b", "backlog")]);
    expect(screen.getAllByTestId("board-card-issue").map((el) => el.textContent)).toEqual([
      "#9 closed on GitHub",
    ]);
  });

  it("says_criteria_met_as_a_count_only_where_somebody_wrote_criteria", async () => {
    const measured = card("a", "backlog");
    measured.criteria = [
      { id: "c1", task_id: "a", text: "x", test_name: null, met_at: "2026-09-01T10:00:00Z" },
      { id: "c2", task_id: "a", text: "y", test_name: null, met_at: null },
    ];
    const view = await open([measured, card("b", "backlog")]);

    const withCount = view.container.querySelector('[data-testid="board-card-a"]')!;
    const without = view.container.querySelector('[data-testid="board-card-b"]')!;
    expect(withCount.querySelector('[data-testid="board-card-facts"]')!.textContent).toBe("1 of 2 criteria met");
    expect(without.querySelector('[data-testid="board-card-facts"]')).toBeNull();
    expect(without.textContent).not.toContain("criteria");
  });

  it("says_the_status_as_a_word_and_carries_the_repository_and_the_key", async () => {
    const view = await open([card("a", "ready", { project_root: "/work/shop-api" })]);
    const only = view.container.querySelector('[data-testid="board-card-a"]')!;
    expect(only.textContent).toContain("shop-api · TERV-a");
    // "Held", because nothing promotes a Task into `ready`: a card sitting there is one
    // somebody put there by hand, which is what `status.rs` says the word has to be.
    expect(only.querySelector('[data-testid="board-card-status"]')!.textContent).toBe("Held");
  });

  it("offers_the_cards_actions_with_start_agent_run_available", async () => {
    const view = await open([card("a", "backlog")]);
    const trigger = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="board-card-a"] [data-slot="row-menu-trigger"]',
    )!;
    expect(trigger.getAttribute("aria-label")).toBe("Task actions");
    fireEvent.click(trigger);
    // Base UI portals the sheet to the body; a refused row is `data-disabled`.
    const sheet = document.querySelector('[role="menu"]')!;
    const refused = [...sheet.querySelectorAll('[role="menuitem"]')].filter((b) => b.hasAttribute("data-disabled"));
    expect(refused).toEqual([]);
    expect(sheet.textContent).toContain("Start agent run");
  });

  it("a_card_with_a_spec_links_to_it_and_one_without_draws_no_link", async () => {
    const view = await open([card("a", "backlog", { spec_id: "spec_9" }), card("b", "backlog", { spec_id: null })]);
    expect(view.container.querySelector('[data-testid="board-card-b"] [data-testid="board-spec"]')).toBeNull();
    fireEvent.click(view.container.querySelector('[data-testid="board-card-a"] [data-testid="board-spec"]')!);
    expect(useWorkspace.getState().surface).toBe("board");
    expect(useWorkspace.getState().boardView).toBe("specs");
    expect(useWorkspace.getState().wantedSpec).toBe("spec_9");
  });

  it("an_unassigned_card_offers_assign_agent", async () => {
    const launch = vi.spyOn(api, "taskLaunch");
    vi.spyOn(api, "launchPreview").mockReturnValue(new Promise(() => {}));
    const view = await open([card("a", "ready_for_agent"), card("b", "in_review")]);
    const card_a = view.container.querySelector('[data-testid="board-card-a"]')!;
    expect(card_a.textContent).toContain("No agent");
    expect(view.container.querySelector('[data-testid="board-card-b"] [data-testid="board-assign"]')).toBeNull();
    fireEvent.click(card_a.querySelector('[data-testid="board-assign"]')!);
    // Assigning is the launch consent dialog, and nothing runs until it is answered.
    expect(screen.getByRole("dialog", { name: "Start agent run" })).toBeTruthy();
    expect(launch).not.toHaveBeenCalled();
  });

  it("a_card_says_its_agents_state_in_a_glyph_and_a_word", async () => {
    useWorkspace.setState({
      threads: { thr: { id: "thr", profileId: "p", runtimeId: "claude-code", title: "x", state: "executing", events: [], capabilities: null, permissions: null, info: null } },
    });
    const view = await open([card("a", "in_progress", { thread_id: "thr" })]);
    const agent = view.container.querySelector('[data-testid="board-card-a"] [data-testid="board-agent"]')!;
    expect(agent.textContent).toContain("claude-code");
    expect(agent.textContent).toContain("Running");
    expect(agent.querySelector("svg")).not.toBeNull();
  });

  it("a_card_with_an_agent_draws_its_last_test_result", async () => {
    // Spec 048 T075: the same line Review draws, from the same read of the Thread's Blocks.
    vi.spyOn(api, "blocksQuery").mockImplementation(async (filter) =>
      filter.thread_id === "thr_t"
        ? [{ id: "b7", command: "pnpm test", tests: { runner: "vitest", passed: 9, failed: 0, skipped: 1 } } as never]
        : [],
    );
    const view = await open([card("a", "in_review", { thread_id: "thr_t" }), card("b", "backlog")]);
    const line = await within(view.getByTestId("board-card-a")).findByTestId("tests-line");
    expect(line.textContent).toContain("Tests: 9 passed, 0 failed, 1 skipped");
    expect(line.textContent).toContain("pnpm test");
    // Nothing failed, so nothing to show.
    expect(within(line).queryByRole("button")).toBeNull();
    expect(within(view.getByTestId("board-card-b")).queryByTestId("tests-line")).toBeNull();
  });

  it("a_waiting_card_goes_to_the_request", async () => {
    useWorkspace.setState({
      surface: "board",
      threads: { thr: { id: "thr", profileId: "p", runtimeId: "claude-code", title: "x", state: "waiting_for_permission", events: [], capabilities: null, permissions: null, info: null } },
      pendingApprovals: [{ id: "req", thread_id: "thr" } as api.ApprovalRequest],
    });
    const view = await open([card("a", "in_progress", { thread_id: "thr" })]);
    const badge = [...view.container.querySelectorAll('[data-testid="board-card-a"] button')].find((b) => b.textContent === "Waiting for approval")!;
    fireEvent.click(badge);
    // No pane in this window holds the Thread, so the request is answered on Agents.
    expect(useWorkspace.getState().surface).toBe("agents");
    useWorkspace.setState({ pendingApprovals: [] });
  });

  it("a_done_card_says_done_and_cannot_be_picked_up", async () => {
    const move = vi.spyOn(api, "taskMove");
    await open([card("a", "done"), card("b", "cancelled")]);
    dragBoxes();
    expect(screen.getByTestId("board-card-a").textContent).toContain("Done");
    expect(screen.getByTestId("board-card-b").textContent).toContain("Cancelled");
    boardPointer("pointerdown", 350, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
    boardPointer("pointermove", 50);
    expect(screen.getByTestId("board-card-a").hasAttribute("data-dragging")).toBe(false);
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });
});

describe("the Role a card is held by (spec 005, FR-007)", () => {
  it("a_task_with_a_role_draws_the_letter_avatar_titled_with_its_name", async () => {
    vi.spyOn(api, "roleList").mockResolvedValue([
      {
        role: {
          id: "role_7f", project_root: "/p", name: "tester", colour: "#4ADE80", glyph: "tester",
          default_mode: "single_agent", instructions: "", handoff_rules: [], subagent_policy: "",
          tools: ["read"], permission: "as_rules", skills: [], created_at: "2026-09-01T09:00:00Z", updated_at: "2026-09-01T09:00:00Z",
        },
        usage: { live: 1, archived: 0 },
        unreadable_rules: [],
      },
    ]);
    const view = await open([card("a", "backlog", { role_id: "role_7f" })]);
    const avatar = await waitFor(() => {
      const found = view.container.querySelector<HTMLElement>('[data-testid="board-role"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(avatar.getAttribute("title")).toBe("tester");
    expect(avatar.style.color).toBe("rgb(74, 222, 128)");
    // The letter is drawn and the name is said, so neither the shape nor a hue is the statement.
    expect(avatar.textContent).toBe("TRole: tester");
  });

  it("a_task_without_one_draws_nothing_in_the_slot", async () => {
    vi.spyOn(api, "roleList").mockResolvedValue([]);
    // One naming a Role this project's list does not hold draws nothing either: no id as a word.
    const view = await open([card("a", "backlog"), card("b", "backlog", { role_id: "role_gone" })]);
    await act(async () => {});
    expect(view.container.querySelector('[data-testid="board-role"]')).toBeNull();
  });
});

describe("what the board says it cannot do", () => {
  it("an_in_review_card_opens_review_and_no_column_offers_a_control_that_cannot_work", async () => {
    const view = await open([card("a", "backlog"), card("b", "in_review")]);
    expect(view.container.querySelector('[data-testid="board-column-add"]')).toBeNull();
    const open_ = [...view.container.querySelectorAll<HTMLButtonElement>('[data-testid="board-card-b"] button')]
      .find((b) => b.textContent === "Open review")!;
    expect(open_.disabled).toBe(false);
    fireEvent.click(open_);
    expect(useWorkspace.getState().surface).toBe("review");
    for (const button of view.container.querySelectorAll<HTMLButtonElement>('[data-testid="board-columns"] button')) {
      expect(button.disabled, `${button.textContent} is offered and cannot work`).toBe(false);
    }
  });

  it("names_every_part_of_the_design_it_does_not_draw_in_gaps_md_rather_than_on_the_board", async () => {
    // Ruling R10 still holds, but the list moved: the design draws no panel at the foot of
    // the board, so since the fidelity pass the absences are named in the spec's gaps.md.
    const view = await open([card("a", "backlog")]);
    expect(view.container.querySelector('[data-testid="board-absences"]')).toBeNull();
    expect(view.container.textContent).not.toContain("Not built yet");
    const gaps = readFileSync(resolve(uiSrc(), "../../specs/048-redesign-shadcn/gaps.md"), "utf8");
    const board = gaps.slice(gaps.indexOf("## Board"), gaps.indexOf("## Agents"));
    for (const absent of [
      "New task",
      "Files changed and test results on a card",
      "When a card was accepted",
      "Agents started outside Tervin",
    ]) {
      expect(board, `${absent} is missing from gaps.md's Board section`).toContain(absent);
    }
  });

  it("writes_no_html5_drag_attribute_in_the_board_or_its_gesture_module", async () => {
    // The trap this exists for: the design mockup drags with `draggable` and `onDrop`,
    // `tauri.conf.json` sets `dragDropEnabled` so the webview swallows every drag before
    // the document sees it, and jsdom dispatches whatever a test asks it to. A board built
    // that way is green here and inert in the shipped window. The gesture is task 9's, in
    // `ui/src/lib/boarddrag.ts`, and it is built on pointer events.
    const dir = resolve(uiSrc(), "surfaces/board");
    const shipped = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
      .map((f) => resolve(dir, f));
    expect(shipped.length, "the board folder has no shipped components").toBeGreaterThan(0);
    shipped.push(resolve(uiSrc(), "lib/boarddrag.ts"), resolve(uiSrc(), "design/tervin/Board.tsx"));
    const offenders: string[] = [];
    for (const file of shipped) {
      const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
      // Callback properties named onDrop are valid. Native attributes, listeners and
      // dataTransfer are not; inspect the call spelling as well as JSX assignments.
      for (const found of text.matchAll(/\b(draggable)\b|\b(onDrag[A-Za-z]*|onDrop)\s*=|\b(dataTransfer)\b|\b(?:addEventListener|setAttribute)\s*\(\s*["'](drag\w*|drop)["']/gi)) {
        offenders.push(`${file}: ${found.slice(1).find(Boolean)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** Fixed boxes expose arithmetic; jsdom supplies no layout measurement of its own. */
function dragBoxes() {
  for (const [index, column] of screen.getAllByTestId(/^board-column-(backlog|in_progress|review)$/).entries()) {
    column.getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 200);
  }
}

function boardPointer(type: string, x: number, target: Element | Window = window, pointerId = 1, options: PointerEventInit = {}) {
  fireEvent(target, new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId, button: 0, isPrimary: true, clientX: x, clientY: 50, ...options,
  }));
}

describe("the board reads the pointer gesture", () => {
  for (const [press, button, isPrimary] of [["middle_button", 1, true], ["right_button", 2, true], ["secondary_pointer", 0, false]] as const) {
    it(`${press}_cannot_pick_up_a_board_card`, async () => {
      const move = vi.spyOn(api, "taskMove");
      await open([card("a", "in_progress")]);
      dragBoxes();
      const wrapper = screen.getByTestId("board-card-a");
      boardPointer("pointerdown", 150, wrapper.querySelector("[data-card-body]")!, 1, { button, isPrimary });
      boardPointer("pointermove", 50);
      expect(wrapper.hasAttribute("data-dragging"), `${press} must not start pickup`).toBe(false);
      boardPointer("pointerup", 50);
      expect(move).not.toHaveBeenCalled();
    });
  }

  it("the_drag_styles_mark_only_the_held_card_and_the_live_target", () => {
    // The styles are utilities on the elements since spec 048, read from the source.
    const source = readFileSync(resolve(uiSrc(), "design/tervin/Board.tsx"), "utf8");
    const cardClass = source.match(/"(cursor-grab[^"]*)"/)?.[1] ?? "";
    expect(cardClass).toContain("touch-none");
    expect(cardClass).toContain("data-[dragging=true]:opacity-45");
    expect(cardClass, "a held card must not move out from under the pointer").not.toMatch(/translate|absolute|fixed/);
    const columnClass = source.match(/"(relative flex min-w-0 flex-col[^"]*)"/)?.[1] ?? "";
    const tokens = columnClass.split(/\s+/);
    expect(tokens.filter((t) => /^(bg|ring)-/.test(t)), "a column at rest is painted nothing").toEqual([]);
    expect(tokens).toContain("data-[drop-hot=true]:ring-primary");
    expect(tokens).toContain("duration-150");
  });

  it("card_text_remains_selectable_at_rest_and_selection_is_suppressed_only_during_pickup", () => {
    const source = readFileSync(resolve(uiSrc(), "design/tervin/Board.tsx"), "utf8");
    const suppressors = [...source.matchAll(/\S*select-none/g)].map((m) => m[0]);
    expect(suppressors, "only the picked-up card may suppress copying").toEqual(["data-[dragging=true]:select-none"]);
  });

  it("a_refusal_is_drawn_out_of_flow_so_pickup_cannot_move_cards", async () => {
    await open([card("a", "backlog"), card("b", "in_progress"), card("c", "in_review")]);
    dragBoxes();
    const before = screen.getByTestId("board-card-c");
    boardPointer("pointerdown", 50, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
    boardPointer("pointermove", 60);
    const refusal = screen.getByTestId("board-column-review").querySelector("[data-drop-refusal]");
    expect(refusal, "a backlog card over review must be told why not").not.toBeNull();
    // jsdom has no layout: this holds the contract, that the sentence takes no room.
    expect(refusal!.className).toContain("absolute");
    expect(screen.getByTestId("board-card-c"), "pickup must not remount a card").toBe(before);
    boardPointer("pointerup", 350);
  });

  it("a_drag_from_the_focusable_child_moves_into_an_empty_backlog_using_its_drop_status", async () => {
    const moved = card("a", "ready_for_agent");
    const move = vi.spyOn(api, "taskMove").mockImplementation(async () => {
      vi.mocked(api.taskList).mockResolvedValue([moved]);
      return moved;
    });
    await open([card("a", "in_progress")]);
    dragBoxes();
    const backlog = screen.getByTestId("board-column-backlog");
    expect(backlog.querySelector("[data-task-id]"), "the target must have no card").toBeNull();
    const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>("[data-card-body]")!;
    source.focus();
    expect(source.hasAttribute("data-task-id"), "the focused node must not own the task id").toBe(false);
    boardPointer("pointerdown", 150, source);
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    await waitFor(() => expect(move).toHaveBeenCalledExactlyOnceWith("a", "ready_for_agent"));
    await waitFor(() => expect(backlog.querySelector('[data-task-id="a"]')).not.toBeNull());
  });

  for (const [index, column] of COLUMNS.entries()) {
    for (const status of column.statuses) {
      it(`${status}_returning_to_its_column_is_a_silent_noop_without_a_write_or_refusal`, async () => {
        const move = vi.spyOn(api, "taskMove");
        const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
        await open([card("a", status)]);
        dragBoxes();
        const wrapper = screen.getByTestId("board-card-a");
        const source = screen.getByTestId(`board-column-${column.id}`);
        boardPointer("pointerdown", index * 100 + 50, wrapper.querySelector("[data-card-body]")!);
        boardPointer("pointermove", index * 100 + 60);
        expect(source.dataset.dropHot, "the source column must accept its own card").toBe("true");
        expect(source.querySelector("[data-drop-refusal]")).toBeNull();
        boardPointer("pointerup", index * 100 + 60);
        expect(move, "a same-column drop must not rewrite even a different dropStatus").not.toHaveBeenCalled();
        expect(notice, "a no-op owes no refusal").not.toHaveBeenCalled();
        expect(wrapper.dataset.taskStatus).toBe(status);
      });
    }
  }

  it("pickup_closes_open_menus_dims_in_place_and_keeps_the_card_interactive", async () => {
    await open([card("a", "in_progress"), card("b", "backlog")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    const source = wrapper.querySelector<HTMLElement>("[data-card-body]")!;
    const trigger = screen.getByTestId("board-card-b").querySelector<HTMLElement>('[data-slot="row-menu-trigger"]')!;
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("menu")).toBeTruthy();
    // Base UI moves focus into the sheet after it has drawn it.
    await waitFor(() =>
      expect(screen.getByRole("menu").contains(document.activeElement), "the open menu must own focus before pickup").toBe(true),
    );
    boardPointer("pointerdown", 150, source);
    boardPointer("pointermove", 153);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
    // The stock menu (spec 048 phase 7) closes on the press outside it, the platform's rule,
    // where the Glow one waited for the press to become a drag. Either way it is gone by pickup.
    expect(screen.queryByRole("menu")).toBeNull();
    boardPointer("pointermove", 50);
    expect(wrapper.dataset.dragging).toBe("true");
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement, "closing the focused menu must return focus to its surviving trigger").toBe(trigger),
    );
    expect(source.tabIndex).toBe(0);
    expect(source.getAttribute("aria-disabled")).toBeNull();
    expect(wrapper.querySelector('[data-slot="row-menu-trigger"]')).not.toBeNull();
    expect(wrapper.closest("[data-column-id]")!.getAttribute("data-column-id")).toBe("in_progress");
    expect(screen.getByTestId("board-column-backlog").dataset.dropHot).toBe("true");
    boardPointer("pointermove", 350);
    expect(document.querySelector("[data-drop-hot]")).toBeNull();
    boardPointer("pointerup", 350);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
  });

  for (const focusOn of ["card", "closed trigger"] as const) {
    it(`pickup_preserves_focus_on_a_${focusOn.replace(" ", "_")}_outside_the_open_menu`, async () => {
      await open([card("a", "in_progress"), card("b", "backlog"), card("c", "backlog")]);
      dragBoxes();
      fireEvent.click(screen.getByTestId("board-card-b").querySelector("button")!);
      const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>("[data-card-body]")!;
      const focused = focusOn === "card" ? source
        : screen.getByTestId("board-card-c").querySelector<HTMLElement>('[data-slot="row-menu-trigger"]')!;
      boardPointer("pointerdown", 150, source);
      focused.focus();
      expect(document.activeElement).toBe(focused);
      boardPointer("pointermove", 50);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement, "closing another menu must preserve the focus already outside it").toBe(focused);
      expect(focused.isConnected, "pickup must not remount a closed trigger").toBe(true);
      boardPointer("pointerup", 350);
    });
  }

  it("an_illegal_column_says_why_and_names_only_columns_with_a_legal_drop_and_a_current_capability", async () => {
    const move = vi.spyOn(api, "taskMove");
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
    await open([card("a", "backlog")]);
    dragBoxes();
    boardPointer("pointerdown", 50, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
    boardPointer("pointermove", 250);
    const review = screen.getByTestId("board-column-review");
    expect(review.querySelector("[data-drop-refusal]")?.textContent).toBe("work nobody has started has nothing to review");
    expect(review.hasAttribute("data-drop-hot")).toBe(false);
    boardPointer("pointerup", 250);
    expect(move).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledWith(
      "Cannot drop into In review: work nobody has started has nothing to review. " +
      "You can drop this card into: To do, In progress.",
    );
  });

  it("dropping_in_progress_into_review_calls_the_host_to_create_the_pr_gate", async () => {
    const move = vi.spyOn(api, "taskMove").mockResolvedValue(card("a", "in_review"));
    await open([card("a", "in_progress")]);
    const host = render(<ToastHost />).getByTestId("toast-host");
    dragBoxes();
    const column = screen.getByTestId("board-column-review");
    boardPointer("pointerdown", 150, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
    boardPointer("pointermove", 160);
    boardPointer("pointermove", 250);
    expect(column.hasAttribute("data-drop-hot")).toBe(true);
    boardPointer("pointerup", 250);
    await waitFor(() => expect(move).toHaveBeenCalledWith("a", "in_review"));
    expect(await within(host).findByText("Verdict requested on Task a")).toBeTruthy();
  });

  it("a_kebab_pointerdown_never_picks_up_its_card", async () => {
    const move = vi.spyOn(api, "taskMove");
    await open([card("a", "in_progress")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    const glyph = wrapper.querySelector('[data-slot="row-menu-trigger"]')!.firstElementChild;
    expect(glyph, "the kebab test must press a child of the button").not.toBeNull();
    boardPointer("pointerdown", 150, glyph!);
    boardPointer("pointermove", 50);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });

  it("unmount_cancels_the_drag_before_a_late_release_can_write", async () => {
    const move = vi.spyOn(api, "taskMove");
    const view = await open([card("a", "in_progress")]);
    dragBoxes();
    boardPointer("pointerdown", 150, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
    boardPointer("pointermove", 50);
    view.unmount();
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });

  it("a_status_refresh_cancels_the_held_card_before_release", async () => {
    const move = vi.spyOn(api, "taskMove");
    await open([card("a", "in_progress"), card("b", "backlog")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    // A second card's menu can request a refresh while this press is still a click.
    const copy = vi.spyOn(api, "taskCreate").mockResolvedValue(card("copy", "backlog"));
    vi.mocked(api.taskList).mockResolvedValue([card("a", "blocked"), card("b", "backlog")]);
    boardPointer("pointerdown", 150, wrapper.querySelector("[data-card-body]")!);
    // Opened after the press: a stock menu closes on a press outside it, which the Glow
    // one did not, and the claim is about a refresh arriving while the press is held.
    fireEvent.click(screen.getByTestId("board-card-b").querySelector("button")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(copy).toHaveBeenCalled());
    await waitFor(() => expect(wrapper.dataset.taskStatus).toBe("blocked"));
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });
});

describe("a task's token limit", () => {
  const limited = (limit: number | null, used: number | null) => ({
    ...card("a", "ready_for_agent"),
    tokens: { limit, used },
  });

  it("draws_what_was_used_only_where_a_limit_is_set_and_says_where_nothing_was_reported", async () => {
    await open([
      limited(50000, 1200),
      { ...card("b", "backlog"), tokens: { limit: 50000, used: null } },
      { ...card("c", "backlog"), tokens: { limit: null, used: 1200 } },
    ]);
    const line = (id: string) =>
      screen.getByTestId(`board-card-${id}`).querySelector('[data-testid="board-card-tokens"]')?.textContent;
    expect(line("a")).toBe("1,200 of 50,000 tokens used");
    expect(line("b")).toBe("Limit 50,000 tokens, none reported");
    expect(line("c")).toBeUndefined();
  });

  it("is_set_from_the_cards_menu_and_taken_off_by_emptying_it", async () => {
    await open([limited(50000, 1200)]);
    const set = vi.spyOn(api, "taskTokenLimit").mockResolvedValue(limited(null, 1200));
    const dialog = async () => {
      fireEvent.click(screen.getByTestId("board-card-a").querySelector("button")!);
      fireEvent.click(screen.getByRole("menuitem", { name: "Token limit" }));
      return (await screen.findByLabelText("Tokens")) as HTMLInputElement;
    };
    const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const field = await dialog();
    expect(field.value).toBe("50000");
    // The second is fifty thousand in some places and fifty in others.
    for (const unclear of ["lots", "50.000", "1e3"]) {
      fireEvent.change(field, { target: { value: unclear } });
      expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
    }
    fireEvent.change(field, { target: { value: "75,000" } });
    save();
    await waitFor(() => expect(set).toHaveBeenLastCalledWith("a", 75000));

    await waitFor(() => expect(screen.queryByLabelText("Tokens")).toBeNull());
    fireEvent.change(await dialog(), { target: { value: "" } });
    save();
    await waitFor(() => expect(set).toHaveBeenLastCalledWith("a", null));
  });
});

describe("the two nothings a board can be", () => {
  it("points_an_empty_board_at_the_surface_that_fills_it", async () => {
    const view = await open([]);
    const empty = view.container.querySelector('[data-testid="board-empty"] [data-slot="empty"]')!;
    expect(empty.textContent).toContain("Nothing on the board yet");
    // One route, and it is a real one: approving a plan under Specs is how cards arrive
    // on this board, which is the only way in that this tree actually has. A control and
    // not a chord since spec 048 made Specs a view of this surface, with no action of its
    // own for a chord to be bound to.
    const routes = empty.querySelectorAll("button");
    expect(routes).toHaveLength(1);
    fireEvent.click(routes[0]!);
    expect(useWorkspace.getState().boardView).toBe("specs");
    expect(view.container.querySelector('[data-testid="board-column-backlog"]')).toBeNull();
  });

  it("says_it_could_not_read_the_board_instead_of_drawing_an_empty_one", async () => {
    vi.spyOn(api, "taskList").mockRejectedValue(new Error("board.db is locked"));
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-unreadable"]')).not.toBeNull(),
    );

    const empty = view.container.querySelector('[data-testid="board-unreadable"] [data-slot="empty"]')!;
    expect(empty.textContent).toContain("The board could not be read");
    expect(empty.textContent).toContain("board.db is locked");
    expect(view.container.querySelector('[data-testid="board-empty"]')).toBeNull();
    // The way out is a control that actually re-reads, because a failed read is the one
    // absence on this surface a reader can do something about.
    expect(empty.querySelector("button")!.textContent).toBe("Read the board again");
  });
});

/** Open one card's menu. Separate from `pick` so a row can be chosen inside an `act`. */
function openMenu(view: ReturnType<typeof render>, cardId: string): void {
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>(
      `[data-testid="board-card-${cardId}"] [data-slot="row-menu-trigger"]`,
    )!,
  );
}

/** Choose a row in the open menu by the words on it. */
function pick(view: ReturnType<typeof render>, label: string): void {
  void view;
  // The menu is portalled to the body by Base UI.
  const row = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
    .find((button) => button.textContent === label);
  expect(row, `no menu row reads "${label}"`).toBeDefined();
  fireEvent.click(row!);
}

/** Open the card's menu and choose a row by its label. */
function choose(view: ReturnType<typeof render>, cardId: string, label: string): void {
  openMenu(view, cardId);
  pick(view, label);
}

/** The kebab trigger on one card, which is where the keyboard belongs after a removal. */
function trigger(view: ReturnType<typeof render>, cardId: string): HTMLElement {
  return view.container.querySelector<HTMLElement>(
    `[data-testid="board-card-${cardId}"] [data-slot="row-menu-trigger"]`,
  )!;
}

describe("moving an agent to another machine", () => {
  const held = (state: string, runtimeId = "claude-code") => useWorkspace.setState({
    threads: { thr: { id: "thr", profileId: "p", runtimeId, title: "x", state, events: [], capabilities: null, permissions: null, info: null } as never },
  });
  const row = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
    .find((one) => one.textContent === "Move to another machine…");

  it("is_off_with_its_reason_while_the_agent_works_and_opens_its_sheet_at_rest", async () => {
    held("executing");
    const here = card("a", "in_progress", { thread_id: "thr", worktree: "/w" });
    const view = await open([here, card("b", "backlog")]);
    openMenu(view, "a");
    expect(row()?.getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector('[role="menu"]')!.textContent).toContain("Its agent is working. Move it once it is at rest");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    act(() => held("completed", "codex"));
    openMenu(view, "a");
    expect(document.querySelector('[role="menu"]')!.textContent).toContain("Only a Claude Code agent can be moved");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    act(() => held("completed"));
    openMenu(view, "b");
    expect(row()).toBeUndefined();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    choose(view, "a", "Move to another machine…");
    expect(await screen.findByRole("dialog", { name: "Move the agent of TERV-a to another machine" })).toBeTruthy();
  });
});

describe("deleting a card asks first", () => {
  it("says_when_a_run_on_a_host_was_not_stopped", async () => {
    const left = "The run on box was not stopped.";
    vi.spyOn(api, "taskDelete").mockResolvedValue(left);
    const view = await open([card("a", "backlog")]);
    choose(view, "a", "Delete");
    await act(async () => fireEvent.click(view.getByTestId("board-delete-confirm")));
    expect(useWorkspace.getState().notices.at(-1)).toContain(left);
  });

  it("names_the_task_and_what_goes_with_it_and_writes_nothing_until_it_is_answered", async () => {
    // The design says "destructive, confirm" and this product's premise is classifying
    // risk and gating what somebody is about to do, so an unconfirmed one-click cascade is
    // off-message here in a way it would not be elsewhere. The host cascades to the
    // criteria, the transitions, the verdicts and the gate requests, and there is no undo.
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const measured = card("a", "backlog");
    measured.criteria = [
      { id: "c1", task_id: "a", text: "x", test_name: null, met_at: null },
      { id: "c2", task_id: "a", text: "y", test_name: null, met_at: null },
    ];
    const view = await open([measured]);

    choose(view, "a", "Delete");

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("TERV-a");
    expect(dialog.textContent).toContain("2 acceptance criteria");
    expect(dialog.textContent).toContain("Its Ledger rows are sealed and stay.");
    // Archive is named, because a reversible path one row above the irreversible one is
    // the most useful thing this dialog can say.
    expect(dialog.textContent).toContain("Archive keeps the card");
    expect(remove, "the row deleted before anybody answered").not.toHaveBeenCalled();
  });

  it("performs_no_write_at_all_when_the_confirmation_is_declined", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const view = await open([card("a", "backlog")]);

    choose(view, "a", "Delete");
    fireEvent.click(
      [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === "Keep it",
      )!,
    );

    expect(remove).not.toHaveBeenCalled();
    expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull();
  });

  it("puts_the_accent_on_keeping_the_card_rather_than_on_destroying_it", async () => {
    // `ApprovalSheet`'s rule, and its argument: that sheet used to draw the destructive
    // treatment on the control that *stops* an action rather than on the one that lets it
    // through, and the accent now sits on the refusal. Exactly one primary per view, so
    // the primary here is the answer that writes nothing.
    const view = await open([card("a", "backlog")]);
    choose(view, "a", "Delete");

    // The dialog is portaled out of the surface, so it is read from the document. The
    // primary variant is the one that fills with `bg-primary`; the ghost one does not.
    const footer = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-footer"] button'),
    ];
    const filled = (button: HTMLElement) => button.className.split(/\s+/).includes("bg-primary");
    expect(footer.filter(filled).map((button) => button.textContent)).toEqual(["Keep it"]);
    expect(filled(view.getByTestId("board-delete-confirm"))).toBe(false);
  });

  it("deletes_only_once_the_confirmation_is_answered_yes", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const view = await open([card("a", "backlog")]);
    const host = render(<ToastHost />).getByTestId("toast-host");

    choose(view, "a", "Delete");
    await act(async () => {
      fireEvent.click(view.getByTestId("board-delete-confirm"));
    });

    expect(remove).toHaveBeenCalledWith("a");
    expect(within(host).queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("where the keyboard goes when a card is removed", () => {
  it("lands_on_the_next_cards_actions_rather_than_on_the_document_body", async () => {
    // `Kebab` closes by focusing its own trigger, and a successful removal deletes the card
    // that trigger lives on, so focus was landing on `document.body` with two other cards
    // still on screen. `document.body` is the far end of the tab order from where the
    // reader was.
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("a", "backlog"));
    const list = vi
      .spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      .mockResolvedValue([card("b", "backlog"), card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull());

    openMenu(view, "a");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(list).toHaveBeenCalledTimes(2);
    expect(view.container.querySelector('[data-testid="board-card-a"]')).toBeNull();
    expect(document.activeElement).toBe(trigger(view, "b"));
  });

  it("says_when_an_archive_left_a_run_on_a_host_going", async () => {
    const left = "The run on box was not stopped.";
    vi.spyOn(api, "taskArchive").mockResolvedValue({ ...card("a", "backlog"), host_run: left });
    const view = await open([card("a", "backlog")]);
    openMenu(view, "a");
    await act(async () => {
      pick(view, "Archive");
    });
    expect(useWorkspace.getState().notices.at(-1)).toContain(left);
  });

  it("lands_on_the_card_before_it_when_the_one_that_went_was_last", async () => {
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("b", "backlog"));
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog")])
      .mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-b"]')).not.toBeNull());

    openMenu(view, "b");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(document.activeElement).toBe(trigger(view, "a"));
  });

  it("lands_on_the_boards_own_heading_when_the_card_that_went_was_the_only_one", async () => {
    // The empty-board fallback. There is no neighbour and no menu to return to, and the
    // heading is focusable for exactly this: a holder rather than a stop, so Tab still
    // walks from it into the first real control.
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("a", "backlog"));
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog")])
      .mockResolvedValue([]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull());

    openMenu(view, "a");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(view.container.querySelector('[data-testid="board-empty"]')).not.toBeNull();
    expect(document.activeElement).toBe(view.getByTestId("board-heading"));
  });
});

/**
 * A promise somebody else resolves, so an ordering can be forced rather than raced.
 *
 * Every test below is about what happens *between* two awaits, and a test that relied on
 * timing would pass for the wrong reason on a slow machine and fail for no reason on a
 * fast one. Holding the write open makes the window a place the test stands in.
 */
function held<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("focus when a removal and a dialog overlap", () => {
  it("does_not_move_the_keyboard_behind_an_open_confirmation", async () => {
    // Forced, not raced: A's archive is held open, C's confirmation is opened while it is
    // in flight, and only then is the archive allowed to finish. Without the deferral the
    // effect focuses B, which is *behind* the modal, where Tab containment does not stop
    // the other keys reaching it.
    const gate = held<api.TaskCard>();
    vi.spyOn(api, "taskArchive").mockReturnValue(gate.promise);
    vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      .mockResolvedValue([card("b", "backlog"), card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    // The archive is in flight. Now open C's confirmation.
    choose(view, "c", "Delete");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      gate.resolve(card("a", "backlog"));
      await gate.promise;
    });

    // A is gone, the dialog is still up, and the keyboard has not been sent to a control
    // behind it.
    expect(view.container.querySelector('[data-testid="board-card-a"]')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).not.toBe(trigger(view, "b"));

    // Cancelling gives the request its turn, re-resolved against the board as it is now.
    await act(async () => {
      fireEvent.click(
        [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
          (button) => button.textContent === "Keep it",
        )!,
      );
    });
    expect(document.activeElement).toBe(trigger(view, "b"));

    // **And it still has it once the dialog has finished leaving.** `Modal` returns the
    // keyboard to `returnFocusTo` when its exit animation ends, which is well after this
    // surface moved focus, so a return target left standing takes the keyboard back off the
    // card this surface had just chosen. Waiting for the dialog to leave the tree is waiting
    // for exactly that timer rather than for a duration guessed here.
    await waitFor(() =>
      expect(document.querySelector('[role="dialog"]')).toBeNull(),
    );
    expect(document.activeElement).toBe(trigger(view, "b"));
  });

  it("moves_the_keyboard_nowhere_when_the_project_left_while_the_removal_was_in_flight", async () => {
    // The last instance of the class, and the one that only shows after the write. The
    // archive succeeded against the project that was open when it started; by the time the
    // refresh lands the board has been cleared by a switch, so the neighbour chosen before
    // the write names nothing and the fallbacks reach the heading of a board nobody is
    // looking at. Forced by announcing the switch while the write is held open.
    // **The removal's own read has to be allowed to finish**, which is the whole shape of
    // this one: `removeThen` awaits it before it moves the keyboard, so a fixture that
    // simply hangs the board never reaches the line under test and passes whether the guard
    // is there or not. The switch is announced while that read is in flight and the read is
    // then released, which is the only ordering in which the guard has anything to decide.
    const archived = held<api.TaskCard>();
    const afterArchive = held<api.TaskCard[]>();
    let reads = 0;
    vi.spyOn(api, "taskArchive").mockReturnValue(archived.promise);
    vi.spyOn(api, "taskList").mockImplementation(() => {
      reads += 1;
      if (reads === 1) return Promise.resolve([card("a", "backlog"), card("b", "backlog")]);
      if (reads === 2) return afterArchive.promise;
      return Promise.resolve([]);
    });
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    // The write lands, and `removeThen` is now waiting on its refresh.
    await act(async () => {
      archived.resolve(card("a", "backlog"));
      await archived.promise;
    });
    expect(reads, "the removal never got as far as reading the board again").toBe(2);

    // The project leaves while that refresh is out.
    await act(async () => {
      useWorkspace.getState().beginProjectSwitch();
    });
    expect(
      view.container.querySelector('[data-testid="board-card-b"]'),
      "the fixture stopped clearing the board, so there is nothing for focus to miss",
    ).toBeNull();

    // And now the refresh answers, which is where the keyboard would have been moved.
    await act(async () => {
      afterArchive.resolve([card("b", "backlog")]);
      await afterArchive.promise;
    });

    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement).not.toBe(view.getByTestId("board-heading"));
  });

  it("chooses_another_survivor_when_the_card_it_wanted_has_gone_too", async () => {
    // The neighbour is chosen before the write and the board is read after it, so the
    // request can name a card that the refresh no longer holds: a second window archived it
    // in between, or a second removal here was already in flight. A request that named B and
    // was consumed when B was missing left the keyboard on `document.body` with C still on
    // screen, which is the same shape as the project snapshot: a value computed before an
    // await and trusted after it.
    //
    // Forced by the refresh rather than by racing two archives, and the difference matters:
    // two archives resolve in an order the last writer wins, so the surviving request named
    // a card that was still there and the fallback was never reached. The first version of
    // this test passed for exactly that wrong reason.
    const gate = held<api.TaskCard>();
    vi.spyOn(api, "taskArchive").mockReturnValue(gate.promise);
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      // A was archived here and B went while the write was in flight.
      .mockResolvedValue([card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    await act(async () => {
      gate.resolve(card("a", "backlog"));
      await gate.promise;
    });

    expect(
      view.container.querySelector('[data-testid="board-card-b"]'),
      "the fixture no longer removes the card the request names, so nothing falls back",
    ).toBeNull();
    // C, the survivor in the same column, rather than `document.body`.
    expect(document.activeElement).toBe(trigger(view, "c"));
  });

  it("returns_the_keyboard_to_the_trigger_that_opened_a_cancelled_confirmation", async () => {
    // The dialog moves focus into itself after it mounts, and React runs a child's effects
    // before its parent's, so reading `document.activeElement` in a parent effect recorded
    // the dialog. Cancelling then returned focus to a node being removed and it landed on
    // `document.body` with the Task still there.
    vi.spyOn(api, "taskDelete").mockResolvedValue(null);
    const view = await open([card("a", "backlog"), card("b", "backlog")]);

    choose(view, "a", "Delete");
    const dialog = document.querySelector('[role="dialog"]')!;
    await waitFor(() =>
      expect(dialog.contains(document.activeElement), "the dialog never took the keyboard")
        .toBe(true),
    );

    await act(async () => {
      fireEvent.click(
        [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(
          (button) => button.textContent === "Keep it",
        )!,
      );
    });
    // The dialog returns focus (`finalFocus`) when the exit finishes rather than when
    // `open` flips, so the wait is for the exit rather than a guess.
    await waitFor(() => expect(document.activeElement).toBe(trigger(view, "a")));
    expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull();
  });
});


describe("launch consent from the Board", () => {
  for (const triggerKind of ["menu", "chord", "ctrl-chord", "drag"] as const) {
    it(`${triggerKind}_opens_launch_and_cancel_keeps_the_status_and_returns_focus`, async () => {
      const move = vi.spyOn(api, "taskMove");
      const launch = vi.spyOn(api, "taskLaunch");
      vi.spyOn(api, "launchPreview").mockReturnValue(new Promise(() => {}));
      const view = await open([card("a", "backlog")]);
      const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>("[data-card-body]")!;
      const kebab = trigger(view, "a");
      if (triggerKind === "menu") choose(view, "a", "Start agent run");
      else if (triggerKind === "chord" || triggerKind === "ctrl-chord") { source.focus(); fireEvent.keyDown(source, {key: "Enter", metaKey: triggerKind === "chord", ctrlKey: triggerKind === "ctrl-chord"}); }
      else { dragBoxes(); boardPointer("pointerdown", 50, source); boardPointer("pointermove", 150); boardPointer("pointerup", 150); }
      // The dialog portals to the body, so its words are read off the dialog itself.
      expect(screen.getByRole("dialog", {name:"Start agent run"}).textContent).toContain("Reading the launch preview");
      expect(move).not.toHaveBeenCalled(); expect(launch).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("backlog");
      await waitFor(() => expect(document.activeElement).toBe(triggerKind === "menu" ? kebab : source));
    });
  }
});

it("a_successful_launch_reads_the_moved_card_and_focuses_its_new_position", async () => {
  const moved = card("a", "in_progress", { thread_id: "thread-new" });
  vi.spyOn(api, "launchPreview").mockResolvedValue({
    preview_id: "preview-a", task_id: "a", task_title: "Task a", task_key: "TERV-a",
    profiles: [], roles: [], profile_id: "profile-a", model: "model-a", effort: null, role_id: null,
    isolation: "worktree", branch: "task/a", base_branch: "main", base_sha: "abc123",
    base_choices: ["main"], fetch_note: "No remote configured.", worktree: "/repo/.worktrees/a",
    mounts: [], writes: [], cost_basis: "Phase 4 supplies pricing.", isolation_options: [], isolation_detail: null, isolation_note: null,
    prompt: "Implement Task a.", launch_unmet: null, permission_note: null, limit_note: null, approval_note: "Merge approval required.", proofmesh: { available: false, note: "Proofmesh is not offered.", adds: null }, skills: [], route: null, purpose_note: null,
    pattern: { kind: "single", sentence: "Single agent: Agent with no Role; a person gives the verdict.", warnings: [] },
    tools: { kinds: [], lacks: [], line: "No Role: nothing is checked against a tool set." },
  });
  vi.spyOn(api, "taskLaunch").mockImplementation(async () => {
    vi.mocked(api.taskList).mockResolvedValue([moved]);
    return moved.task;
  });
  const view = await open([card("a", "backlog")]);
  choose(view, "a", "Start agent run");
  await waitFor(() => expect((screen.getByRole("button", {name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", {name:"Launch agent"}));
  await waitFor(() => expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("in_progress"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger(view, "a")));
  // The Thread is not in this window, so nothing on the card claims it is running.
  expect(screen.getByTestId("board-card-a").querySelector("[data-live]")).toBeNull();
});

it("a_launch_answered_by_the_host_raises_agent_launched_with_view", async () => {
  useWorkspace.setState({ surface: "board", activeThreadId: null, toasts: [] });
  const task = card("toast-launch", "in_progress", { thread_id: "thread-toast-launch", role_id: "coder" }).task;
  vi.spyOn(api, "launchPreview").mockResolvedValue({
    preview_id: "preview-toast", task_id: task.id, task_title: task.title, task_key: task.key,
    profiles: [], roles: [{ id: "coder", name: "Coder", glyph: "coder", colour: "cyan", default_mode: "single_agent", permission: "as_rules" }],
    profile_id: "profile-a", model: "model-a", effort: null, role_id: "coder",
    isolation: "worktree", branch: "task/toast", base_branch: "main", base_sha: "abc123",
    base_choices: ["main"], fetch_note: "No remote configured.", worktree: "/repo/.worktrees/toast",
    mounts: [], writes: [], cost_basis: "", isolation_options: [], isolation_detail: null, isolation_note: null,
    prompt: "Implement the Task.", launch_unmet: null, permission_note: null, limit_note: null, approval_note: "Merge approval required.", proofmesh: { available: false, note: "Proofmesh is not offered.", adds: null }, skills: [], route: null, purpose_note: null,
    pattern: { kind: "single", sentence: "A person gives the verdict.", warnings: [] },
    tools: { kinds: [], lacks: [], line: "No Role: nothing is checked against a tool set." },
  });
  let answer!: (task: api.Task) => void;
  const launch = vi.spyOn(api, "taskLaunch").mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  vi.spyOn(api, "threadInfo").mockRejectedValue(new Error("Thread details have not arrived"));
  const view = await open([card(task.id, "backlog")]);
  const host = render(<ToastHost />).getByTestId("toast-host");
  choose(view, task.id, "Start agent run");
  const button = screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  expect(launch).toHaveBeenCalledOnce();
  expect(within(host).queryByRole("button", { name: "View" })).toBeNull();

  await act(async () => {
    // The host announces the managed Thread separately from the launch reply.
    useWorkspace.getState().upsertThread({
      id: "thread-toast-launch", profileId: "profile-a", runtimeId: "codex",
      title: task.title, state: "starting", events: [], capabilities: null, permissions: null, info: null,
      role: { id: "coder", name: "Coder", glyph: "coder", colour: "cyan" },
    });
    useWorkspace.setState({ activeThreadId: null, threadsColumnOpen: false });
    answer(task);
  });
  const message = within(host).getByText(`Agent launched: Coder on ${task.title}`);
  expect(message.closest('[data-slot="toast"]')?.getAttribute("data-tone")).toBe("good");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(within(host).getByRole("button", { name: "View" }));
  expect(useWorkspace.getState()).toMatchObject({
    surface: "terminal", activeThreadId: task.thread_id, threadsColumnOpen: true,
  });
});

it("a_review_card_needs_send_back_rather_than_a_second_launch", async () => {
  const launch = vi.spyOn(api, "taskLaunch");
  const preview = vi.spyOn(api, "launchPreview");
  const move = vi.spyOn(api, "taskMove");
  await open([card("a", "in_review")]); dragBoxes();
  boardPointer("pointerdown", 250, screen.getByTestId("board-card-a").querySelector("[data-card-body]")!);
  boardPointer("pointermove", 150);
  expect(screen.getByTestId("board-column-in_progress").querySelector("[data-drop-refusal]")?.textContent).toContain("verdict bar");
  boardPointer("pointerup", 150);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(preview).not.toHaveBeenCalled(); expect(launch).not.toHaveBeenCalled(); expect(move).not.toHaveBeenCalled();
});

it("a_partial_launch_error_refreshes_the_card_keeps_the_runtime_words_and_returns_to_the_new_card", async () => {
  const moved = card("a", "in_progress", {thread_id:"thread-partial"});
  vi.spyOn(api,"launchPreview").mockResolvedValue({
    preview_id:"partial",task_id:"a",task_key:"TERV-a",task_title:"Task a",
    profiles:[],roles:[],profile_id:"agent",model:"model",effort:null,role_id:null,isolation:"worktree",
    branch:"task/a",base_branch:"main",base_sha:"abc123",base_choices:["main"],fetch_note:"No remote configured.",
    worktree:"/repo/.worktrees/a",mounts:[],writes:[],cost_basis:"Pricing is phase 4.",isolation_options:[],isolation_detail:null,isolation_note:null,
    prompt:"Implement Task a.",launch_unmet:null,permission_note:null,limit_note:null,approval_note:"Merge approval required.", proofmesh: { available: false, note: "Proofmesh is not offered.", adds: null }, skills: [], route: null, purpose_note: null,
    pattern:{kind:"single",sentence:"Single agent: Agent with no Role; a person gives the verdict.",warnings:[]},
    tools: { kinds: [], lacks: [], line: "No Role: nothing is checked against a tool set." },
  });
  vi.spyOn(api,"taskLaunch").mockImplementation(async()=>{
    vi.mocked(api.taskList).mockResolvedValue([moved]);
    throw new Error("Agent started; recording the attempt failed.");
  });
  const view=await open([card("a","backlog")]); choose(view,"a","Start agent run");
  await waitFor(()=>expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button",{name:"Launch agent"}));
  await waitFor(()=>expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("in_progress"));
  expect(screen.getByRole("alert").textContent).toBe("Agent started; recording the attempt failed.");
  expect(screen.getByRole("dialog",{name:"Start agent run"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  await waitFor(()=>expect(document.activeElement).toBe(trigger(view,"a")));
});

it("a_review_task_cannot_be_archived_while_its_verdict_is_pending", async () => {
  const archive = vi.spyOn(api, "taskArchive");
  const view = await open([card("a", "in_review")]);
  const trigger = view.container.querySelector<HTMLButtonElement>('[data-testid="board-card-a"] [data-slot="row-menu-trigger"]')!;
  fireEvent.click(trigger);
  const menu = view.getByRole("menu");
  const row = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((button) => button.textContent === "Archive")!;
  expect(row.hasAttribute("data-disabled")).toBe(true);
  expect(menu.textContent).toContain("verdict bar");
  fireEvent.click(row);
  expect(archive).not.toHaveBeenCalled();
});

/**
 * A Task has a tab (spec 051, US8): "Open terminal" on the card opens a login shell in the
 * worktree the launch cut, under the Task's title, and the second press finds it again.
 * The store is read rather than a pane mounted: what is claimed is the tab and the pane the
 * press asked for, and the shell's own `pwd` is the real window's (T034).
 */
describe("a Task has a tab", () => {
  beforeEach(() => {
    useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, notices: [], surface: "board" });
  });

  const launched = (id: string, over: Partial<api.Task> = {}) =>
    card(id, "in_progress", { worktree: `/wt/terv-${id}`, branch: `terv-${id}`, thread_id: `thr_${id}`, ...over });

  /** The card's own "Open terminal", read once the card is mounted: the surface can be up
   * before its cards are, and a query in between read a card that was not there yet (#257). */
  async function terminalButton(container: HTMLElement, id: string): Promise<HTMLElement | null> {
    const own = await waitFor(() => {
      const found = container.querySelector(`[data-testid="board-card-${id}"]`);
      expect(found).not.toBeNull();
      return found!;
    });
    return [...own.querySelectorAll("button")].find((b) => b.textContent === "Open terminal") ?? null;
  }

  it("a_tasks_terminal_opens_in_its_worktree_under_its_title", async () => {
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const view = await open([launched("a")]);

    fireEvent.click((await terminalButton(view.container, "a"))!);

    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));
    const s = useWorkspace.getState();
    const tab = s.tabs[0]!;
    expect(tab.title).toBe("Task a");
    expect(tab.titlePinned).toBe(true);
    expect(s.activeTabId).toBe(tab.id);
    expect(tab.root).toEqual({ type: "leaf", id: expect.any(String), paneId: tab.activePaneId });
    expect(s.panes[tab.activePaneId!]!.cwd).toBe("/wt/terv-a");
    // A login shell, not the default profile's program: the profile could be an ssh.
    expect(s.panes[tab.activePaneId!]!.program).toBeUndefined();
    expect(s.surface).toBe("terminal");
  });

  it("the_tasks_shell_is_not_bound_to_its_thread", async () => {
    // A bound pane's Blocks are counted as the agent's (`builder.set_thread`); these are
    // the person's, run beside the agent's work.
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const view = await open([launched("a")]);

    fireEvent.click((await terminalButton(view.container, "a"))!);

    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));
    const s = useWorkspace.getState();
    expect(s.panes[s.tabs[0]!.activePaneId!]!.threadId).toBeNull();
  });

  it("pressing_it_again_brings_the_open_tab_forward", async () => {
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const view = await open([launched("a")]);
    fireEvent.click((await terminalButton(view.container, "a"))!);
    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));
    const first = useWorkspace.getState().tabs[0]!.id;
    // Somewhere else in between: another tab in front, and the Board up again.
    act(() => {
      const s = useWorkspace.getState();
      s.addTab();
      s.setSurface("board");
    });

    fireEvent.click((await terminalButton(view.container, "a"))!);

    await waitFor(() => expect(useWorkspace.getState().activeTabId).toBe(first));
    const s = useWorkspace.getState();
    expect(s.tabs.filter((t) => t.title === "Task a")).toHaveLength(1);
    expect(s.surface).toBe("terminal");
  });

  it("a_task_without_a_worktree_offers_no_terminal_and_says_why", async () => {
    // Before a launch there is no worktree: no control, and nothing opens in the project
    // root dressed as one. A worktree that has been removed since is said by its path when
    // pressed, and nothing opens: a spawn into a missing directory starts in $HOME (T007).
    vi.spyOn(api, "fsListDir").mockRejectedValue({
      code: "no_such_path",
      message: "/wt/terv-b cannot be read: No such file or directory (os error 2)",
    });
    const view = await open([card("a", "ready"), launched("b")]);
    expect(await terminalButton(view.container, "a")).toBeNull();

    fireEvent.click((await terminalButton(view.container, "b"))!);

    await waitFor(() =>
      expect(useWorkspace.getState().notices.some((n) => n.includes("/wt/terv-b"))).toBe(true),
    );
    expect(useWorkspace.getState().tabs).toHaveLength(0);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(0);
  });
});

describe("ports and shared files on the card (spec 012, US7)", () => {
  /** A Task an agent is on, in a worktree of its own, as a launch leaves it. */
  const live = (id: string, over: Partial<api.Task> = {}) =>
    card(id, "in_progress", { thread_id: `thr_${id}`, worktree: `/wt/${id}`, ...over });

  /** The paths git found changed in more than one checkout, by the Tasks they belong to. */
  function overlapping(rows: { path: string; by: { task: string; role?: string; runtime?: string }[] }[]) {
    vi.spyOn(api, "overlapReport").mockResolvedValue({
      observed_at: "2026-12-10T10:42:00Z",
      unread: [],
      rows: rows.map(({ path, by }) => ({
        path,
        changed_in: by.map(({ task, role, runtime }) => ({
          root: `/wt/${task}`, task_id: task, task_key: `TERV-${task}`, thread_id: `thr_${task}`,
          role_name: role ?? null, runtime_name: runtime ?? null, live: false,
        })),
      })),
    });
  }

  /** The Blocks each Thread ran, with the ports their output mentioned. */
  function blocks(byThread: Record<string, { id: string; ports: number[] }[]>) {
    vi.spyOn(api, "blocksQuery").mockImplementation(
      async (filter) => (byThread[filter.thread_id ?? ""] ?? []) as api.BlockSummary[],
    );
  }

  const shared = (container: HTMLElement, id: string) =>
    container.querySelector(`[data-testid="board-card-${id}"] [data-testid="board-card-shared"]`)?.textContent ?? null;

  it("the_card_draws_its_recorded_port_on_its_own_line", async () => {
    overlapping([]);
    blocks({});
    const measured = card("a", "in_progress", { port: 4001 });
    measured.criteria = [{ id: "c1", task_id: "a", text: "x", test_name: null, met_at: null }];
    const view = await open([measured]);
    const body = view.container.querySelector('[data-testid="board-card-a"]')!;
    expect(body.querySelector('[data-testid="board-card-port"]')?.textContent).toBe("Port 4001");
    expect(body.querySelector('[data-testid="board-card-facts"]')?.textContent).toBe("0 of 1 criteria met");
  });

  it("a_card_draws_n_files_also_changed_by_role_on_key_from_the_same_overlap_report", async () => {
    overlapping(["src/chain.rs", "src/seal.rs"].map((path) => ({
      path, by: [{ task: "a", runtime: "Claude Code" }, { task: "b", role: "Builder", runtime: "Codex" }],
    })));
    blocks({});
    const view = await open([live("a"), live("b")]);
    await waitFor(() => expect(shared(view.container, "a")).toContain("2 files also changed by Builder on TERV-b"));
    expect(shared(view.container, "b")).toContain("2 files also changed by Claude Code on TERV-a");
  });

  it("two_tasks_recorded_on_one_port_each_say_recorded_and_never_in_use", async () => {
    overlapping([]);
    blocks({});
    const view = await open([live("a", { port: 3001 }), card("b", "ready", { port: 3001 })]);
    await waitFor(() => expect(shared(view.container, "a")).toContain("Port 3001 is also recorded on TERV-b"));
    expect(shared(view.container, "b")).toContain("Port 3001 is also recorded on TERV-a");
    expect(view.container.textContent).not.toMatch(/in use/i);
  });

  it("a_port_mentioned_in_another_tasks_block_says_mentioned_and_names_the_block", async () => {
    overlapping([]);
    blocks({ thr_b: [{ id: "b17", ports: [3001] }] });
    const view = await open([card("a", "ready", { port: 3001 }), live("b")]);
    await waitFor(() =>
      expect(shared(view.container, "a")).toContain("Port 3001 is mentioned listening in Block b17 of TERV-b"),
    );
    expect(view.container.textContent).not.toMatch(/in use/i);
  });

  it("a_task_alone_draws_neither_warning", async () => {
    // Its own file and its own port in its own Block are not shared with anybody.
    overlapping([]);
    blocks({ thr_a: [{ id: "a1", ports: [3001] }] });
    const view = await open([live("a", { port: 3001 }), card("b", "backlog")]);
    await waitFor(() => expect(api.blocksQuery).toHaveBeenCalled());
    await act(async () => {});
    expect(shared(view.container, "a")).toBeNull();
    expect(shared(view.container, "b")).toBeNull();
  });
});

describe("a click on a card's body (spec 016 C7)", () => {
  const held = { id: "thr", profileId: "p", runtimeId: "claude-code", title: "x", state: "executing" as const, events: [], capabilities: null, permissions: null, info: null };

  it("a_card_body_click_with_a_thread_opens_it_in_the_terminal", async () => {
    useWorkspace.setState({ surface: "board", activeThreadId: null, threadsColumnOpen: false, threads: { thr: { ...held } } });
    await open([card("a", "in_progress", { thread_id: "thr" })]);
    fireEvent.click(screen.getByTestId("board-card-a").querySelector("[data-card-body] span")!);
    expect(useWorkspace.getState()).toMatchObject({ surface: "terminal", activeThreadId: "thr" });
  });

  it("a_card_with_no_thread_is_selected_in_place", async () => {
    useWorkspace.setState({ surface: "board", activeThreadId: null });
    await open([card("a", "backlog")]);
    const body = screen.getByTestId("board-card-a").querySelector<HTMLElement>("[data-card-body]")!;
    fireEvent.click(body.querySelector("span")!);
    expect(useWorkspace.getState().surface).toBe("board");
    expect(document.activeElement).toBe(body);
  });

  // Spec 041: an outsider's row does nothing when pressed, wherever it is drawn (#956).
  it("what_a_sidecar_put_on_a_card_neither_opens_its_thread_nor_moves_it", async () => {
    const row = { list: "l", id: "1", target: "a", main: "first", sub: null, tag: null };
    const from = { sidecar: "indexer", status: null, badges: [], rows: [row], forms: [], ended: null };
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    vi.spyOn(api, "sidecarContributions").mockResolvedValue({ seq: 1, groups: [from] });
    const moved = vi.spyOn(api, "taskMove").mockResolvedValue(card("a", "in_progress"));
    useWorkspace.setState({ surface: "board", activeThreadId: null, threads: { thr: { ...held } } });
    await open([card("a", "in_progress", { thread_id: "thr" })]);
    dragBoxes();
    const text = await screen.findByText("first");
    fireEvent.click(text);
    expect(useWorkspace.getState().surface).toBe("board");
    boardPointer("pointerdown", 150, text);
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    expect(moved).not.toHaveBeenCalled();
  });

  it("a_drag_or_the_menu_does_not_count_as_a_click", async () => {
    vi.spyOn(api, "taskMove").mockResolvedValue(card("a", "in_progress", { thread_id: "thr" }));
    useWorkspace.setState({ surface: "board", activeThreadId: null, threads: { thr: { ...held } } });
    await open([card("a", "in_progress", { thread_id: "thr" })]);
    dragBoxes();
    const body = screen.getByTestId("board-card-a").querySelector<HTMLElement>("[data-card-body]")!;
    boardPointer("pointerdown", 150, body);
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    // The browser's click after a drag lands on the card it started on.
    fireEvent.click(body);
    expect(useWorkspace.getState().surface).toBe("board");
    fireEvent.click(within(body).getByRole("button", { name: "Task actions" }));
    expect(useWorkspace.getState().surface).toBe("board");
  });

  it("the_card_title_says_which_of_the_two_a_click_does", async () => {
    useWorkspace.setState({ threads: { thr: { ...held } } });
    await open([card("a", "in_progress", { thread_id: "thr" }), card("b", "backlog")]);
    const title = (id: string) => screen.getByTestId(`board-card-${id}`).querySelector("[data-card-body]")!.getAttribute("title");
    expect(title("a")).toBe("Click to open its Thread in the Terminal.");
    expect(title("b")).toBe("No agent is on this Task here; a click selects it.");
  });
});

describe("a Task run with Orbit (spec 018)", () => {
  const run = (over: Partial<api.OrbitRunView> = {}): api.OrbitRunView => ({
    task_id: "a", run_id: "orb-20261217-044000-a1b2c3", mode: "supervised", state: "RUNNING",
    pill: "running", open_questions: [], cost_usd: null, problem: null, live: true,
    resume_offered: false, verify: null, overridden_tree: null, ...over,
  });

  it("run_with_orbit_is_in_the_card_menu_and_opening_the_menu_asks_orbit_nothing", async () => {
    // Doctor runs the providers .orbit/config.yaml names, so it waits until the person
    // has read that file on the sheet (review round 1, finding 3).
    vi.spyOn(api, "orbitRuns").mockResolvedValue([]);
    const asked = vi.spyOn(api, "orbitDoctor");
    const preview = vi.spyOn(api, "orbitPreview").mockReturnValue(new Promise(() => {}));
    const view = await open([card("a", "ready_for_agent")]);
    fireEvent.click(view.container.querySelector('[data-testid="board-card-a"] [data-slot="row-menu-trigger"]')!);
    const sheet = document.querySelector('[role="menu"]')!;
    const row = within(sheet as HTMLElement).getByRole("menuitem", { name: "Run with Orbit" });
    expect(row.hasAttribute("data-disabled")).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Run with Orbit" })).toBeTruthy());
    expect(asked).not.toHaveBeenCalled();
  });

  it("the_pill_says_one_word_per_orbit_state", async () => {
    vi.spyOn(api, "orbitRuns").mockResolvedValue([
      run({ task_id: "a", pill: "running" }),
      run({ task_id: "b", pill: "waiting_on_you", state: "BLOCKED", open_questions: [{ id: "q1", question: "Which cache?", asked_at: null }] }),
      run({ task_id: "c", pill: "paused", state: "CANCELLED" }),
      run({ task_id: "d", pill: "failed", state: "EXHAUSTED" }),
    ]);
    const view = await open([card("a", "in_progress"), card("b", "blocked"), card("c", "blocked"), card("d", "in_progress"), card("e", "in_progress")]);
    const pill = (id: string) =>
      view.container.querySelector(`[data-testid="board-card-${id}"] [data-testid="board-card-orbit"]`)?.textContent;
    await waitFor(() => expect(pill("a")).toBe("Running"));
    expect(pill("b")).toBe("Waiting on you");
    expect(pill("c")).toBe("Paused");
    expect(pill("d")).toBe("Failed");
    expect(pill("e")).toBeUndefined();
  });

  it("the_card_meta_draws_cost_from_cost_entries_and_no_file_count", async () => {
    vi.spyOn(api, "orbitRuns").mockResolvedValue([run({ task_id: "a", cost_usd: 0.4213 }), run({ task_id: "b", cost_usd: null })]);
    const view = await open([card("a", "in_progress"), card("b", "in_progress")]);
    const cost = (id: string) =>
      view.container.querySelector(`[data-testid="board-card-${id}"] [data-testid="board-card-cost"]`)?.textContent;
    await waitFor(() => expect(cost("a")).toBe("$0.42"));
    expect(cost("b")).toBeUndefined();
    expect(view.container.querySelector('[data-testid="board-card-a"]')!.textContent).not.toMatch(/\bfiles?\b/);
  });

  it("resume_is_a_menu_row_only_when_the_run_has_no_open_question_and_runs_on_its_press", async () => {
    vi.spyOn(api, "orbitRuns").mockResolvedValue([
      run({ task_id: "a", pill: "paused", state: "BLOCKED", live: false, resume_offered: true }),
      run({ task_id: "b", pill: "waiting_on_you", state: "BLOCKED", live: false, resume_offered: false, open_questions: [{ id: "q1", question: "Which cache?", asked_at: null }] }),
    ]);
    const resume = vi.spyOn(api, "orbitResume").mockResolvedValue();
    const view = await open([card("a", "blocked"), card("b", "blocked")]);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-a"] [data-testid="board-card-orbit"]')).not.toBeNull());
    const menu = (id: string) => {
      fireEvent.click(view.container.querySelector(`[data-testid="board-card-${id}"] [data-slot="row-menu-trigger"]`)!);
      return document.querySelector('[role="menu"]')!;
    };
    expect(menu("b").textContent).not.toContain("Resume Orbit run");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    expect(resume).not.toHaveBeenCalled();
    fireEvent.click(within(menu("a") as HTMLElement).getByRole("menuitem", { name: /Resume Orbit run/ }));
    await waitFor(() => expect(resume).toHaveBeenCalledExactlyOnceWith("a"));
  });
});

describe("a Task on a host (spec 045)", () => {
  it("a_remote_card_says_on_alias_and_not_gated_by_tervin", async () => {
    const remote = {
      ...card("r", "in_progress", { thread_id: "thr_r", branch: "task/terv-r", worktree: "" }),
      remote: {
        alias: "build-box", worktree: "/srv/app/.git/tervin-worktrees/s", session: "tervin-terv-r-1",
        gate: "not gated by Tervin",
        reach: "last seen running on build-box at 2026-12-18 09:30 UTC (this machine's clock); Tervin is not connected",
      },
    };
    await open([remote, card("l", "in_progress")]);
    const line = screen.getByTestId("board-card-r").querySelector('[data-testid="board-card-remote"]')?.textContent ?? "";
    expect(line).toContain("on build-box");
    expect(line).toContain("not gated by Tervin");
    expect(line).toContain("Tervin is not connected");
    expect(screen.getByTestId("board-card-l").querySelector('[data-testid="board-card-remote"]')).toBeNull();
  });

  const onHost = (id: string, reach: string, heard: api.RemoteCard["heard"] = null): api.TaskCard => ({
    ...card(id, "in_progress", { thread_id: `thr_${id}`, branch: `task/terv-${id}`, worktree: "" }),
    remote: { alias: "build-box", worktree: `/srv/app/.git/tervin-worktrees/${id}`, session: `tervin-${id}`, gate: "not gated by Tervin", reach, heard },
  });

  it("a_card_whose_host_is_out_of_reach_never_says_exited_or_running", async () => {
    await open([onHost("r", "last seen running on build-box at 2026-12-18 09:30 UTC (this machine's clock); Tervin is not connected")]);
    const text = (screen.getByTestId("board-card-r").textContent ?? "").replace("last seen running", "").toLowerCase();
    for (const word of ["exited", "exit status", "finished", "running", "ended", "live"]) expect(text).not.toContain(word);
  });

  it("a_move_nobody_heard_the_end_of_is_said_on_the_card_with_what_carrying_on_risks", async () => {
    const words = "Not known whether it started on build-box. It may run there.";
    const entry = onHost("m", "Tervin is not connected to build-box");
    const gave = vi.spyOn(api, "agentMoveGiveUp").mockResolvedValue(undefined);
    vi.spyOn(api, "remoteReconnect").mockResolvedValue({ heard: "missing", report: "It did not start on build-box.", attached: null });
    await open([
      { ...entry, remote: { ...entry.remote!, moved: { unknown: true, words } } },
      { ...onHost("k", "x"), remote: { ...entry.remote!, moved: { unknown: false, words: "The copy on this Mac is marked Moved." } } },
    ]);
    const at = within(screen.getByTestId("board-card-m"));
    expect(at.getByTestId("board-card-moved").textContent).toBe(words);
    expect(screen.getByTestId("board-card-m").textContent).toContain("If it is running there, it will then be running twice.");
    expect(within(screen.getByTestId("board-card-k")).queryByRole("button", { name: "Carry on here anyway" })).toBeNull();
    fireEvent.click(at.getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(useWorkspace.getState().notices).toContain("It did not start on build-box."));
    expect(gave).not.toHaveBeenCalled();
    fireEvent.click(at.getByRole("button", { name: "Carry on here anyway" }));
    await waitFor(() => expect(gave).toHaveBeenCalledExactlyOnceWith("m"));
  });

  it("reconnect_is_one_press_for_one_card", async () => {
    const asked = vi.spyOn(api, "remoteReconnect").mockResolvedValue({ heard: "live", report: "live on build-box", attached: null });
    await open([onHost("a", "Tervin is not connected to build-box"), onHost("b", "Tervin is not connected to build-box")]);
    fireEvent.click(within(screen.getByTestId("board-card-a")).getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(asked.mock.calls[0]![0]).toBe("a");
  });

  it("the_panes_a_reconnect_opens_are_marked_as_on_the_host", async () => {
    vi.spyOn(api, "remoteReconnect").mockResolvedValue({
      heard: "live", report: "live on build-box",
      attached: {
        connectionId: "cc_9", session: "tervin-a",
        windows: [{ id: "@0", name: "agent", active: true }],
        panes: [{ paneId: "pane_h", tmuxId: "%0", window: "@0", active: true, width: 80, height: 24, left: 0, top: 0, path: "/srv/app" }],
      },
    });
    await open([onHost("a", "Tervin is not connected to build-box")]);
    fireEvent.click(within(screen.getByTestId("board-card-a")).getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(useWorkspace.getState().panes["pane_h"]).toMatchObject({ remote: true, sshProfile: "build-box" }));
  });

  it("a_missing_session_offers_the_branch_for_fetching", async () => {
    const fetched = vi.spyOn(api, "remoteFetch").mockResolvedValue({ ...onHost("m", "x").task, left: null });
    await open([onHost("m", "the session is no longer on build-box; no exit was observed", "missing")]);
    fireEvent.click(within(screen.getByTestId("board-card-m")).getByRole("button", { name: "Fetch branch" }));
    await waitFor(() => expect(fetched).toHaveBeenCalledExactlyOnceWith("m"));
  });

  it("a_fetch_that_left_files_on_the_host_says_which", async () => {
    const left = "Files on build-box in /srv/app that no commit holds were not fetched: notes.txt.";
    vi.spyOn(api, "remoteFetch").mockResolvedValue({ ...onHost("m", "x").task, left });
    await open([onHost("m", "the session is no longer on build-box; no exit was observed", "missing")]);
    fireEvent.click(within(screen.getByTestId("board-card-m")).getByRole("button", { name: "Fetch branch" }));
    await waitFor(() => expect(useWorkspace.getState().notices).toContain(left));
  });

  it("fetch_is_offered_only_for_a_run_tmux_listed_as_ended_or_a_missing_session", async () => {
    await open([
      onHost("e", "ended on build-box with status 0, as tmux recorded it", "ended"),
      onHost("m", "the session is no longer on build-box; no exit was observed", "missing"),
      onHost("l", "live on build-box", "live"),
      onHost("u", "last seen running on build-box at 2026-12-18 09:30 UTC (this machine's clock); Tervin is not connected"),
    ]);
    const offered = (id: string) => within(screen.getByTestId(`board-card-${id}`)).queryByRole("button", { name: "Fetch branch" }) !== null;
    expect([offered("e"), offered("m"), offered("l"), offered("u")]).toEqual([true, true, false, false]);
  });

  it("a_resume_is_drawn_as_working_only_where_the_cli_can_and_otherwise_gives_its_note", async () => {
    const resumed = vi.spyOn(api, "remoteResume").mockResolvedValue(onHost("c", "x").task);
    const offer = (available: boolean, note: string | null): api.ResumeOffer => ({ label: "Resume on build-box", cli: "claude", available, note });
    await open([
      { ...onHost("c", "ended on build-box with status 0, as tmux recorded it", "ended"), remote: { ...onHost("c", "ended on build-box with status 0, as tmux recorded it", "ended").remote!, resume: offer(true, null) } },
      { ...onHost("p", "the session is no longer on build-box; no exit was observed", "missing"), remote: { ...onHost("p", "the session is no longer on build-box; no exit was observed", "missing").remote!, resume: offer(false, "Resume depends on the agent.") } },
    ]);
    const partial = within(screen.getByTestId("board-card-p"));
    expect(partial.queryByRole("button", { name: "Resume on build-box" })).toBeNull();
    expect(partial.getByText("Resume depends on the agent.")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("board-card-c")).getByRole("button", { name: "Resume on build-box" }));
    await waitFor(() => expect(resumed).toHaveBeenCalledExactlyOnceWith("c"));
  });
});

describe("a partner run (spec 026 US6)", () => {
  it("a_partner_branch_says_who_cut_it_and_what_was_observed_on_it", async () => {
    vi.spyOn(api, "orbitRuns").mockResolvedValue([]);
    const answer = vi.spyOn(api, "partnerAnswer").mockImplementation(async (id) => id !== "a" ? null : {
      task_id: "a", mode: "implement", agent: "codex", slug: "terv-a-20261217-101500", line: "stack-partner implement codex",
      started_at: "2026-12-17T10:15:00Z", running: false, stopped: false, exit: 0,
      sentence: "stack-partner exited 0. 1 commit ahead of main", printed: [], state_dir: null, looked: null, answer: null,
      observed: {
        branch: "partner/codex/terv-a-20261217-101500", worktree: "/state/worktrees/repo-terv-a",
        cut_by: "branch cut by stack-partner from abc1234, not by a Tervin launch",
        sentence: "1 commit ahead of main", paths: ["src/a.rs"], differ: null,
      },
      sends_to: "OpenAI, through codex",
    });
    const view = await open([
      card("a", "in_progress", { branch: "partner/codex/terv-a-20261217-101500" }),
      card("b", "in_progress", { branch: "tervin/b" }),
      card("c", "ready_for_agent"),
    ]);
    const line = (id: string) =>
      view.container.querySelector(`[data-testid="board-card-${id}"] [data-testid="board-card-partner"]`)?.textContent;
    await waitFor(() => expect(line("a")).toBe(
      "branch cut by stack-partner from abc1234, not by a Tervin launch. 1 commit ahead of main"));
    expect(line("b")).toBeUndefined();
    // Only a branch stack-partner cut is asked about.
    expect(answer).toHaveBeenCalledExactlyOnceWith("a");
    // Hand to a partner is offered only on a Task with no branch.
    const menu = (id: string) => {
      fireEvent.click(view.container.querySelector(`[data-testid="board-card-${id}"] [data-slot="row-menu-trigger"]`)!);
      return document.querySelector('[role="menu"]')!;
    };
    expect(menu("a").textContent).not.toContain("Hand to a partner");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    expect(menu("c").textContent).toContain("Hand to a partner");
  });
});

describe("the Grill (spec 018 US1)", () => {
  it("the_grill_row_is_in_the_card_menu_and_off_with_its_reason_when_the_task_has_no_spec", async () => {
    const preview = vi.spyOn(api, "launchPreview");
    const view = await open([card("a", "backlog", { spec_id: null }), card("b", "backlog")]);
    openMenu(view, "a");
    const row = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
      .find((item) => item.textContent === "Grill this Task")!;
    expect(row.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(row.getAttribute("aria-describedby")!)!;
    expect(reason.textContent).toBe("Grill needs a Spec to hang its questions on");
    fireEvent.click(row);
    expect(preview).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    openMenu(view, "b");
    const onB = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')]
      .find((item) => item.textContent === "Grill this Task")!;
    expect(onB.getAttribute("aria-disabled")).toBeNull();
  });

  it("a_grill_opens_the_launch_modal_with_its_prompt_before_anything_is_sent", async () => {
    const launch = vi.spyOn(api, "taskLaunch");
    const read = vi.spyOn(api, "launchPreview").mockResolvedValue({
      preview_id: "preview-g", task_id: "a", task_title: "Task a", task_key: "TERV-a",
      profiles: [], roles: [], profile_id: "profile-a", model: "model-a", effort: null, role_id: null,
      isolation: "worktree", branch: "task/a", base_branch: "main", base_sha: "abc123",
      base_choices: ["main"], fetch_note: "No remote configured.", worktree: "/repo/.worktrees/a",
      mounts: [], writes: [], cost_basis: "", isolation_options: [], isolation_detail: null, isolation_note: null,
      prompt: "Grill this Task before it is launched.", launch_unmet: null, permission_note: null, limit_note: null, approval_note: "Merge approval required.", proofmesh: { available: false, note: "Proofmesh is not offered.", adds: null }, skills: [], route: null,
      purpose_note: "Grill: observed, and read-only by prompt only.",
      pattern: { kind: "single", sentence: "A person gives the verdict.", warnings: [] },
      tools: { kinds: [], lacks: [], line: "No Role: nothing is checked against a tool set." },
    });
    const view = await open([card("a", "backlog")]);
    choose(view, "a", "Grill this Task");
    const dialog = screen.getByRole("dialog", { name: "Grill this Task" });
    await waitFor(() => expect(read).toHaveBeenCalledWith({ taskId: "a", purpose: "grill" }));
    await waitFor(() => expect(dialog.textContent).toContain("Grill this Task before it is launched."));
    expect(dialog.textContent).toContain("Grill: observed, and read-only by prompt only.");
    expect(launch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Launch agent" }));
    await waitFor(() => expect(launch).toHaveBeenCalledWith({ taskId: "a", purpose: "grill", previewId: "preview-g" }));
  });
});

describe("an arena on the card (spec 031)", () => {
  const thread = (id: string, state: api.ThreadState) => ({
    id, profileId: "p", runtimeId: "claude-code", title: id, state, events: [], capabilities: null,
    permissions: null, info: null, paneId: null,
  });

  it("draws_a_row_for_every_lane_and_says_when_no_lane_is_still_working", async () => {
    useWorkspace.setState({ threads: { thr_a: thread("thr_a", "executing"), thr_b: thread("thr_b", "completed") } });
    const failed = lane("c", { outcome: "failed", note: "The agent program was not found" });
    await open([{ ...card("a", "in_progress"), arena: arena({ lanes: [lane("a"), lane("b"), failed] }) }]);
    const row = screen.getByTestId("board-card-arena");
    expect(within(row).getAllByRole("listitem")).toHaveLength(3);
    expect(row.textContent).toContain("1 of 3 lanes still working");
    expect(within(row).getByTestId("lane-c").textContent).toContain("The agent program was not found");
    act(() => useWorkspace.setState({ threads: { thr_a: thread("thr_a", "completed"), thr_b: thread("thr_b", "completed") } }));
    expect(row.textContent).toContain("No lane is still working. Pick one in Review");
  });

  it("a_lane_this_window_holds_no_thread_for_is_never_called_finished", async () => {
    await open([{ ...card("a", "in_progress"), arena: arena() }]);
    const said = screen.getByTestId("board-card-arena").textContent!;
    expect(said).toContain("3 lanes, not all observed in this window");
    expect(said).not.toContain("Pick one");
  });

  it("a_lane_read_back_from_disk_was_not_seen_to_stop", async () => {
    // What a restart leaves: the row that was executing, filed as idle and marked cut off.
    const cut = (id: string) => ({ ...thread(id, "idle"), storedOnly: true, interruptedByRestart: { wasDoing: "executing", cwd: "/w" } });
    useWorkspace.setState({ threads: { thr_a: cut("thr_a"), thr_b: cut("thr_b") } });
    await open([{ ...card("a", "in_progress"), arena: arena({ lanes: [lane("a"), lane("b")] }) }]);
    const said = screen.getByTestId("board-card-arena").textContent!;
    expect(said).toContain("2 lanes, not all observed in this window");
    expect(said).not.toContain("No lane is still working");
  });

  it("an_interrupted_arena_goes_back_to_in_progress_without_a_second_launch", async () => {
    const move = vi.spyOn(api, "taskMove").mockResolvedValue(card("a", "in_progress"));
    const preview = vi.spyOn(api, "launchPreview");
    await open([{ ...card("a", "ready_for_agent"), arena: arena() }]);
    fireEvent.click(within(screen.getByTestId("board-card-a")).getByRole("button", { name: /actions/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to In progress" }));
    await waitFor(() => expect(move).toHaveBeenCalledExactlyOnceWith("a", "in_progress"));
    expect(preview).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("start_arena_run_is_offered_only_on_a_task_never_launched", async () => {
    await open([card("a", "backlog"), card("b", "backlog", { branch: "tervin/b" }),
      { ...card("c", "backlog"), arena: arena({ closed_at: "2026-12-22T10:00:00Z" }) }]);
    const offered = (id: string) => {
      fireEvent.click(within(screen.getByTestId(`board-card-${id}`)).getByRole("button", { name: /actions/i }));
      const found = screen.queryByRole("menuitem", { name: "Start arena run" }) !== null;
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      return found;
    };
    expect(offered("a")).toBe(true);
    expect(offered("b")).toBe(false);
    expect(offered("c")).toBe(false);
  });
});
