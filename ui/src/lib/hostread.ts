/**
 * What was read on a host for the focused kept shell (spec 057, slice 2).
 *
 * In this window's memory and nowhere else, and only while a pane shows that shell. Every read is a
 * press: nothing here runs on a timer, on focus or when a panel is drawn.
 */

import { create } from "zustand";
import * as api from "./api";
import { describeError, useWorkspace } from "./store";
import { t } from "./strings";

export type HostView = "files" | "changes" | "search";

export interface HostHeld {
  /** Whether the panels draw this host, the sheet that asks for it, or this Mac. */
  at: "mac" | "sheet" | "host";
  view: HostView;
  /** Whether the Board is this folder's and not this Mac's (slice 3). */
  board: boolean;
  /** The yes everything below was read under: another one can be another machine or account. */
  agreement: string;
  /** By path from the shell's folder, whose own is the empty one. */
  folders: Record<string, api.HostReadAnswer>;
  open: string[];
  status: api.HostReadAnswer | null;
  hits: api.HostReadAnswer | null;
  /** One read at a time. */
  busy: boolean;
  problem: string | null;
}

const NEW: HostHeld = {
  at: "mac", view: "files", board: false, agreement: "", folders: {}, open: [], status: null, hits: null, busy: false, problem: null,
};

export const useHostRead = create<Record<string, HostHeld>>()(() => ({}));

export const heldFor = (all: Record<string, HostHeld>, session: string): HostHeld => all[session] ?? NEW;

export function holdHost(session: string, change: Partial<HostHeld>): void {
  useHostRead.setState((all) => ({ [session]: { ...heldFor(all, session), ...change } }));
}

/** Draw the host under `agreement`, without what another one answered. */
export function drawHost(session: string, agreement: string): void {
  const { view, board, problem, agreement: before } = heldFor(useHostRead.getState(), session);
  holdHost(session, before === agreement ? { at: "host" } : { ...NEW, at: "host", view, board, problem, agreement });
}

const shown = (session: string) =>
  Object.values(useWorkspace.getState().panes).some((pane) => pane.tmuxCc?.kept === session);

useWorkspace.subscribe((now, before) => {
  if (now.panes === before.panes) return;
  const all = useHostRead.getState();
  const kept = Object.keys(all).filter(shown);
  if (kept.length < Object.keys(all).length) {
    useHostRead.setState(Object.fromEntries(kept.map((session) => [session, all[session]!])), true);
  }
  if (now.hostText && !shown(now.hostText.session)) useWorkspace.setState({ hostText: null });
});

/** One read, or null with why in `problem`. */
export async function readHost(session: string, host: string, ask: api.HostAsk): Promise<api.HostReadAnswer | null> {
  const { busy, agreement } = heldFor(useHostRead.getState(), session);
  if (busy) {
    holdHost(session, { problem: t("hostRead.busy", { host }) });
    return null;
  }
  holdHost(session, { busy: true, problem: null });
  let answer: api.HostReadAnswer | null = null;
  let problem: string | null = null;
  let again = false;
  try {
    answer = await api.remoteRead(session, agreement, ask);
  } catch (e) {
    problem = describeError(e);
    again = ["sheet_changed", "read_not_agreed"].includes((e as { code?: string } | null)?.code ?? "");
  }
  // The pane went while it was asked, or what is held now was agreed to since: neither is this read's.
  const now = useHostRead.getState()[session];
  if (!shown(session) || now?.agreement !== agreement) return null;
  holdHost(session, { busy: false, problem, ...(again && now.at === "host" && { at: "sheet" as const }) });
  return answer;
}
