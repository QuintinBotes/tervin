/**
 * Which deadline the answer to a held request is under, in the words of the thing waiting.
 *
 * **Three kinds and no fourth, and never an average.** The two runtimes behave differently
 * and the difference is a fact about the runtime rather than a preference: an ACP agent and
 * the `can_use_tool` bridge block on the answer for as long as the person takes, and Claude
 * Code's `PreToolUse` hook does not: Tervin holds the call for the hold the request was
 * given, about a minute on a runtime that blocks a failed hook and a few seconds on an
 * older one, after which the call is denied and the request stays waiting. `holds_until` is present on exactly the second kind, which is why it is what
 * this reads: the request carries no runtime name, and the deadline is the distinction.
 *
 * Never a countdown either. A number ticking towards zero would be Tervin narrating a race
 * it has already lost in most cases, because a queue is read at human speed and a hook row
 * is usually already past by the time somebody looks at it. What the third kind says
 * instead is that the answer no longer stops the attempt, and the row keeps its buttons:
 * the decision is still recorded, still creates any grant asked for, and still meets the
 * agent's retry.
 *
 * **One module because it was two.** The Agents surface's inbox and table and the Terminal
 * surface's Threads column each need this, and two copies of a three-way split are two
 * claims about the same request. `useAgents` reads it; `useThreads` switches to it in the
 * Terminal surface's own task, which is why its copy is still there.
 */

import type { ApprovalRequest } from "./api";
import { answerStillReaches, holdSeconds } from "./store";
import { t } from "./strings";

/** One row's deadline: the word it draws, and the sentence behind it. */
export interface Deadline {
  word: string;
  why: string;
  /** The agent waits for the answer for as long as it takes, which is the ordinary case. */
  open: boolean;
}

/**
 * The kind one request is under.
 *
 * `now` is passed in rather than read, so the claim is testable without waiting, which is
 * the same reason `answerStillReaches` takes one.
 */
export function deadlineKind(request: ApprovalRequest, now: number): Deadline {
  if (!request.holds_until) {
    return { word: t("threads.deadline.open"), why: t("threads.deadline.open.why"), open: true };
  }
  return answerStillReaches(request, now)
    ? {
        word: t("threads.deadline.hook", { n: holdSeconds(request) }),
        why: t("threads.deadline.hook.why", { n: holdSeconds(request) }),
        open: false,
      }
    : { word: t("threads.deadline.passed"), why: t("inbox.tooLate"), open: false };
}

/**
 * The kind a whole row is under, where that row is a Thread rather than one request.
 *
 * The weakest of the things waiting decides, the way `threadStatus` picks enforceability:
 * one request already past its deadline is what the row has to say, because that is the one
 * whose answer no longer stops anything. Averaging the two would describe neither.
 *
 * Null where nothing is waiting, which is most rows, so a column of deadlines stays empty
 * rather than saying "no deadline" against every agent that is simply working.
 */
export function deadlineFor(
  requests: readonly ApprovalRequest[],
  now: number,
): Deadline | null {
  if (requests.length === 0) return null;
  const passed = requests.find((request) => !answerStillReaches(request, now));
  if (passed) return deadlineKind(passed, now);
  const held = requests.find((request) => Boolean(request.holds_until));
  return deadlineKind(held ?? requests[0]!, now);
}
