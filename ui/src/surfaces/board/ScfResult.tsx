/**
 * A leased SCF run's result (#328): the commits, the diff and what Tervin attests, whole, before
 * Send to SCF. SCF checks and delivers what it is sent, so nothing here says it was delivered:
 * "Ask SCF" repeats what SCF says. Give it back ends the run in SCF and leaves the work here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DiffView } from "../../design/tervin/DiffView";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";

const TEXT = "whitespace-pre-wrap [overflow-wrap:anywhere]";

function Files({ files }: { files: api.FileDiff[] }) {
  return files.map((file) => (
    <details key={file.path} open className="min-w-0 text-sm">
      <summary className={`cursor-pointer font-mono text-xs ${TEXT}`}>
        {file.old_path && file.old_path !== file.path ? `${file.old_path} → ${file.path}` : file.path}
      </summary>
      {file.binary ? <p className="text-muted-foreground">{t("scf.result.notText")}</p> : <DiffView hunks={file.hunks} />}
    </details>
  ));
}

export function ScfResult({ card, onClose }: { card: api.TaskCard; onClose: () => void }) {
  const taskId = card.task.id;
  const held = card.lease?.state === "held" || card.lease?.state === "sending";
  const [sheet, setSheet] = useState<api.ScfResultSheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<api.ScfSent | null>(null);
  const [sending, setSending] = useState(false);
  /** State is a render late, and a second click can come before it. */
  const busy = useRef(false);

  const read = useCallback(async () => {
    try {
      setSheet(await api.scfResultSheet(taskId));
    } catch (e) {
      setSheet(null);
      setProblem(describeError(e));
    }
  }, [taskId]);

  // Once, as it opens: a sheet redrawn under the person would not be the one they read.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !held) return;
    opened.current = true;
    void read();
  }, [held, read]);

  async function press(work: () => Promise<api.ScfSent>, ends: boolean) {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setProblem(null);
    setSaid(null);
    try {
      setSaid(await work());
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      // What was shown is spent by a press that sends, whatever came of it.
      if (ends) setSheet(null);
      busy.current = false;
      setSending(false);
    }
  }

  const claims = sheet?.body.attestation;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose(); }}>
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        className="max-h-[85vh] w-[860px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("scf.result.title", { key: card.task.key })}</DialogTitle>
          <DialogDescription>{t("scf.result.what")}</DialogDescription>
        </DialogHeader>
        {card.lease && !said && <p className={`text-sm select-text ${TEXT}`} data-testid="scf-lease-words">{card.lease.words}</p>}
        {sheet && claims && (
          <>
            <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm select-text [&_dt]:text-muted-foreground" data-testid="scf-result-sheet">
              <dt>{t("scf.start.server")}</dt><dd className={TEXT}>{sheet.server}</dd>
              <dt>{t("scf.start.repo")}</dt><dd className={TEXT}>{sheet.repo}</dd>
              <dt>{t("scf.result.commits")}</dt>
              <dd className={TEXT}>{t("scf.result.range", { n: sheet.commits.length, base: sheet.base.slice(0, 12), branch: sheet.branch })}</dd>
              <dt>{t("scf.result.summary")}</dt><dd className={TEXT}>{sheet.body.summary}</dd>
              <dt>{t("scf.result.model")}</dt><dd className={TEXT}>{claims.model ?? t("scf.result.notObserved")}</dd>
              <dt>{t("scf.result.isolation")}</dt><dd className={TEXT}>{claims.isolation ?? t("scf.result.notObserved")}</dd>
              <dt>{t("scf.result.tools")}</dt>
              <dd className={TEXT}>{claims.tool_calls.length > 0 ? claims.tool_calls.join(", ") : t("scf.result.notObserved")}</dd>
            </dl>
            {sheet.blocked && (
              <div className="text-sm" role="status" data-testid="scf-result-blocked">
                <p className={TEXT}>{sheet.blocked}</p>
                {sheet.uncommitted.length > 0 && (
                  <ul className="mt-1 font-mono text-xs">
                    {sheet.uncommitted.map((path) => <li key={path} className={TEXT}>{path}</li>)}
                  </ul>
                )}
              </div>
            )}
            <Files files={sheet.files} />
            {sheet.commits.length > 0 && (
              <section className="flex min-w-0 flex-col gap-2 text-sm" data-testid="scf-result-commits">
                <h3 className="text-xs text-muted-foreground">{t("scf.result.each")}</h3>
                {sheet.commits.map((commit) => (
                  <details key={commit.id} className="min-w-0">
                    <summary className={`cursor-pointer ${TEXT}`}>
                      <span className="font-mono text-xs">
                        {t(commit.committer === commit.author ? "scf.result.commit" : "scf.result.committed", {
                          id: commit.id.slice(0, 12), author: commit.author, committer: commit.committer,
                        })}
                      </span>
                      {" "}{commit.message}
                    </summary>
                    <Files files={commit.files} />
                  </details>
                ))}
              </section>
            )}
          </>
        )}
        {problem && <p role="alert" className="text-sm text-destructive select-text">{problem}</p>}
        {said && <p role="status" data-state={said.state} className={`text-sm select-text ${TEXT}`}>{said.words}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={sending} onClick={onClose}>{t("scf.start.close")}</Button>
          <Button variant="outline" disabled={sending} onClick={() => void press(() => api.scfLeaseAsk(taskId), false)}>
            {sending ? t("scf.approval.sending") : t("scf.result.ask")}
          </Button>
          {sheet && !sending && (
            <Button variant="outline" onClick={() => void press(() => api.scfLeaseGiveBack(taskId, sheet.digest), true)}>
              {t("scf.result.giveBack")}
            </Button>
          )}
          {sheet && !sheet.blocked && !sending && (
            <Button onClick={() => void press(() => api.scfResultSend(taskId, sheet.digest), true)}>{t("scf.result.send")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
