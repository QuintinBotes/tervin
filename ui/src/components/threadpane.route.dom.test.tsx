/**
 * @vitest-environment jsdom
 *
 * A Thread and the pane it is running in are one thing, reachable from either end.
 *
 * The complaint this file answers is that moving between them was disjointed, and the
 * reason it was is worse than "no route existed" — one route existed in the source and
 * on no screen. `ObservedNotice` drew **Show the pane** only for a tab whose split tree
 * contained `thread.paneId`, and `thread.paneId` is the id `pty_spawn` generated for a
 * *session* while the trees hold the ids `makePane` generated in this *window*. The
 * lookup could not match, so the button was never rendered, and the surviving evidence
 * was a passing test asserting the button's **absence**. The other direction had nothing
 * at all: `Pane.threadId` was declared from the first commit and written by nothing.
 *
 * So the assertions here are deliberately about the ids rather than about the words. The
 * first test fails against the previous build by *not finding a button*, which is exactly
 * how the defect presented; the second one fails by there being nowhere for a pane to
 * point.
 *
 * Driven through the whole app rather than by rendering `ThreadPanel` and `StatusBar`
 * separately, for the reason `threadpanel.handoff.dom.test.tsx` gives: the thing under
 * test is a crossing between two surfaces, and only `App` mounts and unmounts them. A
 * test that rendered both at once would assert about a window nobody has.
 */

import { storedPage } from "../storedpage.harness";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";

const THREAD_ID = "thr_observed";
/** The id the host generated for the session. Deliberately not a UUID. */
const BACKEND_PANE = "pty-7";

/** An agent someone started by typing `claude` in a pane, as the host reports it. */
function observed(): api.ObservedThread {
  return {
    id: THREAD_ID,
    agent: {
      runtime_id: "claude-code",
      display_name: "Claude Code",
      tier: "enhanced_cli",
    },
    state: "editing",
    task_title: "rename the parser",
    project: null,
    cwd: "/Users/agent/Projects/tervin",
    pane_id: BACKEND_PANE,
    resume_id: null,
  };
}

function backend(): void {
  // The one call the harness needs answered: a rejection here leaves a window with no
  // tab in it, and `mountApp` waits for a tab.
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

beforeAll(() => {
  installBrowserGaps();
  // Two scroll methods jsdom does not implement, both called from effects that would
  // otherwise take the surface down with them. No-ops rather than fakes: nothing here
  // asserts anything about scrolling.
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
  Element.prototype.scrollTo = function scrollTo(): void {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  useWorkspace.setState({ composerDrafts: {}, pendingHandoff: null, returnPlace: null });
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The button with this exact label, or null. */
function button(label: string): HTMLButtonElement | null {
  return (
    [...document.querySelectorAll("button")].find((b) => b.textContent === label) ?? null
  );
}

/** The button with this exact label, insisting it is on screen. */
function press(label: string): void {
  const found = button(label);
  if (!found) throw new Error(`no “${label}” button is on screen`);
  fireEvent.click(found);
}

/**
 * The pane header's agent field, which is the route out of the pane.
 *
 * It was the status bar's thread-state field until spec 048's phase 3 moved the pane's facts
 * into its header; the claims below are unchanged.
 *
 * **It was a button beside the state and it is the state.** `RailThreadLink` drew *Open the
 * Thread* next to a word saying what that Thread was doing, which is one fact and one
 * control with nothing joining them; the field is the link now, and the difference between
 * the two forms, a `<button>` against a `<span>`, is exactly whether there is somewhere
 * to go. So this returns the element only when it can be pressed, and the tests below read
 * an absence the same way they always did.
 */
function threadLink(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('button[data-testid="pane-head-agent"]');
}

/** The store's own id for the pane this window opened. */
function windowPane(): string {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
  if (!paneId) throw new Error("the window has no focused pane");
  return paneId;
}

/**
 * Mount the workspace and tell it an agent is running in its pane.
 *
 * `resolved` is the second argument `App` passes in the real thing, from
 * `paneIdForBackendPane`. Passing null is how a pane this window does not hold arrives,
 * and the last test uses it.
 */
async function withObservedAgent(resolve = true): Promise<string> {
  await mountApp();
  const paneId = windowPane();
  await act(async () => {
    useWorkspace.getState().observeThread(observed(), resolve ? paneId : null);
  });
  return paneId;
}

describe("a pane and the Thread driving it", () => {
  it("an_observed_agent_links_its_pane_and_its_thread_to_each_other", async () => {
    const paneId = await withObservedAgent();
    const s = useWorkspace.getState();

    // The link that never existed. Without it nothing in the workspace can get from the
    // terminal you are typing in to the record of what the agent in it did.
    expect(s.panes[paneId]?.threadId).toBe(THREAD_ID);
    // And the link that existed and pointed at the wrong namespace. Both are kept: the
    // wire id is still what marks the Thread read-only, and the window id is the one a
    // tab tree can be searched with.
    expect(s.threads[THREAD_ID]?.paneId).toBe(BACKEND_PANE);
    expect(s.threads[THREAD_ID]?.windowPaneId).toBe(paneId);
  });

  it("a_pane_whose_session_this_window_does_not_hold_gets_no_link", async () => {
    // What `paneIdForBackendPane` answers when no open pane has that session — a pane
    // closed between the observation and its arrival. Writing the wire id into the pane
    // map anyway is how a route to somebody else's timeline would be offered.
    await withObservedAgent(false);
    const s = useWorkspace.getState();
    expect(s.threads[THREAD_ID]?.windowPaneId).toBeNull();
    expect(Object.values(s.panes).every((p) => p.threadId === null)).toBe(true);
  });
});

describe("crossing from the Thread to its pane", () => {
  it("show_the_pane_focuses_that_pane_and_leaves_the_way_back", async () => {
    const paneId = await withObservedAgent();
    await act(async () => {
      useWorkspace.getState().setActiveThread(THREAD_ID);
      useWorkspace.getState().setSurface("agents");
    });

    // The premise. This button is the one that was in the source and never on a screen.
    // Agents is fetched when it is opened, so its controls follow the empty fallback.
    await waitFor(() =>
      expect(button("Show the pane"), "the observed session offers no route to its pane").toBeTruthy(),
    );

    await act(async () => press("Show the pane"));

    const s = useWorkspace.getState();
    expect(s.surface).toBe("terminal");
    expect(s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId).toBe(paneId);
    // Naming the Thread, not "the Thread": every title in this product is a first
    // prompt, and a workspace has several.
    expect(button("Back to rename the parser")).toBeTruthy();
  });

  it("the_way_back_restores_the_surface_and_the_thread_that_were_open", async () => {
    await withObservedAgent();
    await act(async () => {
      useWorkspace.getState().setActiveThread(THREAD_ID);
      useWorkspace.getState().setSurface("agents");
    });
    await act(async () => press("Show the pane"));
    await act(async () => press("Back to rename the parser"));

    const s = useWorkspace.getState();
    expect(s.surface).toBe("agents");
    expect(s.activeThreadId).toBe(THREAD_ID);
    // One way back per crossing. Left standing it would become a toggle between two
    // places, which is a different thing from undoing a jump.
    expect(s.returnPlace).toBeNull();
  });

  it("a_surface_the_reader_chose_themselves_takes_the_way_back_with_it", async () => {
    await withObservedAgent();
    await act(async () => {
      useWorkspace.getState().setActiveThread(THREAD_ID);
      useWorkspace.getState().setSurface("agents");
    });
    await act(async () => press("Show the pane"));
    expect(useWorkspace.getState().returnPlace).not.toBeNull();

    // The reader going somewhere of their own accord ends the crossing. A "Back to …"
    // still on the rail four surfaces later is furniture rather than a route.
    await act(async () => useWorkspace.getState().setSurface("review"));
    expect(useWorkspace.getState().returnPlace).toBeNull();
    expect(button("Back to rename the parser")).toBeNull();
  });
});

describe("crossing from the pane to its Thread", () => {
  it("the_pane_headers_agent_opens_the_thread_the_pane_is_running", async () => {
    await withObservedAgent();
    // Nothing to do first: the workspace starts on the terminal with that pane focused,
    // which is where somebody typing at an agent's prompt already is.
    expect(useWorkspace.getState().surface).toBe("terminal");

    const link = threadLink();
    if (!link) throw new Error("the pane header offers no route to the pane's Thread");
    await act(async () => fireEvent.click(link));

    const s = useWorkspace.getState();
    expect(s.surface).toBe("agents");
    expect(s.activeThreadId).toBe(THREAD_ID);
    // And the way back is on the surface it landed on, not on the one it left.
    expect(document.querySelector('[data-testid="thread-return"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="bar-return"]')).toBeNull();
  });

  it("the_way_back_returns_to_the_pane_that_was_focused", async () => {
    const paneId = await withObservedAgent();
    const link = threadLink();
    if (!link) throw new Error("the pane header offers no route to the pane's Thread");
    await act(async () => fireEvent.click(link));

    const back = document.querySelector<HTMLButtonElement>('[data-testid="thread-return"]');
    if (!back) throw new Error("the Thread offers no way back to the pane");
    await act(async () => fireEvent.click(back));

    const s = useWorkspace.getState();
    expect(s.surface).toBe("terminal");
    expect(s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId).toBe(paneId);
  });

  it("a_pane_running_no_agent_offers_nothing", async () => {
    // The ordinary case, and the one that decides whether this is a route or furniture: a
    // shell is what most panes are, and a control offering to open a Thread that does not
    // exist is the silent-disabled-control defect. The field is still drawn where there is
    // a state to say; what is absent is the press.
    await mountApp();
    expect(threadLink()).toBeNull();
  });

  it("a_thread_this_window_has_forgotten_is_not_offered_as_a_destination", async () => {
    // The pane's pointer outliving the row it points at. `forgetThread` takes the row
    // away while the pane goes on running, and a press would then open a timeline
    // nothing can draw.
    const paneId = await withObservedAgent();
    await act(async () => {
      useWorkspace.setState({ threads: {} });
    });
    expect(threadLink()).toBeNull();
    expect(useWorkspace.getState().revealPaneThread(paneId)).toBe(false);
    expect(useWorkspace.getState().surface).toBe("terminal");
  });
});

/**
 * The third crossing, which starts from a row that holds an id and nothing else.
 *
 * The Ledger and Review both name a Thread by identifier and neither holds the Thread, so
 * neither could offer a route until this one existed — the reader went to the Deck and
 * found it by title, which is guessing from a name to reach a record the row was pointing
 * at. It is asynchronous where the other two are not, because a ledger row outlives the
 * session that wrote it and the timeline has to come back from the store first.
 */
describe("crossing to a Thread from a surface that only holds its id", () => {
  it("reads_the_thread_out_of_the_store_and_leaves_the_way_back", async () => {
    await mountApp();
    // Somewhere that is not the Agents surface, so the crossing has something to undo.
    await act(async () => {
      useWorkspace.getState().setSurface("history");
    });

    // The store is the only source: this Thread was never observed in this window, which
    // is exactly the case the other two crossings cannot serve.
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    let reached = false;
    await act(async () => {
      reached = await useWorkspace.getState().revealThread("thr_stored", "Back to the Ledger");
    });

    expect(reached).toBe(true);
    const s = useWorkspace.getState();
    expect(s.surface).toBe("agents");
    expect(s.activeThreadId).toBe("thr_stored");
    // The place recorded is where the press happened and not where it landed — the load
    // sets `activeThreadId` on its way through, so a place captured afterwards would send
    // the reader back to where they already are.
    expect(s.returnPlace?.surface).toBe("history");
    expect(s.returnPlace?.threadId).toBeNull();
    expect(s.returnPlace?.label).toBe("Back to the Ledger");
  });

  it("a_thread_the_store_will_not_answer_for_leaves_the_surface_where_it_is", async () => {
    await mountApp();
    await act(async () => {
      useWorkspace.getState().setSurface("history");
    });
    vi.spyOn(api, "threadEvents").mockRejectedValue(new Error("pruned"));

    let reached = true;
    await act(async () => {
      reached = await useWorkspace.getState().revealThread("thr_pruned", "Back to the Ledger");
    });

    expect(reached).toBe(false);
    const s = useWorkspace.getState();
    expect(s.surface).toBe("history");
    expect(s.returnPlace).toBeNull();
  });
});
