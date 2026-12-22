import { useCallback, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { lastMessage } from "../agents/useAgents";
import { formatClock } from "../../lib/time";
import { phaseWords } from "../agents/usePhases";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";

/** `reported`: whether `cb` was given the agent's last message. */
type Open = Extract<api.BreakerReading, { kind: "open" }> & { reported: boolean; at: string };

/** circuit-breaker's eight gates, in its order: one it holds no result for is a row too. */
const GATES = ["reproduction", "equivalence", "unit", "integration", "ui", "performance", "memory", "review"];

/**
 * What `cb check-stop` says, from its exit and its line together: exit 0 is also an unknown the
 * report states, and a session that changed nothing, and neither is a verification.
 */
export function stopWords({ check_stop: stop, check_stop_problem, status, reported }: Omit<Open, "at">): string {
  if (!stop) return `not read: ${check_stop_problem ?? "`cb check-stop` gave no answer"}`;
  const unknown = Object.entries(status.verification?.gates ?? {})
    .filter(([, gate]) => gate.result === "unknown").map(([id]) => id).join(", ");
  const honest = `honestly unverified${unknown && `: ${unknown}`}`;
  if (stop.exit === 2) return `unsupported: ${stop.missing[0] ?? stop.line}`;
  if (stop.exit === 3) return `${honest}; ${reported ? "the report does not say so yet" : "no report of the agent's was read"}`;
  if (stop.line === "unverified, and the report says so") return `${honest}, and the report says so`;
  return stop.line;
}

/**
 * circuit-breaker's session in the checkout on screen, and what a Verdict on it reads of it.
 * `loadedAt` moves whenever Review reads its diff again: a tree that changed is a new question.
 *
 * A copy with nothing uncommitted has no change set to choose, and the session in it still holds
 * an agent, so each such copy is offered by name and drawn in the place of the one on screen.
 */
export function useBreakerSession(shown: string, loadedAt: number) {
  const project = useWorkspace((s) => s.environment?.project_root ?? "");
  const threads = useWorkspace((s) => s.threads);
  const [chosen, setChosen] = useState<{ over: string; root: string } | null>(null);
  const over = `${project}\u0000${shown}`;
  const root = chosen?.over === over ? chosen.root : shown;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const phases = useHostRead(useCallback(() => api.circuitBreakerPhases(), [loadedAt]));
  const here = useWorkspace((s) => `${s.projectSwitches}\u0000${s.environment?.project_root ?? ""}\u0000${root}`);
  const read = useHostRead(useCallback(() => {
    const { threads, environment } = useWorkspace.getState();
    const inside = Object.values(threads).filter((thread) =>
      (thread.placement?.kind === "isolated" ? thread.placement.worktree.path : thread.info?.metadata?.cwd)
        === (root || environment?.project_root));
    // Of two agents in one checkout, which one's report the session is about is not known.
    const message = inside.length === 1 ? lastMessage(inside[0]!) : null;
    return api.circuitBreakerSession(project, root || null, message)
      .then((reading) => ({ ...reading, reported: message !== null, at: new Date().toISOString() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, root, loadedAt]));
  const open = read.value?.kind === "open" ? read.value : null;
  const elsewhere = (phases.value ?? []).flatMap((phase) => {
    const thread = threads[phase.thread_id];
    const copy = thread?.placement?.kind === "isolated" ? thread.placement.worktree : null;
    const ours = copy && (project === copy.repo || project.startsWith(`${copy.repo}/`));
    return ours && copy.path !== root
      ? [{ label: `Show the session of ${thread!.title}`, onPress: () => setChosen({ over, root: copy.path }) }] : [];
  });
  return {
    ...read, here, project, root, elsewhere,
    place: root === shown ? null : {
      text: `The session in ${root}, which has nothing uncommitted to review.`,
      back: { label: "Back to the checkout on screen", onPress: () => setChosen(null) },
    },
    note: root !== shown ? null : open && `circuit-breaker, ${open.status.state}: ${stopWords(open)}.`,
  };
}

/**
 * The Circuit breaker section, and the three things only a person tells the session. Mounted per
 * checkout: a confirmation asked about one must never be answered about another.
 */
export function useBreaker(read: ReturnType<typeof useBreakerSession>) {
  const { project, root } = read;
  const presses = usePresses(read.again);
  const tell = (verb: "acknowledge" | "interrupt" | "end", hypothesis: string | null = null) =>
    api.circuitBreakerVerb(project, root || null, verb, hypothesis);

  const reading = read.value;
  const open = reading?.kind === "open" ? reading : null;
  const status = open?.status;
  const measured = status?.verification?.diffHash;
  const words = open ? stopWords(open) : null;
  const tag = (seen: string | undefined, by?: string) =>
    seen ? `observed in Block ${seen}`
      : by === "person" ? "recorded by circuit-breaker as a person's" : "reported by the agent";
  return {
    busy: presses.busy,
    done: presses.done,
    problem: presses.problem
      ?? (read.problem ? `circuit-breaker's session could not be read: ${read.problem}` : null)
      ?? (reading?.kind === "unread"
        ? `A circuit-breaker session is open here and could not be read: ${reading.reason}` : null),
    place: read.place,
    elsewhere: read.elsewhere,
    absent: reading?.kind === "none" ? "No circuit-breaker session in this worktree." : null,
    header: !status ? null
      : `${phaseWords(status.state, status.since)}${open?.version ? ` ${open.version}` : ""}. `
        + (measured ? `Verification at ${measured}, tree at ${status.treeNow ?? "a state git could not name"}.` : "No verification is recorded.")
        + ` Read at ${formatClock(open!.at)}.`,
    stale: measured && status?.treeNow && measured !== status.treeNow
      ? `Stale: verification at ${measured}, tree at ${status.treeNow}.` : null,
    stop: words && `cb check-stop: ${words}.`,
    hypotheses: (status?.hypotheses ?? []).map((h) => ({
      key: h.id,
      text: [
        `${h.id}: ${h.claim}`,
        `blames ${h.blames ?? "nothing named"}`,
        h.cites ? `cites ${h.cites}` : h.undocumented ? `undocumented: ${h.undocumented}` : "cites nothing",
        h.status,
        h.verdict && `verdict ${h.verdict.verdict}`,
        !!h.acknowledged && "acknowledged by a person",
      ].filter(Boolean).join("; "),
      tag: tag(undefined),
      // What `cb` takes one for: a claim that blames something else and cites nothing.
      acknowledge: h.blames !== "self" && !h.cites && !h.acknowledged
        ? { label: `Acknowledge ${h.id}`, onPress: () => void presses.act(() => tell("acknowledge", h.id)), confirm: null } : null,
    })),
    experiments: (status?.experiments ?? []).map((e) => ({
      key: e.id,
      text: `${e.id}${e.hypothesis ? ` for ${e.hypothesis}` : ""}: ${e.command}; exit ${e.exit}; ${e.classification ?? "not classified"}`,
      tag: tag(open!.experiments_seen[e.id]),
    })),
    gates: !status ? [] : GATES.map((id) => {
      const gate = status.verification?.gates?.[id];
      return {
        key: id,
        text: `${id}: ${gate ? `${gate.result}; ${gate.evidence ?? "no evidence given"}` : "not recorded"}`,
        tag: gate ? tag(open!.gates_seen[id], gate.by) : null,
      };
    }),
    actions: !open ? [] : [
      { label: "Interrupt", onPress: () => void presses.act(() => tell("interrupt")), confirm: null },
      presses.asks("end", "End",
        "End closes this session, and circuit-breaker stops holding agents here to a phase.", () => tell("end")),
    ],
  };
}
