/**
 * Which command start ⌘↑ and ⌘↓ move to.
 *
 * Pure logic, in `lib/` rather than beside the component, for the reason `sticky.ts`
 * gives: importing anything from the terminal component drags in xterm's addons, which
 * need a browser to load at all, and the choice of target is worth testing in the fast
 * node environment.
 *
 * The binding used to scroll ten lines. That reads as navigation for exactly as long as
 * no command produces more than ten lines of output, which is to say never — and a
 * control that moves the viewport a fixed distance while claiming to move between
 * commands is worse than one that is missing.
 */

/**
 * The nearest command start past the top of the viewport, or null at either end.
 *
 * Lines are passed already extracted rather than as markers, because a marker's line
 * moves under reflow: the number is only true at the moment it is read, and reading it
 * is the caller's business.
 *
 * Strictly past `viewportTop` in both directions. Anything else stalls: a viewport
 * already sitting on a mark would keep choosing that same mark, and the key would do
 * nothing at all — which is the failure this replaces, not one to reintroduce.
 *
 * Null at the ends rather than wrapping. Wrapping from the newest command to the oldest
 * moves the screen a long way for a keystroke that means "one more", and there is no
 * way to tell the two outcomes apart once it has happened.
 */
export function nextMarkLine(
  lines: number[],
  viewportTop: number,
  forward: boolean,
): number | null {
  let best: number | null = null;
  for (const line of lines) {
    // A disposed marker reports -1: its line was trimmed out of scrollback. Same
    // convention as `sticky.ts`, and treating it as line 0 would send ⌘↑ to the top of
    // the buffer for a command that is no longer in it.
    if (line < 0) continue;
    if (forward ? line <= viewportTop : line >= viewportTop) continue;
    if (best === null || (forward ? line < best : line > best)) best = line;
  }
  return best;
}
