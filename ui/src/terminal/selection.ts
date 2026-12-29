/** Two things a pane does with xterm's selection (#978): a rectangle, and lines put back together. */

import type { Terminal } from "@xterm/xterm";
import { rejoin } from "../lib/rejoin";

/** Pixels the pointer goes before an Option press is a drag. A click by hand moves one or two. */
const DRAG = 4;

const presses = new WeakSet<Event>();

/** Whether a press was made by `rectangleFrom`, and so is xterm's to handle. */
export const startsRectangle = (event: Event): boolean => presses.has(event);

/**
 * Let an Option press become a rectangle if the pointer is dragged. Returns what stops waiting.
 *
 * Option-click widens the click, and the pane keeps the press from xterm to do it, which also
 * kept xterm's own rectangle from ever starting. So the press is given to xterm again, where it
 * was made, once there is a drag; the move that shows it reaches xterm next.
 */
export function rectangleFrom(press: MouseEvent): () => void {
  const target = press.target;
  const onMove = (event: MouseEvent) => {
    if (!(event.buttons & 1)) return stop();
    if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < DRAG) return;
    stop();
    const again = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      altKey: true,
      button: 0,
      buttons: 1,
      // One press, whatever the click count was: a second would be a word and not a rectangle.
      detail: 1,
      clientX: press.clientX,
      clientY: press.clientY,
    });
    presses.add(again);
    target?.dispatchEvent(again);
  };
  const stop = () => {
    window.removeEventListener("mousemove", onMove, true);
    window.removeEventListener("mouseup", stop, true);
  };
  window.addEventListener("mousemove", onMove, true);
  window.addEventListener("mouseup", stop, true);
  return stop;
}

/** How many cells text takes in this terminal, by the widths it draws with. */
export function cellWidth(term: Terminal): (text: string) => number {
  const widths = (term as unknown as { _core?: { unicodeService?: { getStringCellWidth(s: string): number } } })
    ._core?.unicodeService;
  return (text) => widths?.getStringCellWidth(text) ?? text.length;
}

/**
 * The grid's selection with the lines a program broke at the edge put back together, or null
 * for a rectangle, whose rows were never one line.
 *
 * xterm does not say which kind a selection is. So the text a selection of whole lines would
 * have is read from the same two ends, and anything else is a rectangle.
 */
export function rejoinSelection(term: Terminal): { text: string; joined: number } | null {
  const at = term.getSelectionPosition();
  if (!at) return null;
  const lines: string[] = [];
  for (let y = at.start.y; y <= at.end.y; y++) {
    const row = term.buffer.active.getLine(y);
    const text =
      row?.translateToString(true, y === at.start.y ? at.start.x : 0, y === at.end.y ? at.end.x : undefined) ?? "";
    if (row?.isWrapped && lines.length > 0) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  // xterm hands a selection over with its non-breaking spaces made ordinary.
  const whole = lines.map((line) => line.replace(/\u00a0/g, " "));
  if (whole.join("\n") !== term.getSelection()) return null;
  return rejoin(whole, term.cols, cellWidth(term), at.start.x);
}
