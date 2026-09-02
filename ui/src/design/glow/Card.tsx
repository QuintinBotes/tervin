/**
 * The task card: the component a board is made of.
 *
 * Five states, and each of them is a claim about the work rather than about the control.
 * `running` and `waiting` are the agent's; `selected` is the reader's; `disabled` is a
 * condition somebody has to resolve, and it is the one that carries a rule with it.
 *
 * **A disabled card says why, in words, beside itself.** The design prompt's section 2.6
 * and `CLAUDE.md`'s instant rejects agree, and the rule is stricter than it sounds: a
 * `title` is not a reason. It is invisible to a reader who never hovers, unreachable from a
 * keyboard, and absent on a touch device, so a card that carried its reason there would be
 * silent for most of the people who need it. `disabledReason` is therefore required by the
 * type when the state is `disabled`; the union below is what makes forgetting it a
 * compile error rather than a review comment.
 *
 * Two things follow from being disabled and neither is decoration. The card leaves the tab
 * order, because a control the keyboard can reach and cannot act on is a dead stop in the
 * sequence. And the kebab goes, because a menu of actions that will not run is worse than
 * no menu: the reason is already on screen, and a second greyed control says the same
 * thing again with less of it.
 */

import type { ReactNode } from "react";
import { IconKebab } from "./icons";

/** What the card is doing, or what is stopping it. */
export type CardState = "idle" | "running" | "waiting" | "selected" | "disabled";

/**
 * The card's props, split so that `disabled` cannot arrive without its reason.
 *
 * A single interface with an optional `disabledReason` compiles perfectly well and lets
 * the one case the rule exists for through. This does not.
 */
export type CardProps = {
  onKebab?: () => void;
  children?: ReactNode;
} & (
  | { state?: Exclude<CardState, "disabled">; disabledReason?: never }
  | { state: "disabled"; disabledReason: string }
);

export function Card({ state = "idle", disabledReason, onKebab, children }: CardProps) {
  const disabled = state === "disabled";
  const classes = ["glow-card"];
  if (state !== "idle") classes.push(`is-${state}`);

  return (
    <>
      <div
        className={classes.join(" ")}
        // Focusable so the design's Focus swatch is reachable at all: `:focus-visible`
        // draws the ring and an element with no `tabindex` is never in that state.
        tabIndex={disabled ? undefined : 0}
        aria-selected={state === "selected" ? true : undefined}
        aria-disabled={disabled ? true : undefined}
      >
        {onKebab && !disabled ? (
          <button
            type="button"
            className="glow-kebab-trigger"
            aria-label="Card actions"
            onClick={onKebab}
          >
            <IconKebab />
          </button>
        ) : null}
        {children}
      </div>
      {disabled ? <span className="glow-reason">{disabledReason}</span> : null}
    </>
  );
}
