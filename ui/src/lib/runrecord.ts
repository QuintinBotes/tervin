/**
 * What a sequence leaves behind after it has finished: one row per committed file.
 *
 * Spec 21.4 asks a list row to carry "the outcome of the last run as a state word and a
 * concrete duration", and there was nowhere for that to come from. `steprunner.ts` holds
 * a run while it is happening and the store holds exactly one of those at a time, so the
 * moment a second sequence starts, what the first one did is gone. This is the small
 * durable thing beside it.
 *
 * ## Its own module because of a cycle that must not exist
 *
 * `steprunner.ts` imports the store — it reads the pending approvals and reports a run's
 * progress — so the store's import of `steprunner` is `import type` and has to stay that
 * way. The store needs *values* here: it keys a record on write and validates a table on
 * read. Putting them in a third module with no runtime import of either is what keeps
 * that constraint intact rather than eroding it by one function.
 *
 * ## What is not kept, and why
 *
 * Not the run. `StepRecord` carries a Block id per step, and the history retention task
 * deletes Blocks — so a stored run would slowly become a list of references to nothing,
 * which is worse than not having it. What survives is what a reader needs in order to
 * decide whether to run the thing again: when it ended, how it ended, how long it took,
 * and how many steps it had at the time.
 *
 * Not a history either: one row per sequence, replaced. A list of every run would need
 * its own retention rule and its own surface, and nothing in spec 21.4 reads it.
 *
 * ## The absent record says something specific
 *
 * A sequence with no row here has not been run *from Tervin*. That is not the same claim
 * as "has never run" — the command lines in a workflow are a shell's to type as well, and
 * a release cut by hand leaves nothing on this side. {@link describeLastRun} says the
 * narrower of the two, because it is the only one Tervin can support.
 */

import type { StepRun, StepRunOutcome } from "./steprunner";

/**
 * The committed file a sequence came from, when it came from one.
 *
 * Two fields rather than one, because a workflow's path is relative to `.tervin/` and
 * two projects on the same machine both have a `release.yaml`. A record keyed on the
 * path alone would show one repository's last run against the other's file.
 *
 * Absent for a sequence nobody can ask for again by name: a notebook cell is written
 * where it is read, and a trigger's one command has no file to go back to.
 */
export interface StepOrigin {
  /** The project root the path is relative to, as the listing reported it. */
  root: string;
  /** The workflow's path relative to `.tervin/`, which is how the listing names it. */
  path: string;
}

/**
 * The one key a record is filed under.
 *
 * A NUL rather than a slash or a colon: a project root is an absolute path and a
 * workflow path is relative, and both may contain every byte except this one. So no two
 * different pairs can run together into a third pair's key.
 */
export function originKey(origin: StepOrigin): string {
  return `${origin.root}\u0000${origin.path}`;
}

/** How one sequence last went, as a row in the table this module owns. */
export interface LastRun {
  /** Epoch milliseconds, from the machine that ran it. */
  endedAt: number;
  /** Wall clock from the first gate to the outcome, including time spent being asked. */
  durationMs: number;
  outcome: StepRunOutcome;
  /** How many steps the sequence had when it ran. */
  steps: number;
}

/** Every `StepRunOutcome.kind` this build knows how to write a sentence about. */
const OUTCOME_KINDS: ReadonlySet<string> = new Set<StepRunOutcome["kind"]>([
  "completed",
  "refused",
  "denied",
  "failed",
  "timed_out",
  "interrupted",
  "not_one_line",
  "pane_lost",
  "cancelled",
  "not_decided",
]);

/**
 * The record a finished run leaves, or null for a run that leaves none.
 *
 * The one place a {@link StepRun} becomes a {@link LastRun}, so nothing can file a run
 * that has not finished, or one with no file to be filed against.
 */
export function lastRunOf(run: StepRun): LastRun | null {
  if (run.outcome === null || run.endedAt === null || run.origin === null) return null;
  return {
    endedAt: run.endedAt,
    // Clamped at zero rather than allowed to go negative. Both stamps come from the same
    // clock, so this only bites when that clock is moved between them — and a negative
    // duration on screen is worse than an understated one.
    durationMs: Math.max(0, run.endedAt - run.startedAt),
    outcome: run.outcome,
    steps: run.steps.length,
  };
}

/**
 * How a sequence last went, in the words a list row can carry.
 *
 * Deliberately short: a row shows this beside a name and a path, and the whole sentence
 * is `describeStepRun`'s job on the detail side. What it must never do is invent a
 * result — see this file's header on what an absent record does and does not mean.
 */
export function describeLastRun(record: LastRun | null): string {
  if (!record) return "Never run from Tervin";
  const took = formatRunDuration(record.durationMs);
  const outcome = record.outcome;
  const at = "at" in outcome ? outcome.at : -1;
  // `step 2 of 4` rather than `step 2`, because the second number is what says how much
  // of the sequence did not happen.
  const where = at >= 0 ? ` at step ${at + 1} of ${record.steps}` : "";
  switch (outcome.kind) {
    case "completed":
      return `Succeeded · ${took}`;
    case "refused":
      // No duration: nothing was submitted, so the elapsed time is how long it took to
      // decide not to start, which is not a fact about the sequence.
      return "Refused before anything was submitted";
    case "denied":
      return `Denied${where} · ${took}`;
    case "failed":
      return outcome.exitCode === null
        ? `Failed${where} · ${took}`
        : `Failed${where}, exit ${outcome.exitCode} · ${took}`;
    case "timed_out":
      // Not "failed". Nothing was killed and the step may well have finished after
      // Tervin stopped watching, which is a different thing to have to go and check.
      return `Stopped waiting${where} · ${took}`;
    case "interrupted":
      return `Interrupted${where} · ${took}`;
    case "not_one_line":
      return `Refused${where}: several command lines`;
    case "pane_lost":
      return `Pane stopped reporting${where} · ${took}`;
    case "cancelled":
      return `Cancelled${where} · ${took}`;
    case "not_decided":
      return `Undecided${where} · ${took}`;
  }
}

/**
 * A measured duration, at the resolution it was actually measured to.
 *
 * A tenth of a second below ten seconds, because a sequence of two quick commands is
 * genuinely a two-second thing and `2s` throws away half of what was measured. Above ten
 * the tenth is noise — nobody reads the fourth digit of a four-minute build — so it goes
 * to whole seconds and then to minutes.
 *
 * Not the same function as the Tasks surface's running clock, and the difference is the
 * point: a clock redrawn once a second cannot show a tenth it does not have, while this
 * is one subtraction between two stamps.
 */
export function formatRunDuration(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/**
 * Read a stored table of records, entry by entry.
 *
 * Checked rather than cast, for the reason the store checks its stored host lists: this
 * value can be edited by hand or written by a build that knew a different set of
 * outcomes, and a row reaching {@link describeLastRun} with a `kind` this build has never
 * seen would fall off the end of the `switch` and render `undefined` beside a workflow's
 * name. An unreadable row is dropped, which puts that workflow back to saying it has
 * never been run from Tervin — the one thing that is still true when the record cannot
 * be read.
 */
export function runRecordsFromStored(raw: unknown): Record<string, LastRun> {
  const records: Record<string, LastRun> = {};
  // An array is rejected outright rather than walked: `Object.entries` reads one as
  // index-to-value pairs, so a truncated write would arrive as records for workflows
  // called `0` and `1`.
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return records;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const row = value as Record<string, unknown>;
    const outcome = row.outcome;
    if (typeof outcome !== "object" || outcome === null) continue;
    const kind = (outcome as Record<string, unknown>).kind;
    if (typeof kind !== "string" || !OUTCOME_KINDS.has(kind)) continue;
    if (
      typeof row.endedAt !== "number" ||
      !Number.isFinite(row.endedAt) ||
      typeof row.durationMs !== "number" ||
      !Number.isFinite(row.durationMs) ||
      typeof row.steps !== "number" ||
      !Number.isFinite(row.steps)
    ) {
      continue;
    }
    records[key] = {
      endedAt: row.endedAt,
      durationMs: row.durationMs,
      // The kind is checked above; the rest of the variant's fields are read only by
      // `describeLastRun`, which asks for each one before using it.
      outcome: outcome as StepRunOutcome,
      steps: row.steps,
    };
  }
  return records;
}

/**
 * The table with one record written into it, bounded.
 *
 * The oldest end goes first, because a record's only reader is someone deciding whether
 * to run that sequence again, and nobody decides that about a repository they have not
 * opened in a year.
 *
 * The record being written is held back from the eviction regardless of its timestamp,
 * and that is not belt and braces: `endedAt` comes from the machine's wall clock, so a
 * clock moved backwards — an NTP correction, a laptop that woke somewhere else — would
 * otherwise make a run that has just happened the oldest thing in the table and drop it
 * the instant it was recorded.
 */
export function withRunRecord(
  records: Record<string, LastRun>,
  key: string,
  record: LastRun,
  max: number,
): Record<string, LastRun> {
  const merged = { ...records, [key]: record };
  const keys = Object.keys(merged);
  if (keys.length <= max) return merged;
  const rest = keys.filter((k) => k !== key);
  rest.sort((a, b) => merged[b]!.endedAt - merged[a]!.endedAt);
  const kept = [key, ...rest.slice(0, Math.max(0, max - 1))];
  return Object.fromEntries(kept.map((k) => [k, merged[k]!]));
}
