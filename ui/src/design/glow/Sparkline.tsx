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
 */

import { area, path } from "./sparkline-path";

export interface SparklineProps {
  /** Normalised to 0..1, or `null` where the runtime reported nothing. */
  series: number[] | null;
  width: number;
  height: number;
  /** A `--tervin-*` token wrapped in a `var()`. Never a literal colour. */
  colour: string;
  /** Whether to paint the area under the line as well. */
  filled?: boolean;
}

export function Sparkline({ series, width, height, colour, filled }: SparklineProps) {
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
      {filled ? (
        <path className="glow-sparkline-area" d={area(series, width, height)} fill={colour} />
      ) : null}
      {/* After the area, so the stroke sits over its own fill rather than under it. */}
      <path
        d={path(series, width, height)}
        fill="none"
        stroke={colour}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
