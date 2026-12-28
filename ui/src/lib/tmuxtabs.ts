/**
 * Tabs kept in step with a tmux session (#967).
 *
 * tmux decides how such a tab stands. What happens there arrives as `arranged`, the whole session,
 * and is drawn; what is pressed here (new tab, split, zoom, swap, close, a tab moved along the strip,
 * a pane moved to another tab) runs there and is drawn when tmux says so, so what tmux refuses stays
 * where it was. A resize needs nothing of its own: each pane already reports the grid it is
 * drawn at, and the backend turns those into tmux's layout.
 *
 * A Task's run and a kept shell are tmux sessions too and are not followed: their panes carry no
 * `tmuxId`, and every action on them is what it was.
 */

import * as api from "./api";
import { beginPaneMove } from "./panemove";
import { listPanes, neighbour, nextPane, paneRects, treeOf } from "./panes";
import {
  describeError,
  endedUnheld,
  survivingBroadcast,
  withdrawBroadcastNotices,
  type Pane,
  type Tab,
  type useWorkspace,
} from "./store";
import { t } from "./strings";
import { movedTogether, pinnedFirst } from "./taborder";

type Store = typeof useWorkspace;
type State = ReturnType<Store["getState"]>;

/** The pane record for one tmux pane. */
export function tmuxPane(
  attached: api.TmuxCcAttached,
  windowName: string,
  member: api.TmuxCcPane,
  alias?: string,
  kept?: boolean,
): Pane {
  const followed = attached.windows.some((w) => w.layout);
  return {
    id: member.paneId,
    title: `${attached.session} · ${windowName}`,
    cwd: member.path,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    tmuxCc: {
      connectionId: attached.connectionId,
      ...(kept ? { kept: attached.session } : {}),
      ...(followed ? { tmuxId: member.tmuxId } : {}),
    },
    // Its directory is the host's, whatever this machine keeps at the same path (#933).
    ...(alias ? { remote: true, sshProfile: alias } : {}),
    // Said at creation, and withdrawn by the first mark of a shell Tervin gave its hook (#991).
    // For a tmux on a host, a Task's run and a kept shell no such mark ever comes.
    noBlocksReason:
      "Commands here are not captured as Blocks: this pane's bytes arrive through tmux control " +
      (followed && !alias
        ? "mode, and no shell in it has reported to Tervin yet."
        : "mode, which Tervin does not bracket."),
  };
}

/** The pane where it is one tmux runs and tmux can still be reached, or null. */
export function followed(s: Pick<State, "panes">, paneId: string | null | undefined): Pane | null {
  const pane = paneId ? s.panes[paneId] : undefined;
  return pane?.tmuxCc?.tmuxId && !pane.supervisorLost ? pane : null;
}

const tabOf = (s: State, paneId: string) =>
  s.tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));

/** The focused pane of a tab, where it is followed. */
const focusedIn = (s: State, tabId: string | null) =>
  followed(s, s.tabs.find((tab) => tab.id === tabId)?.activePaneId);

/** A new tmux window, where the tab in front is one. False where it is not. */
export function newTmuxTab(store: Store): boolean {
  const pane = focusedIn(store.getState(), store.getState().activeTabId);
  if (!pane) return false;
  void make(store, pane, { do: "newWindow" });
  return true;
}

/**
 * Close a pane or a tab as the person asked it, after the close question.
 *
 * In a followed tab that ends it in tmux, and it goes from the window once tmux has said so: a
 * refusal leaves it where it is, still running. `removePane` and `closeTab` end nothing there.
 */
export function endPane(store: Store, paneId: string): void {
  const s = store.getState();
  if (!followed(s, paneId)) return s.removePane(paneId);
  void run(store, paneId, { do: "killPane" }).then((done) => {
    if (done) store.getState().removePane(paneId);
  });
}

export function endTab(store: Store, tabId: string): void {
  const s = store.getState();
  const tab = s.tabs.find((one) => one.id === tabId);
  const pane = tab?.root ? listPanes(tab.root).find((id) => followed(s, id)) : undefined;
  if (!pane) return s.closeTab(tabId);
  // What the person was asked about. A pane that comes to the window meanwhile keeps its tab.
  const panes = listPanes(tab!.root!);
  void run(store, pane, { do: "killWindow", window: tab!.tmuxCc!.window, panes }).then((done) => {
    if (!done) return;
    const now = store.getState();
    const root = now.tabs.find((one) => one.id === tabId)?.root;
    if (root && listPanes(root).some((id) => !panes.includes(id))) {
      const gone = panes.filter((id) => listPanes(root).includes(id));
      gone.forEach((id) => store.getState().removePane(id));
    } else now.closeTab(tabId);
  });
}

async function run(
  store: Store,
  paneId: string,
  act: api.TmuxCcAct,
): Promise<{ made: string | null } | null> {
  try {
    return { made: await api.tmuxCcRun(paneId, act) };
  } catch (e) {
    store.getState().pushNotice(describeError(e));
    return null;
  }
}

/**
 * Panes asked for here, by connection, that tmux made or moved and has not drawn yet, and from which
 * tab. A moved one is there already, in the tab it is `leaving`.
 */
const wanted = new Map<string, { tmuxId: string; from: string | null; leaving?: string }>();

/** Ask tmux for a pane, and go to it once it is drawn: one made in another client is not gone to. */
async function make(store: Store, from: Pane, act: api.TmuxCcAct): Promise<void> {
  const tab = store.getState().activeTabId;
  const done = await run(store, from.id, act);
  if (!done?.made) return;
  wanted.set(from.tmuxCc!.connectionId, { tmuxId: done.made, from: tab });
  goToWanted(store, from.tmuxCc!.connectionId);
}

/** Move a pane to another window of its session, and go with it. */
async function carry(store: Store, pane: Pane, leaving: Tab, act: api.TmuxCcAct): Promise<void> {
  const { connectionId, tmuxId } = pane.tmuxCc!;
  // Before tmux is asked: the tab it leaves can be gone by the time tmux has answered.
  wanted.set(connectionId, {
    tmuxId: tmuxId!,
    from: store.getState().activeTabId,
    leaving: leaving.id,
  });
  if (await run(store, pane.id, act)) store.getState().setSurface("terminal");
  else wanted.delete(connectionId);
}

/** `front` is the tab that was in front before the last drawing, which may have taken it away. */
function goToWanted(
  store: Store,
  connectionId: string,
  front = store.getState().activeTabId,
): void {
  const want = wanted.get(connectionId);
  if (!want) return;
  const s = store.getState();
  const pane = Object.values(s.panes).find(
    (one) => one.tmuxCc?.connectionId === connectionId && one.tmuxCc.tmuxId === want.tmuxId,
  );
  if (!pane || (want.leaving && tabOf(s, pane.id)?.id === want.leaving)) return;
  wanted.delete(connectionId);
  // Somebody who has gone to another tab since is typing there.
  if (front === want.from) s.setActivePane(pane.id);
}

/** The order tmux last said each session's windows are in, by connection. */
const orders = new Map<string, string[]>();

/**
 * A run of tabs that tmux orders. tmux knows no pins, groups or spaces, so each keeps its place in the
 * strip and tmux's order is that of the tabs within it.
 */
const runOf = (tab: Tab) =>
  `${tab.tmuxCc?.connectionId} ${tab.space ?? ""} ${tab.pinned ? "pinned" : `in ${tab.group ?? ""}`}`;

/** `tabs` with one session's in tmux's order, in the places they hold among the others. */
function inTmuxOrder(tabs: Tab[], connectionId: string): Tab[] {
  const order = orders.get(connectionId) ?? [];
  const mine = tabs.filter((tab) => tab.tmuxCc?.connectionId === connectionId);
  mine.sort((a, b) => order.indexOf(a.tmuxCc!.window) - order.indexOf(b.tmuxCc!.window));
  return tabs.map((tab) => {
    if (tab.tmuxCc?.connectionId !== connectionId) return tab;
    return mine.splice(mine.findIndex((one) => runOf(one) === runOf(tab)), 1)[0]!;
  });
}

/** Every session's tabs in tmux's order. */
const allInTmuxOrder = (tabs: Tab[]): Tab[] =>
  [...new Set(tabs.flatMap((tab) => tab.tmuxCc?.connectionId ?? []))].reduce(inTmuxOrder, tabs);

/** What tmux has to be asked for `strip` to become `wants`, where `ids` are what is moved. */
function windowMoves(s: State, wants: Tab[], ids: string[]): { pane: string; act: api.TmuxCcAct }[] {
  return wants.flatMap((tab) => {
    const pane = tab.root ? listPanes(tab.root).find((id) => followed(s, id)) : undefined;
    if (!pane || !ids.includes(tab.id)) return [];
    const run = wants.filter((one) => runOf(one) === runOf(tab));
    if (run.every((one, i) => one === s.tabs.filter((x) => runOf(x) === runOf(tab))[i])) return [];
    const after = run[run.indexOf(tab) - 1];
    const beside = after ?? run.find((one) => !ids.includes(one.id))!;
    const act = {
      do: "moveWindow",
      window: tab.tmuxCc!.window,
      beside: beside.tmuxCc!.window,
      after: !!after,
    } as const;
    return [{ pane, act }];
  });
}

/** The pane with what tmux says of its size, and the same record where that is what it had. */
function sized(pane: Pane, member: api.TmuxCcPane, window: api.TmuxCcWindow): Pane {
  const { held: was, shared: wasShared, ...rest } = pane.tmuxCc!;
  const held = window.held && {
    cols: member.width,
    rows: member.height,
    window: window.held.join("×"),
  };
  const same =
    was?.cols === held?.cols && was?.rows === held?.rows && was?.window === held?.window;
  if (same && !!wasShared === !!window.shared) return pane;
  return {
    ...pane,
    tmuxCc: { ...rest, ...(held ? { held } : {}), ...(window.shared ? { shared: true } : {}) },
  };
}

/** The last word on a session this window does not hold, or is still being handed. */
const unheld = new Map<string, api.TmuxCcAttached>();

let drawnTabs = 0;

/** Draw a session as tmux says it stands. */
function draw(store: Store, session: api.TmuxCcAttached, host: string | undefined): void {
  const id = session.connectionId;
  const front = store.getState().activeTabId;
  orders.set(id, session.windows.map((window) => window.id));
  const listed = new Map(session.panes.map((pane) => [pane.paneId, pane]));
  for (const pane of Object.values(store.getState().panes)) {
    if (pane.tmuxCc?.connectionId === id && !listed.has(pane.id)) {
      store.getState().removePane(pane.id);
    }
  }
  const before = store.getState().broadcast;
  store.setState((s) => {
    const mine = (tab: Tab) => tab.tmuxCc?.connectionId === id;
    const panes = { ...s.panes };
    const drawn = session.windows.flatMap((window): Tab[] => {
      if (!window.layout) return [];
      const was = s.tabs.find((tab) => mine(tab) && tab.tmuxCc!.window === window.id);
      const root = treeOf(window.layout, was?.root ?? null);
      const ids = listPanes(root);
      if (was?.root !== root) {
        // A pane may have come from another window's tab, so both sides are marked.
        for (const paneId of [...ids, ...(was?.root ? listPanes(was.root) : [])]) {
          if (s.panes[paneId]) beginPaneMove(paneId);
        }
      }
      for (const paneId of ids) {
        const member = listed.get(paneId);
        if (!member) continue;
        const pane = panes[paneId] ?? tmuxPane(session, window.name, member, host);
        panes[paneId] = sized(pane, member, window);
      }
      const kept = was?.activePaneId && ids.includes(was.activePaneId) ? was.activePaneId : null;
      const activePaneId = window.zoomed ?? kept ?? ids.find((p) => listed.get(p)?.active) ?? ids[0]!;
      return [
        {
          ...(was ?? {
            id: `tmux-${++drawnTabs}-${id}`,
            title: window.name || session.session,
            titlePinned: false,
            tmuxCc: { connectionId: id, window: window.id },
          }),
          root,
          activePaneId,
          zoomedPaneId: window.zoomed ?? null,
        },
      ];
    });
    // The tabs of other places stay where they are, and so do the places this session's are in.
    const kept = s.tabs.flatMap((tab) => {
      if (!mine(tab)) return [tab];
      const now = drawn.find((one) => one.id === tab.id);
      return now ? [now] : [];
    });
    const fresh = drawn.filter((one) => !s.tabs.some((tab) => tab.id === one.id));
    kept.splice(kept.map(mine).lastIndexOf(true) + 1 || kept.length, 0, ...fresh);
    const next = inTmuxOrder(pinnedFirst(kept), id);
    const asked = s.pendingClose;
    const askedOf = (tab: Tab) =>
      asked?.paneId ? !!tab.root && listPanes(tab.root).includes(asked.paneId) : tab.id === asked?.tabId;
    return {
      tabs: next,
      panes,
      // A pane that went to another tab, and a question about a tab that went.
      broadcast: survivingBroadcast(s.broadcast, next),
      pendingClose: next.some(askedOf) ? asked : null,
      activeTabId: next.some((tab) => tab.id === s.activeTabId)
        ? s.activeTabId
        : (next[0]?.id ?? null),
      tmuxConnections: {
        ...s.tmuxConnections,
        [id]: { session: session.session, ...(host ? { host } : {}) },
      },
    };
  });
  withdrawBroadcastNotices(store.getState(), before);
  goToWanted(store, id, front);
}

/**
 * Put these tabs' rules in front of the store's own actions.
 *
 * Here and once, rather than a condition inside each action: a tab that is not followed must do
 * exactly what it did, which is easiest to see when the action itself has not changed.
 */
export function routeToTmux(store: Store): void {
  const own = store.getState();

  /** Says that tmux arranges this tab, for a gesture with no form there. */
  const refused = (paneId: string | null | undefined): boolean => {
    if (!followed(store.getState(), paneId)) return false;
    store.getState().pushNotice(t("tmux.arranges"));
    return true;
  };
  const swapped = (paneId: string, withPane: string | null) => {
    if (withPane && withPane !== paneId) void run(store, paneId, { do: "swap", withPane });
  };
  /** Says that a divider here moves nothing while the size is another's. */
  const heldHere = (): boolean => {
    const size = front().pane?.tmuxCc?.held?.window;
    if (size) store.getState().pushNotice(t("tmux.held.divider", { size }));
    return !!size;
  };
  /** Move tabs in tmux, one after the other, and here once it has. False where tmux has no part. */
  const moved = (ids: string[], gap: number): boolean => {
    const s = store.getState();
    const wants = movedTogether(s.tabs, ids, gap);
    const moves = windowMoves(s, wants, ids);
    if (moves.length === 0) return false;
    void (async () => {
      for (const { pane, act } of moves) if (!(await run(store, pane, act))) return;
      const at = new Map(wants.map((tab, i) => [tab.id, i]));
      const place = (tab: Tab) => at.get(tab.id) ?? at.size;
      store.setState((now) => {
        const tabs = pinnedFirst([...now.tabs].sort((a, b) => place(a) - place(b)));
        // tmux's last word on the order, which is not yet this one where its answer came first.
        return { tabs: allInTmuxOrder(tabs) };
      });
    })();
    return true;
  };
  const front = () => {
    const s = store.getState();
    const tab = s.tabs.find((one) => one.id === s.activeTabId);
    return { tab, pane: focusedIn(s, s.activeTabId) };
  };

  store.setState({
    splitFocusedPane: (direction, newPane) => {
      const { pane } = front();
      if (!pane) return own.splitFocusedPane(direction, newPane);
      void make(store, pane, { do: direction === "row" ? "splitRight" : "splitDown" });
    },
    addPane: (pane, tabId) => {
      const beside = focusedIn(store.getState(), tabId ?? store.getState().activeTabId);
      if (!beside) return own.addPane(pane, tabId);
      // A plain shell is one tmux can open. Anything else is this Mac's to run, and a tab that
      // tmux arranges has no place for it.
      if (pane.program || pane.remote || pane.profileId) {
        return own.addPane(pane, store.getState().addTab());
      }
      void make(store, beside, { do: "splitRight" });
    },
    toggleZoom: () => {
      const { tab, pane } = front();
      if (!pane) return own.toggleZoom();
      void run(store, pane.id, { do: tab?.zoomedPaneId ? "unzoom" : "zoom" });
    },
    setActivePane: (paneId) => {
      const zoomed = tabOf(store.getState(), paneId)?.zoomedPaneId;
      own.setActivePane(paneId);
      if (zoomed && zoomed !== paneId && followed(store.getState(), zoomed)) {
        void run(store, zoomed, { do: "unzoom" });
      }
    },
    swapFocusedPane: () => {
      const { tab, pane } = front();
      if (!pane) return own.swapFocusedPane();
      swapped(pane.id, nextPane(tab!.root!, pane.id));
    },
    movePaneToward: (dir) => {
      const { tab, pane } = front();
      if (!pane) return own.movePaneToward(dir);
      swapped(pane.id, neighbour(paneRects(tab!.root!), pane.id, dir));
    },
    dropPane: (paneId, targetId, edge) => {
      if (!followed(store.getState(), paneId)) return own.dropPane(paneId, targetId, edge);
      if (edge === "centre") return swapped(paneId, targetId);
      refused(paneId);
    },
    arrangeTab: (preset) => {
      if (!refused(front().pane?.id)) own.arrangeTab(preset);
    },
    resizeFocusedSplit: (...to) => void (heldHere() || own.resizeFocusedSplit(...to)),
    moveFocusedDivider: (...to) => void (heldHere() || own.moveFocusedDivider(...to)),
    resizeFocusedToward: (dir) => void (heldHere() || own.resizeFocusedToward(dir)),
    equalizeTab: () => void (heldHere() || own.equalizeTab()),
    moveTab: (tabId, toIndex) => {
      const from = store.getState().tabs.findIndex((tab) => tab.id === tabId);
      if (from < 0 || !moved([tabId], toIndex > from ? toIndex + 1 : toIndex)) {
        own.moveTab(tabId, toIndex);
      }
    },
    // tmux says nothing of a pin or a group, so its order is taken again among the tabs each leaves.
    setTabsPinned: (...to) => {
      own.setTabsPinned(...to);
      store.setState((s) => ({ tabs: allInTmuxOrder(s.tabs) }));
    },
    setTabGroup: (...to) => {
      own.setTabGroup(...to);
      store.setState((s) => ({ tabs: allInTmuxOrder(s.tabs) }));
    },
    moveTabs: (tabIds, gap) => void (moved(tabIds, gap) || own.moveTabs(tabIds, gap)),
    movePaneToTab: (paneId, tabId) => {
      const s = store.getState();
      const target = s.tabs.find((tab) => tab.id === tabId)?.activePaneId;
      const [pane, beside] = [followed(s, paneId), followed(s, target)];
      const from = tabOf(s, paneId);
      if (pane && beside && from && pane.tmuxCc!.connectionId === beside.tmuxCc!.connectionId) {
        if (from.id !== tabId) void carry(store, pane, from, { do: "movePane", withPane: beside.id });
        return;
      }
      if (!refused(paneId) && !refused(target)) own.movePaneToTab(paneId, tabId);
    },
    detachPane: (paneId) => {
      const s = store.getState();
      const [pane, from] = [followed(s, paneId), tabOf(s, paneId)];
      // The only one in its tab is not moved, and the store's own action says so.
      if (!pane || !from?.root || listPanes(from.root).length < 2) return own.detachPane(paneId);
      void carry(store, pane, from, { do: "breakPane" });
      return true;
    },

    attachTmuxAsTabs: (attached, alias, kept) => {
      if (!attached.windows.some((window) => window.layout)) {
        return own.attachTmuxAsTabs(attached, alias, kept);
      }
      const newer = unheld.get(attached.connectionId);
      unheld.delete(attached.connectionId);
      draw(store, newer ?? attached, alias);
      const active = attached.windows.find((window) => window.active);
      const s = store.getState();
      const tab =
        s.tabs.find((one) => one.tmuxCc?.window === active?.id && one.tmuxCc?.connectionId === attached.connectionId) ??
        s.tabs.find((one) => one.tmuxCc?.connectionId === attached.connectionId);
      if (tab) s.setActiveTab(tab.id);
      // It can end before it was drawn, and then nobody was here to be told.
      const ended = endedUnheld.get(attached.connectionId);
      if (ended) {
        endedUnheld.delete(attached.connectionId);
        own.handleTmuxCcEvent({ ...ended, paneIds: attached.panes.map((pane) => pane.paneId) });
      }
    },
    handleTmuxCcEvent: (event) => {
      if (event.kind === "arranged") {
        const held = store.getState().tmuxConnections[event.connectionId];
        if (held) draw(store, event, held.host);
        else unheld.set(event.connectionId, event);
        return;
      }
      if (event.kind === "ended") {
        unheld.delete(event.connectionId);
        wanted.delete(event.connectionId);
        orders.delete(event.connectionId);
      }
      own.handleTmuxCcEvent(event);
    },
  });
}
