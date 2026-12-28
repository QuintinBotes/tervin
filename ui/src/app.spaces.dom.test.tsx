/**
 * @vitest-environment jsdom
 *
 * Spaces, and docked and floating panes (#930), in the mounted application with a real xterm per
 * pane and only the PTY boundary stubbed, as `app.panedrag.dom.test.tsx` stubs it. The claims about a
 * shell are that file's: no `pty_close`, no second `pty_spawn`, the same terminal element, the same
 * backend pane behind the input, and its history byte for byte.
 *
 * jsdom lays nothing out, so a drag is given the boxes it reads. Whether a floating box covers the
 * terminal under it on a GPU renderer is the real window's claim.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { movePaneToSpace, moveTabsToSpace, setAside, standAt } from "./lib/asides";
import { broadcastChoices, joinBroadcast } from "./lib/broadcasttabs";
import { listPanes } from "./lib/panes";
import { buildSnapshot } from "./lib/session";
import { frontTab, spaceHere, stripTabs, type Aside } from "./lib/spaces";
import { panePlaces, useWorkspace } from "./lib/store";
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

/** A new space made by its chord, with its shell up: the new pane. */
async function space(): Promise<string> {
  await key("n", { meta: true, ctrl: true });
  const pane = focused();
  await started(pane);
  return pane;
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

const FLOAT: Aside = { kind: "float", over: "", box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } };

describe("with one space and nothing docked or floating", () => {
  it("nothing_new_is_drawn_and_the_saved_session_says_nothing_new", async () => {
    await two();
    expect(document.querySelector("[data-space], [data-aside], [data-split=well]")).toBeNull();
    const saved = JSON.stringify(buildSnapshot(s(), "2026-12-27T00:00:00Z"));
    for (const word of ["space", "aside", '"spaceFront"']) expect(saved).not.toContain(word);
    expect(panePlaces(s()).every((place) => !("at" in place))).toBe(true);
  });

  it("a_new_tab_is_a_new_terminal_in_the_space_on_screen_and_never_a_new_space", async () => {
    await two();
    await key("t", { meta: true });
    expect(s().spaces).toEqual([]);
    const other = await space();
    const here = spaceHere(s());
    await key("t", { meta: true });
    expect(s().spaces).toHaveLength(2);
    expect(spaceHere(s())).toBe(here);
    expect(stripTabs(s())).toHaveLength(2);
    expect(holding(other).space).toBe(here);
  });
});

describe("moving a pane out of its tab and back", () => {
  it("floating_docking_and_changing_space_neither_restart_a_shell_nor_lose_or_double_its_output", async () => {
    const { a, b } = await two();
    await feed(b, "before the moves\r\n");
    const was = shellOf(b);
    const still = shellOf(a);
    const same = () => {
      expect(shellOf(b)).toEqual(was);
      expect(shellOf(b).terminal).toBe(was.terminal);
      expect(shellOf(a)).toEqual(still);
    };

    await key("f", { meta: true, alt: true, shift: true });
    expect(holding(b).aside?.kind).toBe("float");
    expect(onScreen(a) && onScreen(b)).toBe(true);
    same();
    // In place from here: the same element and not a copy of it.
    const mounted = paneEl(b);
    for (const action of ["pane.dock.right", "pane.dock.left", "pane.dock.bottom", "pane.float"]) {
      await run(action);
      expect(paneEl(b)).toBe(mounted);
      same();
    }
    await key("f", { meta: true, alt: true, shift: true });
    expect(holding(b)).toBe(holding(a));
    same();

    const c = await space();
    const [first, second] = s().spaces;
    await act(async () => movePaneToSpace(useWorkspace, b, second!.id));
    expect(holding(b).space).toBe(second!.id);
    same();
    await act(async () => movePaneToSpace(useWorkspace, b, first!.id));
    same();
    await feed(b, "after\r\n");
    expect(serialisePane(b)!.split("before the moves")).toHaveLength(2);
    expect(serialisePane(b)!.split("after")).toHaveLength(2);

    expect(listPanes(holding(c).root!)).toEqual([c]);
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
  });

  it("undo_and_redo_go_through_a_float_a_dock_and_a_move_to_a_space", async () => {
    const { a, b } = await two();
    const place = () => holding(b).aside?.kind ?? (holding(b) === holding(a) ? "split" : "tab");
    await run("pane.float");
    await run("pane.dock.left");
    await run("pane.detach");
    expect(place()).toBe("tab");
    for (const want of ["dock", "float", "split"]) {
      await run("pane.undo");
      expect(place()).toBe(want);
    }
    for (const want of ["float", "dock", "tab"]) {
      await run("pane.redo");
      expect(place()).toBe(want);
    }
    const c = await space();
    await act(async () => moveTabsToSpace(useWorkspace, [holding(b).id], holding(c).space!));
    expect(holding(b).space).toBe(holding(c).space);
    await run("pane.undo");
    expect(holding(b).space).toBe(holding(a).space);
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
  });

  it("closing_the_tab_under_a_floating_pane_leaves_its_shell_running_as_a_tab", async () => {
    const { a, b } = await two();
    await run("pane.float");
    const under = holding(a).id;
    const ended = s().panes[a]!.backendId;
    await act(async () => s().closeTab(under));
    expect(s().panes[a]).toBeUndefined();
    expect(stripTabs(s()).map((tab) => tab.id)).toEqual([holding(b).id]);
    expect(onScreen(b)).toBe(true);
    await waitFor(() => expect(api.ptyClose).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.ptyClose).mock.calls[0]![0]).toBe(ended);
  });

  it("closing_a_floating_pane_gives_the_keyboard_to_the_tab_under_it", async () => {
    const { a, b } = await two();
    await key("t", { meta: true });
    await started(focused());
    await act(async () => s().setActivePane(b));
    await run("pane.float");
    // Alone in its box, it has the close button a pane of a split has.
    await act(async () => void fireEvent.click(within(paneEl(b)).getByRole("button", { name: /^Close/ })));
    expect(s().panes[b]).toBeUndefined();
    expect(focused()).toBe(a);
  });

  it("the_only_pane_of_a_tab_and_a_pane_tmux_arranges_stay_where_they_are_and_say_why", async () => {
    await mountApp();
    const a = focused();
    await started(a);
    await run("pane.float");
    expect(s().notices.some((n) => n.includes("the only pane of its tab"))).toBe(true);
    await run("pane.dock.left");
    expect(s().notices.some((n) => n.includes("the only tab here"))).toBe(true);
    await key("d", { meta: true });
    const b = focused();
    await started(b);
    await act(async () =>
      useWorkspace.setState((st) => ({
        panes: { ...st.panes, [b]: { ...st.panes[b]!, tmuxCc: { connectionId: "c", tmuxId: "%1" } as never } },
      })),
    );
    const before = s().tabs;
    await run("pane.float");
    expect(s().tabs).toBe(before);
    expect(s().notices.some((n) => n.includes("tmux"))).toBe(true);
  });
});

describe("the keyboard", () => {
  it("goes_between_a_tab_and_what_floats_or_is_docked_and_arrows_step_out_to_a_dock", async () => {
    const { a, b } = await two();
    await run("pane.dock.left");
    expect(focused()).toBe(b);
    await key("ArrowRight", { meta: true, alt: true });
    expect(focused()).toBe(a);
    await key("ArrowLeft", { meta: true, alt: true });
    expect(focused()).toBe(b);
    await key("o", { meta: true, alt: true });
    expect(focused()).toBe(a);
  });

  it("escape_and_a_letter_reach_the_pane_that_has_it_with_a_floating_one_over_a_full_screen_program", async () => {
    const { a, b } = await two();
    act(() => feeds.get(shellBehind(a)!)!(new TextEncoder().encode("\u001b[?1049hin vim")));
    await run("pane.float");
    expect(paneEl(b).contains(document.activeElement)).toBe(true);
    expect((await key("Escape")).reachedTarget).toBe(true);
    await key("o", { meta: true, alt: true });
    expect(paneEl(a).contains(document.activeElement)).toBe(true);
    expect((await key("Escape")).reachedTarget).toBe(true);
    expect((await key("j")).reachedTarget).toBe(true);
    // An overlay still takes it from both.
    await act(async () => s().setPalette(true));
    expect(paneEl(a).contains(document.activeElement)).toBe(false);
  });

  it("the_move_and_resize_chords_move_and_resize_a_floating_box", async () => {
    await two();
    await run("pane.float");
    const box = () => (active().aside as Extract<Aside, { kind: "float" }>).box;
    const { x, h } = box();
    await key("ArrowLeft", { meta: true, alt: true, shift: true });
    expect(box().x).toBeCloseTo(x - 0.02);
    await key("ArrowUp", { meta: true, ctrl: true });
    expect(box().h).toBeCloseTo(h - 0.02);
  });

  it("the_tab_under_a_floating_pane_stays_the_selected_one_and_next_tab_goes_on_from_it", async () => {
    const { b } = await two();
    await key("t", { meta: true });
    const third = active().id;
    await act(async () => s().setActivePane(b));
    await run("pane.float");
    const selected = () => document.querySelector('[role=tab][aria-selected="true"]')?.getAttribute("data-tab");
    expect(selected()).toBe(frontTab(s())!.id);
    expect(document.querySelectorAll("[data-tab]")).toHaveLength(2);
    await key("]", { meta: true, shift: true });
    expect(s().activeTabId).toBe(third);
    expect(onScreen(b)).toBe(false);
  });
});

describe("a muted tab", () => {
  it("mutes_what_floats_over_it_whichever_came_first", async () => {
    const { a, b } = await two();
    await act(async () => s().setTabsMuted([holding(a).id], true));
    await act(async () => void standAt(useWorkspace, b, { ...FLOAT, over: holding(a).id } as Aside));
    expect(holding(b).muted).toBe(true);
    await act(async () => s().setTabsMuted([holding(a).id], false));
    expect(panePlaces(s()).some((place) => place.muted)).toBe(false);
    await act(async () => s().setTabsMuted([holding(a).id], true));
    expect(panePlaces(s()).map((place) => place.muted)).toEqual([true, true]);
  });
});

describe("spaces", () => {
  it("another_space_is_out_of_sight_whole_and_comes_back_on_the_tab_last_in_front", async () => {
    const { a } = await two();
    await key("t", { meta: true });
    await started(focused());
    const second = active().id;
    const c = await space();
    expect(onScreen(a)).toBe(false);
    expect([...document.querySelectorAll("[data-tab]")].map((el) => el.getAttribute("data-tab"))).toEqual([
      holding(c).id,
    ]);
    await key("[", { meta: true, ctrl: true });
    expect(s().activeTabId).toBe(second);
    await key("]", { meta: true, ctrl: true });
    expect(focused()).toBe(c);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("what_waits_in_a_space_out_of_sight_is_counted_once_on_its_name_and_one_chord_goes_to_it", async () => {
    const { b } = await two();
    await run("pane.float");
    await space();
    await act(async () => s().markPaneBell(b));
    const names = within(document.querySelector<HTMLElement>('[role=group][aria-label="Spaces"]')!);
    expect(names.getAllByRole("button").map((el) => el.textContent)).toEqual(["Space 11 waiting", "Space 2"]);
    await key("u", { meta: true, alt: true });
    expect(focused()).toBe(b);
    expect(onScreen(b)).toBe(true);
    expect(names.getAllByRole("button").map((el) => el.textContent)).toEqual(["Space 1", "Space 2"]);
  });

  it("closing_its_last_tab_ends_a_space_and_a_name_is_changed_by_a_double_click", async () => {
    const { a } = await two();
    const c = await space();
    const name = () => document.querySelector<HTMLElement>('[data-space][aria-pressed="true"]')!;
    await act(async () => void fireEvent.doubleClick(name()));
    const field = document.querySelector<HTMLInputElement>('[aria-label="Name of this space"]')!;
    await act(async () => {
      fireEvent.change(field, { target: { value: "api" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(name().textContent).toBe("api");
    const at = panePlaces(s()).find((place) => place.at?.includes("api"))?.at;
    expect(at).toBe("tab 1, pane 1, in the space “api”");
    await act(async () => s().closeTab(holding(c).id));
    expect(document.querySelector("[data-space]")).toBeNull();
    expect(onScreen(a)).toBe(true);
  });

  it("nothing_outside_changes_the_space_on_screen", async () => {
    const { a } = await two();
    const c = await space();
    const from = async (verb: string, paneId: string, panes?: string[]) => {
      await act(async () =>
        handlers.get(api.CTL_WINDOW_EVENT)!({ verb, paneId, name: null, actor: "agent-x", ending: true, panes }),
      );
    };
    const before = s().tabs;
    const id = (paneId: string) => s().panes[paneId]!.backendId!;
    await from("focus-pane", id(a));
    await from("focus-tab", id(a));
    await from("close-pane", id(c));
    await from("close-tab", id(c), [id(c)]);
    expect(s().tabs).toBe(before);
    expect(focused()).toBe(c);
    for (const verb of ["focus-pane", "focus-tab", "close-pane", "close-tab"]) {
      expect(s().notices.some((n) => n.includes(`agent-x asked for ${verb}, which would have changed the space`))).toBe(true);
    }
    // One in a space out of sight still closes, and the person stays where they are.
    await from("close-pane", id(a));
    expect(s().panes[a]).toBeUndefined();
    expect(focused()).toBe(c);
  });

  it("the_whole_arrangement_comes_back_from_the_saved_session", async () => {
    const { a, b } = await two();
    await run("pane.float");
    const c = await space();
    await key("t", { meta: true });
    const d = focused();
    await started(d);
    await run("pane.dock.bottom");
    await act(async () => s().setActivePane(c));
    const shape = () =>
      s().tabs.map((tab) => [
        tab.aside?.kind,
        s().spaces.findIndex((one) => one.id === tab.space),
        tab.aside?.kind === "float" && s().tabs.findIndex((one) => one.id === (tab.aside as { over: string }).over),
      ]);
    const was = shape();
    const front = s().tabs.indexOf(active());
    const saved = JSON.stringify(buildSnapshot(s(), "2026-12-27T00:00:00Z"));
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(saved);
    cleanup();
    resetWorkspace();
    let n = 0;
    await s().restoreSession((saved) => ({
      id: `again-${++n}`,
      title: saved.title,
      cwd: saved.cwd,
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    }));
    expect(shape()).toEqual(was);
    expect(s().tabs.indexOf(active())).toBe(front);
    expect(s().spaces.map((one) => one.name)).toEqual(["Space 1", "Space 2"]);
    expect([a, b, c, d]).toHaveLength(Object.keys(s().panes).length);
  });
});

describe("what the review of the built change found", () => {
  const invisible = (paneId: string) => !!paneEl(paneId).closest(".invisible");

  it("close_tab_with_the_keyboard_in_a_floating_pane_closes_the_tab_under_it_and_not_that_pane", async () => {
    const { a, b } = await two();
    await run("pane.float");
    await key("w", { meta: true, shift: true });
    expect(s().panes[a]).toBeUndefined();
    expect(s().panes[b]).toBeDefined();
    expect(holding(b).aside).toBeUndefined();
  });

  it("a_floating_pane_that_would_cover_the_pane_with_the_keyboard_is_not_drawn_until_it_has_it_again", async () => {
    const { a, b } = await two();
    await run("pane.float");
    const tab = holding(b);
    await act(async () =>
      setAside(useWorkspace, tab.id, { ...(tab.aside as Extract<Aside, { kind: "float" }>), box: { x: 0, y: 0, w: 1, h: 1 } }),
    );
    expect(invisible(b)).toBe(false);
    // Under it, nobody has seen what it asks.
    await act(async () => s().markPaneBell(a));
    expect(s().panes[a]!.bell).toBe(true);
    await key("o", { meta: true, alt: true });
    expect(focused()).toBe(a);
    expect(invisible(b)).toBe(true);
    await key("o", { meta: true, alt: true });
    expect(focused()).toBe(b);
    expect(invisible(b)).toBe(false);
  });

  it("a_second_floating_pane_stands_clear_of_the_first_and_one_it_covers_still_counts_as_waiting", async () => {
    const { a, b } = await two();
    await key("d", { meta: true });
    const c = focused();
    await started(c);
    await run("pane.float");
    await act(async () => s().setActivePane(b));
    await run("pane.float");
    const at = (paneId: string) => holding(paneId).aside as Extract<Aside, { kind: "float" }>;
    expect(at(b).box.x).toBeLessThan(at(c).box.x);
    await act(async () => setAside(useWorkspace, holding(b).id, { ...at(b), box: at(c).box }));
    await act(async () =>
      useWorkspace.setState((st) => ({ panes: { ...st.panes, [c]: { ...st.panes[c]!, secureInput: true } as never } })),
    );
    await key("u", { meta: true, alt: true });
    expect(focused()).toBe(c);
    expect(focused()).not.toBe(a);
  });

  it("two_panes_are_never_placed_by_one_sentence", async () => {
    const { b } = await two();
    await key("d", { meta: true });
    await started(focused());
    await run("pane.float");
    await act(async () => s().setActivePane(b));
    await run("pane.float");
    await key("d", { meta: true });
    await started(focused());
    const places = panePlaces(s()).map((place) => place.at ?? `${place.tab}.${place.pane}`);
    expect(new Set(places).size).toBe(4);
    await run("pane.dock.left");
    await key("d", { meta: true });
    await started(focused());
    const now = panePlaces(s()).map((place) => place.at ?? `${place.tab}.${place.pane}`);
    expect(new Set(now).size).toBe(5);
  });

  it("undo_and_redo_of_a_dock_stay_in_the_space_it_was_in_when_that_had_no_name_yet", async () => {
    const { a, b } = await two();
    await run("pane.float");
    await run("pane.dock.left");
    await space();
    await run("pane.undo");
    expect(holding(b).aside?.kind).toBe("float");
    await run("pane.undo");
    expect(holding(b)).toBe(holding(a));
    await space();
    await run("pane.redo");
    await run("pane.redo");
    expect(holding(b).aside?.kind).toBe("dock");
    expect(holding(b).space).toBe(holding(a).space);
  });

  it("undoing_the_close_of_the_only_tab_docks_what_was_docked_beside_it_again", async () => {
    const { a, b } = await two();
    await run("pane.dock.left");
    await act(async () => s().setActivePane(a));
    await key("w", { meta: true, shift: true });
    expect(holding(b).aside).toBeUndefined();
    await run("pane.undo");
    await waitFor(() => expect(holding(b).aside?.kind).toBe("dock"));
    await run("pane.redo");
    expect(holding(b).aside).toBeUndefined();
    expect(s().tabs).toHaveLength(1);
  });

  it("undoing_a_move_to_a_space_puts_the_tab_back_between_its_neighbours", async () => {
    await two();
    for (let i = 0; i < 2; i++) await key("t", { meta: true });
    const order = stripTabs(s()).map((tab) => tab.id);
    const first = active().id;
    const other = await space();
    await act(async () => s().setActiveTab(first));
    await act(async () => moveTabsToSpace(useWorkspace, [order[1]!], holding(other).space!));
    expect(stripTabs(s())).toHaveLength(2);
    await run("pane.undo");
    expect(stripTabs(s()).map((tab) => tab.id)).toEqual(order);
  });

  it("renaming_a_space_gives_the_keyboard_back_to_its_name", async () => {
    await two();
    await space();
    const name = () => document.querySelector<HTMLElement>('[data-space][aria-pressed="true"]')!;
    for (const end of ["Enter", "Escape"]) {
      await act(async () => void fireEvent.doubleClick(name()));
      await act(async () =>
        void fireEvent.keyDown(document.querySelector('[aria-label="Name of this space"]')!, { key: end }),
      );
      expect(document.activeElement).toBe(name());
    }
  });

  it("a_group_is_its_spaces_own_also_from_outside", async () => {
    const { a } = await two();
    await act(async () => s().setTabGroup(holding(a).id, "build"));
    const c = await space();
    await act(async () => s().setTabGroup(holding(c).id, "build"));
    await act(async () =>
      handlers.get(api.CTL_WINDOW_EVENT)!({
        verb: "collapse-group",
        paneId: s().panes[a]!.backendId,
        name: null,
        actor: "agent-x",
      }),
    );
    expect(holding(a).groupCollapsed).toBe(true);
    expect(holding(c).groupCollapsed).toBeUndefined();
  });

  it("a_docked_tab_moved_to_a_space_keeps_its_name_and_its_place_in_the_document", async () => {
    const { a, b } = await two();
    await run("pane.dock.left");
    await act(async () => s().renameTab(holding(b).id, "server"));
    await space();
    const to = spaceHere(s())!;
    const mounted = paneEl(b);
    await act(async () => movePaneToSpace(useWorkspace, b, to));
    expect(holding(b)).toMatchObject({ title: "server", space: to });
    expect(paneEl(b)).toBe(mounted);
    expect(holding(a).space).not.toBe(to);
  });

  it("a_space_made_with_the_keyboard_in_a_floating_pane_remembers_the_tab_under_it", async () => {
    await two();
    await key("t", { meta: true });
    await started(focused());
    await key("d", { meta: true });
    await started(focused());
    const under = active().id;
    await run("pane.float");
    await space();
    await key("[", { meta: true, ctrl: true });
    expect(s().activeTabId).toBe(under);
  });
});

// ------------------------------------------------------------------------------ the pointer

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

/** The well at 1000 by 600 under a band 40 high, each pane of the tab over the whole of it. */
function layOut() {
  const put = (el: Element | null, at: DOMRect) => {
    if (el) el.getBoundingClientRect = () => at;
  };
  put(document.querySelector("[data-well]"), box(0, 40, 1000, 600));
  document.querySelectorAll("[data-pane]").forEach((el) => put(el, box(0, 40, 1000, 600)));
  document.querySelectorAll("[data-space]").forEach((el, i) => put(el, box(i * 100, 6, 90, 28)));
  document.querySelectorAll("[data-tab]").forEach((el, i) => put(el, box(400 + i * 100, 6, 90, 28)));
}

async function drag(on: Element, to: { x: number; y: number }, alt = false) {
  layOut();
  const send = (target: EventTarget, type: string, at: { x: number; y: number }) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        clientX: at.x,
        clientY: at.y,
        altKey: alt,
      }),
    );
  await act(async () => {
    send(on, "pointerdown", { x: 500, y: 300 });
    send(window, "pointermove", to);
  });
  await act(async () => void send(window, "pointerup", to));
}
const head = (paneId: string) => paneEl(paneId).querySelector('[data-testid="pane-head"]')!;
const bar = () => document.querySelector('[data-testid="aside-bar"]')!;

describe("by pointer", () => {
  it("a_header_docks_at_the_wells_edge_and_floats_with_option_held", async () => {
    const { b } = await two();
    await drag(head(b), { x: 995, y: 300 });
    expect(holding(b).aside).toMatchObject({ kind: "dock", side: "right" });
    await drag(head(b), { x: 600, y: 200 }, true);
    expect(holding(b).aside?.kind).toBe("float");
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("the_bar_moves_a_floating_box_the_corner_resizes_it_and_a_drop_on_a_tab_joins_it", async () => {
    const { a, b } = await two();
    await act(async () => void standAt(useWorkspace, b, { ...FLOAT, over: holding(a).id } as Aside));
    await drag(bar(), { x: 600, y: 360 });
    expect(holding(b).aside).toMatchObject({ box: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 } });
    // Two drags a moment apart are two steps back; two in one second are one.
    const later = Date.now() + 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    await drag(document.querySelector('[data-testid="aside-corner"]')!, { x: 600, y: 360 });
    const { box: grown } = holding(b).aside as Extract<Aside, { kind: "float" }>;
    expect([grown.w, grown.h].map((n) => n.toFixed(2))).toEqual(["0.60", "0.60"]);
    await run("pane.undo");
    expect(holding(b).aside).toMatchObject({ box: { x: 0.2, w: 0.5 } });
    // Let go past the window's edge, it is as wide as it goes and not back where it was.
    vi.spyOn(Date, "now").mockReturnValue(later + 60_000);
    await drag(document.querySelector('[data-testid="aside-corner"]')!, { x: 1900, y: 300 });
    expect(holding(b).aside).toMatchObject({ box: { w: 0.8, h: 0.5 } });
    await drag(bar(), { x: 420, y: 20 });
    expect(holding(b)).toBe(holding(a));
  });

  it("a_tab_and_a_pane_dropped_on_a_spaces_name_go_there_and_you_stay", async () => {
    const { a, b } = await two();
    const c = await space();
    await key("t", { meta: true });
    const d = focused();
    await started(d);
    await drag(document.querySelector(`[data-tab="${holding(c).id}"]`)!, { x: 20, y: 20 });
    expect(holding(c).space).toBe(holding(a).space);
    expect(focused()).toBe(d);
    await act(async () => s().setActivePane(a));
    await drag(head(a), { x: 120, y: 20 });
    expect(holding(a).space).toBe(holding(d).space);
    expect(focused()).toBe(b);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("a_docks_edge_is_dragged_and_its_size_kept_within_the_well", async () => {
    const { b } = await two();
    await run("pane.dock.left");
    const tab = holding(b).id;
    await act(async () => setAside(useWorkspace, tab, { kind: "dock", side: "left", size: 0.4 }));
    const edge = document.querySelector('[data-aside="dock"] [role="separator"]')!;
    await act(async () => void fireEvent.keyDown(edge, { key: "ArrowRight" }));
    expect((holding(b).aside as { size: number }).size).toBeGreaterThan(0.4);
    await drag(edge, { x: 1900, y: 300 });
    expect((holding(b).aside as { size: number }).size).toBe(0.7);
  });
});

describe("beside a broadcast and a hidden strip (#1007)", () => {
  it("a_space_out_of_sight_says_on_its_name_that_typing_reaches_a_pane_there", async () => {
    const { a } = await two();
    const c = await space();
    const name = (paneId: string) => document.querySelector(`[data-space="${holding(paneId).space}"]`)!;
    await act(async () => joinBroadcast(useWorkspace, [a]));
    expect(s().broadcast?.paneIds).toEqual([c, a]);
    expect(name(a).querySelector("[data-space-broadcast]")).not.toBeNull();
    // Moved out of its tab, a member leaves the broadcast, and the name stops saying it.
    await act(async () => void standAt(useWorkspace, a, { kind: "dock", side: "left", size: 0.3 }));
    expect(s().broadcast).toBeNull();
    expect(document.querySelector("[data-space-broadcast]")).toBeNull();
  });

  it("a_row_that_adds_a_pane_to_the_broadcast_says_where_it_floats_or_which_space_it_is_in", async () => {
    const { a, b } = await two();
    await act(async () => void standAt(useWorkspace, b, { ...FLOAT, over: holding(a).id } as Aside));
    await act(async () => s().setActivePane(a));
    expect(broadcastChoices(s()).map((choice) => choice.label)).toEqual([
      expect.stringContaining("in floating pane 1 over tab 1, “"),
    ]);
    await space();
    expect(broadcastChoices(s()).map((choice) => choice.label)[0]).toContain("in tab 1, in the space “Space 1”, “");
  });

  it("the_hidden_strips_menu_is_the_space_on_screens_and_marks_the_tab_under_a_floating_pane", async () => {
    const { a, b } = await two();
    await act(async () => void standAt(useWorkspace, b, { ...FLOAT, over: holding(a).id } as Aside));
    await run("tabstrip.toggle");
    const rows = async () => {
      await act(async () => void fireEvent.click(document.querySelector('[data-testid="hidden-tabs"]')!));
      const all = [...document.querySelectorAll('[data-testid="hidden-tab"]')];
      const current = all.map((row) => row.getAttribute("aria-current"));
      await act(async () => void fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
      return current;
    };
    expect(focused()).toBe(b);
    expect(await rows()).toEqual(["true"]);
    await space();
    expect(await rows()).toEqual(["true"]);
    // The other space is still reached by its name, which is not part of the strip.
    expect(document.querySelectorAll("[data-space]")).toHaveLength(2);
  });
});
