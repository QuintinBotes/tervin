/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlockFilter, BlockSummary, ShellEnvironment } from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { currentProject, useHistory } from "./useHistory";

let rows: BlockSummary[];
let hosts: string[];
let tags: string[];
let calls: { command: string; filter?: BlockFilter }[];
let vocabularyFails: boolean;

function block(id: string, over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id, pane_id: "pane", thread_id: null, command: id, cwd: "/repo", host: "local",
    project: "repo", started_at: new Date(2026, 8, 6, 14, 30).toISOString(),
    duration_ms: 100, exit_code: 0, status: "succeeded", bookmarked: false, tags: [],
    note: null, output_total: 64, output_truncated: false, git_branch: "main",
    error_count: 0, warning_count: 0, tests: null, ports: [], preview: "ok", ...over,
  };
}

beforeEach(() => {
  rows = [];
  hosts = ["local", "build"];
  tags = [];
  calls = [];
  vocabularyFails = false;
  useWorkspace.setState({
    blocks: [], runningBlocks: {}, finishedBlocks: {}, notices: [],
    historyHost: null, historyBlockId: null, pendingApprovals: [],
    inspectorOpen: true, inspectorPin: null, inspectorForceClosed: false, surface: "history",
    appearance: DEFAULT_APPEARANCE, environment: null,
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: { filter?: BlockFilter }) => {
      calls.push({ command, filter: args?.filter });
      if (command === "blocks_query") return Promise.resolve(rows);
      if (command === "block_hosts_all" || command === "block_tags_all") {
        if (vocabularyFails) return Promise.reject(new Error("vocabulary unavailable"));
        return Promise.resolve(command === "block_hosts_all" ? hosts : tags);
      }
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

function lastFilter() {
  return calls.filter((call) => call.command === "blocks_query").at(-1)?.filter;
}
async function mount() {
  const hook = renderHook(useHistory);
  await waitFor(() => expect(lastFilter()).toBeDefined());
  return hook;
}
function press(hook: Awaited<ReturnType<typeof mount>>, id: string) {
  act(() => hook.result.current.chips.find((chip) => chip.id === id)!.onPress());
}

describe("History rules through the real store and IPC client", () => {
  it("counts intersecting page filters without querying away the other chips' rows", async () => {
    rows = [block("both", { error_count: 1, duration_ms: 1000 }), block("slow", { duration_ms: 1200 }), block("unknown", { duration_ms: null, note: "  " })];
    const hook = await mount();
    press(hook, "slow");
    expect(hook.result.current.chips.find((chip) => chip.id === "failed")?.count).toBe("1");
    press(hook, "failed");
    expect(hook.result.current.blocks.map((row) => row.id)).toEqual(["both"]);
    expect(hook.result.current.count).toContain("1 of 3 Blocks");
    expect(hook.result.current.chips.find((chip) => chip.id === "noted")?.count).toBe("0");
    expect(calls.filter((call) => call.command === "blocks_query")).toHaveLength(1);
    expect(lastFilter()?.statuses).toBeUndefined();
  });

  it("counts a nonblank note and excludes an unknown duration from Slow", async () => {
    rows = [block("note", { note: "fix", duration_ms: null }), block("blank", { note: " \n " })];
    const hook = await mount();
    press(hook, "noted");
    expect(hook.result.current.blocks.map((row) => row.id)).toEqual(["note"]);
    expect(hook.result.current.chips.find((chip) => chip.id === "slow")?.count).toBe("0");
  });

  it("sends only SQL filters with trimmed text and the archive page limit", async () => {
    useWorkspace.setState({ environment: { project_root: "/work/my repo/" } as ShellEnvironment });
    tags = ["release"];
    const hook = await mount();
    act(() => { hook.result.current.setQuery("  linker  "); hook.result.current.setHost("build"); });
    press(hook, "bookmarked"); press(hook, "project"); press(hook, "tag:release");
    await waitFor(() => expect(lastFilter()).toMatchObject({ text: "linker", bookmarked_only: true, project: "my repo", tags: ["release"], host: "build", limit: 300 }));
    for (const id of ["bookmarked", "project", "tag:release"]) {
      expect(hook.result.current.chips.find((chip) => chip.id === id)?.count).toBeUndefined();
    }
    act(() => hook.result.current.clearFilters());
    await waitFor(() => expect(lastFilter()).toMatchObject({ text: null, project: null, tags: [], host: null }));
    expect(lastFilter()?.bookmarked_only).toBeUndefined();
    expect(hook.result.current.filtered).toBe(false);
  });

  it("derives the current project from the root basename and invents none for a missing root", () => {
    expect(currentProject()).toBeNull();
    for (const [root, project] of [["/work/my repo/", "my repo"], ["/", null], ["", null]] as const) {
      useWorkspace.setState({ environment: { project_root: root } as ShellEnvironment });
      expect(currentProject()).toBe(project);
    }
  });

  it("consumes each host handoff including arrivals while History is already mounted", async () => {
    useWorkspace.setState({ historyHost: "build" });
    const hook = await mount();
    expect(lastFilter()?.host).toBe("build");
    expect(useWorkspace.getState().historyHost).toBeNull();
    act(() => useWorkspace.getState().setHistoryHost("local"));
    await waitFor(() => expect(lastFilter()?.host).toBe("local"));
    expect(useWorkspace.getState().historyHost).toBeNull();
    hook.unmount();
    const next = await mount();
    expect(next.result.current.host).toBe("");
  });

  it("drops a selected host when a later vocabulary no longer records it", async () => {
    const hook = await mount();
    act(() => hook.result.current.setHost("build"));
    await waitFor(() => expect(lastFilter()?.host).toBe("build"));
    hosts = ["local"];
    rows = [block("new")];
    await act(() => useWorkspace.getState().refreshBlocks());
    await waitFor(() => expect(hook.result.current.host).toBe(""));
    expect(hook.result.current.hostColumn).toBe(false);
    await waitFor(() => expect(lastFilter()?.host).toBeNull());
  });

  it("limits tag chips to the first six recorded names without inventing a vocabulary", async () => {
    tags = ["z", "a", "b", "c", "d", "e", "f"];
    const hook = await mount();
    expect(hook.result.current.chips.filter((chip) => chip.id.startsWith("tag:")).map((chip) => chip.label)).toEqual(tags.slice(0, 6));
    expect(hook.result.current.hostGroups[0]!.rows.map((row) => row.id)).toEqual(["", "local", "build"]);
  });

  it("keeps the block query usable when optional vocabularies cannot be read", async () => {
    vocabularyFails = true;
    rows = [block("readable")];
    const hook = await mount();
    expect(hook.result.current.blocks).toEqual(rows);
    expect(hook.result.current.hostColumn).toBe(false);
    expect(hook.result.current.chips).toHaveLength(6);
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("keeps running commands separate and calls a full answer the newest page", async () => {
    rows = Array.from({ length: 300 }, (_, index) => block(String(index)));
    useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "pane", command: "build", startedAt: Date.now() } } });
    const hook = await mount();
    expect(hook.result.current.count).toContain("300 Blocks · 1 running");
    expect(hook.result.current.count).toContain("newest 300 matches");
    expect(hook.result.current.count).not.toContain("301");
  });

  it("distinguishes a filter with no matches from nothing captured and from running work", async () => {
    const hook = await mount();
    expect(hook.result.current.count).toBe("Nothing captured yet");
    press(hook, "noted");
    expect(hook.result.current.count).toBe("No matches");
    act(() => hook.result.current.clearFilters());
    act(() => useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "pane", command: "build", startedAt: Date.now() } } }));
    expect(hook.result.current.count).toBe("1 running");
  });

  it("splits sessions on project as well as pane branch and day without merging a return", async () => {
    rows = [block("a"), block("b", { project: "other" }), block("c"), block("d", { pane_id: "other" }), block("e", { git_branch: "next" }), block("f", { started_at: new Date(2026, 8, 5, 14, 30).toISOString() })];
    const hook = await mount();
    expect(hook.result.current.groups.map((group) => group.blockIds)).toEqual(rows.map((row) => [row.id]));
    expect(hook.result.current.groups[1]!.name).toBe("other · main");
    expect(hook.result.current.groups[0]!.range).toBe("14:30");
  });

  it("formats measured summary values and never substitutes a zero for unknown duration", async () => {
    rows = [block("unknown", { duration_ms: null }), block("fast", { duration_ms: 50 }), block("slow", { duration_ms: 1200, output_truncated: true, status: "interrupted" })];
    const hook = await mount();
    expect(hook.result.current.slowest.map((row) => [row.id, row.duration])).toEqual([["slow", "1.2s"], ["fast", "0.1s"]]);
    // The status as recorded; the surface draws its glyph and word (spec 048 dropped the pill state).
    expect(hook.result.current.slowest[0]).toMatchObject({ status: "interrupted" });
    expect(hook.result.current.facts.find((fact) => fact.label === "Truncated")?.value).toBe("1");
    expect(hook.result.current.facts.find((fact) => fact.label === "Output stored")?.value).toBe("192 B");
  });

  it("hands selection to the inspector only where its placement rule can accept it", async () => {
    rows = [block("a")];
    const hook = await mount();
    expect(hook.result.current.detailNote).toBeNull();
    act(() => hook.result.current.onSelect!("a"));
    expect(useWorkspace.getState().historyBlockId).toBe("a");
    act(() => hook.result.current.onSelect!("a"));
    expect(useWorkspace.getState().historyBlockId).toBeNull();
    act(() => useWorkspace.setState({ inspectorOpen: false }));
    expect(hook.result.current.onSelect).toBeUndefined();
    expect(hook.result.current.detailNote).toContain("inspector is closed");
  });

  it("keeps_the_five_slowest_at_five_and_orders_them_by_duration_rather_than_by_arrival", async () => {
    // The cap is what stops the summary competing with the list above it, and it is the
    // boundary that had no test: six rows in and five out is the only case that tells a
    // slice from an absent one. The order matters as much as the count, because a "five
    // slowest" that is really "the first five that happened to have a duration" is a false
    // heading over true numbers.
    rows = Array.from({ length: 7 }, (_, i) => block(`b${i}`, { duration_ms: (i + 1) * 100 }));
    const hook = await mount();
    expect(hook.result.current.slowest.map((row) => row.id)).toEqual([
      "b6", "b5", "b4", "b3", "b2",
    ]);
    expect(hook.result.current.hasSlowest).toBe(true);
  });

  it("says_there_is_no_slowest_list_rather_than_an_empty_one_where_nothing_was_timed", async () => {
    // The other end of the same cap. A command still running has no duration and one that
    // was interrupted before the shell reported may have none either, so a project whose
    // every row is untimed has nothing to rank: `hasSlowest` is what lets the surface leave
    // the section out instead of drawing a heading over five blanks.
    rows = [block("a", { duration_ms: null }), block("b", { duration_ms: null })];
    const hook = await mount();
    expect(hook.result.current.slowest).toEqual([]);
    expect(hook.result.current.hasSlowest).toBe(false);
  });

  it("coalesces_typing_into_one_query_and_sends_it_only_after_the_pause", async () => {
    // The debounce is a promise about how much of the reader's typing reaches the database,
    // and it had no test: a pause set to zero would send a query per keystroke and nothing
    // would say so, because every assertion about the *result* passes either way.
    //
    // Fake timers rather than a real wait, so the claim is about the boundary rather than
    // about how loaded the machine is: nothing is sent at 139ms and one query is sent at
    // 140, which is the number the constant holds.
    // Mounted on the real clock, because the harness waits for the first query to land
    // and a `waitFor` under fake timers never advances past its own poll.
    const hook = await mount();
    vi.useFakeTimers();
    try {
      const before = calls.filter((call) => call.command === "blocks_query").length;
      act(() => hook.result.current.setQuery("c"));
      act(() => hook.result.current.setQuery("ca"));
      act(() => hook.result.current.setQuery("car"));
      act(() => vi.advanceTimersByTime(139));
      expect(
        calls.filter((call) => call.command === "blocks_query").length,
        "a query was sent before the pause elapsed",
      ).toBe(before);
      act(() => vi.advanceTimersByTime(1));
      const sent = calls.filter((call) => call.command === "blocks_query");
      expect(sent.length, "three keystrokes sent more than one query").toBe(before + 1);
      expect(sent.at(-1)!.filter?.text).toBe("car");
    } finally {
      vi.useRealTimers();
    }
  });
});
