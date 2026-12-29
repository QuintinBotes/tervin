/**
 * @vitest-environment jsdom
 *
 * What the window does with a pane or tab verb the host has already let through (#557).
 *
 * The host puts `focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane`, the group verbs (#572) and
 * `rename-tab` to Tervin Rules, audits them and checks a close against what it saw running,
 * then emits `ctl://window` naming the pane by its backend id. This mounts the whole
 * application with the PTY boundary stubbed as `app.zoom.dom.test.tsx` stubs it, so the event
 * names a pane the way the host would, and reads the store for the effect.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { terminalIn } from "./components/TerminalPane";
import { listPanes } from "./lib/panes";
import { useWorkspace, type Pane } from "./lib/store";

let spawnCount = 0;
let handlers: Map<string, (payload: unknown) => void>;
let run = 0;

function backend(): void {
  spawnCount = 0;
  handlers = new Map();
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    handlers.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawnCount += 1;
    return {
      pane_id: `backend-${request.cwd ?? ""}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
}

async function settle(ticks = 6): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((r) => setTimeout(r, 1));
  });
}

async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawnCount < count; i++) await settle(1);
  if (spawnCount < count) throw new Error(`only ${spawnCount} of ${count} panes spawned`);
  await settle();
}

function shell(cwd: string): Pane {
  return {
    id: `pane-${cwd}`,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** Two panes side by side in the first tab, the keyboard in the first, and a second tab in front. */
async function twoTabs(): Promise<{ first: string; second: string; secondBackend: string }> {
  await panesReady(1);
  const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!.id;
  const second = shell(`/second-${run}`);
  await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
  await panesReady(2);
  await act(async () => useWorkspace.getState().setActivePane(first));
  await act(async () => {
    useWorkspace.getState().addTab();
    useWorkspace.getState().addPane(shell(`/other-${run}`));
  });
  await panesReady(3);
  return { first, second: second.id, secondBackend: `backend-${second.cwd}` };
}

async function fromTheHost(
  verb: api.CtlWindowAct["verb"],
  paneId: string,
  name?: string,
  close: Pick<api.CtlWindowAct, "ending" | "panes" | "split"> = {},
) {
  const handler = handlers.get(api.CTL_WINDOW_EVENT);
  if (!handler) throw new Error("App registered no ctl://window listener");
  await act(async () =>
    handler({ verb, paneId, name: name ?? null, actor: "external tool “agent-x”", ...close }),
  );
  await settle();
}

/** A command the window sees running in `paneId`, as `block://started` leaves it. */
function running(paneId: string): void {
  useWorkspace.setState((s) => ({
    runningBlocks: {
      ...s.runningBlocks,
      [`block-${paneId}`]: { blockId: `block-${paneId}`, paneId, command: "make", startedAt: 1 },
    },
  }));
}

function tabOf(paneId: string) {
  return useWorkspace.getState().tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  run += 1;
  vi.restoreAllMocks();
  resetWorkspace();
  backend();
});

afterEach(cleanup);

describe("a pane or tab verb from outside", () => {
  it("a_focus_pane_brings_its_tab_forward_and_puts_the_keyboard_in_that_pane", async () => {
    await mountApp();
    const { second, secondBackend } = await twoTabs();
    await fromTheHost("focus-pane", secondBackend);
    const s = useWorkspace.getState();
    expect(s.activeTabId).toBe(tabOf(second)!.id);
    expect(tabOf(second)!.activePaneId).toBe(second);
  });

  it("a_close_pane_removes_that_pane_without_asking_and_says_who_did_it", async () => {
    await mountApp();
    const { first, second, secondBackend } = await twoTabs();
    await fromTheHost("close-pane", secondBackend);
    const s = useWorkspace.getState();
    expect(s.panes[second]).toBeUndefined();
    expect(s.panes[first]).toBeDefined();
    expect(s.pendingClose).toBeNull();
    expect(s.notices.some((n) => n.includes("agent-x") && n.includes("close-pane"))).toBe(true);
  });

  it("a_rename_tab_names_the_tab_holding_the_pane_and_a_close_tab_takes_all_of_it", async () => {
    await mountApp();
    const { first, second, secondBackend } = await twoTabs();
    await fromTheHost("rename-tab", secondBackend, "build");
    expect(tabOf(second)!.title).toBe("build");
    expect(tabOf(second)!.titlePinned).toBe(true);
    await fromTheHost("close-tab", secondBackend, undefined, {
      panes: [`backend-.`, secondBackend],
    });
    const s = useWorkspace.getState();
    expect(s.panes[first]).toBeUndefined();
    expect(s.panes[second]).toBeUndefined();
    expect(s.tabs).toHaveLength(1);
  });

  it("a_group_tab_groups_the_tab_and_the_group_collapses_expands_and_is_left", async () => {
    await mountApp();
    const { second, secondBackend } = await twoTabs();
    await fromTheHost("group-tab", secondBackend, "api");
    expect(tabOf(second)!.group).toBe("api");
    await fromTheHost("collapse-group", secondBackend);
    expect(tabOf(second)!.groupCollapsed).toBe(true);
    await fromTheHost("expand-group", secondBackend);
    expect(tabOf(second)!.groupCollapsed).toBeUndefined();
    await fromTheHost("group-tab", secondBackend, "");
    expect(tabOf(second)!.group).toBeUndefined();
    expect(useWorkspace.getState().notices.some((n) => n.includes("group-tab"))).toBe(true);
  });

  it("a_close_is_refused_when_a_command_started_after_the_host_looked", async () => {
    await mountApp();
    const { second, secondBackend } = await twoTabs();
    running(second);
    await fromTheHost("close-pane", secondBackend);
    expect(useWorkspace.getState().panes[second]).toBeDefined();
    expect(useWorkspace.getState().notices.some((n) => n.startsWith("Nothing was closed"))).toBe(true);
    // A rule that allowed ending work is what lets it through.
    await fromTheHost("close-pane", secondBackend, undefined, { ending: true });
    expect(useWorkspace.getState().panes[second]).toBeUndefined();
  });

  it("a_close_tab_is_refused_when_the_tab_is_not_the_one_the_host_checked", async () => {
    await mountApp();
    const { first, second, secondBackend } = await twoTabs();
    await fromTheHost("close-tab", secondBackend, undefined, { panes: [secondBackend] });
    expect(useWorkspace.getState().panes[first]).toBeDefined();
    expect(useWorkspace.getState().panes[second]).toBeDefined();
  });

  const split = { direction: "down" as const, cwd: "/asked", token: "place-1" };

  it("a_split_pane_opens_beside_the_pane_that_asked_and_the_keyboard_stays_where_it_was", async () => {
    await mountApp();
    const { first, second, secondBackend } = await twoTabs();
    const { activeTabId, surface } = useWorkspace.getState();
    await act(async () =>
      useWorkspace.setState((s) => ({
        tabs: s.tabs.map((t) => (t.id === tabOf(second)!.id ? { ...t, zoomedPaneId: first } : t)),
      })),
    );
    await fromTheHost("split-pane", secondBackend, undefined, { split });
    await panesReady(4);

    const s = useWorkspace.getState();
    const tab = tabOf(second)!;
    // Beside the one that asked, which is not the focused one, and below it as it said.
    const root = tab.root!;
    if (root.type !== "split") throw new Error("the tab is one pane");
    const half = root.children[1]!;
    if (half.type !== "split") throw new Error("the asking pane was not split");
    expect(half.direction).toBe("column");
    expect(listPanes(half)[0]).toBe(second);
    expect([s.activeTabId, tab.activePaneId, tab.zoomedPaneId, s.surface]).toEqual([
      activeTabId,
      first,
      first,
      surface,
    ]);
    // Told to the host by the place it held, in the folder it checked, with nothing to type.
    const [request] = vi.mocked(api.ptySpawn).mock.calls.at(-1)!;
    expect(request).toMatchObject({ cwd: "/asked", split_token: "place-1" });
    expect(s.panes[listPanes(half)[1]!]!.heldCommand).toBeUndefined();
    // The shell that asked is the same one: splitting it did not start it again.
    expect(spawnCount).toBe(4);
    expect(s.notices.some((n) => n.includes("agent-x") && n.includes("split-pane"))).toBe(true);
  });

  /** A pane in front with the keyboard, which is the one that asks. */
  async function asker(): Promise<{ asking: string; asker: string }> {
    await mountApp();
    await panesReady(1);
    const pane = shell(`/asking-${run}`);
    await act(async () => useWorkspace.getState().addPane(pane, useWorkspace.getState().addTab()));
    await panesReady(2);
    return { asking: pane.id, asker: `backend-${pane.cwd}` };
  }

  it("a_split_beside_the_focused_pane_leaves_the_keyboard_in_the_composer_or_in_that_pane", async () => {
    const { asking, asker: from } = await asker();
    const box = document.querySelector<HTMLElement>("textarea:not(.xterm-helper-textarea)")!;
    await act(async () => box.focus());
    await fromTheHost("split-pane", from, undefined, { split });
    await panesReady(3);
    expect(document.activeElement).toBe(box);

    // And where the pane itself had it, it still has it after being drawn in a new place.
    const typing = () => terminalIn(asking, null)!.textarea!;
    await act(async () => typing().focus());
    await fromTheHost("split-pane", from, undefined, { split: { ...split, cwd: "/third" } });
    await panesReady(4);
    expect(document.activeElement).toBe(typing());
    expect(tabOf(asking)!.activePaneId).toBe(asking);
  });

  it("closing_the_pane_beside_the_focused_one_leaves_the_keyboard_in_the_composer", async () => {
    const { asking, asker: from } = await asker();
    const cwd = `/member-${run}`;
    await fromTheHost("split-pane", from, undefined, { split: { ...split, cwd } });
    await panesReady(3);
    const box = document.querySelector<HTMLElement>("textarea:not(.xterm-helper-textarea)")!;
    await act(async () => box.focus());
    await fromTheHost("close-pane", `backend-${cwd}`);
    expect(listPanes(tabOf(asking)!.root!)).toEqual([asking]);
    expect(document.activeElement).toBe(box);
  });

  it("a_split_nobody_pressed_for_holds_a_default_profile_that_starts_an_agent", async () => {
    const { asker: from } = await asker();
    vi.spyOn(api, "agentsOverview").mockResolvedValue({ agent_programs: ["claude"] } as never);
    useWorkspace.setState({
      terminalProfiles: { default_profile: "p", profiles: [{ id: "p", name: "Agent" }] },
      defaultTerminalLaunch: { program: "claude", args: [], env: [], cwd: null },
    } as never);
    await fromTheHost("split-pane", from, undefined, { split });
    await panesReady(3);
    const made = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === "/asked")!;
    expect(made.program).toBeUndefined();
    expect(made.heldCommand).toMatchObject({ program: "claude" });
    const [request] = vi.mocked(api.ptySpawn).mock.calls.at(-1)!;
    expect(request).toMatchObject({ program: null, split_token: "place-1" });
  });

  it("a_tab_a_tool_opens_holds_a_default_profile_that_starts_an_agent", async () => {
    await mountApp();
    await panesReady(1);
    vi.spyOn(api, "agentsOverview").mockResolvedValue({ agent_programs: ["claude"] } as never);
    useWorkspace.setState({
      terminalProfiles: { default_profile: "p", profiles: [{ id: "p", name: "Agent" }] },
      defaultTerminalLaunch: { program: "claude", args: [], env: [], cwd: null },
    } as never);
    const before = useWorkspace.getState().tabs.length;
    await act(async () => handlers.get(api.CTL_OPEN_TAB_EVENT)!({ cwd: "/asked" }));
    await panesReady(2);
    const s = useWorkspace.getState();
    const made = Object.values(s.panes).find((p) => p.cwd === "/asked")!;
    expect(made.program).toBeUndefined();
    expect(made.heldCommand).toMatchObject({ program: "claude" });
    expect(s.tabs).toHaveLength(before + 1);
    expect(tabOf(made.id)!.id).toBe(s.activeTabId);
    const [request] = vi.mocked(api.ptySpawn).mock.calls.at(-1)!;
    expect(request).toMatchObject({ program: null, cwd: "/asked" });
  });

  it("a_tab_closed_before_its_pane_was_ready_is_not_opened_again", async () => {
    await mountApp();
    await panesReady(1);
    let answer = (_: unknown) => {};
    vi.spyOn(api, "agentsOverview").mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
    useWorkspace.setState({
      terminalProfiles: { default_profile: "p", profiles: [{ id: "p", name: "Agent" }] },
      defaultTerminalLaunch: { program: "claude", args: [], env: [], cwd: null },
    } as never);
    const before = useWorkspace.getState().tabs.map((t) => t.id);
    await act(async () => handlers.get(api.CTL_OPEN_TAB_EVENT)!({ cwd: "/asked" }));
    const opened = useWorkspace.getState().tabs.find((t) => !before.includes(t.id))!;
    await act(async () => useWorkspace.getState().closeTab(opened.id));
    await act(async () => answer({ agent_programs: ["claude"] }));
    await settle();
    const s = useWorkspace.getState();
    expect(s.tabs.map((t) => t.id)).toEqual(before);
    expect(Object.values(s.panes).some((p) => p.cwd === "/asked")).toBe(false);
  });

  it("a_pane_closed_before_its_shell_had_started_ends_that_shell", async () => {
    const { asker: from } = await asker();
    const closed = vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
    let start = (_: api.SpawnResponse) => {};
    vi.mocked(api.ptySpawn).mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    await fromTheHost("split-pane", from, undefined, { split });
    for (let i = 0; i < 60 && vi.mocked(api.ptySpawn).mock.calls.length < 3; i++) await settle(1);
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
    const late = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === "/asked")!;
    await act(async () => useWorkspace.getState().removePane(late.id));
    expect(closed).not.toHaveBeenCalled();
    await act(async () =>
      start({ pane_id: "late", shell: "zsh", integration_installed: true, integration_note: null }),
    );
    await settle();
    expect(closed).toHaveBeenCalledWith("late");
  });

  it("a_split_pane_in_a_tab_tmux_arranges_opens_nothing_and_says_why", async () => {
    await mountApp();
    const { second, secondBackend } = await twoTabs();
    await act(async () =>
      useWorkspace.setState((s) => ({
        tabs: s.tabs.map((t) =>
          t.id === tabOf(second)!.id ? { ...t, tmuxCc: { connectionId: "c", window: "@1" } } : t,
        ),
      })),
    );
    const before = useWorkspace.getState().tabs;
    await fromTheHost("split-pane", secondBackend, undefined, { split });
    expect(useWorkspace.getState().tabs).toBe(before);
    expect(useWorkspace.getState().notices.some((n) => n.startsWith("No pane was opened"))).toBe(true);
  });

  it("a_verb_naming_a_pane_this_window_does_not_hold_changes_nothing", async () => {
    await mountApp();
    await twoTabs();
    const before = useWorkspace.getState().tabs;
    await fromTheHost("close-tab", "backend-nowhere");
    expect(useWorkspace.getState().tabs).toBe(before);
  });

  it("an_external_status_is_drawn_with_the_actors_name_as_reported", async () => {
    await mountApp();
    const { second, secondBackend } = await twoTabs();
    const notices = useWorkspace.getState().notices.length;
    await fromTheHost("set-status", secondBackend, "building");
    expect(useWorkspace.getState().panes[second]?.externalStatus).toEqual({
      actor: "external tool “agent-x”",
      text: "building",
    });
    // A status is not something done to the person's window: no notice for each one.
    expect(useWorkspace.getState().notices.length).toBe(notices);
    await fromTheHost("focus-pane", secondBackend);
    const drawn = document.querySelector(
      `[data-pane-id="${second}"] [data-testid="pane-head-external-status"]`,
    ) ?? document.querySelector('[data-testid="pane-head-external-status"]');
    expect(drawn?.textContent).toContain("building");
    // In the program's words and under its own name, never as Tervin's. The name comes first,
    // so a narrow pane that clips the line clips the claim and never the attribution.
    expect(drawn?.textContent?.startsWith("reported by external tool “agent-x”")).toBe(true);
    expect(drawn?.getAttribute("title")).toContain("reported by external tool “agent-x”");

    await fromTheHost("set-status", secondBackend, "");
    expect(useWorkspace.getState().panes[second]?.externalStatus).toBeUndefined();
    expect(document.querySelector('[data-testid="pane-head-external-status"]')).toBeNull();
  });
});
