/**
 * One send to a Thread at a time in this window, wherever its box is drawn (#1029).
 *
 * The same Thread can have a box in a pane, on the Agents surface and under the terminal, and all of
 * them write one draft. A flag in each box would let two presses send that draft twice. Two windows
 * have a draft each, and between them the runtime's own answer decides.
 */

import { create } from "zustand";
import { NEW_THREAD_DRAFT, useWorkspace } from "./store";

const useSending = create<Record<string, true>>()(() => ({}));

/** Null is the box a new Thread is started from. */
type Box = string | null;
const key = (box: Box) => box ?? NEW_THREAD_DRAFT;

/** Whether what is in one of these Threads' boxes, or addressed to one, is on its way from this window. */
export const useIsSending = (...boxes: Box[]): boolean => useSending((s) => boxes.some((box) => s[key(box)]));
export const isSending = (box: Box): boolean => !!useSending.getState()[key(box)];

/** Hold these boxes until the answer is called. Null where one of them is held already. */
export function beginSend(...boxes: Box[]): (() => void) | null {
  if (boxes.some(isSending)) return null;
  const held = boxes.map(key);
  useSending.setState(Object.fromEntries(held.map((one) => [one, true])));
  return () => useSending.setState((s) => Object.fromEntries(Object.entries(s).filter(([one]) => !held.includes(one))), true);
}

/** Empty the draft that was sent, and leave what was typed since. */
export function draftSent(box: Box, sent: string): void {
  const { composerDrafts, setComposerDraft } = useWorkspace.getState();
  if (composerDrafts[key(box)] === sent) setComposerDraft(box, "");
}
