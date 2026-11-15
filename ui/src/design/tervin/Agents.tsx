/**
 * The Agents surface's groups and rows (`design/screens/Agents.html`).
 *
 * **Presentational.** Every word and every action comes from `useAgents()` in
 * `surfaces/agents`; this lives here because Tailwind reads this folder and not that one.
 *
 * Three groups. **Waiting on you**: one card per held request, edged in the attention
 * colour, answered in place with the same `resolveApproval` call the sheet and the pane
 * card make; and one card per agent waiting with no request (a question, a review), which
 * is answered in its terminal because no event carries the answers (spec 003). **Running**
 * and **Finished**: a row per agent, the state as a glyph and a word, Open, and Stop only
 * where the runtime said a turn can be interrupted. An agent Tervin did not start says
 * Observed and has no Stop.
 */

import type { ReactNode } from "react";
import { Pause, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ButtonProps as GlowButtonProps } from "@/design/glow/Button";
import { Kebab } from "@/design/glow/Kebab";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { AgentRow, InboxRow, QuestionRow } from "@/surfaces/agents/useAgents";
import { AttentionBadge, StateGlyph } from "./StateGlyph";

/** A group's heading: its name and how many it holds, the waiting one with its glyph. */
export function GroupHeading({ label, count, waiting }: { label: string; count: number; waiting?: boolean }) {
  return (
    <h2 className="m-0 mt-2.5 flex items-center gap-2 text-sm font-semibold first:mt-0">
      {waiting && <Pause aria-hidden className="size-4 text-attention-text" />}
      {label}
      <span className="text-xs font-normal text-muted-foreground" data-testid="agents-group-count">
        {count}
      </span>
    </h2>
  );
}

/**
 * One of the hook's button descriptions, drawn as a stock button.
 *
 * A disabled one says why beside itself rather than only in a tooltip: a reason a pointer
 * has to find is a silent disabled control.
 */
function Answer({ props, variant }: { props: GlowButtonProps; variant: "default" | "outline" | "ghost" }) {
  return (
    <>
      <Button
        variant={variant}
        size="lg"
        data-testid={props.testId}
        title={props.title}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        {props.children}
      </Button>
      {props.disabled && props.disabledReason && (
        <span className="text-xs text-muted-foreground">{props.disabledReason}</span>
      )}
    </>
  );
}

function WaitingFrame({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <article
      data-testid={testId}
      className="flex flex-col gap-2.5 rounded-xl border-2 border-attention bg-card p-3.5 text-card-foreground"
    >
      {children}
    </article>
  );
}

/** A request Tervin is holding, answered here. */
export function DecisionCard({ request }: { request: InboxRow }) {
  return (
    <WaitingFrame testId="approval-inbox-row">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <AttentionBadge state="waitingApproval" />
        <span className="font-semibold">{request.who}</span>
        <span className="flex-1 text-xs text-muted-foreground">{request.sub}</span>
        {request.held && <span className="text-xs text-muted-foreground">{request.held}</span>}
      </div>
      {request.task && <span>{request.task}</span>}
      <div
        data-testid="approval-inbox-action"
        className="rounded-md border px-3 py-2 font-mono text-sm [overflow-wrap:anywhere] select-text"
      >
        {request.action}
      </div>
      <span className="text-xs text-muted-foreground">{request.flagged}</span>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" title={request.reachWhy}>
        {request.reach ? (
          <span
            data-testid="approval-inbox-reach"
            data-leaves={request.reach.leaves ? "" : undefined}
            className={cn("inline-flex items-center gap-1", request.reach.leaves && "font-medium text-foreground")}
          >
            {request.reach.leaves && <TriangleAlert aria-hidden className="size-3.5" />}
            {request.reach.text}
          </span>
        ) : (
          <span data-testid="approval-inbox-reach-unknown">{request.reachNone}</span>
        )}
        <span data-testid="approval-inbox-gate" title={request.gate.why}>
          {request.gate.word}
        </span>
        <span data-testid="approval-inbox-deadline" title={request.deadline.why}>
          {request.deadline.word}
        </span>
      </div>
      {request.observed && (
        <p className="text-xs" data-testid="approval-inbox-observed">
          {request.observed}
        </p>
      )}
      {request.tooLate && (
        <p className="text-xs" data-testid="approval-inbox-too-late">
          {request.tooLate}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Answer props={request.approve} variant="default" />
        <Answer props={request.deny} variant="outline" />
        {request.openInTerminal && (
          <Button variant="ghost" size="lg" onClick={request.openInTerminal}>
            {t("agents.openTerminal")}
          </Button>
        )}
        <Answer props={request.detail} variant="ghost" />
      </div>
    </WaitingFrame>
  );
}

/** An agent waiting with no request behind it. Its answers have no event, so none are drawn. */
export function QuestionCard({ question }: { question: QuestionRow }) {
  return (
    <WaitingFrame testId="agents-question">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {question.kind === "review" ? (
          <StateGlyph state="notReviewed" />
        ) : (
          <AttentionBadge state={question.kind === "question" ? "waitingAnswer" : "waitingApproval"} />
        )}
        <span className="font-semibold">{question.who}</span>
        <span className="flex-1 text-xs text-muted-foreground">{question.sub}</span>
      </div>
      <span>{question.title}</span>
      {question.message && (
        <span className="font-medium [overflow-wrap:anywhere]" data-testid="agents-question-message">
          {question.message}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        {t(
          question.kind === "question"
            ? "agents.question.absent"
            : question.kind === "approval"
              ? "agents.approval.elsewhere"
              : "agents.review.elsewhere",
        )}
      </span>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="lg" onClick={question.answer}>
          {t("agents.answerTerminal")}
        </Button>
      </div>
    </WaitingFrame>
  );
}

/** One agent in Running or Finished. */
export function AgentRowView({ row }: { row: AgentRow }) {
  return (
    <div
      data-testid="agents-row"
      data-selected={row.selected ? "" : undefined}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3.5 py-3 first:border-t-0 data-[selected]:bg-accent"
    >
      <span className="w-[110px] flex-none" data-testid="agents-status" title={row.gate.why}>
        {row.glyph ? <StateGlyph state={row.glyph} /> : <span>{row.pill.label}</span>}
      </span>
      <div className="flex w-[180px] flex-none flex-col">
        <span className="font-semibold [overflow-wrap:anywhere]" data-testid="agents-agent">
          {row.agent}
        </span>
        <span className="text-xs text-muted-foreground">{row.sub}</span>
      </div>
      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <span className="[overflow-wrap:anywhere]" data-testid="agents-title" title={row.titleWhy}>
          {row.outside ? t("agents.outside.note") : row.title}
        </span>
        {row.outside && <span className="text-xs text-muted-foreground">{row.title}</span>}
        <span className="text-xs text-muted-foreground">
          {[row.doing, row.observedAt, row.duration].filter(Boolean).join(" · ")}
          {row.deadline && (
            <span data-testid="agents-deadline" title={row.deadline.why}>
              {" · "}
              {row.deadline.word}
            </span>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={row.onOpen} data-testid="agents-open">
          {t("agents.open")}
        </Button>
        {row.stop && (
          <Button variant="outline" onClick={row.stop} title={t("agents.stop.why")} data-testid="agents-stop">
            {t("agents.stop")}
          </Button>
        )}
        {row.review && (
          <Button variant="outline" onClick={row.review} title={t("agents.reviewChanges.why")} data-testid="agents-review">
            {t("agents.reviewChanges")}
          </Button>
        )}
        <Kebab items={row.kebab} />
      </div>
    </div>
  );
}

/** The rows of one group, on one card. */
export function AgentGroup({ rows, label }: { rows: AgentRow[]; label: string }) {
  return (
    <section aria-label={label} className="flex flex-col rounded-xl border bg-card text-card-foreground">
      {rows.map((row) => (
        <AgentRowView key={row.id} row={row} />
      ))}
    </section>
  );
}
