/**
 * The log feed: one bounded ring of lines, classified from the sources that already
 * exist.
 *
 * Spec 21.2 asks for a log tab in the well showing the thread event stream, adapter
 * diagnostics, PTY lifecycle and — once spec 09 lands — the daemon's log. Every one of
 * those already arrives somewhere in this window and none of them is kept: an event is
 * appended to its Thread and nothing else, a pane exit writes one grey line into an
 * xterm buffer, and a diagnostic sits on a `ThreadInfo` nobody reads it off. The
 * surface's problem is therefore not rendering, it is that when someone opens it there
 * is nothing behind it. This module is the model, built first and separately, so the
 * surface arrives with history rather than with an empty screen and a promise.
 *
 * **This ring is memory, and it is not the record.** The record is the event store on
 * disk — `api.eventRawPayload` still answers for a line this ring has evicted, and the
 * Thread's timeline still has the event. So evicting the oldest line loses a position
 * in a list, never a fact, which is what makes a bound safe here at all.
 *
 * **The daemon is deliberately not a source yet.** Spec 21.2 lists it "once spec 09
 * lands"; the daemon writes to a file and there is no command that reads it back, so a
 * `daemon` member here would be a source that could never produce a line — the listed
 * empty source that {@link sourcesPresent} exists to prevent, spelled into the type.
 * It is added when something can feed it.
 *
 * Nothing here reads the store, and it may not start: the store imports this to bound
 * its ring. The direction is one-way, the same rule `threadstate` follows.
 */

import type * as api from "./api";

/**
 * Where a line came from, at the granularity a reader filters by.
 *
 * Three sources rather than one per emitter, because the question this filter answers
 * is "is this Tervin, the agent, or the shell" and a list with one entry per runtime
 * would answer a question nobody asked. Which agent said a thing is in the line's text.
 */
export type LogSource = "thread" | "adapter" | "pty";

/**
 * Every source, in the order a control lists them.
 *
 * Declared once and read by {@link sourcesPresent}, so a source added to the type has
 * one place to be added to and cannot be silently missing from the filter. Not
 * exported: the filter is offered {@link sourcesPresent}, which is the subset that has
 * actually produced something, and a control handed this list instead would be back to
 * offering a source with nothing behind it.
 */
const LOG_SOURCES: readonly LogSource[] = ["thread", "adapter", "pty"];

/** One line in the feed. */
export interface LogLine {
  /**
   * When it happened, as the source reported it — RFC 3339, unformatted.
   *
   * Passed through rather than parsed, because the two sources that carry a timestamp
   * (`TervinEvent.ts`, a diagnostic's `at`) generated theirs on the far side of the
   * boundary and reformatting here would be this module having an opinion about a
   * clock it did not read. The PTY constructors take theirs from the caller, and it is
   * the window's own clock: nothing on `pane://exited` carries one.
   */
  at: string;
  source: LogSource;
  severity: api.Severity;
  /** The whole line, as one sentence: `subject: what happened`. */
  text: string;
  /**
   * The pointer to this line's stashed payload, or null when the source stashed none.
   *
   * `api.eventRawPayload` is what it is passed to, and this is the reason it is on the
   * line at all: `runtime.unclassified` is an event Tervin recorded and could not read,
   * so a feed that showed the summary and dropped the pointer would be the surface for
   * diagnosing an adapter, with the only thing that could diagnose it thrown away.
   */
  raw: string | null;
}

/**
 * How many lines the feed keeps.
 *
 * Two thousand, reasoned from what one turn produces. A Thread's events are one per
 * tool call and one per completion, plus state and cost updates — `normalize.rs` emits
 * nothing per token — so a long turn that runs fifty commands is a few hundred lines,
 * and a busy turn with two agents and a build scrolling in a pane does not reach a
 * thousand. Two thousand is therefore several consecutive turns: the span someone
 * actually has in mind when they open the Debug surface and ask what just happened.
 *
 * It is a bound on memory and not on the record. The events are on disk and their raw
 * bodies are still reachable by pointer, so the cost of being wrong here is scrolling
 * further back in the Thread rather than a fact nobody can recover. At roughly 200
 * bytes of text a line that is a few hundred kilobytes, held once for the window.
 */
export const MAX_LOG_LINES = 2000;

/**
 * Append one line, dropping the oldest if the ring is full.
 *
 * Oldest-first order, so "the bottom" is the newest line — which is the direction a log
 * is read in and the direction spec 21.2's pinned-to-the-bottom rule assumes.
 *
 * Returns a new array rather than mutating: the store holds this and React compares by
 * identity.
 */
export function appendLogLine(lines: readonly LogLine[], line: LogLine): LogLine[] {
  const next = [...lines, line];
  return next.length > MAX_LOG_LINES ? next.slice(next.length - MAX_LOG_LINES) : next;
}

/**
 * Event kind to severity, for the kinds where the answer is not "this was recorded".
 *
 * A table rather than prefix matching, and short on purpose. Every entry is a claim
 * about an event, and a claim needs a reason:
 *
 * - `thread.failed` is the one kind that reports something that went wrong. It is the
 *   only error here.
 * - `runtime.unclassified` is a gap in Tervin's reading of a runtime, not a failure of
 *   the user's work — the Bridge counts it for exactly that reason (spec 11) — so it is
 *   a warning and must never be an error.
 * - `permission.denied` is the gate working. A reader filtering for errors is looking
 *   for things that broke, not for decisions that were taken, so a denial is a warning.
 *
 * Everything else is `info`, including a kind this build has never seen. That is the
 * honest default: the event was recorded and nothing about it says it is a problem.
 */
const SEVERITY_FOR_KIND: Record<string, api.Severity> = {
  "thread.failed": "error",
  "runtime.unclassified": "warning",
  "permission.denied": "warning",
};

/** The four the parser produces, for reading one back off an untyped payload. */
const SEVERITIES: readonly string[] = ["error", "warning", "info", "hint"];

/**
 * One thread event as a line.
 *
 * The kind leads and the summary follows, because the kind is what a text filter is
 * typed against — `command.` narrows to commands — and the summary is what a reader
 * scans. Both are in one field so a filter cannot match a line on something the reader
 * cannot see.
 */
export function lineFromEvent(event: api.TervinEvent): LogLine {
  const kind = event.payload.type;
  const summary = event.summary.trim();
  return {
    at: event.ts,
    source: "thread",
    severity: declaredSeverity(event.payload) ?? SEVERITY_FOR_KIND[kind] ?? "info",
    text: summary ? `${kind}: ${summary}` : kind,
    raw: event.raw?.pointer ?? null,
  };
}

/**
 * The severity an event states about itself, when it states one.
 *
 * `diagnostic.detected` is the only payload with a `severity` field — `events.rs:447`,
 * and it is the parser's own reading, which spec 21.3 says this slice renders rather
 * than redesigns. Guarded rather than cast, because the payload arrives here as
 * `Record<string, unknown>`: a runtime that sent something else falls through to the
 * table instead of putting a word nobody recognises where four are expected.
 */
function declaredSeverity(
  payload: { type: string } & Record<string, unknown>,
): api.Severity | null {
  if (payload.type !== "diagnostic.detected") return null;
  const declared = payload.severity;
  return typeof declared === "string" && SEVERITIES.includes(declared)
    ? (declared as api.Severity)
    : null;
}

/**
 * A runtime's diagnostics as lines.
 *
 * The runtime id leads because a diagnostic's message is about the adapter and does not
 * name it — "model not reported" says nothing on its own about which of three running
 * agents did not report one.
 *
 * The severity is the one the adapter gave, unchanged. `ThreadInfo.diagnostics` is a
 * cumulative list rather than a stream, which is why nothing calls this yet: turning a
 * list that is re-sent on every poll into lines that arrive once needs a record of what
 * has already been noted, and that record belongs with the Debug surface in 21.2. The
 * consequence is stated rather than hidden — until then `sourcesPresent` does not list
 * `adapter`, because nothing has produced one.
 */
export function linesFromDiagnostics(
  runtimeId: string,
  diagnostics: readonly { severity: api.Severity; message: string; at: string }[],
): LogLine[] {
  return diagnostics.map((diagnostic) => ({
    at: diagnostic.at,
    source: "adapter" as const,
    severity: diagnostic.severity,
    text: `${runtimeId}: ${diagnostic.message}`,
    raw: null,
  }));
}

/**
 * A pane that ended, as a line.
 *
 * `at` is the caller's, and for the two PTY constructors it is the window's clock at
 * the moment the event arrived: `pane://exited` carries a pane id and a status and no
 * timestamp. For a local event that is within a frame of when it happened, and it is
 * the only reading available, so it is taken rather than left blank.
 *
 * A non-zero status is a warning and never an error. `grep` exits 1 for finding
 * nothing, so calling that a failure would fill an error filter with commands that did
 * exactly what was asked — but it is also the thing someone opens this feed looking
 * for, so it is not `info` either.
 *
 * Spec 21.2 also lists spawn. A spawn is an `invoke` with a return value rather than an
 * event this window is sent, so there is nothing here to observe it with; it is absent
 * rather than reconstructed from the fact that a pane exists.
 */
export function lineFromPaneExit(paneId: string, exitCode: number | null, at: string): LogLine {
  return {
    at,
    source: "pty",
    severity: exitCode === 0 ? "info" : "warning",
    text:
      exitCode === null
        ? // A killed process has no exit status of its own, and reporting the zero that
          // a missing status flattens into would be Tervin claiming it saw a clean exit.
          `pane ${paneId}: process exited, no status reported`
        : `pane ${paneId}: process exited with status ${exitCode}`,
    raw: null,
  };
}

/**
 * A pane whose supervisor went away, as a line.
 *
 * An error, and the wording carries the whole reason it is not an exit: the process may
 * still be running and this window can no longer see it. That is the strongest thing
 * the feed can say — a lost observation — and it must not be read as a status, so the
 * line says outright that nothing was reported as exiting.
 */
export function lineFromSupervisorLost(paneId: string, reason: string, at: string): LogLine {
  return {
    at,
    source: "pty",
    severity: "error",
    text:
      `pane ${paneId}: lost the connection to the pane supervisor: ${reason} ` +
      `Nothing was reported as exited, because nothing was observed exiting.`,
    raw: null,
  };
}

/**
 * Losing row ownership does not mean the command failed, so recovery is a warning
 * naming the observed backlog and its visible cost, without guessing which channel lost data.
 *
 * The cost the line states is what the pane does now and not what it might do. It used to
 * promise headers "at the cursor", and the cursor in the case this fires in is another
 * command's row, so the sentence was offering as a fallback the exact defect the recovery
 * exists to prevent. What actually happens is in the clauses below: the rows the marks held
 * are released and the counting is kept, and the marks still to be parsed are spent against
 * the events that are already owed them rather than handed to a command that ran after the
 * reset.
 *
 * **Four values and not two, because the two queues count different things.** The pane
 * bounds a queue of command *starts* and a queue of command *ends*, either of which can be
 * the one that crosses the tripwire, and the line said "command starts" for all four: a pane
 * that fell behind on its end marks reported a count of starts it had never counted, which
 * is the same untrue sentence this function was rewritten to remove. The direction now
 * carries which queue overflowed as well as which side of it was ahead, and the sentence
 * says what was counted and what that costs a reader, which differ: a start released is a
 * Block with no card at all, and an end released is a Block closed with no observed end.
 */
export function lineFromPairingReset(
  paneId: string,
  unpaired: number,
  direction: "start-marks" | "start-events" | "end-marks" | "end-events",
  at: string,
): LogLine {
  const counted = direction.startsWith("start") ? "command starts" : "command ends";
  const pending = direction.endsWith("marks")
    ? "terminal marks without matching Block events"
    : "Block events without matching terminal marks";
  const kept: Record<typeof direction, string> = {
    "start-marks":
      "released the rows they marked and kept the count, so those Blocks are drawn no card here",
    "start-events":
      "kept the count, so the marks still to be parsed are spent against those events rather " +
      "than given to a later command",
    "end-marks":
      "released the rows they marked and kept the count, so those Blocks are closed with no " +
      "observed end rather than with a later command's row",
    "end-events":
      "kept the count, so the end marks still to be parsed are spent against those events " +
      "rather than given to a later command",
  };
  return {
    at,
    source: "pty",
    severity: "warning",
    text: `pane ${paneId}: counted ${unpaired} ${counted} from ${pending}; ${kept[direction]}.`,
    raw: null,
  };
}

/** What the three controls are set to. */
export interface LogFilter {
  /** One severity, or null for every severity. */
  severity: api.Severity | null;
  /** One source, or null for every source. */
  source: LogSource | null;
  /** A case-insensitive substring of the line's text. Empty means no text filter. */
  text: string;
}

/** Nothing filtered: what the feed opens as. */
export const NO_LOG_FILTER: LogFilter = { severity: null, source: null, text: "" };

/**
 * The sources that have actually produced a line.
 *
 * Spec 21.2: a source producing nothing is absent rather than shown empty. Listing
 * `daemon — 0 lines` beside a working one is the app claiming a source it is not
 * reading, and it is indistinguishable on screen from a source that is broken.
 *
 * Derived on every call rather than tracked alongside the ring, because a tracked set
 * would keep a source the ring has since evicted every line of, and then the control
 * would offer a filter that selects nothing.
 */
export function sourcesPresent(lines: readonly LogLine[]): LogSource[] {
  return LOG_SOURCES.filter((source) => lines.some((line) => line.source === source));
}

/**
 * The lines a filter keeps. The three conditions are ANDed.
 *
 * Severity is an exact match rather than a floor, so the state word on the control is
 * exactly true: a filter reading "warnings" that also showed errors would be the
 * control saying one thing and doing another, which is the failure the whole surface
 * is against.
 */
export function filterLines(lines: readonly LogLine[], filter: LogFilter): LogLine[] {
  const needle = filter.text.trim().toLowerCase();
  return lines.filter(
    (line) =>
      (filter.severity === null || line.severity === filter.severity) &&
      (filter.source === null || line.source === filter.source) &&
      (needle === "" || line.text.toLowerCase().includes(needle)),
  );
}

/**
 * How many lines the filter excluded — the second half of `312 lines · 40 hidden by
 * filter`.
 *
 * Takes what {@link filterLines} returned rather than filtering again, so the two
 * numbers on that line are two readings of one pass and cannot disagree. Floored at
 * zero because the sentence is about a subset, and a caller that passed a set of lines
 * that is not one has a bug that "-3 hidden" would only make harder to see.
 */
export function hiddenCount(lines: readonly LogLine[], kept: readonly LogLine[]): number {
  return Math.max(0, lines.length - kept.length);
}
