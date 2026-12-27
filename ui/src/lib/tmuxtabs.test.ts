/**
 * @vitest-environment jsdom
 *
 * The window's half of a followed tmux session (#967).
 *
 * That tmux sends these payloads and obeys these acts is `tervin-app/tests/tmux_follow.rs`, against
 * a real one. What is held here is what the window draws, and which act each gesture is.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { paneIsMoving } from "./panemove";
import { listPanes, paneRects, type PaneNode } from "./panes";
import { useWorkspace, type Pane } from "./store";
import { endPane, endTab, newTmuxTab } from "./tmuxtabs";

const get = useWorkspace.getState;

type Windows = Record<string, { layout: api.TmuxCcNode; zoomed?: string }>;
const leaf = (n: number): api.TmuxCcNode => ({ type: "leaf", paneId: `pane_${n}` });
const row = (sizes: number[], ...children: api.TmuxCcNode[]): api.TmuxCcNode => ({
  type: "split",
  direction: "row",
  children,
  sizes,
});

/** A session as the backend says it. Pane N is tmux's %N; the first window is the active one. */
function session(windows: Windows, connectionId = "cc_1"): api.TmuxCcAttached {
  const ids = (node: api.TmuxCcNode): string[] =>
    node.type === "leaf" ? [node.paneId] : node.children.flatMap(ids);
  return {
    connectionId,
    session: "work",
    windows: Object.entries(windows).map(([id, window], i) => ({
      id,
      name: `w${id}`,
      active: i === 0,
      ...window,
    })),
    panes: Object.entries(windows).flatMap(([window, { layout }]) =>
      ids(layout).map((paneId, i) => ({
        paneId,
        tmuxId: paneId.replace("pane_", "%"),
        window,
        active: i === 0,
        width: 80,
        height: 24,
        left: 0,
        top: 0,
        path: "/tmp",
      })),
    ),
  };
}

const tell = (windows: Windows, connectionId?: string) =>
  get().handleTmuxCcEvent({ kind: "arranged", ...session(windows, connectionId) });
const tab = (window: string) => get().tabs.find((one) => one.tmuxCc?.window === window)!;
const shell = (id: string): Pane => ({
  id,
  title: "Shell",
  cwd: "/tmp",
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});

const spy = () => vi.spyOn(api, "tmuxCcRun").mockResolvedValue(null);
let run: ReturnType<typeof spy>;

beforeEach(() => {
  run = spy();
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    tmuxConnections: {},
    notices: [],
    broadcast: null,
  });
});

describe("what tmux does is drawn", () => {
  it("a_new_window_is_a_tab_after_the_sessions_last_and_does_not_take_the_screen", () => {
    get().attachTmuxAsTabs(session({ "@0": { layout: leaf(0) } }));
    get().addPane(shell("local"), get().addTab());
    get().setActiveTab(tab("@0").id);
    tell({ "@0": { layout: leaf(0) }, "@1": { layout: leaf(1) } });
    expect(get().tabs.map((one) => one.tmuxCc?.window)).toEqual(["@0", "@1", undefined]);
    expect(get().activeTabId).toBe(tab("@0").id);
    tell({ "@0": { layout: leaf(0) } });
    expect(tab("@1")).toBeUndefined();
    expect(Object.keys(get().panes).sort()).toEqual(["local", "pane_0"]);
  });

  it("a_split_has_tmuxs_own_nesting_and_shares_and_a_resize_remounts_nothing", () => {
    const column = (a: number, b: number): api.TmuxCcNode => ({
      type: "split",
      direction: "column",
      children: [leaf(1), leaf(2)],
      sizes: [a, b],
    });
    get().attachTmuxAsTabs(session({ "@0": { layout: leaf(0) } }));
    tell({ "@0": { layout: row([60, 20], leaf(0), column(15, 5)) } });
    // The pane that was there moves into a split, so its terminal is carried across.
    expect(paneIsMoving("pane_0")).toBe(true);
    const rects = paneRects(tab("@0").root!);
    expect(rects.map((r) => [r.paneId, r.w, r.h])).toEqual([
      ["pane_0", 0.75, 1],
      ["pane_1", 0.25, 0.75],
      ["pane_2", 0.25, 0.25],
    ]);

    const ids = (node: PaneNode): string[] =>
      node.type === "leaf" ? [node.id] : [node.id, ...node.children.flatMap(ids)];
    const before = ids(tab("@0").root!);
    get().setActivePane("pane_2");
    tell({ "@0": { layout: row([20, 60], leaf(0), column(5, 15)) } });
    expect(ids(tab("@0").root!)).toEqual(before);
    expect(paneRects(tab("@0").root!)[0]!.w).toBe(0.25);
    expect(tab("@0").activePaneId).toBe("pane_2");
  });

  it("a_pane_moved_to_a_window_of_its_own_keeps_its_record", () => {
    get().attachTmuxAsTabs(session({ "@0": { layout: row([1, 1], leaf(0), leaf(1)) } }));
    const was = get().panes["pane_1"];
    tell({ "@0": { layout: leaf(0) }, "@1": { layout: leaf(1) } });
    expect(get().panes["pane_1"]).toBe(was);
    expect(listPanes(tab("@1").root!)).toEqual(["pane_1"]);
  });

  it("what_was_said_before_the_tabs_were_drawn_is_what_is_drawn_and_no_other_window_draws_it", () => {
    tell({ "@0": { layout: leaf(0) }, "@1": { layout: leaf(1) } }, "cc_early");
    expect(get().tabs).toEqual([]);
    get().attachTmuxAsTabs(session({ "@0": { layout: leaf(0) } }, "cc_early"), "box");
    expect(get().tabs).toHaveLength(2);
    expect(get().tmuxConnections["cc_early"]).toEqual({ session: "work", host: "box" });
    expect(get().panes["pane_1"]).toMatchObject({ remote: true, sshProfile: "box" });
  });
});

describe("what is pressed runs in tmux", () => {
  const two = { "@0": { layout: row([1, 1], leaf(0), leaf(1)) } };

  it("a_split_and_a_new_tab_are_tmuxs_and_the_window_goes_to_the_pane_it_asked_for", async () => {
    get().attachTmuxAsTabs(session({ "@0": { layout: leaf(0) } }));
    run.mockResolvedValue("%1");
    get().splitFocusedPane("row", shell("never"));
    expect(run).toHaveBeenLastCalledWith("pane_0", { do: "splitRight" });
    await vi.waitFor(() => expect(run.mock.settledResults).toHaveLength(1));
    tell(two);
    await vi.waitFor(() => expect(tab("@0").activePaneId).toBe("pane_1"));

    // tmux's own word can also be drawn before its answer is.
    run.mockImplementation(async () => {
      tell({ ...two, "@2": { layout: leaf(2) } });
      return "%2";
    });
    expect(newTmuxTab(useWorkspace)).toBe(true);
    expect(run).toHaveBeenLastCalledWith("pane_1", { do: "newWindow" });
    await vi.waitFor(() => expect(get().activeTabId).toBe(tab("@2").id));
    expect(get().panes["never"]).toBeUndefined();
  });

  it("closing_ends_it_in_tmux_and_a_refusal_leaves_the_pane_where_it_is", async () => {
    get().attachTmuxAsTabs(session({ ...two, "@1": { layout: leaf(2) } }));
    run.mockRejectedValueOnce({ code: "tmux_cc_run", message: "tmux did not answer within 10s" });
    endPane(useWorkspace, "pane_1");
    expect(run).toHaveBeenLastCalledWith("pane_1", { do: "killPane" });
    await vi.waitFor(() => expect(get().notices.join()).toMatch(/did not answer/));
    expect(get().panes["pane_1"]).toBeDefined();

    endPane(useWorkspace, "pane_1");
    await vi.waitFor(() => expect(get().panes["pane_1"]).toBeUndefined());
    endTab(useWorkspace, tab("@1").id);
    expect(run).toHaveBeenLastCalledWith("pane_2", { do: "killWindow", window: "@1" });
    await vi.waitFor(() => expect(tab("@1")).toBeUndefined());
  });

  it("a_pane_tmux_moves_to_another_window_leaves_the_broadcast_and_takes_no_question_with_it", () => {
    get().attachTmuxAsTabs(session({ "@0": { layout: row([26, 26, 26], leaf(0), leaf(1), leaf(2)) } }));
    const tabId = tab("@0").id;
    useWorkspace.setState({
      broadcast: { tabId, paneIds: ["pane_0", "pane_1", "pane_2"] },
      pendingClose: { scope: "pane", tabId, paneId: "pane_2", title: "sh", running: [], unobserved: ["x"] },
    });
    tell({ "@0": { layout: row([40, 39], leaf(0), leaf(1)) }, "@1": { layout: leaf(2) } });
    expect(get().broadcast?.paneIds).toEqual(["pane_0", "pane_1"]);
    expect(get().pendingClose?.paneId).toBe("pane_2");
    tell({ "@0": { layout: leaf(0) }, "@1": { layout: leaf(1) } });
    expect(get().broadcast).toBeNull();
    expect(get().pendingClose).toBeNull();
  });

  it("a_pane_that_arrives_after_the_person_went_elsewhere_does_not_take_the_keyboard", async () => {
    get().attachTmuxAsTabs(session({ "@0": { layout: leaf(0) } }));
    get().addPane(shell("local"), get().addTab());
    const local = get().activeTabId;
    get().setActiveTab(tab("@0").id);
    run.mockResolvedValueOnce("%1");
    get().splitFocusedPane("row", shell("unused"));
    get().setActiveTab(local!);
    await vi.waitFor(() => expect(run).toHaveBeenCalled());
    await Promise.resolve();
    tell({ "@0": { layout: row([40, 39], leaf(0), leaf(1)) } });
    expect(get().activeTabId).toBe(local);
  });

  it("zoom_and_swap_are_tmuxs_and_leaving_a_zoomed_pane_ends_the_zoom_there", () => {
    get().attachTmuxAsTabs(session(two));
    get().toggleZoom();
    expect(run).toHaveBeenLastCalledWith("pane_0", { do: "zoom" });
    expect(tab("@0").zoomedPaneId).toBeNull();
    tell({ "@0": { ...two["@0"], zoomed: "pane_0" } });
    expect(tab("@0").zoomedPaneId).toBe("pane_0");
    get().setActivePane("pane_1");
    expect(run).toHaveBeenLastCalledWith("pane_0", { do: "unzoom" });
    get().movePaneToward("left");
    expect(run).toHaveBeenLastCalledWith("pane_1", { do: "swap", withPane: "pane_0" });
  });

  it("a_gesture_tmux_has_no_form_for_says_so_and_changes_nothing", () => {
    get().attachTmuxAsTabs(session(two));
    get().addPane(shell("local"), get().addTab());
    const before = get().tabs;
    get().movePaneToTab("local", tab("@0").id);
    get().movePaneToTab("pane_0", before.at(-1)!.id);
    get().dropPane("pane_0", "pane_1", "bottom");
    expect(get().detachPane("pane_0")).toBe(false);
    expect(get().tabs).toEqual(before);
    expect(run).not.toHaveBeenCalled();
    expect(get().notices).toHaveLength(1);
    expect(get().notices[0]).toMatch(/^tmux arranges this tab/);
  });

  it("a_program_of_this_macs_opens_beside_the_session_and_not_in_it", () => {
    get().attachTmuxAsTabs(session(two));
    get().addPane({ ...shell("ssh"), program: "ssh", args: ["box"], remote: true });
    expect(run).not.toHaveBeenCalled();
    expect(listPanes(tab("@0").root!)).toEqual(["pane_0", "pane_1"]);
    expect(get().panes["ssh"]).toBeDefined();
  });

  it("a_kept_shell_and_a_session_that_is_gone_ask_tmux_for_nothing", () => {
    const kept = session({ "@0": { layout: leaf(0) } });
    delete kept.windows[0]!.layout;
    get().attachTmuxAsTabs(kept, "box", true);
    endPane(useWorkspace, "pane_0");
    expect(get().panes["pane_0"]).toBeUndefined();

    get().attachTmuxAsTabs(session(two, "cc_2"));
    get().handleTmuxCcEvent({
      kind: "ended",
      connectionId: "cc_2",
      reason: null,
      paneIds: ["pane_0", "pane_1"],
    });
    expect(newTmuxTab(useWorkspace)).toBe(false);
    endTab(useWorkspace, get().tabs[0]!.id);
    expect(get().tabs).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });
});
