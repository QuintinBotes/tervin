/**
 * The design's own sparkline path function, ported rather than rewritten.
 *
 * **The file is `sparkline-path.ts` and not `sparkline.ts`, and the reason is a bug rather
 * than a preference.** macOS formats APFS case-insensitively by default, so
 * `import { Sparkline } from "./Sparkline"` resolves `./Sparkline.ts` before it ever tries
 * `./Sparkline.tsx`, and on that filesystem `./Sparkline.ts` *is* `sparkline.ts`. The
 * component then imports this module, finds no `Sparkline` export in it, and React renders
 * `undefined`, which fails at mount with a message about default and named imports that
 * points nowhere near the cause. Two modules in one directory whose names differ only in
 * case are a trap on the only platform this product is tested on.
 *
 * `Components.dc.html` line 302 is one line of JavaScript, and it is the line that decides
 * where every point in every sparkline and every line chart in this product lands:
 *
 * ```js
 * const path = (a, w, h) => a.map((v, i) => (i ? "L" : "M") + (i * (w / (a.length - 1))).toFixed(1) + " " + (h - 1 - v * (h - 2)).toFixed(1)).join(" ");
 * ```
 *
 * It is copied here with its arithmetic untouched and types added, because a re-derivation
 * would be a second implementation free to disagree with the design in the fourth decimal
 * place and nobody would ever look. `sparkline.dom.test.tsx` runs it over the design file's
 * own `SP` sample at the design file's own 88 by 26 and compares the string.
 *
 * The three things the arithmetic says, so a later reader does not have to re-derive them:
 *
 * - **The values are already normalised to 0..1.** Nothing here scales a series; the caller
 *   does, and a value outside that range draws outside the box rather than being clamped.
 *   That is the honest direction: a point off the top of a 26px strip can be seen, and a
 *   clamped one silently reports a number that was not measured.
 * - **The horizontal step is `w / (n - 1)`**, so the first point sits on the left edge and
 *   the last on the right, whatever the length. A series of one divides by zero, which is
 *   why the caller must refuse it before calling; `Sparkline` draws the words
 *   "no tokens reported" instead.
 * - **The vertical is `h - 1 - v * (h - 2)`**, which reserves half a stroke at the top and
 *   half at the bottom of a 1.5px line. That is what keeps a value of 1 from being clipped
 *   by the viewBox rather than drawn against it.
 */

/**
 * One SVG path, as the design draws it.
 *
 * @param a normalised values, 0 at the bottom of the box and 1 at the top
 * @param w the box's width in user units
 * @param h the box's height in user units
 */
export function path(a: readonly number[], w: number, h: number): string {
  return a
    .map(
      (v, i) =>
        (i ? "L" : "M") +
        (i * (w / (a.length - 1))).toFixed(1) +
        " " +
        (h - 1 - v * (h - 2)).toFixed(1),
    )
    .join(" ");
}

/**
 * The same line closed into an area, which is what the filled variant paints under it.
 *
 * `Components.dc.html` writes this at the call site as `path(SP, 88, 26) + " L88 26 L0 26
 * Z"`, with the two numbers repeated from the arguments. Written as a function they are
 * the arguments, which is the one change made to the port and it removes the failure that
 * spelling invites: a chart resized in one of the three places it is written.
 */
export function area(a: readonly number[], w: number, h: number): string {
  return `${path(a, w, h)} L${w} ${h} L0 ${h} Z`;
}
