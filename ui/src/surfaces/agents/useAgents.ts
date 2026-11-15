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

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import * as api from "../../lib/api";
import { leavesTheWorktree, REACH_LABEL, riskTone } from "../../lib/api";
import {
  answerStillReaches,
  describeError,
  pendingDecisions,
  sheetRequest,
  useKeymap,
  useWorkspace,
  waitingOnYou,
  type ThreadView,
} from "../../lib/store";
import { deadlineFor, deadlineKind, type Deadline } from "../../lib/deadline";
import { deckGroup, threadStatus, type DeckGroup } from "../../lib/threadstate";
import { placementNote } from "../../lib/placement";
import { t } from "../../lib/strings";
import { formatDuration, formatElapsed } from "../../lib/time";
import type { ButtonProps } from "../../design/glow/Button";
import type { EmptyRoute } from "../../design/glow/Empty";
import type { KebabItem } from "../../design/glow/Kebab";
import type { PillState } from "../../design/glow/Pill";
import type { Role } from "../../design/glow/icons";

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
  if (actor === "user") return "You";
  // The two prose actors are rendered by the host inside a fixed frame precisely so this
  // side cannot re-attribute them. They contain a space; a runtime id never does.
  if (actor.includes(" ")) return actor;
  const profile = profiles.find((p) => p.runtime_id === actor);
  if (profile) return profile.name;
  return actor
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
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
 * The role a row's avatar is drawn in, until phase 3 gives a Thread a role of its own.
 *
 * `custom` for everything, and the reason is the honesty rule rather than laziness: a role is
 * a claim about what an agent is for, nothing in the event vocabulary carries one yet, and
 * picking `coder` off a runtime id would be Tervin inventing the fact the icon draws.
 */
const ROLE_UNTIL_PHASE_3: Role = "custom";

/** What a filter chip keeps, in the order the bar draws them. */
const FILTERS: readonly {
  id: string;
  label: string;
  why?: string;
  keeps: (group: DeckGroup) => boolean;
}[] = [
  { id: "all", label: "All", keeps: () => true },
  { id: "waiting", label: t("deck.group.waiting"), keeps: (g) => g === "waiting" },
  { id: "working", label: t("deck.group.working"), keeps: (g) => g === "working" },
  { id: "done", label: t("deck.group.done"), keeps: (g) => g === "done" },
  { id: "failed", label: t("deck.group.failed"), keeps: (g) => g === "failed" },
  {
    id: "idle",
    label: t("deck.group.idle"),
    why: t("agents.filter.idle.why"),
    keeps: (g) => g === "idle",
  },
];

/** One row of the table, as the surface draws it. Every string on it is decided here. */
export interface AgentRow {
  id: string;
  role: Role;
  /** The profile's name, or the runtime id where no profile answers for it. */
  agent: string;
  /** The Thread's own title, under the agent's name, so two rows on one runtime differ. */
  title: string;
  titleWhy: string;
  /** The profile the Thread was started from, or the honest absence of one. */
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
}

/** One held decision, as the inbox draws it. */
export interface InboxRow {
  id: string;
  who: string;
  /** How long it has been held, or null where the stamp did not parse. */
  held: string | null;
  gate: { word: string; why: string; stoppable: boolean };
  risk: { level: string; tone: string };
  /** The line that would run, as it would run. */
  action: string;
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

export function useAgents() {
  const s = useWorkspace();
  const threads = useMemo(() => Object.values(s.threads), [s.threads]);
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
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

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

  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const timeline = thread != null && closed !== thread.id;

  const open = useCallback(
    (row: ThreadView) => {
      // A row read back from the database has no events until it is opened.
      // `openStoredThread` fetches them and derives the state from the stream, which is the
      // true one where the stored column is only what was last written to it.
      if (row.storedOnly) void s.openStoredThread(row.id);
      else s.setActiveThread(row.id);
      // Selecting and showing are two acts: the composer under the table sends to whichever
      // agent is selected, so closing the timeline must not deselect the agent being replied
      // to. This is the press that asks for the transcript.
      setClosed(null);
    },
    [s],
  );

  const keeps = FILTERS.find((f) => f.id === filter)!.keeps;
  const needle = query.trim().toLowerCase();
  const shown = useMemo(() => {
    // The three fields a row is actually scanned for, which are the three it draws: the
    // title somebody or some agent wrote, the runtime it is on, and the directory it works
    // in. Not fuzzy: a list of a dozen rows wants a query that either matches or plainly
    // does not, so an empty result is information rather than a hint.
    const matched = threads.filter(
      (row) =>
        keeps(deckGroup(row.state)) &&
        (needle === "" ||
          [row.title, row.runtimeId, row.info?.metadata?.cwd].some((field) =>
            (field ?? "").toLowerCase().includes(needle),
          )),
    );
    return [...matched].sort((a, b) => {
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
  }, [threads, keeps, needle, now]);

  const row = useCallback(
    (view: ThreadView): AgentRow => {
      const status = threadStatus(view, s.pendingApprovals);
      const group = deckGroup(view.state);
      const profile = profiles.find((p) => p.id === view.profileId);
      const placement = placementNote(view.placement, view.info?.metadata?.cwd);
      const cwd = view.info?.metadata?.cwd;
      const mine = s.pendingApprovals.filter((request) => request.thread_id === view.id);
      const cost = observedCost(view);
      const running = group === "working" || group === "waiting";
      const span = spanOf(view, now, running);
      const hasPlan =
        view.hasPlan === true || view.events.some((e) => e.payload.type === "plan.proposed");

      const kebab: KebabItem[] = [
        {
          // The design's own Actions cell, which is one route: the Thread's pane, where its
          // output is. Selecting it as well, because a reader who asked for the terminal is
          // asking about this agent rather than about whichever one was selected before.
          label: t("agents.kebab.terminal"),
          onSelect: () => {
            if (view.storedOnly) void s.openStoredThread(view.id);
            else s.setActiveThread(view.id);
            s.setSurface("terminal");
          },
        },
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
                  if (view.storedOnly) void s.openStoredThread(view.id);
                  else s.setActiveThread(view.id);
                  s.showBoard("specs");
                },
              } satisfies KebabItem,
            ]
          : []),
        // Forgetting one Thread, offered only on a row that is only a record. A live Thread
        // is ended from its own header, where the worktree question is asked; deleting the
        // record of something still running would leave a process nothing accounts for.
        ...(view.storedOnly
          ? [
              {
                label: t("deck.forget"),
                danger: true,
                onSelect: () => void s.forgetThread(view.id),
              } satisfies KebabItem,
            ]
          : []),
      ];

      return {
        id: view.id,
        role: ROLE_UNTIL_PHASE_3,
        agent: profile?.name ?? view.runtimeId,
        title: view.title,
        titleWhy: [view.title, cwd, placement?.claim].filter(Boolean).join("\n"),
        // The profile is the nearest thing to a role this product has: it is what a person
        // assigns a Thread when they start it. Phase 3 gives a Thread a role of its own, and
        // until then a row with no profile behind it says so rather than borrowing the
        // runtime id, which names a program and not a job.
        roleWord: profile?.name ?? t("agents.role.none"),
        roleWhy: profile ? t("agents.role.why") : t("agents.role.none.why"),
        spec: t("agents.spec.none"),
        specWhy: t("agents.spec.none.why"),
        pill: {
          state: PILL_FOR[group],
          // The suffix is decided here and never at the call site, for the reason on the
          // field: it is the honesty rule's own marker, and a component that composes it is
          // a component that can leave it off.
          label: status.enforceable ? status.label : `${status.label} · observed`,
        },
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
            : t("agents.isolation.worktree")
          : t("agents.absent"),
        isolationWhy: placement?.claim ?? t("agents.isolation.none.why"),
        isolationClass: placement ? "meta" : "meta dim",
        waiting: group === "waiting",
        selected: view.id === s.activeThreadId,
        onOpen: () => open(view),
        kebab,
      };
    },
    [s, profiles, now, open],
  );

  const decision = useCallback(
    (request: api.ApprovalRequest): InboxRow => {
      const reaches = answerStillReaches(request, now);
      const reach = widestReach(request);
      const createdAt = Date.parse(request.created_at);
      // An unreadable stamp is no evidence of how long somebody has been waiting.
      const held = Number.isFinite(createdAt) ? formatElapsed(now - createdAt) : null;
      const stoppable = request.interceptable;
      // The one request the sheet can be re-opened on. `approvalSheetOpen` derives its
      // visibility from `sheetRequest` and from nothing else, so Detail is a route for
      // that request and a dead end for every other one.
      const inTheSheet = sheetRequest(s)?.id ?? null;
      return {
        id: request.id,
        who: whoAsked(request.actor, profiles),
        held: held === null ? null : t("inbox.held", { age: held }),
        gate: {
          word: stoppable ? t("gate.stoppable") : t("gate.unstoppable"),
          why: stoppable ? t("inbox.gate.stoppable.why") : t("inbox.gate.unstoppable.why"),
          stoppable,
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
        observed: stoppable ? null : t("inbox.observed"),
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
          onClick: () =>
            void s.resolveApproval(request.id, { outcome: "approve", scope: { scope: "once" } }),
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
  const waiting = [...pendingDecisions(s)].sort((a, b) => reachRank(b) - reachRank(a));

  const clear = useCallback(() => {
    setQuery("");
    setFilter("all");
  }, []);

  const emptyRoute: EmptyRoute = {
    kind: "chord",
    action: "thread.new",
    otherwise: "New Thread above",
    does: "starts one.",
  };
  const noMatchRoute: EmptyRoute = {
    kind: "control",
    label: t("deck.filter.clear"),
    onPress: clear,
  };
  // A sentence and not a control: nothing anybody presses puts a request here, so the
  // way out names where the answers already given are kept. That is History since spec
  // 048, which has no default chord, so the cap is drawn only where somebody bound one.
  const inboxRoute: EmptyRoute = {
    kind: "chord",
    action: "surface.history",
    otherwise: "History, under More in the sidebar,",
    does: "holds them under Decisions.",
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
    children: t("deck.newThread"),
  };

  return {
    kicker: "agents",
    title: agentsHeading(threads, s.threadsLoaded),
    line: t("agents.line"),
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
    inboxKicker: t("inbox.kicker"),
    inboxCount: waiting.length > 0 ? t("inbox.count", { n: waiting.length }) : null,
    // Said out loud because the order is not the one a queue usually has. Drawn only over
    // rows: an ordering rule above an empty queue orders nothing.
    inboxOrder: waiting.length > 0 ? t("inbox.order") : null,
    inboxEmpty: waiting.length === 0,
    inboxWay: t("agents.inbox.way"),
    inboxRoute,
    decisions: waiting.map(decision),

    controlsLabel: t("agents.controls.label"),
    searchLabel: t("deck.filter.label"),
    searchPlaceholder: t("deck.filter.placeholder"),
    query,
    onQueryChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
    filters: FILTERS.map((f) => ({
      id: f.id,
      label: f.label,
      why: f.why,
      selected: f.id === filter,
      onPress: () => setFilter(f.id),
    })),
    count:
      threads.length === 0 ? null : t("deck.filter.count", { shown: shown.length, total: threads.length }),

    columns: [
      "Agent",
      "Role",
      "Spec",
      "Status",
      "Duration",
      "Cost",
      "Isolation",
      "Actions",
    ],
    tableLabel: t("agents.table.label"),
    rows: shown.map(row),
    hasRows: shown.length > 0,
    // Three answers, because "none", "not read yet" and "could not be read" are different
    // claims and only the first is news. A relaunched window drew the first over a database
    // holding ten of them, which was a false sentence about the one thing this table exists
    // to list. The hook chooses which; the sentences stay literal at the call site, where
    // `components/empty.dom.test.tsx` can read them.
    emptyKind: threads.length > 0 ? null : (s.threadsLoaded as "pending" | "loaded" | "failed"),
    emptyRoute,
    noMatch: threads.length > 0 && shown.length === 0,
    noMatchRoute,

    backgroundLabel: t("deck.background.label"),
    backgroundHeading: t("deck.background.heading", { n: tasks.length }),
    backgroundLine: t("deck.background.line"),
    hasTasks: tasks.length > 0,
    rebuild: {
      variant: "ghost",
      size: "band",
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
