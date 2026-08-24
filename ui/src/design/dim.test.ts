/**
 * The dim layer's fade is reachable by the reduced-motion rule, and stays reachable.
 *
 * Spec 05.4 asks that pane dimming respect `prefers-reduced-motion`, and the way it
 * does so here is by *not* doing anything special: the blanket rule in `base.css`
 * collapses every transition in the document, and the dim layer's fade is an ordinary
 * transition sitting where that rule can see it.
 *
 * That is only true while nobody moves it. Thirty lines above, `bell-pulse` does the
 * opposite — its animation is deliberately hidden from the blanket rule inside a
 * `prefers-reduced-motion: no-preference` guard, because a fade ending on a transparent
 * border would be collapsed to nothing and the mark would never be seen. The two cases
 * look alike and want opposite treatment, and the plausible mistake is copying the
 * guarded pattern onto a transition that ends on a state the layer then holds. Under
 * reduced motion that pane should arrive dimmed immediately; guarded, it would never
 * dim at all.
 *
 * So the claim asserted is where the rule *sits*, not which text follows it. The first
 * draft of this file looked for the fade outside the `no-preference` block and found
 * the bell's block rather than a new one wrapped round `.pane-dim` — it passed against
 * a stylesheet with the mistake in it. Nesting is now read by counting braces, which
 * cannot be fooled by there being two blocks with the same query.
 *
 * Static because that is where the evidence is. jsdom applies no stylesheet and
 * composites nothing, so `panetree.dim.dom.test.tsx` — which drives the real panes —
 * can prove which pane is dimmed and by how much, and can prove nothing whatsoever
 * about whether it fades. Whether the WebView honours the system preference at all is
 * the platform's answer and is checked by hand.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;

/**
 * The stylesheet with its comments removed.
 *
 * Braces are counted below to decide what a rule is nested inside, and a `{` in prose —
 * this file's own explanation of the bell's guard, for one — would shift that count for
 * everything after it.
 */
const CSS = readFileSync(join(DESIGN, "base.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of a `@media` block, found by counting braces rather than by regex. */
function mediaBlock(query: string): string {
  const at = CSS.indexOf(`@media ${query}`);
  expect(at, `no @media ${query} block in base.css`).toBeGreaterThanOrEqual(0);
  return blockAt(CSS.indexOf("{", at));
}

/** The body of the block whose `{` is at `open`. */
function blockAt(open: number): string {
  let depth = 0;
  for (let i = open; i < CSS.length; i++) {
    if (CSS[i] === "{") depth += 1;
    else if (CSS[i] === "}") {
      depth -= 1;
      if (depth === 0) return CSS.slice(open + 1, i);
    }
  }
  throw new Error("unterminated block in base.css");
}

/** How many blocks a point in the stylesheet is inside. Zero is the top level. */
function nesting(index: number): number {
  let depth = 0;
  for (let i = 0; i < index; i++) {
    if (CSS[i] === "{") depth += 1;
    else if (CSS[i] === "}") depth -= 1;
  }
  return depth;
}

/** Where `.pane-dim` is declared, insisting there is exactly one such rule. */
function paneDimRule(): { at: number; body: string } {
  const matches = [...CSS.matchAll(/\.pane-dim\s*\{/g)];
  expect(matches.length, "base.css should declare .pane-dim exactly once").toBe(1);
  const at = matches[0]!.index!;
  return { at, body: blockAt(CSS.indexOf("{", at)) };
}

describe("the fade an inactive pane makes", () => {
  it("is_collapsed_by_the_blanket_reduced_motion_rule", () => {
    const reduce = mediaBlock("(prefers-reduced-motion: reduce)");
    // The blanket rule is what covers this, so both halves are asserted: that it
    // reaches every element, and that it overrides a declaration made elsewhere.
    expect(reduce).toMatch(/transition-duration:\s*[\d.]+m?s\s*!important/);
    expect(reduce).toMatch(/^\s*\*,/m);

    const { at, body } = paneDimRule();
    expect(body).toMatch(/transition:\s*opacity/);
    // Top level, so nothing gates it. A copy of the bell's guard would put the fade
    // inside `no-preference`, where the override does not apply — and a dim declared
    // only for people who have not asked for reduced motion is a pane that never dims
    // for the people who have.
    expect(nesting(at), ".pane-dim is nested inside an at-rule").toBe(0);
  });

  it("is_the_only_thing_the_stylesheet_decides_about_the_layer", () => {
    // `PaneTree` styles its boxes inline and sets the layer's opacity per pane from the
    // appearance record. A `.pane-dim` rule that also set `opacity` would win or lose
    // by specificity rather than by intent, and the pane's own value is the one that
    // has to hold — including the zero that means "this pane has the keyboard".
    expect(paneDimRule().body).not.toMatch(/(^|;)\s*opacity\s*:/);
  });
});
