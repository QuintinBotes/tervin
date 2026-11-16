/**
 * @vitest-environment jsdom
 *
 * The pane and tab chords the macOS terminals share (spec 051, US2 and US3).
 *
 * Focus by direction, resize by direction and even out are pressed here as a person
 * presses them, in a pane, and each claim is what the keystroke did: where the keyboard
 * went, what share each pane is laid out at, and whether the key reached the program.
 *
 * The whole application is mounted with a real xterm per pane. The PTY boundary is stubbed
 * as `app.panemove.dom.test.tsx` stubs it: each spawn answers with a backend id of its own
 * and nothing behind it. What that cannot show is the terminal being told its new size
 * after a resize. That is `TerminalPane`'s `ResizeObserver`, which jsdom never fires
 * because nothing here is laid out, so a resize is held at the flex share `PaneTree`
 * writes, which is what the browser lays the panes out from, and the PTY learning the
 * new size is the real window's claim (T014, not run).
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace } from "./lib/store";

let spawned = 0;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  spawned = 0;
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => {
    spawned += 1;
    return {
      pane_id: `backend_${spawned}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

async function settle(ticks = 6): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((r) => setTimeout(r, 1));
  });
}

async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawned < count; i++) await settle(1);
  if (spawned < count) throw new Error(`only ${spawned} of ${count} panes spawned`);
  await settle();
}

function activeTab() {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!;
}

/** Where a keystroke in a pane lands: the hidden textarea xterm reads input from. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to press keys in");
  return input;
}

/** ⌥⌘ and an arrow, ⌃⌘ and an arrow, as a hand presses them. */
const ARROW = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown" };
function focusKey(container: HTMLElement, dir: keyof typeof ARROW) {
  return pressKey(paneInput(container), ARROW[dir], { meta: true, alt: true });
}
function resizeKey(container: HTMLElement, dir: keyof typeof ARROW) {
  return pressKey(paneInput(container), ARROW[dir], { meta: true, ctrl: true });
}

/**
 * `a | (b / c)` with the keyboard in `b`: the layout spec 051 names, made the way a person
 * makes it, ⌘D in `a` and then ⇧⌘D in `b`.
 */
async function aBesideBOverC() {
  const view = await mountApp();
  await panesReady(1);
  const a = activeTab().activePaneId!;
  pressKey(paneInput(view.container), "d", { meta: true });
  await panesReady(2);
  const b = activeTab().activePaneId!;
  pressKey(paneInput(view.container), "d", { meta: true, shift: true });
  await panesReady(3);
  const c = activeTab().activePaneId!;
  await act(async () => useWorkspace.getState().setActivePane(b));
  expect(new Set([a, b, c]).size).toBe(3);
  return { view, a, b, c };
}

/**
 * The share a pane, or the split holding it, is laid out at: the `flexBasis` `PaneTree`
 * writes on the box around it, which is the number the browser divides the tab by.
 */
function share(container: HTMLElement, paneId: string, level: "pane" | "split" = "pane"): string {
  const pane = container.querySelector(`[data-pane="${paneId}"]`);
  if (!pane) throw new Error(`pane ${paneId} is not in the document`);
  const box = level === "pane" ? pane : pane.closest("[data-split]")!;
  return (box.parentElement as HTMLElement).style.flexBasis;
}

describe("focus by direction", () => {
  it("focus_left_from_b_in_a_beside_b_over_c_lands_on_a", async () => {
    const { view, a } = await aBesideBOverC();

    const { reachedTarget } = focusKey(view.container, "left");

    expect(activeTab().activePaneId).toBe(a);
    expect(reachedTarget).toBe(false);
  });

  it("focus_down_from_b_lands_on_c", async () => {
    const { view, c } = await aBesideBOverC();

    const { reachedTarget } = focusKey(view.container, "down");

    expect(activeTab().activePaneId).toBe(c);
    expect(reachedTarget).toBe(false);
  });

  it("focus_toward_the_edge_is_consumed_and_moves_nothing", async () => {
    // `b` is on the right edge and the top edge. A program has no use for ⌥⌘→, so the key
    // is consumed rather than handed to the shell, and the keyboard stays where it was.
    const { view, b } = await aBesideBOverC();
    const before = activeTab().root;

    expect(focusKey(view.container, "right").reachedTarget).toBe(false);
    expect(focusKey(view.container, "up").reachedTarget).toBe(false);

    expect(activeTab().activePaneId).toBe(b);
    expect(activeTab().root).toEqual(before);
  });
});

describe("resize and even out by direction", () => {
  it("a_resize_chord_moves_the_divider_and_lays_both_sides_out_at_their_new_share", async () => {
    // From `a`, ⌃⌘→ moves the one divider `a` has to the right: `a` is laid out at 52% and
    // the column holding `b` and `c` at 48%. Nothing is rebuilt to do it: the same three
    // terminals, no shell closed and none started.
    const { view, a, b } = await aBesideBOverC();
    await act(async () => useWorkspace.getState().setActivePane(a));
    const terminals = [...view.container.querySelectorAll(".xterm")];
    expect(share(view.container, a)).toBe("50%");

    const { reachedTarget } = resizeKey(view.container, "right");

    expect(reachedTarget).toBe(false);
    expect(share(view.container, a)).toBe("52%");
    expect(share(view.container, b, "split")).toBe("48%");
    // The divider inside the column did not move.
    expect(share(view.container, b)).toBe("50%");
    expect([...view.container.querySelectorAll(".xterm")]).toEqual(terminals);
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(spawned).toBe(3);
  });

  it("a_resize_chord_with_no_divider_that_way_is_consumed_and_changes_nothing", async () => {
    // `a` spans the tab top to bottom: no divider runs across it.
    const { view, a } = await aBesideBOverC();
    await act(async () => useWorkspace.getState().setActivePane(a));
    const before = activeTab().root;

    expect(resizeKey(view.container, "down").reachedTarget).toBe(false);

    expect(activeTab().root).toEqual(before);
  });

  it("the_even_out_chord_equalises_the_tab", async () => {
    const { view, a, b, c } = await aBesideBOverC();
    resizeKey(view.container, "down");
    resizeKey(view.container, "down");
    resizeKey(view.container, "left");
    expect(share(view.container, b)).toBe("54%");
    expect(share(view.container, a)).toBe("48%");

    const { reachedTarget } = pressKey(paneInput(view.container), "=", {
      meta: true,
      ctrl: true,
    });

    expect(reachedTarget).toBe(false);
    for (const pane of [a, b, c]) expect(share(view.container, pane)).toBe("50%");
    expect(share(view.container, b, "split")).toBe("50%");
  });
});

describe("tabs answer the conventional chords", () => {
  /** Three tabs, a pane in each, the one at `active` selected. */
  async function threeTabs(active: number) {
    const view = await mountApp();
    await panesReady(1);
    await act(async () => {
      for (const n of [2, 3]) {
        const s = useWorkspace.getState();
        const tabId = s.addTab();
        s.addPane(
          {
            id: `pane-tab-${n}-${tabId}`,
            title: "Shell",
            cwd: "/tmp",
            threadId: null,
            exited: false,
            exitCode: null,
            bell: false,
          },
          tabId,
        );
      }
      const s = useWorkspace.getState();
      s.setActiveTab(s.tabs[active]!.id);
    });
    const ids = useWorkspace.getState().tabs.map((t) => t.id);
    expect(ids).toHaveLength(3);
    return { view, ids };
  }

  it("next_tab_wraps_from_the_last_to_the_first", async () => {
    const { view, ids } = await threeTabs(1);

    expect(pressKey(paneInput(view.container), "]", { meta: true, shift: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().activeTabId).toBe(ids[2]);

    pressKey(paneInput(view.container), "]", { meta: true, shift: true });
    expect(useWorkspace.getState().activeTabId).toBe(ids[0]);
    // Selected, not moved: the strip's order is what it was.
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual(ids);
  });

  it("previous_tab_wraps_from_the_first_to_the_last", async () => {
    const { view, ids } = await threeTabs(0);

    expect(pressKey(paneInput(view.container), "[", { meta: true, shift: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().activeTabId).toBe(ids[2]);

    pressKey(paneInput(view.container), "[", { meta: true, shift: true });
    expect(useWorkspace.getState().activeTabId).toBe(ids[1]);
  });

  it("command_t_opens_a_tab", async () => {
    // A tab with a shell in it, where iTerm2's, Ghostty's and Warp's ⌘T opens one. The tab
    // that was open keeps the one pane it had: ⌘D is the split.
    const view = await mountApp();
    await panesReady(1);
    const [first] = useWorkspace.getState().tabs;

    const { reachedTarget } = pressKey(paneInput(view.container), "t", { meta: true });
    await panesReady(2);

    const s = useWorkspace.getState();
    expect(reachedTarget).toBe(false);
    expect(s.tabs).toHaveLength(2);
    expect(s.activeTabId).toBe(s.tabs[1]!.id);
    expect(s.tabs[1]!.root?.type).toBe("leaf");
    expect(s.tabs.find((t) => t.id === first!.id)!.root).toEqual(first!.root);
  });
});
