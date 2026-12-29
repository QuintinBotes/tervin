import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { formatClock } from "../../lib/time";
import { t } from "../../lib/strings";

/** The host stats one file per Thread and starts `cb` only where it changed. */
const PHASES_MS = 2000;

/** "OBSERVE since 10:41, circuit-breaker", with the day where the phase did not begin today. */
export function phaseWords(state: string, since: string | null | undefined): string {
  const at = since ? new Date(since) : null;
  if (!at || Number.isNaN(at.getTime())) return t("phases.circuitBreaker", { state });
  const day = at.toDateString() === new Date().toDateString() ? "" : `${at.toLocaleDateString()} `;
  return t("phases.sinceCircuitBreaker", { state, day, at: formatClock(at.toISOString()) });
}

/** The phase clause of every running Thread under a circuit-breaker session, by Thread. */
export function usePhases(live: boolean): Map<string, string> {
  const [phases, setPhases] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    // The next read waits for this one: `cb` can take longer than the interval.
    const read = async () => {
      // A host that could not answer leaves no phase standing that may have passed.
      const found = await api.circuitBreakerPhases().catch(() => []);
      if (!active) return;
      setPhases(new Map(found.map((phase) => [phase.thread_id, phase.state
        ? phaseWords(phase.state, phase.since)
        : t("phases.circuitBreakerSessionOpenCb")])));
      timer = setTimeout(() => void read(), PHASES_MS);
    };
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [live]);
  return phases;
}
