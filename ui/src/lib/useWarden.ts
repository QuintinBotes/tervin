import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { describeError, useWorkspace } from "./store";

/**
 * Warden, asked on a press (spec 019). Looking for the CLI and the store starts nothing; `ask` is
 * sent the path that was shown, because the CLI is a file outside the project and runs as you.
 *
 * With `ask` null nothing is looked for. An answer for a project that is no longer open is dropped.
 */
export function useWarden<T>(ask: ((shown: string) => Promise<T>) | null) {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const [probe, setProbe] = useState<api.WardenProbe | null>(null);
  const [answer, setAnswer] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const open = useRef(project);
  open.current = project;
  const looks = ask !== null;
  useEffect(() => {
    let live = true;
    setProbe(null);
    setAnswer(null);
    setProblem(null);
    setAsking(false);
    if (looks) api.wardenProbe(null).then((row) => { if (live) setProbe(row); }, () => {});
    return () => { live = false; };
  }, [project, looks]);
  async function press() {
    if (!ask || !probe) return;
    const asked = project;
    setAsking(true);
    setProblem(null);
    let next: T | null = null;
    let why: string | null = null;
    try {
      next = await ask(probe.cli);
    } catch (error) {
      why = describeError(error);
    }
    if (open.current !== asked) return;
    if (next !== null) setAnswer(next);
    setProblem(why);
    setAsking(false);
  }
  return {
    probe,
    answer,
    problem,
    asking,
    onAsk: probe?.found && probe.store_found && !asking ? () => { void press(); } : null,
  };
}
