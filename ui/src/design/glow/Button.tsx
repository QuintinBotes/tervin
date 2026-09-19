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
 * The rungs are roles. 28 is a control inside a chrome band, 32 is a control inside a row of
 * content, 36 is a form control, 44 is the action that ends a dialog: the last three are
 * what `base.css` pins `.btn`, `.btn-lg` and the dialog rung to. `form` is the default
 * because that is where most buttons live.
 *
 * **Four attributes pass straight through, and each is here because the shell needed it.**
 * A band's control is identified by a test id in four files, carries the whole of a refusal
 * in its tooltip, and says whether the column it toggles is open. None of those is a style
 * decision, so none of them is something this component should be re-deciding: what it owns
 * is the geometry, the variant and the rule about a silent disabled control. They are
 * optional and they stay optional, for the reason `label` gives about itself.
 */

import { useId, type ReactNode } from "react";

/**
 * Three variants, and the third is a vocabulary decision rather than a value.
 *
 * `primary` is the one action in a view and `ghost` is everything else. `danger` is the
 * *same* rung and the same weight with the state's red where the gradient was and no glow
 * on it, and it exists for one shape of control: a press that stops or destroys something
 * already under way, where the label has already changed to say so.
 *
 * **It is not "a button about a destructive thing".** `.glow-kebab-row.is-danger` is that,
 * and it stays a word in red rather than a filled control, because a menu row is a list of
 * choices and one of them shouting is a menu you misread. What earns the fill here is a
 * control that has *replaced* another one in place — `Tervin.dc.html:626-637` turns the
 * composer's Send into a red Stop on the same 32px square — so the colour is what says the
 * press no longer does what it did a moment ago.
 *
 * The glow goes with the gradient, which is the design's own `sendGlow: "none"` and also
 * the written rule: a glow encodes state and focus, and a control that is red because the
 * thing it stops is running has already said that once.
 */
export type ButtonVariant = "primary" | "ghost" | "danger";

/** Which rung. Roles rather than sizes; `docs/COMPONENTS.md` says what each is for. */
export type ButtonSize = "band" | "inline" | "form" | "modal";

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
  /**
   * The tooltip, for a control whose whole explanation does not fit beside it.
   *
   * Never the only place a reason lives: `disabledReason` above is the rule, and this is
   * for a control that is *enabled* and has more to say than its label. The status bar's
   * inspector toggle is the case it arrived for, where the tooltip is the chord.
   */
  title?: string;
  /** `aria-pressed`, for a toggle. Absent on a button that is not one. */
  pressed?: boolean;
  /** The element a screen reader should read as this control's description. */
  describedBy?: string;
  /**
   * Whether this control may give way when the row it is in runs out of room.
   *
   * Off by default and it has to stay off: a label that wrapped or elided inside a 28px
   * control would be worse than a row that overflows, which is why every button in this
   * library refuses to shrink. What earns the exception is a control whose *content* is a
   * name (a branch, a profile, a model) where an ellipsis is the honest rendering and the
   * alternative is the bar drawn past the window's right edge. `design/columns.test.ts`
   * measures the top bar's floor on exactly this distinction.
   */
  shrink?: boolean;
  /**
   * A `data-testid`, for a control a test has to find among several.
   *
   * Passed through rather than derived from the label, because a label is copy and a test
   * id is an address: deriving one from the other makes rewording a button a change to
   * every file that looks for it.
   */
  testId?: string;
} & ({ disabled?: false; disabledReason?: never } | { disabled: true; disabledReason: string }) &
  /**
   * `aria-expanded` and `aria-controls`, for a button that discloses a region.
   *
   * A disclosure is not a toggle and the difference is what a screen reader is told: a
   * toggle is a control with two positions, `aria-pressed`, and a disclosure is a control
   * that reveals something, `aria-expanded` with `aria-controls` naming what. Settings
   * files eight sections under Advanced behind one of these each, and spelling them as
   * `pressed` would announce eight two-position switches over regions that are not states.
   *
   * **A union rather than two optional props, and it was two.** The pair's own note said
   * they arrive together or not at all, and the type let a caller write one without the
   * other; three of the four disclosures in the product had done exactly that until phase
   * 2c's retirement task, so `aria-expanded` was announcing a region a reader had no way to
   * reach. A sentence in a doc comment is not a rule, and this is the same union
   * `disabled` and `disabledReason` are held by one field up, for the same reason: what
   * makes the pair inseparable is that the combination is unwritable.
   */
  ({ expanded?: never; controls?: never } | { expanded: boolean; controls: string });

export function Button({
  variant,
  size = "form",
  disabled,
  disabledReason,
  label,
  title,
  pressed,
  expanded,
  controls,
  describedBy,
  shrink,
  testId,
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
        className={`glow-button is-${variant} is-${size}${shrink ? " is-shrinkable" : ""}`}
        disabled={disabled}
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-controls={expanded === undefined ? undefined : controls}
        title={title}
        data-testid={testId}
        // The reason wins when there is one: a disabled control's own explanation is the
        // thing this component exists to guarantee is heard, and a caller's description
        // would otherwise replace it at exactly the moment it matters.
        aria-describedby={disabled ? reasonId : describedBy}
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
