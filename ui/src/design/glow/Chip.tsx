/**
 * Five chips at two rungs, and only one of them is a control.
 *
 * A **filter** is pressed: it narrows a list and it says whether it is on. A **stat** is a
 * count with an optional shape beside it. A **runtime tag** and a **task key** are labels:
 * `CC`, `AUTH-101`, machine vocabulary in the chrome's mono face, and neither is
 * something a person can act on. A **count** is the fifth and is a label too: the number
 * beside a column's name.
 *
 * **The count is its own kind because a number is not machine vocabulary.** It drew as a
 * `key` and inherited that tag's uppercase and its 0.06em, which do nothing to `12` and
 * make it a shade of grey quieter than the design's: `Tervin.dc.html` line 128 sets this
 * chip in `--ink2` at the metadata rung with no transform and no tracking. Its height is
 * the one figure not taken from there. The mockup draws 24 and the six control rungs in
 * this product are 20, 28, 32, 36, 44 and 56, so it takes the 20 it already had rather
 * than adding a seventh rung for one chip; `docs/DESIGN.md` argues why the rungs are
 * shared, and four pixels on a label inside a 44px band is the cheaper of the two.
 *
 * **That difference decides the element, not just the class.** A tag rendered as a button
 * is a focus stop in the tab order that does nothing when it is reached, and a pointer
 * cursor over a word that is not a link. So `filter` and `stat` are `<button>` and the two
 * tags are `<span>`, and the type does not offer `onPress` a way to arrive on a tag.
 *
 * **A badge glows only while its count is live.** `CLAUDE.md`'s instant rejects admit a
 * tinted stat badge and refuse an ambient glow on anything idle, which is exactly the line
 * `live` draws: the caller says the number is still moving, and the stylesheet reads
 * `[data-live]`, one of `design/live.ts`'s eight, for the glow. Nothing here loops.
 */

import { Sparkline } from "../tervin/Sparkline";

/** Which of the five this chip is. */
export type ChipKind = "filter" | "stat" | "runtime" | "key" | "count";

export interface ChipProps {
  kind: ChipKind;
  label: string;
  /** The scope's full meaning when its filter label is abbreviated. */
  title?: string;
  /** Whether a filter is on. Meaningless on the other three. */
  selected?: boolean;
  /** A count beside a stat chip's label. */
  badge?: string;
  /**
   * Whether the badge's count is still moving.
   *
   * The one thing that lets a chip glow, and it is the caller's claim rather than
   * something this component can work out: a count of 3 is the same number whether three
   * agents are running or three runs finished this morning.
   */
  live?: boolean;
  /** A normalised series for a stat chip, or nothing where none was reported. */
  sparkline?: number[];
  onPress?: () => void;
}

export function Chip({ kind, label, title, selected, badge, live, sparkline, onPress }: ChipProps) {
  const classes = ["glow-chip", `is-${kind}`];
  if (selected) classes.push("is-selected");

  const body = (
    <>
      {label}{kind === "filter" && badge !== undefined ? " " : null}
      {badge !== undefined ? (
        <span className="glow-chip-badge tabular" data-live={live ? "" : undefined}>
          {badge}
        </span>
      ) : null}
      {/* The sparkline decides for itself whether there is a series worth drawing, and
          says "no tokens reported" when there is not, so a chip with no series simply
          does not ask for one rather than drawing a flat line at zero. */}
      {sparkline ? (
        <Sparkline series={sparkline} width={40} height={20} colour="var(--tervin-role-coder)" />
      ) : null}
    </>
  );

  if (kind === "runtime" || kind === "key" || kind === "count") {
    return <span className={classes.join(" ")}>{body}</span>;
  }

  return (
    <button
      type="button"
      title={title}
      className={classes.join(" ")}
      aria-pressed={kind === "filter" ? Boolean(selected) : undefined}
      onClick={onPress}
    >
      {body}
    </button>
  );
}
