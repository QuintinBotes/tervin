import { useCallback, useEffect, useRef, useState } from "react";
import { GATE_LABEL, gateWasEnforceable, ledgerVerify, outcomeLabel, runList, runTrace, runTraceMarkdown,
  runTraceStatement,
  type LedgerVerification, type RunFilter, type SealedRun, type Trace } from "../../lib/api";
import { copyText } from "../../lib/cover";
import { describeError, useWorkspace } from "../../lib/store";
import { formatDuration } from "../../lib/time";
import { useRunCheckpoints } from "./useRunCheckpoints";
import { t } from "../../lib/strings";

// Fifty rows keep this two-panel reader bounded; a full page offers an explicit older page.
const PAGE_SIZE = 50;
const FIRST_PAGE: RunFilter = { task_id: null, spec_hash: null, limit: PAGE_SIZE, cursor: null };

export function actor(run: SealedRun): string {
  switch (run.actor.kind) {
    case "human": return t("runs.you");
    case "agent": return run.actor.runtime_id;
    case "trigger": return run.actor.name;
    case "external": return `${run.actor.tool} (self-reported)`;
    case "sidecar": return t("runs.sidecarTervinStarted", { name: run.actor.name });
    case "extension": return t("runs.extensionsProgram", { id: run.actor.id });
    case "unresolved": return t("runs.notKnown");
    case "unreadable": return t("runs.anActorThisBuildCannot");
  }
}

function duration(run: SealedRun): string {
  if (run.outcome === "refused" || run.outcome === "unobserved" || run.outcome === "unreadable") return t("runs.notObserved");
  const milliseconds = Date.parse(run.ended_at) - Date.parse(run.started_at);
  if (milliseconds === 0) return "0ms";
  return Number.isFinite(milliseconds) && milliseconds > 0 ? formatDuration(milliseconds) : t("runs.notObserved");
}

function verificationLine(result: LedgerVerification): string {
  if (result.result === "intact") return t("runs.rowsCheckedEverySealAgreed", { checked: result.checked });
  if (result.result === "broken") {
    return t("runs.firstBrokenSealRowRun", { atSeq: result.at_seq, runId: result.run_id, checked: result.checked, detail: result.detail });
  }
  if (result.result === "unreadable") {
    return t("runs.cannotReadRowRunRows", { atSeq: result.at_seq, runId: result.run_id, checked: result.checked, detail: result.detail });
  }
  if (result.result === "end_mismatch") {
    return t("runs.theEndDoesNotMatch", { detail: result.detail, checked: result.checked });
  }
  return t("runs.sealCannotDecideAtRow", { atSeq: result.at_seq, runId: result.run_id, checked: result.checked, detail: result.detail });
}

/** What the id says of a Run whose call another hook answered on (`ledger.rs`, #824). */
function rewriteOf(run: SealedRun): string | null {
  if (run.id.startsWith("rewritten-")) return t("runs.rewritten");
  return run.id.startsWith("as-shown-") ? t("runs.asShown") : null;
}

export function useRuns() {
  const mounted = useRef(false);
  const listGeneration = useRef(0);
  const traceGeneration = useRef(0);
  const verificationGeneration = useRef(0);
  const [filter, setFilter] = useState<RunFilter>(FIRST_PAGE);
  const [taskId, setTaskId] = useState("");
  const [specHash, setSpecHash] = useState("");
  const [runs, setRuns] = useState<SealedRun[]>([]);
  const [reading, setReading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [traceReading, setTraceReading] = useState(false);
  const [traceProblem, setTraceProblem] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyResult, setCopyResult] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [verification, setVerification] = useState<string | null>(null);

  // Selection, retry, page, filter and refresh all invalidate the same trace generation.
  // An id comparison cannot reject the first answer in an A, B, A selection sequence.
  const clearTrace = useCallback(() => {
    traceGeneration.current += 1;
    setSelectedId(null);
    setTrace(null);
    setTraceReading(false);
    setTraceProblem(null);
    setCopying(false);
    setCopyResult(null);
  }, []);

  const read = useCallback(async (next: RunFilter) => {
    const generation = ++listGeneration.current;
    clearTrace();
    setFilter(next);
    setRuns([]);
    setReading(true);
    setProblem(null);
    try {
      const rows = await runList(next);
      if (!mounted.current || generation !== listGeneration.current) return;
      setRuns(rows);
    } catch (error) {
      if (!mounted.current || generation !== listGeneration.current) return;
      setProblem(describeError(error));
    } finally {
      if (mounted.current && generation === listGeneration.current) setReading(false);
    }
  }, [clearTrace]);

  useEffect(() => {
    mounted.current = true;
    void read(FIRST_PAGE);
    return () => {
      mounted.current = false;
      listGeneration.current += 1;
      traceGeneration.current += 1;
      verificationGeneration.current += 1;
    };
  }, [read]);

  const select = useCallback(async (id: string) => {
    clearTrace();
    const generation = traceGeneration.current;
    setSelectedId(id);
    setTraceReading(true);
    try {
      const loaded = await runTrace(id);
      if (!mounted.current || generation !== traceGeneration.current) return;
      setTrace(loaded);
    } catch (error) {
      if (!mounted.current || generation !== traceGeneration.current) return;
      setTraceProblem(describeError(error));
    } finally {
      if (mounted.current && generation === traceGeneration.current) setTraceReading(false);
    }
  }, [clearTrace]);

  // A line of a commit graph or of blame asked for one Run. Read by its id, so it opens
  // whether or not the first page of the list holds it.
  const wanted = useWorkspace((s) => s.wantedRun);
  useEffect(() => {
    if (wanted === null) return;
    void select(wanted);
    useWorkspace.getState().runShown();
  }, [wanted, select]);

  // One route for both copies: the statement is the same trace in another shape (spec 023).
  const copyAs = useCallback(async (
    render: (id: string) => Promise<string>, copiedLine: string, refusedLine: string,
  ) => {
    if (!trace || copying) return;
    const generation = traceGeneration.current;
    setCopying(true);
    setCopyResult(null);
    try {
      const text = await render(trace.run.id);
      if (!mounted.current || generation !== traceGeneration.current) return;
      const copied = await copyText(text);
      if (!mounted.current || generation !== traceGeneration.current) return;
      if (copied !== undefined) setCopyResult(copied ? copiedLine : refusedLine);
    } catch (error) {
      if (!mounted.current || generation !== traceGeneration.current) return;
      setCopyResult(t("runs.theTraceCouldNotBe2", { reason: describeError(error) }));
    } finally {
      if (mounted.current && generation === traceGeneration.current) setCopying(false);
    }
  }, [trace, copying]);

  const verify = useCallback(async () => {
    const generation = ++verificationGeneration.current;
    setChecking(true);
    setVerification(null);
    try {
      const result = await ledgerVerify();
      if (!mounted.current || generation !== verificationGeneration.current) return;
      setVerification(verificationLine(result));
    } catch (error) {
      if (!mounted.current || generation !== verificationGeneration.current) return;
      setVerification(t("runs.theChainCouldNotBe", { reason: describeError(error) }));
    } finally {
      if (mounted.current && generation === verificationGeneration.current) setChecking(false);
    }
  }, []);

  // Spec 017 US4: plays the Thread's recorded events on the Graph; sends nothing anywhere.
  const replay = useWorkspace((s) => s.replayThread);

  const checkpoints = useRunCheckpoints(trace?.run.thread_id ?? null);

  return {
    replay, checkpoints,
    line: t("runs.runsRecordWhatHappenedThread"),
    taskId, specHash, setTaskId, setSpecHash, reading, problem, selectedId,
    trace, traceReading, traceProblem, copying, copyResult, checking, verification,
    rows: runs.map((run) => ({
      id: run.id, intent: run.intent, actor: actor(run), outcome: outcomeLabel(run),
      gate: GATE_LABEL[run.gate],
      // Unknown, not "no", for a gate this build cannot read.
      enforceable: run.gate === "unreadable" ? null : gateWasEnforceable(run.gate),
      started: run.started_at, duration: duration(run), task: run.task_id, role: run.role_name,
      rewrite: rewriteOf(run),
      selected: run.id === selectedId, select: () => { void select(run.id); },
    })),
    count: t("runs.rowsReadNewestFirst", { n: runs.length, runs: runs.length === PAGE_SIZE ? t("runs.thisPageReachedItsLimit") : "" }),
    hasOlder: runs.length === PAGE_SIZE,
    hasFilter: Boolean(filter.task_id || filter.spec_hash || filter.cursor),
    apply: () => { void read({ task_id: taskId.trim() || null, spec_hash: specHash.trim() || null, limit: PAGE_SIZE, cursor: null }); },
    reset: () => { setTaskId(""); setSpecHash(""); void read(FIRST_PAGE); },
    reload: () => { void read({ ...filter, cursor: null }); },
    older: () => {
      const last = runs.at(-1);
      if (last) void read({ ...filter, cursor: String(last.seq) });
    },
    retryTrace: () => { if (selectedId) void select(selectedId); },
    copy: () => { void copyAs(runTraceMarkdown, t("runs.traceCopiedAsMarkdown"), t("runs.theClipboardRefusedTheTrace")); },
    copyStatement: () => {
      void copyAs(
        runTraceStatement,
        t("runs.copiedAsAnUnsignedIn"),
        t("runs.theClipboardRefusedTheStatement"),
      );
    },
    verify: () => { void verify(); },
  };
}
