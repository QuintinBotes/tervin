/**
 * @vitest-environment jsdom
 *
 * What happens to a command you walk away from.
 *
 * Two claims are made here and they are different in kind. The first is about
 * bookkeeping: `block://started` and `block://finished` name a pane by the id the
 * *backend* generated, and the workspace keys panes by an id the UI made before the
 * shell existed — so the registry is only correct if the translation happens in the one
 * component that holds both. The events are delivered through the real subscription
 * `TerminalPane` registers, so a listener that stopped filtering, or filtered on the
 * wrong id, fails here.
 *
 * The second is about lifetime, and it is the one that makes "background" mean
 * anything. `TerminalPane`'s cleanup closes the PTY; a workspace that mounted only the
 * selected tab therefore killed a running command the moment you looked at something
 * else. These assert that switching tabs and switching surfaces both leave the shell
 * alone, by watching `pty_close` — the call that would have ended it.
 *
 * `pty_spawn` has no Rust behind it here, so it answers in the shape the backend
 * defines; the same arrangement `app.bell.dom.test.tsx` and `app.blocknav.dom.test.tsx`
 * use, and for the same reason. What is *not* covered is the backend half — that a real
 * shell running `sleep 30` produces a `BlockEvent::Started` with no `Finished` behind
 * it. That is Rust, and `crates/tervin-app/tests/blocks_end_to_end.rs` drives it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** Each spawned pane's output callback, keyed by the directory it was spawned in. */
let spawnedIn: string[];
/** Backend pane ids `pty_close` was called with. */
let closed: string[];

/**
 * Stand in for the IPC boundary.
 *
 * `api.on` is recorded rather than ignored, which is the whole point: these tests
 * deliver `block://started` to whatever actually subscribed to it, so the assertions
 * are about Tervin's own handler and not about a call the test made itself. Unsubscribe
 * really unsubscribes, so a pane that has gone away stops answering.
 */
function backend(): void {
  listeners = new Map();
  spawnedIn = [];
  closed = [];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    const key = request.cwd ?? "";
    spawnedIn.push(key);
    return {
      pane_id: `backend-${key}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  vi.spyOn(api, "ptyClose").mockImplementation(async (paneId) => {
    closed.push(paneId);
  });

  // The finish handler re-runs the query. Answered rather than left to reject, so the
  // finished row can be checked where it lands instead of only where it left.
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a pair of frame callbacks, so this drains the timer
 * queue rather than waiting a duration. A ceiling, not an expectation.
 */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until `count` panes have spawned, or fail saying how far it got. */
async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawnedIn.length < count; i++) await settle(1);
  if (spawnedIn.length < count) {
    throw new Error(`only ${spawnedIn.length} of ${count} panes called pty_spawn`);
  }
  // One more round for the `.then` that records the backend's pane id.
  await settle();
}

/** The directory `App`'s own `makePane` gives a fresh pane when nothing is known. */
const FIRST_PANE = ".";
/** A pane opened in a second tab, somewhere else so its spawn is identifiable. */
const SECOND_TAB_PANE = "/second";

/**
 * A `block://started` payload.
 *
 * The full `BlockSummary` the backend emits, because the pane filters on `pane_id` and
 * a narrower object would let a filter that reads the wrong field still pass.
 */
function started(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: "blk_sleep",
    pane_id: `backend-${FIRST_PANE}`,
    thread_id: null,
    command: "sleep 30 && echo done",
    cwd: "/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: null,
    exit_code: null,
    status: "running",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  };
}

/**
 * A `block://finished` payload: the same Block, closed.
 *
 * The whole Block rather than a bare `{ id }`, because that is what `commands.rs` emits
 * and because the workspace reads the status out of it — the marker a background tab is
 * left carrying says how the command went, and a narrower object here would let a handler
 * that never looked pass.
 */
function finished(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return started({ status: "succeeded", exit_code: 0, duration_ms: 30_000, ...over });
}

/** A pane for a second tab, as `makePane` would build one. */
function secondPane(): Pane {
  return {
    id: "pane-second-tab",
    title: "Shell",
    cwd: SECOND_TAB_PANE,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** Open a second tab with a pane in it, and hand back the store's pane id. */
async function secondTab(): Promise<string> {
  const pane = secondPane();
  await act(async () => {
    const store = useWorkspace.getState();
    const tabId = store.addTab();
    store.addPane(pane, tabId);
  });
  await panesReady(2);
  return pane.id;
}

/**
 * Every tab marker in the strip.
 *
 * The marker is a bracketed glyph rather than a coloured dot since the v3 design pass:
 * colour as the only statement of a state is on the instant-reject list and a 5px dot was
 * exactly that. What the two readers below select on is the sentence it carries, which is
 * the same sentence they were already asserting; the shape and the colour are held
 * together in `app.zones.dom.test.tsx`, where the vocabulary is.
 */
function markers(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('[role="tab"] [data-tab-activity]')];
}

/** Tabs whose strip entry is showing the running marker. */
function runningTabs(container: HTMLElement): Element[] {
  return markers(container).filter((el) =>
    (el.getAttribute("title") ?? "").startsWith("Still running:"),
  );
}

/** Tabs carrying a result that has not been looked at. */
function finishedTabs(container: HTMLElement): Element[] {
  return markers(container).filter((el) =>
    (el.getAttribute("title") ?? "").startsWith("Finished ("),
  );
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's events as well as its own.
afterEach(cleanup);

it("what_could_not_be_forgotten_or_kept_of_the_signed_in_window_is_said_at_once", async () => {
  backend();
  await mountApp();
  const left = "Not everything was deleted. Still there: the key.";
  await emit("browser-profile://said", left);
  expect(useWorkspace.getState().notices).toContain(left);
});

describe("a command Tervin has seen start", () => {
  it("is_reported_as_running_against_the_pane_that_saw_it", async () => {
    backend();
    await mountApp();
    await panesReady(1);

    expect(useWorkspace.getState().runningBlocks).toEqual({});

    await emit("block://started", started());

    const running = Object.values(useWorkspace.getState().runningBlocks);
    expect(running).toHaveLength(1);
    expect(running[0]!.command).toBe("sleep 30 && echo done");
    // The store's pane id, not the backend's. Getting this wrong is invisible until
    // something tries to find the pane — which the tab marker does.
    const panes = Object.keys(useWorkspace.getState().panes);
    expect(panes).toContain(running[0]!.paneId);
    expect(running[0]!.paneId).not.toBe(`backend-${FIRST_PANE}`);
  });

  it("stops_being_reported_when_the_finish_arrives", async () => {
    backend();
    await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);

    await emit("block://finished", finished());

    expect(useWorkspace.getState().runningBlocks).toEqual({});
  });

  it("is_not_attributed_to_a_pane_that_did_not_run_it", async () => {
    // The events are broadcast to every pane; each one filters on its own backend id.
    // A pane that answered for someone else's Block would mark the wrong tab.
    backend();
    await mountApp();
    await panesReady(1);

    await emit("block://started", started({ pane_id: "backend-somewhere-else" }));

    expect(useWorkspace.getState().runningBlocks).toEqual({});
  });
});

describe("the tab a running command is in", () => {
  it("is_marked_while_the_command_runs_and_says_so_when_it_finishes", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await secondTab();

    expect(runningTabs(container)).toHaveLength(0);

    await emit("block://started", started());

    const marked = runningTabs(container);
    expect(marked).toHaveLength(1);
    expect(marked[0]!.getAttribute("title")).toBe("Still running: sleep 30 && echo done");

    await emit("block://finished", finished());

    // The half that decides whether backgrounding a command is worth anything. The tab
    // used to drop straight back to its resting dot here, so thirty seconds later it
    // looked exactly as it had before the command was ever run and the only way to learn
    // the outcome was to go back and read the pane — the trip that backgrounding it was
    // meant to save.
    expect(runningTabs(container)).toHaveLength(0);
    const done = finishedTabs(container);
    expect(done).toHaveLength(1);
    expect(done[0]!.getAttribute("title")).toBe("Finished (succeeded): sleep 30 && echo done");
  });

  it("reports_the_verdict_the_block_reached_rather_than_that_it_ended", async () => {
    // A build that failed while you were in another tab is the case this exists for, and
    // a marker that said only "finished" would send the user back to find that out.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await secondTab();
    await emit("block://started", started());

    await emit("block://finished", finished({ status: "failed", exit_code: 1 }));

    const done = finishedTabs(container);
    expect(done).toHaveLength(1);
    // The shape and the colour, because the shape is what a reader who cannot tell red
    // from green has. `✗` is the failed rung of the vocabulary in `App.tsx`.
    expect(done[0]!.textContent).toBe("[✗]");
    expect(done[0]!.getAttribute("data-tone")).toBe("red");
    expect(done[0]!.getAttribute("title")).toBe("Finished (failed): sleep 30 && echo done");
  });

  it("keeps_the_mark_until_the_pane_it_finished_in_is_back_on_screen", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const firstTabId = useWorkspace.getState().tabs[0]!.id;
    await secondTab();
    await emit("block://started", started());
    await emit("block://finished", finished());
    expect(finishedTabs(container)).toHaveLength(1);

    await act(async () => useWorkspace.getState().setActiveTab(firstTabId));
    await settle();

    // Answered by looking, exactly as the bell is: the result is now in the pane, so a
    // dot still saying "unread" on the tab in front of the user says nothing.
    expect(finishedTabs(container)).toHaveLength(0);
  });

  it("says_nothing_extra_when_the_command_finished_where_it_could_be_watched", async () => {
    // The shell has just printed the result on the screen the user is looking at. A
    // marker here would be a notification about something already visible, and every tab
    // in the workspace would eventually carry one.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("block://started", started());
    await emit("block://finished", finished());

    expect(finishedTabs(container)).toHaveLength(0);
    expect(useWorkspace.getState().finishedBlocks).toEqual({});
  });

  it("marks_a_command_that_finished_while_another_surface_was_open", async () => {
    // The pane is in the selected tab, but History is what is on screen: the terminal
    // surface is mounted behind it — hidden rather than unmounted, so the command
    // survives — and `done` scrolled past where nobody could see it.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    await act(async () => useWorkspace.getState().setSurface("history"));
    await emit("block://finished", finished());

    expect(finishedTabs(container)).toHaveLength(1);

    await act(async () => useWorkspace.getState().setSurface("terminal"));
    await settle();

    // And coming back to the panes answers it, which is the only route there is: the tab
    // it is on was selected the whole time, so selecting it again cannot be the answer.
    expect(finishedTabs(container)).toHaveLength(0);
  });

  it("keeps_its_shell_when_you_switch_to_another_tab", async () => {
    // The claim the word "background" rests on. Mounting only the selected tab meant
    // `TerminalPane`'s cleanup ran on every tab switch, and its cleanup closes the PTY:
    // the command was not backgrounded, it was killed.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    const secondTabId = useWorkspace.getState().tabs[1]?.id;
    expect(secondTabId).toBeUndefined();
    await secondTab();

    expect(closed).toEqual([]);
    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);
    // The mark is on the tab that was left, which is the tab that is still working.
    expect(runningTabs(container)).toHaveLength(1);
  });

  it("keeps_its_shell_when_you_leave_the_terminal_surface", async () => {
    // History is where the Blocks list lives. Reaching it used to unmount every pane,
    // so the running row could never be seen: going to look at it ended it.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    await act(async () => useWorkspace.getState().setSurface("history"));
    await settle();

    expect(closed).toEqual([]);
    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);
    expect(container.textContent).toContain("sleep 30 && echo done");
    expect(container.textContent).toContain("1 running");
  });

  it("gives_up_the_keyboard_when_its_surface_is_no_longer_on_screen", async () => {
    // The pane is still there, hidden, with a shell attached. If it also kept focus,
    // typing a search into History would go to that shell — which is the same failure
    // the overlay guard exists to prevent, arriving through a new door.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    expect(container.querySelector(".terminal-surface")?.contains(document.activeElement))
      .toBe(true);

    await act(async () => useWorkspace.getState().setSurface("history"));
    await settle();

    expect(container.querySelector(".terminal-surface")?.contains(document.activeElement))
      .toBe(false);
  });
});

describe("a shell that dies with a command still open", () => {
  it("stops_reporting_the_command_rather_than_pinning_it", async () => {
    // `kill -9` on the shell. The backend closes the open Block through
    // `on_session_end`, but a workspace that only listened for the finish would show
    // the command running for the rest of the session if that event lost the race or
    // the Block had never opened.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await secondTab();
    await emit("block://started", started());
    expect(runningTabs(container)).toHaveLength(1);

    await emit("pane://exited", {
      paneId: `backend-${FIRST_PANE}`,
      exitCode: 137,
    });

    expect(useWorkspace.getState().runningBlocks).toEqual({});
    expect(runningTabs(container)).toHaveLength(0);
  });

  it("leaves_a_command_running_in_a_pane_that_did_not_die", async () => {
    backend();
    await mountApp();
    await panesReady(1);
    await secondTab();
    await emit("block://started", started());

    await emit("pane://exited", {
      paneId: `backend-${SECOND_TAB_PANE}`,
      exitCode: 0,
    });

    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);
  });
});

describe("a tab that has never been opened", () => {
  it("starts_no_shell_until_it_is_looked_at_once", async () => {
    // Keeping every tab mounted forever would mean a restored session opens one login
    // shell per tab at launch, all at once. This project has already measured what that
    // does — see `blocks_end_to_end.rs` — so a tab earns its terminal by being shown,
    // and keeps it from then on.
    backend();
    await mountApp();
    await panesReady(1);
    const firstTabId = useWorkspace.getState().activeTabId!;

    // Created and left alone within one commit, so it is never the selected tab on a
    // render and never gets a chance to mount.
    let secondTabId = "";
    await act(async () => {
      const store = useWorkspace.getState();
      secondTabId = store.addTab();
      store.addPane(secondPane(), secondTabId);
      store.setActiveTab(firstTabId);
    });
    // Long enough that a pane which *was* going to start would have. A `TerminalPane`
    // spawns from two nested frame callbacks, so anything under two frames would let an
    // eagerly mounted tab pass this by being slow rather than by being absent.
    await settle(120);

    expect(spawnedIn).toEqual([FIRST_PANE]);

    await act(async () => useWorkspace.getState().setActiveTab(secondTabId));
    await panesReady(2);

    expect(spawnedIn).toEqual([FIRST_PANE, SECOND_TAB_PANE]);
  });
});

describe("detaching a pane while another surface is up", () => {
  it("keeps_the_pane_rendered_so_its_shells_events_still_arrive", async () => {
    // ⌥⌘T is bound globally and sits in the palette, so it fires from Agents, Plan,
    // Review and History as readily as from the terminal. `detachPane` puts the pane
    // in a brand-new tab and selects it — and `TerminalSurface` mounts only tabs it
    // has had on screen, which a tab created behind another surface never has.
    //
    // The pane therefore unmounted with `moving` set, correctly keeping its PTY alive,
    // and nothing mounted to re-register what the teardown disposed: `pane://exited`,
    // `pane://cwd`, `pane://title`, `clipboard://requested`,
    // `clipboard://read-refused`
    // and `block://started`. An exit arriving in that window was dropped on the floor,
    // and the tab came back later drawn as a live shell with a command still running
    // against a process that had ended.
    //
    // Asserted through the exit rather than through the surface, because "the surface
    // switched" is a claim about a field and this is a claim about the shell.
    backend();
    await mountApp();
    await panesReady(1);
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;

    // A second pane in the same tab: detaching the only pane in a tab is refused.
    await act(async () => useWorkspace.getState().splitFocusedPane("row", secondPane()));
    await panesReady(2);
    const second = secondPane().id;

    await act(async () => useWorkspace.getState().setSurface("history"));
    await settle();
    await emit("block://started", started({ pane_id: `backend-${SECOND_TAB_PANE}` }));
    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);

    await act(async () => useWorkspace.getState().detachPane(second));
    await settle();

    // It moved, and it moved into a tab something renders.
    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.tabs[1]!.activePaneId).toBe(second);
    expect(document.querySelector(`[data-pane="${second}"] .xterm`)).not.toBeNull();
    // The shell was moved, not ended — the same claim `app.panemove` makes, restated
    // here because a fix that switched surface by remounting would break it.
    expect(closed).toEqual([]);

    // The event the old behaviour lost. Delivered through the real subscription, so a
    // pane that never re-registered simply is not listening and nothing happens.
    await emit("pane://exited", { paneId: `backend-${SECOND_TAB_PANE}`, exitCode: 137 });

    expect(useWorkspace.getState().panes[second]?.exited).toBe(true);
    expect(useWorkspace.getState().panes[second]?.exitCode).toBe(137);
    // And the command it was running stops being reported, because nothing is running it.
    expect(useWorkspace.getState().runningBlocks).toEqual({});
    // The pane that stayed behind is untouched by any of it.
    expect(useWorkspace.getState().panes[first]?.exited).toBe(false);
  });
});

/**
 * Record every call that crosses the Tauri IPC bridge while `run` is executing.
 *
 * `@tauri-apps/api/core`'s `invoke` reaches through `window.__TAURI_INTERNALS__`, which
 * jsdom does not have — so a call normally rejects on its own and this installs
 * something that answers instead. That is the point: a route to the backend that did not
 * exist before is opened, purely so the test can say nothing took it.
 *
 * Removed again afterwards, because a surviving bridge would make the next test's
 * startup calls succeed with `null` where they are written to fail.
 */
async function recordIpcDuring(run: () => Promise<void>): Promise<string[]> {
  const invoked: string[] = [];
  const internals = { invoke: (cmd: string) => (invoked.push(cmd), Promise.resolve(null)) };
  (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = internals;
  try {
    await run();
  } finally {
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
  return invoked;
}

describe("a notification a program in a pane asked for", () => {
  it("is_shown_in_tervins_own_rail_and_says_what_the_program_said", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://notification", {
      paneId: `backend-${FIRST_PANE}`,
      title: "Build finished",
      body: "23 passed, 1 failed",
    });

    // Under Tervin's own words, so the program's text is never read as Tervin's.
    const said = "A program in a pane: Build finished: 23 passed, 1 failed";
    expect(useWorkspace.getState().notices).toContain(said);
    expect(container.textContent).toContain(said);
  });

  it("does_not_become_a_system_notification_now_that_tervin_can_post_one", async () => {
    // Slice 18.1b gave Tervin a way to reach Notification Center, and this is the line
    // that gaining it must not move: OSC 777 is a *program* asking for a banner, which
    // is not the same as the person wanting one, and the request can arrive over `ssh`
    // from a machine the user does not administer. So the window puts it in Tervin's
    // own rail and asks the host for nothing. Whether a banner is raised as well is
    // the host's decision alone, on a switch that is off until the person turns it on
    // (`macos::notify::program`); the webview has no route to that decision.
    //
    // Asserted against the bridge rather than against a named command, because the
    // failure this guards is a *new* command being added — one this test could not know
    // the name of. Nothing at all may cross.
    backend();
    await mountApp();
    await panesReady(1);

    const invoked = await recordIpcDuring(async () => {
      await emit("pane://notification", {
        paneId: `backend-${FIRST_PANE}`,
        title: "Deploy complete",
        body: "production",
      });
    });

    expect(invoked).toEqual([]);
    // And it really did arrive, so the empty list above is a handler that stayed local
    // rather than an event nothing was listening for.
    expect(useWorkspace.getState().notices).toContain(
      "A program in a pane: Deploy complete: production",
    );
  });
});

describe("closing the pane a command was running in", () => {
  it("stops_reporting_it_because_nothing_can_watch_it_any_more", async () => {
    backend();
    await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    const paneId = Object.values(useWorkspace.getState().runningBlocks)[0]!.paneId;
    await act(async () => useWorkspace.getState().removePane(paneId));
    await settle();

    expect(useWorkspace.getState().runningBlocks).toEqual({});
    // And the shell really was closed, which is why the entry had to go.
    expect(closed).toEqual([`backend-${FIRST_PANE}`]);
  });
});

describe("a merge that stopped", () => {
  it("is_announced_without_the_dozen_lines_git_printed_which_its_row_holds", async () => {
    backend();
    await mountApp();
    await panesReady(1);
    await emit(api.MERGE_EVENT, {
      said: "T-1 is not merged. Its rebase onto main stopped. Settle it under Conflicts, then press Merge next. Git said:\nCONFLICT (content)\nhint: git rebase --abort",
    });
    expect(useWorkspace.getState().notices.filter((said) => said.startsWith("T-1"))).toEqual([
      "T-1 is not merged. Its rebase onto main stopped. Settle it under Conflicts, then press Merge next.",
    ]);
  });
});
