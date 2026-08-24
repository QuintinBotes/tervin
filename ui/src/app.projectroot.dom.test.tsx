/**
 * @vitest-environment jsdom
 *
 * Slice 36.4 — one answer to "which project am I in", read from every surface at once.
 *
 * The finding this file pins down was four surfaces disagreeing and the wrong one
 * deciding where an agent writes. The pane footer read `…/tervin-testbed`, everything
 * else read a `project_root` resolved once at startup, and a Thread launched from that
 * window edited `~/Projects/tervin` while its header said it was editing the project
 * directly. The owner believed they were pointed at a scratch repository.
 *
 * So the assertions are deliberately made together, in one window, after one `cd`.
 * Each surface has its own test elsewhere — the store's follow logic in
 * `store.projectroot`, the adoption path in `app.link`, the rail's slots in
 * `statusrail` — and every one of those passed while the bug was shipping, because the
 * defect was never inside a surface. It was between them, and a test that checks one
 * surface and stops is a test that stays green through exactly this bug.
 *
 * `follow_project_root` is the host's own walk and is asserted against real repositories
 * on disk in `crates/tervin-app/tests/project_root_follows.rs`. What is mocked here is
 * the IPC boundary and only that: the answer this window is given, which is what every
 * surface in it then has to agree about.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "./lib/store";

/** The project the window opened in. */
const PROJECT = "/Users/dev/Projects/tervin";
/** A second repository, and the directory inside it a pane `cd`s to. */
const TESTBED = "/Users/dev/Projects/tervin-testbed";
const TESTBED_CWD = `${TESTBED}/crates/parser`;
/** Where a Thread started before any of this, and goes on writing after it. */
const THREAD_CWD = `${PROJECT}/crates/block-engine`;

/** Every listing the explorer was given, in order, by the path it asked about. */
let listed: (string | null)[];
/** Every directory the window asked the host to resolve a project for. */
let followed: string[];

/**
 * The host, answering the way it does about two checkouts side by side.
 *
 * `followProjectRoot` returns the enclosing repository for a directory inside the
 * testbed and `null` for a directory inside the project already open — which is the
 * host's real answer for the second case rather than a convenience: `follow_project`
 * refuses to report a move that did not happen, and most `cd`s do not move the root.
 */
function backend(): void {
  listed = [];
  followed = [];

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));

  vi.spyOn(api, "environment").mockResolvedValue({
    shell: "zsh",
    project_root: PROJECT,
    notices: [],
  } as unknown as api.ShellEnvironment);
  vi.spyOn(api, "gitStatus").mockResolvedValue(null);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "workspaceDir").mockResolvedValue({
    present: false,
    entries: [],
    problems: [],
  } as unknown as api.WorkspaceDirectory);

  // The explorer reads the root's children by asking for `null`: the host resolves that
  // against the project root *it* holds, which `follow_project_root` has already moved
  // by the time it answers. So the listing is re-asked rather than re-rooted here, and
  // what the test can see is that it was asked again at all.
  vi.spyOn(api, "fsListDir").mockImplementation(async (path) => {
    listed.push(path);
    return [];
  });

  vi.spyOn(api, "followProjectRoot").mockImplementation(async (cwd: string) => {
    followed.push(cwd);
    if (cwd === TESTBED || cwd.startsWith(`${TESTBED}/`)) return TESTBED;
    return null;
  });

  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {},
    profiles_path: "/tmp/agents.toml",
    mcp_path: "/tmp/mcp.json",
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({ discovered: [], import_candidates: [] });
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
}

/**
 * Let the chain a reported directory starts finish.
 *
 * `setPaneCwd` starts `followFocusedPane`, which is a round trip to the host and then
 * `adoptProject`'s three more. Polled rather than slept against for the reason the
 * harness gives: a deadline, not an expected duration.
 */
async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** The pane the window is looking at, which is the one that decides the root. */
function focusedPaneId(): string {
  const s = useWorkspace.getState();
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId;
  if (!paneId) throw new Error("the window came up with no focused pane");
  return paneId;
}

/** Report a directory from the focused pane, the way `pane://cwd` does. */
async function reportCwd(cwd: string): Promise<void> {
  await act(async () => {
    useWorkspace.getState().setPaneCwd(focusedPaneId(), cwd);
  });
  await settle();
}

/**
 * A Thread the window is looking at, with a live process and a directory of its own.
 *
 * `info.running` and `info.metadata.cwd` are the two fields this claim turns on: the
 * first is the registry's answer to "is there something still writing", and the second is
 * the runtime's own answer to "where" — which is the field the header draws and the one
 * the rail's sentence has to agree with. Written into the store rather than started
 * through the composer, because what is under test is a root moving *under* a session
 * that already exists.
 */
function threadIsRunningIn(cwd: string): void {
  useWorkspace.setState({
    threads: {
      thr_live: {
        id: "thr_live",
        profileId: "p1",
        runtimeId: "claude-code",
        title: "rename the parser",
        state: "editing",
        events: [],
        capabilities: null,
        permissions: null,
        paneId: null,
        info: {
          thread_id: "thr_live",
          profile_id: "p1",
          runtime_id: "claude-code",
          running: true,
          accepts_input: true,
          turn_active: true,
          metadata: { cwd, tools: [], mcp_servers: [], modes: [] },
          diagnostics: [],
        } as unknown as api.ThreadInfo,
      } as unknown as ThreadView,
    },
    activeThreadId: "thr_live",
  });
}

function el(testid: string): HTMLElement {
  const found = document.querySelector(`[data-testid="${testid}"]`);
  if (!found) throw new Error(`${testid} is not on screen`);
  return found as HTMLElement;
}

beforeAll(() => {
  installBrowserGaps();
  // jsdom has no layout, so it implements neither. The Thread timeline pins itself to
  // its newest row on every change, which is the first thing the composer's surface does.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  useWorkspace.setState({
    // The explorer is off by default and is one of the four surfaces under test.
    appearance: { ...DEFAULT_APPEARANCE, explorerVisible: true },
    // Where the *next* Thread was told to run, if anything had said. Null is the state
    // this is about: with nothing chosen, the pane decides.
    activeCwd: null,
    followedCwd: null,
    // The rail's memo of a sentence it is carrying about a running Thread. Left behind by
    // one case it would be withdrawn in the next one, from a move that case never made.
    rootMoveNotice: null,
    // Zustand's store outlives a test, so a Thread one case leaves running would decide
    // what the next case's move is allowed to say.
    threads: {},
    activeThreadId: null,
  });
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a cd that leaves the project", () => {
  it("moves_the_tag_the_explorer_the_next_thread_and_the_rail_together", async () => {
    await mountApp();
    await settle();
    const listedBefore = listed.length;

    // The pane the user is typing in reports a directory in a second checkout. Nothing
    // was pressed: this is the whole of the interaction that used to leave four surfaces
    // describing two different repositories.
    await reportCwd(TESTBED_CWD);

    expect(followed).toContain(TESTBED_CWD);

    // 1. The tag in zone 1, which is the one the owner read as "which project is open".
    // Its face is shortened and its tooltip is not, so both are asserted: a face that
    // moved while the tooltip stayed is the same disagreement one control deep.
    // The whole of the face, not a substring of it: `tervin` is a prefix of
    // `tervin-testbed`, so a containment check here would go on passing for a
    // tag that had not moved at all.
    // The project's name rather than a shortened path: at the tag's 170px cap
    // `…/quintinbotes/tervin-testbed` truncated again and elided the one part that
    // identifies the checkout. The full path is still the first line of the title,
    // asserted below.
    expect(el("identity").textContent).toBe("tervin-testbed");
    expect(el("identity").title.split("\n")[0]).toBe(TESTBED);

    // 2. The explorer, which lists whatever the host now calls the project root. The
    // listing has to be *re-asked*: a tree that kept the old children would be drawing
    // the previous repository under the new repository's name.
    expect(listed.length).toBeGreaterThan(listedBefore);
    expect(listed[listed.length - 1]).toBeNull();
    expect(el("explorer-root").textContent).toBe("tervin-testbed");
    expect(el("explorer-root").title).toBe(TESTBED);

    // 3. Where the next Thread would write — the claim the finding was actually about,
    // and the reason a wrong root is a safety failure rather than a cosmetic one. Driven
    // through the composer rather than read off a derivation, because `thread_start`'s
    // argument is what decides which files an agent edits.
    const start = vi.spyOn(api, "threadStart").mockResolvedValue({
      thread_id: "thr_new",
      profile_id: "p1",
      runtime_id: "claude-code",
      placement: { kind: "shared", reason: null },
      attachment_notices: [],
    } as unknown as api.ThreadStartResponse);
    await act(async () => {
      useWorkspace.getState().setSurface("agents");
    });
    const composer = el("thread-composer") as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "rename the parser" } });
    await act(async () => {
      fireEvent.click(el("thread-send"));
    });
    await settle();
    expect(start).toHaveBeenCalledTimes(1);
    // The pane's own directory, not the root it resolved to: `@path` completion in the
    // composer resolves against the pane, so a Thread started one directory up could be
    // handed a path that completed to one file and means another.
    expect(start.mock.calls[0]![0].cwd).toBe(TESTBED_CWD);

    // 4. The rail, which is the surface that says something *different* from the other
    // three and has to stay legible as a different fact. The pane is below the root, so
    // the line is drawn from the root's own name down and the tooltip carries the
    // absolute path and the relationship in words.
    expect(el("rail-shell").textContent).toBe("zsh · tervin-testbed/crates/parser");
    expect(el("rail-shell").title).toBe(`${TESTBED_CWD}\nInside the project root ${TESTBED}.`);
  });

  it("leaves_the_tag_where_it_is_when_the_cd_stays_inside_the_project", async () => {
    // The other half of the decision, and the one that keeps it usable: resolving to the
    // enclosing repository means `cd ui/src` moves the pane and nothing else. A window
    // that re-rooted here would redefine the project on every step deeper into it — the
    // exact risk the owner named when taking the decision.
    await mountApp();
    await settle();
    const listedBefore = listed.length;

    await reportCwd(`${PROJECT}/ui/src`);

    // Asked, and answered "nothing moved". The host is the one refusing, which is why
    // the question is still put: the window does not decide containment for itself.
    expect(followed).toContain(`${PROJECT}/ui/src`);
    // Exact, for the reason the first case gives one way round: this one has to fail if
    // the tag followed the pane into a directory that is inside the project already open.
    expect(el("identity").textContent).toBe("tervin");
    expect(el("identity").title.split("\n")[0]).toBe(PROJECT);
    expect(el("explorer-root").textContent).toBe("tervin");
    // Nothing to re-read: the project did not change, and a listing re-asked here would
    // be the tree resetting itself under someone browsing it on every `cd`. The count
    // before is asserted too, or this passes just as well against an explorer that never
    // mounted and never asked about anything.
    expect(listedBefore).toBeGreaterThan(0);
    expect(listed.length).toBe(listedBefore);

    // And the rail says where the pane actually is, named under the project it is inside
    // — which is the sentence that stops this line reading as a second project.
    expect(el("rail-shell").textContent).toBe("zsh · tervin/ui/src");
    expect(el("rail-shell").title).toBe(`${PROJECT}/ui/src\nInside the project root ${PROJECT}.`);
  });
});

describe("a root that moves under a running Thread", () => {
  /** The rail as it is drawn, one string per row, which is what a reader actually gets. */
  function railNotices(): string[] {
    const rail = document.querySelector('[data-testid="notice-rail"]');
    if (!rail) throw new Error("the notice rail is not mounted");
    return [...rail.querySelectorAll('[data-testid="notice"]')].map(
      // The row carries a dot and a Dismiss button either side of the sentence, so the
      // sentence is read off the span that holds it rather than off the row.
      (row) => row.querySelector("span.grow")?.textContent ?? "",
    );
  }

  /** Put the Agents surface on screen, which is where the Thread's own header is. */
  async function watchTheThread(): Promise<void> {
    await act(async () => {
      threadIsRunningIn(THREAD_CWD);
      useWorkspace.getState().setSurface("agents");
    });
  }

  it("says_which_directory_the_running_thread_keeps_and_which_the_next_one_starts_in", async () => {
    await mountApp();
    await settle();
    await watchTheThread();
    // Whatever startup left on the rail. The claim is about what the *move* adds, so the
    // count is taken against this rather than against zero — a case that asserted an
    // empty rail would be asserting the fixture's backend as much as the behaviour.
    const before = railNotices();

    await reportCwd(TESTBED_CWD);

    // The root moved, which is the precondition and not the claim.
    expect(useWorkspace.getState().environment?.project_root).toBe(TESTBED);

    const added = railNotices().filter((n) => !before.includes(n));
    // Exactly one. A `cd` that produced two lines about one move would be the rail doing
    // to the reader what four disagreeing surfaces did to the owner.
    expect(added).toHaveLength(1);
    const [notice] = added;
    // Both directories, absolute, in the one line: the split is the whole point, and a
    // sentence naming only the new root leaves the reader to work out that their agent
    // is not in it. Absolute rather than shortened, because `…/crates/parser` names no
    // project and reads identically under a second checkout.
    expect(notice).toContain(THREAD_CWD);
    expect(notice).toContain(TESTBED);
    expect(notice).toContain("keeps that directory");
    expect(notice).toContain("the next Thread started");

    // And the header has not followed the window. This is the assertion the sentence is
    // only worth making if it holds: the Thread goes on writing where it started, so the
    // one surface naming that directory has to keep naming it.
    expect(el("thread-header-cwd").title).toBe(THREAD_CWD);
    expect(el("thread-header-cwd").title).not.toBe(TESTBED);
  });

  it("says_nothing_when_no_thread_is_running", async () => {
    await mountApp();
    await settle();
    await act(async () => {
      useWorkspace.getState().setSurface("agents");
    });
    const before = railNotices();

    await reportCwd(TESTBED_CWD);

    expect(useWorkspace.getState().environment?.project_root).toBe(TESTBED);
    // With nothing running, the move is exactly what the tag, the explorer and the status
    // rail already show, and a line for it would be the app narrating its own
    // correctness — which is how a rail stops being read before the line that matters.
    expect(railNotices().filter((n) => !before.includes(n))).toHaveLength(0);
    expect(useWorkspace.getState().rootMoveNotice).toBeNull();
  });
});
