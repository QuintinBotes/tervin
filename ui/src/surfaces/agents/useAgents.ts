/**
 * The Agents surface's one hook: the inbox, the table, the words and the actions.
 *
 * Every rule the Deck and the queue carried lives here, so `AgentsSurface.tsx` is JSX and
 * nothing else. The derivations are theirs, moved rather than rewritten: the queue's order
 * is the widest reach a request names, the state word is `threadStatus`, the cost is the
 * newest `cost.updated` snapshot a runtime actually sent, and the placement is
 * `placementNote`.
 *
 * **A deadline is a kind and never an average.** `answerStillReaches` and `holds_until`
 * are the only two facts a request carries about how long it waits, and they separate the
 * two runtimes that behave differently: an ACP agent and the `can_use_tool` bridge block
 * for as long as the person takes, and Claude Code's hook holds the call about three and a
 * half seconds and then lets it through. Every waiting row says which of those it is
 * under, and no row anywhere averages the two or counts one down.
 *
 * **Three columns are absences first.** A cost is drawn only where a runtime priced the
 * work; a duration only where both ends of it were observed; an isolation word only where
 * Tervin placed the Thread itself. Each says so in words rather than drawing a zero.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import * as api from "../../lib/api";
import { leavesTheWorktree, REACH_LABEL, riskTone } from "../../lib/api";
import {
  answerStillReaches,
  describeError,
  errorCode,
  pendingDecisions,
  paneForRequest,
  sheetRequest,
  useKeymap,
  useWorkspace,
  waitingOnYou,
  type ThreadView,
} from "../../lib/store";
import { deadlineFor, deadlineKind, type Deadline } from "../../lib/deadline";
import { deckGroup, threadStatus, type DeckGroup } from "../../lib/threadstate";
import { pushVerbToast, REFUSED_TEXT } from "../../lib/toastverbs";
import { placementNote } from "../../lib/placement";
import { levelWord, roleLabel } from "../../lib/rolelevel";
import { t } from "../../lib/strings";
import { formatDuration, formatElapsed, formatWaited } from "../../lib/time";
import type { EmptyRoute } from "../../design/tervin/Empty";
import type { RowMenuItem as KebabItem } from "../../design/tervin/RowMenu";
import type { Role } from "../../design/tervin/roles";
import type { ActionProps as ButtonProps, StateWord as PillState } from "../../design/tervin/shapes";
import type { GlyphState } from "../../design/tervin/StateGlyph";
import { agentGlyph } from "../terminal/panefacts";
import { openThreadInSplit } from "../../lib/filepane";
import { testsLine, useLastTests, type TestsLine } from "../review/testsline";
import { usePhases } from "./usePhases";

/**
 * How often a live row's duration is redrawn, in milliseconds.
 *
 * One second, the resolution it is shown at, and the Deck's own constant. One interval for
 * the whole surface rather than one for the table and one for the background work: two
 * clocks a second apart inside one column draw two rows that disagree about what `3m 04s`
 * means. It runs only while something is actually in flight, so a surface of finished rows
 * has no timer at all. This is a clock and not an animation.
 */
const TICK_MS = 1000;

/**
 * The profile list before `agents.toml` has been read.
 *
 * One frozen array rather than a `?? []` written at the call site: a fallback written
 * inline is a new array on every render `s.agents` is null, and `row` and `decision`
 * below close over `profiles` in their dependency arrays, so a fresh empty array every
 * render would rebuild both callbacks every render, whether or not the profile list
 * had actually changed.
 */
const NO_PROFILES: api.AgentProfile[] = [];

/**
 * The reaches the host can name, least alarming first.
 *
 * The host orders `Reach` this way and serialises it as a word, so the order cannot be read
 * off the string, and `every_reach_the_host_can_send_has_a_phrase_on_this_side` keeps this
 * list and `REACH_LABEL` from drifting apart. Written once and read by both the row's
 * phrase and the queue's sort key, because two copies of an order are two claims about
 * which of two commands is worse.
 */
const REACH_ORDER = [
  "inside_worktree",
  "inside_project",
  "inside_home",
  "elsewhere",
  "system_root",
] as const;

/** The worst place this request names, when it names anywhere. */
function widestReach(request: api.ApprovalRequest): string | null {
  const named = request.blast?.named ?? [];
  if (named.length === 0) return null;
  let worst = named[0]!.reach;
  for (const path of named) {
    if (REACH_ORDER.indexOf(path.reach) > REACH_ORDER.indexOf(worst)) worst = path.reach;
  }
  return REACH_LABEL[worst];
}

/**
 * The queue's sort key: how far the widest named path goes.
 *
 * A request whose reach the host could not determine sorts **above** every request whose
 * reach it could, and that is the honest direction rather than the tidy one. `blast_radius`
 * reads a command line for paths; a tool call's JSON rendering is not one. Putting those at
 * the bottom would place them where the narrowest requests go, which is a claim that they
 * are narrow, and nothing looked.
 */
function reachRank(request: api.ApprovalRequest): number {
  const named = request.blast?.named ?? [];
  if (named.length === 0) return REACH_ORDER.length;
  let worst = 0;
  for (const path of named) worst = Math.max(worst, REACH_ORDER.indexOf(path.reach));
  return worst;
}

/**
 * Who asked, as a noun rather than as an identifier.
 *
 * `ActionContext` in `policy.rs` writes four kinds of actor: the literal `user`, a runtime
 * id, and two already-rendered phrases, `trigger “build failed”` and
 * `external tool “tervin ctl”`, which arrive as prose and are passed straight through.
 *
 * A profile the user named wins, because that is the name they gave this agent and the name
 * every other surface draws it under. Failing that the runtime id is rendered rather than
 * replaced, so an id nobody recognises still arrives legibly rather than as a blank.
 */
function whoAsked(actor: string, profiles: { name: string; runtime_id: string }[]): string {
  if (actor === "user") return t("agents.you");
  // The two prose actors are rendered by the host inside a fixed frame precisely so this
  // side cannot re-attribute them. They contain a space; a runtime id never does.
  if (actor.includes(" ")) return actor;
  const profile = profiles.find((p) => p.runtime_id === actor);
  if (profile) return profile.name;
  // A numbered handle (`claude-1`) is the agent's own name, as the sidebar and the pane
  // write it. A bare runtime id is an identifier, and reads as the product's name.
  if (/-\d+$/.test(actor)) return actor;
  return actor
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * The runtime's own product name, `Claude Code`, from the newest event that carried one.
 *
 * The id where no event has: a Thread read back from disk has none until it is opened.
 */
export function runtimeName(view: ThreadView): string {
  for (let i = view.events.length - 1; i >= 0; i--) {
    const name = view.events[i]!.agent?.display_name;
    if (name) return name;
  }
  return view.displayName ?? view.runtimeId;
}

function sentenceCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** "Force push can..." read as the end of "Flagged because": lower-case unless an acronym. */
function asClause(reason: string): string {
  return /^[A-Z][a-z]/.test(reason) ? reason.charAt(0).toLowerCase() + reason.slice(1) : reason;
}

/**
 * What this Thread has been observed costing, and null where nothing has said.
 *
 * Evidence and never configuration: nothing here consults `capabilities.cost_reporting`,
 * because a runtime that declares cost reporting and has reported none has nothing to draw,
 * and one that declares none but sent a snapshot has been observed doing it. Backwards
 * through the events, because the newest snapshot is the current one.
 *
 * An absent field is absent rather than zero. A provider that does not price its turns omits
 * it, and `$0.00` would be Tervin saying the turn was free.
 */
function observedCost(thread: ThreadView): string | null {
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const event = thread.events[i];
    if (event?.payload.type !== "cost.updated") continue;
    const snapshot = (event.payload as { snapshot?: unknown }).snapshot;
    if (!snapshot || typeof snapshot !== "object") return null;
    const usd = (snapshot as Record<string, unknown>).total_cost_usd;
    if (typeof usd !== "number" || !Number.isFinite(usd)) return null;
    // Two decimals because that is the resolution money is read at, and because a raw float
    // from a provider is fourteen digits of noise beside a Thread title.
    return `$${usd.toFixed(2)}`;
  }
  return null;
}

/**
 * How long this Thread has been doing things, in milliseconds, and null where nobody saw.
 *
 * The span between the first event and the last, which is the one interval this data
 * supports: a `ThreadView` has no `started_at` and no end stamp, so what can be measured is
 * the run of things it was observed doing. A live Thread's span runs to now, because the
 * last thing it did has not finished; a Thread that has stopped ends at its last event.
 *
 * Null where there are no events at all, or where the host's stamps do not parse. A Thread
 * read back from the database has no events until it is opened, which is the ordinary case
 * rather than an edge, and the column then says so rather than drawing `0s`.
 */
function spanOf(thread: ThreadView, now: number, live: boolean): number | null {
  // **One observed event is not an interval.** A Thread that has stopped after saying one
  // thing has a first event and a last event that are the same event, and measuring between
  // them produced `0.0s`, which reads as a run that took no time rather than as a run
  // nobody timed. A live Thread is the exception and not an inconsistency: its second end
  // is the clock, which is observed, so one event is enough there.
  if (!live && thread.events.length < 2) return null;
  const first = thread.events[0]?.ts;
  const last = thread.events[thread.events.length - 1]?.ts;
  if (!first || !last) return null;
  const from = Date.parse(first);
  const to = live ? now : Date.parse(last);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const ms = to - from;
  return ms >= 0 ? ms : null;
}

/**
 * A Thread's state to the pill it wears.
 *
 * Five words to ten, and a narrowing rather than a rename: `threadStatus` writes the label,
 * which is the runtime's own state with its underscores taken out, and this only chooses the
 * colour. A state this build has never seen lands in `idle` and is drawn still, which is the
 * honest answer to "Tervin cannot tell".
 */
const PILL_FOR: Record<DeckGroup, PillState> = {
  waiting: "waiting",
  working: "running",
  failed: "failed",
  done: "done",
  idle: "paused",
};

/**
 * The table's default order: what is asking, then what is moving, then what is over.
 *
 * The design's own sort, and the argument is how soon a reader has to do something about a
 * row. Waiting first because it is the only group asking a question, running next because it
 * is the only one still changing, then the two kinds of finished.
 *
 * The design names four and this product has five: `idle` is a first-class state rather than
 * an absence of one, and it goes last because a Thread Tervin cannot read is the row it can
 * say least about. Inside a group the longer-running rows come first, which puts the work
 * that has been going on unattended at the top of the group that is asking about it.
 */
const GROUP_ORDER: DeckGroup[] = ["waiting", "working", "done", "failed", "idle"];

/**
 * The three groups the design draws, from the one partition every count reads.
 *
 * A Thread waiting on you with a request is drawn by that request's card, and one waiting
 * with none (a question, a review) by a card of its own, so neither is a row here.
 * `idle` holds `unknown` as well, and both are Finished: neither is something happening.
 */
const DRAWN_GROUP: Record<DeckGroup, "waiting" | "running" | "finished"> = {
  waiting: "waiting",
  working: "running",
  done: "finished",
  failed: "finished",
  idle: "finished",
};

/**
 * What a row calls its repository: the project its events name, or the directory's last
 * segment. The project first, because an agent in its own copy of the repo works in a
 * directory named for its Thread, and 36 characters of id say nothing about the repository.
 */
function repoOf(view: ThreadView, cwd: string | null | undefined): string | null {
  const project = view.events.find((e) => e.project)?.project;
  if (project) return project;
  if (!cwd) return null;
  return cwd.replace(/\/+$/, "").split("/").pop() || cwd;
}

/** The newest thing the agent said, where its events carry one. */
export function lastMessage(thread: ThreadView): string | null {
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const payload = thread.events[i]?.payload as {
      type: string; text?: unknown; is_reasoning?: unknown; parent_tool_use_id?: unknown;
    };
    // A subagent's words are not what this agent said.
    if (payload.type !== "agent.message" || payload.is_reasoning === true || payload.parent_tool_use_id) continue;
    return typeof payload.text === "string" && payload.text.trim() !== "" ? payload.text.trim() : null;
  }
  return null;
}

/** One row of the table, as the surface draws it. Every string on it is decided here. */
export interface AgentRow {
  id: string;
  /** The glyph of the Role the Thread was launched under, or null: none, or none kept. */
  role: { glyph: Role; colour: string } | null;
  /** The profile's name, or the runtime id where no profile answers for it. */
  agent: string;
  /** The Thread's own title, under the agent's name, so two rows on one runtime differ. */
  title: string;
  titleWhy: string;
  /** The Role's own name, or "no role" where the Thread was not launched under one. */
  roleWord: string;
  roleWhy: string;
  /** Absent until phase 3 writes specs, and the cell says so rather than sitting blank. */
  spec: string;
  specWhy: string;
  /**
   * The state's colour and the whole word beside it, `· observed` suffix included.
   *
   * The suffix is part of the label rather than something the surface appends, because it
   * is a claim about what Tervin can do and not a decoration: a call site that composes it
   * is a call site that can forget it. Five surfaces draw this marker and
   * `app.threadstate.dom.test.tsx` holds them to it character for character.
   */
  pill: { state: PillState; label: string };
  gate: { word: string; why: string; enforceable: boolean };
  /** A running agent Tervin launched whose actions it can see and cannot stop. */
  observedOnly: boolean;
  deadline: Deadline | null;
  /**
   * The observed span, or the word for a row nobody timed.
   *
   * A phrase and never null, because deciding what an absence says is the hook's: a call
   * site choosing the words is a call site that could choose `0s`, and a duration of zero
   * is a claim that the work took no time rather than that nobody watched it.
   */
  duration: string;
  durationWhy: string;
  /** What a runtime priced, or the word for a turn nothing priced. Never `$0.00`. */
  cost: string;
  costWhy: string;
  /** Worktree or Shared, or the word for a Thread this Tervin did not place. */
  isolation: string;
  isolationWhy: string;
  /** What the isolation cell is drawn in, so an unobserved one is dimmed rather than said twice. */
  isolationClass: string;
  /** Whether the row wears the table's amber tint. The word in the pill carries the state. */
  waiting: boolean;
  selected: boolean;
  onOpen: () => void;
  kebab: KebabItem[];
  /** circuit-breaker's phase where a session is open, then the runtime's own state in words. */
  doing: string;
  /**
   * The activity line the row draws: the state as a sentence start, then the span where one
   * was observed. Null for a finished row with no span, where the glyph's word says it all.
   */
  activity: string | null;
  /** Which of the design's three groups the row is drawn under. */
  group: "waiting" | "running" | "finished";
  /** The state as a glyph and a word, or null where Tervin cannot say: the label is drawn. */
  glyph: GlyphState | null;
  /** The runtime and the repository, or "Not started by Tervin" and the repository. */
  sub: string;
  /** Started in a pane by somebody, not by Tervin: Tervin has no channel to it. */
  outside: boolean;
  /** When Tervin last saw it do something, for an agent it only observes. */
  observedAt: string | null;
  /** Interrupt the turn in flight, where the runtime said it can be. Null otherwise. */
  stop: (() => void) | null;
  /** A partial interrupt's caveat, drawn as text beside Stop. Null otherwise. */
  stopNote: string | null;
  /** Open Review on the worktree Tervin gave it, for a finished agent. Null otherwise. */
  review: (() => void) | null;
  /** A finished agent's last recorded test result (spec 048 T075). Null otherwise. */
  tests: TestsLine | null;
  /**
   * A terminal of the person's own in the worktree Tervin placed this agent in, the tab
   * the Task's card opens (spec 051, US8). Null where Tervin placed it in no worktree.
   */
  terminal: (() => void) | null;
}

/** A Thread waiting on you with no request behind it: a question, or a review. */
export interface QuestionRow {
  id: string;
  who: string;
  sub: string;
  kind: "question" | "approval" | "review";
  title: string;
  /** The newest thing it said, which is the question where it ends in one. */
  message: string | null;
  /** Where the answer is given: its pane, or its timeline. Null where that is where it is drawn. */
  answer: (() => void) | null;
  /** The questions its runtime put to the person itself, which are answered on the card. */
  asked: AskedQuestion[];
  /** The runtime that asked, which is each question's tag (spec 032 FR-008). */
  runtime: string;
  /** Whether its session was last seen running: a change of it is a reason to {@link check} again. */
  running: boolean;
  /** Asks the host whether a question can be answered now: the digest to answer with, or why not. */
  check: (questionId: string) => Promise<QuestionCheck>;
  /** Sends one question's labels, or keeps them until the ones asked with it have an answer. */
  send: (questionId: string, digest: string, labels: string[]) => Promise<"sent" | "held" | { why: string }>;
  /** The person started on that question, which stops the runtime's own countdown (spec 003). */
  engage: (questionId: string) => void;
}

export type QuestionCheck = { digest: string } | { why: string };

/** One question a runtime asked, still open, or ended by its own clock. */
export interface AskedQuestion {
  id: string;
  header: string;
  question: string;
  options: string[];
  several: boolean;
  timedOut: boolean;
}

/**
 * The questions a Thread's session leaves on its card, in the order asked. One the
 * runtime settled is gone, except one that timed out: nobody answered it, and the card says so
 * for as long as the Thread still waits.
 */
export function askedQuestions(thread: ThreadView): AskedQuestion[] {
  const asked = new Map<string, AskedQuestion>();
  for (const { payload } of thread.events) {
    const id = payload.question_id as string;
    if (payload.type === "question.asked") {
      asked.set(id, {
        id,
        header: payload.header as string,
        question: payload.question as string,
        options: payload.options as string[],
        several: payload.selection === "multiple",
        timedOut: false,
      });
    } else if (payload.type === "question.closed" && payload.outcome === "timedOut" && asked.has(id)) {
      asked.set(id, { ...asked.get(id)!, timedOut: true });
    } else if (payload.type === "question.answered" || payload.type === "question.closed") {
      asked.delete(id);
    } else if (payload.type === "thread.started") {
      // A new session asks again what it still wants. A prompt settles nothing: only the
      // runtime's own settlement ends a question.
      asked.clear();
    }
  }
  // One that timed out before a later question is history, which the timeline keeps.
  const open = [...asked.values()].filter((one) => !one.timedOut);
  return open.length > 0 ? open : [...asked.values()];
}

/** One held decision, as the inbox draws it. */
export interface InboxRow {
  blast?: api.BlastRadius;
  id: string;
  who: string;
  /** How long it has been held, or null where the stamp did not parse. */
  held: string | null;
  gate: { word: string; why: string; stoppable: boolean };
  risk: { level: string; tone: string };
  /** The line that would run, as it would run. */
  action: string;
  stages?: api.CommandStage[];
  /** The widest place it names, and whether that is outside the copy of the repo. */
  reach: { text: string; leaves: boolean } | null;
  /**
   * What the row says where the reach is not known, which is a sentence rather than a gap.
   *
   * From the catalogue and never written at the call site: `inbox.reach.none` is on
   * `UNSHORTENABLE`, because the short form of it ("no paths") is a claim that the command
   * touches nothing, and the true claim is that nothing looked.
   */
  reachNone: string;
  reachWhy: string;
  /** What Tervin could not do, where it could not. */
  observed: string | null;
  /** Whether an answer still reaches the thing that asked. */
  tooLate: string | null;
  deadline: Deadline;
  detail: ButtonProps;
  approve: ButtonProps;
  deny: ButtonProps;
  /** The runtime and the repository of the Thread that asked, where one did. */
  sub: string | null;
  /** The Thread's own title, which is the task it was given. */
  task: string | null;
  /** "Flagged because" and Tervin's own reason, which is never the agent's. */
  flagged: string;
  /** The pane the request is drawn in, where this window has one. */
  openInTerminal: (() => void) | null;
  /** What that is called where the pane is no terminal. */
  openLabel?: string;
}

/** One background task, as the foot of the surface draws it. */
export interface TaskRow {
  id: string;
  title: string;
  state: string;
  tone: string;
  /** The source's own count and the source's own word for it, or null where it counted none. */
  progress: string | null;
  /** How long it has been running, and absent the moment it is over. */
  elapsed: string | null;
  detail: string | null;
}

/**
 * A task's state to the colour it is drawn in, in the vocabulary the Thread rows use, so a
 * failure reads the same red whether it was an agent or a walk.
 *
 * `running` is teal rather than amber: a task asks the user for nothing, ever, and colouring
 * background work the same as an agent that has stopped to ask a question would put the one
 * colour that means "answer me" on the one thing that cannot be answered.
 */
const TASK_TONE: Record<api.TaskState, string> = {
  running: "teal",
  succeeded: "green",
  failed: "red",
  cancelled: "muted",
};

/**
 * How many agents there are and how many of them are stopped at a question.
 *
 * Agents, not decisions: one Thread holding three requests is one row in the table and the
 * inbox above draws the other number. Both are on screen at once, and they say what they
 * count so the pair cannot be read as a disagreement.
 *
 * Three sentences at zero rather than one, for the reason the empty state has three: "none",
 * "not read yet" and "could not be read" are different claims, and a heading that said "No
 * agents yet" over a database holding ten of them is a false sentence in the largest type on
 * the surface.
 */
export function agentsHeading(
  threads: ThreadView[],
  threadsLoaded: "pending" | "loaded" | "failed",
): string {
  const waiting = waitingOnYou(threads).length;
  if (threads.length === 0) {
    if (threadsLoaded === "pending") return t("deck.heading.reading");
    if (threadsLoaded === "failed") return t("deck.heading.unread");
    return t("deck.heading.none");
  }
  // Two plurals in one sentence and neither counts the same thing: the noun agrees with how
  // many agents there are, the verb with how many of them are waiting.
  return waiting > 0
    ? t("deck.heading.waiting", { waiting, total: threads.length })
    : t("deck.heading.calm", { n: threads.length });
}

/** A Thread waiting on you with no request behind it, wherever its card is drawn. */
export function questionRow(view: ThreadView, profiles: readonly api.AgentProfile[]): Omit<QuestionRow, "answer"> {
  const profile = profiles.find((p) => p.id === view.profileId);
  return {
    id: view.id,
    who: profile?.name ?? view.runtimeId,
    sub: [runtimeName(view), repoOf(view, view.info?.metadata?.cwd)].filter(Boolean).join(" · "),
    kind:
      view.state === "awaiting_input"
        ? "question"
        : view.state === "waiting_for_permission"
          ? "approval"
          : "review",
    title: view.title,
    message: lastMessage(view),
    asked: view.state === "awaiting_input" ? askedQuestions(view) : [],
    runtime: view.runtimeId,
    running: view.info?.running ?? false,
    check: (questionId) =>
      api.agentQuestion(api.agentQuestionRef(view.id, questionId)).then(
        ({ text_sha256 }) => ({ digest: text_sha256 }),
        (e: unknown) => ({ why: describeError(e) }),
      ),
    send: (questionId, digest, labels) =>
      api
        .questionResolve({
          source: "agent",
          questionRef: api.agentQuestionRef(view.id, questionId),
          shownSha256: digest,
          answer: labels.join(", "),
          labels,
        })
        .then(
          ({ decision }) => (decision ? ("sent" as const) : ("held" as const)),
          (e: unknown) => {
            // The agent took it, so its settlement can take the card away before this is read.
            if (errorCode(e) === "board_unwritable") useWorkspace.getState().pushNotice(describeError(e));
            return { why: describeError(e) };
          },
        ),
    // Not said: the countdown runs on, and an answer that came too late says so itself.
    engage: (questionId) => void api.threadQuestionEngaged(view.id, questionId).catch(() => undefined),
  };
}

export function useAgents() {
  const s = useWorkspace();
  const roleFilter = s.agentsRoleFilter;
  const { threads, threadIds } = useMemo(() => {
    const all = Object.values(s.threads);
    if (!roleFilter) return { threads: all, threadIds: null };
    const threads = all.filter((thread) => thread.role?.id === roleFilter.id);
    return { threads, threadIds: new Set(threads.map((thread) => thread.id)) };
  }, [s.threads, roleFilter]);
  const profiles = s.agents?.profiles ?? NO_PROFILES;
  const tasks = s.tasks;
  const newThreadChord = useKeymap().keysFor("thread.new");

  /**
   * The Thread whose timeline the reader has closed, or null.
   *
   * State about this view and not about the workspace: it answers "am I reading the table or
   * a transcript", and leaving the surface ends the question. It holds a Thread's id rather
   * than a bool so that selecting a different agent opens that one.
   */
  const [closed, setClosed] = useState<string | null>(null);

  // Running only while something is actually in flight, so a surface of finished rows has no
  // timer at all. One clock for the table and the background work together.
  const live = threads.some((thread) => {
    const group = deckGroup(thread.state);
    return group === "working" || group === "waiting";
  });
  const walking = tasks.some((task) => task.state === "running");
  const ticking = live || walking;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    // Read again as the clock starts rather than left at whatever it was when the surface
    // mounted, which can be minutes old by the time the first Thread starts.
    setNow(Date.now());
    const handle = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [ticking]);

  const phases = usePhases(live);

  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const timeline = thread != null && closed !== thread.id && (!threadIds || threadIds.has(thread.id));

  const open = useCallback(
    (row: ThreadView) => {
      // A row read back from the database has no events until it is opened.
      // `openStoredThread` fetches them and derives the state from the stream, which is the
      // true one where the stored column is only what was last written to it.
      if (row.storedOnly) void s.openStoredThread(row.id).catch((error) => s.pushNotice(describeError(error)));
      else s.setActiveThread(row.id);
      // Selecting and showing are two acts: the composer under the table sends to whichever
      // agent is selected, so closing the timeline must not deselect the agent being replied
      // to. This is the press that asks for the transcript.
      setClosed(null);
    },
    [s],
  );

  const shown = useMemo(() => {
    return [...threads].sort((a, b) => {
      const rank =
        GROUP_ORDER.indexOf(deckGroup(a.state)) - GROUP_ORDER.indexOf(deckGroup(b.state));
      if (rank !== 0) return rank;
      // Longest first inside a group, and a row nobody has timed sorts under every row that
      // has one: an absent duration is not a short one.
      const left = spanOf(a, now, deckGroup(a.state) === "working" || deckGroup(a.state) === "waiting");
      const right = spanOf(b, now, deckGroup(b.state) === "working" || deckGroup(b.state) === "waiting");
      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      return right - left;
    });
  }, [threads, now]);

  const row = useCallback(
    (view: ThreadView): AgentRow => {
      const status = threadStatus(view, s.pendingApprovals);
      const mine = s.pendingApprovals.filter((request) => request.thread_id === view.id);
      // A runtime whose hook asks reports no waiting state, so the held request says it. One
      // Tervin only watched, or whose clock has run out, holds nobody.
      const held = mine.some((request) => request.interceptable && answerStillReaches(request, now));
      const own = deckGroup(view.state);
      const group = own === "working" && held ? "waiting" : own;
      const profile = profiles.find((p) => p.id === view.profileId);
      const placement = placementNote(view.placement, view.info?.metadata?.cwd);
      const cwd = view.info?.metadata?.cwd;
      const cost = observedCost(view);
      const running = group === "working" || group === "waiting";
      const span = spanOf(view, now, running);
      const hasPlan =
        view.hasPlan === true || view.events.some((e) => e.payload.type === "plan.proposed");
      // Started in a pane by a person rather than by Tervin: `paneId` is set only for those.
      const outside = view.paneId != null;
      // Read back from disk with no session behind it. One the registry still holds after a
      // webview reload is a running Thread, opened or not (#427).
      const record = view.storedOnly === true && view.info === null;
      const phase = phases.get(view.id);
      // The phase holds nothing on a runtime that asks nobody, so there it is only observed.
      const clause = phase && running ? (status.enforceable ? phase : `${phase}${t("plan.state.observedSuffix")}`) : null;
      const lastTs = view.events[view.events.length - 1]?.ts;
      const lastAt = lastTs ? Date.parse(lastTs) : null;

      const kebab: KebabItem[] = [
        {
          // The design's own Actions cell, which is one route: the Thread's pane, where its
          // output is. Selecting it as well, because a reader who asked for the terminal is
          // asking about this agent rather than about whichever one was selected before.
          label: t("agents.kebab.terminal"),
          onSelect: () => {
            if (view.storedOnly) void s.openStoredThread(view.id).catch((error) => s.pushNotice(describeError(error)));
            else s.setActiveThread(view.id);
            s.setSurface("terminal");
          },
        },
        { label: t("threads.kebab.split"), onSelect: () => openThreadInSplit(view.id) },
        // Offered on the strength of an answer rather than a guess: a live Thread's events
        // are here, and a row read back from disk carries `hasPlan` from the event store. A
        // Thread with no plan gets no row, because a route to an empty surface is the control
        // this product spends its time removing.
        ...(hasPlan
          ? [
              {
                label: t("deck.plan"),
                onSelect: () => {
                  // The events have to be there for the plan review to find the proposal, and
                  // a stored row has none until it is opened.
                  if (view.storedOnly) void s.openStoredThread(view.id).catch((error) => s.pushNotice(describeError(error)));
                  else s.setActiveThread(view.id);
                  s.showBoard("specs");
                },
              } satisfies KebabItem,
            ]
          : []),
        // Forgetting one Thread, offered only on a row that is only a record. A live Thread
        // is ended from its own header, where the worktree question is asked; deleting the
        // record of something still running would leave a process nothing accounts for.
        ...(record
          ? [
              {
                label: t("deck.forget"),
                danger: true,
                onSelect: () => void s.forgetThread(view.id),
              } satisfies KebabItem,
            ]
          : []),
      ];

      const interrupt = view.capabilities?.interrupt;
      const stoppable =
        group === "working" &&
        !outside &&
        !record &&
        (interrupt?.level === "supported" || interrupt?.level === "partial");

      return {
        id: view.id,
        role: view.role?.glyph ? { glyph: view.role.glyph, colour: view.role.colour } : null,
        agent: profile?.name ?? view.runtimeId,
        title: view.title,
        titleWhy: [view.title, cwd, placement?.claim].filter(Boolean).join("\n"),
        // The host's record of the board launch's Role (spec 005). The profile stays in
        // `agent`: it names a configuration, and a runtime id a program, not a job.
        roleWord: view.role ? roleLabel(view.role) : t("agents.role.none"),
        roleWhy: !view.role
          ? t("agents.role.none.why")
          : levelWord(view.role.permission)
            ? t("agents.role.level.why")
            : t("agents.role.why"),
        spec: t("agents.spec.none"),
        specWhy: t("agents.spec.none.why"),
        pill: {
          state: PILL_FOR[group],
          // The suffix is decided here and never at the call site, for the reason on the
          // field: it is the honesty rule's own marker, and a component that composes it is
          // a component that can leave it off.
          label: status.enforceable ? status.label : t("agents.observed", { label: status.label }),
        },
        observedOnly: DRAWN_GROUP[group] === "running" && !outside && !status.enforceable,
        gate: {
          word: status.enforceable ? t("gate.stoppable") : t("gate.unstoppable"),
          why: status.note ?? t("deck.gate.why"),
          enforceable: status.enforceable,
        },
        deadline: deadlineFor(mine, now),
        duration:
          span === null ? t("agents.absent") : running ? formatElapsed(span) : formatDuration(span),
        durationWhy: span === null ? t("agents.duration.none.why") : t("agents.duration.why"),
        cost: cost ?? t("deck.cost.none"),
        costWhy: cost ? t("deck.cost.why") : t("deck.cost.none.why"),
        isolation: placement
          ? placement.marker === "shared tree"
            ? t("agents.isolation.shared")
            : t(`agents.isolation.${placement.tier ?? "worktree"}`)
          : t("agents.absent"),
        isolationWhy: placement?.claim ?? t("agents.isolation.none.why"),
        isolationClass: placement ? "meta" : "meta dim",
        waiting: group === "waiting",
        selected: view.id === s.activeThreadId,
        onOpen: () => open(view),
        kebab,
        group: DRAWN_GROUP[group],
        doing: clause ? `${clause} · ${status.label}` : status.label,
        activity:
          [
            clause,
            DRAWN_GROUP[group] === "finished" ? null : sentenceCase(status.label),
            span === null ? null : running ? t("agents.running.for", { span: formatWaited(span) }) : formatDuration(span),
          ]
            .filter(Boolean)
            .join(" · ") || null,
        glyph: outside && group === "working" ? "observed" : held ? "waitingApproval" : agentGlyph(view, s.pendingApprovals),
        sub: [outside ? t("agents.outside") : runtimeName(view), repoOf(view, cwd)]
          .filter(Boolean)
          .join(" · "),
        outside,
        observedAt:
          outside && lastAt !== null
            ? t("agents.observedAt", {
                time: new Date(lastAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              })
            : null,
        // The runtime's own answer about whether a turn can be stopped, `supported` or
        // `partial` (works, with the caveat in `stopNote`): a runtime that has said nothing
        // has not said a turn can be interrupted. Never on an agent Tervin did not start,
        // which it has no channel to, nor on a stored record.
        stop: stoppable
          ? () => {
              void api
                .threadInterrupt(view.id)
                .catch((e: unknown) =>
                  s.pushNotice(t("thread.interrupt.failed", { reason: describeError(e) })),
                );
            }
          : null,
        stopNote: stoppable && interrupt?.level === "partial" ? interrupt.note : null,
        // Review reads the worktrees Tervin cut, so the route is offered where Tervin placed
        // this agent in one, and not as a claim that it changed anything.
        review:
          DRAWN_GROUP[group] === "finished" && view.placement?.kind === "isolated"
            ? () => s.setSurface("review")
            : null,
        tests: null,
        terminal:
          view.placement?.kind === "isolated"
            ? (() => {
                const worktree = view.placement.worktree.path;
                return () => void s.openTaskTab({ title: view.title, worktree });
              })()
            : null,
      };
    },
    [s, profiles, now, open, phases],
  );

  const decision = useCallback(
    (request: api.ApprovalRequest): InboxRow => {
      const reaches = answerStillReaches(request, now);
      const reach = widestReach(request);
      const createdAt = Date.parse(request.created_at);
      // An unreadable stamp is no evidence of how long somebody has been waiting.
      const held = Number.isFinite(createdAt) ? formatWaited(now - createdAt) : null;
      const stoppable = request.interceptable;
      // The one request the sheet can be re-opened on. `approvalSheetOpen` derives its
      // visibility from `sheetRequest` and from nothing else, so Detail is a route for
      // that request and a dead end for every other one.
      const inTheSheet = sheetRequest(s)?.id ?? null;
      const asker = request.thread_id === null ? undefined : s.threads[request.thread_id];
      const own = asker?.windowPaneId;
      const pane = own && s.panes[own] ? own : paneForRequest(s, request);
      return {
        id: request.id,
        blast: request.blast,
        sub: asker ? [runtimeName(asker), repoOf(asker, asker.info?.metadata?.cwd ?? request.cwd)].filter(Boolean).join(" · ") : null,
        task: asker?.title ?? null,
        flagged: t("agents.flagged", { reason: asClause(request.reason) }),
        openInTerminal:
          pane !== null && s.panes[pane]
            ? () => {
                s.setActivePane(pane);
                s.setSurface("terminal");
              }
            : null,
        openLabel: pane !== null && s.panes[pane]?.content ? t("agents.openPane") : undefined,
        who: whoAsked(request.actor, profiles),
        held: held === null ? null : t("inbox.held", { age: held }),
        gate: {
          word: request.unconfirmed
            ? t("gate.unconfirmed")
            : stoppable
              ? t("gate.stoppable")
              : t("gate.unstoppable"),
          why: request.unconfirmed
            ? t("gate.unconfirmed.why")
            : stoppable
              ? t("inbox.gate.stoppable.why")
              : t("inbox.gate.unstoppable.why"),
          stoppable: stoppable && !request.unconfirmed,
        },
        risk: { level: request.risk.level, tone: riskTone(request.risk.level) },
        action: request.action,
        reach:
          reach === null
            ? null
            : {
                text: `${t("inbox.reach.named", { n: (request.blast?.named ?? []).length })} ${reach}`,
                leaves: leavesTheWorktree(request.blast),
              },
        reachNone: t("inbox.reach.none"),
        reachWhy:
          reach === null
            ? t("inbox.reach.none.why")
            : (request.blast?.named ?? []).map((p) => p.text).join("\n"),
        stages: request.stages,
        observed: request.unconfirmed
          ? t("gate.unconfirmed.why")
          : stoppable
            ? null
            : t("inbox.observed"),
        tooLate: reaches ? null : t("inbox.tooLate"),
        deadline: deadlineKind(request, now),
        detail:
          request.id === inTheSheet
            ? {
                variant: "ghost",
                testId: "approval-inbox-detail",
                title: t("inbox.detail.why"),
                onClick: () => s.deferApproval(null),
                children: t("inbox.detail"),
              }
            : {
                variant: "ghost",
                testId: "approval-inbox-detail",
                title: t("inbox.detail.elsewhere"),
                disabled: true,
                disabledReason: t("inbox.detail.elsewhere"),
                onClick: () => {},
                children: t("inbox.detail"),
              },
        // Every button here calls `resolveApproval`, the same store action the sheet, the
        // banner and the menu bar extra reach. Three closures would mean three audit entries
        // for one decision, differing by however far each copy drifted.
        approve: {
          variant: "ghost",
          testId: "approval-inbox-approve",
          // A command from outside runs exactly as shown, so it is granted only on the sheet,
          // which writes out every invisible character in it and names the pane (#555).
          ...(api.externalName(request.actor) !== undefined
            ? { disabled: true as const, disabledReason: t("inbox.external.sheetOnly") }
            : api.attachesARead(request)
              ? { disabled: true as const, disabledReason: t("inbox.attach.sheetOnly") }
              : { disabled: false as const }),
          onClick: () => {
            void s.resolveApproval(request.id, { outcome: "approve", scope: { scope: "once" } }).then((resolved) => {
              const { projectSwitches } = useWorkspace.getState();
              if (!resolved || !stoppable || projectSwitches !== s.projectSwitches) return;
              if (resolved.result === "approved") {
                pushVerbToast("approved", t("agents.approved"), request.thread_id);
              }
            });
          },
          // "Acknowledge" where a decision could not have stopped anything, and its twin has
          // to move with it: "Don't run it" over an action Tervin already watched go past is
          // a promise about the future of something that is in the past.
          children: stoppable ? t("approval.allowOnce") : t("approval.acknowledge"),
        },
        deny: {
          variant: "primary",
          testId: "approval-inbox-deny",
          onClick: () =>
            void s.resolveApproval(request.id, {
              outcome: "deny",
              reason: "Denied by the user.",
            }).then((answer) => {
              if (!answer || useWorkspace.getState().projectSwitches !== s.projectSwitches) return;
              if (answer.result === "denied" && answer.recorded === true) pushVerbToast("refused", REFUSED_TEXT());
            }),
          children: stoppable ? t("approval.dontRun") : t("approval.recordRefusal"),
        },
      };
    },
    [s, profiles, now],
  );

  // Sorted on a copy: `pendingDecisions` hands back the store's own array, and sorting it in
  // place would reorder the list `approvalSheetOpen` reads `[0]` out of. The queue's order is
  // a way of drawing this list, never a change to which request is next. Stable, so a request
  // arriving with the same reach as one on screen goes under it rather than over it.
  const waiting = pendingDecisions(s)
    .filter(({ thread_id }) => !threadIds || (thread_id !== null && threadIds.has(thread_id)))
    .sort((a, b) => reachRank(b) - reachRank(a));

  const emptyRoute: EmptyRoute = {
    kind: "chord",
    action: "thread.new",
    otherwise: t("agents.startAgentAbove"),
    does: t("agents.startsOne"),
  };
  // A sentence and not a control: nothing anybody presses puts a request here, so the
  // way out names where the answers already given are kept. That is History since spec
  // 048, which has no default chord, so the cap is drawn only where somebody bound one.
  const inboxRoute: EmptyRoute = {
    kind: "chord",
    action: "surface.history",
    otherwise: t("agents.historyUnderMoreInThe"),
    does: t("agents.holdsThemUnderDecisions"),
  };

  const newThread: ButtonProps = {
    variant: "ghost",
    onClick: () => {
      s.startNewThread();
      s.setSurface("agents");
    },
    // Read from the binding rather than written here, where it was written in an order
    // `formatChord` does not emit and would have gone stale the first time anyone moved
    // the chord. Null when it has been unbound, and the tooltip then drops the chord.
    title: newThreadChord
      ? t("deck.newThread.whyChord", { chord: newThreadChord })
      : t("deck.newThread.why"),
    testId: "agents-new-thread",
    children: t("agents.start"),
  };

  const built = shown.map(row);
  // The same read as Review's tests line, one per finished agent.
  const lastRun = useLastTests(built.filter((r) => r.group === "finished").map((r) => r.id));
  const rows = built.map((r) =>
    r.group === "finished" ? { ...r, tests: testsLine(lastRun[r.id] ?? null) } : r,
  );
  // A Thread waiting on you with no request behind it: a request is drawn by its own card.
  const asking = new Set(waiting.map((request) => request.thread_id));
  const questions: QuestionRow[] = shown
    .filter((view) => deckGroup(view.state) === "waiting" && !asking.has(view.id))
    .map((view) => {
      const pane = view.windowPaneId ?? null;
      return {
        ...questionRow(view, profiles),
        answer: () => {
          if (pane !== null && s.panes[pane]) {
            s.setActivePane(pane);
            s.setSurface("terminal");
          } else open(view);
        },
      };
    });

  return {
    title: t("agents.agents"),
    /** How many agents there are and how many wait on you, or why that cannot be said. */
    summary: agentsHeading(threads, s.threadsLoaded),
    roleFilter: roleFilter
      ? {
          label: t("agents.role.on", { name: roleFilter.name }),
          clear: {
            variant: "ghost",
            testId: "agents-role-filter-clear",
            title: t("agents.role.clear"),
            onClick: () => s.setAgentsRoleFilter(null),
            children: t("agents.role.clear"),
          } satisfies ButtonProps,
        }
      : null,
    newThread,

    timeline,
    closeTimeline:
      timeline && thread
        ? ({
            variant: "ghost",
            testId: "agents-close-timeline",
            title: t("agents.timeline.close.why", { title: thread.title }),
            onClick: () => setClosed(thread.id),
            children: t("agents.timeline.close"),
          } satisfies ButtonProps)
        : null,

    inboxLabel: t("inbox.label"),
    inboxCount: waiting.length > 0 ? t("inbox.count", { n: waiting.length }) : null,
    // Said out loud because the order is not the one a queue usually has. Drawn only over
    // rows: an ordering rule above an empty queue orders nothing.
    inboxOrder: waiting.length > 0 ? t("inbox.order") : null,
    inboxEmpty: waiting.length === 0,
    inboxWay: t("agents.inbox.way"),
    inboxRoute,
    decisions: waiting.map(decision),

    rows,
    waitingCount: waiting.length + questions.length,
    questions,
    running: rows.filter((r) => r.group === "running"),
    finished: rows.filter((r) => r.group === "finished"),
    // Three answers, because "none", "not read yet" and "could not be read" are different
    // claims and only the first is news. A relaunched window drew the first over a database
    // holding ten of them, which was a false sentence about the one thing this table exists
    // to list. The hook chooses which; the sentences stay literal at the call site, where
    // `components/empty.dom.test.tsx` can read them.
    // Of every Thread, not the filtered ones: a role filter that keeps none is not "none yet",
    // and the header already says the filter is on and how to clear it.
    emptyKind: Object.keys(s.threads).length > 0 ? null : (s.threadsLoaded as "pending" | "loaded" | "failed"),
    emptyRoute,

    backgroundLabel: t("deck.background.label"),
    backgroundHeading: t("deck.background.heading", { n: tasks.length }),
    backgroundLine: t("deck.background.line"),
    hasTasks: tasks.length > 0,
    rebuild: {
      variant: "ghost",
      testId: "agents-rebuild-index",
      title: t("agents.rebuild.why"),
      onClick: () => {
        void api.pathIndexRebuild().catch((error: unknown) => s.pushNotice(describeError(error)));
      },
      children: t("agents.rebuild"),
    } satisfies ButtonProps,
    tasks: tasks.map((task): TaskRow => {
      // A state from a host newer than this build is drawn muted rather than given a colour
      // that would claim to know what it means.
      const tone = TASK_TONE[task.state] ?? "muted";
      // The host's timestamp, read once. A string this build cannot parse draws no clock at
      // all: `NaNs` in the row would be worse than the absence.
      const startedAt = Date.parse(task.started_at);
      return {
        id: task.id,
        title: task.title,
        state: task.state,
        tone,
        progress: task.progress
          ? `${task.progress.done.toLocaleString()} ${task.progress.unit}`
          : null,
        elapsed:
          task.state === "running" && Number.isFinite(startedAt)
            ? formatElapsed(now - startedAt)
            : null,
        detail: task.detail ?? null,
      };
    }),
  };
}
