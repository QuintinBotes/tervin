/**
 * @vitest-environment jsdom
 *
 * The Thread panel's overlap line, from the report Review and the Board draw (spec 013 T012).
 */

import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

const WT = "/wt/thr_a";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  useWorkspace.setState({
    threads: {
      thr_a: {
        id: "thr_a", profileId: "p", runtimeId: "codex", title: "x", state: "completed", events: [],
        capabilities: null, permissions: null, paneId: null,
        placement: { kind: "isolated", worktree: { path: WT, cwd: WT, repo: "/repo", branch: "tervin/a" } },
      } as unknown as ThreadView,
    },
    activeThreadId: "thr_a", tabs: [], panes: {}, activeTabId: null, appearance: DEFAULT_APPEARANCE,
    agents: null, notices: [], pendingApprovals: [], stagedAttachments: [],
    activeModel: "", activeEffort: "", activeMode: "", activeCwd: null,
  });
});

function checkout(id: string, over: Partial<api.Checkout> = {}): api.Checkout {
  return {
    root: `/wt/thr_${id}`, thread_id: `thr_${id}`, task_id: id, task_key: `TERV-${id}`,
    role_name: null, runtime_name: null, live: false, ...over,
  };
}

it("the_thread_panel_draws_one_overlap_line_from_the_same_report", async () => {
  vi.spyOn(api, "overlapReport").mockResolvedValue({
    observed_at: "2026-12-10T10:42:00Z",
    unread: [],
    rows: [
      { path: "a.rs", changed_in: [checkout("a"), checkout("b", { role_name: "Builder" })] },
      { path: "b.rs", changed_in: [checkout("b"), checkout("c")] },
    ],
  });
  const view = render(<ThreadPanel />);
  await waitFor(() =>
    expect(view.getByTestId("thread-overlap").textContent).toBe("1 file also changed by Builder on TERV-b."));
});

it("a_report_that_could_not_be_read_draws_no_line", async () => {
  const read = vi.spyOn(api, "overlapReport").mockRejectedValue({ code: "git", message: "no" });
  const view = render(<ThreadPanel />);
  await waitFor(() => expect(read).toHaveBeenCalled());
  expect(view.queryByTestId("thread-overlap")).toBeNull();
});
