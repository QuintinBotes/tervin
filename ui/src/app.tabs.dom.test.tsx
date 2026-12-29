/**
 * @vitest-environment jsdom
 *
 * Tabs in last-used order, pinned, several at once, and a colour per folder (#975).
 *
 * The keys are aimed at xterm's own textarea, because Ctrl+Tab has to be Tervin's while a terminal
 * has the keyboard. jsdom lays nothing out, so where a drop lands is `app.tabreorder.dom.test.tsx`'s.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { FOLDER_COLOURS, useFolderColours } from "./lib/foldercolours";
import * as api from "./lib/api";
import { fromWorkspace } from "./lib/layouts";
import { panePlaces, useWorkspace, type Pane } from "./lib/store";
import { PALETTES } from "./design/themes";
import { thread } from "./surfaces/graph/fleet.fixture";
import { pickTabs } from "./surfaces/terminal/pickedtabs";

let rows: Record<string, string>;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  useFolderColours.setState({}, true);
  pickTabs([]);
  rows = {};
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows[key] ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    rows[key] = value;
  });
});

afterEach(cleanup);

const store = () => useWorkspace.getState();
const order = () => store().tabs.map((t) => t.title).join("");
const active = () => store().tabs.find((t) => t.id === store().activeTabId)?.title;
const id = (title: string) => store().tabs.find((t) => t.title === title)!.id;
const pane = (name: string, cwd: string): Pane => ({
  id: name,
  title: "Shell",
  cwd,
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});

/** Four tabs named A to D, in /A to /D, with A in front and last used. */
async function fourTabs(): Promise<HTMLElement> {
  const { container } = await mountApp();
  await act(async () => {
    const first = store().tabs[0]!;
    store().renameTab(first.id, "A");
    store().setPaneCwd(first.activePaneId!, "/A");
    for (const name of ["B", "C", "D"]) {
      const tab = store().addTab();
      store().addPane(pane(`pane-${name}`, `/${name}`), tab);
      store().renameTab(tab, name);
    }
    store().setActiveTab(id("A"));
  });
  return container;
}

const tabNamed = (container: HTMLElement, title: string) =>
  container.querySelector<HTMLElement>(`[data-tab="${id(title)}"]`)!;
const row = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-testid="tab-menu"] button')].find(
    (b) => b.textContent === label,
  );
async function menu(container: HTMLElement, title: string, label: string): Promise<void> {
  await act(async () => void fireEvent.contextMenu(tabNamed(container, title)));
  expect(row(label), `no row ${label}`).toBeTruthy();
  await act(async () => void fireEvent.click(row(label)!));
}

describe("ctrl+tab", () => {
  const input = (c: HTMLElement) => c.querySelector(".terminal-surface .xterm-helper-textarea")!;
  const press = (c: HTMLElement, shift = false) => pressKey(input(c), "Tab", { ctrl: true, shift });
  const letGo = () => act(async () => void fireEvent.keyUp(window, { key: "Control", ctrlKey: false }));

  it("goes_back_to_the_tab_used_before_this_one_while_a_terminal_has_the_keyboard", async () => {
    const container = await fourTabs();
    await act(async () => store().setActiveTab(id("C")));

    expect(press(container).reachedTarget).toBe(false);
    expect(active()).toBe("A");
    await letGo();
    press(container);
    expect(active()).toBe("C");
  });

  it("keeps_the_order_still_until_ctrl_is_let_go_and_turns_round_with_shift", async () => {
    const container = await fourTabs();
    // Used in the order D C B A, A the last: the list is A B C D.
    await act(async () => ["D", "C", "B", "A"].forEach((t) => store().setActiveTab(id(t))));

    press(container);
    press(container);
    expect(active()).toBe("C");
    // Shift let go between two presses is not Ctrl let go.
    await act(async () => void fireEvent.keyUp(window, { key: "Shift", ctrlKey: true }));
    press(container, true);
    expect(active()).toBe("B");
    press(container);
    await letGo();

    // C is now the last used, A the one before it.
    press(container);
    expect(active()).toBe("A");
  });

  it("goes_by_position_where_settings_says_so", async () => {
    const container = await fourTabs();
    await act(async () => {
      store().setAppearance({ tabCycle: "position" });
      store().setActiveTab(id("D"));
    });
    press(container);
    expect(active()).toBe("A");
    press(container);
    expect(active()).toBe("B");
    press(container, true);
    expect(active()).toBe("A");
  });
});

describe("a pinned tab", () => {
  it("stays_first_is_left_by_close_others_and_comes_back_pinned", async () => {
    let saved: string | null = null;
    vi.spyOn(api, "workspaceSave").mockImplementation(async (_id, _name, json) => void (saved = json));
    vi.spyOn(api, "workspaceLoad").mockImplementation(async () => saved);
    const container = await fourTabs();

    await menu(container, "C", "Pin tab");
    expect(order()).toBe("CABD");
    expect(tabNamed(container, "C").querySelector('[aria-label="Pinned"]')).toBeTruthy();

    await act(async () => store().moveTab(id("D"), 0));
    expect(order()).toBe("CDAB");

    await menu(container, "D", "Close other tabs");
    expect(order()).toBe("CD");
    expect(active()).toBe("D");

    await act(async () => store().saveSession(() => null));
    await act(async () => resetWorkspace());
    await act(async () => void (await store().restoreSession((p) => pane(`new-${p.id}`, p.cwd))));
    expect(store().tabs.map((t) => [t.title, Boolean(t.pinned)])).toEqual([
      ["C", true],
      ["D", false],
    ]);
  });
});

describe("a muted tab", () => {
  const mark = (c: HTMLElement, title: string) =>
    tabNamed(c, title).querySelector("[data-tab-muted]")?.textContent;
  const patch = (over: Partial<Pane>) =>
    useWorkspace.setState((s) => ({ panes: { ...s.panes, "pane-B": { ...s.panes["pane-B"]!, ...over } } }));

  it("says_so_tells_the_host_and_comes_back_muted", async () => {
    let saved: string | null = null;
    vi.spyOn(api, "workspaceSave").mockImplementation(async (_id, _name, json) => void (saved = json));
    vi.spyOn(api, "workspaceLoad").mockImplementation(async () => saved);
    const container = await fourTabs();
    await act(async () => patch({ backendId: "host-B" }));

    await menu(container, "B", "Mute tab");
    expect(mark(container, "B")).toBe("muted");
    expect(mark(container, "C")).toBeUndefined();
    expect(panePlaces(store()).find((p) => p.paneId === "host-B")?.muted).toBe(true);

    await act(async () => store().saveSession(() => null));
    await act(async () => resetWorkspace());
    await act(async () => void (await store().restoreSession((p) => pane(`new-${p.id}`, p.cwd))));
    expect(store().tabs.map((t) => Boolean(t.muted))).toEqual([false, true, false, false]);
  });

  it("still_says_that_an_agent_in_it_waits_and_that_a_program_rang", async () => {
    const container = await fourTabs();
    await act(async () => {
      patch({ bell: true, threadId: "thr_1" });
      useWorkspace.setState({ threads: { thr_1: thread({ id: "thr_1", state: "awaiting_input" }) } });
    });
    const heard = () => screen.getByTestId("waiting-announcement").textContent;
    const drawn = tabNamed(container, "B").innerHTML;
    expect(heard()).toBe("1 agent is waiting on you");

    await menu(container, "B", "Mute tab");
    expect(mark(container, "B")).toBe("muted");
    expect(heard()).toBe("1 agent is waiting on you");
    // Everything else the tab draws is as it was.
    tabNamed(container, "B").querySelector("[data-tab-muted]")!.remove();
    expect(tabNamed(container, "B").innerHTML).toBe(drawn);
  });

  it("is_not_opened_muted_by_a_layout_that_says_so", async () => {
    await fourTabs();
    await act(async () => store().setTabsMuted([id("B")], true));
    const config = fromWorkspace(store(), { id: "l", name: "L", savedAt: "2026-12-28T00:00:00Z", tabId: id("B") });
    expect(config.tabs[0]!.muted).toBe(true);
    await act(async () => store().openLayout(config));
    expect(store().tabs).toHaveLength(5);
    expect(store().tabs[4]!.muted).toBeUndefined();
  });
});

describe("several tabs picked", () => {
  const click = (c: HTMLElement, title: string, how: object) =>
    act(async () => void fireEvent.click(tabNamed(c, title), how));

  it("are_grouped_and_closed_together_and_a_plain_click_lets_them_go", async () => {
    const container = await fourTabs();
    await click(container, "C", { metaKey: true });
    expect(active()).toBe("A");
    expect(tabNamed(container, "C").querySelector('[aria-label="Selected"]')).toBeTruthy();
    expect(tabNamed(container, "A").querySelector('[aria-label="Selected"]')).toBeTruthy();

    await menu(container, "C", "Group 2 tabs…");
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Group name"]')!;
    await act(async () => void fireEvent.change(field, { target: { value: "api" } }));
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
    expect(store().tabs.filter((t) => t.group === "api").map((t) => t.title)).toEqual(["A", "C"]);

    await click(container, "B", {});
    expect(container.querySelector('[aria-label="Selected"]')).toBeNull();

    await click(container, "D", { shiftKey: true });
    await menu(container, "D", "Close 2 tabs");
    expect(order()).toBe("AC");
  });

  it("move_as_one_on_the_chord_that_moves_a_tab", async () => {
    const container = await fourTabs();
    await click(container, "B", { metaKey: true });
    pressKey(container.querySelector(".terminal-surface .xterm-helper-textarea")!, "ArrowRight", {
      meta: true,
      ctrl: true,
      shift: true,
    });
    expect(order()).toBe("CABD");
  });

  it("ask_one_question_when_something_runs_in_any_of_them", async () => {
    const container = await fourTabs();
    await act(async () =>
      useWorkspace.setState({
        runningBlocks: { b1: { id: "b1", paneId: "pane-C", command: "cargo build", startedAt: 0 } as never },
      }),
    );
    await menu(container, "A", "Close other tabs");
    expect(order()).toBe("ABCD");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("cargo build");
    await act(async () => void fireEvent.click(document.querySelector('[data-testid="close-confirm"]')!));
    expect(order()).toBe("A");
  });
});

describe("a folder's colour", () => {
  const mark = (c: HTMLElement, title: string) =>
    tabNamed(c, title).querySelector<HTMLElement>("[data-folder-colour]");

  it("is_worn_by_every_tab_in_the_folder_named_in_words_and_kept", async () => {
    const container = await fourTabs();
    await act(async () => store().setPaneCwd("pane-C", "/B/src"));
    await menu(container, "B", "Colour for B…");
    await act(async () => void fireEvent.click(row("B: green")!));

    expect(mark(container, "B")?.getAttribute("aria-label")).toBe("Folder colour: green (B)");
    expect(mark(container, "C")?.dataset.folderColour).toBe("green");
    expect(mark(container, "D")).toBeNull();
    expect(JSON.parse(rows["tabs.folderColours"]!)).toEqual({ "/B": "green" });

    // The tab's own colour is the nearer answer.
    await act(async () => store().setTabColour(id("C"), "red"));
    expect(mark(container, "C")).toBeNull();

    // A launch: memory is empty and the row is all there is.
    cleanup();
    resetWorkspace();
    useFolderColours.setState({}, true);
    const again = await fourTabs();
    await act(async () => {});
    expect(mark(again, "B")?.dataset.folderColour).toBe("green");
  });

  it("is_never_put_on_a_tab_of_another_machine", async () => {
    rows["tabs.folderColours"] = JSON.stringify({ "/B": "green" });
    const container = await fourTabs();
    await act(async () =>
      useWorkspace.setState((s) => ({ panes: { ...s.panes, "pane-B": { ...s.panes["pane-B"]!, remote: true } } })),
    );
    expect(mark(container, "B")).toBeNull();
  });

  it("is_never_the_attention_or_the_live_colour", () => {
    expect(FOLDER_COLOURS).not.toContain("magenta");
    expect(FOLDER_COLOURS).not.toContain("blue");
    // The live colour is `--primary`'s, at an alpha in the dark theme.
    const css = readFileSync("ui/src/design/theme.css", "utf8");
    const kept = [...css.matchAll(/--(?:attention|attention-text|primary|live-border):\s*(#\w{6})/g)].map((m) => m[1]);
    expect(kept.length).toBeGreaterThanOrEqual(6);
    for (const palette of PALETTES) {
      for (const c of FOLDER_COLOURS) expect(kept).not.toContain(palette.ansi[c].toLowerCase());
    }
  });
});
