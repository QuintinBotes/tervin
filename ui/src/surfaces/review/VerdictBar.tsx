import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DiffView } from "@/design/tervin/DiffView";
import { JudgePanel } from "@/design/tervin/Judge";
import { LaneRows } from "@/design/tervin/Lanes";
import { Picker } from "@/design/tervin/Picker";
import { MapHeader } from "@/design/tervin/UnknotMap";
import * as api from "@/lib/api";
import { describeError } from "@/lib/store";
import { t } from "@/lib/strings";
import type { useVerdict } from "./useVerdict";

/** One control, and the reason it is disabled drawn beside it rather than in a tooltip. */
function Action({ onClick, disabled, children }: {
  onClick: () => void;
  disabled: { disabled: true; disabledReason: string } | { disabled: false };
  children: ReactNode;
}) {
  const reasonId = useId();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Button variant="outline" size="sm" onClick={onClick} disabled={disabled.disabled}
        aria-describedby={disabled.disabled ? reasonId : undefined}>
        {children}
      </Button>
      {disabled.disabled && <span id={reasonId} className="text-xs text-muted-foreground">{disabled.disabledReason}</span>}
    </span>
  );
}

const PRE = "m-0 max-h-64 overflow-auto rounded-md border bg-background p-3 font-mono text-xs break-words whitespace-pre-wrap select-text";

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return <input type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />;
}

/** A line of words, or nothing where there is none. */
function Line({ children }: { children: string | null }) {
  return children && <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{children}</p>;
}

function PullRequestPanel({ panel }: { panel: NonNullable<ReturnType<typeof useVerdict>["pullRequest"]> }) {
  const { draft, create, merge, send } = panel;
  return (
    <div className="flex max-w-3xl flex-col gap-2" aria-label={t("verdictBar.pullRequest")} role="group">
      <Action onClick={panel.refresh.onClick} disabled={panel.refresh.disabled}>{panel.refresh.label}</Action>
      <Line>{panel.readLine}</Line>
      <Line>{panel.absent}</Line>
      {panel.problem && <p className="text-xs [overflow-wrap:anywhere] text-destructive">{panel.problem}</p>}
      <Line>{panel.lastKnown}</Line>
      {panel.title && <p className="text-xs font-medium">{panel.title}</p>}
      <Line>{panel.meta}</Line>
      <Line>{panel.unpushed}</Line>
      <Line>{panel.checksLine}</Line>
      {panel.checks.length > 0 && <ul aria-label={t("verdictBar.checks")} className="m-0 flex list-none flex-col gap-1 p-0">
        {panel.checks.map((check) => (
          <li key={check.id} className="flex flex-col gap-1 text-xs">
            <span className="flex flex-wrap items-baseline gap-2">
              {check.tick && <Tick {...check.tick} />}
              <span>{check.name}</span>
              <span className={check.failed ? "text-destructive" : "text-muted-foreground"}>{check.state}</span>
              <span className="[overflow-wrap:anywhere] text-muted-foreground">{check.link}</span>
            </span>
            <Line>{check.note}</Line>
            {check.log && <pre className={PRE}>{check.log}</pre>}
          </li>
        ))}
      </ul>}
      <Line>{panel.threadsLine}</Line>
      {panel.threads.length > 0 && <ul aria-label={t("verdictBar.reviewThreads")} className="m-0 flex list-none flex-col gap-2 p-0">
        {panel.threads.map((thread) => (
          <li key={thread.id} className="flex flex-col gap-1 text-xs">
            <span className="flex flex-wrap items-baseline gap-2">
              {thread.tick && <Tick {...thread.tick} />}
              <span className="[overflow-wrap:anywhere]">{thread.title}</span>
            </span>
            {thread.hunk && <pre className={PRE}>{thread.hunk}</pre>}
            {thread.comments.map((comment, i) => (
              <p key={i} className="[overflow-wrap:anywhere] whitespace-pre-wrap">{`${comment.author}: ${comment.body}`}</p>
            ))}
            <Line>{thread.unread}</Line>
          </li>
        ))}
      </ul>}
      {send && <Action onClick={send.onClick} disabled={send.disabled}>{send.label}</Action>}
      <Action onClick={draft.onClick} disabled={draft.disabled}>{t("verdictBar.draftPullRequest")}</Action>
      {draft.shown && <>
        <p className="text-xs font-medium">{draft.shown.title}</p>
        <p className="text-xs">{draft.shown.destination}</p>
        <pre className={PRE}>{draft.shown.body}</pre>
      </>}
      <Line>{panel.createLine}</Line>
      {create && <>
        <p className="text-xs">{create.line}</p>
        <pre className={PRE}>{create.command}</pre>
        <Action onClick={create.onClick} disabled={create.disabled}>{t("verdictBar.createPullRequest")}</Action>
      </>}
      <Line>{panel.mergeLine}</Line>
      {merge && <>
        <p className="text-xs">{t("verdictBar.mergeRunsThisAndTervin")}</p>
        <pre className={PRE}>{merge.command}</pre>
        <Action onClick={merge.onClick} disabled={merge.disabled}>{t("verdictBar.mergePullRequest")}</Action>
      </>}
      {panel.said && <p className="text-xs" role="status">{panel.said}</p>}
      {panel.failure && <p className="text-xs [overflow-wrap:anywhere] text-destructive" role="alert">{panel.failure}</p>}
      <Line>{panel.launchpad}</Line>
    </div>
  );
}

function BrokerRow({ children }: { children: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 border-t py-2">
      {children}
      <span className="text-muted-foreground">{t("unknot.bundle.broker")}</span>
    </li>
  );
}

/** The slice's state when Unknot has read it and not accepted it; the host checks again. */
function heldBy(status: api.UnknotStatus | null, slice: string) {
  const state = status?.slices.find((row) => row.id === slice)?.state;
  return state && state !== "ACCEPTED" ? state : null;
}

function SliceReview({ slice, status }: { slice: string; status: api.UnknotStatus | null }) {
  const state = status?.slices.find((row) => row.id === slice)?.state;
  const [bundle, setBundle] = useState<api.UnknotBundle | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The host records a ledger entry, so opening the verdict must never read the bundle.
  async function read() {
    setBusy(true);
    setProblem(null);
    try {
      setBundle(await api.unknotBundle(slice));
    } catch (error) {
      setProblem(describeError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1 text-xs [overflow-wrap:anywhere]">
      {status && <MapHeader map={status.map} />}
      {state && <Line>{t("unknot.verdict", { slice, state })}</Line>}
      <Line>{t("unknot.bundle.ledger")}</Line>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void read()}>
        {busy ? t("unknot.bundle.reading") : t("unknot.bundle.read")}
      </Button>
      {problem && <p role="alert">{problem}</p>}
      {bundle && (
        <section aria-label={t("unknot.bundle.title")} className="w-full">
          <ul className="m-0 list-none p-0">
            <BrokerRow>
              <div className="font-mono">{bundle.path}</div>
              <strong>{t("unknot.bundle.diff")}</strong>
              <pre className={PRE}>{bundle.diff}</pre>
            </BrokerRow>
            {bundle.obligations.map((obligation) => (
              <BrokerRow key={obligation.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{obligation.id}</span>
                  <span>{obligation.kind}</span>
                  <strong>{obligation.status}</strong>
                  {obligation.human && <span className="rounded border px-1">{t("unknot.bundle.human")}</span>}
                  <span>{obligation.description}</span>
                </div>
              </BrokerRow>
            ))}
            {(["uncertainties", "recovery"] as const).map((key) => (
              <BrokerRow key={key}>
                <strong>{t(`unknot.bundle.${key}`)}</strong>
                <div className="whitespace-pre-wrap">{bundle[key]}</div>
              </BrokerRow>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function OrbitPanel({ orbit }: { orbit: NonNullable<ReturnType<typeof useVerdict>["orbit"]> }) {
  const { report, verify, action } = orbit;
  const reasonId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs [overflow-wrap:anywhere]">
      {report && <>
        <Line>{report.note}</Line>
        {report.matched.map((item, index) => (
          <p key={`${item.criterion_id}:${index}`} data-testid="orbit-criterion">
            {t("orbit.criterion", { text: item.text, status: item.status, n: item.artifacts })}
          </p>
        ))}
        {report.own > 0 && <Line>{t("orbit.own", { n: report.own })}</Line>}
        {report.range && <Line>{t("orbit.range", { range: report.range })}</Line>}
      </>}
      {(orbit.problem || report?.problem) && <p className="text-destructive" role="alert">{orbit.problem ?? report?.problem}</p>}
      <Action {...action}>{t("orbit.verify")}</Action>
      {verify && <>
        <p role="status">{verify.sentence}</p>
        {verify.reasons.map((reason, index) => <Line key={index}>{reason}</Line>)}
      </>}
      {orbit.needsReason && (
        <div className="flex max-w-xl flex-col gap-1">
          <label htmlFor={reasonId} className="font-medium text-muted-foreground">{t("orbit.override")}</label>
          <Input id={reasonId} value={orbit.reason} readOnly={action.disabled.disabled}
            onChange={(event) => orbit.setReason(event.target.value)} />
        </div>
      )}
    </div>
  );
}

/** What a lane committed, read on the press: the change set below draws uncommitted work alone. */
function LaneDiff({ title, range }: { title: string; range: { base: string; candidate: string } }) {
  const [files, setFiles] = useState<api.FileDiff[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (files) return setFiles(null);
    setBusy(true);
    setProblem(null);
    try {
      setFiles(await api.gitDiff({ range }));
    } catch (error) {
      setProblem(describeError(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant="ghost" size="sm" disabled={busy} aria-expanded={files !== null} onClick={() => void toggle()}>
        {t("verdictBar.whatCommitted", { busy: busy ? t("verdictBar.reading") : files ? t("verdictBar.hide") : t("verdictBar.show"), title })}
      </Button>
      {problem && <p role="alert" className="text-destructive">{problem}</p>}
      {files?.length === 0 && <p className="text-muted-foreground">{t("verdictBar.nothingIsCommittedOnThis")}</p>}
      {files?.map((file) => (
        <div key={file.path} className="w-full border-t">
          <div className="py-1.5 font-mono [overflow-wrap:anywhere]">{file.path}</div>
          {file.binary ? <p className="text-muted-foreground">{t("verdictBar.notText")}</p> : <DiffView hunks={file.hunks} />}
        </div>
      ))}
    </div>
  );
}

/** The lanes side by side, for the one pick (spec 031). */
function ArenaPanel({ arena }: { arena: NonNullable<ReturnType<typeof useVerdict>["arena"]> }) {
  return (
    <div className="flex max-w-3xl flex-col gap-2" data-testid="review-arena">
      {arena.converged && <p className="text-xs">{arena.converged}</p>}
      <LaneRows lanes={arena.lanes}>
        {({ letter, title }) => {
          const lane = arena.lanes.find((row) => row.letter === letter)!;
          return <>
            {lane.facts.map((fact) => <span key={fact} className="[overflow-wrap:anywhere]">{fact}</span>)}
            <span className="mt-1 flex flex-wrap items-center gap-2 empty:hidden">
              {lane.pick && <Action onClick={lane.pick.onClick} disabled={lane.pick.disabled}>{t("verdictBar.pick", { title })}</Action>}
            </span>
            {lane.range && <LaneDiff key={lane.range.candidate} title={title} range={lane.range} />}
          </>;
        }}
      </LaneRows>
      {arena.judge && <JudgePanel judge={arena.judge} />}
    </div>
  );
}

export function VerdictBar({ verdict, status, breaker = null }: {
  verdict: ReturnType<typeof useVerdict>;
  status: api.UnknotStatus | null;
  /** What circuit-breaker's session says of this Task's work, or null: none is open there. */
  breaker?: string | null;
}) {
  const slice = api.unknotSliceOf(verdict.chosen?.task.body ?? "")?.slice;
  const noteId = useId();
  const noteHint = useId();
  // The design draws no verdict bar. With nothing awaiting a verdict it is screen-reader
  // text only, and the header's Refresh reads verdicts again; it is drawn when a Task waits.
  const quiet = (verdict.empty || verdict.loading) && !verdict.problem && !verdict.picker && !verdict.chosen;
  return (
    <section
      className={quiet ? "sr-only" : "tv flex max-h-[60vh] flex-none flex-col gap-2 overflow-y-auto border-b px-3 py-2 select-text"}
      aria-label={t("verdictBar.taskVerdict")}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">{t("verdictBar.taskVerdict")}</span>
        {!quiet && (
          <Action onClick={verdict.refresh}
            disabled={verdict.loading || verdict.busy ? { disabled: true, disabledReason: verdict.busy ? t("verdictBar.recordingTheVerdict") : t("verdictBar.readingPendingVerdicts") } : { disabled: false }}>{t("verdictBar.refreshVerdicts")}</Action>
        )}
      </div>
      {verdict.loading && <p className="text-xs text-muted-foreground">{t("verdictBar.readingPendingVerdicts2")}</p>}
      {verdict.problem && <p className="text-xs text-destructive" role="alert">{verdict.problem}</p>}
      {verdict.empty && <p className="text-xs text-muted-foreground">{t("verdictBar.noTaskIsAwaitingA")}</p>}
      {verdict.picker && <div className="max-w-md"><Picker {...verdict.picker} /></div>}
      {verdict.chosen && <>
        {verdict.sub && <p className="text-xs" data-testid="verdict-sub">{verdict.sub}</p>}
        {verdict.arena && <ArenaPanel arena={verdict.arena} />}
        {verdict.orbit && <OrbitPanel orbit={verdict.orbit} />}
        {breaker && <p className="text-xs" data-testid="verdict-breaker">{breaker}</p>}
        {verdict.facts.map((fact) => <p key={fact} className="text-xs text-muted-foreground">{fact}</p>)}
        <div className="flex max-w-xl flex-col gap-1">
          <label htmlFor={noteId} className="text-xs font-medium text-muted-foreground">{t("verdictBar.verdictNote")}</label>
          <Input id={noteId} value={verdict.note} onChange={(event) => verdict.onNote(event.target.value)}
            aria-describedby={noteHint} />
          <span id={noteHint} className="text-xs text-muted-foreground">{t("verdictBar.requiredForSendBackAnd")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {verdict.actions.map((action) => <Action key={action.verdict}
            onClick={action.onClick} disabled={action.disabled}>{action.label}</Action>)}
        </div>
        {slice && <SliceReview key={slice} slice={slice} status={status} />}
        {slice && heldBy(status, slice) && <Action onClick={verdict.overUnknot.onClick}
          disabled={verdict.overUnknot.disabled}>{t("unknot.override")}</Action>}
        {verdict.pullRequest && <PullRequestPanel panel={verdict.pullRequest} />}
      </>}
    </section>
  );
}
