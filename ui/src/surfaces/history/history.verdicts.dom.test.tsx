/**
 * @vitest-environment jsdom
 *
 * History's Decisions view lists the open project's verdicts (spec 011 T005, decided by the
 * owner on 2026-12-10: "a searchable list of verdicts in History"), from `verdict_recent`.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VerdictEntry, VerdictList } from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { HistorySurface } from "./HistorySurface";

let answer: () => Promise<VerdictList>;
let asked: string[];

function entry(over: Partial<VerdictEntry> & { id: string }): VerdictEntry {
  return {
    task_id: `task_${over.id}`, task_key: "T-1", task_title: "Port allocation", verdict: "approve",
    note: null, actor: { kind: "person" }, created_at: "2026-11-10T09:00:00Z", ...over,
  };
}

function list(verdicts: VerdictEntry[], over: Partial<VerdictList> = {}): VerdictList {
  return { verdicts, total: verdicts.length, unreadable: 0, unscoped: 0, ...over };
}

const THREE = list([
  entry({ id: "a", task_key: "T-3", task_title: "Retry the upload", verdict: "approve", created_at: "2026-11-12T09:00:00Z" }),
  entry({ id: "b", task_key: "T-2", task_title: "Port allocation", verdict: "send_back", note: "the tests fail on main", created_at: "2026-11-11T09:00:00Z" }),
  entry({ id: "c", task_key: "T-1", task_title: "Drop the cache", verdict: "reject", actor: { kind: "agent", runtime_id: "codex" } }),
]);

beforeEach(() => {
  asked = [];
  answer = () => Promise.resolve(THREE);
  useWorkspace.setState({ surface: "history", historyView: "decisions", projectSwitches: 0 });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) => {
      asked.push(command);
      if (command === "verdict_recent") return answer();
      if (command === "ledger_recent") return Promise.resolve([]);
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function verdicts() {
  render(<HistorySurface />);
  await waitFor(() => expect(screen.getByTestId("verdicts").textContent).not.toContain("Reading"));
  return screen.getByTestId("verdicts");
}
const rowsOf = (region: HTMLElement) => within(region).queryAllByTestId("verdict-row").map((row) => row.textContent);

describe("History's verdicts (spec 011 T005)", () => {
  it("lists_this_projects_verdicts_newest_first_with_the_task_the_outcome_the_note_and_who", async () => {
    const region = await verdicts();
    expect(asked.filter((command) => command === "verdict_recent")).toHaveLength(1);
    const rows = rowsOf(region);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("T-3");
    expect(rows[0]).toContain("Retry the upload");
    expect(rows[0]).toContain("Approved");
    expect(rows[1]).toContain("Sent back");
    expect(rows[1]).toContain("the tests fail on main");
    expect(rows[1]).toContain("You");
    expect(rows[2]).toContain("Rejected");
    expect(rows[2]).toContain("codex");
    expect(region.textContent).toContain("3 verdicts on this project's board");
  });

  it("searching_narrows_the_list_by_task_note_or_outcome_and_says_how_many_match", async () => {
    const region = await verdicts();
    const search = within(region).getByRole("textbox", { name: "Search verdicts" });
    fireEvent.change(search, { target: { value: "TESTS FAIL" } });
    expect(rowsOf(region)).toHaveLength(1);
    expect(rowsOf(region)[0]).toContain("T-2");
    expect(region.textContent).toContain("1 of 3 match");
    fireEvent.change(search, { target: { value: "rejected" } });
    expect(rowsOf(region).map((row) => row?.includes("T-1"))).toEqual([true]);
    fireEvent.change(search, { target: { value: "t-3" } });
    expect(rowsOf(region)).toHaveLength(1);
    fireEvent.change(search, { target: { value: "nothing like this" } });
    expect(rowsOf(region)).toHaveLength(0);
    expect(region.textContent).toContain("No verdict matches this search.");
  });

  it("a_capped_list_says_it_is_the_newest_and_names_what_could_not_be_read_or_placed", async () => {
    answer = () => Promise.resolve({ ...THREE, total: 640, unreadable: 2, unscoped: 1 });
    const region = await verdicts();
    expect(region.textContent).toContain("The newest 3 of 640 verdicts on this project's board.");
    expect(region.textContent).toContain("2 verdicts could not be read and are not listed.");
    expect(region.textContent).toContain("1 verdict is on a Task that records no project and is not listed.");
  });

  it("with_no_verdict_it_says_so_and_where_one_is_given", async () => {
    answer = () => Promise.resolve(list([]));
    const region = await verdicts();
    expect(region.textContent).toContain("No verdict is stored for this project's board.");
    expect(region.textContent).toContain("Review");
    expect(within(region).queryByRole("textbox")).toBeNull();
  });

  it("with_only_unreadable_verdicts_it_says_none_could_be_listed_and_not_that_none_was_given", async () => {
    // Review round 1, finding 4.
    answer = () => Promise.resolve(list([], { unreadable: 1 }));
    const region = await verdicts();
    expect(region.textContent).toContain("No verdict on this project's board could be listed.");
    expect(region.textContent).toContain("1 verdict could not be read and is not listed.");
    expect(region.textContent).not.toContain("No verdict is stored");
  });

  it("a_search_of_a_capped_list_says_it_searched_the_newest_only", async () => {
    answer = () => Promise.resolve({ ...THREE, total: 640 });
    const region = await verdicts();
    fireEvent.change(within(region).getByRole("textbox", { name: "Search verdicts" }), { target: { value: "nothing like this" } });
    expect(region.textContent).toContain("None of the newest 3 verdicts matches this search.");
  });

  it("a_failed_read_says_the_hosts_sentence", async () => {
    answer = () => Promise.reject({ code: "board_unreadable", message: "The board's verdicts could not be read." });
    const region = await verdicts();
    expect(region.textContent).toContain("The board's verdicts could not be read.");
    expect(rowsOf(region)).toHaveLength(0);
  });

  it("reads_again_on_a_project_switch_and_drops_the_reply_for_the_project_left", async () => {
    const replies: ((value: VerdictList) => void)[] = [];
    answer = () => new Promise((resolve) => replies.push(resolve));
    render(<HistorySurface />);
    await waitFor(() => expect(replies).toHaveLength(1));
    act(() => useWorkspace.setState({ projectSwitches: 1 }));
    await waitFor(() => expect(replies).toHaveLength(2));
    await act(async () => replies[0]!(THREE));
    expect(rowsOf(screen.getByTestId("verdicts"))).toHaveLength(0);
    await act(async () => replies[1]!(list([entry({ id: "z", task_key: "T-9" })])));
    expect(rowsOf(screen.getByTestId("verdicts"))).toHaveLength(1);
    // A search typed for the project left does not filter the one arrived at.
    fireEvent.change(screen.getByRole("textbox", { name: "Search verdicts" }), { target: { value: "T-9" } });
    act(() => useWorkspace.setState({ projectSwitches: 2 }));
    await waitFor(() => expect(replies).toHaveLength(3));
    await act(async () => replies[2]!(list([entry({ id: "y", task_key: "T-4" })])));
    expect(rowsOf(screen.getByTestId("verdicts"))).toHaveLength(1);
    expect((screen.getByRole("textbox", { name: "Search verdicts" }) as HTMLInputElement).value).toBe("");
  });
});
