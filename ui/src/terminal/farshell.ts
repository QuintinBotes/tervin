/**
 * Which panes hold a shell inside their own, and which of those were set up (#994).
 *
 * Kept here and by the host's pane id, not on the pane's record: the first word about a pane opened
 * as `ssh` can arrive before the window has been told that id. Listened to once and for good,
 * because a pane moved to another tab is mounted again and hears nothing it missed.
 */

import { useSyncExternalStore } from "react";
import {
  farShellComplete,
  on,
  type PaneIntegrationEvent,
  type PaneNestedEvent,
  type ShellCompletions,
} from "../lib/api";
import { NOT_PLAIN } from "../lib/shellsuggest";
import type { CompletionSubject } from "../lib/store";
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

/** The shell inside this pane that was set up, which can be asked for completions, or undefined. */
export function setUpShell(backendId: string | null): CompletionSubject["far"] {
  const far = backendId ? panes.get(backendId) : undefined;
  return backendId && far?.state === "set_up" ? { backendId, command: far.command } : undefined;
}

/**
 * Ask that shell what completes its line (#1033), and give back what the menu draws.
 *
 * A name whose rest that shell would read as more than plain text is not offered: it is that
 * machine's text, and typing it as it stands could put a second command at the prompt.
 */
export async function askSetUpShell(far: NonNullable<CompletionSubject["far"]>) {
  const { line, names, cut } = await farShellComplete(far.backendId);
  const word = line.length - (line.lastIndexOf(" ") + 1);
  const plain = names.filter((name) => !NOT_PLAIN.test(name.slice(word)));
  const left = names.length - plain.length;
  const notes = [cut && t("farshell.cut"), left > 0 && t("farshell.left", { n: left })].filter(Boolean).join(" ");
  const result: ShellCompletions = {
    candidates: plain.map((value) => ({ value, description: null })),
    support: { level: "partial", note: notes || t(plain.length > 0 ? "farshell.completes" : "farshell.none", { command: far.command }) },
    help_program: null,
    options: [],
  };
  return { line, result, notes };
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
