/**
 * The selectors that say an element is doing something, and the two that do not.
 *
 * Decision 1 of the v3 specification is one sentence with two enforcement points, and
 * before this file they were two copies of one list. *Gradient and glow encode state and
 * focus only* is held by `design/chrome.test.ts` over every stylesheet; *a loop runs only
 * on something live* is held by `design/motion.test.ts` over the same text. A token cannot
 * carry either rule, because the token is the same string wherever it is read: only the
 * selector reading it says whether the element is live. So both scans have to know what
 * live looks like, and `CLAUDE.md`'s own example of a defect that already happened is two
 * lists, one of them a copy, and nothing failing when they come apart.
 *
 * This is a module rather than an export from one of the two test files because importing
 * a vitest file registers its suites inside the importing file, so the chrome suite would
 * have run a second time inside the motion suite. `ui/src/design` is not `ui/src/lib`, so
 * `lib/exports.reachable.test.ts` does not reach here; the rule it enforces is kept by
 * hand instead, and both exports below have readers named in their own comments.
 *
 * **The lists are two rather than one, and the split is the point.** The eight below are
 * states: something is running, waiting, chosen, focused or current. The three in
 * `GRADIENT_AT_REST_SELECTORS` are not states at all, and what they may carry is
 * different, so a single list would have quietly licensed a loop on an idle button.
 *
 * **The two functions at the foot are here for the same reason the lists are.** Both scans
 * have to read a selector rather than only compare it, and both were doing it with
 * `String.includes`, which cannot tell `.is-running` from `:not(.is-running)` and cannot
 * tell an element from its descendant. One implementation, read by both, is what stops the
 * two answers drifting apart.
 */

/**
 * Live, focused or chosen, in the specification's own words plus the ARIA states the
 * product already draws a selection with.
 *
 * Read by `chrome.test.ts` (as half of what may paint with the gradient or cast a glow),
 * by `motion.test.ts` (as the whole of what a loop may be read from, and as the set the
 * reduced-motion block must stop), and by the Glow component tests from Task 4 on.
 *
 * `base.css` lists exactly these inside its `prefers-reduced-motion: reduce` block at
 * `animation: none`, and `the_reduced_motion_block_stops_exactly_the_live_states` compares
 * the two, so the stylesheet cannot drift from this array either.
 */
export const LIVE_STATE_SELECTORS = [
  ".is-running",
  ".is-waiting",
  ".is-selected",
  "[data-live]",
  ":focus-visible",
  "[aria-current]",
  '[aria-pressed="true"]',
  '[aria-selected="true"]',
] as const;

/**
 * The three elements that carry the gradient at rest, which is not the same permission.
 *
 * A primary button is filled with the accent because that is what a primary button is,
 * and the mark is the one place the gradient is the product's identity rather than a
 * state: it is Tervin's own glyph and it is drawn once. `chrome.test.ts` reads these
 * beside the eight above, because the rule it holds is about paint.
 *
 * **`.tervin-mark` is on this list for a rule no stylesheet census can see, and that is
 * worth saying rather than leaving somebody to find.** The mark's blend is a
 * `<linearGradient>` inside the component and its bloom is an SVG `filter`, both in
 * `components/Mark.tsx`; what `base.css` carries is one `opacity`, reading
 * `--tervin-mark-glow`, which the chrome sets to zero where it does not glow. So the scan
 * over the sheets finds nothing here to allow or refuse, and the name is permission held
 * open for a shape the scan cannot reach. The argument that this is an identity rather
 * than a state is `docs/DESIGN.md`'s mark section, which is also where the geometry, the
 * two stops and both glow tokens are written down.
 *
 * **A second gradient the census cannot see is deliberately *not* on this list**, and the
 * difference is the whole rule. `shell/TokenSparkline.tsx` strokes its line with the same
 * shape the mark uses, a `<linearGradient>` of two token stops declared inside the SVG, so
 * the scan over the sheets finds nothing there either. It needs no permission here because
 * the element is not idle: `TokenSparkline` returns `null` unless a running Thread is
 * reporting tokens, so the blend exists exactly while something is happening and is a state
 * by construction rather than by a selector. What a name on this list buys is paint on
 * something at *rest*, and adding one for a component that cannot be at rest would make the
 * list mean nothing.
 *
 * **`.glow-bar-fill` is the third and it was added with the Glow primitives**, so the
 * argument for it is written here rather than left as a precedent somebody infers. The bar
 * is the acceptance-criteria meter: its denominator is the number of criteria a person
 * wrote in the spec, and with none written there is no bar at all. What the gradient draws
 * there is a *proportion*, which is what the element is, in the same way the fill is what a
 * primary button is, not a state it has entered and not focus. The alternative readings
 * were both worse: keying it on `[data-live]` would make the meter appear only while the
 * task runs, which is when a reader least needs to check it, and painting it in the flat
 * accent would leave the one measurement in the product drawn in the colour that everywhere
 * else means *this needs you*.
 *
 * **`motion.test.ts` deliberately does not read this list.** None of these three says
 * anything is happening, and an animation running forever on an idle button is exactly the
 * ambient motion `CLAUDE.md` lists as an instant reject. A loop may sit on a state; it may
 * not sit on an identity. That is what keeps this list from being the loophole a growing
 * one would otherwise become: a name added here buys paint and never movement.
 */
export const GRADIENT_AT_REST_SELECTORS = [
  ".is-primary",
  ".tervin-mark",
  ".glow-bar-fill",
] as const;

/**
 * One complex selector with every `:not(...)` argument taken out.
 *
 * `:not(.is-selected)` says the element is *not* selected, and a scan asking whether a
 * selector names a live state read it as one: `.glow-chip:not(.is-selected):hover` was
 * licensed to paint the gradient by the very class that says it is idle. Negation is the
 * one place a state name means the opposite of itself, so it is removed before either
 * question is asked. Read by `chrome.test.ts` and by `motion.test.ts`, each with a line in
 * its own positive control proving a negated state no longer counts.
 *
 * Four passes rather than a loop to exhaustion: `:not(:not(x))` is legal and nothing here
 * nests further, and an unresolved remainder leaves the state visible, which fails the
 * scans loudly rather than passing them quietly.
 */
export function withoutNegations(selector: string): string {
  let out = selector;
  for (let pass = 0; pass < 4 && out.includes(":not("); pass++) {
    out = out.replace(/:not\([^()]*\)/g, "");
  }
  return out;
}

/**
 * Whether a reduced-motion rule on `stopSelector` reaches a loop declared on `loopSelector`.
 *
 * The pairing used to be `loopSelector.includes(stopSelector)`, which is true by text and
 * can be false in the cascade. `.glow-pill[data-live] .glow-pill-dot` contains
 * `[data-live]` and the pill is what carries the attribute; a rule on `[data-live]` sets
 * `animation: none` on the *pill*, and the dot goes on pulsing. So the question asked here
 * is the one the browser asks: does the stopping selector match the element the loop is on,
 * or an ancestor of it.
 *
 * `S` matches the element, so it has to appear in the loop selector's last compound; `S *`
 * matches a descendant, so it has to appear in one of the compounds before it. `base.css`
 * writes both forms for every live state, which between them cover the element and every
 * ancestor of it, and that is what `the_reduced_motion_block_stops_exactly_the_live_states`
 * holds the block to.
 *
 * Split on the combinators, which is enough for the selectors this product writes and is
 * deliberately not a selector parser: an attribute value containing a space would be split
 * wrongly, and there is none here.
 */
export function stopsAnimationOn(loopSelector: string, stopSelector: string): boolean {
  const descendant = stopSelector.endsWith(" *");
  const state = descendant ? stopSelector.slice(0, -2).trim() : stopSelector;

  return loopSelector.split(",").every((branch) => {
    const compounds = withoutNegations(branch)
      .split(/\s*[>+~]\s*|\s+/)
      .filter(Boolean);
    if (compounds.length === 0) return false;
    const where = descendant ? compounds.slice(0, -1) : compounds.slice(-1);
    return where.some((compound) => compound.includes(state));
  });
}
