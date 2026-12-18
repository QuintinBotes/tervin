/**
 * @vitest-environment jsdom
 *
 * The Graph surface (spec 010 T069): a place under More, the agent graph at full width over
 * the timeline that replays it, and the routes that reach it.
 *
 * `agentgraph.dom.test.tsx` holds what the Agents view draws, moved from the dock. These are
 * the claims about the surface around it: where it is in the frame, what it opens on, what it
 * keeps when left, and that it is reached from the one list rather than a copy of it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { SURFACES } from "../../App";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import { keymapFor } from "../../lib/keymap";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { Shell } from "../../shell/Shell";
import { GraphSurface } from "./GraphSurface";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [
      { id: "e1", ts: "2026-01-01T00:00:00Z", summary: "", payload: { type: "thread.started" } },
    ] as unknown as api.TervinEvent[],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("where the Graph surface is", () => {
  it("the_graph_surface_is_a_place_under_more_and_not_a_row_of_the_sidebar", () => {
    vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: "Quintin Botes", email: null });
    render(
      <Shell keymap={keymapFor({}, [])}>
        <p>whatever is up</p>
      </Shell>,
    );
    const nav = screen.getByRole("navigation", { name: "Places" });

    // The four places and their digits do not move: ⌘5 to ⌘0 reach the program in the pane.
    expect(
      within(nav).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Terminal", "Board", "Agents", "Review", "Search⌘K", "More"]);
    const keys = keymapFor({}, []);
    expect(
      ["terminal", "board", "agents", "review"].map((id) => keys.keysFor(`surface.${id}`)?.slice(-1)),
    ).toEqual(["1", "2", "3", "4"]);
    expect(keys.keysFor("surface.graph"), "More's members have no default chord").toBeNull();
    expect(SURFACES.find((surface) => surface.id === "graph")).toEqual({
      id: "graph",
      label: "Graph",
      primary: false,
    });

    act(() => fireEvent.click(within(nav).getByRole("button", { name: /^More/ })));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByTestId("more-place").map((item) => item.textContent)).toEqual([
      "History",
      "Graph",
      "Usage",
      "Diagnostics",
      "Settings⌘,",
    ]);
    act(() => fireEvent.click(within(menu).getByText("Graph")));
    expect(useWorkspace.getState().surface).toBe("graph");
  });

  it("the_palette_offers_graph_as_a_place_from_the_one_list", async () => {
    const view = await mountApp();
    act(() => useWorkspace.getState().setPalette(true));
    const dialog = view.getByTestId("palette-dialog");
    const goTo = within(dialog)
      .getAllByRole("group")
      .find((group) => group.getAttribute("aria-label") === "Go to")!;
    const rows = within(goTo).getAllByTestId("palette-result");
    const label = (row: HTMLElement) => row.querySelectorAll("span")[1]!.textContent ?? "";
    expect(rows.map(label)).toEqual([
      "Terminal",
      "Board",
      "Agents",
      "Review",
      "History: commands, runs, and decisions",
      "Graph",
      "Usage",
      "Diagnostics",
      "Settings",
    ]);

    // The palette runs the row under the pointer, which is the one the pointer last entered.
    const graph = rows.find((row) => label(row) === "Graph")!;
    act(() => fireEvent.mouseEnter(graph));
    act(() => fireEvent.click(graph));
    expect(useWorkspace.getState().surface).toBe("graph");
    await waitFor(() => expect(view.getByTestId("graph-surface")).toBeTruthy());
  });
});

describe("what the Graph surface draws", () => {
  it("the_graph_surface_opens_on_the_agents_view_with_the_graph_over_the_timeline_at_full_width", () => {
    useWorkspace.setState({ surface: "graph", threads: { thr_one: thread() } });
    expect(useWorkspace.getState().graphView).toBe("agents");
    const view = render(<GraphSurface />);

    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Graph");
    // The view's head, its flag row (this Thread has said nothing since New Year's Day, so it
    // is stalled), its legend row, the graph, then the track, in one box that fills the
    // surface: no width is written on it, where the preview's is 360px.
    const body = view.getByTestId("graph-body");
    expect([...body.children].map((box) => box.getAttribute("data-slot") ?? box.getAttribute("data-testid"))).toEqual([
      "graph-head",
      "graph-alerts",
      "graph-legend",
      "graph-panel",
      "dock-track",
    ]);
    expect(body.lastElementChild!.querySelector('[data-slot="timeline"]')).toBeTruthy();
    expect(body.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(1);
    for (const box of [view.getByTestId("graph-surface"), body]) {
      expect(box.style.width).toBe("");
      expect(box.className).toContain("flex-1");
    }
  });

  it("the_switch_offers_agents_and_code_and_keeps_the_timeline_under_both", async () => {
    // Spec 053 T009: Code joins the one list of views, so the header carries a switch of two.
    vi.spyOn(api, "fsListDir").mockResolvedValue([]);
    const view = render(<GraphSurface />);
    const header = view.getByRole("banner");
    const group = within(header).getByRole("group", { name: "What the Graph shows" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Agents", "Code"]);

    const track = () => view.getByTestId("graph-body").lastElementChild!;
    expect(track().getAttribute("data-slot")).toBe("dock-track");
    act(() => fireEvent.click(within(group).getByRole("button", { name: "Code" })));
    expect(useWorkspace.getState().graphView).toBe("code");
    await waitFor(() => expect(view.getByTestId("code-offer")).toBeTruthy());
    // The same track, still last and still the surface's, under the other view.
    expect(track().getAttribute("data-slot")).toBe("dock-track");
    expect(track().querySelector('[data-slot="timeline"]')).toBeTruthy();
    expect(view.container.querySelector('[data-slot="graph-head"]')).toBeNull();

    act(() => fireEvent.click(within(group).getByRole("button", { name: "Agents" })));
    expect(useWorkspace.getState().graphView).toBe("agents");
    expect(view.container.querySelector('[data-slot="graph-head"]')).toBeTruthy();
  });

  it("leaving_the_surface_and_coming_back_keeps_the_maps_read_and_runs_nothing_again", async () => {
    const root = "/Users/q/Projects/tervin";
    useWorkspace.setState({ environment: { project_root: root, notices: [] } as unknown as api.ShellEnvironment });
    vi.spyOn(api, "fsListDir").mockResolvedValue([
      { name: "Cargo.toml", path: `${root}/Cargo.toml`, is_dir: false, hidden: false, ignored: false, symlink: false },
    ]);
    const read = vi.spyOn(api, "codeMapRead").mockResolvedValue({
      source: "cargo",
      root,
      read_at: "2026-11-16T10:42:13Z",
      origin: { program: "/usr/local/bin/cargo", file: null, version: null, built_at_commit: null, modified_at: null },
      nodes: [{ id: "a", name: "a", dir: "a", kind: "crate", external_dependencies: 0, dev_dependencies: [] }],
      edges: [],
      file_pairs: [],
      cannot_tell: "Cargo knows crates, not modules",
      not_drawn: {},
      truncated: null,
      outside: [],
      notes: [],
    });
    const view = await mountApp();
    act(() => useWorkspace.getState().showGraph("code"));
    const press = await view.findByRole("button", { name: "Read the Cargo workspace" });
    await act(async () => fireEvent.click(press));
    expect(view.container.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(1);

    act(() => useWorkspace.getState().setSurface("board"));
    expect(view.queryByTestId("graph-surface")).toBeNull();
    act(() => useWorkspace.getState().setSurface("graph"));
    await waitFor(() => expect(view.container.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(1));
    expect(useWorkspace.getState().graphView).toBe("code");
    // Coming back draws the map held in the store and asks cargo nothing.
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("leaving_the_graph_surface_and_returning_keeps_the_view_and_opens_live", async () => {
    const view = await mountApp();
    const events = [
      { id: "e1", ts: "2026-01-01T00:00:00Z", summary: "", payload: { type: "thread.started" } },
      { id: "e2", ts: "2026-01-01T00:05:00Z", summary: "", payload: { type: "thread.completed" } },
    ] as unknown as api.TervinEvent[];
    act(() => useWorkspace.setState({ threads: { thr_one: thread({ state: "completed", events }) } }));
    act(() => useWorkspace.getState().showGraph("agents"));
    await waitFor(() => expect(view.getByTestId("graph-surface")).toBeTruthy());
    const track = () => view.container.querySelector('[data-slot="timeline-panel"]')!;
    expect(track().textContent).toContain("Live");

    // Off the present, and then away and back.
    act(() => fireEvent.keyDown(view.getByRole("slider", { name: "Playhead" }), { key: "ArrowLeft" }));
    expect(track().textContent).not.toContain("Live");
    act(() => useWorkspace.getState().setSurface("board"));
    expect(view.queryByTestId("graph-surface")).toBeNull();
    act(() => useWorkspace.getState().setSurface("graph"));
    await waitFor(() => expect(view.getByTestId("graph-surface")).toBeTruthy());

    expect(useWorkspace.getState().graphView).toBe("agents");
    expect(track().textContent).toContain("Live");
  });
});
