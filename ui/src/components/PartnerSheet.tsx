/**
 * The partner sheet (spec 026 US5): the whole `stack-partner` command line, where the code
 * goes, and the line `stack-partner check` printed, before anything is sent. Confirm is the
 * person's consent for code leaving the machine, asked every time; Tervin Rules read the line
 * again when it is pressed.
 *
 * Once a run exists the sheet draws it (US6 to US8): while it runs, the time and Stop, with
 * no bar, because a partner run has no denominator; when it ends, the sentence for its exit,
 * what Tervin observed, the partner's `last.json` with every row marked as its own report,
 * and the wrapper's lines verbatim.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";

interface PartnerSheetProps {
  taskId: string;
  mode: api.PartnerMode;
  /** The review's base, when the caller knows the Task's. */
  base?: string | null;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
}

function elapsed(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return m > 0 ? `${m}m ${s}s` : `${seconds % 60}s`;
}

function reported(run: api.PartnerRun): string[] {
  const answer = run.answer;
  if (!answer) return [];
  const row = (text: string) => t("partner.selfReported", { agent: run.agent, text });
  if (answer.kind === "findings") {
    return answer.findings.map((f) => row(`${f.severity} ${f.file}:${f.line}: ${f.failing_case} (${f.evidence})`));
  }
  if (answer.kind === "result") {
    const none = (items: string[]) => (items.length > 0 ? items : ["none"]);
    return [
      row(`status: ${answer.status}`),
      row(`summary: ${answer.summary}`),
      row(`files_changed: ${none(answer.files_changed).join(", ")}`),
      row(`checks_run: ${none(answer.checks_run.map((c) => t(c.passed ? "partnerSheet.reportedPassed" : "partnerSheet.reportedFailed", { command: c.command }))).join("; ")}`),
      row(`open_questions: ${none(answer.open_questions).join("; ")}`),
    ];
  }
  return [];
}

export function PartnerRunRows({ run, onStop }: { run: api.PartnerRun; onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!run.running) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [run.running]);

  if (run.running) {
    return (
      <div data-testid="partner-run" className="flex flex-wrap items-center gap-2 text-xs">
        <span role="status" data-testid="partner-running" className="flex-1">
          {t("partner.running", { agent: run.agent, elapsed: elapsed(run.started_at, now) })}
        </span>
        <Button variant="outline" size="sm" onClick={onStop}>{t("partner.stop")}</Button>
      </div>
    );
  }
  const answer = run.answer;
  return (
    <div data-testid="partner-run" className="flex flex-col gap-2 text-xs [overflow-wrap:anywhere] select-text">
      <p data-testid="partner-sentence" className="m-0 text-sm">{run.sentence}</p>
      {run.observed && (
        <div data-testid="partner-observed" className="flex flex-col gap-0.5">
          <span className="font-medium text-muted-foreground">{t("partner.observed")}</span>
          <span>{run.observed.cut_by}</span>
          <span>{run.observed.sentence}</span>
          {run.observed.paths.map((path) => <span key={path} className="font-mono">{path}</span>)}
          {run.observed.differ && <span data-testid="partner-differ">{run.observed.differ}</span>}
        </div>
      )}
      {reported(run).map((row, at) => (
        <p key={at} data-testid="partner-reported" className="m-0">{row}</p>
      ))}
      {answer?.kind === "invalid" && (
        <p className="m-0">{t("partner.invalid", { schema: answer.schema, violation: answer.violation })}</p>
      )}
      {answer?.kind === "missing" && (
        <p className="m-0">
          {t("partner.noAnswer")}
          {answer.last_error_line && <> {t("partner.saidLast", { agent: run.agent, line: answer.last_error_line })}</>}
        </p>
      )}
      {run.state_dir && <p className="m-0 text-muted-foreground">{t("partner.stateDir", { path: run.state_dir })}</p>}
      {run.looked && <p className="m-0 text-muted-foreground">{t("partner.looked", { path: run.looked })}</p>}
      {run.printed.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-muted-foreground">{t("partner.printed")}</span>
          {run.printed.map((line, at) => (
            <span key={at} data-testid="partner-printed" className="font-mono whitespace-pre-wrap">{line}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export function PartnerSheet({ taskId, mode, base = null, returnFocusTo, onClose }: PartnerSheetProps) {
  const holdId = useId();
  const [draft, setDraft] = useState<api.PartnerDraft>({
    mode, agent: "codex", spec: null, scopes: [], base: mode === "review" ? base : null,
    model: null, effort: null, timeout: null,
  });
  const [read, setRead] = useState<{ draft: api.PartnerDraft; sheet: api.PartnerSheet | null; problem: string | null } | null>(null);
  const [run, setRun] = useState<api.PartnerRun | null>(null);
  const [launching, setLaunching] = useState(false);
  // The scope as typed, so a space typed before the next glob is not dropped.
  const [scopeText, setScopeText] = useState("");

  // The newest run for this Task, and again whenever one changes or while one runs.
  useEffect(() => {
    let active = true;
    const again = () => void api.partnerAnswer(taskId).then((r) => { if (active) setRun(r); }, () => {});
    again();
    const listening = api.onPartnerChanged(again);
    return () => { active = false; void listening.then((stop) => stop()); };
  }, [taskId]);
  useEffect(() => {
    if (!run?.running) return;
    const poll = window.setInterval(() => void api.partnerAnswer(taskId).then(setRun, () => {}), 2000);
    return () => window.clearInterval(poll);
  }, [run?.running, taskId]);

  // A sheet launches once: when its run ends, the sheet is read again for a fresh one.
  const running = run?.running ?? false;
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) setDraft((d) => ({ ...d }));
    wasRunning.current = running;
  }, [running]);

  // Every field changes the command line: only the sheet read for this exact draft may launch.
  useEffect(() => {
    let active = true;
    const wait = window.setTimeout(() => {
      void api.partnerCheck(taskId, draft).then(
        (sheet) => { if (active) setRead({ draft, sheet, problem: null }); },
        (error) => { if (active) setRead({ draft, sheet: null, problem: describeError(error) }); },
      );
    }, 250);
    return () => { active = false; window.clearTimeout(wait); };
  }, [taskId, draft]);

  const current = read?.draft === draft ? read : null;
  const sheet = current?.sheet ?? null;
  const problem = current?.problem ?? sheet?.refusal ?? null;
  const offered = !!sheet && sheet.confirm && !sheet.refusal && !run?.running;

  async function launch() {
    if (!sheet || !offered || launching) return;
    setLaunching(true);
    try {
      await api.partnerLaunch(taskId, { draft, slug: sheet.slug, line: sheet.line, mark: sheet.mark });
      setRun(await api.partnerAnswer(taskId));
    } catch (error) {
      setRead({ draft, sheet: null, problem: describeError(error) });
    } finally {
      setLaunching(false);
    }
  }

  const text = (value: string) => (value.trim() === "" ? null : value.trim());
  const field = (label: string, value: string, set: (value: string) => void, hint?: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-muted-foreground">{label}</span>
      <Input aria-label={label} value={value} onChange={(e) => set(e.target.value)} className="font-mono text-xs" />
      {hint && <span className="text-muted-foreground">{hint}</span>}
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !launching) onClose(); }}>
      <DialogContent aria-modal="true" finalFocus={returnFocusTo ? () => returnFocusTo : undefined}
        showCloseButton={!launching}
        className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]">
        <DialogHeader className="border-b px-4 py-3 pr-10">
          <DialogTitle className="text-[15px] font-semibold">{t(mode === "review" ? "partner.title.review" : "partner.title.implement")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3 text-xs [overflow-wrap:anywhere] select-text">
          {run && <PartnerRunRows run={run} onStop={() => void api.partnerStop(taskId, run.slug).catch(() => {})} />}
          {!run?.running && <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">{t("partner.agent")}</span>
              <ToggleGroup variant="outline" aria-label={t("partner.agent")} value={[draft.agent]}
                onValueChange={([agent]) => { if (agent === "codex" || agent === "muse") setDraft({ ...draft, agent }); }}>
                <ToggleGroupItem value="codex">codex</ToggleGroupItem>
                <ToggleGroupItem value="muse">muse</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {mode === "review"
                ? field(t("partner.base"), draft.base ?? "", (v) => setDraft({ ...draft, base: text(v) }))
                : field(t("partner.scope"), scopeText, (v) => { setScopeText(v); setDraft({ ...draft, scopes: v.split(/\s+/).filter(Boolean) }); })}
              {field(t("partner.spec"), draft.spec ?? "", (v) => setDraft({ ...draft, spec: text(v) }))}
              {field(t("partner.model"), draft.model ?? "", (v) => setDraft({ ...draft, model: text(v) }), t("partner.optional"))}
              {field(t("partner.effort"), draft.effort ?? "", (v) => setDraft({ ...draft, effort: text(v) }), t("partner.optional"))}
              {field(t("partner.timeout"), draft.timeout === null ? "" : String(draft.timeout),
                (v) => setDraft({ ...draft, timeout: /^\d+$/.test(v.trim()) ? Number(v.trim()) : null }), t("partner.optional"))}
            </div>
            {problem && <p role="alert" className="m-0 text-destructive">{problem}</p>}
            {!current && <p role="status" className="m-0">{t("partner.reading")}</p>}
            {sheet && !sheet.refusal && (
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dd]:whitespace-pre-wrap [&_dt]:text-muted-foreground">
                <dt>{t("partner.command")}</dt><dd data-testid="partner-command" className="font-mono">{sheet.line}</dd>
                <dt>{t("partner.sendsTo")}</dt><dd>{sheet.sends_to}</dd>
                <dt>{t("partner.sends")}</dt><dd>{sheet.sends.map((line) => <span key={line} className="block">{line}</span>)}</dd>
                <dt>{t("partner.allowedBy")}</dt><dd data-testid="partner-allowed-by" className="font-mono">{sheet.allowed_by.line}</dd>
                <dt /><dd data-testid="partner-allowed-from">{sheet.partners_from}</dd>
                <dt>{t("partner.requested")}</dt><dd>{sheet.requested.map((line) => <span key={line} className="block">{line}</span>)}</dd>
                <dt /><dd>{sheet.ledger}</dd>
              </dl>
            )}
          </>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 py-3">
          {launching ? <p role="status">{t("partner.launching")}</p> : <>
            <Button variant="ghost" onClick={onClose}>{run ? t("partner.close") : t("partner.cancel")}</Button>
            {offered && (
              <Button aria-describedby={holdId} onClick={() => void launch()}>{t("partner.confirm")}</Button>
            )}
            <span id={holdId} className="sr-only">{sheet?.sends_to}</span>
          </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
