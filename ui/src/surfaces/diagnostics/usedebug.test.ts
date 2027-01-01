/** @vitest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { lineFromEvent, type LogLine } from "../../lib/logfeed";
import { useWorkspace, type BlockDiagnostics } from "../../lib/store";
import { timeOf } from "../../lib/time";
import { severityOf } from "../../lib/severity";
import {
  describeScope, dockGroups, dockRows, nameAndMessage, severityRank,
  ROUTE_WORD, SEVERITY_COUNT_WORD, TEXT_FILTER_WAIT_MS, useDebug,
} from "./useDebug";

const PARSED: api.Block["parsed"] = {
  paths: [
    { path: "src/lib/api.ts", line: 214, exists: true },
    { path: "src/lib/gone.ts", line: 3, exists: false },
    { path: "src/lib/api.ts", line: 451, exists: true },
  ],
  urls: ["http://localhost:5173"],
  ports: [5173],
  diagnostics: [
    {
      severity: "error",
      message: "TS2345 Argument of type 'string' is not assignable to parameter of type 'number'.",
      path: "src/lib/api.ts",
      line: 214,
      column: 7,
      source: "tsc",
    },
    {
      severity: "error",
      message: "TS2304 Cannot find name 'nope'.",
      path: "src/lib/gone.ts",
      line: 3,
      column: 1,
      source: "tsc",
    },
    {
      severity: "warning",
      message: "TS6133 'blockGet' is declared but its value is never read.",
      path: "src/lib/api.ts",
      line: 451,
      column: 3,
      source: "tsc",
    },
    {
      severity: "info",
      message: "it is declared here",
      path: "src/lib/api.ts",
      line: 451,
      column: 3,
      source: null,
    },
  ],
  tests: null,
  error_count: 2,
  warning_count: 1,
};

/** A summary as `blocks_query` sends one, with the parser's counts on it. */
function summary(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: "thr_1",
    command: "npx tsc --noEmit",
    cwd: "/proj",
    host: "local",
    project: "/proj",
    started_at: "2026-08-17T09:41:02Z",
    duration_ms: 4120,
    exit_code: 2,
    status: "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 4096,
    output_truncated: false,
    git_branch: "v1",
    error_count: PARSED.error_count,
    warning_count: PARSED.warning_count,
    tests: null,
    ports: PARSED.ports,
    preview: "src/lib/api.ts(214,7): error TS2345",
    ...over,
  };
}

/** The whole Block `block_get` answers with, for a summary. */
function whole(from: api.BlockSummary, parsed: api.Block["parsed"] = PARSED): api.Block {
  const { preview: _preview, ...rest } = from;
  return {
    ...rest,
    shell: "zsh",
    ended_at: "2026-08-17T09:41:06Z",
    output: { inline: "…", spill_path: null, total_bytes: 4096, truncated: false },
    git: { repo_root: "/proj", branch: "v1", dirty: true, head_sha: "abc1234" },
    parsed,
    artifacts: [],
  };
}


const LINE: LogLine = {
  at: "2026-08-17T09:41:02Z", source: "thread", severity: "info",
  text: "command.started: cargo test: workspace", raw: null,
};

function cached(id: string, diagnostics = PARSED.diagnostics): BlockDiagnostics {
  return { blockId: id, command: "pnpm typecheck", threadId: null,
    diagnostics, onDisk: ["src/lib/api.ts"], ports: [5173] };
}

beforeAll(() => { installBrowserGaps(); setWindowWidth(1400); });
beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "blockGet").mockImplementation(async (id) => whole(summary({ id })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

async function open() {
  const hook = renderHook(() => useDebug());
  await act(async () => {});
  return hook;
}

describe("the Debug hook's rules", () => {
  it("keeps_the_kind_and_splits_only_the_first_separator_of_a_thread_line", () => {
    expect(nameAndMessage(LINE)).toEqual({ name: "command.started", message: "cargo test: workspace" });
    expect(nameAndMessage({ ...LINE, text: "runtime.unclassified" })).toEqual({ name: "runtime.unclassified", message: "" });
    for (const source of ["pty", "adapter"] as const) {
      expect(nameAndMessage({ ...LINE, source })).toEqual({ name: source, message: LINE.text });
    }
  });

  it("keeps_the_hosts_clock_and_preserves_a_timestamp_it_cannot_read", async () => {
    expect(timeOf("2026-08-17T09:41:02.123+02:00")).toBe("09:41:02");
    expect(timeOf("timestamp unavailable")).toBe("timestamp unavailable");
    useWorkspace.getState().noteLogLine(LINE);
    const { result } = await open();
    expect(result.current.logRows[0]!.time).toBe("09:41:02");
  });

  it("keeps_listing_order_and_only_routes_paths_the_parser_observed", () => {
    const noPath = { ...PARSED.diagnostics[0]!, path: null };
    const rows = dockRows([summary({ id: "new" }), summary({ id: "old" })], {
      old: cached("old", [noPath]), new: cached("new"), outside: cached("outside"),
    });
    expect(rows.map((row) => row.key)).toEqual(["new-0", "new-1", "new-2", "new-3", "old-0"]);
    expect(rows.map((row) => row.onDisk)).toEqual([true, false, true, true, false]);
  });

  it("ranks_known_severities_worst_first_and_keeps_an_unknown_one_after_them", () => {
    expect(["error", "warning", "info", "hint"].map((word) => severityRank(word as api.Severity))).toEqual([0, 1, 2, 3]);
    expect(severityRank("future" as api.Severity)).toBe(4);
  });

  it("groups_only_present_severities_without_losing_unknown_or_duplicate_rows", () => {
    const diagnostics = ["info", "future", "error", "warning", "error"].map((severity) => ({
      ...PARSED.diagnostics[0]!, severity: severity as api.Severity,
    }));
    const rows = dockRows([summary()], { blk_1: cached("blk_1", diagnostics) });
    const groups = dockGroups(rows);
    expect(groups.map((group) => group.severity)).toEqual(["error", "warning", "info", "future"]);
    expect(groups.map((group) => group.rows.length)).toEqual([2, 1, 1, 1]);
    expect(groups[0]!.rows.map((row) => row.key)).toEqual(["blk_1-2", "blk_1-4"]);
    expect(dockGroups([])).toEqual([]);
    expect(SEVERITY_COUNT_WORD.info).toEqual({ counted: "count.info", noun: "debug.dock.group.info" });
  });

  it("states_the_read_scope_and_the_cut_without_inventing_a_complete_read", () => {
    expect(describeScope(1, 1)).toBe("read from 1 command");
    expect(describeScope(2, 2)).toBe("read from 2 commands");
    expect(describeScope(12, 17)).toBe("read from 12 of 17 commands that reported one");
    expect(describeScope(0, 1)).toBe("read from 0 of 1 commands that reported one");
  });

  it("waits_after_the_latest_keystroke_while_the_field_updates_immediately", async () => {
    useWorkspace.getState().noteLogLine(LINE);
    const { result } = await open();
    vi.useFakeTimers();
    act(() => result.current.onType("z"));
    act(() => vi.advanceTimersByTime(TEXT_FILTER_WAIT_MS - 1));
    expect(result.current.typed).toBe("z");
    expect(result.current.logRows).toHaveLength(1);
    act(() => result.current.onType("zz"));
    act(() => vi.advanceTimersByTime(TEXT_FILTER_WAIT_MS - 1));
    expect(result.current.logRows).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.showNoMatch).toBe(true);
    expect(result.current.counts).toBe("0 lines · 1 hidden by filter");
  });

  it("all_clears_a_pending_text_filter_so_the_timer_cannot_restore_it", async () => {
    useWorkspace.getState().noteLogLine(LINE);
    const { result } = await open();
    vi.useFakeTimers();
    act(() => result.current.onType("not found"));
    act(() => result.current.filters[0]!.onPress());
    act(() => vi.advanceTimersByTime(TEXT_FILTER_WAIT_MS));
    expect(result.current.typed).toBe("");
    expect(result.current.logRows).toHaveLength(1);
    expect(result.current.filters[0]!.selected).toBe(true);
  });

  it("counts_each_chips_retained_observations_before_the_other_filters", async () => {
    act(() => {
      useWorkspace.getState().noteLogLine(LINE);
      useWorkspace.getState().noteLogLine({ ...LINE, severity: "error" });
      useWorkspace.getState().noteLogLine({ ...LINE, source: "pty" });
    });
    const { result } = await open();
    expect(result.current.filters.map(({ key, badge }) => [key, badge])).toEqual([
      ["all", "3"], ["error", "1"], ["warning", "0"], ["info", "2"], ["hint", "0"], ["thread", "2"], ["pty", "1"],
    ]);
    act(() => result.current.filters.find((filter) => filter.key === "error")!.onPress());
    expect(result.current.counts).toBe("1 line · 2 hidden by filter");
    expect(result.current.filters[0]!.badge).toBe("3");
  });

  it("takes_severity_from_structured_fields_and_keeps_unclassified_payloads", async () => {
    const event: api.TervinEvent = {
      id: "event", thread_id: "thread", ts: LINE.at,
      agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "full" },
      project: "/proj", cwd: "/proj", summary: "error warning failed refused",
      raw: null, links: [], payload: { type: "agent.message" },
    };
    expect(severityOf(event)).toBeNull();
    useWorkspace.getState().noteLogLine(lineFromEvent(event));
    useWorkspace.getState().noteLogLine(lineFromEvent({ ...event,
      payload: { type: "diagnostic.detected", severity: "error" }, summary: "All good",
    }));
    useWorkspace.getState().noteLogLine(lineFromEvent({ ...event,
      payload: { type: "runtime.unclassified" },
      raw: { pointer: "event#raw", kind: "stream-json", byte_len: 412, redacted: false },
    }));
    const { result } = await open();
    expect(result.current.logRows.map((row) => row.severity)).toEqual(["info", "error", "warning"]);
    expect(result.current.logRows.map((row) => row.rawKept)).toEqual([null, null, "raw kept"]);
  });

  it("owns_the_query_and_reads_real_store_diagnostics_before_building_groups", async () => {
    useWorkspace.setState({ blocks: [], blockFilter: { bookmarked_only: true, limit: 300 } });
    vi.mocked(api.blocksQuery).mockResolvedValue([summary()]);
    const { result } = await open();
    await waitFor(() => expect(result.current.groups).toHaveLength(3));
    expect(api.blocksQuery).toHaveBeenCalledWith({ limit: 200 });
    expect(api.blockGet).toHaveBeenCalledWith("blk_1");
    expect(useWorkspace.getState().blockDiagnostics.blk_1!.diagnostics).toEqual(PARSED.diagnostics);
    expect(result.current.groups.map((group) => [group.label, group.expanded])).toEqual([
      ["2 errors", true], ["1 warning", false], ["1 info", false],
    ]);
    act(() => result.current.groups[1]!.onToggle());
    expect(result.current.groups.map((group) => group.expanded)).toEqual([false, true, false]);
    act(() => result.current.groups[1]!.onToggle());
    expect(result.current.groups.every((group) => !group.expanded)).toBe(true);
  });

  it("keeps_three_route_facts_and_never_routes_an_unobserved_path", async () => {
    vi.mocked(api.blocksQuery).mockResolvedValue([summary()]);
    const diagnostics = [...PARSED.diagnostics.slice(0, 2), { ...PARSED.diagnostics[0]!, path: null, line: null, column: null }];
    vi.mocked(api.blockGet).mockResolvedValue(whole(summary(), { ...PARSED, diagnostics }));
    const { result } = await open();
    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    const rows = result.current.groups[0]!.rows;
    expect(rows.map((row) => row.routeWord)).toEqual([ROUTE_WORD.opens, ROUTE_WORD.dead, ROUTE_WORD.nowhere]);
    expect(rows[2]!.at).toBe("");
    act(() => rows[1]!.onOpen());
    expect(useWorkspace.getState().reviewFile).toBeNull();
    act(() => rows[0]!.onOpen());
    expect(useWorkspace.getState().reviewFile).toBe("src/lib/api.ts");
    expect(useWorkspace.getState().surface).toBe("review");
  });

  it("reports_a_query_refusal_without_claiming_that_no_command_reported_a_problem", async () => {
    vi.mocked(api.blocksQuery).mockRejectedValue(new Error("database is locked"));
    const { result } = await open();
    await waitFor(() => expect(result.current.showQueryProblem).toBe(true));
    expect(result.current.showEmptyDock).toBe(false);
    expect(result.current.empty.query.children).toBe("database is locked");
    expect(result.current.empty.query.absent).toContain("cannot say what any of them reported");
  });

  it("distinguishes_unanswered_bodies_from_a_body_that_answered_without_diagnostics", async () => {
    vi.mocked(api.blocksQuery).mockResolvedValue([summary()]);
    vi.mocked(api.blockGet).mockRejectedValue(new Error("database is locked"));
    const first = await open();
    await waitFor(() => expect(first.result.current.showUnread).toBe(true));
    expect(first.result.current.empty.unread.absent).toContain("could not read it back");
    first.unmount();
    vi.mocked(api.blockGet).mockResolvedValue(whole(summary(), { ...PARSED, diagnostics: [] }));
    const next = await open();
    await waitFor(() => expect(next.result.current.showEmptyDock).toBe(true));
    expect(next.result.current.showUnread).toBe(false);
  });

  it("refreshes_on_a_finished_block_and_releases_the_subscription_on_leaving", async () => {
    const stop = vi.fn();
    let finished: (() => void) | undefined;
    vi.mocked(api.on).mockImplementation(async (name, handler) => {
      if (name === "block://finished") finished = () => handler({});
      return stop;
    });
    const { result, unmount } = await open();
    expect(api.blocksQuery).toHaveBeenCalledTimes(1);
    vi.mocked(api.blocksQuery).mockResolvedValue([summary()]);
    await act(async () => finished!());
    await waitFor(() => expect(result.current.groups).toHaveLength(3));
    expect(api.blocksQuery).toHaveBeenCalledTimes(2);
    unmount();
    await act(async () => {});
    expect(stop).toHaveBeenCalledOnce();
  });
});
