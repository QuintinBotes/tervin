/**
 * The acceptance-criteria meter, and the one bar in this product with a denominator.
 *
 * **A progress bar whose denominator is not the criteria you wrote is on `CLAUDE.md`'s
 * list of instant rejects**, and `docs/INDICATION.md` argues the general case: none of the
 * product's progress sources can name a total. A directory walk does not know how many
 * files it will find; a `DELETE` reports its rows when it commits. `TaskProgress` carries
 * `done` and a `unit` and deliberately no `total`, and
 * `progress_is_a_count_that_no_bar_can_be_drawn_from` holds that on the wire format.
 *
 * This bar is the exception, and what earns it is that a person typed the denominator: the
 * acceptance criteria in a spec. Which is exactly why **there is no track at all when none
 * were written.** An empty track at 0% is a picture of a measurement that does not exist,
 * and it is what the design file's own fourth swatch draws, a track with the label "no
 * criteria", which is the one place the pixel authority is not followed here: a bar that
 * says "no criteria" is still a bar, and a reader glancing down a column of them sees a
 * task at zero rather than a task nobody has specified.
 *
 * **The absence is said in words rather than drawn as nothing.** Rendering `null` was the
 * first answer and it is the wrong one for the same reason the empty track is: a card with
 * no meter and a card whose meter has not loaded look identical, and "this spec has no
 * acceptance criteria" is a fact worth reading. So the sentence is rendered, in the muted
 * mono the rest of the bar's own metering is set in, with no track behind it and nothing
 * for a `title` to add.
 *
 * The percentage is rounded for the label and exact in the ARIA values. Rounding is a
 * display decision (33.333…% is noise at 11.5px) and nothing that is read aloud is
 * rounded, because `aria-valuenow` and `aria-valuemax` carry the two integers themselves.
 */

export interface BarProps {
  /** How many acceptance criteria are met. */
  met: number;
  /** How many were written. Zero means there is no bar to draw. */
  written: number;
}

/**
 * What a spec with no acceptance criteria says instead of drawing a meter.
 *
 * A constant rather than a prop: it is the same fact everywhere and one sentence is what
 * stops it becoming "no criteria", "none written" and "not specified" in three panels.
 */
const NO_CRITERIA = "no acceptance criteria written";

export function Bar({ met, written }: BarProps) {
  // The words and no track. Not a `title` as well: there is nothing a tooltip could add to
  // a sentence that is already on screen, and a tooltip on plain text is a target nobody
  // can find.
  if (written === 0) return <span className="glow-bar-absent">{NO_CRITERIA}</span>;

  const proportion = met / written;
  // `Math.round` for the label only. The two integers below it are what a screen reader
  // and the tooltip carry, so the rounding never reaches anything a person acts on.
  const percent = `${Math.round(proportion * 100)}%`;
  const said = `${met} of ${written} acceptance criteria met`;

  return (
    <>
      <span className="glow-bar-label">{percent}</span>
      <div
        className="glow-bar"
        role="progressbar"
        // The scale is the spec's rather than an invented 0..100, which is the whole of
        // what makes this bar honest: `aria-valuemax` is a number somebody typed.
        aria-valuenow={met}
        aria-valuemin={0}
        aria-valuemax={written}
        aria-label={said}
        // The track is 6px tall and has nowhere to write the two numbers, so the tooltip
        // carries them for a pointer while the label above carries the percentage for a
        // glance. This is not a disabled control's reason: nothing here is refused, and
        // the sentence is available three ways.
        title={said}
      >
        <span className="glow-bar-fill" style={{ width: percent }} />
      </div>
    </>
  );
}
