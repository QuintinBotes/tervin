/**
 * How far a pane's viewport is from the live end of its output.
 *
 * Pure logic, in `lib/` rather than beside the component, for the reason `sticky.ts`
 * gives above its own function: importing anything from the terminal component drags in
 * xterm's addons, which need a browser to load at all. The wording below is read by the
 * person who scrolled up in a build log, so it is worth being able to test it without
 * standing up a terminal to do it.
 *
 * WHAT TERVIN DOES NOT OWN HERE, because the honest half of this feature is which half
 * is somebody else's. Holding position while output streams is xterm's: its buffer
 * advances the viewport only when the viewport is already at the bottom, and decrements
 * it again when scrollback is trimmed, so a pane scrolled up stays where it was put.
 * Returning to the bottom when you type is xterm's too — `scrollOnUserInput`, on by
 * default. Tervin's contribution is to pin both as guarantees in a test, to expose the
 * second as a setting, and to say how far behind you are, which xterm has no opinion
 * about.
 */

import { t } from "./strings";

/**
 * Lines below the bottom of the viewport: 0 when the pane is at the live end.
 *
 * `viewportY` is the buffer row at the top of the screen and `baseY` is the row that
 * would be at the top if nothing were scrolled, so their difference is the distance in
 * either reading — rows above the screen, or rows below it — because the screen is the
 * same height at both ends of the subtraction.
 *
 * Clamped at zero rather than trusted. The two values are read from a live buffer in
 * separate property accesses, and a negative distance is not a state to render a
 * sentence about; it is a read that raced a reflow, and the next frame corrects it.
 */
export function linesBehind(viewportY: number, baseY: number): number {
  const behind = baseY - viewportY;
  if (!Number.isFinite(behind) || behind < 0) return 0;
  return behind;
}

/**
 * The distance, in words, for a strip that offers to close it.
 *
 * Digits are unseparated on purpose. This string is a live counter beside a button — it
 * changes with every frame of output while the user is scrolled up — and a thousands
 * separator is the one character in it that would differ by locale, which makes the
 * sentence a screen reader announces depend on where the machine is set up rather than
 * on what the terminal is doing. The strip draws it in `.tabular`, so the digits keep
 * their column as the number climbs.
 */
export function describeBehind(behind: number): string {
  return t("viewport.linesBelow", { n: behind });
}

/**
 * How far off the bottom a scroll container may be and still count as at the bottom.
 *
 * Two pixels, and the number is about rounding rather than about tolerance. A scroll
 * container's `scrollHeight` is an integer while `scrollTop` and `clientHeight` are
 * fractional on a 2x display, so a container scrolled fully down reports a remainder of
 * up to one device pixel — half a CSS pixel here, and the browser rounds in either
 * direction. One pixel would be exactly the boundary; two is the smallest value that is
 * not, and it is far below a line of 12px mono, so no reading of it can swallow a line
 * the user is still holding position above.
 */
const LIVE_END_SLACK_PX = 2;

/**
 * Whether a scroll container is at its live end, which is what decides whether new
 * content is followed.
 *
 * The rule spec 21.2 states — *no autoscroll unless already pinned to the bottom* — is
 * this predicate and nothing else. A log surface is exactly where someone is scrolled up
 * reading, and being yanked to the bottom loses their place; so the question is asked of
 * the container *before* the new lines are laid out, and following is what happens only
 * when the answer was yes.
 *
 * Pure and here rather than inside the component for `linesBehind`'s reason above: the
 * decision is worth being able to test without a browser that lays anything out, and
 * jsdom lays out nothing at all — every one of these three numbers is zero there, which
 * would make an assertion made through a mounted element vacuous.
 */
export function atLiveEnd(scrollTop: number, scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight - scrollTop - clientHeight <= LIVE_END_SLACK_PX;
}
