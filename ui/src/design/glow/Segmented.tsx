/**
 * One choice out of a short closed set, with the unmet ones saying why on their own faces.
 *
 * **That last part is the whole component.** The design sheet's caption is *a segment whose
 * need is unmet says so on its own face*, and the two obvious alternatives are both worse:
 * a greyed option still labelled "gVisor" is a control a reader will keep pressing, and a
 * hidden one is a capability the product has quietly stopped mentioning. The label becomes
 * the reason, "runsc not reported by docker", at the chip rung so a sentence fits in a
 * segment, and `aria-label` keeps the option's own name attached to it for a screen reader,
 * which is the half the visible swap would otherwise lose.
 *
 * Two different facts can disable this control and both are rendered. An option's `unmet`
 * is about that choice; the group's `disabledReason` is about the control, "No Thread is
 * attached to this pane", and a segmented control with no Thread behind it is not offering
 * three choices with one problem, it is offering none.
 *
 * `tablist` and `tab` rather than a radio group, because that is what this is: one of a
 * short set, always exactly one chosen, laid out in a row. A radio group announces a count
 * and a position in it, which is right for a form and wrong for a two-way switch between
 * Agent and Terminal.
 */

import { useId } from "react";

export interface SegmentedOption {
  id: string;
  label: string;
  /**
   * Why this option cannot be chosen, in the words the reader sees in its place.
   *
   * A sentence rather than a flag: "No image set in Settings" tells somebody what to do,
   * and `available: false` tells them nothing at all.
   */
  unmet?: string;
}

/**
 * Which rung. Roles rather than sizes, the same vocabulary `Button`'s four are named in.
 *
 * `form` is a control in a form: 36 tall, the button corner, the control type rung. It is
 * the default and it is what Settings and the launch modal's isolation picker are.
 * `chip` is a switch that sits in a chrome band beside metadata — 28 tall, the chip corner,
 * the metadata type rung — which is what `Tervin.dc.html:255` draws for the composer's
 * route toggle and `:314` for the dock's view switch. At the form rung in a 36px band both
 * were the tallest thing in a row of 11.5px facts.
 */
export type SegmentedSize = "chip" | "form";

export type SegmentedProps = {
  options: SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  size?: SegmentedSize;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string });

export function Segmented({
  options,
  value,
  onChange,
  size = "form",
  disabled,
  disabledReason,
}: SegmentedProps) {
  const reasonId = useId();

  return (
    <>
      <div
        className={`glow-segmented is-${size}${disabled ? " is-disabled" : ""}`}
        role="tablist"
        aria-describedby={disabled ? reasonId : undefined}
      >
        {options.map((option) => {
          const selected = option.id === value;
          const classes = ["glow-segmented-option"];
          if (selected) classes.push("is-selected");
          if (option.unmet) classes.push("is-unmet");
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              className={classes.join(" ")}
              aria-selected={selected}
              // The visible text is the reason where there is one, so the option's own
              // name has to survive somewhere: without this, a screen reader is told the
              // condition and never which choice it belongs to.
              aria-label={option.unmet ? `${option.label}: ${option.unmet}` : undefined}
              disabled={disabled || Boolean(option.unmet)}
              onClick={() => onChange(option.id)}
            >
              {option.unmet ?? option.label}
            </button>
          );
        })}
      </div>
      {disabled ? (
        <span className="glow-reason" id={reasonId}>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
