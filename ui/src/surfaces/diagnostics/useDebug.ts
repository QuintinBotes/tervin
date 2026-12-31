import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import {
  filterLines, hiddenCount, sourcesPresent, MAX_LOG_LINES, NO_LOG_FILTER,
  type LogFilter, type LogLine, type LogSource,
} from "../../lib/logfeed";
import { atLiveEnd, describeBehind } from "../../lib/viewport";
import { describeError, inspectorVisible, useWorkspace, type BlockDiagnostics } from "../../lib/store";
import { progressLabel, progressTitle } from "../../components/BlocksPanel";
import { timeOf } from "../../lib/time";
import { useMasked } from "../../lib/cover";
import { t, type StringKey } from "../../lib/strings";
import type { EmptyProps } from "../../design/tervin/Empty";
import type { StateWord as PillState } from "../../design/tervin/shapes";

// The parser's vocabulary, worst first; a filter matches one member exactly.
const SEVERITIES: readonly api.Severity[] = ["error", "warning", "info", "hint"];
const SOURCE_LABEL: Record<LogSource, string> = {
  get thread() { return t("debug.source.thread"); }, get adapter() { return t("debug.source.adapter"); }, get pty() { return t("debug.source.pty"); },
};
const SOURCE_HINT: Record<LogSource, string> = {
  get thread() { return t("debug.source.thread.hint"); },
  get adapter() { return t("debug.source.adapter.hint"); },
  get pty() { return t("debug.source.pty.hint"); },
};

/**
 * History waits 140ms too, so the two filters feel the same. Here the wait avoids
 * laying out up to MAX_LOG_LINES rows for every unfinished prefix. Only the list waits;
 * the field keeps every keystroke. Exported so tests advance the clock this hook uses.
 */
export const TEXT_FILTER_WAIT_MS = 140;
// Match the listing's existing 200-command window; the body read is bounded separately
// by the store's MAX_DIAGNOSTIC_BLOCKS and only asks for summaries reporting diagnostics.
const DOCK_BLOCKS = 200;
// Eight five-digit ports fit beside the scope; History retains the output beyond this cut.
const LISTED_PORTS = 8;

// A recorded warning is amber without motion. `waiting` would claim it is live.
const SEVERITY_PILL: Record<api.Severity, PillState> = {
  error: "failed", warning: "clarifying", info: "draft", hint: "draft",
};

/** Info is a parser class, including notes and unknown words, and takes no plural. */
export const SEVERITY_COUNT_WORD: Record<api.Severity, { counted: StringKey; noun: StringKey }> = {
  error: { counted: "count.errors", noun: "debug.dock.group.errors" },
  warning: { counted: "count.warnings", noun: "debug.dock.group.warnings" },
  info: { counted: "count.info", noun: "debug.dock.group.info" },
  hint: { counted: "count.hints", noun: "debug.dock.group.hints" },
};

// No path is a different observation from a path the parser has not seen on disk.
export const ROUTE_WORD = {
  get opens() { return t("debug.opensInReview"); }, get dead() { return t("debug.noRoute"); }, get nowhere() { return t("debug.noPathReported"); },
} as const;

/** Only Thread lines carry a kind; the other sources retain their subject in the message. */
export function nameAndMessage(line: LogLine): { name: string; message: string } {
  if (line.source !== "thread") return { name: line.source, message: line.text };
  const at = line.text.indexOf(": ");
  return at < 0
    ? { name: line.text, message: "" }
    : { name: line.text.slice(0, at), message: line.text.slice(at + 2) };
}

export interface DockRow {
  key: string;
  block: BlockDiagnostics;
  diagnostic: api.ParsedDiagnostic;
  // False never claims absence: the path may have been beyond the parser's check bound.
  onDisk: boolean;
}

/** Listing order is newest Block first; cache entries outside that scope are not rows. */
export function dockRows(blocks: api.BlockSummary[], read: Record<string, BlockDiagnostics>): DockRow[] {
  return blocks.flatMap((summary) => {
    const block = read[summary.id];
    return block ? block.diagnostics.map((diagnostic, at) => ({
      key: `${block.blockId}-${at}`, block, diagnostic,
      onDisk: diagnostic.path !== null && block.onDisk.includes(diagnostic.path),
    })) : [];
  });
}

/** A database may outlive this build's vocabulary. Keep unknown severities, after known ones. */
export function severityRank(severity: api.Severity): number {
  const at = SEVERITIES.indexOf(severity);
  return at < 0 ? SEVERITIES.length : at;
}

export function dockGroups(rows: DockRow[]): { severity: api.Severity; rows: DockRow[] }[] {
  const present = [...new Set(rows.map((row) => row.diagnostic.severity))]
    .sort((a, b) => severityRank(a) - severityRank(b));
  return present.map((severity) => ({ severity, rows: rows.filter((row) => row.diagnostic.severity === severity) }));
}

/** A cut must be stated; an uncapped read does not repeat its denominator. */
export function describeScope(read: number, reporting: number): string {
  return read < reporting
    ? t("debug.dock.scope.capped", { n: read, reporting })
    : t("debug.dock.scope", { n: read });
}

export function useDebug() {
  const s = useWorkspace();
  const [filter, setFilter] = useState<LogFilter>(NO_LOG_FILTER);
  const [typed, setTyped] = useState("");
  const scroller = useRef<HTMLDivElement | null>(null);
  // The pre-layout position decides whether an arrival follows, rather than the new frame.
  const pinned = useRef(true);
  const [behind, setBehind] = useState(0);
  // Ring length stops moving at saturation. The append clock still observes arrivals.
  const drawnAppended = useRef(0);
  const [selected, setSelected] = useState<string | null>(null);
  // Undefined keeps the highest present severity as a derived default until a press.
  const [opened, setOpened] = useState<api.Severity | null | undefined>(undefined);
  const [reading, setReading] = useState(false);
  const [blocks, setBlocks] = useState<api.BlockSummary[]>([]);
  const [queryProblem, setQueryProblem] = useState<string | null>(null);

  const lines = s.logLines;
  const kept = filterLines(lines, filter);
  const sources = sourcesPresent(lines);
  const sourceKey = sources.join(" ");
  const hidden = hiddenCount(lines, kept);

  useEffect(() => {
    const handle = setTimeout(() => {
      setFilter((current) => current.text === typed ? current : { ...current, text: typed });
    }, TEXT_FILTER_WAIT_MS);
    return () => clearTimeout(handle);
  }, [typed]);

  // Eviction can remove the selected source and its chip; drop the now-invisible filter.
  useEffect(() => {
    setFilter((current) => current.source && !sourceKey.split(" ").includes(current.source)
      ? { ...current, source: null } : current);
  }, [sourceKey]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const since = s.logAppended - drawnAppended.current;
    drawnAppended.current = s.logAppended;
    // Count only retained arrivals matching the filter, never an inferred total behind it.
    const arrived = since <= 0 ? 0
      : filterLines(lines.slice(Math.max(0, lines.length - since)), filter).length;
    if (pinned.current) {
      el.scrollTop = el.scrollHeight;
      setBehind(0);
    } else if (arrived > 0) setBehind((count) => count + arrived);
    // A changed filter replaces the list without appending. Follow only if already pinned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.logAppended, kept.length]);

  useEffect(() => { setBehind(0); }, [filter.severity, filter.source, filter.text]);

  useEffect(() => {
    let live = true;
    const read = () => {
      // History owns s.blocks and its filter. Debug must ask for its own scope.
      void api.blocksQuery({ limit: DOCK_BLOCKS }).then((rows) => {
        if (!live) return;
        setBlocks(rows);
        setQueryProblem(null);
      }).catch((error) => {
        if (live) setQueryProblem(describeError(error));
      });
    };
    read();
    const off = api.on("block://finished", read);
    return () => { live = false; void off.then((stop) => stop()); };
  }, []);

  const masked = useMasked();
  const reporting = blocks.filter((block) => block.error_count + block.warning_count > 0);
  const reportKey = reporting.map((block) => block.id).join(" ");
  useEffect(() => {
    let live = true;
    setReading(true);
    // Cache by finished Block id, but pass this dock's scope rather than History's listing.
    void useWorkspace.getState().readBlockDiagnostics(reporting).finally(() => {
      if (live) setReading(false);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportKey]);

  function resetFilters(): void { setFilter(NO_LOG_FILTER); setTyped(""); }
  function onScroll(): void {
    const el = scroller.current;
    if (!el) return;
    pinned.current = atLiveEnd(el.scrollTop, el.scrollHeight, el.clientHeight);
    if (pinned.current) setBehind(0);
  }
  function jumpToBottom(): void {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    pinned.current = true;
    setBehind(0);
  }
  function select(row: DockRow): void {
    setSelected(row.key);
    if (!inspectorVisible(s)) return;
    if (row.block.threadId === null || !s.threads[row.block.threadId]) return;
    s.setActiveThread(row.block.threadId);
  }
  function diagnosticView(row: DockRow) {
    const d = row.diagnostic;
    const at = d.line === null ? "" : d.column === null ? `:${d.line}` : `:${d.line}:${d.column}`;
    const where = d.path === null ? "" : `${d.path}${at}`;
    const route = d.path === null ? "nowhere" : row.onDisk ? "opens" : "dead";
    const noRoute = t("debug.diagnostic.noRoute", { where });
    return {
      key: row.key, path: d.path, at, message: masked(d.message), source: d.source,
      selected: selected === row.key, onDisk: row.onDisk,
      title: t("debug.diagnostic.from", { message: masked(d.message), command: masked(row.block.command) }),
      pathTitle: row.onDisk
        ? t("debug.diagnostic.open", { path: d.path!, line: d.line ?? t("debug.numbers") }) : noRoute,
      noRoute, routeWord: ROUTE_WORD[route],
      routeTitle: t(route === "opens" ? "debug.diagnostic.route.opens"
        : route === "dead" ? "debug.diagnostic.route.dead" : "debug.diagnostic.route.none"),
      onSelect: () => select(row),
      onOpen: () => {
        if (!row.onDisk || d.path === null) return;
        select(row);
        s.setReviewFile(d.path);
        s.setSurface("review");
      },
    };
  }

  const rows = dockRows(blocks, s.blockDiagnostics);
  const groups = dockGroups(rows);
  const open = opened === undefined ? (groups[0]?.severity ?? null) : opened;
  const read = reporting.filter((block) => block.id in s.blockDiagnostics).length;
  const ports = [...new Set(blocks.flatMap((block) => block.ports))].sort((a, b) => a - b);
  const behindWord = describeBehind(behind);
  const showReading = rows.length === 0 && reading && reporting.length > 0;
  const showQueryProblem = rows.length === 0 && !showReading && queryProblem !== null;
  const showUnread = rows.length === 0 && !showReading && !showQueryProblem && reporting.length > 0 && read === 0;
  const returnToTerminal = () => s.setSurface("terminal");

  const empty: Record<"feed" | "noMatch" | "dock" | "query" | "unread", EmptyProps> = {
    feed: {
      absent: t("debug.noLogLinesYet"),
      route: { kind: "chord", action: "thread.new", otherwise: t("debug.newThreadInTheCommand"),
        does: t("debug.startsAThreadWhoseEvents") },
    },
    noMatch: {
      absent: t("debug.noLineMatchesThisFilter"),
      children: t("debug.severityAndSourceMatchExactly"),
      route: { kind: "control", label: t("debug.all"), onPress: resetFilters },
    },
    dock: {
      absent: t("debug.noCommandInThisList"),
      route: { kind: "chord", action: "surface.terminal", otherwise: t("debug.terminalInTheCommandPalette"),
        does: t("debug.isWhereACommandRuns") },
    },
    query: {
      absent: t("debug.tervinCouldNotReadThe"),
      children: queryProblem,
      route: { kind: "control", label: t("debug.terminal"), onPress: returnToTerminal },
    },
    unread: {
      absent: t("debug.commandsInThisListReported", { n: reporting.length }),
      children: t("debug.leavingThisSurfaceAndReturning"),
      route: { kind: "control", label: t("debug.terminal"), onPress: returnToTerminal },
    },
  };

  return {
    title: t("debug.title"),
    subtitle: t("debug.theLastLinesThisWindow", { mAXLOGLINES: MAX_LOG_LINES.toLocaleString() }),
    showFilters: lines.length > 0, showEmptyFeed: lines.length === 0,
    showNoMatch: lines.length > 0 && kept.length === 0,
    typed, onType: setTyped, matchLabel: t("debug.match.label"),
    counts: t("debug.counts", { n: kept.length }) + (hidden > 0 ? t("debug.counts.hidden", { n: hidden }) : ""),
    // Badges count retained observations for each exact chip, before the other filters.
    filters: [
      { key: "all", label: t("debug.filter.all"), badge: String(lines.length),
        selected: filter.severity === null && filter.source === null && typed === "",
        title: t("debug.filter.all.why"), onPress: resetFilters },
      ...SEVERITIES.map((severity) => ({
        key: severity, label: severity, badge: String(lines.filter((line) => line.severity === severity).length),
        selected: filter.severity === severity, title: t("debug.filter.severity.why", { severity }),
        onPress: () => setFilter((current) => ({ ...current, severity: current.severity === severity ? null : severity })),
      })),
      ...(sources.length > 1 ? sources.map((source) => ({
        key: source, label: SOURCE_LABEL[source], badge: String(lines.filter((line) => line.source === source).length),
        selected: filter.source === source, title: t("debug.filter.source.why", { hint: SOURCE_HINT[source] }),
        onPress: () => setFilter((current) => ({ ...current, source: current.source === source ? null : source })),
      })) : []),
    ],
    logRows: kept.map((line, at) => ({
      key: `${line.at}-${at}`, ...nameAndMessage(line), time: timeOf(line.at),
      title: t("debug.line.title", { at: line.at, source: line.source, text: line.text }),
      // logfeed already reads structured fields using lib/severity.ts's rule. Never infer
      // severity from nameAndMessage's prose, including a sentence containing "error".
      severity: line.severity, pill: SEVERITY_PILL[line.severity] ?? "draft",
      rawKept: line.raw !== null ? t("debug.rawKept") : null, rawTitle: t("debug.line.rawKept.why"),
    })),
    logColumns: [t("debug.time"), t("debug.event"), t("debug.severity"), t("debug.message"), t("debug.payload")],
    stated: Object.values(s.panes).sort((a, b) => a.id.localeCompare(b.id)).flatMap((pane) =>
      pane.progress === undefined ? [] : [{
        id: pane.id, name: masked(pane.oscTitle ?? pane.title), event: "osc.progress",
        label: progressLabel(pane.progress), title: progressTitle(pane.progress),
        attribution: t("debug.theProgramsOwnNumberTervin"),
      }]),
    scroller, onScroll, showBehind: behind > 0, behindWord, jumpToBottom,
    jumpLabel: t("debug.jump.label", { behind: behindWord }), jumpWord: t("debug.jump"),
    dockTitle: t("debug.diagnostics"), dockColumns: [t("debug.path"), t("debug.message"), t("debug.source"), t("debug.route")],
    groupedWord: rows.length > 0 ? t("debug.dock.groupedBySeverity") : null,
    scope: reporting.length > 0 ? describeScope(read, reporting.length) : null,
    portsWord: ports.length === 0 ? null : ports.length > LISTED_PORTS
      ? t("debug.dock.ports.more", { ports: ports.slice(0, LISTED_PORTS).join(" · "), rest: ports.length - LISTED_PORTS })
      : t("debug.dock.ports", { ports: ports.join(" · ") }),
    portsTitle: t("debug.dock.ports.why"),
    groups: groups.map((group) => {
      const words = SEVERITY_COUNT_WORD[group.severity] as { counted: StringKey; noun: StringKey } | undefined;
      const n = group.rows.length;
      const expanded = open === group.severity;
      return {
        key: group.severity, expanded, glyph: expanded ? "▾" : "▸",
        label: words ? t(words.counted, { n }) : `${n} ${group.severity}`, pill: SEVERITY_PILL[group.severity] ?? "draft",
        title: t(expanded ? "debug.dock.group.hide" : "debug.dock.group.show", { what: words ? t(words.noun, { n }) : group.severity }),
        onToggle: () => setOpened(expanded ? null : group.severity),
        rows: group.rows.map(diagnosticView),
      };
    }),
    readingWord: showReading ? t("debug.readingCommands", { n: reporting.length }) : null,
    showQueryProblem, showUnread,
    showEmptyDock: rows.length === 0 && !showReading && !showQueryProblem && !showUnread,
    empty,
  };
}
