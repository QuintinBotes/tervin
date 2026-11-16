/**
 * @vitest-environment jsdom
 *
 * Every surface at 1280, 1440 and 2560, under every chrome.
 *
 * Spec 20.14's exit criterion, and it is written as a *record* rather than as a single
 * verdict: each surface is checked at each width and the failures are named. 1280 is the
 * `minWidth` in `tauri.conf.json` — the narrowest window the product will let anyone
 * make. 1440 is what the window opens at, which is also a 13" laptop's usable width.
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
import { SURFACES as ALL_SURFACES } from "./App";
import { useWorkspace, type Surface, type ThreadView } from "./lib/store";
import { CHROMES, GRAPHITE_CHROME_ID } from "./design/themes";

/**
 * The rail's twelve items, without the chevron at its foot.
 *
 * By class rather than by test id, because the rail is the Glow primitive and its items
 * carry the surface's own label as their accessible name in both widths. The foot is a
 * control of the rail rather than a surface on it, which is why it is not in this list.
 */
function railItems(): HTMLElement[] {
  // The surfaces, and not the More control that discloses the folded six: it shares the
  // item's row and is not a place.
  return [
    ...document.querySelectorAll<HTMLElement>(
      ".glow-rail-items .glow-rail-item:not(.glow-rail-more)",
    ),
  ];
}

/** The three sizes the slice names, and the reason each one is in the list. */
const SIZES = [
  { width: 1280, what: "the narrowest window tauri.conf.json permits" },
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
  // `present` is what the surface must still say at 1280: a string only that surface
  // draws, so the claim cannot pass on the shell around it: the rail carries
  // every surface's *name*, so asserting "Review" would prove nothing.
  //
  // `keeps` is a string from a two-column surface's *supporting* column, and it used to be
  // the opposite claim: the label on the button that brought a hidden column back, because
  // below 860px the column collapsed. The window minimum is 1280 now and that threshold is
  // unreachable, so the column is always drawn and what is asserted is that it is there.
  // The terminal is found by its own canvas rather than by a string: every word the
  // Terminal surface draws — the tab titles, the pane bar — is in the tree from every
  // other surface too, because unmounting a `TerminalPane` closes its PTY.
  { id: "terminal", label: "Terminal", present: "", keeps: null },
  {
    id: "specs",
    label: "Specs",
    // The plan review is what Specs draws, which is why the string this looks for is a
    // plan's.
    present: "Move the OSC scanner off its per-read buffer",
    // Nothing to collapse any more. It was a `TwoColumn` whose supporting column held the
    // selected agent's list of steps; the redesign made the steps the surface itself,
    // with the refusal kept on the record under them, so there is no second column at any
    // width and no control that could bring one back.
    keeps: null,
  },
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
  { id: "review", label: "Review", present: "Side by side", keeps: "Repository" },
  // Debug has no column to collapse — the log is stacked over the dock at every width —
  // and it is found by the sentence its own empty log draws rather than by the word "Log"
  // on the tab: the tab row is `TabStrip`, which the Terminal surface draws too. Plan
  // above and Tasks below are the second and third such surfaces since the redesign,
  // which turned both from two columns into one. Worth watching rather than worth
  // objecting to: a surface with nothing to collapse is a surface this table stops
  // checking at 1280, and four of eight would mean the claim is about the exception.
  { id: "debug", label: "Debug", present: "No log lines yet.", keeps: null },
  // The three the v3 build has not written yet, and Settings, which became a surface in
  // phase 2b. The three draw one `Empty` naming the specification, and what they have to
  // prove at 1280 is that the sentence is still there and still fits, which is the same
  // claim every row above makes and the only one they can make. Specs is not among them: it
  // draws the plan review and has its own row above.
  {
    id: "overview",
    label: "Overview",
    // Built on 2026-11-14, so the row holds its surface line, which is drawn in every
    // state: `app.harness` leaves the backend absent and the four reads reject.
    present: "The fleet at a glance, and every number here was observed.",
    keeps: null,
  },
  // Board, built by phase 3's task 8. The string is its own surface line
  // rather than anything on a card: `app.harness` leaves the backend absent, so the two
  // reads this surface makes both reject and what is on screen at 1280 is the header over
  // the sentence saying the board could not be read. The line is drawn in every one of the
  // surface's states, which is what makes it the claim this row can honestly make.
  {
    id: "board",
    label: "Board",
    present: "Every Task in this project, in the column its status puts it in.",
    // The three columns are one row that wraps rather than a supporting column that
    // collapses: each has a 340px basis and a 300px floor, which is the design's Standard
    // and Compact pair reached without a breakpoint for anything to branch on.
    keeps: null,
  },
  {
    id: "runs",
    label: "Runs",
    present: "Runs record what happened; Thread events show what was observed.",
    keeps: null,
  },
  {
    id: "insights",
    label: "Insights",
    present: "The Insights surface is not built in this tree yet",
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
    //, so the string is on screen at 1280 whether or not anybody has opened it.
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

      // The surface area is the window less its own padding on both sides; a column
      // inside it that asks for more than that cannot be drawn whole at this width, and
      // nothing in this product scrolls horizontally to reach one.
      const room = width - SURFACE_PAD * 2;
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
    await open(surface.id, 1280, GRAPHITE_CHROME_ID);
    expect(useWorkspace.getState().surface).toBe(surface.id);
    if (surface.present) {
      expect(document.body.textContent, `${surface.label} lost its own content at 1280`)
        .toContain(surface.present);
    } else {
      expect(
        document.querySelector(".xterm"),
        "the terminal is not mounted at 1280",
      ).not.toBeNull();
    }
    // Both columns, at the narrowest window the config permits. This used to be the
    // opposite assertion: the supporting column was gone below 860px and what had to be on
    // screen was the control that brought it back, and the design's 1280 minimum is what
    // replaced it: the width the collapse existed for cannot be reached, so the honest
    // claim at this width is that nothing is missing.
    if (surface.keeps) {
      expect(
        surfaceArea().textContent,
        `${surface.label} lost its supporting column at 1280`,
      ).toContain(surface.keeps);
    }

    // The bar, the rail and the surface area are on screen from every surface and are the
    // shell's whole navigation. A surface that fitted by taking one of them with it would
    // be the failure this width is checked for.
    for (const testid of ["lockup", "surface-area", "shell-body"]) {
      expect(
        document.querySelector(`[data-testid="${testid}"]`),
        `${testid} is absent at 1280 on ${surface.label}`,
      ).not.toBeNull();
    }
    // Settings by its own name on the rail rather than by a test id, because the rail's
    // items are the Glow primitive's and carry the surface's label as their accessible
    // name in both widths. That is the thing a reader has to be able to reach at the
    // narrowest window: the route to Settings, from wherever they are.
    expect(
      [...railItems()].map((el) => el.getAttribute("aria-label")),
      `the rail lost its route to Settings at 1280 on ${surface.label}`,
    ).toContain("Settings");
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
  it("keeps every control in the bar when an agent is waiting, which is when it is widest", async () => {
    await open("terminal", 1280, GRAPHITE_CHROME_ID);

    // **This test used to check that two collapses happened. It now checks that none
    // does**, and that is the redesign's whole argument for moving the navigation into
    // the footer rather than restyling it in place.
    //
    // The bar was widest in this state and it overflowed: the identity was
    // `flex: 0 0 auto` through `.btn`, seven surface labels cost 344.10px, and 626px of
    // usable bar could not hold them. What paid for that was the chip shortening to
    // `1 waiting`, the nav collapsing to a single button, and the Search button
    // disappearing entirely. `design/columns.test.ts` has the new arithmetic; what is
    // checked here is that nothing in this bar changes with the window any more.
    expect(document.querySelector('[data-testid="bell-badge"]')?.textContent).toBe("1");
    expect(
      document.querySelector('[data-testid="search-field"]'),
      "the search field is drawn at 1280, which is what the nav's departure bought",
    ).not.toBeNull();
    expect(document.querySelector('[data-testid="lockup"]')).not.toBeNull();
    // The repo chip is not asserted here: it is drawn on `gitStatus` rather than on
    // width, and this fixture opens no repository. `topbar.dom.test.tsx` is where its
    // presence is a claim.
  });

  it("draws every surface on the rail at 1280, with no collapse and no lost badge", async () => {
    await open("review", 1280, GRAPHITE_CHROME_ID);
    // More open, which is the state the claim is about: closed, the rail draws the primary
    // six by the owner's choice at every width, and that is not a collapse the window
    // caused. `shell.dom.test.tsx` holds what the closed rail draws.
    await act(async () => {
      useWorkspace.setState({ railMoreOpen: true });
    });

    // The claim neither the old bar nor the footer dock could make. Seven labels did not
    // fit in the bar, which is what `surface-collapsed` existed for, and what it cost was
    // the badges: a count that is only sometimes drawn being exactly the thing the honesty
    // rule is about. Twelve did not fit in a footer either, and `design/columns.test.ts`
    // measured that in the direction it failed. A rail is a column, so all twelve are drawn
    // at every width the config permits.
    const items = [...railItems()];
    // The one list, not this file's table: the table below leaves Settings out for a reason
    // of its own, and a count taken from it would say the rail is complete while a surface
    // was missing from it.
    expect(items.length, "the rail is not drawing every surface at 1280").toBe(
      ALL_SURFACES.length,
    );
    expect(
      document.querySelector('[data-testid="surface-collapsed"]'),
      "a surface collapse is back",
    ).toBeNull();

    // And it still answers the question the nav existed for: which surface is this.
    const marked = items.filter((el) => el.getAttribute("aria-current") === "page");
    expect(marked).toHaveLength(1);
    expect(marked[0]!.getAttribute("aria-label")).toContain("Review");
  });

  it("says the whole sentence to a screen reader as well as in the chip", async () => {
    // The half that must not collapse. The chip is drawn; the live region is announced,
    // and it is the only channel a screen reader has for an agent stopping to ask.
    await open("terminal", 1280, GRAPHITE_CHROME_ID);
    expect(
      document.querySelector('[data-testid="waiting-announcement"]')?.textContent,
    ).toBe("1 agent waiting on you");
  });

  it("draws the same shell at 1280 and at 1440, because nothing in it collapses", async () => {
    // The other half of the pair above, and the assertion that would have been
    // impossible before: widening the window changes nothing in the chrome. This used to
    // be "restores the eight surface labels and the bar's second route" — a test whose
    // existence was the evidence that both had gone at the narrow end.
    await open("terminal", 1280, GRAPHITE_CHROME_ID);
    await act(async () => {
      useWorkspace.setState({ railMoreOpen: true });
    });
    const drawn = () => ({
      rail: [...railItems()].length,
      tabs: document.querySelectorAll('header [role="tab"]').length,
      search: document.querySelector('[data-testid="search-field"]') !== null,
    });
    const narrow = drawn();

    await act(async () => {
      setWindowWidth(1440);
      window.dispatchEvent(new Event("resize"));
    });

    expect(drawn()).toEqual(narrow);
    // No tabs at either width: the bar's tab row went when the rail became the one
    // navigation, so a five here would be the row back rather than a width holding.
    expect(narrow).toEqual({ rail: ALL_SURFACES.length, tabs: 0, search: true });
  });

  it("truncates every field in the status bar rather than wrapping one over the terminal", async () => {
    // The band is `height: var(--h-28)` and a bare `<span>` in a flex row shrinks to its
    // longest word and then wraps. An ordinary running workspace measures past the width
    // the band has beside an open file explorer (`design/columns.test.ts` has the number),
    // so without this the overflow would be drawn above and below the band, over the well.
    await open("terminal", 1280, GRAPHITE_CHROME_ID);
    // Quiet chrome off: the widest band is the one with every readout on it, and a claim
    // about truncation is a claim about that one.
    await act(async () => {
      useWorkspace.getState().setAppearance({ quietChrome: false });
    });

    const band = document.querySelector<HTMLElement>('[data-testid="statusbar"]');
    expect(band).not.toBeNull();
    const slots = [...band!.querySelectorAll<HTMLElement>("[data-testid^='bar-']")].filter(
      // The band's two controls, which are rigid on purpose: the text gives way and the
      // things that can be pressed do not. The thread state is deliberately not on this
      // list, it is a field that becomes a link, so it truncates either way.
      (el) => !["bar-inspector", "bar-return"].includes(el.getAttribute("data-testid")!),
    );
    // A field is only in the tree where its fact exists: no cost until a runtime prices
    // something, no host until a pane is remote, so this is a claim about the fields this
    // fixture makes the band draw. The exhaustive one is in `design/columns.test.ts`, which
    // reads every field out of the component's source whether the state that draws it is
    // reachable from a test or not.
    expect(slots.length, "the band drew no fields, so this proves nothing").toBeGreaterThan(5);

    for (const slot of slots) {
      expect(slot.className, `${name(slot)} does not truncate`).toContain("truncate");
      expect(slot.getAttribute("title"), `${name(slot)} has no title to read in full`)
        .toBeTruthy();
    }
    expect(band!.style.overflow, "the band no longer contains its own overflow").toBe("hidden");
  });
});

describe("the overlays, at the narrowest window", () => {
  /** Every dialog `App` can put over the workspace, and the store flag that opens it. */
  const OVERLAYS: { flag: string; label: string }[] = [
    { flag: "paletteOpen", label: "the command palette" },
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

  it.each(OVERLAYS)("$label asks for a width a 1280px window can give it", async ({ flag }) => {
    await open("terminal", 1280, GRAPHITE_CHROME_ID);
    await act(async () => {
      useWorkspace.setState({ [flag]: true } as never);
    });

    const card = document.querySelector<HTMLElement>(".overlay-scrim .overlay-surface");
    expect(card, "the overlay did not open").not.toBeNull();

    // Every card in the product is written `min(Npx, Xvw)` or `min(Npx, 100%)`, which is
    // what makes it fit a window narrower than its preferred width. A bare `620px` looks
    // identical at 1440 and is 620px of dialog in 1280px of window with the scrim's own
    // padding on both sides.
    const declared = card!.style.width;
    expect(declared, "the card declares no width at all").toBeTruthy();
    expect(
      declared,
      `${declared} is a fixed width: at 1280 it cannot give way, and the scrim pads it ` +
        `on both sides as well`,
    ).toMatch(/^min\(\s*\d+px\s*,\s*(\d+vw|100%)\s*\)$/);
  });
});
