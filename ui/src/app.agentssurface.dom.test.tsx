/**
 * @vitest-environment jsdom
 *
 * The Agents surface as one full-width column, in the order the zones are read.
 *
 * It was two columns — a resizable list holding the decisions queue and the Deck, with
 * the selected Thread's timeline beside it — and the redesign makes it one:
 *
 * ```
 *   header             Agents · Start agent (spec 048), then the count in one sentence
 *   waiting on you     one attention-edged card per held decision
 *   the agents         Running and Finished, or one Thread's timeline in their place
 *   Tervin's own work  only where there is any
 *   composer           pinned under whichever of the two is above it
 * ```
 *
 * Three of those are claims a screenshot cannot make and a component test cannot either,
 * because each is about where one component sits relative to another. So the whole
 * application is mounted and the assertions are about **document order inside zone 2**.
 *
 * `app.density.dom.test.tsx` owns the widths, and it records the other half of this
 * change: Agents has no supporting column to collapse at 720 any more, which is the same
 * answer Plan and Tasks reached when the redesign made them one column.
 *
 * **What this cannot say.** jsdom lays nothing out, so "the header is above the queue" is
 * document order rather than a measured y. The pixels are spec 22's screenshots; what
 * is checked here is the tree those pixels are drawn from.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace, type ThreadView } from "./lib/store";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "Preserve the scroll region across the alternate-screen switch",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    paneId: null,
    ...over,
  };
}

/** A walk Tervin is doing itself — not an agent, and the surface has to say so. */
function walk(): api.BackgroundTask {
  return {
    id: "tsk_walk",
    kind: "project_index",
    title: "Index /Users/dev/Projects/tervin",
    state: "running",
    started_at: new Date().toISOString(),
  } as unknown as api.BackgroundTask;
}

beforeAll(() => {
  installBrowserGaps();
  // The Thread timeline scrolls itself to its newest row, and jsdom implements neither
  // call. They exist in every real browser and in the WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  resetWorkspace();
  // Above the window minimum with room to spare. The point of this file is that the surface
  // is the same shape at every width, and starting at the floor would make the first reading
  // the exception. It read "comfortably above `NARROW`" while that threshold existed; the
  // width the config permits is the only floor there is now.
  setWindowWidth(1400);
});

afterEach(cleanup);

/** The agents themselves since spec 048: the Running group, where a live Thread is drawn. */
const AGENTS = 'section[aria-label="Running"]';

/** Zone 2's surface: the child after the always-mounted terminal holder. */
function surface(): HTMLElement {
  const area = document.querySelector('[data-testid="surface-area"]');
  if (!area) throw new Error("zone 2 is not on screen");
  const found = area.children[1] as HTMLElement | undefined;
  if (!found) throw new Error("no surface is drawn beside the terminal holder");
  return found;
}

/** Open the Agents surface with a workspace that has something in every zone. */
async function open(over: Partial<Parameters<typeof useWorkspace.setState>[0]> = {}) {
  await mountApp();
  await act(async () => {
    useWorkspace.setState({
      threads: { thr_one: thread() },
      activeThreadId: null,
      tasks: [walk()],
      ...over,
    });
    useWorkspace.getState().setSurface("agents");
  });
}

/**
 * Where a selector's first match sits among zone 2's descendants, or -1.
 *
 * An index into one flat walk of the subtree, which is what makes "above" comparable
 * across components: two `indexOf` calls on separate queries would answer about two
 * different lists.
 */
function orderOf(...selectors: string[]): number[] {
  const all = [...surface().querySelectorAll<HTMLElement>("*")];
  return selectors.map((selector) => all.findIndex((el) => el.matches(selector)));
}

describe("the Agents surface, in one column", () => {
  it("puts_the_header_above_the_decisions_and_the_decisions_above_the_agents", async () => {
    // The order this fixes. The header used to be the list's opening rows, and the list
    // is drawn *under* the queue, so the surface opened with an accent band reading
    // `needs your answer` and no title above it at all.
    await open();

    // Agents is fetched when it is opened, so the first frame is the empty fallback.
    await waitFor(surface);
    const [header, queue, table] = orderOf("h1", '[data-testid="approval-inbox"]', AGENTS);
    expect(header, "the surface drew no header").toBeGreaterThanOrEqual(0);
    expect(queue, "the surface drew no decisions queue").toBeGreaterThan(header!);
    expect(table, "the surface drew no agent table").toBeGreaterThan(queue!);
  });

  it("draws_no_second_column_and_no_divider_between_two", async () => {
    // The structural half. A `TwoColumn` puts a `separator` between its halves and gives
    // the left one a pixel width off `listColumnWidth`; neither survives here.
    await open();

    expect(surface().querySelector('[role="separator"]')).toBeNull();
    // The surface's own children and not every descendant: a row's `stoppable` cell is
    // 126px and its cost cell is 78, which are column measurements inside a row rather
    // than a claim about the layout. `design/columns.test.ts` owns those. What a second
    // column would look like here is a *zone* with a pixel width on it.
    const widths = [...surface().children]
      .filter((el): el is HTMLElement => el instanceof HTMLElement)
      .filter((el) => /^\d+(\.\d+)?px$/.test(el.style.width))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} asks for ${el.style.width}`);
    expect(widths, "a zone of the Agents surface asked for a width of its own").toEqual([]);
  });

  it("keeps_one_composer_on_screen_with_the_list_and_one_with_a_thread_open", async () => {
    // The composer is pinned under whichever of the two middle zones is drawn, and this
    // is what stops it being two: the timeline brings its own, so a surface that mounted
    // both would have two boxes writing to one draft and two Send buttons under them.
    await open();
    expect(surface().querySelectorAll('[data-testid="thread-composer"]')).toHaveLength(1);

    await act(async () => {
      useWorkspace.getState().setActiveThread("thr_one");
    });
    expect(surface().querySelectorAll('[data-testid="thread-composer"]')).toHaveLength(1);
    expect(surface().querySelector('[data-testid="thread-timeline"]')).not.toBeNull();
  });

  it("shows_a_threads_timeline_in_the_agents_place_and_offers_the_way_back", async () => {
    // The one decision the redesign left open, made and asserted: there is no second
    // column, so a Thread's timeline replaces the table rather than standing beside it,
    // and the queue of held decisions stays above both, because a request nobody can see
    // while they read a transcript is a request answered late.
    await open();
    // Pressing the row is what opens it, because selecting an agent and showing its
    // transcript are two acts here — the composer under the list sends to whichever agent
    // is selected, and closing the transcript must not take that away.
    const row = [...surface().querySelectorAll<HTMLElement>('[data-testid="agents-row"]')].find((r) =>
      (r.textContent ?? "").includes("Preserve the scroll region"),
    );
    expect(row, "the agents drew no row to open").toBeDefined();
    act(() => row!.querySelector<HTMLElement>('[data-testid="agents-open"]')!.click());

    expect(surface().querySelector('[data-testid="thread-timeline"]')).not.toBeNull();
    expect(surface().querySelector(AGENTS)).toBeNull();
    expect(surface().querySelector('[data-testid="approval-inbox"]')).not.toBeNull();

    // Back to the table, and the agent stays selected: the composer under it is still the
    // one that replies to it, so closing a transcript must not deselect it.
    act(() => document.querySelector<HTMLElement>('[data-testid="agents-close-timeline"]')!.click());
    expect(surface().querySelector(AGENTS)).not.toBeNull();
    expect(useWorkspace.getState().activeThreadId).toBe("thr_one");
  });

  it("draws_tervins_own_background_work_outside_the_list_that_is_headed_agents", async () => {
    // A task has no runtime, no conversation and no pane, and nothing about it can be
    // waiting on you. It was the Deck's sixth group, under a heading that says agent, and
    // the reference build has no such section on this surface at all — so it is out of
    // the list and under its own heading rather than deleted, because these rows are the
    // only written record of a failed index walk in the product.
    await open();

    const table = surface().querySelector(AGENTS)!;
    expect(table.querySelector('[data-testid="deck-task"]'), "a task is inside the agent table")
      .toBeNull();

    const own = surface().querySelector('[aria-label="What Tervin is doing itself"]');
    expect(own, "Tervin's own background work is not on the surface at all").not.toBeNull();
    expect(own!.querySelector('[data-testid="deck-task"]')).not.toBeNull();
    // And it is below the agents rather than above them: it is the thing read after them.
    const [tableAt, ownAt] = orderOf(AGENTS, '[aria-label="What Tervin is doing itself"]');
    expect(ownAt).toBeGreaterThan(tableAt!);
  });

  it("counts_the_agents_it_has_rather_than_the_number_the_mockup_was_seeded_with", async () => {
    // "2 of 4 agents need you" is invented data — four agents and two of them waiting,
    // written into the reference build. Neither number is a literal here.
    await open({
      threads: {
        thr_one: thread(),
        thr_two: thread({ id: "thr_two", title: "Draft the changelog", state: "waiting_for_permission" }),
      },
    });

    expect(surface().querySelector('[data-testid="agents-summary"]')?.textContent).toBe(
      "1 of 2 agents needs you",
    );
  });
});

describe("the file tree on the Agents surface", () => {
  /** A repository root with one file in it, listed by the real component. */
  const LISTING = [
    {
      name: "main.rs",
      path: "/repo/main.rs",
      is_dir: false,
      hidden: false,
      ignored: false,
      symlink: false,
    },
  ];

  it("draws_its_own_column_beside_the_agents_rather_than_the_terminals", async () => {
    // Both are in the document at once, and that is not an accident to be tidied away:
    // the terminal surface is hidden rather than unmounted, because unmounting a
    // `TerminalPane` closes its PTY. So the two columns need distinguishable ids, and a
    // query for one of them must not silently answer with the other.
    vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING as api.DirEntry[]);
    await open();
    await act(async () => {
      useWorkspace.getState().setAppearance({ explorerVisible: true });
    });

    const mine = document.querySelector('[data-testid="explorer-column-agents"]');
    expect(mine, "the Agents surface drew no file tree").not.toBeNull();
    expect(surface().contains(mine!)).toBe(true);
    // And the terminal's is still there, hidden, holding its shells.
    expect(document.querySelector('[data-testid="explorer-column"]')).not.toBeNull();
    expect(surface().contains(document.querySelector('[data-testid="explorer-column"]')!)).toBe(
      false,
    );
  });

  it("opens_a_file_on_a_click_and_writes_to_no_pane_from_here_either", async () => {
    // The whole point of the tree being on this surface: a reader following an agent's
    // diff can look at the file it changed without leaving the agents. What it must not
    // do is type into a shell that is not on screen — which is the silent write the
    // terminal's own tree stopped making, and it would be worse here.
    vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING as api.DirEntry[]);
    await open();
    await act(async () => {
      useWorkspace.getState().setAppearance({ explorerVisible: true });
    });

    const column = document.querySelector('[data-testid="explorer-column-agents"]')!;
    await waitFor(() => expect(column.textContent).toContain("main.rs"));
    await act(async () => {
      fireEvent.click([...column.querySelectorAll('[role="treeitem"]')].find((r) =>
        r.textContent?.includes("main.rs"),
      )!);
    });

    expect(useWorkspace.getState().markdownFile).toBe("/repo/main.rs");
    // Still on Agents: opening a file is not a reason to move somebody off the surface
    // they were reading.
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("copies_without_needing_a_shell_and_stays_on_the_surface", async () => {
    // This asserted a refusal that can no longer happen. The second control wrote the
    // shell-quoted path at a prompt, so a pane with no reachable shell was a real failure
    // it had to name, and the surface switch had to be withheld so the sentence was read
    // where the reader already was. The control copies now: there is no pane in the path,
    // so there is nothing to refuse and nothing to switch away from.
    //
    // What survives is the half that still matters — pressing it does not move the reader
    // and does not open anything, so one press still does one thing.
    vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING as api.DirEntry[]);
    // Named rather than left to `resetWorkspace`, which does not clear it: a file opened
    // by the test above would still be open here, and "nothing opened" would then be a
    // claim about the wrong press.
    await open({ markdownFile: null });
    await act(async () => {
      useWorkspace.getState().setAppearance({ explorerVisible: true });
    });

    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const column = document.querySelector('[data-testid="explorer-column-agents"]')!;
    await waitFor(() => expect(column.textContent).toContain("main.rs"));
    // Through the row menu, which is where the two labelled controls went. Copy is the
    // row that reaches no shell and moves nobody; Insert is the one that does both, and
    // the surface assertion below is what tells them apart.
    //
    // Two `act` blocks and not one: the menu is state, so it is not in the DOM until
    // React has flushed the press that opened it.
    await act(async () => {
      const row = [...column.querySelectorAll('[role="treeitem"]')].find((el) =>
        el.textContent?.includes("main.rs"),
      )!;
      fireEvent.contextMenu(row);
    });
    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="explorer-menu-copy"]')!);
    });

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });
});
