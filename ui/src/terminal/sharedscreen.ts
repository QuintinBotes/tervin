/**
 * The screens the person let an agent read or watch once: the window's half of `tervin ctl
 * read-screen` and `wait-text` (spec 040 T028, #986).
 *
 * While a wait runs the host has this window send the pane's screen as it changes, and answers
 * the agent yes or no about it. Nothing is sent before the host says a wait began on an attach the
 * person gave, or after it says the wait is over.
 */

import type { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { t } from "../lib/strings";
import { captureScreen } from "./screen";

/** As long as the host keeps an attach (`ATTACH_LASTS`), so the way back is offered no longer. */
const ATTACH_LASTS_MS = 5 * 60 * 1000;

/** Four screens a second: a wait is for a build's last line, and each is a call to the host. */
const BETWEEN_SCREENS_MS = 250;

/** When each pane was attached, by the host's id for it. */
const attached = new Map<string, number>();
/** The wait looking at each watched pane, and what stops sending it the screen. */
const watched = new Map<string, { wait: number; stop: () => void }>();

export async function attachScreen(backendId: string, term: Terminal): Promise<void> {
  await api.ctlAttachScreen(backendId, captureScreen(term));
  attached.set(backendId, Date.now());
}

/** Whether an agent may still be reading or watching this pane, so the menu offers to end it. */
export function screenIsShared(backendId: string): boolean {
  const at = attached.get(backendId);
  return watched.has(backendId) || (at !== undefined && Date.now() - at < ATTACH_LASTS_MS);
}

/** Take the screen back. False when there was nothing left to take: it had been read, or lapsed. */
export async function takeScreenBack(backendId: string): Promise<boolean> {
  const taken = await api.ctlTakeScreenBack(backendId);
  attached.delete(backendId);
  return taken;
}

/** Answer the host beginning or ending a wait on a pane this window draws. */
export function watchScreen(
  { paneId: backendId, wait, watching }: api.CtlScreenWatch,
  /** The terminal drawing that pane's program now. One is reused for the next program in it. */
  terminal: () => Terminal | null,
  notice: (message: string) => void,
): void {
  const running = watched.get(backendId);
  if (watching || running?.wait === wait) running?.stop();
  const term = terminal();
  if (!watching || !term) return;
  attached.delete(backendId);

  let timer: ReturnType<typeof setTimeout> | null = null;
  let changed = false;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    parsed.dispose();
    resized.dispose();
    if (watched.get(backendId)?.wait === wait) watched.delete(backendId);
  };
  const send = () => {
    // Another shell was started in this pane: it is not the one whose screen was attached.
    if (terminal() !== term) return stop();
    changed = false;
    // Held for the whole interval even when nothing changes, so a burst cannot send two at once.
    timer = setTimeout(() => {
      timer = null;
      if (changed) send();
    }, BETWEEN_SCREENS_MS);
    // A pane the host refuses, or one no wait looks at now, is sent no more of.
    api.ctlWatchedScreen(backendId, wait, captureScreen(term)).then((more) => !more && stop(), stop);
  };
  // What xterm has read rather than what it has painted: a pane in a tab behind paints nothing.
  const parsed = term.onWriteParsed(() => {
    changed = true;
    if (timer === null) send();
  });
  const resized = term.onResize(() => {
    changed = true;
    if (timer === null) send();
  });
  watched.set(backendId, { wait, stop });
  notice(t("pane.watchScreen.began"));
  send();
}
