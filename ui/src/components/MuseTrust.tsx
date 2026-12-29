/**
 * What Muse Code may load from a project, and the person's consent to it (spec 003 US4.2).
 *
 * The sheet lists every file with its digest before it offers to agree, and what is agreed to
 * is the list that was on screen: the host reads the files again and refuses any other. Nothing
 * here says Muse loaded a file, only how Tervin starts it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";
import { dayLabel, formatClock } from "../lib/time";

/** How the Thread was started, when it is known, and the button that opens the sheet. */
export function MuseTrust({ folder, trusted }: { folder: string; trusted?: boolean | null }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div data-testid="muse-trust" className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {typeof trusted === "boolean" && (
        <span className="min-w-0 select-text">{t(trusted ? "museTrust.allowed" : "museTrust.notLoaded")}</span>
      )}
      <Button ref={button} variant="outline" size="xs" title={t("museTrust.openWhy")} onClick={() => setOpen(true)}>
        {t("museTrust.open")}
      </Button>
      {open && <MuseTrustSheet folder={folder} returnFocusTo={button.current} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** What a file starts, for the two kinds that name programs. */
function starts(path: string): string | null {
  if (path.endsWith(".muse/hooks.json")) return t("museTrust.hooks");
  if (path.endsWith(".mcp.json")) return t("museTrust.servers");
  return null;
}

function MuseTrustSheet({ folder, returnFocusTo, onClose }: {
  folder: string;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
}) {
  const [view, setView] = useState<api.MuseTrust | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  // Only the newest read may be drawn: an older one could put back a list that has changed.
  const reads = useRef(0);

  const read = useCallback(() => {
    const mine = ++reads.current;
    setView(null);
    setProblem(null);
    api.museWorkspaceTrust(folder).then(
      (now) => { if (mine === reads.current) setView(now); },
      (error) => { if (mine === reads.current) setProblem(describeError(error)); },
    );
  }, [folder]);
  useEffect(() => {
    read();
    return () => { reads.current += 1; };
  }, [read]);

  async function answer(digest: string | null) {
    if (!view || answering) return;
    setAnswering(true);
    setProblem(null);
    try {
      setView(await api.museWorkspaceTrustAnswer(view.root, digest, view.revision));
    } catch (error) {
      // The list on screen is not one that can be agreed to any more.
      setView(null);
      setProblem(describeError(error));
    } finally {
      setAnswering(false);
    }
  }

  const at = view?.at ? `${dayLabel(view.at)} ${formatClock(view.at)}` : "";
  const offered = view !== null && view.agreeable && view.standing !== "given";
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !answering) onClose(); }}>
      <DialogContent aria-modal="true" finalFocus={returnFocusTo ? () => returnFocusTo : undefined}
        showCloseButton={!answering}
        className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]">
        <DialogHeader className="border-b px-4 py-3 pr-10">
          <DialogTitle className="text-[15px] font-semibold">{t("museTrust.title")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3 text-xs [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
          {problem && <p role="alert" className="m-0 text-destructive">{problem}</p>}
          {!view && !problem && <p role="status" className="m-0">{t("museTrust.reading")}</p>}
          {view && <>
            <div role="status" data-testid="muse-trust-standing" className="flex flex-col gap-0.5 text-sm">
              <span>{t(`museTrust.${view.standing}`, { at })}</span>
              {view.through && <span>{t("museTrust.through", { project: view.through })}</span>}
              {view.changed.map((path) => <span key={path}>{t("museTrust.changed", { path })}</span>)}
              {view.added.map((path) => <span key={path}>{t("museTrust.added", { path })}</span>)}
              {view.removed.map((path) => <span key={path}>{t("museTrust.removed", { path })}</span>)}
            </div>
            {view.problems.length > 0 && (
              <div data-testid="muse-trust-problems" className="flex flex-col gap-0.5">
                <span className="font-medium">{t("museTrust.problems")}</span>
                {view.problems.map((why) => <span key={why}>{why}</span>)}
              </div>
            )}
            <p className="m-0">{t("museTrust.programs")}</p>
            <p className="m-0">{t("museTrust.flag")}</p>
            <p className="m-0">{t("museTrust.limits")}</p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 [&_dd]:font-mono [&_dt]:text-muted-foreground">
              <dt>{t("museTrust.folder")}</dt><dd>{view.root}</dd>
              {view.repository && <><dt>{t("museTrust.repository")}</dt><dd>{view.repository}</dd></>}
              <dt>{t("museTrust.digest")}</dt><dd>{view.digest}</dd>
            </dl>
            <div className="flex flex-col gap-2">
              <span className="font-medium">{t("museTrust.files", { count: view.files.length })}</span>
              {view.files.length === 0 && view.problems.length === 0 && <span>{t("museTrust.none")}</span>}
              {view.files.map((file) => (
                <div key={file.path} data-testid="muse-trust-file" className="flex flex-col gap-0.5">
                  <span className="font-mono">{file.path}</span>
                  {starts(file.path) && <strong>{starts(file.path)}</strong>}
                  {file.link !== null && <span>{t("museTrust.link", { link: file.link })}</span>}
                  <span className="text-muted-foreground">
                    {t("museTrust.file", { bytes: file.bytes, digest: file.digest })}
                  </span>
                </div>
              ))}
            </div>
          </>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 py-3">
          {answering ? <p role="status" className="m-0 text-xs">{t("museTrust.answering")}</p> : <>
            {!view && problem && <Button variant="outline" onClick={read}>{t("museTrust.again")}</Button>}
            {view && view.standing !== "unasked" && (
              <Button variant="outline" onClick={() => void answer(null)}>{t("museTrust.withdraw")}</Button>
            )}
            <Button variant="ghost" onClick={onClose}>{t(offered ? "museTrust.decline" : "museTrust.close")}</Button>
            {offered && <Button onClick={() => void answer(view.digest)}>{t("museTrust.agree")}</Button>}
          </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
