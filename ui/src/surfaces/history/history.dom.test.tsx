/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BlockSummary } from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { HistorySurface } from "./HistorySurface";

/** A source file, from either working directory vitest may be started in. */
function source(relative: string): string {
  for (const root of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), root, relative);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`${relative} was not found from ${process.cwd()}`);
}

beforeAll(() => {
  // This surface's own rules are not otherwise loaded into jsdom: vitest does not apply
  // a `.css` import, and `getComputedStyle` below reads only what the parser sees.
  const sheet = document.createElement("style");
  sheet.textContent = source("surfaces/history/history.css");
  document.head.append(sheet);
});

let rows: BlockSummary[];
function block(id: string, pane: string): BlockSummary {
  return {
    id, pane_id: pane, thread_id: null, command: id, cwd: "/repo", host: "local",
    project: "repo", started_at: new Date().toISOString(), duration_ms: 100,
    exit_code: 0, status: "succeeded", bookmarked: false, tags: [], note: null,
    output_total: 2, output_truncated: false, git_branch: "main", error_count: 0,
    warning_count: 0, tests: null, ports: [], preview: "ok",
  };
}
beforeEach(() => {
  // The view is store state since spec 048, so a test that moved it would open the next one there.
  useWorkspace.setState({ historyView: "commands" });
  rows = [block("first", "one"), block("second", "two"), block("third", "one")];
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  useWorkspace.setState({
    surface: "history", blocks: [], runningBlocks: {}, finishedBlocks: {}, notices: [],
    historyHost: null, historyBlockId: null, inspectorOpen: true, inspectorPin: null,
    inspectorForceClosed: false, pendingApprovals: [], appearance: DEFAULT_APPEARANCE,
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) => {
      if (command === "blocks_query") return Promise.resolve(rows);
      if (command === "block_hosts_all") return Promise.resolve(["local", "build"]);
      if (command === "block_tags_all") return Promise.resolve([]);
      if (command === "block_output") return Promise.resolve("ok");
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});
async function mount() {
  const view = render(<HistorySurface />);
  await waitFor(() => expect(view.container.querySelectorAll(".history-session")).toHaveLength(3));
  return view;
}

describe("History composed from Glow", () => {
  it("draws Glow controls and puts each session's unchanged block rows inside its Panel", async () => {
    const { container } = await mount();
    // The three views History holds since spec 048, as stock tabs. The Glow segmented
    // control that switched Commands and Prompts is gone: prompt search opens from the palette.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Commands", "Runs", "Decisions"]);
    expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("What History shows");
    expect(screen.getByLabelText("Search history").classList.contains("glow-field")).toBe(true);
    expect(screen.getByLabelText("Host").classList.contains("glow-select-field")).toBe(true);
    expect(screen.getByTestId("history-about").classList.contains("glow-button")).toBe(true);
    const chips = container.querySelectorAll(".history-controls .glow-chip.is-filter");
    expect(chips).toHaveLength(6);
    expect(container.querySelectorAll(".history-controls .glow-chip-badge.tabular")).toHaveLength(4);
    expect(container.querySelector(".history-controls select, .history-controls .btn")).toBeNull();
    expect([...container.querySelectorAll(".history-session.glow-panel")].map((panel) => [...panel.querySelectorAll(".block-line code")].map((code) => code.textContent))).toEqual([["first"], ["second"], ["third"]]);
    fireEvent.click(screen.getByTestId("history-about"));
    expect(container.querySelectorAll(".history-slowest .glow-pill")).toHaveLength(3);
    expect(container.querySelector(".history-slowest .glow-pill")?.textContent).toBe("succeeded");
  });

  it("keeps one running group and one keyboard cursor across session Panels", async () => {
    useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "one", command: "still running", startedAt: Date.now() } } });
    const { container } = await mount();
    expect(screen.getAllByText("still running")).toHaveLength(1);
    const lines = [...container.querySelectorAll<HTMLElement>('.block-line[role="button"]')];
    expect(lines.filter((line) => line.tabIndex === 0)).toHaveLength(1);
    lines[0]!.focus();
    fireEvent.keyDown(lines[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(lines[1]);
    expect(useWorkspace.getState().historyBlockId).toBe("second");
    fireEvent.keyDown(lines[1]!, { key: "End" });
    expect(document.activeElement).toBe(lines[2]);
    expect(lines.filter((line) => line.tabIndex === 0)).toHaveLength(1);
  });

  it("keeps only one inline detail open while moving between session Panels", async () => {
    useWorkspace.setState({ inspectorOpen: false });
    const { container } = await mount();
    const lines = [...container.querySelectorAll<HTMLElement>('.block-line[role="button"]')];
    fireEvent.click(lines[0]!);
    await waitFor(() => expect(container.querySelectorAll(".block-row-open")).toHaveLength(1));
    fireEvent.click(lines[1]!);
    await waitFor(() => expect(container.querySelectorAll(".block-row-open")).toHaveLength(1));
    expect(container.querySelector(".block-row-open")?.textContent).toContain("second");
  });

  it("keeps both prompt components inside a Panel when the view switch changes", async () => {
    const { container } = await mount();
    // No tab of its own: the palette's "Prompt history" row is the route, and this is it.
    act(() => useWorkspace.getState().showHistory("prompts"));
    const panel = container.querySelector(".history-prompts.glow-panel");
    expect(panel).toBeTruthy();
    expect(panel?.querySelector('[data-testid="prompts-about"]')).toBeTruthy();
    expect(panel?.textContent).toContain("A shell records what you typed");
    expect(container.querySelector(".history-controls")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Commands" }));
    expect(screen.getByLabelText("Search history")).toBeTruthy();
  });

  it("leaves the running group visible when a page filter leaves no finished rows", async () => {
    useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "one", command: "still running", startedAt: Date.now() } } });
    const { container } = await mount();
    fireEvent.click(screen.getByRole("button", { name: "Noted 0" }));
    expect(screen.getByText("still running")).toBeTruthy();
    expect(container.querySelector(".glow-empty-absent")).toBeNull();
    act(() => useWorkspace.setState({ runningBlocks: {} }));
    expect(screen.getByText("No Blocks match this filter.")).toBeTruthy();
  });

  it("hides the host Select's tile, which no host in this list has a colour for", async () => {
    // Every row `useHistory.ts` hands the Select the same blank `initial` and the same
    // `--tervin-line` `colour` (see `hostGroups`), so the tile would draw an identical
    // swatch behind every option. `history.css` conceals it by class name; querying that
    // exact name, rather than asserting an absence, is what makes a rename inside Glow
    // fail here instead of quietly bringing the swatch back.
    const { container } = await mount();
    const tile = container.querySelector<HTMLElement>(".history-controls .glow-select-tile");
    expect(tile, "the Select's tile changed name or moved, and history.css's rule may no longer match").toBeTruthy();
    expect(getComputedStyle(tile!).display).toBe("none");
  });
});
