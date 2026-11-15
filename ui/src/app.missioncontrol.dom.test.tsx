/**
 * @vitest-environment jsdom
 *
 * Mission Control: three Threads at once, in a mode that is not a fourth design.
 *
 * Spec 16.6 asks for a layout mode showing "background activity visible without taking
 * over the workspace", and 15.7 already built the mode: `LAYOUT_MODES` maps Mission
 * Control onto the Agents surface with `inspector: null`, and 15.7's own rule is that a
 * mode is a surface plus an inspector state *and nothing else* — a component only one
 * mode drew would be the proof it is not a mode. So this slice adds no component, and
 * what is left to verify is the composition: that reaching Mission Control by name lands
 * on a surface holding three concurrent Threads in their groups, the Deck's Background
 * group, and the selected Thread beside them, in the two columns Review and History
 * already use at the width they already share.
 *
 * **That three runtimes genuinely run at once is not claimed here.** It is claimed by
 * `crates/agent-runtime/tests/parallel_threads.rs`, where three Threads meet at a
 * filesystem barrier in the middle of their turns and every stream is read back with its
 * own thread id in it. jsdom has no agents; what it has is the surface those Threads are
 * read on, and these are assertions about that surface.
 *
 * **The width sentence is not asserted as the spec writes it.** The spec says Mission
 * Control "is the mode most likely to breach" `DESIGN.md`'s "agent UI never exceeds ~30%
 * of the window by default", and it cannot breach it: the Agents surface is agent UI end
 * to end, and a cap read that way would forbid the surface rather than the mode. That
 * line sits in DESIGN.md's Layout list, about the terminal-first arrangement, where the
 * agent chrome is the 330px inspector beside the well plus a chip in the top bar. So the
 * two claims made instead are the ones that can fail: Mission Control adds no third
 * column and no width of its own, and the agent column beside the terminal is still
 * within the cap at the window Tervin opens at.
 *
 * The numbers for that last one are read out of `design/base.css` and `tauri.conf.json`
 * rather than written here, because a test that restated them would pass while the
 * product changed underneath it. jsdom lays nothing out, so this is arithmetic on the
 * declared widths and says so; a painted pixel is spec 22's screenshot.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import type * as api from "./lib/api";
import { useWorkspace, type ThreadView } from "./lib/store";

/**
 * A repository file, by its path from the repository root.
 *
 * Both roots are tried, the way `app.zones.dom.test.tsx` beside it does: vitest's root
 * is `ui/` while the command is normally run from the repository root, and this file is
 * jsdom, where `import.meta.url` is a served path rather than one on disk.
 */
function repoFile(path: string): string {
  for (const candidate of [path, resolve("..", path)]) {
    const full = resolve(process.cwd(), candidate);
    if (existsSync(full)) return readFileSync(full, "utf8");
  }
  throw new Error(`${path} was not found from ${process.cwd()}`);
}

/**
 * A design token's pixel value, as `base.css` declares it.
 *
 * Throws rather than returning a default: a token that has been renamed has to fail
 * here, where the failure names it, rather than silently turn the comparison below into
 * arithmetic on `NaN` that no `expect` would catch.
 */
function token(name: string): number {
  const found = new RegExp(`--${name}:\\s*(\\d+)px`).exec(repoFile("ui/src/design/base.css"));
  if (!found) throw new Error(`base.css declares no --${name} in pixels`);
  return Number(found[1]);
}

/** The window Tervin actually opens at, from the manifest that opens it. */
function defaultWindowWidth(): number {
  const conf = JSON.parse(repoFile("crates/tervin-app/tauri.conf.json"));
  const width = conf?.app?.windows?.[0]?.width;
  if (typeof width !== "number") throw new Error("tauri.conf.json declares no main window width");
  return width;
}

/**
 * `DESIGN.md`'s Layout list: "Agent UI never exceeds ~30% of the window by default."
 *
 * The tilde is in the rule and is not softened into a larger number here — a cap with
 * slack written into its own constant is not a cap.
 */
const AGENT_UI_CAP = 0.3;

/** A Thread as the store holds one, with a runtime of its own. */
function thread(id: string, runtimeId: string, state: api.ThreadState, title: string): ThreadView {
  return {
    id,
    profileId: `p_${runtimeId}`,
    runtimeId,
    title,
    state,
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  };
}

/**
 * Three Threads on three runtimes, all of them live.
 *
 * The states are the manual pass's three: one stopped to ask for a decision, one running
 * a command, one part-way through an edit. None is finished, which is what makes them
 * three *concurrent* Threads rather than a history of three — the assertions below would
 * read the same either way if any of them were `completed`.
 */
function threeRuntimes(): Record<string, ThreadView> {
  return {
    thr_a: thread("thr_a", "claude-code", "waiting_for_permission", "apply the migration"),
    thr_b: thread("thr_b", "codex-cli", "executing", "run the test suite"),
    thr_c: thread("thr_c", "local-endpoint", "editing", "rename the columns"),
  };
}

/** One background task, so the surface's background section is on screen with them. */
function walkTask(state: api.TaskState = "running"): api.BackgroundTask {
  return {
    id: "tsk_index",
    kind: "project_index",
    title: "Index /Users/dev/testbed",
    state,
    started_at: new Date().toISOString(),
    ended_at: state === "running" ? null : new Date().toISOString(),
    detail: null,
    progress: null,
  };
}

/** Open the palette and type, the way somebody looking for a mode by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/** Run the first row the palette offers for `query`. */
function runFirstMatch(view: RenderResult, query: string): void {
  search(view, query);
  fireEvent.click(view.getAllByTestId("palette-result")[0]!);
}

/**
 * The surface the shell says is on screen, by its name alone.
 *
 * The sidebar, which is the one navigation since spec 048: the landmark named "Places".
 * Exactly one thing inside it carries `aria-current`. For the four primary places that is
 * the place's own button. For a place under More, whose row is in a menu that is closed
 * here, it is the More button, named "More, on History" so the mark is never on nothing.
 *
 * The accessible name rather than the text, because the sidebar draws its labels only
 * when it is not a rail and the name is there either way, and because a row with a count
 * is named "Review, 2 changed files" and the place's own name is what is being asked for.
 */
function markedSurface(): string {
  const marked = document.querySelectorAll<HTMLElement>(
    '[role="navigation"][aria-label="Places"] [aria-current]',
  );
  if (marked.length !== 1) throw new Error(`${marked.length} places are marked current, not one`);
  const name = marked[0]!.getAttribute("aria-label") ?? marked[0]!.textContent ?? "";
  const underMore = /^More, on (.+)$/.exec(name);
  return underMore ? underMore[1]! : name.split(",")[0]!.trim();
}

/**
 * What is announced about agents waiting on you.
 *
 * The live region, which the sidebar's waiting slot holds since spec 048 removed the top
 * bar it used to be in. One derivation, `waitingPhrase`, announced to a screen reader
 * whether or not anybody is looking at the sidebar.
 */
function waitingSentence(): string | null {
  const el = document.querySelector('[data-testid="waiting-announcement"]');
  const said = el?.textContent ?? "";
  return said === "" ? null : said;
}

/**
 * The count the sidebar's waiting slot draws, or null while it is quiet.
 *
 * This read the badge beside Agents on the rail until spec 048, which deleted the badge
 * with the rail: what waits is said once, in the slot at the top of the sidebar, and not
 * a second time beside a place. The claim is the same one, a number on screen for the
 * agents waiting on you, read from where it is drawn now.
 *
 * Out of the sentence, or out of the slot's accessible name where the sidebar is a rail
 * and draws the glyph and the number alone. The name is the same sentence at both widths,
 * so a rail and an absent count are not the same answer.
 */
function waitingCount(): string | null {
  const slot = document.querySelector<HTMLElement>('[data-testid="waiting-slot"]');
  if (!slot) throw new Error("the sidebar drew no waiting slot");
  const says =
    slot.querySelector('[data-testid="waiting-sentence"]')?.textContent ??
    slot.getAttribute("aria-label") ??
    "";
  return /^(\d+) agents? (?:is|are) waiting on you$/.exec(says)?.[1] ?? null;
}

/**
 * Zone 2's children: the always-mounted terminal holder, then whatever surface is on
 * screen, then zone 4 when it is drawn.
 *
 * Read as a list rather than by name because the claim is about how many there are. The
 * terminal holder is never unmounted — doing so would close its PTY — so it is here on
 * every surface and the count starts at one.
 */
function surfaceAreaChildren(): HTMLElement[] {
  const area = document.querySelector('[data-testid="surface-area"]');
  if (!area) throw new Error("zone 2 is not on screen");
  return Array.from(area.children) as HTMLElement[];
}

/** The surface itself: everything in zone 2 after the terminal holder, before zone 4. */
function surfaceColumns(): HTMLElement[] {
  const children = surfaceAreaChildren();
  const surface = children[1];
  if (!surface) throw new Error("no surface is drawn beside the terminal holder");
  return Array.from(surface.children) as HTMLElement[];
}

/**
 * The agents as a reader goes down them: the state on each agent row, then the background
 * section's heading and the state on each task row, in document order.
 *
 * One selector for all of it, so the sequence proves the tasks are drawn after the agents
 * and outside their table rather than as another group of them. The five band headings this
 * used to read went with the grouped list into the Terminal surface's Threads column;
 * `surfaces/terminal/threads.groups.dom.test.tsx` is where a heading per state is asserted
 * now, and what the Agents surface has instead is one table under one default sort.
 */
function deck(root: ParentNode = document): string[] {
  const nodes = root.querySelectorAll(
    '[data-testid="agents-status"], [data-testid="deck-group-background"], ' +
      '[data-testid="deck-task-state"]',
  );
  return Array.from(nodes, (n) => n.textContent ?? "");
}

/** Every `data-testid` under a subtree, in document order. */
function testids(root: Element): string[] {
  return Array.from(root.querySelectorAll("[data-testid]"), (n) => n.getAttribute("data-testid")!);
}

beforeAll(() => {
  installBrowserGaps();
  // jsdom implements neither, and the Thread timeline calls both to stay pinned to its
  // newest row. Stubbed here rather than guarded in the component, for the reason
  // `app.threadstate.dom.test.tsx` gives: they exist in every real browser and in the
  // WebView Tervin ships.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  // The window from the manifest, not a round number: every claim here is about the
  // default arrangement, and "by default" in the width rule means this width.
  setWindowWidth(defaultWindowWidth());
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

describe("Mission Control", () => {
  it("reached_by_name_it_shows_three_live_threads_on_three_runtimes_at_once", async () => {
    const view = await mountApp();
    act(() => {
      useWorkspace.setState({
        threads: threeRuntimes(),
        // Nothing selected, which is what the Agents surface opens on since the
        // redesign made it one column: the agents are the surface, and one Thread's
        // timeline is drawn in their place when a row is pressed. Both readings are
        // below — this one, and the timeline after the press.
        activeThreadId: null,
        tasks: [walkTask()],
      });
    });

    // From the terminal, which is where `resetWorkspace` leaves the workspace: a mode
    // that only ever agreed with the surface already on screen would pass doing nothing.
    runFirstMatch(view, "Mission Control");

    expect(markedSurface()).toBe("Agents");

    // The waiting one, counted in two places at once and by one derivation. The slot at
    // the top of the sidebar counts agents, so a Thread holding three requests is one; the
    // live region says the same thing with the same `waitingPhrase`. The slot is where
    // the badge beside Agents went when spec 048 deleted the rail. Two of the three
    // agents here are running and neither is counted, which is the state the slot must
    // stay quiet for: a count lit by ordinary activity is one people stop reading.
    expect(waitingCount()).toBe("1");
    expect(waitingSentence()).toBe("1 agent is waiting on you");

    // Every Thread on the surface with its own state, in the table's default order, and
    // the background section below all of them. Three rows, none of them finished: this is
    // what "three concurrent Threads" looks like on the surface that reports them, and the
    // waiting one is first because that is the only one asking a question.
    // Agents is fetched when it is opened, so its rows follow the empty fallback.
    //
    // Since spec 048 the waiting one is a card under Waiting on you rather than a row, and a
    // row's state is the design's glyph and word; the runtime's own word, `executing` or
    // `editing`, is on the line under the task.
    await waitFor(() =>
      expect(deck()).toEqual(["Running", "Running", "Background · 1", "running"]),
    );
    expect(document.querySelector('[data-testid="agents-question"]')?.textContent).toContain(
      "apply the migration",
    );

    // And each row names the runtime it is running on, so the three are legible as three
    // agents rather than as three rows. The table falls back to the runtime id when no
    // profile has been loaded, which is the state a workspace with no backend is in.
    for (const [runtime, title] of [
      ["claude-code", "apply the migration"],
      ["codex-cli", "run the test suite"],
      ["local-endpoint", "rename the columns"],
    ]) {
      const row = [
        ...document.querySelectorAll<HTMLElement>('[data-testid="agents-row"], [data-testid="agents-question"]'),
      ].find((r) => (r.textContent ?? "").includes(title!));
      expect(row, `no row is drawn for ${title}`).toBeDefined();
      expect(row!.textContent, `the ${title} row does not say what it is running on`).toContain(
        runtime!,
      );
    }

    // **In their place, not beside them.** This used to read "beside, not below" and
    // assert a left column of agents with the selected Thread's timeline in a right one.
    // The redesign gives the surface one full-width column, so opening a Thread replaces
    // the table with that Thread's timeline, and what 15.7 actually forbids, a mode
    // inventing an arrangement of its own, is unchanged: this is the arrangement going to
    // Agents by name gives, which the last test in this file asserts directly.
    //
    // Pressing the row is what opens it, because selecting an agent and showing its
    // transcript are two acts here: the composer under the list sends to whichever agent
    // is selected, so closing the timeline must not deselect it.
    act(() =>
      [...document.querySelectorAll<HTMLElement>('[data-testid="agents-row"]')]
        .find((r) => (r.textContent ?? "").includes("run the test suite"))!
        .querySelector<HTMLElement>('[data-testid="agents-open"]')!
        .click(),
    );

    const surface = surfaceColumns()[0]!.parentElement!;
    expect(surface.querySelector('[data-testid="thread-timeline"]')).not.toBeNull();
    expect(
      surface.querySelector('[data-testid="thread-header-state"]')?.textContent,
    ).toBe("executing");
    // The agents are gone from the surface rather than squeezed beside the transcript,
    // and the decisions held above it are not: a request nobody can see while they read
    // an agent's timeline is a request answered late.
    expect(deck(surface), "the agent list is still drawn under the timeline").toEqual([]);
    expect(surface.querySelector('[data-testid="approval-inbox"]')).not.toBeNull();

    // And the way back is a control rather than a chord nobody was told about.
    act(() => view.getByTestId("agents-close-timeline").click());
    expect(deck().length, "the agents did not come back").toBeGreaterThan(0);
    // Still selected: the composer under the list is still the one that replies to it.
    expect(useWorkspace.getState().activeThreadId).toBe("thr_b");
  });

  it("adds_no_third_column_and_no_width_of_its_own", async () => {
    // The negative half of 15.7's rule, on the mode most likely to want an exception.
    // A compact task timeline or an agent summary given a column here would be a fourth
    // design, and the day one is added this fails rather than the spec quietly widening.
    const view = await mountApp();
    act(() => {
      useWorkspace.setState({
        threads: threeRuntimes(),
        activeThreadId: "thr_b",
        tasks: [walkTask()],
        // Open, deliberately: the mode's `inspector: null` leaves the preference alone,
        // so a workspace that arrives here from Review Desk arrives with zone 4 asked
        // for. Started closed, the assertion below would hold for a surface that simply
        // had nothing to draw and would say nothing about Agents.
        inspectorOpen: true,
      });
    });

    runFirstMatch(view, "Mission Control");

    // Zone 2 holds the terminal holder and the surface, and nothing else: on Agents the
    // inspector would be the same Thread twice, so it is not drawn however the
    // preference stands — and the preference survives, which is 15.7's own claim.
    await waitFor(() => expect(surfaceAreaChildren()).toHaveLength(2));
    expect(document.querySelector('[data-testid="context-inspector"]')).toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(true);

    // **The surface has no columns at all now, and no drag handle**, which is a stronger
    // reading of the same claim rather than a weaker one: this used to be a list, a
    // separator and a detail pane, and the redesign made it one full-width column of
    // zones. A mode may not invent geometry, and the geometry there is to invent is now
    // none — so anything measured here that is not the surface's own stacking is a mode
    // that grew a layout.
    const zones = surfaceColumns();
    expect(zones.map((z) => z.getAttribute("role"))).not.toContain("separator");
    for (const zone of zones) {
      expect(zone.style.width, `${zone.className} asked for a width of its own`).toBe("");
    }
  });

  it("brings_no_width_of_its_own_to_the_surfaces_that_still_have_one", async () => {
    // Why the assertion above is not enough on its own: a mode with geometry would show
    // up as a width that moved when the mode did, or as a width the next surface did not
    // inherit. Agents has no column to measure since the redesign, so the reading is
    // taken on Review — which shares `listColumnWidth` with History — either side of a
    // visit to Mission Control. With the repository beside it, which is the column that
    // width sizes and which Review draws only when asked for since the fidelity pass.
    useWorkspace.setState({ repositoryColumnOpen: true });
    const view = await mountApp();
    runFirstMatch(view, "Review Desk");
    expect(markedSurface()).toBe("Review");
    // Review is fetched when it is opened, so its columns are one frame behind the
    // switch. Waited for by the divider between them, which is the surface's own: zone 2
    // still has children while the boundary is empty, and a count of them would have been
    // answered by the context inspector.
    await waitFor(() =>
      expect(
        document.querySelector('[role="separator"][aria-label="Resize columns"]'),
      ).not.toBeNull(),
    );

    act(() => useWorkspace.getState().setListColumnWidth(412));
    expect(surfaceColumns()[0]!.style.width).toBe("412px");

    // Out through the mode and back. Its `list: null` leaves the width alone; a mode that
    // set one on the way in or restored one on the way out would show up here.
    runFirstMatch(view, "Mission Control");
    expect(markedSurface()).toBe("Agents");

    runFirstMatch(view, "Review Desk");
    expect(surfaceColumns()[0]!.style.width).toBe("412px");
    expect(useWorkspace.getState().listColumnWidth).toBe(412);
  });

  it("puts_the_same_surface_on_screen_as_going_to_agents_by_name", async () => {
    // The "no new component" half of the exit criterion, as behaviour rather than as a
    // file listing: if the mode drew anything of its own, the two routes would differ.
    //
    // A finished task rather than a running one, deliberately: the elapsed clock on a
    // running task is the one thing on this surface that changes with no input, so it
    // cannot be part of an equality assertion — which is the clock doing its job.
    const view = await mountApp();
    act(() => {
      useWorkspace.setState({
        threads: threeRuntimes(),
        activeThreadId: "thr_b",
        tasks: [walkTask("succeeded")],
      });
    });

    runFirstMatch(view, "Go to Agents");
    const destination = surfaceColumns()[0]!.parentElement!;
    const byName = { ids: testids(destination), text: destination.textContent };

    // Out to a surface the Deck is not on, so the second reading is of a surface that
    // was rebuilt rather than one that was never taken down.
    runFirstMatch(view, "Terminal First");
    expect(markedSurface()).toBe("Terminal");

    runFirstMatch(view, "Mission Control");
    const mode = surfaceColumns()[0]!.parentElement!;

    expect({ ids: testids(mode), text: mode.textContent }).toEqual(byName);
  });

  it("the_agent_column_beside_the_terminal_stays_within_the_width_cap", async () => {
    // The width claim that can actually fail. The Agents surface is agent UI end to end,
    // so the cap cannot be about it; it is about the terminal-first arrangement, where
    // the agent chrome is zone 4 beside the well. Nothing in 16.6 touches that column,
    // and this is the assertion that says so rather than assuming it.
    const view = await mountApp();
    act(() => {
      useWorkspace.setState({ threads: threeRuntimes() });
      useWorkspace.getState().setInspectorOpen(true);
    });

    runFirstMatch(view, "Terminal First");
    // Terminal First closes zone 4, which is what the mode is for. Reopened here,
    // because the cap is about the width the column takes when it is drawn.
    act(() => useWorkspace.getState().setInspectorOpen(true));

    const inspector = document.querySelector<HTMLElement>('[data-testid="context-inspector"]');
    expect(inspector, "zone 4 is not drawn at the default window width").not.toBeNull();
    // One agent column, not two. The waiting slot is the rest of the terminal surface's
    // agent chrome and it is in the sidebar, where it takes no width from the well.
    expect(document.querySelectorAll('[data-testid="context-inspector"]')).toHaveLength(1);
    expect(waitingSentence()).toBe("1 agent is waiting on you");

    // What the column costs the window: its own declared width plus the gap zone 2 draws
    // between it and the canvas. The padding outside it is the surface's on both sides
    // and is not spent on the inspector.
    const cost = token("inspector-w") + token("surface-pad");
    expect(inspector!.style.width).toBe("var(--inspector-w)");
    expect(cost / defaultWindowWidth()).toBeLessThanOrEqual(AGENT_UI_CAP);
  });
});
