/**
 * Undo and redo for how panes stand (#986): a split, a move, a resize and a close.
 *
 * What is undone is the arrangement. A process is another matter, and the two places they meet are
 * the two rules here. Undoing a split ends the shell it made, so it goes through the question a
 * close asks and nothing moves until that is answered. Undoing a close cannot bring back a process
 * that has ended, so it does what Reopen does: a new shell under the old output, for as long as
 * Reopen keeps one.
 *
 * Recorded by reading the tabs before and after each store action that changes a tree, which is
 * the way `routeToTmux` puts its rules in front of them: the actions themselves are unchanged. A
 * tab tmux arranges is not recorded, because tmux and not this window decides how it stands.
 *
 * In memory, for this window: the shells an entry names do not outlive it either.
 */

import { closePane, deserialise, listPanes, serialise, type PaneNode } from "./panes";
import { beginPaneMove } from "./panemove";
import type { ClosedArrangement } from "./reopen";
import {
  survivingBroadcast,
  withdrawBroadcastNotices,
  type Pane,
  type Tab,
  type useWorkspace,
} from "./store";
import { t } from "./strings";
import { followed } from "./tmuxtabs";

type Store = typeof useWorkspace;
type WorkspaceState = ReturnType<Store["getState"]>;

/**
 * How many changes are kept: more than anybody steps back through one press at a time, and each is
 * a few small trees and one closed pane's record, whose output `REOPEN_WINDOW_MS` drops.
 */
const KEPT = 50;

/** Two resizes of one tab this close together are one: a drag reports every pointer move. */
const ONE_RESIZE_MS = 1_000;

/** A tab the change touched, as it stood on each side; null where there was no such tab. */
interface Touched {
  before: Tab | null;
  after: Tab | null;
  /** Its place in the strip, for a tab that has to be put back. */
  index: number;
  /** Set where the change moved the tab itself: to float, to a dock or to another space (#930). */
  placed?: true;
}

interface Change {
  tabs: Touched[];
  /** The one pane a split made. */
  made?: { paneId: string; cwd: string | undefined; content?: Pane["content"] };
  /** A close, with what Reopen kept of it; null where it kept nothing. */
  closed?: ClosedArrangement | null;
  resizedAt?: number;
}

let undone: Change[] = [];
let done: Change[] = [];

/** What stepping back or forward needs from the window: its close questions and its new panes. */
export interface LayoutHost {
  /** `after` runs once the pane has gone, and never when the question was answered with Cancel. */
  closePane: (paneId: string, after: () => void) => void;
  closeTab: (tabId: string, after: () => void) => void;
  freshPane: (cwd: string | undefined, content?: Pane["content"]) => Pane;
  reopen: Parameters<WorkspaceState["reopenClosed"]>[0];
}

const leaves = (tab: Tab | null | undefined): string[] => (tab?.root ? listPanes(tab.root) : []);

/** Closer than a pixel of any window: a tree rebuilt from the same moves can differ in the last digit. */
const sameSize = (a: number, b: number) => Math.abs(a - b) < 1e-4;

/** Whether two trees draw the same thing. Node ids are not compared: a rebuilt tree has new ones. */
function same(a: PaneNode | null | undefined, b: PaneNode | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.type === "leaf" || b.type === "leaf") {
    return a.type === "leaf" && b.type === "leaf" && a.paneId === b.paneId;
  }
  return (
    a.direction === b.direction &&
    (a.front === undefined) === (b.front === undefined) &&
    a.columns === b.columns &&
    a.children.length === b.children.length &&
    a.sizes.every((size, i) => sameSize(size, b.sizes[i] ?? -1)) &&
    a.children.every((child, i) => same(child, b.children[i]))
  );
}

const byTmux = (s: Pick<WorkspaceState, "panes">, tab: Tab | null | undefined): boolean =>
  !!tab && (!!tab.tmuxCc || leaves(tab).some((id) => followed(s, id)));

/**
 * The space a tab is or was in. One from before there were any was in the first, which was made to
 * hold every tab there was.
 */
const spaceOf = (s: Pick<WorkspaceState, "spaces">, tab: Tab): string | undefined => tab.space ?? s.spaces[0]?.id;

/** Whether two tabs stand in one place: the strip or beside it, and which space. */
const samePlace = (s: WorkspaceState, a: Tab | null | undefined, b: Tab | null | undefined): boolean =>
  !a || !b || (spaceOf(s, a) === spaceOf(s, b) && JSON.stringify(a.aside) === JSON.stringify(b.aside));

let unrecorded = false;

/** Run `act` and keep nothing of it: what a move to another window leaves cannot be stepped to (#980). */
export function withoutRecord(act: () => void): void {
  unrecorded = true;
  try {
    act();
  } finally {
    unrecorded = false;
  }
}

function record(store: Store, before: WorkspaceState, resize: boolean): void {
  if (unrecorded) return;
  const now = store.getState();
  if (before.tabs === now.tabs) return;
  // A tab with no pane yet is not a tab anybody arranged.
  const drawn = (s: WorkspaceState) => s.tabs.filter((tab) => tab.root);
  const was = drawn(before);
  const is = drawn(now);
  const tabs: Touched[] = [];
  was.forEach((tab, index) => {
    const after = is.find((one) => one.id === tab.id) ?? null;
    const placed = !samePlace(now, tab, after);
    if (placed || !same(tab.root, after?.root)) {
      tabs.push({ before: tab, after, index, ...(placed ? { placed } : {}) });
    }
  });
  is.forEach((tab, index) => {
    if (!was.some((one) => one.id === tab.id)) tabs.push({ before: null, after: tab, index });
  });
  // A tab opened beside the others is not a change to how one stands.
  if (!tabs.some((touched) => touched.before)) return;
  if (tabs.some(({ before: b, after: a }) => byTmux(before, b) || byTmux(now, a))) return;

  const had = tabs.flatMap((touched) => leaves(touched.before));
  const has = tabs.flatMap((touched) => leaves(touched.after));
  const [made] = has.filter((id) => !had.includes(id));
  const lost = had.filter((id) => !has.includes(id));
  const change: Change = { tabs };
  if (made) {
    const pane = now.panes[made];
    change.made = { paneId: made, cwd: pane?.remote ? undefined : pane?.cwd, content: pane?.content };
  }
  if (lost.length > 0) {
    // Reopen's own record of this close, by the panes it holds, and never another's.
    const [kept] = now.recentlyClosed;
    const names = kept?.snapshot.panes.map((pane) => pane.id) ?? [];
    change.closed = kept && lost.every((id) => names.includes(id)) ? kept : null;
  }
  const last = done.at(-1);
  if (resize) {
    const at = Date.now();
    change.resizedAt = at;
    const [only] = tabs;
    if (last?.resizedAt && at - last.resizedAt < ONE_RESIZE_MS && last.tabs[0]?.after?.id === only?.after?.id) {
      last.tabs[0]!.after = only!.after;
      last.resizedAt = at;
      undone = [];
      return;
    }
  }
  done = [...done, change].slice(-KEPT);
  // Something new was done, so what had been undone is no longer what comes next.
  undone = [];
}

const RESIZES = ["resizeFocusedSplit", "moveFocusedDivider", "resizeFocusedToward"] as const;
const CHANGES = [
  "splitFocusedPane",
  "addPane",
  "removePane",
  "closeTab",
  "equalizeTab",
  "arrangeTab",
  "movePaneToward",
  "dropPane",
  "movePaneToTab",
  "swapFocusedPane",
  "detachPane",
  // ⇧⌘T: a pane back in its tab is one more in it, as a split is.
  "reopenClosed",
] as const;

/** Run `act` and record what it did to the arrangement. */
export function recorded<T>(store: Store, act: () => T, resize = false): T {
  const before = store.getState();
  const answer = act();
  record(store, before, resize);
  return answer;
}

/** Record every action that changes a tree. Last, so what is recorded is what tmux's rules left. */
export function recordLayout(store: Store): void {
  const own = store.getState();
  const wrap = <K extends keyof WorkspaceState>(name: K, resize: boolean) => {
    const act = own[name] as (...args: unknown[]) => unknown;
    store.setState({
      [name]: (...args: unknown[]) => recorded(store, () => act(...args), resize),
    } as Partial<WorkspaceState>);
  };
  for (const name of RESIZES) wrap(name, true);
  for (const name of CHANGES) wrap(name, false);
}

/** `change` with panes and a tab under the ids they have now: a reopened pane is a new pane. */
function renamed(change: Change, panes: Map<string, string>, tabs: Map<string, string>): Change {
  const node = (root: PaneNode): PaneNode =>
    root.type === "leaf"
      ? { ...root, paneId: panes.get(root.paneId) ?? root.paneId }
      : {
          ...root,
          ...(root.front !== undefined ? { front: panes.get(root.front) ?? root.front } : {}),
          children: root.children.map(node),
        };
  const tab = (one: Tab | null): Tab | null =>
    one && {
      ...one,
      id: tabs.get(one.id) ?? one.id,
      root: one.root && node(one.root),
      activePaneId: one.activePaneId && (panes.get(one.activePaneId) ?? one.activePaneId),
      ...(one.aside?.kind === "float"
        ? { aside: { ...one.aside, over: tabs.get(one.aside.over) ?? one.aside.over } }
        : {}),
    };
  return {
    ...change,
    tabs: change.tabs.map((each) => ({ ...each, before: tab(each.before), after: tab(each.after) })),
    ...(change.made
      ? { made: { ...change.made, paneId: panes.get(change.made.paneId) ?? change.made.paneId } }
      : {}),
  };
}

type Side = "before" | "after";

/** Whether every tab the change touched still stands as the change left it on `side`. */
const stands = (s: WorkspaceState, change: Change, side: Side): boolean =>
  change.tabs.every((touched) => {
    const id = (touched.before ?? touched.after)!.id;
    const now = s.tabs.find((tab) => tab.id === id);
    return same(now?.root, touched[side]?.root) && (!touched.placed || samePlace(s, now, touched[side]));
  });

/** Put the touched tabs back as they stood on `side`. Their panes are all open. */
function put(store: Store, change: Change, side: Side): void {
  const s = store.getState();
  const ids = change.tabs.map((touched) => (touched.before ?? touched.after)!.id);
  // Both arrangements: a pane drawn in a new place is a new component, and an unmarked one's
  // teardown would close its shell.
  for (const tab of [...s.tabs.filter((one) => ids.includes(one.id)), ...change.tabs.map((x) => x[side])]) {
    for (const paneId of leaves(tab)) beginPaneMove(paneId);
  }
  const tabs = s.tabs.flatMap((tab): Tab[] => {
    const at = ids.indexOf(tab.id);
    if (at < 0) return [tab];
    const to = change.tabs[at]![side];
    if (!to) return [];
    const kept = leaves(to).includes(tab.activePaneId ?? "") ? tab.activePaneId : to.activePaneId;
    // The tab's name, colour and group are as they are now; only the arrangement goes back.
    // And where it stands, where that is what changed.
    const place = change.tabs[at]!.placed ? { aside: to.aside, space: spaceOf(s, to) } : {};
    return [{ ...tab, ...place, root: to.root, activePaneId: kept, zoomedPaneId: null }];
  });
  for (const touched of change.tabs) {
    const to = touched[side];
    if (!to) continue;
    const at = tabs.findIndex((tab) => tab.id === to.id);
    if (at < 0) tabs.splice(touched.index, 0, { ...to, space: spaceOf(s, to), zoomedPaneId: null });
    // Back between the tabs it stood between, and not at the end of its strip.
    else if (touched.placed && side === "before") tabs.splice(touched.index, 0, ...tabs.splice(at, 1));
  }
  // A tab put back comes to the front, as it did when it was made: one never in front has no
  // terminal drawn for the shells it holds, and closing it then would leave them running.
  const added = tabs.find((tab) => !s.tabs.some((one) => one.id === tab.id));
  const front = added
    ? added.id
    : tabs.some((tab) => tab.id === s.activeTabId)
    ? s.activeTabId
    : (change.tabs.find((touched) => touched[side])?.[side]?.id ?? tabs[0]?.id ?? null);
  store.setState({ tabs, activeTabId: front, broadcast: survivingBroadcast(s.broadcast, tabs) });
  withdrawBroadcastNotices(store.getState(), s.broadcast);
}

/** Reopen what `change` closed, where it stood, and give what puts a change under the new ids. */
function reopened(
  store: Store,
  change: Change,
  reopen: LayoutHost["reopen"],
): ((one: Change) => Change) | null {
  const s = store.getState();
  if (!change.closed || s.recentlyClosed[0] !== change.closed || !s.reopenClosed(reopen)) return null;
  const { before, index } = change.tabs[0]!;
  const now = store.getState();
  const tab = now.tabs.find((one) => one.id === now.activeTabId)!;
  const old = leaves(before);
  const panes = new Map(old.map((id, i) => [id, leaves(tab)[i] ?? id]));
  if (tab.id !== before!.id) {
    // A whole tab came back as a new one, at the end: its place, colour and group are the old ones.
    const rest = now.tabs
      .filter((one) => one.id !== tab.id)
      // What floated over it or was docked beside it became a tab when it closed, and stands there again.
      .map((one) => {
        const aside = change.tabs.find((touched) => touched.placed && touched.after?.id === one.id)?.before?.aside;
        if (!aside) return one;
        return { ...one, aside: aside.kind === "float" ? { ...aside, over: tab.id } : aside };
      });
    rest.splice(index, 0, { ...before!, ...tab, space: spaceOf(now, before!) });
    store.setState({ tabs: rest });
  }
  const tabs = new Map([[before!.id, tab.id]]);
  // The closes before this one name the tab and panes that ended, and go back into these.
  const again = new Map(
    store.getState().recentlyClosed.map((close) => [close, close.pane ? moved(close, panes, tabs) : close]),
  );
  store.setState({ recentlyClosed: [...again.values()] });
  const follow = (one: Change): Change =>
    one.closed ? { ...one, closed: again.get(one.closed) ?? one.closed } : one;
  done = done.map(follow);
  undone = undone.map(follow);
  return (one) => follow(renamed(one, panes, tabs));
}

/** Reopen's record of one closed pane, with the place it stood under the ids that place has now. */
function moved(
  close: ClosedArrangement,
  panes: Map<string, string>,
  tabs: Map<string, string>,
): ClosedArrangement {
  const at = close.pane!;
  const tree = deserialise(at.tree, (id) => panes.get(id) ?? id);
  return {
    ...close,
    pane: { ...at, tabId: tabs.get(at.tabId) ?? at.tabId, tree: tree ? serialise(tree) : at.tree },
  };
}

/**
 * Step back one change, or forward one.
 *
 * Every way it can do nothing is said on the notice rail: a chord that is bound and did nothing in
 * silence reads as a broken feature.
 */
export function stepLayout(store: Store, forward: boolean, host: LayoutHost): void {
  const s = store.getState();
  if (byTmux(s, s.tabs.find((tab) => tab.id === s.activeTabId))) {
    s.pushNotice(t("tmux.arranges"));
    return;
  }
  const change = (forward ? undone : done).at(-1);
  if (!change) {
    s.pushNotice(t(forward ? "layout.nothingToRedo" : "layout.nothingToUndo"));
    return;
  }
  const [back, ahead] = forward ? [done, undone.slice(0, -1)] : [done.slice(0, -1), undone];
  // Set whole after each step, because what a step does is itself recorded on the way.
  const settle = (now: Change, map: (one: Change) => Change = (one) => one) => {
    done = (forward ? [...back, now] : back).map(map);
    undone = (forward ? ahead : [...ahead, now]).map(map);
  };
  const [from, to]: [Side, Side] = forward ? ["before", "after"] : ["after", "before"];
  /** Drop it, with every other change to the same tabs: none of them can be stepped to either. */
  const drop = (why: "layout.changedSince" | "layout.closeIsGone") => {
    const ids = change.tabs.map((touched) => (touched.before ?? touched.after)!.id);
    const other = (one: Change) =>
      !one.tabs.some((touched) => ids.includes((touched.before ?? touched.after)!.id));
    done = back.filter(other);
    undone = ahead.filter(other);
    store.getState().pushNotice(t(why));
  };
  if (!stands(s, change, from)) return drop("layout.changedSince");

  if (change.made) {
    if (forward) {
      const pane = host.freshPane(change.made.cwd, change.made.content);
      const map = new Map([[change.made.paneId, pane.id]]);
      const now = renamed(change, map, new Map());
      store.setState((w) => ({ panes: { ...w.panes, [pane.id]: pane } }));
      put(store, now, "after");
      return settle(change, (one) => renamed(one, map, new Map()));
    }
    // Asked as a close is: the shell a split made may be running something.
    const { paneId } = change.made;
    return host.closePane(paneId, () => {
      // The question can stand while a program splits this tab, and putting the old tree back
      // would leave that pane's shell running in no tab. The close is then an ordinary one, which
      // has been recorded as itself on top of what came between.
      const closed: Change = {
        tabs: change.tabs.map((touched) => ({
          ...touched,
          after: touched.after && {
            ...touched.after,
            root: touched.after.root && closePane(touched.after.root, paneId),
          },
        })),
      };
      if (!stands(store.getState(), closed, "after")) {
        return store.getState().pushNotice(t("layout.changedSince"));
      }
      put(store, change, "before");
      settle(change);
    });
  }

  if (change.closed !== undefined) {
    if (!forward) {
      const underNewIds = reopened(store, change, host.reopen);
      if (!underNewIds) return drop("layout.closeIsGone");
      return settle(change, underNewIds);
    }
    const { before, after } = change.tabs[0]!;
    const gone = leaves(before).filter((id) => !leaves(after).includes(id));
    // The close it makes is recorded with what Reopen kept of it, and that record is the one to keep.
    const again = () => settle(done.at(-1) ?? change);
    return after || gone.length === 1 ? host.closePane(gone[0]!, again) : host.closeTab(before!.id, again);
  }

  put(store, change, to);
  settle(change);
}
