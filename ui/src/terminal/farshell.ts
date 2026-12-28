/**
 * Which panes hold a shell inside their own, and which of those were set up (#994).
 *
 * Kept here and by the host's pane id, not on the pane's record: the first word about a pane opened
 * as `ssh` can arrive before the window has been told that id. Listened to once and for good,
 * because a pane moved to another tab is mounted again and hears nothing it missed.
 */

import { useSyncExternalStore } from "react";
import { on, type PaneIntegrationEvent, type PaneNestedEvent } from "../lib/api";
import { t } from "../lib/strings";

const panes = new Map<string, PaneNestedEvent>();
const listeners = new Set<() => void>();
let listening = false;

/** Also called for what the host answers as it opens a tmux pane, which is no event (#991). */
export function heardOfShell(event: PaneIntegrationEvent) {
  // The marks of a shell that has some already: it is the same shell, and may still be set up.
  if (event.state === "unsigned") return;
  if ("command" in event) panes.set(event.paneId, event);
  else if (!panes.delete(event.paneId)) return;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  if (!listening) {
    listening = true;
    void on("pane://integration", heardOfShell);
  }
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** What the host last said of the shell inside a pane's own, by the host's id for the pane. */
export function useFarShell(backendId: string | null | undefined): PaneNestedEvent | null {
  return useSyncExternalStore(subscribe, () => (backendId && panes.get(backendId)) || null);
}

/** Why a pane whose cards come from the shell inside it cannot say what runs there, or null. */
export function farShellReason(backendId: string): string | null {
  const far = panes.get(backendId);
  return far?.state === "set_up" ? t("farshell.reports", { command: far.command }) : null;
}

/** Whether a card is what a set-up shell reported: no machine's name has a space in it. */
export const isFarBlock = (block: { host: string }) => block.host.includes(" ");

/** Whether the command that runs in a pane's own shell is an `ssh`, as the host last said. */
export const shellIsOnHost = (backendId: string | null): boolean =>
  backendId !== null && panes.get(backendId)?.kind === "ssh";
