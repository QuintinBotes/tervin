/**
 * @vitest-environment jsdom
 *
 * Moving a running tab or pane to another window (#980), from both windows' side.
 *
 * The two windows are two pages of one process, so here they are the whole application mounted
 * twice, one after the other, with nothing between them but the bytes the first gave
 * `pane_move_send`. What the host does with the pane's output in between is
 * `crates/tervin-app/tests/pane_move.rs`, against real PTYs.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import App, { runAction } from "./App";
import { sendToWindow, serialisePane } from "./components/TerminalPane";
import * as api from "./lib/api";
import { newSpace, standAt } from "./lib/asides";
import { listPanes, type PaneNode } from "./lib/panes";
import { useWorkspace } from "./lib/store";

interface Shell {
  out: (bytes: Uint8Array) => void;
  held: (move: number) => void;
}

/** Each spawned pane's channel, by the host's id. */
const shells = new Map<string, Shell>();
/** What this window listens for. */
const heard = new Map<string, Set<(payload: never) => void>>();
let parcel: ArrayBuffer | null = null;

const emit = (event: string, payload: unknown) => act(() => heard.get(event)?.forEach((on) => on(payload as never)));
const bytes = (text: string) => new TextEncoder().encode(text);
const store = () => useWorkspace.getState();
const paneOf = (backendId: string) => Object.values(store().panes).find((p) => p.backendId === backendId)!.id;
const notices = () => store().notices.map((n) => (typeof n === "string" ? n : JSON.stringify(n))).join("\n");

function host(): void {
  vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
    const on = heard.get(event) ?? new Set();
    heard.set(event, on);
    on.add(handler as (payload: never) => void);
    return () => void on.delete(handler as (payload: never) => void);
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, out, held) => {
    const pane_id = `backend_${shells.size + 1}`;
    shells.set(pane_id, { out, held: held! });
    return { pane_id, shell: "zsh", integration_installed: true, integration_note: null } as api.SpawnResponse;
  });
  // Tauri's own class, which needs Tauri to be made. What it is given is what a window gives.
  vi.spyOn(api, "outputChannel").mockImplementation(
    (out) => ({ onmessage: (said: ArrayBuffer) => out(new Uint8Array(said)) }) as unknown as api.OutputChannel,
  );
  vi.spyOn(api, "paneMoveWindows").mockResolvedValue([]);
  vi.spyOn(api, "paneMoveListening").mockResolvedValue(false);
  vi.spyOn(api, "paneMoveBegin").mockImplementation(async (panes) => {
    for (const pane of panes) shells.get(pane)!.held(7);
    return { id: 7, window: "main-2" };
  });
  vi.spyOn(api, "paneMoveSend").mockImplementation(async (_move, sent) => {
    parcel = sent.slice().buffer;
  });
  vi.spyOn(api, "paneMoveGiveUp").mockResolvedValue(undefined);
  vi.spyOn(api, "paneMoveEmptied").mockResolvedValue(undefined);
  vi.spyOn(api, "paneMoveParcel").mockImplementation(async () => parcel!);
  vi.spyOn(api, "paneMoveTake").mockResolvedValue([]);
}

/** The window as it opens, with its shells answered. */
async function open(count = 1) {
  const view = await mountApp();
  await waitFor(() => expect(Object.values(store().panes).filter((p) => p.backendId)).toHaveLength(count));
  return view;
}

async function feed(backendId: string, text: string) {
  const pane = paneOf(backendId);
  act(() => shells.get(backendId)!.out(bytes(text)));
  await waitFor(() => expect(serialisePane(pane)).toContain(text));
}

/** The other window, opened for the move, with nothing of the first left on the page. */
async function otherWindow() {
  cleanup();
  heard.clear();
  resetWorkspace();
  vi.mocked(api.ptySpawn).mockClear();
  vi.mocked(api.ptyClose).mockClear();
  vi.mocked(api.paneMoveListening).mockClear().mockResolvedValue(true);
  const view = render(<App />);
  await waitFor(() => expect(api.paneMoveListening).toHaveBeenCalled());
  return view;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  shells.clear();
  heard.clear();
  parcel = null;
  host();
});

afterEach(cleanup);

async function secondTab() {
  act(() => void store().addTab());
  await act(async () => {
    store().addPane({ id: "ui-second", title: "Shell", cwd: "/proj/second", threadId: null, exited: false, exitCode: null, bell: false });
  });
  await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
  return store().tabs[1]!.id;
}

describe("moving a running tab to another window", () => {
  it("leaves_this_window_without_closing_the_shell_and_is_drawn_by_the_other", async () => {
    await open();
    const tab = await secondTab();
    act(() => {
      store().renameTab(tab, "deploy");
      store().setTabsPinned([tab], true);
      store().setTabsMuted([tab], true);
    });
    await feed("backend_2", "SAID-BEFORE");
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));

    expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_2"], "main-2");
    expect(store().tabs.map((t) => t.id)).not.toContain(tab);
    expect(store().panes["ui-second"]).toBeUndefined();
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.paneMoveEmptied).not.toHaveBeenCalled();

    await otherWindow();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    // No shell of its own, and no session of its own: only what it was opened for.
    expect(api.ptySpawn).not.toHaveBeenCalled();
    expect(store().tabs).toHaveLength(1);
    expect(store().tabs[0]).toMatchObject({ title: "deploy", pinned: true, muted: true });
    expect(store().activeTabId).toBe(store().tabs[0]!.id);
    expect(serialisePane("ui-second")).toContain("SAID-BEFORE");

    // What it says next comes down the channel this window gave.
    const [, channels] = vi.mocked(api.paneMoveTake).mock.calls[0]!;
    expect(channels.map(([pane]) => pane)).toEqual(["backend_2"]);
    act(() => channels[0]![1].onmessage(bytes("SAID-AFTER").buffer as ArrayBuffer));
    await waitFor(() => expect(serialisePane("ui-second")).toContain("SAID-BEFORESAID-AFTER"));
    // And closing it here ends it, because it is this window's now.
    act(() => store().closeTab(store().tabs[0]!.id));
    expect(api.ptyClose).toHaveBeenCalledWith("backend_2");
  });

  it("goes_on_here_when_the_other_window_does_not_take_it", async () => {
    await open();
    const tab = await secondTab();
    await feed("backend_2", "SAID-BEFORE");
    vi.mocked(api.paneMoveSend).mockImplementation(async () => {
      // An exit while it was away is this window's to show, once the pane is back.
      heard.get("pane://exited")?.forEach((on) => on({ paneId: "backend_2", exitCode: 3 } as never));
      expect(store().panes["ui-second"]?.exited).toBe(false);
      // And so is a command that began and ended before the answer came back.
      const block = {
        ...{ id: "b1", pane_id: "backend_2", thread_id: null, command: "true", cwd: "/proj", host: "local" },
        ...{ project: null, started_at: "2026-12-28T00:00:00Z", duration_ms: 1, exit_code: 0, status: "running" },
        ...{ bookmarked: false, tags: [], note: null, output_total: 0, output_truncated: false, git_branch: null },
        ...{ error_count: 0, warning_count: 0, tests: null, ports: [], preview: "" },
      };
      heard.get("block://started")?.forEach((on) => on(block as never));
      heard.get("block://finished")?.forEach((on) => on({ ...block, status: "succeeded" } as never));
      throw { code: "pane_move_returned", message: "The other window closed." };
    });
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    expect(store().tabs.map((t) => t.id)).toContain(tab);
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.paneMoveGiveUp).toHaveBeenCalledWith(7, expect.stringContaining("The other window closed."));
    expect(notices()).toContain("Not moved; it goes on here. The other window closed.");
    expect(store().panes["ui-second"]).toMatchObject({ exited: true, exitCode: 3 });
    await waitFor(() => expect(store().runningBlocks).toEqual({}));
    expect(serialisePane("ui-second")).toContain("SAID-BEFORE");
  });

  it("a_window_that_could_not_take_it_takes_its_half_made_tab_away_and_ends_nothing", async () => {
    await open();
    const tab = await secondTab();
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));

    await otherWindow();
    vi.mocked(api.paneMoveTake).mockRejectedValue({ code: "pane_move_over", message: "It went back." });
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(api.paneMoveGiveUp).toHaveBeenCalled());
    await waitFor(() => expect(store().tabs).toHaveLength(0));
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("tells_the_host_when_the_last_tab_has_gone", async () => {
    await open();
    await act(() => sendToWindow([{ tabId: store().tabs[0]!.id }], "main"));
    expect(store().tabs).toHaveLength(0);
    expect(api.paneMoveEmptied).toHaveBeenCalledTimes(1);
  });

  it("several_tabs_go_to_the_one_window_that_opened_for_the_first", async () => {
    await open();
    const tab = await secondTab();
    act(() => {
      store().setTabGroup(tab, "work");
      store().addTab();
    });
    await act(() => sendToWindow([{ tabId: store().tabs[0]!.id }, { tabId: tab }], null));
    expect(vi.mocked(api.paneMoveBegin).mock.calls.map(([, to]) => to)).toEqual([null, "main-2"]);

    await otherWindow();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    expect(store().tabs[0]!.group).toBe("work");
  });

  it("an_agent_waiting_in_it_is_still_waiting_and_is_not_announced_again", async () => {
    await open();
    const tab = await secondTab();
    act(() => {
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, "ui-second": { ...s.panes["ui-second"]!, threadId: "thread-1", bell: true } },
        clipboardRequests: [{ id: "asked", paneId: "ui-second", host: "local", selection: "c", text: "x", bytes: 1 }],
      }));
    });
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    expect(store().clipboardRequests).toEqual([]);
    await otherWindow();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    expect(store().panes["ui-second"]).toMatchObject({ threadId: "thread-1", bell: false });
    // A program's question that nobody answered is asked in the window its pane is in now.
    expect(store().clipboardRequests.map((r) => r.id)).toEqual(["asked"]);
  });
});

describe("while it is on its way", () => {
  /** The other window, with the pane drawn and the host not yet asked, or not yet answering. */
  async function arriving() {
    await open();
    const tab = await secondTab();
    await feed("backend_2", "SAID-BEFORE");
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    const view = await otherWindow();
    let answer!: (secure: string[]) => void;
    vi.mocked(api.paneMoveTake).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    vi.mocked(api.ptyWrite).mockClear();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(api.paneMoveTake).toHaveBeenCalled());
    return { view, taken: (secure: string[] = []) => act(async () => answer(secure)) };
  }

  it("what_is_typed_at_it_goes_to_the_host_at_once_and_none_of_it_is_saved_here", async () => {
    const { view, taken } = await arriving();
    const input = view.container.querySelector<HTMLTextAreaElement>(".terminal-surface .xterm-helper-textarea")!;
    fireEvent.keyDown(input, { key: "a", keyCode: 65 });
    fireEvent.keyPress(input, { key: "a", charCode: 97 });
    // One queue for both windows, so what each types keeps its order and a failed move loses none.
    await waitFor(() => expect(api.ptyWrite).toHaveBeenCalledWith("backend_2", bytes("a")));
    // It may be a password prompt, and only the window that has the pane knows.
    expect(serialisePane("ui-second")).toBeNull();
    await taken(["backend_2"]);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    expect(store().panes["ui-second"]?.secureInput).toBe(true);
    expect(serialisePane("ui-second")).toContain("SAID-BEFORE");
  });

  it("closing_its_tab_in_the_other_window_ends_it_only_once_it_is_that_windows", async () => {
    const { taken } = await arriving();
    act(() => store().closeTab(store().tabs[0]!.id));
    await act(async () => {});
    expect(api.ptyClose).not.toHaveBeenCalled();
    await taken();
    await waitFor(() => expect(api.ptyClose).toHaveBeenCalledWith("backend_2"));
  });

  it("a_program_that_ended_meanwhile_leaves_no_session_to_take_back", async () => {
    const { taken } = await arriving();
    emit("pane://exited", { paneId: "backend_2", exitCode: 0 });
    await taken();
    await waitFor(() => expect(serialisePane("ui-second")).toContain("SAID-BEFORE"));
    expect(store().panes["ui-second"]).toMatchObject({ exited: true });
    expect(store().panes["ui-second"]?.backendId).toBeUndefined();
  });

  it("a_pane_opened_beside_it_meanwhile_stays_and_is_not_closed", async () => {
    await open();
    const tab = await secondTab();
    vi.mocked(api.paneMoveSend).mockImplementation(async () => {
      act(() => {
        store().setActiveTab(tab);
        store().splitFocusedPane("row", { id: "ui-third", title: "Shell", cwd: "/proj/third", threadId: null, exited: false, exitCode: null, bell: false });
      });
      await waitFor(() => expect(store().panes["ui-third"]?.backendId).toBe("backend_3"));
    });
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    expect(store().panes["ui-second"]).toBeUndefined();
    expect(listPanes(store().tabs.find((t) => t.id === tab)!.root!)).toEqual(["ui-third"]);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("the_word_for_an_older_move_is_not_taken_for_this_one", async () => {
    await open();
    const tab = await secondTab();
    vi.mocked(api.paneMoveBegin).mockImplementation(async () => {
      shells.get("backend_2")!.held(8);
      return { id: 9, window: "main-2" };
    });
    const moving = act(() => sendToWindow([{ tabId: tab }], "main-2"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.paneMoveSend).not.toHaveBeenCalled();
    shells.get("backend_2")!.held(9);
    await moving;
    expect(api.paneMoveSend).toHaveBeenCalledTimes(1);
  });

  it("a_command_that_ended_between_the_two_windows_is_not_shown_running", async () => {
    await open();
    const tab = await secondTab();
    act(() =>
      useWorkspace.setState({
        runningBlocks: { b1: { blockId: "b1", paneId: "ui-second", command: "make" } as never },
      }),
    );
    vi.spyOn(api, "blockGet").mockResolvedValue({ id: "b1", pane_id: "backend_2", command: "make", status: "failed", exit_code: 2 } as api.Block);
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    await otherWindow();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    await waitFor(() => expect(Object.keys(store().runningBlocks)).toEqual([]));
  });
});

describe("moving one pane of several", () => {
  it("leaves_the_rest_of_its_tab_where_it_was", async () => {
    await open();
    await act(async () => {
      store().splitFocusedPane("row", { id: "ui-second", title: "Shell", cwd: "/proj/second", threadId: null, exited: false, exitCode: null, bell: false });
    });
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    act(() => store().setActivePane("ui-second"));
    await act(async () => void runAction("pane.window", "ui-second"));
    await waitFor(() => expect(store().panes["ui-second"]).toBeUndefined());
    expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_2"], null);
    expect(store().tabs).toHaveLength(1);
    expect(listPanes(store().tabs[0]!.root!)).toEqual([paneOf("backend_1")]);
    expect(api.ptyClose).not.toHaveBeenCalled();
    // The split that made it is a change to panes that are not here any more, and no process ended.
    await act(async () => void runAction("pane.undo", null));
    expect(notices()).toContain("The panes have changed since");
  });
});

describe("with spaces, and docked and floating panes (#930)", () => {
  const shell = (id: string) => ({ id, title: "Shell", cwd: "/proj/x", threadId: null, exited: false, exitCode: null, bell: false });
  const float = (over: string) => ({ kind: "float" as const, over, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } });

  /** One tab with a pane floating over it, which has the keyboard. */
  async function floating() {
    const view = await open();
    await act(async () => store().splitFocusedPane("row", shell("ui-second")));
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    const under = store().tabs[0]!.id;
    await act(async () => void standAt(useWorkspace, "ui-second", float(under)));
    return { view, under };
  }

  /** The other window with a tab of its own that has the id `named`, as each window counts its own. */
  async function otherWith(named: string) {
    await otherWindow();
    await act(async () => {
      store().addTab();
      store().addPane({ ...shell("ui-there"), backendId: "backend_9", exited: true });
      useWorkspace.setState((s) => ({ tabs: s.tabs.map((tab) => ({ ...tab, id: named })), activeTabId: named }));
    });
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    return store().tabs.find((tab) => tab.root && listPanes(tab.root).includes("ui-second"))!;
  }

  it("a_floating_pane_arrives_as_a_tab_and_over_no_tab_that_has_the_same_id_there", async () => {
    const { under } = await floating();
    await feed("backend_2", "SAID-FLOATING");
    await act(async () => void runAction("pane.window", "ui-second"));
    await waitFor(() => expect(store().panes["ui-second"]).toBeUndefined());
    expect(store().tabs.map((tab) => tab.id)).toEqual([under]);
    expect(store().activeTabId).toBe(under);
    expect(api.ptyClose).not.toHaveBeenCalled();

    const arrived = await otherWith(under);
    expect(arrived.aside).toBeUndefined();
    expect(store().activeTabId).toBe(arrived.id);
    expect(serialisePane("ui-second")).toContain("SAID-FLOATING");
  });

  it("move_tab_takes_the_tab_under_a_floating_pane_which_stays_and_runs_on_as_a_tab", async () => {
    const { under } = await floating();
    expect(store().activeTabId).not.toBe(under);
    await act(async () => void runAction("tab.window", null));
    await waitFor(() => expect(store().tabs.map((tab) => tab.id)).not.toContain(under));
    expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_1"], null);
    expect(store().tabs).toHaveLength(1);
    expect(store().tabs[0]!.aside).toBeUndefined();
    expect(store().tabs[0]!.activePaneId).toBe("ui-second");
    expect(api.ptyClose).not.toHaveBeenCalled();
    // A pane that was moved keeps its terminal until it is closed, and the next test uses its name.
    act(() => store().closeTab(store().tabs[0]!.id));
  });

  it("a_tab_in_a_space_arrives_in_the_space_on_screen_there_and_you_stay_in_yours", async () => {
    await open();
    await act(async () => newSpace(useWorkspace, shell("ui-other")));
    await waitFor(() => expect(store().panes["ui-other"]?.backendId).toBe("backend_2"));
    await act(async () => store().addTab());
    await act(async () => store().addPane(shell("ui-second")));
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_3"));
    const space = store().tabs.find((tab) => tab.id === store().activeTabId)!.space;
    await act(() => sendToWindow([{ tabId: store().activeTabId! }], "main-2"));
    expect(store().tabs.find((tab) => tab.id === store().activeTabId)).toMatchObject({ space, activePaneId: "ui-other" });

    await otherWindow();
    await act(async () => {
      store().addTab();
      store().addPane({ ...shell("ui-there"), exited: true });
      newSpace(useWorkspace, { ...shell("ui-there-too"), exited: true });
    });
    const here = store().tabs.find((tab) => tab.id === store().activeTabId)!.space;
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_3"));
    const arrived = store().tabs.find((tab) => tab.root && listPanes(tab.root).includes("ui-second"))!;
    expect(arrived.space).toBe(here);
    expect(here).not.toBe(space);
    expect(store().activeTabId).toBe(arrived.id);
  });

  it("the_bar_let_go_outside_the_window_takes_every_pane_that_floats_there", async () => {
    const { view } = await floating();
    await act(async () => {
      store().setActivePane("ui-second");
      store().splitFocusedPane("row", shell("ui-beside"));
    });
    await waitFor(() => expect(store().panes["ui-beside"]?.backendId).toBe("backend_3"));
    const bar = view.container.querySelector('[data-testid="aside-bar"]')!;
    fireEvent.pointerDown(bar, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 60, clientY: 60 });
    await act(async () => void fireEvent.pointerUp(window, { pointerId: 1, clientX: -200, clientY: 40 }));
    await waitFor(() => expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_2", "backend_3"], null));
  });
});

describe("what stays, and why", () => {
  it.each([
    ["a tmux tab", { tmuxCc: { connection: "c" } }, "A tmux tab stays in the window that attached it."],
    ["a pane its supervisor lost", { supervisorLost: "gone" }, "Tervin cannot reach this pane's session"],
    ["a pane still starting", { backendId: undefined }, "This tab has not finished opening."],
    ["a pane that ended", { backendId: undefined, exited: true }, "What ran here has ended"],
  ])("%s_is_refused_with_its_reason", async (_what, over, why) => {
    await open();
    const tab = await secondTab();
    act(() =>
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, "ui-second": { ...s.panes["ui-second"]!, ...(over as object) } },
      })),
    );
    await act(() => sendToWindow([{ tabId: tab }], "main-2"));
    expect(notices()).toContain(why);
    expect(api.paneMoveBegin).not.toHaveBeenCalled();
    expect(store().tabs).toHaveLength(2);
  });

  it("a_split_that_arrives_beside_one_of_this_windows_own_does_not_share_its_divider", async () => {
    await open();
    await act(async () => {
      store().splitFocusedPane("row", { id: "ui-second", title: "Shell", cwd: "/proj/second", threadId: null, exited: false, exitCode: null, bell: false });
    });
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    const ids = (node: PaneNode): string[] => [node.id, ...(node.type === "split" ? node.children.flatMap(ids) : [])];
    const sent = ids(store().tabs[0]!.root!);
    await act(() => sendToWindow([{ tabId: store().tabs[0]!.id }], "main-2"));
    await otherWindow();
    emit("pane-move://arriving", 7);
    await waitFor(() => expect(store().panes["ui-second"]?.backendId).toBe("backend_2"));
    const root = store().tabs[0]!.root!;
    expect(listPanes(root)).toHaveLength(2);
    expect(ids(root).filter((id) => sent.includes(id))).toEqual([]);
  });

  it("the_only_tab_of_a_window_does_not_go_to_a_new_one", async () => {
    await open();
    await act(async () => void runAction("tab.window", null));
    expect(notices()).toContain("this is the only tab here");
    expect(api.paneMoveBegin).not.toHaveBeenCalled();
  });
});

describe("the ways to it", () => {
  const drag = async (tab: Element, to: { clientX: number; clientY: number }, end: "pointerup" | "Escape" = "pointerup") => {
    fireEvent.pointerDown(tab, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(window, { pointerId: 1, ...to });
    if (end === "Escape") fireEvent.keyDown(document.body, { key: "Escape" });
    await act(async () => void fireEvent.pointerUp(window, { pointerId: 1, ...to }));
  };

  it("a_tab_let_go_outside_the_window_goes_to_the_one_under_the_pointer_or_a_new_one", async () => {
    const view = await open();
    const tab = await secondTab();
    const strip = view.container.querySelector(`[data-tab="${tab}"]`)!;
    await drag(strip, { clientX: 300, clientY: 300 });
    await drag(strip, { clientX: -200, clientY: 40 }, "Escape");
    // Over another tab on the way out, as every drag from a strip at the window's edge is.
    const over = view.container.querySelector(`[data-tab="${store().tabs[0]!.id}"]`)!;
    vi.spyOn(over, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 100));
    expect(api.paneMoveBegin).not.toHaveBeenCalled();

    vi.mocked(api.paneMoveWindows).mockResolvedValue([
      { label: "main-3", number: 3, folders: [], under_pointer: false },
      { label: "main-2", number: 2, folders: [], under_pointer: true },
    ]);
    fireEvent.pointerDown(strip, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 60, clientY: 60 });
    await act(async () => void fireEvent.pointerUp(window, { pointerId: 1, clientX: -200, clientY: 40 }));
    await waitFor(() => expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_2"], "main-2"));
  });

  it("the_tabs_menu_names_a_new_window_and_each_one_that_is_open", async () => {
    vi.mocked(api.paneMoveWindows).mockResolvedValue([
      { label: "main-2", number: 2, folders: ["api"], under_pointer: false },
    ]);
    const view = await open();
    const tab = await secondTab();
    fireEvent.contextMenu(view.container.querySelector(`[data-tab="${tab}"]`)!);
    expect(view.getByText("Move tab to new window")).toBeTruthy();
    const row = await view.findByText("Move tab to window 2 (api)");
    await act(async () => void fireEvent.click(row));
    await waitFor(() => expect(api.paneMoveBegin).toHaveBeenCalledWith(["backend_2"], "main-2"));
  });
});
