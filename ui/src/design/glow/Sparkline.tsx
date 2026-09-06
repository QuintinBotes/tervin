/**
 * A series, or the sentence that says there is none.
 *
 * The design's caption is the whole specification: *a sparkline appears only where the
 * runtime reports tokens.* Not every runtime does: a Claude Code hook reports none and an
 * ACP agent may or may not, and the honest answer where none arrived is words rather than
 * a flat line at zero. Those are two different facts about the world, and a picture that
 * draws them the same way is the interface claiming a measurement nobody took.
 *
 * `null` and a series shorter than two both take that path, and the second is not merely
 * tidiness: the design's own arithmetic divides by `a.length - 1`, so one reading produces
 * `M NaN NaN` and draws nothing at all while looking like it drew something. The refusal
 * lives here rather than inside the ported function, so `sparkline-path.ts` stays the
 * design's line unchanged.
 *
 * **`colour` is a CSS colour reference and never a literal.** No `.tsx` under this
 * directory may write a colour, so a call site passes a `--tervin-*` token wrapped in a
 * `var()`; `design/components.test.ts` scans the directory for the literal that would
 * otherwise arrive here first. It is a prop rather than a class because a sparkline in the
 * top bar is drawn in the running colour and one on a cost chart is drawn in green, and
 * both are decided by what the series *is* rather than by where it sits.
 *
 * No example of one is spelled out in this file's prose, and that is deliberate rather than
 * terse. `design/tokens.test.ts` scans source text for every custom-property read it can
 * find and requires each name to resolve; a name written in a comment is indistinguishable
 * from one written in code to that scan, so an illustrative placeholder inside the `var()`
 * reads to it as a property nothing defines. `glow.css` is where the real names are.
 *
 * **`gradient` is the same rule with two ends.** An SVG stroke cannot take a CSS gradient
 * string, so a blend has to be a paint server declared inside the element, which is what
 * `components/Mark.tsx` does for the mark. The two stops arrive from the call site for the
 * reason the stops of `.theme-swatch` do: the rule owns the geometry and the caller owns
 * which colours it runs between. A caller that passes nothing gets the flat `colour`, which
 * is what a sparkline inside a chip has always been drawn with.
 */

import { useId } from "react";
import { area, path } from "./sparkline-path";

export interface SparklineProps {
  /** Normalised to 0..1, or `null` where the runtime reported nothing. */
  series: number[] | null;
  width: number;
  height: number;
  /** A `--tervin-*` token wrapped in a `var()`. Never a literal colour. */
  colour: string;
  /**
   * Two token references the line blends between, or nothing for the flat `colour`.
   *
   * Both are `var()` reads, under the same rule as `colour`: this directory writes no
   * colour of its own at either end of a blend.
   */
  gradient?: readonly [string, string];
  /** Whether to paint the area under the line as well. */
  filled?: boolean;
}

export function Sparkline({ series, width, height, colour, gradient, filled }: SparklineProps) {
  // Per instance, because a paint server is addressed by id across the whole document: two
  // sparklines sharing one id means the second definition answers for both, and a component
  // drawn in two places at two blends would silently draw one of them.
  //
  // The colons are stripped because `useId` wraps its value in them and a `url(#…)` is a
  // fragment identifier, where a colon is legal in the attribute and unescapable in the
  // selector anything later wants to find it with.
  const paintId = `glow-sparkline-${useId().replace(/:/g, "")}`;
  const stroke = gradient ? `url(#${paintId})` : colour;

  if (!series || series.length < 2) {
    return <span className="glow-sparkline-absent">no tokens reported</span>;
  }

  return (
    <svg
      className="glow-sparkline"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      // The shape carries no information a reader could not get from the number beside it,
      // and `docs/DESIGN.md` refuses a picture standing in for a word. Announcing a path
      // would be twelve unnamed coordinates.
      aria-hidden="true"
      focusable="false"
    >
      {gradient ? (
        <defs>
          {/* Along the line rather than across it, which is the only orientation that says
              anything: the horizontal axis is time, so the blend runs from the oldest
              reading to the newest. */}
          <linearGradient id={paintId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor={gradient[0]} />
            <stop offset="1" stopColor={gradient[1]} />
          </linearGradient>
        </defs>
      ) : null}
      {/* The area keeps the flat `colour`: a fill and a stroke drawn from one paint server
          are the same colour at the same x, so the line would disappear into its own fill
          wherever the two met. */}
      {filled ? (
        <path className="glow-sparkline-area" d={area(series, width, height)} fill={colour} />
      ) : null}
      {/* After the area, so the stroke sits over its own fill rather than under it. */}
      <path
        d={path(series, width, height)}
        fill="none"
        stroke={stroke}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
