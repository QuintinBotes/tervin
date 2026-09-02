/**
 * Two variants at three rungs, and one rule that outranks both.
 *
 * **A disabled control is never silent.** It is the caption the design sheet puts above its
 * own Button row, it is section 2.6 of the design prompt, and it is on `CLAUDE.md`'s list
 * of instant rejects. What makes it a *component* rule rather than a review note is that
 * the plausible, well-meant implementation of it is a `title` attribute, which passes
 * every check for "the reason exists" and is invisible to a reader who never hovers,
 * unreachable from a keyboard, and absent on a touch device. So `disabledReason` is
 * rendered as text beside the control, and the two are joined with `aria-describedby` so
 * they are announced together rather than as two unrelated fragments.
 *
 * The type is a union rather than one interface with two optional fields, for the same
 * reason `Card`'s is: an optional reason lets the one case the rule exists for through.
 *
 * The rungs are roles. 32 is a control inside a row of content, 36 is a form control, 44 is
 * the action that ends a dialog: the same three `base.css` pins `.btn`, `.btn-lg` and the
 * dialog rung to. `form` is the default because that is where most buttons live.
 */

import { useId, type ReactNode } from "react";

export type ButtonVariant = "primary" | "ghost";

/** Which rung. Roles rather than sizes; `docs/COMPONENTS.md` says what each is for. */
export type ButtonSize = "inline" | "form" | "modal";

export type ButtonProps = {
  variant: ButtonVariant;
  size?: ButtonSize;
  onClick: () => void;
  children: ReactNode;
  /**
   * The accessible name, for a button whose child is a glyph rather than a word.
   *
   * It arrived with the run timeline's transport, which is the library's first icon-only
   * button: a `<button>` containing one `aria-hidden` SVG has no accessible name at all, so
   * a screen reader announces "button" and nothing else. Optional, and it must stay
   * optional: a button with visible words already has a name, and passing this beside them
   * *replaces* what the reader sees with what the author wrote, which is how a control comes
   * to be announced as something other than what it says.
   */
  label?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string });

export function Button({
  variant,
  size = "form",
  disabled,
  disabledReason,
  label,
  onClick,
  children,
}: ButtonProps) {
  // Per instance rather than a fixed string: two disabled buttons on one screen would
  // otherwise share an id, which makes the second reason unreachable and puts a duplicate
  // id in the document, which is a failure `aria-describedby` has no way to report.
  const reasonId = useId();

  return (
    <>
      <button
        type="button"
        className={`glow-button is-${variant} is-${size}`}
        disabled={disabled}
        aria-label={label}
        aria-describedby={disabled ? reasonId : undefined}
        onClick={onClick}
      >
        {children}
      </button>
      {disabled ? (
        <span className="glow-reason" id={reasonId}>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
