/**
 * @vitest-environment jsdom
 *
 * A zoom says so, and never hides where the keyboard is (spec 051, US4).
 *
 * ⇧⌘↵ fills the tab with one pane and hides the others with `display: none`, still running.
 * Before this nothing on screen said so: no word on the pane, its header or its tab, and an
 * agent waiting for approval in a hidden pane waited where nobody could see it. And focus
 * could move into a hidden pane: `setActivePane` and `focusAdjacentPane` left the zoom
 * alone, so ⌘] while zoomed put the keyboard in a pane drawn nowhere.
 *
 * The whole application is mounted with a real xterm per pane. The PTY boundary is stubbed
 * as `app.attention.dom.test.tsx` stubs it, each spawn answering with a backend id made from
 * the pane's directory, so a host event can name a pane the way the host would.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { leaf, serialise, splitPane } from "./lib/panes";
import { SESSION_VERSION, type SessionSnapshot } from "./lib/session";
import { useWorkspace, type Pane } from "./lib/store";

let spawnCount = 0;
let handlers: Map<string, (payload: unknown) => void>;
/**
 * Which test this is, in every pane id and directory it makes. A pane that moved keeps its
 * terminal under its id past the test that made it, so a second test reusing the id would
 * adopt the first one's terminal and never spawn.
 */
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

interface Three {
  first: string;
  second: string;
  third: string;
  /** The id the host knows `third` by, which is how a host event names it. */
  thirdBackend: string;
}

/** `first | second | third`, with `second` zoomed and the keyboard in it. */
async function zoomedOnTheMiddleOfThree(): Promise<Three> {
  await panesReady(1);
  const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!.id;
  const [second, third] = [shell(`/second-${run}`), shell(`/third-${run}`)];
  await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
  await panesReady(2);
  await act(async () => useWorkspace.getState().splitFocusedPane("row", third));
  await panesReady(3);
  await act(async () => useWorkspace.getState().setActivePane(second.id));
  await act(async () => useWorkspace.getState().toggleZoom());
  expect(activeTab().zoomedPaneId).toBe(second.id);
  return { first, second: second.id, third: third.id, thirdBackend: `backend-${third.cwd}` };
}

function activeTab() {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!;
}

/** Whether a pane is drawn, which a zoom's `display: none` on its branch decides. */
function onScreen(container: HTMLElement, paneId: string): boolean {
  const pane = container.querySelector(`[data-pane="${paneId}"]`);
  if (!pane) throw new Error(`pane ${paneId} is not in the document`);
  return pane.closest('[style*="display: none"]') === null;
}

/** A bell on a pane, as a program's BEL arrives: through the store's own setter. */
async function ring(paneId: string): Promise<void> {
  await act(async () => useWorkspace.getState().markPaneBell(paneId));
}

function badge(container: HTMLElement, paneId: string): HTMLElement | null {
  return container.querySelector(`[data-pane="${paneId}"] [data-testid="pane-head-zoom"]`);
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

/** Every route that moves the keyboard to another pane, each aimed at `third`. */
const ROUTES: [string, (panes: Three) => Promise<void>][] = [
  [
    "⌘]",
    async () => {
      pressKey(document.body, "]", { meta: true });
    },
  ],
  [
    // By direction: `third` is to the right of `second`, and a zoom does not move it.
    "⌥⌘→",
    async () => {
      pressKey(document.body, "ArrowRight", { meta: true, alt: true });
    },
  ],
  [
    "⌥⌘U",
    async ({ third }) => {
      // A pane that wants you is what this chord goes to.
      await ring(third);
      pressKey(document.body, "u", { meta: true, alt: true });
    },
  ],
  [
    "a click on the program's banner",
    async ({ thirdBackend }) => {
      const handler = handlers.get(api.PANE_FOCUS_REQUEST_EVENT);
      if (!handler) throw new Error("App registered no pane://focus-request listener");
      await act(async () => handler({ paneId: thirdBackend }));
    },
  ],
];

/**
 * Where the keyboard is, where xterm draws its focused cursor, and where the focus line is
 * drawn, are one answer (#188, items 1 and 2).
 *
 * Seen in the real window through the e2e harness on spec 051's branch: two panes wearing
 * xterm's `.xterm.focus` after a directional focus, and a focus line that only a
 * `mousedown` moved. One `.xterm.focus` was seen there after the fix, on 2026-12-23.
 */
describe("the focus line follows the keyboard", () => {
  async function sideBySide(): Promise<{ first: string; second: string }> {
    await panesReady(1);
    const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!.id;
    const second = shell(`/right-${run}`);
    await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
    await panesReady(2);
    await act(async () => useWorkspace.getState().setActivePane(first));
    await settle();
    return { first, second: second.id };
  }

  /** The live terminal's text area, which is where xterm takes the keyboard. */
  function keyboardOf(container: HTMLElement, paneId: string): HTMLTextAreaElement {
    const area = container.querySelector<HTMLTextAreaElement>(
      `[data-pane="${paneId}"] .xterm-helper-textarea`,
    );
    if (!area) throw new Error(`pane ${paneId} has no terminal`);
    return area;
  }

  it("a_directional_focus_leaves_one_terminal_drawn_focused", async () => {
    const { container } = await mountApp();
    const { first, second } = await sideBySide();
    expect(document.activeElement).toBe(keyboardOf(container, first));

    pressKey(document.body, "ArrowRight", { meta: true, alt: true });
    await settle();

    expect(activeTab().activePaneId).toBe(second);
    expect(document.activeElement).toBe(keyboardOf(container, second));
    const drawn = [...container.querySelectorAll(".xterm.focus")];
    expect(drawn.map((el) => el.closest("[data-pane]")!.getAttribute("data-pane"))).toEqual([
      second,
    ]);
  });

  it("splitting_the_focused_pane_leaves_one_terminal_drawn_focused", async () => {
    // The split moves the focused terminal's element, and an engine sends no blur for a
    // focused element taken out of the document. Seen in WebKit as a cursor in each pane.
    const { container } = await mountApp();
    const drawn = () =>
      [...container.querySelectorAll(".xterm.focus")].map((el) =>
        el.closest("[data-pane]")!.getAttribute("data-pane"),
      );
    for (const shift of [false, true]) {
      pressKey(document.activeElement!, "d", { meta: true, shift });
      await settle();
      expect(document.activeElement).toBe(keyboardOf(container, activeTab().activePaneId!));
      expect(drawn()).toEqual([activeTab().activePaneId]);
    }
  });

  it("focus_that_arrives_without_a_mousedown_moves_the_focus_line_with_it", async () => {
    // A Tab press, an assistive technology, or a script: anything that puts the keyboard
    // in a pane's terminal without the surface seeing a mousedown first.
    const { container } = await mountApp();
    const { first, second } = await sideBySide();

    await act(async () => keyboardOf(container, second).focus());
    await settle();

    expect(document.activeElement).toBe(keyboardOf(container, second));
    expect(activeTab().activePaneId).toBe(second);
    const lined = [...container.querySelectorAll("[data-pane][data-focused]")].map((el) =>
      el.getAttribute("data-pane"),
    );
    expect(lined).toEqual([second]);
    expect(lined).not.toContain(first);
  });
});

describe("a zoom never hides where the keyboard is", () => {
  it.each(ROUTES)("focusing_a_pane_hidden_by_a_zoom_ends_the_zoom, by %s", async (_, move) => {
    const { container } = await mountApp();
    const panes = await zoomedOnTheMiddleOfThree();
    const { third } = panes;
    expect(onScreen(container, third)).toBe(false);

    await move(panes);

    expect(activeTab().activePaneId).toBe(third);
    expect(activeTab().zoomedPaneId).toBeNull();
    expect(onScreen(container, third)).toBe(true);
  });

  it("a_click_on_the_zoomed_tab_leaves_the_keyboard_on_the_pane_that_is_drawn", async () => {
    // The tab marker route. Selecting a tab moves no pane's keyboard in this tree, so the
    // claim it can make is the other half: after the click the keyboard is in a pane on
    // screen, which here means the zoomed one, still zoomed.
    const { container } = await mountApp();
    const { second, third } = await zoomedOnTheMiddleOfThree();
    await ring(third);

    fireEvent.click(container.querySelector(`[role="tab"][data-tab="${activeTab().id}"]`)!);

    expect(activeTab().activePaneId).toBe(second);
    expect(onScreen(container, second)).toBe(true);
  });
});

describe("a zoom says so", () => {
  it("the_zoomed_panes_header_says_how_many_are_hidden", async () => {
    const { container } = await mountApp();
    const { first, second, third } = await zoomedOnTheMiddleOfThree();

    expect(badge(container, second)?.textContent).toBe("Zoomed · 2 hidden");
    // On the pane that fills the tab and nowhere else.
    expect(badge(container, first)).toBeNull();
    expect(badge(container, third)).toBeNull();

    await act(async () => useWorkspace.getState().toggleZoom());
    expect(badge(container, second)).toBeNull();
  });

  it("a_hidden_pane_that_wants_you_is_counted_on_the_badge", async () => {
    const { container } = await mountApp();
    const { second, third } = await zoomedOnTheMiddleOfThree();

    await ring(third);

    expect(badge(container, second)?.textContent).toBe("Zoomed · 2 hidden · 1 waiting");
    // The attention colour's text token, and a word beside it, so the colour is not the
    // only thing saying it.
    const waiting = badge(container, second)!.querySelector(
      '[data-testid="pane-head-zoom-waiting"]',
    );
    expect(waiting?.className).toContain("text-attention-text");
    expect(waiting?.textContent).toContain("waiting");
  });

  it("the_tab_says_it_is_zoomed", async () => {
    const { container } = await mountApp();
    await zoomedOnTheMiddleOfThree();
    const tab = () => container.querySelector(`[role="tab"][data-tab="${activeTab().id}"]`)!;

    expect(tab().textContent).toContain(" · zoomed");

    await act(async () => useWorkspace.getState().toggleZoom());
    expect(tab().textContent).not.toContain("zoomed");
  });

  it("a_restored_tab_is_zoomed_where_it_was_left", async () => {
    // Q8's default: a zoom is part of the arrangement a relaunch brings back, and it comes
    // back saying so.
    const snapshot: SessionSnapshot = {
      version: SESSION_VERSION,
      savedAt: "2026-11-15T00:00:00.000Z",
      tabs: [
        {
          title: "work",
          tree: serialise(splitPane(leaf("saved-a"), "saved-a", "row", "saved-b")),
          activePaneId: "saved-b",
          zoomedPaneId: "saved-b",
        },
      ],
      panes: [
        { id: "saved-a", title: "Shell", cwd: `/restored-a-${run}` },
        { id: "saved-b", title: "Shell", cwd: `/restored-b-${run}` },
      ],
      activeTabIndex: 0,
    };
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(JSON.stringify(snapshot));

    const { container } = await mountApp();
    await panesReady(2);

    const panes = Object.values(useWorkspace.getState().panes);
    const b = panes.find((p) => p.cwd === `/restored-b-${run}`)!.id;
    const a = panes.find((p) => p.cwd === `/restored-a-${run}`)!.id;
    expect(activeTab().zoomedPaneId).toBe(b);
    expect(onScreen(container, a)).toBe(false);
    expect(badge(container, b)?.textContent).toBe("Zoomed · 1 hidden");
  });

  it("a_screen_reader_hears_that_other_panes_are_hidden", async () => {
    const { container } = await mountApp();
    const { second } = await zoomedOnTheMiddleOfThree();

    const spoken = container
      .querySelector(`[data-pane="${second}"]`)!
      .getAttribute("aria-labelledby")!
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "");

    expect(spoken).toContain("zoomed, 2 other panes hidden");
  });
});
