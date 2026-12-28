/**
 * ⌃Tab through the tabs in the order they were last used (#975).
 *
 * The order stands still while the modifier is held, as a browser's does: each press goes one tab
 * further down the same list, and letting go makes the tab landed on the last used. Without that a
 * second ⌃Tab would always come back to where the first one started.
 *
 * The order is this run's and is not saved: a tab nobody has looked at since launch comes after
 * the ones somebody has, in the order the strip draws them.
 */

import { useWorkspace } from "../../lib/store";
import { frontTab, stripTabs } from "../../lib/spaces";
import { byLastUsed } from "../../lib/taborder";

let recent: string[] = [];
/** The list being gone through and the tab it has reached, while a modifier is held. */
let walk: { order: string[]; at: string } | null = null;
let held = false;

function markUsed(id: string | null): void {
  walk = null;
  if (id) recent = [id, ...recent.filter((r) => r !== id)];
}

// On the store, because a tab comes to the front by a dozen routes and each counts as using it.
useWorkspace.subscribe((s, before) => {
  if (s.activeTabId === before.activeTabId || s.activeTabId === walk?.at) return;
  // The one being left was in use, which is the only way the first tab of a run is ever known.
  if (before.activeTabId && !recent.includes(before.activeTabId)) recent = [before.activeTabId, ...recent];
  markUsed(s.activeTabId);
});

// Shift is not one of them: letting go of it between two presses only changes the direction.
const modifiers = (e: KeyboardEvent): void => {
  held = e.ctrlKey || e.metaKey || e.altKey;
  if (!held && walk) markUsed(walk.at);
};
// Guarded because tests with no DOM import App.tsx for its lists.
if (typeof window !== "undefined") {
  window.addEventListener("keydown", modifiers, { capture: true });
  window.addEventListener("keyup", modifiers, { capture: true });
  // The key is let go in whatever took the keyboard, and this window is never told.
  window.addEventListener("blur", () => {
    held = false;
    if (walk) markUsed(walk.at);
  });
}

/** Bring the next tab forward, or the one before; false where there is no tab at all. */
export function cycleTab(step: 1 | -1): boolean {
  const s = useWorkspace.getState();
  const strip = stripTabs(s).map((t) => t.id);
  // The keyboard can be in what floats over the tab in front, which is still the tab in front.
  const front = frontTab(s)?.id;
  if (strip.length === 0) return false;
  const order =
    s.appearance.tabCycle === "position"
      ? strip
      : (walk?.order.filter((id) => strip.includes(id)) ??
        byLastUsed(front ? [front, ...recent.filter((r) => r !== front)] : recent, strip));
  const from = Math.max(0, order.indexOf(front ?? ""));
  const at = order[(from + step + order.length) % order.length]!;
  walk = { order, at };
  s.setSurface("terminal");
  s.setActiveTab(at);
  // Run from the palette or from a chord with no modifier, there is nothing to let go of.
  if (!held) markUsed(at);
  return true;
}
