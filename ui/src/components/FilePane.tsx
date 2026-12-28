/**
 * A pane that shows a file: the same header as a terminal's, and under it the viewer the file panel
 * draws (#1029).
 *
 * It holds no process. What makes that safe is what is not here: it has no entry among the terminals,
 * so nothing that writes to a pane can find a shell in this one.
 */

import { useCallback, useEffect, useMemo, useRef } from "react";
import { PaneHeader } from "../design/tervin/PaneHeader";
import { setPaneFile } from "../lib/filepane";
import { keyboardIsHeld } from "../lib/panemove";
import { overlayOpen, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { DRAFTS } from "./drafts";
import { FileViewer } from "./MarkdownView";
import { useFileStates } from "./openfile";
import { usePaneHead } from "./panehead";

export function FilePane({
  paneId,
  path,
  active,
  shown,
  onFocus,
}: {
  paneId: string;
  path: string;
  active: boolean;
  shown: boolean;
  onFocus: () => void;
}) {
  useFileStates();
  const line = useWorkspace((s) => s.panes[paneId]?.fileLine ?? null);
  const root = useWorkspace((s) => s.environment?.project_root ?? null);
  const home = useWorkspace((s) => s.environment?.home ?? null);
  const mine = useWorkspace((s) => active && shown && !overlayOpen(s));
  const box = useRef<HTMLDivElement | null>(null);

  const focus = useCallback(() => {
    const pane = box.current;
    (pane?.querySelector<HTMLElement>(".cm-content") ?? pane)?.focus();
  }, []);
  // The keyboard comes with the pane, so nothing typed goes on to the terminal that had it. Not
  // from a control that a press inside the pane has just given it to.
  useEffect(() => {
    if (mine && !keyboardIsHeld() && !box.current?.contains(document.activeElement)) focus();
  }, [mine, focus]);
  // The editor is there once the file has been read, and takes over from the pane around it.
  useEffect(() => {
    if (mine && document.activeElement === box.current) focus();
  });

  const head = usePaneHead(paneId, active, focus);
  const files = useMemo(() => [path], [path]);
  const where =
    root && path.startsWith(`${root}/`)
      ? path.slice(root.length + 1)
      : home && path.startsWith(`${home}/`)
        ? `~${path.slice(home.length)}`
        : path;

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-testid="file-pane"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-sm text-foreground outline-none"
      onMouseDown={onFocus}
      // Tab, a script or an assistive technology brings the keyboard here with no press, and a chord
      // must not then act on the terminal it left (#188).
      onFocus={() => {
        if (!active) onFocus();
      }}
    >
      <PaneHeader
        {...head}
        where={where}
        whereTitle={path}
        branch={null}
        waiting={false}
        agent={null}
        broadcast={false}
        programStatus={
          DRAFTS.has(path) && (
            <span className="shrink-0 text-terminal-muted" data-testid="file-pane-unsaved">
              {t("filePane.unsaved")}
            </span>
          )
        }
      />
      <FileViewer
        path={path}
        openFiles={files}
        line={line}
        onOpen={(next, at) => setPaneFile(paneId, next, at)}
        panel={null}
      />
    </div>
  );
}
