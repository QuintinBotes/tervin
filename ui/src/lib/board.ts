/**
 * The board's transition table, its columns, and the drops it refuses.
 *
 * **This file is the copy and `crates/tervin-work/src/status.rs` is the original.** The
 * reasoning for every edge, every drop status and every refusal is written there, beside
 * the data, and is deliberately not repeated here: two arguments for one rule drift the
 * way two lists do. `board.transitions.test.ts` reads that file as text and this module as
 * code, and fails on anything present in one and absent from the other.
 *
 * ## Why there is a copy at all
 *
 * A drag has to know, while the pointer is moving, which columns will accept the card
 * under it. Asking the host is a round trip per frame, and a drag that lights its targets
 * one IPC call late is a drag that flickers. So the table is here, and the write is still
 * validated in Rust: `task_move` refuses an illegal move whatever this file says. This is
 * the first line of that defence and the host is the second, which is the only arrangement
 * where a bug in the mirror is a gesture that does not work rather than a card landing in a
 * status nobody chose.
 *
 * ## Three things can drift, not one
 *
 * The edges are the obvious one. The other two are what a review found by crossing them:
 *
 * - **Each column accepts exactly one drop status**, which is ruling R4. The other statuses
 *   a column draws are drawn and never dropped into, and that is what makes `ready`
 *   reachable only by hand.
 * - **`REFUSED_DROPS` is the complete set of drops the board offers a card and refuses**,
 *   with the reason for each. A drop that quietly becomes legal and one that quietly stops
 *   being legal are the same defect from opposite sides, so the set is pinned rather than
 *   counted, and R9 needs the reasons because the board has to draw a refused drop *as*
 *   refused.
 */

import { t } from "./strings";

/**
 * Where a Task is.
 *
 * The wire words, exactly as `TaskStatus::as_str` writes them: a status crosses IPC, is
 * stored as text, and is matched here, so a different spelling is three bugs.
 */
export type TaskStatus =
  | "backlog"
  | "ready"
  | "ready_for_agent"
  | "in_progress"
  | "in_review"
  | "blocked"
  | "done"
  | "cancelled";

/** Every status, in the order SCF writes them, which is `TaskStatus::ALL`. */
export const TASK_STATUSES: readonly TaskStatus[] = [
  "backlog",
  "ready",
  "ready_for_agent",
  "in_progress",
  "in_review",
  "blocked",
  "done",
  "cancelled",
];

/**
 * Whether a Task in this status is finished or abandoned.
 *
 * A terminal status is left only by reopening, which is why each of these has exactly one
 * outgoing edge, and it is why neither is drawn in a column.
 */
export function isTerminal(status: TaskStatus): boolean {
  return status === "done" || status === "cancelled";
}

/**
 * Which statuses a Task may move to from each status.
 *
 * SCF's table plus the three edges ruling R3 adds. Which three, and the flow each one
 * exists for, is written in `status.rs`; repeating the argument here is what this file is
 * careful not to do.
 */
export const TASK_STATUS_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  backlog: ["ready", "ready_for_agent", "blocked", "cancelled", "in_progress"],
  ready: ["ready_for_agent", "in_progress", "backlog", "blocked", "cancelled"],
  ready_for_agent: ["in_progress", "ready", "blocked", "cancelled"],
  in_progress: ["in_review", "blocked", "ready", "done", "cancelled", "ready_for_agent"],
  in_review: ["done", "in_progress", "blocked", "cancelled", "ready_for_agent"],
  blocked: ["ready", "ready_for_agent", "in_progress", "backlog", "cancelled"],
  done: ["in_progress"],
  cancelled: ["backlog"],
};

/**
 * The statuses a Task in `src` may move to.
 *
 * Reads the table rather than answering a second time, for the reason `legal_targets` does
 * on the other side: a `switch` would be a copy of the table that compiles.
 */
export function legalTargets(src: TaskStatus): readonly TaskStatus[] {
  return TASK_STATUS_TRANSITIONS[src] ?? [];
}

/**
 * Whether moving a Task from `src` to `dst` is legal.
 *
 * The same status is a legal no-op, which is what keeps a card dropped back into the
 * column it came from from being an error somebody has to read.
 */
export function canTransition(src: TaskStatus, dst: TaskStatus): boolean {
  return src === dst || legalTargets(src).includes(dst);
}

/** Which of the board's three columns a card is drawn in. */
export type ColumnId = "backlog" | "in_progress" | "review";

/** One column of the board. */
export interface Column {
  id: ColumnId;
  /** What the column header says. The board's own copy, never a status word. */
  title: string;
  /** Every status drawn in this column, in the order section 8.4 lists them. */
  statuses: readonly TaskStatus[];
  /** The one status a card dropped on this column is moved to. */
  dropStatus: TaskStatus;
}

/**
 * The three columns, with the single drop status each one accepts.
 *
 * `done` and `cancelled` are in no column: decision 7 takes a finished card off the board
 * on merge, and a cancelled Task is a pill on the card it still belongs to.
 */
export const COLUMNS: readonly Column[] = [
  {
    id: "backlog",
    get title() { return t("board.backlog"); },
    statuses: ["backlog", "ready", "ready_for_agent"],
    dropStatus: "ready_for_agent",
  },
  {
    id: "in_progress",
    get title() { return t("board.inProgress"); },
    statuses: ["in_progress", "blocked"],
    dropStatus: "in_progress",
  },
  {
    id: "review",
    get title() { return t("board.reviewAndApproval"); },
    statuses: ["in_review"],
    dropStatus: "in_review",
  },
];

/**
 * The column drawing `status`, or `null` for a status no column draws.
 *
 * `null` is an answer rather than a gap: the two terminal statuses are drawn in no column
 * on purpose, and the board answers "where does a finished card go" by removing it.
 */
export function columnFor(status: TaskStatus): Column | null {
  return COLUMNS.find((column) => column.statuses.includes(status)) ?? null;
}

/** Which of the four columns the board draws a card in (spec 048). */
export type DrawnColumnId = ColumnId | "done";

/** One drawn column: the design's title, the statuses it holds, and where a drop goes. */
export interface DrawnColumn {
  id: DrawnColumnId;
  title: string;
  statuses: readonly TaskStatus[];
  /** The Rust column a card dropped here is moved by, or null where nothing is dropped. */
  drop: Column | null;
}

const DRAWN_TITLE: Record<ColumnId, string> = {
  get backlog() { return t("board.toDo"); },
  get in_progress() { return t("board.inProgress"); },
  get review() { return t("board.inReview"); },
};

/**
 * The four columns the redesign draws: the three above under the design's titles, then Done.
 *
 * Derived from `COLUMNS` rather than written beside it, so the statuses and the drops stay
 * the ones `status.rs` names. **Done accepts no drop.** A Task reaches `done` through a
 * verdict, and `cancelled` by hand; a drag that wrote either would be a verdict nobody gave.
 * Between them the four hold every status, so no stored Task is drawn in no column.
 */
export const DRAWN_COLUMNS: readonly DrawnColumn[] = [
  ...COLUMNS.map((column) => ({
    id: column.id,
    title: DRAWN_TITLE[column.id],
    statuses: column.statuses,
    drop: column,
  })),
  { id: "done", get title() { return t("board.done"); }, statuses: ["done", "cancelled"], drop: null },
];

/** The drawn column holding `status`, or null for a status this build does not know. */
export function drawnColumnFor(status: TaskStatus): DrawnColumn | null {
  return DRAWN_COLUMNS.find((column) => column.statuses.includes(status)) ?? null;
}

/** A drop the board offers a card and refuses, with the reason it is refused. */
export interface RefusedDrop {
  status: TaskStatus;
  column: ColumnId;
  reason: string;
}

/**
 * Every drop the board can offer and refuse, with the reason for each.
 *
 * The complete set, and R9 is why the reason travels with it: a refused drop has to be
 * drawn as refused and say why, and a board with no list of refusals has nothing to draw.
 */
export const REFUSED_DROPS: readonly RefusedDrop[] = [
  {
    status: "backlog",
    column: "review",
    get reason() { return t("board.workNobodyHasStartedHas"); },
  },
  {
    status: "ready",
    column: "review",
    get reason() { return t("board.aHeldCardHasNot"); },
  },
  {
    status: "ready_for_agent",
    column: "review",
    get reason() { return t("board.queuedForAnAgentIs"); },
  },
  {
    status: "blocked",
    column: "review",
    get reason() { return t("board.aBlockedCardIsUnblocked"); },
  },
];

/**
 * Which columns will accept the card under the pointer, and why the others will not.
 *
 * The one function a drag calls. It answers from the three tables above rather than from a
 * rule of its own, so a column is a target exactly when the host would accept the write:
 * the column's `dropStatus` has to be reachable from where the card is now.
 *
 * A column the card is already in stays a target, because dropping a card back where it
 * came from is the commonest gesture there is and refusing it would be a control that
 * appears to break under the ordinary case.
 */
export function dropTargets(src: TaskStatus): {
  accepted: ColumnId[];
  refused: RefusedDrop[];
} {
  const accepted: ColumnId[] = [];
  const refused: RefusedDrop[] = [];
  for (const column of COLUMNS) {
    if (canTransition(src, column.dropStatus)) {
      accepted.push(column.id);
      continue;
    }
    const known = REFUSED_DROPS.find(
      (entry) => entry.status === src && entry.column === column.id,
    );
    // A refusal with no entry is a disagreement between the tables rather than a drop, and
    // the sentence says that instead of inventing a reason for it. `board.transitions.test.ts`
    // is what stops it happening; this is what the interface would say if it did.
    refused.push(
      known ?? {
        status: src,
        column: column.id,
        reason: t("board.thisMoveIsNotIn"),
      },
    );
  }
  return { accepted, refused };
}
