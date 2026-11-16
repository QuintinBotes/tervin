/**
 * Everything Overview says, decided here.
 *
 * The surface is drawn from what the window already had: this window's Threads and the
 * requests they hold, out of the store, and four reads that existed before it did,
 * `gate_list`, `task_list`, `ledger_recent` and `path_index_status`. It adds no command.
 * What the design draws that those cannot fill is in `ABSENCES`, named on the surface
 * rather than drawn as an empty box.
 *
 * Every figure is a count of something named, and none has a denominator nobody stored:
 * the criteria fraction is over criteria a person wrote, and an index walk in flight is a
 * count and a unit with no total.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  GATE_LABEL, OUTCOME_LABEL, gateList, gateWasEnforceable, ledgerRecent, pathIndexStatus, taskList,
  type ApprovalRequest, type BackgroundTask, type GateReview, type IndexStatus, type RepoStatus,
  type SealedRun, type TaskCard,
} from "../../lib/api";
import type { EmptyProps } from "../../design/glow/Empty";
import type { PillState } from "../../design/glow/Pill";
import { COLUMNS, columnFor } from "../../lib/board";
import { deadlineFor, type Deadline } from "../../lib/deadline";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";
import { deckGroup, threadStatus } from "../../lib/threadstate";
import { formatClock, formatElapsed } from "../../lib/time";
import { actor } from "../runs/useRuns";

// Ten ledger rows: the section is a glance, and the Runs surface is one press away.
const RECENT_RUNS = 10;
// The deadline word on a waiting row changes when a hook's hold passes, to the second.
const TICK_MS = 1000;

/** One read: not answered yet, answered, or refused with the host's own reason. */
export type Read<T> = { reading: true } | { value: T } | { problem: string };

const READING: Read<never> = { reading: true };

/** Something the design draws on this surface that this tree does not, and why not. */
export interface OverviewAbsence {
  what: string;
  because: string;
}

export const ABSENCES: OverviewAbsence[] = [
  {
    what: "Recent verdicts",
    because:
      "No command lists verdicts across a project: the one reader there is takes a single " +
      "Task. `verdict_recent` adds it, and a new command waits on a review of the IPC surface.",
  },
  {
    what: "Span, cost and sparkline on a Thread row",
    because:
      "The Agents table derives them and Overview does not read that derivation yet. " +
      "Agents draws all three today.",
  },
];

/** A Thread as one row of Waiting on you or Running now. */
export interface ThreadRow {
  id: string;
  title: string;
  /** How many decisions it holds, said only where there is more than one. */
  sub: string | null;
  /** The Role the launch gave it. Null draws nothing: a typed-in Thread has none. */
  role: string | null;
  runtime: string;
  /** The state word, `· observed` suffix included where Tervin cannot stop the action. */
  pill: { state: PillState; label: string; why: string | null };
  deadline: Deadline | null;
  waiting: boolean;
  storedOnly: boolean;
}

export function threadRows(
  threads: readonly ThreadView[],
  pendingApprovals: readonly ApprovalRequest[],
  now: number,
): { waiting: ThreadRow[]; running: ThreadRow[] } {
  const rows = threads.flatMap((thread): ThreadRow[] => {
    const group = deckGroup(thread.state);
    if (group !== "waiting" && group !== "working") return [];
    const mine = pendingApprovals.filter((request) => request.thread_id === thread.id);
    const status = threadStatus(thread, pendingApprovals);
    return [{
      id: thread.id,
      title: thread.title,
      sub: mine.length > 1 ? `${mine.length} decisions waiting` : null,
      role: thread.role?.name ?? null,
      runtime: thread.runtimeId,
      pill: {
        state: group === "waiting" ? "waiting" : "running",
        label: status.enforceable ? status.label : `${status.label} · observed`,
        why: status.note,
      },
      deadline: deadlineFor(mine, now),
      waiting: group === "waiting",
      storedOnly: thread.storedOnly === true,
    }];
  });
  return { waiting: rows.filter((row) => row.waiting), running: rows.filter((row) => !row.waiting) };
}

export function taskCounts(cards: readonly TaskCard[]) {
  const outside = cards.filter((card) => columnFor(card.task.status) === null).length;
  const criteria = cards.flatMap((card) => card.criteria);
  const met = criteria.filter((criterion) => criterion.met_at !== null).length;
  return {
    total: cards.length,
    columns: COLUMNS.map((column) => ({
      title: column.title,
      count: cards.filter((card) => columnFor(card.task.status)?.id === column.id).length,
    })),
    outside: `${outside} in no column: done or cancelled`,
    // The one fraction on the surface, over criteria somebody wrote. A tick is a person's
    // mark and is said as one: nothing here ran a check.
    criteria: criteria.length === 0
      ? "no acceptance criteria written"
      : `${met} of ${criteria.length} acceptance criteria marked met by a person`,
  };
}

const GATE_KIND: Record<NonNullable<GateReview["gate"]>["kind"], string> = {
  spec: "Spec gate",
  plan: "Plan gate",
  pr: "Pull request gate",
};

/** What is waiting on the answer, in the board's own three kinds. */
const GATE_DEADLINE: Record<NonNullable<GateReview["gate"]>["deadline_kind"], string> = {
  nothing_waiting: "nothing waits",
  agent_waits: "an agent waits",
  // The stored word predates Claude Code 2.1.295; what a person reads is what Tervin does.
  fails_open: "held, then denied",
};

export interface GateRow {
  id: string;
  kind: string;
  task: string;
  summary: string;
  age: string;
  deadline: string;
}

export function gateRows(reviews: readonly GateReview[], now: number): GateRow[] {
  return reviews.flatMap(({ gate, task }): GateRow[] => gate === null ? [] : [{
    id: gate.id,
    kind: GATE_KIND[gate.kind],
    task: `${task.key} ${task.title}`,
    summary: gate.summary,
    age: formatElapsed(now - Date.parse(gate.requested_at)),
    deadline: GATE_DEADLINE[gate.deadline_kind],
  }]);
}

export interface RunRow {
  id: string;
  intent: string;
  actor: string;
  outcome: string;
  gate: string;
  gateWhy: string;
}

export function runRows(runs: readonly SealedRun[]): RunRow[] {
  return runs.map((run) => ({
    id: run.id,
    intent: run.intent,
    actor: actor(run),
    outcome: OUTCOME_LABEL[run.outcome],
    gate: GATE_LABEL[run.gate],
    gateWhy: gateWasEnforceable(run.gate) ? "Tervin could stop this action." : "This was not an enforceable gate.",
  }));
}

/** One observed fact: what it is, what was read, and the caveat on the reading. */
export interface FactRow {
  name: string;
  value: string;
  detail: string;
}

export function repositoryRow(status: RepoStatus | null): FactRow {
  // The store keeps null for both a directory with no repository and a status read that
  // failed, so the row may not claim to know which.
  if (status === null) {
    return { name: "Branch", value: "no Git status", detail: "This project is not a Git repository, or its status could not be read." };
  }
  return {
    name: "Branch",
    value: status.branch ?? `detached at ${status.head_sha?.slice(0, 7) ?? "an unknown commit"}`,
    detail: `${status.files.length} changed ${status.files.length === 1 ? "file" : "files"}`,
  };
}

export function knowledgeRows(index: Read<IndexStatus>, tasks: readonly BackgroundTask[]): FactRow[] {
  const walk = tasks.find((task) => task.kind === "project_index" && task.state === "running");
  const files: FactRow = "value" in index
    ? {
        name: "Files indexed",
        value: String(index.value.files),
        detail: index.value.truncated
          ? "walk capped: the project holds more files than one walk reads"
          : `${index.value.directories} directories walked`,
      }
    : {
        name: "Files indexed",
        value: "not read",
        detail: "problem" in index ? `The index could not be read: ${index.problem}` : "Reading the index.",
      };
  const indexing: FactRow = walk
    ? {
        name: "Indexing",
        // A count and its unit. The source names no total, so nothing here divides.
        value: walk.progress ? `${walk.progress.done} ${walk.progress.unit}` : "running",
        detail: "Counting up, no total known yet",
      }
    : {
        name: "Indexing",
        value: "not running",
        detail: "value" in index ? `last walk took ${index.value.duration_ms} ms` : "the last walk's duration was not read",
      };
  return [files, indexing, { name: "Embeddings", value: "none", detail: "Tervin indexes paths, not content." }];
}

/** What a section draws instead of rows: a sentence and the way out of it. */
type SectionEmpty = Pick<EmptyProps, "absent" | "route">;

/** The frame around one section, with every word it can say. */
export interface OverviewSection {
  id: string;
  title: string;
  /** Whose figures these are, where that is narrower than the project. */
  scope: string | null;
  count: string | null;
  reading: string | null;
  /** A read that failed, and the host's own words for why. */
  unread: SectionEmpty | null;
  reason: string | null;
  /** A read that answered with nothing, which is a fact about the project. */
  empty: SectionEmpty | null;
}

const THIS_WINDOW = "This window only: Threads other windows run are not counted here.";

interface Reads {
  gates: Read<GateReview[]>;
  tasks: Read<TaskCard[]>;
  runs: Read<SealedRun[]>;
  index: Read<IndexStatus>;
}

const NOTHING_READ: Reads = { gates: READING, tasks: READING, runs: READING, index: READING };

export function useOverview() {
  const threads = useWorkspace((s) => s.threads);
  const pendingApprovals = useWorkspace((s) => s.pendingApprovals);
  const gitStatus = useWorkspace((s) => s.gitStatus);
  const backgroundTasks = useWorkspace((s) => s.tasks);
  const projectRoot = useWorkspace((s) => s.environment?.project_root);
  const setSurface = useWorkspace((s) => s.setSurface);
  const setActiveThread = useWorkspace((s) => s.setActiveThread);
  const openStoredThread = useWorkspace((s) => s.openStoredThread);

  const mounted = useRef(false);
  const generation = useRef(0);
  const [reads, setReads] = useState<Reads>(NOTHING_READ);
  /** When the last full read finished, which is also what the gate ages are measured to. */
  const [readAt, setReadAt] = useState<number | null>(null);

  const readAgain = useCallback(async () => {
    // A generation rather than a flag: an answer to an older read must not overwrite a
    // newer one, and an answer after unmount has no surface to land on.
    const mine = ++generation.current;
    const current = () => mounted.current && mine === generation.current;
    const settle = <K extends keyof Reads>(key: K, read: Promise<Reads[K] extends Read<infer T> ? T : never>) =>
      read
        .then((value) => ({ value }), (error: unknown) => ({ problem: describeError(error) }))
        .then((result) => {
          if (current()) setReads((before) => ({ ...before, [key]: result }));
        });
    setReads(NOTHING_READ);
    await Promise.all([
      settle("gates", gateList()),
      settle("tasks", taskList()),
      settle("runs", ledgerRecent(RECENT_RUNS)),
      settle("index", pathIndexStatus()),
    ]);
    if (current()) setReadAt(Date.now());
  }, []);

  useEffect(() => {
    mounted.current = true;
    // Read on open and again when the project changes under an open surface, so the four
    // sections are never the previous project's.
    void readAgain();
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, [readAgain, projectRoot]);

  // Which deadline a request is under is `lib/deadline.ts`'s to decide; this only asks
  // whether any Thread is waiting, which is when a deadline word can change.
  const holding = Object.values(threads).some((thread) => deckGroup(thread.state) === "waiting");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    // A clock only while a Thread is waiting. Without one, a row would go on saying an
    // answer still reaches a hook that has already let go.
    if (!holding) return;
    const handle = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [holding]);

  const { waiting, running } = threadRows(Object.values(threads), pendingApprovals, now);
  const gates = "value" in reads.gates ? gateRows(reads.gates.value, readAt ?? now) : [];
  const tasks = "value" in reads.tasks ? taskCounts(reads.tasks.value) : null;
  const runs = "value" in reads.runs ? runRows(reads.runs.value) : [];

  const again: SectionEmpty["route"] = { kind: "control", label: "Read again", onPress: () => { void readAgain(); } };
  const specs = (does: string): SectionEmpty["route"] => ({
    kind: "chord", action: "surface.specs", otherwise: "Specs in the command palette", does,
  });
  /** The three states a read's section can be in before it has rows to draw. */
  const read = (state: Read<unknown>, what: string, isEmpty: boolean, empty: SectionEmpty) => ({
    reading: "reading" in state ? `Reading ${what}.` : null,
    unread: "problem" in state ? { absent: `The ${what} could not be read`, route: again } : null,
    reason: "problem" in state ? state.problem : null,
    empty: "value" in state && isEmpty ? empty : null,
  });
  const fromStore = { reading: null, unread: null, reason: null };

  return {
    title: "Overview",
    line: "The fleet at a glance, and every number here was observed.",
    readAt: readAt === null ? "Reading." : `Last read at ${formatClock(new Date(readAt).toISOString())}.`,
    readAgain: () => { void readAgain(); },
    open: (row: ThreadRow) => {
      // A row read back from the database has no events until it is opened.
      if (row.storedOnly) void openStoredThread(row.id);
      else setActiveThread(row.id);
      setSurface("agents");
    },
    waiting, running, gates, tasks, runs,
    repository: [repositoryRow(gitStatus)],
    knowledge: knowledgeRows(reads.index, backgroundTasks),
    absences: ABSENCES,
    sections: {
      waiting: {
        id: "waiting", title: "Waiting on you", scope: THIS_WINDOW, count: String(waiting.length), ...fromStore,
        // The Agents inbox's own sentence and route: one absence, one wording.
        empty: waiting.length > 0 ? null : {
          absent: "Nothing is waiting on you.",
          route: { kind: "chord", action: "surface.ledger", otherwise: "the Ledger in the dock", does: "opens it." },
        },
      },
      running: {
        id: "running", title: "Running now", scope: THIS_WINDOW, count: String(running.length), ...fromStore,
        empty: running.length > 0 ? null : {
          absent: "Nothing running.",
          route: specs("opens Specs. Write a spec there, then add a Task to the Board."),
        },
      },
      gates: {
        id: "gates", title: "Gates open", scope: "Ages are as of the last read.",
        count: "value" in reads.gates ? String(gates.length) : null,
        ...read(reads.gates, "open gates", gates.length === 0, {
          absent: "No gate is open.",
          route: { kind: "chord", action: "surface.board", otherwise: "the Board in the command palette", does: "opens the Board. A Task that reaches review opens one." },
        }),
      },
      tasks: {
        id: "tasks", title: "Tasks", scope: null, count: tasks === null ? null : String(tasks.total),
        ...read(reads.tasks, "Tasks", tasks?.total === 0, {
          absent: "No Task has been filed in this project.",
          route: specs("opens Specs, where an approved plan files them."),
        }),
      },
      runs: {
        id: "runs", title: "Recent runs", scope: `The newest ${RECENT_RUNS} at most, newest first.`, count: null,
        ...read(reads.runs, "recent runs", runs.length === 0, {
          absent: "Nothing has run in this project yet.",
          route: { kind: "chord", action: "pane.new", otherwise: "New pane in the command palette", does: "opens a shell; its finished commands appear here." },
        }),
      },
      repository: { id: "repository", title: "Repository", scope: null, count: null, ...fromStore, empty: null },
      knowledge: { id: "knowledge", title: "Knowledge", scope: null, count: null, ...fromStore, empty: null },
    } satisfies Record<string, OverviewSection>,
  };
}
