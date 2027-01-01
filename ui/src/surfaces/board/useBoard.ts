/**
 * The Board's hook: the cards, the counts, and every sentence the surface says.
 *
 * Board is the surface that answers "what is going on" without being asked, and it was
 * what every launch opened on until `store.ts` moved the launch to the Terminal. That
 * makes it the surface where a number nobody measured does the most damage, and most of
 * what is written below is about refusing to draw one.
 *
 * **The columns are not this module's.** `lib/board.ts` mirrors `crates/tervin-work/src/
 * status.rs`, `board.transitions.test.ts` binds the two, and a column table written here
 * would be the third copy and the one nothing checks. So the board draws `DRAWN_COLUMNS`,
 * which is `COLUMNS` under the design's titles with Done after it, and never a table of
 * its own.
 *
 * **What the design draws and this tree cannot is named rather than dropped**, which is
 * ruling R10. Since the fidelity pass it is named in `specs/048-redesign-shadcn/gaps.md`
 * rather than in a panel at the foot of the board, which the design does not draw.
 *
 * **A failed read is not an empty board.** "Nothing on the board yet" is a claim about
 * the project; "the board could not be read" is a claim about Tervin. The surface draws
 * whichever is true and never the first for the second.
 *
 * The pointer gesture in `lib/boarddrag.ts` chooses a column, whose dropStatus is the
 * write. In progress asks for launch consent; arriving in Review files a Pr gate.
 * A reviewed card leaves through the verdict bar, which owns its post-conditions.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import {
  COLUMNS,
  DRAWN_COLUMNS,
  drawnColumnFor,
  type Column,
  type DrawnColumnId,
  type TaskStatus,
} from "../../lib/board";
import type { BoardDragTarget } from "../../lib/boarddrag";
import { overlapLines } from "../../lib/overlap";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";
import { announceVerdictRequest, pushVerbToast, showThreadInTerminal } from "../../lib/toastverbs";
import { t } from "../../lib/strings";
import { formatClock } from "../../lib/time";
import { isWardenStep } from "../../lib/useWarden";
import type { RowMenuItem as KebabItem } from "../../design/tervin/RowMenu";
import type { GlyphState } from "../../design/tervin/StateGlyph";
import { useHostRead } from "../review/useHostRead";
import { testsLine, useLastTests, type TestsLine } from "../review/testsline";
import { arenaLine, boardGlyph, laneViews, type LaneView } from "./lanes";

/**
 * Who is working on a card, as far as this window can say.
 *
 * `unseen` is a Task that names a Thread this window does not hold: one from another
 * window, or one since forgotten. Saying "No agent" there would be false, and drawing a
 * state would be a claim about a process nobody here is watching.
 */
export type BoardAgent =
  | { kind: "none" }
  | { kind: "unseen" }
  /** On a host (spec 045): the card's remote lines say where and how it stands. */
  | { kind: "remote" }
  | {
      kind: "thread";
      name: string;
      /** Null where Tervin cannot say what it is doing: the name is drawn alone. */
      glyph: GlyphState | null;
      /** Where a press on a waiting badge goes: the pane, or Agents. */
      go: () => void;
    };

/** A Role's avatar from its name: the first letter, drawn beside the name said in words. */
function roleOf(role: api.Role | undefined): BoardCardView["role"] {
  return role ? { name: role.name, colour: role.colour, letter: [...role.name][0]!.toUpperCase() } : null;
}

export function sliceState(body: string, states: ReadonlyMap<string, string>): string | null {
  const match = api.unknotSliceOf(body);
  return match ? states.get(match.slice) ?? null : null;
}

/** One card, with every word it draws already decided. */
export interface BoardCardView {
  /** The last test result the card's agent recorded (spec 048 T075), or null. */
  tests: TestsLine | null;
  slice: { label: string; map: api.UnknotMap } | null;
  id: string;
  /** The short human key, `TERV-14` style. Not the id. */
  key: string;
  title: string;
  status: TaskStatus;
  column: DrawnColumnId;
  /** The last segment of the project root the Task belongs to. */
  repo: string;
  /**
   * The status in a word, where the column's title does not already say it.
   *
   * To do holds three statuses and In progress two, so a card whose status is not the
   * column's own keeps its word: a held card and a blocked one are told apart by it.
   */
  statusWord: string | null;
  orbit: { pill: string; cost: string | null } | null;
  /** A branch stack-partner cut, and what Tervin observed on it (spec 026 US6). */
  partner: { cutBy: string; sentence: string } | null;
  /** The run SCF was asked for from it, said as SCF's (spec 042 US4). */
  scf: string | null;
  /** Done or Cancelled, for a card in the Done column. */
  ended: "done" | "cancelled" | null;
  /**
   * The acceptance criteria as a count, or null where nobody wrote any.
   *
   * A count rather than a bar: the brief draws no bar, and "1 of 2 criteria met" says the
   * same thing with its denominator in words.
   */
  criteria: string | null;
  /** Its token limit and what was used of it, or null where nobody set one. */
  tokens: string | null;
  /** What it waits on, in the host's words, or null where it may start. */
  waitsOn: string | null;
  /** The handoff its Role's rule asks for, and the press that opens its preview; null where none is. */
  handoff: { line: string; launch: () => void } | null;
  /** "2 open questions on glow-chrome": its Spec's open questions, or null where none are (spec 032). */
  questions: string | null;
  /** "#9 closed on GitHub": its issue as GitHub was last read, or null where it has none. */
  issue: string | null;
  /** "Port 4001": the port recorded on the Task at launch, or null before one is. */
  port: string | null;
  /**
   * A Task on a host (spec 045), in the host's words: "on <alias>", "not gated by Tervin",
   * and its reach or the supervisor's report. Null for a Task on this machine.
   */
  remote: {
    lines: string[];
    /** Reconnect to its host: one press, one host. */
    reconnect: () => void;
    /** Fetch its branch, offered only once tmux said the run ended or its session is gone. */
    fetch: (() => void) | null;
    /** "Resume on <alias>": a press where the CLI can resume, its note where it cannot. */
    resume: { label: string; press: (() => void) | null; note: string | null } | null;
    /** Its agent was moved there, or may have been: then the person can carry on here anyway. */
    moved: { words: string; giveUp: (() => void) | null } | null;
  } | null;
  /**
   * What this card shares with another, one sentence each: files another live checkout also
   * changed per git, a port two Tasks are recorded on, a port another live Task's
   * Block mentioned listening on (spec 012, US7). "Recorded" and "mentioned", never "in
   * use": no socket is probed.
   */
  shared: string[];
  /** The project's checks on its work, or null where none has run on what it holds now. */
  checks: {
    /** One sentence for each that ran, in order: "test: exit 1". */
    lines: string[];
    running: boolean;
    /** The one that stopped the rest, by name, once nothing is running. */
    stoppedAt: string | null;
    sendBack: (() => void) | null;
    runAgain: (() => void) | null;
  } | null;
  agent: BoardAgent;
  /**
   * The Role the Task holds now, by the name this project's list gives it, or null: none, or
   * one the list does not hold (D:132's letter avatar; never an id as a word).
   */
  role: { name: string; colour: string; letter: string } | null;
  /** Its arena's lanes and the line above them (spec 031), or null where it has none. */
  arena: { line: { text: string; waiting: boolean } | null; lanes: LaneView[] } | null;
  /** Open the Spec this Task was filed under, or null for a Task filed under none. */
  openSpec: (() => void) | null;
  /** Assign an agent: the launch consent dialog. Null where a launch is not the next step. */
  assign: (() => void) | null;
  /** Open Review, for a card waiting on a verdict. */
  openReview: (() => void) | null;
  /**
   * Open a terminal in the worktree the launch cut, or bring its tab forward (spec 051,
   * US8). Null before a launch has cut one: nothing opens in the project root as though it
   * were the worktree.
   */
  openTerminal: (() => void) | null;
  /** A click on the card's body: its Thread in the Terminal, or null where it only selects. */
  openThread: (() => void) | null;
  /** What that click does, as the card's title. */
  clickWhy: string;
  /** Whether the card can be picked up. A finished card is moved by nothing on this board. */
  movable: boolean;
  kebab: KebabItem[];
  kebabReason?: string;
}

/** One column: what it is called, how many cards it holds, and where a drop goes. */
export interface BoardColumnView {
  id: DrawnColumnId;
  title: string;
  count: string;
  cards: BoardCardView[];
  /** The Rust column a drop here moves a card by, or null for Done, which takes none. */
  drop: Column | null;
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
  | { kind: "card"; id: string; column: DrawnColumnId }
  | { kind: "heading" };

/** Everything the Board surface draws. */
export interface BoardView {
  sliceProblem: string | null;
  /** Capability refusals, in addition to the gesture's transition-table answer. */
  refuseColumn: (column: Column, source?: TaskStatus) => string | null;
  dropCard: (id: string, column: Column) => void;
  refuseCard: (target: BoardDragTarget) => void;
  /** False until the first read has answered either way. Nothing is claimed before. */
  loaded: boolean;
  /** Why the cards could not be read, in the host's own words. */
  problem: string | null;
  columns: BoardColumnView[];
  /** How many cards have a status no column holds, and which, or null where none do. */
  offBoard: string | null;
  /** True once the read has answered and this project has no cards at all. */
  empty: boolean;
  /** Read the board again. The one way out of a failed read. */
  reload: () => void;
  /** The delete waiting on a confirmation, or null where none is. */
  pendingDelete: PendingDelete | null;
  /** The Send back waiting on a note, or null where none is. */
  pendingSendBack: {
    key: string;
    /** What the check found, for a person to read and change before it is sent. */
    note: string;
    /** Ends with the dialog closed, or with it open and a notice saying why. */
    send: (note: string) => Promise<void>;
    cancel: () => void;
  } | null;
  pendingLaunch: { id: string; source: "menu" | "card" | "drag"; purpose?: "grill" | "arena" | "handoff" } | null;
  pendingOrbit: { id: string } | null;
  cancelOrbit: () => void;
  pendingPartner: { id: string } | null;
  cancelPartner: () => void;
  pendingScf: api.TaskCard | null;
  cancelScf: () => void;
  /** The Task whose agent is to be moved to another machine (spec 063), and what follows a move. */
  pendingMove: api.TaskCard | null;
  cancelMove: () => void;
  moved: (alias: string) => void;
  /** The Task whose leased SCF run is open (#328). */
  pendingLease: api.TaskCard | null;
  cancelLease: () => void;
  orbitLaunched: () => void;
  launchCard: (id: string, source: "menu" | "card" | "drag") => void;
  cancelLaunch: () => void;
  /** A launch landed: re-read and move the keyboard. The host writes the Thread's Role. */
  launched: (task: api.Task, lanes?: api.LaneLaunched[]) => void;
  /** Put the dialog away, writing nothing at all. */
  cancelDelete: () => void;
  /** The Task whose token limit is being set, or null. */
  pendingLimit: { id: string; key: string; limit: number | null } | null;
  /** Put that dialog away, writing nothing. */
  cancelLimit: () => void;
  /** Set that limit, or take it off with null. */
  setLimit: (limit: number | null) => void;
  /** Perform the delete the dialog is about. */
  confirmDelete: () => void;
  /** Where the keyboard should go now, or null where nothing has asked. */
  focus: BoardFocus | null;
  /** Said by the surface once it has moved the keyboard, so the request fires once. */
  focusDone: () => void;
}

/**
 * The word a card's status is drawn as, where its column's title does not say it.
 *
 * - **`ready` reads "Held".** Nothing promotes a Task into it, because `spec_approve`
 *   promotes into `ready_for_agent`, so a card sitting there is one somebody put by hand,
 *   and `status.rs` says the board labels it that way for exactly that reason.
 * - **`backlog` reads "Backlog"**: the Spec above it is not approved, which is decision 25.
 * - **`done` and `cancelled` are drawn as a glyph and a word** in the Done column instead.
 */
const STATUS_WORD: Record<TaskStatus, string | null> = {
  get backlog() { return t("board.backlog2"); },
  get ready() { return t("board.held"); },
  ready_for_agent: null,
  in_progress: null,
  in_review: null,
  get blocked() { return t("board.blocked"); },
  done: null,
  cancelled: null,
};

/**
 * Whether a card waits on its Spec's open questions (spec 032): only where its status says a
 * position on the board, so a running or reviewed card keeps the word its own state gives it.
 * A grilled card is In progress with nothing running, and what its own Grill asked is its state.
 */
function clarifying(entry: api.TaskCard): boolean {
  const { status } = entry.task;
  return (
    (entry.open_questions ?? 0) > 0 &&
    (status === "backlog" || status === "ready" || status === "ready_for_agent" ||
      (status === "in_progress" && entry.grill_open === true))
  );
}

function refuseColumn(column: Column, source?: TaskStatus): string | null {
  // Moving the card is no verdict and cannot close an unanswered Pr gate. Legacy
  // cards use the same bar, whose task_verdict path needs no invented gate answer.
  return source === "in_review" && column.id !== "review"
    ? t("board.aVerdictIsPendingAnswer")
    : null;
}

/** "1,200 of 50,000 tokens used", or null where the Task has no limit. */
function handoffLine({ to_role: role, because }: api.HandoffReady): string {
  const time = formatClock(because.at);
  return because.kind === "tests_passed"
    ? t("board.handoff.tests", { role, block: because.block_id, time })
    : t("board.handoff.ended", { role, time });
}

function limitLine(tokens: api.TaskCard["tokens"]): string | null {
  if (!tokens?.limit) return null;
  const limit = tokens.limit.toLocaleString();
  return tokens.used === null
    ? t("tokenLimit.card.none", { limit })
    : t("tokenLimit.card", { used: tokens.used.toLocaleString(), limit });
}

/** What a check that did not pass tells the agent whose work it was. */
export function findings(gate: api.TaskGate): string {
  return [
    `The check "${gate.name}" did not pass: ${gate.said}`,
    `Its command: ${gate.command}`,
    gate.output && `The end of what it printed:\n${gate.output}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A Rust column under the title the board draws it with. */
function titleOf(column: Column): string {
  return DRAWN_COLUMNS.find((drawn) => drawn.drop?.id === column.id)?.title ?? column.title;
}

/** The last segment of a path, which is what a card calls its repository. */
function repoOf(root: string): string {
  return root.replace(/\/+$/, "").split("/").pop() || root;
}

/**
 * How many of a Thread's newest Blocks the port warning reads. A server says it is listening
 * when it starts, so the newest are where a mention is; a hundred covers a long agent session
 * and keeps a board read to one bounded query per live Task.
 */
const PORT_BLOCKS_PER_THREAD = 100;

/** A Task an agent is on, in a worktree of its own: the ones whose files and ports collide. */
const isLive = (task: api.Task): boolean =>
  task.thread_id !== null &&
  task.worktree !== null &&
  task.status !== "done" &&
  task.status !== "cancelled";

/**
 * What each card shares with another, by Task id (spec 012, US7).
 *
 * Files: the same overlap report Review and the Thread panel draw (spec 013 FR-005). Ports:
 * a number two Tasks are recorded on, and a number a live Task's Block mentioned listening
 * on. Only observed, recorded or mentioned facts, and the words say which. A read that
 * fails draws no line, which says nothing either way.
 */
async function sharedOn(cards: api.TaskCard[]): Promise<Record<string, string[]>> {
  const live = cards.map((entry) => entry.task).filter(isLive);
  const [report, read] = await Promise.all([
    live.length > 0 ? api.overlapReport().catch(() => null) : null,
    Promise.all(
      live.map(async (task) => ({
        task,
        ran: await api
          .blocksQuery({ thread_id: task.thread_id, sort: "newest_first", limit: PORT_BLOCKS_PER_THREAD })
          .catch(() => [] as api.BlockSummary[]),
      })),
    ),
  ]);
  const out: Record<string, string[]> = {};
  const say = (id: string, line: string) => (out[id] ??= []).push(line);
  for (const { task } of cards) {
    if (!report) break;
    for (const line of overlapLines(report, (checkout) => checkout.task_id === task.id)) say(task.id, line);
  }
  for (const { task } of cards) {
    if (task.port === null) continue;
    for (const { task: other } of cards) {
      if (other.id !== task.id && other.port === task.port) {
        say(task.id, t("board.portIsAlsoRecordedOn", { port: task.port, key: other.key }));
      }
    }
    for (const theirs of read) {
      if (theirs.task.id === task.id) continue;
      const block = theirs.ran.find((b) => b.ports.includes(task.port!));
      if (block) say(task.id, t("board.portIsMentionedListeningIn", { port: task.port, id: block.id, key: theirs.task.key }));
    }
  }
  return out;
}

/** The last run SCF accepted from a Task, and a start since then whose answer was not seen. */
function scfLine(link: api.ScfLink | null | undefined): string | null {
  if (!link) return null;
  const when = (at: string) => new Date(at).toLocaleString();
  return [
    link.run_id && t("scf.card", { id: link.run_id, server: link.server, at: when(link.at) }),
    link.unseen_at && t("scf.card.unseen", { at: when(link.unseen_at) }),
  ].filter(Boolean).join(" ");
}

/** `scf` is whether an SCF server is named and SCF is on for this project, without which nothing about SCF is offered. */
export function useBoard(scf = false): BoardView {
  const threads = useWorkspace((s) => s.threads);
  const pendingApprovals = useWorkspace((s) => s.pendingApprovals);
  const showWaiting = useWorkspace((s) => s.showWaiting);
  const profiles = useWorkspace((s) => s.agents?.profiles);
  /** The name a person gave the profile, or the runtime's id where none answers. */
  const profileName = (thread: ThreadView): string =>
    profiles?.find((profile) => profile.id === thread.profileId)?.name ?? thread.runtimeId;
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
  // Re-read with every read of the board, which is when a card's agent may have run more.
  const lastRun = useLastTests(
    cards.flatMap(({ task }) => (task.thread_id === null ? [] : [task.thread_id])),
    cards,
  );
  // A board with no slice costs no processes, and the cards never wait on Unknot.
  const readSlices = useMemo(() => cards.some(({ task }) => api.unknotSliceOf(task.body ?? ""))
    ? () => api.unknotStatus() : null, [cards]);
  const slices = useHostRead(readSlices);
  const states = useMemo(() => new Map(slices.value?.slices.map(({ id, state }) => [id, state])), [slices.value]);
  /** This project's Role names by id, read beside the cards; null where the read failed. */
  const [rolesById, setRolesById] = useState<Record<string, api.Role> | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [limitingId, setLimitingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [launching, setLaunching] = useState<BoardView["pendingLaunch"]>(null);
  const [orbitId, setOrbitId] = useState<string | null>(null);
  const [orbitRuns, setOrbitRuns] = useState(() => new Map<string, api.OrbitRunView>());
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [scfId, setScfId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [leaseId, setLeaseId] = useState<string | null>(null);
  const [partnerRuns, setPartnerRuns] = useState(() => new Map<string, api.PartnerRun>());
  /**
   * The Send back somebody is writing, as it was when they pressed. Not read off the cards
   * again: a check that runs meanwhile would take the note away from under them.
   */
  const [sendingBack, setSendingBack] = useState<{
    id: string;
    key: string;
    thread: string | null;
    note: string;
    project: string | null;
  } | null>(null);
  const [focus, setFocus] = useState<BoardFocus | null>(null);
  /** [`sharedOn`]'s answer for the cards on screen, by Task id. */
  const [shared, setShared] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let current = true;
    void sharedOn(cards).then((found) => {
      if (current) setShared(found);
    });
    return () => {
      current = false;
    };
  }, [cards]);

  /**
   * The project the cards on screen are of, compared during render.
   *
   * React's own "adjust state when a value changes" pattern, and it is here rather than in
   * an effect because an effect runs *after* a frame: the previous project's cards would be
   * drawn once, with their menus openable. Clearing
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
    setLoaded(false);
    setProblem(null);
    // A dialog about a card in the project that has just been left has nothing to confirm,
    // and confirming it would send a delete for a Task the host no longer scopes to.
    setDeletingId(null);
    setLaunching(null);
    setOrbitId(null);
    setScfId(null);
    setMoveId(null);
    setLeaseId(null);
    setOrbitRuns(new Map());
    setFocus(null);
    setRolesById(null);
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
    try {
      // Neither missing avatars nor an unavailable Orbit host should hide the cards.
      const [found, roles, runs] = await Promise.all([
        api.taskList(), api.roleList().catch(() => null), api.orbitRuns().catch(() => []),
      ]);
      if (!wanted()) return;
      setCards(found);
      // The host lists newest first. Resume and Review use that same run.
      const newest = new Map<string, api.OrbitRunView>();
      for (const run of runs) {
        if (!newest.has(run.task_id)) newest.set(run.task_id, run);
      }
      setOrbitRuns(newest);
      // Only a branch stack-partner cut has a partner run to read.
      const partnered = found.filter((entry) => entry.task.branch?.startsWith("partner/"));
      const partners = await Promise.all(partnered.map((entry) => api.partnerAnswer(entry.task.id).catch(() => null)));
      if (!wanted()) return;
      setPartnerRuns(new Map(partners.flatMap((run) => (run ? [[run.task_id, run] as const] : []))));
      setRolesById(roles && Object.fromEntries(roles.map((view) => [view.role.id, view.role])));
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
  // for.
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


  // The changes nobody on this board makes: a check ended, or wants a person; an agent was
  // launched, from the dialog or by `tervin ctl launch-task`, which has no dialog to read
  // again; Orbit moved a card by its own report; the merge queue finished one.
  useEffect(() => {
    const listening = ["board://checks", "board://handoff", "thread://launched", "board://orbit", "board://scf", api.MERGE_EVENT].map((name) =>
      api.on(name, () => void read()),
    );
    return () => listening.forEach((stop) => void stop.then((done) => done()));
  }, [read]);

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
      t("board.theProjectMovedWhileThat"),
    );
    return false;
  };

  // Nothing is asked of orbit here: the sheet reads the file first, and doctor runs
  // from the sheet on a press, because doctor runs the providers that file names.
  function openOrbit(id: string) {
    if (stillThisProject()) setOrbitId(id);
  }

  async function followScf(run: string) {
    if (!stillThisProject()) return;
    try {
      await api.scfFollow(run);
      pushNotice(t("scf.following", { id: run }));
    } catch (error) {
      pushNotice(describeError(error));
    }
  }

  async function resumeOrbit(id: string) {
    if (!stillThisProject()) return;
    try {
      await api.orbitResume(id);
    } catch (error) {
      pushNotice(describeError(error));
    }
    if (sameProject()) await read();
  }

  /** One press, one host: what its tmux says, and its session as tabs where it listed one. */
  async function reconnectCard(id: string, to?: string) {
    if (!stillThisProject()) return;
    const remote = cards.find(({ task }) => task.id === id)?.remote;
    const alias = to ?? remote?.alias;
    try {
      // tmux's own size when no client states one; the panes resize once drawn.
      const back = await api.remoteReconnect(id, 80, 24);
      if (back.attached && sameProject()) useWorkspace.getState().attachTmuxAsTabs(back.attached, alias);
      // One that never started there takes the remote lines off the card, so it is said here.
      else if (remote?.moved?.unknown) pushNotice(back.report);
    } catch (error) {
      pushNotice(describeError(error));
    }
    if (sameProject()) await read();
  }

  /** The person's own word, with the warning beside the press: nobody asks the machine. */
  async function giveMoveUp(id: string) {
    if (!stillThisProject()) return;
    try {
      await api.agentMoveGiveUp(id);
    } catch (error) {
      pushNotice(describeError(error));
    }
    if (sameProject()) await read();
  }

  /** Why the agent of a card is not moved now, where this window sees it at work. */
  const moveOff = ({ task }: api.TaskCard): string | null => {
    const thread = task.thread_id === null ? undefined : threads[task.thread_id];
    if (thread && thread.runtimeId !== "claude-code") return t("move.off.agent");
    const glyph = thread ? boardGlyph(thread, pendingApprovals) : null;
    if (glyph === "waitingApproval" || glyph === "waitingAnswer") return t("move.off.waiting");
    return glyph === "running" || glyph === "observed" ? t("move.off.working") : null;
  };
  /** Only an agent here, in a worktree of its own. The host refuses the rest and says why. */
  const movesAway = ({ task, remote }: api.TaskCard): boolean =>
    task.status === "in_progress" && task.thread_id !== null && task.worktree !== null && !remote;

  async function resumeCard(id: string) {
    if (!stillThisProject()) return;
    try {
      await api.remoteResume(id);
    } catch (error) {
      pushNotice(describeError(error));
    }
    if (sameProject()) await read();
  }

  async function fetchCard(id: string) {
    if (!stillThisProject()) return;
    try {
      const { left } = await api.remoteFetch(id);
      if (left) pushNotice(left);
    } catch (error) {
      pushNotice(describeError(error));
    }
    if (sameProject()) await read();
  }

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
      pushNotice(t("board.theProjectMovedDuringThat"));
      return;
    }
    // A column can draw several statuses. Returning to it preserves the actual status,
    // even when its dropStatus differs, and never needs an arrival workflow.
    const held = cards.find((entry) => entry.task.id === id);
    if (held && drawnColumnFor(held.task.status)?.drop?.id === column.id) return;
    const refusal = refuseColumn(column, held?.task.status);
    if (refusal !== null) {
      pushNotice(refusal);
      return;
    }
    // An open arena is launched already, and where it was interrupted this is its way to Review.
    if (column.id === "in_progress" && !(held?.arena && held.arena.closed_at === null)) {
      launchCard(id, "drag");
      return;
    }
    let moved: api.TaskCard;
    try {
      moved = await api.taskMove(id, column.dropStatus);
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    // No optimistic card: the host validates the write. A completion on a project we
    // have since left must not start a read that supersedes the new board's own read.
    if (!sameProject()) return;
    if (column.id === "review" && moved.task.status === "in_review") {
      announceVerdictRequest(moved.task, moved.task.updated_at);
    }
    await read();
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
    const column = going ? drawnColumnFor(going.task.status)?.id : undefined;
    if (column === undefined) return { kind: "heading" };
    const siblings = cards.filter((entry) => drawnColumnFor(entry.task.status)?.id === column);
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
    write: () => Promise<string | null | undefined>,
    said: string,
  ): Promise<void> => {
    if (!stillThisProject()) return;
    const landing = neighbourOf(id);
    let hostRun: string | null | undefined;
    try {
      hostRun = await write();
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    // Each write answers with a sentence where a run on a host was left going.
    pushNotice([said, hostRun].filter(Boolean).join(" "));
    await read();
    // Asked again after the await rather than trusted from before it, and silently: the
    // removal succeeded against the project that was open when it started, so there is no
    // refusal to report. This only decides whether the keyboard is moved on a board that
    // has since become somebody else's, where it would land on nothing.
    if (!sameProject()) return;
    setFocus(landing);
  };

  /** A launch is the next step only where nobody is on it and no verdict is pending. */
  const launchable = ({ task, arena }: api.TaskCard): boolean =>
    task.thread_id === null && task.status !== "done" && task.status !== "cancelled" && task.status !== "in_review" &&
    (!arena || arena.closed_at !== null);

  /**
   * One card's own actions, and every one of them either runs or says why it will not.
   *
   * The design's menu is six rows. Four of them exist here: Start agent run opens its
   * consent dialog, and Duplicate, Archive and Delete, which the
   * `task_*` commands perform. The other two open a place rather than act: Edit spec
   * would land on Specs with nothing selected, because the selection is that surface's own
   * state, and View trail would land on Runs, which is not built, so both are named in
   * `gaps.md` instead of drawn as rows that appear to do something.
   *
   * A plain function rather than a `useCallback`, and that is finding 2's lesson rather
   * than a tidy-up: every closure below holds *this* render's project and cards, so there
   * is no dependency list for one of them to go stale behind.
   */
  const menuFor = (entry: api.TaskCard): KebabItem[] => {
    const task = entry.task;
    return [
      {
        label: task.status === "in_review" ? t("board.openVerdictBar") : t("board.startAgentRun"),
        disabled: clarifying(entry),
        onSelect: () => launchCard(task.id, "menu"),
      },
      // Only on a Task never launched: the host refuses any other, and says so (spec 031).
      ...(launchable(entry) && task.branch === null && !entry.arena
        ? [{
            label: t("board.startArenaRun"),
            disabled: clarifying(entry),
            onSelect: () => { if (stillThisProject()) setLaunching({ id: task.id, source: "menu", purpose: "arena" }); },
          }]
        : []),
      ...(entry.arena && entry.arena.closed_at === null && drawnColumnFor(task.status)?.id === "backlog"
        ? [{ label: t("board.moveToInProgress"), onSelect: () => void dropCard(task.id, COLUMNS.find((column) => column.id === "in_progress")!) }]
        : []),
      // Off without a Spec, said at the foot: the host refuses it too (spec 018 US1).
      {
        label: t("grill.row"),
        disabled: task.spec_id === null,
        onSelect: () => { if (stillThisProject()) setLaunching({ id: task.id, source: "menu", purpose: "grill" }); },
      },
      { label: t("orbit.run"), onSelect: () => openOrbit(task.id) },
      // A partner run cuts its own branch from HEAD, so a Task that has one is not offered it.
      ...(task.branch === null && task.status !== "done" && task.status !== "cancelled"
        ? [{ label: t("partner.hand"), onSelect: () => { if (stillThisProject()) setPartnerId(task.id); } }]
        : []),
      ...(entry.lease
        ? [{ label: t("scf.result.row"), onSelect: () => { if (stillThisProject()) setLeaseId(task.id); } }]
        : []),
      // Not of a Task that is itself an SCF run's work.
      ...(scf && !entry.lease
        ? [{ label: t("scf.start.row"), onSelect: () => { if (stillThisProject()) setScfId(task.id); } }]
        : []),
      ...(scf && entry.scf?.run_id
        ? [{ label: t("scf.start.follow"), onSelect: () => void followScf(entry.scf!.run_id!) }]
        : []),
      ...(orbitRuns.get(task.id)?.resume_offered
        ? [{ label: t("orbit.resume"), onSelect: () => void resumeOrbit(task.id) }]
        : []),
      ...((task.status === "in_progress" || task.status === "in_review") && task.thread_id !== null && task.worktree !== null
        ? [{ label: t("board.runChecks"), onSelect: () => void runChecks(task.id) }]
        : []),
      ...(movesAway(entry)
        ? [{
            label: t("move.row"),
            disabled: moveOff(entry) !== null,
            onSelect: () => { if (stillThisProject()) setMoveId(task.id); },
          }]
        : []),
      {
        label: t("board.duplicate"),
        onSelect: () => {
          void duplicate(entry);
        },
      },
      {
        label: t("tokenLimit.title"),
        onSelect: () => {
          if (stillThisProject()) setLimitingId(task.id);
        },
      },
      {
        label: t("board.archive"),
        disabled: task.status === "in_review",
        onSelect: () => {
          void removeThen(
            task.id,
            async () => (await api.taskArchive(task.id)).host_run,
            t("board.isArchivedEverythingItRecorded", { key: task.key }),
          );
        },
      },
      {
        label: t("board.delete2"),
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
   * The criteria travel with it in the host's one write: a copy without them would say
   * nobody wrote any. None is met, because the copy is work nobody has done.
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
      copy = await api.taskCreate(
        task.project_root,
        {
          specId: task.spec_id ?? undefined,
          title: task.title,
          body: task.body,
          roleId: task.role_id ?? undefined,
          executionMode: task.execution_mode,
          isolation: task.isolation,
        },
        entry.criteria.map((criterion) => ({
          text: criterion.text,
          testName: criterion.test_name ?? undefined,
          // An imported Task's criteria link to its feature's file, which its copy is no line of.
          specCriterion: task.spec_id ? criterion.spec_criterion ?? undefined : undefined,
        })),
      );
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    pushNotice(
      entry.criteria.length === 0
        ? t("board.filedACopyOf", { key: copy.task.key, key2: task.key })
        : t("board.filedACopyOfWith", { key: copy.task.key, key2: task.key, n: entry.criteria.length }),
    );
    await read();
  };

  const runChecks = async (id: string): Promise<void> => {
    if (!stillThisProject()) return;
    try {
      await api.taskGatesRun(id);
    } catch (e: unknown) {
      pushNotice(describeError(e));
    }
  };

  /**
   * Send a Task back with a note, through Review as any Send back goes: the verdict is what
   * reaches the agent, or keeps the note for the next one, and what records it.
   */
  const sendBack = async (
    { id, key, thread }: NonNullable<typeof sendingBack>,
    note: string,
  ): Promise<void> => {
    if (!stillThisProject()) return;
    try {
      // Read again, because the note is for the agent whose work it was and no other.
      const now = (await api.taskList()).find((entry) => entry.task.id === id)?.task;
      const status = now?.thread_id === thread ? now.status : null;
      if (status !== "in_progress" && status !== "in_review") {
        pushNotice(t("board.hasMovedOnSinceIts", { key }));
        return;
      }
      if (status === "in_progress") await api.taskMove(id, "in_review");
      const { host_run } = await api.taskVerdict(id, "send_back", note);
      setSendingBack(null);
      pushNotice([t("board.isSentBack", { key }), host_run].filter(Boolean).join(" "));
    } catch (e: unknown) {
      pushNotice(describeError(e));
    }
    if (sameProject()) await read();
  };

  /** The check that stopped a card, where its work is still the work that was checked. */
  const stopped = (entry: api.TaskCard): api.TaskGate | null => {
    const last = entry.gates?.at(-1);
    const held = entry.task.status === "in_progress" || entry.task.status === "in_review";
    return held && last && last.result !== "pass" && !entry.gates_running ? last : null;
  };

  const checksOf = (entry: api.TaskCard): BoardCardView["checks"] => {
    const { id, status } = entry.task;
    const gates = entry.gates ?? [];
    const running = entry.gates_running ?? false;
    if ((status !== "in_progress" && status !== "in_review") || (gates.length === 0 && !running)) {
      return null;
    }
    const at = stopped(entry);
    return {
      lines: gates.map((gate) => `${gate.name}: ${gate.said}`),
      running,
      stoppedAt: at?.name ?? null,
      sendBack: at
        ? () => {
            if (stillThisProject()) {
              setSendingBack({
                id,
                key: entry.task.key,
                thread: entry.task.thread_id,
                note: findings(at),
                project,
              });
            }
          }
        : null,
      // Warden's check is the merge queue's: running a Task's own checks again would only drop it.
      runAgain: running || gates.some(isWardenStep) ? null : () => void runChecks(id),
    };
  };

  const view = (entry: api.TaskCard, column: DrawnColumnId): BoardCardView => {
    const task = entry.task;
    const state = sliceState(task.body ?? "", states);
    const orbit = orbitRuns.get(task.id);
    const thread = task.thread_id === null ? undefined : threads[task.thread_id];
    const met = entry.criteria.filter((c) => c.met_at !== null).length;
    const ended = task.status === "done" || task.status === "cancelled" ? task.status : null;
    const asking = clarifying(entry) ? (entry.open_questions ?? 0) : 0;
    const lanes = entry.arena ? laneViews(entry.arena, threads, pendingApprovals) : [];
    return {
      tests: task.thread_id === null ? null : testsLine(lastRun[task.thread_id] ?? null),
      id: task.id,
      key: task.key,
      title: task.title,
      slice: state && slices.value ? { label: t("unknot.slice", { state }), map: slices.value.map } : null,
      status: task.status,
      column,
      repo: repoOf(task.project_root),
      role: roleOf(task.role_id === null ? undefined : rolesById?.[task.role_id]),
      // `null` is an answer, "no word": the column title says it.
      statusWord: asking > 0 ? t("board.clarifying") : STATUS_WORD[task.status],
      orbit: orbit ? {
        pill: t(`orbit.pill.${orbit.pill}`),
        cost: orbit.cost_usd === null ? null : t("orbit.cost", { amount: orbit.cost_usd.toFixed(2) }),
      } : null,
      partner: (() => {
        const observed = partnerRuns.get(task.id)?.observed;
        return observed ? { cutBy: observed.cut_by, sentence: observed.sentence } : null;
      })(),
      ended,
      criteria:
        entry.criteria.length === 0
          ? null
          : t("board.ofCriteriaMet", { met, n: entry.criteria.length }),
      tokens: limitLine(entry.tokens),
      scf: entry.lease
        ? t("scf.lease.card", { id: entry.lease.run_id, words: entry.lease.words })
        : scfLine(entry.scf),
      waitsOn: ended === null && task.status !== "in_review" ? (entry.waits_on ?? null) : null,
      handoff: entry.handoff
        ? {
            line: handoffLine(entry.handoff),
            launch: () => {
              if (stillThisProject()) setLaunching({ id: task.id, source: "card", purpose: "handoff" });
            },
          }
        : null,
      questions:
        asking === 0
          ? null
          : t("board.openQuestionsOn", { n: asking, spec: entry.spec_slug ?? t("board.itsSpec") }),
      issue: entry.issue
        ? t(entry.issue.closed ? "board.issueClosed" : "board.issueOpen", { number: entry.issue.number })
        : null,
      port: task.port === null ? null : t("board.port", { port: task.port }),
      remote: entry.remote ? {
        lines: [t("board.on", { alias: entry.remote.alias }), entry.remote.gate, entry.remote.reach],
        reconnect: () => void reconnectCard(task.id),
        fetch: entry.remote.heard === "ended" || entry.remote.heard === "missing" ? () => void fetchCard(task.id) : null,
        resume: entry.remote.resume
          ? {
              label: entry.remote.resume.label,
              press: entry.remote.resume.available ? () => void resumeCard(task.id) : null,
              note: entry.remote.resume.note,
            }
          : null,
        moved: entry.remote.moved
          ? { words: entry.remote.moved.words, giveUp: entry.remote.moved.unknown ? () => void giveMoveUp(task.id) : null }
          : null,
      } : null,
      shared: shared[task.id] ?? [],
      checks: checksOf(entry),
      agent:
        entry.remote
          ? { kind: "remote" }
          : task.thread_id === null
          ? { kind: "none" }
          : thread === undefined
            ? { kind: "unseen" }
            : {
                kind: "thread",
                name: profileName(thread),
                glyph: boardGlyph(thread, pendingApprovals),
                go: () =>
                  showWaiting({
                    id: `thread:${thread.id}`,
                    agent: thread.title,
                    kind: "approval",
                    needs: "",
                    paneId: thread.windowPaneId ?? null,
                    threadId: thread.id,
                  }),
              },
      arena: entry.arena ? { line: arenaLine(entry.arena, lanes), lanes } : null,
      openSpec:
        task.spec_id === null
          ? null
          : () => {
              if (stillThisProject()) useWorkspace.getState().showSpec(task.spec_id!);
            },
      assign: launchable(entry) ? () => launchCard(task.id, "card") : null,
      openReview:
        task.status === "in_review"
          ? () => {
              if (stillThisProject()) useWorkspace.getState().setSurface("review");
            }
          : null,
      // A Task on a host has no worktree on this machine: its own is empty.
      openTerminal:
        !task.worktree
          ? null
          : () => void useWorkspace.getState().openTaskTab({ title: task.title, worktree: task.worktree! }),
      // Only a Thread this window holds: one it does not would open an empty column.
      openThread: thread === undefined ? null : () => {
        if (stillThisProject()) showThreadInTerminal(thread.id);
      },
      clickWhy: thread === undefined
        ? orbit ? t("orbit.card", { id: orbit.run_id }) : t("board.noAgentIsOnThis")
        : t("board.clickToOpenItsThread"),
      movable: ended === null,
      kebab: menuFor(entry),
      kebabReason: [
        task.status === "in_review"
          ? t("board.aVerdictIsPendingAnswer2")
          : asking > 0
            ? t("board.resolveOpenQuestionsInThis")
            : null,
        task.spec_id === null ? t("grill.noSpec") : null,
        movesAway(entry) ? moveOff(entry) : null,
      ].filter(Boolean).join(". ") || undefined,
    };
  };

  const columns: BoardColumnView[] = DRAWN_COLUMNS.map((column) => {
    const held = cards.filter((entry) => column.statuses.includes(entry.task.status));
    return {
      id: column.id,
      title: column.title,
      count: String(held.length),
      cards: held.map((entry) => view(entry, column.id)),
      drop: column.drop,
    };
  });

  // A status no column holds is one from a host newer than this build. Counted and named
  // rather than dropped: a board that draws four of six cards and says nothing is quietly
  // incomplete about somebody's own work.
  const strays = cards.filter((entry) => drawnColumnFor(entry.task.status) === null);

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

  const limiting = cards.find((entry) => entry.task.id === limitingId);
  const setLimit = async (limit: number | null): Promise<void> => {
    if (!limiting || !stillThisProject()) return;
    setLimitingId(null);
    try {
      await api.taskTokenLimit(limiting.task.id, limit);
      // A raise takes back what the old limit held.
      await useWorkspace.getState().refreshApprovals();
    } catch (e: unknown) {
      pushNotice(describeError(e));
      return;
    }
    if (sameProject()) await read();
  };
  const returning = sendingBack?.project === project ? sendingBack : null;

  return {
    refuseColumn,
    pendingSendBack: returning && {
      key: returning.key,
      note: returning.note,
      cancel: () => setSendingBack(null),
      send: (note) => sendBack(returning, note),
    },
    dropCard: (id, column) => { void dropCard(id, column); },
    refuseCard: (target) => {
      const reason = target.reason ?? t("board.noReasonWasRecorded");
      const punctuation = /[.!?]$/.test(reason) ? "" : ".";
      const available = target.availableColumns.length === 0
        ? t("board.noDestinationColumnIsAvailable")
        : t("board.youCanDropThisCard", { availableColumns: target.availableColumns.map(titleOf).join(", ") });
      pushNotice(
        `${t("board.cannotDropInto", { column: titleOf(target.column), reason, punctuation })} ` +
        available,
      );
    },
    loaded,
    sliceProblem: slices.problem,
    problem,
    columns,
    offBoard:
      strays.length === 0
        ? null
        : t("board.offBoard", { n: strays.length, statuses: [...new Set(strays.map((entry) => entry.task.status))].join(", ") }),
    empty: loaded && problem === null && cards.length === 0,
    reload: () => {
      void read();
    },
    pendingLaunch: launching && cards.some((entry) => entry.task.id === launching.id) ? launching : null,
    pendingOrbit: orbitId && cards.some((entry) => entry.task.id === orbitId) ? { id: orbitId } : null,
    cancelOrbit: () => setOrbitId(null),
    pendingPartner: partnerId && cards.some((entry) => entry.task.id === partnerId) ? { id: partnerId } : null,
    cancelPartner: () => { setPartnerId(null); void read(); },
    pendingScf: cards.find((entry) => entry.task.id === scfId) ?? null,
    cancelScf: () => { setScfId(null); void read(); },
    pendingMove: cards.find((entry) => entry.task.id === moveId) ?? null,
    cancelMove: () => { setMoveId(null); void read(); },
    moved: (alias) => { if (moveId) void reconnectCard(moveId, alias); },
    pendingLease: cards.find((entry) => entry.task.id === leaseId) ?? null,
    cancelLease: () => { setLeaseId(null); void read(); },
    orbitLaunched: () => {
      if (!sameProject() || !orbitId) return;
      setOrbitId(null);
      void read().then(() => {
        if (sameProject()) setFocus({ kind: "card", id: orbitId, column: "in_progress" });
      });
    },
    launchCard,
    cancelLaunch: () => setLaunching(null),
    launched: (task, lanes) => {
      if (!sameProject()) return;
      for (const lane of lanes ?? []) {
        if (lane.said === null) continue;
        const what = lane.started ? t("board.startedWithAProblem") : t("board.didNotStart");
        pushNotice(t("board.lane", { lane: lane.letter.toUpperCase(), what, said: lane.said }));
      }
      const thread = task.thread_id ? useWorkspace.getState().threads[task.thread_id] : undefined;
      const agent = thread?.role?.name ?? thread?.displayName ?? thread?.runtimeId;
      const started = lanes?.filter((lane) => lane.started).length;
      const text = started !== undefined ? t("board.arenaLaunchedLanesOn", { n: started, title: task.title })
        : agent ? t("board.agentLaunchedOn", { agent, title: task.title }) : t("board.agentLaunchedOn2", { title: task.title });
      pushVerbToast("agentLaunched", text, task.thread_id);
      void read().then(() => {
        if (!sameProject()) return;
        // Moving columns remounts the card, so the modal's old element cannot receive
        // focus. Resolve the surviving card after the host's refreshed status renders.
        const column = drawnColumnFor(task.status)?.id;
        setFocus(column ? { kind: "card", id: task.id, column } : { kind: "heading" });
      });
    },
    pendingDelete: deleting && {
      id: deleting.task.id,
      key: deleting.task.key,
      criteria: deleting.criteria.length,
    },
    pendingLimit: limiting
      ? { id: limiting.task.id, key: limiting.task.key, limit: limiting.tokens?.limit ?? null }
      : null,
    cancelLimit: () => setLimitingId(null),
    setLimit: (limit) => { void setLimit(limit); },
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
        t("board.andItsCriteriaAreGone", { key: going.key }),
      );
    },
    focus,
    focusDone: () => setFocus(null),
  };
}
