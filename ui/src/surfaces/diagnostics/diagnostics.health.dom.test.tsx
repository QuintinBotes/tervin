/**
 * @vitest-environment jsdom
 *
 * Diagnostics measures what it draws (spec 016 E7): the daemon is Connected only once it
 * answered a pane list, a pane the daemon holds and this window does not is named, and the
 * renderer says it is idle when there is nothing to measure.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { resetFrames } from "../../lib/framesample";
import { useWorkspace } from "../../lib/store";
import { DebugSurface } from "./DebugSurface";

let answers: Record<string, unknown>;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  resetFrames();
  answers = {
    blocks_query: [],
    path_index_status: { root: "/proj", files: 1, directories: 1, truncated: false, duration_ms: 1 },
    toolchain: { node: { state: "unknown", reason: "x" }, pnpm: { state: "unknown", reason: "x" } },
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) =>
      command in answers ? Promise.resolve(answers[command]) : Promise.reject(new Error(`unstubbed command: ${command}`)),
  };
  useWorkspace.setState({
    surface: "diagnostics", logLines: [], logAppended: 0, unseenLogErrors: 0, panes: {},
    blockDiagnostics: {}, tasks: [],
    environment: { supervisor: { kind: "daemon", socket: "/tmp/t.sock", reason: null, lost: null } } as unknown as api.ShellEnvironment,
  });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

const daemon = () => screen.getByTestId("diagnostics-daemon");

describe("Diagnostics health", () => {
  it("connected_only_after_a_reply", async () => {
    let reply!: (status: api.DaemonStatus) => void;
    answers.daemon_status = new Promise((resolve) => { reply = resolve; });
    render(<DebugSurface />);
    expect(daemon().textContent).not.toContain("Connected");
    await act(async () => reply({ kind: "daemon", socket: "/tmp/t.sock", reachable: true, panes: [], error: null }));
    await waitFor(() => expect(within(daemon()).getByText("Connected")).toBeTruthy());
  });

  it("a_failed_round_trip_reads_not_reachable", async () => {
    answers.daemon_status = { kind: "daemon", socket: "/tmp/t.sock", reachable: false, panes: [], error: "The daemon did not answer within 2 seconds." };
    render(<DebugSurface />);
    await waitFor(() => expect(within(daemon()).getByText("Not reachable")).toBeTruthy());
    expect(daemon().textContent).toContain("did not answer within 2 seconds");
    expect(daemon().textContent).not.toContain("Connected");
  });

  it("a_daemon_pane_alive_and_not_attached_here_reads_not_attached_by_this_window", async () => {
    // `b` keeps its id after its connection went, to be reattached: it is not attached now.
    useWorkspace.setState({ panes: {
      a: { id: "a", title: "Shell", backendId: "p1" },
      b: { id: "b", title: "Shell", backendId: "p2", supervisorLost: "the socket closed" },
    } as unknown as Record<string, never> });
    answers.daemon_status = {
      kind: "daemon", socket: "/tmp/t.sock", reachable: true, error: null,
      panes: [{ pane_id: "p1", alive: true }, { pane_id: "p2", alive: true }, { pane_id: "p3", alive: false }, { pane_id: "p4", alive: true }],
    };
    render(<DebugSurface />);
    await waitFor(() => expect(daemon().textContent).toContain("2 panes are alive in the daemon and not attached by this window."));
  });

  it("an_answer_from_before_the_daemon_was_lost_no_longer_says_its_panes_are_alive", async () => {
    const pane = (id: string, more = {}) => ({ id, title: "Shell", backendId: id, ...more });
    const hold = (panes: object) => useWorkspace.setState({ panes: panes as unknown as Record<string, never> });
    hold({ p1: pane("p1"), p2: pane("p2") });
    answers.daemon_status = {
      kind: "daemon", socket: "/tmp/t.sock", reachable: true, error: null,
      panes: [{ pane_id: "p1", alive: true }, { pane_id: "p2", alive: true }],
    };
    render(<DebugSurface />);
    await waitFor(() => expect(within(daemon()).getByText("Connected")).toBeTruthy());

    // The daemon dies: the panes hear of it first, and nothing has been asked again yet.
    let reply!: (status: api.DaemonStatus) => void;
    answers.daemon_status = new Promise((resolve) => { reply = resolve; });
    act(() => hold({ p1: pane("p1", { supervisorLost: "closed" }), p2: pane("p2", { supervisorLost: "closed" }) }));
    expect(daemon().textContent).not.toContain("alive in the daemon");
    expect(daemon().textContent).not.toContain("Connected");
    await act(async () => reply({ kind: "daemon", socket: "/tmp/t.sock", reachable: false, panes: [], error: "refused" }));
    await waitFor(() => expect(within(daemon()).getByText("Not reachable")).toBeTruthy());
  });

  it("with_no_output_the_renderer_reads_idle_nothing_to_measure", async () => {
    answers.daemon_status = { kind: "daemon", socket: "/tmp/t.sock", reachable: true, panes: [], error: null };
    render(<DebugSurface />);
    expect(screen.getByTestId("diagnostics-renderer").textContent).toContain("Idle, nothing to measure.");
  });
});
