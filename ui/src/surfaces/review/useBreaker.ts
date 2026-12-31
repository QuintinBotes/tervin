import { useCallback, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { lastMessage } from "../agents/useAgents";
import { formatClock } from "../../lib/time";
import { phaseWords } from "../agents/usePhases";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";
import { t } from "../../lib/strings";

/** circuit-breaker's eight gates, in its order: one it holds no result for is a row too. */
const GATES = ["reproduction", "equivalence", "unit", "integration", "ui", "performance", "memory", "review"];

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
      .then((reading) => ({ ...reading, at: new Date().toISOString() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, root, loadedAt]));
  const open = read.value?.kind === "open" ? read.value : null;
  const elsewhere = (phases.value ?? []).flatMap((phase) => {
    const thread = threads[phase.thread_id];
    const copy = thread?.placement?.kind === "isolated" ? thread.placement.worktree : null;
    const ours = copy && (project === copy.repo || project.startsWith(`${copy.repo}/`));
    return ours && copy.path !== root
      ? [{ label: t("breaker.showTheSessionOf", { title: thread!.title }), onPress: () => setChosen({ over, root: copy.path }) }] : [];
  });
  return {
    ...read, here, project, root, elsewhere,
    place: root === shown ? null : {
      text: t("breaker.theSessionInWhichHas", { root }),
      back: { label: t("breaker.backToTheCheckoutOn"), onPress: () => setChosen(null) },
    },
    note: root !== shown ? null : open && t("breaker.circuitBreaker", { state: open.status.state, words: open.words }),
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
  const tag = (seen: string | undefined, by?: string) =>
    seen ? t("breaker.observedInBlock", { seen })
      : by === "person" ? t("breaker.recordedByCircuitBreakerAs") : t("breaker.reportedByTheAgent");
  return {
    busy: presses.busy,
    done: presses.done,
    problem: presses.problem
      ?? (read.problem ? t("breaker.circuitBreakersSessionCouldNot", { problem: read.problem }) : null)
      ?? (reading?.kind === "unread"
        ? t("breaker.aCircuitBreakerSessionIs", { reason: reading.reason }) : null),
    place: read.place,
    elsewhere: read.elsewhere,
    absent: reading?.kind === "none" ? t("breaker.noCircuitBreakerSessionIn") : null,
    header: !status ? null
      : `${phaseWords(status.state, status.since)}${open?.version ? ` ${open.version}` : ""}. `
        + (measured ? t("breaker.verificationAtTreeAt", { measured, treeNow: status.treeNow ?? t("breaker.aStateGitCouldNot") }) : t("breaker.noVerificationIsRecorded"))
        + ` ${t("breaker.readAt", { at: formatClock(open!.at) })}`,
    stale: measured && status?.treeNow && measured !== status.treeNow
      ? t("breaker.staleVerificationAtTreeAt", { measured, treeNow: status.treeNow }) : null,
    stop: open && t("breaker.cbCheckStop", { words: open.words }),
    hypotheses: (status?.hypotheses ?? []).map((h) => ({
      key: h.id,
      text: [
        `${h.id}: ${h.claim}`,
        t("breaker.blames", { blames: h.blames ?? t("breaker.nothingNamed") }),
        h.cites ? t("breaker.cites", { cites: h.cites }) : h.undocumented ? t("breaker.undocumented", { what: h.undocumented }) : t("breaker.citesNothing"),
        h.status,
        h.verdict && t("breaker.verdict", { verdict: h.verdict.verdict }),
        !!h.acknowledged && t("breaker.acknowledged"),
      ].filter(Boolean).join("; "),
      // The claim is the agent's; `cb` alone writes the acknowledgement and names nobody in it.
      tag: h.acknowledged ? t("breaker.claimReportedByTheAgent") : tag(undefined),
      // What `cb` takes one for: a claim that blames something else and cites nothing.
      acknowledge: h.blames !== "self" && !h.cites && !h.acknowledged
        ? { label: t("breaker.acknowledge", { id: h.id }), onPress: () => void presses.act(() => tell("acknowledge", h.id)), confirm: null } : null,
    })),
    experiments: (status?.experiments ?? []).map((e) => ({
      key: e.id,
      text: t("breaker.exit", { id: e.id, hypothesis: e.hypothesis ? ` ${t("breaker.for", { hypothesis: e.hypothesis })}` : "", command: e.command, exit: e.exit, classification: e.classification ?? t("breaker.notClassified") }),
      tag: tag(open!.experiments_seen[e.id]),
    })),
    gates: !status ? [] : GATES.map((id) => {
      const gate = status.verification?.gates?.[id];
      return {
        key: id,
        text: `${id}: ${gate ? `${gate.result}; ${gate.evidence ?? t("breaker.noEvidenceGiven")}` : t("breaker.notRecorded")}`,
        tag: gate ? tag(open!.gates_seen[id], gate.by) : null,
      };
    }),
    actions: !open ? [] : [
      { label: t("breaker.interrupt"), onPress: () => void presses.act(() => tell("interrupt")), confirm: null },
      presses.asks("end", t("breaker.end"),
        t("breaker.endClosesThisSessionAnd"), () => tell("end")),
    ],
  };
}
