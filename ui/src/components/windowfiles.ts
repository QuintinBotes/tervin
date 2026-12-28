/**
 * What the host is told of this window's files (#1029), and what a person is told when one goes.
 *
 * The host cannot see either by itself: a pane that shows a file has no session, and unsaved text is
 * in this window alone. It lists the first for `tervin ctl` and asks about the second before Tervin
 * quits or the window closes.
 */

import { useEffect, useRef, useSyncExternalStore } from "react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { DRAFTS, filesVersion, onFilesChanged, unsavedFiles } from "./drafts";

export function useWindowFiles(): void {
  useSyncExternalStore(onFilesChanged, filesVersion);
  // As text, so a render that changed neither says nothing.
  const panes = useWorkspace((s) =>
    JSON.stringify(
      Object.values(s.panes).flatMap(({ id, cwd, content }) => (content ? [{ id, path: content.path, cwd }] : [])),
    ),
  );
  const unsaved = JSON.stringify(unsavedFiles());
  const told = useRef("[][]");
  const before = useRef<api.FilePane[]>([]);
  useEffect(() => {
    const now = JSON.parse(panes) as api.FilePane[];
    if (told.current !== panes + unsaved) {
      told.current = panes + unsaved;
      void api.windowFiles(now, JSON.parse(unsaved) as string[]).catch(() => {});
    }
    for (const gone of before.current) {
      if (!DRAFTS.has(gone.path) || now.some((pane) => pane.id === gone.id || pane.path === gone.path)) continue;
      const { openFiles, pushNotice } = useWorkspace.getState();
      if (!openFiles.includes(gone.path)) pushNotice(t("filePane.kept", { path: gone.path }));
    }
    before.current = now;
  }, [panes, unsaved]);
}
