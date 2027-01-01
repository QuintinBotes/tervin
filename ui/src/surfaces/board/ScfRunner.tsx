/**
 * Board, SCF, Run (#328): Tervin as SCF's local runner. Registering, reading one run and leasing
 * it are three presses, and nothing is sent before the first. A run is leased by the id a person
 * gave and never as "the next one": SCF leases it once, and fails it when the lease is lost.
 * The runners SCF has are listed on a press of their own, and one is removed on two.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";

const TEXT = "whitespace-pre-wrap [overflow-wrap:anywhere]";

export function ScfRunner() {
  const [state, setState] = useState<api.ScfRunnerState | null>(null);
  const [runId, setRunId] = useState("");
  const [sheet, setSheet] = useState<api.ScfLeaseSheet | null>(null);
  const [said, setSaid] = useState<api.ScfSent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [list, setList] = useState<api.ScfRunnerList | null>(null);
  /** The listed runner whose removal is being confirmed. */
  const [removing, setRemoving] = useState<string | null>(null);
  /** State is a render late, and a second click can come before it. */
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    api.scfRunnerState().then(
      (now) => { if (live) setState(now); },
      (e) => { if (live) setProblem(describeError(e)); },
    );
    return () => { live = false; };
  }, []);

  /** One press at a time, and what the host knows afterwards read again. */
  async function press(work: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setAsking(true);
    setProblem(null);
    setSaid(null);
    try {
      await work();
    } catch (e) {
      setProblem(describeError(e));
    } finally {
      busy.current = false;
      setAsking(false);
      await api.scfRunnerState().then(setState, () => {});
    }
  }

  const register = (digest: string) => press(async () => {
    // It names no runner that is registered after it was read.
    setList(null);
    setRemoving(null);
    setSaid(await api.scfRunnerRegister(digest));
  });
  const look = () => press(async () => {
    setSheet(null);
    setSheet(await api.scfLeaseLook(runId.trim()));
  });
  const listed = () => press(async () => {
    setList(null);
    setRemoving(null);
    setList(await api.scfRunnerList());
  });
  const remove = (from: api.ScfRunnerList, id: string) => press(async () => {
    // Kept only where SCF said this one is gone: anything else is listed again before a press.
    setList(null);
    setRemoving(null);
    const answer = await api.scfRunnerRemove(id, from.digest);
    setSaid(answer);
    if (answer.state === "recorded") setList({ ...from, runners: from.runners.filter((one) => one.id !== id) });
  });
  /** An answer that comes after the id was edited is about a run the field no longer names. */
  const shown = sheet?.run_id.toLowerCase() === runId.trim().toLowerCase() ? sheet : null;
  const take = (run: api.ScfLeaseSheet) => press(async () => {
    // What was shown is spent by the press, whatever comes of it.
    setSheet(null);
    setSaid((await api.scfLeaseTake(run.run_id, run.digest)).sent);
  });

  return (
    <section className="flex min-w-0 flex-col gap-2 border-t pt-3 text-sm" aria-label={t("scf.runner.label")} data-testid="scf-runner">
      <p className="text-xs text-muted-foreground">{t("scf.runner.what")}</p>
      {state && !state.registered && (
        <>
          <p className="text-xs text-muted-foreground">{t("scf.runner.token")}</p>
          <Button size="sm" variant="outline" className="self-start" disabled={asking} onClick={() => void register(state.digest)}>
            {asking ? t("scf.approval.sending") : t("scf.runner.register", { server: state.server })}
          </Button>
        </>
      )}
      {state?.registered && (
        <p className={`text-xs text-muted-foreground ${TEXT}`}>
          {t("scf.runner.registered", { id: state.registered.id, server: state.server })}
        </p>
      )}
      {state?.registered && state.holding && <p className={TEXT}>{t("scf.runner.holding", { id: state.holding })}</p>}
      {state?.registered && !state.holding && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void look(); }}>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("scf.runner.runId")}
            <Input
              className="font-mono"
              spellCheck={false}
              autoComplete="off"
              value={runId}
              onChange={(event) => { setRunId(event.target.value); setSheet(null); }}
            />
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={asking}>
            {asking ? t("scf.runner.asking") : t("scf.runner.look")}
          </Button>
        </form>
      )}
      {shown && (
        <div className="flex min-w-0 flex-col gap-2" data-testid="scf-lease-sheet">
          <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 select-text [&_dt]:text-muted-foreground">
            <dt>{t("scf.start.server")}</dt><dd className={TEXT}>{shown.server}</dd>
            <dt>{t("scf.runId")}</dt><dd className={TEXT}>{shown.run_id}</dd>
            <dt>{t("scf.start.repo")}</dt><dd className={TEXT}>{shown.repo}</dd>
            <dt>{t("scf.start.objective")}</dt><dd className={TEXT}>{shown.title}</dd>
            <dt>{t("scf.runner.says")}</dt><dd className={TEXT}>{[shown.status, shown.summary].filter(Boolean).join(". ")}</dd>
          </dl>
          <p className="text-xs text-muted-foreground">{t("scf.runner.once")}</p>
          <Button size="sm" className="self-start" onClick={() => void take(shown)}>{t("scf.runner.lease")}</Button>
        </div>
      )}
      <Button size="sm" variant="outline" className="self-start" disabled={asking} onClick={() => void listed()}>
        {asking ? t("scf.runner.asking") : t("scf.runner.list")}
      </Button>
      {list?.runners.length === 0 && <p>{t("scf.runner.none")}</p>}
      {list && list.runners.length > 0 && (
        <ul className="flex min-w-0 flex-col" aria-label={t("scf.runner.list")} data-testid="scf-runners">
          {list.runners.map((one) => (
            <li key={one.id} className="flex min-w-0 flex-col gap-1 border-t py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <span className={TEXT}>{one.name}</span>
                <span className={`font-mono text-xs select-text ${TEXT}`}>{one.id}</span>
                {one.here && <span className="text-xs text-muted-foreground">{t("scf.runner.here")}</span>}
                {removing !== one.id && (
                  <Button size="sm" variant="ghost" aria-label={`${t("scf.runner.remove")} ${one.name} ${one.id}`} onClick={() => setRemoving(one.id)}>
                    {t("scf.runner.remove")}
                  </Button>
                )}
              </div>
              {removing === one.id && (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <p className={TEXT}>{t("scf.runner.removeWhat")}</p>
                  <Button size="sm" variant="outline" onClick={() => void remove(list, one.id)}>{t("scf.runner.removeYes")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>{t("scf.runner.keep")}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {problem && <p role="alert" className="text-destructive select-text">{problem}</p>}
      {said && <p role="status" data-state={said.state} className={`select-text ${TEXT}`}>{said.words}</p>}
    </section>
  );
}
