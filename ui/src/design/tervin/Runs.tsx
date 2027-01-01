/**
 * History's Runs view: the sealed Runs, newest first, and the trace of the one selected.
 *
 * **Presentational.** Every word and every action comes from `useRuns()` in `surfaces/runs`;
 * this lives here because Tailwind reads this folder and not that one. The empty states stay
 * in `surfaces/runs/RunsSurface.tsx`, where `components/empty.dom.test.tsx` reads them.
 */

import type { ReactNode } from "react";
import { CircleAlert, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useMasked } from "@/lib/cover";
import { t } from "@/lib/strings";
import { CoveredText } from "./Covered";
import { blockStatusWord, GATE_LABEL, gateWasEnforceable, outcomeLabel, type Trace } from "@/lib/api";
import type { useRuns } from "@/surfaces/runs/useRuns";

type Runs = ReturnType<typeof useRuns>;

const MUTED = "m-0 text-xs text-muted-foreground";
const PRE = "m-0 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]";

export function RunsView({
  runs,
  problem,
  empty,
  traceProblem,
}: {
  runs: Runs;
  /** The unreadable state, drawn by the surface. */
  problem: ReactNode;
  empty: ReactNode;
  traceProblem: ReactNode;
}) {
  // An open trace takes half the width, so the two times go under the command: six columns
  // did not fit in the other half, and the Gate was cut off.
  const beside = runs.selectedId !== null;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="runs-surface">
      <form
        aria-label={t("runs.filterRuns")}
        onSubmit={(event) => { event.preventDefault(); runs.apply(); }}
        className="flex flex-wrap items-end gap-2"
      >
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t("runs.taskId")}<Input value={runs.taskId} onChange={(event) => runs.setTaskId(event.target.value)} className="w-48" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t("runs.specHash")}<Input value={runs.specHash} onChange={(event) => runs.setSpecHash(event.target.value)} className="w-48" />
        </label>
        <Button type="button" variant="outline" onClick={runs.apply}>{t("runs.applyFilters")}</Button>
        <Button type="button" variant="ghost" onClick={runs.reset}>{t("runs.resetFilters")}</Button>
        <Button type="button" variant="ghost" onClick={runs.reload}>{t("runs.refreshRuns")}</Button>
        <span className="flex-1" />
        {/* Not dimmed while it runs: a second press supersedes the first walk's answer. */}
        <Button type="button" variant="outline" onClick={runs.verify}>{t("runs.verifyChain")}</Button>
      </form>
      <p className={MUTED}>{runs.line}</p>
      <p className={MUTED}>{t("runs.tamperEvidentNotSignedAnything")}</p>
      {runs.checking && <p className={MUTED} role="status">{t("runs.walkingTheChain")}</p>}
      {runs.verification && <p className="m-0 text-sm" data-testid="runs-verification">{runs.verification}</p>}
      {runs.reading && <p className={MUTED} role="status">{t("runs.readingRuns")}</p>}
      {problem}
      {empty}
      {!runs.reading && !runs.problem && runs.rows.length > 0 && (
        <>
          <p className={MUTED} data-testid="runs-count">{runs.count}</p>
          {/* Above the list and not beside it: an empty column took half the width, and the
              list's outcome, gate and times were cut off to make room for it. */}
          {runs.selectedId === null && <p className={MUTED}>{t("runs.selectARunToRead")}</p>}
          <div className="flex min-w-0 flex-wrap items-start gap-4">
            <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-2">
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table aria-label={t("runs.recordedRuns")} className="w-full border-collapse text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      {[t("runs.run"), t("runs.actor"), t("runs.outcome"), t("runs.gate"), ...(beside ? [] : [t("runs.started"), t("runs.duration")])].map((name) => (
                        <th key={name} className="border-b px-3 py-2 font-medium">{name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {runs.rows.map((row) => (
                      <tr key={row.id} aria-selected={row.selected} className={cn("border-b align-top last:border-b-0", row.selected && "bg-accent")}>
                        <td className="px-3 py-2">
                          <button type="button" onClick={row.select} className="flex flex-col items-start gap-0.5 text-left">
                            <span className="flex flex-wrap gap-2">
                              <span className="font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">{row.id}</span>
                              {/* The Role sealed on the Run as it was named at launch (spec 005 T028). */}
                              {row.role !== null && <span data-slot="run-role" className="text-xs">{row.role}</span>}
                            </span>
                            <span className="[overflow-wrap:anywhere] whitespace-pre-wrap">{row.intent}</span>
                            {beside && <span className="text-xs text-muted-foreground tabular-nums">{row.started} · {row.duration}</span>}
                            {row.task !== null && <span className="text-xs text-muted-foreground">{t("runs.task", { task: row.task })}</span>}
                          </button>
                        </td>
                        <td className="px-3 py-2">{row.actor}</td>
                        <td className="px-3 py-2">{row.outcome}</td>
                        <td className="px-3 py-2">
                          <span
                            className="inline-flex items-center gap-1.5"
                            title={row.enforceable === null ? t("runs.thisBuildCannotReadThis") : row.enforceable ? t("runs.tervinCouldStopThisAction") : t("runs.thisWasNotAnEnforceable")}
                          >
                            {row.gate === GATE_LABEL.observed && <Eye aria-hidden className="size-3.5 text-muted-foreground" />}
                            {row.gate}
                          </span>
                        </td>
                        {!beside && <td className="px-3 py-2 font-mono text-xs tabular-nums">{row.started}</td>}
                        {!beside && <td className="px-3 py-2 tabular-nums">{row.duration}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {runs.hasOlder && <Button variant="outline" className="self-start" onClick={runs.older}>{t("runs.olderRuns")}</Button>}
            </div>
            <div className={cn("flex min-w-0 flex-[1_1_420px] flex-col gap-2", runs.selectedId === null && "hidden")}>
              {runs.traceReading && <p className={MUTED} role="status">{t("runs.readingTheSelectedTrace")}</p>}
              {traceProblem}
              {runs.trace && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={runs.copy}>{t("runs.copyAsMarkdown")}</Button>
                    <Button variant="outline" onClick={runs.copyStatement}>{t("runs.copyAsInTotoStatement")}</Button>
                    {runs.copying && <span className={MUTED} role="status">{t("runs.copyingTheSelectedTrace")}</span>}
                  </div>
                  {runs.copyResult && <p className={MUTED} role="status">{runs.copyResult}</p>}
                  <RunTrace trace={runs.trace} />
                  {runs.breaker && <Breaker breaker={runs.breaker} />}
                  {runs.checkpoints && <Checkpoints checkpoints={runs.checkpoints} />}
                  {runs.trace.run.thread_id !== null && (
                    <Replay thread={runs.trace.run.thread_id} onReplay={runs.replay} />
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function inlineText(encoded: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0)));
  } catch {
    return t("runs.theStoredInlineOutputCould");
  }
}

function Recorded({ summary, value }: { summary: string; value: unknown }) {
  return (
    <details className="text-xs">
      <summary className="cursor-default text-muted-foreground">{summary}</summary>
      <pre className={cn(PRE, "mt-1 text-muted-foreground")}><CoveredText text={JSON.stringify(value, null, 2)} /></pre>
    </details>
  );
}

/** The design's Checkpoints panel (D:1338-1342, spec 017 US2): one row per command that has one. */
function Checkpoints({ checkpoints }: { checkpoints: NonNullable<Runs["checkpoints"]> }) {
  const masked = useMasked();
  return (
    <section
      data-testid="run-checkpoints"
      aria-label={t("runs.checkpoints")}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-semibold">{checkpoints.title}</h2>
        {checkpoints.open && <Button variant="outline" onClick={checkpoints.open}>{t("runs.openInReview")}</Button>}
      </div>
      {checkpoints.problem && <p role="alert" className="m-0 text-xs">{checkpoints.problem}</p>}
      {checkpoints.sentence && <p className={MUTED}>{checkpoints.sentence}</p>}
      {checkpoints.rows.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-2 pl-0">
          {checkpoints.rows.map((row) => (
            <li key={row.id} data-testid="run-checkpoint" className="flex flex-wrap items-baseline gap-x-2.5 text-xs">
              {row.tag && <span className="rounded border px-1.5 font-mono">{row.tag}</span>}
              <span className="min-w-0 flex-1 overflow-hidden font-mono text-ellipsis whitespace-nowrap" title={masked(row.command)}>{t("runs.after", { command: masked(row.command) })}</span>
              {row.at && <span className="text-muted-foreground tabular-nums">{row.at}</span>}
              {row.sub && <span className="w-full text-muted-foreground">{row.sub}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/**
 * circuit-breaker's own log under a Run its session was open during (spec 022 T025). The rows are
 * that program's record: never "observed", which is Tervin's word, and never the Run's own.
 */
function Breaker({ breaker }: { breaker: NonNullable<Runs["breaker"]> }) {
  return (
    <section
      data-testid="run-breaker"
      aria-label={t("runs.circuitBreakerSession")}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3.5"
    >
      <h2 className="m-0 text-sm font-semibold">{t("runs.circuitBreakerSession")}</h2>
      {breaker.problem ? <p role="alert" className="m-0 text-xs">{breaker.problem}</p> : (
        <>
          <p className={MUTED}>{t("runs.circuitBreakerSessionWasOpen")}</p>
          {breaker.rows.length === 0 && <p className={MUTED}>{t("runs.circuitBreakerLogIsEmpty")}</p>}
          <ol className="m-0 flex max-h-96 list-none flex-col gap-2 overflow-auto pl-0">
            {breaker.rows.map((row) => (
              <li key={row.key} data-testid="run-breaker-entry" className="flex flex-wrap items-baseline gap-x-2.5 text-xs">
                <span className="rounded border px-1.5 font-mono">{row.event}</span>
                <span className="min-w-0 flex-1 font-mono [overflow-wrap:anywhere]"><CoveredText text={row.text} /></span>
                <span className="text-muted-foreground tabular-nums">{row.at}</span>
                <span className="w-full text-muted-foreground">{t("runs.recordedByCircuitBreaker")}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

/**
 * The design's Replay panel (D:1344-1345, spec 017 US4), under a Run whose Thread is named. The
 * name is the eight characters after the id's prefix, as the Thread's branch carries them.
 */
function Replay({ thread, onReplay }: { thread: string; onReplay: (thread: string) => void }) {
  const name = `run_${thread.replace(/^[a-z]+_/, "").slice(0, 8)}`;
  return (
    <section
      data-testid="run-replay"
      aria-label={t("runs.replay")}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-semibold">{t("runs.replay")}</h2>
        <Button variant="outline" onClick={() => onReplay(thread)}>{t("runs.replay2", { name })}</Button>
      </div>
      <p className="m-0 text-sm">{t("runs.replayIsDeterministic")}</p>
      <p className={MUTED}>{t("runs.tervinReRunsTheRecorded")}</p>
    </section>
  );
}

/**
 * The receipt a handoff Run is about, and its two sides as the Run names them: both Roles when
 * both Threads had one, otherwise both runtimes. One side alone is never drawn (spec 028,
 * D:1353). Only the host's handoff row qualifies, a person's press with no Block: a command
 * Run's intent is its command line, which anyone can make read like this JSON.
 */
function handoffOf(run: Trace["run"]): { prompt: string; sides: string } | null {
  if (run.actor.kind !== "human" || run.block_id !== null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(run.intent);
  } catch {
    return null;
  }
  const i = parsed as Record<string, unknown> | null;
  if (i?.kind !== "handoff" || typeof i.prompt_event_id !== "string") return null;
  const named = (a: unknown, b: unknown) =>
    typeof a === "string" && a !== "" && typeof b === "string" && b !== "" ? t("runs.to", { a, b }) : null;
  const sides = named(i.from_role, i.to_role) ?? named(i.from_runtime, i.to_runtime);
  return sides === null ? null : { prompt: i.prompt_event_id, sides };
}

/**
 * The steps `scripts/warden.mjs` wrote into `run.json` (spec 019 US3), drawn as the script's: the
 * Block's exit above stays the Run's. The endpoint sentence is the first row's note, so a run
 * nobody watched still says where the agent's page text and screenshots went.
 */
function PipelineSteps({ warden }: { warden: NonNullable<Trace["warden"]> }) {
  const tag = "rounded border border-current px-1.5 font-mono";
  const summary = warden.run;
  return (
    <div data-testid="trace-warden" className="flex flex-col gap-2">
      <h3 className="m-0 text-sm font-semibold">{t("runs.pipelineSteps")}</h3>
      {summary === null ? (
        <p className={MUTED}>{t("runs.noStepSummaryBesideThis", { lookedAt: warden.looked_at })}</p>
      ) : (
        <>
          <p className={MUTED}>{t("runs.perRunJsonWrittenBy")}</p>
          <ol className="m-0 flex flex-col gap-2 pl-0 list-none">
            {summary.steps.map((step, at) => (
              <li key={at} data-testid="trace-warden-step" className="flex flex-col gap-0.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {step.exit === null && step.refused_because !== null
                    ? <span className={cn(tag, "text-destructive")}>{t("runs.refused")}</span>
                    : <span className={cn(tag, "text-[var(--activity)]")}>{t("runs.ran")}</span>}
                  <span className={PRE}>{step.argv !== null ? step.argv.join(" ") : step.name}</span>
                  {step.exit !== null && (
                    <span className="font-mono text-muted-foreground">{t("runs.exit", { exit: step.exit })}{step.duration_ms !== null ? `   ${(step.duration_ms / 1000).toFixed(1)}s` : ""}
                    </span>
                  )}
                </div>
                {step.refused_because !== null && <p className={MUTED}>{t("runs.byScriptsWardenMjs", { refusedBecause: step.refused_because })}</p>}
                {at === 0 && summary.endpoint_sentence !== null && (
                  <p className="m-0 inline-flex items-center gap-1.5 text-xs">
                    <CircleAlert aria-hidden className="size-3.5 flex-none" />
                    {summary.endpoint_sentence}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** One Run's trace: its row, its named Block, and its Thread's events in stored order. */
export function RunTrace({ trace }: { trace: Trace }) {
  const { run, block } = trace;
  const handoff = handoffOf(run);
  const unreadable = trace.event_rows_read - trace.events.length;
  const field = (label: string, value: ReactNode) => (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
  return (
    <section
      data-testid="run-trace"
      aria-label={t("runs.selectedRunTrace")}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card px-4 py-3.5"
    >
      <h2 className="m-0 text-[15px] font-semibold">{t("runs.run2", { id: run.id })}</h2>
      <p className={PRE}>{run.intent}</p>
      {trace.rewritten && <p data-testid="trace-rewritten" className={cn(MUTED, "[overflow-wrap:anywhere]")}><CoveredText text={trace.rewritten} /></p>}
      <p className={MUTED}>{outcomeLabel(run)} · <span>{GATE_LABEL[run.gate]}</span></p>
      <p className={MUTED}>{gateWasEnforceable(run.gate) ? t("runs.tervinCouldStopThisAction") : run.gate === "observed" ? t("runs.tervinObservedThisActionAnd") : run.gate === "unreadable" ? t("runs.thisBuildCannotReadThe") : t("runs.noGateWasAsked")}</p>
      <dl className="m-0 flex flex-col gap-1 text-xs">
        {field(t("runs.started"), run.started_at)}
        {field(t("runs.ended"), run.ended_at)}
        {field(t("runs.exitCode"), run.exit_code ?? t("runs.noExitCodeWasRecorded"))}
        {field(t("runs.role"), run.role_name ?? t("runs.noRoleWasRecordedOn"))}
        {field(t("runs.task2"), run.task_id !== null ? run.task_id : t("runs.noTaskWasRecordedOn"))}
        {field(t("runs.specHash"), run.spec_hash !== null ? run.spec_hash : t("runs.noSpecWasRecordedOn"))}
        {field(t("runs.cost"), run.cost_json !== null ? <pre className={PRE}>{run.cost_json}</pre> : t("runs.noCostWasRecordedOn"))}
      </dl>
      <p className={MUTED}>{t("runs.tervinRecordsNoLinkFrom")}</p>
      <p className={MUTED}>{t("runs.theSealCoversTheRun")}</p>
      <Recorded summary={t("runs.recordedRunRowAndSeal")} value={run} />

      {trace.reported && trace.reported.length > 0 && (
        <section data-testid="orbit-trace" className="flex min-w-0 flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">{t("orbit.trace", { id: run.id })}</h3>
          {trace.reported.map((line, index) => line.kind === "raw" ? (
            <pre key={index} className={PRE}>{line.value}</pre>
          ) : (
            <div key={index} className="flex flex-wrap items-baseline gap-2 text-xs [overflow-wrap:anywhere]">
              <span data-testid="orbit-trace-tag" className="rounded border px-1.5 font-mono">{line.value.category}</span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap">{line.value.text}</span>
              <span className="text-muted-foreground">{line.value.time}</span>
            </div>
          ))}
        </section>
      )}

      {trace.findings && trace.findings.length > 0 && (
        <section data-testid="run-findings" className="flex min-w-0 flex-col gap-1">
          <h3 className="m-0 text-sm font-semibold">{t("runs.findingsItLeftOnA")}</h3>
          <p className={MUTED}>{t("runs.theSidecarsClaimsKeptOn")}{trace.findings.length === 200 ? ` ${t("runs.onlyTheFirst200Are")}` : ""}</p>
          {trace.findings.map((kept) => (
            <p key={kept.id} className="m-0 text-xs [overflow-wrap:anywhere]">
              {t("runs.onTask", { path: kept.finding.path, line: kept.finding.line, side: kept.finding.side, kept: kept.finding.severity ? `, ${kept.finding.severity}` : "", text: kept.finding.text, state: kept.state, taskId: kept.task_id })}
            </p>
          ))}
        </section>
      )}

      <h3 className="m-0 text-sm font-semibold">{t("runs.namedBlock")}</h3>
      {block ? (
        <>
          <p className={PRE}><CoveredText text={block.command} /></p>
          <p className={MUTED}>{t("runs.blockExit", { id: block.id, status: blockStatusWord(block.status) })}{" "}{block.exit_code ?? t("runs.notRecorded")} · {block.duration_ms !== null ? t("runs.ms", { durationMs: block.duration_ms }) : t("runs.durationNotRecorded")}</p>
          <p className={MUTED}>{t("runs.storedInlineOutputOnlySpill", { totalBytes: block.output.total_bytes })}{block.output.truncated ? ` ${t("runs.outputWasTruncated")}` : ""}</p>
          <pre className={cn(PRE, "rounded-lg bg-terminal px-3 py-2 text-terminal-foreground")}><CoveredText text={inlineText(block.output.inline)} /></pre>
          <Recorded summary={t("runs.recordedBlockFields")} value={block} />
        </>
      ) : <p className={MUTED}>{run.block_id === null ? t("runs.thisRunNamesNoBlock") : t("runs.theNamedBlockIsNot", { blockId: run.block_id })}</p>}
      {trace.warden ? <PipelineSteps warden={trace.warden} /> : null}

      <h3 className="m-0 text-sm font-semibold">{t("runs.threadEvents")}</h3>
      <p className={MUTED}>{t("runs.theseAreTheThreadsEvents")}</p>
      <p className={MUTED}>{t("runs.storedEventRowsReadLimit", { eventRowsRead: trace.event_rows_read, eventLimit: trace.event_limit, n: trace.events.length })}{unreadable > 0 ? ` ${t("runs.couldNotBeDecoded", { unreadable })}` : ""}</p>
      {trace.event_limit_reached && (
        <p className="m-0 inline-flex items-center gap-1.5 text-xs">
          <CircleAlert aria-hidden className="size-3.5 flex-none" />{t("runs.theReadReachedItsLimit")}</p>
      )}
      {run.thread_id === null ? <p className={MUTED}>{t("runs.thisRunNamesNoThread")}</p> : !trace.thread_present && <p className={MUTED}>{t("runs.theThreadRecordIsNot")}</p>}
      {trace.event_rows_read === 0 && run.thread_id !== null && (
        <p className={MUTED}>{t("runs.noThreadEventsWereRetained")}</p>
      )}
      <ol className="m-0 flex flex-col gap-3 pl-5">
        {trace.events.map((event) => {
          const risk = event.payload.risk;
          // A classifier's risk cannot grant an adapter the ability to hold a permission.
          const observed = (event.payload.type === "permission.requested" && event.payload.interceptable === false)
            || (typeof risk === "object" && risk !== null && "enforceable" in risk && risk.enforceable === false);
          return (
            <li key={event.id} className="flex flex-col gap-1">
              <div className="font-mono text-xs text-muted-foreground">{event.ts} · {event.payload.type}</div>
              {/* Drawn from the receipt the host wrote, never from a prompt that reads like a packet. */}
              {handoff !== null && event.payload.type === "handoff.received" && event.payload.prompt_event_id === handoff.prompt && (
                <div data-testid="trace-handoff" className="flex items-center gap-2 text-xs">
                  <span className="rounded border border-current px-1.5 font-mono text-[var(--activity)]">{t("runs.handoff")}</span>
                  <span className="font-mono">{handoff.sides}</span>
                  <span className="text-muted-foreground">{event.ts}</span>
                </div>
              )}
              <p className="m-0 [overflow-wrap:anywhere]"><CoveredText text={event.summary} /></p>
              {observed && (
                <p className="m-0 inline-flex items-center gap-1.5 text-xs">
                  <Eye aria-hidden className="size-3.5 flex-none" />{t("runs.observedTervinCouldNotStop")}</p>
              )}
              <Recorded summary={t("runs.recordedEvent")} value={event} />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
