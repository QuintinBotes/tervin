/**
 * Broadcast over panes in more than one tab (#1007).
 *
 * The rules are the ones a broadcast inside one tab has. A set of panes is named before the press
 * that adds it, and an agent's pane or a full-screen program's is never in such a set: it joins
 * only from its own row, while it is the pane in focus. What may be written to a member, and when,
 * is `broadcastTargets`' in `TerminalPane.tsx` and does not ask which tab a member is in.
 */

import { isOnAltScreen } from "./altscreen";
import { listPanes } from "./panes";
import { panesWith, tabWords } from "./spaces";
import { BROADCAST_NOTICE, tabDisplayTitle, type Broadcast, type Tab, type useWorkspace } from "./store";
import { t } from "./strings";

type Store = typeof useWorkspace;
type State = ReturnType<Store["getState"]>;

const focusedPane = (s: State): string | null =>
  s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;

const tabHolding = (s: State, paneId: string): Tab | undefined =>
  s.tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));

/** An agent's pane or a full-screen program's, which nothing but its own row adds; and a file's, which nothing does. */
const leftOut = (s: State, paneId: string): boolean =>
  !!s.panes[paneId]?.content || !!s.panes[paneId]?.threadId || isOnAltScreen(paneId);

/** A pane as a person can tell it from the others of its tab. */
function paneName(s: State, tab: Tab, paneId: string): string {
  const pane = s.panes[paneId];
  const name = `“${pane?.name ?? pane?.oscTitle ?? pane?.title ?? t("broadcasttabs.aShell")}”`;
  const ids = tab.root ? listPanes(tab.root) : [];
  return ids.length > 1 ? t("broadcasttabs.pane", { name, ids: ids.indexOf(paneId) + 1 }) : name;
}

/** The members in one tab or floating over it, by name, or null where the broadcast covers none. */
export function broadcastIn(s: State, tab: Tab): string | null {
  const members = panesWith(s, tab).filter((id) => s.broadcast?.paneIds.includes(id));
  return members.length > 0 ? members.map((id) => paneName(s, tabHolding(s, id)!, id)).join(", ") : null;
}

export interface BroadcastChoice {
  id: string;
  /** Names every pane in `paneIds`. */
  label: string;
  paneIds: string[];
}

/**
 * What can be added, a pane or a tab at a time. While broadcast is off the pane in focus starts
 * one with what is picked, so there is nothing to pick from a pane that would be left out.
 */
export function broadcastChoices(s: State): BroadcastChoice[] {
  const focused = focusedPane(s);
  if (!s.broadcast && (focused === null || leftOut(s, focused))) return [];
  return s.tabs.flatMap((tab) => {
    // `input.broadcast` is what covers the tab in front.
    if (!tab.root || (!s.broadcast && tab.id === s.activeTabId)) return [];
    const open = listPanes(tab.root).filter(
      (id) => id !== focused && !s.broadcast?.paneIds.includes(id) && !leftOut(s, id),
    );
    const at = { at: tabWords(s, tab), tab: tabDisplayTitle(tab, s.panes) };
    const rows = open.map((id) => ({
      id: `pane.${id}`,
      label: t("broadcast.addPane", { ...at, pane: paneName(s, tab, id) }),
      paneIds: [id],
    }));
    if (open.length < 2) return rows;
    const panes = open.map((id) => paneName(s, tab, id)).join(", ");
    return [{ id: `tab.${tab.id}`, label: t("broadcast.addTab", { ...at, panes }), paneIds: open }, ...rows];
  });
}

/** Take a choice. A pane that became an agent's or went full screen since it was named stays out. */
export function takeBroadcastChoice(store: Store, choice: BroadcastChoice): void {
  const s = store.getState();
  if (!s.broadcast) {
    const focused = focusedPane(s);
    if (focused === null || leftOut(s, focused)) return;
    // Every member draws its own mark, and this surface is where they are drawn.
    s.setSurface("terminal");
  }
  joinBroadcast(store, choice.paneIds.filter((id) => !leftOut(s, id)));
}

/** Put panes in the broadcast, starting one from the pane in focus where none is on. */
export function joinBroadcast(store: Store, paneIds: string[]): void {
  const s = store.getState();
  const before = s.broadcast;
  const focused = focusedPane(s);
  const from: Broadcast | null =
    before ?? (focused && !s.panes[focused]?.content && s.activeTabId ? { tabId: s.activeTabId, paneIds: [focused] } : null);
  if (!from) return;
  const joining = paneIds.flatMap((id) => {
    const tab = from.paneIds.includes(id) || s.panes[id]?.content ? undefined : tabHolding(s, id);
    return tab ? [{ id, tab }] : [];
  });
  if (joining.length === 0) return;
  const names = joining.map(({ id, tab }) => paneName(s, tab, id)).join(", ");
  const sentence = t(joining.length === 1 ? "broadcast.added.one" : "broadcast.added.many", { names });
  store.setState({
    broadcast: {
      ...from,
      paneIds: [...from.paneIds, ...joining.map(({ id }) => id)],
      others: { ...from.others, ...Object.fromEntries(joining.map(({ id, tab }) => [id, tab.id])) },
      leftOut: sentence,
    },
  });
  if (!before) s.pushNotice(BROADCAST_NOTICE());
  // In place of the sentence that named a pane as left out, which may be the one added here.
  s.replaceNotice(before?.leftOut ?? null, sentence);
}
