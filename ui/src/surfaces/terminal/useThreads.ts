/**
 * The Threads column's one hook: the list, its groups, its words and its actions.
 *
 * Every rule the Deck carried about a Thread row lives here, so `ThreadsColumn.tsx` is
 * JSX and nothing else. The derivations are the Deck's own, moved rather than rewritten:
 * the group partition is `deckGroup`, the state word is `threadStatus`, the elapsed time
 * is `formatElapsed`, and the cost is the newest `cost.updated` snapshot a runtime
 * actually sent.
 *
 * **Three readings are new here and each of them is an absence first.** A sparkline is
 * drawn only where the runtime reported tokens; a rate is measured between two snapshots
 * that both arrived and is null otherwise; a deadline kind is drawn only on a card that
 * has a request waiting, and it is the kind the request is under rather than a countdown.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { copyText } from "../../lib/cover";
import {
  describeError,
  pendingDecisions,
  useWorkspace,
  type CostPoint,
  type ThreadView,
} from "../../lib/store";
import { deckGroup, inFlight, threadStatus, turnInFlight, type DeckGroup } from "../../lib/threadstate";
// The Threads column's deadline and the Agents surface's are one claim about one request,
// so they are one module. This file carried its own `deadlineKind` while phase 2c had both
// surfaces mid-move; the Agents fix round put the module at `lib/deadline.ts` and ruled
// that this copy switches to it in 2c's retirement task, which is where that happened.
import { deadlineFor } from "../../lib/deadline";
import { placementNote } from "../../lib/placement";
import { roleLabel } from "../../lib/rolelevel";
import { t } from "../../lib/strings";
import { formatElapsed } from "../../lib/time";
import { abbreviatePath, describeOutcome } from "./useComposer";
import { openThreadInSplit } from "../../lib/filepane";
import { tokenLine, type TokenLine } from "./tokenline";
import type { EmptyRoute } from "../../design/tervin/Empty";
import type { RowMenuItem } from "../../design/tervin/RowMenu";
import type { Role } from "../../design/tervin/roles";
import type { CardState, StateWord } from "../../design/tervin/shapes";

/**
 * The card's token line box, in pixels.
 *
 * 44 by 16, which is `Tervin.dc.html:182` exactly. It was 60 by 18 — the Glow stat chip's
 * width with two pixels off its height — chosen for a chip rather than for this card's
 * meta line. Here rather than in `ThreadsColumn` because the path is built here: an
 * `<svg>`'s width and height are attributes on the element, so the two have to agree, and
 * two copies of a number that must agree is one copy too many.
 */
export const SPARK_W = 44;
export const SPARK_H = 16;

/**
 * The groups the column draws, in the order it draws them.
 *
 * The Deck's order and the Deck's argument: waiting first because it is the only group
 * asking a question, working next because it is the only one still changing, and a
 * failure below both because it has already happened and will not move while it is read.
 */
const GROUPS: { id: DeckGroup; heading: string }[] = [
  { id: "waiting", heading: t("deck.group.waiting") },
  { id: "working", heading: t("deck.group.working") },
  { id: "failed", heading: t("deck.group.failed") },
  { id: "done", heading: t("deck.group.done") },
  { id: "idle", heading: t("deck.group.idle") },
];

/**
 * How often a live card's elapsed time is redrawn, in milliseconds.
 *
 * One second, the resolution it is shown at, and the Deck's own constant. The interval
 * exists only while something is working or waiting, so a column of finished cards has no
 * timer at all: this is a clock and not an animation.
 */
const TICK_MS = 1000;

/**
 * Below how many Threads the filter box is furniture.
 *
 * Five, the Deck's threshold, which is about where a list stops fitting the eye in one
 * pass. The second arm of the condition it feeds is not symmetry: a query keeps filtering
 * whether or not the box is drawn, so while there is one the box stays however short the
 * list it is narrowing has become. A way out that is not on screen is no way out.
 */
const FILTER_FLOOR = 5;

/** The most rows `threads_recent` answers with, which is the most Clear history can count. */
const FORGET_ALL_COUNTED = 500;

/**
 * A Thread's state to the pill it wears.
 *
 * Five words to ten, and the mapping is a narrowing rather than a rename: `threadStatus`
 * writes the label, which is the runtime's own state with its underscores taken out, and
 * this only chooses the glyph and ink it is drawn in. The partition is `deckGroup`'s
 * rather than a table of every `ThreadState`: a state this build has never seen lands in `idle` and is
 * drawn still, which is the honest answer to "Tervin cannot tell".
 */
const PILL_FOR: Record<DeckGroup, StateWord> = {
  waiting: "waiting",
  working: "running",
  failed: "failed",
  done: "done",
  idle: "paused",
};

/**
 * The colour the design draws a card's line, its bloom and its pill in, per group.
 *
 * `Tervin.dc.html:420-427`'s `ST` table, which gives every state one colour and reads it
 * three ways. The tokens are the chrome's rather than the well's — this column is chrome —
 * and the same five the status word is drawn in, so its ink and the line's stroke cannot
 * disagree about what running looks like.
 *
 * A token reference rather than a literal: `design/geometry.test.ts` refuses a colour
 * written in a component, and a surface that hard-coded the design's `#22D3EE` would be
 * one chrome switch away from being wrong.
 */
const STATE_COLOUR: Record<DeckGroup, string> = {
  waiting: "var(--foreground)",
  working: "var(--primary)",
  failed: "var(--destructive)",
  done: "var(--success)",
  idle: "var(--muted-foreground)",
};

/**
 * What the card says the token line is, in each of the two axes it can have.
 *
 * Ruling R8's second clause, drawn rather than assumed: a `cost.updated` arrives once per
 * turn, so this line is tokens per turn and must not be read as a rate. Literals here
 * rather than in `strings.ts` for the reason the column's four empty sentences are
 * literals: they are claims about this one picture, and the pair only makes sense read
 * together.
 */
const LINE_WHY_TIME =
  "Tokens reported per turn, plotted against the time each report arrived. A runtime " +
  "reports once a turn, so these are every reading there is rather than a sample.";
const LINE_WHY_TURNS =
  "Tokens reported per turn, one point per reading. The times they arrived could not be " +
  "read, so the spacing is the readings rather than the clock.";

/**
 * What this Thread has been observed costing, and null where nothing has said.
 *
 * Evidence and never configuration: nothing here consults `capabilities.cost_reporting`,
 * because a runtime that declares cost reporting and has reported none has nothing to
 * draw. Backwards through the events, because the newest snapshot is the current one.
 *
 * An absent field is absent rather than zero. A provider that does not price its turns
 * omits it, and `$0.00` would be Tervin saying the turn was free.
 */
function observedCost(thread: ThreadView): string | null {
  for (let i = thread.events.length - 1; i >= 0; i--) {
    const event = thread.events[i];
    if (event?.payload.type !== "cost.updated") continue;
    const snapshot = (event.payload as { snapshot?: unknown }).snapshot;
    if (!snapshot || typeof snapshot !== "object") return null;
    const usd = (snapshot as Record<string, unknown>).total_cost_usd;
    if (typeof usd !== "number" || !Number.isFinite(usd)) return null;
    // Two decimals because that is the resolution money is read at, and because a raw
    // float from a provider is fourteen digits of noise beside a Thread title.
    return `$${usd.toFixed(2)}`;
  }
  return null;
}

/**
 * How fast tokens are arriving, measured between the last two snapshots that arrived.
 *
 * **Never averaged over the Thread's life and never extrapolated.** A rate over the whole
 * run answers a question nobody asked, which is what it *has* been, while the card is
 * trying to say what is happening now; and a rate carried on after the snapshots stopped
 * would be a live reading of a Thread that has gone quiet. So this is one difference over one
 * interval, both ends observed, and null the moment either end is missing.
 *
 * **Both ends come from the same place.** This used to take the delta off `costSeries`
 * and walk `thread.events` backwards for the two timestamps, because the series carried no
 * stamps — two sources for one reading, and a whole timeline re-walked per card per frame.
 * Ruling R8 put the stamp in the series beside the delta it belongs to and handover H-C
 * made the two one reading, so the number and the line drawn above it are measured from
 * one array of pairs that cannot fall out of step.
 */
function tokenRate(points: CostPoint[] | undefined): string | null {
  if (!points || points.length < 2) return null;
  const last = points[points.length - 1]!;
  const before = points[points.length - 2]!;
  if (!Number.isFinite(last.at) || !Number.isFinite(before.at)) return null;
  const seconds = (last.at - before.at) / 1000;
  // Two snapshots inside one millisecond divide by zero, and a clock that went backwards
  // is not an interval. Either is an absence rather than a number to round.
  if (!(seconds > 0)) return null;
  const perSecond = last.delta / seconds;
  return t("threads.rate", { rate: perSecond >= 10 ? Math.round(perSecond).toLocaleString() : perSecond.toFixed(1) });
}

/** One card, as the column draws it. Every string on it is decided here. */
export interface ThreadCard {
  id: string;
  title: string;
  /**
   * The glyph the avatar draws and the role's own name, each where the Thread's record has it.
   *
   * Ruling R5: both are null for every Thread nobody launched from a Task with a role, and the
   * card draws no tile and no word. `icon` alone is null for a Role written before glyphs were
   * kept: its name, and no tile rather than `custom`, which is a shape somebody picks.
   */
  role: { icon: Role | null; colour: string; name: string | null };
  /** The colour this card's state is drawn in: its line, its bloom and its pill. */
  stateColour: string;
  /** The profile's name, or the runtime id where no profile answers for it. */
  who: string;
  /** Where it is working and what that directory is, or null where nothing has said. */
  where: string | null;
  whereTitle: string;
  /**
   * The state's colour and the whole word beside it, `· observed` suffix included.
   *
   * The suffix is part of the label rather than something the column appends, because it
   * is a claim about what Tervin can do and not a decoration: a call site that composes it
   * is a call site that can forget it. This card used to carry an `observed` boolean and
   * let `ThreadsColumn` build the string, which is the shape `useAgents` already refused
   * for the same reason. Five surfaces draw this marker and `app.threadstate.dom.test.tsx`
   * holds them to it character for character.
   */
  pill: { state: StateWord; label: string };
  /** Which of the Card's five states this card is drawn in. */
  card: CardState;
  /**
   * Whether an answer would stop anything. `word` is null on a Thread with nothing in
   * flight: "can be stopped" under a completed one read as a claim about finished work.
   */
  gate: { word: string | null; why: string; enforceable: boolean };
  /** What it last did, or the restart that took its events. Null on a fresh Thread. */
  action: string | null;
  actionWhy: string | null;
  /**
   * Whether that line is the restart rather than an event.
   *
   * Two different claims in one place, so the card names them apart: a Thread that was
   * cut off has no last event, and one that failed on its own account has one. A reader
   * looking for a mistake needs to know which of the two they are looking at.
   */
  interrupted: boolean;
  /**
   * The token line, or null where there is nothing a line could be drawn through.
   *
   * Null covers two different facts and {@link ThreadCard.tokensReported} is what tells
   * them apart: nothing reported, where the design's *no tokens reported* is drawn, and a
   * single reading, where nothing is drawn because one point is not a line and the
   * sentence would be false.
   */
  line: TokenLine | null;
  /** Whether this runtime has reported any tokens at all. */
  tokensReported: boolean;
  /** What the line plots, which depends on whether its clock could be read. */
  lineWhy: string;
  elapsed: string | null;
  rate: string | null;
  /** What the rate was measured between, so a reading nobody can decompose says how. */
  rateWhy: string;
  cost: string | null;
  costWhy: string;
  /**
   * The one figure the meta row draws, which is the design's single slot at `:186`.
   *
   * The rate where a runtime reported one, the cost where it priced the turn instead, and
   * *not reported* where it did neither — which is ours rather than the design's, whose
   * prototype draws an empty string. `kind` is what the column addresses it by, so a test
   * asking whether a rate was drawn still gets a straight answer.
   */
  figure: { kind: "rate" | "cost"; text: string; why: string };
  deadline: { word: string; why: string } | null;
  providerGated: string | null;
  selected: boolean;
  renaming: string | null;
  /** The Kill question, drawn on the card while it is open and nowhere else. */
  killing: { ask: string; confirm: string; cancel: string } | null;
  onKillConfirm: () => void;
  onKillCancel: () => void;
  /** The Fork question, drawn as the Kill one is: it says what is left behind before the press. */
  forking: { ask: string; confirm: string; cancel: string } | null;
  onForkConfirm: () => void;
  onForkCancel: () => void;
  /** Asked before the agent is told to shorten the conversation, or `null`. */
  shortening: { ask: string; confirm: string; cancel: string } | null;
  onShortenConfirm: () => void;
  onShortenCancel: () => void;
  /** The Thread this one was forked from, in words, or null. */
  forkedFrom: string | null;
  kebab: RowMenuItem[];
  kebabReason: string;
  /** A partial capability's caveat, drawn at the menu's foot while Pause or Fork is offered. */
  kebabNote: string | null;
  onOpen: () => void;
  /** Middle click: opens the Thread's tab without taking the keyboard off this list. */
  onOpenBackground: () => void;
  onRenameStart: () => void;
  onRenameChange: (value: string) => void;
  /** Return: commits, and gives the keyboard back to the card. */
  onRenameSubmit: () => void;
  /** A blur: commits, and leaves the keyboard wherever the press that caused it put it. */
  onRenameCommit: () => void;
  onRenameAbandon: () => void;
  renameLabel: string;
}

export function useThreads() {
  const s = useWorkspace();
  const threads = useMemo(() => Object.values(s.threads), [s.threads]);
  const decisions = pendingDecisions(s).length;

  // Running only while something is actually in flight, so a column of finished cards has
  // no timer at all. A finished row's age stops mattering the moment it finishes.
  //
  // `inFlight` rather than the two groups written out here: `useFleet` asks the same
  // question to decide whether the dock's Live pill pulses, and a clock that has stopped
  // beside a dot that has not is the two copies disagreeing on screen.
  const anyLive = threads.some((thread) => inFlight(thread.state));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!anyLive) return;
    // Read again as the clock starts, not left at whatever it was when the column
    // mounted. The Terminal surface is never unmounted, so that reading can be minutes
    // old by the time the first Thread starts, and every age on the column would be short
    // by exactly how long the window had been open.
    setNow(Date.now());
    const handle = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [anyLive]);

  const [filter, setFilter] = useState("");
  /** The record's Thread count once Clear history has asked for it, or null. */
  const [clearing, setClearing] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  /**
   * The Thread whose Kill has been asked for and not yet answered, or null.
   *
   * One at a time and held here rather than per card, for the reason the rename is: two
   * open questions over one list is two answers to "which of these am I ending".
   */
  const [killing, setKilling] = useState<string | null>(null);
  /** The card asking whether to fork it, held here for the same reason. */
  const [forking, setForking] = useState<string | null>(null);
  const [shortening, setShortening] = useState<string | null>(null);
  /**
   * The card to put the keyboard back on when a rename ends at the keyboard's own request.
   *
   * A field that takes focus has to give it back, and this one has nowhere of its own to
   * give it to: the menu row that opened it is inside a sheet that closes with it. Set
   * only by Return and Escape and never by a blur, because a blur is also what a click on
   * another control produces and pulling focus back after one takes the keyboard away
   * from what the reader just pressed.
   */
  const returnToCard = useRef<string | null>(null);
  useEffect(() => {
    const id = returnToCard.current;
    if (renaming !== null || id === null) return;
    returnToCard.current = null;
    // The card itself, which is the focusable element in it: the menu row that opened
    // the field is inside a sheet that closed with it, so there is nothing else in the
    // card the keyboard can be given back to.
    document
      .querySelector<HTMLElement>(`[data-threads-card="${CSS.escape(id)}"] [data-slot="card"]`)
      ?.focus();
  }, [renaming]);

  const query = filter.trim().toLowerCase();
  const shown = threads.filter(
    (thread) =>
      query === "" ||
      [thread.title, thread.runtimeId, thread.info?.metadata?.cwd].some((field) =>
        (field ?? "").toLowerCase().includes(query),
      ),
  );

  const open = useCallback(
    (thread: ThreadView, focus: boolean) => {
      // A card read back from the database has no events until it is opened.
      // `openStoredThread` fetches them and derives the state from the stream, which is
      // the true one where the stored column is only what was last written to it.
      if (thread.storedOnly) void s.openStoredThread(thread.id).catch((error) => s.pushNotice(describeError(error)));
      else s.setActiveThread(thread.id);
      // Middle click selects without moving the reader, which is what "in the background"
      // means for a column that stands beside the well rather than in front of it.
      if (focus) s.setSurface("agents");
    },
    [s],
  );

  const card = useCallback(
    (thread: ThreadView): ThreadCard => {
      const status = threadStatus(thread, s.pendingApprovals);
      const group = deckGroup(thread.state);
      const profile = s.agents?.profiles.find((p) => p.id === thread.profileId);
      const placement = placementNote(thread.placement, thread.info?.metadata?.cwd);
      const cwd = thread.info?.metadata?.cwd;
      const last = [...thread.events].reverse().find((e) => e.payload.type !== "thread.state");
      const mine = s.pendingApprovals.filter((request) => request.thread_id === thread.id);
      const points = s.costPoints[thread.id];
      // The design's own box, `Tervin.dc.html:182`. The path is built here rather than in
      // the column because its horizontal axis is a reading of the data, not a style.
      const line = tokenLine(points, SPARK_W, SPARK_H);
      const cost = observedCost(thread);
      const rate = tokenRate(points);
      // Only while it is working or waiting: what a finished Thread took is a fact about
      // the past. Measured from the last event rather than from a start time, which is
      // the narrower claim this data supports, since a `ThreadView` has no `started_at`.
      const at = thread.events[thread.events.length - 1]?.ts;
      const since = at ? Date.parse(at) : NaN;
      const elapsed =
        (group === "working" || group === "waiting") && Number.isFinite(since)
          ? formatElapsed(now - since)
          : null;
      // Not the same claim as `observed` beside the state: this is about the session, and
      // the marker is about the state on this card. They differ whenever Tervin is holding
      // a request it can answer for a session it does not otherwise gate.
      const providerGated =
        thread.info?.permissions != null && !thread.info.permissions.tervin_can_intercept
          ? thread.info.permissions.explanation
          : null;
      // An agent kept past a quit that this window does not have: the host's sentence says where
      // it is, and "did not survive the restart" would be a guess about it (#911).
      const kept = thread.kept;
      const interrupted = kept ? undefined : thread.interruptedByRestart;
      // The runtime's own answer about whether a turn can be stopped, and never a guess
      // from which runtime it is. `supported` or `partial`, never silence: a capability
      // is upgraded by evidence rather than by an absence, so a runtime that has said
      // nothing has not said a turn can be interrupted, and the row says so instead of
      // offering a press that may do nothing. `partial` works with a caveat, which the
      // menu's foot says (`kebabNote`).
      const interrupt = thread.capabilities?.interrupt;
      const stoppable = interrupt?.level === "supported" || interrupt?.level === "partial";
      // The registry's latest answer, and not where the row came from: a stored row can
      // name a session the host still holds after a webview reload, and a live row's
      // session can have ended. With no session there is nothing to pause or end, and
      // forgetting the record is the whole-column control.
      const held = thread.info != null;
      // A turn in flight, which is what Pause stops: by the state, or by the runtime's own
      // word (a Muse question waits for input inside its turn). Between turns Codex's
      // interrupt finds nothing and still answers success, so a Pause offered then did
      // nothing and said nothing.
      const pausable =
        stoppable && held && (turnInFlight(thread.state) || thread.info?.turn_active === true);

      // A live session answers for itself; a row with none by what its adapter declares. Only a
      // declared level offers it, and never a runtime's name.
      const fork = thread.capabilities?.fork ?? s.agents?.forks?.[thread.runtimeId];
      // The first reason Fork is off, in words. The host checks every one again at the press.
      const forkOff =
        fork?.level === "unsupported"
          ? fork.reason
          : fork?.level !== "supported" && fork?.level !== "partial"
            ? t("threads.fork.unseen")
            : thread.role || thread.onTask
              ? t("threads.fork.task")
              : thread.paneId || (!held && !thread.canFork)
                ? t("threads.fork.unrecorded")
                : held && (turnInFlight(thread.state) || thread.info?.turn_active === true)
                  ? t("threads.fork.busy")
                  : null;
      const compact = thread.capabilities?.compact;
      const compactOff = !held
        ? t("threads.compact.none")
        : compact?.level === "unsupported"
          ? compact.reason
          : compact?.level !== "supported" && compact?.level !== "partial"
            ? t("threads.compact.unseen")
            : turnInFlight(thread.state) || thread.info?.turn_active === true
              ? t("threads.compact.busy")
              : null;
      const parent = thread.parentId ? s.threads[thread.parentId] : undefined;

      const kebab: RowMenuItem[] = [
        {
          // "Pause" is the design's word and `thread_interrupt` is what it does: the turn
          // in flight stops and the session stays open. It is not a resume point and
          // nothing here says it is.
          label: t("threads.kebab.pause"),
          disabled: !pausable,
          onSelect: () => {
            void (async () => {
              // Asked again at the press: a row nobody polls can hold a `turn_active` read
              // just before its turn ended, and an interrupt between turns answers success
              // having stopped nothing.
              const now = await api.threadInfo(thread.id).catch(() => undefined);
              const state = useWorkspace.getState().threads[thread.id]?.state ?? thread.state;
              if (now === null || (now && !now.turn_active && !turnInFlight(state))) {
                void s.refreshThreadInfo(thread.id);
                s.pushNotice(t("threads.pause.none"));
                return;
              }
              await api
                .threadInterrupt(thread.id)
                // A refused interrupt produces no event, so silence here would be silence
                // everywhere: the turn goes on running and the person who asked it to stop
                // has been told nothing.
                .catch((e) => s.pushNotice(t("thread.interrupt.failed", { reason: describeError(e) })));
            })();
          },
        },
        {
          // Asked before it is done, because ending a session decides about a worktree
          // and cannot be undone. The card draws the question; this row only opens it.
          label: t("threads.kebab.kill"),
          danger: true,
          disabled: !held && !kept?.can_stop,
          onSelect: () => {
            setForking(null);
            setShortening(null);
            setKilling(thread.id);
          },
        },
        // A row read back after a restart, which a person may start again with its runtime's
        // own resume. Only on the press; offered disabled where it cannot be, and the reason
        // is the menu's foot.
        ...(thread.storedOnly && !held && thread.resumable
          ? [
              {
                label: t("threads.kebab.resume"),
                disabled: !thread.resumable.can,
                onSelect: () =>
                  void api
                    .threadResume(thread.id)
                    .then((resumed) => {
                      s.pushNotice(t("threads.resume.done", { title: thread.title }));
                      for (const notice of resumed.attachment_notices) s.pushNotice(notice);
                      // Its history before the restart, under what it does now.
                      void s.loadThreadEvents(thread.id).catch(() => {});
                    })
                    .catch((e) => s.pushNotice(describeError(e))),
              },
            ]
          : []),
        // #360: a worktree kept at the stop is retried by another stop, which needs no
        // session; Kill is offered only while there is one.
        ...(thread.keptWorktree && !held
          ? [
              {
                label: t("threads.kebab.cleanup"),
                onSelect: () =>
                  void api
                    .threadStop(thread.id)
                    .then((outcome) => {
                      s.noteStopOutcome(thread.id, outcome);
                      s.pushNotice(describeOutcome(outcome));
                    })
                    .catch((e) => s.pushNotice(describeError(e))),
              },
            ]
          : []),
        {
          // Asked before it is done, because it starts an agent and leaves uncommitted work behind.
          label: t("threads.kebab.fork"),
          disabled: forkOff !== null,
          onSelect: () => {
            setKilling(null);
            setShortening(null);
            setForking(thread.id);
          },
        },
        {
          // Asked first, because what the summary leaves out is gone from the agent for good.
          label: t("threads.kebab.compact"),
          disabled: compactOff !== null,
          onSelect: () => {
            setKilling(null);
            setForking(null);
            setShortening(thread.id);
          },
        },
        {
          label: t("deck.rename"),
          onSelect: () => setRenaming({ id: thread.id, value: thread.title }),
        },
        {
          // The briefing the handoff builds, onto the clipboard and nowhere else. Nothing
          // leaves the machine on this path: it is the same bundle the composer would
          // have received, put where the reader can paste it themselves.
          label: t("threads.kebab.bundle"),
          onSelect: () => {
            void api
              .threadHandoff(thread.id)
              .then(async (handoff) => {
                const copied = await copyText(handoff.prompt);
                if (copied === undefined) return;
                s.pushNotice(copied ? t("threads.bundle.copied") : t("threads.bundle.refused"));
              })
              .catch((e) => s.pushNotice(describeError(e)));
          },
        },
        { label: t("threads.kebab.split"), onSelect: () => openThreadInSplit(thread.id) },
        {
          // Disabled with a reason rather than absent. The design draws this row and
          // Tervin has no command that opens a second window on a Thread, so the honest
          // form of a capability the product does not have is a control that says so.
          label: t("threads.kebab.window"),
          disabled: true,
          onSelect: () => {},
        },
      ];

      return {
        id: thread.id,
        title: thread.title,
        // The host's record of the Role a board launch used (spec 005); null draws nothing.
        // that had a `LaunchRole` in hand; every other way of starting a Thread leaves it
        // null, and null draws a neutral glyph and no word.
        role: { icon: thread.role?.glyph ?? null, colour: thread.role?.colour ?? "", name: thread.role ? roleLabel(thread.role) : null },
        stateColour: STATE_COLOUR[group],
        who: profile?.name ?? thread.runtimeId,
        where: cwd
          ? `${placement ? `${placement.marker} · ` : ""}${abbreviatePath(cwd)}`
          : (placement?.marker ?? null),
        whereTitle: [profile?.name ?? thread.runtimeId, cwd, placement?.claim]
          .filter(Boolean)
          .join("\n"),
        pill: {
          state: PILL_FOR[group],
          // The suffix is decided here and never at the call site, for the reason on the
          // field: it is the honesty rule's own marker, and a component that composes it is
          // a component that can leave it off.
          label: status.enforceable ? status.label : `${status.label} · observed`,
        },
        // Selection wins over activity, because the card's ring is answering "which one
        // am I reading" and the pill beside it already answers "what is it doing".
        card:
          thread.id === s.activeThreadId
            ? "selected"
            : group === "working"
              ? "running"
              : group === "waiting"
                ? "waiting"
                : "idle",
        gate: {
          word:
            group !== "working" && group !== "waiting"
              ? null
              : status.enforceable
                ? t("gate.stoppable")
                : t("gate.unstoppable"),
          why: status.note ?? t("deck.gate.why"),
          enforceable: status.enforceable,
        },
        // A Thread the window lost to a restart says so where its last event would have
        // been, because it has none: the card is the memory of a Thread rather than a
        // Thread, and the events went with the process.
        action: interrupted
          ? t("deck.interrupted", { doing: interrupted.wasDoing.replace(/_/g, " ") })
          : (kept?.said ?? last?.summary ?? null),
        actionWhy: interrupted
          ? `${t("deck.interrupted.why", {
              doing: interrupted.wasDoing.replace(/_/g, " "),
              where: interrupted.cwd ? t("deck.interrupted.in", { cwd: interrupted.cwd }) : "",
            })}${
              thread.resumable
                ? ` ${thread.resumable.can ? t("threads.resume.offer") : thread.resumable.why}`
                : ""
            }`
          : (kept?.said ?? last?.summary ?? null),
        interrupted: interrupted != null,
        line,
        // The series exists at all, which is a different question from whether it is long
        // enough to draw. An absent key is *nothing was reported*; one point is a reading.
        tokensReported: (points?.length ?? 0) > 0,
        lineWhy: line?.axis === "turns" ? LINE_WHY_TURNS : LINE_WHY_TIME,
        elapsed,
        rate,
        rateWhy: t("threads.rate.why"),
        cost,
        costWhy: cost ? t("deck.cost.why") : t("deck.cost.none.why"),
        // One figure, which is the design's `th.rate` at `:584` read out: the rate where
        // there is one, the price where there is not, and — ours — the absence said in
        // words where a runtime reported neither, rather than the empty string the
        // prototype leaves in the slot.
        figure: rate
          ? { kind: "rate", text: rate, why: t("threads.rate.why") }
          : {
              kind: "cost",
              text: cost ?? t("deck.cost.none"),
              why: cost ? t("deck.cost.why") : t("deck.cost.none.why"),
            },
        deadline: deadlineFor(mine, now),
        providerGated,
        selected: thread.id === s.activeThreadId,
        renaming: renaming?.id === thread.id ? renaming.value : null,
        killing:
          killing === thread.id
            ? {
                // What a Stop of a kept agent would lose is in the host's own words.
                ask: [kept?.said, t("thread.end.confirm")].filter(Boolean).join(" "),
                confirm: t("thread.end"),
                cancel: t("thread.end.cancel"),
              }
            : null,
        onKillConfirm: () => {
          setKilling(null);
          void api
            .threadStop(thread.id)
            .then((outcome) => {
              s.noteStopOutcome(thread.id, outcome);
              s.pushNotice(describeOutcome(outcome));
              // It was read as it ended, and what it did before the quit is only on disk (#1049).
              if (kept) void s.loadThreadEvents(thread.id).catch(() => {});
            })
            .catch((e) => s.pushNotice(describeError(e)))
            // Read on failure too: a stop can remove the session and then fail in its
            // worktree cleanup, and the last positive answer would keep Kill offered.
            .finally(() => void s.refreshThreadInfo(thread.id));
        },
        onKillCancel: () => setKilling(null),
        forking:
          forking === thread.id
            ? {
                ask: t("threads.fork.ask"),
                confirm: t("threads.fork.confirm"),
                cancel: t("thread.end.cancel"),
              }
            : null,
        onForkConfirm: () => {
          setForking(null);
          void api
            .threadFork(thread.id)
            .then((made) => {
              s.pushNotice(t("threads.fork.done", { title: thread.title }));
              for (const notice of made.attachment_notices) s.pushNotice(notice);
              s.setActiveThread(made.thread_id);
            })
            .catch((e) => s.pushNotice(describeError(e)));
        },
        onForkCancel: () => setForking(null),
        shortening:
          shortening === thread.id
            ? {
                ask: t("threads.compact.ask"),
                confirm: t("threads.compact.confirm"),
                cancel: t("thread.end.cancel"),
              }
            : null,
        onShortenConfirm: () => {
          setShortening(null);
          void api.threadCompact(thread.id).catch((e) => s.pushNotice(describeError(e)));
        },
        onShortenCancel: () => setShortening(null),
        forkedFrom: thread.parentId
          ? parent
            ? t("threads.fork.from", { title: parent.title })
            : t("threads.fork.fromForgotten")
          : null,
        kebab,
        // The menu states one reason at its foot, so the reason has to describe every row
        // that is off. A Thread with no session behind it has both Pause and Kill
        // disabled, and a reason that only mentioned interruption would leave the reader
        // looking at a dead Kill with nothing said about it.
        kebabReason: [
          !held && kept
            ? kept.said
            : !held
            ? thread.resumable && !thread.resumable.can
              ? `${t("threads.kebab.reason.record")} ${thread.resumable.why}`
              : t("threads.kebab.reason.record")
            : !stoppable
              ? t("threads.kebab.reason.both")
              : pausable
                ? t("threads.kebab.reason.window")
                : t("threads.kebab.reason.idle"),
          forkOff && t("threads.fork.off", { why: forkOff }),
          compactOff && t("threads.compact.off", { why: compactOff }),
        ]
          .filter(Boolean)
          .join(" "),
        kebabNote:
          [
            pausable && interrupt?.level === "partial" ? interrupt.note : null,
            !forkOff && fork?.level === "partial" ? fork.note : null,
            !compactOff && compact?.level === "partial" ? compact.note : null,
          ]
            .filter(Boolean)
            .join(" ") || null,
        onOpen: () => open(thread, true),
        onOpenBackground: () => open(thread, false),
        onRenameStart: () => setRenaming({ id: thread.id, value: thread.title }),
        onRenameChange: (value: string) => setRenaming({ id: thread.id, value }),
        onRenameSubmit: () => {
          // Claimed before the field closes, because the effect above reads it after the
          // render that takes the field away.
          returnToCard.current = thread.id;
          if (renaming?.value.trim()) void s.renameThread(thread.id, renaming.value);
          setRenaming(null);
        },
        // No claim on the keyboard. A blur is also what a click on another control
        // produces, and pulling focus back to the card after one would take the keyboard
        // away from what the reader just pressed.
        onRenameCommit: () => {
          if (renaming?.value.trim()) void s.renameThread(thread.id, renaming.value);
          setRenaming(null);
        },
        onRenameAbandon: () => {
          returnToCard.current = thread.id;
          setRenaming(null);
        },
        renameLabel: t("deck.rename.label", { title: thread.title }),
      };
    },
    [s, now, renaming, killing, forking, shortening, open],
  );

  const groups = GROUPS.map((group) => ({
    id: group.id,
    heading: t("deck.group.heading", {
      heading: group.heading,
      n: shown.filter((thread) => deckGroup(thread.state) === group.id).length,
    }),
    // Beside the Thread count and never replacing it: this heading counts Threads, and a
    // Thread holding three requests is one card. Only on the group that can have one, and
    // only above zero.
    decisions:
      group.id === "waiting" && decisions > 0
        ? {
            label: t("deck.decisions", { n: decisions }),
            why: t("deck.decisions.why", {
              decisions,
              threads: shown.filter((thread) => deckGroup(thread.state) === "waiting").length,
            }),
          }
        : null,
    cards: shown.filter((thread) => deckGroup(thread.state) === group.id).map(card),
  })).filter((group) => group.cards.length > 0);

  const storedCount = threads.filter((thread) => thread.storedOnly).length;
  const clear = useCallback(() => setFilter(""), []);

  const emptyRoute: EmptyRoute = {
    kind: "chord",
    action: "thread.new",
    otherwise: "New Thread in the command palette",
    does: "starts one.",
  };
  const noMatchRoute: EmptyRoute = {
    kind: "control",
    label: t("deck.filter.clear"),
    onPress: clear,
  };

  return {
    label: t("threads.column.label"),
    groups,
    /**
     * The total, which the design's header chip carries (`Tervin.dc.html:169`).
     *
     * The *shown* list rather than every Thread, so the chip and the list agree while a
     * filter is narrowing them; the group headings count within their own group, and a
     * column holding two waiting and four working stated six nowhere at all.
     */
    total: shown.length,
    totalWhy:
      query === ""
        ? `${shown.length} Thread${shown.length === 1 ? "" : "s"} in this project`
        : t("deck.filter.count", { shown: shown.length, total: threads.length }),
    newThread: "New Thread",
    newThreadWhy: "Clears the composer's selection so the next prompt starts a Thread.",
    /**
     * Start a Thread, from the header rather than only from the empty state.
     *
     * The same pair of calls `runAction("thread.new")` and the command palette make, and
     * they are made here rather than dispatched because a surface importing `App.tsx`
     * would be a cycle. It is not a new capability: the chord has always existed and was
     * drawn **only** inside the empty state, so the route to a second Thread disappeared
     * from this column the moment there was a first.
     */
    onNewThread: () => {
      s.startNewThread();
      s.setSurface("agents");
    },
    filtering: threads.length >= FILTER_FLOOR || query !== "",
    filter,
    onFilterChange: setFilter,
    filterLabel: t("deck.filter.label"),
    filterPlaceholder: t("deck.filter.placeholder"),
    filterCount:
      query === "" ? null : t("deck.filter.count", { shown: shown.length, total: threads.length }),
    onClear: clear,
    clearWhy: t("deck.filter.clear.why"),
    // Three answers, because "none", "not read yet" and "could not be read" are different
    // claims and only the first is news. A relaunched window drew the first over a
    // database holding ten of them, which was a false sentence about the one thing this
    // column exists to list. The hook chooses which; the sentences stay literal at the
    // call site, where `components/empty.dom.test.tsx` can read them.
    emptyKind:
      threads.length > 0 ? null : (s.threadsLoaded as "pending" | "loaded" | "failed"),
    emptyRoute,
    noMatchQuery: threads.length > 0 && shown.length === 0 ? filter.trim() : null,
    noMatchRoute,
    storedCount,
    clearing: clearing !== null,
    // The column holds a page of rows and Clear history deletes the record, so the count
    // asked about is read from the record (#359). The host reads at most FORGET_ALL_COUNTED.
    onClearHistory: () => {
      api.threadsRecent(FORGET_ALL_COUNTED).then(
        (rows) => setClearing(rows.length),
        (e) => s.pushNotice(describeError(e)),
      );
    },
    onClearHistoryCancel: () => setClearing(null),
    onClearHistoryConfirm: () => {
      setClearing(null);
      void s.forgetAllThreads();
    },
    clearHistory: t("deck.forgetAll"),
    clearHistoryWhy: t("deck.forgetAll.why"),
    clearHistoryConfirm:
      clearing !== null && clearing >= FORGET_ALL_COUNTED
        ? t("deck.forgetAll.confirmAtLeast", { n: FORGET_ALL_COUNTED })
        : t("deck.forgetAll.confirm", { n: clearing ?? 0 }),
    clearHistoryDo: t("deck.forgetAll.do"),
    clearHistoryCancel: t("deck.forgetAll.cancel"),
  };
}
