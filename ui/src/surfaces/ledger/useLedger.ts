import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type SyntheticEvent } from "react";
import { describeError, useWorkspace } from "../../lib/store";
import { paneTextRefusal, paneWriteRefusal, writeToPane } from "../../components/TerminalPane";
import { t, type StringKey } from "../../lib/strings";
import { formatClock, formatDuration } from "../../lib/time";
import { sealState } from "../../lib/seal";
import type { EmptyRoute } from "../../design/tervin/Empty";
import type { ActionProps as ButtonProps, StateWord as PillState } from "../../design/tervin/shapes";
import {
  gateWasEnforceable, ledgerRecent, ledgerVerify, outcomeLabel,
  type LedgerActor, type LedgerRow, type LedgerVerification, type SealedRun,
} from "../../lib/api";

// The host defaults to 200; naming the limit lets a full page say how far it reaches.
const LIMIT = 200;

// The wire carries runtime ids only. Known names are explicit; an unknown id stays raw.
const AGENT_NAMES: Readonly<Record<string, string>> = {
  "claude-code": "Claude Code",
  "claude-code-acp": "Claude Code (ACP)",
  codex: "Codex",
  muse: "Muse Code",
  gemini: "Gemini CLI",
  "gemini-acp": "Gemini CLI (ACP)",
  "copilot-acp": "Copilot (ACP)",
  aider: "Aider",
  opencode: "OpenCode",
  "cursor-agent": "Cursor Agent",
};

function whoRan(actor: LedgerActor): {
  name: string;
  role: string | null;
  tone: string;
  why: string;
} {
  switch (actor.kind) {
    case "human":
      return { name: t("ledger.you"), role: null, tone: "", why: t("ledger.actor.you") };
    case "agent":
      return {
        name: AGENT_NAMES[actor.runtime_id] ?? actor.runtime_id,
        role: "agent",
        tone: "tone-ink2",
        why: t("ledger.actor.agent", { id: actor.runtime_id }),
      };
    case "trigger":
      return {
        name: actor.name,
        role: "trigger",
        tone: "tone-ink2",
        why: t("ledger.actor.trigger", { name: actor.name }),
      };
    case "external":
      return {
        name: actor.tool,
        role: "outside",
        tone: "tone-ink2",
        why: t("ledger.actor.external", { tool: actor.tool }),
      };
    case "sidecar":
      return {
        name: actor.name,
        role: "sidecar",
        tone: "tone-ink2",
        why: t("ledger.actor.sidecar", { name: actor.name }),
      };
    case "extension":
      return { name: actor.id, role: "extension", tone: "tone-ink2", why: t("ledger.actor.extension", { id: actor.id }) };
    case "unresolved":
      return { name: t("ledger.notKnown"), role: null, tone: "tone-ink2", why: t("ledger.actor.unresolved") };
    case "unreadable":
      return { name: t("ledger.unreadable"), role: null, tone: "tone-amber", why: t("ledger.actor.unreadable") };
  }
}

const GATE_WORD: Readonly<Record<string, StringKey>> = {
  enforced_allow: "decisions.gate.enforced_allow",
  enforced_deny: "decisions.gate.enforced_deny",
  enforced_unanswered: "decisions.gate.enforced_unanswered",
  observed: "decisions.gate.observed",
  ungated: "decisions.gate.ungated",
  unreadable: "decisions.gate.unreadable",
};

// Ungated is no question; observed is a question Tervin could not enforce. The word names
// the gate, and the tone only repeats it.
function stoppable(run: SealedRun): { word: string; gate: SealedRun["gate"]; tone: string; why: string } {
  // A gate from a host newer than this build keeps the host's own word rather than a guess.
  const key = GATE_WORD[run.gate];
  const word = key ? t(key) : run.gate;
  if (gateWasEnforceable(run.gate)) {
    return { word, gate: run.gate, tone: "tone-green", why: t("ledger.gate.held") };
  }
  if (run.gate === "observed") {
    return { word, gate: run.gate, tone: "tone-amber", why: t("ledger.gate.observed") };
  }
  if (run.gate === "unreadable") {
    return { word, gate: run.gate, tone: "tone-amber", why: t("ledger.gate.unreadable") };
  }
  return { word, gate: run.gate, tone: "tone-muted", why: t("ledger.gate.ungated") };
}

// A refusal or invalid pair is not a measured duration of work.
function duration(run: SealedRun): string | null {
  if (run.outcome === "refused" || run.outcome === "unobserved" || run.outcome === "unreadable") return null;
  const ms = Date.parse(run.ended_at) - Date.parse(run.started_at);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return formatDuration(ms);
}

// An unseen end is neither failure nor success, and a refusal names no decision maker.
function happened(run: SealedRun): { word: string; tone: string } {
  switch (run.outcome) {
    case "ok":
      return run.exit_code !== null
        ? { word: t("ledger.exit", { exitCode: run.exit_code }), tone: "" }
        : { word: t("ledger.endedNoExitStatus"), tone: "tone-muted" };
    case "failed":
      return run.exit_code !== null
        ? { word: t("ledger.exit", { exitCode: run.exit_code }), tone: "tone-amber" }
        : { word: t("ledger.failedNoExitStatus"), tone: "tone-amber" };
    case "interrupted":
      return { word: t("ledger.stoppedPartway"), tone: "tone-amber" };
    case "unobserved":
      return { word: t("ledger.noResultReported"), tone: "tone-muted" };
    case "refused":
      return { word: t("ledger.stoppedBeforeItRan"), tone: "tone-amber" };
    case "unreadable":
      return { word: t("ledger.anEndingThisBuildCannot"), tone: "tone-amber" };
  }
}

// The detail of circuit-breaker's own refusal starts with its name already.
function refusal(run: LedgerRow): { text: string; why: string } | null {
  if (!run.refusal) return null;
  const { by, detail } = run.refusal;
  return {
    text: t("ledger.row.refusal", {
      by: by === "tervin" ? t("ledger.tervin") : by,
      detail: detail.startsWith(`${by}: `) ? detail.slice(by.length + 2) : detail,
    }),
    why: t("ledger.row.refusal.why"),
  };
}

// Older rows need a date; every valid stamp remains available in full.
function when(at: string, now: Date): { short: string; full: string } {
  const parsed = new Date(at);
  if (Number.isNaN(parsed.getTime())) {
    return { short: "unknown", full: t("ledger.when.unrecorded") };
  }
  const short =
    parsed.toDateString() === now.toDateString()
      ? formatClock(at)
      : parsed.toLocaleDateString([], { day: "numeric", month: "short" });
  return { short, full: parsed.toLocaleString() };
}

type FilterId = "all" | "you" | "agents" | "not-you" | "couldnt-stop" | "stopped" | "failed";

// Could not stop excludes ungated; stopped includes both refusals and interruptions.
const FILTERS: readonly {
  id: FilterId;
  label: string;
  why?: string;
  keeps: (run: SealedRun) => boolean;
}[] = [
  { id: "all", get label() { return t("ledger.all"); }, keeps: () => true },
  { id: "you", get label() { return t("ledger.you"); }, keeps: (r) => r.actor.kind === "human" },
  { id: "agents", get label() { return t("ledger.agents"); }, keeps: (r) => r.actor.kind === "agent" },
  {
    id: "not-you",
    get label() { return t("ledger.notYou"); },
    get why() { return t("ledger.filter.notYou"); },
    // An unreadable or unresolved actor is not known to be someone else.
    keeps: (r) => !["human", "unreadable", "unresolved"].includes(r.actor.kind),
  },
  {
    id: "couldnt-stop",
    get label() { return t("ledger.couldntStop"); },
    get why() { return t("ledger.filter.couldntStop"); },
    keeps: (r) => r.gate === "observed",
  },
  {
    id: "stopped",
    get label() { return t("ledger.stopped"); },
    get why() { return t("ledger.filter.stopped"); },
    keeps: (r) => r.outcome === "refused" || r.outcome === "interrupted",
  },
  { id: "failed", get label() { return t("ledger.failed"); }, keeps: (r) => r.outcome === "failed" },
];

// Completed rows never borrow a live pill state merely to obtain its colour.
function outcomeState(run: SealedRun): PillState {
  if (run.outcome === "unobserved" || run.outcome === "unreadable" || (run.outcome === "ok" && run.exit_code === null)) return "held";
  if (run.outcome === "ok") return "done";
  if (run.outcome === "failed") return "failed";
  return "clarifying";
}

function countLine(shown: number, loaded: number): string {
  return loaded >= LIMIT
    ? t("ledger.count.paged", { shown, loaded, limit: LIMIT })
    : t("ledger.count", { shown, loaded });
}

// The nested Thread control must not also activate its containing row, by mouse or key.
function stopRowAction(event: SyntheticEvent): void {
  event.stopPropagation();
}

export function useLedger() {
  const tabs = useWorkspace((s) => s.tabs);
  const activeTabId = useWorkspace((s) => s.activeTabId);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const setSurface = useWorkspace((s) => s.setSurface);
  const revealThread = useWorkspace((s) => s.revealThread);
  const [runs, setRuns] = useState<LedgerRow[] | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [checked, setChecked] = useState<LedgerVerification | null>(null);
  const [checking, setChecking] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");

  useEffect(() => {
    let live = true;
    void ledgerRecent(LIMIT).then(
      (rows) => live && setRuns(rows),
      // invoke can reject with a structured CommandError; String would hide its reason.
      (error: unknown) => live && setUnread(describeError(error)),
    );
    return () => { live = false; };
  }, []);

  const check = useCallback(() => {
    setChecking(true);
    void ledgerVerify().then(
      (result) => { setChecked(result); setChecking(false); },
      (error: unknown) => { setUnread(describeError(error)); setChecking(false); },
    );
  }, []);

  const shown = useMemo(() => {
    const keeps = FILTERS.find((f) => f.id === filter)!.keeps;
    const needle = query.trim().toLowerCase();
    // These are the three searchable fields the row actually carries and draws.
    return (runs ?? []).filter((run) => keeps(run) &&
      `${run.intent} ${whoRan(run.actor).name} ${run.cwd}`.toLowerCase().includes(needle));
  }, [runs, filter, query]);

  const fill = useCallback((run: SealedRun) => {
    const paneId = tabs.find((tab) => tab.id === activeTabId)?.activePaneId ?? null;
    const wrote = paneId ? writeToPane(paneId, run.intent) : null;
    if (wrote !== "written") {
      pushNotice(
        wrote === null
          ? t("ledger.fill.noPane")
          : paneWriteRefusal(wrote, t("ledger.fill.noShell")),
      );
      return;
    }
    // The reader must see the prompt they are being asked to inspect before Return.
    setSurface("terminal");
  }, [tabs, activeTabId, pushNotice, setSurface]);

  const followToThread = useCallback((run: SealedRun) => {
    if (!run.thread_id) return;
    void revealThread(run.thread_id, t("ledger.back")).then((reached) => {
      if (!reached) pushNotice(t("ledger.thread.gone"));
    });
  }, [revealThread, pushNotice]);

  const clear = useCallback(() => { setQuery(""); setFilter("all"); }, []);
  const now = new Date();
  const seal = sealState(checked, checking);
  // `unsealable` takes "held" beside an unchecked seal rather than "clarifying" beside a
  // broken one: nothing was observed to be wrong with the row, and nothing can be said
  // about it either.
  const sealPill: PillState = checking ? "running" : checked?.result === "intact" ? "done"
    : checked?.result === "broken" || checked?.result === "end_mismatch" ? "clarifying" : "held";
  const checkButton: ButtonProps = {
    variant: "ghost", onClick: check, testId: "ledger-check",
    children: checking ? t("ledger.seal.checking") : t("ledger.seal.check"),
    ...(checking ? { disabled: true, disabledReason: seal.why } : { disabled: false }),
  };
  const exportButton: ButtonProps = {
    variant: "ghost", onClick: () => {}, testId: "ledger-export",
    children: t("ledger.seal.export"), disabled: true,
    disabledReason: t("ledger.seal.exportRefused"),
  };
  const emptyRoute: EmptyRoute = {
    kind: "chord", action: "tab.new", otherwise: t("ledger.newTabInTheCommand"),
    does: t("ledger.opensAShellCommandsAnd"),
  };
  const noMatchRoute: EmptyRoute = {
    kind: "control", label: t("ledger.nomatch.clear"), onPress: clear,
  };
  const result = checked === null ? null : checked.result === "intact" ? {
    testId: "ledger-intact", className: "meta tone-green",
    text: checked.checked === 0 ? t("ledger.intact.empty") : [
      t("ledger.intact.walked", { n: checked.checked }),
      ...(checked.head ? [t("ledger.intact.head", { seq: checked.head.seq, hash: checked.head.hash.slice(0, 7) })] : []),
    ].join(" "),
  } : checked.result === "end_mismatch" ? {
    testId: "ledger-end-mismatch", className: "meta tone-amber",
    text: checked.checked === 0 ? t("ledger.endMismatch.empty", { detail: checked.detail })
      : t("ledger.endMismatch", { detail: checked.detail, n: checked.checked }),
  } : checked.result === "unreadable" ? {
    testId: "ledger-unreadable", className: "meta tone-amber",
    text: t("ledger.unreadable", { seq: checked.at_seq, detail: checked.detail, n: checked.checked }),
  } : checked.result === "unsealable" ? {
    testId: "ledger-unsealable", className: "meta tone-amber",
    text: t("ledger.unsealable", { seq: checked.at_seq, detail: checked.detail, n: checked.checked }),
  } : {
    testId: "ledger-broken", className: "meta tone-amber",
    text: t("ledger.broken", { seq: checked.at_seq, detail: checked.detail, n: checked.checked }),
  };

  return {
    line: t("ledger.oneCommandOrOneAgent"),
    caveat: t("ledger.tamperEvidentNotSignedAnything"),
    unread: unread ? t("ledger.unread", { detail: unread }) : null,
    reading: runs === null && !unread ? t("ledger.reading") : null,
    seal: { ...seal, className: `mono ${seal.tone}`, pill: sealPill },
    checkButton, exportButton, result,
    controlsLabel: t("ledger.controls.label"), searchLabel: t("ledger.search.label"),
    searchPlaceholder: t("ledger.search.placeholder"), query,
    onQueryChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
    filters: FILTERS.map((f) => ({
      id: f.id, label: f.label, why: f.why, selected: f.id === filter,
      onPress: () => setFilter(f.id),
    })),
    count: runs === null ? null : countLine(shown.length, runs.length),
    empty: runs?.length === 0, emptyRoute,
    noMatch: runs !== null && runs.length > 0 && shown.length === 0,
    noMatchLead: t("ledger.nomatch.lead"),
    noMatchWay: t("ledger.nomatch.way", { n: runs?.length ?? 0 }), noMatchRoute,
    hasRuns: runs !== null && runs.length > 0,
    columns: [t("ledger.who"), t("ledger.whatTheyRan"), t("ledger.when"), t("ledger.duration"), t("ledger.whatHappened"), t("ledger.gate")],
    tableLabel: t("ledger.ledgerRuns"), stoppableWhy: t("ledger.column.stoppable"),
    stopRowAction,
    rows: shown.map((run) => {
      const who = whoRan(run.actor);
      const end = happened(run);
      const took = duration(run);
      // Offered exactly when the write would take it: a multiline prompt must never become
      // shell accept-line bytes, nor a control character a key, and the rule is the pane's.
      const typeable = run.intent.trim() !== "" && paneTextRefusal(run.intent) === null
        // The words after a replaced command are Tervin's, and nobody's to run (#824).
        && !run.intent.includes(" (as the agent asked for it; another hook ");
      return {
        id: run.id, who: { ...who, className: `truncate ${who.tone}` },
        intent: run.intent, refusal: refusal(run), rewritten: run.rewritten ?? null,
        seal: { short: run.hash.slice(0, 7), why: t("ledger.row.seal", { seq: run.seq, hash: run.hash }) },
        intentWhy: t("ledger.in", { intent: run.intent, cwd: run.cwd, run: run.worktree ? t("ledger.itsOwnCopyOfThe") : "" }),
        onSelect: typeable ? () => fill(run) : undefined,
        does: typeable ? t("ledger.row.does") : undefined,
        gate: stoppable(run), at: when(run.started_at, now), duration: took,
        end: { ...end, state: outcomeState(run), why: [outcomeLabel(run), took].filter(Boolean).join(" · ") },
        threadButton: run.thread_id ? {
          variant: "ghost", onClick: () => followToThread(run),
          testId: "ledger-open-thread", title: t("ledger.thread.why"), children: t("ledger.thread.open"),
        } satisfies ButtonProps : null,
      };
    }),
  };
}
