/**
 * A spec-kit feature's Tasks as GitHub issues (spec 001 US3).
 *
 * Opening the sheet reads GitHub through the person's `gh`: which Tasks already have an issue,
 * and in what state, which the card then draws. Every issue Create would send is drawn here in
 * full, with where it goes, before anything is sent, and the press sends what was drawn: the
 * host refuses it, sending nothing, where it would now send anything else.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "@/lib/strings";

const NOTE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";

export function IssuesSheet({
  projectRoot,
  specId,
  onClose,
}: {
  projectRoot: string;
  specId: string;
  onClose: () => void;
}) {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [view, setView] = useState<api.IssuesView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let current = true;
    void api
      .speckitIssues(projectRoot, specId)
      .then((read) => current && setView(read))
      .catch((e: unknown) => current && setProblem(describeError(e)));
    return () => {
      current = false;
    };
  }, [projectRoot, specId]);

  const repo = view?.repo ?? null;
  const drafts = view?.drafts ?? [];
  const send = async () => {
    if (repo === null || sending) return;
    setSending(true);
    setProblem(null);
    try {
      const sent = await api.speckitIssuesCreate(projectRoot, specId, { repo, drafts });
      const filed = sent.created.length === 1 ? t("issuesSheet.filed1") : t("issuesSheet.filedIssues", { n: sent.created.length });
      pushNotice([t("issuesSheet.on", { filed, repo }), sent.problem].filter(Boolean).join(" "));
      onClose();
    } catch (e: unknown) {
      setProblem(describeError(e));
      setSending(false);
    }
  };

  const why = view?.absent ?? view?.problem ?? null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !sending) onClose();
      }}
    >
      <DialogContent
        aria-modal="true"
        data-testid="issues-sheet"
        className="max-h-[85vh] w-[720px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("issuesSheet.fileAsGithubIssues")}</DialogTitle>
          <DialogDescription>
            {view === null && problem === null
              ? t("issuesSheet.readingGithubThroughGh")
              : repo === null
                ? t("issuesSheet.nothingHereCanBeSent")
                : t("issuesSheet.eachIssueBelowIsSent", { repo })}
          </DialogDescription>
        </DialogHeader>
        {why !== null && <p className={NOTE}>{why}</p>}
        {view !== null && view.repo !== null && (
          <div className="flex min-w-0 flex-col gap-3">
            <p className={NOTE}>
              {t("issuesSheet.alreadyFiledOfIssuesRead", { n: view.linked.length, issuesRead: view.issues_read })}
              {view.labels_left_off.length > 0 &&
                ` ${t("issuesSheet.notLabelsOnSoLeft", { repo: view.repo, labelsLeftOff: view.labels_left_off.join(", ") })}`}
            </p>
            {view.held_back.map((said) => (
              <p key={said} className={NOTE}>
                {said}
              </p>
            ))}
            {drafts.map((draft) => (
              <div
                key={draft.task_id}
                data-testid="issues-draft"
                className="flex min-w-0 flex-col gap-1 rounded-md border p-2"
              >
                <span className="text-sm font-medium [overflow-wrap:anywhere]">{draft.title}</span>
                {draft.labels.length > 0 && (
                  <span className={NOTE}>{`Labels: ${draft.labels.join(", ")}`}</span>
                )}
                <pre className="m-0 max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap select-text">
                  {draft.body}
                </pre>
              </div>
            ))}
          </div>
        )}
        {problem !== null && (
          <p className="m-0 text-sm text-destructive [overflow-wrap:anywhere]" role="alert">
            {problem}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={sending} onClick={onClose}>{t("issuesSheet.cancel")}</Button>
          {repo !== null && drafts.length > 0 && (
            <Button type="button" disabled={sending} onClick={() => void send()}>
              {sending
                ? t("issuesSheet.sending")
                : t("issuesSheet.createOn", { drafts: drafts.length === 1 ? "1 issue" : t("issuesSheet.issues", { n: drafts.length }), repo })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
