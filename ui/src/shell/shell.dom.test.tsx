/**
 * @vitest-environment jsdom
 *
 * The frame the window draws around whatever surface is up.
 *
 * Since spec 048 that is one sidebar and the surface beside it: no top bar, and no second
 * navigation anywhere. The sidebar holds the waiting slot, four places, a problem row
 * that exists only while something is wrong, Search, and More.
 *
 * **Every claim here is about the frame and none is about a surface.** What is inside the
 * surface area is `children`, so the shell is mounted with a sentence in it and no
 * terminal and no IPC. jsdom lays nothing out, so no claim here is about pixels: the two
 * widths are read from the one constant the sidebar draws from, and what the window
 * measures is `tests/e2e/shell-width.e2e.ts`'s.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Shell } from "./Shell";
import * as api from "../lib/api";
import { RAIL_BELOW, SIDEBAR_W, SURFACES, runAction, sidebarIsRail } from "../App";
import { DEFAULT_APPEARANCE, problems, useWorkspace, type ThreadView } from "../lib/store";
import { keymapFor } from "../lib/keymap";
import { installBrowserGaps } from "../app.harness";

const WIDE = 1440;

function setWindowWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  window.dispatchEvent(new Event("resize"));
}

beforeEach(() => {
  // `matchesChord` branches on the platform and jsdom reports an empty one, which is the
  // branch where the primary modifier is Control. macOS is the only platform Tervin claims.
  installBrowserGaps();
  vi.spyOn(api, "gitIdentity").mockResolvedValue({ name: "Quintin Botes", email: null });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  setWindowWidth(WIDE);
  useWorkspace.setState({
    surface: "terminal",
    railExpanded: true,
    paletteOpen: false,
    unseenLogErrors: 0,
    appearance: DEFAULT_APPEARANCE,
    environment: null,
    notices: [],
    dismissedNotices: [],
    clipboardRequests: [],
    toasts: [],
    tabs: [],
    panes: {},
    activeTabId: null,
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    finishedBlocks: {},
    tasks: [],
    gitStatus: null,
    agents: null,
    keybindings: {},
    customKeybindings: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountShell(overrides: Record<string, string | null> = {}) {
  return render(
    <Shell keymap={keymapFor(overrides, [])}>
      <p data-testid="a-surface">whatever is up</p>
    </Shell>,
  );
}

const nav = () => screen.getByRole("navigation", { name: "Places" });

function waitingThread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_1",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "claude-1",
    state: "awaiting_input",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  };
}

const supervisor = (lost: string | null) =>
  ({ supervisor: { kind: "daemon", socket: "/tmp/tervin.sock", reason: null, lost } }) as unknown as api.ShellEnvironment;

/** Opens More and returns its menu, which Base UI portals out of the sidebar. */
function openMore(): HTMLElement {
  act(() => fireEvent.click(within(nav()).getByRole("button", { name: /^More/ })));
  return screen.getByRole("menu");
}

describe("one sidebar, and nothing else", () => {
  it("the_sidebar_is_the_only_navigation_and_names_four_places_search_and_more", () => {
    mountShell();

    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    const controls = within(nav()).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    // The four are named rather than derived, once, here: this is the owner's choice of
    // what a working session moves between.
    expect(controls).toEqual(["Terminal", "Board", "Agents", "Review", "Search⌘K", "More"]);
    expect(SURFACES.filter((surface) => surface.primary).map((surface) => surface.id)).toEqual([
      "terminal", "board", "agents", "review",
    ]);
    expect(screen.getByTestId("surface-area").contains(screen.getByTestId("a-surface"))).toBe(true);
  });

  it("there_is_no_top_bar", () => {
    mountShell();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    // The sidebar is the first thing in the frame and the surface is beside it, not under.
    expect(screen.getByTestId("shell").firstElementChild!.contains(nav())).toBe(true);
  });

  it("the_head_says_the_products_name_once_and_is_what_the_window_is_dragged_by", () => {
    mountShell();
    const head = screen.getByTestId("sidebar-head");
    // The webview covers the title bar, so without this the window cannot be moved.
    expect(head.hasAttribute("data-tauri-drag-region")).toBe(true);
    expect(head.textContent).toBe("Tervin");
    // The mark is decoration beside the word, so the name is announced once.
    expect(head.querySelector('svg[data-slot="mark"]')!.getAttribute("aria-hidden")).toBe("true");
  });

  it("more_opens_history_graph_usage_diagnostics_and_settings", () => {
    mountShell();
    const menu = openMore();
    const places = within(menu).getAllByTestId("more-place").map((item) => item.textContent);
    // The brief's four, in its order, with Graph (spec 010) after History. Usage was left
    // out while it was not built, which was the owner's decision; spec 011 built it, so it
    // is offered like the others.
    expect(places).toEqual(["History", "Graph", "Usage", "Diagnostics", "Settings⌘,"]);

    act(() => fireEvent.click(within(menu).getByText("Usage")));
    expect(useWorkspace.getState().surface).toBe("usage");
  });

  it("marks_the_place_you_are_on_exactly_once_with_more_open_or_closed", () => {
    mountShell();
    for (const surface of SURFACES) {
      act(() => useWorkspace.getState().setSurface(surface.id));

      // Closed. A place under More is the case that could mark nothing: the row that
      // would carry the mark is in a menu nobody has opened, so More carries it.
      const closed = nav().querySelectorAll("[aria-current]");
      expect(closed, `${surface.id} is marked once with More closed`).toHaveLength(1);
      expect(closed[0]!.getAttribute("aria-label") ?? closed[0]!.textContent).toContain(
        surface.primary ? surface.label : `More, on ${surface.label}`,
      );
      // The attribute the row's colours are keyed on: `aria-current` draws nothing, and this
      // test passed for as long as More carried that alone.
      expect([...nav().querySelectorAll("[data-active]")], `${surface.id} is drawn as marked`).toEqual([closed[0]]);

      const menu = openMore();
      const open = [...nav().querySelectorAll("[aria-current]"), ...menu.querySelectorAll("[aria-current]")];
      expect(open, `${surface.id} is marked once with More open`).toHaveLength(1);
      expect(open[0]!.textContent).toContain(surface.label);
      act(() => void fireEvent.keyDown(menu, { key: "Escape" }));
    }
  });

  it("moves_the_mark_when_the_action_for_a_place_is_dispatched", () => {
    mountShell();
    for (const surface of SURFACES.filter((entry) => entry.primary)) {
      act(() => void runAction(`surface.${surface.id}`, null));
      expect(useWorkspace.getState().surface).toBe(surface.id);
      expect(nav().querySelector("[aria-current]")!.textContent).toContain(surface.label);
    }
  });

  it("search_opens_the_palette_and_names_the_chord_that_is_bound_now", () => {
    const view = mountShell();
    const search = within(nav()).getByRole("button", { name: /^Search/ });
    expect(search.textContent).toBe("Search⌘K");
    fireEvent.click(search);
    expect(useWorkspace.getState().paletteOpen).toBe(true);

    // Rebound, the cap follows. Unbound, there is no cap: a key cap is a promise about a key.
    view.rerender(<Shell keymap={keymapFor({ "palette.open": "mod+shift+k" }, [])}><p /></Shell>);
    expect(within(nav()).getByRole("button", { name: /^Search/ }).textContent).toBe("Search⇧⌘K");
    view.rerender(<Shell keymap={keymapFor({ "palette.open": null }, [])}><p /></Shell>);
    expect(within(nav()).getByRole("button", { name: /^Search/ }).textContent).toBe("Search");
  });

  it("review_counts_change_sets_in_its_name_and_draws_no_count_at_zero", async () => {
    // Review's list: the project when it has changes, and each agent's copy in use that git
    // did not report clean. A copy no Thread holds is a leftover, not a change set.
    const worktrees = vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      { path: "/wt/a", branch: "tervin/a", in_use: true, uncommitted: 3 },
      { path: "/wt/b", branch: "tervin/b", in_use: true, uncommitted: 0 },
      { path: "/wt/c", branch: "tervin/c", in_use: false, uncommitted: 5 },
    ] as api.KeptWorktree[]);
    mountShell();
    await act(async () => {});
    // Read again when the project's own status is, not on a timer.
    const asked = worktrees.mock.calls.length;
    expect(within(nav()).getByRole("button", { name: "Review, 1 change set to review" }).textContent).toBe("Review1");

    await act(async () =>
      useWorkspace.setState({
        gitStatus: {
          root: "/p", branch: "main", head_sha: "3f2ad19", detached: false, upstream: null,
          ahead: 0, behind: 0, dirty: true, operation_in_progress: null,
          files: [{ path: "a.ts", stage: "modified" }, { path: "b.ts", stage: "untracked" }],
        } as unknown as api.RepoStatus,
      }),
    );
    expect(worktrees.mock.calls.length).toBe(asked + 1);
    expect(within(nav()).getByRole("button", { name: "Review, 2 change sets to review" }).textContent).toBe("Review2");

    worktrees.mockResolvedValue([]);
    await act(async () => useWorkspace.setState({ gitStatus: null }));
    expect(within(nav()).getByRole("button", { name: "Review" }).textContent).toBe("Review");
  });
});

describe("the waiting slot, in the frame", () => {
  it("the_waiting_slot_is_present_with_nothing_waiting_and_says_so", () => {
    mountShell();
    const slot = within(nav()).getByTestId("waiting-slot");
    expect(slot.textContent).toBe("Nothing is waiting on you");
    // First under the head: the slot is fixed at the top, above every place.
    expect(screen.getByTestId("sidebar-head").nextElementSibling!.contains(slot)).toBe(true);
  });

  it("a_waiting_agent_is_listed_with_what_it_needs_and_a_click_goes_to_it", () => {
    useWorkspace.setState({ surface: "board", threads: { thr_1: waitingThread() } });
    mountShell();
    const slot = within(nav()).getByRole("region", { name: "Waiting on you" });
    const row = within(slot).getByRole("button");
    expect(row.textContent).toBe("claude-1 · questionawaiting input");
    fireEvent.click(row);
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("a_waiting_agent_is_announced_and_not_only_drawn", () => {
    mountShell();
    const region = screen.getByTestId("waiting-announcement");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.textContent).toBe("");

    act(() => useWorkspace.setState({ threads: { thr_1: waitingThread() } }));
    expect(region.textContent).toBe("1 agent is waiting on you");
  });

  it("a_command_finished_elsewhere_is_still_announced", () => {
    mountShell();
    const region = screen.getByTestId("finished-announcement");
    // In the document from the start and empty, which is what makes the sentence arriving
    // an announcement. The top bar held this region until it was removed.
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");

    act(() =>
      useWorkspace.setState({
        finishedBlocks: { pane_1: { blockId: "blk_1", paneId: "pane_1", command: "cargo test", status: "failed" } },
      }),
    );
    expect(region.textContent).toBe("cargo test finished (failed) in a pane you are not looking at");
  });
});

describe("the problem row", () => {
  it("the_problem_row_is_absent_until_a_problem_exists", () => {
    // A daemon that answered and is reachable is not news.
    useWorkspace.setState({ environment: supervisor(null) });
    mountShell();
    expect(screen.queryByTestId("problem-row")).toBeNull();
    expect(problems(useWorkspace.getState())).toEqual([]);

    act(() => useWorkspace.setState({ unseenLogErrors: 2 }));
    const row = screen.getByTestId("problem-row");
    expect(row.textContent).toBe("1 problem2 errors logged since you last opened Diagnostics");
    // A glyph and the words; the colour is not the statement.
    expect(row.querySelector("svg.lucide-triangle-alert")).not.toBeNull();

    fireEvent.click(row);
    expect(useWorkspace.getState().surface).toBe("diagnostics");
    // Looking is what answers it.
    expect(screen.queryByTestId("problem-row")).toBeNull();
  });

  it("a_lost_supervisor_is_a_problem_and_never_an_exit", () => {
    useWorkspace.setState({
      environment: supervisor("the socket closed"),
      unseenLogErrors: 1,
      // Every readout off: readouts are a preference and may not hide this.
      appearance: { ...DEFAULT_APPEARANCE },
    });
    mountShell();
    const row = screen.getByTestId("problem-row");
    expect(row.textContent).toContain("2 problems");
    expect(row.textContent).toContain("Tervin cannot reach the daemon that holds these panes: the socket closed.");
    // The window lost sight of those panes. It did not watch anything end.
    expect(row.textContent).toContain("It cannot say whether their commands are still running.");
    expect(row.textContent).not.toMatch(/exit|ended|stopped|finished|died/i);
  });

  it("a_remote_session_that_has_ended_is_a_problem_that_goes_to_its_pane", () => {
    useWorkspace.setState({
      surface: "board",
      panes: {
        pane_1: { id: "pane_1", title: "build-box", cwd: "/", threadId: null, exited: true, exitCode: null, bell: false, remote: true },
      },
    });
    mountShell();
    const row = screen.getByTestId("problem-row");
    expect(row.textContent).toBe("1 problemThe session to build-box has ended");
    fireEvent.click(row);
    expect(useWorkspace.getState().surface).toBe("terminal");
  });
});

describe("a delivery that failed", () => {
  it("a_failed_delivery_is_a_problem_row_naming_the_channel_and_the_host", () => {
    useWorkspace.setState({
      surface: "board",
      failedDelivery: {
        id: 7,
        event: "approval",
        channel: "slack",
        destination_host: "hooks.slack.com",
        posted_at: "2026-12-17T09:41:00Z",
        outcome: "hooks.slack.com answered 404: no_service",
        ok: false,
        thread_id: null,
        task_id: null,
      },
    });
    mountShell();
    const row = screen.getByTestId("problem-row");
    expect(row.textContent).toContain("slack");
    expect(row.textContent).toContain("hooks.slack.com answered 404: no_service");
    fireEvent.click(row);
    expect(useWorkspace.getState().surface).toBe("settings");
    // Looking is what answers it, as for logged errors.
    expect(screen.queryByTestId("problem-row")).toBeNull();
  });
});

describe("the rail, below a thousand pixels", () => {
  it("is_two_widths_from_one_constant_and_the_window_decides_below_the_breakpoint", () => {
    expect(SIDEBAR_W).toEqual({ rail: 64, full: 256 });
    expect(RAIL_BELOW).toBe(1000);
    expect(sidebarIsRail(1000, true)).toBe(false);
    expect(sidebarIsRail(999, true)).toBe(true);
    // Above it, the person's choice.
    expect(sidebarIsRail(1440, false)).toBe(true);

    mountShell();
    expect(nav().style.getPropertyValue("--sidebar-width") || nav().parentElement!.style.getPropertyValue("--sidebar-width")).toBe("256px");
    act(() => setWindowWidth(900));
    expect(nav().parentElement!.style.getPropertyValue("--sidebar-width")).toBe("64px");
    // The choice is not overwritten by a narrow window, so widening returns to it.
    expect(useWorkspace.getState().railExpanded).toBe(true);
    expect(api.settingsSet).not.toHaveBeenCalled();
    act(() => setWindowWidth(WIDE));
    expect(nav().parentElement!.style.getPropertyValue("--sidebar-width")).toBe("256px");
  });

  it("names_every_control_it_draws_as_an_icon", () => {
    useWorkspace.setState({ threads: { thr_1: waitingThread() }, unseenLogErrors: 1 });
    setWindowWidth(900);
    mountShell();
    const names = within(nav()).getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "1 agent is waiting on you",
      "Terminal", "Board", "Agents", "Review",
      "1 problem: 1 error logged since you last opened Diagnostics",
      "Search",
      "More",
    ]);
    // The mark stands alone in the rail, so there it carries the name.
    expect(within(screen.getByTestId("sidebar-head")).getByRole("img", { name: "Tervin" })).toBeTruthy();
  });
});

describe("what More holds besides places", () => {
  it("reaches_the_keyboard_reference_and_says_which_build_this_is", async () => {
    useWorkspace.setState({
      environment: { version: "2.2.0", project_root: "/Users/dev/Projects/tervin" } as api.ShellEnvironment,
    });
    mountShell();
    const menu = openMore();
    await screen.findByText("Quintin Botes · tervin");
    expect(within(menu).getByTestId("more-version").textContent).toBe("Version 2.2.0");

    act(() => fireEvent.click(within(menu).getByText("Keyboard shortcuts")));
    expect(useWorkspace.getState().referenceOpen).toBe(true);
  });

  it("names_a_newer_release_beside_the_version_and_no_other_answer", async () => {
    const read = (answer: api.NewerVersion["answer"]) =>
      vi.spyOn(api, "newerVersionRead").mockResolvedValue({ on: true, build: "2.2.0", asked_at: null, answer });
    read({ kind: "newer", latest: "2.3.0" });
    mountShell();
    openMore();
    expect((await screen.findByTestId("more-newer")).textContent).toBe("Tervin 2.3.0 is published");
    cleanup();
    read({ kind: "could_not_check", reason: "GitHub answered 500." });
    mountShell();
    openMore();
    await screen.findByText(/Quintin Botes/);
    expect(screen.queryByTestId("more-newer")).toBeNull();
  });

  it("offers_no_account_no_login_and_no_paid_tier", () => {
    mountShell();
    // There is no account, no paid tier and no hosted half, and a row implying one would
    // be a capability claimed by a menu item.
    expect(openMore().textContent).not.toMatch(/log ?out|sign ?(in|out)|upgrade|invite|account|slack/i);
  });
});

describe("what the shell mounts once", () => {
  it("draws_a_toast_that_asks_for_an_answer_with_a_way_to_dismiss_it", () => {
    mountShell();
    act(() => {
      useWorkspace.getState().pushToast({ text: "Type it?", tone: "info", stays: true });
      useWorkspace.getState().pushToast({ text: "Copied.", tone: "info" });
    });
    const asks = screen.getByText("Type it?").closest('[data-slot="toast"]')! as HTMLElement;
    const says = screen.getByText("Copied.").closest('[data-slot="toast"]')! as HTMLElement;
    // Only the one that will not leave by itself needs a way out.
    expect(within(says).queryByRole("button")).toBeNull();
    fireEvent.click(within(asks).getByRole("button", { name: "Dismiss" }));
    expect(asks.hasAttribute("data-leaving")).toBe(true);
  });

  it("puts_the_toast_host_in_the_document_before_there_is_anything_to_say", () => {
    mountShell();
    const host = screen.getByTestId("toast-host");
    expect(host.getAttribute("role")).toBe("log");
    expect(host.getAttribute("aria-live")).toBe("polite");
    expect(host.textContent).toBe("");

    act(() => void useWorkspace.getState().pushNotice("Copied."));
    expect(screen.getByTestId("toast-host").textContent).toContain("Copied.");
  });

  it("draws_the_keyboard_hint_bar_under_the_surface_area_when_the_setting_is_on", () => {
    mountShell();
    expect(screen.queryByTestId("key-hints")).toBeNull();

    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, keyHints: true } }));
    const hints = screen.getByTestId("key-hints");
    const area = screen.getByTestId("surface-area");
    expect(area.parentElement).toBe(hints.parentElement);
    expect(area.compareDocumentPosition(hints) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the readouts the sidebar draws", () => {
  it("are_off_for_a_workspace_that_has_never_been_asked", () => {
    expect(DEFAULT_APPEARANCE.readouts).toEqual({
      tokens: false,
      cost: false,
      load: false,
      versions: false,
    });
  });

  it("draws_token_use_only_while_its_switch_is_on_and_never_a_daemon_dot", () => {
    // A healthy daemon is Diagnostics' to say, in words; a lost one is the problem row's.
    useWorkspace.setState({ environment: supervisor(null) });
    mountShell();
    expect(screen.queryByTestId("sidebar-readouts")).toBeNull();
    expect(screen.queryByTestId("health-dot")).toBeNull();

    act(() =>
      useWorkspace.setState({
        appearance: {
          ...DEFAULT_APPEARANCE,
          readouts: { tokens: true, cost: false, load: false, versions: false },
        },
      }),
    );
    expect(screen.getByTestId("sidebar-readouts")).toBeTruthy();
    expect(screen.queryByTestId("health-dot")).toBeNull();
  });
});

describe("where a launch lands", () => {
  it("opens_on_the_terminal_with_the_sidebar_at_its_full_width", () => {
    // The store's own initial state, which is what every launch starts from.
    expect(useWorkspace.getInitialState().surface).toBe("terminal");
    expect(useWorkspace.getInitialState().railExpanded).toBe(true);
  });
});
