/**
 * The dialog the launch flow is drawn in, and the two promises `aria-modal` makes.
 *
 * `role="dialog"` with `aria-modal="true"` is a capability assertion in an attribute: it
 * tells a screen reader the rest of the window is inert. Nothing in a browser makes that
 * true for the keyboard, and `lib/focustrap.ts` was written because nineteen dialogs in
 * this product made the claim and did not keep it. This component keeps both halves:
 *
 * - **Tab stays inside.** `containTab` is called on every keystroke rather than
 *   reimplemented here, so a twenty-first dialog and this one behave identically and there
 *   is one ring to get right.
 * - **The keyboard goes back where it came from.** `returnFocusTo` is required rather than
 *   optional, because a dialog that closes and drops focus on `<body>` puts the reader at
 *   the far end of the tab order from the control they opened it with. A caller with
 *   genuinely nowhere to return to passes `null` and says so.
 *
 * **The exit is real and the card outlives its own removal.** `open` going false starts the
 * leaving animation and the element stays in the tree for `MODAL_EXIT_MS`, which is
 * mirrored from `--motion-modal-out` and checked against it. The alternative, listening for
 * `animationend`, needs no number and leaves a dialog on screen forever if the event never
 * arrives; `exit-timing.ts` argues the trade in full.
 *
 * **The scrim is `base.css`'s.** There is one wash in this product and one fade on it, and
 * thirteen dialogs each writing their own is the defect `design/overlays.test.ts` exists
 * for. What is new is the card: `.glow-modal` is the Glow vocabulary's dialog and
 * `.overlay-surface` is the one it replaces, so that test now names two recipes rather than
 * counting one.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { containTab } from "../../lib/focustrap";
import { MODAL_EXIT_MS } from "../tervin/exit-timing";
import { IconClose } from "./icons";

export interface ModalProps {
  open: boolean;
  title: string;
  /** The name of the thing this dialog is about, drawn as a chip under the title. */
  subtitle?: string;
  /** Called by the close control, by Escape and by a click on the scrim. */
  onClose: () => void;
  /**
   * The control the keyboard goes back to, or `null` where there genuinely is none.
   *
   * Required rather than optional: `null` is a caller saying it has thought about this,
   * and an absent prop is one that has not.
   */
  returnFocusTo: HTMLElement | null;
  children: ReactNode;
  /** The decisions, drawn right-aligned under a rule. */
  footer: ReactNode;
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  returnFocusTo,
  children,
  footer,
}: ModalProps) {
  const card = useRef<HTMLDivElement>(null);
  // Held in a ref rather than read as a dependency below. It is an element, not a value, so
  // a caller re-reading its own ref every render would re-run the effect that returns the
  // keyboard and take it back from wherever the reader had since moved it.
  const returnTo = useRef(returnFocusTo);
  returnTo.current = returnFocusTo;
  // Three states rather than a boolean, because "closed" and "closing" draw differently and
  // only one of them is still in the tree.
  const [leaving, setLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    // Derived during render rather than in an effect: an effect would paint one frame of a
    // closed modal still in its resting style before the leaving class arrived, which is a
    // visible flash of the thing that is meant to be going away.
    setWasOpen(open);
    setLeaving(!open && wasOpen);
  }

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), MODAL_EXIT_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  // Whether this instance has ever been open. A `Modal` mounted closed, which is how every
  // caller will render one, must not move the keyboard: the effect below returns focus when
  // the dialog finishes leaving, and without this it would fire on the first render and take
  // the keyboard to a control nobody has pressed.
  const opened = useRef(open);
  if (open) opened.current = true;

  useEffect(() => {
    if (!open) return;
    // The card itself rather than its first control: the heading is what a screen reader
    // should read on arrival, and `containTab` treats a dialog holding the keyboard as a
    // holder rather than a stop, so the first Tab still walks into the ring.
    card.current?.focus();
  }, [open]);

  useEffect(() => {
    // Return the keyboard when the dialog finishes leaving, not when `open` flips: the card
    // is still on screen during the exit and moving focus out from under it would put the
    // ring somewhere the reader cannot see for those 140ms.
    if (open || leaving || !opened.current) return;
    returnTo.current?.focus();
  }, [open, leaving]);

  if (!open && !leaving) return null;

  return (
    <div
      className="overlay-scrim"
      // A click on the wash closes, which is what every other dialog in this product does.
      // The card stops the event below, so a click inside it is not a click on the scrim.
      onClick={onClose}
      onKeyDown={(event) => {
        if (containTab(event)) {
          event.preventDefault();
          return;
        }
        if (event.key === "Escape") {
          // The dialog is a local surface: an Escape meant for it must not also reach the
          // workspace behind, which answers the same key by closing a pane's overlay.
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        ref={card}
        className={`glow-modal${leaving ? " is-leaving" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        // A holder rather than a stop, so the keyboard has somewhere to be on arrival and
        // Tab still leaves it for the first real control.
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="glow-modal-head">
          <div className="glow-modal-mark" aria-hidden="true" />
          <div className="glow-modal-headings">
            <div className="glow-modal-title">{title}</div>
            {subtitle ? <div className="glow-modal-subtitle">{subtitle}</div> : null}
          </div>
          <button
            type="button"
            className="glow-modal-close"
            aria-label="Close"
            onClick={onClose}
          >
            <IconClose />
          </button>
        </div>
        <div className="glow-modal-body">{children}</div>
        <div className="glow-modal-footer">{footer}</div>
      </div>
    </div>
  );
}
