/**
 * @vitest-environment jsdom
 *
 * Zone 1: the top command bar.
 *
 * The claims are all about the bar staying one shape and telling the truth in it: it is
 * 44px on every surface, the identity is one target rather than three, the route that
 * target used to carry is still reachable, the chip that asks for a decision is absent —
 * not present and empty — when nothing is asking, and the two controls that carry state
 * say which state they are in.
 *
 * The bar is measured through the real workspace rather than through a component
 * mounted on its own. "No surface changes its height" is a claim about what happens
 * when the surface changes, and only the shell can change one.
 *
 * ## What the height assertion proves, and what it does not
 *
 * jsdom does no layout and does not substitute `var()` into a property, so nothing here
 * can say the bar paints 44 device-independent pixels. What it can say is that the bar's
 * height is the chrome token and that the token is 44px, which is the pair that goes
 * wrong: a bar that stopped reading the token, or a token that moved. The stylesheet is
 * the real `base.css` read off disk and installed into the document — jsdom does resolve
 * a custom property declared in a `:root` block, so the number comes from the file the
 * app ships rather than from a copy written here. The painted pixel is a screenshot's
 * job, and spec 22 says so.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import type * as api from "../lib/api";
import { useWorkspace, type Surface, type ThreadView } from "../lib/store";

/**
 * The shipped stylesheet, found from the working directory.
 *
 * jsdom rewrites `import.meta.url` to a URL under the dev server, so a test file in this
 * lane cannot locate itself on disk the way the node-environment token tests do. Both
 * candidates are tried because vitest's root is `ui/` while the command is normally run
 * from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * A declared height, with the one indirection followed.
 *
 * `getComputedStyle(el).height` comes back as the literal `var(--topbar-h)` in jsdom;
 * the token itself resolves, so the chain is walked by hand rather than asserted as a
 * string, which would pass while the token said any number at all.
 *
 * A chain and not one hop, since the bar's height is `--topbar-h` is `--h-56`: the band
 * reads the rung rather than repeating its number, so a reader that stopped after one
 * substitution would come back holding a token name and compare it against a pixel value.
 * The bound is what stops a cycle in a stylesheet hanging the run, and a name that resolves
 * to nothing is returned as written so the assertion fails on the `var()` rather than on an
 * empty string.
 */
function declaredHeight(el: Element): string {
  let value = getComputedStyle(el).height;
  for (let depth = 0; depth < 8; depth++) {
    const token = /^var\((--[\w-]+)\)$/.exec(value);
    if (!token) break;
    const next = getComputedStyle(document.documentElement)
      .getPropertyValue(token[1]!)
      .trim();
    if (next === "") break;
    value = next;
  }
  return value;
}

function topBar(): HTMLElement {
  const bar = document.querySelector("header");
  if (!bar) throw new Error("the top bar is not on screen");
  return bar;
}

/**
 * The environment as the backend reports one.
 *
 * Written out in full rather than cast from `{ project_root }`: the palette the identity
 * button opens reads `environment.aliases.aliases`, which the backend always sends, and
 * a half-built fixture would fail there for a reason that has nothing to do with the bar.
 */
function environment(root: string): api.ShellEnvironment {
  return {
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
    project_root: root,
    home: "/Users/dev",
    notices: [],
    completion: null,
    supervisor: { kind: "window", socket: null, reason: "No daemon was asked for.", lost: null },
    version: "0.1.0",
  };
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

/** A repository with `changed` tracked files modified, on `branch`. */
function repo(branch: string, changed: number): api.RepoStatus {
  return {
    root: "/Users/dev/Projects/tervin",
    branch,
    head_sha: "3f2ad19",
    detached: false,
    upstream: `origin/${branch}`,
    ahead: 0,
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

/**
 * Every surface the bar switches between.
 *
 * `tasks` is deliberately not here. The surface still exists and still renders when
 * something sets it, but it is out of the dock, so the claim below — that exactly one
 * dock item is marked and it is the one on screen — has nothing to find for it. A
 * surface with no dock row is not an unmarked dock; it is a surface this list is not
 * about.
 */
const SURFACES: Surface[] = [
  "terminal",
  "plan",
  "agents",
  "review",
  "debug",
  "ledger",
  "history",
];

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is 15.8's question, not this one.
  setWindowWidth(1400);
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

describe("the top command bar", () => {
  it("measures 56px on every surface, and on none of them measures anything else", async () => {
    await mountApp();

    for (const surface of SURFACES) {
      act(() => useWorkspace.getState().setSurface(surface));
      expect({ surface, height: declaredHeight(topBar()) }).toEqual({
        surface,
        height: "56px",
      });
    }

    // Settings is a dialog over the surface rather than a sixth surface, and it is the
    // one control in the bar that changes appearance while it is open — the height is
    // asserted with it open because that is the change that could have moved it.
    act(() => useWorkspace.getState().setSettings(true));
    expect(declaredHeight(topBar())).toBe("56px");
  });

  it("leaves no waiting chip in the bar while nothing is waiting", async () => {
    const { queryByTestId, findByTestId } = await mountApp();

    // Absent, not present and empty, and not a greyed control: a chip that is always
    // there teaches the eye to stop reading it, which is the whole of its job.
    expect(queryByTestId("waiting-chip")).toBeNull();

    act(() =>
      useWorkspace.setState({ threads: { thr_waiting: waitingThread() } }),
    );

    const chip = await findByTestId("waiting-chip");
    // A count and a noun, derived from the Thread's state rather than stored beside it —
    // and the chord for where it takes you, which is the redesign's. `textContent`
    // includes the key cap because it is a `<kbd>` inside the button; the sentence is
    // still the whole of what the control says, and `waitingPhrase` is still the one
    // derivation the chip, the live region and the tooltip all read.
    expect(chip.textContent).toBe("1 agent waiting on you⌘2");

    act(() => useWorkspace.setState({ threads: {} }));
    await waitFor(() => expect(queryByTestId("waiting-chip")).toBeNull());
  });

  it("says how many agents are waiting when more than one is", async () => {
    const { findByTestId } = await mountApp();
    act(() =>
      useWorkspace.setState({
        threads: {
          a: waitingThread({ id: "a" }),
          b: waitingThread({ id: "b", state: "awaiting_input" }),
        },
      }),
    );
    expect((await findByTestId("waiting-chip")).textContent).toBe("2 agents waiting on you⌘2");
  });

  it("opens the palette from the identity button", async () => {
    const { findByTestId } = await mountApp();
    act(() =>
      useWorkspace.setState({
        environment: environment("/Users/dev/Projects/tervin"),
      }),
    );

    (await findByTestId("identity")).click();

    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

/**
 * Put the focused pane inside a directory, which the branch control now depends on.
 *
 * The bar draws git state only while the pane is somewhere the project's status
 * describes, so a test that says nothing about where the pane is is a test about the
 * absent case whether it meant to be or not.
 */
function panePointedAt(cwd: string): void {
  const state = useWorkspace.getState();
  const tab = state.tabs.find((x) => x.id === state.activeTabId);
  const paneId = tab?.activePaneId;
  if (!paneId) return;
  useWorkspace.setState({
    panes: { ...state.panes, [paneId]: { ...state.panes[paneId]!, cwd } },
  });
}

  it("names the project inside the git chip, where it cannot outlive what makes it true", async () => {
    const { findByTestId } = await mountApp();
    act(() => {
      useWorkspace.setState({
        environment: environment("/Users/dev/Projects/tervin"),
        gitStatus: repo("v1", 3),
      });
      panePointedAt("/Users/dev/Projects/tervin");
    });

    // **The project's name is back in the bar, and where it is now is the whole of why
    // that is not a revert.** It was beside the mark, drawn unconditionally, and was
    // asked to be only the logo twice — the second time because the tag held a project
    // the pane had left. So it went, and the identity became the mark alone.
    //
    // The redesign's lockup is the mark and the *application's* name, which cannot go
    // stale; the project's name is inside the repo chip, under `paneInProject`. That
    // guard is what the old placement lacked: the chip is drawn only while the focused
    // pane is inside the repository it describes, so the name is true exactly when the
    // branch beside it is — and the test below is the one that proves it, by walking the
    // pane out and finding the whole control gone.
    const identity = await findByTestId("identity");
    expect(identity.textContent).toContain("tervin");
    expect(identity.textContent, "the lockup names a project rather than the product").toBe(
      "tervin",
    );
    expect(identity.title).toContain("/Users/dev/Projects/tervin");

    // Git state is its own target, because the mark opens the palette and this opens
    // Review — different questions, so they cannot share a press.
    const branch = await findByTestId("identity-branch");
    expect(branch.textContent).toContain("tervin");
    expect(branch.textContent).toContain("v1");
    expect(branch.textContent).toContain("3");
  });

  it("draws no branch at all when the focused pane has left the repository", async () => {
    // `git_status` is confined to the project, so the status on hand describes a
    // repository the pane may have walked out of — `cd ~` and the bar went on naming a
    // branch over a shell in a directory git has never heard of. Saying nothing is the
    // answer rather than reaching outside the project to find out.
    //
    // This guard is now carrying the project's name as well as the branch, which is what
    // let the name come back into the bar at all: the chip goes, and both facts go with
    // it. A name outside this control would be the exact defect that removed it.
    const { findByTestId, queryByTestId } = await mountApp();
    act(() => {
      useWorkspace.setState({
        environment: environment("/Users/dev/Projects/tervin"),
        gitStatus: repo("v1", 3),
      });
      panePointedAt("/Users/dev/Projects/tervin");
    });
    expect(await findByTestId("identity-branch")).toBeTruthy();

    act(() => panePointedAt("/Users/dev"));

    expect(
      queryByTestId("identity-branch"),
      "the bar named a branch over a pane outside the repository it describes",
    ).toBeNull();
  });

  it("still reaches opening a different project, which was that button's old job", async () => {
    // The project button's click was the only call site of `chooseProject`, and the
    // function is module-local: deleting the button would have deleted the feature
    // without failing a type check, a reachability test or a lint.
    const { findByTestId, findByText } = await mountApp();

    (await findByTestId("identity")).click();

    const entry = await findByText("Open a different project");
    entry.click();

    // With no backend the directory dialog rejects, and the notice is the observable
    // end of a call that really happened — which is the half worth asserting. A row
    // wired to nothing would sit there silently instead.
    await waitFor(() => expect(useWorkspace.getState().notices.length).toBeGreaterThan(0));
  });

  it("marks exactly one surface in the dock, and marks the one on screen", async () => {
    // The dock, not the bar: the redesign moved the navigation to zone 4. This file is
    // about the command bar and this claim stayed here rather than moving with it,
    // because what it asserts is that `setSurface` and the drawn selection are one
    // answer — and that is a claim about the shell rather than about either zone.
    await mountApp();

    for (const surface of SURFACES) {
      act(() => useWorkspace.getState().setSurface(surface));
      const marked = Array.from(
        document.querySelectorAll<HTMLElement>('.dock-item[aria-selected="true"]'),
      );
      expect(marked).toHaveLength(1);
      expect(marked[0]!.textContent).toContain(
        surface === "terminal"
          ? "Terminal"
          : surface[0]!.toUpperCase() + surface.slice(1),
      );
    }
  });

  it("says on the Settings button that Settings is open", async () => {
    // It is not one of the nav labels, so the underline cannot say it. A control that
    // opens something and then looks exactly as it did is the failure spec 20.1 audits
    // for, one click earlier.
    const { findByTestId } = await mountApp();
    const settings = await findByTestId("settings-button");
    expect(settings.getAttribute("aria-pressed")).toBe("false");

    settings.click();

    expect(useWorkspace.getState().settingsOpen).toBe(true);
    await waitFor(() =>
      expect(
        document.querySelector('[data-testid="settings-button"]')!.getAttribute("aria-pressed"),
      ).toBe("true"),
    );
  });
});
