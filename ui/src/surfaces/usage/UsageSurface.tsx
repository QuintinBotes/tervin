import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MapHeader, mapSource } from "@/design/tervin/UnknotMap";
import { wardenCoverage, type UnknotFinding, type UnknotMap } from "../../lib/api";
import { useWarden } from "../../lib/useWarden";
import { alternatives, answerText, useArchitecture, useFinding } from "./useArchitecture";
import { Empty } from "../../design/tervin/Empty";
import { PageHeader } from "../../design/tervin/PageHeader";
import { t } from "../../lib/strings";
import { useUsage, type BoardFigure } from "./useUsage";

/**
 * Usage (spec 011, after spec 048): this window's agents and the ledger's gate results, in
 * the bordered sections Diagnostics draws, and the list of what is not drawn yet. Every word
 * but the empty states comes from `useUsage`; those stay literal here because
 * `components/empty.dom.test.tsx` reads them out of this file. No bar: a count in words.
 */

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} aria-label={title} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
      <h2 className="m-0 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const SENTENCE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";

/** One of the board's figures: its sentence, its counts and its exclusions, or why it is missing. */
function Figure({ title, testId, about, figure }: { title: string; testId: string; about?: string; figure: BoardFigure }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1">
      <h3 className="m-0 text-sm font-medium">{title}</h3>
      {about && <p className={SENTENCE}>{about}</p>}
      {"failed" in figure ? (
        <p className={SENTENCE}>{figure.failed}</p>
      ) : (
        <>
          <p className="m-0 text-sm">{figure.sentence}</p>
          {figure.rows.length > 0 && (
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              {figure.rows.map((row, i) => (
                <div key={i} className="contents">
                  <dt className="text-sm">{row.label}</dt>
                  <dd className="m-0 text-right text-sm tabular-nums">{row.count}</dd>
                </div>
              ))}
            </dl>
          )}
          {figure.notes.map((note) => <p key={note} className={SENTENCE}>{note}</p>)}
        </>
      )}
    </div>
  );
}
const TH = "py-1.5 pr-4 text-left text-xs font-medium whitespace-nowrap text-muted-foreground";
const TD = "py-1.5 pr-4 align-top";
const NOTE = "text-xs text-muted-foreground";

function Finding({ finding, map }: { finding: UnknotFinding; map: UnknotMap }) {
  const { explanation, open, toggle, command, fill } = useFinding(finding.id);
  const first = finding.evidence[0];
  return (
    <article className="flex flex-col gap-1 border-t py-2 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline gap-2">
        {first && <Badge variant="outline">{first.label.charAt(0).toUpperCase() + first.label.slice(1)}</Badge>}
        <strong className="flex-1">{finding.title}</strong>
        <span className="font-mono text-xs">{first?.source_ref}</span>
      </div>
      <p className={SENTENCE}>
        {t("unknot.finding", { id: finding.id, kind: finding.kind, risk: finding.risk,
          priority: finding.priority ?? t("unknot.unknown"), source: mapSource(map) })}
      </p>
      <ul className="m-0 list-none p-0 text-xs">
        {finding.evidence.map((item, i) => (
          <li key={i}>
            <span className="text-muted-foreground">{item.label}</span>{" "}
            <span>{item.summary}</span>{" "}
            <span className="font-mono">{item.source_ref}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" aria-expanded={open} onClick={toggle}>{t("unknot.explain")}</Button>
        {command && (
          <Button size="sm" variant="outline" className="h-auto whitespace-normal" onClick={fill}>
            {t("unknot.fill", { command })}
          </Button>
        )}
      </div>
      {explanation.loading && <p className={SENTENCE}>{t("unknot.reading")}</p>}
      {explanation.problem && <p className={SENTENCE}>{explanation.problem}</p>}
      {explanation.value && (
        <div className="mt-1 flex flex-col gap-2 border-l pl-3">
          <MapHeader map={explanation.value.map} />
          <dl className="m-0 flex flex-col gap-1">
            {explanation.value.answers.map(({ key, answer }) => (
              <div key={key} className="flex flex-wrap gap-x-3">
                <dt className="font-mono text-xs">{key}</dt>
                <dd className="m-0 whitespace-pre-wrap">{answerText(answer)}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2 text-xs">
            {t("unknot.alternatives")}
            {alternatives(explanation.value.alternatives).map((id, i) => (
              <span className="font-mono" key={i}>{id}</span>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

function Architecture() {
  const { architecture, current, diagnose } = useArchitecture();
  const graph = architecture.value;
  const last = current?.last;
  return (
    <Section title={t("unknot.architecture")} testId="usage-architecture">
      {architecture.loading && <p className={SENTENCE}>{t("unknot.reading")}</p>}
      {architecture.problem && <p className={SENTENCE}>{architecture.problem}</p>}
      {graph && <>
        <MapHeader map={graph.map} />
        <h3 className="m-0 text-sm font-medium">{t("unknot.hubs", { type: graph.edge_type })}</h3>
        {graph.hubs.length === 0 && <p className={SENTENCE}>{t("unknot.none")}</p>}
        {graph.hubs.map((hub) => (
          <div key={hub.id} className="flex gap-3 text-xs">
            <span className="flex-1 font-mono [overflow-wrap:anywhere]">{hub.id}</span>
            <span className="tabular-nums">{hub.n}</span>
          </div>
        ))}
        <h3 className="m-0 text-sm font-medium">{t("unknot.cycles")}</h3>
        {graph.cycles.length === 0 && <p className={SENTENCE}>{t("unknot.none")}</p>}
        {graph.cycles.map((cycle, i) => (
          <div key={i} className="text-xs [overflow-wrap:anywhere]">
            <span className="font-mono">{answerText(cycle.members?.join(t("unknot.cycleLink")))}</span>
            {(cycle.cycles_truncated || !!cycle.cut) && <p className={SENTENCE}>{t("unknot.cycleCut")}</p>}
          </div>
        ))}
      </>}
      <Button className="h-auto max-w-full self-start whitespace-normal" variant="outline"
        disabled={current?.busy} onClick={() => void diagnose()}>
        {current?.busy ? t("unknot.diagnosing") : t("unknot.diagnose")}
      </Button>
      {current?.problem && <p role="alert" className={SENTENCE}>{current.problem}</p>}
      {last && <>
        <p className={SENTENCE}>{t("unknot.ran", { time: last.ran_at })}</p>
        <MapHeader map={last.map} />
        {last.findings.length === 0 && <p className={SENTENCE}>{t("unknot.none")}</p>}
        {last.findings.map((finding) => (
          <Finding key={`${last.ran_at}:${finding.id}`} finding={finding} map={last.map} />
        ))}
      </>}
    </Section>
  );
}

/** Warden's coverage and its flaky tests (spec 019 US4), each word as Warden gave it. */
function Warden() {
  const { probe, answer, problem, asking, onAsk } = useWarden(wardenCoverage);
  if (!probe) return null;
  return (
    <>
      <Section title={t("warden.coverage")} testId="usage-warden-coverage">
        {!probe.found ? <p className={SENTENCE}>{probe.note}</p>
          : !probe.store_found ? <p className={SENTENCE}>{t("warden.noStore", { store: probe.store })}</p>
            : <p className={SENTENCE}>{t(answer ? "warden.asked" : "warden.asks", { cli: probe.cli, store: probe.store })}</p>}
        {asking && <p role="status" className={SENTENCE}>{t("warden.asking")}</p>}
        {problem && <p role="alert" className={SENTENCE}>{problem}</p>}
        {onAsk && <Button className="self-start" variant="outline" size="sm" onClick={onAsk}>{t("warden.ask")}</Button>}
        {answer?.requirements.length === 0 && <p className={SENTENCE}>{t("warden.coverage.none")}</p>}
        {answer?.requirements.map((row) => (
          <div key={row.id} data-testid="warden-requirement" className="flex items-start gap-2 border-t pt-2">
            <Badge variant="outline" className={row.status === "FAILED" ? "text-destructive" : row.status === "PASSED" ? "text-success" : "text-muted-foreground"}>
              {row.status}
            </Badge>
            <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
              <span><span className="font-mono text-xs">{row.id}</span> {row.title}</span>
              {row.latest && <span className={NOTE}>{t("warden.latest", { execution: row.latest.execution_id })}</span>}
              {row.unlinked_keys.length > 0 && <span className={NOTE}>{t("warden.unlinked", { keys: row.unlinked_keys.join(", ") })}</span>}
            </div>
          </div>
        ))}
      </Section>
      {answer && (
        <Section title={t("warden.flaky")} testId="usage-warden-flaky">
          {answer.flaky.length === 0 && <p className={SENTENCE}>{t("warden.flaky.none")}</p>}
          {answer.flaky.map((row) => (
            <div key={row.key} data-testid="warden-flaky" className="flex items-start gap-2">
              <Badge variant="outline">{t(row.quarantined ? "warden.flaky.quarantined" : "warden.flaky.flaky")}</Badge>
              <div className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                <span className="font-mono text-xs">{row.key}</span>
                <span className={NOTE}>{t("warden.flaky.events", { n: row.quarantine_events })}</span>
              </div>
            </div>
          ))}
        </Section>
      )}
    </>
  );
}

export function UsageSurface() {
  const usage = useUsage();
  const { ledger } = usage;
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground" data-testid="usage-surface">
      <PageHeader title={t("usage.usage")} note={usage.agents.some((row) => row.estimated) ? t("usage.note") : undefined} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
        <Section title={t("usage.agents")} testId="usage-agents">
          <p className={SENTENCE}>{t("usage.agents.about")}</p>
          {usage.agents.length === 0 ? (
            <div data-testid="usage-agents-empty">
              <Empty
                absent={t("usage.noAgentInThisWindow")}
                route={{ kind: "chord", action: "thread.new", otherwise: t("usage.newThreadInTheCommand"), does: t("usage.startsAThread") }}
              >
                <p className={SENTENCE}>{t("usage.aRuntimeReportsUsageWhen")}</p>
              </Empty>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table aria-label={t("usage.agents")} className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {(["agent", "reports", "tokens", "cost"] as const).map((column) => (
                        <th key={column} scope="col" className={TH}>{t(`usage.column.${column}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {usage.agents.map((row) => (
                      <tr key={row.id} data-testid="usage-agent" className="border-t">
                        <td className={TD}>
                          <div>{row.title}</div>
                          <div className={NOTE}>{row.runtime}</div>
                        </td>
                        <td className={`${TD} tabular-nums`}>
                          <div>{row.reports}</div>
                          <div className={NOTE}>{row.newest}</div>
                        </td>
                        <td className={`${TD} tabular-nums`} title={row.breakdown ?? undefined}>
                          <div>{row.tokens}</div>
                          {row.tokensAt && <div className={NOTE}>{row.tokensAt}</div>}
                        </td>
                        <td className={`${TD} tabular-nums`}>
                          <div>{row.cost}</div>
                          {row.costAt && <div className={NOTE}>{row.costAt}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={SENTENCE}>{usage.cost}</p>
            </>
          )}
        </Section>

        <Section title={t("usage.work")} testId="usage-work">
          <p className={SENTENCE}>{t("usage.work.about")}</p>
          {usage.work.state === "reading" && <p className={SENTENCE} role="status">{t("usage.work.reading")}</p>}
          {usage.work.state === "unread" && <p className={SENTENCE}>{t("usage.work.unread", { problem: usage.work.problem })}</p>}
          {usage.work.state === "read" && (
            <>
              {usage.work.groups.length === 0 && <p className="m-0 text-sm">{t("usage.work.none")}</p>}
              {usage.work.groups.map((group) => (
                <div key={group.id} className="overflow-x-auto">
                  <table aria-label={group.label} className="w-full table-fixed border-collapse text-sm">
                    <thead>
                      <tr>
                        {[group.label, t("usage.work.conversations"), t("usage.column.tokens"), t("usage.column.cost")].map((column) => (
                          <th key={column} scope="col" className={TH}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row) => (
                        <tr key={row.key} className="border-t">
                          <td className={`${TD} [overflow-wrap:anywhere]`}>
                            <div>{row.name}</div>
                            {row.detail && <div className={NOTE}>{row.detail}</div>}
                          </td>
                          <td className={`${TD} tabular-nums`}>{row.conversations}</td>
                          {[row.tokens, row.cost].map((cell, i) => (
                            <td key={i} className={`${TD} tabular-nums`}>
                              <div>{cell.value}</div>
                              {cell.note && <div className={NOTE}>{cell.note}</div>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              {usage.work.notes.map((note) => <p key={note} className={SENTENCE}>{note}</p>)}
            </>
          )}
        </Section>

        <Section title={t("usage.gates")} testId="usage-gates">
          {ledger.state === "reading" && <p className={SENTENCE} role="status">{t("usage.gates.reading")}</p>}
          {ledger.state === "unread" && (
            <div data-testid="usage-gates-unreadable">
              <Empty absent={t("usage.theLedgerCouldNotBe")} route={{ kind: "control", label: t("usage.readTheLedgerAgain"), onPress: usage.readAgain }}>
                <p className={SENTENCE}>{ledger.problem}</p>
              </Empty>
            </div>
          )}
          {ledger.state === "empty" && (
            <div data-testid="usage-gates-empty">
              <Empty
                absent={t("usage.noRunsAreRecordedIn")}
                route={{ kind: "chord", action: "pane.new", otherwise: t("usage.newPaneInTheCommand"), does: t("usage.opensAShellItsFinished") }}
              />
            </div>
          )}
          {ledger.state === "read" && (
            <>
              <p className={SENTENCE}>{ledger.which}</p>
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                {ledger.rows.map((row) => (
                  <div key={row.gate} className="contents" data-testid="usage-gate">
                    <dt className="text-sm">{row.label}</dt>
                    <dd className="m-0 text-right text-sm tabular-nums">{row.count}</dd>
                  </div>
                ))}
              </dl>
              <p className={SENTENCE}>{t("usage.gates.unknown")}</p>
            </>
          )}
        </Section>

        <Section title={t("usage.board")} testId="usage-board">
          <p className={SENTENCE}>{t("usage.board.about")}</p>
          {usage.board.state === "reading" && <p className={SENTENCE} role="status">{t("usage.board.reading")}</p>}
          {usage.board.state === "unread" && <p className={SENTENCE}>{t("usage.board.unread", { problem: usage.board.problem })}</p>}
          {usage.board.state === "read" && (
            <>
              <Figure title={t("usage.verdicts")} testId="usage-verdicts" figure={usage.board.verdicts} />
              <Figure title={t("usage.waits")} testId="usage-waits" about={t("usage.waits.about")} figure={usage.board.waits} />
              <Figure title={t("usage.cycles")} testId="usage-cycles" about={t("usage.cycles.about")} figure={usage.board.cycles} />
              <Figure title={t("usage.routines")} testId="usage-routines" about={t("usage.routines.about")} figure={usage.board.routines} />
            </>
          )}
        </Section>

        <Architecture />
        <Warden />

        <Section title={t("usage.notDrawn")} testId="usage-not-drawn">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {usage.notDrawn.map((row) => (
              <li key={row.what}>
                <div>{row.what}</div>
                <p className={SENTENCE}>{row.why}</p>
              </li>
            ))}
          </ul>
          <p className={SENTENCE}>{t("usage.notDrawn.where")}</p>
        </Section>
      </div>
    </div>
  );
}
