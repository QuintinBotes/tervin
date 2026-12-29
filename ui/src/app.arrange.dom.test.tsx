/**
 * @vitest-environment jsdom
 *
 * Rearranging the panes a tab has without losing any of them (spec 051, US5).
 *
 * An arrangement and a move rebuild the tab's tree, and `PaneTree` mirrors the tree in React
 * elements, so every pane goes to a different place in the element tree and React remounts
 * it: without `markReshape` first, `TerminalPane`'s unmount closes the shell. So the claims
 * are the ones `app.panemove.dom.test.tsx` makes for split, swap and zoom, about the shell
 * rather than the tree: no `pty_close`, no `pty_spawn`, the same terminal element, the same
 * backend pane id behind the pane's input, and its history byte for byte.
 *
 * The whole application is mounted with a real xterm per pane, and only the PTY boundary is
 * stubbed as `app.panemove.dom.test.tsx` stubs it: bytes arrive through the `onOutput`
 * callback `ptySpawn` is handed, the callback a real shell's output arrives on.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { ARRANGE_PRESETS, listPanes, type PaneNode } from "./lib/panes";
import { useWorkspace } from "./lib/store";
import {
  currentLine,
  paneObservability,
  serialisePane,
  writeToPane,
} from "./components/TerminalPane";
import { historyCards } from "./terminal/history";
import { fromItsShell } from "./signedmarks.harness";

/** Whatever each spawned pane was handed to deliver its shell's output through. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.clear();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    const paneId = `backend_${feeds.size + 1}`;
    feeds.set(paneId, fromItsShell(onOutput));
    return {
      pane_id: paneId,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to press keys in");
  return input;
}

function activeTab() {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!;
}

function focusedPane(): string {
  return activeTab().activePaneId!;
}

/** The shell a pane's keystrokes go to, read the way the product reads it. */
function shellBehind(paneId: string): string | null {
  vi.mocked(api.ptyWrite).mockClear();
  writeToPane(paneId, "");
  return vi.mocked(api.ptyWrite).mock.calls.at(-1)?.[0] ?? null;
}

async function feedPane(paneId: string, text: string) {
  const feed = feeds.get(shellBehind(paneId) ?? "");
  if (!feed) throw new Error(`pane ${paneId} has no shell to deliver output from`);
  act(() => feed(new TextEncoder().encode(text)));
  await waitFor(() => expect(serialisePane(paneId)).toContain(text.split("\r\n").at(-1)!));
}

/** A split by chord, waiting until the new pane's shell is up; the new pane's id. */
async function split(view: RenderResult, shift: boolean): Promise<string> {
  pressKey(paneInput(view.container), "d", { meta: true, shift });
  const pane = focusedPane();
  await waitFor(() => expect(paneObservability(pane)).toEqual({ kind: "observed" }));
  return pane;
}

async function firstPane(): Promise<{ view: RenderResult; a: string }> {
  const view = await mountApp();
  const a = focusedPane();
  await waitFor(() => expect(paneObservability(a)).toEqual({ kind: "observed" }));
  return { view, a };
}

/** Everything about a pane that must come through a rearrangement unchanged. */
function shellOf(container: HTMLElement, paneId: string) {
  return {
    terminal: container.querySelector(`[data-pane="${paneId}"] .xterm`),
    shell: shellBehind(paneId),
    history: serialisePane(paneId),
  };
}

/** A tree's shape with the node ids left out, so two trees of one shape read alike. */
function shapeOf(node: PaneNode): string {
  if (node.type === "leaf") return node.paneId;
  return `(${node.children.map(shapeOf).join(node.direction === "row" ? " | " : " / ")})`;
}

/** ⇧⌥⌘ and an arrow: move the focused pane that way. */
const ARROW = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };
function moveKey(container: HTMLElement, dir: keyof typeof ARROW) {
  return pressKey(paneInput(container), ARROW[dir], { meta: true, alt: true, shift: true });
}

describe("rearranging keeps every shell", () => {
  it("no_arrangement_ends_or_restarts_a_shell", async () => {
    // SC-002 over every preset and every move, on four panes each with a history of its own.
    const { view, a } = await firstPane();
    const b = await split(view, false);
    const c = await split(view, true);
    await act(async () => useWorkspace.getState().setActivePane(a));
    const d = await split(view, true);
    const panes = [a, b, c, d];
    for (const [i, pane] of panes.entries()) await feedPane(pane, `PANE-${i}-HISTORY`);
    const before = new Map(panes.map((p) => [p, shellOf(view.container, p)]));
    for (const shell of before.values()) expect(shell.terminal).not.toBeNull();
    const spawned = vi.mocked(api.ptySpawn).mock.calls.length;

    const steps: [string, () => void][] = [
      ...ARRANGE_PRESETS.map(({ id }): [string, () => void] => [
        id,
        () => act(() => useWorkspace.getState().arrangeTab(id)),
      ]),
      ...(Object.keys(ARROW) as (keyof typeof ARROW)[]).map((dir): [string, () => void] => [
        `move ${dir}`,
        () => {
          expect(moveKey(view.container, dir).reachedTarget).toBe(false);
        },
      ]),
    ];
    for (const [step, run] of steps) {
      const shape = shapeOf(activeTab().root!);
      run();
      await act(async () => {});
      for (const pane of panes) {
        const after = shellOf(view.container, pane);
        // The same element, not an equal one: a rebuilt terminal would compare equal.
        expect(after.terminal, `${pane}'s terminal after ${step}`).toBe(before.get(pane)!.terminal);
        expect(after, `${pane} after ${step}`).toEqual(before.get(pane));
      }
      expect(listPanes(activeTab().root!).sort(), step).toEqual([...panes].sort());
      expect(api.ptyClose, step).not.toHaveBeenCalled();
      expect(vi.mocked(api.ptySpawn).mock.calls.length, step).toBe(spawned);
      // Not vacuous: each preset reshapes the tree the step before left. A move may not,
      // from a pane already at that edge, so moves are held by the test below instead.
      if (!step.startsWith("move")) expect(shapeOf(activeTab().root!), step).not.toBe(shape);
    }
    for (const pane of panes) expect(before.get(pane)!.terminal!.isConnected).toBe(true);
  });

  it("moving_by_direction_keeps_both_shells", async () => {
    // US5 AS3: `b` moved left in `a | b | c` is `b | a | c`, and the keyboard goes with it.
    const { view, a } = await firstPane();
    const b = await split(view, false);
    const c = await split(view, false);
    await act(async () => useWorkspace.getState().setActivePane(b));
    await feedPane(a, "A-HISTORY");
    await feedPane(b, "B-HISTORY");
    const before = [a, b].map((p) => shellOf(view.container, p));

    expect(moveKey(view.container, "left").reachedTarget).toBe(false);

    expect(listPanes(activeTab().root!)).toEqual([b, a, c]);
    expect(focusedPane()).toBe(b);
    const after = [a, b].map((p) => shellOf(view.container, p));
    expect(after.map((x) => x.terminal)).toEqual(before.map((x) => x.terminal));
    after.forEach((x, i) => expect(x.terminal).toBe(before[i]!.terminal));
    expect(after).toEqual(before);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("a_move_toward_the_edge_is_consumed_and_changes_nothing", async () => {
    const { view } = await firstPane();
    await split(view, false);
    const shape = shapeOf(activeTab().root!);

    expect(moveKey(view.container, "right").reachedTarget).toBe(false);

    expect(shapeOf(activeTab().root!)).toBe(shape);
  });

  it("arranging_keeps_the_broadcast_as_it_was", async () => {
    // US5 AS5: arranging moves no pane out of the tab, so the broadcast covers what it did.
    const { view } = await firstPane();
    await split(view, false);
    await split(view, true);
    act(() => useWorkspace.getState().toggleBroadcast());
    const broadcast = useWorkspace.getState().broadcast;
    expect(broadcast?.paneIds).toHaveLength(3);

    act(() => useWorkspace.getState().arrangeTab("grid"));
    moveKey(view.container, "left");

    expect(useWorkspace.getState().broadcast).toEqual(broadcast);
  });

  it("arranging_one_pane_says_there_is_nothing_to_arrange", async () => {
    // From the palette's row, which is how a preset is reached: a row that changed nothing
    // and said nothing would be a silent disabled control.
    const { view } = await firstPane();
    const shape = shapeOf(activeTab().root!);

    act(() => useWorkspace.getState().setPalette(true));
    const input = view.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "Arrange panes: grid" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(useWorkspace.getState().notices).toContain(
      "Nothing to arrange: this tab has one pane.",
    );
    expect(shapeOf(activeTab().root!)).toBe(shape);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });
});

describe("an arrangement during a sliced release", () => {
  /** OSC 133, as `tervin.zsh` writes it. */
  const PROMPT_START = "\x1b]133;A\x07";
  const PROMPT_END = "\x1b]133;B\x07";
  const COMMAND_START = "\x1b]133;C\x07";
  const COMMAND_END = "\x1b]133;D;0\x07";

  it("an_arrangement_during_a_sliced_release_still_cards_every_row", async () => {
    // Spec 049, review-gate.md finding 2: a release of more than 500 rows is read a slice a
    // timer turn, and the grid is cleared only once the cards hold the rows. An arrangement
    // remounts the pane in the middle of that read. Every row the release clears from the
    // grid has to be in the card, or the arrangement lost output.
    // Three across, so a grid moves `a` under a split of its own and its component really is
    // rebuilt mid-read; two side by side would keep both leaves where they were.
    const { view, a } = await firstPane();
    await split(view, false);
    await split(view, false);
    let rows = "";
    for (let i = 1; i <= 3_000; i++) rows += `row ${i}\r\n`;
    const feed = feeds.get(shellBehind(a)!)!;
    act(() =>
      feed(
        new TextEncoder().encode(
          PROMPT_START + "$ " + PROMPT_END + "seq 3000\r\n" + COMMAND_START + rows + COMMAND_END +
            PROMPT_START + "$ " + PROMPT_END,
        ),
      ),
    );
    // The parse reaches the mark in the turn that writes its last row; the read takes the
    // turns after, and the arrangement lands among them.
    await act(async () => {
      for (let turn = 0; turn < 100 && !(serialisePane(a) ?? "").includes("row 3000"); turn++) {
        await new Promise((r) => setTimeout(r, 0));
      }
    });
    expect(historyCards(a)).toEqual([]);
    const host = view.container.querySelector(`[data-pane="${a}"] .xterm`)!.parentElement!;

    act(() => useWorkspace.getState().arrangeTab("grid"));
    // The read is still going, and the pane it is reading was remounted under it.
    expect(historyCards(a)).toEqual([]);
    expect(host.isConnected).toBe(false);

    await waitFor(() => expect(historyCards(a)).toHaveLength(1), { timeout: 10_000 });
    await waitFor(() => expect(currentLine(a)).toBe(""));
    const carded = historyCards(a)[0]!.lines.map((row) => row.map((r) => r.text).join(""));
    expect(carded).toHaveLength(3_000);
    expect(carded[0]).toBe("row 1");
    expect(carded.at(-1)).toBe("row 3000");
    expect(api.ptyClose).not.toHaveBeenCalled();
  });
});
