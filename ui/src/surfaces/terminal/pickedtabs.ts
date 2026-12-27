/**
 * The tabs picked with ⌘-click or ⇧-click, to close, group or move together (#975).
 *
 * Outside the strip because the palette and the chord that moves a tab act on them too, and
 * outside the workspace store because nothing about them is worth a restart.
 */

import { create } from "zustand";
import { stripTabs } from "../../lib/spaces";
import { useWorkspace } from "../../lib/store";

const usePicked = create<string[]>()(() => []);

export const pickTabs = (ids: string[]): void => usePicked.setState(ids, true);

/** The picked tabs still open in the space on screen, in the strip's order. */
export function usePickedTabs(): string[] {
  const picked = usePicked();
  return stripTabs(useWorkspace.getState()).flatMap((t) => (picked.includes(t.id) ? [t.id] : []));
}

/** What an act on one tab is about: every tab picked where it is one of several, else itself. */
export function actingOn(id: string): string[] {
  const picked = usePicked.getState();
  const open = stripTabs(useWorkspace.getState()).flatMap((t) => (picked.includes(t.id) ? [t.id] : []));
  return open.length > 1 && open.includes(id) ? open : [id];
}
