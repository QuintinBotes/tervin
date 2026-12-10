/**
 * @vitest-environment jsdom
 *
 * The diagnostics dock: what a failed build looks like on the Debug surface.
 *
 * **The fixture is the real parser's output, not a hand-written shape.** Every field of
 * `PARSED` below was produced by `block_engine::parse::extract` over four lines of `tsc`
 * and `gcc` output, run against a real temporary directory holding a real `src/lib/api.ts`
 * and no `src/lib/gone.ts`, which is why one path arrives `exists: true` and the other
 * `exists: false`, and why the counts are 2 and 1 rather than numbers chosen to make an
 * assertion come out. A fixture invented here would have proved this dock renders a shape
 * this file believes in; the shape it has to render belongs to `parse.rs`, and the two
 * severities it can produce beside `error` are `warning` and `info`, never `hint`, which
 * `severity_from` has no arm for.
 *
 * One row below is *not* out of that run and says so where it is used: a diagnostic with
 * no path at all. `ParsedDiagnostic.path` is nullable and the dock has a third word for
 * it, and the output that produced `PARSED` happens to contain no such line. Constructing
 * it is the honest way to test the third arm; pretending it came off the parser would not
 * be.
 *
 * What is stubbed is the transport and nothing above it: `blocksQuery` answers with
 * summaries and `blockGet` with whole Blocks, which is the boundary `app.harness.tsx`
 * describes. Above it everything is real, `refreshBlocks`, `readBlockDiagnostics` and its
 * cache, the grouping, the routes, and the store field the inspector reads. The desktop
 * lane under `tests/e2e` is where the Blocks come from a real SQLite file.
 *
 * What this lane cannot say: that the dock is 172px on screen. jsdom performs no layout
 * and does not resolve `var()`, so what is asserted here is that the band wears
 * `.diagnostics-dock`; `design/review.test.ts` reads the height back out of the stylesheet
 * and holds it against Review's, which is the half that can fail if the number drifts.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { MAX_DIAGNOSTIC_BLOCKS, useWorkspace, type ThreadView } from "../../lib/store";
// Loaded before any test starts its clock, as in `debug.log.dom.test.tsx`.
import "./DebugSurface";

/**
 * Exactly what `block_engine::parse::extract` returned for this output:
 *
 * ```
 * src/lib/api.ts(214,7): error TS2345: Argument of type 'string' is not assignable …
 * src/lib/gone.ts(3,1): error TS2304: Cannot find name 'nope'.
 * src/lib/api.ts(451,3): warning TS6133: 'blockGet' is declared but its value is never read.
 * src/lib/api.ts:451:3: note: it is declared here
 * Listening on http://localhost:5173
 * ```
 */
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

/** A Thread the window is holding, so a diagnostic has a subject to move the inspector to. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_1",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Wire the diagnostics dock",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    paneId: null,
    ...over,
  };
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that the inspector is allowed to be drawn; width is somebody else's claim.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "on").mockImplementation(async () => () => {});
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([summary()]);
  vi.spyOn(api, "blockGet").mockImplementation(async (id: string) => whole(summary({ id })));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Mount the workspace, wait for the listing, and go to Debug. */
async function openTheDock(): Promise<void> {
  await mountApp();
  await waitFor(() => expect(useWorkspace.getState().blocks.length).toBeGreaterThan(0));
  act(() => useWorkspace.getState().setSurface("diagnostics"));
  await waitFor(() =>
    expect(document.querySelector('[data-testid="diagnostics-dock"]')).not.toBeNull(),
  );
}

/** The dock, as one string. */
function dock(): string {
  return document.querySelector('[data-testid="diagnostics-dock"]')?.textContent ?? "";
}

/** One group header, found by the words a reader sees rather than by a test id. */
function group(label: string): HTMLButtonElement | null {
  const band = document.querySelector('[data-testid="diagnostics-dock"]');
  const found = [...(band?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent?.replace(/^[▾▸]/, "") === label,
  );
  return (found as HTMLButtonElement | undefined) ?? null;
}

/** Every diagnostic row currently drawn, as strings. */
function rows(): string[] {
  return [...document.querySelectorAll('[data-testid="diagnostics-dock"] tbody tr')].map(
    (row) => row.textContent ?? "",
  );
}

/** The word each drawn row carries for what its path resolves to. */
function routeWords(): string[] {
  return [...document.querySelectorAll('[data-testid="diagnostic-route"]')].map(
    (word) => word.textContent ?? "",
  );
}

describe("the diagnostics dock", () => {
  it("keeps_a_query_failure_as_an_unavailable_empty_with_a_route_off_the_surface", async () => {
    vi.mocked(api.blocksQuery).mockRejectedValue(new Error("database is locked"));
    await mountApp();
    act(() => useWorkspace.getState().setSurface("diagnostics"));
    await waitFor(() => expect(dock()).toContain("cannot say what any of them reported"));
    const empty = document.querySelector('[data-testid="diagnostics-dock"] [data-slot="empty"]')!;
    expect(empty.textContent).toContain("database is locked");
    expect(empty.textContent).not.toContain("No command in this list reported");
    expect(empty.querySelector("button")!.getAttribute("data-slot")).toBe("button");
    act(() => fireEvent.click(empty.querySelector("button")!));
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("groups_a_failed_builds_diagnostics_by_severity_with_the_parsers_own_counts", async () => {
    await openTheDock();
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    // Three groups, because three severities are present. Not four: `severity_from` has
    // no arm that produces `hint`, so a dock offering one would be claiming a class of
    // diagnostic this product cannot receive.
    expect(group("2 errors")).not.toBeNull();
    expect(group("1 warning")).not.toBeNull();
    expect(group("1 info")).not.toBeNull();
    expect(group("0 hints")).toBeNull();

    // The counts are the rows, not a number carried beside them: two error rows are
    // drawn under the group that says two.
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain("TS2345");
    expect(rows()[1]).toContain("TS2304");

    // And the dock says what it read, so the bound on the walk is on screen.
    expect(document.querySelector('[data-testid="diagnostics-scope"]')?.textContent).toBe(
      "read from 1 command",
    );
  });

  it("opens_the_highest_severity_present_and_leaves_the_ones_below_it_collapsed", async () => {
    await openTheDock();
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    // Errors are open, and the warning under them is a header with no rows: the
    // collapsed state is what makes a dock 172px tall readable when a build produced
    // forty of them.
    expect(group("2 errors")!.getAttribute("aria-expanded")).toBe("true");
    expect(group("1 warning")!.getAttribute("aria-expanded")).toBe("false");
    expect(dock()).not.toContain("TS6133");

    await act(async () => {
      fireEvent.click(group("1 warning")!);
    });

    // Pressing one opens it and closes the other, which is what keeps the band from
    // becoming a list with headings in it.
    expect(dock()).toContain("TS6133");
    expect(dock()).not.toContain("TS2345");
    expect(group("2 errors")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("crosses_to_review_with_the_file_selected_when_the_parser_saw_that_path_on_disk", async () => {
    await openTheDock();
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    const routes = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="diagnostic-path"]')];
    // One of the two error rows has a route and the other does not, which is the whole
    // distinction: `src/lib/api.ts` was on disk when the Block was parsed and
    // `src/lib/gone.ts` was not.
    expect(routes).toHaveLength(1);
    expect(routes[0]!.textContent).toContain("src/lib/api.ts");

    // What it promises before it is pressed, including what it will not do: Review is a
    // diff surface and selects a file, and nothing in this product opens one at a line.
    expect(routes[0]!.getAttribute("title")).toBe(
      "Open src/lib/api.ts in Review. Review shows the file's diff, not line 214.",
    );

    await act(async () => {
      fireEvent.click(routes[0]!);
    });

    expect({
      surface: useWorkspace.getState().surface,
      file: useWorkspace.getState().reviewFile,
    }).toEqual({ surface: "review", file: "src/lib/api.ts" });
  });

  it("draws_a_path_it_has_not_seen_on_disk_as_a_press_the_browser_refuses_rather_than_one_that_fails", async () => {
    await openTheDock();
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    // The path is still on screen. Dropping it would lose the only thing that says
    // where the error is; it cannot be pressed, and `disabled` is the browser's own
    // statement that the press will not happen, which is a stronger answer than a
    // look-alike that swallows a click: what the rule against dead controls is against
    // is a control that looks live and does nothing.
    const plain = document.querySelector<HTMLButtonElement>(
      '[data-testid="diagnostic-path-plain"]',
    )!;
    expect(plain.textContent).toContain("src/lib/gone.ts");
    expect(plain.disabled, "a route that does not resolve could be pressed").toBe(true);
    expect(plain.getAttribute("data-slot")).toBe("button");

    // It says why in terms that are true for all three ways `exists` comes back false:
    // checked and absent, past the parser's 200-check bound, and never checked at all.
    expect(document.getElementById(plain.getAttribute("aria-describedby")!)!.textContent).toBe(
      "src/lib/gone.ts:3:1. Tervin has not seen this path on disk, so there is nowhere to go.",
    );

    // And the reason is a word on the row rather than only a tooltip, because a tooltip
    // may never open in the shipped webview. Half strength alone is a state told by
    // rendering; `no route` is the state told as text.
    const row = [...document.querySelectorAll('[data-testid="diagnostics-dock"] tbody tr')].find((r) =>
      r.textContent?.includes("TS2304"),
    )!;
    expect(row.querySelector('[data-testid="diagnostic-route"]')!.textContent).toBe("no route");

    // Pressing it changes nothing, which is what `disabled` is for.
    await act(async () => {
      fireEvent.click(plain);
    });
    expect(useWorkspace.getState().surface).toBe("diagnostics");
    expect(useWorkspace.getState().reviewFile).toBeNull();
  });

  it("keeps_a_resolving_route_a_dead_one_and_a_missing_path_three_separate_facts", async () => {
    // The third arm is not in `PARSED`; the output it came from has no diagnostic
    // without a file, so this row is written here, and it is written from
    // `ParsedDiagnostic`'s own nullable `path` rather than invented. A macro expansion is
    // the case: nowhere to go *and* nowhere it is, which is not the same fact as a
    // path the parser looked for and did not find.
    const withoutAPath: api.Block["parsed"] = {
      ...PARSED,
      diagnostics: [
        PARSED.diagnostics[0]!,
        PARSED.diagnostics[1]!,
        {
          severity: "error",
          message: "macro expansion, no file on disk",
          path: null,
          line: null,
          column: null,
          source: "rustc",
        },
      ],
      error_count: 3,
      warning_count: 0,
    };
    vi.mocked(api.blockGet).mockImplementation(async (id: string) =>
      whole(summary({ id, error_count: 3, warning_count: 0 }), withoutAPath),
    );
    vi.mocked(api.blocksQuery).mockResolvedValue([summary({ error_count: 3, warning_count: 0 })]);

    await openTheDock();
    await waitFor(() => expect(group("3 errors")).not.toBeNull());

    // Three rows, three different answers, all of them words. Collapsing the third into
    // the second would have the row claim a location the parser never reported.
    expect(routeWords()).toEqual(["opens in Review", "no route", "no path reported"]);

    // And the row with no path draws no path control at all, since there is nothing to draw,
    // while the row with an unresolvable one still shows where the error is.
    expect(rows()[2]).toContain("macro expansion, no file on disk");
    expect(rows()[2]).not.toContain("src/lib/");
  });

  it("moves_the_inspectors_subject_to_the_thread_whose_block_produced_the_diagnostic", async () => {
    await openTheDock();
    act(() =>
      useWorkspace.setState({
        threads: { thr_1: thread() },
        activeThreadId: null,
        inspectorOpen: true,
      }),
    );
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    const message = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.startsWith("TS2345"),
    );
    await act(async () => {
      fireEvent.click(message!);
    });

    // Through the field the inspector already reads, rather than a second subject beside
    // it.
    expect(useWorkspace.getState().activeThreadId).toBe("thr_1");
    expect(message!.getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves_the_subject_alone_when_the_inspector_is_not_drawn_to_show_the_change", async () => {
    await openTheDock();
    act(() =>
      useWorkspace.setState({
        threads: { thr_1: thread() },
        activeThreadId: null,
        inspectorOpen: false,
      }),
    );
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    const message = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.startsWith("TS2345"),
    );
    await act(async () => {
      fireEvent.click(message!);
    });

    // `activeThreadId` is also what the Agents and Plan surfaces select by, so moving it
    // from a dock with no inspector beside it would be a click changing something the
    // reader cannot see. The row still marks itself, which is the part they can.
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(message!.getAttribute("aria-pressed")).toBe("true");
  });

  it("asks_only_about_the_commands_whose_counts_say_they_reported_something", async () => {
    const clean = summary({ id: "blk_clean", command: "ls", error_count: 0, warning_count: 0, ports: [] });
    vi.mocked(api.blocksQuery).mockResolvedValue([summary(), clean]);

    await openTheDock();
    await waitFor(() => expect(group("2 errors")).not.toBeNull());

    // One round trip, for the one Block whose summary said there was something to read.
    // A walk of the listing would be a whole Block body across the boundary per row for
    // a band that would draw nothing from most of them.
    expect(vi.mocked(api.blockGet).mock.calls.map(([id]) => id)).toEqual(["blk_1"]);
  });

  it("reports_a_failing_build_while_history_is_filtered_to_bookmarked_commands", async () => {
    // `s.blocks` is one shared query result and `HistorySurface` is its only filter
    // writer, so a dock reading it inherits whatever was last ticked over there, and
    // `block://finished` refreshes with no argument, which reuses it. The failure this
    // pins is not a missing row: it is the dock stating "No command in this list reported
    // an error or a warning" about a build that had just failed, on a surface that draws
    // no list and offers no filter control to read that sentence against.
    vi.mocked(api.blocksQuery).mockImplementation(async (filter) =>
      filter.bookmarked_only ? [] : [summary()],
    );

    await mountApp();
    // Exactly what ticking "Bookmarked" in History does, through the action it calls.
    await act(async () => {
      await useWorkspace.getState().refreshBlocks({ bookmarked_only: true, limit: 300 });
    });
    expect(useWorkspace.getState().blocks, "the shared listing is History's").toEqual([]);

    act(() => useWorkspace.getState().setSurface("diagnostics"));
    await waitFor(() => expect(group("2 errors")).not.toBeNull());
    expect(dock()).toContain("TS2345");
    // And the scope it read is its own, not the one History left behind.
    expect(
      vi.mocked(api.blocksQuery).mock.calls.some(([filter]) => !filter.bookmarked_only),
      "the dock never asked for a scope of its own",
    ).toBe(true);
  });

  it("stops_at_twelve_commands_and_says_how_many_it_left_rather_than_walking_the_listing", async () => {
    const many = Array.from({ length: MAX_DIAGNOSTIC_BLOCKS + 5 }, (_, i) =>
      summary({ id: `blk_${i}` }),
    );
    vi.mocked(api.blocksQuery).mockResolvedValue(many);

    await openTheDock();
    await waitFor(() =>
      expect(vi.mocked(api.blockGet).mock.calls.length).toBe(MAX_DIAGNOSTIC_BLOCKS),
    );

    // The cut is on screen. A dock that quietly showed twelve commands' worth of a
    // seventeen-command listing would be the same failure as a filter that drops lines
    // without saying so, which is the rule the feed one zone up already follows.
    await waitFor(() =>
      expect(document.querySelector('[data-testid="diagnostics-scope"]')?.textContent).toBe(
        `read from ${MAX_DIAGNOSTIC_BLOCKS} of ${many.length} commands that reported one`,
      ),
    );
  });

  it("names_a_port_as_a_number_the_output_printed_and_not_as_one_that_is_listening", async () => {
    await openTheDock();

    const ports = document.querySelector('[data-testid="diagnostics-ports"]');
    expect(ports?.textContent).toBe("ports 5173");
    // The brief asks the port to name the process holding it. Tervin does not ask the
    // system what is listening, so the strip says where the number came from instead of
    // implying it is live.
    expect(ports!.getAttribute("title")).toBe(
      "Ports these commands printed, read out of their output. Tervin has not asked the " +
        "system what is listening on them now.",
    );
  });

  it("says_the_bodies_did_not_come_back_rather_than_drawing_a_dock_that_looks_finished", async () => {
    vi.mocked(api.blockGet).mockRejectedValue(new Error("database is locked"));

    await openTheDock();

    // `readBlockDiagnostics` swallows the failure on purpose; it runs on opening a
    // surface rather than on a press, and a notice per unreadable row would be the app
    // shouting about something nobody asked for. This sentence is where that silence
    // stops being invisible, and it is a different fact from "nothing reported one".
    //
    // One wait for all of it: the list can change after the first answer, and the dock
    // reads again, so a second look can land on "Reading 1 command…".
    await waitFor(() => {
      expect(dock()).toContain("1 command in this list reported an error or a warning and");
      expect(dock()).toContain("could not read it back");
      expect(dock()).not.toContain("No command in this list reported");
      // And the way out is the second line of the empty state rather than a dead end: the
      // redesign splits an empty state into what is absent and what to do about it.
      expect(dock()).toContain("Leaving this surface and returning asks again.");
    });
  });

  it("is_the_band_review_docks_at_rather_than_a_geometry_of_its_own", async () => {
    await openTheDock();

    // The dock keeps the shared band height; Glow owns its panel border and radius.
    const band = document.querySelector('[data-testid="diagnostics-dock"]')!.closest('[data-slot="diagnostics-band"]')!;
    expect(band, "the dock is no longer inside its band").not.toBeNull();
    expect(band.hasAttribute("style")).toBe(false);
  });

  it("sits_inside_the_feeds_frame_rather_than_in_a_second_bordered_panel", async () => {
    await openTheDock();

    // The redesign draws Debug as one framed region with a rule across it: the feed
    // above, the dock below. There were two pieces, the frame, then the surface's own gap, then a
    // band floating on the page ground with no edge above it at all, which read as a
    // detached strip rather than as the bottom of the thing it is about.
    const frame = document.querySelector('[data-testid="debug-log"]')!;
    expect(
      frame.querySelector('[data-testid="diagnostics-dock"]'),
      "the dock is outside the feed's frame again",
    ).not.toBeNull();

    // And the strip that offers the way back to the live end is still positioned against
    // the *feed* rather than against the frame. `bottom: 0` of the frame is the bottom of
    // the dock now, so a strip left on the outer box would cover a diagnostic instead of
    // the last line it is counting.
    const lines = document.querySelector('[data-testid="debug-lines"]')!;
    const positioned = lines.parentElement!;
    expect(positioned.classList.contains("relative")).toBe(true);
    expect(
      positioned.querySelector('[data-testid="diagnostics-dock"]'),
      "the dock is inside the box the jump-to-bottom strip is positioned against",
    ).toBeNull();
  });
});
