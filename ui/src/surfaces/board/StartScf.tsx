/**
 * Start in SCF (spec 042 US4): the exact text and repository one press sends, whole, and the task
 * on SCF's board it is sent for, if the person names one: SCF makes one otherwise. Nothing is sent
 * until Start is pressed, and it is sent once.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";

const TEXT = "whitespace-pre-wrap [overflow-wrap:anywhere]";

export function StartScf({ card, onClose }: { card: api.TaskCard; onClose: () => void }) {
  const [sheet, setSheet] = useState<api.ScfStartSheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rows, setRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [reading, setReading] = useState(false);
  const [scfTask, setScfTask] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<api.ScfSent | null>(null);
  /** State is a render late, and a second click can come before it. */
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    api.scfStartSheet(card.task.id).then(
      (answer) => {
        if (!live) return;
        setSheet(answer);
        // Started before: the same SCF task again, or SCF would make a second one.
        if (answer.link?.server === answer.server) setScfTask((typed) => typed || (answer.link?.scf_task_id ?? ""));
      },
      (e) => { if (live) setProblem(describeError(e)); },
    );
    return () => { live = false; };
  }, [card.task.id]);

  async function readBoard() {
    if (reading) return;
    setReading(true);
    setProblem(null);
    try {
      setRows((await api.scfRead("board", null)).rows.filter((row) => typeof row.id === "string"));
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      setReading(false);
    }
  }

  async function start() {
    if (!sheet || busy.current || sent) return;
    busy.current = true;
    setSending(true);
    setProblem(null);
    try {
      setSent(await api.scfStart(card.task.id, scfTask.trim() || null, sheet.digest));
    } catch (e) {
      // A call that failed here does not say whether the host sent it, so none is offered again.
      setSheet(null);
      setProblem(describeError(e));
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  const body = sheet?.body;
  /** The sheet's, which the press is checked against: the card's can be older. */
  const before = sheet ? sheet.link : card.scf;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose(); }}>
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        className="max-h-[85vh] w-[640px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("scf.start.title", { key: card.task.key })}</DialogTitle>
          <DialogDescription>{t("scf.start.what")}</DialogDescription>
        </DialogHeader>
        {before && !sent && (
          <p className="text-sm" data-testid="scf-start-before">
            {[
              before.run_id && t("scf.start.before", { id: before.run_id }),
              before.unseen_at && t("scf.start.beforeUnseen"),
            ].filter(Boolean).join(" ")}
          </p>
        )}
        {sheet && body && (
          <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm select-text [&_dt]:text-muted-foreground" data-testid="scf-start-body">
            <dt>{t("scf.start.server")}</dt><dd className={TEXT}>{sheet.server}</dd>
            <dt>{t("scf.start.repo")}</dt><dd className={TEXT}>{body.repo_targets.map((one) => one.repo).join(", ")}</dd>
            <dt>{t("scf.start.objective")}</dt><dd className={TEXT}>{body.objective}</dd>
            {body.description !== undefined && (
              <><dt>{t("scf.start.description")}</dt><dd className={TEXT}>{body.description}</dd></>
            )}
            {body.acceptance_criteria.length > 0 && (
              <>
                <dt>{t("scf.start.criteria")}</dt>
                <dd>
                  <ul className="flex flex-col gap-1">
                    {body.acceptance_criteria.map((one) => <li key={one.id} className={TEXT}>{`${one.id} ${one.text}`}</li>)}
                  </ul>
                </dd>
              </>
            )}
          </dl>
        )}
        {sheet && !sent && (
          <div className="flex min-w-0 flex-col gap-2 text-sm">
            <p className="text-xs text-muted-foreground">{t("scf.start.mayTask")}</p>
            <Button size="sm" variant="outline" className="self-start" disabled={reading} onClick={() => void readBoard()}>
              {reading ? t("scf.reading", { cli: "scf-cli" }) : t("scf.start.readBoard")}
            </Button>
            {rows?.length === 0 && <p>{t("scf.none")}</p>}
            {rows && rows.length > 0 && (
              <ul className="flex max-h-48 min-w-0 flex-col overflow-y-auto" aria-label={t("scf.start.pick")}>
                {rows.map((row) => (
                  <li key={String(row.id)}>
                    <Button
                      size="sm"
                      variant={scfTask === row.id ? "secondary" : "ghost"}
                      className="h-auto w-full justify-start whitespace-normal text-left"
                      aria-pressed={scfTask === row.id}
                      onClick={() => setScfTask(String(row.id))}
                    >
                      {[row.key, row.status, row.title].filter((part) => typeof part === "string").join(" · ")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("scf.start.taskId")}
              <Input
                className="font-mono"
                spellCheck={false}
                autoComplete="off"
                value={scfTask}
                onChange={(event) => setScfTask(event.target.value)}
              />
            </label>
          </div>
        )}
        {problem && <p role="alert" className="text-sm text-destructive select-text">{problem}</p>}
        {sent && <p role="status" data-state={sent.state} data-testid="scf-started" className={`text-sm select-text ${TEXT}`}>{sent.words}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={sending} onClick={onClose}>{t("scf.start.close")}</Button>
          {sheet && !sent && (
            <Button disabled={sending} onClick={() => void start()}>
              {sending ? t("scf.approval.sending") : t("scf.start.press")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
