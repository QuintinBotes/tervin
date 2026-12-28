/**
 * What the host is told of this window's files and of its panes that are no terminal (#1029), and what a person is told when one goes.
 *
 * The host cannot see either by itself: a pane that shows a file or a conversation has no session,
 * and unsaved text is in this window alone. It lists the first for `tervin ctl` and asks about the second before Tervin
 * quits or the window closes.
 */

import { useEffect, useRef } from "react";
import * as api from "../lib/api";
import { plainAddress, type PaneContent } from "../lib/session";
import { useWorkspace, type Pane } from "../lib/store";
import { t } from "../lib/strings";
import { DRAFTS, onFilesChanged, unsavedHere } from "./drafts";

/** What the host is told a pane shows, which `tervin ctl list-panes` prints: never where an internet page is. */
function told(content: PaneContent): { path: string } | { thread: string } | { page: string } {
  if (content.kind === "file") return { path: content.path };
  if (content.kind === "thread") return { thread: content.threadId };
  return { page: (!content.internet && content.address !== null && siteOf(content.address)) || "internet" };
}

/** The site alone: a path can hold what the person would not show an agent. */
const siteOf = (address: string): string | undefined => plainAddress(address)?.replace(/^(https:\/\/)?([^/]*).*$/s, "$1$2");

/** The panes that show something else than a terminal, as text, so that two answers can be compared. */
const contentPanes = (panes: Record<string, Pane>): string =>
  JSON.stringify(
    Object.values(panes).flatMap(({ id, cwd, content }): api.ContentPane[] =>
      !content ? [] : [{ id, cwd, ...told(content) }],
    ),
  );

/** How soon the host is told again after a failure: it would close over text it has not heard of. */
const AGAIN_MS = 1000;

/**
 * Tell the host, now and at each change. In the turn of the change and not after a render: the
 * person can close the window right after the first character.
 */
function tellHost(): () => void {
  // Nothing yet, so an empty answer is told too: after a reload the host still has the old page's.
  let told = "";
  let again: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    const panes = contentPanes(useWorkspace.getState().panes);
    const unsaved = unsavedHere();
    const now = panes + JSON.stringify(unsaved);
    if (now === told) return;
    told = now;
    clearTimeout(again);
    void api.windowFiles(JSON.parse(panes) as api.ContentPane[], unsaved).catch(() => {
      if (told !== now) return;
      told = "";
      again = setTimeout(tell, AGAIN_MS);
    });
  };
  const offs = [
    onFilesChanged(tell),
    useWorkspace.subscribe((s, before) => {
      if (s.panes !== before.panes) tell();
    }),
  ];
  tell();
  return () => {
    clearTimeout(again);
    for (const off of offs) off();
  };
}

export function useWindowFiles(): void {
  useEffect(tellHost, []);
  const panes = useWorkspace((s) => contentPanes(s.panes));
  const before = useRef<{ id: string; path: string }[]>([]);
  useEffect(() => {
    const now = (JSON.parse(panes) as api.ContentPane[]).flatMap((pane) => ("path" in pane ? [pane] : []));
    for (const gone of before.current) {
      if (!DRAFTS.has(gone.path) || now.some((pane) => pane.id === gone.id || pane.path === gone.path)) continue;
      const { openFiles, pushNotice } = useWorkspace.getState();
      if (!openFiles.includes(gone.path)) pushNotice(t("filePane.kept", { path: gone.path }));
    }
    before.current = now;
  }, [panes]);
}
