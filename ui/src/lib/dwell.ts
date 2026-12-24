/**
 * How long a sentence the interface raised by itself stays on screen.
 *
 * There is one such rule in this product and this is it. It was written for the notice
 * rail and lived inside `App.tsx`; it moved here when the Glow toast arrived, because the
 * alternative was two numbers for one question and the reader cannot tell which surface a
 * sentence came from. A notice and a toast are the same act: Tervin says something nobody
 * asked for, and it takes it away again once it has been on screen long enough to read.
 *
 * **The design asks for a flat 4s and this is not that**, which is the one deviation worth
 * stating rather than burying. The rail carries everything from "Copied." to a two-line
 * account of why a path was refused, and one number cannot be right for both: 4s is
 * generous for two words and short for thirty. So the dwell is derived from the sentence at
 * a reading speed, with a floor under it, and the floor is 5s rather than 4 because that is
 * the number the rail has kept and moving it would change every notice in the product to
 * make one new surface match a figure in a mockup.
 *
 * Two things stop a sentence disappearing unread, and both belong to the caller rather than
 * to this module, because both are about a pointer and a window this file cannot see:
 * hovering restarts the clock, and the clock does not run while the document is hidden.
 * `shell/ToastHost.tsx`'s `NoticeToast` and `lib/toasts.ts` each do that with the number
 * this returns.
 */

/**
 * A reading speed, in words per minute.
 *
 * 200 is the usual figure for prose on a screen and is deliberately on the slow side of the
 * range quoted for it, because a notice is read cold: nobody is expecting the sentence and
 * it is often about something that just went wrong.
 */
const WORDS_PER_MINUTE = 200;

/**
 * The least time any sentence stays, however short it is.
 *
 * "Copied." is two words and would otherwise be given about half a second, which reads as a
 * flicker rather than as an answer. Five seconds is long enough to notice something
 * appeared, look at it, and finish it.
 */
export const MIN_DWELL_MS = 5_000;

/** How long this sentence is worth, at the speed above and never under the floor. */
export function dwellFor(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.max(MIN_DWELL_MS, Math.round((words / WORDS_PER_MINUTE) * 60_000));
}
