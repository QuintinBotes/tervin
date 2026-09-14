/**
 * The Board's hook: the cards, the counts, and every sentence the surface says.
 *
 * Board is the home surface, since `store.ts` opens every launch on it, so this is the first
 * thing in the product that has to answer "what is going on" without being asked. That
 * makes it the surface where a number nobody measured does the most damage, and most of
 * what is written below is about refusing to draw one.
 *
 * **The columns are not this module's.** `lib/board.ts` mirrors `crates/tervin-work/src/
 * status.rs`, `board.transitions.test.ts` binds the two, and a column table written here
 * would be the third copy and the one nothing checks. So `COLUMNS` and `columnFor` are
 * read and never re-derived, which is also what makes `Review and approval` the header,
 * spelled as the Rust spells it rather than as the design writes it.
 *
 * **Three chips of the design's five, and the other two are named rather than dropped.**
 * Nothing in this tree reports what a Task cost, and no command reads a Task's
 * transitions, so "Cost this week" and "Average cycle time" would both be figures
 * invented at the one place a reader takes a number on trust. They are absences with a
 * sentence, which is ruling R10, and the strip is honest about being three rather than
 * quietly short of two.
 *
 * **A failed read is not an empty board.** "Nothing on the board yet" is a claim about
 * the project; "the board could not be read" is a claim about Tervin. The surface draws
 * whichever is true and never the first for the second.
 *
 * **Nothing here moves a card.** The drag is task 9's, in `ui/src/lib/boarddrag.ts`, and
 * `reorder.ts` cannot express the gesture: it answers null for a pointer over no item, so
 * a drop into an empty column is unreachable. What this module leaves for it is the
 * markup, the ids on it, and `lib/board.ts`'s `dropTargets`, which already answers which
 * columns will take a card and why the others will not.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { COLUMNS, columnFor, type ColumnId, type TaskStatus } from "../../lib/board";
import { deckGroup } from "../../lib/threadstate";
import { describeError, useWorkspace } from "../../lib/store";
import type { KebabItem } from "../../design/glow/Kebab";
import type { PillState } from "../../design/glow/Pill";
import type { StatTone } from "../../design/glow/StatChip";

/** One chip in the stats strip, with the count already formatted. */
export interface BoardStat {
  tone: StatTone;
  value: string;
  label: string;
  /**
   * Whether the count is still moving, which is the only thing that makes a badge glow.
   *
   * `CLAUDE.md` rejects an ambient glow on anything idle, so this is true only where
   * something is happening *now*: agents that are working. A count of blocked cards is a
   * standing condition and a count of approved Specs is a record, and neither glows.
   */
  live?: boolean;
}

/** Something the design draws on this board that this tree does not, and why not. */
export interface BoardAbsence {
  /** The design's own name for it, so a reader can find it in the specification. */
  what: string;
  /** What is missing and which phase brings it. Never "not supported". */
  because: string;
}

/** How a card's status reads: the word, the colour it is drawn in, and whether it is live. */
export interface BoardPill {
  state: PillState;
  label: string;
  live: boolean;
}

/** One card, with every word it draws already decided. */
export interface BoardCardView {
  id: string;
  /** The short human key, `TERV-14` style. Not the id. */
  key: string;
  title: string;
  /** What the Task asks for, which the card draws as its description. */
  description: string;
  status: TaskStatus;
  column: ColumnId;
  pill: BoardPill;
  /**
   * Criteria met over criteria written.
   *
   * `written: 0` means no bar at all, which is decision 8 and is guarded at the card
   * rather than inside `Bar`: `Bar` draws "no acceptance criteria written" at zero, and a
   * column of thirty of those is a column of apologies.
   */
  criteria: { met: number; written: number };
  /**
   * The metadata items this tree has a value for, in the design's order.
   *
   * An item with no value is dropped rather than drawn blank, which is what the pixel
   * authority does. Most of the design's row, elapsed and files touched and tests and cost, has
   * no source in this tree at all, so most cards draw no metadata row.
   */
  meta: string[];
  kebab: KebabItem[];
  /** The one reason the menu's refused rows share, drawn at the foot of the sheet. */
  kebabReason: string;
}

/** One column: what it is called, how many cards it holds, and what its foot offers. */
export interface BoardColumnView {
  id: ColumnId;
  title: string;
  /** The count as the mono pill draws it. */
  count: string;
  cards: BoardCardView[];
  /** The foot control the design draws, and why it cannot work yet. */
  add: { label: string; because: string };
}

/** Everything the Board surface draws. */
export interface BoardView {
  kicker: string;
  title: string;
  line: string;
  /** False until the first read has answered either way. Nothing is claimed before. */
  loaded: boolean;
  /** Why the cards could not be read, in the host's own words. */
  problem: string | null;
  stats: BoardStat[];
  columns: BoardColumnView[];
  /** How many cards are drawn in no column, and why, or null where none are. */
  offBoard: string | null;
  /** True once the read has answered and this project has no cards at all. */
  empty: boolean;
  absences: BoardAbsence[];
  /** Read the board again. The one way out of a failed read. */
  reload: () => void;
}

/**
 * The word a status is drawn as, and the colour the pill takes for it.
 *
 * The word is the fact and the colour reinforces it, which is `docs/DESIGN.md`'s first
 * component rule. Three of these are worth the argument:
 *
 * - **`ready` reads "held".** Nothing promotes a Task into it, because `spec_approve`
 *   promotes into `ready_for_agent`, so a card sitting there is one somebody put by hand,
 *   and `status.rs` says the board labels it that way for exactly that reason.
 * - **`blocked` takes the amber that means "this wants you".** It is the same amber the
 *   Blocked chip carries, and a blocked card is stopped on something outside the Task,
 *   which is a standing condition rather than an activity: the glow is decided per card
 *   below and is never on for this one.
 * - **`in_review` is `waiting` and does not glow.** The card is waiting on a verdict, and
 *   the gate that would actually be holding a request open is task 13. A glow here would
 *   say a request is pending when none has been filed.
 */
const PILL: Record<TaskStatus, { state: PillState; label: string }> = {
  backlog: { state: "draft", label: "backlog" },
  ready: { state: "held", label: "held" },
  ready_for_agent: { state: "approved", label: "ready for an agent" },
  in_progress: { state: "running", label: "in progress" },
  in_review: { state: "waiting", label: "in review" },
  blocked: { state: "waiting", label: "blocked" },
  done: { state: "done", label: "done" },
  cancelled: { state: "paused", label: "cancelled" },
};

/**
 * What each column's foot would add, and why it cannot yet. Ruling A.
 *
 * Three controls, three different reasons, and the reasons are separate on purpose: one
 * blanket sentence over all three would be an excuse rather than a refusal, and it would
 * hide that two of them are waiting on different pieces of work. The design draws all
 * three, so all three are drawn: refused, with the reason beside each, rather than left
 * out, which would be a board that quietly has no way in.
 */
const COLUMN_FEET: Record<ColumnId, { label: string; because: string }> = {
  backlog: {
    label: "Add spec",
    because:
      "Tervin writes no Spec it was not given: a Spec is a file under .tervin/specs/ that " +
      "arrives with the repository, and there is no command here that creates one.",
  },
  in_progress: {
    label: "Add task",
    because:
      "A card arriving here starts an agent, which needs the launch modal. Phase 3 of the " +
      "v3 build adds it.",
  },
  review: {
    label: "Add task",
    because:
      "A card arriving here asks for a verdict, which needs the review gate. Phase 3 of " +
      "the v3 build adds it.",
  },
};

/**
 * Why the one refused row in a card's menu is refused.
 *
 * One sentence rather than one per row, because the menu has exactly one refused row: the
 * two the design draws that would only open a place, Edit spec and View trail, are named
 * in the surface's own list of absences instead, since a row that goes somewhere and shows
 * nothing is worse than a row that is not there.
 */
const NO_LAUNCH =
  "Starting a Task needs the launch modal, which phase 3 of the v3 build adds.";

/**
 * Everything the design puts on this board that the tree does not draw.
 *
 * Stated rather than omitted, which is the rule the four unbuilt surfaces already keep:
 * a feature that is simply missing looks like one nobody thought of, and a dim control
 * that will never work is worse than either. Each names what is absent and what it is
 * waiting on.
 *
 * Two of these are chips and are conditional, so they are assembled below rather than
 * written here: a spec read that failed takes "Specs approved" out of the strip and puts
 * it in this list instead, with the host's own words for why.
 */
const FIXED_ABSENCES: BoardAbsence[] = [
  {
    what: "Cost this week, where reported",
    because:
      "Nothing in this tree reports what a Task cost, so the chip would be a figure " +
      "nobody measured. Phase 4 of the v3 build adds cost.",
  },
  {
    what: "Average cycle time",
    because:
      "The board records every move a Task makes and no command reads them back, so " +
      "nothing here can measure how long one took.",
  },
  {
    what: "Moving a card",
    because:
      "The drag is not built, so a card stays in the column its status puts it in. The " +
      "moves themselves are legal already; nothing here performs one.",
  },
  {
    what: "The role avatar",
    because:
      "A card records the Role it was filed under and no command reads this board's " +
      "Roles, so the id on the card has no name and no glyph to draw.",
  },
  {
    what: "The overlap badge",
    because:
      "Nothing reports which files another live Task has touched. Phase 7 of the v3 " +
      "build adds it.",
  },
  {
    what: "The orchestration graph and timeline",
    because: "The right dock is phase 5 of the v3 build.",
  },
];

export function useBoard(): BoardView {
  const threads = useWorkspace((s) => s.threads);
  const pushNotice = useWorkspace((s) => s.pushNotice);

  /**
   * Which read this hook is waiting for.
   *
   * The same counter `useSpecs` carries, and for the same reason: a reload started while
   * the first read is still out has two answers coming, and the older one must not land on
   * top of the newer. A generation rather than a flag, because the question is not "is one
   * in flight" but "is *this* the one still wanted".
   */
  const reading = useRef(0);
  const [cards, setCards] = useState<api.TaskCard[]>([]);
  const [specs, setSpecs] = useState<api.SpecSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [specProblem, setSpecProblem] = useState<string | null>(null);

  const read = useCallback(() => {
    const mine = ++reading.current;
    void api
      .taskList()
      .then((found) => {
        if (reading.current !== mine) return;
        setCards(found);
        setProblem(null);
      })
      .catch((e: unknown) => {
        if (reading.current !== mine) return;
        // Kept rather than swallowed, and the cards are left as they were: an empty board
        // drawn over a read that failed says this project has nothing in it, which is a
        // different fact from not knowing.
        setProblem(describeError(e));
      })
      .finally(() => {
        if (reading.current !== mine) return;
        setLoaded(true);
      });
    // The Spec list is a second read and a second failure: it feeds one chip, and a
    // project whose Specs cannot be listed still has a board worth drawing.
    void api
      .specList()
      .then((found) => {
        if (reading.current !== mine) return;
        setSpecs(found);
        setSpecProblem(null);
      })
      .catch((e: unknown) => {
        if (reading.current !== mine) return;
        setSpecs([]);
        setSpecProblem(describeError(e));
      });
  }, []);

  // Read once on mount. Not a poll: a card changes when somebody moves it, and a board
  // that re-read every second would be a read nobody asked for on the surface every
  // launch opens on.
  useEffect(() => read(), [read]);

  /**
   * One card's own actions, and every one of them either runs or says why it will not.
   *
   * The design's menu is six rows. Four of them exist here: Start agent run, refused with
   * the reason at the foot of the sheet, and Duplicate, Archive and Delete, which the
   * `task_*` commands perform. The other two open a place rather than act: Edit spec
   * would land on Specs with nothing selected, because the selection is that surface's own
   * state, and View trail would land on Runs, which is not built, so both are named in
   * the surface's absences instead of drawn as rows that appear to do something.
   */
  const menuFor = useCallback(
    (task: api.Task): KebabItem[] => [
      { label: "Start agent run", disabled: true, onSelect: () => {} },
      {
        label: "Duplicate",
        onSelect: () => {
          // The host decides where a new card lands, which is ruling R5 with decision 25:
          // a draft carries no status and no key. So a duplicate of a card in review is
          // filed wherever a new Task under that Spec belongs, and this does not pretend
          // otherwise by copying the status across.
          void api
            .taskCreate({
              specId: task.spec_id ?? undefined,
              title: task.title,
              body: task.body,
              roleId: task.role_id ?? undefined,
              executionMode: task.execution_mode,
              isolation: task.isolation,
            })
            .then(() => {
              pushNotice(`Filed a copy of ${task.key}.`);
              read();
            })
            .catch((e: unknown) => pushNotice(describeError(e)));
        },
      },
      {
        label: "Archive",
        onSelect: () => {
          void api
            .taskArchive(task.id)
            .then(() => {
              pushNotice(`${task.key} is archived. Everything it recorded is kept.`);
              read();
            })
            .catch((e: unknown) => pushNotice(describeError(e)));
        },
      },
      {
        label: "Delete",
        danger: true,
        onSelect: () => {
          void api
            .taskDelete(task.id)
            .then(() => {
              // The worktree a launch cut stays on disk and the Ledger rows this Task
              // caused are sealed and cannot be removed at all, which is why the notice
              // says what went rather than "deleted".
              pushNotice(`${task.key} and its criteria are gone. Its Ledger rows are not.`);
              read();
            })
            .catch((e: unknown) => pushNotice(describeError(e)));
        },
      },
    ],
    [pushNotice, read],
  );

  const view = (entry: api.TaskCard, column: ColumnId): BoardCardView => {
    const task = entry.task;
    const pill = PILL[task.status];
    // A card in `in_progress` is the board's record of where the work is. Whether an agent
    // is *running* is a different question, and the only honest answer this window has is
    // the Threads it can see: one in another window, or one that has finished, is not
    // something this board may claim to be watching.
    const live =
      task.status === "in_progress" &&
      task.thread_id !== null &&
      deckGroup(threads[task.thread_id]?.state ?? "idle") === "working";
    return {
      id: task.id,
      key: task.key,
      title: task.title,
      description: task.body,
      status: task.status,
      column,
      pill: { ...pill, live },
      criteria: {
        met: entry.criteria.filter((c) => c.met_at !== null).length,
        written: entry.criteria.length,
      },
      // Update 3 puts the port in this row, and it is the one item of the design's five
      // that has a source in this tree. The other four are dropped rather than drawn
      // empty, which is what the pixel authority does with an absent metadata item.
      meta: task.port === null ? [] : [`Port ${task.port}`],
      kebab: menuFor(task),
      kebabReason: NO_LAUNCH,
    };
  };

  const columns: BoardColumnView[] = COLUMNS.map((column) => {
    const held = cards.filter((entry) => columnFor(entry.task.status)?.id === column.id);
    return {
      id: column.id,
      title: column.title,
      count: String(held.length),
      cards: held.map((entry) => view(entry, column.id)),
      add: COLUMN_FEET[column.id],
    };
  });

  // Cards in no column at all, which is `columnFor` answering null: the two terminal
  // statuses. Said rather than silently dropped, because a board that draws four of six
  // cards and says nothing is quietly incomplete about somebody's own work.
  const offBoardCount = cards.filter((entry) => columnFor(entry.task.status) === null).length;

  const working = Object.values(threads).filter(
    (thread) => deckGroup(thread.state) === "working",
  ).length;
  const blocked = cards.filter((entry) => entry.task.status === "blocked").length;
  const approved = specs.filter((row) => row.approved_at !== null).length;

  const stats: BoardStat[] = [
    // Threads this window holds, not cards in progress. The label says "agents", and an
    // agent is a thing that is running somewhere this window can see.
    { tone: "cyan", value: String(working), label: "Agents active", live: working > 0 },
    ...(specProblem === null
      ? [{ tone: "green" as const, value: String(approved), label: "Specs approved" }]
      : []),
    // No `live`. A blocked card is stopped, and a glow on a count of stopped things is
    // exactly the ambient glow on something idle that the instant rejects name.
    { tone: "amber", value: String(blocked), label: "Blocked" },
  ];

  const absences: BoardAbsence[] = [
    ...FIXED_ABSENCES,
    ...(specProblem === null
      ? []
      : [
          {
            what: "Specs approved",
            because: `The Specs in this project could not be listed, so the chip would be a count of nothing rather than a count of none: ${specProblem}`,
          },
        ]),
  ];

  return {
    kicker: "board",
    title: "Board",
    line: "Every Task in this project, in the column its status puts it in.",
    loaded,
    problem,
    stats,
    columns,
    offBoard:
      offBoardCount === 0
        ? null
        : offBoardCount === 1
          ? "One card is done or cancelled and is drawn in no column: a finished card leaves the board when its branch merges."
          : `${offBoardCount} cards are done or cancelled and are drawn in no column: a finished card leaves the board when its branch merges.`,
    empty: loaded && problem === null && cards.length === 0,
    absences,
    reload: read,
  };
}
