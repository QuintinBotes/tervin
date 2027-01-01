import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import { describeError, useWorkspace } from "./store";

/**
 * Warden, asked on a press (spec 019). Looking for the CLI and the store starts nothing; `ask` is
 * sent the CLI and the store that were shown, because the CLI is a file outside the project and
 * runs as you.
 *
 * With `ask` null nothing is looked for. Only the newest question's answer is drawn, and none once
 * another project was opened.
 */
export function useWarden<T>(ask: ((shown: string, store: string) => Promise<T>) | null) {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const [probe, setProbe] = useState<api.WardenProbe | null>(null);
  const [answer, setAnswer] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const question = useRef(0);
  const looks = ask !== null;
  useEffect(() => {
    let live = true;
    question.current += 1;
    setProbe(null);
    setAnswer(null);
    setProblem(null);
    setAsking(false);
    if (looks) api.wardenProbe(null).then((row) => { if (live) setProbe(row); }, () => {});
    return () => { live = false; };
  }, [project, looks]);
  async function press() {
    if (!ask || !probe) return;
    const asked = ++question.current;
    setAsking(true);
    setProblem(null);
    let next: T | null = null;
    let why: string | null = null;
    try {
      next = await ask(probe.cli, probe.store);
    } catch (error) {
      why = describeError(error);
    }
    if (question.current !== asked) return;
    setAnswer(next);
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

/** The merge queue's own check, by the name and the line `QueueStep::check` in `warden.rs` gives it. */
export const isWardenStep = (check: api.TaskGate) =>
  check.name === "warden" && check.command.startsWith("node scripts/warden.mjs --suite vitest,cargo,convert,ingest ");
