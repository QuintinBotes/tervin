/**
 * @vitest-environment jsdom
 *
 * The composer names the directory it is about to write in, before Send.
 *
 * This is spec 36's last guard and the only one that still works when every other
 * surface has been got wrong. The incident it comes from: the window said `tervin`, the
 * explorer said `~/Projects/tervin`, the pane footer said `…/quintinbotes/tervin-testbed`,
 * and the owner — reading the footer — started a Thread believing it was pointed at a
 * scratch repository. It edited the real one. Four surfaces disagreed and the one that
 * decided where an agent wrote was not the one being read.
 *
 * 36.1 to 36.5 made the surfaces agree. This file asserts the thing that holds even if
 * they are made to disagree again: one sentence, in the composer itself, naming the whole
 * path.
 *
 * **It used to say "in the last place the eye passes before the button", and the composer
 * is two rows now, so it does not.** The sentence is the line under the band the primary
 * sits in rather than the row above it. That wording was about the sentence being *in the
 * composer* rather than on the header, the rail or the pane footer — the four surfaces
 * that disagreed — and it still is: a 150px composer is one glance, and the sentence is
 * as adjacent to the button below it as it was above it. What has not moved is everything
 * this file actually measures: the path in full, on its own line so nothing elides it, and
 * derived from the expression the send reads.
 *
 * What is asserted here is deliberately more than "a line is present":
 *
 * - **In full.** The header's `abbreviatePath` is exercised beside it, because the
 *   header was on screen for the whole incident. Two checkouts of one project abbreviate
 *   to the same thing, and that is what made the header worthless as a check.
 * - **The same directory the send will use.** The last case starts a Thread and compares
 *   what `thread_start` was handed against what the sentence said a moment earlier. A
 *   sentence derived from its own expression can drift from the call; this is what would
 *   fail if it did.
 * - **The runtime's answer once there is one.** A running Thread's directory is the one
 *   that decides what every path in that session means, and it is not the window's.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane, type ThreadView } from "../../lib/store";
import { leaf } from "../../lib/panes";
import { Composer } from "./Composer";
import { abbreviatePath } from "./useComposer";

/** The composer as a user meets it: focused, which opens it from its one resting line. */
function openComposer(): ReturnType<typeof render> {
  const view = render(<Composer />);
  fireEvent.focus(view.getByTestId("composer-box"));
  return view;
}

/** The project the window was launched in — the real repository, in the incident. */
const PROJECT = "/Users/agent/Projects/tervin";
/** The scratch checkout the owner believed they were in. */
const SCRATCH = "/Users/agent/Projects/tervin-testbed";
/**
 * A directory deep inside the scratch checkout.
 *
 * Long enough that `abbreviatePath` elides it, which is the point: what the header draws
 * for this is `…/crates/block-engine/src`, a line that names no project at all and reads
 * identically under both checkouts above.
 */
const DEEP = "/Users/agent/Projects/tervin-testbed/crates/block-engine/src";
/** Where a Thread with a worktree of its own actually works. */
const WORKTREE = "/Users/agent/Library/Application Support/tervin/worktrees/thr_9c2f";

const FOCUSED = "pane_focused";

/** A pane as the store holds one, carrying only what these claims turn on. */
function pane(cwd: string): Pane {
  return {
    id: FOCUSED,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/** A window with one focused pane sitting in `cwd`, and a project root somewhere else. */
function workspace(cwd: string): void {
  useWorkspace.setState({
    tabs: [
      {
        id: "tab_1",
        title: "Shell",
        titlePinned: false,
        root: leaf(FOCUSED),
        activePaneId: FOCUSED,
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab_1",
    panes: { [FOCUSED]: pane(cwd) },
    followedCwd: cwd,
    environment: { project_root: PROJECT } as unknown as api.ShellEnvironment,
  });
}

/**
 * A session that will take another prompt, reporting the directory it works in.
 *
 * `accepts_input` rather than `running`, because that is the question the composer asks
 * to decide between `thread_send` and `thread_start` — and therefore the question the
 * sentence has to be derived from as well.
 */
function runningThread(reportedCwd: string | null): ThreadView {
  return {
    id: "thr_9c2f",
    profileId: "p_claude",
    runtimeId: "claude",
    title: "rename the parser",
    state: "awaiting_input",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: {
      thread_id: "thr_9c2f",
      profile_id: "p_claude",
      runtime_id: "claude",
      running: true,
      accepts_input: true,
      turn_active: false,
      metadata: reportedCwd ? { cwd: reportedCwd } : {},
      diagnostics: [],
    } as unknown as api.ThreadInfo,
  } as unknown as ThreadView;
}

beforeAll(() => {
  // jsdom implements neither, and the timeline calls both to stay pinned to its newest
  // row. Real browsers and the WebView Tervin ships have them.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    environment: null,
    followedCwd: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

/** What the composer says it is about to do, as one string. */
function destination(get: (id: string) => HTMLElement): string {
  return get("composer-destination").textContent ?? "";
}

describe("the composer, before anything has been sent", () => {
  it("states the directory the first Thread will be started in", () => {
    const start = vi.spyOn(api, "threadStart");
    workspace(SCRATCH);

    const { getByTestId } = openComposer();

    // No Thread, nothing typed, nothing sent — and the directory is already on screen.
    // Said after the fact, in the header of a Thread that is already editing, it is not
    // a guard; it is a record of what went wrong.
    expect(getByTestId("composer-send").textContent).toBe("Start Thread");
    expect(start).not.toHaveBeenCalled();
    expect(destination(getByTestId)).toContain(SCRATCH);
  });

  it("does not start a Thread in a remote pane's directory, which is on the other machine", () => {
    workspace(SCRATCH);
    useWorkspace.setState((s) => ({
      panes: { [FOCUSED]: { ...s.panes[FOCUSED]!, remote: true } },
    }));
    const { getByTestId } = openComposer();
    expect(destination(getByTestId)).toContain(PROJECT);
    expect(destination(getByTestId)).not.toContain(SCRATCH);
  });

  it("names the path in full, where the header abbreviates away which checkout it is", () => {
    workspace(DEEP);

    const { getByTestId } = openComposer();

    const said = destination(getByTestId);
    expect(said).toContain(DEEP);
    // The two things an abbreviation does to a path, and both are refused here: the tilde
    // drops the account, and the ellipsis drops everything above the last segments.
    expect(said).not.toContain("~");
    expect(said).not.toContain("…");

    // The abbreviation the same directory gets in a header, which is what this sentence
    // is refusing to be. `abbreviatePath` is not being called wrong: it is what a header
    // column has room for. The point is that its answer is the same line under `tervin`
    // and under `tervin-testbed`, which is exactly the check the owner made and the
    // reason it did not catch anything.
    expect(abbreviatePath(DEEP)).not.toContain("tervin-testbed");
    expect(said).not.toBe(abbreviatePath(DEEP));
  });

  it("follows the focused pane into another checkout", async () => {
    // `null` is the ordinary answer from the host's walk — the cwd is inside the project
    // already open, or the walk refused to move the root — so nothing else on screen
    // moves and this is a claim about the composer alone.
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(null);
    workspace(PROJECT);

    const { getByTestId } = openComposer();
    expect(destination(getByTestId)).toContain(PROJECT);

    // The real store action the `pane://cwd` listener calls when a shell reports a `cd`.
    await act(async () => {
      useWorkspace.getState().setPaneCwd(FOCUSED, SCRATCH);
    });

    const said = destination(getByTestId);
    expect(said).toContain(SCRATCH);
    // Not merely "the new path is present": with the one directory it should name taken
    // out, no other path is left in the line. The old one being appended rather than
    // replaced is a real shape for this to fail in, and `/Users/agent/Projects/tervin`
    // is a prefix of the scratch checkout, so a plain absence check would pass on both.
    expect(said.replace(SCRATCH, "")).not.toContain("/Users/agent");
  });

  it("says the edits land in the directory itself when the project tree is shared", () => {
    workspace(SCRATCH);

    const { getByTestId, getByLabelText } = openComposer();
    fireEvent.click(getByLabelText("Share the project directory"));

    // `placementNote`'s shared sentence — "Editing the project directory directly" —
    // names no directory at all, and that was the half of the finding that made the
    // existing warning worthless. Here the warning and the path are one sentence.
    const said = destination(getByTestId);
    expect(said).toContain(SCRATCH);
    expect(said).toContain("edits that directory itself");
  });

  it("names the project root as the destination it cannot yet resolve, rather than going blank", () => {
    // Before the environment read comes back there is no pane directory and no root to
    // name. `thread_start` with no cwd is not a Thread with no cwd — the host uses its
    // own project root — so the state that is unknown is which directory that is.
    const { getByTestId } = openComposer();

    const said = destination(getByTestId);
    expect(said).toContain("the project root");
    expect(said).toContain("has not read which directory that is yet");
  });

  it("says nothing about a Thread's directory on the terminal route", () => {
    workspace(SCRATCH);

    const { container, queryByTestId } = openComposer();
    expect(queryByTestId("composer-destination")).not.toBeNull();

    // The pair is a Glow `Segmented`, so an option is found by the name a reader sees.
    fireEvent.click(
      [
        ...container.querySelectorAll<HTMLElement>('[data-testid="composer-route"] button'),
      ].find((option) => option.textContent === "Terminal")!,
    );

    // A fill writes into the focused pane and starts no Thread. A directory sentence
    // about an agent, beside a button that reaches no agent, is the fake parity
    // DESIGN.md rejects — and the pane's own footer says where a fill lands.
    expect(queryByTestId("composer-destination")).toBeNull();
  });
});

describe("the composer, once a Thread is running", () => {
  it("names the directory the runtime reports rather than the one the window is in", () => {
    workspace(SCRATCH);
    useWorkspace.setState({
      activeThreadId: "thr_9c2f",
      threads: { thr_9c2f: runningThread(WORKTREE) },
    });

    const { getByTestId } = openComposer();

    // The next prompt goes to a session already working somewhere, and where that is
    // was decided when it started. The window has moved since — this is exactly the
    // state 36.5 puts a line on the rail for — and the composer must not offer the
    // window's directory as though the turn were about to use it.
    const said = destination(getByTestId);
    expect(said).toContain(WORKTREE);
    expect(said).not.toContain(SCRATCH);
  });

  it("says the runtime reported no directory rather than falling back to the window's", () => {
    workspace(SCRATCH);
    useWorkspace.setState({
      activeThreadId: "thr_9c2f",
      threads: { thr_9c2f: runningThread(null) },
    });

    const { getByTestId } = openComposer();

    // An absence stated is correct; an absence filled in with the nearest plausible
    // directory is the defect this whole spec is about. The window's directory would
    // be a claim about a session that has said nothing.
    const said = destination(getByTestId);
    expect(said).toContain("has not reported which directory it is working in");
    expect(said).not.toContain(SCRATCH);
  });
});

describe("the sentence and the call it describes", () => {
  it("starts the Thread in the directory it named a moment earlier", async () => {
    const start = vi.spyOn(api, "threadStart").mockResolvedValue({
      thread_id: "thr_new",
      profile_id: null,
      runtime_id: "claude",
      capabilities: null,
      permissions: null,
      placement: null,
      attachment_notices: [],
    } as unknown as api.ThreadStartResponse);
    // `refreshThreadInfo` runs straight after the start and has no host to ask.
    vi.spyOn(api, "threadInfo").mockRejectedValue(new Error("no host in a DOM test"));
    workspace(DEEP);

    const { getByTestId } = openComposer();
    const said = destination(getByTestId);

    fireEvent.change(getByTestId("composer-box"), { target: { value: "rename the parser" } });
    await act(async () => {
      fireEvent.click(getByTestId("composer-send"));
    });

    // The whole reason the sentence is derived from the same expression `send` reads.
    // Two derivations of "where does this go" is how a composer comes to promise one
    // directory and hand the runtime another, and nothing on screen would say so.
    const sent = start.mock.calls[0]?.[0] as { cwd: string | null };
    expect(sent.cwd).toBe(DEEP);
    expect(said).toContain(sent.cwd);
  });
});
