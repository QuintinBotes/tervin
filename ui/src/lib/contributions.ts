/**
 * What programs outside Tervin show: a sidecar's whole group for Settings, and by the id of a pane
 * or a Task what either kind of program put on it (#956).
 *
 * Fed by the host's two events and by one read of each when the first reader appears; there is no
 * poll. A reader gets the same array back until something on its own target changed, so a program
 * that writes often draws neither the other headers nor the board again, and never a terminal.
 */

import { useSyncExternalStore } from "react";
import * as api from "./api";

/** What one program has on one target. Tervin supplies `name`, from the token of the program. */
export interface Contributed {
  by: "sidecar" | "extension";
  name: string;
  badge: api.SidecarBadge | null;
  rows: api.SidecarGroup["rows"];
}

const NONE: readonly Contributed[] = [];
const groups: Record<Contributed["by"], api.SidecarGroup[]> = { sidecar: [], extension: [] };
let shown = new Map<string, readonly Contributed[]>();
const listeners = new Set<() => void>();

function sort(): void {
  const next = new Map<string, Contributed[]>();
  for (const by of ["sidecar", "extension"] as const) {
    for (const { sidecar: name, badges, rows } of groups[by]) {
      const mine = new Map<string, Contributed>();
      const on = (target: string) => {
        const entry = mine.get(target) ?? { by, name, badge: null, rows: [] };
        mine.set(target, entry);
        return entry;
      };
      for (const badge of badges) on(badge.target).badge = badge;
      for (const row of rows) if (row.target) on(row.target).rows.push(row);
      for (const [target, entry] of mine) next.set(target, [...(next.get(target) ?? []), entry]);
    }
  }
  const before = shown;
  shown = new Map(
    [...next].map(([target, now]) => {
      // By name, and not by who wrote last: writing often must not be a way to the front.
      now.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const old = before.get(target);
      return [target, old && JSON.stringify(old) === JSON.stringify(now) ? old : now];
    }),
  );
  for (const tell of listeners) tell();
}

/** Listen, then read. Neither is known to be the later, nor one event than another: the number is. */
function watch(by: Contributed["by"], event: string, read: () => Promise<api.ContributionsSnapshot>): () => void {
  let live = true;
  let seq = -1;
  const take = (now: api.ContributionsSnapshot) => {
    if (!live || now.seq <= seq) return;
    seq = now.seq;
    groups[by] = now.groups;
    sort();
  };
  const off = api.on(event, take, () => {
    // Nothing would say when any of it goes, so none of it is shown.
    live = false;
  });
  void off.then(read).then(take, () => {});
  return () => {
    live = false;
    groups[by] = [];
    void off.then((stop) => stop());
  };
}

let stop: (() => void)[] = [];

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  if (listeners.size === 1) {
    stop = [
      watch("sidecar", api.SIDECAR_CONTRIBUTIONS_EVENT, api.sidecarContributions),
      watch("extension", api.EXTENSION_CONTRIBUTIONS_EVENT, api.extensionContributions),
    ];
  }
  return () => {
    listeners.delete(tell);
    if (listeners.size > 0) return;
    for (const end of stop) end();
    shown = new Map();
  };
}

/** Everything the open project's sidecars show. */
export function useSidecarGroups(): api.SidecarGroup[] {
  return useSyncExternalStore(subscribe, () => groups.sidecar);
}

/** What is on `target`, a pane's id as the host has it or a Task's. */
export function useContributed(target: string | undefined): readonly Contributed[] {
  return useSyncExternalStore(subscribe, () => (target && shown.get(target)) || NONE);
}
