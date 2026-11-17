/**
 * @vitest-environment jsdom
 *
 * What a pane's header says about the pane and its agent, through the real app.
 *
 * The status bar under the terminal well was removed in spec 048's phase 3 and the fields
 * that described one pane moved into that pane's header. These are the status bar's claims
 * about them, held against their new home: the branch against its upstream, a remote pane
 * having no local branch, the agent's state as one value everywhere, the "observed" marking,
 * where the agent's edits land, the route into the Thread, and the readouts being the focused
 * pane's and off while quiet chrome is on.
 *
 * `app.panehead.dom.test.tsx` holds the header's shape, its naming and when it is drawn; this
 * file is the part of the old bar's test suite that described the pane. The pure readings the
 * header draws from, `isolationOf` and `modeOf`, are held as functions in
 * `surfaces/terminal/readouts.dom.test.tsx`.
 *
 * Driven through `App` with a real `Terminal` behind each pane, because `PaneHead` reads a
 * dozen things off the store and `usePaneRepo` asks the host: mounting `PaneHeader` on its
 * own would be asserting the props the test wrote.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "./lib/store";

const THREAD = "thr_facts";

/** How many sessions have been asked for, so each answer carries a backend id of its own. */
let spawned = 0;

/** A directory of its own per test: `usePaneRepo` keeps one answer per directory. */
let dirs = 0;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  spawned = 0;
  dirs += 1;
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => {
    spawned += 1;
    return {
      pane_id: `backend_facts_${spawned}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  vi.spyOn(api, "gitStatus").mockResolvedValue(null as unknown as api.RepoStatus);
  vi.spyOn(api, "systemLoad").mockReturnValue(new Promise<api.SystemLoad>(() => {}));
  vi.spyOn(api, "toolchain").mockReturnValue(new Promise<api.Toolchain>(() => {}));
});

afterEach(cleanup);

/** The first pane's header. */
function head(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-testid="pane-head"]');
  if (!found) throw new Error("no pane header on screen");
  return found;
}

/** One field of the first pane's header, or null where it drew nothing. */
function field(testid: string): HTMLElement | null {
  return head().querySelector<HTMLElement>(`[data-testid="${testid}"]`);
}

/** Mount, and wait for the first pane's spawn to have been answered. */
async function openWorkspace(over: Partial<api.RepoStatus> | null = null): Promise<string> {
  if (over) {
    vi.spyOn(api, "gitStatus").mockResolvedValue({
      root: "/Users/dev/proj",
      branch: "v1",
      head_sha: "3f2ad19",
      detached: false,
      upstream: "origin/v1",
      ahead: 0,
      behind: 0,
      files: [],
      dirty: false,
      operation_in_progress: null,
      ...over,
    } as api.RepoStatus);
  }
  await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(useWorkspace.getState().panes[paneId]?.backendId).toBeTruthy());
  await act(async () => {
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, cwd: `/Users/dev/proj${dirs}` } },
    }));
  });
  return paneId;
}

/** A Thread as the store holds one. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** Point the pane at a Thread the store holds. */
function runAgent(paneId: string, over: Partial<ThreadView> = {}): void {
  act(() => {
    useWorkspace.setState((s) => ({
      threads: { ...s.threads, [THREAD]: thread(over) },
      panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, threadId: THREAD } },
    }));
  });
}

/** A pending request, shaped as `rules_pending` returns one. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req_facts",
    action: "psql -f migrations/003.sql",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: THREAD,
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["destructive"],
      reasons: ["Writes to a database"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Writes to a database",
    interceptable: true,
    created_at: new Date().toISOString(),
    available_scopes: [{ scope: "once" }],
    ...over,
  };
}

describe("the pane header's branch", () => {
  it("draws_the_branch_against_its_upstream_and_an_operation_caught_mid_flight", async () => {
    await openWorkspace({ branch: "v1", ahead: 2, behind: 1, operation_in_progress: "rebase" });

    await waitFor(() => expect(field("pane-head-branch")).not.toBeNull());
    const text = field("pane-head-branch")!.textContent!;
    expect(text).toContain("v1");
    expect(text).toContain("↑2");
    expect(text).toContain("↓1");
    expect(text).toContain("rebase");
    // The count of changed files is not here: a branch field that also counted them would
    // be a second rendering of a number the sidebar and the Review surface already draw.
    expect(head().textContent).not.toContain("changed");
  });

  it("draws_a_branch_that_is_clean_and_level_too_because_it_belongs_to_the_pane_and_not_the_top_bar", async () => {
    // The status bar drew nothing here because the top bar already named the branch. The
    // header is the only place that names a pane's branch, so a quiet branch is still said.
    await openWorkspace({ branch: "main", ahead: 0, behind: 0 });

    await waitFor(() => expect(field("pane-head-branch")).not.toBeNull());
    const text = field("pane-head-branch")!.textContent!;
    expect(text).toContain("main");
    expect(text).not.toContain("↑");
    expect(text).not.toContain("↓");
  });

  it("a_remote_pane_draws_no_branch_and_asks_git_nothing_about_a_directory_on_another_machine", async () => {
    // `~/src` on another machine may also exist here and be a different project, so
    // resolving it against this machine would answer about a tree nobody is in.
    const paneId = await openWorkspace({ branch: "main" });
    vi.mocked(api.gitStatus).mockClear();
    await act(async () => {
      useWorkspace.setState((s) => ({
        environment: { ...(s.environment ?? ({} as api.ShellEnvironment)), home: "/Users/dev" },
        panes: {
          ...s.panes,
          [paneId]: { ...s.panes[paneId]!, cwd: "/Users/dev/proj/crates", remote: true },
        },
      }));
    });

    expect(field("pane-head-branch")).toBeNull();
    expect(api.gitStatus).not.toHaveBeenCalled();
    // And the remote directory is drawn as it is, not folded into this machine's home.
    expect(field("pane-head-where")!.textContent).toBe("/Users/dev/proj/crates");
  });
});

describe("the pane header's agent", () => {
  it("draws_no_agent_for_a_pane_that_is_running_nothing", async () => {
    // The ordinary case, and the one that decides whether the field is a route or
    // furniture: a shell is what most panes are, and a control offering to open a Thread
    // that does not exist is the silent-disabled-control defect. Another Thread in the
    // store is not this pane's.
    await openWorkspace();
    act(() => useWorkspace.setState({ threads: { [THREAD]: thread() }, activeThreadId: THREAD }));

    expect(field("pane-head-agent")).toBeNull();
    expect(field("pane-head-waiting")).toBeNull();
  });

  it("draws_the_state_as_a_link_where_the_pane_has_a_thread_to_open_and_crosses_to_it", async () => {
    const paneId = await openWorkspace();
    runAgent(paneId);

    const agent = field("pane-head-agent")!;
    expect(agent.tagName).toBe("BUTTON");
    // The word is the state. A route that replaced the fact with "Open the Thread" would
    // be a control where a reader was looking for an answer.
    expect(agent.textContent).toBe("claude-code · Running");
    // And the tooltip says what pressing it does, naming the Thread rather than promising
    // control over the agent: an agent started in a pane is one Tervin watches.
    expect(agent.getAttribute("title")).toContain("apply the pending migration");

    await act(async () => {
      fireEvent.click(agent);
    });
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().activeThreadId).toBe(THREAD);
    // The way back is recorded, which is what the tab band's return control draws from.
    expect(useWorkspace.getState().returnPlace?.paneId).toBe(paneId);
  });

  it("withdraws_the_route_when_the_window_forgets_the_thread_the_pane_points_at", async () => {
    // The pane's pointer outliving the row it points at. `forgetThread` takes the row away
    // while the pane goes on running, and a control offering a timeline nothing can draw is
    // worse than no control.
    const paneId = await openWorkspace();
    runAgent(paneId);
    expect(field("pane-head-agent")).not.toBeNull();

    act(() => useWorkspace.setState({ threads: {} }));
    expect(field("pane-head-agent")).toBeNull();
  });

  it("follows_the_threads_state_from_one_store_update_to_the_approval_badge_and_back", async () => {
    // The header is the pane's rendering of the one value `app.threadstate.dom.test.tsx`
    // holds the other four to. While a request for this Thread is pending the header says
    // so in a worded badge in place of the state; answering it brings the state back.
    const paneId = await openWorkspace();
    runAgent(paneId, { state: "waiting_for_permission" });
    expect(field("pane-head-agent")!.textContent).toBe("claude-code · Waiting for an answer");

    act(() => useWorkspace.setState({ pendingApprovals: [request()] }));
    expect(field("pane-head-waiting")!.textContent).toBe("Waiting for approval");
    expect(field("pane-head-agent")).toBeNull();

    act(() => {
      useWorkspace.setState({ pendingApprovals: [] });
      useWorkspace.getState().setThreadState(THREAD, "executing");
    });
    expect(field("pane-head-waiting")).toBeNull();
    expect(field("pane-head-agent")!.textContent).toBe("claude-code · Running");
  });

  it("says_observed_beside_the_state_when_the_session_cannot_be_intercepted_and_explains_it", async () => {
    const explanation = "This runtime answers its own permission prompts.";
    const paneId = await openWorkspace();
    runAgent(paneId, {
      permissions: { mode: "acceptEdits", tervin_can_intercept: false, explanation, denials: [] },
    });

    const agent = field("pane-head-agent")!;
    expect(agent.textContent).toBe("claude-code · Running · Observed");
    expect(agent.getAttribute("title")).toContain(explanation);
  });

  it("keeps_saying_observed_while_a_request_that_cannot_be_intercepted_is_pending", async () => {
    // Held against the old claim `keeps_saying_observed_on_all_five_while_the_request_cannot_be_intercepted`.
    // The "Waiting for approval" badge is drawn only for a request Tervin holds; an observed
    // one has paused nothing, so the agent and its "Observed" stay in the header.
    const paneId = await openWorkspace();
    runAgent(paneId, { state: "waiting_for_permission" });
    act(() => useWorkspace.setState({ pendingApprovals: [request({ interceptable: false })] }));

    expect(head().textContent).toContain("Observed");
    expect(head().querySelector('[data-testid="pane-head-waiting"]')).toBeNull();
  });

  it("names_where_the_agents_edits_land_as_text_inside_the_agent_and_never_as_a_control_of_its_own", async () => {
    const paneId = await openWorkspace();
    runAgent(paneId, {
      placement: {
        kind: "isolated",
        tier: "worktree",
        worktree: {
          path: "/Users/dev/Library/Application Support/tervin/worktrees/thr_facts",
          cwd: "/Users/dev/Library/Application Support/tervin/worktrees/thr_facts",
          repo: "/Users/dev/proj",
          branch: "tervin/thr_facts",
        },
      },
    });

    const isolation = field("pane-head-isolation")!;
    expect(isolation.textContent).toContain("Worktree");
    // A fact you can press looks like it does something: the tier is a span inside the
    // agent's one control, and the switch that changes it stays in the composer.
    expect(isolation.tagName).toBe("SPAN");
    expect(isolation.querySelector("button")).toBeNull();
    expect(isolation.closest('[data-testid="pane-head-agent"]')).not.toBeNull();
    // The sentence and the checkout behind the word are in the agent's tooltip.
    const title = field("pane-head-agent")!.getAttribute("title")!;
    expect(title).toContain("its own worktree on tervin/thr_facts");
    expect(title).toContain("/Users/dev/Library/Application Support/tervin/worktrees/thr_facts");
  });

  it("says_nothing_of_isolation_for_a_thread_this_window_did_not_place", async () => {
    const paneId = await openWorkspace();
    runAgent(paneId);

    expect(field("pane-head-isolation")).toBeNull();
  });

  it("names_the_mode_a_session_reports_in_the_tooltip_even_when_it_is_a_bypass_mode", async () => {
    // Refusing to *offer* a mode and refusing to *report* one are different things: an
    // agent already sitting in a bypass mode is the fact that matters most on the screen,
    // and hiding it would be the honesty rule pointed backwards.
    const paneId = await openWorkspace();
    runAgent(paneId, {
      info: {
        thread_id: THREAD,
        metadata: { hook_runs: [], modes: [], permission_mode: "bypassPermissions" },
      } as unknown as api.ThreadInfo,
    });

    expect(field("pane-head-agent")!.getAttribute("title")).toContain("Mode: bypassPermissions");
  });
});

describe("the readouts in the pane header", () => {
  it("draws_the_readouts_in_the_focused_pane_only_while_one_is_switched_on", async () => {
    useWorkspace.setState({
      appearance: {
        ...DEFAULT_APPEARANCE,
        readouts: { tokens: false, cost: false, load: true, versions: true },
      },
    });
    await openWorkspace();

    // One set, in the pane with the keyboard, and it asks the host for what it shows.
    expect(document.querySelectorAll('[data-testid="readouts"]')).toHaveLength(1);
    expect(head().querySelector('[data-testid="readouts"]')).not.toBeNull();
    expect(api.systemLoad).toHaveBeenCalled();
    expect(api.toolchain).toHaveBeenCalled();
  });

  it("hides_the_readouts_by_default_and_asks_the_host_for_neither_of_the_two_it_polls", async () => {
    // Not mounted rather than mounted and invisible: a hidden gauge that went on reading
    // the machine every few seconds would be the cost of the field without the field.
    expect(Object.values(DEFAULT_APPEARANCE.readouts)).toEqual([false, false, false, false]);
    await openWorkspace();

    expect(document.querySelector('[data-testid="readouts"]')).toBeNull();
    expect(api.systemLoad).not.toHaveBeenCalled();
    expect(api.toolchain).not.toHaveBeenCalled();
  });

  it("keeps_the_agent_and_the_pending_key_prefix_while_quiet", async () => {
    // What a quiet header may never lose: where the pane is, what its agent is doing, and
    // the held half of a chord that is deciding where the next key goes.
    const paneId = await openWorkspace();
    runAgent(paneId);
    act(() => useWorkspace.setState({ pendingKeyPrefix: "mod+k" }));

    expect(field("pane-head-where")).not.toBeNull();
    expect(field("pane-head-agent")).not.toBeNull();
    expect(field("pane-head-key-prefix")).not.toBeNull();
    expect(document.querySelector('[data-testid="readouts"]')).toBeNull();
  });
});
