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
 * The pointer gesture in `lib/boarddrag.ts` chooses a column, whose dropStatus is the
 * write. In progress asks for launch consent; arriving in Review files a Pr gate.
 * A reviewed card leaves through the verdict bar, which owns its post-conditions.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { COLUMNS, columnFor, type Column, type ColumnId, type TaskStatus } from "../../lib/board";
import type { BoardDragTarget } from "../../lib/boarddrag";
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
   * Which glyph goes in the disc, as a name rather than an element.
   *
   * A hook decides the words on a surface and never the pictures, so this is the name of
   * the thing being counted and `BoardSurface` maps it to one of `icons.tsx`'s glyphs.
   * The mockup leaves its own `s.icon` a slot with nothing behind it, so the three are
   * chosen at the call site and said here.
   */
  glyph: "agents" | "specs" | "blocked";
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
  kebabReason?: string;
}

/** One column: what it is called, how many cards it holds, and what its foot offers. */
export interface BoardColumnView {
  id: ColumnId;
  title: string;
  /** The count as the mono pill draws it. */
  count: string;
  cards: BoardCardView[];
  /** Review opens its verdict bar; the other feet still explain their absence. */
  add: { label: string; because: string | null; onPress?: () => void };
}

/**
 * A delete somebody has asked for and not yet confirmed.
 *
 * The dialog names the Task and what goes with it, so the count of criteria travels here:
 * "and its criteria" is a different sentence when there are none.
 */
export interface PendingDelete {
  id: string;
  /** The short human key, which is what the dialog names. Never the id. */
  key: string;
  /** How many acceptance criteria go with it. */
  criteria: number;
}

/**
 * Where the keyboard should go once a removed card has left the board.
 *
 * A request rather than a DOM call, because the hook decides *which* element and only the
 * surface knows where it is. `Kebab` closes by focusing its own trigger and a removal
 * deletes the card that trigger lives on, so without this the keyboard lands on
 * `document.body` with other cards still on screen.
 *
 * **A preference and not an instruction**, which is round 2's finding 3. The neighbour is
 * chosen before the write, because afterwards the card is gone and there is nothing left
 * to be beside; by the time the request is applied it may itself have been removed by a
 * second removal that was already in flight. So the request carries the column it was
 * chosen from, and the surface resolves against the cards that actually rendered: the
 * preferred card, else any survivor in that column, else any survivor anywhere, else the
 * heading. A request that named one element and was consumed when it was missing is the
 * same "read before an await, trusted after it" shape as the project snapshot above.
 */
export type BoardFocus =
  | { kind: "card"; id: string; column: ColumnId }
  | { kind: "heading" };

/** Everything the Board surface draws. */
export interface BoardView {
  /** Capability refusals, in addition to the gesture's transition-table answer. */
  refuseColumn: (column: Column, source?: TaskStatus) => string | null;
  dropCard: (id: string, column: Column) => void;
  refuseCard: (target: BoardDragTarget) => void;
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
  /** The delete waiting on a confirmation, or null where none is. */
  pendingDelete: PendingDelete | null;
  pendingLaunch: { id: string; source: "menu" | "card" | "drag" } | null;
  launchCard: (id: string, source: "menu" | "card" | "drag") => void;
  cancelLaunch: () => void;
  /**
   * A launch landed: re-read, move the keyboard, and remember what the Role was called.
   *
   * The Role is the modal's to report because the name exists nowhere else on this side;
   * see `LaunchModal`'s own `onLaunched` and the note on `roleNames` below.
   */
  launched: (task: api.Task, role: api.LaunchRole | null) => void;
  /** Put the dialog away, writing nothing at all. */
  cancelDelete: () => void;
  /** Perform the delete the dialog is about. */
  confirmDelete: () => void;
  /** Where the keyboard should go now, or null where nothing has asked. */
  focus: BoardFocus | null;
  /** Said by the surface once it has moved the keyboard, so the request fires once. */
  focusDone: () => void;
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
 * - **`in_review` is `waiting` and does not glow.** The status alone is no observation
 *   of a blocked process, so a review card carries no activity glow.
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

/** Review has a verdict bar; neither of the other feet creates a Task. */
const COLUMN_FEET: Record<ColumnId, { label: string; because: string | null }> = {
  backlog: {
    label: "Add spec",
    because:
      "Tervin writes no Spec it was not given: a Spec is a file under .tervin/specs/ that " +
      "arrives with the repository, and there is no command here that creates one.",
  },
  in_progress: {
    label: "Add task",
    because:
      "This control does not create Tasks. Approve a plan in Specs, then launch its card.",
  },
  review: { label: "Open verdict bar", because: null },
};

function refuseColumn(column: Column, source?: TaskStatus): string | null {
  // Moving the card is no verdict and cannot close an unanswered Pr gate. Legacy
  // cards use the same bar, whose task_verdict path needs no invented gate answer.
  return source === "in_review" && column.id !== "review"
    ? "A verdict is pending. Answer it in the Review verdict bar before moving this card."
    : null;
}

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
    what: "The role avatar",
    because:
      "The launch preview names the available Roles; cards do not yet draw their " +
      "names or avatars.",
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
  {
    what: "The stat chips' sparklines",
    because:
      "Nothing records what any of these three counts was an hour ago, so a line " +
      "through them would be a shape nobody measured. StatChip draws one where a " +
      "caller has a series, and this caller has none.",
  },
];

export function useBoard(): BoardView {
  const threads = useWorkspace((s) => s.threads);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  /**
   * Which project this board is of, as far as *this window* knows.
   *
   * Subscribed rather than read once. `task_list` is scoped by the host's current project,
   * and the palette opens over this surface without unmounting it, so a mount-only read
   * left the previous project's cards drawn, counted and actionable after a switch, with
   * their action closures live. Archive and Delete then failed the host's own scope check,
   * which is harmless; `taskCreate` takes content rather than an id, so **Duplicate filed
   * the old project's content into the newly selected one**. That is ruling R16 arriving
   * from the interface side: a command scoped correctly on the host is still wrong if the
   * surface hands it something from somewhere else.
   *
   * **This value is not enough on its own and the next one is why.** It is the window's
   * notion of the project and the window's notion is always the later of the two.
   */
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  /**
   * How many switches have begun, which is the only thing here that moves at the right
   * moment.
   *
   * The host writes `state.project_root` inside `set_project_root` and inside
   * `follow_project_root`, and an opened `tervin://project` link is a report of a move it
   * has already made. Between that and `refreshEnvironment` landing, `project` above and
   * any snapshot taken from it **both name the project being left**, so a guard comparing
   * the two passes, the read generation is unchanged, and a write chosen in that window
   * lands on the new project with the old project's content.
   *
   * That is not hypothetical and it is not what the first fix round caught: that round
   * compared the window against itself and was right about the wrong question.
   * `store.ts`'s `projectSwitches` is the answer, bumped before the host is asked, and
   * `lib/projectswitch.test.ts` is what holds all three routes to bumping it.
   */
  const switches = useWorkspace((s) => s.projectSwitches);

  /**
   * Which read this hook is waiting for.
   *
   * The same counter `useSpecs` carries, and for the same reason: a reload started while
   * the first read is still out has two answers coming, and the older one must not land on
   * top of the newer. A generation rather than a flag, because the question is not "is one
   * in flight" but "is *this* the one still wanted".
   *
   * It covers the project switch as well, because a switch starts a read and a read bumps
   * this. That is asserted rather than assumed: see the note at `wanted` below for what a
   * second guard against it cost and why it is not here.
   */
  const reading = useRef(0);
  const [cards, setCards] = useState<api.TaskCard[]>([]);
  const [specs, setSpecs] = useState<api.SpecSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [specProblem, setSpecProblem] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [launching, setLaunching] = useState<BoardView["pendingLaunch"]>(null);
  const [focus, setFocus] = useState<BoardFocus | null>(null);
  /**
   * What each Role this window has watched a launch use is called, by id.
   *
   * **It is here because the board's own listing carries ids and no names.** A `TaskCard`
   * has `task.role_id`, and the only command on this side that answers with a Role's name
   * is `launch_preview`, which is a per-Task consent snapshot that does git work — not
   * something to call to read a label. So the name arrives the one way it is honestly
   * available: the modal reports the Role it launched under, out of the preview the host
   * composed and the person consented to, and this remembers it.
   *
   * **What that makes it is a record of observations, never a lookup table.** A Role this
   * window has never seen the host name is absent, the link below writes nothing for it,
   * and ruling R5 then has the card draw no role word at all. That is the honest state and
   * it is the ordinary one: a Thread from a previous window, or one somebody started in the
   * composer, has no Role on it and never acquires a word here.
   *
   * It goes when the project does, with the cards, because Role ids are the board's and the
   * board is the project's. A Role renamed after a launch keeps the name this window was
   * told, which is what it observed; the next launch under it corrects the record.
   */
  const [roleNames, setRoleNames] = useState<Record<string, string>>({});

  /**
   * The project the cards on screen are of, compared during render.
   *
   * React's own "adjust state when a value changes" pattern, and it is here rather than in
   * an effect because an effect runs *after* a frame: the previous project's cards would be
   * drawn once, with their menus openable, on the surface the window opens on. Clearing
   * during render means there is no frame in which a stale card exists.
   *
   * **Keyed on the switch as well as on the root, and the switch is the half that matters.**
   * The root changes when the window catches up, which is a round trip after the host moved;
   * the switch changes before the host is asked. Clearing on the root alone left the whole
   * gap drawable, which is what round 2 found. Clearing on the switch alone would miss a
   * root that moved without one, which is a route that forgot to say so, and
   * `lib/projectswitch.test.ts` is what makes that a failing test rather than a silence.
   *
   * **It clears what is drawn and deliberately does not touch the generation counter.**
   * The two are different rules: this one is "no stale card is ever on screen", which the
   * clear answers, and the other is "no stale answer ever lands", which the next read's own
   * bump already answers. Invalidating here as well would give the second rule a defence
   * nothing can reach and nothing can test, and a mutation pass is what established that
   * rather than an argument: every mutation of the redundant guard left the suite green.
   */
  const [drawnAt, setDrawnAt] = useState(() => `${switches}\u0000${project ?? ""}`);
  const here = `${switches}\u0000${project ?? ""}`;
  if (here !== drawnAt) {
    setDrawnAt(here);
    setCards([]);
    setSpecs([]);
    setLoaded(false);
    setProblem(null);
    setSpecProblem(null);
    // A dialog about a card in the project that has just been left has nothing to confirm,
    // and confirming it would send a delete for a Task the host no longer scopes to.
    setDeletingId(null);
    setLaunching(null);
    setFocus(null);
    // Role ids belong to the board they were read from, and a board is a project's. Two
    // projects' Roles sharing an id would otherwise label one project's Thread with the
    // other's word.
    setRoleNames({});
  }

  /**
   * Read the board, and resolve once the answer has landed or been discarded.
   *
   * It returns a promise because the removal paths need it: focus may only be moved to a
   * neighbouring card *after* the card that went has left the tree, and "after the read"
   * is the moment that is true.
   */
  const read = useCallback(async (): Promise<void> => {
    const mine = ++reading.current;
    /**
     * Whether this answer is still the one wanted.
     *
     * **One guard, and it covers the project switch too**, which took a mutation run to
     * establish rather than an argument. A project change re-runs the effect below, the new
     * read bumps this counter, and an answer about the old project therefore arrives
     * already superseded. A second comparison against the project was written here first
     * and every mutation of it left the suite green, because no reachable state exists in
     * which the generation matches and the project has moved. A guard nothing can reach is
     * a guard nothing can test, which is entry 1 of `recurring-defects.md` in the code
     * rather than in a test, so it is gone and this sentence is what it left behind.
     */
    const wanted = () => reading.current === mine;
    // The Spec list is a second read and a second failure: it feeds one chip, and a
    // project whose Specs cannot be listed still has a board worth drawing. Started here
    // and deliberately not awaited below, so a slow spec walk cannot hold up the cards.
    void api
      .specList()
      .then((found) => {
        if (!wanted()) return;
        setSpecs(found);
        setSpecProblem(null);
      })
      .catch((e: unknown) => {
        if (!wanted()) return;
        setSpecs([]);
        setSpecProblem(describeError(e));
      });
    try {
      const found = await api.taskList();
      if (!wanted()) return;
      setCards(found);
      setProblem(null);
    } catch (e: unknown) {
      if (!wanted()) return;
      // Kept rather than swallowed, and the cards are left as they were: an empty board
      // drawn over a read that failed says this project has nothing in it, which is a
      // different fact from not knowing.
      setProblem(describeError(e));
    }
    if (!wanted()) return;
    setLoaded(true);
  }, []);

  // Read on mount, and again whenever the project changes. Not a poll: a card changes when
  // somebody moves it, and a board that re-read every second would be a read nobody asked
  // for on the surface every launch opens on.
  useEffect(() => {
    // Both say *when* to read and neither says what to read: the query is scoped in the
    // host, and a project named on this side would be a second answer to a question the
    // host has already answered. Referenced here rather than only in the list below so the
    // dependencies are what they look like.
    //
    // `switches` is not optional and leaving it out is a bug this file's own test caught:
    // the render clear above keys on it, so without it a switch emptied the board and
    // nothing ever read it again. A switch the host then refuses is the case that makes it
    // visible, because the root never changes and there is no other edge to read on.
    void project;
    void switches;
    void read();
  }, [read, project, switches]);

  /**
   * Carry each Task's Role onto the Thread it launched. Ruling R5's one link.
   *
   * Nothing in the event vocabulary carries a Role — a runtime has never heard of one — so
   * the fact exists in exactly one place, the board's own `task.role_id`, and has to be put
   * on the Thread by hand. **This surface is the seam and not the launch**, because a launch
   * returns a `Task` and the Thread arrives later, through `thread://launched` and
   * `upsertThread`: writing at the moment of consent would write onto a Thread that is not
   * there yet. The board re-reads on every change and this hook is subscribed to `threads`,
   * so whichever of the two lands second is what runs this.
   *
   * **A name this window watched the host give, or nothing.** `roleNames` above is the whole
   * of what may be drawn as a word; a Task whose Role this window cannot name writes no
   * link, and R5 then has the card draw no role element rather than a grey placeholder.
   *
   * Idempotent on purpose, since writing `threads` is what re-runs it: a link already on the
   * Thread is not written again, and a pass with nothing to write touches no state at all.
   */
  useEffect(() => {
    const links = cards.flatMap((entry) => {
      const { thread_id: threadId, role_id: roleId } = entry.task;
      if (threadId === null || roleId === null) return [];
      const name = roleNames[roleId];
      return name === undefined ? [] : [{ threadId, role: { id: roleId, name } }];
    });
    if (links.length === 0) return;
    useWorkspace.setState((s) => {
      const next = { ...s.threads };
      let wrote = false;
      for (const link of links) {
        const held = next[link.threadId];
        // Absent is the ordinary case rather than an error: the Task claims a Thread the
        // moment it launches, and this window may never have been told about that Thread —
        // it can belong to another window, or have been forgotten since.
        if (!held) continue;
        if (held.role?.id === link.role.id && held.role.name === link.role.name) continue;
        next[link.threadId] = { ...held, role: link.role };
        wrote = true;
      }
      return wrote ? { threads: next } : {};
    });
  }, [cards, roleNames, threads]);

  /**
   * Whether the project is still the one this closure was built for.
   *
   * The guard on every write. Clearing during render closes almost all of the window, and
   * this closes the rest: a menu row chosen in the same tick as a project change carries a
   * Task the host no longer scopes to, and `taskCreate` in particular takes content rather
   * than an id, so it would succeed against the wrong board.
   */
  const sameProject = (): boolean => {
    const now = useWorkspace.getState();
    // **The switch first, because the root is the answer that arrives late.** Comparing
    // roots alone is what round 2 falsified: while a switch is in flight the store's root
    // and this render's snapshot both name the project being left, so the comparison
    // passes and the write lands on the project the host has already moved to.
    return (
      now.projectSwitches === switches &&
      (now.environment?.project_root ?? null) === project
    );
  };

  /**
   * The same question with the sentence attached, for a control that is about to write.
   *
   * Split from `sameProject` because the two askers want different things from a `false`:
   * a control that refuses owes the reader a reason, and a focus move that declines to
   * happen owes nothing at all. Saying "nothing was done to that card" after a removal
   * that succeeded would be the interface reporting a refusal that never occurred.
   */
  const stillThisProject = (): boolean => {
    if (sameProject()) return true;
    pushNotice(
      "The project moved while that menu was open, so nothing was done to that card.",
    );
    return false;
  };

  const launchCard: BoardView["launchCard"] = (id, source) => {
    if (!stillThisProject()) return;
    if (cards.find((entry) => entry.task.id === id)?.task.status === "in_review") {
      useWorkspace.getState().setSurface("review");
      return;
    }
    setLaunching({ id, source });
  };

  const dropCard = async (id: string, column: Column): Promise<void> => {
    // Like every menu write, a drag holds the render in which it began. The switch
    // counter changes before the host moves, even while the old root is still drawn.
    if (!sameProject()) {
      pushNotice("The project moved during that drag, so nothing was done to that card.");
      return;
    }
    // A column can draw several statuses. Returning to it preserves the actual status,
    // even when its dropStatus differs, and never needs an arrival workflow.
    const held = cards.find((entry) => entry.task.id === id);
    if (held && columnFor(held.task.status)?.id === column.id) return;
    const refusal = refuseColumn(column, held?.task.status);
    if (refusal !== null) {
      pushNotice(refusal);
      return;
    }
    if (column.id === "in_progress") {
      launchCard(id, "drag");
      return;
    }
    try {
      await api.taskMove(id, column.dropStatus);
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    // No optimistic card: the host validates the write. A completion on a project we
    // have since left must not start a read that supersedes the new board's own read.
    if (sameProject()) await read();
  };

  /**
   * Where the keyboard goes once `id` has left the board.
   *
   * The card after it in the same column, the one before it where it was last, and the
   * board's own heading where it was the only one. Computed before the write rather than
   * after, because afterwards the card is gone and there is nothing left to be beside.
   */
  const neighbourOf = (id: string): BoardFocus => {
    const going = cards.find((entry) => entry.task.id === id);
    const column = going ? columnFor(going.task.status)?.id : undefined;
    if (column === undefined) return { kind: "heading" };
    const siblings = cards.filter((entry) => columnFor(entry.task.status)?.id === column);
    const at = siblings.findIndex((entry) => entry.task.id === id);
    const next = siblings[at + 1] ?? siblings[at - 1];
    return next ? { kind: "card", id: next.task.id, column } : { kind: "heading" };
  };

  /**
   * Take a card off the board, then put the keyboard somewhere that still exists.
   *
   * `Kebab` closes by focusing its own trigger, and a successful removal deletes the card
   * that trigger lives on, so focus landed on `document.body` even with other cards beside
   * it. The order matters: the write, then the read, then the focus, because the neighbour
   * is only reachable once the removal has rendered.
   */
  const removeThen = async (
    id: string,
    write: () => Promise<unknown>,
    said: string,
  ): Promise<void> => {
    if (!stillThisProject()) return;
    const landing = neighbourOf(id);
    try {
      await write();
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    pushNotice(said);
    await read();
    // Asked again after the await rather than trusted from before it, and silently: the
    // removal succeeded against the project that was open when it started, so there is no
    // refusal to report. This only decides whether the keyboard is moved on a board that
    // has since become somebody else's, where it would land on nothing.
    if (!sameProject()) return;
    setFocus(landing);
  };

  /**
   * One card's own actions, and every one of them either runs or says why it will not.
   *
   * The design's menu is six rows. Four of them exist here: Start agent run opens its
   * consent dialog, and Duplicate, Archive and Delete, which the
   * `task_*` commands perform. The other two open a place rather than act: Edit spec
   * would land on Specs with nothing selected, because the selection is that surface's own
   * state, and View trail would land on Runs, which is not built, so both are named in
   * the surface's absences instead of drawn as rows that appear to do something.
   *
   * A plain function rather than a `useCallback`, and that is finding 2's lesson rather
   * than a tidy-up: every closure below holds *this* render's project and cards, so there
   * is no dependency list for one of them to go stale behind.
   */
  const menuFor = (entry: api.TaskCard): KebabItem[] => {
    const task = entry.task;
    return [
      { label: task.status === "in_review" ? "Open verdict bar" : "Start agent run", onSelect: () => launchCard(task.id, "menu") },
      {
        label: "Duplicate",
        onSelect: () => {
          void duplicate(entry);
        },
      },
      {
        label: "Archive",
        disabled: task.status === "in_review",
        onSelect: () => {
          void removeThen(
            task.id,
            () => api.taskArchive(task.id),
            `${task.key} is archived. Everything it recorded is kept.`,
          );
        },
      },
      {
        label: "Delete",
        danger: true,
        // Asks rather than deletes. The host cascades to the criteria, the transitions,
        // the verdicts and the gate requests, there is no undo, and Archive is the
        // reversible path one row above. A product whose premise is classifying risk and
        // gating what somebody is about to do cannot put that behind one click.
        onSelect: () => {
          if (!stillThisProject()) return;
          setDeletingId(task.id);
        },
      },
    ];
  };

  /**
   * File a copy of a card, with the acceptance criteria somebody wrote.
   *
   * **The criteria travel with it and the Task is not filed without them.** Copying the
   * Task alone produced a card with no meter, and a card with no meter is how this product
   * says *nobody wrote criteria for this*, which would be a false statement about a copy of
   * a Task that has three. There is no host command that files both in one transaction, so
   * the compensation is here: a criteria write that fails takes the new card with it, and
   * the notice says the copy was not filed rather than reporting a success that is half a
   * card. Where even the removal fails, the sentence says so, because a half-copy left on
   * the board is a fact the reader has to know about.
   *
   * Fresh ids and nothing met: a `CriterionDraft` with no `id` is minted anew by the host
   * and `met` left absent is `met_at IS NULL`, so the copy starts at zero of however many
   * were written. A duplicate that inherited the moments somebody met the originals would
   * be claiming work that was done on a different Task.
   */
  const duplicate = async (entry: api.TaskCard): Promise<void> => {
    if (!stillThisProject()) return;
    const task = entry.task;
    let copy: api.TaskCard;
    try {
      // The host decides where a new card lands, which is ruling R5 with decision 25: a
      // draft carries no status and no key. So a duplicate of a card in review is filed
      // wherever a new Task under that Spec belongs, and this does not pretend otherwise
      // by copying the status across.
      copy = await api.taskCreate({
        specId: task.spec_id ?? undefined,
        title: task.title,
        body: task.body,
        roleId: task.role_id ?? undefined,
        executionMode: task.execution_mode,
        isolation: task.isolation,
      });
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    if (entry.criteria.length > 0) {
      try {
        await api.taskCriteriaSet(
          copy.task.id,
          entry.criteria.map((criterion) => ({
            text: criterion.text,
            testName: criterion.test_name ?? undefined,
          })),
        );
      } catch (e: unknown) {
        try {
          await api.taskDelete(copy.task.id);
          pushNotice(
            `${task.key} was not copied: its acceptance criteria could not be written, ` +
              `and the half-made card was removed. ${describeError(e)}`,
          );
        } catch (removal: unknown) {
          pushNotice(
            `${copy.task.key} is on the board without ${task.key}'s acceptance criteria ` +
              `and could not be removed. ${describeError(removal)}`,
          );
        }
        await read();
        return;
      }
    }
    pushNotice(
      entry.criteria.length === 0
        ? `Filed ${copy.task.key}, a copy of ${task.key}.`
        : `Filed ${copy.task.key}, a copy of ${task.key} with its ` +
          `${entry.criteria.length} acceptance criteria, none met.`,
    );
    await read();
  };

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
      kebab: menuFor(entry),
      kebabReason: task.status === "in_review"
        ? "A verdict is pending. Answer it in the Review verdict bar before archiving this Task."
        : undefined,
    };
  };

  const columns: BoardColumnView[] = COLUMNS.map((column) => {
    const held = cards.filter((entry) => columnFor(entry.task.status)?.id === column.id);
    return {
      id: column.id,
      title: column.title,
      count: String(held.length),
      cards: held.map((entry) => view(entry, column.id)),
      add: {
        ...COLUMN_FEET[column.id],
        ...(column.id === "review" ? { onPress: () => {
          if (stillThisProject()) useWorkspace.getState().setSurface("review");
        } } : {}),
      },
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
    { tone: "cyan", value: String(working), label: "Agents active", glyph: "agents", live: working > 0 },
    ...(specProblem === null
      ? [{ tone: "green" as const, value: String(approved), label: "Specs approved", glyph: "specs" as const }]
      : []),
    // No `live`. A blocked card is stopped, and a glow on a count of stopped things is
    // exactly the ambient glow on something idle that the instant rejects name.
    { tone: "amber", value: String(blocked), label: "Blocked", glyph: "blocked" },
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

  /**
   * The card the confirmation is about, derived from the cards on screen now.
   *
   * **Not a snapshot taken when the row was chosen**, which was the third instance of the
   * same shape: the dialog says how many acceptance criteria go with the Task, and a count
   * copied at the click is a claim about the board as it was rather than as it is. Derived,
   * the sentence is always about what is there.
   *
   * `null` where the id is no longer on the board, which closes the dialog. A confirmation
   * about a card that has left is a question nobody can answer usefully, and the alternative
   * is a Delete button standing over a Task this board no longer holds.
   */
  const deleting = deletingId === null
    ? null
    : cards.find((entry) => entry.task.id === deletingId) ?? null;

  return {
    refuseColumn,
    dropCard: (id, column) => { void dropCard(id, column); },
    refuseCard: (target) => {
      const reason = target.reason ?? "no reason was recorded";
      const punctuation = /[.!?]$/.test(reason) ? "" : ".";
      const available = target.availableColumns.length === 0
        ? "No destination column is available right now."
        : `You can drop this card into: ${target.availableColumns.map((column) => column.title).join(", ")}.`;
      pushNotice(
        `Cannot drop into ${target.column.title}: ${reason}${punctuation} ` +
        available,
      );
    },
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
    reload: () => {
      void read();
    },
    pendingLaunch: launching && cards.some((entry) => entry.task.id === launching.id) ? launching : null,
    launchCard,
    cancelLaunch: () => setLaunching(null),
    launched: (task, role) => {
      if (!sameProject()) return;
      // Before the read, so the first pass of the link effect above already has the word.
      if (role !== null) {
        setRoleNames((known) =>
          known[role.id] === role.name ? known : { ...known, [role.id]: role.name },
        );
      }
      void read().then(() => {
        if (!sameProject()) return;
        // Moving columns remounts the card, so the modal's old element cannot receive
        // focus. Resolve the surviving card after the host's refreshed status renders.
        const column = columnFor(task.status)?.id;
        setFocus(column ? { kind: "card", id: task.id, column } : { kind: "heading" });
      });
    },
    pendingDelete: deleting && {
      id: deleting.task.id,
      key: deleting.task.key,
      criteria: deleting.criteria.length,
    },
    cancelDelete: () => setDeletingId(null),
    confirmDelete: () => {
      if (!deleting) return;
      const going = deleting.task;
      setDeletingId(null);
      void removeThen(
        going.id,
        () => api.taskDelete(going.id),
        // The worktree a launch cut stays on disk and the Ledger rows this Task caused are
        // sealed and cannot be removed at all, which is why the notice says what went
        // rather than "deleted".
        `${going.key} and its criteria are gone. Its Ledger rows are not.`,
      );
    },
    focus,
    focusDone: () => setFocus(null),
  };
}
