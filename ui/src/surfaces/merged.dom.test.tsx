/**
 * @vitest-environment jsdom
 *
 * The four surfaces spec 048 folded into two, and what the fold may not lose.
 *
 * Specs is a view of Board; Runs and the Ledger are views of History. The brief's rule is
 * that merging views drops no stored data, so the claim here is narrow and checkable:
 * each view is the component it was, it asks the host the question it asked as a surface,
 * and every row that question returns is drawn. Redrawing them is a later phase's.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type * as api from "../lib/api";
import { status } from "../design/unknot.testkit";
import { installBrowserGaps } from "../app.harness";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { BoardSurface } from "./board/BoardSurface";
import { HistorySurface } from "./history/HistorySurface";
import { LedgerSurface } from "./ledger/LedgerSurface";

function sealed(seq: number, intent: string, gate: string): api.SealedRun {
  return {
    id: `run_${seq}`, parent_id: null, actor: { kind: "human" }, intent, cwd: "/Users/dev/proj",
    repo_root: "/Users/dev/proj", worktree: null, branch: "main",
    started_at: "2026-01-01T00:00:00Z", ended_at: "2026-01-01T00:00:12Z", exit_code: 0,
    outcome: "ok", gate, thread_id: null, block_id: `blk_${seq}`, cost_json: null,
    task_id: null, spec_hash: null, role_id: null, role_name: null, seq, prev_hash: "0".repeat(64), hash: String(seq).repeat(64),
  } as api.SealedRun;
}

const LEDGER = [
  sealed(1, "cargo test --workspace", "ungated"),
  sealed(2, "git push --force-with-lease", "approved"),
  sealed(3, "rm -rf build", "denied"),
];

const SPECS = ["work-model", "checkout-retry", "orphan-with-no-task"].map((slug) => ({
  id: `spec_${slug}`, project_root: "/Users/dev/proj", slug, declared_id: null,
  title: `The ${slug} spec`, status: "draft",
})) as unknown as api.SpecSummary[];

/** Every command the host was asked, in order. */
let asked: string[];

beforeEach(() => {
  installBrowserGaps();
  asked = [];
  useWorkspace.setState({
    surface: "history", historyView: "commands", boardView: "tasks", blocks: [],
    runningBlocks: {}, finishedBlocks: {}, notices: [], threads: {}, pendingApprovals: [],
    historyHost: null, historyBlockId: null, appearance: DEFAULT_APPEARANCE,
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) => {
      asked.push(command);
      if (command === "ledger_recent") return Promise.resolve(LEDGER);
      if (command === "unknot_status") return Promise.resolve(status());
      if (command === "spec_list") return Promise.resolve(SPECS);
      if (command === "verdict_recent") return Promise.resolve({ verdicts: [], total: 0, unreadable: 0, unscoped: 0 });
      // Every other read answers with nothing: these tests are about which question is
      // asked and whether its rows are drawn, not about what an empty surface says.
      return Promise.resolve([]);
    },
  };
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("History holds the commands, the runs and the decisions", () => {
  it("history_has_four_views_and_each_reads_the_command_it_read_before", async () => {
    render(<HistorySurface />);
    // Prompts became a tab in spec 048 phase 6; it was a view reached only from the palette.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Commands", "Runs", "Decisions", "Prompts"]);
    await waitFor(() => expect(asked).toContain("blocks_query"));
    // Lazy, as they were as surfaces: a view nobody opened asked nothing.
    expect(asked).not.toContain("run_list");
    expect(asked).not.toContain("ledger_recent");

    fireEvent.click(screen.getByRole("tab", { name: "Runs" }));
    await waitFor(() => expect(asked).toContain("run_list"));
    expect(useWorkspace.getState().historyView).toBe("runs");

    fireEvent.click(screen.getByRole("tab", { name: "Decisions" }));
    await waitFor(() => expect(asked).toContain("ledger_recent"));
  });

  it("every_ledger_row_drawn_before_the_merge_is_drawn_after_it", async () => {
    // The Ledger alone, as it was mounted when it was a surface.
    const alone = render(<LedgerSurface />);
    await waitFor(() => expect(alone.container.textContent).toContain("rm -rf build"));
    const before = alone.container.textContent!;
    for (const row of LEDGER) expect(before).toContain(row.intent);
    cleanup();

    act(() => useWorkspace.getState().showHistory("decisions"));
    const merged = render(<HistorySurface />);
    await waitFor(() => expect(merged.container.textContent).toContain("rm -rf build"));
    // Everything it drew alone, row for row and word for word, is inside History.
    expect(merged.container.textContent).toContain(before);
  });
});

describe("Board holds the specs", () => {
  it("every_spec_spec_list_returns_is_reachable_from_board", async () => {
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-surface"]')).not.toBeNull());
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Tasks", "Specs"]);

    fireEvent.click(screen.getByRole("tab", { name: "Specs" }));
    // One with a task and one with none alike: a spec is listed because `spec_list`
    // returned it, not because a card links to it.
    for (const spec of SPECS) {
      await waitFor(() =>
        expect(view.container.querySelector(`[data-testid="spec-row-${spec.slug}"]`)).not.toBeNull(),
      );
    }
    expect(asked).toContain("spec_list");
    expect(useWorkspace.getState().surface).toBe("board");

    fireEvent.click(screen.getByRole("tab", { name: "Tasks" }));
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-surface"]')).not.toBeNull());
  });
});
