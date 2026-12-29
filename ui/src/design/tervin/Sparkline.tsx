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
 * **`colour` is a CSS colour reference and never a literal**, and it defaults to the
 * primary colour. It is a prop rather than a class because a sparkline in a Thread card is
 * drawn in the colour of the Thread's state and one on a cost chart in another, both decided
 * by what the series *is* rather than by where it sits. The line is flat: an SVG stroke
 * cannot take a CSS gradient, and a blend would be decoration on something that is not
 * running.
 */

import { path, area } from "./sparkline-path";
import { t } from "../../lib/strings";

export interface SparklineProps {
  /** Normalised to 0..1, or `null` where the runtime reported nothing. */
  series: number[] | null;
  width: number;
  height: number;
  /** A theme token wrapped in a `var()`, or `currentColor`. Never a literal colour. */
  colour?: string;
  /** Whether to paint the area under the line as well. */
  filled?: boolean;
}

export function Sparkline({ series, width, height, colour = "var(--primary)", filled }: SparklineProps) {
  if (!series || series.length < 2) {
    return (
      <span data-slot="sparkline-absent" className="text-xs text-muted-foreground">{t("sparkline.noTokensReported")}</span>
    );
  }

  return (
    <svg
      data-slot="sparkline"
      className="block"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      // The shape carries no information a reader could not get from the number beside it.
      // Announcing a path would be twelve unnamed coordinates.
      aria-hidden="true"
      focusable="false"
    >
      {/* The area first, so the stroke sits over its own fill. */}
      {filled ? (
        <path
          data-slot="sparkline-area"
          d={area(series, width, height)}
          fill={colour}
          fillOpacity={0.28}
        />
      ) : null}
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
