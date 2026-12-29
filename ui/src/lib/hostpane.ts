/**
 * What the window says about a pane that draws a tmux on another machine (spec 057).
 *
 * Losing the connection is not an exit: Tervin saw its own `ssh` stop and saw nothing of the
 * shell, which may be running, or gone with a machine that restarted. So a sentence here names
 * the host and the time it was last heard, and claims nothing about any process.
 */

import type { TmuxCcEvent } from "./api";
import type { useWorkspace } from "./store";
import { t } from "./strings";

type State = ReturnType<typeof useWorkspace.getState>;

/** The host the focused pane draws a session of, or null where it draws one of this machine. */
export function focusedHost(s: Pick<State, "tabs" | "activeTabId" | "panes">): string | null {
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
  const pane = paneId ? s.panes[paneId] : undefined;
  return pane?.tmuxCc && pane.remote ? (pane.sshProfile ?? null) : null;
}

/** The tmux session of the focused pane, where it is a shell kept on a host: what a read there names. */
export function focusedKept(s: Pick<State, "tabs" | "activeTabId" | "panes">): string | null {
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
  return (paneId && s.panes[paneId]?.tmuxCc?.kept) || null;
}

/** A time as a person says it, with its day, because a pane can stand for days. */
export function heardAt(at: string): string {
  return new Date(at).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Tervin's own cut-off, word for word: anything else in a reason may be the host's text. */
const CUT_OFF = /^Tervin closed the connection: tmux sent (a line|an answer) longer than \d+ MiB$/;

/** What a pane on `host` says once its stream has ended. */
export function hostLost(host: string, event: Extract<TmuxCcEvent, { kind: "ended" }>): string {
  const lost = event.lastHeardAt
    ? t("host.lost.heard", { host, at: heardAt(event.lastHeardAt) })
    : t("host.lost", { host });
  return event.reason && CUT_OFF.test(event.reason) ? `${lost} ${event.reason}.` : lost;
}

/** Whether a URL is about the machine it was printed on. */
export function ownMachineUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/\.$/, "");
    // `::ffff:7f…` is how a URL writes an IPv4 loopback address as an IPv6 one.
    return /^(localhost|.*\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\]|\[::ffff:(7f[0-9a-f]{2}|0):[0-9a-f]+\])$/i.test(
      host,
    );
  } catch {
    return false;
  }
}
