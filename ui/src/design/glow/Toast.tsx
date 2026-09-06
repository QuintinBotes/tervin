/**
 * One toast: a dot in its tone, a sentence, and at most one thing to do about it.
 *
 * **It draws one and never the stack.** The rail that positions them at the bottom centre
 * and the host that reads the store are phase 2b's, mounted once in `App.tsx`; a component
 * that owned both would make a second toast impossible to test on its own and would put a
 * `position: fixed` element in the library, which is a page-level decision rather than a
 * component one.
 *
 * **The clock is the slice's and the pointer is this component's.** `lib/toasts.ts` decides
 * how long a sentence stays and when it starts leaving; what it cannot see is a pointer, so
 * hovering calls `onHold` and leaving calls `onRelease`, and the slice stops and restarts
 * its own timer. Splitting it that way is what keeps the dwell one rule in one place while
 * still letting somebody read a long sentence at their own speed.
 *
 * **One action, and it is a verb.** "View" beside "Agent launched", not "OK": a toast that
 * offers dismissal is asking the reader to do the one thing it was going to do by itself.
 * There is no close control for the same reason.
 */

import type { ToastAction, ToastTone } from "../../lib/toasts";

export interface ToastProps {
  tone: ToastTone;
  text: string;
  /** True while the exit animation runs, which the store sets before it removes the record. */
  leaving?: boolean;
  action?: ToastAction;
  /** The pointer arrived: the caller stops the dwell. */
  onHold?: () => void;
  /** The pointer left: the caller starts it again. */
  onRelease?: () => void;
}

export function Toast({ tone, text, leaving, action, onHold, onRelease }: ToastProps) {
  return (
    <div
      className={`glow-toast is-${tone}${leaving ? " is-leaving" : ""}`}
      // `status` and not `alert`: a toast reports something that has already happened, and
      // `alert` interrupts whatever a screen reader is saying, which is right for a failure
      // somebody has to act on and wrong for "Agent launched".
      role="status"
      onPointerEnter={onHold}
      onPointerLeave={onRelease}
    >
      {/* The tone's colour, and nothing else: the sentence beside it is the statement, so
          announcing this would say the same thing twice in a less useful way. */}
      <span className="dot glow-toast-dot" aria-hidden="true" />
      <span className="glow-toast-text">{text}</span>
      {action ? (
        <button
          type="button"
          className="glow-toast-action"
          data-testid={action.testId}
          onClick={action.onSelect}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
