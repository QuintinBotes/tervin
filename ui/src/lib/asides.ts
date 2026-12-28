/**
 * What a person does with spaces, and with docked and floating panes (#930). The rules that always
 * hold are `spaces.ts`'s; these are the acts, each recorded for undo except making and naming a space.
 *
 * None of them ends or restarts a process. A pane that changes trees is marked as moving first, and
 * one that is alone in its tab record keeps that record, so it is not even mounted again.
 */

import { recorded } from "./layoutundo";
import { beginPaneMove } from "./panemove";
import {
  detachPane,
  heir,
  joined,
  leaf,
  listPanes,
  type PaneDirection,
  type PaneNode,
  type SplitDirection,
} from "./panes";
import {
  dockSize,
  FIRST_BOX,
  FIRST_DOCK,
  fitted,
  frontOf,
  frontTab,
  shownTabs,
  spaceHere,
  spacesInUse,
  stripTabs,
  type Aside,
  type Box,
  type DockSide,
} from "./spaces";
import { survivingBroadcast, withdrawBroadcastNotices, type Pane, type Tab, type useWorkspace } from "./store";
import { t } from "./strings";
import { followed } from "./tmuxtabs";

type Store = typeof useWorkspace;
type State = ReturnType<Store["getState"]>;

const holding = (s: State, paneId: string): Tab | undefined =>
  s.tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));

/** The tab record holding the pane, where it may be moved; said and undefined where it may not. */
export function movable(store: Store, paneId: string): (Tab & { root: PaneNode }) | undefined {
  const s = store.getState();
  const tab = holding(s, paneId);
  if (!tab?.root) return undefined;
  if (tab.tmuxCc || listPanes(tab.root).some((id) => followed(s, id))) {
    s.pushNotice(t("tmux.arranges"));
    return undefined;
  }
  return tab as Tab & { root: PaneNode };
}

export const mark = (...roots: (PaneNode | null | undefined)[]): void => {
  for (const root of roots) if (root) listPanes(root).forEach(beginPaneMove);
};

/** Write a new arrangement. The surface comes with it, for the reason `detachPane` gives. */
function arrange(store: Store, tabs: Tab[], activeTabId: string, resize = false): void {
  const before = store.getState().broadcast;
  recorded(
    store,
    () => store.setState({ tabs, activeTabId, broadcast: survivingBroadcast(before, tabs) }),
    resize,
  );
  withdrawBroadcastNotices(store.getState(), before);
  store.getState().setSurface("terminal");
}

let made = 0;

/**
 * Stand a pane at `aside`: with the tree it is alone in or floats or is docked with, and else out
 * of its tab on its own. `alone` takes one pane out of a docked or floating tree as well.
 */
export function standAt(store: Store, paneId: string, aside: Aside, alone = false): boolean {
  const from = movable(store, paneId);
  if (!from) return false;
  const s = store.getState();
  // One dock to a side, so a second pane joins the tree that is there.
  const there =
    aside.kind === "dock"
      ? s.tabs.find(
          (tab) =>
            tab.id !== from.id && tab.aside?.kind === "dock" && tab.aside.side === aside.side && tab.space === from.space,
        )
      : undefined;
  const single = listPanes(from.root).length === 1;
  const whole = single || (from.aside !== undefined && !alone);
  if (whole && !from.aside) {
    if (aside.kind === "float") {
      s.pushNotice(t("aside.onlyPane"));
      return false;
    }
    if (!s.tabs.some((tab) => !tab.aside && tab.id !== from.id && tab.space === from.space)) {
      s.pushNotice(t("aside.onlyTab"));
      return false;
    }
  }
  const taken = whole ? null : detachPane(from.root, paneId);
  if (!whole && !taken?.remaining) return false;
  const moving = taken?.detached ?? from.root;

  const id = there?.id ?? (whole ? from.id : `aside-${++made}-${paneId}`);
  if (there || !whole) mark(from.root, there?.root);
  const tabs = s.tabs.flatMap((tab): Tab[] => {
    if (there && tab.id === there.id) {
      const direction: SplitDirection = there.aside!.kind === "dock" && there.aside!.side === "bottom" ? "row" : "column";
      return [{ ...tab, root: joined(tab.root!, moving, direction), activePaneId: paneId, zoomedPaneId: null }];
    }
    if (tab.id !== from.id) return [tab];
    if (whole) return there ? [] : [{ ...tab, aside }];
    return [without(tab, paneId, taken!.remaining!)];
  });
  if (!there && !whole) {
    tabs.push({
      id,
      title: s.panes[paneId]?.title ?? "Shell",
      titlePinned: false,
      root: moving,
      activePaneId: paneId,
      zoomedPaneId: null,
      aside,
      ...(from.space ? { space: from.space } : {}),
      ...(from.muted ? { muted: true } : {}),
    });
  }
  arrange(store, tabs, id);
  return true;
}

/** `tab` with one pane gone from it, still open elsewhere. */
function without(tab: Tab, paneId: string, root: PaneNode): Tab {
  return {
    ...tab,
    root,
    activePaneId: tab.activePaneId === paneId ? heir(tab.root!, paneId) : tab.activePaneId,
    zoomedPaneId: tab.zoomedPaneId === paneId ? null : tab.zoomedPaneId,
  };
}

/** Put a docked or floating tree back in the tab it stands over or beside, or in the one named. */
export function putBack(store: Store, paneId: string, tabId?: string): boolean {
  const from = movable(store, paneId);
  if (!from?.aside) return false;
  const s = store.getState();
  const { aside } = from;
  const to = tabId
    ? s.tabs.find((tab) => tab.id === tabId)
    : frontTab({ ...s, activeTabId: from.id });
  if (!to?.root || !movable(store, listPanes(to.root)[0]!)) return false;
  mark(from.root, to.root);
  const [first, second] =
    aside.kind === "dock" && aside.side === "left" ? [from.root, to.root] : [to.root, from.root];
  const direction: SplitDirection = aside.kind === "dock" && aside.side === "bottom" ? "column" : "row";
  const tabs = s.tabs.flatMap((tab): Tab[] =>
    tab.id === from.id
      ? []
      : tab.id === to.id
        ? [{ ...tab, root: joined(first, second, direction), activePaneId: from.activePaneId, zoomedPaneId: null }]
        : [tab],
  );
  arrange(store, tabs, to.id);
  return true;
}

/** ⌥⇧⌘F: float the pane over its tab, or put a floating one back. */
export function toggleFloat(store: Store, paneId: string): void {
  const s = store.getState();
  const tab = holding(s, paneId);
  if (tab?.aside?.kind === "float") return void putBack(store, paneId);
  const over = tab?.aside ? frontTab({ ...s, activeTabId: tab.id }) : tab;
  if (!over) return;
  // Each a little up and to the left of the one before, so its bar can be reached.
  const by = s.tabs.filter((one) => one.aside?.kind === "float" && one.aside.over === over.id).length * STEP * 2;
  const box = fitted({ ...FIRST_BOX, x: FIRST_BOX.x - by, y: FIRST_BOX.y - by });
  standAt(store, paneId, { kind: "float", over: over.id, box });
}

/** Dock the pane at a side, or put it back where it is docked there already. */
export function toggleDock(store: Store, paneId: string, side: DockSide): void {
  const aside = holding(store.getState(), paneId)?.aside;
  if (aside?.kind === "dock" && aside.side === side) return void putBack(store, paneId);
  standAt(store, paneId, { kind: "dock", side, size: FIRST_DOCK });
}

/** Move or resize where a docked or floating tree stands. One drag is one step of undo. */
export function setAside(store: Store, tabId: string, aside: Aside): void {
  recorded(
    store,
    () =>
      store.setState((s) => ({
        tabs: s.tabs.map((tab) => (tab.id === tabId && tab.aside ? { ...tab, aside } : tab)),
      })),
    true,
  );
}

/** One press of a chord: a fiftieth, as the divider's own step is. */
const STEP = 0.02;

/** The move or resize chord, on what stands outside a tree. False where there is no such thing. */
export function nudge(store: Store, act: "move" | "resize", dir: PaneDirection): boolean {
  const s = store.getState();
  const tab = s.tabs.find((one) => one.id === s.activeTabId);
  if (!tab?.aside) return false;
  const { aside } = tab;
  const along = dir === "left" || dir === "right";
  const by = dir === "left" || dir === "up" ? -STEP : STEP;
  if (aside.kind === "float") {
    const { x, y, w, h } = aside.box;
    const box: Box =
      act === "move"
        ? { x: along ? x + by : x, y: along ? y : y + by, w, h }
        : { x, y, w: along ? Math.min(w + by, 1 - x) : w, h: along ? h : Math.min(h + by, 1 - y) };
    setAside(store, tab.id, { ...aside, box: fitted(box) });
    return true;
  }
  // Its one edge goes the way the arrow points.
  if (act === "move" || along === (aside.side === "bottom")) return false;
  const grows = aside.side === "left" ? by : -by;
  setAside(store, tab.id, { ...aside, size: dockSize(aside.size + grows) });
  return true;
}

/** Put the keyboard in the next floating or docked pane, or back in the tab. */
export function focusBeside(store: Store): void {
  const s = store.getState();
  const shown = shownTabs(s);
  if (shown.length < 2) return s.pushNotice(t("aside.noOther"));
  const at = shown.findIndex((tab) => tab.id === s.activeTabId);
  const next = shown[(at + 1) % shown.length]!;
  if (next.activePaneId) s.setActivePane(next.activePaneId);
  s.setSurface("terminal");
}

const ACROSS = { left: "right", right: "left", up: "bottom", down: "bottom" } as const;

/** The direction chord past the edge of a tree: out of the tab into a dock there, and back. */
export function stepOut(store: Store, dir: PaneDirection): void {
  const s = store.getState();
  const tab = s.tabs.find((one) => one.id === s.activeTabId);
  const side = dir === "down" ? "bottom" : dir;
  let to: Tab | undefined;
  if (!tab?.aside) {
    to = shownTabs(s).find((one) => one.aside?.kind === "dock" && one.aside.side === side);
  } else if (tab.aside.kind === "dock" && dir !== "down" && tab.aside.side === ACROSS[dir]) {
    to = frontTab(s);
  }
  if (to?.activePaneId) s.setActivePane(to.activePaneId);
}

// ------------------------------------------------------------------------------ spaces

/** A name no space on screen has: "Space 2". */
function freeName(s: Pick<State, "tabs" | "spaces">, from: number): string {
  const names = spacesInUse(s).map((space) => space.name);
  let n = from;
  while (names.includes(t("space.named", { n }))) n++;
  return t("space.named", { n });
}

/** `s` with one more space. The first one made names the space everything was in already. */
function withSpace(s: State): { spaces: State["spaces"]; id: string } {
  const spaces =
    s.spaces.length > 0 ? s.spaces : [{ id: crypto.randomUUID(), name: t("space.named", { n: 1 }) }];
  const id = crypto.randomUUID();
  const used = { tabs: s.tabs.map((tab) => ({ ...tab, space: tab.space ?? spaces[0]!.id })), spaces };
  return { spaces: [...spaces, { id, name: freeName(used, spacesInUse(used).length + 1) }], id };
}

/** A new space with one new terminal in it. */
export function newSpace(store: Store, pane: Pane): void {
  const s = store.getState();
  const { spaces, id } = withSpace(s);
  const tab: Tab = {
    id: `space-${id}`,
    title: pane.title,
    titlePinned: false,
    root: leaf(pane.id),
    activePaneId: pane.id,
    zoomedPaneId: null,
    space: id,
  };
  store.setState({
    spaces,
    // Stamped here and not left to `settle`, which would have to guess which space was the old one.
    tabs: [...s.tabs.map((one) => (one.space ? one : { ...one, space: spaces[0]!.id })), tab],
    panes: { ...s.panes, [pane.id]: pane },
    activeTabId: tab.id,
  });
  store.getState().setSurface("terminal");
}

/** Show a space: the tab last in front there. */
export function goToSpace(store: Store, space: string): void {
  const s = store.getState();
  const tab = frontOf(s, space);
  if (!tab) return;
  s.setSurface("terminal");
  s.setActiveTab(tab.id);
}

/** The space beside this one, wrapping as Next tab does. */
export function stepSpace(store: Store, by: 1 | -1): void {
  const s = store.getState();
  const spaces = spacesInUse(s);
  if (spaces.length < 2) return s.pushNotice(t("space.none"));
  const at = spaces.findIndex((space) => space.id === spaceHere(s));
  goToSpace(store, spaces[(at + by + spaces.length) % spaces.length]!.id);
}

export function renameSpace(store: Store, space: string, name: string): void {
  const s = store.getState();
  const named = name.trim();
  if (!named) return;
  if (spacesInUse(s).some((one) => one.id !== space && one.name === named)) {
    return s.pushNotice(t("space.taken", { name: named }));
  }
  store.setState({ spaces: s.spaces.map((one) => (one.id === space ? { ...one, name: named } : one)) });
}

/**
 * Move tabs to a space, or to a new one where `space` is null. What floats over them goes with
 * them. You stay in the space you are in while it has a tab left, as moving a tab never moves you.
 */
export function moveTabsToSpace(store: Store, tabIds: string[], space: string | null): void {
  const s = store.getState();
  const to = space === null ? withSpace(s) : { spaces: s.spaces, id: space };
  const going = s.tabs.filter((tab) => tabIds.includes(tab.id) && !tab.aside && tab.space !== to.id);
  if (going.length === 0) return;
  const here = stripTabs(s);
  const staying = here.filter((tab) => !going.includes(tab));
  const front = frontTab(s);
  // The tab beside the one that leaves, as closing it would show.
  const at = here.findIndex((tab) => tab.id === front?.id);
  const next = staying.find((tab) => here.indexOf(tab) > at) ?? staying.at(-1);
  const activeTabId =
    front && going.some((tab) => tab.id === front.id) ? (next ?? front).id : s.activeTabId;
  const tabs = s.tabs.flatMap((tab) =>
    going.includes(tab) ? [] : [tab.space ? tab : { ...tab, space: to.spaces[0]!.id }],
  );
  for (const tab of going) {
    // Beside its group's tabs there, so a group stays one run.
    const run = tab.group
      ? tabs.map((one) => one.space === to.id && one.group === tab.group).lastIndexOf(true)
      : -1;
    tabs.splice(run === -1 ? tabs.length : run + 1, 0, { ...tab, space: to.id });
  }
  recorded(store, () => store.setState({ tabs, spaces: to.spaces, ...(activeTabId ? { activeTabId } : {}) }));
}

/**
 * Move one pane to a space: out of its tab, or with it where it is alone there. `whole` takes all of
 * a docked or floating tree. It arrives as a tab, since the tab it stood over is not there.
 */
export function movePaneToSpace(store: Store, paneId: string, space: string, whole = false): void {
  const s = store.getState();
  const from = holding(s, paneId);
  if (!from?.root || from.space === space) return;
  if (listPanes(from.root).length === 1 && !from.aside) return moveTabsToSpace(store, [from.id], space);
  if (from.tmuxCc) return s.pushNotice(t("space.tmux"));
  if (!movable(store, paneId)) return;
  const taken = whole ? { detached: from.root, remaining: null } : detachPane(from.root, paneId);
  if (!taken) return;
  mark(from.root);
  const { remaining } = taken;
  const { aside: _stood, ...same } = from;
  // All of it keeps its record, and with that its name and its place in the document.
  const tab: Tab = !remaining
    ? { ...same, space }
    : {
        id: `aside-${++made}-${paneId}`,
        title: s.panes[paneId]?.title ?? "Shell",
        titlePinned: false,
        root: taken.detached,
        activePaneId: paneId,
        zoomedPaneId: null,
        space,
      };
  const tabs = s.tabs.flatMap((one) =>
    one.id !== from.id ? [one] : remaining ? [without(one, paneId, remaining)] : [],
  );
  const left = remaining ? s.activeTabId : (frontTab({ ...s, activeTabId: from.id })?.id ?? s.activeTabId);
  arrange(store, [...tabs, tab], s.activeTabId === from.id ? left! : s.activeTabId!);
}

/** Whether ending these panes of a tab would leave the space on screen with nothing in it (#930). */
export function endsSpace(s: State, tab: Tab, paneIds: string[]): boolean {
  return (
    spacesInUse(s).length > 1 &&
    tab.space === spaceHere(s) &&
    !s.tabs.some((one) => one.id !== tab.id && one.space === tab.space) &&
    !!tab.root &&
    listPanes(tab.root).every((id) => paneIds.includes(id))
  );
}
