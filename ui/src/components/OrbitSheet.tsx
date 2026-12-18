import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import * as api from "../lib/api";
import { describeError } from "../lib/store";
import { t } from "../lib/strings";

interface OrbitSheetProps {
  taskId: string;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
  onLaunched: (runId: string) => void;
}

export function OrbitSheet({ taskId, returnFocusTo, onClose, onLaunched }: OrbitSheetProps) {
  const holdId = useId();
  // Doctor's answer is about the file whose digest it was asked with.
  const [doctor, setDoctor] = useState<{ digest: string; view: api.OrbitDoctorView } | null>(null);
  const [checking, setChecking] = useState(false);
  const [draft, setDraft] = useState<{ mode: api.OrbitMode; detach: boolean }>({ mode: "supervised", detach: false });
  const [read, setRead] = useState<{
    taskId: string; draft: typeof draft; sheet: api.OrbitSheet | null; problem: string | null;
  } | null>(null);
  const [launching, setLaunching] = useState(false);

  // Both choices change the command line. Only the exact preview on screen can launch.
  const current = read?.taskId === taskId && read.draft === draft ? read : null;
  const sheet = current?.sheet;
  const problem = current?.problem;
  const checked = sheet && doctor?.digest === sheet.digest ? doctor.view : null;
  const firstFailing = checked?.failing[0];
  const hold = firstFailing ? (firstFailing.fix || firstFailing.summary) : checked?.problem ?? null;

  async function check() {
    if (!sheet || checking) return;
    const digest = sheet.digest;
    setChecking(true);
    try {
      const view = await api.orbitDoctor(digest);
      setDoctor({ digest, view });
    } catch (error) {
      setDoctor({ digest, view: { version: null, ok: null, checks: [], failing: [], problem: describeError(error) } });
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    let active = true;
    void api.orbitPreview(taskId, draft.mode, draft.detach).then(
      (sheet) => { if (active) setRead({ taskId, draft, sheet, problem: null }); },
      (error) => { if (active) setRead({ taskId, draft, sheet: null, problem: describeError(error) }); },
    );
    return () => { active = false; };
  }, [taskId, draft]);

  async function launch() {
    if (!sheet || problem || launching || hold) return;
    setLaunching(true);
    try {
      const { run_id } = await api.orbitLaunch(taskId, {
        mode: sheet.mode, digest: sheet.digest, detach: draft.detach && sheet.detach_offered, line: sheet.line,
        goal: sheet.goal,
      });
      onLaunched(run_id);
    } catch (error) {
      setRead({ taskId, draft, sheet, problem: describeError(error) });
      setLaunching(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !launching) onClose(); }}>
      <DialogContent aria-modal="true" finalFocus={returnFocusTo ? () => returnFocusTo : undefined}
        showCloseButton={!launching}
        className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]">
        <DialogHeader className="border-b px-4 py-3 pr-10">
          <DialogTitle className="text-[15px] font-semibold">{t("orbit.run")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3 text-xs [overflow-wrap:anywhere] select-text">
          {!launching && <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">{t("orbit.mode")}</span>
            <ToggleGroup variant="outline" aria-label={t("orbit.mode")} value={[draft.mode]}
              onValueChange={([mode]) => {
                if (mode === "supervised" || mode === "autonomous") setDraft({ ...draft, mode });
              }}>
              <ToggleGroupItem value="supervised">{t("orbit.mode.supervised")}</ToggleGroupItem>
              <ToggleGroupItem value="autonomous">{t("orbit.mode.autonomous")}</ToggleGroupItem>
            </ToggleGroup>
            {read?.taskId === taskId && read.sheet?.detach_offered && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draft.detach}
                  onChange={(event) => setDraft({ ...draft, detach: event.target.checked })} />
                {t("orbit.detach")}
              </label>
            )}
          </div>}
          {problem && <p className="text-destructive" role="alert">{problem}</p>}
          {!current && <p role="status">{t("orbit.reading")}</p>}
          {sheet && <>
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">{t("orbit.goal")}</span>
              <pre data-testid="orbit-goal" className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{sheet.goal}</pre>
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dd]:whitespace-pre-wrap [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted-foreground">
              {sheet.spec_path && <><dt>{t("orbit.spec")}</dt><dd>{sheet.spec_path}</dd></>}
              <dt>{t("orbit.command")}</dt><dd className="font-mono">{sheet.line}</dd>
              {sheet.install_command && <><dt>{t("orbit.install")}</dt><dd className="font-mono">{sheet.install_command}</dd></>}
              {sheet.checks.length > 0 && <>
                <dt>{t("orbit.checks")}</dt>
                <dd>{sheet.checks.map((check) => (
                  <div key={check.name}>
                    {check.name} · <code>{check.command}</code>
                    {check.tests_command && <> · {t("orbit.tests")} <code>{check.tests_command}</code></>}
                  </div>
                ))}</dd>
              </>}
              <dt>{t("orbit.digest")}</dt><dd className="font-mono">{sheet.digest}</dd>
            </dl>
            <details>
              <summary className="font-medium text-muted-foreground">{t("orbit.config")}</summary>
              <pre data-testid="orbit-config" className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{sheet.config}</pre>
            </details>
            <div className="flex flex-col gap-1">
              <span className="font-medium text-muted-foreground">{t("orbit.leaves")}</span>
              {sheet.leaves.map((line) => <p key={line}>{line}</p>)}
              {!sheet.leaves.includes(sheet.codex) && <p>{sheet.codex}</p>}
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" disabled={checking} onClick={() => void check()}>{t("orbit.check")}</Button>
                <span className="text-muted-foreground">{checking ? t("orbit.checking") : checked?.version ? t("orbit.version", { version: checked.version }) : t("orbit.check.sheet")}</span>
              </div>
              {checked?.problem && <p>{checked.problem}</p>}
              {checked?.checks.map((row) => (
                <p key={row.id} data-testid="orbit-doctor-row">{row.status} · {row.summary}{row.fix ? ` · ${row.fix}` : ""}</p>
              ))}
            </div>
          </>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 py-3">
          {launching ? <p role="status">{t("orbit.launching")}</p> : <>
            <Button variant="ghost" onClick={onClose}>{t("orbit.cancel")}</Button>
            {problem ? (
              <Button variant="outline" onClick={() => setDraft({ ...draft })}>{t("orbit.retry")}</Button>
            ) : sheet && <>
              {hold && <span id={holdId} className="text-xs text-muted-foreground">{hold}</span>}
              <Button disabled={!!hold} aria-describedby={hold ? holdId : undefined} onClick={() => void launch()}>{t("orbit.launch")}</Button>
            </>}
          </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
