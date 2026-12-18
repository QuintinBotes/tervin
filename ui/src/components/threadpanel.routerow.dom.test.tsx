/**
 * @vitest-environment jsdom
 *
 * Spec 002 T024: the route a launch was given, drawn on its Thread as the host recorded it,
 * and once the Thread has ended, three ratings. A rating changes its own row and no rule.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

function thread(): ThreadView {
  return {
    id: "thr_c0ffee",
    profileId: "p_claude",
    runtimeId: "claude-code",
    title: "rename the parser",
    state: "completed",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: {
      thread_id: "thr_c0ffee",
      profile_id: "p_claude",
      runtime_id: "claude-code",
      running: false,
      accepts_input: false,
      turn_active: false,
      metadata: { hook_runs: [], modes: [] },
      diagnostics: [],
    } as unknown as api.ThreadInfo,
  } as ThreadView;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  useWorkspace.setState({
    threads: { thr_c0ffee: thread() },
    activeThreadId: "thr_c0ffee",
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

const row: api.RouteRecord = {
  id: "route-1", project_root: "/p", source: "window", thread_id: "thr_c0ffee", task_id: "task-1",
  runtime_id: "codex", profile_id: "codex-home", rule: "rule:debugging", overridden_rule: null,
  cwd: "/p", dirty_at_start: null, started_at: "2026-12-18T10:00:00Z", ended_at: null,
  exit_code: null, signal: null, rating: null, rated_at: null,
};

describe("a Thread's route", () => {
  it("a_routed_thread_shows_its_route_sentence", async () => {
    vi.spyOn(api, "routeShow").mockResolvedValue(row);
    const { findByTestId } = render(<ThreadPanel />);
    const line = await findByTestId("thread-route");
    expect(line.textContent).toContain("rule:debugging");
    expect(line.textContent).toContain("codex");
    expect(line.textContent).toContain("codex-home");
  });

  it("a_finished_thread_offers_three_ratings_and_sends_one", async () => {
    vi.spyOn(api, "routeShow").mockResolvedValue(row);
    const rate = vi.spyOn(api, "routeRate").mockResolvedValue({ ...row, rating: "wrong-agent", rated_at: "2026-12-18T11:00:00Z" });
    const { findByTestId, getAllByTestId } = render(<ThreadPanel />);
    await findByTestId("thread-route");
    const buttons = getAllByTestId("thread-route-rate");
    expect(buttons.map((b) => b.textContent)).toEqual(["Good", "Wrong agent", "Failed"]);
    fireEvent.click(buttons[1]!);
    await waitFor(() => expect(rate).toHaveBeenCalledExactlyOnceWith("thr_c0ffee", "wrong-agent"));
    await waitFor(() => expect(getAllByTestId("thread-route-rate")[1]!.getAttribute("aria-pressed")).toBe("true"));
  });

  it("a_thread_with_no_route_row_shows_no_route_row", async () => {
    const show = vi.spyOn(api, "routeShow").mockResolvedValue(null);
    const { queryByTestId } = render(<ThreadPanel />);
    await waitFor(() => expect(show).toHaveBeenCalledWith("thr_c0ffee"));
    expect(queryByTestId("thread-route")).toBeNull();
  });

  it("an_isolated_routed_thread_draws_its_overlap_and_route_lines_without_a_key_clash", async () => {
    vi.spyOn(api, "routeShow").mockResolvedValue(row);
    vi.spyOn(api, "overlapReport").mockResolvedValue({ rows: [] } as unknown as Awaited<ReturnType<typeof api.overlapReport>>);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    useWorkspace.setState({
      threads: { thr_c0ffee: { ...thread(), placement: { kind: "isolated", worktree: { path: "/w", cwd: "/w", repo: "/r", branch: "tervin/w" }, tier: "worktree" } } as ThreadView },
    });
    const { findByTestId } = render(<ThreadPanel />);
    await findByTestId("thread-route");
    expect(errors.mock.calls.filter((call) => String(call[0]).includes("same key"))).toEqual([]);
  });
});
