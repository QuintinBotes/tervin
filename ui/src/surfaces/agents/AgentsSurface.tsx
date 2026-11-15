/**
 * Agents, grouped as the design groups them (`design/screens/Agents.html`): Waiting on you,
 * Running, Finished, with Tervin's own background work at the foot.
 *
 * The groups and rows are drawn by `design/tervin/Agents.tsx`, which Tailwind reads. This
 * file holds the empty states, whose sentences stay literal here because
 * `components/empty.dom.test.tsx` reads them out of this file, and the background work,
 * still drawn in the old interface's classes until that list is redrawn.
 *
 * **Waiting on you stays above the timeline.** Opening an agent replaces the groups rather
 * than covering the surface, because a request nobody can see while they read a transcript
 * is a request answered late.
 *
 * The `approval-inbox-` and `deck-task-` testids survive the redraw deliberately: they are
 * how the tests read these rows, and what changed is what draws them.
 */

import { Button as GlowButton } from "../../design/glow/Button";
import { Empty } from "../../design/glow/Empty";
import { Panel } from "../../design/glow/Panel";
import { Button } from "../../components/ui/button";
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
import { useAgents } from "./useAgents";

export function AgentsSurface() {
  const agents = useAgents();

  return (
    <SurfaceFrame
      header={
        <PageHeader title={agents.title}>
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
            {agents.newThread.children}
          </Button>
        </PageHeader>
      }
    >
      <p className="meta" data-testid="agents-summary" style={{ margin: 0 }}>
        {agents.summary}
      </p>

      {/* Above everything: the groups list agents, this lists what is asked of you, and the
          two counts come apart. A Thread holding three requests is one agent and three
          questions, and a request with no Thread belongs to no agent. */}
      <section aria-label={agents.inboxLabel} data-testid="approval-inbox" className="col" style={{ gap: "var(--sp-4)" }}>
        <GroupHeading label={t("agents.group.waiting")} count={agents.waitingCount} waiting />
        {agents.inboxCount && (
          <span className="meta">
            <span data-testid="approval-inbox-count">{agents.inboxCount}</span>
            {agents.inboxOrder && ` · ${agents.inboxOrder}`}
          </span>
        )}
        {agents.inboxEmpty && agents.questions.length === 0 ? (
          <div data-testid="agents-inbox-empty">
            <Empty absent="Nothing is waiting on you." route={agents.inboxRoute}>
              <p className="meta">{agents.inboxWay}</p>
            </Empty>
          </div>
        ) : (
          <>
            {agents.decisions.map((request) => (
              <DecisionCard key={request.id} request={request} />
            ))}
            {agents.questions.map((question) => (
              <QuestionCard key={question.id} question={question} />
            ))}
          </>
        )}
      </section>

      {agents.timeline ? (
        // The timeline in the groups' place. It brings its own composer.
        <Panel className="col grow">
          <ThreadPanel />
        </Panel>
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
              <AgentGroup rows={agents.running} label={t("agents.group.running")} />
            </>
          )}
          {agents.finished.length > 0 && (
            <>
              <GroupHeading label={t("agents.group.finished")} count={agents.finished.length} />
              <AgentGroup rows={agents.finished} label={t("agents.group.finished")} />
            </>
          )}

            {/* Below the agents and outside their table. The heading over those rows says
                agent, and an index walk is not one: a task has no runtime, no conversation
                and no pane, and nothing about it can be waiting on you. */}
            {agents.hasTasks && (
              <section
                className="col"
                aria-label={agents.backgroundLabel}
                style={{ flex: "none" }}
              >
                <Panel className="col">
                  <div
                    className="row"
                    style={{
                      padding: "var(--sp-2) var(--sp-3)",
                      borderBottom: "1px solid var(--tervin-line)",
                      flex: "none",
                      gap: "var(--sp-4)",
                    }}
                  >
                    <span
                      className="label tabular"
                      data-testid="deck-group-background"
                      role="heading"
                      aria-level={2}
                    >
                      {agents.backgroundHeading}
                    </span>
                    <span className="meta truncate grow">{agents.backgroundLine}</span>
                    <GlowButton {...agents.rebuild} />
                  </div>
                  {agents.tasks.map((task) => (
                    // A row and not a button: there is nowhere to go. A task has no
                    // timeline, no composer and no pane, so a row that looked pressable
                    // would be a control that does nothing.
                    <div
                      key={task.id}
                      className="row"
                      data-testid="deck-task"
                      style={{
                        padding: "var(--sp-2) var(--sp-3)",
                        borderBottom: "1px solid var(--tervin-line)",
                        gap: "var(--sp-2)",
                      }}
                    >
                      <span className={`dot dot-${task.tone}`} aria-hidden="true" />
                      <span className="truncate" title={task.title} data-testid="deck-task-title">
                        {task.title}
                      </span>
                      <span
                        className={`meta tone-${task.tone}`}
                        data-testid="deck-task-state"
                        style={{ flex: "none" }}
                      >
                        {task.state}
                      </span>
                      {/* Only where the source reported a count, and then it is the
                          source's own number and its own word for what it counted. Absent
                          entirely otherwise, because a task that has counted nothing has
                          said nothing. */}
                      {task.progress && (
                        <span className="meta tabular" data-testid="deck-task-progress">
                          {task.progress}
                        </span>
                      )}
                      {/* The one number a running task always has. Not shown once it is
                          over: what a finished walk took is a fact about the past. */}
                      {task.elapsed && (
                        <span className="meta tabular" data-testid="deck-task-elapsed">
                          {task.elapsed}
                        </span>
                      )}
                      {/* Why a failure failed, or the caveat on a success that was not
                          complete. A walk that hit its size cap indexed the project and is
                          still missing part of it. */}
                      <span className="meta truncate grow" title={task.detail ?? undefined}>
                        {task.detail ?? ""}
                      </span>
                    </div>
                  ))}
                </Panel>
              </section>
            )}
          <ThreadPanel zone="composer" />
        </>
      )}
    </SurfaceFrame>
  );
}
