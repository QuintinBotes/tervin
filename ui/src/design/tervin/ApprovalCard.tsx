/**
 * The approval, drawn in the pane where the command would run (`design/screens/Approval.html`).
 *
 * **It takes no focus and is not an overlay.** The pane it sits in refuses typing while it
 * is drawn (`paneHoldsApproval` in `lib/store.ts`), so plain Return reaches neither the
 * shell nor this card. The keyboard only refuses (the owner, 2026-12-10): Cmd+. denies the
 * request this card shows (`keyedApproval`), and allowing takes a press on a button. No key
 * cap is drawn: Cmd+. is named in the hint bar and the keyboard reference.
 *
 * It answers through `resolveApproval`, the call the modal sheet makes, so a decision is one
 * call site and one audit row however many places draw the request.
 *
 * **What it does not draw, and why.** The design's "Agent's stated reason" column is absent:
 * `ApprovalRequest.reason` is Tervin's own sentence (the rule's or the classifier's), never
 * the agent's, and no field carries what the agent said. The "Edit rule" link is absent:
 * a built-in rule is switched in Settings and no rule is edited in place.
 */

import { useEffect, useState } from "react";
import { ChevronDown, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { attachesARead, leavesTheWorktree, type ApprovalRequest } from "@/lib/api";
import { answerStillReaches, approvalsForThread, holdEndsIn, paneThread, useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";
import { EditImpact } from "@/design/tervin/EditImpact";
import { NOT_CONFIRMED, reachSentence } from "@/components/ApprovalSheet";
import { RaiseTokenLimit } from "@/design/tervin/TokenLimit";
import { CommandStages } from "./CommandStages";
import { EnglishOriginals } from "./EnglishOriginals";
import { ScanNotice } from "./ScanNotice";
import { NamedReaches } from "./UnknotReach";
import { Literal } from "@/design/tervin/Literal";

/** The minute clock the wait is read from: a wait in minutes has nothing to say per second. */
const MINUTE_MS = 60_000;

function waitedFor(createdAt: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(createdAt)) / MINUTE_MS);
  if (!Number.isFinite(minutes) || minutes < 1) return t("approvalCard.age.now");
  if (minutes < 60) return t("approvalCard.age.minutes", { n: minutes });
  return t("approvalCard.age.hours", { n: Math.floor(minutes / 60) });
}

/** The requests held for the Thread this pane runs or shows, one at a time, at the pane's foot. */
export function PaneApproval({ paneId }: { paneId: string }) {
  // Two stable fields rather than the derived list, which is a new array every read.
  const pending = useWorkspace((s) => s.pendingApprovals);
  const threadId = useWorkspace((s) => paneThread(s.panes[paneId]));
  // Only a terminal refuses typing meanwhile: a conversation's own box stays open.
  const holdsKeys = useWorkspace((s) => !s.panes[paneId]?.content);
  const requests = approvalsForThread(pending, threadId);
  const request = requests[0];
  if (!request) return null;
  return <ApprovalCard key={request.id} request={request} total={requests.length} holdsKeys={holdsKeys} />;
}

export function ApprovalCard({
  request,
  total,
  holdsKeys = true,
}: {
  request: ApprovalRequest;
  total: number;
  holdsKeys?: boolean;
}) {
  const resolveApproval = useWorkspace((s) => s.resolveApproval);
  const alwaysDeny = useWorkspace((s) => s.alwaysDeny);
  const home = useWorkspace((s) => s.environment?.home ?? null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notConfirmed, setNotConfirmed] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);

  // Drawn again the moment a hold runs out, so the card says it is too late when Cmd+. stops
  // denying, rather than up to a minute after.
  useEffect(() => {
    const left = holdEndsIn(request, Date.now());
    if (!(left > 0)) return;
    const timer = setTimeout(() => setNow(Date.now()), left + 1);
    return () => clearTimeout(timer);
  }, [request]);

  const agent = request.actor;
  const held = request.interceptable;
  const attach = attachesARead(request);
  const reaches = answerStillReaches(request, now);
  const where = home && request.cwd.startsWith(home) ? `~${request.cwd.slice(home.length)}` : request.cwd;
  // The request's own sentence first, then any other finding the classifier made.
  const reasons = [request.reason, ...request.risk.reasons.filter((r) => r !== request.reason)];
  const wider = request.once_only
    ? []
    : request.available_scopes.filter((scope) => scope.scope !== "once");

  async function resolve(outcome: Record<string, unknown> | "always deny") {
    setBusy(true);
    setNotConfirmed(null);
    const answer = await (outcome === "always deny" ? alwaysDeny(request) : resolveApproval(request.id, outcome));
    setNotConfirmed(answer ? (NOT_CONFIRMED[answer.result] ?? null) : null);
    setBusy(false);
  }

  return (
    <div
      data-approval-card
      className="tv flex max-h-[60%] flex-none flex-col gap-1.5 overflow-auto px-3 pt-1 pb-3"
    >
      <section
        aria-label={held ? t("approvalCard.heading") : t("approvalCard.headingObserved")}
        data-testid="approval-card"
        className="shrink-0 overflow-hidden rounded-lg border-2 border-attention bg-terminal-card text-sm text-terminal-foreground"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-attention px-3.5 py-2 font-semibold text-attention-foreground">
          <Pause aria-hidden className="size-4" />
          <span className="flex-1">
            {held ? t("approvalCard.heading") : t("approvalCard.headingObserved")}
          </span>
          <span className="font-medium" data-testid="approval-card-waited">
            {t("approvalCard.waited", { agent, age: waitedFor(request.created_at, now) })}
          </span>
        </div>

        <div className="flex flex-col gap-3.5 p-3.5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-terminal-muted">
              {held ? t("approvalCard.command", { agent }) : t("approvalCard.commandObserved", { agent })}
            </span>
            <div
              data-testid="approval-card-command"
              className="rounded-md border border-terminal-border bg-terminal px-3 py-2.5 font-mono text-sm [overflow-wrap:anywhere] select-text"
            >
              <Literal text={request.action} preserveNewlines />
            </div>
            <CommandStages stages={request.stages} agent={agent} />
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-x-6 gap-y-3.5">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-terminal-muted">{t("approvalCard.why")}</span>
              {reasons.map((reason) => (
                <span key={reason}>{reason}</span>
              ))}
              {request.risk.matched_rule && (
                <span data-testid="approval-card-rule">
                  {t("approvalCard.rule", { rule: request.risk.matched_rule })}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-terminal-muted">{t("approvalCard.where")}</span>
              <span className="font-mono" title={request.cwd}>
                {where}
              </span>
              {request.host !== "local" && (
                <span>{t("approvalCard.host", { host: request.host || t("host.unknown") })}</span>
              )}
              <span className="text-xs text-terminal-muted" data-testid="approval-card-reaches">
                {reachSentence(request)}
              </span>
              {request.blast && leavesTheWorktree(request.blast) && (
                <span className="text-xs">{t("approval.leavesWorktree")}</span>
              )}
            </div>
          </div>

          <NamedReaches key={request.id} blast={request.blast} />
          <ScanNotice request={request} />
          <EditImpact request={request} />

          {!held && (
            <p className="text-xs" data-testid="approval-card-observed">
              <strong>{t("approval.cannotStop.lead")}</strong> {t("approval.cannotStop.rest")}
            </p>
          )}
          {request.unconfirmed && (
            <p className="text-xs" data-testid="approval-card-unconfirmed">
              {t("gate.unconfirmed.why")}
            </p>
          )}
          {!reaches && (
            <p className="text-xs" data-testid="approval-card-too-late">
              <strong>{t("approval.tooLate.lead")}</strong> {t("approval.tooLate.rest")}
            </p>
          )}
          {notConfirmed && (
            <p role="alert" className="text-xs" data-testid="approval-card-not-confirmed">
              {notConfirmed}
            </p>
          )}

          <RaiseTokenLimit request={request} />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="lg"
              className="px-4"
              data-testid="approval-card-allow"
              disabled={busy}
              onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
            >
              {attach
                ? t("approval.attachOnce")
                : held
                  ? t("approval.allowOnce")
                  : t("approval.acknowledge")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="px-4"
              data-testid="approval-card-deny"
              disabled={busy}
              onClick={() => void resolve({ outcome: "deny", reason: "Denied by the user." })}
            >
              {attach
                ? t("approval.refuseAttach")
                : held
                  ? t("approval.dontRun")
                  : t("approval.recordRefusal")}
            </Button>
            {held && !request.unconfirmed && (
              <Button
                size="lg"
                variant="outline"
                className="px-4"
                data-testid="approval-card-always-deny"
                title={t("approval.alwaysDeny.why")}
                disabled={busy}
                onClick={() => void resolve("always deny")}
              >
                {t("approval.alwaysDeny")}
              </Button>
            )}
            {wider.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button size="lg" variant="ghost" disabled={busy} data-testid="approval-card-more" />}
                >
                  {t("approvalCard.more")}
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-64">
                  {wider.map((scope) => (
                    <DropdownMenuItem
                      key={scope.scope}
                      data-testid={`approval-card-scope-${scope.scope}`}
                      onClick={() => void resolve({ outcome: "approve", scope })}
                    >
                      {scope.scope === "task"
                        ? held
                          ? t("approval.allowTask")
                          : t("approval.acknowledgeTask")
                        : held
                          ? t("approval.allowWorkspace")
                          : t("approval.acknowledgeWorkspace")}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {request.once_only && (
              <span className="text-xs text-terminal-muted">{t("approval.onceOnly")}</span>
            )}
            {busy && (
              <span role="status" className="text-xs text-terminal-muted">
                {t("approval.deciding")}
              </span>
            )}
            <span className="flex-1" />
            {total > 1 && (
              <span className="text-xs text-terminal-muted">
                {t("approvalCard.position", { n: 1, total })}
              </span>
            )}
            <span className="text-xs text-terminal-muted">{t("approvalCard.recorded")}</span>
          </div>
        </div>
      </section>
      <EnglishOriginals />
      <p className="font-mono text-xs text-terminal-muted" data-testid="approval-card-paused">
        {held ? `${t("approvalCard.paused", { agent })} ` : ""}
        {holdsKeys && t("approvalCard.keysHeld")}
      </p>
    </div>
  );
}
