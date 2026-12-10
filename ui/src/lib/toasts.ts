/**
 * Toasts live in the store, because a toast outlives the component that raised it.
 *
 * "Agent launched: Coder on Implement auth service" is raised by the launch modal, and the
 * modal is gone 140ms later. A toast held in that component's state would go with it, which
 * is exactly backwards: the sentence exists to say what happened *after* the thing that
 * happened is off screen. So the list is state, the raiser pushes and forgets, and one host
 * mounted at the root draws whatever is on it.
 *
 * This module is the slice and nothing else. `store.ts` is not touched here: the wiring is
 * phase 2b's, which is the task that also mounts the host and re-composes the surfaces that
 * will push. What lands now is the behaviour, tested on its own, which is the half that is
 * hard to get right.
 *
 * **The dwell is `lib/dwell.ts`'s and not a number of this module's own.** A toast and a
 * notice are the same act and the product has one rule for how long such a sentence stays;
 * the argument for deriving it from the words, and for the 5s floor where the design's
 * toast says 4, is written there.
 *
 * **Removal is two steps, and that is what makes the exit animation possible.**
 * `dismissToast` marks the record `leaving` and schedules the real removal for
 * `TOAST_EXIT_MS`, so the host keeps rendering it while `.glow-toast.is-leaving` runs. A
 * one-step removal would take the element out of the tree at the moment the animation was
 * meant to start, and the exit would never be seen by anybody.
 *
 * **Timers are module state rather than store state**, keyed by id. A `setTimeout` handle
 * in a zustand store is a value nothing can serialise, nothing can compare and every
 * subscriber re-renders on; keeping them here means the store holds only what is drawn.
 */

import { dwellFor } from "./dwell";
import type { ReviewText } from "./layouts";
import { TOAST_EXIT_MS } from "../design/tervin/exit-timing";

/**
 * What a toast is about, which decides its dot and its edge.
 *
 * Four rather than the five state colours, because a toast is not a status: `info` for
 * something that started, `good` for something that finished, `warn` for something that
 * needs a person and `bad` for something that failed. Paused and held are states of work
 * and never of a sentence, so there is no grey tone here to reach for.
 */
export type ToastTone = "info" | "good" | "warn" | "bad";

/** The offer at the end of a toast: one verb, and what it does. */
export interface ToastAction {
  label: string;
  onSelect: () => void;
  /**
   * A stable name for the control, for a harness that dismisses a standing notice before it
   * photographs a frame. The e2e helpers read `notice-dismiss` by this name and not by the
   * label, because a label is copy and copy moves; the name lived on the retired
   * `NoticeStrip` and went with it when the notice became a `Toast`.
   */
  testId?: string;
}

/** One toast on screen. */
export interface ToastRecord {
  id: string;
  text: string;
  /**
   * The same sentence with what a file or a program supplied marked, for a toast that asks
   * the person to read such text before acting on it: none of it is cut, collapsed or hidden.
   */
  parts?: ReviewText;
  tone: ToastTone;
  action?: ToastAction;
  /** See {@link ToastInput.stays}. */
  stays?: boolean;
  /** True while the exit animation is running and the host must keep drawing it. */
  leaving: boolean;
}

/** What a caller supplies. The id and the leaving flag are the slice's. */
export interface ToastInput {
  text: string;
  parts?: ReviewText;
  tone: ToastTone;
  action?: ToastAction;
  /**
   * Stays until it is dismissed rather than for a reading time: it asks the person for an
   * answer, so no clock takes it away unread (#429).
   */
  stays?: boolean;
}

/** The state and the actions this slice contributes to the store. */
export interface ToastSlice {
  toasts: ToastRecord[];
  pushToast: (input: ToastInput) => string;
  /** Start the exit. The record is removed once the animation has had its time. */
  dismissToast: (id: string) => void;
  /** The pointer is on it: stop the clock. */
  holdToast: (id: string) => void;
  /** The pointer has left: start the clock again, from the top. */
  releaseToast: (id: string) => void;
}

/** The narrowest thing this module needs of zustand's `set`. */
export type ToastSet = (updater: (state: ToastSlice) => Partial<ToastSlice>) => void;

/** And of its `get`, which is how `releaseToast` finds the sentence to re-time. */
export type ToastGet = () => ToastSlice;

/**
 * The dwell timers, by toast id.
 *
 * Module state and not store state: a timeout handle is not something a subscriber should
 * re-render for, and it is not something a store's contents should have to explain.
 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clear(id: string): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
}

/**
 * Ids that are unique within a run and mean nothing outside it.
 *
 * A counter rather than the text, because two identical toasts are two events: "Agent
 * launched" twice in a second is two agents, and a list keyed on the sentence would show
 * one. That is the opposite call to the notice rail's, which de-duplicates on exact text
 * precisely because a notice is a *condition* rather than an event.
 */
let counter = 0;

/**
 * Raise a toast, and schedule its exit.
 *
 * Exported beside the slice creator so a caller that holds a `set` can raise one without
 * going through the store's shape, which is what `toasts.test.ts` does and what a future
 * non-React raiser would.
 */
export function pushToast(set: ToastSet, input: ToastInput): string {
  counter += 1;
  const id = `toast-${counter}`;
  set((state) => ({ toasts: [...state.toasts, { ...input, id, leaving: false }] }));
  if (!input.stays) {
    timers.set(
      id,
      setTimeout(() => beginExit(set, id), dwellFor(input.text)),
    );
  }
  return id;
}

/** Mark it leaving, and take it out when the animation has had its time. */
function beginExit(set: ToastSet, id: string): void {
  clear(id);
  set((state) => ({
    toasts: state.toasts.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)),
  }));
  timers.set(
    id,
    setTimeout(() => {
      clear(id);
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
    }, TOAST_EXIT_MS),
  );
}

/** Whether this toast is already on its way out, and so beyond the pointer's reach. */
function leavingAlready(get: ToastGet, id: string): boolean {
  return get().toasts.find((toast) => toast.id === id)?.leaving ?? true;
}

/**
 * The slice, as zustand's creator takes it.
 *
 * Typed against `ToastSet` rather than against `StateCreator<WorkspaceState & …>`, so this
 * module compiles and is testable without the whole store's shape. Phase 2b spreads the
 * result into `create`.
 */
export function createToastSlice(set: ToastSet, get: ToastGet): ToastSlice {
  return {
    toasts: [],
    pushToast: (input) => pushToast(set, input),
    dismissToast: (id) => beginExit(set, id),
    // The state is read *before* the timer is touched, in both of these, and the order is
    // what a test caught rather than what was written first. A toast that is already leaving
    // has a timer scheduled to remove it, so cancelling first and asking afterwards left a
    // sentence on screen wearing `.is-leaving` with nothing left to take it off: the pointer
    // crossing a toast on its way out was enough to strand it there for the session.
    holdToast: (id) => {
      if (leavingAlready(get, id)) return;
      clear(id);
    },
    releaseToast: (id) => {
      const toast = get().toasts.find((candidate) => candidate.id === id);
      if (!toast || toast.leaving || toast.stays) return;
      clear(id);
      timers.set(
        id,
        setTimeout(() => beginExit(set, id), dwellFor(toast.text)),
      );
    },
  };
}
