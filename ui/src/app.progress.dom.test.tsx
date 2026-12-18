/**
 * @vitest-environment jsdom
 *
 * OSC 9;4 progress, from the event to the tab and the running Block row.
 *
 * The claim under test is the honesty rule applied to a number: what is shown is
 * the program's own figure, shown only where the program stated one. A percent
 * state reads "42%" because the program said 42 of the 100 the sequence defines;
 * the indeterminate state reads as activity with no number, because none exists
 * and drawing one would invent it; a clear removes the label rather than leaving
 * a stale claim.
 *
 * The tab-strip tests deliver the event to whatever actually subscribed to
 * `pane://progress`, so a handler that stopped filtering on the backend pane id —
 * the mistake that made `pane://cwd` silently do nothing for as long as it
 * existed — fails here rather than passing on a fixture. The arrangement is
 * `app.tabtitle.dom.test.tsx`'s, for the reason given there.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";
import { BlocksPanel } from "./components/BlocksPanel";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** The directory each spawned pane was opened in, in spawn order. */
let spawnedIn: string[];

/** The directory `App`'s own `makePane` gives a fresh pane when nothing is known. */
const FIRST_PANE = ".";
/** The id the backend hands back for that pane. */
const FIRST_BACKEND = `backend-${FIRST_PANE}`;

function backend(): void {
  listeners = new Map();
  spawnedIn = [];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    const key = request.cwd ?? "";
    spawnedIn.push(key);
    return {
      pane_id: `backend-${key}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

/** Let the browser catch up; a ceiling, not an expectation. */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until `count` panes have spawned, or fail saying how far it got. */
async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawnedIn.length < count; i++) await settle(1);
  if (spawnedIn.length < count) {
    throw new Error(`only ${spawnedIn.length} of ${count} panes called pty_spawn`);
  }
  // One more round for the `.then` that records the backend's pane id.
  await settle();
}

/**
 * What the pane tab strip currently reads, all of it.
 *
 * Scoped to the surface area, because there are two tab strips in the v3 shell and the
 * command bar's surface switcher is a `tablist` too and comes first in document order.
 */
function strip(container: HTMLElement): string {
  const list = container.querySelector('[data-testid="surface-area"] [role="tablist"]');
  if (!list) throw new Error("no tab strip on screen");
  return list.textContent ?? "";
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's keys as well as its own.
afterEach(cleanup);

describe("a program's progress on the tab", () => {
  it("shows_the_programs_own_percentage_on_the_tab", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    expect(strip(container)).not.toContain("%");

    await emit("pane://progress", {
      paneId: FIRST_BACKEND,
      progress: { state: "percent", percent: 42 },
    });
    expect(strip(container)).toContain("42%");

    // And it follows the program's ticks rather than freezing at the first one.
    await emit("pane://progress", {
      paneId: FIRST_BACKEND,
      progress: { state: "percent", percent: 43 },
    });
    expect(strip(container)).toContain("43%");
    expect(strip(container)).not.toContain("42%");
  });

  it("shows_activity_and_no_number_for_the_indeterminate_state", async () => {
    // st=3 carries no number, so none exists to show; a percentage here would be
    // an invention wearing the program's name.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://progress", {
      paneId: FIRST_BACKEND,
      progress: { state: "indeterminate" },
    });
    expect(strip(container)).toContain("working");
    expect(strip(container)).not.toMatch(/\d+%/);
  });

  it("removes_the_label_when_the_program_clears_its_indicator", async () => {
    // st=0 is the program withdrawing its claim; a "42%" left standing after it
    // would be a statement nobody is making any more.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://progress", {
      paneId: FIRST_BACKEND,
      progress: { state: "percent", percent: 42 },
    });
    expect(strip(container)).toContain("42%");

    await emit("pane://progress", { paneId: FIRST_BACKEND, progress: { state: "clear" } });
    expect(strip(container)).not.toContain("42%");
    expect(strip(container)).not.toContain("%");
  });

  it("ignores_progress_named_for_a_pane_this_one_is_not", async () => {
    // The backend names a pane by the id it generated in `pty_spawn`; the store
    // keys panes by the id the UI made before the shell existed. A listener that
    // stopped comparing them would mark every tab from whichever pane spoke last.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await emit("pane://progress", {
      paneId: "backend-some-other-pane",
      progress: { state: "percent", percent: 42 },
    });
    expect(strip(container)).not.toContain("42%");
  });
});

describe("a program's progress on the running Block row", () => {
  /** A pane whose program is mid-command, with `progress` as the program said. */
  function paneRunning(progress: Pane["progress"]): void {
    const pane: Pane = {
      id: "pane_1",
      title: "Shell",
      cwd: "/tmp/proj",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
      ...(progress ? { progress } : {}),
    };
    useWorkspace.setState({
      panes: { pane_1: pane },
      runningBlocks: {
        blk_live: {
          blockId: "blk_live",
          paneId: "pane_1",
          command: "installer --full",
          startedAt: Date.now(),
        },
      },
    });
  }

  it("shows_the_programs_own_percentage_beside_the_running_command", () => {
    paneRunning({ state: "percent", percent: 42 });
    const { container } = render(<BlocksPanel />);
    expect(container.textContent).toContain("installer --full");
    expect(container.textContent).toContain("42%");
  });

  it("shows_no_number_for_the_indeterminate_state", () => {
    paneRunning({ state: "indeterminate" });
    const { container } = render(<BlocksPanel />);
    expect(container.textContent).toContain("working");
    expect(container.textContent).not.toMatch(/\d+%/);
  });

  it("states_the_error_state_as_an_error_at_the_programs_own_point", () => {
    paneRunning({ state: "error", percent: 17 });
    const { container } = render(<BlocksPanel />);
    expect(container.textContent).toContain("error · 17%");
  });

  it("shows_nothing_when_no_program_has_stated_anything", () => {
    paneRunning(undefined);
    const { container } = render(<BlocksPanel />);
    expect(container.textContent).toContain("installer --full");
    expect(container.textContent).not.toContain("%");
  });
});
