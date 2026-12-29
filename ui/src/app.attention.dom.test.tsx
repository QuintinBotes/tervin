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
import { PAGE_CSS } from "./design/pagesheets.testkit";

let spawnCount = 0;
let handlers: Map<string, (payload: unknown) => void>;
/** Every handler per event, for the events each pane subscribes to on its own. */
let everyHandler: Map<string, ((payload: unknown) => void)[]>;

function backend(): void {
  spawnCount = 0;
  handlers = new Map();
  everyHandler = new Map();
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    handlers.set(event, handler as (payload: unknown) => void);
    everyHandler.set(event, [...(everyHandler.get(event) ?? []), handler as (p: unknown) => void]);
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

async function notify(
  backendPaneId: string,
  notice = { title: "Build", body: "done" },
): Promise<void> {
  const handler = handlers.get("pane://notification");
  if (!handler) throw new Error("App registered no pane://notification listener");
  await act(async () => handler({ paneId: backendPaneId, ...notice }));
}

function ringed(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-pane][data-wants-you]")].map(
    (el) => el.getAttribute("data-pane")!,
  );
}

function tabMarks(container: HTMLElement): { glyph: string; says: string | null }[] {
  return [...container.querySelectorAll('[role="tab"] [data-tab-activity][data-tone="amber"]')].map(
    (el) => ({ glyph: el.textContent ?? "", says: el.getAttribute("title") }),
  );
}

function activePane(): string | null {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId;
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
  // The three as `an_osc_777_9_or_99_notification_is_that_signal_and_nothing_else` reads them out
  // of a real PTY (spec 029 US7).
  it.each([
    ["OSC 777", { title: "Build", body: "done" }],
    ["OSC 9", { title: "", body: "Build done" }],
    ["OSC 99", { title: "Build done", body: "" }],
  ])("an_osc_notify_from_a_pane_lights_the_bell_and_nothing_else: %s", async (_, notice) => {
    backend();
    await mountApp();
    const { second } = await twoPanes();
    const before = useWorkspace.getState();

    await notify("backend-/split", notice);

    const after = useWorkspace.getState();
    expect(after.panes[second]).toEqual({ ...before.panes[second], bell: true });
    expect(after.notices).toHaveLength(before.notices.length + 1);
    // Nobody is said to be waiting, and no agent is said to be there.
    expect(after.pendingApprovals).toBe(before.pendingApprovals);
    expect(after.threads).toBe(before.threads);
    expect(after.surface).toBe(before.surface);
  });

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

describe("the menu bar extra (spec 050)", () => {
  async function menu(event: string, payload?: unknown): Promise<void> {
    const handler = handlers.get(event);
    if (!handler) throw new Error(`App registered no ${event} listener`);
    await act(async () => handler(payload));
  }

  it("its_go_to_the_waiting_pane_item_is_the_chords_own_action", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await notify("backend-/split");
    await act(async () => useWorkspace.getState().setSurface("review"));

    await menu(api.MENU_ACTION_EVENT, { action: "pane.focus.waiting" });

    const s = useWorkspace.getState();
    expect(s.surface).toBe("terminal");
    expect(s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId).toBe(second);
    expect(ringed(container)).toEqual([]);
  });

  it("opens_the_surface_it_names", async () => {
    backend();
    await mountApp();
    await twoPanes();

    await menu(api.MENU_ACTION_EVENT, { action: "surface.diagnostics" });

    expect(useWorkspace.getState().surface).toBe("diagnostics");
  });

  it("mark_read_clears_every_bell_and_leaves_the_keyboard_where_it_was", async () => {
    backend();
    const { container } = await mountApp();
    const { first, second } = await twoPanes();
    await notify("backend-/split");
    expect(ringed(container)).toEqual([second]);

    await menu(api.ATTENTION_CLEARED_EVENT);

    expect(ringed(container)).toEqual([]);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.bell)).toBe(false);
    const s = useWorkspace.getState();
    expect(s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId).toBe(first);
  });
});

/**
 * Where the ring and the focus hairline are painted (#204).
 *
 * jsdom paints nothing, so what is held is the order CSS 2.1 Appendix E paints in: a box's
 * own outline is drawn before its positioned descendants, and `.terminal-surface` is
 * positioned and opaque, so an outline on `[data-pane]` itself is painted under the well.
 * The mark has to be drawn by a positioned element that comes after the well, and after the
 * dimming layer, which is the last thing the pane drew before. The page's own sheets are
 * loaded so the computed outline is the one the window would apply.
 *
 * Not observed: a photograph of the ring in the real window. The screen was locked.
 */
describe("the marks drawn on a pane's edge", () => {
  function painted(pane: Element, outline: string): Element[] {
    return [pane, ...pane.querySelectorAll("*")].filter((el) =>
      getComputedStyle(el).outline.includes(outline),
    );
  }

  function assertPaintedAboveTheWell(pane: Element, outline: string): void {
    const marks = painted(pane, outline);
    expect(marks, `nothing in the pane draws ${outline}`).toHaveLength(1);
    const [mark] = marks as [HTMLElement];
    expect(mark, "the pane's own outline is painted under its positioned well").not.toBe(pane);
    const well = pane.querySelector(".terminal-surface")!;
    expect(getComputedStyle(well).position).toBe("relative");
    expect(well.contains(mark)).toBe(false);
    expect(mark.parentElement).toBe(pane);
    // Last, so it follows the well and the dimming layer in the order positioned boxes paint.
    expect(pane.lastElementChild).toBe(mark);
    const style = getComputedStyle(mark);
    expect(style.position).toBe("absolute");
    expect(style.pointerEvents).toBe("none");
  }

  it("paints_the_ring_and_the_focus_hairline_after_the_terminal_surface", async () => {
    const sheet = document.createElement("style");
    sheet.textContent = PAGE_CSS;
    document.head.append(sheet);
    try {
      backend();
      useWorkspace.getState().setAppearance({ inactivePaneDim: 0.3 });
      const { container } = await mountApp();
      const { first, second } = await twoPanes();
      await notify("backend-/split");

      const pane = (id: string) => container.querySelector(`[data-pane="${id}"]`)!;
      assertPaintedAboveTheWell(pane(second), "1.5px dashed var(--attention)");
      assertPaintedAboveTheWell(pane(first), "1.5px solid var(--primary)");
    } finally {
      sheet.remove();
    }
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

  it("marks_its_tab_with_its_own_glyph_and_sentence_not_the_bells", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    expect(tabMarks(container)).toEqual([]);

    await threadWaitingIn(second);

    // The pause glyph rather than `[?]` since spec 048 drew the waiting tab from
    // `design/screens/Approval.html`; the sentence is unchanged, and the tab's own label
    // says "waiting" in a word beside it.
    expect(tabMarks(container)).toEqual([
      { glyph: "", says: "A Thread in this tab is waiting on you" },
    ]);
    const marker = container.querySelector('[role="tab"] [data-tab-activity]')!;
    expect(marker.querySelector(".tv-tab-waiting svg")).not.toBeNull();
    expect(container.querySelector('[role="tab"]')!.textContent).toContain(" · waiting");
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

describe("a program reporting it is blocked", () => {
  /** A program's OSC 7501 report, as the host emits it, to every pane's listener. */
  async function programSays(
    backendPaneId: string,
    change: api.ProgramStatusChange,
  ): Promise<void> {
    const listening = everyHandler.get("pane://program-status") ?? [];
    if (listening.length === 0) throw new Error("no pane subscribed to pane://program-status");
    await act(async () => {
      for (const handler of listening) handler({ paneId: backendPaneId, change });
    });
  }
  const blocked = (backendPaneId: string) =>
    programSays(backendPaneId, { change: "reported", status: { state: "blocked" } });

  it("a_pane_whose_program_reports_blocked_is_ringed_and_reached_by_the_chord", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    expect(ringed(container)).toEqual([]);

    await blocked("backend-/split");

    expect(ringed(container)).toEqual([second]);
    expect(tabMarks(container)).toHaveLength(1);
    const { reachedTarget } = pressKey(document.body, "u", { meta: true, alt: true });
    expect(reachedTarget).toBe(false);
    expect(activePane()).toBe(second);
  });

  it("a_blocked_report_withdrawn_by_the_program_removes_the_ring", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await blocked("backend-/split");
    expect(ringed(container)).toEqual([second]);

    // The program got its answer some other way and went back to work. Nobody visited.
    await programSays("backend-/split", { change: "reported", status: { state: "working" } });

    expect(ringed(container)).toEqual([]);
    expect(tabMarks(container)).toEqual([]);
    expect(nextPaneWantingYou(useWorkspace.getState())).toBeNull();
  });

  it("the_ring_the_tab_marker_and_the_chord_agree_on_a_blocked_pane", async () => {
    // One blocked pane, one belled pane and one idle pane, with the keyboard on the idle
    // one. The panes ringed, the panes the chord visits and the tab marked are one set.
    backend();
    const { container } = await mountApp();
    // Panes of its own rather than `twoPanes`'s: a third split moves a pane in the tree,
    // and the terminal kept for a pane that moved outlives the test under its id.
    await panesReady(1);
    const first = Object.values(useWorkspace.getState().panes).find((p) => p.cwd === ".")!.id;
    const [second, third] = [shell("/blocked"), shell("/belled")];
    await act(async () => useWorkspace.getState().splitFocusedPane("row", second));
    await panesReady(2);
    await act(async () => useWorkspace.getState().setActivePane(first));
    await act(async () => useWorkspace.getState().splitFocusedPane("row", third));
    await panesReady(3);
    await act(async () => useWorkspace.getState().setActivePane(first));

    await blocked("backend-/blocked");
    await notify("backend-/belled");

    const wanting = [second.id, third.id].sort();
    expect(ringed(container).sort()).toEqual(wanting);
    const visited: string[] = [];
    for (let i = 0; i < 2; i++) {
      pressKey(document.body, "u", { meta: true, alt: true });
      visited.push(activePane()!);
      // Back to the idle pane, so each press starts from the same place and the bell the
      // visit cleared stays cleared.
      await act(async () => useWorkspace.getState().setActivePane(first));
    }
    expect([...new Set(visited)].sort()).toEqual(wanting);
    expect(tabMarks(container)).toHaveLength(1);
  });

  it("draws_no_ring_on_the_pane_with_the_keyboard_while_its_program_is_blocked", async () => {
    backend();
    const { container } = await mountApp();
    await twoPanes();

    await blocked("backend-.");

    expect(ringed(container)).toEqual([]);
  });

  it("a_blocked_pane_is_ringed_again_after_it_is_visited_and_left", async () => {
    // A bell is an event and a visit answers it. A blocked report is a state: the program
    // is still waiting after you looked, so the ring comes back when you leave.
    backend();
    const { container } = await mountApp();
    const { first, second } = await twoPanes();
    await blocked("backend-/split");

    await act(async () => useWorkspace.getState().setActivePane(second));
    expect(ringed(container)).toEqual([]);
    await act(async () => useWorkspace.getState().setActivePane(first));

    expect(ringed(container)).toEqual([second]);
  });

  it("a_blocked_program_that_is_killed_takes_its_ring_with_it", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    await blocked("backend-/split");
    expect(ringed(container)).toEqual([second]);

    // Killed without a word: the shell's next prompt is what says it is gone.
    await programSays("backend-/split", { change: "prompt_started" });

    expect(ringed(container)).toEqual([]);
    expect(tabMarks(container)).toEqual([]);
  });

  it("the_tab_says_a_program_in_it_is_waiting_for_input_and_not_the_bells_sentence", async () => {
    backend();
    const { container } = await mountApp();
    await twoPanes();

    await blocked("backend-/split");

    expect(tabMarks(container)).toEqual([
      { glyph: "[>]", says: "A program in this tab says it is waiting for input" },
    ]);
    const mark = container.querySelector('[role="tab"] [data-tab-activity][data-tone="amber"]')!;
    expect(mark.getAttribute("aria-label")).toBe(
      "A program in this tab says it is waiting for input",
    );
  });

  it("names_all_three_when_the_tab_holds_a_bell_a_waiting_thread_and_a_blocked_program", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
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
      windowPaneId: second,
    };
    await act(async () => useWorkspace.setState({ threads: { [thread.id]: thread } }));
    await notify("backend-/split");

    await blocked("backend-/split");

    expect(tabMarks(container)).toEqual([
      {
        glyph: "[!]",
        says:
          "A pane in this tab rang the bell or sent a notification, and a Thread in it is waiting on you. " +
          "A program in this tab says it is waiting for input",
      },
    ]);
  });

  it("adds_the_programs_claim_to_the_panes_spoken_name_only_while_it_stands", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    const spoken = (id: string): string[] =>
      container
        .querySelector(`[data-pane="${id}"]`)!
        .getAttribute("aria-labelledby")!
        .split(" ")
        .slice(1)
        .map((part) => document.getElementById(part)?.textContent ?? "");
    expect(spoken(second)).toEqual([]);

    await blocked("backend-/split");

    // Which kind of waiting, in the program's name and not Tervin's.
    expect(spoken(second)).toEqual([
      "blocked · reported by the program",
      "a program here says it is waiting for input",
    ]);

    await programSays("backend-/split", { change: "withdrawn" });
    expect(spoken(second)).toEqual([]);
  });
});

/** #976: a command that asks for a password in a tab not on screen. */
describe("a password asked for out of sight", () => {
  const SAYS = "A command in this tab asks for a password";
  const NOTICE = "A command in tab 1, pane 2 asks for a password.";

  async function asks(active: boolean): Promise<void> {
    await act(async () => {
      for (const handler of everyHandler.get("pane://secure-input") ?? []) {
        handler({ paneId: "backend-/split", active });
      }
    });
  }
  /** Past the second a program may have the echo off without asking anybody. */
  const aSecond = () => act(async () => void (await new Promise((r) => setTimeout(r, 1100))));

  it("marks_the_tab_and_says_so_until_the_pane_is_looked_at", async () => {
    backend();
    const { container } = await mountApp();
    const { second } = await twoPanes();
    const home = useWorkspace.getState().activeTabId!;
    await act(async () => void useWorkspace.getState().addTab());

    await asks(true);

    expect(tabMarks(container)).toEqual([{ glyph: "[*]", says: SAYS }]);
    expect(useWorkspace.getState().notices).not.toContain(NOTICE);
    await aSecond();
    expect(useWorkspace.getState().notices).toContain(NOTICE);

    // A tab before it goes away or comes: the sentence follows the pane.
    await act(async () => useWorkspace.setState((s) => ({ tabs: [...s.tabs].reverse() })));
    expect(useWorkspace.getState().notices).toContain(NOTICE.replace("tab 1", "tab 2"));
    expect(useWorkspace.getState().notices).not.toContain(NOTICE);
    await act(async () => useWorkspace.setState((s) => ({ tabs: [...s.tabs].reverse() })));
    expect(useWorkspace.getState().notices).toContain(NOTICE);

    // The chord for a waiting pane goes there, and being there answers both.
    pressKey(document.body, "u", { meta: true, alt: true });
    await settle();
    expect(useWorkspace.getState().activeTabId).toBe(home);
    expect(activePane()).toBe(second);
    expect(tabMarks(container)).toEqual([]);
    expect(useWorkspace.getState().notices).not.toContain(NOTICE);
  });

  it("says_nothing_about_a_pane_on_screen_or_a_question_answered_at_once", async () => {
    backend();
    const { container } = await mountApp();
    await twoPanes();
    await asks(true);
    await aSecond();
    expect(tabMarks(container)).toEqual([]);
    expect(useWorkspace.getState().notices).not.toContain(NOTICE);
    await asks(false);

    await act(async () => void useWorkspace.getState().addTab());
    await asks(true);
    await asks(false);
    await aSecond();
    expect(tabMarks(container)).toEqual([]);
    expect(useWorkspace.getState().notices).not.toContain(NOTICE);
  });
});
