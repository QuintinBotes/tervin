/**
 * Keeping the mouse from the programs in one pane (#978), so a drag selects text and the wheel
 * scrolls in a program that asked for them.
 *
 * xterm has no option for it. What it has inside is the mode the program last asked for, and
 * everything reads that: whether a drag selects, whether the wheel is reported, and
 * `term.modes.mouseTrackingMode`, which Tervin's own clicks ask. So the mode is held at none
 * and the program's request is remembered, to be put back when the mouse is given back.
 */

import type { Terminal } from "@xterm/xterm";

interface MouseService {
  activeProtocol: string;
  onProtocolChange(listener: () => void): { dispose(): void };
}

/** What gives the mouse back to a terminal's programs, for each terminal it is kept from. */
const kept = new WeakMap<Terminal, () => void>();

export const mouseKept = (term: Terminal): boolean => kept.has(term);

/** Keep the mouse from this terminal's programs, or give it back. False where xterm has no such mode. */
export function keepMouse(term: Terminal, keep: boolean): boolean {
  if (keep === mouseKept(term)) return true;
  if (!keep) {
    kept.get(term)!();
    kept.delete(term);
    return true;
  }
  const mouse = (term as unknown as { _core?: { coreMouseService?: MouseService } })._core?.coreMouseService;
  if (typeof mouse?.activeProtocol !== "string" || typeof mouse.onProtocolChange !== "function") return false;
  let asked = mouse.activeProtocol;
  let ours = false;
  const hold = () => {
    ours = true;
    mouse.activeProtocol = "NONE";
    ours = false;
  };
  const sub = mouse.onProtocolChange(() => {
    if (ours) return;
    asked = mouse.activeProtocol;
    if (asked !== "NONE") hold();
  });
  hold();
  kept.set(term, () => {
    sub.dispose();
    mouse.activeProtocol = asked;
  });
  return true;
}
