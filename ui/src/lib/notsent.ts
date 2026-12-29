import { describeError, errorCode, useWorkspace } from "./store";

/**
 * Say that input or a size did not reach a pane, and answer whether `reason` was that (#998).
 *
 * Every write to a pane is let go of where it is made, since a keystroke waits for nothing, so
 * the one place that hears of a refusal is the window's handler for what nobody caught.
 */
export function sayNotSent(reason: unknown): boolean {
  if (errorCode(reason) !== "pane_not_sent") return false;
  useWorkspace.getState().pushNotice(describeError(reason));
  return true;
}
