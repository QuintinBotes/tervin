/**
 * @vitest-environment jsdom
 *
 * Every surface at 900, 1440 and 2560, under every chrome.
 *
 * Spec 20.14's exit criterion, and it is written as a *record* rather than as a single
 * verdict: each surface is checked at each width and the failures are named. 900 is the
 * `minWidth` in `tauri.conf.json` since spec 048 phase 2, the narrowest window the product
 * will let anyone make, and the width at which the sidebar is its 64px rail. 1440 is what the window opens at, which is also a 13" laptop's usable width.
 * 2560 is a 27" display.
 *
 * The reason this is a slice at all is that spec 20.6 was the first pass under a face this
 * repository bundles. Every threshold the app had then, `NARROW`, `inspectorMinWidth` and
 * `KEY_HINT_WIDTH`, was chosen when `--font-ui` named a face that was never installed, so
 * every one of them was set against `system-ui` and had never been checked against what
 * actually draws. Two of the three survive: `NARROW` went with the collapse it chose when
 * the window minimum became 1280 by 760 and put its width out of reach. The arithmetic half of that check is in `design/columns.test.ts`,
 * which can measure a string; this half is about what is in the tree at each width.
 *
 * **What this lane can and cannot say.** jsdom lays nothing out. It cannot tell you that
 * two boxes overlap, that a row overflowed, or that a 2560px window looks empty. What it
 * can tell you is what is *declared*: which columns are in the tree, what width each of
 * them asked for, and whether a component drew itself differently because of the chrome.
 * So the claims here are about declarations, and every one of them is written to fail on
 * a declaration that could not be honoured at the width in question. The pixels are
 * spec 22's screenshots.
 *
 * **The failure this found and did not fix has been fixed by the window rather than by a
 * collapse.** It was asserted in `design/columns.test.ts` in the direction it failed: at a
 * 720px minimum the file explorer and a vertical tab strip each took the terminal well
 * under 80 columns and neither collapsed. The design's 1280 by 760 is what answered it, and
 * that assertion is reversed there rather than deleted, every combination of the two
 * columns now holds 80, and so does the worst case with the surface rail expanded as well.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { SIDEBAR_W, sidebarIsRail } from "./App";
import { useWorkspace, type Surface, type ThreadView } from "./lib/store";
import { CHROMES, GRAPHITE_CHROME_ID } from "./design/themes";

/**
 * Every control the sidebar draws: the waiting square when something waits, the four
 * places, the problem row when there is one, Search and More.
 */
function sidebarControls(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-testid="sidebar"] button')];
}

/** What a control is called, which in the rail is its `aria-label` and beside it its text. */
const nameOf = (el: HTMLElement) => el.getAttribute("aria-label") ?? el.textContent ?? "";

/** The three sizes the slice names, and the reason each one is in the list. */
const SIZES = [
  { width: 900, what: "the narrowest window tauri.conf.json permits, with the sidebar a rail" },
  { width: 1440, what: "the width the window opens at, and a 13\" laptop" },
  { width: 2560, what: "a 27\" display" },
] as const;

/**
 * Every chrome the product ships, read from `themes.ts` rather than listed here.
 *
 * It was a literal of two for as long as there were two, and Glow arriving made it a list
 * that agreed with nothing: the default chrome, the one a new workspace starts on, was the
 * one this slice never opened. A fourth chrome would have been invisible here for the same
 * reason, which is the defect `CLAUDE.md` calls two lists that cannot disagree if there is
 * one.
 */
const CHROME_IDS = CHROMES.map((chrome) => chrome.id);

/**
 * Every unordered pair of chromes, which is three for the three that ship.
 *
 * The comparison below is *this chrome draws what that chrome draws*, and with two chromes
 * "the other one" was a well-defined phrase. With three it is not: a component that branched
 * on Glow alone passes a Paper-against-Graphite comparison, so the claim has to be made of
 * every pair rather than of one.
 */
const CHROME_PAIRS = CHROME_IDS.flatMap((first, index) =>
  CHROME_IDS.slice(index + 1).map((second) => [first, second] as const),
);

/**
 * Zone 2's padding, as the token declares it.
 *
 * Written here as the one number this file takes on trust from the stylesheet, because
 * jsdom resolves no custom property against an element that never laid out. It is
 * pinned in `design/columns.test.ts` against `base.css`, so a change to the token fails
 * there rather than silently loosening the bound below.
 */
const SURFACE_PAD = 14;

/**
 * A workspace with something in it.
 *
 * An empty workspace makes every density claim vacuous: a surface with no rows is not
 * narrow, and a status rail with three slots in it fits anywhere. This is the ordinary
 * busy state — one agent stopped for an answer, one running, a repository with changes,
 * one background task — which is what the rail and the bar are widest under and what a
 * 2560px window is emptiest under.
 */
const WAITING: ThreadView = {
  id: "thr_waiting",
  profileId: "profile_1",
  runtimeId: "claude-code",
  title: "Rebuild the index",
  state: "waiting_for_permission",
  events: [],
  // Null rather than a hand-built shape: a runtime reports its capabilities and this
  // workspace has spoken to none, which is the state a fresh Thread is in anyway.
  capabilities: null,
  permissions: null,
  info: null,
  paneId: null,
};

const RUNNING: ThreadView = {
  ...WAITING,
  id: "thr_running",
  title: "Port the scanner to the new event vocabulary",
  state: "executing",
  // A proposed plan, because the Plan surface returns a single empty-state column when
  // there is none: a fixture with no plan in it would check the Plan surface's *empty*
  // layout at three widths and never its two-column one, which is the layout the width
  // thresholds are about.
  events: [
    {
      id: "evt_plan",
      thread_id: "thr_running",
      ts: "2026-01-01T09:41:07.000Z",
      agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
      project: "tervin",
      cwd: "/Users/dev/Projects/tervin",
      summary: "Proposed a plan",
      raw: null,
      links: [],
      payload: {
        type: "plan.proposed",
        steps: [
          { description: "Move the OSC scanner off its per-read buffer", touches: ["crates/terminal-core/src/lib.rs"] },
          { description: "Re-run the PTY suite", touches: [] },
        ],
        raw_text: "1. Move the OSC scanner off its per-read buffer\n2. Re-run the PTY suite",
      },
    } as unknown as api.TervinEvent,
  ],
  // The session's own report, because four of the rail's slots are drawn only where a
  // running session has reported something: mode, model, state and cost. A fixture with
  // no metadata makes the rail three slots long, which fits anywhere and would leave
  // the claims below passing on a line that was never wide.
  info: {
    metadata: {
      resume_id: null,
      model: "claude-sonnet-4-5",
      permission_mode: "default",
      runtime_version: null,
      tools: [],
      mcp_servers: [],
      slash_commands: [],
      instruction_sources: [],
      hook_runs: [],
      modes: [{ id: "default", name: "Default", description: "Ask before acting." }],
    },
  } as unknown as api.ThreadInfo,
};

const REPO: api.RepoStatus = {
  root: "/Users/dev/Projects/tervin",
  branch: "spec-20-design-pass",
  head_sha: "9f3c1a2",
  detached: false,
  upstream: "origin/spec-20-design-pass",
  ahead: 2,
  behind: 1,
  files: [
    {
      path: "ui/src/components/ReviewPanel.tsx",
      stage: "unstaged",
      index_change: null,
      worktree_change: "modified",
    },
    {
      path: "ui/src/components/ThreadPanel.tsx",
      stage: "staged",
      index_change: "modified",
      worktree_change: null,
    },
  ] as unknown as api.FileStatus[],
  dirty: true,
  operation_in_progress: null,
};

function seed(surface: Surface): void {
  useWorkspace.setState({
    surface,
    threads: { [WAITING.id]: WAITING, [RUNNING.id]: RUNNING },
    activeThreadId: RUNNING.id,
    gitStatus: REPO,
    tasks: [
      {
        id: "tsk_index",
        kind: "project_index",
        title: "Index /Users/dev/Projects/tervin",
        state: "running",
        started_at: new Date().toISOString(),
      } as unknown as api.BackgroundTask,
    ],
    environment: {
      shell: "zsh",
      integration: [],
      aliases: {
        aliases: {},
        functions: [],
        global_aliases: {},
        shell: "zsh",
        notes: [],
        enumerated: true,
      },
      project_root: "/Users/dev/Projects/tervin",
      home: "/Users/dev",
      notices: [],
      completion: null,
      supervisor: { kind: "window", socket: null, reason: null, lost: null },
    } as unknown as api.ShellEnvironment,
  });
}

beforeAll(() => {
  installBrowserGaps();
  // The Thread timeline scrolls itself to the newest event. jsdom implements no
  // scrolling at all and `scrollIntoView` is simply absent, so the call throws inside
  // the effect and takes the surface down with it. Installed here rather than in the
  // shared harness because it is this file that mounts the Agents surface with Threads
  // in it, and a no-op in a harness every test uses would be a browser gap nobody
  // reading those tests had asked for.
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-density",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Zone 2, the only region that grows. */
function surfaceArea(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-testid="surface-area"]');
  if (!found) throw new Error("the surface area is not mounted");
  return found;
}

/**
 * Every declared pixel width inside a subtree, with the element that declared it.
 *
 * Only `width` and `minWidth` — a `maxWidth` is a cap and cannot overflow anything, and
 * it is checked separately below for the opposite reason. Values in `%`, `vw`, `ch`,
 * `rem` and `min(…)` are skipped: each of those is already relative to something, which
 * is what makes it safe at every width and is why the overlays are written in `min()`.
 */
function fixedWidths(root: HTMLElement): { element: HTMLElement; px: number }[] {
  const out: { element: HTMLElement; px: number }[] = [];
  for (const element of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
    for (const property of ["width", "minWidth"] as const) {
      const declared = element.style[property];
      if (!declared || !/^\d+(\.\d+)?px$/.test(declared)) continue;
      out.push({ element, px: Number.parseFloat(declared) });
    }
  }
  return out;
}

/** How an element is identifiable in a failure message. */
function name(element: HTMLElement): string {
  const id = element.getAttribute("data-testid");
  return `${element.tagName.toLowerCase()}${id ? `[${id}]` : ""}.${element.className || "—"}`;
}

/** Everything a component says about how it is drawn, for the two-chrome comparison. */
function drawnWith(): string[] {
  return [...document.body.querySelectorAll("*")]
    // xterm paints its own scrollable element from the chrome's well, which is the one
    // thing that has to move; `app.chromeswitch.dom.test.tsx` owns that claim.
    .filter((el) => !el.classList.contains("xterm-scrollable-element"))
    .map((el) => `${el.tagName}.${el.className} {${(el as HTMLElement).style.cssText}}`);
}

/** Mount at a width, under a chrome, with the workspace already busy. */
async function open(surface: Surface, width: number, chromeId: string): Promise<void> {
  setWindowWidth(width);
  seed(surface);
  useWorkspace.setState({
    appearance: { ...useWorkspace.getState().appearance, chromeId },
  });
  await mountApp();
  // `mountApp` runs the startup effect, which can reset the surface as it restores a
  // session. Re-asserting it here rather than before the mount keeps the claim about
  // the surface the test names.
  await act(async () => {
    useWorkspace.getState().setSurface(surface);
  });
}

/* ------------------------------------------------------- per surface, per size */

const SURFACES: { id: Surface; label: string; present: string; keeps: string | null }[] = [
  // `present` is what the surface must still say at 900: a string only that surface
  // draws, so the claim cannot pass on the shell around it: the sidebar carries
  // every surface's *name*, so asserting "Review" would prove nothing.
  //
  // `keeps` is a string from a two-column surface's *supporting* column, and it used to be
  // the opposite claim: the label on the button that brought a hidden column back, because
  // below 860px the column collapsed. The collapse was removed when the minimum became
  // 1280, and it was not brought back when spec 048 lowered the minimum to 900, so the
  // column is always drawn and what is asserted is that it is there.
  // The terminal is found by its own canvas rather than by a string: every word the
  // Terminal surface draws — the tab titles, the pane bar — is in the tree from every
  // other surface too, because unmounting a `TerminalPane` closes its PTY.
  { id: "terminal", label: "Terminal", present: "", keeps: null },
  {
    id: "agents",
    label: "Agents",
    present: "Port the scanner to the new event vocabulary",
    // Nothing to collapse any more, and Agents is the third surface to reach that answer
    // — Plan and Tasks are above and below. It was a `TwoColumn` whose supporting column
    // held the Deck with the selected Thread's timeline beside it; the redesign draws one
    // full-width column of zones — the header, the decisions held, the agents, the
    // composer — and a Thread's timeline takes the agents' place rather than standing
    // beside them. So there is no second column at any width and no control that could
    // bring one back.
    keeps: null,
  },
  // "Task verdict" is the bar only Review draws, and it is in the tree whether or not a diff
  // could be read, which in this lane it cannot. No supporting column since the fidelity
  // pass: the repository beside Review is the palette's to open, so there is nothing to keep.
  { id: "review", label: "Review", present: "Task verdict", keeps: null },
  // Diagnostics, which was Debug, has no column to collapse — the log is stacked over the dock at every width —
  // and it is found by the sentence its own empty log draws rather than by the word "Log"
  // on the tab: the tab row is `TabStrip`, which the Terminal surface draws too. Plan
  // above and Tasks below are the second and third such surfaces since the redesign,
  // which turned both from two columns into one. Worth watching rather than worth
  // objecting to: a surface with nothing to collapse is a surface this table stops
  // checking at 900, and four of eight would mean the claim is about the exception.
  { id: "diagnostics", label: "Diagnostics", present: "No log lines yet.", keeps: null },
  // Specs, Runs and the Ledger are views of Board and History since spec 048, and each is
  // the component it was as a surface: `surfaces/merged.dom.test.tsx` mounts them. Overview
  // is removed, and Usage is hidden until it is built, so neither can be opened to measure.
  // Board, redrawn in spec 048's phase 4 with no line under its title. `app.harness`
  // leaves the backend absent, so the read rejects and what is on screen at 900 is the
  // header over the sentence saying the board could not be read, which is what this row
  // finds. It found the first entry of a "Not built yet" list until the fidelity pass moved
  // that list into the spec's gaps.md.
  {
    id: "board",
    label: "Board",
    present: "The board could not be read",
    // The four columns are one grid that fits as many as there is room for rather than a
    // supporting column that collapses, so there is no breakpoint for anything to branch on.
    keeps: null,
  },
  // Settings is deliberately absent, and the reason is the one claim this table makes
  // that it cannot honour. Every row here is drawn three times and the three renderings
  // are compared span by span, on the rule that a component never branches on which
  // chrome is on. Settings' Appearance page is the chrome *picker*: the chosen chrome
  // takes the accent pair, and the theme previews under it are drawn on the chrome's own
  // well. That is a selection differing between three runs that each select a different
  // thing, not a component branching, and folding it into this comparison would mean
  // filtering out the swatches, which is the half of the page worth comparing.
  // `app.chromeswitch.dom.test.tsx` holds the no-branch claim over the mounted workspace,
  // and `columns.test.ts` holds the page rail's fixed 186px column.
  {
    id: "history",
    label: "History",
    // The disclosure at the foot of the surface, which is where the supporting column's
    // contents went. It is drawn closed at every width, and its button carries the label
    //, so the string is on screen at 900 whether or not anybody has opened it.
    present: "About these results",
    // Nothing to collapse any more, and History is the fourth surface to reach that
    // answer since the redesign. It was a `TwoColumn` whose supporting column summarised
    // the list beside it; the summary is a band under the list now, behind a disclosure,
    // because a summary of a list is not a second reading of it. So there is no second
    // column at any width and no control that could bring one back.
    keeps: null,
  },
];

describe.each(SURFACES)("$label, across the three sizes and every chrome", (surface) => {
  describe.each(SIZES)("at $width — $what", ({ width }) => {
    it.each(CHROME_IDS)("declares no box wider than the window it is in, under %s", async (chromeId) => {
      await open(surface.id, width, chromeId);

      // The surface area is the window less the sidebar and its own padding on both
      // sides; a column inside it that asks for more than that cannot be drawn whole at
      // this width, and nothing in this product scrolls horizontally to reach one.
      const sidebar = sidebarIsRail(width, true) ? SIDEBAR_W.rail : SIDEBAR_W.full;
      const room = width - sidebar - SURFACE_PAD * 2;
      const offenders = fixedWidths(surfaceArea()).filter(({ px }) => px > room);
      expect(
        offenders.map(({ element, px }) => `${name(element)} asks for ${px}px`),
        `a ${width}px window leaves the surface ${room}px`,
      ).toEqual([]);
    });

    it.each(CHROME_PAIRS)(
      "draws itself the same way under %s as under %s",
      async (from, to) => {
        // The chrome-switch invariant, re-checked at each width rather than only at the
        // one `app.chromeswitch.dom.test.tsx` mounts at. A component that branched on the
        // chrome *and* on the width, a narrow layout written twice, would pass there.
        //
        // Every pair rather than one switch: with three chromes, a branch on the default
        // one survives a comparison between the other two, and the default is the chrome
        // most of this product will be looked at in.
        await open(surface.id, width, from);
        const first = drawnWith();
        expect(first.length, "nothing was mounted, so the comparison is vacuous")
          .toBeGreaterThan(40);

        await act(async () => {
          useWorkspace.getState().setAppearance({ chromeId: to });
        });

        expect(drawnWith()).toEqual(first);
      },
    );
  });

  it("is still on screen and still says what it is at the narrowest window", async () => {
    await open(surface.id, 900, GRAPHITE_CHROME_ID);
    expect(useWorkspace.getState().surface).toBe(surface.id);
    if (surface.present) {
      expect(document.body.textContent, `${surface.label} lost its own content at 900`)
        .toContain(surface.present);
    } else {
      expect(
        document.querySelector(".xterm"),
        "the terminal is not mounted at 900",
      ).not.toBeNull();
    }
    // Both columns, at the narrowest window the config permits. This used to be the
    // opposite assertion: the supporting column was gone below 860px and what had to be on
    // screen was the control that brought it back. At 900 the sidebar is a 64px rail, and
    // the claim is still that nothing is missing.
    if (surface.keeps) {
      expect(
        surfaceArea().textContent,
        `${surface.label} lost its supporting column at 900`,
      ).toContain(surface.keeps);
    }

    // The sidebar and the surface area are on screen from every surface, and the sidebar
    // is the shell's whole navigation. A surface that fitted by taking it with it would be
    // the failure this width is checked for.
    for (const testid of ["sidebar", "surface-area"]) {
      expect(
        document.querySelector(`[data-testid="${testid}"]`),
        `${testid} is absent at 900 on ${surface.label}`,
      ).not.toBeNull();
    }
    // The route to Settings, which is More, by its accessible name in the rail. Standing on
    // a place under More, the name says so ("More, on History").
    expect(
      sidebarControls().some((el) => /^More\b/.test(nameOf(el))),
      `the rail lost its route to Settings at 900 on ${surface.label}`,
    ).toBe(true);
  });

  it("caps nothing of its own at 2560, so a wide window is filled rather than banded", async () => {
    await open(surface.id, 2560, GRAPHITE_CHROME_ID);

    // A `max-width` inside zone 2 is a surface refusing the width it was given. The
    // product does cap a *measure* — 68ch of prose is the right cap and there are forty
    // of them — but every one of those is inside an overlay, which is a dialog over the
    // workspace rather than the workspace. So the claim is about placement rather than
    // about the value: a capped measure stranded in a 2532px surface is a band of empty
    // background beside a column of text, and that is what "sparse" means here.
    const capped = [...surfaceArea().querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.style.maxWidth && !el.closest(".overlay-scrim"))
      // The two-column surfaces cap their supporting column at 45% of the surface, which
      // is a proportion rather than a measure: it grows with the window and is what stops
      // a dragged divider from eating the column being read.
      .filter((el) => !/%$/.test(el.style.maxWidth))
      // A truncating cell inside a row — a chip holding a path, a name column — caps the
      // string and not the surface. `design/columns.test.ts` owns whether each is wide
      // enough; here what matters is that it does not decide the layout.
      .filter((el) => !el.classList.contains("truncate"));

    expect(
      capped.map((el) => `${name(el)} caps at ${el.style.maxWidth}`),
      `${surface.label} caps its own width at 2560`,
    ).toEqual([]);
  });
});

/* ------------------------------------------------------------- the shell around them */

describe("the shell, at the narrowest window", () => {
  it("keeps every control in the rail when an agent is waiting, which is when it says most", async () => {
    await open("terminal", 900, GRAPHITE_CHROME_ID);

    // The rail is the sidebar with its words taken off, not a sidebar with controls taken
    // away: the count, the four places, Search and More are all drawn at 900.
    // `design/columns.test.ts` has the arithmetic; this is what is in the tree.
    // Each name up to its first comma: what follows is a count, and the count is
    // `shell.dom.test.tsx`'s claim.
    expect(sidebarControls().map((el) => nameOf(el).split(",")[0])).toEqual([
      "1 agent is waiting on you",
      "Terminal", "Board", "Agents", "Review",
      "Search", "More",
    ]);
  });

  it("marks the place you are on exactly once in the rail", async () => {
    await open("review", 900, GRAPHITE_CHROME_ID);
    const marked = sidebarControls().filter((el) => el.getAttribute("aria-current") === "page");
    expect(marked).toHaveLength(1);
    expect(nameOf(marked[0]!)).toContain("Review");
  });

  it("says the whole sentence to a screen reader as well as in the square", async () => {
    // The half that must not collapse. The square is drawn; the live region is announced,
    // and it is the only channel a screen reader has for an agent stopping to ask.
    await open("terminal", 900, GRAPHITE_CHROME_ID);
    expect(
      document.querySelector('[data-testid="waiting-announcement"]')?.textContent,
    ).toBe("1 agent is waiting on you");
  });

  it("draws the same controls at 900 and at 1440, and only their words change", async () => {
    // Widening the window gives the sidebar its labels back and nothing else: no control
    // appears that the rail did not have, and none is lost to it.
    await open("terminal", 900, GRAPHITE_CHROME_ID);
    const narrow = sidebarControls().length;
    expect(document.querySelector('[data-testid="waiting-sentence"]')).toBeNull();

    await act(async () => {
      setWindowWidth(1440);
      window.dispatchEvent(new Event("resize"));
    });

    // The square becomes a block with one row per agent, and one agent is one row.
    expect(sidebarControls().length).toBe(narrow);
    expect(document.querySelector('[data-testid="waiting-sentence"]')?.textContent).toBe(
      "1 agent is waiting on you",
    );
    expect(document.querySelectorAll('header [role="tab"]')).toHaveLength(0);
  });

  it("truncates every field in the pane header rather than wrapping one over the terminal", async () => {
    // The header is one fixed line (`h-[34px]`), and a bare `<span>` in a flex row shrinks
    // to its longest word and then wraps, which would paint the overflow over the grid's
    // first row. It holds the fields the status bar held until spec 048's phase 3, so the
    // claim moved with them.
    await open("terminal", 900, GRAPHITE_CHROME_ID);
    // Quiet chrome off: the widest header is the one with every readout on it, and a claim
    // about truncation is a claim about that one.
    await act(async () => {
      useWorkspace.getState().setAppearance({
        readouts: { tokens: true, cost: true, load: true, versions: true },
      });
    });

    const head = document.querySelector<HTMLElement>('[data-testid="pane-head"]');
    expect(head).not.toBeNull();
    const line = head!.className.split(" ");
    expect(line).toEqual(expect.arrayContaining(["h-[34px]", "whitespace-nowrap", "overflow-hidden"]));

    // The directory is the field that can be any length; it elides and is readable whole.
    const where = head!.querySelector<HTMLElement>('[data-testid="pane-head-where"]')!;
    expect(where.className.split(" ")).toEqual(expect.arrayContaining(["min-w-0", "text-ellipsis"]));
    expect(where.title).toBeTruthy();

    // The readouts, which are the old sheet's `.truncate` fields inside a box that contains
    // its own overflow. A field is only in the tree where its fact exists, so this is a
    // claim about the fields this fixture draws, and the disclosure level is always one.
    const readouts = head!.querySelector<HTMLElement>('[data-testid="readouts"]');
    expect(readouts, "every readout is on and the focused pane drew none").not.toBeNull();
    const slots = [...readouts!.querySelectorAll<HTMLElement>("[data-testid^='bar-']")];
    expect(slots.length, "the readouts drew no fields, so this proves nothing").toBeGreaterThan(0);
    for (const slot of slots) {
      expect(slot.className, `${name(slot)} does not truncate`).toContain("text-ellipsis");
      expect(slot.getAttribute("title"), `${name(slot)} has no title to read in full`)
        .toBeTruthy();
    }
    expect(readouts!.className, "the readouts no longer contain their own overflow").toContain(
      "overflow-hidden",
    );
  });
});

describe("the overlays, at the narrowest window", () => {
  /** Every dialog `App` can put over the workspace, and the store flag that opens it. */
  const OVERLAYS: { flag: string; label: string }[] = [
    { flag: "universalSearchOpen", label: "universal search" },
    { flag: "connectionsOpen", label: "Connections" },
    { flag: "savedCommandsOpen", label: "Saved commands" },
    { flag: "workflowsOpen", label: "Workflows" },
    { flag: "notebooksOpen", label: "Notebooks" },
    { flag: "commandHistoryOpen", label: "Command history" },
    { flag: "pasteHistoryOpen", label: "Paste history" },
    { flag: "directoryJumpOpen", label: "Directory jump" },
    { flag: "referenceOpen", label: "the keyboard reference" },
  ];

  it.each(OVERLAYS)("$label asks for a width a 900px window can give it", async ({ flag }) => {
    await open("terminal", 900, GRAPHITE_CHROME_ID);
    await act(async () => {
      useWorkspace.setState({ [flag]: true } as never);
    });

    // A redrawn overlay is Base UI's Dialog, portalled to the body, and asks for its width
    // in classes; one still on the old system is a card under the scrim with an inline width.
    const redrawn = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"], [data-slot="command-dialog"]',
    );
    const card = redrawn ?? document.querySelector<HTMLElement>(".overlay-scrim .overlay-surface");
    expect(card, "the overlay did not open").not.toBeNull();

    if (redrawn) {
      // The same claim in Tailwind: a preferred `w-[Npx]` capped by `max-w-[Xvw]`, and the
      // `sm:` cap too, because at 900 the `sm` breakpoint is on and its cap is the one used.
      const classes = redrawn.className.split(/\s+/);
      expect(classes, "the dialog declares no width at all").toEqual(
        expect.arrayContaining([expect.stringMatching(/^w-\[\d+px\]$/)]),
      );
      for (const prefix of ["", "sm:"]) {
        const cap = classes.find((c) => c.startsWith(`${prefix}max-w-`));
        expect(
          cap,
          `${prefix}max-w is not a share of the window: at 900 the dialog cannot give way`,
        ).toMatch(/^(sm:)?max-w-\[\d+vw\]$/);
      }
      return;
    }

    // Every card in the product is written `min(Npx, Xvw)` or `min(Npx, 100%)`, which is
    // what makes it fit a window narrower than its preferred width. A bare `620px` looks
    // identical at 1440 and is 620px of dialog in 900px of window with the scrim's own
    // padding on both sides.
    const declared = card!.style.width;
    expect(declared, "the card declares no width at all").toBeTruthy();
    expect(
      declared,
      `${declared} is a fixed width: at 900 it cannot give way, and the scrim pads it ` +
        `on both sides as well`,
    ).toMatch(/^min\(\s*\d+px\s*,\s*(\d+vw|100%)\s*\)$/);
  });

  it("the command palette asks for a width a 900px window can give it", async () => {
    // Spec 048 drew the palette on Base UI's Dialog with Tailwind, so its width is a class
    // and not an inline style: 600px, capped at a share of the window.
    await open("terminal", 900, GRAPHITE_CHROME_ID);
    await act(async () => {
      useWorkspace.setState({ paletteOpen: true });
    });
    const dialog = document.querySelector<HTMLElement>('[data-slot="command-dialog"]');
    expect(dialog, "the palette did not open").not.toBeNull();
    expect(dialog!.className).toMatch(/(^|\s)w-\[600px\](\s|$)/);
    expect(dialog!.className, "the palette's width does not give way").toMatch(/(^|\s)max-w-\[\d+vw\](\s|$)/);
  });
});
