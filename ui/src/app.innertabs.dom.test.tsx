/**
 * @vitest-environment jsdom
 *
 * Tabs in one split, and columns that scroll (#1030), in the mounted application with a real xterm
 * per pane and only the PTY boundary stubbed, as `app.spaces.dom.test.tsx` stubs it.
 *
 * jsdom lays nothing out, so a scroll is given the boxes it reads. That the row scrolls under a
 * trackpad, and what xterm draws in a column half in sight, are the real window's to show.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { innerTabs, listPanes, type PaneNode } from "./lib/panes";
import { buildSnapshot, planRestore } from "./lib/session";
import { useWorkspace } from "./lib/store";
import { paneObservability, serialisePane, writeToPane } from "./components/TerminalPane";
import { runAction } from "./App";

const feeds = new Map<string, (bytes: Uint8Array) => void>();
let shells = 0;
const handlers = new Map<string, (payload: unknown) => void>();
const s = () => useWorkspace.getState();

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  feeds.clear();
  handlers.clear();
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    handlers.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    // Never one an earlier test used: a terminal outlives the test that opened it.
    const paneId = `backend_${++shells}`;
    feeds.set(paneId, onOutput);
    return { pane_id: paneId, shell: "zsh", integration_installed: true, integration_note: null } as Awaited<
      ReturnType<typeof api.ptySpawn>
    >;
  });
});

afterEach(cleanup);

const active = () => s().tabs.find((tab) => tab.id === s().activeTabId)!;
const focused = () => active().activePaneId!;
const holding = (paneId: string) => s().tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId))!;
const paneEl = (paneId: string) => document.querySelector<HTMLElement>(`[data-pane="${paneId}"]`)!;
/** The input of the pane with the keyboard, which is where a key a person presses goes. */
const input = () => paneEl(focused()).querySelector(".xterm-helper-textarea")!;
const started = (paneId: string) =>
  waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
/** On screen: no box around the pane is hidden. */
const onScreen = (paneId: string) => !paneEl(paneId).closest(".hidden");

async function key(k: string, mods: Parameters<typeof pressKey>[2] = {}) {
  let result!: ReturnType<typeof pressKey>;
  await act(async () => {
    result = pressKey(input(), k, mods);
  });
  return result;
}
const run = (action: string) => act(async () => void runAction(action, focused()));

/** The first pane `a` and `b` beside it, each with a shell, and the keyboard in `b`. */
async function two(): Promise<{ view: RenderResult; a: string; b: string }> {
  const view = await mountApp();
  const a = focused();
  await started(a);
  await key("d", { meta: true });
  const b = focused();
  await started(b);
  return { view, a, b };
}

function shellBehind(paneId: string): string | null {
  vi.mocked(api.ptyWrite).mockClear();
  writeToPane(paneId, "");
  return vi.mocked(api.ptyWrite).mock.calls.at(-1)?.[0] ?? null;
}

async function feed(paneId: string, text: string) {
  act(() => feeds.get(shellBehind(paneId)!)!(new TextEncoder().encode(text)));
  await waitFor(() => expect(serialisePane(paneId)).toContain(text.trim()));
}

/** Everything about a pane that must come through a move unchanged. */
const shellOf = (paneId: string) => ({
  terminal: paneEl(paneId).querySelector(".xterm"),
  shell: shellBehind(paneId),
  history: serialisePane(paneId),
});


const root = () => active().root!;
/** Drawn, and in no box that is hidden. */
const seen = (paneId: string) => {
  for (let el: HTMLElement | null = paneEl(paneId); el; el = el.parentElement) if (el.style.display === "none") return false;
  return true;
};
const tabFor = (paneId: string) => document.querySelector<HTMLElement>(`[data-inner-tab="${paneId}"]`)!;
const keyboardIn = (paneId: string) => paneEl(paneId).contains(document.activeElement);

/** `a | [b c]`, with `c` in front and the keyboard in it. */
async function tabbed() {
  const { view, a, b } = await two();
  await run("pane.tab.new");
  const c = focused();
  await started(c);
  return { view, a, b, c };
}

describe("tabs in one split", () => {
  it("a_new_tab_hides_the_pane_behind_it_and_neither_ends_nor_resizes_its_shell", async () => {
    const { b } = await two();
    await feed(b, "still here\r\n");
    const was = shellOf(b);
    vi.mocked(api.ptyResize).mockClear();
    await run("pane.tab.new");
    const c = focused();
    await started(c);
    expect(innerTabs(root(), b)).toEqual([b, c]);
    expect([seen(b), seen(c)]).toEqual([false, true]);
    expect(keyboardIn(c)).toBe(true);
    await feed(b, "and behind\r\n");
    expect(vi.mocked(api.ptyResize).mock.calls.filter(([id]) => id === was.shell)).toEqual([]);

    await act(async () => void fireEvent.click(tabFor(b)));
    expect(focused()).toBe(b);
    expect([seen(b), seen(c)]).toEqual([true, false]);
    expect(keyboardIn(b)).toBe(true);
    expect(shellOf(b).terminal).toBe(was.terminal);
    expect(shellOf(b).shell).toBe(was.shell);
    expect(serialisePane(b)).toContain("still here");
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
  });

  it("the_keyboard_is_never_in_a_pane_behind_another_however_it_got_there", async () => {
    const { a, b, c } = await tabbed();
    const ways: [string, () => Promise<unknown>][] = [
      [b, () => run("pane.focus.prev")],
      [c, () => run("pane.focus.next")],
      [b, () => act(async () => s().setActivePane(b))],
      [a, () => run("pane.focus.left")],
      // The one last in front, and not the first of them.
      [b, () => run("pane.focus.right")],
      [b, () => run("pane.zoom")],
      [c, () => act(async () => s().setActivePane(c))],
      [c, () => run("pane.swap")],
      [c, () => run("pane.move.left")],
      [c, () => run("pane.undo")],
    ];
    for (const [want, go] of ways) {
      await go();
      expect(focused()).toBe(want);
      expect(seen(want)).toBe(true);
      expect(keyboardIn(want)).toBe(true);
    }
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("closing_the_one_in_front_brings_its_neighbour_and_reopen_puts_it_back_in_the_tabs", async () => {
    const { b, c } = await tabbed();
    await run("pane.close");
    expect(s().panes[c]).toBeUndefined();
    expect(focused()).toBe(b);
    expect(seen(b)).toBe(true);
    expect(screen.queryByTestId("pane-tabs")).toBeNull();
    await run("tab.reopen");
    const again = focused();
    expect(innerTabs(root(), again)).toEqual([b, again]);
    expect(seen(again)).toBe(true);
  });

  it("a_close_of_the_tab_asks_about_a_command_running_behind", async () => {
    const { b } = await tabbed();
    await act(async () =>
      useWorkspace.setState({ runningBlocks: { x: { paneId: b, command: "cargo build" } as never } }),
    );
    await run("tab.close");
    expect(s().pendingClose?.running).toContain("cargo build");
  });

  it("join_leave_undo_and_redo_keep_every_shell", async () => {
    const { a, b } = await two();
    const was = [a, b].map(shellOf);
    await run("pane.tab.join");
    expect(innerTabs(root(), b)).toEqual([a, b]);
    await run("pane.undo");
    expect(innerTabs(root(), b)).toBeNull();
    await run("pane.redo");
    expect(innerTabs(root(), b)).toEqual([a, b]);
    await run("pane.tab.leave");
    expect(innerTabs(root(), b)).toBeNull();
    expect(listPanes(root())).toEqual([a, b]);
    expect([a, b].map(shellOf)).toEqual(was);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("each_act_with_nothing_to_do_says_so", async () => {
    await mountApp();
    await started(focused());
    await run("pane.tab.join");
    await run("pane.tab.leave");
    expect(s().notices).toEqual(expect.arrayContaining([
      "There is no other split in this tab to join.",
      "This pane has no tabs beside it in its split.",
    ]));
  });

  it("a_tab_tmux_arranges_refuses_with_the_reason", async () => {
    const { b } = await two();
    await act(async () =>
      useWorkspace.setState((now) => ({
        tabs: now.tabs.map((tab) => ({ ...tab, tmuxCc: { connectionId: "c", window: "@1" } as never })),
      })),
    );
    await run("pane.tab.new");
    expect(innerTabs(root(), b)).toBeNull();
    expect(s().notices.some((n) => n.startsWith("tmux arranges this tab"))).toBe(true);
  });

  it("a_pane_behind_that_waits_is_marked_on_its_tab_and_in_words_and_a_press_goes_there", async () => {
    const { a, b, c } = await tabbed();
    await act(async () => s().setActivePane(a));
    await act(async () => s().markPaneBell(b));
    // Looking at the tab is not looking at a pane that is behind another in it.
    await act(async () => s().setActiveTab(active().id));
    expect(tabFor(b).textContent).toContain("waiting on you");
    expect(tabFor(b).querySelector("svg")).not.toBeNull();
    expect(tabFor(c).textContent).not.toContain("waiting on you");
    const words = screen.getByTestId("pane-tabs-waiting");
    expect(words.textContent).toBe("1 waiting");
    await act(async () => void fireEvent.click(words));
    expect(focused()).toBe(b);
    expect(seen(b)).toBe(true);
    expect(screen.queryByTestId("pane-tabs-waiting")).toBeNull();
  });

  it("broadcast_leaves_out_a_pane_behind_another_and_names_it", async () => {
    const { a, b, c } = await tabbed();
    await act(async () => s().renamePane(b, "hidden one"));
    await act(async () => s().toggleBroadcast());
    expect(s().broadcast?.paneIds).toEqual([a, c]);
    expect(s().notices.join(" ")).toContain("1 pane out of sight was left out: “hidden one”.");
  });

  it("a_restart_brings_the_tabs_back_with_the_same_one_in_front", async () => {
    const { a, b, c } = await tabbed();
    await act(async () => s().setActivePane(a));
    const plan = planRestore(buildSnapshot(s(), "2026-12-28T00:00:00Z"), (pane) => `new-${pane.id}`);
    const back = plan.tabs[0]!.root;
    expect(innerTabs(back, `new-${b}`)).toEqual([`new-${b}`, `new-${c}`]);
    expect(back).toMatchObject({ children: [{}, { front: `new-${c}` }] });
  });

  it("a_file_can_be_one_of_the_tabs", async () => {
    const { b } = await two();
    await act(async () =>
      useWorkspace.setState((now) => ({
        panes: { ...now.panes, [b]: { ...now.panes[b]!, content: { kind: "file", path: "/tmp/notes.md" }, title: "notes.md" } },
      })),
    );
    await run("pane.tab.join");
    expect(tabFor(b).textContent).toContain("notes.md");
    expect(seen(b)).toBe(true);
  });
});

describe("columns that scroll", () => {
  const row = () => document.querySelector<HTMLElement>("[data-columns]")!;
  /** Three columns, each 60% of the row, as a window would have laid them out. */
  async function columns() {
    const { a, b } = await two();
    await key("d", { meta: true });
    const c = focused();
    await started(c);
    await act(async () => s().arrangeTab("columns"));
    vi.spyOn(row(), "clientWidth", "get").mockReturnValue(1000);
    const boxes = [...row().querySelectorAll<HTMLElement>("[data-column]")];
    row().getBoundingClientRect = () => new DOMRect(0, 0, 1000, 500);
    boxes.forEach((el, i) => {
      vi.spyOn(el, "offsetWidth", "get").mockReturnValue(595);
      el.getBoundingClientRect = () => new DOMRect(i * 600 - row().scrollLeft, 0, 595, 500);
    });
    return { a, b, c };
  }
  const scrolledTo = async (left: number) => {
    row().scrollLeft = left;
    fireEvent.scroll(row());
    await act(async () => void (await new Promise((done) => setTimeout(done, 150))));
  };

  it("keep_every_shell_and_the_width_that_was_set", async () => {
    const { a, b, c } = await columns();
    const node = root() as Extract<PaneNode, { type: "split" }>;
    expect(node.columns).toBeGreaterThan(0);
    expect(paneEl(a).closest<HTMLElement>("[data-column]")!.style.flexShrink).toBe("0");
    await run("pane.resize.right");
    expect((root() as typeof node).columns).toBeGreaterThan(node.columns!);
    expect(listPanes(root())).toEqual([a, b, c]);
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
  });

  it("focusing_one_out_of_sight_scrolls_to_it", async () => {
    const { a, c } = await columns();
    await act(async () => s().setActivePane(a));
    expect(row().scrollLeft).toBe(0);
    await act(async () => s().setActivePane(c));
    expect(row().scrollLeft).toBe(795);
  });

  it("scrolling_the_keyboards_column_away_gives_it_to_the_one_that_shows", async () => {
    const { a, b } = await columns();
    await act(async () => s().setActivePane(a));
    await scrolledTo(300);
    expect(focused()).toBe(a);
    await scrolledTo(600);
    expect(focused()).toBe(b);
    expect(keyboardIn(b)).toBe(true);
  });

  it("a_bell_in_a_column_scrolled_away_stays_marked_over_the_row", async () => {
    const { a, c } = await columns();
    await act(async () => s().setActivePane(a));
    await scrolledTo(0);
    await act(async () => s().markPaneBell(c));
    await act(async () => s().setActiveTab(active().id));
    expect(screen.getByTestId("pane-tabs-waiting").textContent).toBe("1 waiting");
    expect(tabFor(c).textContent).toContain("waiting on you");
  });
});
