/**
 * @vitest-environment jsdom
 *
 * Undo and redo of how the panes stand (#986): ⌘Z and ⇧⌘Z over a split, a move, a resize and a
 * close, in the mounted app, with the PTY boundary stubbed as `app.reopen.dom.test.tsx` stubs it.
 * What is read is the tree, and which shells were started and ended, since a pane drawn in a new
 * place is a new component whose teardown can end its shell.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";
import { listPanes, type PaneNode } from "./lib/panes";
import { REOPEN_WINDOW_MS } from "./lib/reopen";
import { splitBeside } from "./lib/ctlsplit";
import { requestCloseTabs } from "./App";

let spawned: api.SpawnRequest[];
const s = () => useWorkspace.getState();

function backend(): void {
  spawned = [];
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawned.push(request);
    return {
      pane_id: `backend-${spawned.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

async function spawns(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawned.length < count; i++) await settle(1);
  if (spawned.length < count) throw new Error(`only ${spawned.length} of ${count} panes spawned`);
  await settle();
}

let run = 0;
function pane(name: string): Pane {
  const id = `${name}-${run}`;
  return { id, title: "Shell", cwd: `/${name}`, threadId: null, exited: false, exitCode: null, bell: false };
}

/** The tree without its node ids: panes, directions and sizes, which is what is on screen. */
function drawn(node: PaneNode | null | undefined): unknown {
  if (!node) return null;
  if (node.type === "leaf") return node.paneId;
  return [node.direction, node.sizes.map((n) => n.toFixed(4)), node.children.map(drawn)];
}
const front = () => s().tabs.find((tab) => tab.id === s().activeTabId)!;

async function undo(redo = false): Promise<void> {
  const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
  await act(async () => {
    pressKey(input ?? document.body, "z", { meta: true, shift: redo });
  });
  await settle();
}

/** The first pane and `b` beside it, both with shells. */
async function two(): Promise<string> {
  backend();
  await mountApp();
  await spawns(1);
  const first = front().activePaneId!;
  await act(async () => s().splitFocusedPane("row", pane("b")));
  await spawns(2);
  return first;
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
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("undoing a layout change", () => {
  it("puts_moves_and_a_resize_back_one_at_a_time_and_forward_again_without_ending_a_shell", async () => {
    const first = await two();
    const steps = [drawn(front().root)];
    await act(async () => s().swapFocusedPane());
    steps.push(drawn(front().root));
    // A drag is one change, however many pointer moves it reported.
    const split = front().root as Extract<PaneNode, { type: "split" }>;
    await act(async () => {
      for (const at of [0.55, 0.6, 0.7]) s().moveFocusedDivider(split.id, 0, at);
    });
    steps.push(drawn(front().root));
    await act(async () => s().detachPane(`b-${run}`));
    expect(s().tabs).toHaveLength(2);

    await undo();
    expect(s().tabs).toHaveLength(1);
    expect(drawn(front().root)).toEqual(steps[2]);
    await undo();
    expect(drawn(front().root)).toEqual(steps[1]);
    await undo();
    expect(drawn(front().root)).toEqual(steps[0]);
    await undo(true);
    expect(drawn(front().root)).toEqual(steps[1]);
    await undo(true);
    await undo(true);
    expect(s().tabs).toHaveLength(2);

    expect(Object.keys(s().panes).sort()).toEqual([first, `b-${run}`].sort());
    expect(spawned).toHaveLength(2);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("a_new_change_after_an_undo_is_what_comes_next_and_nothing_is_left_to_redo", async () => {
    await two();
    await act(async () => s().swapFocusedPane());
    await undo();
    await act(async () => s().equalizeTab());
    await act(async () => s().arrangeTab("stacked"));
    await undo(true);
    expect(s().notices.some((n) => n.includes("no layout change to redo"))).toBe(true);
  });

  it("undoing_a_split_whose_shell_runs_something_asks_first_and_cancel_leaves_it_all", async () => {
    const first = await two();
    const b = `b-${run}`;
    const split = drawn(front().root);
    await act(async () =>
      useWorkspace.setState({
        runningBlocks: { x: { blockId: "x", paneId: b, command: "cargo build", startedAt: 1 } } as never,
      }),
    );
    await undo();
    expect(s().pendingClose).toMatchObject({ scope: "pane", paneId: b, running: ["cargo build"] });
    expect(drawn(front().root)).toEqual(split);
    await act(async () => s().setPendingClose(null));
    expect(s().panes[b]).toBeDefined();

    // Asked again, because the answer was no and not "forget it".
    await undo();
    await act(async () => document.querySelector<HTMLElement>("[data-testid=close-confirm]")!.click());
    await settle();
    expect(s().panes[b]).toBeUndefined();
    expect(drawn(front().root)).toBe(first);

    // Forward is a new shell in the same place and folder, not the one that ended.
    await undo(true);
    await spawns(3);
    expect(listPanes(front().root!)).toHaveLength(2);
    expect(s().panes[b]).toBeUndefined();
    expect(spawned[2]).toMatchObject({ cwd: "/b" });
  });

  it("undoing_a_close_opens_a_new_shell_where_the_pane_was_and_older_changes_still_step_back", async () => {
    const first = await two();
    await act(async () => s().resizeFocusedToward("left"));
    const resized = front().root as Extract<PaneNode, { type: "split" }>;
    const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
    await act(async () => {
      pressKey(input ?? document.body, "w", { meta: true });
    });
    await settle();
    expect(listPanes(front().root!)).toEqual([first]);

    await undo();
    await spawns(3);
    const back = front().root as Extract<PaneNode, { type: "split" }>;
    const [, reopened] = listPanes(back);
    expect(back.sizes).toEqual(resized.sizes);
    expect(reopened).not.toBe(`b-${run}`);
    expect(s().panes[reopened!]!.reopened).toBeDefined();

    // The resize before it names the pane that ended, and steps back on the one there now.
    await undo();
    expect((front().root as Extract<PaneNode, { type: "split" }>).sizes).toEqual([0.5, 0.5]);
    await undo(true);
    await undo(true);
    expect(listPanes(front().root!)).toEqual([first]);
    // And the close it made again can be undone again.
    await undo();
    expect(listPanes(front().root!)).toHaveLength(2);
  });

  it("a_closed_tab_comes_back_in_its_place_with_its_colour", async () => {
    await two();
    const id = front().id;
    await act(async () => {
      s().addPane(pane("other"), s().addTab());
      useWorkspace.setState((w) => ({ tabs: w.tabs.map((x) => (x.id === id ? { ...x, colour: "blue" as never } : x)) }));
      s().setActiveTab(id);
    });
    const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
    await act(async () => {
      pressKey(input ?? document.body, "w", { meta: true, shift: true });
    });
    await settle();
    expect(s().tabs).toHaveLength(1);
    await undo();
    expect(s().tabs).toHaveLength(2);
    expect(s().tabs[0]).toMatchObject({ colour: "blue" });
    expect(listPanes(s().tabs[0]!.root!)).toHaveLength(2);
  });

  it("a_close_older_than_a_minute_is_not_undone_and_the_window_says_why", async () => {
    const first = await two();
    const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
    await act(async () => {
      pressKey(input ?? document.body, "w", { meta: true });
    });
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + REOPEN_WINDOW_MS + 1);
    await undo();
    expect(listPanes(front().root!)).toEqual([first]);
    expect(s().notices.some((n) => n.startsWith("That close cannot be undone"))).toBe(true);
  });

  it("a_tab_tmux_arranges_is_refused_with_the_reason_and_not_stepped", async () => {
    await two();
    await act(async () => s().swapFocusedPane());
    await act(async () =>
      useWorkspace.setState((w) => ({
        tabs: w.tabs.map((tab) => ({ ...tab, tmuxCc: { connectionId: "c", window: "@1" } })),
      })),
    );
    const before = drawn(front().root);
    await undo();
    expect(drawn(front().root)).toEqual(before);
    expect(s().notices.some((n) => n.startsWith("tmux arranges this tab"))).toBe(true);
  });

  /** A program running in `id`, as `block://started` leaves it. */
  const busy = (id: string) =>
    act(async () =>
      useWorkspace.setState({
        runningBlocks: { x: { blockId: "x", paneId: id, command: "make", startedAt: 1 } } as never,
      }),
    );
  const confirm = async () => {
    await act(async () => document.querySelector<HTMLElement>("[data-testid=close-confirm]")!.click());
    await settle();
  };
  /** `tervin ctl split-pane`, arriving while a question is open. */
  const fromAProgram = (beside: string, cwd: string) =>
    act(async () => {
      splitBeside(useWorkspace, beside, { direction: "right", cwd, token: cwd }, (at) => ({
        ...pane(at.slice(1)),
        cwd: at,
      }));
    });

  it("a_pane_a_program_opened_while_the_question_stood_is_kept_and_so_is_its_change", async () => {
    const first = await two();
    await busy(`b-${run}`);
    await undo();
    await fromAProgram(first, "/c");
    await spawns(3);
    await confirm();
    expect(listPanes(front().root!)).toEqual([first, `c-${run}`]);
    expect(s().notices.some((n) => n.startsWith("The panes have changed since"))).toBe(true);
    // The close it made is the last change now, and the program's split the one before it.
    await undo();
    expect(listPanes(front().root!)).toHaveLength(3);
    await undo();
  });

  it("a_tab_that_gained_a_pane_while_its_close_was_asked_about_is_asked_about_again", async () => {
    const first = await two();
    await act(async () => s().addPane(pane("other"), s().addTab()));
    await act(async () => s().setActiveTab(s().tabs[0]!.id));
    const id = front().id;
    await act(async () => s().closeTab(id));
    // Closed by the store, so nothing to reopen: made again the way a person does.
    expect(s().panes[first]).toBeUndefined();
    await act(async () => s().splitFocusedPane("row", pane("d")));
    await busy(`other-${run}`);
    await act(async () => requestCloseTabs([front().id]));
    await fromAProgram(`other-${run}`, "/e");
    await confirm();
    expect(s().panes[`e-${run}`]).toBeDefined();
    expect(s().pendingClose?.panes).toContain(`e-${run}`);
    await confirm();
    expect(s().panes[`e-${run}`]).toBeUndefined();
  });

  it("a_detach_done_again_brings_its_tab_forward_with_its_terminal", async () => {
    await two();
    await act(async () => s().detachPane(`b-${run}`));
    await undo();
    await undo(true);
    expect(s().tabs).toHaveLength(2);
    expect(front().activePaneId).toBe(`b-${run}`);
    await act(async () => s().closeTab(front().id));
    await settle();
    expect(api.ptyClose).toHaveBeenCalledTimes(1);
  });

  it("two_closes_in_a_row_come_back_into_one_tab_as_they_stood", async () => {
    const first = await two();
    await act(async () => s().resizeFocusedToward("left"));
    const { sizes } = front().root as Extract<PaneNode, { type: "split" }>;
    await act(async () => s().addPane(pane("other"), s().addTab()));
    await act(async () => s().setActiveTab(s().tabs[0]!.id));
    for (const _ of [1, 2]) {
      const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
      await act(async () => {
        pressKey(input ?? document.body, "w", { meta: true });
      });
      await settle();
    }
    expect(s().panes[first]).toBeUndefined();
    expect(s().tabs).toHaveLength(1);
    await undo();
    await undo();
    expect(s().tabs).toHaveLength(2);
    const back = s().tabs[0]!.root as Extract<PaneNode, { type: "split" }>;
    expect(listPanes(back)).toHaveLength(2);
    expect(back.sizes).toEqual(sizes);
    // And the resize before both still steps back on the panes there now.
    await undo();
    expect((s().tabs[0]!.root as Extract<PaneNode, { type: "split" }>).sizes).toEqual([0.5, 0.5]);
  });
});
