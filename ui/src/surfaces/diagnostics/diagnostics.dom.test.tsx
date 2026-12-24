/**
 * @vitest-environment jsdom
 *
 * What Diagnostics says about Tervin itself (spec 048, T081): who holds the panes, the file
 * index, the tool versions and the background work, and that reading an error here answers
 * the sidebar's problem row.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ProblemRow } from "../../shell/ProblemRow";
import { DebugSurface } from "./DebugSurface";

let answers: Record<string, unknown>;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  answers = {
    blocks_query: [],
    path_index_status: { root: "/proj", files: 1204, directories: 87, truncated: true, duration_ms: 41 },
    toolchain: {
      node: { state: "version", text: "v22.11.0", note: "from the login shell" },
      pnpm: { state: "unknown", reason: "The login shell did not answer within 2s." },
    },
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string) =>
      command in answers ? Promise.resolve(answers[command]) : Promise.reject(new Error(`unstubbed command: ${command}`)),
  };
  useWorkspace.setState({
    surface: "terminal", logLines: [], logAppended: 0, unseenLogErrors: 0, panes: {},
    blockDiagnostics: {}, environment: null, tasks: [],
  });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

function supervise(supervisor: api.SupervisorStatus) {
  useWorkspace.setState({ environment: { supervisor } as unknown as api.ShellEnvironment });
}

describe("Diagnostics", () => {
  it("diagnostics_says_the_daemon_is_connected_owned_or_lost_in_words", async () => {
    // Connected once the daemon answered this window's own question (spec 016 E7).
    answers.daemon_status = { kind: "daemon", socket: "/tmp/tervin.sock", reachable: true, panes: [], error: null };
    supervise({ kind: "daemon", socket: "/tmp/tervin.sock", reason: null, lost: null });
    render(<DebugSurface />);
    const card = () => within(screen.getByTestId("diagnostics-daemon"));
    await waitFor(() => expect(card().getByText("Connected")).toBeTruthy());
    expect(screen.getByTestId("diagnostics-daemon").textContent).toContain("/tmp/tervin.sock");

    act(() => supervise({ kind: "window", socket: null, reason: "no daemon was running", lost: null }));
    expect(card().getByText("Owned by this window")).toBeTruthy();
    expect(screen.getByTestId("diagnostics-daemon").textContent).toContain("no daemon was running");

    // Lost is read before the kind, which stays `daemon` after the connection goes.
    act(() => supervise({ kind: "daemon", socket: "/tmp/tervin.sock", reason: null, lost: "the socket closed" }));
    const said = screen.getByTestId("diagnostics-daemon").textContent ?? "";
    expect(card().getByText("Lost")).toBeTruthy();
    expect(said).toContain("the socket closed");
    expect(said).not.toContain("Connected");
    // A lost connection is never an exit: nothing was observed to stop.
    expect(said).not.toMatch(/exited|stopped|ended|crashed/i);
    expect(said).toMatch(/does not know whether/);
  });

  it("names_the_index_the_tools_and_the_background_work_from_their_own_reads", async () => {
    useWorkspace.setState({
      tasks: [
        { id: "t1", kind: "index", title: "Indexing proj", state: "running", started_at: "2026-11-15T09:00:00Z", progress: { done: 3120, unit: "files" } },
        { id: "t2", kind: "prune", title: "Pruning history", state: "succeeded", started_at: "2026-11-15T08:00:00Z", ended_at: "2026-11-15T08:00:01Z" },
      ] as unknown as api.BackgroundTask[],
    });
    render(<DebugSurface />);
    await waitFor(() => expect(screen.getByTestId("diagnostics-index").textContent).toContain("1204 files"));
    expect(screen.getByTestId("diagnostics-index").textContent).toContain("stopped at its limit");
    await waitFor(() => expect(screen.getByTestId("diagnostics-tools").textContent).toContain("v22.11.0"));
    // Tervin could not ask, which is not the same sentence as "not installed".
    expect(within(screen.getByTestId("diagnostics-tools")).getByText("Could not check")).toBeTruthy();
    expect(screen.getByTestId("diagnostics-tools").textContent).not.toContain("Not found");
    // A count of what is running and no total, and the source's own count beside its task.
    expect(screen.getByTestId("diagnostics-tasks-running").textContent).toBe("1 running");
    expect(screen.getByTestId("diagnostics-tasks").textContent).not.toMatch(/\bof\b/);
    expect(screen.getByTestId("diagnostics-tasks").textContent).toContain("3,120 files");
    expect(screen.getByTestId("diagnostics-tasks").querySelector('[role="progressbar"], progress')).toBeNull();
  });

  it("a_log_error_seen_here_clears_the_problem_row", async () => {
    function Window() {
      const surface = useWorkspace((s) => s.surface);
      return (
        <>
          <ProblemRow rail={false} />
          {surface === "diagnostics" && <DebugSurface />}
        </>
      );
    }
    render(<Window />);
    expect(screen.queryByTestId("problem-row")).toBeNull();

    act(() => useWorkspace.getState().noteLogLine({
      at: "2026-11-15T09:00:00Z", source: "pty", severity: "error", text: "pty read failed", raw: null,
    }));
    const row = screen.getByTestId("problem-row");
    expect(row.textContent).toMatch(/error/i);

    // The row goes to Diagnostics, where the line is drawn, and having seen it answers it.
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId("debug-surface").textContent).toContain("pty read failed"));
    expect(screen.queryByTestId("problem-row")).toBeNull();

    // An error that arrives while Diagnostics is on screen has been shown, not missed.
    act(() => useWorkspace.getState().noteLogLine({
      at: "2026-11-15T09:00:01Z", source: "pty", severity: "error", text: "second failure", raw: null,
    }));
    expect(screen.queryByTestId("problem-row")).toBeNull();
  });
});
