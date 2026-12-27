/**
 * @vitest-environment jsdom
 *
 * Universal search: the eight filters, and what each one is allowed to claim.
 *
 * ## What is real here and what is not
 *
 * The overlay is real, inside the real `App`, with a real pane and a real xterm behind it,
 * the real store and the real keymap. The Tauri boundary is not: `api.searchAll` is
 * answered by a small stand-in that filters a fixture corpus the way `query_blocks` does,
 * and the four vocabulary calls answer with fixed lists.
 *
 * **That means the narrowing itself is not what these tests prove.** Whether a branch
 * filter actually reaches the right rows is a claim about SQL, and it is proved against a
 * real SQLite database in `crates/block-engine/src/store.rs` and against real stores and a
 * real git repository in `crates/tervin-app/tests/universal_search.rs`. What is proved
 * here is the half those cannot reach: that each control exists, that pressing it sends
 * the filter it names, that two of them combine, that the rows on screen are the ones that
 * came back — and that a control with nothing to choose between is not drawn at all.
 *
 * ## The claims that are this file's own
 *
 * - **Each filter narrows, and two narrow further than either.** The wiring claim: a chip
 *   that changed the request but not the list, or a picker whose value never reached the
 *   request, would pass every backend test in the tree.
 * - **A control whose every setting shows the same rows is not drawn.** One machine means
 *   no host control, and an empty tag vocabulary means no tag control. `HistorySurface`
 *   states the rule; this is the second surface that has to obey it.
 * - **Scrollback stands down and says which filter did it.** This is the one source the
 *   host has no part in — a pane's buffer never leaves its xterm instance — so nothing on
 *   the host side can speak for it, and the sentence is written in the renderer. A line of
 *   terminal output has no branch and no exit status, so a filtered search must not draw
 *   its group as though it had looked and found nothing.
 * - **The agent filter says out loud what it excludes.** A Block from a plain pane has no
 *   Thread and therefore no agent, so it is not in an agent's results. That is correct and
 *   it is not obvious, which is exactly the kind of thing that has to be written on the
 *   screen rather than discovered from a list that got shorter.
 */

import { storedPage } from "../storedpage.harness";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  noTextMatches,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** A Block as the host returns one, with the fields the filters read made interesting. */
function block(
  id: string,
  command: string,
  extra: Partial<api.BlockSummary> = {},
): api.BlockSummary {
  return {
    id,
    pane_id: "pane_1",
    thread_id: null,
    command,
    cwd: "/work/tervin",
    host: "local",
    project: "tervin",
    started_at: "2026-08-12T09:00:00+02:00",
    duration_ms: 1200,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 400,
    output_truncated: false,
    git_branch: "v1",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...extra,
  };
}

/**
 * Six Blocks, arranged so every filter separates them differently.
 *
 * Deliberately not one axis per Block: `combining_a_branch_and_a_status_narrows_further`
 * only means something if each of the two filters on its own leaves more than the pair
 * does, which needs rows that answer to one and not the other.
 */
const CORPUS: api.BlockSummary[] = [
  block("b1", "cargo test --lib"),
  block("b2", "cargo test -p rules-engine", { status: "failed", exit_code: 1 }),
  block("b3", "npm run build", { git_branch: "main" }),
  block("b4", "npm test", { git_branch: "main", status: "failed", exit_code: 1 }),
  block("b5", "systemctl status tervin", { host: "build-server-07" }),
  // The agent's, and the only one with a Thread. It also printed errors and exited zero,
  // which is the case the status filter misses and the errors filter is for. And it is
  // the only recent one, so a date window has something to keep as well as something to
  // drop — a window that emptied the list would prove nothing about the bound.
  block("b6", "make -k", {
    thread_id: "th_1",
    error_count: 40,
    started_at: new Date().toISOString(),
  }),
];

/** Which Blocks belong to a runtime, standing in for the Threads subquery. */
const RAN_BY: Record<string, string[]> = { "claude-code": ["th_1"] };

/**
 * The host's answer, filtered the way `query_blocks` filters.
 *
 * Small on purpose. It is not a second implementation of the search — it applies the
 * fields of one filter object to the fields of one row, which is the least a stand-in can
 * do and still let "the list got shorter" mean anything.
 */
function hostAnswer(filters: api.SearchFilters): api.SearchResults {
  const since = filters.since ? Date.parse(filters.since) : null;
  const found = CORPUS.filter((b) => {
    if (filters.branch && b.git_branch !== filters.branch) return false;
    if (filters.host && b.host !== filters.host) return false;
    if (filters.project && b.project !== filters.project) return false;
    if (filters.statuses?.length && !filters.statuses.includes(b.status)) return false;
    if (filters.tags?.length && !filters.tags.some((t) => b.tags.includes(t))) return false;
    if (filters.errors_only && b.error_count === 0) return false;
    if (filters.agent) {
      const threads = RAN_BY[filters.agent] ?? [];
      if (!b.thread_id || !threads.includes(b.thread_id)) return false;
    }
    if (since !== null && Date.parse(b.started_at) < since) return false;
    return true;
  });

  const asked = filters.kinds?.length ? filters.kinds : ALL_SOURCES;
  return {
    hits: found.map((b) => ({ kind: "block" as const, block: b })),
    sources: asked.map((source) => ({
      source,
      matches: source === "blocks" ? found.length : 0,
      // Only the source that cannot ever answer; the rest are simply empty here, because
      // what the *host* says about a filter it cannot answer is its own test, in Rust.
      unavailable: source === "sessions" ? NO_SESSIONS : null,
      partial: null,
    })),
  };
}

const ALL_SOURCES: api.SearchSource[] = ["blocks", "prompts", "files", "commits", "sessions"];

const NO_SESSIONS =
  "Tervin keeps no session records, so there is nothing here to search. A Block " +
  "carries the id of the session it ran in and nothing stores what that session was.";

/** Open the overlay the way the chord does, from inside a pane. */
function openSearch(view: RenderResult): void {
  const input = view.container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to open it from");
  pressKey(input, "f", { meta: true, shift: true });
}

/** Type a query and wait for the answer it produced to be on screen. */
async function search(view: RenderResult, query: string): Promise<void> {
  fireEvent.change(view.getByTestId("universal-search-input"), { target: { value: query } });
  await waitFor(() => {
    if (view.queryAllByTestId(/^universal-search-group-/).length === 0) {
      throw new Error("no group is drawn yet, so the host has not answered");
    }
  });
}

/** How many Block rows are on screen, read out of the Blocks group's own container. */
function blockRows(view: RenderResult): number {
  const group = view.queryByTestId("universal-search-group-blocks");
  return group?.querySelectorAll("[data-testid='universal-search-result']").length ?? 0;
}

/** Press a filter chip and wait for the answer it produced. */
async function press(view: RenderResult, testId: string): Promise<void> {
  fireEvent.click(view.getByTestId(testId));
  await settle();
}

/** Choose a value in one of the list controls and wait for the answer. */
async function choose(view: RenderResult, testId: string, value: string): Promise<void> {
  fireEvent.change(view.getByTestId(testId), { target: { value } });
  await settle();
}

/**
 * Wait for the debounced query to have gone out and come back.
 *
 * By call count rather than by a timer: the box waits 140ms after any change, and a test
 * asserting on rows before the round trip finished would be reading the previous query's
 * answer and calling it this one's.
 */
async function settle(): Promise<void> {
  const before = vi.mocked(api.searchAll).mock.calls.length;
  await waitFor(() =>
    expect(vi.mocked(api.searchAll).mock.calls.length).toBeGreaterThan(before),
  );
  // One more tick so the resolved promise's state update is applied before anything reads
  // the rows it produced.
  await waitFor(() => expect(vi.mocked(api.searchAll).mock.results.length).toBeGreaterThan(before - 1));
}

/** The filters of the most recent request. */
function lastFilters(): api.SearchFilters {
  const calls = vi.mocked(api.searchAll).mock.calls;
  const last = calls[calls.length - 1];
  if (!last) throw new Error("no search was sent");
  return last[2] as api.SearchFilters;
}

/**
 * Mount the workspace and wait until its pane can actually send.
 *
 * The pane matters here even though nothing is filled: `searchablePanes()` is what makes
 * the Scrollback group say "one pane searched" rather than "there is nothing to look in",
 * and the difference between those two is one of this file's claims.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to search");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return view;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "textSearch").mockImplementation(noTextMatches);
  vi.spyOn(api, "searchAll").mockImplementation(async (_query, _limit, filters = {}) =>
    hostAnswer(filters),
  );
  // Two machines by default, so the host control is present in every test that is not
  // about whether it is present.
  vi.spyOn(api, "blockHostsAll").mockResolvedValue(["local", "build-server-07"]);
  vi.spyOn(api, "blockBranchesAll").mockResolvedValue(["v1", "main"]);
  vi.spyOn(api, "blockAgentsAll").mockResolvedValue(["claude-code"]);
  vi.spyOn(api, "blockTagsAll").mockResolvedValue([]);
  vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_pane",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("universal search filters", () => {
  it("each_filter_narrows_the_result_count", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");
    expect(blockRows(view)).toBe(CORPUS.length);

    // One control at a time, each put back before the next, so what narrowed is the
    // filter under test and not the one before it.
    const each: [string, () => Promise<void>, keyof api.SearchFilters][] = [
      ["branch", () => choose(view, "universal-search-filter-branch", "v1"), "branch"],
      ["host", () => choose(view, "universal-search-filter-host", "local"), "host"],
      ["agent", () => choose(view, "universal-search-filter-agent", "claude-code"), "agent"],
      ["status", () => press(view, "universal-search-filter-failed"), "statuses"],
      ["errors", () => press(view, "universal-search-filter-errors"), "errors_only"],
      ["date", () => choose(view, "universal-search-filter-within", "day"), "since"],
    ];

    for (const [name, apply, field] of each) {
      await apply();
      // The control reached the request…
      expect(lastFilters()[field], `${name} was not sent to the host`).toBeTruthy();
      // …and the list on screen is shorter than it was with nothing set.
      expect(blockRows(view), `${name} narrowed nothing`).toBeLessThan(CORPUS.length);
      expect(blockRows(view), `${name} left nothing at all`).toBeGreaterThan(0);

      // Back to nothing set, and back to the whole corpus — which is what makes each
      // measurement above a measurement of that filter alone.
      await revert(view, name);
      expect(blockRows(view), `clearing ${name} did not restore the list`).toBe(
        CORPUS.length,
      );
    }
  });

  it("combining_a_branch_and_a_status_narrows_further_than_either", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");

    await choose(view, "universal-search-filter-branch", "main");
    const branchOnly = blockRows(view);
    await choose(view, "universal-search-filter-branch", "");
    await press(view, "universal-search-filter-failed");
    const statusOnly = blockRows(view);

    await choose(view, "universal-search-filter-branch", "main");
    const both = blockRows(view);

    // Both filters travelled together rather than the second replacing the first.
    expect(lastFilters().branch).toBe("main");
    expect(lastFilters().statuses).toEqual(["failed"]);

    expect(branchOnly).toBeGreaterThan(both);
    expect(statusOnly).toBeGreaterThan(both);
    expect(both).toBeGreaterThan(0);
  });

  it("a_host_control_is_absent_below_two_machines", async () => {
    // One machine is a choice between everything and everything. The control appears at
    // two, which is the first point at which choosing a host changes what is on screen.
    vi.mocked(api.blockHostsAll).mockResolvedValue(["local"]);

    const view = await openWorkspace();
    openSearch(view);
    // The row itself is drawn, so this is an absent control rather than an absent surface.
    await waitFor(() => expect(view.getByTestId("universal-search-filter-branch")).toBeTruthy());
    expect(view.queryByTestId("universal-search-filter-host")).toBeNull();

    // And an empty vocabulary is the same answer for the same reason: nothing in the
    // interface writes a tag yet, so a fresh install has no tag control rather than one
    // whose only entry is "Any tag".
    expect(view.queryByTestId("universal-search-filter-tag")).toBeNull();
  });

  it("a_second_machine_brings_the_host_control_back", async () => {
    // The other half of the threshold, or the assertion above would also pass against a
    // control that was never built.
    const view = await openWorkspace();
    openSearch(view);
    await waitFor(() => expect(view.getByTestId("universal-search-filter-host")).toBeTruthy());

    const options = [...view.getByTestId("universal-search-filter-host").querySelectorAll("option")];
    expect(options.map((o) => o.textContent)).toEqual([
      "Any host",
      "local",
      "build-server-07",
    ]);
  });

  it("a_filter_scrollback_cannot_answer_stands_it_down_and_says_which_one", async () => {
    // The source the host has no part in. A pane holds text and nothing about where the
    // text came from, so a branch filter cannot narrow it — and a group that quietly drew
    // "no match" would be reporting an absence in something nothing looked at.
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");

    // Unfiltered it is a source that was read: a count, and the note saying what its
    // bounds leave out.
    expect(view.getByTestId("universal-search-count-scrollback").textContent).toBe("0 matches");
    expect(view.queryByTestId("universal-search-unavailable-scrollback")).toBeNull();
    expect(view.getByTestId("universal-search-partial-scrollback")).toBeTruthy();

    await choose(view, "universal-search-filter-branch", "v1");

    const why = view.getByTestId("universal-search-unavailable-scrollback").textContent ?? "";
    expect(why).toContain("branch");
    expect(why).toContain("a pane holds text");
    expect(view.getByTestId("universal-search-count-scrollback").textContent).toBe(
      "not searched",
    );
    // Not searched is not "searched and empty": neither the bound nor the no-match
    // sentence is drawn beside it.
    expect(view.queryByTestId("universal-search-partial-scrollback")).toBeNull();
    expect(view.queryByTestId("universal-search-empty-scrollback")).toBeNull();
  });

  it("a_content_type_filter_asks_only_for_the_kinds_it_names", async () => {
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");
    expect(view.queryAllByTestId(/^universal-search-group-/).length).toBe(7);

    await press(view, "universal-search-kind-blocks");

    // Only Blocks travelled, and only the Blocks group is on screen — including no
    // Scrollback group, which is drawn in this process and would otherwise still be there
    // under a control that says "only Blocks".
    expect(lastFilters().kinds).toEqual(["blocks"]);
    expect(
      view.queryAllByTestId(/^universal-search-group-/).map((g) => g.dataset.testid),
    ).toEqual(["universal-search-group-blocks"]);
  });

  it("choosing_scrollback_alone_asks_the_host_nothing_at_all", async () => {
    // An empty `kinds` means "every source" on the wire, so a request built by dropping
    // the one kind the host does not hold would search everything the user just excluded.
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");

    const before = vi.mocked(api.searchAll).mock.calls.length;
    fireEvent.click(view.getByTestId("universal-search-kind-scrollback"));

    await waitFor(() =>
      expect(view.queryAllByTestId(/^universal-search-group-/).map((g) => g.dataset.testid)).toEqual([
        "universal-search-group-scrollback",
      ]),
    );
    expect(vi.mocked(api.searchAll).mock.calls.length).toBe(before);
  });

  it("the_agent_filter_says_that_a_command_from_a_plain_pane_is_not_in_it", async () => {
    // The limit of the filter, on the screen rather than in a doc comment. A Block carries
    // a Thread and nothing about the runtime, so an agent's results are the Threads that
    // runtime ran — and a command typed by hand belongs to none of them.
    const view = await openWorkspace();
    openSearch(view);
    await search(view, "test");
    expect(view.queryByTestId("universal-search-agent-caveat")).toBeNull();

    await choose(view, "universal-search-filter-agent", "claude-code");

    const caveat = view.getByTestId("universal-search-agent-caveat").textContent ?? "";
    expect(caveat).toContain("claude-code");
    expect(caveat).toContain("no");
    expect(caveat).toContain("Thread");
    // And it is about the filter that is set, so it goes when the filter goes.
    await choose(view, "universal-search-filter-agent", "");
    expect(view.queryByTestId("universal-search-agent-caveat")).toBeNull();
  });

  it("a_vocabulary_that_could_not_be_read_says_so_instead_of_drawing_no_control", async () => {
    // The distinction the rest of this overlay exists to keep, applied one row higher up.
    // An empty vocabulary and a vocabulary nothing could read both draw as no control, and
    // they are not the same fact: with `all_branches` failing on a busy database while
    // `query_blocks` succeeds, the Branch control vanished, the Blocks group went on
    // reporting matches, and a user with a year of branch history was shown a search that
    // looked complete.

    // First the ordinary case, so the sentence below is known to be about the failure
    // rather than something this box says whenever it opens.
    const healthy = await openWorkspace();
    openSearch(healthy);
    await waitFor(() =>
      expect(healthy.getByTestId("universal-search-filter-branch")).toBeTruthy(),
    );
    expect(healthy.queryByTestId("universal-search-vocabulary-unread")).toBeNull();

    cleanup();
    resetWorkspace();
    vi.mocked(api.blockBranchesAll).mockRejectedValue(
      new Error("database is locked (code 5)"),
    );
    const view = await openWorkspace();
    openSearch(view);

    const said = await waitFor(() => view.getByTestId("universal-search-vocabulary-unread"));
    const text = said.textContent ?? "";
    // Names the control that is missing, because the control is what is not on screen,
    // and carries the store's own reason rather than a general failure.
    expect(text).toContain("Branch");
    expect(text).toContain("database is locked (code 5)");
    // And says which of the two absences this is. Without this sentence the screen is
    // identical to a workspace that has recorded no branches at all.
    expect(text).toContain("a read failed");
    expect(view.queryByTestId("universal-search-filter-branch")).toBeNull();

    // One store that could not answer does not stand the other three down: `allSettled`
    // rather than `all`, which is the difference between one missing control and four.
    expect(view.getByTestId("universal-search-filter-agent")).toBeTruthy();
    expect(view.getByTestId("universal-search-filter-host")).toBeTruthy();
  });

  it("a_this_project_control_appears_only_where_there_is_a_project", async () => {
    // The same rule as the host control, applied to the one filter whose vocabulary is a
    // single value: with no open root there is no project name to send, and a chip that
    // sends nothing when pressed is a control that changes nothing.
    const view = await openWorkspace();
    openSearch(view);
    await waitFor(() => expect(view.getByTestId("universal-search-filter-branch")).toBeTruthy());
    expect(view.queryByTestId("universal-search-filter-project")).toBeNull();

    cleanup();
    resetWorkspace();
    useWorkspace.setState({
      environment: { project_root: "/work/tervin" } as api.ShellEnvironment,
    });

    const withRoot = await openWorkspace();
    openSearch(withRoot);
    await search(withRoot, "test");
    await press(withRoot, "universal-search-filter-project");
    expect(lastFilters().project).toBe("tervin");
  });
});

/** Put one filter back to nothing set, by the control that set it. */
async function revert(view: RenderResult, name: string): Promise<void> {
  switch (name) {
    case "branch":
      return choose(view, "universal-search-filter-branch", "");
    case "host":
      return choose(view, "universal-search-filter-host", "");
    case "agent":
      return choose(view, "universal-search-filter-agent", "");
    case "status":
      return press(view, "universal-search-filter-failed");
    case "errors":
      return press(view, "universal-search-filter-errors");
    case "date":
      return choose(view, "universal-search-filter-within", "any");
    default:
      throw new Error(`no way back from ${name}`);
  }
}
