/**
 * @vitest-environment jsdom
 *
 * The Terminal's right-hand column since spec 010 T070: a live preview of the agent graph,
 * and one way to the Graph surface where the whole of it is drawn.
 *
 * The dock's head, canvas and timeline moved to the Graph surface with their claims
 * (`surfaces/graph/agentgraph.dom.test.tsx`). What the column still owns is in
 * `terminal.dom.test.tsx`: closed by default, opened from the palette, closed by its chevron.
 * These are what it draws while open.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { keymapFor } from "../../lib/keymap";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { Dock } from "./Dock";

function event(type: string, ts: string): api.TervinEvent {
  return { id: `${type}-${ts}`, ts, summary: type, payload: { type } } as unknown as api.TervinEvent;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [event("thread.started", "2026-01-01T00:00:00Z")],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ surface: "terminal", threads: {}, activeThreadId: null, keybindings: {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("what the preview draws", () => {
  it("the_preview_is_the_threads_view_whatever_view_the_graph_surface_was_left_on", () => {
    // The Agents view's own view is the store's since spec 010 T023, and Trace draws a node
    // per tool call. The preview is one circle per Thread whichever the surface is on.
    const tool = {
      ...event("tool.requested", "2026-01-01T00:00:01Z"),
      payload: { type: "tool.requested", tool_use_id: "t1", tool_name: "Bash", input_summary: "cargo test" },
    } as unknown as api.TervinEvent;
    useWorkspace.setState({
      fleetView: "trace",
      threads: { thr_one: thread({ events: [event("thread.started", "2026-01-01T00:00:00Z"), tool] }) },
    });
    const view = render(<Dock visible />);
    expect(view.getByTestId("dock").querySelectorAll('[data-slot="graph-node"]')).toHaveLength(1);
  });

  it("the_preview_draws_every_thread_live_in_the_threads_view_and_nothing_else", () => {
    useWorkspace.setState({
      threads: {
        // Heard from just now: a Thread silent since New Year's Day is stalled, and a flagged
        // node does not bloom (spec 010 T033).
        thr_one: thread({ events: [event("thread.started", new Date().toISOString())] }),
        thr_two: thread({ id: "thr_two", title: "second", state: "completed" }),
      },
    });
    const view = render(<Dock visible />);
    const dock = view.getByTestId("dock");

    const nodes = [...dock.querySelectorAll('[data-slot="graph-node"]')];
    expect(nodes).toHaveLength(2);
    // Live: the running one is drawn running now, which a playhead in the past would not.
    expect(dock.querySelectorAll('[data-slot="graph-node-body"][data-live]')).toHaveLength(1);
    expect(dock.querySelector('[data-slot="graph-canvas"]')!.getAttribute("aria-label")).toBe(
      "2 Threads, 0 recorded handoffs",
    );
    // No head, no view switch, no timeline, no Reset: the one control is the way out.
    expect(dock.querySelector('[data-slot="graph-head"]')).toBeNull();
    expect(dock.querySelector('[data-slot="graph-controls"]')).toBeNull();
    expect(dock.querySelector('[data-slot="timeline"]')).toBeNull();
    expect([...dock.querySelectorAll("button, [role='switch'], [role='slider']")].map((b) => b.textContent)).toEqual([
      "Open the graph",
    ]);
  });

  it("the_previews_one_control_opens_the_graph_surface_on_the_agents_view", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<Dock visible />);
    fireEvent.click(view.getByRole("button", { name: "Open the graph" }));
    expect(useWorkspace.getState().surface).toBe("graph");
    expect(useWorkspace.getState().graphView).toBe("agents");
  });

  it("a_node_in_the_preview_is_a_picture_and_not_a_control", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<Dock visible />);
    const node = view.container.querySelector('[data-slot="graph-node"]')!;
    expect(node.getAttribute("role")).toBeNull();
    expect(node.getAttribute("tabindex")).toBeNull();
    // A picture has no parts to walk into, so the canvas is one image with one name.
    expect(view.container.querySelector('[data-slot="graph-canvas"]')!.getAttribute("role")).toBe("img");

    fireEvent.click(node);
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().activeThreadId).toBeNull();
  });

  it("the_preview_derives_nothing_and_runs_no_clock_while_the_terminal_is_not_on_screen", () => {
    // The Terminal is never unmounted, so a preview that kept deriving behind the Graph
    // surface would be a second graph nobody can see, computed on every Thread event.
    vi.useFakeTimers();
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<Dock visible={false} />);
    expect(view.container.innerHTML).toBe("");
    expect(vi.getTimerCount()).toBe(0);

    view.rerender(<Dock visible />);
    expect(view.container.querySelectorAll('[data-slot="graph-node"]')).toHaveLength(1);
  });

  it("the_preview_says_no_agents_running_with_none", () => {
    const view = render(<Dock visible />);
    const empty = view.getByTestId("dock").querySelector<HTMLElement>('[data-slot="empty"]')!;
    expect(empty.textContent).toContain("No agents running.");
    // The route is the chord that starts one, read from the binding.
    expect([...empty.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([
      keymapFor({}, []).keysFor("thread.new"),
    ]);
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
  });
});

describe("what the preview does not do", () => {
  it("the_terminal_preview_draws_no_code_map", () => {
    // Spec 053 T009: a map read on the Graph surface stays there. The preview is the agents.
    useWorkspace.setState({
      graphView: "code",
      threads: { thr_one: thread() },
      codeMaps: {
        cargo: {
          source: "cargo",
          root: "/repo",
          read_at: "2026-11-16T10:42:13Z",
          origin: { program: "/usr/local/bin/cargo", file: null, version: null, built_at_commit: null, modified_at: null },
          nodes: [{ id: "core", name: "tervin-core", dir: "crates/tervin-core", kind: "crate", external_dependencies: 0, dev_dependencies: [] }],
          edges: [],
          file_pairs: [],
          cannot_tell: "Cargo knows crates, not modules",
          not_drawn: {},
          truncated: null,
          outside: [],
          notes: [],
        },
      },
      codeMapShown: "cargo",
    });
    const view = render(<Dock visible />);
    const dock = view.getByTestId("dock");
    expect(dock.querySelector('[data-slot="graph-canvas"]')!.getAttribute("aria-label")).toBe(
      "1 Threads, 0 recorded handoffs",
    );
    expect(dock.textContent).not.toContain("tervin-core");
    expect(dock.querySelector('[data-testid="code-offer"]')).toBeNull();
  });

  it("the_preview_neither_pans_nor_zooms_and_fits_one_node_under_the_ceiling", () => {
    // jsdom lays nothing out, so the column is given a size: wide enough that an unclamped
    // fit would blow one circle up to fill it, which is the defect the ceiling closes.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const view = render(<Dock visible />);
    const world = () => view.container.querySelector('[data-slot="graph-world"]')!.getAttribute("transform");
    const before = world();
    expect(before).toContain("scale(1.35)");

    const canvas = view.container.querySelector('[data-slot="graph-canvas"]')!;
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
    fireEvent.pointerMove(window, { clientX: 90, clientY: 50, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 90, clientY: 50, pointerId: 1 });
    fireEvent.wheel(canvas, { deltaY: -100 });
    expect(world()).toBe(before);
    expect(canvas.getAttribute("class")).not.toContain("cursor-grab");
  });
});
