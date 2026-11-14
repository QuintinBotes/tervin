/**
 * @vitest-environment jsdom
 *
 * A pane asking for someone: the ring it draws while the keyboard is elsewhere, and the
 * chord that goes to it.
 *
 * The notification arrives through the same `pane://notification` listener the host
 * emits on, with the backend's session id on the wire, so the translation to the
 * store's pane id is under test rather than assumed. `pty_spawn` has no Rust behind it
 * in jsdom and answers in the backend's shape, as in `app.bell.dom.test.tsx`;
 * `crates/terminal-core/src/signals.rs` covers the bytes becoming a notification.
 *
 * Not covered here: what the ring looks like. jsdom applies no stylesheet, so this
 * asserts the attribute the `base.css` rule is keyed on.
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
import { nextPaneWantingYou, useWorkspace, type Pane, type ThreadView } from "./lib/store";

let spawnCount = 0;
let handlers: Map<string, (payload: unknown) => void>;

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

async function notify(backendPaneId: string): Promise<void> {
  const handler = handlers.get("pane://notification");
  if (!handler) throw new Error("App registered no pane://notification listener");
  await act(async () => handler({ paneId: backendPaneId, title: "Build", body: "done" }));
}

function ringed(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-pane][data-wants-you]")].map(
    (el) => el.getAttribute("data-pane")!,
  );
}

/** Two panes split side by side, focus on the first. Returns the second's id. */
async function twoPanes(): Promise<{ first: string; second: string }> {
  await panesReady(1);
  const second = shell("/split");
  await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
  await panesReady(2);
  const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!;
  await act(async () => useWorkspace.getState().setActivePane(first.id));
  return { first: first.id, second: second.id };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

afterEach(cleanup);

describe("a program's notification", () => {
  it("rings_the_unfocused_pane_it_came_from_until_that_pane_is_looked_at", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    expect(ringed(container)).toEqual([]);

    await notify("backend-/split");

    expect(ringed(container)).toEqual([second]);
    await act(async () => useWorkspace.getState().setActivePane(second));
    expect(ringed(container)).toEqual([]);
  });

  it("draws_no_ring_on_the_pane_with_the_keyboard", async () => {
    backend();
    const { container } = await mountApp();
    await twoPanes();

    await notify("backend-.");

    expect(ringed(container)).toEqual([]);
  });

  it("marks_nothing_when_no_open_pane_holds_that_session", async () => {
    backend();
    const { container } = await mountApp();
    await twoPanes();

    await notify("backend-closed-long-ago");

    expect(ringed(container)).toEqual([]);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.bell)).toBe(false);
  });

  it("is_on_the_rail_under_tervins_words_not_as_tervins_own", async () => {
    backend();
    await mountApp();
    await twoPanes();

    await notify("backend-/split");

    expect(useWorkspace.getState().notices).toContain("A program in a pane: Build: done");
  });
});

describe("a click on a program's banner", () => {
  async function clicked(backendPaneId: string): Promise<void> {
    const handler = handlers.get(api.PANE_FOCUS_REQUEST_EVENT);
    if (!handler) throw new Error("App registered no pane://focus-request listener");
    await act(async () => handler({ paneId: backendPaneId }));
  }

  it("puts_the_keyboard_in_the_pane_it_came_from_in_whichever_tab_and_surface", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await notify("backend-/split");
    // Somewhere else entirely: another tab, and another surface.
    await act(async () => {
      useWorkspace.getState().addTab();
    });
    await settle();
    await act(async () => useWorkspace.getState().setSurface("review"));

    await clicked("backend-/split");

    const s = useWorkspace.getState();
    expect(s.surface).toBe("terminal");
    const tab = s.tabs.find((t) => t.id === s.activeTabId)!;
    expect(tab.activePaneId).toBe(second);
    expect(ringed(container)).toEqual([]);
  });

  it("moves_nothing_for_a_session_no_open_pane_holds", async () => {
    backend();
    await mountApp();
    const { first } = await twoPanes();

    await clicked("backend-closed-long-ago");

    const s = useWorkspace.getState();
    expect(s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId).toBe(first);
  });
});

describe("the chord for the pane waiting on you", () => {
  it("moves_the_keyboard_to_it_and_answers_it", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await notify("backend-/split");

    const { reachedTarget } = pressKey(document.body, "u", { meta: true, alt: true });

    expect(reachedTarget).toBe(false);
    const tab = useWorkspace.getState().tabs.find(
      (t) => t.id === useWorkspace.getState().activeTabId,
    )!;
    expect(tab.activePaneId).toBe(second);
    expect(ringed(container)).toEqual([]);
  });

  it("says_so_when_nothing_is_waiting_and_keeps_the_keyboard_where_it_was", async () => {
    backend();
    await mountApp();
    const { first } = await twoPanes();

    const { reachedTarget } = pressKey(document.body, "u", { meta: true, alt: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().notices).toContain("No other pane is waiting on you.");
    const tab = useWorkspace.getState().tabs.find(
      (t) => t.id === useWorkspace.getState().activeTabId,
    )!;
    expect(tab.activePaneId).toBe(first);
  });

  it("finds_a_pane_in_another_tab_and_wraps_past_the_end", async () => {
    backend();
    await mountApp();
    const { first, second } = await twoPanes();
    await act(async () => useWorkspace.getState().setActivePane(second));
    await act(async () => {
      const s = useWorkspace.getState();
      useWorkspace.setState({ panes: { ...s.panes, [first]: { ...s.panes[first]!, bell: true } } });
    });

    // Focused on the second pane, the one wanting you is behind it: the search wraps.
    expect(nextPaneWantingYou(useWorkspace.getState())).toBe(first);

    // A pane in another tab is found from here as well.
    const before = useWorkspace.getState().activeTabId;
    await act(async () => {
      useWorkspace.getState().addTab();
    });
    await settle();
    expect(useWorkspace.getState().activeTabId).not.toBe(before);
    expect(nextPaneWantingYou(useWorkspace.getState())).toBe(first);
  });
});

describe("a Thread waiting on you in a pane", () => {
  /** A Thread stopped on a permission question, running in `paneId`. */
  async function threadWaitingIn(paneId: string): Promise<void> {
    const thread: ThreadView = {
      id: "thr_waiting",
      profileId: "profile_1",
      runtimeId: "claude-code",
      title: "Rebuild the index",
      state: "waiting_for_permission",
      events: [],
      capabilities: null,
      permissions: null,
      info: null,
      paneId: null,
      windowPaneId: paneId,
    };
    await act(async () => useWorkspace.setState({ threads: { [thread.id]: thread } }));
  }

  function tabMarks(container: HTMLElement): { glyph: string; says: string | null }[] {
    return [...container.querySelectorAll('[role="tab"] [data-tab-activity].tone-amber')].map(
      (el) => ({ glyph: el.textContent ?? "", says: el.getAttribute("title") }),
    );
  }

  it("marks_its_tab_with_its_own_glyph_and_sentence_not_the_bells", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    expect(tabMarks(container)).toEqual([]);

    await threadWaitingIn(second);

    expect(tabMarks(container)).toEqual([
      { glyph: "[?]", says: "A Thread in this tab is waiting on you" },
    ]);
  });

  it("names_both_when_the_tab_also_holds_a_notification", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await threadWaitingIn(second);

    await notify("backend-/split");

    expect(tabMarks(container)).toEqual([
      {
        glyph: "[!]",
        says: "A pane in this tab rang the bell or sent a notification, and a Thread in it is waiting on you",
      },
    ]);
  });

  it("adds_waiting_to_the_panes_spoken_name_only_while_it_waits", async () => {
    backend();
    const { container } = await mountApp();
    const { first, second } = await twoPanes();
    const named = (id: string): string[] =>
      container.querySelector(`[data-pane="${id}"]`)!.getAttribute("aria-labelledby")!.split(" ");
    expect(named(second)).toHaveLength(1);

    await notify("backend-/split");

    const ids = named(second);
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[1]!)?.textContent).toBe("waiting on you");
    // The pane with the keyboard says nothing about waiting, and nor does this one once
    // it is looked at.
    expect(named(first)).toHaveLength(1);
    await act(async () => useWorkspace.getState().setActivePane(second));
    expect(named(second)).toHaveLength(1);
  });
});
