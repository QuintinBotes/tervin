/**
 * The exit duration, mirrored from the stylesheet because a component has to outlive
 * its own animation.
 *
 * An enter needs no number in TypeScript: the element is mounted, the keyframe runs, and
 * nothing has to know how long it took. An exit does. The element has to stay in the tree
 * until the animation is over, so something in JavaScript has to know when that is, and
 * there are only three ways to know:
 *
 * 1. **Listen for `animationend`.** No duplicated number, and one failure that matters: if
 *    the event never arrives the element never leaves. A browser or an extension that
 *    disables animations outright fires nothing, and the modal is then stuck on screen
 *    after the caller believes it closed. A dialog nobody can dismiss is a worse defect
 *    than a number written twice.
 * 2. **Read the computed duration.** `getComputedStyle(el).animationDuration` resolves the
 *    `var()` correctly in a browser and returns `""` under jsdom, which resolves no
 *    custom property at all, so every test would exercise a fallback path the product
 *    never takes.
 * 3. **Mirror the number, and check the mirror.** Which is this.
 *
 * `exit-timing.test.ts` beside this file does this for the toast, so a duration changed in
 * `Toast.tsx`'s class string fails there rather than leaving a card that vanishes before its animation
 * finishes.
 *
 * **Nothing here times an enter**, and there is deliberately no `MODAL_ENTER_MS`. An enter
 * that drifted from its rung would go unnoticed; this is the only duration a
 * component has a reason to know.
 */

/**
 * `--motion-toast-out`, in milliseconds.
 *
 * A toast leaves at 200 while attention has already moved back to the work, which is 40ms
 * under the 240 it arrived over.
 */
export const TOAST_EXIT_MS = 200;
