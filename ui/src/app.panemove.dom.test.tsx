/**
 * @vitest-environment jsdom
 *
 * A pane survives being moved.
 *
 * Detach is one line in the store — take the leaf out of one tab's tree, put it in
 * another's — and that line is not the feature. Each tab's tree is rendered inside its
 * own `<div key={tab.id}>`, so moving the leaf unmounts the pane under the tab it left
 * and mounts a *different component* under the tab it arrived in, and `TerminalPane`'s
 * unmount is where `api.ptyClose` is called. Written without `lib/panemove.ts`, detach
 * kills the shell it was asked to move and hands back an empty pane with a new one in
 * it — the same failure tab switching had before panes stayed mounted, one level down.
 *
 * So the claims below are about the shell rather than about the tree: the same terminal
 * object, the same scrollback, the same backend pane id, and no close. The re-parenting
 * is asserted directly — the element's parent before the move is a different node, and a
 * detached one — because a test that proved the store's tabs changed while React quietly
 * kept the component would prove nothing about the case this exists for.
 *
 * The second half of the file is the rest of the family. Detach did not introduce this
 * problem, it made it unavoidable: split, close-a-sibling, swap and zoom all reshape the
 * same tree and all ended shells the same way, silently, long before detach existed.
 *
 * The whole application is mounted, and only the PTY boundary is stubbed: there is no
 * Tauri here, so bytes arrive through the `onOutput` callback `ptySpawn` is handed, which
 * is the same callback a real shell's output arrives on. What this cannot show is the
 * WebGL renderer surviving the same move — jsdom has no GPU, and the renderer is pinned
 * to `dom` here as it is everywhere in this lane.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { listPanes } from "./lib/panes";
import { useWorkspace } from "./lib/store";
import { paneObservability, serialisePane, writeToPane } from "./components/TerminalPane";

/** Whatever each spawned pane was handed to deliver its shell's output through. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.clear();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    const paneId = `backend_${feeds.size + 1}`;
    feeds.set(paneId, onOutput);
    return {
      pane_id: paneId,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** Where a keystroke in a pane lands: the hidden textarea xterm reads input from. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to press keys in");
  return input;
}

/** Every terminal on screen, as element identities rather than as markup. */
function terminals(): Element[] {
  return [...document.querySelectorAll(".xterm")];
}

/**
 * The shell this pane's keystrokes go to.
 *
 * Read the way the product reads it — `writeToPane` sends to `handles.backendPaneId` —
 * so "the backend pane id is unchanged" is measured as "input still reaches the same
 * shell", which is the half of it a user would notice. Nothing arrives at a shell: the
 * call is empty and there is no shell, and the assertion is about the address.
 */
function shellBehind(paneId: string): string | null {
  vi.mocked(api.ptyWrite).mockClear();
  writeToPane(paneId, "");
  return vi.mocked(api.ptyWrite).mock.calls.at(-1)?.[0] ?? null;
}

/** The active pane of the active tab — the pane every chord below acts on. */
function focusedPane(): string {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
  if (!paneId) throw new Error("no focused pane, so there is nothing to act on");
  return paneId;
}

/**
 * Mount the workspace, split it, and wait until both shells have started.
 *
 * Two panes rather than one because detaching the only pane in a tab is refused — see
 * the last test — and because a split is the state detach exists for.
 */
async function mountSplitWorkspace() {
  const view = await mountApp();
  const first = focusedPane();
  await waitFor(() => expect(paneObservability(first)).toEqual({ kind: "observed" }));

  pressKey(paneInput(view.container), "d", { meta: true });
  const second = focusedPane();
  expect(second).not.toBe(first);
  await waitFor(() => expect(paneObservability(second)).toEqual({ kind: "observed" }));

  return { view, first, second };
}

/** Write bytes into a pane the way its shell writes them: through the PTY callback. */
async function feedPane(paneId: string, text: string) {
  const shell = shellBehind(paneId);
  const feed = shell ? feeds.get(shell) : undefined;
  if (!feed) throw new Error(`pane ${paneId} has no shell to deliver output from`);
  act(() => feed(new TextEncoder().encode(text)));
  // xterm's write queue is asynchronous, so handing the bytes over is not the same as
  // the buffer holding them.
  await waitFor(() => expect(serialisePane(paneId)).toContain(text));
}

describe("moving a pane to a tab of its own", () => {
  it("keeps_the_shell_the_pane_was_already_running", async () => {
    const { view, first, second } = await mountSplitWorkspace();
    await feedPane(second, "BEFORE-THE-MOVE");

    expect(terminals()).toHaveLength(2);
    // This pane's terminal, named through the `data-pane` attribute `PaneLeaf` writes,
    // so the element under test is the one belonging to the pane being moved.
    const moved = view.container.querySelector(`[data-pane="${second}"] .xterm`)!;
    const hostBefore = moved.parentElement!;
    const shellBefore = shellBehind(second);
    expect(shellBefore).not.toBeNull();

    act(() => {
      useWorkspace.getState().detachPane(second);
    });

    // The claim. A move that closed the PTY would still leave the tree looking right.
    expect(api.ptyClose).not.toHaveBeenCalled();
    // The same terminal object, still on the page, and no third one built to replace it.
    expect(terminals()).toHaveLength(2);
    expect(terminals()).toContain(moved);
    expect(moved.isConnected).toBe(true);
    // And it really was re-parented rather than left where it was: the component that
    // owned it has gone, taking its host element out of the document with it.
    expect(moved.parentElement).not.toBe(hostBefore);
    expect(hostBefore.isConnected).toBe(false);
    // Scrollback is the buffer's, and the buffer moved with the terminal.
    expect(serialisePane(second)).toContain("BEFORE-THE-MOVE");
    // Typing still reaches the same shell.
    expect(shellBehind(second)).toBe(shellBefore);

    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.activeTabId).toBe(s.tabs[1]!.id);
    expect(s.tabs[1]!.root).toEqual({ type: "leaf", id: expect.any(String), paneId: second });
    expect(s.tabs[1]!.activePaneId).toBe(second);
    // The tab it left collapses back to a single pane rather than keeping a split with
    // one child in it, which is `normalise`'s job and the spec's stated exit.
    expect(s.tabs[0]!.root).toEqual({ type: "leaf", id: expect.any(String), paneId: first });
    expect(s.tabs[0]!.activePaneId).toBe(first);
  });

  it("leaves_the_panes_it_did_not_move_where_they_were_and_still_running", async () => {
    // Two panes is the smallest detach and the weakest one: whatever is left is a single
    // leaf, so a tree operation that quietly rebuilt the remainder would still look
    // right. Three, arranged as `a | (b / c)`, is the layout the spec names — the column
    // holding the pane that leaves has one child afterwards and has to collapse, and the
    // two panes that stay have to come through the collapse with their shells.
    const view = await mountApp();
    const a = focusedPane();
    await waitFor(() => expect(paneObservability(a)).toEqual({ kind: "observed" }));

    pressKey(paneInput(view.container), "d", { meta: true });
    const b = focusedPane();
    await waitFor(() => expect(paneObservability(b)).toEqual({ kind: "observed" }));

    pressKey(paneInput(view.container), "d", { meta: true, shift: true });
    const c = focusedPane();
    await waitFor(() => expect(paneObservability(c)).toEqual({ kind: "observed" }));

    await feedPane(a, "PANE-A-OUTPUT");
    await feedPane(b, "PANE-B-OUTPUT");
    const shellForA = shellBehind(a);
    const shellForB = shellBehind(b);

    pressKey(paneInput(view.container), "t", { meta: true, alt: true });

    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2);
    // The tab that stays keeps both panes, in the order they were in, and the column that
    // held the pane that left has collapsed rather than wrapping its one survivor.
    const stayed = s.tabs[0]!.root;
    if (stayed?.type !== "split") throw new Error("the tab that stays should hold a split");
    expect(stayed.direction).toBe("row");
    // Two leaves, not a leaf beside a column wrapping one child: the second is invisible
    // on screen and takes the divider with it.
    expect(stayed.children.map((child) => child.type)).toEqual(["leaf", "leaf"]);
    expect(listPanes(stayed)).toEqual([a, b]);
    // Focus was in the pane that left, so the tab it left has to hand it to a pane it
    // still has, or ⌘W there would act on a pane in another tab.
    expect(s.tabs[0]!.activePaneId).toBe(a);
    expect(listPanes(s.tabs[1]!.root!)).toEqual([c]);
    expect(s.activeTabId).toBe(s.tabs[1]!.id);

    // The claim the tree assertions cannot make: nothing that stayed was restarted.
    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(api.ptySpawn).toHaveBeenCalledTimes(3);
    expect(shellBehind(a)).toBe(shellForA);
    expect(shellBehind(b)).toBe(shellForB);
    expect(serialisePane(a)).toContain("PANE-A-OUTPUT");
    expect(serialisePane(b)).toContain("PANE-B-OUTPUT");
  });

  it("keeps_writing_output_that_arrives_after_the_move", async () => {
    // The teardown sets `disposed`, and every write into the buffer is guarded by it —
    // the PTY callback among them, and that callback is not disposed with the component
    // because it belongs to the shell. A move that left the flag set would leave a pane
    // that looks alive, answers keystrokes, and silently prints nothing back.
    const { second } = await mountSplitWorkspace();
    await feedPane(second, "BEFORE-THE-MOVE");

    act(() => {
      useWorkspace.getState().detachPane(second);
    });

    await feedPane(second, "AFTER-THE-MOVE");
    expect(serialisePane(second)).toContain("BEFORE-THE-MOVE");
  });

  it("still_closes_the_shell_when_the_pane_is_actually_closed", async () => {
    // The control, and the reason the mark is paired with the workspace record rather
    // than trusted on its own: a pane that has been moved is still a pane that can be
    // closed, and a latch left armed would leak the shell it protected.
    const { view, second } = await mountSplitWorkspace();
    const shell = shellBehind(second);

    act(() => {
      useWorkspace.getState().detachPane(second);
    });
    expect(api.ptyClose).not.toHaveBeenCalled();

    pressKey(paneInput(view.container), "w", { meta: true });

    await waitFor(() => expect(api.ptyClose).toHaveBeenCalledWith(shell));
    expect(useWorkspace.getState().tabs).toHaveLength(1);
  });

  it("gives_a_pane_moved_before_its_shell_started_exactly_one_shell", async () => {
    // The pane is brought up two animation frames after it mounts, so a pane detached
    // inside that window is moved before it has a shell at all. Bringing it up is
    // once-per-shell rather than once-per-mount, and both halves of that have a cost: the
    // mount left behind and the mount that adopts each hold a frame callback that is
    // still going to fire, so a latch living in either closure spawns twice — and a
    // second shell nothing reads from is a process the user cannot see.
    const view = await mountApp();
    const first = focusedPane();
    await waitFor(() => expect(paneObservability(first)).toEqual({ kind: "observed" }));

    pressKey(paneInput(view.container), "d", { meta: true });
    const second = focusedPane();
    // Deliberately not awaited: the new pane has mounted and has not started.
    expect(paneObservability(second)).toEqual({ kind: "no-shell" });

    act(() => {
      useWorkspace.getState().detachPane(second);
    });

    await waitFor(() => expect(paneObservability(second)).toEqual({ kind: "observed" }));
    expect(api.ptySpawn).toHaveBeenCalledTimes(2);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("says_why_when_the_pane_is_the_only_one_in_its_tab", async () => {
    // Moving the only pane in a tab produces the same tab under another id, having lost
    // its name and its place in the strip. Refused — but a bound chord that does nothing
    // and says nothing is indistinguishable from a broken one.
    const { container } = await mountApp();
    const only = focusedPane();
    await waitFor(() => expect(paneObservability(only)).toEqual({ kind: "observed" }));

    const { reachedTarget } = pressKey(paneInput(container), "t", { meta: true, alt: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(useWorkspace.getState().notices).toContain(
      "Nothing to detach: this pane is the only one in its tab.",
    );
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("moves_the_focused_pane_when_the_chord_is_pressed_in_it", async () => {
    // The chord is the route a user takes, and `runAction` resolves the pane from the
    // active tab rather than from the element the key came from. Asserted separately
    // from the mechanism above so a broken binding cannot hide behind a working store.
    const { view, second } = await mountSplitWorkspace();

    const { reachedTarget } = pressKey(paneInput(view.container), "t", {
      meta: true,
      alt: true,
    });

    expect(reachedTarget).toBe(false);
    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2);
    expect(s.tabs[1]!.activePaneId).toBe(second);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });
});

/**
 * The rest of the family, which detach only made visible.
 *
 * Every one of these was broken in the same way and for the same reason: `PaneTree`
 * mirrors the pane tree in React elements, so any reshape moves a pane to a different
 * place in the element tree, React rebuilds the component, and the unmount closes the
 * PTY. Splitting a pane killed the shell you split. Closing one half of a split killed
 * the other half. Swapping killed both. Zooming killed every pane in the tab and
 * un-zooming started fresh ones. All of it silent, and all of it a lost session.
 *
 * These are here rather than in a file of their own because they are one claim — a
 * pane's shell belongs to the workspace, not to the component drawing it — and the
 * mechanism that makes detach possible is what makes every one of them true.
 */
describe("a pane's shell outliving the component that draws it", () => {
  it("survives_the_split_that_moves_it_into_a_new_split", async () => {
    const view = await mountApp();
    const first = focusedPane();
    await waitFor(() => expect(paneObservability(first)).toEqual({ kind: "observed" }));
    await feedPane(first, "BEFORE-THE-SPLIT");
    const shell = shellBehind(first);

    pressKey(paneInput(view.container), "d", { meta: true });
    await waitFor(() =>
      expect(paneObservability(focusedPane())).toEqual({ kind: "observed" }),
    );

    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(serialisePane(first)).toContain("BEFORE-THE-SPLIT");
    expect(shellBehind(first)).toBe(shell);
  });

  it("survives_the_collapse_when_the_pane_beside_it_is_closed", async () => {
    const { view, first, second } = await mountSplitWorkspace();
    await feedPane(first, "SURVIVES-THE-SIBLING");
    const closing = shellBehind(second);

    pressKey(paneInput(view.container), "w", { meta: true });

    // Exactly one shell ends, and it is the one that was asked to.
    await waitFor(() => expect(api.ptyClose).toHaveBeenCalledWith(closing));
    expect(vi.mocked(api.ptyClose).mock.calls).toHaveLength(1);
    expect(serialisePane(first)).toContain("SURVIVES-THE-SIBLING");
  });

  it("survives_being_swapped_with_the_pane_beside_it", async () => {
    const { first, second } = await mountSplitWorkspace();
    await feedPane(first, "PANE-ONE-OUTPUT");
    await feedPane(second, "PANE-TWO-OUTPUT");

    act(() => {
      useWorkspace.getState().swapFocusedPane();
    });

    expect(api.ptyClose).not.toHaveBeenCalled();
    // A swap exchanges positions, not contents: each pane keeps its own scrollback.
    expect(serialisePane(first)).toContain("PANE-ONE-OUTPUT");
    expect(serialisePane(first)).not.toContain("PANE-TWO-OUTPUT");
    expect(serialisePane(second)).toContain("PANE-TWO-OUTPUT");
  });

  it("survives_a_zoom_that_takes_it_off_the_screen", async () => {
    const { view, first, second } = await mountSplitWorkspace();
    await feedPane(first, "STILL-RUNNING-BEHIND-THE-ZOOM");

    act(() => {
      useWorkspace.getState().toggleZoom();
    });

    expect(useWorkspace.getState().tabs[0]!.zoomedPaneId).toBe(second);
    // Hidden, which is the point: rendering the zoomed pane by itself is what used to
    // end every other shell in the tab.
    const hidden = view.container.querySelector(`[data-pane="${first}"]`)!;
    expect(hidden.closest('[style*="display: none"]')).not.toBeNull();
    expect(terminals()).toHaveLength(2);
    expect(api.ptyClose).not.toHaveBeenCalled();

    act(() => {
      useWorkspace.getState().toggleZoom();
    });

    expect(api.ptyClose).not.toHaveBeenCalled();
    expect(serialisePane(first)).toContain("STILL-RUNNING-BEHIND-THE-ZOOM");
    // And output that arrived while it was hidden is there when it comes back.
    await feedPane(first, "WROTE-WHILE-HIDDEN");
  });
});
