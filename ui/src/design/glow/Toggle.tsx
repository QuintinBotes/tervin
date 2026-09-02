/**
 * The switch: 40 by 22, a 16px thumb, and 18px of travel.
 *
 * **A button with `role="switch"`, not an `<input type="checkbox">`.** The thumb is
 * `::after` on the track, which a replaced element cannot carry; the alternative is a
 * visually hidden input with a styled label beside it, which is two elements where the
 * focus ring lands on the one nobody sees. One element keeps one ring, one accessible name
 * and one place the state is written.
 *
 * **The class is `.is-selected` and the meaning is `aria-checked`.** `design/live.ts` closes
 * the class vocabulary at three live states, and the gradient track and the thumb's violet
 * glow may only be read from that list, so being on takes the *chosen* class, because on
 * is the chosen one of two positions. Adding a ninth live-state selector for one control
 * would have meant editing that array, `base.css`'s reduced-motion block and both scans
 * that read them; the ARIA attribute is where the fact actually belongs and it is written
 * beside the class here so the two cannot come apart.
 *
 * `label` is required because the track has no text in it. Without a name this is announced
 * as "switch, on", which of the fourteen in Settings being a question the reader cannot
 * answer.
 */

import { useId } from "react";

export type ToggleProps = {
  on: boolean;
  onChange: (on: boolean) => void;
  /** What this switch is. Required: the control draws no text of its own. */
  label: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string });

export function Toggle({ on, onChange, label, disabled, disabledReason }: ToggleProps) {
  // Per instance: two disabled switches in one Settings section would otherwise share an
  // id, and the second reason would be unreachable.
  const reasonId = useId();

  return (
    <>
      <button
        type="button"
        role="switch"
        className={`glow-toggle${on ? " is-selected" : ""}`}
        aria-checked={on}
        aria-label={label}
        aria-describedby={disabled ? reasonId : undefined}
        disabled={disabled}
        // The position being moved *to*, not the one it is in: a caller that received the
        // current value would have to invert it, and inverting it is where a switch that
        // reports the wrong way round comes from.
        onClick={() => onChange(!on)}
      />
      {disabled ? (
        <span className="glow-reason" id={reasonId}>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
