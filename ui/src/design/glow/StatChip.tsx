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
 * **A tinted badge with the chip's own glyph in it, and the figure beside it over its
 * label.** `CLAUDE.md` rejects *an icon in a coloured circle as decoration* and admits this
 * shape in the same sentence: "a stat chip badge is tinted, and glows only while its count
 * is live". The count used to live inside the disc, on the argument that a glyph there
 * would be decoration on a number that already said everything; what that argument missed
 * is that a 24px three-digit figure is about 43px wide and the disc is 40, so a count of
 * 100 clipped itself. `Tervin.dc.html` line 120 stacks the figure over the label beside the
 * disc, and the glyph is what tells five chips in a row apart at a glance. The mockup
 * leaves its own `s.icon` as a slot with no table behind it, so which glyph each chip takes
 * is the caller's and is named at the call site.
 *
 * **The sparkline is absent rather than flat when there is no series.** `Sparkline` draws
 * the words "no tokens reported" for a null or one-point series, because a flat line at zero
 * is a measurement and "nothing was reported" is not one. This component passes what it was
 * given and adds nothing.
 *
 * The figure is set tabular at 24/600 so that a count going from 9 to 10 does not move the
 * label under it, and so that a row of five chips reads as a row.
 */

import type { ReactNode } from "react";
import { Sparkline } from "../tervin/Sparkline";

/** The five colours a stat chip can take, as classes rather than as a colour. */
export type StatTone = "cyan" | "green" | "amber" | "violet" | "neutral";

/** The three that have a glow token, which is the same three the design blooms. */
export type LiveTone = "cyan" | "amber" | "violet";

export type StatChipProps = {
  /** The count, already formatted: `12`, `$4.10`, `2m 14s`. */
  value: string;
  /** What it counts: "Agents active". */
  label: string;
  /**
   * The glyph in the disc, which is what tells five chips in a row apart at a glance.
   *
   * An element rather than a name, because the icon set is not this component's to know:
   * `icons.tsx` draws every glyph in `currentColor` and the disc supplies the colour, so a
   * caller passes `<IconAgents size={18} />` and nothing here branches.
   */
  icon: ReactNode;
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

export function StatChip({ value, label, series, tone, live, icon }: StatChipProps) {
  return (
    <div className={`glow-stat is-${tone}`}>
      {/* `aria-hidden`, because the label beside it is the same fact in words and an icon
          that announced itself would be that fact said twice. */}
      <span className="glow-stat-badge" data-live={live ? "" : undefined} aria-hidden="true">
        {icon}
      </span>
      <span className="glow-stat-figures">
        <span className="glow-stat-value">{value}</span>
        <span className="glow-stat-label">{label}</span>
      </span>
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
