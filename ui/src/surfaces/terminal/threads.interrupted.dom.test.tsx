/**
 * @vitest-environment jsdom
 *
 * A Thread the restart cut off, on the Threads column rather than gone from it.
 *
 * Moved from `components/agentdeck.interrupted.dom.test.tsx` with the list, and every
 * claim is the one it was. The column is beside the well, so nothing here switches
 * surface to reach it.
 *
 * Finding #12: *"previous uncompleted threads did not survive the restart"*. They cannot
 * — a Thread holds a live agent process launched as a child of the window, and the
 * daemon that keeps pseudo-terminals alive does not cover it — and spec 37.4 asks for
 * that to be established before anything is built rather than assumed either way. It
 * was. So what is fixed is not the losing; it is the *silence*, which is the same
 * failure `pane://supervisor-lost` already avoids for a pane.
 *
 * `../../lib/session.threads.test.ts` holds which Threads are recorded. This is the half
 * only a rendered column can say: that the row is there, that it says it was cut off
 * rather than that it failed, and that a Thread which really did fail still reads as
 * having failed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import { useWorkspace, type ThreadView } from "../../lib/store";

function interrupted(id: string, wasDoing: string, cwd: string): ThreadView {
  return {
    id,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the migration",
    // `failed` is the vocabulary's terminal state and what the Deck groups on; the
    // reason is what distinguishes this from a Thread that failed on its own account,
    // and it lives on the view rather than in a new state name.
    state: "failed",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    interruptedByRestart: { wasDoing, cwd },
  };
}

function reallyFailed(id: string): ThreadView {
  return {
    id,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "port the linter config",
    state: "failed",
    events: [
      {
        id: "e1",
        thread_id: id,
        ts: "2026-08-24T09:00:00Z",
        summary: "the runtime exited with status 1",
        payload: { type: "thread.failed", reason: "exit 1" },
      },
    ] as never,
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  };
}

function rowText(container: HTMLElement, testid: string): string | null {
  return container.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  resetWorkspace();
  // Closed by default since spec 048 (T054); these claims are about the column itself.
  useWorkspace.setState({ threadsColumnOpen: true });
  setWindowWidth(1400);
});

afterEach(() => {
  cleanup();
});

describe("a Thread that did not survive a restart", () => {
  it("is on the column rather than missing from it", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { thr_cut: interrupted("thr_cut", "waiting_for_permission", "/repo") },
        surface: "terminal",
      });
    });

    // The row exists at all, which is the whole finding: it used to be gone with no
    // trace that anything had been running.
    expect(container.querySelector('[data-testid="threads-interrupted"]')).not.toBeNull();
  });

  it("says it was cut off, and what it was doing when it was", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { thr_cut: interrupted("thr_cut", "waiting_for_permission", "/repo") },
        surface: "terminal",
      });
    });

    const line = rowText(container, "threads-interrupted") ?? "";
    // "did not survive the restart" and not "failed": it did not fail, and the
    // difference tells a reader whether to look for a mistake or simply start again.
    expect(line).toContain("did not survive the restart");
    // The state it was in is the one thing a restarted window cannot ask anybody about,
    // so it is carried verbatim — and a Thread that was waiting on a person is the worst
    // one to lose quietly, because something was asked and the answer went with it.
    expect(line).toContain("waiting for permission");
  });

  it("explains itself in full where there is room for the sentence", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { thr_cut: interrupted("thr_cut", "editing", "/repo/crates/parser") },
        surface: "terminal",
      });
    });

    const title =
      container
        .querySelector('[data-testid="threads-interrupted"]')
        ?.getAttribute("title") ?? "";
    // Why, not just what: a reader who does not know that a Thread is a child process
    // has no way to tell this from a bug.
    expect(title).toContain("child of the window that closed");
    expect(title).toContain("nothing was left to re-attach to");
    // And where it was working, which is what decides whether to start it again.
    expect(title).toContain("/repo/crates/parser");
  });

  it("leaves a Thread that really failed reading as one that failed", async () => {
    // The row above must not be applied to every terminal Thread, or a genuine failure
    // starts reading as a restart artefact and stops being looked into.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { thr_bad: reallyFailed("thr_bad") },
        surface: "terminal",
      });
    });

    expect(container.querySelector('[data-testid="threads-interrupted"]')).toBeNull();
    expect(container.textContent).toContain("the runtime exited with status 1");
  });

  it("groups with the other things that ended, not with the ones still going", async () => {
    // A cut-off Thread is not working and nobody is waiting on it. Putting it anywhere
    // but the ended group would make the top bar's "n agents working" count a process
    // that is not running.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { thr_cut: interrupted("thr_cut", "running", "/repo") },
        surface: "terminal",
      });
    });

    expect(rowText(container, "threads-state")).toContain("failed");
  });
});
