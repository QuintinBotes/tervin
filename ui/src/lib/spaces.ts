/**
 * Spaces, and panes that stand outside their tab's tree (#930).
 *
 * A space is a whole strip of tabs with a name. A docked or floating pane is a tab record with an
 * `aside`: it is kept in `tabs`, so everything that finds a pane by walking them finds it, and it
 * is never drawn in the strip. `settle` runs inside every write to the store and keeps what the two
 * need true, so no action has to. Which space is on screen is read from the active tab and stored
 * nowhere, so whatever brings a pane forward brings its space with it.
 *
 * With no space made and nothing docked or floating, `settle` gives back exactly what it was given.
 */

import type { StateCreator, StoreApi } from "zustand";
import { listPanes } from "./panes";
import type { SavedAside, SavedSpace, SavedTab } from "./session";
import type { Tab } from "./store";
import { t } from "./strings";

/** A box over the well, each number a share of it, so a resized window keeps the arrangement. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DockSide = "left" | "right" | "bottom";

/** Where a tab record stands when it is not in the strip. */
export type Aside =
  | { kind: "float"; over: string; box: Box }
  | { kind: "dock"; side: DockSide; size: number };

export interface Space {
  id: string;
  name: string;
}

/** What `settle` reads and writes. */
export interface Placed {
  tabs: Tab[];
  activeTabId: string | null;
  spaces: Space[];
  /** The strip tab last in front in each space, by the space's id; `""` where there are none. */
  fronts: Record<string, string>;
}

/** At least a tenth of the well: smaller, and a bar with its buttons does not fit. */
const LEAST = 0.1;
/** At most this much for a dock, so the tabs it stands beside can still be read. */
const DOCK_MOST = 0.7;

/** Where a floating pane first stands: low and to the right, off the prompt of a shell just opened. */
export const FIRST_BOX: Box = { x: 0.45, y: 0.4, w: 0.5, h: 0.55 };
/** A third, which leaves the tab two thirds: about 80 columns beside 40 in a wide window. */
export const FIRST_DOCK = 1 / 3;

const between = (n: number, least: number, most: number) => Math.min(Math.max(n, least), most);

/** `box` inside the well and no smaller than can be used. */
export function fitted(box: Box): Box {
  const w = between(box.w, LEAST * 2, 1);
  const h = between(box.h, LEAST * 2, 1);
  return { w, h, x: between(box.x, 0, 1 - w), y: between(box.y, 0, 1 - h) };
}

export const dockSize = (size: number): number => between(size, LEAST, DOCK_MOST);

const spaceKey = (tab: Tab): string => tab.space ?? "";
const inStrip = (tab: Tab): boolean => !tab.aside;
const sameSpace = (a: Tab, b: Tab): boolean => spaceKey(a) === spaceKey(b);

/** The tab with the keyboard, which can be a floating or docked one. */
const activeTab = (s: Pick<Placed, "tabs" | "activeTabId">): Tab | undefined =>
  s.tabs.find((tab) => tab.id === s.activeTabId);

/** The strip's tab on screen: under the floating pane, or beside the dock, that has the keyboard. */
export function frontTab(s: Pick<Placed, "tabs" | "activeTabId" | "fronts">): Tab | undefined {
  const active = activeTab(s);
  if (!active?.aside) return active;
  const { aside } = active;
  if (aside.kind === "float") return s.tabs.find((tab) => tab.id === aside.over);
  const beside = s.tabs.filter((tab) => inStrip(tab) && sameSpace(tab, active));
  return beside.find((tab) => tab.id === s.fronts[spaceKey(active)]) ?? beside[0];
}

/** The tabs of the strip on screen, in its order. */
export function stripTabs(s: Pick<Placed, "tabs" | "activeTabId">): Tab[] {
  const here = activeTab(s)?.space;
  return s.tabs.filter((tab) => inStrip(tab) && tab.space === here);
}

/** Every tab record drawn now: the one in front, what floats over it, and its space's docks. */
export function shownTabs(s: Pick<Placed, "tabs" | "activeTabId" | "fronts">): Tab[] {
  const front = frontTab(s);
  if (!front) return [];
  return s.tabs.filter(
    ({ id, aside, space }) =>
      id === front.id ||
      (aside?.kind === "float" && aside.over === front.id) ||
      (aside?.kind === "dock" && space === front.space),
  );
}

/** A strip tab's panes and those floating over it: the ones that go out of sight with it. */
export function panesWith(s: Pick<Placed, "tabs">, tab: Tab): string[] {
  return s.tabs
    .filter((one) => one === tab || (one.aside?.kind === "float" && one.aside.over === tab.id))
    .flatMap((one) => (one.root ? listPanes(one.root) : []));
}

/** The spaces that hold a tab, in order: fewer than two, and nothing about spaces is drawn. */
export function spacesInUse(s: Pick<Placed, "tabs" | "spaces">): Space[] {
  return s.spaces.filter((space) => s.tabs.some((tab) => tab.space === space.id));
}

/** The space on screen. */
export const spaceHere = (s: Pick<Placed, "tabs" | "activeTabId">): string | undefined =>
  activeTab(s)?.space;

/** The tab a space opens on: the one last in front there. */
export function frontOf(s: Pick<Placed, "tabs" | "fronts">, space: string): Tab | undefined {
  const strip = s.tabs.filter((tab) => inStrip(tab) && tab.space === space);
  return strip.find((tab) => tab.id === s.fronts[space]) ?? strip[0];
}

/**
 * Where a pane is, in words: "tab 2, pane 1", a floating or docked pane, and the space where there
 * is more than one.
 */
export function placeWords(s: Pick<Placed, "tabs" | "spaces">, tab: Tab, pane: number): string {
  const strip = s.tabs.filter((one) => inStrip(one) && one.space === tab.space);
  const { aside } = tab;
  const on = aside?.kind === "float" ? aside.over : tab.id;
  const n = strip.findIndex((one) => one.id === on) + 1;
  const place = t(aside ? `place.${aside.kind}` : "place.tab", { tab: n, pane });
  const used = spacesInUse(s);
  const space = used.length > 1 && used.find((one) => one.id === tab.space);
  return space ? t("place.inSpace", { place, space: space.name }) : place;
}

const without = <K extends "aside" | "space">(tab: Tab, key: K): Tab => {
  const { [key]: _gone, ...rest } = tab;
  return rest as Tab;
};

/** Drop what a tab cannot be: floating over nothing, or docked beside nothing. */
function grounded(tabs: Tab[]): Tab[] {
  const landed = tabs.map((tab): Tab => {
    const { aside } = tab;
    if (aside?.kind !== "float") return tab;
    const over = tabs.find((one) => one.id === aside.over && inStrip(one));
    if (!over) return without(tab, "aside");
    // It goes where its tab goes.
    if (sameSpace(over, tab)) return tab;
    return over.space ? { ...tab, space: over.space } : without(tab, "space");
  });
  const standing = new Set(landed.filter(inStrip).map(spaceKey));
  return landed.map((tab) => {
    if (inStrip(tab) || standing.has(spaceKey(tab))) return tab;
    standing.add(spaceKey(tab));
    return without(tab, "aside");
  });
}

/** `next` with what spaces and docked and floating panes need true of it. */
export function settle<S extends Placed>(prev: S, next: S): S {
  if (next.tabs === prev.tabs && next.activeTabId === prev.activeTabId && next.spaces === prev.spaces) {
    return next;
  }
  // A test's store may hold neither.
  if (!next.tabs || !next.spaces || !prev.tabs) return next;
  const special = (s: Placed) => s.spaces.length > 0 || s.tabs.some((tab) => tab.aside || tab.space);
  if (!special(prev) && !special(next)) return next;

  const was = activeTab(prev);
  const known = new Set(next.spaces.map((space) => space.id));
  const here = was?.space && known.has(was.space) ? was.space : next.spaces[0]?.id;
  let tabs = next.tabs.map((tab): Tab => {
    if (!here) return tab.space ? without(tab, "space") : tab;
    if (tab.space && known.has(tab.space)) return tab;
    // A window tmux opened stands with the rest of its session, wherever the person is.
    const session = tab.tmuxCc?.connectionId;
    const beside = session && next.tabs.find((one) => one.space && one.tmuxCc?.connectionId === session);
    return { ...tab, space: (beside && beside.space) || here };
  });
  tabs = grounded(tabs);
  const order = next.spaces.map((space) => space.id);
  const rank = (tab: Tab) => order.indexOf(tab.space ?? "") * 4 + (tab.aside ? 2 : tab.pinned ? 0 : 1);
  tabs = tabs
    .map((tab, at) => ({ tab, at }))
    .sort((a, b) => rank(a.tab) - rank(b.tab) || a.at - b.at)
    .map(({ tab }) => tab);
  for (const same of [prev.tabs, next.tabs]) {
    if (same.length === tabs.length && same.every((tab, i) => tab === tabs[i])) tabs = same;
  }

  // Closing what had the keyboard makes the store take the first tab there is, which can be in
  // another space. The keyboard goes to what was under it, and else stays in the space it was in.
  let { activeTabId } = next;
  const gone = was && !next.tabs.some((tab) => tab.id === was.id);
  const fell = gone && (activeTabId === null || activeTabId === next.tabs[0]?.id);
  if (fell || !tabs.some((tab) => tab.id === activeTabId)) {
    const under = was?.aside?.kind === "float" ? was.aside.over : prev.fronts[was ? spaceKey(was) : ""];
    const strip = tabs.filter((tab) => inStrip(tab) && tab.space === here);
    activeTabId = (strip.find((tab) => tab.id === under) ?? strip[0] ?? tabs[0])?.id ?? null;
  }

  const active = tabs.find((tab) => tab.id === activeTabId);
  let fronts = next.fronts;
  // Nothing is remembered until there is a space or a docked pane, so what was in front as the
  // first one came is remembered here.
  const left = tabs.find((tab) => tab.id === prev.activeTabId);
  if (left && inStrip(left) && (!was!.space || sameSpace(was!, left)) && fronts[spaceKey(left)] !== left.id) {
    fronts = { ...fronts, [spaceKey(left)]: left.id };
  }
  if (active) {
    const { aside } = active;
    // Beside a dock, what was in front still is.
    const front = !aside ? active.id : aside.kind === "float" ? aside.over : undefined;
    if (front && fronts[spaceKey(active)] !== front) fronts = { ...fronts, [spaceKey(active)]: front };
  }
  return tabs === next.tabs && activeTabId === next.activeTabId && fronts === next.fronts
    ? next
    : { ...next, tabs, activeTabId, fronts };
}

/** Put `settle` inside every write, the store's own and those from outside it, so none is ever seen unsettled. */
export function settled<S extends Placed>(create: StateCreator<S>): StateCreator<S> {
  return (raw, get, api) => {
    const set = ((partial: S | Partial<S> | ((s: S) => S | Partial<S>), replace?: boolean) =>
      raw((s) => {
        const patch = typeof partial === "function" ? partial(s) : partial;
        if (Object.is(patch, s)) return s;
        return settle(s, replace ? (patch as S) : { ...s, ...patch });
      }, true)) as StoreApi<S>["setState"];
    api.setState = set;
    return create(set, get, api);
  };
}

// ------------------------------------------------------------------------------ saving

type Source = Partial<Pick<Placed, "spaces" | "fronts">>;

/**
 * What a snapshot says about where its tabs stand, each field only where there is something to say.
 * `kept` are the tabs it carries, so nothing is said to float over one it does not.
 */
export function savedPlaces(state: Source, kept: Tab[]): Partial<SavedTab>[] {
  const under = (tab: Tab) => kept.some((one) => one.aside?.kind === "float" && one.aside.over === tab.id);
  const asides = kept.some((tab) => tab.aside);
  const spaces = state.spaces?.length ? state.spaces : null;
  return kept.map((tab) => {
    const { aside } = tab;
    const place: SavedAside | undefined =
      aside?.kind === "float" && !kept.some((one) => one.id === aside.over) ? undefined : aside;
    return {
      ...(spaces && tab.space ? { space: tab.space } : {}),
      ...(place ? { aside: place } : {}),
      ...(under(tab) ? { id: tab.id } : {}),
      ...((spaces || asides) && state.fronts?.[tab.space ?? ""] === tab.id ? { front: true as const } : {}),
    };
  });
}

export const savedSpaces = (state: Source, kept: Tab[]): { spaces?: SavedSpace[] } => {
  const spaces = state.spaces?.filter((space) => kept.some((tab) => tab.space === space.id)) ?? [];
  return spaces.length > 0 ? { spaces } : {};
};

const isShare = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

/** `space`, `aside`, `id` and `front` as read from disk: what is not one is no place at all. */
export function placeFrom(raw: Record<string, unknown>): Partial<SavedTab> {
  const text = (value: unknown): value is string => typeof value === "string" && value !== "";
  return {
    ...(text(raw.space) ? { space: raw.space } : {}),
    ...asideFrom(raw.aside),
    ...(text(raw.id) ? { id: raw.id } : {}),
    ...(raw.front === true ? { front: true as const } : {}),
  };
}

function asideFrom(raw: unknown): { aside?: SavedAside } {
  if (!raw || typeof raw !== "object") return {};
  const { kind, over, box, side, size } = raw as Record<string, unknown>;
  if (kind === "dock" && (side === "left" || side === "right" || side === "bottom") && isShare(size)) {
    return { aside: { kind, side, size: dockSize(size) } };
  }
  if (kind !== "float" || typeof over !== "string" || !box || typeof box !== "object") return {};
  const { x, y, w, h } = box as Record<string, unknown>;
  return isShare(x) && isShare(y) && isShare(w) && isShare(h)
    ? { aside: { kind, over, box: fitted({ x, y, w, h }) } }
    : {};
}

/** The spaces of a saved session: named, and each once. */
export function spacesFrom(raw: unknown): { spaces?: SavedSpace[] } {
  if (!Array.isArray(raw)) return {};
  const spaces: SavedSpace[] = [];
  for (const entry of raw) {
    const { id, name } = (entry ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || !id || typeof name !== "string" || !name.trim()) continue;
    if (!spaces.some((space) => space.id === id)) spaces.push({ id, name: name.trim() });
  }
  return spaces.length > 0 ? { spaces } : {};
}

/**
 * `tabs`, made from `saved` one for one, standing where those stood. `spaces` is given for a
 * session and left out for a layout, which opens in the space on screen.
 */
export function placedAgain(
  saved: Pick<SavedTab, "space" | "aside" | "id" | "front">[],
  tabs: Tab[],
  spaces?: Space[],
): Pick<Placed, "tabs" | "spaces" | "fronts"> {
  const fronts: Record<string, string> = {};
  const placed = tabs.map((tab, at): Tab => {
    const { space: was, aside, front } = saved[at]!;
    const space = spaces?.some((one) => one.id === was) ? was : undefined;
    if (front) fronts[space ?? ""] = tab.id;
    let to: Aside | undefined;
    if (aside?.kind === "float") {
      const over = tabs[saved.findIndex((one) => one.id === aside.over)]?.id;
      if (over && over !== tab.id) to = { ...aside, over };
    } else to = aside;
    return { ...tab, ...(space ? { space } : {}), ...(to ? { aside: to } : {}) };
  });
  return { tabs: placed, spaces: spaces ?? [], fronts };
}
