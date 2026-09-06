/**
 * Agents: an inbox over a table, with Tervin's own work at the foot.
 *
 * JSX and nothing else. Every word on a row, every absence, every sort and every action
 * comes from `useAgents()`, which is where the Deck's and the queue's rules moved.
 *
 * Four zones down one full-width column, in the order a reader needs them:
 *
 * ```
 *   header             agents · how many need you · New Thread
 *   needs your answer  one amber-edged card per held decision, with its deadline kind
 *   the agents         one table, sorted by what is asking, or one Thread's timeline
 *   Tervin's own work  only where there is any
 *   composer           pinned under whichever of the two middle zones is drawn
 * ```
 *
 * **The queue stays above the timeline.** Opening a Thread replaces the table rather than
 * covering the surface, because a request nobody can see while they read a transcript is a
 * request answered late.
 *
 * The `approval-inbox-` and `deck-task-` testids survive the move deliberately. They are how
 * four files read these rows, and renaming a query handle is churn that proves nothing; what
 * changed is what draws them.
 */

import { Button } from "../../design/glow/Button";
import { Card } from "../../design/glow/Card";
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Kebab } from "../../design/glow/Kebab";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { Cell, Row, Table } from "../../design/glow/Table";
import { RoleIcon } from "../../design/glow/icons";
import { ThreadPanel } from "../../components/ThreadPanel";
import { useAgents } from "./useAgents";

export function AgentsSurface() {
  const agents = useAgents();

  return (
    <div
      className="col grow"
      style={{ gap: "var(--sp-4)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
    >
      <div
        className="row"
        style={{ flex: "none", alignItems: "flex-end", gap: "var(--sp-7)" }}
      >
        <div className="col grow" style={{ minWidth: 0, gap: "var(--sp-2)" }}>
          <span className="label">{agents.kicker}</span>
          <h1 className="surface-title">{agents.title}</h1>
          <p className="surface-line">{agents.line}</p>
        </div>
        {agents.closeTimeline && <Button {...agents.closeTimeline} />}
        <Button {...agents.newThread} />
      </div>

      {/* Zone one, and above everything: the table lists agents and groups them by state,
          this lists decisions, and the two counts come apart in both directions. A Thread
          holding three requests is one agent and three questions, and a request with no
          Thread at all belongs to neither. */}
      <section
        className="col"
        aria-label={agents.inboxLabel}
        data-testid="approval-inbox"
        style={{ flex: "none" }}
      >
        <Panel className="col">
          <div
            className="row"
            style={{ gap: "var(--sp-4)", padding: "var(--sp-4) var(--sp-7)" }}
          >
            <span className="label tone-teal">{agents.inboxKicker}</span>
            {/* The count, and it is deliberately here rather than only in the title above.
                The title counts agents, which is the number the dock badge and the header
                pill carry; this counts decisions, which is the whole reason the zone
                exists. A heading, so a rotor lands on it. */}
            {agents.inboxCount && (
              <h2 className="meta" style={{ margin: 0 }} data-testid="approval-inbox-count">
                {agents.inboxCount}
              </h2>
            )}
            <span className="grow" />
            {agents.inboxOrder && <span className="meta truncate">{agents.inboxOrder}</span>}
          </div>

          {agents.inboxEmpty ? (
            <div data-testid="agents-inbox-empty" style={{ padding: "0 var(--sp-4)" }}>
              <Empty absent="Nothing is waiting on you." route={agents.inboxRoute}>
                <p className="meta">{agents.inboxWay}</p>
              </Empty>
            </div>
          ) : (
            <div className="col" style={{ gap: "var(--dc-2)", padding: "0 var(--sp-4) var(--sp-4)" }}>
              {agents.decisions.map((request) => (
                <div key={request.id} data-testid="approval-inbox-row">
                  <Card state="waiting">
                    <div
                      className="row"
                      style={{ gap: "var(--sp-4)", alignItems: "baseline", flexWrap: "wrap" }}
                    >
                      <span className="truncate">{request.who}</span>
                      {request.held && <span className="meta dim">{request.held}</span>}
                      {/* The gate word, and the one place on this row where the colour is
                          load-bearing rather than decorative: green is a gate that holds
                          and the accent is a question you can answer but not enforce. The
                          word carries the state on its own. */}
                      <span
                        className={`label ${request.gate.stoppable ? "tone-green" : "tone-teal"}`}
                        data-testid="approval-inbox-gate"
                        title={request.gate.why}
                      >
                        {request.gate.word}
                      </span>
                      {/* The classifier's own answer, and the only thing on the row that is
                          about the command rather than about the gate around it. */}
                      <span className={`chip tone-${request.risk.tone}`}>{request.risk.level}</span>
                      {/* Which deadline this answer is under, in the words of the thing
                          that is waiting. Never a countdown and never an average across the
                          two kinds, which would describe neither. */}
                      <span
                        className="meta tone-amber"
                        data-testid="approval-inbox-deadline"
                        title={request.deadline.why}
                      >
                        {request.deadline.word}
                      </span>
                    </div>

                    {/* The line that would run, as it would run. Ellipsised because a
                        command line has no length Tervin gets to assume, with the whole of
                        it in the title and selectable so it can be read somewhere else. */}
                    <div
                      className="mono selectable truncate"
                      data-testid="approval-inbox-action"
                      title={request.action}
                    >
                      {request.action}
                    </div>

                    {/* What it reaches, in the host's own phrase, and never a file count,
                        which nothing here measures. */}
                    <div className="meta truncate" title={request.reachWhy}>
                      {request.reach ? (
                        <span
                          data-testid="approval-inbox-reach"
                          className={request.reach.leaves ? "tone-amber" : undefined}
                        >
                          {request.reach.text}
                        </span>
                      ) : (
                        <span data-testid="approval-inbox-reach-unknown">
                          {request.reachNone}
                        </span>
                      )}
                    </div>

                    {/* Both of these are the honesty rule on screen rather than prose about
                        it: what Tervin could not do, and what answering still does. A row
                        that said the first without the second would read as "so do not
                        bother", and the answer is still recorded and still binding. */}
                    {request.observed && (
                      <div className="meta tone-amber" data-testid="approval-inbox-observed">
                        {request.observed}
                      </div>
                    )}
                    {request.tooLate && (
                      <div className="meta tone-amber" data-testid="approval-inbox-too-late">
                        {request.tooLate}
                      </div>
                    )}

                    <div className="row" style={{ gap: "var(--dc-2)", flexWrap: "wrap" }}>
                      <Button {...request.detail} />
                      <span className="grow" />
                      <Button {...request.approve} />
                      <Button {...request.deny} />
                    </div>
                  </Card>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </section>

      {agents.timeline ? (
        // The timeline in the table's place, inside a panel of its own so the swap is one
        // thing becoming another rather than the surface changing shape. It brings its own
        // composer, which is why none is drawn under it.
        <Panel className="col grow">
          <ThreadPanel />
        </Panel>
      ) : (
        <>
          {/* The one region that scrolls. The header and the queue above it are pinned, and
              so is the composer below: the agents are the only thing here long enough to
              need scrolling, and they are the thing a reader scrolls. */}
          <div
            className="col grow"
            style={{ overflow: "auto", minHeight: 0, gap: "var(--sp-4)" }}
          >
            <div
              className="row"
              role="group"
              aria-label={agents.controlsLabel}
              style={{ gap: "var(--dc-3)", flexWrap: "wrap", flex: "none" }}
            >
              <input
                className="glow-field"
                value={agents.query}
                onChange={agents.onQueryChange}
                placeholder={agents.searchPlaceholder}
                aria-label={agents.searchLabel}
                spellCheck={false}
                autoComplete="off"
                data-testid="agents-search"
                style={{ flex: "1 1 220px", maxWidth: "40ch", height: "var(--h-32)" }}
              />
              {agents.filters.map((filter) => (
                <span key={filter.id} title={filter.why}>
                  <Chip
                    kind="filter"
                    label={filter.label}
                    selected={filter.selected}
                    onPress={filter.onPress}
                  />
                </span>
              ))}
              {agents.count && (
                <span className="meta tabular" data-testid="agents-count">
                  {agents.count}
                </span>
              )}
            </div>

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
            {agents.noMatch && (
              <div data-testid="agents-nomatch">
                <Empty absent="No Thread matches that." route={agents.noMatchRoute} />
              </div>
            )}

            {agents.hasRows && (
              <Panel className="col">
                <div style={{ overflow: "auto", minWidth: 0 }} data-testid="agents-table">
                  <Table columns={agents.columns} label={agents.tableLabel}>
                    {agents.rows.map((row) => (
                      <Row
                        key={row.id}
                        state={row.waiting ? "waiting" : "idle"}
                        selected={row.selected}
                        onClick={row.onOpen}
                      >
                        <Cell>
                          <span
                            className="row"
                            style={{ gap: "var(--dc-2)", alignItems: "flex-start" }}
                          >
                            {/* The avatar, in the role's own colour. `custom` for every
                                Thread until phase 3 gives one a role: the hook says why. */}
                            <RoleIcon role={row.role} />
                            <span className="col" style={{ minWidth: 0, gap: "var(--sp-0)" }}>
                              <span className="truncate" data-testid="agents-agent">
                                {row.agent}
                              </span>
                              {/* The Thread's own title, so two rows on one runtime are
                                  told apart. It is the half an ellipsis eats first, so the
                                  whole of it and where it works are in the title. */}
                              <span
                                className="meta dim truncate"
                                data-testid="agents-title"
                                title={row.titleWhy}
                              >
                                {row.title}
                              </span>
                            </span>
                          </span>
                        </Cell>
                        <Cell>
                          <span
                            className={row.roleWord === "no role" ? "meta dim" : "meta"}
                            data-testid="agents-role"
                            title={row.roleWhy}
                          >
                            {row.roleWord}
                          </span>
                        </Cell>
                        <Cell>
                          <span className="meta dim" data-testid="agents-spec" title={row.specWhy}>
                            {row.spec}
                          </span>
                        </Cell>
                        <Cell>
                          <span
                            className="col"
                            style={{ gap: "var(--sp-0)", alignItems: "flex-start" }}
                          >
                            {/* The word is always drawn and the colour only reinforces it.
                                The `observed` suffix arrives inside the label, because the
                                surfaces that draw it agree character for character and a
                                call site that composes it is one that can leave it off.
                                That is a defect this tree has had rather than a rule nobody
                                has broken: `ThreadsColumn` built the string from a boolean
                                on its card until 2c's fix round moved the composition into
                                `useThreads`, beside the one this row reads. */}
                            <span data-testid="agents-status" title={row.gate.why}>
                              <Pill state={row.pill.state} label={row.pill.label} />
                            </span>
                            {/* Whether an answer here would actually stop anything, on
                                every row rather than only where the answer is no: a marker
                                that appears only in the bad case is one a reader has to
                                know the absence of. */}
                            <span
                              className={`meta ${row.gate.enforceable ? "tone-green" : "tone-teal"}`}
                              data-testid="agents-gate"
                              title={row.gate.why}
                            >
                              {row.gate.word}
                            </span>
                            {row.deadline && (
                              <span
                                className="meta tone-amber"
                                data-testid="agents-deadline"
                                title={row.deadline.why}
                              >
                                {row.deadline.word}
                              </span>
                            )}
                          </span>
                        </Cell>
                        <Cell numeric>
                          {/* A measured span, or the hook's word for a row nobody timed.
                              What an absence says is decided there and not here, because a
                              call site that chose the words could choose `0s`. */}
                          <span data-testid="agents-duration" title={row.durationWhy}>
                            {row.duration}
                          </span>
                        </Cell>
                        <Cell numeric>
                          {/* A figure only where a runtime sent a snapshot that priced the
                              work; a phrase, and never `$0.00`, where none has arrived.
                              Absent is not free. */}
                          <span data-testid="agents-cost" title={row.costWhy}>
                            {row.cost}
                          </span>
                        </Cell>
                        <Cell>
                          <span
                            className={row.isolationClass}
                            data-testid="agents-isolation"
                            title={row.isolationWhy}
                          >
                            {row.isolation}
                          </span>
                        </Cell>
                        <Cell>
                          {/* The press that opens the menu must not also open the Thread:
                              the row is pressable and the kebab is inside it, so without
                              this the act of asking what the actions are would perform
                              one of them. */}
                          <span
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => event.stopPropagation()}
                          >
                            <Kebab items={row.kebab} />
                          </span>
                        </Cell>
                      </Row>
                    ))}
                  </Table>
                </div>
              </Panel>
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
                    <Button {...agents.rebuild} />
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
          </div>
          <ThreadPanel zone="composer" />
        </>
      )}
    </div>
  );
}
