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

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, TriangleAlert, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RowMenu } from "./RowMenu";
import { TestsLine } from "./TestsLine";
import { RoleIcon } from "./roles";
import type { ActionProps } from "./shapes";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { CommandStages } from "./CommandStages";
import { NamedReaches } from "./UnknotReach";
import { Literal } from "./Literal";
import type { AgentRow, AskedQuestion, InboxRow, QuestionCheck, QuestionRow } from "@/surfaces/agents/useAgents";
import { AttentionBadge, StateGlyph } from "./StateGlyph";

/** A group's heading: its name and how many it holds, the waiting one with its glyph. */
export function GroupHeading({ label, count, waiting }: { label: string; count: number; waiting?: boolean }) {
  return (
    <h2 className="m-0 mt-2.5 flex items-center gap-2 text-sm font-semibold first:mt-0">
      {waiting && count > 0 && <Pause aria-hidden className="size-4 text-attention-text" />}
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
function Answer({ props, variant }: { props: ActionProps; variant: "default" | "outline" | "ghost" }) {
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
export function DecisionCard({ request, run }: { request: InboxRow; run?: ReactNode }) {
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
        <Literal text={request.action} preserveNewlines />
      </div>
      <CommandStages stages={request.stages} agent={request.who} />
      <span className="text-xs text-muted-foreground">{request.flagged}</span>
      {/* Only what is news: a known reach, a gate Tervin cannot hold, a deadline the agent
          is under. The ordinary case of each is the design's silence, kept in the title and
          for a screen reader. */}
      <div
        className={cn(
          "flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground",
          !request.reach && request.gate.stoppable && request.deadline.open && "sr-only",
        )}
        title={request.reachWhy}
      >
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
          <span data-testid="approval-inbox-reach-unknown" className="sr-only">{request.reachNone}</span>
        )}
        <span
          data-testid="approval-inbox-gate"
          title={request.gate.why}
          className={request.gate.stoppable ? "sr-only" : undefined}
        >
          {request.gate.word}
        </span>
        <span
          data-testid="approval-inbox-deadline"
          title={request.deadline.why}
          className={request.deadline.open ? "sr-only" : undefined}
        >
          {request.deadline.word}
        </span>
      </div>
      <NamedReaches blast={request.blast} />
      {request.task && run}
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
            {request.openLabel ?? t("agents.openTerminal")}
          </Button>
        )}
        {/* Detail reopens the sheet, which answers only the request asked first. On any
            other row it could not work: the design draws no Detail, so there it is not
            drawn, and why not is left for a screen reader rather than shown as a dim button. */}
        {request.detail.disabled ? (
          <span className="sr-only" data-testid="approval-inbox-detail-elsewhere">
            {request.detail.disabledReason}
          </span>
        ) : (
          <Answer props={request.detail} variant="ghost" />
        )}
      </div>
    </WaitingFrame>
  );
}

/**
 * What the host says of each question on the card: whether it can be answered now. Asked again when
 * the session goes, because a question outlives on screen the agent that asked it, and after an
 * answer went (`sent`), because it took the ones held for it along.
 */
function useChecks({ id, asked, running, check }: QuestionRow, sent: number): Record<string, QuestionCheck> {
  const [checks, setChecks] = useState<Record<string, QuestionCheck>>({});
  const latest = useRef(check);
  latest.current = check;
  const open = asked.filter((one) => !one.timedOut).map((one) => one.id);
  const key = JSON.stringify(open);
  useEffect(() => {
    let current = true;
    // What was said before is no longer known, so nothing is pressed on it meanwhile.
    setChecks({});
    for (const question of JSON.parse(key) as string[]) {
      void latest.current(question).then((said) => {
        if (current) setChecks((now) => ({ ...now, [question]: said }));
      });
    }
    return () => {
      current = false;
    };
  }, [id, key, running, sent]);
  return checks;
}

/**
 * One question the runtime itself asked: its options, each answering with its exact label. A
 * press answers a pick of one; several are toggled and sent together. No option is drawn for one
 * the host says nobody can answer, and none can be pressed before it said.
 */
function AskedChoices({ asked, agent, runtime, check, send, engage, onSent }: {
  asked: AskedQuestion; agent: string; runtime: string; check: QuestionCheck | undefined;
  send: QuestionRow["send"]; engage: QuestionRow["engage"]; onSent: () => void;
}) {
  const digest = check && "digest" in check ? check.digest : null;
  // Once, on the first focus, key or pointer press in this question and never on display or in
  // another: one left alone must run out its clock (review-gate.md, spec 003).
  const engaged = useRef(false);
  const start = () => {
    if (engaged.current || asked.timedOut || digest === null) return;
    engaged.current = true;
    engage(asked.id);
  };
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState<string[] | null>(null);
  const [held, setHeld] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // An answer sent from this card says so itself; a held one goes with the others.
  const why = check && "why" in check && (sent === null || held) ? check.why : null;
  const busy = digest === null || (sent !== null && !held);
  const answer = (labels: string[]) => {
    if (digest === null) return;
    setProblem(null);
    setSent(labels);
    setHeld(false);
    void send(asked.id, digest, labels).then((said) => {
      if (said === "held") return setHeld(true);
      if (said === "sent") return onSent();
      setProblem(said.why);
      setSent(null);
    });
  };
  return (
    <div role="group" aria-label={asked.question} className="flex flex-col gap-1.5" data-testid="agents-asked"
      onFocusCapture={start} onKeyDownCapture={start} onPointerDownCapture={start}>
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">{runtime}</Badge>
        {asked.header}
      </span>
      <span className="font-medium [overflow-wrap:anywhere]">{asked.question}</span>
      {asked.timedOut ? (
        <span data-testid="agents-asked-timed-out">{t("agents.question.timedOut")}</span>
      ) : why !== null ? (
        <span data-testid="agents-asked-closed" role="status" className="text-xs">{why}</span>
      ) : (
        <>
          {asked.several && <span className="text-xs text-muted-foreground">{t("agents.question.pickSeveral")}</span>}
          <div className="flex flex-wrap gap-2">
            {asked.options.map((label) => (
              <Button
                key={label}
                size="lg"
                variant={picked.includes(label) ? "secondary" : "outline"}
                className="h-auto min-h-9 max-w-full whitespace-normal"
                disabled={busy}
                aria-pressed={asked.several ? picked.includes(label) : undefined}
                onClick={() =>
                  asked.several
                    ? setPicked((now) => (now.includes(label) ? now.filter((one) => one !== label) : [...now, label]))
                    : answer([label])
                }
              >
                <Literal text={label} />
              </Button>
            ))}
            {asked.several && (
              <Button size="lg" disabled={busy || picked.length === 0}
                onClick={() => answer(asked.options.filter((label) => picked.includes(label)))}>
                {t("agents.question.send")}
              </Button>
            )}
          </div>
          {sent !== null && (
            <span role="status" className="text-xs text-muted-foreground">
              {held
                ? t("agents.question.held", { answer: sent.join(", ") })
                : t("agents.question.sent", { answer: sent.join(", "), agent })}
            </span>
          )}
          {problem !== null && <span role="alert" className="text-xs">{problem}</span>}
        </>
      )}
    </div>
  );
}

/** An agent waiting with no request behind it. Its answers are drawn where its runtime sent them. */
export function QuestionCard({ question, run }: { question: QuestionRow; run?: ReactNode }) {
  const [sent, setSent] = useState(0);
  const checks = useChecks(question, sent);
  const closed = (asked: AskedQuestion) => "why" in (checks[asked.id] ?? {});
  const open = question.asked.filter((asked) => !asked.timedOut && !closed(asked));
  return (
    <WaitingFrame testId="agents-question">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {question.kind === "review" ? (
          <StateGlyph state="notReviewed" />
        ) : question.asked.some(closed) && open.length === 0 ? null : (
          <AttentionBadge state={question.kind === "question" ? "waitingAnswer" : "waitingApproval"} />
        )}
        <span className="font-semibold">{question.who}</span>
        <span className="flex-1 text-xs text-muted-foreground">{question.sub}</span>
      </div>
      <span>{question.title}</span>
      {run}
      {question.message && (
        <span className="font-medium [overflow-wrap:anywhere]" data-testid="agents-question-message">
          {question.message}
        </span>
      )}
      {question.asked.map((asked) => (
        <AskedChoices key={asked.id} asked={asked} agent={question.who} runtime={question.runtime} check={checks[asked.id]}
          send={question.send} engage={question.engage} onSent={() => setSent((n) => n + 1)} />
      ))}
      {open.length > 1 && (
        <span className="text-xs text-muted-foreground">{t("agents.question.together")}</span>
      )}
      {open.length > 0 && (
        <span className="text-xs text-muted-foreground">{t("agents.question.mayEnd", { agent: question.who })}</span>
      )}
      {question.asked.length === 0 && (
        <span className="text-xs text-muted-foreground">
          {t(
            question.kind === "question"
              ? "agents.question.absent"
              : question.kind === "approval"
                ? "agents.approval.elsewhere"
                : "agents.review.elsewhere",
          )}
        </span>
      )}
      {question.answer && (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="lg" onClick={question.answer}>
            {t(question.asked.length > 0 ? "agents.open" : "agents.answerTerminal")}
          </Button>
        </div>
      )}
    </WaitingFrame>
  );
}

/** One agent in Running or Finished. */
export function AgentRowView({ row, run }: { row: AgentRow; run?: ReactNode }) {
  return (
    <div
      data-testid="agents-row"
      data-selected={row.selected ? "" : undefined}
      className="group/row flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3.5 py-3 first:border-t-0 data-[selected]:bg-accent"
    >
      <span className="w-[110px] flex-none" data-testid="agents-status" title={row.gate.why}>
        {row.glyph ? <StateGlyph state={row.glyph} /> : <span>{row.pill.label}</span>}
        {row.observedOnly && <span className="block text-xs text-muted-foreground">{t("glyph.observed")}</span>}
      </span>
      <div className="flex w-[180px] flex-none flex-col">
        <span className="font-semibold [overflow-wrap:anywhere]" data-testid="agents-agent">
          {row.agent}
        </span>
        <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.sub}</span>
        {/* The glyph only beside the Role's name, so the shape is never the only statement. */}
        <span
          className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
          data-testid="agents-role"
          title={row.roleWhy}
        >
          {row.role && <RoleIcon role={row.role.glyph} colour={row.role.colour} size={12} />}
          {row.roleWord}
        </span>
      </div>
      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <span className="[overflow-wrap:anywhere]" data-testid="agents-title" title={row.titleWhy}>
          {row.outside ? t("agents.outside.note") : row.title}
        </span>
        {run}
        {row.tests && <TestsLine tests={row.tests} />}
        {row.outside && <span className="text-xs text-muted-foreground">{row.title}</span>}
        <span className="text-xs text-muted-foreground empty:hidden" title={row.durationWhy}>
          {[row.activity, row.observedAt].filter(Boolean).join(" · ")}
          {row.deadline && (
            <span data-testid="agents-deadline" title={row.deadline.why}>
              {" · "}
              {row.deadline.word}
            </span>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={row.onOpen} data-testid="agents-open">
          {t("agents.open")}
        </Button>
        {row.stop && (
          <Button variant="outline" size="sm" onClick={row.stop} title={t("agents.stop.why")} data-testid="agents-stop">
            {t("agents.stop")}
          </Button>
        )}
        {/* A partial interrupt's caveat as text beside Stop, not a tooltip on it. */}
        {row.stop && row.stopNote && (
          <span className="text-xs text-muted-foreground" data-testid="agents-stop-note">
            {row.stopNote}
          </span>
        )}
        {row.review && (
          <Button variant="outline" size="sm" onClick={row.review} title={t("agents.reviewChanges.why")} data-testid="agents-review">
            {t("agents.reviewChanges")}
          </Button>
        )}
        {row.terminal && (
          <Button variant="outline" size="sm" onClick={row.terminal} title={t("agents.terminal.why")} data-testid="agents-terminal">
            {t("agents.terminal")}
          </Button>
        )}
        {/* The design draws no menu on a row: shown under the pointer, the keyboard, or open. */}
        <span className="opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-[[aria-expanded=true]]:opacity-100">
          <RowMenu items={row.kebab} />
        </span>
      </div>
    </div>
  );
}

/** The rows of one group, on one card. */
export function AgentGroup({ rows, label, run }: { rows: AgentRow[]; label: string; run?: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-none flex-col overflow-hidden rounded-xl border bg-card text-card-foreground">
      {rows.map((row) => (
        <AgentRowView key={row.id} row={row} run={run} />
      ))}
    </section>
  );
}

/**
 * The pinned Agents panel beside the Terminal (`design/screens/Wide.html`): one compact card
 * per agent, the state as a glyph and a word with the agent's name at the right, then its
 * task and what it is doing. The same rows the Agents surface draws, from the same hook, so
 * the two cannot disagree. Observed agents say so in place of a task line, and a finished
 * agent Tervin gave a worktree offers Review changes. Nothing on a card stops anything.
 */
export function PinnedAgentsPanel({ rows, onClose }: { rows: AgentRow[]; onClose: () => void }) {
  return (
    <aside
      aria-label={t("agents.pinned.label")}
      data-testid="pinned-agents"
      className="tv flex w-85 flex-none flex-col border-l bg-sidebar text-foreground"
    >
      <div className="flex h-10 flex-none items-center gap-2 pr-1.5 pl-4">
        <h2 className="m-0 flex-1 text-sm font-semibold">{t("agents.pinned.title")}</h2>
        <span className="text-xs text-muted-foreground">{t("agents.pinned.word")}</span>
        <Button variant="ghost" size="icon-sm" aria-label={t("agents.pinned.close")} onClick={onClose}>
          <X aria-hidden />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto px-2 pb-2">
        {rows.length === 0 && (
          <p className="m-0 px-2 py-3 text-xs text-muted-foreground">{t("agents.pinned.none")}</p>
        )}
        {rows.map((row) => (
          <article
            key={row.id}
            data-testid="pinned-agent"
            className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3 text-card-foreground"
          >
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1" title={row.gate.why}>
                {row.glyph ? <StateGlyph state={row.glyph} /> : <span>{row.pill.label}</span>}
                {row.observedOnly && <span className="block text-xs text-muted-foreground">{t("glyph.observed")}</span>}
              </span>
              <span className="min-w-0 overflow-hidden font-semibold text-ellipsis whitespace-nowrap">{row.agent}</span>
            </div>
            <span className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
              {row.outside ? t("agents.outside.note") : row.title}
            </span>
            {(row.activity || row.observedAt) && (
              <span className="font-mono text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                {[row.activity, row.observedAt].filter(Boolean).join(" · ")}
              </span>
            )}
            {row.review && (
              <Button variant="outline" size="sm" className="mt-1 self-start" onClick={row.review}>
                {t("agents.reviewChanges")}
              </Button>
            )}
          </article>
        ))}
      </div>
    </aside>
  );
}
