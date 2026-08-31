/**
 * @vitest-environment jsdom
 *
 * Grouping History by the session a command was run in.
 *
 * The claim under test is the one the surface makes on screen: every row sits under a
 * heading, and everything on that heading was read off the rows underneath it. That is
 * the whole risk of grouping — a header is a *summary*, and a summary is where a
 * plausible number gets invented. So each test here asserts the heading against the
 * fixture that produced it rather than against a shape: the day, the times, the project
 * and branch, and a count that is the number of rows in the group and not a fraction of
 * some larger figure nobody has.
 *
 * Written through the IPC boundary rather than by setting `useWorkspace.blocks`, for the
 * reason `history.host.dom.test.tsx` gives: `refreshBlocks` overwrites that list with
 * whatever `blocks_query` answered, so a fixture set directly on the store is gone by the
 * time the debounced first query resolves.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { BlockSummary } from "../lib/api";

let rows: BlockSummary[] = [];

/**
 * A timestamp today at a given hour and minute, as the backend would have written it.
 *
 * Built off the clock the test is running on rather than a fixed date, because "Today"
 * and "Yesterday" are decided against the machine's own calendar — a hard-coded January
 * date would read as an ordinary date on every day but one.
 */
function at(hour: number, minute: number, daysAgo = 0): string {
  const when = new Date();
  when.setDate(when.getDate() - daysAgo);
  when.setHours(hour, minute, 0, 0);
  return when.toISOString();
}

function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test",
    cwd: "/Users/dev/tervin",
    host: "local",
    project: "tervin",
    started_at: at(18, 1),
    duration_ms: 1200,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 64,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "ok",
    ...over,
  };
}

/** Every session heading on screen, top to bottom, as one string each. */
function headings(): string[] {
  return screen.queryAllByTestId("history-session").map((h) => h.textContent ?? "");
}

beforeAll(() => {
  // jsdom implements neither, and the panel calls both to keep a list pinned.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  rows = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string) => {
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(["local"]);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          return Promise.resolve(rows);
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    appearance: DEFAULT_APPEARANCE,
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

/** Mount History and wait for the debounced first query to have drawn its rows. */
async function mount() {
  const view = render(<HistorySurface narrow={false} />);
  await waitFor(() => expect(headings().length).toBeGreaterThan(0));
  return view;
}

describe("what a session heading says", () => {
  it("names the day, the branch and how many rows are under it", async () => {
    rows = [
      block({ id: "a", started_at: at(18, 3), command: "grep -n scroll_region" }),
      block({ id: "b", started_at: at(18, 1), command: "sed -n 120,180p" }),
    ];
    await mount();

    const [heading] = headings();
    expect(heading).toContain("Today");
    // Read from the rows: the earliest first, the latest second, both in the same
    // 24-hour clock the rows themselves draw.
    expect(heading).toContain("18:01 - 18:03");
    expect(heading).toContain("tervin · main");
    // Two rows under it, and two is what it says. There is no denominator: the query
    // answered with a page, so how many commands that session held in total is a number
    // this surface does not have and does not print.
    expect(heading).toContain("2 Blocks");
    expect(heading).not.toMatch(/\bof\b/);
  });

  it("draws one time rather than a range when the session is one minute wide", async () => {
    rows = [
      block({ id: "a", started_at: at(9, 30), command: "ls" }),
      block({ id: "b", started_at: at(9, 30), command: "pwd" }),
    ];
    await mount();
    expect(headings()[0]).toContain("09:30");
    expect(headings()[0]).not.toContain("-");
  });

  it("says the day was yesterday rather than printing a date for it", async () => {
    rows = [block({ id: "a", started_at: at(20, 11, 1) })];
    await mount();
    expect(headings()[0]).toContain("Yesterday");
  });

  it("names no project on a Block that recorded none", async () => {
    // The honest rendering of two absent fields. Naming the directory instead would be
    // this surface inventing a project out of a path the backend chose not to file the
    // Block under.
    rows = [block({ id: "a", project: null, git_branch: null })];
    await mount();
    expect(headings()[0]).toContain("no project recorded");
  });
});

describe("where one session ends and the next begins", () => {
  it("splits on the pane, because two shells are two sittings", async () => {
    rows = [
      block({ id: "a", pane_id: "pane_1", started_at: at(18, 3) }),
      block({ id: "b", pane_id: "pane_2", started_at: at(18, 1) }),
    ];
    await mount();
    expect(headings()).toHaveLength(2);
  });

  it("splits on the branch, so a heading never names one half its rows were not on", async () => {
    rows = [
      block({ id: "a", git_branch: "reflow", started_at: at(18, 3) }),
      block({ id: "b", git_branch: "main", started_at: at(18, 1) }),
    ];
    await mount();

    expect(headings()).toHaveLength(2);
    expect(headings()[0]).toContain("tervin · reflow");
    expect(headings()[1]).toContain("tervin · main");
  });

  it("splits at midnight, so a pane left open does not file yesterday under Today", async () => {
    rows = [
      block({ id: "a", started_at: at(9, 15) }),
      block({ id: "b", started_at: at(23, 40, 1) }),
    ];
    await mount();

    expect(headings()).toHaveLength(2);
    expect(headings()[0]).toContain("Today");
    expect(headings()[1]).toContain("Yesterday");
  });

  it("counts each group separately rather than counting the page twice", async () => {
    rows = [
      block({ id: "a", pane_id: "pane_1", started_at: at(18, 3) }),
      block({ id: "b", pane_id: "pane_1", started_at: at(18, 2) }),
      block({ id: "c", pane_id: "pane_2", started_at: at(17, 4) }),
    ];
    await mount();

    expect(headings()[0]).toContain("2 Blocks");
    expect(headings()[1]).toContain("1 Block");
  });

  it("gives a returned-to pane a second heading rather than one bucket", async () => {
    // A session is a run of commands, not a bucket keyed on the pane: the same pane
    // either side of an hour in another one is two sittings, and the heading between
    // them is what says so.
    rows = [
      block({ id: "a", pane_id: "pane_1", started_at: at(18, 3) }),
      block({ id: "b", pane_id: "pane_2", started_at: at(17, 30) }),
      block({ id: "c", pane_id: "pane_1", started_at: at(16, 0) }),
    ];
    await mount();
    expect(headings()).toHaveLength(3);
  });
});
