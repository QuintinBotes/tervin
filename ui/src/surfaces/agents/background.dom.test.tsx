/**
 * @vitest-environment jsdom
 *
 * Background work on the Agents surface and in the status bar, and the absence where
 * nothing was counted.
 *
 * Spec 16.5's exit criterion is one sentence with a refusal in it: *a running workflow
 * appears as a task with progress, and a task that reports no progress shows none
 * rather than a fake bar*. The first half is easy to get right and easy to test. The
 * second half is the one that decays — a bar, a spinner or an animated ellipsis is what
 * every interface reaches for when it has nothing to say about how far through
 * something is, and each of them reads as a claim about the end of the work. Neither
 * producer Tervin has can make that claim: a directory walk does not know how many
 * files it will find until it has found them, and `DELETE FROM events WHERE ts < ?`
 * reports rows removed. So the assertion here is about an element that must not exist.
 *
 * The whole app is mounted rather than the section alone, because the two halves of the
 * criterion are on two different surfaces, the Agents surface's background section and the
 * status bar's task slot, and asserting them from one store update is what makes them one
 * fact rather than two that happen to agree today. `app.harness` explains what stands
 * behind the IPC boundary here, which is nothing; none of these claims cross it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { AgentsSurface } from "./AgentsSurface";

/** A task as the host reports one, with every field overridable. */
function task(over: Partial<api.BackgroundTask> = {}): api.BackgroundTask {
  return {
    id: `tsk_${Math.random().toString(36).slice(2)}`,
    kind: "project_index",
    title: "Index /Users/dev/proj",
    state: "running",
    started_at: new Date().toISOString(),
    ...over,
  };
}

/** The rows the Background section drew. */
function taskRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-testid="deck-task"]'));
}

/** One row, by the title it carries. The section may hold several. */
function rowTitled(title: string): HTMLElement {
  const row = taskRows().find(
    (r) => r.querySelector('[data-testid="deck-task-title"]')?.textContent === title,
  );
  if (!row) throw new Error(`no task row titled "${title}" in the background section`);
  return row;
}

/** What one cell of a row says, or null where the cell was not drawn at all. */
function cell(row: HTMLElement, testid: string): string | null {
  return row.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

/**
 * What the status bar's task field says, or null while it is absent.
 *
 * The band is drawn under the terminal well and nowhere else, so a test that has walked to
 * the Agents surface to read these rows has to come back before reading this. That is the
 * shape of the change rather than an inconvenience: the field used to be on a rail along
 * the bottom of the window and was on screen from everywhere, which is what made three of
 * its neighbours claims about a pane nobody was looking at.
 */
function barTasks(): string | null {
  return document.querySelector('[data-testid="bar-tasks"]')?.textContent ?? null;
}

/** Put the terminal in front, which is where the status bar is drawn. */
function onTerminal(): void {
  act(() => useWorkspace.getState().setSurface("terminal"));
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that the Agents surface keeps both its columns; a narrow window puts
  // the agents behind a button, which is 15.8's subject rather than this one's.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("background work at the foot of the Agents surface", () => {
  it("renders_the_count_a_task_reported_and_the_unit_it_counted_in", async () => {
    await mountApp();
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({
        tasks: [
          task({
            title: "Index /Users/dev/proj",
            state: "succeeded",
            ended_at: new Date().toISOString(),
            progress: { done: 1204, unit: "files" },
          }),
        ],
      });
    });

    // Agents is fetched when it is opened, so its background rows follow the empty fallback.
    await waitFor(() =>
      expect(document.querySelector('[data-testid="deck-group-background"]')?.textContent).toBe(
        "Background · 1",
      ),
    );
    const row = rowTitled("Index /Users/dev/proj");
    expect(cell(row, "deck-task-state")).toBe("succeeded");
    // The source's own number and the source's own word for what it counted. Written
    // with the grouping the rest of the interface uses for counts, and asserted through
    // the same call rather than against a literal, so this is a claim about the count
    // rather than about the machine's locale.
    expect(cell(row, "deck-task-progress")).toBe(`${(1204).toLocaleString()} files`);
  });

  it("draws_no_progress_element_at_all_for_a_task_that_reported_no_count", async () => {
    // The refusal. A running walk has counted nothing — it cannot be asked partway —
    // so the row says it is running and how long for, and nothing else. Not a zero, not
    // a dash, not an empty cell holding the space open, and above all not a bar or a
    // spinner over work whose end nobody can predict.
    await mountApp();
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({
        tasks: [task({ title: "Index /Users/dev/proj", state: "running" })],
      });
    });

    const row = rowTitled("Index /Users/dev/proj");
    expect(cell(row, "deck-task-progress")).toBeNull();
    expect(row.querySelector('[data-testid="deck-task-progress"]')).toBeNull();
    // Nothing else in the row draws progress either, under any of the names the
    // platform has for one.
    expect(row.querySelector("progress")).toBeNull();
    expect(row.querySelector('[role="progressbar"]')).toBeNull();
    expect(row.textContent).not.toContain("%");

    // What it does say: the state, and how long it has been going.
    expect(cell(row, "deck-task-state")).toBe("running");
    expect(cell(row, "deck-task-elapsed")).toMatch(/^\d+s$/);
  });

  it("names_a_failure_s_reason_beside_it_rather_than_only_that_it_failed", async () => {
    // The row that is worth finding: `FileIndex::rebuild` reports no error for a root
    // that is gone, so this sentence is the only place the consequence — that `@path`
    // completion will now find nothing — is ever written down.
    await mountApp();
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({
        tasks: [
          task({
            title: "Index /Users/dev/gone",
            state: "failed",
            ended_at: new Date().toISOString(),
            detail:
              "/Users/dev/gone is not a directory. The file index is now empty, so path completion and file search will find nothing.",
          }),
        ],
      });
    });

    const row = rowTitled("Index /Users/dev/gone");
    expect(cell(row, "deck-task-state")).toBe("failed");
    expect(row.textContent).toContain("path completion and file search will find nothing");
    // A failure counted nothing, and `0 files` would read as a walk over an empty
    // project rather than as the absence of one.
    expect(cell(row, "deck-task-progress")).toBeNull();
  });

  it("lists_background_work_in_a_workspace_that_has_no_threads_in_it", async () => {
    // The empty line is about Threads and is still true; the group below it is about
    // work that is actually happening. A surface that showed only the first would hide
    // the only thing going on.
    await mountApp();
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.setState({
        threads: {},
        threadsLoaded: "loaded",
        tasks: [task({ title: "Prune agent history" })],
      });
    });

    // The surface's history read has to have answered: "none" and "not read yet" are
    // different sentences now, and only the first is the one this asserts.
    expect(document.body.textContent).toContain("No agent Threads yet");
    expect(taskRows()).toHaveLength(1);
  });

  it("counts_the_seconds_up_while_a_task_is_still_running", async () => {
    // The elapsed time is the only thing a task with no count has to show, so a clock
    // that never moved would be worse than no clock: it would read as a task that had
    // stopped without anything saying so.
    //
    // The section is mounted on its own here, and only here, because this is the one
    // claim that needs the clock under the test's control — `mountApp` waits on real
    // timers for startup, which fake ones would hold for ever. Everything the row draws
    // is the real component's; only the passage of time is supplied.
    //
    // The surface on its own rather than through `mountApp`: a task is not an agent, and
    // under a heading that says agent it read as one, so these rows are their own section
    // at the foot of the Agents surface. The rows and their testids are unchanged, which
    // is why every other claim in this file still reads them through the mounted app.
    //
    // One clock for the surface and not one per section, which is what the last assertion
    // in this test is about: two intervals a second apart inside one column draw two rows
    // that disagree about what "3m 04s" means.
    vi.useFakeTimers();
    try {
      const previews = vi.spyOn(api, "driveList").mockResolvedValue([]);
      useWorkspace.setState({ tasks: [task({ title: "Index /Users/dev/proj" })] });
      const view = render(<AgentsSurface />);
      expect(cell(rowTitled("Index /Users/dev/proj"), "deck-task-elapsed")).toBe("0s");

      act(() => void vi.advanceTimersByTime(3_000));
      expect(cell(rowTitled("Index /Users/dev/proj"), "deck-task-elapsed")).toBe("3s");

      // The elapsed clock ends with the work. The separate preview poll must still
      // notice a window opened from the palette while the surface stays mounted.
      act(() =>
        useWorkspace.setState({
          tasks: [
            task({
              title: "Index /Users/dev/proj",
              state: "succeeded",
              progress: { done: 12, unit: "files" },
            }),
          ],
        }),
      );
      expect(vi.getTimerCount()).toBe(1);
      previews.mockClear();
      await act(async () => vi.advanceTimersByTimeAsync(3_000));
      expect(previews).toHaveBeenCalledOnce();
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws_no_background_heading_in_a_session_that_has_done_none", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setSurface("agents"));

    expect(document.querySelector('[data-testid="deck-group-background"]')).toBeNull();
    expect(taskRows()).toHaveLength(0);
  });
});

describe("the rail's task slot", () => {
  it("says_nothing_at_all_while_no_background_work_is_running", async () => {
    // Absent rather than "0 tasks", and absent for a task that has *finished* too: the
    // band is what is happening now, and a record of what happened belongs on Agents,
    // which keeps it.
    await mountApp();
    expect(barTasks()).toBeNull();

    act(() =>
      useWorkspace.setState({
        tasks: [
          task({
            state: "succeeded",
            ended_at: new Date().toISOString(),
            progress: { done: 1204, unit: "files" },
          }),
        ],
      }),
    );
    expect(barTasks()).toBeNull();
  });

  it("names_the_running_task_when_there_is_one_and_counts_them_when_there_are_more", async () => {
    await mountApp();
    act(() =>
      useWorkspace.setState({ tasks: [task({ title: "Index /Users/dev/proj" })] }),
    );
    // Named, not counted: "1 task" says only that something is happening, where the
    // title says what.
    expect(barTasks()).toBe("Index /Users/dev/proj");

    act(() =>
      useWorkspace.setState({
        tasks: [
          task({ title: "Index /Users/dev/proj" }),
          task({ title: "Prune agent history older than 30 days", kind: "history_retention" }),
        ],
      }),
    );
    // Two titles would push the agent counts off the end of a one-line rail, so the
    // count is what is drawn and the tooltip carries both names.
    expect(barTasks()).toBe("2 background tasks");
    expect(
      document.querySelector('[data-testid="bar-tasks"]')?.getAttribute("title"),
    ).toContain("Prune agent history older than 30 days");
  });

  it("moves_the_rail_and_the_deck_together_when_one_task_finishes", async () => {
    // One update of the kind the host actually sends: `task://changed` carries the whole
    // task again, with the count it ended up with. The rail drops the work because it is
    // no longer happening; the surface keeps the row and gains the number; and it is the
    // same row rather than a second one, which is the failure that would otherwise leave
    // a task on Agents saying "running" for the rest of the session.
    await mountApp();
    const started = task({ title: "Index /Users/dev/proj" });
    act(() => {
      useWorkspace.getState().setSurface("agents");
      useWorkspace.getState().noteTaskChanged(started);
    });

    // The task's row, on the surface that draws it, and the band's field, on the surface
    // that draws that. Two surfaces for one claim is what the band moving under the
    // terminal well costs, and it is the honest reading of "together": one store update,
    // two renderings, neither of them cached.
    expect(taskRows()).toHaveLength(1);
    onTerminal();
    expect(barTasks()).toBe("Index /Users/dev/proj");
    act(() => useWorkspace.getState().setSurface("agents"));
    expect(cell(rowTitled("Index /Users/dev/proj"), "deck-task-progress")).toBeNull();

    act(() =>
      useWorkspace.getState().noteTaskChanged({
        ...started,
        state: "succeeded",
        ended_at: new Date().toISOString(),
        progress: { done: 1204, unit: "files" },
      }),
    );

    expect(barTasks()).toBeNull();
    expect(taskRows()).toHaveLength(1);
    const row = rowTitled("Index /Users/dev/proj");
    expect(cell(row, "deck-task-state")).toBe("succeeded");
    expect(cell(row, "deck-task-progress")).toBe(`${(1204).toLocaleString()} files`);
    // And the clock stops rather than going on counting a task that has ended.
    expect(cell(row, "deck-task-elapsed")).toBeNull();
  });

  it("reports_a_count_in_the_rail_where_a_running_task_has_one", async () => {
    // Neither producer Tervin has counts before it finishes, so this case does not occur
    // today and the slot draws no number. `TaskProgress` can carry one on a running task
    // — `subagent.progress` has the same shape — and the rail reports it where it is
    // there rather than waiting for the end. What it never does is invent one.
    await mountApp();
    act(() =>
      useWorkspace.setState({
        tasks: [task({ title: "Index /Users/dev/proj", progress: { done: 812, unit: "files" } })],
      }),
    );

    expect(barTasks()).toBe(`Index /Users/dev/proj · ${(812).toLocaleString()} files`);
  });

  it("holds_the_counting_field_still_while_the_number_in_it_climbs", async () => {
    // The one number in this band that changes while it is being read: an index walk
    // redraws it several times a second. Proportional figures are different widths, so
    // without tabular the phrase shifts sideways on every tick and the fields beside it
    // move with it, which reads as the band being unstable rather than as a count going
    // up. docs/DESIGN.md asks for tabular figures on any number that updates in place.
    //
    // On the field itself since spec 048's phase 3 removed the status bar it was declared
    // on: the count sits at the right end of the terminal's tab band now, alone.
    await mountApp();
    act(() =>
      useWorkspace.setState({
        tasks: [task({ title: "Index /Users/dev/proj", progress: { done: 11, unit: "files" } })],
      }),
    );

    const field = document.querySelector<HTMLElement>('[data-testid="bar-tasks"]')!;
    expect(field.textContent).toBe("Index /Users/dev/proj · 11 files");
    // The `tabular-nums` utility since spec 048's phase 7 redrew the field; it was inline.
    expect(field.className.split(/\s+/)).toContain("tabular-nums");
  });
});

describe("where the workspace gets its tasks from", () => {
  /** Handlers `App` registered, so a backend event can actually be delivered. */
  let listeners: Map<string, Set<(payload: unknown) => void>>;

  /**
   * The two ends of the boundary, and both are needed for one claim.
   *
   * The startup read is not redundant with the live feed and cannot be dropped in
   * favour of it: both task producers run inside `AppState::new`, before Tauri has a
   * handle, so the index walk and the retention prune are over before anything can
   * subscribe. Announced work arrives on the feed; work that already happened arrives
   * only here.
   */
  function backend(startup: api.BackgroundTask[]): void {
    listeners = new Map();
    vi.spyOn(api, "on").mockImplementation((event, handler) => {
      const set = listeners.get(event) ?? new Set();
      set.add(handler as (payload: unknown) => void);
      listeners.set(event, set);
      return Promise.resolve(() => {
        set.delete(handler as (payload: unknown) => void);
      });
    });
    vi.spyOn(api, "tasksList").mockResolvedValue(startup);
  }

  async function emit(event: string, payload: unknown): Promise<void> {
    await act(async () => {
      for (const handler of listeners.get(event) ?? []) handler(payload);
    });
  }

  it("shows_the_index_walk_that_finished_before_there_was_a_window_to_announce_to", async () => {
    const walk = task({
      title: "Index /Users/dev/proj",
      state: "succeeded",
      ended_at: new Date().toISOString(),
      progress: { done: 1204, unit: "files" },
    });
    backend([walk]);

    await mountApp();
    act(() => useWorkspace.getState().setSurface("agents"));

    const row = rowTitled("Index /Users/dev/proj");
    expect(cell(row, "deck-task-state")).toBe("succeeded");
    expect(cell(row, "deck-task-progress")).toBe(`${(1204).toLocaleString()} files`);
    // Finished before anyone could see it start, so the band says nothing: it is not
    // happening now. Read on the terminal, which is where the band is drawn, and then back
    // to the agents.
    onTerminal();
    expect(barTasks()).toBeNull();
    act(() => useWorkspace.getState().setSurface("agents"));

    // And work started afterwards — a Rebuild in Settings — arrives on the feed rather
    // than waiting for another read.
    await emit(api.TASK_EVENT, task({ title: "Index /Users/dev/proj again" }));

    expect(taskRows()).toHaveLength(2);
    onTerminal();
    expect(barTasks()).toBe("Index /Users/dev/proj again");
  });

  it("listens_on_the_event_name_the_host_actually_emits", async () => {
    // The test above proves the workspace listens to whatever `api.TASK_EVENT` says.
    // This is the other half, and it is the half that cannot be caught at runtime: a
    // name that disagrees with the host's subscribes successfully, receives nothing
    // for ever, and looks exactly like a session with no background work in it.
    //
    // Read out of the Rust source in the same static-check idiom as
    // `lib/ipc.registered.test.ts`, because the constant is a fact about two files and
    // nothing crosses between them.
    const { existsSync, readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    // Walked up from the working directory rather than resolved from `import.meta.url`,
    // which under jsdom is an `http://` URL served by Vite and has no path on disk in
    // it. The walk stops at the first directory holding the file and throws otherwise,
    // so a move is a failure with a reason rather than a test that reads nothing.
    const found = (() => {
      let dir = process.cwd();
      for (let up = 0; up < 4; up++) {
        const path = join(dir, "crates", "tervin-app", "src", "tasks.rs");
        if (existsSync(path)) return path;
        dir = dirname(dir);
      }
      throw new Error(`tasks.rs is not above ${process.cwd()} — the scan is broken`);
    })();
    const declared = readFileSync(found, "utf8").match(/TASK_EVENT:\s*&str\s*=\s*"([^"]+)"/);

    expect(declared, "no TASK_EVENT constant found in tasks.rs — the scan is broken").toBeTruthy();
    expect(api.TASK_EVENT).toBe(declared![1]);
  });
});
