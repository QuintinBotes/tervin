/**
 * One number worth glancing at, with the shape of its recent history beside it.
 *
 * **The badge glows only while the count is live, and three tones can be live at all.**
 * `applyChrome` writes three glow tokens because the design specifies a bloom for three
 * states, and all three are things happening now: running, waiting on you, a spec
 * executing. A green count is a record of something that finished and a grey one is a count
 * of nothing in particular, so neither can be live. That is said in the type rather than
 * left as a tone with no rule to reach: `live` is only accepted alongside `cyan`, `amber`
 * and `violet`, and a green chip that tried to glow is a compile error rather than a
 * silently missing box-shadow.
 *
 * **A tinted badge with a number in it, never an icon in a coloured circle.** `CLAUDE.md`
 * lists the second as an instant reject and admits the first by name. The count is what the
 * disc is for; a glyph in there would be decoration on top of a number that already says
 * everything.
 *
 * **The sparkline is absent rather than flat when there is no series.** `Sparkline` draws
 * the words "no tokens reported" for a null or one-point series, because a flat line at zero
 * is a measurement and "nothing was reported" is not one. This component passes what it was
 * given and adds nothing.
 *
 * The figure is set in tabular mono at 24/600 so that a count going from 9 to 10 does not
 * move the label under it, and so that a row of five chips reads as a row.
 */

import { Sparkline } from "./Sparkline";

/** The five colours a stat chip can take, as classes rather than as a colour. */
export type StatTone = "cyan" | "green" | "amber" | "violet" | "neutral";

/** The three that have a glow token, which is the same three the design blooms. */
export type LiveTone = "cyan" | "amber" | "violet";

export type StatChipProps = {
  /** The count, already formatted: `12`, `$4.10`, `2m 14s`. */
  value: string;
  /** What it counts: "Agents active". */
  label: string;
  /** The recent history, or `null` where nothing has been reported. */
  series?: number[] | null;
} & (
  | { tone: LiveTone; live?: boolean }
  | { tone: Exclude<StatTone, LiveTone>; live?: never }
);

/**
 * The sparkline's box, which is the design's own 60 by 24.
 *
 * Written here rather than in the stylesheet because an `<svg>`'s `width` and `height` are
 * attributes on the element, and a component drawing a chart has to know its own box to
 * compute a path through it at all.
 */
const SPARK_WIDTH = 60;
const SPARK_HEIGHT = 24;

export function StatChip({ value, label, series, tone, live }: StatChipProps) {
  return (
    <div className={`glow-stat is-${tone}`}>
      {/* The count is inside the badge and is also the accessible text, so the disc adds a
          colour to a number rather than being a second thing to announce. */}
      <span className="glow-stat-badge" data-live={live ? "" : undefined}>
        <span className="glow-stat-value">{value}</span>
      </span>
      <span className="glow-stat-label">{label}</span>
      {series === undefined ? null : (
        <span className="glow-stat-spark">
          <Sparkline
            series={series}
            width={SPARK_WIDTH}
            height={SPARK_HEIGHT}
            colour="currentColor"
            filled
          />
        </span>
      )}
    </div>
  );
}
