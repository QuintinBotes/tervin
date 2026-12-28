/**
 * Agents, grouped as the design groups them (`design/screens/Agents.html`): Waiting on you,
 * Running, Finished, with Tervin's own background work at the foot.
 *
 * The groups and rows are drawn by `design/tervin/Agents.tsx`, which Tailwind reads. This
 * file holds the empty states, whose sentences stay literal here because
 * `components/empty.dom.test.tsx` reads them out of this file, and the background work.
 *
 * **Waiting on you stays above the timeline.** Opening an agent replaces the groups rather
 * than covering the surface, because a request nobody can see while they read a transcript
 * is a request answered late.
 *
 * The `approval-inbox-` and `deck-task-` testids survive the redraw deliberately: they are
 * how the tests read these rows, and what changed is what draws them.
 */

import { useEffect, useState } from "react";
import { Check, CircleDashed, LoaderCircle, Plus, X, type LucideIcon } from "lucide-react";
import { Empty } from "../../design/tervin/Empty";
import { AttentionBadge } from "../../design/tervin/StateGlyph";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { cn } from "../../lib/utils";
import { ThreadPanel } from "../../components/ThreadPanel";
import { t } from "../../lib/strings";
import {
  AgentGroup,
  DecisionCard,
  GroupHeading,
  QuestionCard,
} from "../../design/tervin/Agents";
import { SurfaceFrame } from "../../design/tervin/Board";
import { PageHeader } from "../../design/tervin/PageHeader";
import { Assistant } from "./Assistant";
import { Previews } from "./Previews";
import { unknotStatus } from "../../lib/api";
import { MapHeader } from "../../design/tervin/UnknotMap";
import { useHostRead } from "../review/useHostRead";
import { useAgents } from "./useAgents";

/**
 * How a background task is going, as a glyph that differs per state in front of the host's
 * own word. Colour follows the glyph and never carries the state alone; only a running task
 * turns, and it does so under `data-live`.
 */
const TASK_GLYPH: Record<string, { icon: LucideIcon; ink: string }> = {
  green: { icon: Check, ink: "text-success" },
  red: { icon: X, ink: "text-destructive" },
  teal: { icon: LoaderCircle, ink: "text-primary" },
};
const TASK_GLYPH_QUIET = { icon: CircleDashed, ink: "text-muted-foreground" };

function useOrbitQuestions() {
  const project = useWorkspace((s) => s.environment?.project_root);
  const switches = useWorkspace((s) => s.projectSwitches);
  const scope = `${switches}\u0000${project ?? ""}`;
  const [held, setHeld] = useState<{ scope: string; runs: api.OrbitRunView[] } | null>(null);
  useEffect(() => {
    let generation = 0;
    const read = async () => {
      const mine = ++generation;
      const runs = await api.orbitRuns().catch(() => []);
      if (mine === generation) setHeld({ scope, runs });
    };
    void read();
    const listening = api.on("board://orbit", () => void read());
    return () => {
      generation++;
      void listening.then((stop) => stop());
    };
  }, [scope]);
  // Never show a question from the previous project while the new read is out.
  if (held?.scope !== scope) return [];
  return held.runs.flatMap((run) => run.open_questions.map((question) => ({ ...question, runId: run.run_id })));
}

/**
 * The answer to an Orbit run's question, sent through `orbit decide` (spec 032 US3). Orbit
 * records it first; nothing is recorded here when Orbit refuses, and its line is the notice.
 */
function OrbitAnswer({ runId, id, question, digest }: { runId: string; id: string; question: string; digest: string }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const notice = useWorkspace((s) => s.pushNotice);
  const blank = answer.trim() === "";
  const send = () => {
    setBusy(true);
    void api
      .questionResolve({ source: "orbit", questionRef: `${runId}#${id}`, shownSha256: digest, answer })
      .then(({ decision }) => notice(t("orbit.question.recorded", { id: decision.foreign_id ?? "" })))
      .catch((e: unknown) => notice(describeError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{t("orbit.question.answer", { id: runId })}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Input
          aria-label={`Answer to: ${question}`}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="How this was settled"
          className="min-w-0 flex-1 basis-60"
        />
        <Button variant="outline" size="sm" disabled={blank || busy} onClick={send}>
          Resolve
        </Button>
      </div>
    </div>
  );
}

export function AgentsSurface() {
  const agents = useAgents();
  const status = useHostRead(unknotStatus);
  const run = status.value?.active_run != null && (
    <div className="text-xs text-muted-foreground">
      <MapHeader map={status.value.map} />
      <div>{t("unknot.mcp")}</div>
    </div>
  );
  const orbitQuestions = useOrbitQuestions();

  return (
    <SurfaceFrame
      header={
        <PageHeader title={agents.title}>
          {agents.roleFilter && (
            <>
              <span data-testid="agents-role-filter" className="text-sm text-muted-foreground">
                {agents.roleFilter.label}
              </span>
              <Button
                variant="ghost"
                size="lg"
                data-testid={agents.roleFilter.clear.testId}
                title={agents.roleFilter.clear.title}
                onClick={agents.roleFilter.clear.onClick}
              >
                {agents.roleFilter.clear.children}
              </Button>
            </>
          )}
          {agents.closeTimeline && (
            <Button
              variant="ghost"
              size="lg"
              data-testid={agents.closeTimeline.testId}
              title={agents.closeTimeline.title}
              onClick={agents.closeTimeline.onClick}
            >
              {agents.closeTimeline.children}
            </Button>
          )}
          <Button
            size="lg"
            data-testid={agents.newThread.testId}
            title={agents.newThread.title}
            onClick={agents.newThread.onClick}
          >
            <Plus aria-hidden />
            {agents.newThread.children}
          </Button>
        </PageHeader>
      }
    >
      {/* The design draws neither count; the group headings carry them on screen. */}
      <p className="sr-only" data-testid="agents-summary">
        {agents.summary}
      </p>

      {/* Above everything: the groups list agents, this lists what is asked of you, and the
          two counts come apart. A Thread holding three requests is one agent and three
          questions, and a request with no Thread belongs to no agent. */}
      <section aria-label={agents.inboxLabel} data-testid="approval-inbox" className="flex min-w-0 flex-col gap-3">
        <GroupHeading label={t("agents.group.waiting")} count={agents.waitingCount + orbitQuestions.length} waiting />
        {agents.inboxCount && (
          <span className="sr-only">
            <span data-testid="approval-inbox-count">{agents.inboxCount}</span>
            {agents.inboxOrder && ` · ${agents.inboxOrder}`}
          </span>
        )}
        {agents.inboxEmpty && agents.questions.length === 0 && orbitQuestions.length === 0 ? (
          <div data-testid="agents-inbox-empty">
            <Empty absent="Nothing is waiting on you." route={agents.inboxRoute}>
              <p className="m-0 text-xs text-muted-foreground">{agents.inboxWay}</p>
            </Empty>
          </div>
        ) : (
          <>
            {agents.decisions.map((request) => (
              <DecisionCard run={run} key={request.id} request={request} />
            ))}
            {agents.questions.map((question) => (
              <QuestionCard run={run} key={question.id} question={question} />
            ))}
            {orbitQuestions.map(({ runId, id, question, asked_at, text_sha256 }) => (
              <article key={`${runId}:${id}`} data-testid="agents-orbit-question"
                className="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 text-card-foreground">
                <div className="flex flex-wrap items-center gap-2">
                  <AttentionBadge state="waitingAnswer" />
                  <span className="text-xs text-muted-foreground">
                    {asked_at ? t("orbit.question.since", { id: runId, time: asked_at }) : t("orbit.question.blocked", { id: runId })}
                  </span>
                </div>
                <span className="font-medium [overflow-wrap:anywhere]">{question}</span>
                <span className="text-xs text-muted-foreground">{t("orbit.question.note")}</span>
                <OrbitAnswer runId={runId} id={id} question={question} digest={text_sha256 ?? ""} />
                <Button className="self-start" variant="ghost" onClick={() => useWorkspace.getState().showBoard("specs")}>
                  {t("orbit.question.specs")}
                </Button>
              </article>
            ))}
          </>
        )}
      </section>

      {status.problem && <p className="text-xs text-muted-foreground">{status.problem}</p>}
      {agents.timeline ? (
        // The timeline in the groups' place. It brings its own composer, and what is fixed
        // around the timeline comes to about 600px with Tervin's hook installed: with a card
        // waiting above it at 800px high the timeline had half a line. The surface scrolls
        // instead.
        <div className="flex min-h-[800px] min-w-0 flex-1 flex-col rounded-xl border bg-card">
          <ThreadPanel />
        </div>
      ) : (
        <>
          {agents.emptyKind === "pending" && (
            <div data-testid="agents-empty">
              <Empty
                absent="Reading the Threads this project has run."
                route={agents.emptyRoute}
              />
            </div>
          )}
          {agents.emptyKind === "failed" && (
            <div data-testid="agents-empty">
              <Empty
                absent="The Threads this project has run could not be read, so this empty list is no count of them."
                route={agents.emptyRoute}
              />
            </div>
          )}
          {agents.emptyKind === "loaded" && (
            <div data-testid="agents-empty">
              <Empty absent="No agent Threads yet." route={agents.emptyRoute} />
            </div>
          )}

          {agents.running.length > 0 && (
            <>
              <GroupHeading label={t("agents.group.running")} count={agents.running.length} />
              <AgentGroup run={run} rows={agents.running} label={t("agents.group.running")} />
            </>
          )}
          {agents.finished.length > 0 && (
            <>
              <GroupHeading label={t("agents.group.finished")} count={agents.finished.length} />
              <AgentGroup run={run} rows={agents.finished} label={t("agents.group.finished")} />
            </>
          )}

          <Assistant />
          <Previews />

            {/* Below the agents and outside their table. The heading over those rows says
                agent, and an index walk is not one: a task has no runtime, no conversation
                and no pane, and nothing about it can be waiting on you. */}
            {agents.hasTasks && (
              <section
                className="flex min-w-0 flex-none flex-col"
                aria-label={agents.backgroundLabel}
              >
                <div className="flex flex-col overflow-hidden rounded-xl border bg-card">
                  <div className="flex flex-none items-center gap-3 border-b px-3 py-2">
                    <span
                      className="text-xs font-medium text-muted-foreground tabular-nums"
                      data-testid="deck-group-background"
                      role="heading"
                      aria-level={2}
                    >
                      {agents.backgroundHeading}
                    </span>
                    <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground">{agents.backgroundLine}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid={agents.rebuild.testId}
                      title={agents.rebuild.title}
                      onClick={agents.rebuild.onClick}
                    >
                      {agents.rebuild.children}
                    </Button>
                  </div>
                  {agents.tasks.map((task) => {
                    const { icon: Icon, ink } = TASK_GLYPH[task.tone] ?? TASK_GLYPH_QUIET;
                    return (
                      // A row and not a button: there is nowhere to go. A task has no
                      // timeline, no composer and no pane, so a row that looked pressable
                      // would be a control that does nothing.
                      <div
                        key={task.id}
                        className="flex items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0"
                        data-testid="deck-task"
                      >
                        <Icon
                          aria-hidden
                          data-live={task.tone === "teal" ? "" : undefined}
                          className={cn("size-3.5 flex-none data-[live]:animate-spin", ink)}
                        />
                        <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={task.title} data-testid="deck-task-title">
                          {task.title}
                        </span>
                        <span className="flex-none text-xs text-muted-foreground" data-testid="deck-task-state">
                          {task.state}
                        </span>
                        {/* Only where the source reported a count, and then it is the
                            source's own number and its own word for what it counted. Absent
                            entirely otherwise, because a task that has counted nothing has
                            said nothing. */}
                        {task.progress && (
                          <span className="text-xs text-muted-foreground tabular-nums" data-testid="deck-task-progress">
                            {task.progress}
                          </span>
                        )}
                        {/* The one number a running task always has. Not shown once it is
                            over: what a finished walk took is a fact about the past. */}
                        {task.elapsed && (
                          <span className="text-xs text-muted-foreground tabular-nums" data-testid="deck-task-elapsed">
                            {task.elapsed}
                          </span>
                        )}
                        {/* Why a failure failed, or the caveat on a success that was not
                            complete. A walk that hit its size cap indexed the project and is
                            still missing part of it. */}
                        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground" title={task.detail ?? undefined}>
                          {task.detail ?? ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          <ThreadPanel zone="composer" />
        </>
      )}
    </SurfaceFrame>
  );
}
