/**
 * The order tabs stand in and the order they were last used in (#975).
 *
 * Plain functions over plain values: the strip, the store and Ctrl+Tab each ask here, so a pin
 * cannot be first in one and not in another.
 */

/** Pinned tabs first, each half in the order it was in. The one place "a pin stays first" is kept. */
export function pinnedFirst<T extends { id: string; pinned?: boolean }>(tabs: T[]): T[] {
  return [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
}

/**
 * `tabs` with the ones named moved together to a gap, counted in the order before the move:
 * 0 is in front of the first tab. They keep their order among themselves.
 */
export function movedTogether<T extends { id: string; pinned?: boolean }>(
  tabs: T[],
  ids: string[],
  gap: number,
): T[] {
  const going = new Set(ids);
  return pinnedFirst([
    ...tabs.slice(0, Math.max(0, gap)).filter((t) => !going.has(t.id)),
    ...tabs.filter((t) => going.has(t.id)),
    ...tabs.slice(Math.max(0, gap)).filter((t) => !going.has(t.id)),
  ]);
}

/** Every tab, the last used first. One never looked at in this run comes after, in strip order. */
export function byLastUsed(recent: string[], strip: string[]): string[] {
  const used = recent.filter((id) => strip.includes(id));
  return [...used, ...strip.filter((id) => !used.includes(id))];
}

/** What ⌘-click makes of the tabs picked: the one in front is picked with the first one clicked. */
export function toggled(picked: string[], active: string | null, id: string): string[] {
  if (picked.includes(id)) return picked.filter((p) => p !== id);
  return [...new Set([...(picked.length === 0 && active ? [active] : picked), id])];
}

/** Every tab from the one in front to `id`, which is what ⇧-click picks. */
export function rangeTo(strip: string[], active: string | null, id: string): string[] {
  const to = strip.indexOf(id);
  // A search may have left the one in front out of the list.
  const from = strip.includes(active ?? "") ? strip.indexOf(active!) : to;
  return strip.slice(Math.min(from, to), Math.max(from, to) + 1);
}
