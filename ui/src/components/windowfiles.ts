/**
 * What the host is told of this window's files (#1029), and what a person is told when one goes.
 *
 * The host cannot see either by itself: a pane that shows a file has no session, and unsaved text is
 * in this window alone. It lists the first for `tervin ctl` and asks about the second before Tervin
 * quits or the window closes.
 */

import { useEffect, useRef } from "react";
import * as api from "../lib/api";
import { useWorkspace, type Pane } from "../lib/store";
import { t } from "../lib/strings";
import { DRAFTS, onFilesChanged, unsavedFiles } from "./drafts";

/** The panes that show a file, as text, so that two answers can be compared. */
const filePanes = (panes: Record<string, Pane>): string =>
  JSON.stringify(
    Object.values(panes).flatMap(({ id, cwd, content }) => (content ? [{ id, path: content.path, cwd }] : [])),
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
    const panes = filePanes(useWorkspace.getState().panes);
    const unsaved = unsavedFiles();
    const now = panes + JSON.stringify(unsaved);
    if (now === told) return;
    told = now;
    clearTimeout(again);
    void api.windowFiles(JSON.parse(panes) as api.FilePane[], unsaved).catch(() => {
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
  const panes = useWorkspace((s) => filePanes(s.panes));
  const before = useRef<api.FilePane[]>([]);
  useEffect(() => {
    const now = JSON.parse(panes) as api.FilePane[];
    for (const gone of before.current) {
      if (!DRAFTS.has(gone.path) || now.some((pane) => pane.id === gone.id || pane.path === gone.path)) continue;
      const { openFiles, pushNotice } = useWorkspace.getState();
      if (!openFiles.includes(gone.path)) pushNotice(t("filePane.kept", { path: gone.path }));
    }
    before.current = now;
  }, [panes]);
}
