/**
 * @vitest-environment jsdom
 *
 * What VoiceOver can reach in the workspace, and what the system motion setting removes.
 *
 * `18-macos-integration.md` 18.6 asks for two things, and they are checked in two
 * different ways here because only one of them is observable in this lane.
 *
 * **Reachability is observable.** Every claim below about names, roles, live regions and
 * focus order is measured on the real mounted workspace: accessible names come from
 * Testing Library's role queries, which run the accessible-name algorithm rather than
 * reading `textContent`, so a control named only by an `aria-label` and one named only
 * by its own text are both found, and a control named by neither fails.
 *
 * **Motion is not.** jsdom evaluates a media query only when its text is `all` or
 * `screen` (`MediaList-impl.js:128`), so no `prefers-reduced-motion` block is ever part
 * of a computed style here — and `getComputedStyle(el).transitionDuration` answers `0s`
 * for every element in the document whatever the stylesheet says, verified before this
 * file was written. An assertion that "no element reports a duration above the floor"
 * would therefore pass against a stylesheet with the reduce block deleted, which makes
 * it worse than no test. What is asserted instead is the pair that actually decides the
 * outcome in a browser: the shipped `base.css` declares the floor for every element with
 * `!important` under the real media query, and nothing in the workspace declares motion
 * that could outrank it — no `!important` motion after that block in any stylesheet the
 * mounted workspace loads, none in an inline style, and no Web Animations call from
 * JavaScript. The painted frame belongs to spec 22's screenshots, where it can be seen.
 *
 * The wider accessibility pass is spec 20's. This file covers the half 18.6 names: the
 * workspace chrome around the terminal, and the system reduced-motion setting.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor, within } from "@testing-library/react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isRedrawn } from "../design/redrawn";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { SURFACES as DOCK_SURFACES, runAction } from "../App";
import type * as api from "../lib/api";
import { useWorkspace, type Surface, type ThreadView } from "../lib/store";
import { containTab } from "../lib/focustrap";
import { LIVE_STATE_SELECTORS, stopsAnimationOn } from "../design/live";
import { Pill } from "../design/glow/Pill";
import { CodeEditor } from "./CodeEditor";

/**
 * Every surface a control can be on, read from the dock's own list rather than copied.
 *
 * This was a literal of eight members, and the literal is the exact shape of the defect
 * `CLAUDE.md` names: two lists, one of them a copy, and nothing failing when they come
 * apart. They had. The dock dropped Tasks and gained Ledger while this file went on
 * naming eight, and `docs/ACCESSIBILITY.md` — written from the walk this constant drives
 * — still says the sweep covers "every one of the eight surfaces". A superset is a
 * forgiving direction to be wrong in, which is why nothing here went red; a surface
 * *added* to the dock and missing from a copy is the unforgiving one, and that is what
 * this removes the possibility of.
 *
 * `tasks` used to be appended by name, because it was built and out of the dock at the
 * same time. It is neither now, because phase 2b retired the surface, so the list is the
 * one list and nothing is added to it.
 */
const SURFACES: Surface[] = DOCK_SURFACES.map((s) => s.id);

/**
 * The shipped stylesheet, found from the working directory.
 *
 * The same two candidates `topbar.dom.test.tsx` tries, and for the same reason: jsdom
 * rewrites `import.meta.url`, and vitest's root is `ui/` while the command is normally
 * run from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * The Glow component sheet, found the same two ways.
 *
 * The keyframe census below reads both sheets. It read `base.css` alone for as long as
 * `base.css` was the only file that declared a keyframe, and that stopped being true with
 * the Glow composites: a modal, a toast and a graph node each declare their own enter, and
 * each has a `prefers-reduced-motion` rule in that same sheet replacing it with `fade-in`.
 * A census over one file would have reported three of `base.css`'s keyframes as read by
 * nothing while the readers sat one directory over, and would never have seen the
 * substitutions at all.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/**
 * Every source file a surface is built from, found the same two ways `baseCss` is.
 *
 * Test files are excluded, this one included: it names `outline` in prose and in the
 * pattern it matches with, neither of which any browser parses.
 */
function sources(): { path: string; text: string }[] {
  const root = ["ui/src", "src"]
    .map((candidate) => resolve(process.cwd(), candidate))
    .find((path) => existsSync(path));
  if (!root) throw new Error(`the source tree was not found from ${process.cwd()}`);

  const out: { path: string; text: string }[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) {
        out.push({ path: path.slice(root.length + 1), text: readFileSync(path, "utf8") });
      }
    }
  };
  walk(root);
  return out;
}

/**
 * The roles a person operates, which is the set that has to answer to a name.
 *
 * Static text needs none — it is read where it sits — and a decorative element needs
 * one least of all. What must never be nameless is something that can be pressed,
 * typed into or chosen from: "button" announced with no name is a control a screen
 * reader user can find and cannot identify.
 */
const OPERABLE_ROLES = [
  "button",
  "checkbox",
  "combobox",
  "link",
  "radio",
  "slider",
  "spinbutton",
  "switch",
  "textbox",
];

/** Enough of an element to find it in the source when a test names it. */
function describeElement(el: Element): string {
  const testid = el.getAttribute("data-testid");
  return [
    el.tagName.toLowerCase(),
    testid ? `[data-testid="${testid}"]` : null,
    el.className ? `.${String(el.className).split(/\s+/).join(".")}` : null,
  ]
    .filter(Boolean)
    .join("");
}

/**
 * Every operable element inside `scope` that answers to no name.
 *
 * The difference of two role queries rather than a name computed here: the query with a
 * `name` option runs the accessible-name algorithm, and re-implementing that in a test
 * would measure this file rather than the workspace.
 */
function unnamedControls(scope: HTMLElement): string[] {
  const nameless: string[] = [];
  for (const role of OPERABLE_ROLES) {
    const all = within(scope).queryAllByRole(role);
    // Nothing to name, so nothing to ask the name algorithm about. The set below is only
    // ever read as a filter over `all`, so the difference against an empty `all` is empty
    // whatever the second query would have returned — and seven of these nine roles are
    // absent from most zones, each costing a full pass over the subtree to say so.
    if (all.length === 0) continue;
    // A letter or a digit, not merely a non-blank string: the tab strip's close control
    // is a `✕`, the profile menu's disclosure is a `▾`, and a name made only of those
    // is announced as the symbol's own dictionary entry — "multiplication x" — which
    // identifies nothing. This is the check that catches a glyph standing in for a word.
    const named = new Set(within(scope).queryAllByRole(role, { name: /[\p{L}\p{N}]/u }));
    for (const el of all) {
      if (!named.has(el)) nameless.push(`${role} ${describeElement(el)}`);
    }
  }
  return nameless;
}

/** A region of the shell, by the role and name it is meant to carry. */
function namedRegion(role: string, name: string): HTMLElement {
  const found = within(document.body).queryAllByRole(role, { name });
  if (found.length !== 1) {
    throw new Error(`expected exactly one ${role} named "${name}", found ${found.length}`);
  }
  return found[0]!;
}

/** A Thread as the store holds one, stopped and waiting on the user. */
function waitingThread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_waiting",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "rename the migration",
    state: "waiting_for_permission",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A running task, so the Deck's background group is on screen too. */
function task(over: Partial<api.BackgroundTask> = {}): api.BackgroundTask {
  return {
    id: "tsk_1",
    kind: "project_index",
    title: "Index /Users/dev/proj",
    state: "running",
    started_at: new Date().toISOString(),
    ...over,
  };
}

/**
 * A permission request waiting on an answer, in the shape `rules_pending` returns.
 *
 * Interceptable, so the sheet draws its full set of decisions — the case with the most
 * controls in it is the one where an unreachable control costs the most.
 */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

/** A repository with `changed` tracked files modified, so the Review badge is drawn. */
function repo(changed: number): api.RepoStatus {
  return {
    root: "/Users/dev/Projects/tervin",
    branch: "v1",
    head_sha: "3f2ad19",
    detached: false,
    upstream: "origin/v1",
    ahead: 1,
    behind: 0,
    files: Array.from({ length: changed }, (_, i) => ({
      path: `crates/tervin-core/src/f${i}.rs`,
      original_path: null,
      stage: "unstaged" as const,
      index_change: null,
      worktree_change: "modified" as const,
    })),
    dirty: changed > 0,
    operation_in_progress: null,
  };
}

/** The workspace with something in every zone that has a control in it. */
function fillTheWorkspace(): void {
  act(() => {
    useWorkspace.setState({
      threads: {
        thr_waiting: waitingThread(),
        // A second Thread that is working rather than waiting, so both counts the bar
        // draws are non-zero: the bell's badge and the Agents badge are different
        // derivations and a workspace with one Thread in it exercises only one.
        thr_working: waitingThread({
          id: "thr_working",
          title: "run the migration",
          state: "editing",
        }),
      },
      activeThreadId: "thr_waiting",
      // A decision waiting, because the Agents badge counts decisions rather than
      // Threads, which is the number in the bar with a clock on it. Two Threads and one
      // request is also the pair that keeps the two derivations apart: the live region
      // counts agents and the rail's badge counts questions, and a workspace where those
      // happened to be the same number would exercise neither.
      pendingApprovals: [pendingRequest()],
      tasks: [task()],
      gitStatus: repo(3),
      notices: ["The directory dialog was refused, so no project was opened."],
    });
    useWorkspace.getState().setSurface("agents");
  });
}

beforeAll(() => {
  installBrowserGaps();
  // Two more of the gaps `installBrowserGaps` documents: jsdom lays nothing out, so it
  // implements neither. The Thread timeline scrolls itself to the newest event on
  // mount, which is a real behaviour with nowhere to happen here.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  // Wide enough that no surface collapses a column: a narrow window puts a list behind a
  // button, and a control that is not drawn cannot be measured.
  setWindowWidth(1400);
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);

  // The preference this slice is about, answered the way a Mac with Reduce motion on
  // would answer it. Nothing in the app reads it today — the mechanism is the media
  // query in `base.css`, not a branch in JavaScript — and that is exactly why it is
  // installed: the claims below are made *under* the preference, so a future component
  // that decided to animate after asking would be measured with the answer it will get.
  const base = window.matchMedia;
  (window as unknown as { matchMedia: typeof window.matchMedia }).matchMedia = (
    query: string,
  ) => {
    const answer = base(query);
    return {
      ...answer,
      media: query,
      matches: query.includes("prefers-reduced-motion: reduce"),
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList;
  };
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what a screen reader can reach in the workspace", () => {
  // One test per surface, and the loop is over `SURFACES` — so the parts are the whole
  // by construction rather than by anyone keeping them in step, and a surface added to
  // the dock arrives here as a test of its own.
  //
  // It was one walk over all of them, which is a shape worth naming: the claim was
  // right and the packaging was wrong. The surface area of the workspace is what it is,
  // so a single `it` carried every zone of every surface against one 30-second ceiling
  // — and a ceiling is only a hang detector while the work under it is a fraction of
  // it. Split, each part carries an eighth and a failure says in its own name which
  // surface grew the nameless control.
  for (const surface of SURFACES) {
    it(`every_control_in_the_${surface}_chrome_answers_to_a_name`, async () => {
      await mountApp();
      fillTheWorkspace();
      // Only one surface is in the DOM's flow at a time — the others are `display: none`
      // or unmounted — so the surface under test has to be the one on screen.
      act(() => useWorkspace.getState().setSurface(surface));

      // Region by region rather than over the document, so a failure names the part of
      // the shell that grew the nameless control rather than only the control.
      //
      // **There is no command bar on this list since spec 048 phase 2 removed it.** The
      // sidebar is the one navigation, and every control the bar held is in it, in the
      // More menu or in the Terminal surface, each swept as part of the region it is in.
      const zones: [string, HTMLElement][] = [
        ["the sidebar", namedRegion("navigation", "Places")],
        ["the toast host", namedRegion("log", "Notices")],
        [`the ${surface} surface`, namedRegion("main", "Surface")],
        // The status bar was a fourth zone on the terminal until spec 048's phase 3 moved
        // its fields into each pane's header and its controls into the tab band, both of
        // which are inside the surface swept above.
      ];
      for (const [zone, scope] of zones) {
        expect({ surface, zone, nameless: unnamedControls(scope) }).toEqual({
          surface,
          zone,
          nameless: [],
        });
      }
    });
  }

  // A button inside a button is invalid HTML, and it is the parser rather than the
  // standard that makes it cost something: the browser refuses the nesting and moves the
  // inner control out to be a sibling of the outer one, so the tree a person operates is
  // not the tree anybody wrote, and a screen reader announces two controls where the
  // markup promised one inside the other. React prints a warning at mount when it sees
  // it, and the preview at `012d336` printed exactly that while the footer dock and the
  // status rail were still drawn. Both are gone. This is the check that says whether they
  // were the cause, and it stays afterwards as the record of the answer.
  //
  // Over the whole document rather than the surface area: the top bar's clusters and the
  // toast host are drawn outside it, and a nested control there is the same defect
  // somewhere the per-surface sweep above does not look. Only `button` within `button`,
  // which is the pair the parser rearranges; a `div` with `role="button"` around a real
  // one is a different (and rarer) defect and would need a different claim.
  it("nests_no_control_inside_another_control_on_any_surface", async () => {
    await mountApp();
    fillTheWorkspace();

    const nested: string[] = [];
    let walked = 0;
    for (const surface of SURFACES) {
      act(() => useWorkspace.getState().setSurface(surface));
      walked += document.querySelectorAll("button").length;
      for (const inner of Array.from(document.querySelectorAll("button button"))) {
        const outer = inner.parentElement?.closest("button");
        nested.push(
          `${surface}: ${describeElement(inner)} inside ${outer ? describeElement(outer) : "?"}`,
        );
      }
    }
    expect(nested).toEqual([]);
    // An empty answer is only worth something if there was something to answer about. A
    // shell that failed to mount, or a selector that stopped matching, would satisfy the
    // assertion above in silence; the floor is well under the count the twelve surfaces
    // actually draw, so it fails on a broken walk rather than on a surface losing a
    // control.
    expect(walked).toBeGreaterThan(100);
  });

  it("the_rotor_finds_the_deck_and_the_thread_by_name", async () => {
    await mountApp();
    fillTheWorkspace();

    /** Every heading the rotor would list, right now. */
    const headings = () =>
      within(document.body)
        .queryAllByRole("heading")
        .map((h) => h.textContent);

    // The Agents surface is one column since the redesign, so its two states are two
    // readings rather than one: the list of agents, and one Thread's timeline drawn in
    // the list's place. Both are checked, because the rotor is how a VoiceOver user finds
    // where they are and a heading that exists in only one of the two states is a place
    // that cannot be found from the other.
    //
    // The table first, which is what the surface opens on.
    act(() => useWorkspace.setState({ activeThreadId: null }));
    // The surface's own title, which is the heading the rotor lands on for the agents, and
    // since spec 048 one heading per group the design draws, each with its count.
    expect(headings()).toContain("Agents");
    // Two: the waiting Thread and the request no Thread is behind, as the sidebar's slot
    // counts them.
    expect(headings()).toContain("Waiting on you2");
    expect(headings()).toContain("Running1");
    // Tervin's own work, in a section of its own below the agents rather than as a sixth
    // group inside their list: it is not an agent, and the heading over the list says
    // agent. Still a heading, because it is still a run of rows worth jumping to.
    expect(headings()).toContain("Background · 1");

    // Then the Thread, opened in the list's place. Its title says which Thread this is,
    // which is the question the surface exists to answer once one is open.
    act(() => useWorkspace.getState().setActiveThread("thr_waiting"));
    expect(headings()).toContain("rename the migration");

    // And the timeline is reachable as a place rather than as a run of unnamed rows.
    expect(namedRegion("region", "Thread timeline")).toBeTruthy();
  });

  it("a_waiting_agent_is_announced_and_not_only_drawn", async () => {
    const { queryByTestId } = await mountApp();

    // Present before there is anything to say. A live region that arrives together
    // with its first sentence is a new node rather than a change, and nothing was
    // watching it yet.
    const region = queryByTestId("waiting-announcement");
    expect(region).not.toBeNull();
    expect(region!.getAttribute("aria-live")).toBe("polite");
    expect(region!.getAttribute("role")).toBe("status");
    expect(region!.textContent).toBe("");
    // And what is on screen says the same: the waiting slot is quiet, in words, which is
    // what makes the block worth reading when it appears. The bell's badge held this
    // until spec 048 phase 2 replaced the bell with the slot.
    expect(queryByTestId("waiting-slot")!.textContent).toBe("Nothing is waiting on you");

    act(() => useWorkspace.setState({ threads: { thr_waiting: waitingThread() } }));

    // The same sentence in both, because they are one derivation over one store: the
    // region speaks what the slot draws, word for word.
    expect(queryByTestId("waiting-announcement")!.textContent).toBe("1 agent is waiting on you");
    expect(queryByTestId("waiting-sentence")!.textContent).toBe("1 agent is waiting on you");

    act(() => useWorkspace.setState({ threads: {} }));
    expect(queryByTestId("waiting-announcement")!.textContent).toBe("");
  });

  it("a_command_that_ended_out_of_sight_is_announced_and_not_only_marked", async () => {
    // The second thing in this product that happens where nobody is looking. A sighted
    // user is told by the tab strip's marker, and a marker is a thing you have to be
    // looking at; the terminal's own live region cannot cover it either, because xterm
    // clears that on blur — the pane that just finished a build is precisely the pane
    // not narrating it.
    const { queryByTestId } = await mountApp();

    const region = queryByTestId("finished-announcement");
    expect(region).not.toBeNull();
    expect(region!.getAttribute("role")).toBe("status");
    expect(region!.getAttribute("aria-live")).toBe("polite");
    // Present and empty before there is anything to say, for the reason the waiting
    // region is: a region that arrives with its first sentence is a new node, and nothing
    // was watching it.
    expect(region!.textContent).toBe("");

    // What the store already holds, in the shape `noteBlockFinished` writes. Written
    // through `setState` rather than by running a command, because the claim here is
    // about the region and not about the Block engine — and `noteBlockFinished` records
    // *nothing* for a pane on screen, which is the line this region inherits rather than
    // draws a second time.
    act(() =>
      useWorkspace.setState({
        finishedBlocks: {
          pane_bg: {
            blockId: "blk_1",
            paneId: "pane_bg",
            command: "cargo test --workspace",
            status: "failed",
          },
        },
      }),
    );
    expect(queryByTestId("finished-announcement")!.textContent).toBe(
      "cargo test --workspace finished (failed) in a pane you are not looking at",
    );

    // A second finish while the first is still unread: the newest is named and the rest
    // are a count. A live region reads its whole content, so a list would be four
    // sentences cutting across whatever else is being read — and what a listener needs is
    // that something ended, which one, and whether there is more to go and look at.
    act(() =>
      useWorkspace.setState((s) => ({
        finishedBlocks: {
          ...s.finishedBlocks,
          pane_other: {
            blockId: "blk_2",
            paneId: "pane_other",
            command: "pnpm build",
            status: "succeeded",
          },
        },
      })),
    );
    expect(queryByTestId("finished-announcement")!.textContent).toBe(
      "pnpm build finished (succeeded) in a pane you are not looking at, and 1 more",
    );

    // And it empties when the marks are cleared, which is what going to look at the pane
    // does. A region that kept its last sentence would re-announce it on the next change.
    act(() => useWorkspace.setState({ finishedBlocks: {} }));
    expect(queryByTestId("finished-announcement")!.textContent).toBe("");
  });

  it("a_second_command_finishing_in_a_pane_already_marked_is_the_one_announced", async () => {
    // The case the announcement above does not reach on its own. `finishedBlocks` holds
    // one entry per pane and the region reads the *last* of them as the newest, so
    // recency has to be the order the record is in — and a pane that finishes twice is
    // where an object's insertion order and the order things happened come apart.
    //
    // Driven through the store's own actions rather than `setState`, because the claim
    // is about what `noteBlockFinished` writes: a `setState` of the finished record would
    // be the test asserting its own arrangement.
    const { queryByTestId } = await mountApp();

    // Two panes neither of which is in the mounted tab's tree, which is what makes
    // `noteBlockFinished` record them at all — it writes nothing for a pane on screen.
    act(() => {
      useWorkspace.getState().noteBlockStarted("pane_bg", "blk_1", "cargo build");
      useWorkspace.getState().noteBlockFinished("blk_1", "succeeded");
      useWorkspace.getState().noteBlockStarted("pane_other", "blk_2", "pnpm build");
      useWorkspace.getState().noteBlockFinished("blk_2", "succeeded");
    });
    expect(queryByTestId("finished-announcement")!.textContent).toBe(
      "pnpm build finished (succeeded) in a pane you are not looking at, and 1 more",
    );

    // Now the first pane finishes a second command. Its entry is replaced, and a record
    // that replaced it in place would leave `pnpm build` last — so the newest finish
    // would be announced as an older one, and because the sentence is then byte-identical
    // to the one already in the region, a screen reader is told nothing at all. That
    // silence is the exact failure this region exists to end.
    act(() => {
      useWorkspace.getState().noteBlockStarted("pane_bg", "blk_3", "cargo clippy");
      useWorkspace.getState().noteBlockFinished("blk_3", "failed");
    });
    expect(queryByTestId("finished-announcement")!.textContent).toBe(
      "cargo clippy finished (failed) in a pane you are not looking at, and 1 more",
    );
  });

  it("the_toast_host_is_a_live_region_that_was_already_being_watched", async () => {
    const { queryByTestId } = await mountApp();

    // Startup with no backend behind it raises notices of its own, and this claim is about
    // the empty host: it has to be in the document *before* the first sentence arrives,
    // which is precisely the state a region rendered on demand never has. It was the notice
    // rail that made this claim and the host that makes it now; the rail was a band between
    // the surface and the footer, and the toasts float over the well, and neither of those
    // is what a screen reader hears: what it hears is one region, mounted early, appended
    // to.
    act(() => useWorkspace.setState({ notices: [] }));

    const host = queryByTestId("toast-host");
    expect(host).not.toBeNull();
    // `log`, not `status`: the host is appended to, and `status` carries an implicit
    // `aria-atomic`, which would re-read every sentence on screen for each new one.
    expect(host!.getAttribute("role")).toBe("log");
    expect(host!.getAttribute("aria-live")).toBe("polite");
    expect(host!.querySelectorAll('[data-testid="notice"]')).toHaveLength(0);

    act(() => useWorkspace.getState().pushNotice("No pane is focused, so there is none to close."));

    // Inside the region that was already there, which is what makes it an announcement.
    const notices = queryByTestId("toast-host")!.querySelectorAll('[data-testid="notice"]');
    expect(notices).toHaveLength(1);
    expect(notices[0]!.textContent).toContain("No pane is focused");
  });

  it("the_screen_reader_switch_turns_on_the_terminals_own_live_region", async () => {
    // The setting existed in the model and applied to xterm, and no control in the
    // product wrote it — a capability that was there and unreachable, which is the same
    // defect as a control that does nothing, pointing the other way. Driven through the
    // real control in Settings rather than through the store, because the store was
    // never the missing half.
    await mountApp();
    expect(document.querySelector(".xterm-accessibility")).toBeNull();

    act(() => useWorkspace.getState().setSurface("settings"));
    // Waited for, because Settings is fetched when it is opened and the frame straight
    // after the switch is the `Suspense` boundary's empty fallback.
    // The suite's 30-second deadline also allows that first fetch to finish under load.
    // The row carries the test id and Glow's `Toggle` is the control inside it: a
    // `role="switch"` button, which is what a screen reader is told and what a press
    // lands on.
    await waitFor(() =>
      expect(
        document.querySelector('[data-testid="screen-reader-mode"] [role="switch"]'),
      ).not.toBeNull(),
      { timeout: 30_000 },
    );
    const toggle = document.querySelector<HTMLButtonElement>(
      '[data-testid="screen-reader-mode"] [role="switch"]',
    );
    expect(toggle).not.toBeNull();
    act(() => toggle!.click());

    expect(useWorkspace.getState().appearance.screenReaderMode).toBe(true);
    // xterm's own accessibility buffer, which is the thing the switch is for: a live
    // region holding the lines the grid drew. Asserted on the terminal that is actually
    // running in this workspace rather than on the option that was set on it.
    const buffer = document.querySelector(".xterm-accessibility");
    expect(buffer).not.toBeNull();
  });

  it("what_the_terminal_publishes_with_that_switch_on_is_written_down_here", async () => {
    // The one part of this product a screen reader cannot reach by the ordinary route.
    // The grid is a canvas — under WebGL it is not even that, it is a texture — so there
    // is nothing in the tree to read, and what stands in for it is xterm's own synthetic
    // one. This test is the record of what that tree actually is, taken off the running
    // terminal rather than off the library's documentation, because the shape of it is
    // what decides how much of the terminal a blind user gets and it is not obvious.
    //
    // **Nothing here was heard.** No screen reader has been run against Tervin. What is
    // asserted is the markup xterm emits; what a screen reader makes of it is unverified
    // and `docs/ACCESSIBILITY.md` says so in as many words.
    await mountApp();
    act(() => useWorkspace.getState().setAppearance({ screenReaderMode: true }));

    const container = document.querySelector<HTMLElement>(".xterm-accessibility");
    expect(container, "xterm published no accessibility tree").not.toBeNull();

    // A list of rows, and it is the *viewport's* rows: `_rowElements` is created with one
    // node per `terminal.rows` and resized with the terminal, never per line of
    // scrollback. `aria-posinset` counts against the whole buffer and `aria-setsize` is
    // its length, so a screen reader is told "line 4,181 of 12,000" while only the
    // twenty-odd on screen exist as nodes. Reaching the rest means focusing the first or
    // last row, which scrolls the grid under the tree — xterm's `_handleBoundaryFocus`.
    // That is worth knowing before promising anybody scrollback navigation.
    const rows = container!.querySelector('[role="list"]');
    expect(rows, "xterm's row tree is no longer a list").not.toBeNull();
    expect(rows!.querySelectorAll('[role="listitem"]').length).toBeGreaterThan(0);

    // **The list has no name of its own, and xterm offers no way to give it one.** In a
    // split that is two identical unnamed lists. What the pane box's `role="group"` and
    // its `aria-labelledby` do is put each of them inside something that is named — the
    // claim below — which is the whole of the mitigation available from outside the
    // library.
    expect(rows!.getAttribute("aria-label")).toBeNull();

    // And the live region, which is `assertive` — xterm's choice, not a setting. Output
    // interrupts whatever is being read. It caps at twenty lines and then appends its own
    // sentence saying there was more; a `cargo build` scrolling past is therefore not
    // read out in full, by design.
    const live = container!.querySelector(".live-region");
    expect(live, "xterm published no live region").not.toBeNull();
    expect(live!.getAttribute("aria-live")).toBe("assertive");
  });

  it("a_pane_is_a_named_place_so_two_of_them_can_be_told_apart", async () => {
    await mountApp();

    // Every pane the window is drawing, by the name a screen reader would announce on
    // entering it. `getByRole` runs the accessible-name algorithm, so this is the name
    // resolved through `aria-labelledby` rather than the attribute read back.
    const named = within(document.body).queryAllByRole("group", { name: /^pane( \d+)?$/ });
    expect(named.length, "no pane announces a name").toBeGreaterThan(0);

    // The name is the one drawn at the top of the pane, not a second string composed for
    // the screen reader. Asserted through the element rather than the text, because that
    // is the property: one string, referenced twice.
    const pane = named[0]!;
    const head = pane.querySelector<HTMLElement>('[data-testid="pane-head-name"]');
    expect(head, "the pane drew no name in its head").not.toBeNull();
    expect(pane.getAttribute("aria-labelledby")).toBe(head!.id);

    // And the field that replaces it while the pane is being renamed carries the same id,
    // so the group does not go nameless mid-rename — the moment a listener most needs to
    // be told which pane they are in.
    const paneId = pane.getAttribute("data-pane")!;
    act(() => useWorkspace.getState().setRenamingPane(paneId));
    const field = pane.querySelector<HTMLElement>('[data-testid="pane-head-rename"]');
    expect(field, "the rename field did not open").not.toBeNull();
    expect(field!.id).toBe(head!.id);
  });

  it("the_surface_badges_say_what_they_count_rather_than_only_how_many", async () => {
    await mountApp();
    fillTheWorkspace();

    // The sidebar, which is where the one count left beside a place is drawn. What is
    // asserted is unchanged through the footer dock, the rail and now the sidebar, which
    // is the point of checking it here rather than in a snapshot.
    //
    // The sidebar draws its labels only at its full width, and the accessible name is
    // there either way: that is what makes the icon rail answerable at all, and it is why
    // this reads names rather than text.
    const rail = namedRegion("navigation", "Places");
    const named = (name: string) => within(rail).queryAllByRole("button", { name });
    // "Review, 3 changed files" rather than "Review 3", which is a number next to a
    // word and could be anything. The tooltip and the name come from one derivation,
    // so a pointer and a screen reader are told the same thing.
    expect(named("Review, 3 changed files")).toHaveLength(1);
    // Agents carries no count of its own since spec 048 phase 2: one of the two Threads
    // here is waiting, and the waiting slot above the places says so in a sentence, as
    // agents and not as questions. A second count beside the label would be two answers
    // to one question.
    expect(named("Agents")).toHaveLength(1);
    expect(within(rail).getByTestId("waiting-sentence").textContent).toBe("1 agent is waiting on you");
    // And a place with nothing to count is named by its label alone.
    expect(named("Board")).toHaveLength(1);
  });
});

/**
 * Every dialog `App` opens, by the component that draws it and the state that opens it.
 *
 * The component name is here rather than only a prose one because the census below is
 * derived from `App.tsx`: a nineteenth dialog rendered there turns this list red until
 * somebody adds the row, which is the only way a sweep called "every overlay" can mean
 * every overlay rather than the ones somebody remembered.
 *
 * At module scope rather than inside one `describe`, because two sweeps read it: what a
 * screen reader can reach in each of them, and whether the keyboard can leave each of
 * them. Those are the two halves of `aria-modal`, and a list that covered one and not
 * the other would be the same defect this file exists to catch, one attribute along.
 */
/**
 * The card an overlay draws: the old shared surface, the stock dialog, the command
 * dialog the pickers are built on, and the two anchored popups that are not dialogs (the
 * find bar and the completion menu), each found by what it is.
 */
const OVERLAY_CARD =
  '.overlay-surface, [data-slot="dialog-content"], [data-slot="command-dialog"], ' +
  '[role="search"], [data-testid="completion-menu"], ' +
  // The approval sheet keeps its own scrim (it takes no Escape) around the new card.
  '[data-testid="approval-sheet-card"]';

const OVERLAYS: Array<[component: string, name: string, open: () => void]> = [
  ["CommandPalette", "the command palette", () => useWorkspace.setState({ paletteOpen: true })],
  ["UniversalSearch", "universal search", () => useWorkspace.setState({ universalSearchOpen: true })],
  ["ConnectionsOverlay", "connections", () => useWorkspace.setState({ connectionsOpen: true })],
  ["SavedCommands", "saved commands", () => useWorkspace.setState({ savedCommandsOpen: true })],
  ["WorkspaceDirectory", "the workspace directory", () => useWorkspace.setState({ workspaceDirOpen: true })],
  ["Workflows", "workflows", () => useWorkspace.setState({ workflowsOpen: true })],
  ["Notebook", "notebooks", () => useWorkspace.setState({ notebooksOpen: true })],
  ["CommandHistory", "command history", () => useWorkspace.setState({ commandHistoryOpen: true })],
  ["PasteHistory", "paste history", () => useWorkspace.setState({ pasteHistoryOpen: true })],
  ["DirectoryJump", "directory jump", () => useWorkspace.setState({ directoryJumpOpen: true })],
  ["KeyReference", "the keyboard reference", () => useWorkspace.setState({ referenceOpen: true })],
  ["SearchOverlay", "find in pane", () => useWorkspace.setState({ searchOpen: true })],
  [
    "CloseDialog",
    "the close-a-tab question",
    () =>
      useWorkspace.setState({
        pendingClose: {
          scope: "tab",
          paneId: null,
          tabId: useWorkspace.getState().tabs[0]?.id ?? "tab_1",
          title: "build",
          running: ["cargo test --workspace"],
          unobserved: ["This pane is running vim, so Tervin cannot see what it is doing."],
        },
      }),
  ],
  [
    "ApprovalSheet",
    "the approval sheet",
    () => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }),
  ],
  [
    "MarkdownView",
    "a rendered document",
    () => useWorkspace.setState({ markdownFile: "README.md" }),
  ],
  [
    "TabMenu",
    "the tab menu",
    // The one row here opened by a gesture rather than by a flag, because that is what
    // it is: a right-click on a tab, which is the visible route to a rename that used
    // to have only an unnamed double-click. Dispatched as a real bubbling event so it
    // reaches React's own listener at the root, rather than by reaching into the
    // strip's local state, which nothing outside it can do.
    //
    // Scoped to the surface area, which is where the pane tabs are. The command bar held
    // a tab row of its own until 2026-11-14 and it was first in document order, so a bare
    // `[role="tab"]` found the surface switcher and opened nothing; the scope is kept
    // because it is still the claim.
    () => {
      const tab = document.querySelector<HTMLElement>(
        '[data-testid="pane-tab-strip"] [role="tab"]',
      );
      if (!tab) throw new Error("the workspace drew no pane tab to open a menu on");
      tab.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, clientX: 40, clientY: 40 }),
      );
    },
  ],
  [
    "CompletionMenu",
    "the completion menu",
    () =>
      useWorkspace.setState({
        completionMenu: { paneId: "pane_1", line: "git checkout ", cwd: "/tmp/project" },
      }),
  ],
];

/**
 * Every overlay the workspace opens, swept for controls with no name.
 *
 * The sweep above walks four zones — the bar, the notice rail, the surface and the
 * status rail — and every one of them is a *region* of the shell. Not one overlay is
 * inside any of them: `App` renders each dialog as a sibling of `<main>`, so a palette,
 * a Settings panel and an approval sheet were all outside the only claim this file made
 * about names. That is the half of spec 20.12's "every control has a name" that was
 * still assumed, and this is the half that measures it.
 *
 * Driven through `App` and the store rather than by rendering each component in
 * isolation, for one reason: the flag is the product's own switch. `s.paletteOpen` is
 * what a chord sets and what `App` reads, so an overlay that stopped being rendered
 * would show up here as an empty sweep — which is why each row asserts its own dialog
 * arrived before looking inside it.
 *
 * Every backend call rejects in this lane, so each dialog draws its empty state. That is
 * the state with the fewest controls in it and it is deliberately not the only one
 * asserted: `fillTheWorkspace` seeds Threads, tasks and a repository first, so the
 * dialogs that read the workspace draw rows too.
 */
describe("what a screen reader can reach in an overlay", () => {
  for (const [, name, open] of OVERLAYS) {
    it(`every_control_in_${name.replace(/[^a-z]+/gi, "_")}_answers_to_a_name`, async () => {
      await mountApp();
      fillTheWorkspace();
      act(() => useWorkspace.getState().setSurface("terminal"));
      act(open);

      // The dialog itself, before anything is claimed about what is inside it. Without
      // this a flag that stopped opening anything would sweep an empty node list and
      // report a clean surface.
      const cards = document.querySelectorAll<HTMLElement>(OVERLAY_CARD);
      expect(cards.length, `${name} drew no overlay surface`).toBeGreaterThan(0);

      for (const card of cards) {
        expect({ overlay: name, nameless: unnamedControls(card) }).toEqual({
          overlay: name,
          nameless: [],
        });
      }
    });
  }

  it("the_list_above_covers_every_dialog_the_workspace_can_open", () => {
    // The census, derived from `App.tsx` rather than from a count somebody kept. `App`
    // is the only place a dialog is mounted from, so what it renders conditionally is
    // the population — and "is a dialog" is decided by whether the component's own
    // module draws the shared `.overlay-surface` card, which is the class spec 20.10.1
    // put on all of them. That second half is what keeps the Deck, the status rail and
    // every other conditional render in `App` out of a list about overlays.
    const files = new Map(sources().map((s) => [s.path, s.text]));
    const app = files.get("App.tsx");
    expect(app, "App.tsx was not found in the source walk").toBeTruthy();

    // The Terminal surface is read beside it, because the well moved out of this file:
    // `SearchOverlay` is drawn over the panes and is still one of the dialogs this list
    // covers, and a census that read `App.tsx` alone would report the row as stale rather
    // than the overlay as accounted for.
    const wellFile = "surfaces/terminal/TerminalSurface.tsx";
    const well = files.get(wellFile);
    expect(well, `${wellFile} was not found in the source walk`).toBeTruthy();

    // `&& <Foo` and `&& (<Foo`, which between them are every conditional render in these
    // two files: the palette is the one wrapped in parentheses, because it takes a prop.
    const rendered = [app!, well!].flatMap((text) =>
      [...text.matchAll(/&&\s*\(?\s*<([A-Z]\w*)/g)].map((m) => m[1]!),
    );
    expect(rendered.length).toBeGreaterThan(10);

    /**
     * The source of one component: its own module, or its own function body when it is
     * declared inside `App.tsx`.
     *
     * The body and not the whole file, which is the difference between a census and a
     * tautology: `App.tsx` declares five other components and itself contains a scrim,
     * so a file-level check calls every one of them a dialog.
     */
    const sourceOf = (component: string): string => {
      const pattern = new RegExp(
        `import \\{[^}]*\\b${component}\\b[^}]*\\} from "([^"]+)"`,
      );
      for (const text of [app!, well!]) {
        const imported = pattern.exec(text);
        // The well's imports are two directories up, so the specifier is normalised to a
        // key of the walk rather than trusted as one.
        if (imported) {
          const path = imported[1]!.replace(/^(?:\.\.\/)+/, "").replace(/^\.\//, "");
          return files.get(`${path}.tsx`) ?? "";
        }
      }
      const at = app!.indexOf(`function ${component}(`);
      if (at === -1) return "";
      const next = app!.indexOf("\nfunction ", at + 1);
      return app!.slice(at, next === -1 ? undefined : next);
    };

    // Inside a `className`, never anywhere in the text. `ContextInspector` names
    // `.overlay-surface` in a comment explaining that it is *not* one, and a substring
    // search reads that as a dialog — which is the whole panel column swept as an
    // overlay, and a claim about names that quietly became a claim about somewhere else.
    //
    // Or the stock dialog, which the command palette is drawn on since spec 048 phase 2:
    // it wears neither class and is a dialog all the same. A phase 7 overlay that kept its
    // own elements draws the new scrim, `bg-scrim`, in place of `.overlay-scrim`.
    const drawsACard = (source: string) =>
      /className="[^"]*(?:overlay-(?:scrim|surface)|\bbg-scrim\b)|<CommandDialog\b|<Dialog\b|role="search"\s+className="tv absolute|data-testid="completion-menu"|data-testid="approval-sheet"/.test(source);

    // Surfaces that own a dialog of their own, opened from inside the surface and not by a
    // workspace flag, so there is no store state for a row of this list to set. The Board's
    // delete confirmation is the one: `surfaces/board/board.dom.test.tsx` drives it, and
    // Escape, Tab containment and the focus return are the stock dialog's.
    const SURFACE_LOCAL = new Set(["BoardSurface"]);
    const dialogs = new Set(
      rendered.filter((c) => !SURFACE_LOCAL.has(c) && drawsACard(sourceOf(c))),
    );
    const covered = new Set(OVERLAYS.map(([component]) => component));

    expect([...dialogs].filter((d) => !covered.has(d)).sort()).toEqual([]);
    // And the other direction, so a row naming a component `App` no longer renders is a
    // row that has stopped meaning anything, and says so rather than passing.
    expect([...covered].filter((c) => !dialogs.has(c)).sort()).toEqual([]);
  });
});

/**
 * Whether the keyboard can leave an overlay that says the rest of the window is inert.
 *
 * `aria-modal="true"` is a capability claim in an attribute. A screen reader believes it
 * and stops offering the workspace behind the dialog; nothing in a browser makes it true
 * for the keyboard, which walks out of the card, past the scrim and into the terminal
 * underneath. From there the dialog still covers the window, so the keyboard is somewhere
 * the user cannot see, answering to a shell rather than to the question on screen.
 *
 * **Seventeen dialogs wrote the attribute and one kept the promise.** `ApprovalSheet`
 * contained Tab with a handler of its own and the tab-order test above measured only
 * that one; the other sixteen were never asked. `lib/focustrap.ts` is that handler with
 * the sheet's name taken off it, answered on `App`'s window listener, so a dialog added
 * later inherits the containment rather than having to remember it — and this sweep is
 * what says every dialog now has it, rather than the one somebody wrote it for.
 *
 * The keystroke is dispatched on whatever holds focus, bubbling, because that is how a
 * real one arrives: `App` listens on `window` in capture, which is the earliest listener
 * in the app. jsdom moves focus for no key on its own, so a Tab this sweep does *not*
 * claim leaves `document.activeElement` where it was — which is why every assertion
 * below is about where a *claimed* Tab put it, and never about a browser default that
 * this environment does not have.
 */
describe("the keyboard inside an overlay", () => {
  /**
   * The three rows in `OVERLAYS` that are deliberately not modal dialogs, and why.
   *
   * Each draws the shared `.overlay-surface` card, which is what puts it in the census
   * above, and none of them is a dialog: two are popups anchored to something on screen
   * and one is a toolbar over the pane it acts on. Written down rather than filtered out
   * silently, because "it has no `role=dialog`" is exactly the shape a dialog that lost
   * its role would also take, and a sweep that skipped those would go quiet about it.
   */
  const NOT_A_DIALOG: Record<string, string> = {
    SearchOverlay:
      "role=search — a find bar docked over the pane it searches, not a card over the window",
    CompletionMenu: "role=listbox — a popup anchored to the line at the prompt",
    TabMenu: "role=menu — a context menu at the pointer",
  };

  /** Every modal dialog currently drawn, in document order. */
  function modals(): HTMLElement[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
    );
  }

  /**
   * Everything inside `dialog` the keyboard can land on, in the order Tab walks them.
   *
   * Written out here rather than imported from `lib/focustrap.ts`: a test that asked the
   * implementation what its own ring was would agree with itself by construction. What
   * this measures is the ring a browser would build.
   */
  function ring(dialog: HTMLElement): HTMLElement[] {
    return Array.from(
      dialog.querySelectorAll<HTMLElement>(
        "button, textarea, input, select, a[href], [tabindex]," +
          ' [contenteditable]:not([contenteditable="false"])',
      ),
    ).filter((el) => {
      if (el.hasAttribute("disabled") || el.hasAttribute("hidden")) return false;
      if (el.closest('[aria-hidden="true"]') !== null) return false;
      // An editing host with no `tabindex` is tabbable and jsdom's `tabIndex` says
      // otherwise; see the same note in `lib/focustrap.ts`.
      if (!el.hasAttribute("tabindex") && el.hasAttribute("contenteditable")) return true;
      return el.tabIndex >= 0;
    });
  }

  /** Press Tab where the keyboard actually is, so `App`'s capture listener sees it. */
  function tab(shift = false): void {
    const from = (document.activeElement as HTMLElement | null) ?? document.body;
    act(() => {
      from.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  /** The workspace with nothing already asking a question over it. */
  async function openOnly(open: () => void): Promise<void> {
    await mountApp();
    fillTheWorkspace();
    // `fillTheWorkspace` seeds a pending approval, and the sheet it draws is a modal
    // dialog over everything else — so without this every row below would measure the
    // approval sheet under another dialog's name. The sheet's own row opens it again.
    act(() => useWorkspace.setState({ pendingApprovals: [] }));
    act(() => useWorkspace.getState().setSurface("terminal"));
    act(open);
  }

  for (const [component, name, open] of OVERLAYS) {
    if (NOT_A_DIALOG[component]) continue;
    it(`tab_does_not_walk_out_of_${name.replace(/[^a-z]+/gi, "_")}`, async () => {
      await openOnly(open);

      const open_ = modals();
      // Exactly one, which is the claim that makes the rest of this test mean anything:
      // with two on screen the sweep would measure whichever came last under this row's
      // name, and a dialog that had quietly stopped drawing would pass.
      expect(open_.map((el) => el.getAttribute("aria-label") ?? el.getAttribute("data-testid")))
        .toHaveLength(1);
      const dialog = open_[0]!;
      const controls = ring(dialog);
      expect(controls.length, `${name} has nothing the keyboard can land on`).toBeGreaterThan(0);

      // From the last control forwards, back to the first — never into the chrome behind.
      act(() => controls[controls.length - 1]!.focus());
      tab();
      expect(document.activeElement, `${name} let Tab out of its last control`).toBe(controls[0]);

      // And the same in reverse.
      act(() => controls[0]!.focus());
      tab(true);
      expect(document.activeElement, `${name} let Shift+Tab out of its first control`).toBe(
        controls[controls.length - 1],
      );

      // The case that is not a wrap: several of these open without taking the keyboard at
      // all, and the first Tab pressed then comes from `document.body`. Without this the
      // press lands on whatever the chrome behind happens to have first — a control the
      // user cannot see, under a card that says the window behind it is inert.
      act(() => (document.activeElement as HTMLElement | null)?.blur());
      tab();
      expect(
        dialog.contains(document.activeElement),
        `${name} sent a Tab pressed from outside it into the chrome behind`,
      ).toBe(true);
    });
  }

  it("the_file_editor_is_a_stop_in_the_ring_rather_than_a_hole_in_it", () => {
    // The sweep above builds its ring the same way `lib/focustrap.ts` does, which makes
    // the two agree by construction — so a control neither of them knows how to find is
    // exactly the failure that sweep cannot see. The file editor is that control.
    // CodeMirror's `contentDOM` is a `contenteditable="true"` carrying `role="textbox"`
    // and *no* `tabindex`: in the browser's tab order, and matched by none of the element
    // selectors a focus ring is normally written from. Left out of the ring, the one
    // control in the document viewer that holds a whole file was where the keyboard left
    // the dialog from.
    //
    // The real editor in a dialog of its own rather than the viewer opened through the
    // store: the viewer draws an editor only once a read has come back writable, and this
    // claim is about what `containTab` does with the element CodeMirror actually creates.
    // The buttons on either side are what make it a *middle* of a ring — an editor alone
    // in a dialog would wrap to itself and prove nothing.
    const { container } = render(
      <div role="dialog" aria-modal="true">
        <button data-testid="before">Before</button>
        <CodeEditor path="/tmp/x.ts" text="const a = 1;" label="x.ts" onChange={() => {}} />
        <button data-testid="after">After</button>
      </div>,
    );

    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const editor = dialog.querySelector<HTMLElement>('[contenteditable="true"]');
    if (!editor) throw new Error("CodeMirror created no editable element");
    expect(editor.getAttribute("role")).toBe("textbox");
    expect(editor.hasAttribute("tabindex")).toBe(false);

    // Between the two buttons, in document order, which is the order Tab walks.
    expect(ring(dialog).map((el) => el.getAttribute("data-testid") ?? "editor")).toEqual([
      "before",
      "editor",
      "after",
    ]);

    // And the wrap is measured on the real thing: from the last control forwards, back to
    // the first — through a ring the editor is part of.
    act(() => dialog.querySelector<HTMLElement>('[data-testid="after"]')!.focus());
    expect(containTab({ key: "Tab", shiftKey: false }, container)).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector('[data-testid="before"]'));
    // Backwards off the first lands on the last, and a Tab from the editor in the middle
    // is declined — the browser's to move, which is the contract `runAction` follows for
    // the terminal.
    act(() => editor.focus());
    expect(containTab({ key: "Tab", shiftKey: false }, container)).toBe(false);
  });

  // The other direction of the exemption. A row is exempt because it carries a
  // different role, so what is asserted is that it carries one — an overlay that lost
  // its role entirely would otherwise sit in the table above looking deliberate. One
  // `it` per row rather than a loop inside one, so `beforeEach` closes the previous
  // overlay: three of these in a row inside a single test left the find bar open under
  // the completion menu, and the sweep read the wrong card's role.
  const EXPECTED_ROLE: Record<string, string> = {
    SearchOverlay: "search",
    CompletionMenu: "group",
    TabMenu: "menu",
  };
  for (const [component, name, open] of OVERLAYS) {
    if (!NOT_A_DIALOG[component]) continue;
    it(`${name.replace(/[^a-z]+/gi, "_")}_says_which_kind_of_overlay_it_is_instead`, async () => {
      await openOnly(open);
      expect(modals(), `${name} is in the not-a-dialog table and drew a modal dialog`).toEqual([]);
      const card = document.querySelector<HTMLElement>(OVERLAY_CARD);
      expect(card, `${name} drew no overlay surface`).not.toBeNull();
      // The card's own role, or the first one inside it. The completion menu is the
      // case that argues for reading the card first: it is a `group` holding a
      // `listbox`, and the listbox is drawn only once candidates have arrived — so a
      // check that looked inside would have measured nothing at all while the shell was
      // still being asked, which is the state this lane draws.
      const role =
        card!.getAttribute("role") ?? card!.querySelector("[role]")?.getAttribute("role") ?? null;
      expect({ component, role }).toEqual({ component, role: EXPECTED_ROLE[component] });
    });
  }
});

describe("the inspector's thread card", () => {
  it("the_close_control_says_which_panel_it_closes_rather_than_only_close", async () => {
    // Spec 20.12 names this control specifically: in the v3 build it is a bare `×` with
    // no `aria-label` and no `title`. What Tervin ships is the word "Close", which is
    // already past that — `unnamedControls` above would have caught a glyph, since a
    // name has to contain a letter or a digit to count. What the word alone does not do
    // is say *which* thing it closes, and the workspace draws a second Close for every
    // tab in the strip. So the name is the word plus the panel.
    await mountApp();
    fillTheWorkspace();
    act(() => {
      useWorkspace.getState().setSurface("terminal");
      useWorkspace.getState().setInspectorOpen(true);
    });

    const inspector = namedRegion("complementary", "Context inspector");
    const close = within(inspector).getByRole("button", { name: "Close the inspector" });
    // The visible word is still the first word of the name, which is WCAG 2.5.3 and is
    // also what makes "press Close" mean one thing to a sighted user and a listening
    // one. A name that replaced the word rather than extending it would pass a rotor
    // and fail a conversation.
    expect(close.textContent).toBe("Close");
    expect(close.getAttribute("aria-label")!.startsWith(close.textContent!)).toBe(true);
    // And the tooltip says the same sentence, so the pointer is told what the screen
    // reader is told. It read "Hide the inspector" before this slice, which is a third
    // wording for one control.
    expect(close.getAttribute("title")).toBe("Close the inspector");

    // No two controls in the panel answer to the same name, which is the failure the
    // rename is against rather than namelessness.
    const names = within(inspector)
      .queryAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names.length).toBe(new Set(names).size);
  });
});

describe("the approval sheet under the keyboard", () => {
  beforeEach(() => {
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));
  });

  /** Everything in the sheet the keyboard can land on, in the order Tab walks them. */
  function ring(): HTMLElement[] {
    const sheet = document.querySelector<HTMLElement>('[data-testid="approval-sheet"]');
    if (!sheet) throw new Error("the approval sheet is not on screen");
    return Array.from(
      sheet.querySelectorAll<HTMLElement>("button, textarea, input, select, [tabindex]"),
    ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex >= 0);
  }

  function tab(shift = false): void {
    const sheet = document.querySelector<HTMLElement>('[data-testid="approval-sheet"]')!;
    act(() => {
      sheet.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: shift,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }

  it("the_tab_order_reaches_the_action_then_deny_then_approve", async () => {
    await mountApp();

    const names = ring().map((el) => el.getAttribute("data-testid") ?? el.textContent);
    // The action first, because it is the thing being decided about and it is editable;
    // then the refusal; then the approvals, widest scope last. Asserted as an order
    // rather than as a membership test: a sheet where the approval came before the
    // command it approves would pass a "reaches every control" check and still read
    // wrong.
    //
    // Found by testid rather than by label, which is what the `??` above is for. The two
    // decisions now say "Don't run it" and "Allow once" — the redesign's words, and they
    // branch on `interceptable` a second way ("Record a refusal", "Acknowledge"), so a
    // label is two strings per button and none of them is what this test is about. The
    // claim is the order the keyboard walks the three controls in, and the testid is the
    // one name each of them keeps in every state.
    const action = names.indexOf("approval-action");
    const deny = names.indexOf("approval-deny");
    const approve = names.indexOf("approval-allow-once");
    expect(action).toBeGreaterThanOrEqual(0);
    expect(deny).toBeGreaterThan(action);
    expect(approve).toBeGreaterThan(deny);
  });

  it("tab_does_not_walk_out_of_the_sheet_into_the_terminal_underneath", async () => {
    await mountApp();

    const controls = ring();
    const first = controls[0]!;
    const last = controls[controls.length - 1]!;

    // The sheet holds focus on open, so the first Tab enters the ring at its start.
    expect(document.activeElement).toBe(
      document.querySelector('[data-testid="approval-sheet"]'),
    );
    tab();
    expect(document.activeElement).toBe(first);

    // From the last control forwards, back to the first — never to the pane behind the
    // sheet, where Return would run a command instead of answering a question about
    // running one.
    act(() => last.focus());
    tab();
    expect(document.activeElement).toBe(first);

    // And the same in reverse.
    act(() => first.focus());
    tab(true);
    expect(document.activeElement).toBe(last);
  });
});

/**
 * Where the keyboard is, and whether the workspace says so.
 *
 * Spec 20.12 pins the ring at `outline: 2px solid var(--acc)` at `offset: 2px`, "always
 * visible, never suppressed", and names the exemption that has to go: `base.css` used to
 * carry `.terminal-surface :focus-visible { outline: none }`, whose *descendant* half
 * killed the ring on everything inside the well rather than on the terminal itself.
 *
 * **The spec's two examples of a control in the well are not what the well holds.** It
 * names "inline approve and deny, pane close"; there is no inline approval — the sheet
 * is `ApprovalSheet`, mounted by `App` over the whole window — and `PaneLeaf` says in
 * as many words that "a pane carries no close control of its own". What the well
 * actually holds, all of it drawn by `TerminalPane` on a `.well-strip`, is Jump to
 * bottom, Reconnect, Reattach, New session and the vi-mode search field. Those are what
 * is measured here, and the substitution is written down rather than silently made: a
 * later slice that builds an inline approval inherits a rule that already covers it.
 *
 * **What `getComputedStyle` can and cannot answer in this lane.** jsdom resolves the
 * cascade for the `outline` shorthand — the winning declaration comes back as its own
 * text — and it resolves a longhand written separately, which is how the well's
 * recolour is read. It does not resolve `var()`, so the assertions below name the token
 * rather than a colour; that the token holds a value legible on the well is
 * `design/chrome.test.ts`'s and `design/well.test.ts`'s claim, measured there against
 * every value `applyChrome` writes.
 *
 * **`:focus-visible` is the real pseudo-class here, not a stand-in for `:focus`**, which
 * is why `tabTo` below presses a key rather than calling `focus()` on its own. jsdom's
 * selector engine implements the browser's own heuristic (`@asamuzakjp/dom-selector`
 * `evaluator.js:998`): a `<button>` that is merely focused does not match, a `<textarea>`
 * always does, and a control focused while a Tab keydown is the last event does. So a
 * control that only ever receives the pointer is measured here exactly as a browser
 * would draw it — nothing — and the claims below are about a keyboard reaching a
 * control, which is what the exemption took away.
 */
describe("the focus ring", () => {
  /**
   * The ring an element is actually wearing.
   *
   * The shorthand and the colour longhand are read separately because that is how the
   * sheet writes them: one rule sets the whole ring, and `.well-strip :focus-visible`
   * changes only its colour. Collapsing them here would hide the second.
   */
  function ring(el: Element): { outline: string; color: string; offset: string } {
    const style = getComputedStyle(el);
    return {
      outline: style.outline,
      color: style.outlineColor,
      offset: style.outlineOffset,
    };
  }

  /**
   * Move the keyboard onto a control the way Tab does.
   *
   * Two jsdom mechanics, both load-bearing and neither a workaround for the product.
   * The keydown is what makes `:focus-visible` true of a button — see the docblock; a
   * bare `focus()` is the pointer case and correctly matches nothing. The comment node
   * is a tree mutation, and a tree mutation is the only thing that empties jsdom's
   * per-document computed-style cache (`Node-impl.js:243`); moving focus does not, so
   * without it the second control in a test is measured with the first one's answer.
   * An *attribute* change would do it too and must not be used: that clears the
   * selector engine as well (`Element-impl.js:103`), and the selector engine is where
   * the focus history `:focus-visible` is computed from lives.
   */
  function tabTo(el: HTMLElement): void {
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      el.focus();
    });
    const marker = document.createComment("focus moved");
    document.body.append(marker);
    marker.remove();
  }

  /** The pane the workspace opened with. */
  function firstPane(): string {
    const id = useWorkspace.getState().tabs[0]?.activePaneId;
    if (!id) throw new Error("the workspace opened with no pane");
    return id;
  }

  /** Write one pane's own fields, which is what decides which bar the well draws. */
  function setPane(id: string, over: Record<string, unknown>): void {
    act(() => {
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [id]: { ...s.panes[id]!, ...over } },
      }));
    });
  }

  /** A control by its name, asserted to be exactly one so a rename fails loudly. */
  function control(name: string | RegExp): HTMLElement {
    const found = within(document.body).queryAllByRole("button", { name });
    if (found.length !== 1) {
      throw new Error(`expected exactly one button named ${name}, found ${found.length}`);
    }
    return found[0]!;
  }

  it("a_control_inside_the_well_wears_a_ring_rather_than_the_terminals_exemption", async () => {
    await mountApp();
    setPane(firstPane(), {
      supervisorLost: "The supervisor stopped answering.",
      connecting: false,
    });

    // Both bars the well draws with a control on them. Reattach and New session are one
    // strip's two buttons; Reconnect is a different strip on a different condition, and
    // asserting one of them would leave the other free to grow its own suppression.
    for (const name of ["Reattach", "New session"]) {
      const button = control(name);
      // The claim is about a control *inside the well*, so the containment is asserted
      // rather than assumed: a strip that moved out to the chrome would otherwise pass
      // this test while the exemption it is about went back to killing every ring.
      expect(button.closest(".terminal-surface"), `${name} is not inside the well`).not.toBeNull();

      tabTo(button);
      // 2px at 2px, and the failure this catches by name: with the descendant exemption
      // restored the shorthand comes back as `none` and every button below goes with it.
      expect(ring(button).outline, `${name} has no focus ring`).toBe(
        "2px solid var(--tervin-accent)",
      );
      expect(ring(button).offset, `${name}'s ring sits on its own border`).toBe("2px");
    }
  });

  it("the_ring_on_a_well_bar_is_the_wells_accent_and_not_the_chromes", async () => {
    await mountApp();
    setPane(firstPane(), { remote: true, exited: true, exitCode: 255, connecting: false });

    const reconnect = control("Reconnect");
    expect(reconnect.closest(".well-strip")).not.toBeNull();
    tabTo(reconnect);

    // The whole point of the recolour. `--tervin-accent` is the chrome's, and under
    // Paper that is a dark teal on a near-black well; the bar's own hover and its top
    // border already use the well's accent, and the ring has to be read against the
    // same material they are.
    expect(ring(reconnect).color).toBe("var(--tervin-well-accent)");
    // The geometry is the product's one ring and did not fork to carry the colour.
    expect(ring(reconnect).outline).toBe("2px solid var(--tervin-accent)");
    expect(ring(reconnect).offset).toBe("2px");
  });

  it("xterms_text_area_is_the_only_thing_the_well_still_exempts", async () => {
    await mountApp();

    const textarea = document.querySelector<HTMLTextAreaElement>(
      ".terminal-surface .xterm-helper-textarea",
    );
    if (!textarea) throw new Error("xterm did not create its helper textarea");
    tabTo(textarea);

    // The original reasoning, kept: the terminal draws its own cursor, so a ring around
    // the element that cursor stands for is noise. This is the half of the old rule that
    // was right, and it is the half that survived. Asserted as `none` rather than as
    // "not the ring" because that is the declaration the narrowed selector writes — an
    // element that simply failed to match `:focus-visible` would answer `auto` here.
    expect(ring(textarea).outline).toBe("none");
  });

  it("a_control_outside_the_well_wears_the_same_ring_in_the_chromes_accent", async () => {
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));
    await mountApp();

    // The sheet's refusal, which `pendingRequest()` makes `interceptable` and so is
    // drawn as the redesign's "Don't run it" rather than the old "Deny". Still looked up
    // by its accessible name, because that is the half of this test that would notice a
    // control losing one.
    const deny = control("Don't run it");
    expect(deny.closest(".terminal-surface")).toBeNull();
    tabTo(deny);

    expect(ring(deny).outline).toBe("2px solid var(--tervin-accent)");
    expect(ring(deny).offset).toBe("2px");
    // Nothing recolours it, so the token in the shorthand is the one that paints. The
    // longhand is empty rather than expanded — jsdom does not decompose a shorthand —
    // which is exactly what distinguishes this from the recoloured case above.
    expect(ring(deny).color).not.toBe("var(--tervin-well-accent)");
  });

  it("somewhere_for_the_keyboard_to_land_is_not_ringed_like_a_control", async () => {
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));
    await mountApp();

    const sheet = document.querySelector<HTMLElement>('[data-testid="approval-sheet"]');
    if (!sheet) throw new Error("the approval sheet is not on screen");
    // The sheet holds the keyboard on open — the test above asserts that — and this is
    // the element it holds it on: a full-bleed scrim. At 1px it drew an accent line
    // around the whole window and nobody looked; at 2px it would have been unmissable.
    expect(document.activeElement).toBe(sheet);
    expect(sheet.getAttribute("tabindex")).toBe("-1");
    tabTo(sheet);
    expect(ring(sheet).outline).toBe("none");

    // And the rule is keyed on the attribute rather than on this sheet, so the controls
    // inside the same scrim are unaffected — which is what makes it a statement about
    // focus holders instead of a second exemption.
    const deny = control("Don't run it");
    tabTo(deny);
    expect(ring(deny).outline).toBe("2px solid var(--tervin-accent)");
  });

  it("a_text_field_is_ringed_too_and_not_only_re_bordered", async () => {
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));
    await mountApp();

    const field = document.querySelector<HTMLTextAreaElement>('[data-testid="approval-action"]');
    if (!field) throw new Error("the approval sheet drew no action field");
    tabTo(field);

    // `input:focus, textarea:focus, select:focus` used to carry `outline: none`, and at
    // `(0,1,1)` it beat `:focus-visible` — so every field in the product was exempt,
    // which is a far wider suppression than the terminal's ever was and it was silent.
    // The accent border it substitutes is kept and is the pointer's answer; this is the
    // keyboard's, and the field this happens to be is the one carrying the command a
    // press of Approve would run.
    expect(ring(field).outline).toBe("2px solid var(--tervin-accent)");
    expect(ring(field).offset).toBe("2px");

    // The border half, read out of the shipped sheet rather than off the element: jsdom
    // reports `rgba(0, 0, 0, 0)` for a `border-color` written as a `var()`, in the
    // shorthand and in every longhand, so the element cannot answer this one. The claim
    // is that the accent border stayed and only the suppression left.
    const rule = /input:focus,\s*textarea:focus,\s*select:focus\s*\{([^}]*)\}/.exec(baseCss());
    if (!rule) throw new Error("base.css no longer has a rule for a focused field");
    expect(rule[1]).toContain("border-color: var(--tervin-accent)");
    expect(rule[1]).not.toContain("outline");
  });

  it("no_component_answers_the_focus_question_for_itself", () => {
    // Comment text is dropped, and it has to be: three of the sites this replaced now
    // carry prose about the `outline: none` that used to be there, and a scan reading
    // it would fail the product against its own explanation of the fix.
    const written: string[] = [];
    for (const { path, text } of sources()) {
      // The folders spec 048 has redrawn are not read. A shadcn component draws its ring
      // from `--ring` with `focus-visible:` classes, which is that system's one answer
      // rather than a component's own, and what this scan finds there is a button variant
      // *named* `outline`, not a declaration.
      if (isRedrawn(path)) continue;
      text.split("\n").forEach((line, i) => {
        const code = line.trim();
        if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
        if (!/\boutline(Offset|Color|Style|Width)?\s*:/.test(code)) return;
        written.push(`${path}:${i + 1} ${code.replace(/,$/, "")}`);
      });
    }

    // **None. This list used to hold two lines and now holds none**, which is the
    // direction an exemption is supposed to travel.
    //
    // Nothing may write one: `CompletionMenu`'s panel and `TerminalPane`'s scrollback
    // field each carried an `outline: "none"` of their own, and a component that answers
    // this question locally is how an exemption survives a sweep of the stylesheet. The
    // rule lives in `base.css` for every focus holder at once.
    //
    // The two that remained were `PaneTree`'s focused-pane marker, and they were an
    // exemption a test had to enumerate by file *and line number* to keep honest — the
    // assertion moved every time something above it in the file did. The marker is now
    // `[data-pane][data-focused]` in `base.css`, where the argument for it lives beside
    // the rule: 1.5px at `outline-offset: -1`, not the focus ring's 2px at `+2`, because
    // it says which pane has the keyboard rather than which control a press acts on. The
    // box carried `--radius-well` so the ring followed the well's corner instead of cutting
    // across it; the v3 well fills its column and has no corner, so both are square and
    // there is nothing left for the two to agree about.
    expect(
      written,
      `A component is writing an outline. The focus ring and the focused-pane marker are ` +
        `both rules in base.css, and a component may not answer either question for itself.`,
    ).toEqual([]);

    // And the marker did not simply vanish, which is what an empty list above would
    // otherwise be indistinguishable from: the rule that replaced those two lines, and
    // the component still saying which pane is focused.
    const marker = /\[data-pane\]\[data-focused\]\s*\{([^}]*)\}/.exec(baseCss());
    if (!marker) throw new Error("base.css no longer marks the focused pane");
    expect(marker[1]).toContain("outline: 1.5px solid var(--tervin-well-accent)");
    expect(marker[1]).toContain("outline-offset: -1px");
    const paneTree = sources().find((s) => s.path === "components/PaneTree.tsx")!;
    expect(paneTree.text).toContain("data-focused={active || undefined}");
  });
});

/**
 * States drawn as a colour, and whether anything but an eye can read them.
 *
 * A `.dot` is a 6px disc with no text in it. As a bare `<span>` it is not in the
 * accessibility tree at all — not even as an unnamed node — so a `title` on one is drawn
 * for the pointer and for nobody else. Where the row beside it already says the state in
 * words the dot is reinforcement and that is the design working: `docs/DESIGN.md`'s rule
 * is that colour never carries a state alone, and most of this product keeps it. Where
 * the row does not, the dot *was* the statement, and to a screen reader the row simply
 * had no state on it.
 *
 * The sweep behind this was by hand, over every `.dot` in `ui/src`, and it is written up
 * in `docs/ACCESSIBILITY.md` — including the sites judged redundant and why, which is the
 * half a test cannot check. What is asserted here is the outcome for the ones that were
 * not: the state is now a name in the tree. Deliberately not a source scan for "every dot
 * declares itself": the two attempts at one matched prose in comments and missed a
 * ternary that spelled its classes out, and a scan that is wrong in both directions is
 * worse than an audit that says it was done by hand.
 */
describe("a state that was drawn only as a colour", () => {
  it("the_tab_marker_says_what_it_is_marking_rather_than_only_colouring_it", async () => {
    await mountApp();

    // An idle tab: no role and no name, which is the deliberate half. An `img` with no
    // name is listed by a rotor and identifies nothing, so a marker with nothing to say
    // stays out of the tree entirely rather than joining it empty.
    expect(within(document.body).queryAllByRole("img", { name: /running|exited|Finished/ })).toEqual(
      [],
    );

    const paneId = useWorkspace.getState().tabs[0]!.activePaneId!;
    act(() =>
      useWorkspace.setState({
        runningBlocks: {
          blk_1: { blockId: "blk_1", paneId, command: "cargo test --workspace", startedAt: 1 },
        },
      }),
    );

    // On the tab in front the pane header already says Running, and the tab draws nothing
    // (spec 048, the design's tabs); the marker is for a tab somebody is not looking at.
    expect(within(document.body).queryAllByRole("img", { name: /running/ })).toEqual([]);
    act(() => useWorkspace.getState().addTab());

    // The sentence the tooltip has always carried, now as the name as well — one string
    // read twice rather than a second one written for the screen reader.
    const marker = within(document.body).getByRole("img", {
      name: "Still running: cargo test --workspace",
    });
    expect(marker.getAttribute("title")).toBe("Still running: cargo test --workspace");
  });

  it("the_profile_marker_says_sensitive_rather_than_turning_amber", async () => {
    await mountApp();
    // A profile has to be selected for there to be a marker at all, which is the v3
    // cluster's change and is the honest half of it: the chip used to draw a teal dot
    // reading "ordinary profile" in a workspace with no profile configured, which is a
    // claim about a thing that does not exist.
    act(() =>
      useWorkspace.setState({
        agents: {
          profiles: [
            {
              id: "p1",
              name: "Work account",
              runtime_id: "claude-code",
              binary: "claude",
              args: [],
              env: {},
              model: null,
              permission_mode: null,
              badge: null,
              sensitive: false,
            },
          ],
          profiles_path: "/Users/dev/.tervin/agents.toml",
          tiers: {},
        } as unknown as api.AgentsOverview,
        activeProfileId: "p1",
      }),
    );

    // The chip draws in the composer while its menu is open (spec 048), which ⇧⌘P does.
    act(() => {
      runAction("agent.profile", null);
    });

    // Teal against amber was the whole of this state, and the chip beside it says the
    // runtime and the profile's name — neither of which moves when the mark is set.
    const ordinary = within(document.body).queryAllByRole("img", { name: /profile$/ });
    expect(ordinary.length, "the command bar drew no profile marker").toBeGreaterThan(0);
    expect(ordinary[0]!.getAttribute("aria-label")).toBe("ordinary profile");
  });
});

describe("a control that is dim", () => {
  it("is_dimmed_by_opacity_and_keeps_the_cursor_that_says_it_will_not_answer", async () => {
    fillTheWorkspace();
    await mountApp();

    // Whatever the Agents surface has disabled, which is a real state rather than a
    // fixture: the composer's Send with nothing typed into it, and the mode picker with
    // no running process to set a mode on. Collected by walking for the attribute so the
    // claim covers every one of them rather than the one this test happened to name.
    const dim = Array.from(document.querySelectorAll<HTMLElement>("button, select, input")).filter(
      (el) => (el as HTMLButtonElement).disabled,
    );
    expect(dim.length, "nothing on the Agents surface is disabled").toBeGreaterThan(0);

    for (const el of dim) {
      const style = getComputedStyle(el);
      // Paper Chrome's pinned 45%. It replaced `.btn:disabled`'s colour overrides, which
      // dimmed the label and left `.btn-primary`'s accent fill at full strength.
      expect(style.opacity, `${describeElement(el)} is not dimmed`).toBe("0.45");
      // Deliberately still reachable by the pointer: `pointer-events: none` would take
      // this cursor away and, with it, the `title` that carries the reason on the two
      // controls `docs/INDICATION.md` §5 marks *title only*. See the rule's own comment.
      expect(style.cursor, `${describeElement(el)} does not say it will not answer`).toBe(
        "not-allowed",
      );
    }
  });
});

describe("motion under the system setting", () => {
  /** Every rule in a shipped sheet, paired with the media query it sits under. */
  function rules(css: string = baseCss()): { media: string; rule: CSSStyleRule; index: number }[] {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    const out: { media: string; rule: CSSStyleRule; index: number }[] = [];
    let index = 0;
    const walk = (list: CSSRuleList, media: string) => {
      for (const rule of Array.from(list)) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.media.mediaText);
        else if (rule instanceof CSSStyleRule) out.push({ media, rule, index: index++ });
      }
    };
    walk(style.sheet!.cssRules, "");
    style.remove();
    return out;
  }

  /** The motion properties, longhand: what the reduce block sets and what could fight it. */
  const MOTION = [
    "transition",
    "transition-duration",
    "animation",
    "animation-duration",
    "animation-iteration-count",
  ];

  it("the_shipped_stylesheet_zeroes_every_transition_when_the_system_asks_for_less_motion", () => {
    const reduce = rules().filter((r) => r.media === "(prefers-reduced-motion: reduce)");
    // The block exists at all — this is the assertion that fails if someone deletes it,
    // and the one a computed-style check could not make in this environment.
    expect(reduce.length).toBeGreaterThan(0);

    const universal = reduce.find(
      (r) =>
        r.rule.selectorText
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s === "*").length === 1,
    );
    expect(universal).toBeDefined();

    // Every element, with `!important`, which is what beats an inline style: the
    // workspace writes its own `style` attributes everywhere, and an author rule
    // without the flag would lose to every one of them.
    for (const property of ["animation-duration", "transition-duration", "scroll-behavior"]) {
      expect({
        property,
        value: universal!.rule.style.getPropertyValue(property),
        priority: universal!.rule.style.getPropertyPriority(property),
      }).toEqual({
        property,
        value: property === "scroll-behavior" ? "auto" : "0.01ms",
        priority: "important",
      });
    }
  });

  it("nothing_in_the_stylesheet_declares_motion_the_system_setting_cannot_overrule", () => {
    const all = rules();
    const reduceAt = Math.max(
      ...all.filter((r) => r.media === "(prefers-reduced-motion: reduce)").map((r) => r.index),
    );

    // An `!important` motion declaration after the reduce block would win on order at
    // equal specificity, and the preference would then be honoured everywhere except
    // the one place someone had felt strongly about.
    const survivors = all
      .filter((r) => r.index > reduceAt)
      .filter((r) => MOTION.some((p) => r.rule.style.getPropertyPriority(p) === "important"))
      .map((r) => r.rule.selectorText);
    expect(survivors).toEqual([]);

    // The bell is the one animation declared under the *opposite* preference rather than
    // left to be shortened to nothing: an animation that fades a border out in 0.01ms
    // would leave the mark timed by its attribute alone, which is what `base.css` says it
    // wants. It is the only one that may be, and the census below is what says so.
    const pulses = all.filter((r) => r.rule.style.getPropertyValue("animation").includes("bell"));
    expect(pulses.length).toBeGreaterThan(0);
    for (const pulse of pulses) {
      expect(pulse.media).toBe("(prefers-reduced-motion: no-preference)");
    }
  });

  it("every_keyframe_is_named_with_the_rule_that_reads_it_and_the_rule_that_stops_it", () => {
    // The v3 table allows three looping animations, on the three states where the loop is
    // the statement, and the whole of what keeps that from becoming ambient motion is a
    // pair of rules per loop: the selector it is read from says the element is live, and
    // the reduced-motion block stops that selector. `design/motion.test.ts` holds both
    // over the stylesheet as text. What is added here is the mounted cascade: the sheet is
    // parsed by a real CSSOM, so a keyframe that no rule reaches, or a stop rule that
    // parsed into nothing, shows up as a census line that no longer matches.
    //
    // Written as one enumeration rather than as a filter with a name in it, because the
    // thing that goes wrong is a keyframe *arriving* without its pair of rules, and a
    // filter cannot fail on an addition it does not know about.
    // Both shipped sheets, in the order the app imports them. `base.css` owns the loops and
    // `fade-in`; `glow.css` owns the composites' one-shot enters and the reduced-motion
    // rules that replace them. Reading one and not the other reported three of `base.css`'s
    // keyframes as read by nothing while the readers sat one directory over.
    const all = [...rules(), ...rules(glowCss())];
    const stopped = all
      .filter((r) => r.media === "(prefers-reduced-motion: reduce)")
      .filter((r) => r.rule.style.getPropertyValue("animation") === "none")
      .flatMap((r) => r.rule.selectorText.split(",").map((s) => s.trim()));

    /**
     * The rule that answers `prefers-reduced-motion` for this selector by swapping the
     * animation for another, or null where none does.
     *
     * `animation-name` rather than the shorthand, and that is what makes the substitution
     * visible at all: a rule that restated the whole shorthand would also restate the
     * duration and the easing, which would be two more copies of a value written above.
     */
    const substitute = (selector: string): string | null => {
      const found = all
        .filter((r) => r.media === "(prefers-reduced-motion: reduce)")
        .filter((r) => r.rule.selectorText.split(",").some((s) => s.trim() === selector))
        .map((r) => r.rule.style.getPropertyValue("animation-name"))
        .filter(Boolean);
      return found[0] ?? null;
    };

    // The names come from the text and the readers from the CSSOM, because jsdom exposes
    // no `CSSKeyframesRule` through the walk above: a keyframe declared and read by
    // nothing would otherwise be invisible from both sides at once.
    const declared = [
      ...`${baseCss()}\n${glowCss()}`.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g),
    ]
      .map((match) => match[1]!)
      .sort();

    const census = declared.map((name) => {
      const readers = all.filter((r) =>
        r.rule.style.getPropertyValue("animation").split(/\s+/).includes(name),
      );
      if (readers.length === 0) return `${name}: read by no rule`;
      return readers
        .map((r) => {
          const value = r.rule.style.getPropertyValue("animation");
          const loops = value.split(/\s+/).includes("infinite");
          // `stopsAnimationOn` and not `includes`: `.glow-pill[data-live] .glow-pill-dot`
          // contains `[data-live]`, and a rule on `[data-live]` stops the pill rather than
          // the dot inside it. The census printed "stopped by [data-live]" for a loop
          // nothing in the reduce block reached. `design/live.ts` argues the matcher.
          const stop = stopped.find((selector) =>
            stopsAnimationOn(r.rule.selectorText, selector),
          );
          const under = r.media ? ` under ${r.media}` : "";
          if (loops) {
            return `${name}: loops on ${r.rule.selectorText}${under}, stopped by ${stop ?? "nothing"}`;
          }
          const swap = substitute(r.rule.selectorText);
          const instead = swap === null ? "" : `, reduced to ${swap}`;
          return `${name}: once on ${r.rule.selectorText}${under}${instead}`;
        })
        .join("; ");
    });

    expect(
      census,
      `The animations the two shipped stylesheets declare, or what stops them, changed. ` +
        `Every keyframe needs a line here: a loop names the reduced-motion rule that stops ` +
        `it, a one-shot that moves names the animation it is reduced to, and one that only ` +
        `fades is collapsed by the blanket rule.`,
    ).toEqual([
      // **One keyframe is still read by nothing, and it is the only one.** `accent-pulse`
      // is the running Block's 3px accent bar, which is phase 2c's. It stays declared
      // because `base.css` argues the two pulses apart: they are the same curve at two
      // periods, specified for two roles, and retiming one must not silently retime the
      // other.
      "accent-pulse: read by no rule",
      "bell-pulse: once on .terminal-surface[data-bell] under (prefers-reduced-motion: no-preference)",
      // The two loops that now have readers, each on a selector that says the element is
      // doing something and each stopped by `[data-live]` in the reduce block. That is the
      // whole of what keeps "no ambient animation" true: a handoff still in flight, and a
      // status dot on a Thread that is working or waiting.
      "edge-flow: loops on .glow-graph-edge[data-live], stopped by [data-live]",
      // The fade two surfaces use as their own enter, because appearing is all they do.
      // It is also what the five that move are reduced to, which is why it has no
      // "reduced to" clause of its own: reducing a fade is the same fade with no time in it.
      "fade-in: once on .glow-kebab; fade-in: once on .glow-select-list",
      // The five that move, each naming the animation it becomes for somebody who asked for
      // less motion. A missing "reduced to" here is a transform that still runs under the
      // query, which is the one failure the blanket duration rule hides rather than fixes.
      "glow-modal-in: once on .glow-modal, reduced to fade-in",
      "glow-modal-out: once on .glow-modal.is-leaving, reduced to fade-in",
      "glow-node-in: once on .glow-graph-node, reduced to fade-in",
      // The descendant form, and it is the line that changed when the pairing stopped
      // being a substring match: the attribute is on the pill and the loop is on the dot
      // inside it, so `[data-live] *` is the rule that reaches it and `[data-live]` alone
      // never did.
      "glow-pulse: loops on .glow-pill[data-live] .glow-pill-dot, stopped by [data-live] *",
      "glow-toast-in: once on .glow-toast, reduced to fade-in",
      "glow-toast-out: once on .glow-toast.is-leaving, reduced to fade-in",
      "overlay-scrim-in: once on .overlay-scrim",
    ]);
  });

  it("the_stop_rule_reaches_the_dot_inside_a_live_pill_and_not_only_the_pill", () => {
    // The census above is a pairing of two rules by their selectors. This is the element
    // the pairing is about, mounted: a live pill, whose loop is on the dot inside it and
    // whose `data-live` is on the pill. A rule naming `[data-live]` alone stops the pill
    // and leaves the dot pulsing, which is what the sheet said for the whole of Task 4 and
    // what both text scans reported as stopped.
    const { container } = render(<Pill state="running" label="running" />);
    const dot = container.querySelector<HTMLElement>(".glow-pill-dot")!;
    expect(dot, "the pill drew no dot, so there is nothing to stop").not.toBeNull();
    expect(container.querySelector("[data-live]"), "the pill is not live").not.toBeNull();

    // **Whether the computed reading means anything is established rather than assumed.**
    // `glow.css` alone starts the loop on this element with no media query around it, so an
    // engine applying the cascade answers `glow-pulse` here. jsdom answers `none`: it
    // implements no expansion of the `animation` shorthand into `animation-name`, quite
    // apart from evaluating a media query only when its text is `all` or `screen`
    // (`MediaList-impl.js:128`). Reading `none` off the dot in this environment is therefore
    // not evidence that anything stopped it, which is the trap the header of this file
    // describes: an assertion that passes against a stylesheet with the reduce block
    // deleted is worse than no test.
    const unguarded = document.createElement("style");
    unguarded.textContent = glowCss();
    document.head.append(unguarded);
    const started = getComputedStyle(dot).animationName;
    unguarded.remove();

    const style = document.createElement("style");
    style.textContent = baseCss() + glowCss();
    document.head.append(style);

    if (started === "glow-pulse") {
      // The engine resolves the loop, so the computed reading is the real claim: with
      // `base.css` in the document the reduce block has to take it back to `none`. This
      // branch is dead under today's jsdom and is what the test becomes when that changes.
      expect(getComputedStyle(dot).animationName).toBe("none");
    } else {
      // The fallback, and it is a claim about the same rule one level up: the reduce block
      // names a selector that *selects the dot*, which is what the browser would use. Read
      // through the CSSOM rather than the text, so a rule that parsed into nothing fails
      // here rather than passing as a string in a file.
      const stopping = rules()
        .filter((r) => r.media === "(prefers-reduced-motion: reduce)")
        .filter((r) => r.rule.style.getPropertyValue("animation") === "none")
        .flatMap((r) => r.rule.selectorText.split(",").map((s) => s.trim()))
        // `matches` throws on a selector this engine cannot parse, and `:focus-visible` is
        // the one in that list old engines refuse. A selector nothing can evaluate is not
        // the selector this test is about, so it is skipped rather than allowed to fail the
        // run for a reason unrelated to the claim.
        .filter((selector) => {
          try {
            return dot.matches(selector);
          } catch {
            return false;
          }
        });

      expect(
        stopping,
        `No selector in the reduced-motion block matches the dot inside a live pill, so ` +
          `the loop on it keeps running for somebody who asked for less motion. The pill ` +
          `carries data-live and the dot is a child of it: the block needs the descendant ` +
          `form, [data-live] *, and not only [data-live].`,
      ).toContain("[data-live] *");
    }

    style.remove();
  });

  it("every_live_state_stops_a_loop_on_a_child_as_well_as_on_the_element", () => {
    // The general form of the pill's case, over `design/live.ts`'s whole list rather than
    // over the one component that found it. Every state is written twice in the block, as
    // itself and as a descendant, and a state that lost its second form would take every
    // future loop on a child with it, silently, since the substring pairing the text scans
    // used to do would go on calling it stopped.
    const stopping = new Set(
      rules()
        .filter((r) => r.media === "(prefers-reduced-motion: reduce)")
        .filter((r) => r.rule.style.getPropertyValue("animation") === "none")
        .flatMap((r) => r.rule.selectorText.split(",").map((s) => s.trim())),
    );

    expect(
      [...LIVE_STATE_SELECTORS]
        .flatMap((state) => [state, `${state} *`])
        .filter((form) => !stopping.has(form)),
      `A live state is missing one of its two forms from the reduced-motion block, read ` +
        `through the CSSOM rather than out of the file.`,
    ).toEqual([]);
  });

  it("no_stylesheet_shouts_a_motion_declaration_the_setting_cannot_overrule", async () => {
    await mountApp();
    fillTheWorkspace();
    act(() => useWorkspace.setState({ pendingApprovals: [pendingRequest()] }));

    // The two assertions above check the sheet Tervin ships, and Tervin's is not the
    // only one in the document: the modules under test bring their own — xterm's
    // arrives with `TerminalPane`. `!important` beats a plain declaration whatever the
    // order the sheets loaded in, so the reduce block reaches those too; what it cannot
    // beat is another `!important`, where the outcome turns into a question of which
    // sheet came last. So the check is over every sheet the mounted workspace has, not
    // over Tervin's alone.
    const shouted: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      const walk = (list: CSSRuleList, media: string) => {
        for (const rule of Array.from(list)) {
          if (rule instanceof CSSMediaRule) walk(rule.cssRules, rule.media.mediaText);
          else if (rule instanceof CSSStyleRule) {
            if (media === "(prefers-reduced-motion: reduce)") continue;
            for (const property of MOTION) {
              if (rule.style.getPropertyPriority(property) === "important") {
                shouted.push(`${rule.selectorText} { ${property}: … !important }`);
              }
            }
          }
        }
      };
      walk(sheet.cssRules, "");
    }
    expect(shouted).toEqual([]);

    // And no element carries an `!important` motion declaration of its own, which is
    // the one declaration an author stylesheet cannot outrank. React's style objects
    // cannot express the flag — it assigns through the CSSOM, which drops it — so this
    // is a guard against a raw `style` attribute rather than a likely mistake, and it
    // costs one pass over a mounted workspace.
    const shouting: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("[style]"))) {
      for (const property of MOTION) {
        if (el.style.getPropertyPriority(property) === "important") {
          shouting.push(`${describeElement(el)} { ${property}: … !important }`);
        }
      }
    }
    expect(shouting).toEqual([]);
  });

  it("nothing_in_the_workspace_drives_motion_from_javascript", async () => {
    // The other way round the stylesheet: the Web Animations API answers to no media
    // query, so an element animated through it would keep moving with Reduce motion on.
    // jsdom implements no `animate`, which is why this defines one rather than spying
    // on it — a component calling it would throw here today, and this turns that into a
    // named failure instead of an unrelated crash.
    const animate = vi.fn(() => ({ cancel: () => {}, finish: () => {} }));
    Object.defineProperty(Element.prototype, "animate", {
      value: animate,
      configurable: true,
      writable: true,
    });

    await mountApp();
    fillTheWorkspace();
    act(() => useWorkspace.getState().setSurface("terminal"));
    act(() => useWorkspace.getState().setSurface("agents"));

    expect(animate).not.toHaveBeenCalled();
  });
});
