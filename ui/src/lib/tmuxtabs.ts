/**
 * Tabs kept in step with a tmux session (#967).
 *
 * tmux decides how such a tab stands. What happens there arrives as `arranged`, the whole session,
 * and is drawn; what is pressed here (new tab, split, zoom, swap, close) runs there and is drawn
 * when tmux says so. A resize needs nothing of its own: each pane already reports the grid it is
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
    // Said at creation because it will never be said by a signal: nothing
    // local brackets commands in a pane whose bytes come through tmux, so no
    // `pane://integration` event will ever arrive to explain the silence.
    noBlocksReason:
      "Commands here are not captured as Blocks: this pane's bytes arrive " +
      "through tmux control mode, which Tervin does not bracket.",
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
  void run(store, pane, { do: "killWindow", window: tab!.tmuxCc!.window }).then((done) => {
    if (done) store.getState().closeTab(tabId);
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

/** Panes asked for here, by connection, that tmux made and has not drawn yet, and from which tab. */
const wanted = new Map<string, { tmuxId: string; from: string | null }>();

/** Ask tmux for a pane, and go to it once it is drawn: one made in another client is not gone to. */
async function make(store: Store, from: Pane, act: api.TmuxCcAct): Promise<void> {
  const tab = store.getState().activeTabId;
  const done = await run(store, from.id, act);
  if (!done?.made) return;
  wanted.set(from.tmuxCc!.connectionId, { tmuxId: done.made, from: tab });
  goToWanted(store, from.tmuxCc!.connectionId);
}

function goToWanted(store: Store, connectionId: string): void {
  const want = wanted.get(connectionId);
  if (!want) return;
  const s = store.getState();
  const pane = Object.values(s.panes).find(
    (one) => one.tmuxCc?.connectionId === connectionId && one.tmuxCc.tmuxId === want.tmuxId,
  );
  if (!pane) return;
  wanted.delete(connectionId);
  // Somebody who has gone to another tab since is typing there.
  if (s.activeTabId === want.from) s.setActivePane(pane.id);
}

/** The last word on a session this window does not hold, or is still being handed. */
const unheld = new Map<string, api.TmuxCcAttached>();

let drawnTabs = 0;

/** Draw a session as tmux says it stands. */
function draw(store: Store, session: api.TmuxCcAttached, host: string | undefined): void {
  const id = session.connectionId;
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
        if (member) panes[paneId] ??= tmuxPane(session, window.name, member, host);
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
    // A tab stays where the person put it; a new one goes after the session's last.
    const next = s.tabs.flatMap((tab) => {
      if (!mine(tab)) return [tab];
      const now = drawn.find((one) => one.id === tab.id);
      return now ? [now] : [];
    });
    const fresh = drawn.filter((one) => !s.tabs.some((tab) => tab.id === one.id));
    next.splice(next.map(mine).lastIndexOf(true) + 1 || next.length, 0, ...fresh);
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
  goToWanted(store, id);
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
    movePaneToTab: (paneId, tabId) => {
      const target = store.getState().tabs.find((tab) => tab.id === tabId)?.activePaneId;
      if (!refused(paneId) && !refused(target)) own.movePaneToTab(paneId, tabId);
    },
    detachPane: (paneId) => !refused(paneId) && own.detachPane(paneId),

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
      }
      own.handleTmuxCcEvent(event);
    },
  });
}
