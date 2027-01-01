/**
 * Tervin Thread: timeline plus composer.
 *
 * Two things here are load-bearing rather than cosmetic.
 *
 * **Capability-aware controls.** Plan mode, model choice, and resume appear only
 * when the running adapter actually supports them, and a partially-supported
 * capability shows its caveat. Nothing is faked into place.
 *
 * **Honest permission status.** The composer states who decides about actions —
 * Tervin Rules or the provider's own system — because a user glancing at this
 * panel must not conclude Tervin is gating actions when it is only observing.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { CircleAlert, Eye, LoaderCircle, ShieldCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import * as api from "../lib/api";
import {
  describeError,
  NEW_THREAD_DRAFT,
  useWorkspace,
  type HandoffWindow,
  type PreparedHandoff,
  type ThreadView,
} from "../lib/store";
import { containsPane } from "../lib/panes";
import { protocolLine } from "../lib/protocol";
import { registerFileDropTarget, shellLineForPaths } from "../lib/filedrop";
import {
  applyEmacs,
  applyVimNormal,
  isSubmit,
  type EditResult,
  type VimMode,
} from "../lib/editing";
import { borderForKind, deckGroup, threadStatus, turnInFlight } from "../lib/threadstate";
import { SEVERITY_TONE, severityLabel, severityOf } from "../lib/severity";
import { overlapLines } from "../lib/overlap";
import { placementNote } from "../lib/placement";
import { t } from "../lib/strings";
import { withNodes } from "../lib/withnodes";
import { dropImages, imageLevel, imageRefusal, pasteImage } from "../lib/images";
// The profile list is `lib/profiles.ts` now: four places draw it, and three of them were
// importing a component module to reach a pure function.
import { profileRows, shadowedProfileNote } from "../lib/profiles";
import { AgentLetters } from "./AgentLetters";
import { MuseTrust } from "./MuseTrust";
import { ToneGlyph } from "./ContextInspector";
import { PathComplete } from "./PathComplete";
import { StagedAttachment, StagedNotes, usePromptMenus } from "./PromptMenus";
import { ThreadRecord } from "./ThreadRecord";
import { Shortcut } from "./Shortcut";
import { VerificationRecipe } from "./VerificationRecipe";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";
import { beginSend, draftSent, useIsSending } from "../lib/threadsend";
import { addressedThread, liveHandles } from "../surfaces/terminal/useComposer";
import { CoveredText } from "../design/tervin/Covered";

/**
 * Where the composer's next send goes. Two values and no third: an "auto" arm would be
 * the merged-box routing docs/UNIVERSAL-INPUT.md decides against, where a guess about
 * intent either executes prose or ships a command line to an agent.
 */
export type ComposerRoute = "agent" | "terminal";

/**
 * How deep the Thread's own title sits.
 *
 * Two, matching the Deck's group headings beside it: both are the top of a region
 * inside the surface, and neither is the top of the window. A rotor list where one of
 * them said level one would claim that half of the Agents surface outranks the other.
 */
const THREAD_HEADING_LEVEL = 2;

/** A secondary line: the old `.meta`. */
const META = "text-xs text-muted-foreground";

/** One line that ends in an ellipsis rather than wrapping. */
const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";

/**
 * The native `<select>`s, restyled to the stock Input's field. Kept native because the
 * composer's tests drive them with `change`, and an option's `disabled` and `title` are
 * how a shadowed profile is refused with its reason.
 */
const NATIVE_SELECT =
  "h-7 max-w-56 min-w-0 rounded-md border border-input bg-transparent px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

/**
 * A timeline row: the 2px rule down its left in the event's colour. The inspector's
 * activity card writes the same classes, so the two are one geometry.
 */
const EVENT_ROW = "mb-0.5 border-l-2 px-2 py-1";

/** A live line's glyph: the one place in this panel that turns, and only while live. */
function LiveGlyph() {
  return <LoaderCircle aria-hidden data-live="" className="size-3.5 shrink-0 text-primary data-[live]:animate-spin" />;
}

/** How many earlier events one press asks for: a few screens, so the press is quick to draw. */
const EARLIER_EVENTS = 500;

/**
 * The timeline's events with whatever earlier ones the reader asked for, and the line above
 * them saying what is not there (spec 037 US9).
 *
 * What was asked for lives here and never in the store, which would leave it out again. It is
 * kept beside a copy of the events held at the press, so a live Thread leaving more out
 * meanwhile opens no gap. Once a whole cap of newer events has arrived the copy no longer
 * reaches what is held, and the timeline goes back to saying how many are not shown.
 */
function useEarlierEvents(thread: ThreadView | null | undefined): { events: api.TervinEvent[]; line: ReactNode } {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [asked, setAsked] = useState<{
    threadId: string;
    /** Where the gap was at the press, which the held events may since have moved past. */
    marker: string | null;
    events: api.TervinEvent[];
    before: string | null;
    unreadable: number;
  } | null>(null);
  const [asking, setAsking] = useState(false);
  const held = thread?.events;
  const marker = thread?.eventsBefore ?? null;
  const open =
    asked &&
    asked.threadId === thread?.id &&
    (asked.marker === marker || asked.events.some((e) => e.id === marker))
      ? asked
      : null;

  const { events, more } = useMemo(() => {
    const all = held ?? [];
    if (!open) return { events: all, more: 0 };
    const inAsked = new Set(open.events.map((e) => e.id));
    const shared = all.findIndex((e) => inAsked.has(e.id));
    // None shared: nothing newer than the gap could be read, so all that is held is older.
    const from = shared < 0 ? all.length : shared;
    const inHeld = new Set(all.map((e) => e.id));
    return {
      events: [...all.slice(0, from), ...open.events, ...all.slice(from).filter((e) => !inAsked.has(e.id))],
      more: open.events.filter((e) => !inHeld.has(e.id) && !e.payload.type.endsWith(".progress")).length,
    };
  }, [held, open]);

  // A row that did not decode is in the host's count of what is not here, and has been met.
  const missing = Math.max(0, (thread?.eventsOmitted ?? 0) - more - (open?.unreadable ?? 0));
  const unreadable = (thread?.eventsUnreadable ?? 0) + (open?.unreadable ?? 0);
  const before = open ? open.before : marker;
  if (!thread || (marker === null && unreadable === 0)) return { events, line: null };

  const ask = async () => {
    const at = thread.events.findIndex((e) => e.id === marker);
    let next = {
      threadId: thread.id,
      marker,
      events: open?.events ?? (at < 0 ? [] : thread.events.slice(at)),
      before,
      unreadable: open?.unreadable ?? 0,
    };
    setAsking(true);
    try {
      const known = new Set([...thread.events, ...next.events].map((e) => e.id));
      // On past a page whose every event is held already: a long run of tool calls is, and a
      // press that showed nothing would look like one that did nothing.
      for (let found = false; !found && next.before !== null; ) {
        const page = await api.threadEvents(thread.id, EARLIER_EVENTS, [], next.before);
        found = page.unreadable > 0 || page.events.some((e) => !known.has(e.id));
        next = {
          ...next,
          events: [...page.events, ...next.events],
          before: page.before,
          unreadable: next.unreadable + page.unreadable,
        };
      }
      setAsked(next);
    } catch (error) {
      pushNotice(describeError(error));
    } finally {
      setAsking(false);
    }
  };
  const said = [
    marker !== null &&
      (before === null
        ? t("thread.earlier.none")
        : missing > 0 && t(missing === 1 ? "thread.earlier.count.one" : "thread.earlier.count", { n: missing.toLocaleString() })),
    unreadable > 0 &&
      t(unreadable === 1 ? "thread.earlier.unreadable.one" : "thread.earlier.unreadable", {
        n: unreadable.toLocaleString(),
      }),
  ].filter(Boolean);
  return {
    events,
    line: (
      <div className={cn(META, "flex flex-wrap items-center gap-2 px-2 py-1")} data-testid="thread-earlier">
        {said.join(" ")}
        {before !== null && (
          <Button variant="outline" size="xs" disabled={asking} onClick={() => void ask()}>
            {asking ? t("thread.earlier.asking") : t("thread.earlier.show")}
          </Button>
        )}
      </div>
    ),
  };
}

/**
 * Which half of this panel the caller wants.
 *
 * The Agents surface is one full-width column now — a header, the decisions waiting, the
 * agent list, and the composer pinned under all of it — so the two halves of this panel
 * are drawn in two different places on it: the timeline *replaces the list* when a Thread
 * is opened, and the composer is always at the bottom whether a Thread is open or not.
 * That is why this is a prop rather than two components. Splitting the file would move
 * fifteen pieces of state that the composer and the timeline share readings of — the
 * runtime's `turn_active`, the capability report, the held prompts — into a second
 * component or into the store, and every one of those readings would then have two
 * places to come from.
 *
 * **Exactly one of these is mounted at a time on the surface**, which is what keeps the
 * poll below to one interval and the handoff effect to one landing place. `"all"` is the
 * default and is what every other caller and every test gets: the panel as it was.
 *
 * `paneThread` is the Thread of the pane this is drawn in (`ThreadPane.tsx`), where the panel is
 * about that Thread whatever is selected elsewhere (#1029). Its box sends to it and does nothing
 * else: no new Thread is started, no pane is typed at and no prepared handoff lands there.
 */
export type ThreadZone = "all" | "timeline" | "composer";

export function ThreadPanel({ zone = "all", paneThread }: { zone?: ThreadZone; paneThread?: string }) {
  const inPane = paneThread !== undefined;
  // Read once and named, because both halves of the return consult them and a bare
  // `zone !== "composer"` inside the markup reads as a negation of a negation.
  const showTimeline = zone !== "composer";
  const showComposer = zone !== "timeline";
  const s = useWorkspace();
  const shownId = paneThread ?? s.activeThreadId;
  const thread = shownId ? s.threads[shownId] : null;
  const threadId = thread?.id ?? null;
  /**
   * The composer's text, kept in the store rather than in this component.
   *
   * This panel is unmounted every time another surface is looked at — `App` mounts it
   * only while the Agents surface is on screen — and a `useState` goes with it. That is
   * how a prepared handoff was lost: it landed in the composer, the user switched
   * surface to see what had happened, and the briefing was gone with no message
   * anywhere. Keyed per Thread so two agents do not share one box.
   */
  const prompt = s.composerDrafts[threadId ?? NEW_THREAD_DRAFT] ?? "";
  // Read out of `s` here rather than called as `s.setComposerDraft(...)` inside the
  // callback below: a call through the member expression reads as using the whole
  // store object for its receiver, which would make the callback depend on every
  // store write instead of only on the action and the Thread's identity.
  const { setComposerDraft } = s;
  const setPrompt = useCallback(
    (text: string) => setComposerDraft(threadId, text),
    // The store's actions are created once, so this is the Thread's identity and
    // nothing else — it does not churn on every store write.
    [setComposerDraft, threadId],
  );
  const busy = useIsSending(threadId);
  const [showReasoning, setShowReasoning] = useState(false);
  /**
   * Whether the next Thread edits the project's tree instead of a worktree of its own.
   *
   * Component state, and it resets, which is the intent: sharing costs the isolation
   * that lets two agents work at once, so it is answered per Thread rather than
   * inherited by every Thread started after it. There is one honest reason to ask for
   * it — work in progress that is not committed, and therefore is in no worktree.
   */
  const [shareWorktree, setShareWorktree] = useState(false);
  /**
   * Where the next send goes — the user's own setting, and nothing else's.
   *
   * Component state, so it rests at Agent every time the composer is built, and that
   * is a decision rather than a shortcut (docs/UNIVERSAL-INPUT.md): a route remembered
   * across surfaces or restarts is a claim about intent the user stated some other
   * day, and the failure it invites is muscle-memory ⌘⏎ against a destination chosen
   * last week. Nothing reads the text to move this — a heuristic here may change
   * pixels at most, never the route — and today none ships at all.
   */
  const [route, setRoute] = useState<ComposerRoute>("agent");
  const editMode = s.appearance.composerMode;
  // A session someone started in a pane. Tervin observes it and cannot drive it, so
  // there is nothing for a composer to do.
  const observedInPane = thread?.paneId ?? null;
  // Kept current by the `pane://cwd` listener, so this follows the pane as it moves.
  const focusedCwd = useWorkspace((st) => {
    const tab = st.tabs.find((candidate) => candidate.id === st.activeTabId);
    const paneId = tab?.activePaneId;
    const pane = paneId ? st.panes[paneId] : undefined;
    // A Thread starts on this machine, and a remote pane's directory is on the other one.
    return pane && !pane.remote ? pane.cwd : null;
  });
  const [vimMode, setVimMode] = useState<VimMode>("insert");
  // Refs rather than state: neither should cause a re-render, and both must be current
  // inside the keydown handler without rebuilding it.
  const killRing = useRef("");
  const pendingOp = useRef("");

  // A mode change resets vim to insert. Landing in normal mode in a box you just
  // switched on would look like a broken text field.
  useEffect(() => {
    setVimMode("insert");
    pendingOp.current = "";
  }, [editMode]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const atEnd = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // `@path` completion state.
  //
  // The selected index lives here rather than in the picker so the textarea keeps
  // focus: moving focus into a dropdown mid-sentence loses the caret.
  const [pathQuery, setPathQuery] = useState<{ at: number; query: string } | null>(null);
  const [pathSelected, setPathSelected] = useState(0);
  const [pathCount, setPathCount] = useState(0);
  /** Why the agent this prompt goes to is sent no picture, for a drop, which outlives a render. */
  const noImagesNow = useRef<string | null>(null);
  /** Reads the draft for the slash menu; the hook that owns it is below, with the Thread's facts. */
  const syncSlash = useRef<(value: string, cursor: number, on: boolean) => void>(() => {});

  /**
   * Re-evaluate whether the caret sits inside an `@path` reference.
   *
   * Only on the agent route. `@` is the composer's attachment vocabulary, and a fill
   * sends every byte as written — a picker offering to complete `@src/…` into a shell
   * line would be offering to write a literal `@` in front of a path the shell then
   * cannot find.
   */
  const syncPathQuery = useCallback(
    (value: string, cursor: number) => {
      const found = route === "agent" ? api.atPathQuery(value, cursor) : null;
      setPathQuery(found);
      syncSlash.current(value, cursor, route === "agent");
      setPathSelected(0);
    },
    [route],
  );

  /**
   * The one thing that moves the route: the user's own click, or their ⌘I below.
   *
   * The `@` picker closes with the switch because its offer is agent vocabulary — the
   * argument on `syncPathQuery` — and an open one would complete into the wrong world.
   */
  const chooseRoute = useCallback((next: ComposerRoute) => {
    setRoute(next);
    setPathQuery(null);
    syncSlash.current("", 0, false);
  }, []);

  /**
   * A file dropped on the composer writes its path into the draft and sends nothing.
   *
   * Registered against the element rather than written as React drag props, because with
   * `dragDropEnabled` on the page receives no drag events at all: the paths come from the
   * operating system, which is the only place they exist — `lib/filedrop.ts` measures that
   * and says why — and `main.tsx` asks the registry which element the pointer was over.
   */
  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    const insertPaths = (paths: string[]) => {
      // Quoted on the terminal route, because that draft becomes a shell line and
      // `/Users/q/My Notes.md` written bare there is two arguments. Bare on the agent
      // route, because that draft is prose a runtime reads, where a shell's quotes are not
      // punctuation the reader knows.
      //
      // Not `@path` on either. `@` is the composer's *completion* vocabulary, resolved
      // against a pane's directory by `api.atPathQuery`, and an absolute path holding a
      // space is not something that grammar can carry — writing one would be inventing a
      // spelling the picker beside it cannot read back.
      const insert = route === "terminal" ? shellLineForPaths(paths) : paths.join(" ");
      // Read out of the element rather than out of the render that registered this
      // handler: the draft moves on every keystroke, and a closure over it would insert
      // into whatever the text was when this effect last ran.
      const current = field.value;
      const at = field.selectionStart ?? current.length;
      const through = field.selectionEnd ?? at;
      const before = current.slice(0, at);
      const after = current.slice(through);
      // A separator only where one is missing: a drop onto an empty draft, or just after
      // a space, must not open with one.
      const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
      const next = `${before}${lead}${insert} ${after}`;
      const cursor = before.length + lead.length + insert.length + 1;
      setPrompt(next);
      syncPathQuery(next, cursor);
      // After the controlled re-render, or the caret is set in the old text and the new
      // value moves it straight back to the end.
      requestAnimationFrame(() => {
        field.focus();
        field.setSelectionRange(cursor, cursor);
      });
    };
    return registerFileDropTarget(field, (paths) => {
      if (route === "agent") void dropImages(paths, noImagesNow.current, insertPaths, paneThread);
      else insertPaths(paths);
    });
    // `showComposer` because the element this registers does not exist without it, and a
    // ref populating is not something an effect is re-run for.
  }, [route, showComposer, setPrompt, syncPathQuery, paneThread]);

  /** Replace the `@…` span with the chosen path. */
  const acceptPath = useCallback(
    (path: string) => {
      if (!pathQuery) return;
      const input = inputRef.current;
      const cursor = input?.selectionStart ?? prompt.length;
      const next = `${prompt.slice(0, pathQuery.at)}@${path} ${prompt.slice(cursor)}`;
      setPrompt(next);
      setPathQuery(null);
      // Put the caret after the inserted path, not at the end of the whole prompt.
      const caret = pathQuery.at + path.length + 2;
      requestAnimationFrame(() => {
        input?.focus();
        input?.setSelectionRange(caret, caret);
      });
    },
    [pathQuery, prompt, setPrompt],
  );

  // **Every profile, including one whose runtime is not installed.** Hiding those was
  // the first attempt at the bug this comment exists for and it was wrong: a profile for
  // an agent you have not installed yet is a reasonable thing to have, and a configured
  // row that silently vanishes is worse than one that says what is missing.
  // `failure-modes.e2e.ts` holds that line — "Saying nothing about it would not be."
  //
  // What was actually wrong is that one got *selected* for you. See `activeProfileId` in
  // the store: the default now prefers a runtime discovery has seen, so a machine with
  // nothing installed selects nothing and this composer names nothing, while a profile
  // you pick yourself still starts and still reports the binary it could not run.
  const profiles = s.agents?.profiles ?? [];
  const profile = inPane
    ? profiles.find((p) => p.id === thread?.profileId)
    : (profiles.find((p) => p.id === s.activeProfileId) ?? profiles[0]);

  // What was asked for and what is actually running. They differ whenever an alias
  // was used, which is most of the time, and the difference is what it costs.
  // Guarded all the way down. A Thread can be observed before its metadata has
  // arrived, and reaching through a missing one takes the whole panel with it.
  const resolvedModel = thread?.info?.metadata?.model ?? null;
  const protocol = protocolLine(thread?.info?.metadata?.protocol);
  // What is picked for the next Thread says nothing about one a pane shows.
  const requestedModel = inPane ? "" : s.activeModel;
  const modelLine =
    resolvedModel && requestedModel && resolvedModel !== requestedModel
      ? `${requestedModel} → ${resolvedModel}`
      : (resolvedModel ?? (requestedModel || null));

  /**
   * Would a prompt sent right now be refused because a turn is in flight?
   *
   * Narrower than "the agent is working" — Claude accepts a prompt mid-answer, because
   * it joins the same stdin — so this is the runtime's own answer and not a guess from
   * the Thread's state.
   */
  const turnActive = thread?.info?.turn_active === true;

  /** Prompts this Thread is holding. Tervin's list; the runtime knows of none of them. */
  const held = thread ? (s.queuedPrompts[thread.id] ?? []) : [];

  // Poll live session facts while a Thread is working. Metadata such as cost and
  // MCP state is push-free on the runtime side, so it is pulled at a low rate
  // rather than on every event.
  //
  // The second half of the condition — keep asking while the runtime still says a turn
  // is in flight — is what makes the composer usable for a second prompt. `turn_active`
  // is what disables Send, and every adapter clears it within microseconds of the event
  // that takes the Thread out of the working set: ACP stores `false` and then emits
  // `turn_ended`, the local endpoint emits `AwaitingInput` and then stores `false`. A
  // guard on `thread.state` alone therefore tears the interval down while the last
  // answer read is still `true`, and nothing ever corrects it — so every later prompt
  // was refused, with an amber line quoting the runtime's turn limit at an idle session.
  // Polling until the flag itself clears makes the reading settle regardless of which
  // side of the event the adapter clears it on.
  useEffect(() => {
    if (!thread) return;
    // The composer owns the poll, because it is the half that is always mounted on the
    // Agents surface: the timeline comes and goes as a Thread is opened and closed, and a
    // poll that went with it would stop refreshing `turn_active` for the Send button
    // sitting right under it. A timeline-only mount reads whatever the composer's poll
    // has already written, so the two never ask twice for one answer.
    if (!showComposer) return;
    // `deckGroup` rather than a list written here, for the reason the module says: the
    // partition was four hand-written copies once, and this was a fifth — it left
    // `waiting_for_external_tool` out, which is the one working state whose whole
    // character is that it lasts.
    const working = deckGroup(thread.state) === "working";
    // A held prompt keeps the poll alive on its own account. The release happens inside
    // `refreshThreadInfo`, so a Thread that has gone quiet with something still held
    // needs one reading more than its own state would ask for — and the reading after a
    // release is what sends the next prompt in the list.
    if (!working && !turnActive && held.length === 0) return;
    // Asked once immediately as well: when this re-runs because the turn just ended,
    // the answer that re-enables the composer is already true on the Rust side, and
    // waiting a whole interval for it is a second of a dead Send button.
    void s.refreshThreadInfo(thread.id);
    const id = setInterval(() => void s.refreshThreadInfo(thread.id), 1500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, thread?.state, turnActive, held.length, showComposer]);

  // A prepared handoff lands in the composer, not on the wire. The user chooses the
  // agent and can read — or edit — every word before it is shared.
  //
  // Into the draft, and the slot is cleared in the same pass. That is what makes the
  // focus happen once: a remount restores the text from the draft without this effect
  // running again, so coming back to the Agents surface does not take the caret from
  // wherever it now is, and does not put the original briefing over an edited one.
  useEffect(() => {
    if (!s.pendingHandoff || inPane) return;
    // Only where there is a box for it to land in. A timeline-only mount has no composer
    // and would consume the briefing — clearing the slot the composer beside it is about
    // to read, which is the "prepared handoff lost with nothing said" failure this effect
    // was written to end, reintroduced from the other side.
    if (!showComposer) return;
    setPrompt(s.pendingHandoff);
    s.setHandoff(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      // Caret at the start: the briefing is long, and the useful thing to read
      // first is the task, not the omissions at the end.
      inputRef.current?.setSelectionRange(0, 0);
      inputRef.current?.scrollTo({ top: 0 });
    });
  }, [s.pendingHandoff, s, setPrompt, showComposer, inPane]);

  /**
   * The subagents reporting work right now, one line each.
   *
   * Folded rather than drawn per report: a subagent emits progress on every tool call,
   * so rendering each would bury the parent's own timeline under a subagent's file
   * reads. The finish stays a real row, since that is a milestone rather than a
   * heartbeat.
   *
   * Keyed by `tool_use_id` and not a single slot. The recorded session ran three at
   * once, and one slot meant the newest report overwrote the other two and the first
   * `subagent.finished` retracted all three — a line that said one subagent was working
   * when three were, and then said none was when two still were.
   *
   * The turn ending clears them, and that is an honesty rule rather than a tidy-up.
   * `subagent.finished` is the only retraction a runtime sends, and Claude Code sends
   * it only for a subagent that ends `completed`: one that fails, is cancelled or times
   * out arrives as a `task_notification` this vocabulary has no word for, is kept as
   * `runtime.unclassified` with its payload, and never retracts anything. Left to that
   * alone the strip went on drawing a live teal dot for the rest of the Thread's life.
   * A turn that has ended is the end of Tervin's evidence that anything inside it is
   * still running, so the claim expires with it — and a subagent that really is still
   * going puts itself back with its next progress report.
   */
  const liveSubagents = useMemo(() => {
    const live = new Map<string, Record<string, unknown>>();
    for (const e of thread?.events ?? []) {
      if (e.payload.type === "subagent.progress") {
        live.set(String(e.payload.tool_use_id ?? ""), e.payload);
      } else if (e.payload.type === "subagent.finished") {
        live.delete(String(e.payload.tool_use_id ?? ""));
      } else if (
        e.payload.type === "thread.completed" ||
        e.payload.type === "thread.failed"
      ) {
        live.clear();
      }
    }
    return [...live.values()];
  }, [thread]);

  /**
   * What the runtime has said about its own reasoning, in one pass over the timeline.
   *
   * Three answers, because a control that offers to show reasoning has to be able to
   * tell "none arrived" from "a measure arrived and no words did", and the two need
   * different sentences.
   *
   * `live` is the running count while the runtime is still thinking. It is cleared by
   * an `agent.message` or a `tool.requested` because either of those is the end of the
   * stretch it measures: a count still standing beside a tool call reports thinking
   * that has already turned into an action. Held to one folded line for the same
   * reason `subagent.progress` is — a restatement several times a second is a
   * heartbeat, and a heartbeat drawn once per beat is a timeline of its own.
   *
   * `hasText` is the only one of the three that means reasoning a reader can read.
   * `measured` is what makes the difference sayable: the toggle used to filter over an
   * empty set on this runtime and say nothing about why.
   */
  const reasoning = useMemo(() => {
    let live: Record<string, unknown> | null = null;
    let measured = false;
    let hasText = false;
    for (const e of thread?.events ?? []) {
      // What ended the stretch may be among the events left out just before this one.
      if (e.id === thread?.eventsBefore) live = null;
      if (e.payload.type === "reasoning.progress") {
        live = e.payload;
        measured = true;
        continue;
      }
      if (e.payload.type === "agent.message" && e.payload.is_reasoning === true) {
        hasText = true;
      }
      if (
        e.payload.type === "agent.message" ||
        e.payload.type === "tool.requested" ||
        // The turn ending ends the stretch too, and it has to be read off the stream
        // rather than off `turn_active`. See `liveReasoning`.
        e.payload.type === "thread.completed" ||
        e.payload.type === "thread.failed"
      ) {
        live = null;
      }
    }
    return { live, measured, hasText };
  }, [thread]);

  /**
   * The meter, drawn only while the runtime is still in the stretch it measures.
   *
   * `estimated_tokens` is a total the runtime restates and never a total it is
   * working towards, so a Thread that has finished has nothing live to report and the
   * last count is a fact about a turn that is over. Off-turn it goes.
   *
   * "Off-turn" is decided by the event stream and not by `turn_active`, which would
   * have taken the meter off screen permanently on the one runtime that sends it.
   * `turn_active` is the narrow question "would a second prompt be refused right now",
   * and Claude Code's answer is *no* even mid-answer — a prompt joins the same stdin —
   * so `ClaudeSession` keeps the trait's `false` and says in a comment that this is
   * deliberate. Gated on it, a meter fed by 381 events a turn could never draw one.
   * `thread.completed` and `thread.failed` are what the runtime actually says when a
   * turn ends, and they are already in the stream this is folded out of.
   */
  const liveReasoning = reasoning.live;

  /**
   * What the runtime said about itself.
   *
   * Every adapter fills this — `claude`'s and `codex`'s stderr, a protocol line past
   * the size limit and discarded, the notes from installing Tervin's gate, Codex's
   * running count of output this build did not recognise — and until now nothing in
   * `ui/` read it. The field crossed the IPC boundary, reached `api.ts`, and stopped
   * there, which is the field-plumbed-and-never-drawn shape section 6 of
   * `docs/INDICATION.md` exists to catch. It is the dishonest half of that shape too:
   * Tervin was holding the runtime's own account of what had gone wrong and drawing a
   * Thread that had merely gone quiet.
   */
  const diagnostics = thread?.info?.diagnostics ?? [];

  /**
   * The prompts Tervin handed over as packets, by the id a `handoff.received` names.
   *
   * The receipt is the only evidence: a prompt that reads like a packet, carries a `## Packet`
   * line or a hash, or matches one exactly, is something anyone could have typed. Read over the
   * whole stream, because the host stores a receipt whenever its write lands, which can be
   * before the prompt it names.
   */
  const receipts = useMemo(() => {
    const out = new Map<string, boolean>();
    for (const e of thread?.events ?? []) {
      if (e.payload.type === "handoff.received") {
        const named = e.payload.prompt_event_id;
        // Two receipts for one prompt should not exist; if they do, "edited" is never
        // upgraded to "unedited", the same rule `handoff.rs` applies.
        if (typeof named === "string")
          out.set(named, (out.get(named) ?? false) || e.payload.edited === true);
      }
    }
    return out;
  }, [thread]);

  const earlier = useEarlierEvents(thread);
  const shownEvents = useMemo(() => {
    return earlier.events.filter((e) => {
      // `runtime.unclassified` is deliberately not filtered. The adapter kept the
      // message precisely so it would not vanish, and dropping it here undid that one
      // layer higher: subagent `task_progress` was on this timeline for months as an
      // unclassified row nobody could see. Its summary is the adapter's own line
      // — "Unrecognised runtime message: rate_limit_event" — and `borderForKind`
      // already gives it the neutral rule, which is what an event Tervin can record
      // but not categorise should look like.
      //
      // Shown live above the composer instead, so a heartbeat does not become a
      // timeline of its own. `reasoning.progress` is excluded for the identical
      // reason and at a worse ratio: it is a running token count the runtime
      // restates rather than accumulates, 381 of them in the one session it was
      // modelled from, so a timeline carrying them is a timeline of nothing else.
      if (e.payload.type === "subagent.progress") return false;
      if (e.payload.type === "reasoning.progress") return false;
      if (!showReasoning && e.payload.type === "agent.message" && e.payload.is_reasoning)
        return false;
      if (e.payload.type === "thread.state") return false;
      return true;
    });
  }, [earlier.events, showReasoning]);

  // On the newest row rather than the count, which stands still once older events are left out
  // and grows when earlier ones are asked for.
  const newestShown = shownEvents[shownEvents.length - 1]?.id;
  useEffect(() => {
    const box = timelineRef.current;
    // In a pane only the timeline itself: `scrollIntoView` scrolls every box around it as well,
    // and a row of columns is one. And not away from what is being read further up.
    if (!inPane) endRef.current?.scrollIntoView({ block: "end" });
    else if (box && atEnd.current) box.scrollTop = box.scrollHeight;
  }, [newestShown, inPane]);

  /**
   * Collapse runs of identical consecutive events into one row with a count.
   *
   * A failing hook fires once per tool call, so a broken gate produced 106
   * byte-identical lines and a timeline nobody could read. The information in the
   * hundredth repeat is the number, not the text. Only *consecutive* identical
   * events collapse, so ordering is never rearranged and an interleaved event
   * always breaks the run.
   */
  const grouped = useMemo(() => {
    const out: { event: (typeof shownEvents)[number]; count: number }[] = [];
    for (const event of shownEvents) {
      const last = out[out.length - 1];
      // A prompt a receipt names is never folded into its neighbours: the mark belongs to
      // that one event, and a merged row would either spread it to an identical prompt that
      // has none or hide it under one that does not.
      const receipted = receipts.has(event.id) || (last !== undefined && receipts.has(last.event.id));
      if (last && !receipted && sameEvent(last.event, event)) {
        last.count += 1;
      } else {
        out.push({ event, count: 1 });
      }
    }
    return out;
  }, [shownEvents, receipts]);

  /**
   * Does the next prompt belong to this Thread, or does it start a new one?
   *
   * `accepts_input` rather than `running`, and the difference is not cosmetic. On Codex
   * each turn is its own `codex exec resume`, so nothing is alive between turns and
   * `running` is false the whole time the session is perfectly resumable. Keyed on
   * `running`, every prompt after the first started a *new* Thread, and one piece of
   * work arrived in the Deck as a row of unrelated one-turn Threads.
   */
  const continuesThread = thread?.info?.accepts_input === true;
  /** In a pane there is no other Thread to start, so one that takes no input is sent nothing. */
  const deaf = inPane && !continuesThread;
  /**
   * Another Thread this pane's draft is addressed to. The composer under the terminals shows the
   * same draft and sends it there; from here it would go to this Thread, so it does not go.
   */
  const handles = new Map(inPane ? liveHandles(s.threads).map(({ thread: at, handle }) => [handle, at] as const) : []);
  const addressed = addressedThread(prompt, handles)?.thread;
  const astray = addressed !== undefined && addressed.id !== threadId ? addressed : null;
  /** What goes with this box's next prompt. */
  const staged = paneThread === undefined ? s.stagedAttachments : (s.paneAttachments[paneThread] ?? []);

  /** What the agent this prompt goes to says of pictures (#979): the Thread's own answer, or the launch's. */
  const takesImages = imageLevel(continuesThread ? thread : null, profile?.runtime_id);
  const noImages = imageRefusal(takesImages);
  noImagesNow.current = noImages;

  const menus = usePromptMenus({
    prompt,
    setPrompt,
    inputRef,
    commands: route === "agent" && continuesThread ? (thread?.info?.metadata?.slash_commands ?? null) : null,
    agent: profiles.find((p) => p.id === thread?.info?.profile_id)?.name ?? thread?.info?.runtime_id ?? "",
    current: continuesThread ? (thread?.id ?? null) : null,
    at: pathQuery,
    closeAt: () => setPathQuery(null),
    before: 0,
    files: pathCount,
    selected: pathSelected,
    setSelected: setPathSelected,
    paneThread,
  });
  syncSlash.current = menus.sync;

  /**
   * Everything this prompt carries out of the machine.
   *
   * Anything staged from the terminal, plus every `@path` written in the prompt, and
   * nothing else — nothing implicit is sent. Resolved here rather than at send time
   * because a held prompt has to take its attachments with it: reading the staging area
   * when the turn ends would attach whatever was staged during the turn to text written
   * before it.
   */
  function attachmentsFor(text: string): Record<string, unknown>[] {
    const referenced = [...text.matchAll(/(?:^|\s)@([^\s]+)/g)].map((m) => m[1]!)
      // This Thread's own handle is an address and no file.
      .filter((reference) => !handles.has(reference.toLowerCase()));
    return [...staged, ...referenced.map((path) => ({ kind: "file", path }))];
  }

  /**
   * The terminal route's whole send: send the validated text to the focused pane, with no Return.
   *
   * `writeToPane` is the same single door every picker submits through, and nothing
   * here appends a carriage return — the Return is the user's, pressed at a prompt
   * where the line can be read, which is the safeguard the picker rule is made of.
   * docs/UNIVERSAL-INPUT.md is the decision this implements, clause for clause.
   *
   * This is also the one leg of a handover that deliberately does *not* become smoother.
   * A briefing routed here is refused below along with every other multi-line text, and
   * the temptation to special-case it — chunk it, strip the newlines, submit it — is the
   * temptation to turn a fill into a run. The Thread → Terminal handover is a command
   * arriving at a prompt somebody reads; a briefing is a document, and its route is the
   * agent.
   */
  function fillPane(text: string) {
    const tab = s.tabs.find((candidate) => candidate.id === s.activeTabId);
    const paneId = tab?.activePaneId ?? null;
    // A pane the window cannot reach is a stated refusal, not a fill that silently
    // went nowhere. Several lines are refused whole by `writeToPane`, never trimmed to
    // fit; `tervin ctl send-text` refuses the same bytes for the same reason.
    const wrote = paneId ? writeToPane(paneId, text) : null;
    if (wrote !== "written") {
      s.pushNotice(
        wrote === null
          ? t("thread.fill.noPane")
          : // `multiline` names both ways out without assuming the text is a command that
            // could be split. It routinely is not: a prepared briefing lands in this same
            // composer, and "send it one line at a time" is advice nobody can act on.
            paneWriteRefusal(wrote, t("thread.fill.noShell"), t("thread.fill.multiline")),
      );
      return;
    }
    setPrompt("");
    // The filled prompt goes in front of the person who has to read it before
    // pressing Return — a line written where nobody is looking is consent nobody gave.
    s.setSurface("terminal");
  }

  async function send() {
    const text = prompt.trim();
    if (!text) return;

    // The terminal route sends nothing to any agent and asks no runtime's permission
    // to fill a prompt: it neither holds nor queues, so it branches before the
    // turn-in-flight logic below, all of which is about the agent's stdin. Staged
    // attachments deliberately stay staged — they belong to a prompt, and this is not
    // one.
    //
    // Before `busy` as well, and that is a fix rather than an ordering preference.
    // `busy` is this component's flag for a call to the host that is in flight —
    // `threadStart` spawning a process takes seconds — and the button on this route
    // stays enabled throughout, because its own predicate is an empty box and nothing
    // else. Gating the fill on `busy` therefore produced the one thing DESIGN.md
    // rejects outright: a live control that, pressed, did nothing and said nothing.
    // ⌘⏎ arrives here on the same path, so a check in the button alone would not
    // have been the fix either.
    if (route === "terminal") {
      fillPane(text);
      return;
    }

    if (busy) return;

    // The host refuses it as well, but after a new Thread's agent has been started for it.
    if (noImages !== null && staged.some((one) => one.kind === "image")) {
      s.pushNotice(noImages);
      return;
    }

    if (astray) return;

    // A turn in flight, on a runtime that says it would refuse a second one. The prompt
    // is held here — by Tervin, where both the holding and the release can be seen —
    // rather than offered to a `compare_exchange` that answers with a protocol error.
    if (holdsPrompt && thread) {
      const attachments = attachmentsFor(text);
      s.queuePrompt(thread.id, text, attachments);
      // Cleared with the prompt, not left staged: the attachments belong to the text
      // that is now waiting, and staging something else during the turn must not change
      // what that text carries.
      s.unstage(attachments);
      setPrompt("");
      return;
    }
    // Still refused, for the runtimes that report a turn in flight without saying they
    // refuse a second one. ⌘⏎ reaches here without the button's disabled state.
    if (turnActive || deaf) return;

    const sent = beginSend(threadId);
    if (!sent) return;
    try {
      const attachments = attachmentsFor(text);

      if (thread && continuesThread) {
        // Same notices as a Thread's first prompt, for the same reason: an attachment
        // that is not in the Thread's worktree was left pointing where it was, and the
        // agent will not mention it.
        const notices = await api.threadSend(thread.id, text, attachments);
        for (const notice of notices) s.pushNotice(notice);
        s.unstage(attachments);
      } else {
        const started = await api.threadStart({
          profile_id: profile?.id ?? null,
          prompt: text,
          attachments,
          // An explicitly chosen directory wins; otherwise the focused pane's.
          //
          // Consistency rather than preference: `@path` completion in this very
          // composer already resolves against the pane's directory, so a Thread
          // started in the project root could be handed a path that completed to
          // one file and means another. The terminal is the context the user is
          // working in, and the agent they launch from it should share that —
          // unless they said otherwise, which is what `activeCwd` is for.
          cwd: s.activeCwd ?? focusedCwd,
          model: s.activeModel || null,
          effort: s.activeEffort || null,
          // Only meaningful here. An agent proposes a plan by calling
          // `ExitPlanMode`, which it does to leave plan mode, so the launch is where a
          // person can ask for one.
          permission_mode: s.activeMode || null,
          task_title: text.slice(0, 80),
          // Asked for per Thread, never remembered. Off means a worktree of this
          // Thread's own, which is what keeps a second agent out of these files.
          share_worktree: shareWorktree,
        });
        s.unstage(attachments);
        s.upsertThread({
          id: started.thread_id,
          profileId: started.profile_id,
          runtimeId: started.runtime_id,
          title: text.slice(0, 80),
          state: "starting",
          events: [],
          capabilities: started.capabilities,
          permissions: started.permissions,
          info: null,
          // Where its edits land, so the header and the Deck can say so from the
          // moment it starts rather than after the runtime first reports a directory.
          placement: started.placement,
        });
        // An attachment that is not in the Thread's worktree was left pointing where it
        // was rather than rewritten to somewhere it is not. Tervin knows that at start
        // and the agent will not mention it, so it is said here or nowhere.
        for (const notice of started.attachment_notices) s.pushNotice(notice);
        s.setActiveThread(started.thread_id);
        void s.refreshThreadInfo(started.thread_id);
      }
      draftSent(threadId, prompt);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      sent();
    }
  }

  const caps = thread?.capabilities;
  const perms = thread?.permissions;
  /**
   * Why the composer is refusing, in the runtime's own words.
   *
   * Taken from `concurrent_turns` rather than written here: every adapter refuses for a
   * different cause and names a different way out — ACP would reorder the conversation,
   * the local endpoint would send a history missing the reply it answers, Codex would
   * be two processes resuming one thread. A sentence written in this file would be
   * wrong for three of them, and a disabled button with no sentence at all is worse
   * than either.
   *
   * Every adapter carries a reason today. The fallback exists for the one that stops
   * doing so: not knowing why is a thing to say, not a thing to go quiet about.
   */
  const turnLimit = !turnActive
    ? null
    : caps?.concurrent_turns && "reason" in caps.concurrent_turns
      ? caps.concurrent_turns.reason
      : t("thread.turnLimit.unstated");
  /**
   * Would a prompt typed right now be held by Tervin rather than handed to the runtime?
   *
   * Read off what the runtime says, never off which runtime it is — but off *both*
   * things it says, because the capability alone does not separate the two cases.
   * Claude reports `concurrent_turns: unsupported` as well, and its reason is not a
   * refusal: a prompt sent mid-turn is written onto the same stdin and joins the
   * conversation. What separates them is `turn_active`, which Claude leaves false for
   * exactly that reason — so nothing there is ever held, the prompt goes through, and
   * it is on the timeline as `user.prompted` before this could have held it.
   *
   * `unknown` deliberately does not hold. Not knowing whether a runtime would take a
   * prompt is no reason to keep it back; the runtime is still asked, and still answers.
   *
   * `continuesThread` is in the condition because a held prompt is released with
   * `thread_send`, and a session that does not accept input has nowhere for one to go.
   * Without it the button would be live and the click would do nothing.
   */
  const holdsPrompt =
    turnActive && continuesThread && caps?.concurrent_turns.level === "unsupported";
  /**
   * That sentence, plus what Tervin does about it.
   *
   * The runtime's reason is left exactly as the runtime wrote it and the second clause
   * is plainly Tervin's, because they are two different claims: the runtime refuses a
   * second turn, and Tervin — not the runtime — keeps the prompt until the first one
   * ends. Writing "queued" here would attribute Tervin's queue to the agent, which is
   * the thing this must never say.
   */
  const composerNote =
    turnLimit && holdsPrompt
      ? t("thread.turnLimit.held", { reason: turnLimit })
      : turnLimit;
  // The same derivation the Deck, the Plan surface and the status rail call, so the
  // header cannot disagree with any of them about what this Thread is doing.
  const status = thread ? threadStatus(thread, s.pendingApprovals) : null;

  /**
   * Where the work is, or will be.
   *
   * For a running Thread this is the runtime's own answer rather than the
   * directory Tervin asked for, because they can differ and the runtime's is the
   * one that decides what every path means.
   *
   * With no Thread it is where the next one will start: the focused pane's
   * directory, falling back to the project root when no pane has one. Shown
   * before starting rather than discovered after, because it follows the terminal
   * and will therefore change as the user moves around.
   */
  const nextCwd = s.activeCwd ?? focusedCwd ?? s.environment?.project_root ?? null;
  const threadCwd = thread?.info?.metadata?.cwd ?? (thread ? null : nextCwd);

  /**
   * And what that directory *is* — a checkout of this Thread's own, or your tree.
   *
   * The line above says where; this says what it means, which is the half that is
   * otherwise found out afterwards. Both sides are passed in: what Tervin did with the
   * Thread, and what the runtime says it is doing, so a disagreement between them is
   * reported rather than smoothed over.
   */
  const placement = placementNote(thread?.placement, thread?.info?.metadata?.cwd);

  /**
   * The same fact again, in the one place it can still be acted on: above Send.
   *
   * The header says it too, and the header was on screen throughout the incident this
   * comes from — it read `~/Projects/tervin` while the pane read `tervin-testbed`, and
   * nobody caught it, because a header is furniture and `abbreviatePath` elides the
   * segment that tells two checkouts apart. This line is the last thing above the
   * button and names the directory in full.
   *
   * Which directory comes from the same question `send` above decides on, not from a
   * second one: `continuesThread` chooses `thread_send`, whose turn lands wherever the
   * runtime says it is working, and anything else chooses `thread_start`, which is
   * handed `nextCwd`. Deriving it any other way is how the sentence and the call come
   * to disagree — and nothing on screen would say which of the two was right.
   */
  const destination = sendDestination(
    continuesThread,
    thread?.info?.metadata?.cwd ?? null,
    nextCwd,
    shareWorktree,
  );

  /**
   * How tall the composer starts, in lines.
   *
   * Six is the floor: a task worth giving an agent is rarely one line, and the box was
   * three. Twenty-four is the ceiling, because the transcript above it is the thing a
   * reader is trying to see and a composer that grows without bound takes the panel.
   * Between them it follows the content, so a pasted plan opens readable and a one-line
   * reply does not leave a hole under it.
   */
  const composerRows = Math.min(24, Math.max(6, prompt.split("\n").length + 1));

  return (
    // `width: 100%` and `minWidth: 0` are load-bearing: this renders as a flex item,
    // and a flex item with no width sizes to its content — which left the right-hand
    // half of the surface empty.
    //
    // A composer-only mount is `flex: none` instead of filling: it is pinned under a list
    // that scrolls, and a box that took the height it was offered would leave the list
    // with none.
    <div
      className={cn(
        "tv flex w-full min-w-0 flex-col text-foreground",
        showTimeline ? "h-full min-h-0" : "flex-none",
      )}
    >
      {showTimeline && (
        <>
      {/* Header: who is working, and in what state. */}
      <div className="flex min-w-0 flex-none items-center gap-2 border-b px-3 py-2">
        {/* The Agents end of the way back, and the counterpart of `RailThreadLink`'s.
            Drawn before the Thread's own name because it is where you *were*, and the
            eye reads left to right — a way back at the far end of the header, past the
            controls that end and hand off the Thread, is a way back nobody finds.

            `returnPlace` is cleared by any surface change the reader makes themselves,
            so this is on screen only for the crossing that put them here. The rail draws
            the same offer on the terminal side and a jump lands on exactly one of the
            two, so the two are never both up. */}
        {s.returnPlace && !inPane && (
          <Button
            variant="outline"
            size="xs"
            data-testid="thread-return"
            onClick={() => s.returnFromReveal()}
            // "that were in front of you before you came here" said twice over what "you
            // came from" says once, and the second half was the working-out.
            title={t("thread.return.why")}
          >
            {s.returnPlace.label}
          </Button>
        )}
        {thread && status ? (
          <>
            <ToneGlyph tone={status.tone} aria-hidden />
            <span className="flex min-w-0 flex-1 flex-col overflow-hidden">
              {/* The heading for everything below it, and the Deck's rows are the
                  other place the rotor can land on a Thread by name. A role and a
                  level on the span that is already here rather than an `<h2>`, which
                  would arrive with margins and a size to reset. */}
              <span
                className={cn(CLIP, "font-medium")}
                role="heading"
                aria-level={THREAD_HEADING_LEVEL}
                title={thread.title}
              >
                {thread.title}
              </span>
              {/* Where the work is happening, under the title rather than buried in
                  a panel. Every path an agent reads or writes is relative to this,
                  and a Thread pointed at the wrong directory is indistinguishable
                  from one pointed at the right directory until it edits something. */}
              {threadCwd && (
                <span className={cn(META, CLIP, "font-mono")} data-testid="thread-header-cwd" title={threadCwd}>
                  {abbreviatePath(threadCwd)}
                </span>
              )}
            </span>
            <span
              className={cn(
                "text-xs",
                status.tone === "red" ? "text-destructive" : status.tone === "green" ? "text-success" : "text-muted-foreground",
              )}
              data-testid="thread-header-state"
              title={status.note ?? undefined}
            >
              {status.label}
              {!status.enforceable && " · observed"}
            </span>
            {/* A turn in flight, and not only a process: an idle Codex app-server session
                has one, and its interrupt with no turn answers success having done
                nothing. */}
            {thread.info?.running && (turnInFlight(thread.state) || thread.info.turn_active) && (
              <Button
                variant="destructive"
                size="sm"
                // A refused interrupt used to be swallowed here, which is the worst
                // shape this button can take: the turn goes on running and the one
                // person who asked it to stop has been told nothing. Nothing else
                // reports it either — an interrupt that never reached the runtime
                // produces no event, so silence here is silence everywhere.
                onClick={() =>
                  void api
                    .threadInterrupt(thread.id)
                    .catch((e) =>
                      s.pushNotice(
                        t("thread.interrupt.failed", { reason: describeError(e) }),
                      ),
                    )
                }
                title={t("thread.interrupt.why")}
              >
                {t("thread.interrupt")}
              </Button>
            )}
            {/* The other half, and until it existed nothing in the product ever ended a
                Thread: every session stayed in the registry and every worktree Tervin
                cut stayed on disk with its `tervin/` branch, for good. Shown whenever
                there is a session to end — including one holding no process between
                turns, which is Codex's normal resting state and the case where "just
                interrupt it" ends nothing at all, and one whose agent exited while the
                registry still holds it, whose registration and worktree are still to be
                released. */}
            {thread.info && (
              <EndThreadButton threadId={thread.id} />
            )}
            <HandoffButton thread={thread} />
          </>
        ) : (
          <span className="flex min-h-0 min-w-0 flex-1 flex-col">
            <span className={META}>{t("thread.none")}</span>
            {/* Said before starting, and changeable. By default it follows the
                focused pane, so `cd` in the terminal moves it; clicking pins it
                somewhere else. Showing it is what makes a directory that moves
                predictable rather than surprising, and being able to set it is
                what makes a Thread reachable outside the pane you happen to be in. */}
            {threadCwd && <NextThreadCwd path={threadCwd} pinned={s.activeCwd !== null} />}
          </span>
        )}
      </div>

      {/* What that directory is, and what stopping the Thread will do to it.
          Its own line under the header rather than inside it: the header's columns
          clip, and a sentence that says uncommitted work is kept is worth
          nothing as "Uncommitted changes are ke…". Absent, rather than reassuring,
          for a Thread Tervin did not start — there is no placement to report. */}
      {placement && (
        <div className={cn(META, "flex-none border-b px-3 py-1 text-foreground select-text")} data-testid="thread-placement">
          {placement.claim} <span className="text-muted-foreground">{placement.detail}</span>
        </div>
      )}
      {thread?.placement?.kind === "isolated" && (
        <OverlapLine key={`overlap:${thread.id}`} threadId={thread.id} turnActive={thread.info?.turn_active ?? false} />
      )}
      {thread && (
        <RouteLine key={`route:${thread.id}`} threadId={thread.id} ended={!thread.info?.accepts_input} />
      )}

      {thread && <ThreadRecord key={`record:${thread.id}`} thread={thread} />}

      {/* Timeline. */}
      <div
        className="min-h-0 min-w-0 flex-1 overflow-auto p-2"
        data-testid="thread-timeline"
        ref={timelineRef}
        onScroll={({ currentTarget: box }) => {
          // Within a line or two of the end is at the end: the newest row may still be growing.
          atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
        // A named region so the rotor can reach the transcript, and deliberately **not**
        // a live region. A working agent emits events several times a second, and a
        // polite log here would queue an announcement for each of them — the same
        // argument `BehindStrip` makes in `TerminalPane`, one surface up. The one change
        // in a Thread that is worth interrupting for is the agent stopping to ask
        // something, and the top bar's waiting count announces that once.
        role="region"
        aria-label={t("thread.timeline.label")}
      >
        {!thread ? (
          // What is absent and the way out, which is the whole of what an empty state
          // owes and is now the whole of what this one says. The sentence after it listed
          // what a timeline draws — plan, files, commands, test results, who decided —
          // over the blank space where the timeline would be. Every item on that list is
          // a row this panel draws and labels for itself the moment there is one, so the
          // list was the interface describing itself to somebody about to be shown it.
          //
          // The absence is stated rather than implied, and that is not padding restored:
          // the first sentence used to be the way out alone, which reads as an
          // instruction with no subject, and `says_something_rather_than_apologising`
          // counts the two halves for exactly this reason.
          <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">{withNodes(t("threadPanel.noThreadOpenSendOne"), {
              "{control}": <Shortcut action="composer.send" otherwise={t("threadPanel.theSendButton")} />,
            })}
          </div>
        ) : grouped.length === 0 && !earlier.line ? (
          // Reachable on every launch: `upsertThread` inserts with `events: []`, and
          // `shownEvents` filters out `thread.state`, `subagent.progress` and
          // `reasoning.progress` on top of that — so the first thing a reader sees after
          // pressing Start Thread is this region. It persists for a stored row while
          // `openStoredThread` is fetching, and for a Thread that never emits. The
          // inspector answers the same case one column over in the same words, and the
          // two must not come apart.
          <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">{t("threadPanel.nothingHasHappenedOnThis")}</div>
        ) : (
          <>
            {earlier.line}
            {grouped.map(({ event, count }) => (
              <TimelineRow
                key={event.id}
                event={event}
                repeated={count}
                receipt={
                  event.payload.type === "user.prompted" ? receipts.get(event.id) : undefined
                }
              />
            ))}
            <div ref={endRef} />
          </>
        )}
      </div>

      {/* Capability and permission disclosure, plus whatever is working right now.
          A running subagent counts on its own: capabilities and permissions arrive
          when the session reports them, and gating this strip on them would hide a
          working subagent during exactly the early, quiet stretch that reads as a
          dead Thread. A diagnostic counts on its own for a sharper version of the
          same reason — a runtime that died before reporting a capability is the case
          where its stderr is the only thing left to read. A live reasoning count is
          the same argument once more: on a runtime that reports the measure and not
          the words, it is the only evidence on screen that the turn is moving. */}
      {thread && (caps || perms || liveSubagents.length > 0 || liveReasoning || diagnostics.length > 0) && (
        <div className="flex-none border-t px-3 py-2">
          {perms && (
            <div className={cn(META, "flex min-w-0 items-start gap-2")}>
              {/* A shape for who decides, beside the bold words that say it: an eye where
                  Tervin only observes, so "observed" is never drawn as a gate. The 2px
                  drop centres a 14px glyph on the 16px first line of the wrapping text. */}
              {perms.tervin_can_intercept ? (
                <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              ) : (
                <Eye aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              )}
              <span className="select-text">
                <strong>
                  {perms.tervin_can_intercept
                    ? t("thread.perms.tervin")
                    : t("thread.perms.provider")}
                </strong>
                {": "}
                {perms.explanation}
              </span>
            </div>
          )}
          {thread.runtimeId === "muse" && threadCwd && (
            <MuseTrust folder={threadCwd} trusted={thread.info?.metadata?.workspace_trusted} />
          )}
          {caps && <CapabilityStrip caps={caps} />}
          {protocol && <div className={cn(META, "select-text")}>{protocol}</div>}
          {liveSubagents.map((progress, i) => (
            <SubagentLine key={String(progress.tool_use_id ?? i)} progress={progress} />
          ))}
          {liveReasoning && <ReasoningLine progress={liveReasoning} />}
          <HookRuns
            runs={thread.info?.metadata?.hook_runs ?? []}
            events={thread.info?.metadata?.tervin_hook_events ?? []}
          />
          <ThreadSkills
            key={thread.id}
            runtimeId={thread.runtimeId}
            reported={thread.info?.metadata?.skills ?? []}
            cwd={thread.info?.metadata?.cwd ?? null}
          />
          <RuntimeDiagnostics diagnostics={diagnostics} />
        </div>
      )}
        </>
      )}

      {/* What other agents wrote waits above the box, whichever of the three is drawn. */}
      {showComposer && <AgentLetters threadId={threadId} />}

      {/* Composer — replaced by an explanation when the session is not ours to drive. */}
      {showComposer && (thread?.runtimeId === "scf" ? (
        <ScfNotice threadId={thread.id} />
      ) : thread && observedInPane ? (
        <ObservedNotice thread={thread} agent={thread.runtimeId} />
      ) : (
      <div
        // A rule above it when it is the bottom of this panel, and a container of its own
        // when it is pinned under the agent list. The difference is real rather than
        // cosmetic: on the surface there is no panel above the composer for a top rule to
        // be the edge of, and a lone hairline across a gap reads as a divider between two
        // things rather than as the outline of one.
        className={cn("flex-none bg-card p-2", showTimeline ? "border-t" : "rounded-lg border")}
      >
        {/* What the text in this box is, when it is a briefing. Above the controls
            rather than under the box, because the order it has to be read in is: what
            this is, who receives it, then the words themselves.

            Only on the composer that starts a Thread. `prepareHandoff` deselects, so
            that is the box the briefing landed in — and a strip drawn over a different
            Thread's draft would be describing a document that is not on screen. */}
        {!thread && s.preparedHandoff && prompt.trim() !== "" && (
          <PreparedBriefing prepared={s.preparedHandoff} draft={prompt} />
        )}

        <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
          {!inPane && (
          <>
          {/* Where the next send goes, always on screen and moved only by the user.
              A pressed pair rather than one cycling button, so both destinations are
              readable before either is chosen; the pressed one wears the selected
              item's fill. The chords in the titles are literals for the reason ⌘⏎'s is:
              the composer reads the keystroke itself, so `composer.route` is `component`
              in ACTION_STATUS and a `keysFor` lookup would print a rebinding that moved
              nothing. */}
          <div className="flex items-center gap-1" role="group" aria-label={t("thread.route.label")}>
            <Button
              variant="outline"
              size="xs"
              className="aria-pressed:border-primary aria-pressed:text-primary"
              data-testid="composer-route-agent"
              aria-pressed={route === "agent"}
              onClick={() => chooseRoute("agent")}
              title={t("thread.route.agent.why")}
            >
              {t("thread.route.agent")}
            </Button>
            <Button
              variant="outline"
              size="xs"
              className="aria-pressed:border-primary aria-pressed:text-primary"
              data-testid="composer-route-terminal"
              aria-pressed={route === "terminal"}
              onClick={() => chooseRoute("terminal")}
              title={t("thread.route.terminal.why")}
            >
              {t("thread.route.terminal")}
            </Button>
          </div>

          {/* Agent profile picker: this is how multiple accounts are switched. */}
          <select
            className={NATIVE_SELECT}
            value={profile?.id ?? ""}
            onChange={(e) => s.setActiveProfile(e.target.value)}
            aria-label={t("thread.profile.label")}
            title={t("thread.profile.why")}
          >
            {/* Both rows where two share an id, and the second one disabled with the
                reason. A `<select>` picks by value, so two options carrying one value is
                a control that cannot express which of them was chosen — the shadowed row
                is listed because it is in the file, and refused because it cannot be
                acted on. */}
            {profileRows(profiles).map(({ profile: p, key, shadowed }) => (
              <option
                key={key}
                value={p.id}
                disabled={shadowed}
                title={shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined}
              >
                {p.name}
                {shadowed && t("thread.profile.shadowedTag")}
              </option>
            ))}
          </select>

          {profile?.sensitive && (
            <Badge variant="outline" title={t("thread.profile.sensitive")}>
              <CircleAlert aria-hidden />
              {t("thread.profile.badge", {
                badge: profile.badge ?? t("thread.profile.badge.shared"),
              })}
            </Badge>
          )}

          {/* Model and effort, wherever the runtime declares them. Always shown, even
              while a Thread runs: they are launch flags, so they apply to the next
              Thread rather than this one, and hiding them meant the only moment you
              could not reach the model picker was while watching a Thread use the
              wrong model. */}
          <LaunchPickers profile={profile} appliesToNext={!!thread?.info?.running} />
          {/* Before the first prompt, because what Muse loads is settled when it starts. */}
          {profile?.runtime_id === "muse" && !continuesThread && nextCwd && <MuseTrust folder={nextCwd} />}
          </>
          )}

          {/* Modes as the running session reported them. Never a hard-coded list:
              Claude Code offers four, an ACP agent offers whatever it defines, and
              a control offering a mode the agent would reject is worse than none. */}
          {thread && <ModePicker thread={thread} />}

          {/* The exception to worktree isolation, asked for rather than offered as a
              mode. Beside the pickers because it is a launch flag like they are, and
              always reachable for the reason they are: the moment you want it is
              usually the moment you are watching a Thread that needed it. */}
          {!inPane && (
          <label className={cn(META, "flex cursor-pointer items-center gap-1")}>
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={shareWorktree}
              onChange={(e) => setShareWorktree(e.target.checked)}
              title={
                t("thread.share.why") + (continuesThread ? t("thread.appliesToNext") : "")
              }
            />
            <span>{t("thread.share")}</span>
          </label>
          )}

          {/* Only shown in vim mode, and only because the mode changes what every
              keystroke means — an unseen modal state is the one thing worse than
              no modal editing. */}
          {editMode === "vim" && (
            <Badge variant={vimMode === "normal" ? "secondary" : "outline"} title={t("thread.vim.why")}>
              {vimMode === "normal" ? t("thread.vim.normal") : t("thread.vim.insert")}
            </Badge>
          )}

          {/* The toggle, and only where a toggle can do something.

              It used to be offered on every runtime and to answer, once pressed, that
              this one reports a count rather than words. That sentence was true and it
              was still a control that could never do what its label said — the same
              shape as a surface whose only input never arrives. Where the runtime has
              *said* it cannot hand over the text, the offer is not made: the reason
              takes the control's place, which is the capability model doing the job it
              exists for.

              `reasoning_text` is a claim about the runtime and `reasoning.hasText` is a
              fact about this Thread, and they are not interchangeable. A supporting
              runtime that has not reasoned yet still gets the button, because the next
              turn may fill it; an unsupporting one never does however long you wait. */}
          {caps?.reasoning_text?.level === "unsupported" ? (
            <span className={cn(META, "basis-full select-text")} data-testid="thread-reasoning-unsupported">
              {caps.reasoning_text.reason}
            </span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowReasoning((v) => !v)}
              title={
                caps?.reasoning_text?.level === "partial"
                  ? caps.reasoning_text.note
                  : t("thread.reasoning.why")
              }
            >
              {showReasoning ? t("thread.reasoning.hide") : t("thread.reasoning.show")}
            </Button>
          )}
          {/* A partial runtime's caveat as text beside the toggle, as an unsupported one's
              reason is above: a caveat only a pointer finds is one most readers never get. */}
          {caps?.reasoning_text?.level === "partial" && (
            <span className={cn(META, "basis-full select-text")} data-testid="thread-reasoning-partial">
              {caps.reasoning_text.note}
            </span>
          )}

          {/* What the toggle did, when what it did is nothing on screen.
              This control un-hides `agent.message { is_reasoning: true }` rows, and a
              runtime that can send them may still not have sent any yet — a Thread that
              has not reasoned, or one whose runtime never says. A control that visibly
              does nothing is an instant reject; a control that says why is not.

              The third case this used to carry — "reports a count and not the words" —
              has moved to the capability above, where it is a fact about the runtime
              rather than something the user finds out by pressing. What is left are the
              two answers that are genuinely about *this* Thread. `flexBasis` rather than
              a new row: the strip already wraps, and this belongs to the button. */}
          {/* Not where earlier events are left out: one of them may be reasoning. */}
          {showReasoning && !reasoning.hasText && !thread?.eventsOmitted && caps?.reasoning_text?.level !== "unsupported" && (
            <span className={cn(META, "basis-full select-text")} data-testid="thread-reasoning-note">
              {/* The first arm keeps both halves — no words, but a count did arrive, and
                  where it is drawn — because that is the difference between a runtime
                  that says nothing and one that says how much. The second arm was two
                  sentences for one fact: "Nothing has arrived under this toggle" is what
                  "No reasoning in this Thread" already said, so what is left is the
                  sentence plus the two things that did not arrive. */}
              {reasoning.measured
                ? t("thread.reasoning.measured")
                : t("thread.reasoning.absent")}
            </span>
          )}
        </div>

        <div className="relative">
          {/* The picker sits above the composer so it never covers what is typed. */}
          {menus.slashMenu && (
            <div className="absolute inset-x-0 bottom-[calc(100%+0.5rem)] z-40">{menus.slashMenu}</div>
          )}
          {pathQuery && (
            <div className="absolute inset-x-0 bottom-[calc(100%+0.5rem)] z-40 flex flex-col gap-2">
              {menus.atSources}
              <PathComplete
                query={pathQuery.query}
                // Scoped to the focused pane's directory, so `@src/…` in a split means
                // that pane's `src` rather than the project root's. Falls back to the
                // whole index when no pane is focused.
                // In a pane it is the Thread's own directory, where the agent will look for it.
                relativeTo={inPane ? threadCwd : focusedCwd}
                selected={pathSelected - menus.sources}
                onCount={setPathCount}
                onAccept={acceptPath}
              />
            </div>
          )}

          <textarea
            ref={inputRef}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              syncPathQuery(e.target.value, e.target.selectionStart ?? 0);
            }}
            onClick={(e) =>
              syncPathQuery(
                e.currentTarget.value,
                e.currentTarget.selectionStart ?? 0,
              )
            }
            onPaste={(e) => {
              if (pasteImage(e.clipboardData, route === "agent" ? noImages : t("picture.terminal"), paneThread)) e.preventDefault();
            }}
            onBlur={() => {
              setPathQuery(null);
              menus.closeSlash();
            }}
            onKeyDown={(e) => {
              // While the picker is open it owns the arrows, Tab, and Enter — but
              // only Enter, so Shift-Enter still inserts a newline.
              const rows = pathQuery ? menus.sources + pathCount : menus.slashRows;
              if (rows > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setPathSelected((i) => Math.min(i + 1, rows - 1));
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setPathSelected((i) => Math.max(i - 1, 0));
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setPathQuery(null);
                  menus.closeSlash();
                  return;
                }
                // A slash command typed whole is sent by the send chord, as any prompt is.
                const sends = !pathQuery && (e.metaKey || e.ctrlKey);
                if (e.key === "Enter" && !e.shiftKey && !sends) {
                  // Accepting a completion, not sending the prompt.
                  e.preventDefault();
                  // Only this box's own rows: another list can be open elsewhere in the window.
                  const list = e.currentTarget.parentElement!.querySelectorAll<HTMLElement>(
                    '[role="option"]',
                  );
                  list[pathSelected]?.dispatchEvent(
                    new MouseEvent("mousedown", { bubbles: true }),
                  );
                  return;
                }
              }

              const input = e.currentTarget;
              const stroke = {
                key: e.key,
                ctrl: e.ctrlKey,
                alt: e.altKey,
                meta: e.metaKey,
                shift: e.shiftKey,
              };

              // ⌘⏎ or ^⏎ sends. Plain Enter is a newline, because a prompt is usually
              // several lines and a box where Enter submits makes writing one an
              // exercise in not pressing it.
              if (isSubmit(stroke)) {
                e.preventDefault();
                void send();
                return;
              }

              // ⌘I or ^I flips the route, read here the way ⌘⏎ is and marked
              // `component` in ACTION_STATUS for the same reason — so the keystroke
              // works exactly where the Agent | Terminal control is on screen, and
              // nowhere a text field merely resolves in the composer context. Before
              // the editing modes below, so vim's bare `i` (no modifier) is untouched
              // and emacs never sees the chord.
              if (
                !inPane &&
                (stroke.key === "i" || stroke.key === "I") &&
                (stroke.meta || stroke.ctrl) &&
                !stroke.alt &&
                !stroke.shift
              ) {
                e.preventDefault();
                chooseRoute(route === "agent" ? "terminal" : "agent");
                return;
              }

              if (editMode === "native") return;

              const state = {
                text: input.value,
                start: input.selectionStart ?? 0,
                end: input.selectionEnd ?? 0,
              };

              // Escape leaves vim's insert mode. It is claimed only in vim mode, so
              // Escape still closes an overlay everywhere else.
              if (editMode === "vim" && vimMode === "insert" && e.key === "Escape") {
                e.preventDefault();
                setVimMode("normal");
                return;
              }

              // Branched explicitly rather than with a nested ternary: vim's result
              // carries a pending operator that emacs's does not, and collapsing the
              // two into one union only obscures that.
              let result: EditResult = { handled: false, state };
              if (editMode === "emacs") {
                result = applyEmacs(state, stroke, killRing.current);
              } else if (editMode === "vim" && vimMode === "normal") {
                const vim = applyVimNormal(
                  state,
                  stroke,
                  pendingOp.current,
                  killRing.current,
                );
                pendingOp.current = vim.pending ?? "";
                result = vim;
              }

              if (result.vimMode) setVimMode(result.vimMode);
              if (result.yanked) killRing.current = result.yanked;

              // Unhandled keys go to the platform untouched. Swallowing them is how an
              // emulation breaks IME, dead keys, and accessibility.
              if (!result.handled) return;
              e.preventDefault();

              if (result.state.text !== state.text) {
                setPrompt(result.state.text);
              }
              // The caret is applied after React commits the value, or it would be
              // clobbered by the re-render.
              const { start, end } = result.state;
              requestAnimationFrame(() => {
                input.setSelectionRange(start, end);
              });
              syncPathQuery(result.state.text, start);
            }}
            // ⌘⏎ is a literal here, unlike every other chord the interface names. It is
            // the one `isSubmit` above reads directly, so it is not the keymap's to
            // move: `composer.send` is marked `component` in `ACTION_STATUS` precisely
            // because rebinding it changes nothing, and a `keysFor` lookup would print
            // whatever it had been rebound to and be wrong.
            placeholder={
              route === "terminal"
                ? t("thread.composer.terminal")
                : continuesThread || inPane
                  ? t("thread.composer.reply")
                  : t("thread.composer.start")
            }
            // Sized to what is in it, between a floor of six lines and a ceiling of
            // twenty-four.
            //
            // Three was the whole of it, which is enough for a sentence and hopeless for
            // the case this box exists to make easy: a plan handed off from the Plan
            // surface arrives as a file path, the plan document and the reader's chosen
            // step order — hundreds of lines — and landed in a slot showing three of
            // them. Reported as "make the initial size of the input pane bigger in
            // agents especially when handing it off from plans".
            //
            // Counted rather than measured with a `scrollHeight` dance, because that
            // needs a layout pass per keystroke and this box already re-renders on every
            // one. A wrapped line is undercounted by it, which errs toward a box that is
            // slightly too short rather than one that eats the transcript above it.
            rows={composerRows}
            className="block w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={t("thread.composer.label")}
            data-testid="thread-composer"
          />
        </div>

        {staged.length > 0 && (
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1">
            {/* Shown before sending, because this is what will leave the machine. */}
            {staged.map((attachment, i) => (
              <StagedAttachment key={i} attachment={attachment} />
            ))}
            <Button variant="outline" size="xs" onClick={() => s.unstage(staged)}>
              {t("thread.attachments.clear")}
            </Button>
          </div>
        )}
        {route === "agent" && <StagedNotes image={takesImages} paneThread={paneThread} />}

        {/* The refusal is shown next to the control it applies to, before the control is
            reached. A disabled button on its own is a silent no, and so is a Send button
            that quietly does something other than send. Agent route only: the sentence
            says what sending does, and routed at the terminal, sending fills a pane and
            neither holds nor waits — a note about the agent's turn would be describing
            a button that is not on screen. */}
        {route === "agent" && composerNote && (
          <div className="mt-2 flex items-start gap-1.5 text-xs" data-testid="thread-turn-limit">
            <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            <span>{composerNote}</span>
          </div>
        )}

        {held.length > 0 && thread && (
          <div className="mt-2" data-testid="thread-queue">
            {/* Not "queued by the agent". The runtime has never been told these exist,
                which is exactly why each one can still be cancelled. */}
            <div className={META}>
              {held[0]!.unsent ? t("thread.held.stopped") : t("thread.held", { n: held.length })}
            </div>
            {held.map((entry, at) => (
              <div key={entry.id} className="mt-1 flex min-w-0 items-center gap-1">
                <div className="flex min-w-0 flex-1 flex-col">
                <span
                  // Body size, not the secondary line: this is the user's own words, and
                  // it is what they read to decide whether to cancel. The label above it
                  // is the annotation and wears the smaller rung.
                  // One that was not sent is drawn whole, so it can be read and copied.
                  className={
                    entry.unsent
                      ? "max-h-40 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
                      : CLIP
                  }
                  data-testid="thread-queued-prompt"
                  // The runtime's own words for why this is waiting, on the thing that
                  // is waiting. The sentence above says who is holding it; this says why.
                  title={entry.unsent ? undefined : (turnLimit ?? undefined)}
                >
                  {entry.text}
                </span>
                {entry.unsent && (
                  <span className="text-xs text-destructive [overflow-wrap:anywhere]">
                    {t("thread.held.unsent", { reason: entry.unsent })}
                  </span>
                )}
                </div>
                {entry.attachments.length > 0 && (
                  <Badge variant="secondary" data-testid="thread-queued-attachments">
                    {t("thread.held.attachments", { n: entry.attachments.length })}
                  </Badge>
                )}
                {at === 0 && entry.unsent && (
                  <Button variant="outline" size="xs" onClick={() => void s.retryQueuedPrompts(thread.id)}>
                    {t("thread.held.again")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="xs"
                  data-testid="thread-queued-cancel"
                  onClick={() => s.cancelQueuedPrompt(thread.id, entry.id)}
                  title={t(entry.unsent ? "thread.held.drop.why" : "thread.held.cancel.why")}
                >
                  {t("thread.held.cancel")}
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Where this Send writes, said before it is pressed rather than after it has
            written. Agent route only: a fill goes to the focused pane, whose directory
            the status rail already names and whose prompt is where a fill is read, and
            a sentence about a Thread's directory beside a button that starts no Thread
            would be the fake parity DESIGN.md rejects.

            Its own line above the row rather than a fourth item inside it: the row
            centres and truncates, and a path with its end elided is the half that says
            which of two checkouts this is. No clipping here for the same reason — it
            wraps instead, and is selectable because a user checking a directory copies
            it. */}
        {route === "agent" && (
          <div className={cn(META, "mt-2 [overflow-wrap:anywhere] select-text")} data-testid="thread-destination">
            {deaf ? t("threadPane.deaf") : astray ? t("threadPane.astray", { title: astray.title }) : destination}
          </div>
        )}

        <div className="mt-2 flex min-w-0 items-center gap-2">
          {route === "terminal" ? (
            // The picker rule's own sentence, where every picker prints it. It stands
            // in for the profile line because the profile is not what a fill uses:
            // naming an agent beside a button that sends to none would be the fake
            // parity DESIGN.md rejects.
            <span className={cn(META, CLIP, "flex-1")} data-testid="thread-route-note">{t("threadPanel.typesThisAtTheFocused")}</span>
          ) : (
            <span className={cn(META, CLIP, "flex-1")} data-testid="thread-profile-line">
              {profile ? `${profile.name} · ${profile.runtime_id}` : inPane ? thread?.runtimeId : t("thread.profile.none")}
              {/* An alias is not what runs. `opus` resolves to whichever model is
                  current, and which one that is decides what the Thread costs, so
                  once the session says what it actually got, that is shown too. */}
              {modelLine && ` · ${modelLine}`}
            </span>
          )}
          <Button
            data-testid="thread-send"
            onClick={() => void send()}
            // Live while a turn runs on a runtime that refuses a second one, because
            // there is now something for it to do. It stays disabled for the runtimes
            // that report a turn in flight without saying they would refuse the prompt:
            // holding a prompt a runtime would have taken is the same silent decision
            // in the other direction. A fill asks no runtime's permission, so on the
            // terminal route only an empty box disables it.
            disabled={
              route === "terminal"
                ? !prompt.trim()
                : busy || deaf || astray !== null || (turnActive && !holdsPrompt) || !prompt.trim()
            }
          >
            {route === "terminal"
              ? // Named for what the click does — the one thing this button must
                // never read here is "Send", which is a claim about a wire this
                // route deliberately stays off.
                //
                // It read "Fill the pane" until spec 39.3, and that was an internal
                // invariant — *a picker fills the pane and does not run* — worn as a
                // label. The rule is right and stays; the wording assumed the reader
                // knew it, and the report was "I did not know what the hell it meant".
                // "Type" is the verb for the thing that happens and, usefully, the one
                // verb that cannot be mistaken for running.
                t("thread.send.type")
              : busy
                ? t("thread.send.working")
                : holdsPrompt
                  ? // Named for what the click does, not for what it usually does. The
                    // amber line above says when it leaves and the entry below says it
                    // is waiting; a button still reading "Send" would be the third
                    // account and the only wrong one.
                    t("thread.send.hold")
                  : continuesThread || inPane
                    ? t("thread.send.send")
                    : t("thread.send.start")}
          </Button>
        </div>
      </div>
      ))}
    </div>
  );
}

/**
 * Model and reasoning effort, chosen before a Thread starts.
 *
 * Every option comes from the adapter, never from a list written here. Both are
 * launch flags rather than session controls, so they take effect when a Thread
 * starts. They are shown regardless, and say so when a Thread is already running.
 *
 * They were once out of sight while a Thread ran, on the reasoning that a control which
 * cannot change the running session should not be offered. The effect was that the
 * one moment the model picker could not be reached was while watching a Thread run
 * on the wrong model, with no way to set the next one without abandoning the view.
 * A control that says what it applies to beats a control that vanishes.
 *
 * The empty value is a real choice, not a placeholder. It means "whatever the
 * profile and the CLI already select", which is different from passing an empty
 * flag, and it is what a user who has not thought about models should get. It is
 * also why a Thread can run on the account's own default: nothing was overridden.
 */
function LaunchPickers({
  profile,
  appliesToNext,
}: {
  profile: api.AgentProfile | undefined;
  appliesToNext: boolean;
}) {
  const s = useWorkspace();
  const options = profile ? s.agents?.launch_options[profile.runtime_id] : undefined;
  const models = options?.models ?? [];
  const modes = options?.modes ?? [];

  /**
   * The efforts that apply to one model.
   *
   * A model's own list wins where the runtime publishes one — Codex names a different
   * set of reasoning levels for each model in its catalogue, and two of the ones it
   * ships disagree. An empty list on the model row is not "this model has no efforts":
   * it means the runtime-wide list is still the answer, which is what Claude Code's is.
   */
  const effortsFor = (model: string) => {
    const own = models.find((m) => m.value === model)?.efforts ?? [];
    return own.length > 0 ? own : (options?.efforts ?? []);
  };
  const efforts = effortsFor(s.activeModel);
  // Whether this runtime hangs levels on its models at all. It is the difference
  // between "no effort list exists here" and "no model is named yet, so which list
  // applies cannot be known" — and only the second has a sentence to say.
  const perModelEfforts = models.some((m) => (m.efforts?.length ?? 0) > 0);

  // The adapter's own sentence where it lists no model, as the Terminal's composer draws it.
  const refused = profile && s.agents?.model_selection?.[profile.runtime_id]?.level === "unsupported";
  const absent = models.length === 0 && !refused ? options?.models_absent : null;

  if (models.length === 0 && efforts.length === 0 && modes.length === 0 && !absent) return null;

  const scope = appliesToNext ? t("thread.appliesToNext") : "";
  const describe = (choices: api.LaunchChoice[], value: string) => {
    const note = choices.find((c) => c.value === value)?.note;
    return `${note ?? ""}${note ? " " : ""}${scope}`.trim() || undefined;
  };

  return (
    <>
      {absent && (
        <span className="basis-full text-xs text-muted-foreground select-text" data-testid="thread-model-absent">
          {absent}
        </span>
      )}
      {models.length > 0 && (
        <select
          className={NATIVE_SELECT}
          value={models.some((m) => m.value === s.activeModel) ? s.activeModel : ""}
          onChange={(e) => {
            const next = e.target.value;
            s.setActiveModel(next);
            // The effort list follows the model, so a choice the new model does not
            // accept cannot be left standing. The select below would already fall back
            // to the empty row for display, and the composer would still send the old
            // value — an effort this model was never offered.
            if (s.activeEffort && !effortsFor(next).some((x) => x.value === s.activeEffort)) {
              s.setActiveEffort("");
            }
          }}
          aria-label={t("thread.model.label")}
          title={describe(models, s.activeModel) ?? t("thread.model.why", { scope })}
        >
          {models.map((m) => (
            <option key={m.value} value={m.value} title={m.note ?? undefined}>
              {m.label}
            </option>
          ))}
        </select>
      )}

      {efforts.length > 0 && (
        <select
          className={NATIVE_SELECT}
          value={efforts.some((x) => x.value === s.activeEffort) ? s.activeEffort : ""}
          onChange={(e) => s.setActiveEffort(e.target.value)}
          aria-label={t("thread.effort.label")}
          title={describe(efforts, s.activeEffort) ?? t("thread.effort.why", { scope })}
        >
          {efforts.map((x) => (
            <option key={x.value} value={x.value} title={x.note ?? undefined}>
              {x.label}
            </option>
          ))}
        </select>
      )}

      {/* The honest absence, and the reason it is a sentence rather than an empty or
          disabled control. Where the runtime names levels per model, no model named
          means no list can be known — the set depends on which model the profile
          picks, and this side cannot see that. A disabled select would say the same
          thing silently, which is the one thing this product refuses outright. */}
      {efforts.length === 0 && perModelEfforts && (
        <span className={META} data-testid="thread-effort-per-model">
          {t("thread.effort.perModel")}
        </span>
      )}

      {/* Plan mode is the reason this one has to be here rather than only on a
          running session. An agent proposes a plan by calling `ExitPlanMode`, and
          it does that to leave plan mode — so a Thread launched in `auto` produces
          one only if the agent enters plan mode itself. */}
      {modes.length > 0 && (
        <select
          className={NATIVE_SELECT}
          value={modes.some((m) => m.value === s.activeMode) ? s.activeMode : ""}
          onChange={(e) => s.setActiveMode(e.target.value)}
          aria-label={t("thread.startMode.label")}
          title={describe(modes, s.activeMode) ?? t("thread.startMode.why", { scope })}
        >
          <option value="">{t("thread.startMode.default")}</option>
          {modes.map((m) => (
            <option key={m.value} value={m.value} title={m.note ?? undefined}>
              {m.label}
            </option>
          ))}
        </select>
      )}

      {/* Said plainly, not only in a tooltip: the pickers are shown beside a
          running Thread they do not govern, and that has to be unambiguous. */}
      {appliesToNext && (
        <Badge variant="outline" title={t("thread.nextThread.why")}>
          {t("thread.nextThread")}
        </Badge>
      )}
    </>
  );
}

/**
 * Where the next Thread will start, and the control for changing it.
 *
 * Unpinned it follows the focused pane, so moving around the terminal moves the
 * agent you are about to start — the common case, needing no interaction. Pinned
 * it stays put, for starting a Thread somewhere other than where you are standing,
 * which the pane's directory alone cannot express.
 *
 * Changing it is a typed path with completion, not a file dialog. This is a
 * terminal: the muscle memory is `cd`, the paths are already indexed, and a modal
 * OS chooser to pick a directory you could have typed in four keystrokes is the
 * wrong idiom in an application whose whole argument is that the keyboard is
 * faster. `~` expands, and the completion is directories only, for the same reason
 * `cd` completion is.
 *
 * The state is shown either way. A directory that silently follows something
 * else is fine; one that does so without saying is how an agent ends up working in
 * the wrong repository.
 */
function NextThreadCwd({ path, pinned }: { path: string; pinned: boolean }) {
  const s = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(path);
  const [matches, setMatches] = useState<api.Completion[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) requestAnimationFrame(() => inputRef.current?.select());
  }, [editing]);

  // Directories only, debounced for the same reason the composer's is: this is
  // about IPC volume rather than filesystem cost.
  useEffect(() => {
    if (!editing) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      void api
        .pathComplete(draft, "dirs", null, 6)
        .then((next) => {
          if (!cancelled) setMatches(next);
        })
        .catch(() => {
          if (!cancelled) setMatches([]);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [draft, editing]);

  function commit(value: string) {
    const trimmed = value.trim();
    setEditing(false);
    setMatches([]);
    // Empty means "stop pinning", which is the same thing the unpin button does
    // and the obvious meaning of clearing the box.
    s.setActiveCwd(trimmed === "" ? null : trimmed);
  }

  if (!editing) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <Button
          variant="outline"
          size="xs"
          className="min-w-0 justify-start overflow-hidden font-mono"
          onClick={() => {
            setDraft(path);
            setEditing(true);
          }}
          title={`${path}\n${
            pinned ? t("thread.cwd.pinned.why") : t("thread.cwd.following.why")
          }`}
        >
          {/* A word, not a glyph. This was a pin emoji, which `docs/DESIGN.md`
              rejects outright and which said nothing to anyone reading the button
              by name. `unpin` beside it is the action; this is the state, and the
              two are different claims — the reason the docblock above insists the
              state is shown either way is that an agent working in the wrong
              repository is the failure. */}
          <span className={CLIP}>
            {pinned ? t("thread.cwd.pinnedPrefix") : ""}
            {abbreviatePath(path)}
          </span>
        </Button>
        {pinned && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => s.setActiveCwd(null)}
            title={t("thread.cwd.unpin.why")}
          >
            {t("thread.cwd.unpin")}
          </Button>
        )}
      </span>
    );
  }

  return (
    <span className="relative flex min-w-0 flex-col gap-0.5">
      <input
        ref={inputRef}
        className="h-7 rounded-md border border-input bg-transparent px-2 font-mono text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        value={draft}
        aria-label={t("thread.cwd.label")}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            // Abandons the edit rather than the pin: Escape undoes what you were
            // typing, it does not change where the Thread runs.
            setEditing(false);
            setMatches([]);
          } else if (e.key === "Tab" && matches[0]) {
            // One candidate is the common case after typing a prefix, and Tab is
            // what a terminal user's hands do.
            e.preventDefault();
            setDraft(matches[0].path);
          }
        }}
        onBlur={() => commit(draft)}
        // A floor and not a width, which is what makes it safe to write as a number
        // against text drawn in the terminal's own face: the field is `width: 100%` and
        // grows with the header, so 220 only stops it collapsing to nothing in a narrow
        // split. `design/columns.test.ts` measures the fixed columns in these surfaces
        // and this is deliberately not one of them — a floor cannot clip.
        style={{ width: "100%", minWidth: 220 }}
      />
      {matches.length > 0 && (
        <span className="flex min-w-0 flex-col">
          {matches.slice(0, 4).map((m) => (
            <Button
              key={m.path}
              variant="ghost"
              size="xs"
              className="min-w-0 justify-start overflow-hidden font-mono"
              // `onMouseDown` rather than `onClick`: the input's blur fires first
              // and would commit the half-typed draft before the click landed.
              onMouseDown={(e) => {
                e.preventDefault();
                commit(m.path);
              }}
            >
              <span className={CLIP}>{m.path}</span>
            </Button>
          ))}
        </span>
      )}
    </span>
  );
}

/**
 * Shorten a path for a header without losing the part that identifies it.
 *
 * The home directory becomes `~`, and a long path keeps its last few segments
 * rather than its first: `/Users/x/Projects/tervin/crates/tervin-app` truncated
 * from the left reads as `/Users/x/Projects/…`, which is the half every path on
 * the machine shares. The tail is what tells you which directory this is.
 *
 * The element carries the full path as a tooltip, so nothing is actually out of sight.
 */
export function abbreviatePath(path: string): string {
  const home = /^\/Users\/[^/]+/.exec(path) ?? /^\/home\/[^/]+/.exec(path);
  const short = home ? `~${path.slice(home[0].length)}` : path;
  if (short.length <= 44) return short;

  const parts = short.split("/").filter(Boolean);
  const tail = parts.slice(-3).join("/");
  return `…/${tail}`;
}

/**
 * The sentence above Send: which directory the prompt about to be sent is aimed at.
 *
 * Deliberately not `abbreviatePath` above, and that is the whole point of the function
 * existing rather than the header being trusted. The abbreviation is right for a header
 * column and wrong for a check: `~` hides which machine account this is, and eliding to
 * the last segments draws `~/Projects/tervin` and `~/Projects/tervin-testbed` as two
 * lines that differ by six characters in the middle of a path nobody is reading closely.
 * A directory offered as evidence is offered in full or not at all.
 *
 * Four sentences because there are four different things to say, and the two absences
 * are said rather than skipped. A runtime that has reported no directory is not the same
 * as a project root Tervin has not read yet, and a guard that goes blank in exactly the
 * states where something is unknown is not a guard.
 *
 * What it does not claim is whether the edits will be isolated. Unshared, `place_thread`
 * cuts a worktree from the repository around this directory — unless it is not a
 * repository, or has no commits, or git refuses — and which of those happened is known
 * only after the Thread starts, where `placementNote` reports it from what git actually
 * did. Saying "in its own worktree" here would be upgrading a capability on the strength
 * of a checkbox.
 */
function sendDestination(
  continuesThread: boolean,
  reportedCwd: string | null,
  nextCwd: string | null,
  shareWorktree: boolean,
): string {
  if (continuesThread) {
    return reportedCwd
      ? t("thread.destination.running", { cwd: reportedCwd })
      : t("thread.destination.runningUnknown");
  }
  // `thread_start` with no directory is not a Thread with no directory: the host falls
  // back to its own project root, so the honest line names that fallback rather than
  // going quiet in the one moment before a Thread is started from nothing.
  if (!nextCwd) {
    return t("thread.destination.projectRoot");
  }
  // "its own copy" rather than "a worktree cut from it", which is the product's word for
  // this everywhere a user can read it — and shorter, which is the other reason. The
  // caveat itself is untouched: whether the isolation happened is known after the Thread
  // starts and not before, and claiming it here would be a capability upgraded on the
  // strength of a tick box.
  return shareWorktree
    ? t("thread.destination.shared", { cwd: nextCwd })
    : t("thread.destination.own", { cwd: nextCwd });
}

/**
 * The subagent currently working, and what it has spent.
 *
 * This line exists because its absence was read as a crash. A `Task` hands the
 * work to a subagent that can run for minutes; the parent makes one tool call and
 * then says nothing, so the Thread looks dead while it is busy. Everything here
 * comes from the runtime's own progress reports, which Tervin previously discarded.
 *
 * The counts are the point. "Working" alone is indistinguishable from stuck; ten
 * tools and 157k tokens is visibly progress.
 */
function SubagentLine({ progress }: { progress: Record<string, unknown> }) {
  const kind = String(progress.subagent_type ?? t("thread.subagent.noun"));
  const description = String(progress.description ?? "");
  const tools = Number(progress.tool_uses ?? 0);
  const tokens = Number(progress.total_tokens ?? 0);
  const elapsed = Number(progress.elapsed_ms ?? 0);

  const compactTokens =
    tokens >= 1000
      ? t("thread.subagent.tokensK", { n: Math.round(tokens / 1000) })
      : t("thread.subagent.tokens", { n: tokens });
  const seconds = Math.round(elapsed / 1000);

  return (
    <div className={cn(META, "flex min-w-0 items-center gap-2")}>
      {/* One glyph, always. The line is drawn only while a subagent is working, so the
          glyph distinguishes nothing from anything — what says the work is live is the
          row's own presence, and the counts beside it are what a reader is here for. */}
      <LiveGlyph />
      <span>
        <strong>{kind}</strong> {t("thread.subagent.noun")}
      </span>
      <span className="tabular-nums">
        {t("thread.subagent.stats", {
          tools: t("thread.subagent.tools", { n: tools }),
          tokens: compactTokens,
          seconds,
        })}
      </span>
      {description && (
        <span className={cn(CLIP, "flex-1")} title={description}>
          {description}
        </span>
      )}
    </div>
  );
}

/**
 * How much reasoning the runtime says it has produced, live.
 *
 * A count and never a bar, which is the `TaskProgress` rule applied one layer up: the
 * runtime restates a running total it is not working towards, so there is no
 * denominator anywhere in the payload and any proportion drawn from it would be
 * invented. `~` because the runtime calls the number an estimate — it is counting
 * tokens it never sent, with no tokeniser at this end to check it against.
 *
 * The whole reason this line exists is that its runtime sends no reasoning text at
 * all. Without it a turn that is thinking hard is a Thread that has gone quiet.
 */
function ReasoningLine({ progress }: { progress: Record<string, unknown> }) {
  const tokens = Number(progress.estimated_tokens ?? 0);

  return (
    <div className={cn(META, "flex min-w-0 items-center gap-2")} data-testid="thread-reasoning-meter">
      <LiveGlyph />
      <span>
        {t("thread.reasoning.meter")}
        <span className="tabular-nums">
          {t("thread.reasoning.tokens", { n: tokens.toLocaleString() })}
        </span>
      </span>
    </div>
  );
}

/**
 * Whether a mode turns every permission check off at once.
 *
 * The product declines to offer one — `README.md`'s "The one promise" states the
 * refusal — so this is the last of three places the same rule is applied:
 * `SessionMode::is_bypass` in `crates/agent-runtime/src/runtime.rs` is what takes it out
 * of the set an ACP agent reports, `parseDisclosure` in `lib/disclosure.ts` says so when
 * the word turns up as a stored disclosure level, and this keeps the control off the
 * screen if metadata ever reaches the window carrying one anyway. All three test a
 * case-insensitive `bypass` prefix, so the two sides of the IPC boundary agree on what
 * the word means.
 *
 * Both halves are checked because an agent chooses both: a mode named "Bypass
 * permissions" makes the offer whatever its id is.
 */
function isBypassMode(mode: api.SessionMode): boolean {
  const bypass = (text: string) => text.trim().toLowerCase().startsWith("bypass");
  return bypass(mode.id) || bypass(mode.name);
}

/** Capabilities as a compact strip, with reasons on hover for what is absent. */
/**
 * The mode control for a running Thread.
 *
 * Every option comes from the session itself. Nothing appears when a runtime
 * reports no modes, because the alternative — showing a plausible list — produces a
 * control that silently fails, and a mode is exactly the setting a user must be
 * able to trust.
 */
function ModePicker({ thread }: { thread: ThreadView }) {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);
  const reported = thread.info?.metadata?.modes ?? [];
  // Removed here as well as at the wire, and named rather than quietly dropped: a
  // control that is one option short with no explanation cannot be told apart from a
  // runtime that never offered it.
  const modes = reported.filter((m) => !isBypassMode(m));
  const refused = reported.filter(isBypassMode);
  const current = thread.info?.metadata?.permission_mode ?? thread.permissions?.mode ?? "";

  if (modes.length === 0 && refused.length === 0) return null;

  async function choose(id: string) {
    if (!id || id === current) return;
    setBusy(true);
    try {
      await api.threadSetPermissionMode(thread.id, id);
      await s.refreshThreadInfo(thread.id);
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const active = modes.find((m) => m.id === current);
  // Not "the Thread has ended". Codex holds no process between turns and is perfectly
  // resumable, so `running` is false there in the ordinary resting state — and the mode
  // still cannot be set, because there is nothing to set it on.
  const noProcess = !thread.info?.running;

  return (
    <>
      {/* An agent whose every mode was refused leaves nothing to choose between, and
          an empty picker is a dead control. The sentence below still runs, so the
          absence is stated rather than presented as a runtime with no modes. */}
      {modes.length > 0 && (
        <select
          className={NATIVE_SELECT}
          value={modes.some((m) => m.id === current) ? current : ""}
          disabled={busy || noProcess}
          onChange={(e) => void choose(e.target.value)}
          aria-label={t("thread.mode.label")}
          // The description says who decides, which is the only thing a mode name needs
          // to convey — except when the control cannot act, and then the reason it cannot
          // is the only thing worth saying. Two ways to be dead, and they need different
          // things from a reader: wait, or start a Thread.
          title={
            busy
              ? t("thread.mode.busy")
              : noProcess
                ? t("thread.mode.noProcess")
                : (active?.description ?? t("thread.mode.why"))
          }
        >
          {/* Shown only when the runtime reported a mode Tervin does not have an entry
              for, so the control never silently misrepresents the current state. This
              includes a refused one: an agent already sitting in a bypass mode is a
              fact about the session, and hiding it would be the dishonest direction. */}
          {!modes.some((m) => m.id === current) && (
            <option value="">{current || t("thread.mode.unnamed")}</option>
          )}
          {modes.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
      {/* Beside the control rather than only in its `title`. A browser is not obliged
          to open a tooltip over a disabled element — see `docs/INDICATION.md` section 5
          — so a sentence that only lives there is a sentence the one reader who needs
          it may never see. Short, because it sits in a wrapping row of pickers; the
          `title` carries the rest. */}
      {noProcess && modes.length > 0 && (
        <span className={META} data-testid="thread-mode-inert">
          {t("thread.mode.inert")}
        </span>
      )}
      {refused.length > 0 && (
        <span
          className={META}
          data-testid="thread-mode-refused"
          title={t("thread.mode.refused.why")}
        >
          {t("thread.mode.refused", { modes: refused.map((m) => m.id).join(", ") })}
        </span>
      )}
    </>
  );
}

/**
 * Hand this Thread's work to another agent.
 *
 * The payoff of a provider-neutral event stream: what Claude Code did can be handed to
 * an ACP agent or a local model without either knowing the other exists. The briefing
 * is loaded into the composer rather than sent, because the user picks who receives it
 * — and should see what is being shared before it goes anywhere.
 */
/**
 * End a Thread, and say what happened to the checkout it was working in.
 *
 * Confirmed rather than immediate, because it shuts down a running agent — and the
 * confirmation states the outcome in advance, since "uncommitted work is kept" is
 * exactly what someone needs to know *before* the click rather than after.
 *
 * The outcome is read out because it is a decision, not a formality. A clean worktree
 * and its branch are gone; a dirty one survives whole, and then the path is the only way
 * back to the work in it. Tervin never passes `--force`, so a kept worktree is git
 * refusing to destroy an agent's uncommitted changes, and the sentence says so.
 */
function EndThreadButton({ threadId }: { threadId: string }) {
  const s = useWorkspace();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!confirming) {
    return (
      <Button
        variant="outline"
        size="sm"
        data-testid="thread-end"
        title={t("thread.end.why")}
        onClick={() => setConfirming(true)}
      >
        {t("thread.end")}
      </Button>
    );
  }

  return (
    <>
      <span className="flex items-center gap-1 text-xs">
        <CircleAlert aria-hidden className="size-3.5 shrink-0" />
        {t("thread.end.confirm")}
      </span>
      <Button
        variant="destructive"
        size="sm"
        data-testid="thread-end-confirm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void api
            .threadStop(threadId)
            .then((outcome) => {
              s.noteStopOutcome(threadId, outcome);
              s.pushNotice(describeOutcome(outcome));
            })
            .catch((e) => s.pushNotice(describeError(e)))
            .finally(() => {
              // Read on failure too: a stop can remove the session and then fail in its
              // worktree cleanup. A `null` is what clears the composer's reading of a
              // session that has ended and takes End Thread and Kill away with it.
              void s.refreshThreadInfo(threadId);
              setBusy(false);
              setConfirming(false);
            });
        }}
      >
        {busy ? t("thread.end.ending") : t("thread.end")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        {t("thread.end.cancel")}
      </Button>
    </>
  );
}

/**
 * The files this Thread's copy and another checkout both changed, from the report Review and
 * the Board draw (spec 013 FR-005). Read again as a turn starts and ends, which is when the
 * files move; a read that fails draws no line, which says nothing either way.
 */
function OverlapLine({ threadId, turnActive }: { threadId: string; turnActive: boolean }) {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    api.overlapReport().then(
      (report) => { if (live) setLines(overlapLines(report, (checkout) => checkout.thread_id === threadId)); },
      () => { if (live) setLines([]); },
    );
    return () => { live = false; };
  }, [threadId, turnActive]);
  if (lines.length === 0) return null;
  return (
    <div className={cn(META, "flex-none border-b px-3 py-1 text-foreground select-text")} data-testid="thread-overlap">
      {lines.join(". ")}.
    </div>
  );
}

/** The three answers a person can give a route, in the order they are offered. */
const ROUTE_RATINGS: { value: api.RouteRating; label: string }[] = [
  { value: "good", get label() { return t("thread.route.good"); } },
  { value: "wrong-agent", get label() { return t("thread.route.wrongAgent"); } },
  { value: "failed", get label() { return t("thread.route.failed"); } },
];

/**
 * The route a launch gave this Thread, as the host recorded it (spec 002 T024): the rule, the
 * runtime and the profile as data, composed into no sentence of this panel's own. Once the
 * Thread takes no more input, three ratings; a rating changes its own row and no rule. A read
 * that fails draws nothing, which says nothing either way.
 */
function RouteLine({ threadId, ended }: { threadId: string; ended: boolean }) {
  const s = useWorkspace();
  const [route, setRoute] = useState<api.RouteRecord | null>(null);
  useEffect(() => {
    let live = true;
    api.routeShow(threadId).then(
      (row) => { if (live) setRoute(row); },
      () => { if (live) setRoute(null); },
    );
    return () => { live = false; };
  }, [threadId]);
  if (!route) return null;
  const rate = (rating: api.RouteRating) =>
    void api.routeRate(threadId, rating).then(setRoute, (e) =>
      s.pushNotice(t("thread.route.rateFailed", { reason: describeError(e) })),
    );
  return (
    <div className={cn(META, "flex flex-none flex-wrap items-center gap-2 border-b px-3 py-1 text-foreground select-text")} data-testid="thread-route">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t("thread.route.line", { rule: route.rule, runtime: route.runtime_id, profile: route.profile_id })}
      </span>
      {ended && ROUTE_RATINGS.map(({ value, label }) => (
        <Button key={value} size="xs" variant={route.rating === value ? "secondary" : "outline"}
          data-testid="thread-route-rate" aria-pressed={route.rating === value} onClick={() => rate(value)}>
          {label}
        </Button>
      ))}
    </div>
  );
}

/** What became of the worktree, in one sentence a reader can act on. */
function describeOutcome(outcome: api.WorktreeOutcome): string {
  switch (outcome.kind) {
    case "none":
      return t("thread.worktree.none");
    case "removed":
      return t("thread.worktree.removed", { path: outcome.path, branch: outcome.branch });
    case "branch_kept":
      // The commits are the point: `git branch -d` refuses a branch whose work is on no
      // other branch, and naming the branch is what makes that work reachable again.
      return t("thread.worktree.branchKept", {
        path: outcome.path,
        branch: outcome.branch,
        reason: outcome.reason,
      });
    case "kept":
      // Two whole sentences rather than one with a clause spliced in, because the count
      // of uncommitted files is a plural and a spliced clause cannot carry one.
      return outcome.uncommitted === null
        ? t("thread.worktree.kept", {
            path: outcome.path,
            branch: outcome.branch,
            reason: outcome.reason,
          })
        : t("thread.worktree.keptDirty", {
            path: outcome.path,
            branch: outcome.branch,
            n: outcome.uncommitted,
            reason: outcome.reason,
          });
  }
}

/**
 * What this briefing brought in from before this Thread, or null when it brought
 * nothing.
 *
 * The shown half of a continuous record. A bundle carries the refusals of every agent
 * that held the work before this one — `handoff.rs` reads them back out of the briefing
 * the Thread was started from — and without a sentence here that is a fact the user only
 * ever finds by scrolling a briefing they were told they need not read.
 *
 * Counted rather than listed, and the reason is the one the notice rail is built on: a
 * notice is a line, and a line that named four commands would push the sentence that
 * says nothing has been sent off the end of it. The list itself is in the composer.
 */
function describeCarried(bundle: api.ContextBundle): string | null {
  const carried = bundle.refusals.filter((refusal) => refusal.carried_from !== null);
  if (carried.length === 0) {
    // Not "no earlier refusals" — this Thread may simply be the first hop, and a
    // sentence reporting an absence would be a claim about a chain that has no reason
    // to exist yet.
    return null;
  }
  // Named where they can be: two hops back, `carried_from` is one agent, and the name
  // is what makes the refusal weighable. More than one and the notice says how many
  // agents rather than listing them.
  const agents = [...new Set(carried.map((refusal) => refusal.carried_from))];
  const who =
    agents.length === 1
      ? agents[0]
      : t("thread.briefing.carriedAgents", { n: agents.length });
  return t("thread.briefing.carried", { n: carried.length, who: who ?? "" });
}

/**
 * How each gate is named where a refusal is drawn.
 *
 * The same words `handoff.rs` writes into the briefing itself, and that is the point of
 * the table: the strip and the document under it are two renderings of one record, and a
 * strip saying "denied by the runtime" over a briefing saying "refused by the runtime
 * that was working on it" would be two vocabularies for one fact. `RefusedBy::phrase` is
 * the original; `threadpanel.briefing.dom.test.tsx` reads it out of the Rust and fails
 * when the two come apart.
 *
 * `unattributed` has no phrase over there, because it exists for a line that matched
 * none — so this one is written here alone, and says the absence rather than picking
 * a gate. Guessing would put Tervin's name on another runtime's decision, or the reverse.
 */
export const REFUSED_BY: Record<api.RefusedBy, string> = {
  get tervin_rules() { return t("thread.refusedBy.rules"); },
  get role() { return t("thread.refusedBy.role"); },
  get runtime() { return t("thread.refusedBy.runtime"); },
  get unattributed() { return t("thread.refusedBy.unattributed"); },
};

/**
 * How many refused actions the strip names before it starts counting.
 *
 * Three. This sits above the composer, and the composer is the thing the reader came
 * here to use — a chain that has moved four times can carry a dozen refusals, and a
 * strip that listed all of them would push the prompt box off the bottom of the panel.
 * The same reasoning as `MAX_DIAGNOSTIC_ROWS` below it, and the same discipline: what is
 * not drawn is *counted*, and every one of them is in the briefing itself, which is on
 * screen underneath.
 */
const MAX_REFUSALS_SHOWN = 3;

/**
 * What the briefing in the composer is, for as long as it is there.
 *
 * The notice `HandoffButton` writes says this once. That was the whole of it, and a
 * notice is the wrong lifetime for it: the briefing sits in the box while an agent is
 * picked and a hundred lines are read, and the one fact that decides whether the next
 * agent should be pointed at this at all — *somebody already tried and was stopped* —
 * was on screen for a moment and then dismissed. This is the same record with the
 * lifetime of the thing it describes.
 *
 * **Nothing here is derived from the text.** Every count and every refusal comes from
 * the bundle `handoff.rs` built, copied across unchanged. The briefing is editable on
 * purpose, and a strip that re-read an edited document would report the record as
 * whatever the document had been changed into — which is the honesty rule failing in its
 * worst direction, an assertion rather than a gap. What an edit changes is one word:
 * `edited` appears, and it says exactly what it means, which is that the words no longer
 * match the record beside them.
 */
function PreparedBriefing({
  prepared,
  draft,
}: {
  prepared: PreparedHandoff;
  draft: string;
}) {
  const { bundle } = prepared;
  const refusals = bundle.refusals;
  const shown = refusals.slice(0, MAX_REFUSALS_SHOWN);
  const undrawn = refusals.length - shown.length;
  // Compared against the briefing as prepared, not against a hash of it: the whole
  // document is already here, and there is nothing to gain by keeping a seal of a string
  // that sits beside it.
  const edited = draft !== prepared.prompt;

  return (
    <div className="mb-2 flex min-w-0 flex-col gap-1 border-b pb-2" data-testid="prepared-briefing">
      <div className="flex min-w-0 items-baseline gap-2">
        <Badge variant="outline" title={t("thread.briefing.chip.why")}>
          {t("thread.briefing.chip")}
        </Badge>
        <span
          className={cn(META, CLIP, "flex-1")}
          data-testid="briefing-source"
          // The whole line in the tooltip, because both halves are names that run long:
          // a Thread's title is its first prompt, and a runtime id is whatever the
          // adapter reports.
          title={t("thread.briefing.source.why", {
            title: prepared.fromTitle,
            origin: bundle.origin,
          })}
        >
          {t("thread.briefing.source", {
            title: prepared.fromTitle,
            origin: bundle.origin,
          })}
          {/* The hop before that one, where there was one. Named rather than counted:
              at this depth `carried_from` is a single agent, and the name is what makes
              the chain weighable. */}
          {bundle.carried_from && t("thread.briefing.hop", { who: bundle.carried_from })}
        </span>
        {edited && (
          <Badge variant="secondary" data-testid="briefing-edited" title={t("thread.briefing.edited.why")}>
            {t("thread.briefing.edited")}
          </Badge>
        )}
      </div>

      {/* The backend's own sentence, never re-counted here. `handoff.rs::describe`
          writes it, and it is the one place the counts are decided. */}
      <div className={cn(META, "text-pretty")} data-testid="briefing-summary">
        {t("thread.briefing.summary", { summary: prepared.summary })}
      </div>

      {/* Who stands behind each test count, from the host's lines rather than the text: a
          relayed count and one Tervin read off the process read alike on the page. Another
          tool's run (Stint's daemon) is neither, and is counted as its own only when present. */}
      {bundle.tests.length > 0 && (
        <div className={META} data-testid="briefing-tests">
          {(() => {
            const count = (kind: api.Observer["kind"]) =>
              bundle.tests.filter((line) => line.by.kind === kind).length;
            const counts = {
              observed: count("tervin"),
              reported: count("runtime"),
              foreign: count("foreign"),
            };
            return counts.foreign > 0
              ? t("thread.briefing.testsForeign", counts)
              : t("thread.briefing.tests", counts);
          })()}
        </div>
      )}

      {refusals.length > 0 && (
        <div className="flex min-w-0 flex-col gap-0.5" data-testid="briefing-refusals">
          <div className={META}>
            {t(refusals.some((r) => r.by === "role") ? "thread.briefing.refusalsRefused" : "thread.briefing.refusals", { n: refusals.length })}
          </div>
          {shown.map((refusal, i) => (
            // The index, because the same action can be refused twice and two rows with
            // one key is one row drawn. The list is fixed for the life of a prepared
            // briefing, so position is a stable identity here.
            <div key={i} className="flex min-w-0 items-center gap-2">
              <X aria-hidden className="size-3.5 shrink-0 text-destructive" />
              <span
                className={cn(CLIP, "flex-[0_1_auto] font-mono text-xs")}
                data-testid="briefing-refusal-action"
                title={refusal.action}
              >
                {refusal.action}
              </span>
              <span className={cn(META, CLIP, "flex-1")} title={refusal.reason ?? undefined}>
                {REFUSED_BY[refusal.by]}
                {/* Which agent it happened *to*, which is not the agent the briefing
                    last came through once the work has moved twice. `handoff.rs` keeps
                    the first name for exactly that reason, and dropping it here would
                    turn a chain back into a rumour. */}
                {refusal.carried_from &&
                  t("thread.briefing.refusalTo", { who: refusal.carried_from })}
              </span>
            </div>
          ))}
          {undrawn > 0 && (
            <div className={META} data-testid="briefing-refusals-undrawn">
              {t("thread.briefing.undrawn", { n: undrawn })}
            </div>
          )}
          {/* The claim the section may not make, said where the list is read rather than
              only a hundred lines down in the document. Tervin cannot know that the next
              agent will be stopped too: one of these gates is in front of whoever picks
              the work up, one is a different runtime's policy, and one named no gate at
              all. */}
          <div className={cn(META, "text-pretty")}>{t("thread.briefing.notPredictive")}</div>
        </div>
      )}

      {bundle.omissions.length > 0 && (
        <div className={cn(META, "text-pretty")} data-testid="briefing-omissions">
          {t("thread.briefing.omissions", { list: bundle.omissions.join("; ") })}
        </div>
      )}
    </div>
  );
}

/**
 * The Hand off buttons on screen, in the order they came. Two conversations can be side by side
 * (#1029) and the window has one packet, so the first of them draws it, and only that one.
 */
const useHandoffButtons = create<{ ids: string[] }>()(() => ({ ids: [] }));
/** The one last pressed, which gets the keyboard back. */
let pressedHandoff: HTMLElement | null = null;

function HandoffButton({ thread }: { thread: ThreadView }) {
  const me = useId();
  const draws = useHandoffButtons((all) => all.ids[0] === me);
  useLayoutEffect(() => {
    useHandoffButtons.setState(({ ids }) => ({ ids: [...ids, me] }));
    return () => useHandoffButtons.setState(({ ids }) => ({ ids: ids.filter((id) => id !== me) }));
  }, [me]);
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Shown on whichever Thread's panel is open, not only its source's: a window stored with
  // someone's edits must be on screen, so a second Hand off is behind its scrim instead of
  // silently replacing it.
  const mine = s.handoffWindow;
  // The last window this button showed, kept so the dialog can animate closed and hand the
  // keyboard back to this button instead of vanishing with its state.
  const shown = useRef<HandoffWindow | null>(mine);
  if (mine) shown.current = mine;

  return (
    <>
      <Button
        ref={button}
        variant="outline"
        size="sm"
        disabled={busy}
        title={t("thread.handoff.why")}
        onClick={() => {
          pressedHandoff = button.current;
          setBusy(true);
          // The window open when this was pressed. A prepare that resolves after a different
          // window has opened must not replace it and lose its edits.
          const before = useWorkspace.getState().handoffWindow?.handoff.snapshot_id ?? null;
          void api
            .threadHandoff(thread.id)
            // The packet opens in a window of its own, where every byte of it is read,
            // edited and sent to a chosen agent. It does not go through the composer: what
            // is sent is what the window shows, with nothing attached and nothing expanded.
            .then((handoff) => {
              const now = useWorkspace.getState().handoffWindow?.handoff.snapshot_id ?? null;
              if (now !== before) {
                s.pushNotice(t("handoff.prepareSuperseded", { title: thread.title }));
                return;
              }
              const builtWith = { ask: handoff.bundle.ask_of_next ?? "", leftOut: "" };
              s.setHandoffWindow({
                handoff,
                from: { id: thread.id, title: thread.title },
                text: handoff.prompt,
                ...builtWith,
                askOwn: false,
                builtWith,
                target: null,
                sending: false,
                problem: null,
              });
            })
            .catch((e) => s.pushNotice(describeError(e)))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? t("thread.handoff.preparing") : t("thread.handoff")}
      </Button>
      {draws && shown.current && (
        <HandoffModal
          window={mine ?? shown.current}
          open={mine !== null}
          returnFocusTo={pressedHandoff?.isConnected ? pressedHandoff : button.current}
        />
      )}
    </>
  );
}

/** The estimate's rule, the host's own: characters divided by four, rounded up. */
const tokensOf = (text: string) => Math.ceil([...text].length / 4);

/** The ceiling the host cuts a packet to, in estimated tokens. */
const PACKET_CEILING_TOKENS = 2_000;

const HANDOFF_FIELD =
  "block w-full rounded-md border border-input bg-transparent px-2.5 py-2 font-mono text-xs text-foreground outline-none select-text focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * The handoff window: the whole packet, the record beside it, and one press that sends it.
 *
 * The packet is named to the host by the id `thread_handoff` issued and nothing else; whether
 * it was edited is the host's measurement, and the receipt is the host's to write. The ask
 * and unfinished work must reach the box before the press because `threadHandoffSend` sends
 * exactly its contents, with nothing attached and no `@path` expanded.
 *
 * A failed send keeps the text exactly as edited. Whether the button stays live is the host's
 * answer, not this window's guess: a packet that may have gone, or has expired, is used up and
 * has to be prepared again, and the button says so rather than sending something new.
 */
function HandoffModal({
  window: win,
  open,
  returnFocusTo,
}: {
  window: HandoffWindow;
  open: boolean;
  returnFocusTo: HTMLElement | null;
}) {
  const s = useWorkspace();
  const { handoff, from, text, ask, askOwn, leftOut, builtWith, sending, problem } = win;
  const snapshot = handoff.snapshot_id;
  const edited = text !== handoff.prompt;
  const askBlank = !edited && ask.trim() === "";
  const needsRebuild = !edited && (ask !== builtWith.ask || leftOut !== builtWith.leftOut);
  // Nothing is running after a failure, and nothing asks again until a press or a changed field.
  const rebuildFailed = needsRebuild && problem?.rebuild === true;
  const packetBox = useRef<HTMLTextAreaElement>(null);

  // Every write goes to the window it came from and no other: an answer that arrives after
  // this window was replaced by a newer packet must not touch the newer one.
  const update = useCallback(
    (change: Partial<HandoffWindow>) => {
      const { handoffWindow: current, setHandoffWindow } = useWorkspace.getState();
      if (current?.handoff.snapshot_id === snapshot) setHandoffWindow({ ...current, ...change });
    },
    [snapshot],
  );

  useEffect(() => {
    if (!open || sending || askBlank || !needsRebuild || rebuildFailed) return;
    // Fields changed away and back match an older request too, and its failure must not be
    // said of the newer one still running.
    let superseded = false;
    const handle = setTimeout(() => {
      const lines = leftOut.split("\n").map((line) => line.trim()).filter(Boolean);
      // An answer is this request's only while nothing moved since it left: the fields are
      // still what it was asked with, no send began, the box is unedited, and no send has
      // used the packet up. Anything else would put a packet on screen nobody asked for.
      const stillAsked = () => {
        const current = useWorkspace.getState().handoffWindow;
        return (
          current?.handoff.snapshot_id === snapshot &&
          !current.sending &&
          current.text === current.handoff.prompt &&
          !current.problem?.packetGone &&
          current.leftOut === leftOut &&
          (!askOwn || current.ask === ask)
        );
      };
      void api
        // An ask nobody wrote is the host's to propose again from the Thread as it is now.
        .threadHandoff(from.id, askOwn ? ask : undefined, lines)
        .then((handoff) => {
          if (!stillAsked()) return;
          const built = askOwn ? ask : handoff.bundle.ask_of_next;
          update({
            handoff,
            text: handoff.prompt,
            ask: built,
            builtWith: { ask: built, leftOut },
            problem: null,
          });
        })
        .catch((e: unknown) => {
          if (superseded || !stillAsked()) return;
          update({ problem: { message: describeError(e), packetGone: false, rebuild: true } });
        });
    }, 300);
    return () => {
      superseded = true;
      clearTimeout(handle);
    };
  }, [
    open,
    sending,
    askBlank,
    needsRebuild,
    rebuildFailed,
    from.id,
    ask,
    askOwn,
    leftOut,
    snapshot,
    update,
  ]);

  const prepareAgain = () => {
    // The press takes its own button away, and the keyboard must stay in the window. The box
    // is where the answer lands, and a second Return there does nothing while it is locked.
    packetBox.current?.focus();
    update({ problem: null });
  };

  // Whether this is still the open window: false once it has been closed, or replaced by a
  // newer packet, including during the closing animation, when it is still drawn.
  const current = () =>
    open && useWorkspace.getState().handoffWindow?.handoff.snapshot_id === snapshot;
  const close = () => {
    // Allowed while a send is returning: a write to an agent has no deadline, and a window
    // that cannot be closed until one ends could be held open for good. The send carries on;
    // its answer arrives as a notice if the window is gone by then.
    if (current()) s.setHandoffWindow(null);
  };

  const profiles = s.agents?.profiles ?? [];
  // Running Threads that would take a prompt now, other than the one the packet came from.
  // `info` is the host's word that it holds the session, opened since a reload or not (#454).
  const running = Object.values(s.threads).filter(
    (thread) =>
      thread.id !== from.id &&
      thread.info?.accepts_input === true &&
      thread.info?.turn_active !== true,
  );
  const rows = [
    ...profiles.map((p) => ({
      id: `profile:${p.id}`,
      label: t("handoff.target.launch", { name: p.name }),
    })),
    ...running.map((thread) => ({
      id: `thread:${thread.id}`,
      label: t("handoff.target.thread", { title: thread.title }),
    })),
  ];
  // The choice is checked against what is on offer now, on every render: a Thread that has
  // stopped taking prompts since it was chosen is not a destination any more, and a send
  // must never address a row the list no longer shows.
  // A destination chosen and then gone (a Thread that stopped taking prompts) is cleared and
  // said, never silently swapped for another row: the packet must not go somewhere nobody
  // chose. With no choice made yet, the first row is the default.
  const chosenGone = win.target !== null && !rows.some((row) => row.id === win.target);
  const target = win.target === null ? (rows[0]?.id ?? null) : chosenGone ? null : win.target;
  const launching = target?.startsWith("profile:") ?? false;

  const tokens = tokensOf(text);
  const over = tokens - PACKET_CEILING_TOKENS;
  const prepared: PreparedHandoff = {
    fromThreadId: from.id,
    fromTitle: from.title,
    summary: handoff.summary,
    bundle: handoff.bundle,
    prompt: handoff.prompt,
  };

  const destination: api.HandoffTarget | null =
    target === null
      ? null
      : target.startsWith("profile:")
        ? {
            kind: "launch",
            profile_id: target.slice("profile:".length),
            cwd: null,
            model: null,
            effort: null,
            permission_mode: null,
            share_worktree: false,
          }
        : { kind: "thread", thread_id: target.slice("thread:".length) };

  const unmet = sending
    ? t("handoff.sending")
    : text.trim() === ""
      ? t("handoff.empty")
      : askBlank
        ? t("handoff.askBlank")
        : needsRebuild
          ? t(rebuildFailed ? "handoff.rebuildFailed" : "handoff.preparing")
          : problem?.packetGone
            ? t("handoff.usedUp")
            : chosenGone
              ? t("handoff.destinationGone")
              : destination === null
                ? t("handoff.noDestination")
                : null;

  const send = () => {
    // A window dismissed or replaced sends nothing, even while it is still animating out.
    if (destination === null || unmet !== null || !current()) return;
    const where = launching
      ? (profiles.find((p) => `profile:${p.id}` === target)?.name ?? t("handoff.newThread"))
      : (running.find((thread) => `thread:${thread.id}` === target)?.title ??
        t("handoff.thatThread"));
    update({ sending: true, problem: null, sendingTo: where });
    void api
      .threadHandoffSend(snapshot, text, destination)
      .then((sent) => {
        s.pushNotice(
          [
            sent.handed_over
              ? t(sent.edited ? "handoff.sent.edited" : "handoff.sent.unedited", { where })
              : t("handoff.sent.queued", { where }),
            sent.receipt_problem ?? "",
          ]
            .filter(Boolean)
            .join(" "),
        );
        update({ sending: false });
        if (useWorkspace.getState().handoffWindow?.handoff.snapshot_id === snapshot) {
          s.setHandoffWindow(null);
        }
      })
      .catch((e: unknown) => {
        const code = (e as { code?: string } | null)?.code ?? "";
        // Closed while the send was returning: the window is gone, so its answer is said
        // where every other answer is.
        if (useWorkspace.getState().handoffWindow?.handoff.snapshot_id !== snapshot) {
          s.pushNotice(describeError(e));
          return;
        }
        update({
          sending: false,
          problem: {
            message: describeError(e),
            // The host has said the packet is used up: it may have gone, it expired, or
            // its Thread was forgotten. A second press would send nothing it could stand
            // behind.
            packetGone:
              code === "handoff_possibly_sent" ||
              code === "handoff_expired" ||
              code === "handoff_forgotten",
          },
        });
      });
  };

  const primary = launching ? t("handoff.launch") : t("handoff.send");
  // The page carries one handoff window at a time, so one id for its unmet reason is enough.
  const unmetId = "handoff-unmet";
  const items: Record<string, string> = {};
  for (const row of rows) items[row.id] = row.label;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        // The keyboard goes back to Hand off, which is where it came from.
        finalFocus={() => returnFocusTo ?? true}
        className="flex max-h-[88vh] w-[680px] max-w-[92vw] flex-col gap-3 sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("handoff.title")}</DialogTitle>
          <p className={cn(META, CLIP)} title={from.title}>
            {from.title}
          </p>
        </DialogHeader>

        <div className="flex min-h-0 flex-col gap-3 overflow-auto">
          <PreparedBriefing prepared={prepared} draft={text} />
          {describeCarried(handoff.bundle) && (
            // What the old notice said once, kept for as long as the window is open:
            // somebody already tried this and was stopped, before this Thread.
            <div className={META} data-testid="handoff-carried">
              {describeCarried(handoff.bundle)}
            </div>
          )}
          {sending ? (
            // Locked while the send returns: the box says it is exactly what is sent, so
            // what is on screen must stay what went.
            <div className={META} data-testid="handoff-target">
              {t("handoff.sendingTo", { where: win.sendingTo ?? t("handoff.thatThread") })}
            </div>
          ) : (
            <label className={cn(META, "flex flex-col gap-1")} data-testid="handoff-target">
              {t("handoff.target")}
              <Select
                // Remounted when the rows change: Base UI's Select resets a value whose row
                // has gone back to the value it mounted with, which would swap a chosen
                // destination for another without anybody choosing it.
                key={rows.map((row) => row.id).join("\n")}
                value={target ?? ""}
                items={items}
                onValueChange={(choice) => {
                  if (typeof choice === "string") update({ target: choice });
                }}
              >
                <SelectTrigger aria-label={t("handoff.target")} className="w-full">
                  <SelectValue placeholder={t("handoff.noDestination")} />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  <SelectGroup>
                    <SelectLabel>{t("handoff.target")}</SelectLabel>
                    {rows.map((row) => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </label>
          )}
          <label className={cn(META, "flex flex-col gap-1")}>
            {t("handoff.ask")}
            <input
              data-testid="handoff-ask"
              className={HANDOFF_FIELD}
              value={ask}
              maxLength={400}
              readOnly={sending || edited}
              onChange={(e) =>
                update({
                  ask: e.target.value,
                  askOwn: true,
                  ...(problem?.rebuild && { problem: null }),
                })
              }
            />
          </label>
          <label className={cn(META, "flex flex-col gap-1")}>
            {t("handoff.leftOut")}
            <textarea
              data-testid="handoff-left-out"
              className={cn(HANDOFF_FIELD, "resize-y")}
              rows={3}
              value={leftOut}
              readOnly={sending || edited}
              onChange={(e) =>
                update({ leftOut: e.target.value, ...(problem?.rebuild && { problem: null }) })
              }
            />
          </label>
          {edited && <p className={META}>{t("handoff.lockedByEdit")}</p>}
          <textarea
            ref={packetBox}
            data-testid="handoff-text"
            className={cn(HANDOFF_FIELD, "resize-y")}
            aria-label={t("handoff.text")}
            spellCheck={false}
            rows={16}
            value={text}
            // Also while a change to the ask or the left-out lines is being built in: an edit
            // then would keep the change out of the packet while the field still showed it.
            readOnly={sending || needsRebuild}
            onChange={(e) => update({ text: e.target.value })}
          />
          <div className={META} data-testid="handoff-estimate">
            {handoff.cut.length > 0
              ? t("handoff.estimate.cut", { n: tokens, cuts: handoff.cut.join(", ") })
              : t("handoff.estimate", { n: tokens })}
          </div>
          {over > 0 && (
            <div className={META} data-testid="handoff-over">
              {t("handoff.over", { n: over })}
            </div>
          )}
          {sending && (
            <p className={META} role="status" data-testid="handoff-sending">
              {t("handoff.sendingNote")}
            </p>
          )}
          {problem && (
            <p className="text-xs text-destructive" role="alert" data-testid="handoff-problem">
              {problem.message}
            </p>
          )}
        </div>

        <DialogFooter className="items-center">
          {/* Why the press is refused, beside it and joined to it: a disabled control
              with its reason only in a tooltip is a silent no. */}
          {unmet !== null && (
            <p id={unmetId} className={cn(META, "sm:mr-auto")}>
              {unmet}
            </p>
          )}
          <Button variant="ghost" onClick={close}>
            {sending ? t("handoff.close") : t("handoff.cancel")}
          </Button>
          {rebuildFailed && (
            <Button variant="outline" onClick={prepareAgain}>
              {t("handoff.prepareAgain")}
            </Button>
          )}
          <Button onClick={send} disabled={unmet !== null} aria-describedby={unmet !== null ? unmetId : undefined}>
            {primary}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The user's own hooks, as they actually ran.
 *
 * Hooks are the most unseen part of a Claude Code setup — they run silently, and
 * a broken one degrades every session with no message anywhere. So a failure is
 * shown by default and named; the working ones collapse into a count, because "four
 * hooks ran fine" is reassurance, not information.
 *
 * Tervin's own gate is excluded: it reports itself in the timeline, and listing it
 * here would present Tervin's work as the user's configuration.
 */
/** Collapse identical hook failures, keeping first-seen order. */
function groupFailures(runs: api.HookRun[]): { run: api.HookRun; count: number }[] {
  const out: { run: api.HookRun; count: number }[] = [];
  for (const run of runs) {
    const existing = out.find(
      (g) =>
        g.run.name === run.name &&
        g.run.exit_code === run.exit_code &&
        g.run.message === run.message,
    );
    if (existing) existing.count += 1;
    else out.push({ run, count: 1 });
  }
  return out;
}

/**
 * The skills found where this Thread's host is documented to look, and how Tervin knows each
 * (spec 038, T016). Read on a press: a walk of the skill directories is not worth doing for
 * every Thread drawn. "Reported" is the host's own session report, which names a skill and no
 * folder, so two folders of one name are said to be two.
 */
function ThreadSkills({
  runtimeId,
  reported,
  cwd,
}: {
  runtimeId: string;
  reported: string[];
  cwd: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<api.SkillsView | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const toggle = () => {
    setOpen(!open);
    if (open || view) return;
    setUnread(null);
    api.skillsList().then(setView, (e) => setUnread(describeError(e)));
  };
  const body = (): ReactNode => {
    if (unread !== null) return t("thread.skills.unread", { reason: unread });
    if (view === null) return t("thread.skills.reading");
    if (!view.hosts.some((h) => h.runtime_id === runtimeId)) return t("thread.skills.unconfirmed");
    // The list is read in the open project; a Thread elsewhere (a worktree from its base) has
    // other project folders, so only the user's own are matched to it.
    const key = view.project_key;
    const inProject = cwd === null || cwd === key || cwd.startsWith(key.endsWith("/") ? key : `${key}/`);
    const byName = new Map<string, api.Skill[]>();
    const elsewhere = new Set<string>();
    for (const skill of view.discovered.skills) {
      if (!inProject && skill.scope === "project") continue;
      if (skill.read_by.includes(runtimeId)) byName.set(skill.name, [...(byName.get(skill.name) ?? []), skill]);
      else elsewhere.add(skill.name);
    }
    const rows: [string, string][] = [...byName].map(([name, found]) => {
      const dirs = [...new Set(found.map((s) => (s.scope === "user" ? `~/${s.dir}` : s.dir)))].join(", ");
      const said = !reported.includes(name)
        ? t("thread.skills.found", { dirs })
        : found.length > 1
          ? t("thread.skills.reportedMany", { n: found.length })
          : t("thread.skills.reported", { dirs });
      return [name, said];
    });
    for (const name of reported) if (!byName.has(name)) rows.push([name, t("thread.skills.reportedOnly")]);
    for (const name of elsewhere) if (!byName.has(name) && !reported.includes(name)) rows.push([name, t("thread.skills.elsewhere")]);
    const outside = inProject ? null : (
      <div key="outside">{t("thread.skills.outside", { project: view.project_root })}</div>
    );
    if (rows.length === 0) return [outside, t("thread.skills.none")];
    return [
      outside,
      ...rows.map(([name, said]) => (
        <div key={name} data-testid="thread-skill" className="flex min-w-0 gap-2">
          <span className="font-mono">{name}</span>
          <span className="min-w-0">{said}</span>
        </div>
      )),
    ];
  };
  return (
    <div className={cn(META, "mt-1 flex min-w-0 flex-col gap-0.5")} data-testid="thread-skills">
      <button
        type="button"
        data-testid="thread-skills-toggle"
        aria-expanded={open}
        className="self-start underline-offset-2 hover:underline"
        onClick={toggle}
      >
        {t("thread.skills.toggle")}
      </button>
      {open && body()}
    </div>
  );
}

function HookRuns({
  runs,
  events,
}: {
  runs: api.HookRun[];
  events: api.TervinHookEvent[];
}) {
  const theirs = runs.filter((r) => !r.is_tervin);
  if (theirs.length === 0 && events.length === 0) return null;

  const failed = theirs.filter((r) => r.exit_code !== 0 && r.exit_code !== 2);
  const blocked = theirs.filter((r) => r.exit_code === 2);
  const fine = theirs.length - failed.length - blocked.length;

  return (
    <div className={cn(META, "mt-1 flex min-w-0 flex-col gap-0.5")}>
      {/* Tervin's own registrations, one per event this launch registered. "fired" is
          the server's fired set and nothing else: a Tervin run that answered with silence
          carries no marker among the runs below, so reading them would draw an event Tervin
          was consulted on as one it never was. */}
      {events.length > 0 && <div>{t("thread.hook.events")}</div>}
      {/* Side by side: one line each took 110px from the timeline above, at 900px high all
          but one of its lines. */}
      {events.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-0.5">
        {events.map((e) => (
          <div key={e.event} className="flex min-w-0 items-center gap-2" data-testid="thread-hook-event">
            <span className="font-mono">{e.event}</span>
            <span className={e.fired ? "text-foreground" : undefined}>
              {t(e.fired ? "thread.hook.event.fired" : "thread.hook.event.registered")}
            </span>
          </div>
        ))}
      </div>}
      {/* Grouped, not listed. One broken hook fires per tool call, so an hour of
          work produced 59 byte-identical lines and a panel nobody could read. The
          same reasoning the working hooks already got: the count is the
          information, the repetition is not. Grouped by name, exit code and
          message so two genuinely different failures never merge. */}
      {groupFailures(failed).map(({ run, count }) => (
        <div
          key={`${run.name}-${run.exit_code}-${run.message ?? ""}`}
          className="flex min-w-0 items-center gap-2"
        >
          <CircleAlert aria-hidden className="size-3.5 shrink-0 text-foreground" />
          <span className="font-mono">{run.name}</span>
          <span className={cn(CLIP, "flex-1 text-foreground")} title={run.message ?? undefined}>
            {run.message
              ? t("thread.hook.failedWith", { code: run.exit_code, message: run.message })
              : t("thread.hook.failed", { code: run.exit_code })}
          </span>
          {count > 1 && (
            <Badge variant="outline" className="tabular-nums" title={t("thread.hook.times", { n: count })}>
              ×{count}
            </Badge>
          )}
        </div>
      ))}
      {(fine > 0 || blocked.length > 0) && (
        <div>
          {fine > 0 && t("thread.hook.ran", { n: fine })}
          {fine > 0 && blocked.length > 0 && " · "}
          {blocked.length > 0 && t("thread.hook.blocked", { n: blocked.length })}
        </div>
      )}
    </div>
  );
}

/**
 * How many named diagnostic rows the strip will draw.
 *
 * Four. The hook rows above are unbounded and get away with it because they group by
 * name and exit code, and a machine has a handful of hooks; a runtime's stderr is
 * arbitrary text and groups down to nothing. This strip sits directly above the
 * composer, so an agent whose runtime warns once per tool call would otherwise push the
 * prompt box off the bottom of the panel. What is not drawn is counted rather than
 * dropped — an audit that ends in a silent truncation is the failure it was written to
 * find.
 */
const MAX_DIAGNOSTIC_ROWS = 4;

/** Collapse repeats of the same diagnostic, keeping first-seen order. */
function groupDiagnostics(
  diagnostics: api.ThreadInfo["diagnostics"],
): { entry: api.ThreadInfo["diagnostics"][number]; count: number }[] {
  const out: { entry: api.ThreadInfo["diagnostics"][number]; count: number }[] = [];
  for (const entry of diagnostics) {
    const existing = out.find(
      (g) => g.entry.severity === entry.severity && g.entry.message === entry.message,
    );
    if (existing) existing.count += 1;
    else out.push({ entry, count: 1 });
  }
  return out;
}

/**
 * The runtime's own account of what is wrong with it.
 *
 * Not the user's code and not the agent's answer. This is what the adapter recorded
 * about the process it is talking to: its stderr, a protocol line too large to keep,
 * the notes from installing Tervin's gate into a Claude session, and Codex's count of
 * lines this build could not recognise. Every adapter fills it and, until this sweep,
 * nothing rendered it — so a runtime failing loudly on stderr produced a Thread that
 * looked idle.
 *
 * Errors and warnings are named. `info` is not: every adapter puts a runtime's
 * ordinary chatter there — Codex forwards its whole stderr, which is a tracing log —
 * so drawing each would bury the two severities that mean something under a log. They
 * become one counted line with the newest as its tooltip, which says the output exists
 * without claiming any of it is a problem.
 */
function RuntimeDiagnostics({
  diagnostics,
}: {
  diagnostics: api.ThreadInfo["diagnostics"];
}) {
  if (diagnostics.length === 0) return null;

  const loud = groupDiagnostics(
    diagnostics.filter((d) => d.severity === "error" || d.severity === "warning"),
  );
  const quiet = diagnostics.filter((d) => d.severity !== "error" && d.severity !== "warning");
  const shown = loud.slice(0, MAX_DIAGNOSTIC_ROWS);
  const undrawn = loud.length - shown.length;

  return (
    <div className={cn(META, "mt-1 flex min-w-0 flex-col gap-0.5")} data-testid="thread-diagnostics">
      {shown.map(({ entry, count }) => (
        <div
          key={`${entry.severity}-${entry.message}`}
          className="flex min-w-0 items-center gap-2"
          data-testid="thread-diagnostic"
        >
          {/* Which of the two this is, said rather than only coloured: a shape each,
              named for a listener. The message beside it is the runtime's own line and
              does not reliably contain the word. */}
          <span role="img" aria-label={entry.severity} className="inline-flex shrink-0">
            {entry.severity === "error" ? (
              <X aria-hidden className="size-3.5 text-destructive" />
            ) : (
              <CircleAlert aria-hidden className="size-3.5 text-foreground" />
            )}
          </span>
          <span
            className={cn(CLIP, "flex-1", entry.severity === "error" ? "text-destructive" : "text-foreground")}
            // The whole line and when it arrived. A runtime's stderr is routinely
            // longer than this column, and the part that names the file is usually
            // the part the truncation takes.
            title={`${new Date(entry.at).toLocaleTimeString()} · ${entry.message}`}
          >
            {entry.message}
          </span>
          {count > 1 && (
            <Badge variant="outline" className="tabular-nums" title={t("thread.hook.times", { n: count })}>
              ×{count}
            </Badge>
          )}
        </div>
      ))}
      {undrawn > 0 && (
        <div className="text-foreground" data-testid="thread-diagnostics-undrawn">
          {t("thread.diagnostics.undrawn", { n: undrawn })}
        </div>
      )}
      {quiet.length > 0 && (
        <div
          data-testid="thread-diagnostics-quiet"
          // The newest, because that is the one a reader has come here about.
          title={quiet[quiet.length - 1]!.message}
        >
          {t("thread.diagnostics.quiet", { n: quiet.length })}
        </div>
      )}
    </div>
  );
}

function CapabilityStrip({ caps }: { caps: api.Capabilities }) {
  const entries: [string, api.CapabilityLevel][] = [
    [t("threadPanel.plan"), caps.plan_mode],
    [t("threadPanel.resume"), caps.resume],
    [t("threadPanel.tools"), caps.tool_events],
    [t("threadPanel.edits"), caps.file_edits],
    [t("threadPanel.gate"), caps.native_permission_bridge],
    ["MCP", caps.mcp],
    [t("threadPanel.cost"), caps.cost_reporting],
  ];
  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
      {entries.map(([label, level]) => {
        const note = "note" in level ? level.note : "reason" in level ? level.reason : undefined;
        const usable = level.level === "supported" || level.level === "partial";
        return (
          <Badge
            key={label}
            variant="outline"
            className={cn(
              level.level === "supported" && "border-primary text-primary",
              !usable && "opacity-50",
              level.level === "unsupported" && "line-through",
            )}
            // The level is encoded entirely in presentation — the primary ink for
            // supported, half opacity for unknown, a strike-through for unsupported, an
            // asterisk for partial — so without a name a screen reader hears seven
            // capability words and no levels. `role="img"` is what makes `aria-label`
            // count on a span; `title` stays for the pointer.
            role="img"
            aria-label={
              note
                ? t("thread.capability.labelNote", { name: label, level: level.level, note })
                : t("thread.capability.label", { name: label, level: level.level })
            }
            title={note ?? t("thread.capability.label", { name: label, level: level.level })}
          >
            {label}
            {level.level === "partial" && "*"}
          </Badge>
        );
      })}
    </div>
  );
}

/**
 * Two consecutive events are "the same" when a reader would learn nothing from the
 * second. Deliberately compares the rendered summary rather than the payload: an id
 * and a timestamp always differ, and it is the shown line that becomes noise.
 */
function sameEvent(a: api.TervinEvent, b: api.TervinEvent): boolean {
  // Two of the agent's Proofmesh calls differ in what they answered, which the summary does not say (#344).
  const answered = (e: api.TervinEvent) => (e.payload as { output_summary?: unknown }).output_summary;
  return a.payload.type === b.payload.type && a.summary === b.summary && answered(a) === answered(b);
}

/**
 * The timeline row's two fixed columns, the gap between them, and the indent a detail
 * line takes to sit under the summary. All in pixels.
 *
 * Neither column clips: the spans have no `overflow`, so a string wider than its
 * column paints across the one beside it rather than ending in an ellipsis. Both
 * numbers are therefore measurements of the interface face rather than round numbers,
 * and `design/columns.test.ts` takes them off the shipped `woff2` — the clock against
 * six of the widest digit, and the kind against every name in the event vocabulary.
 *
 * `KIND_COLUMN` was 108 and had been since the app rendered in `system-ui`. Under the
 * IBM Plex Sans that is now actually bundled, `permission.requested` measures 112.96px
 * at 11.5px, so the most common event in a gated Thread was painting five pixels of
 * itself across its own summary. Phase 7 set the row in Inter at 12px (`text-xs`), where
 * it measures 123.15px, so the column is 126: that with three pixels of clearance.
 *
 * `ROW_GAP` is `--sp-2` copied into TypeScript because the indent is arithmetic and
 * the gap is CSS; the copy is checked against `base.css` rather than trusted. And
 * `DETAIL_INDENT` is that arithmetic instead of the 172 it used to be written as: a
 * literal sum cannot follow a column that moves, and the detail line landing in the
 * middle of a word is not the kind of thing anybody notices in a diff.
 */
const TIME_COLUMN = 54;
const KIND_COLUMN = 126;
const ROW_GAP = 6;
const DETAIL_INDENT = TIME_COLUMN + KIND_COLUMN + ROW_GAP * 2;

/**
 * The tool a call to Proofmesh's own server named, under the names the runtimes report it
 * (#344): Claude Code's `mcp__<server>__<tool>`, which an ACP agent's name is read as too, and
 * Codex's `<server>/<tool>`. The server is the one Tervin offers a launch, or Claude Code's
 * Proofmesh plugin; another server's tool of the same name is not Proofmesh's.
 */
function proofmeshTool(name: string | undefined): string | null {
  return /^(?:mcp__(?:proofmesh|plugin_proofmesh_proofmesh)__|(?:proofmesh|plugin_proofmesh_proofmesh)\/)([a-z_]+)$/.exec(name ?? "")?.[1] ?? null;
}

/**
 * The verdict of a claim the agent checked with Proofmesh's `verify_claim` (#344), as the runtime
 * read it from the answer's structured data. Never read from what the agent wrote.
 */
function claimVerdict(event: api.TervinEvent): string | null {
  if (event.payload.type !== "tool.completed") return null;
  const { tool_name, output_summary, is_error } = event.payload as {
    tool_name?: string;
    output_summary?: string;
    is_error?: boolean;
  };
  if (is_error !== false || proofmeshTool(tool_name) !== "verify_claim") return null;
  return /^Proofmesh verdict: (supported|refuted|inconclusive|invalid)$/.exec(output_summary ?? "")?.[1] ?? null;
}

/** The id of a verification recipe the agent prepared with Proofmesh (#344), read as the runtime wrote it. */
function recipeId(event: api.TervinEvent): string | null {
  if (event.payload.type !== "tool.completed") return null;
  const { tool_name, output_summary, is_error } = event.payload as {
    tool_name?: string;
    output_summary?: string;
    is_error?: boolean;
  };
  if (is_error !== false || proofmeshTool(tool_name) !== "prepare_verification") return null;
  return /^Proofmesh verification recipe: (vr_[A-Za-z0-9]{1,64})$/.exec(output_summary ?? "")?.[1] ?? null;
}

function TimelineRow({
  event,
  repeated = 1,
  receipt,
}: {
  event: api.TervinEvent;
  repeated?: number;
  /** For a prompt a `handoff.received` names: whether the packet was edited before it went. */
  receipt?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const kind = event.payload.type;
  const risk = (event.payload as { risk?: api.RiskAssessment }).risk;

  // Two payloads are readable without being asked for. Everything else stays collapsed.
  //
  // A failure reason, because it is where the runtime says what to do next and a
  // summary line cannot hold it. And what was attached to a prompt, because the summary
  // counts the attachments — "Attached 1 item(s)" — without naming any of them, and a
  // count is not an answer to "what did this send". Spec 07.4 requires the Thread to
  // show what was attached, and it is a Thread a *trigger* started that makes this
  // load-bearing: nobody typed that prompt, so this row is the only place the person
  // whose machine it left can read what went with it.
  const failure =
    kind === "thread.failed"
      ? ((event.payload as { reason?: string }).reason ?? "")
      : "";
  const detail =
    kind === "context.attached"
      ? // `Attachment::describe` for each, joined by the normaliser: `block: cargo test`,
        // `file: src/main.rs`. Never the content, which is what the attachment is.
        ((event.payload as { description?: string }).description ?? "")
      : failure.includes("\n")
        ? failure.slice(failure.indexOf("\n")).trim()
        : "";

  // What makes this row louder than the ones around it, if anything. Read from the
  // payload and never from the sentence — `../lib/severity` says why, and says what
  // that costs.
  const severity = severityOf(event);
  const verdict = claimVerdict(event);
  const recipe = recipeId(event);

  return (
    <div
      data-testid="thread-event"
      className={EVENT_ROW}
      // The event's own name, so a scenario can assert that a particular kind of
      // row exists rather than that some row happens to contain a string.
      data-event-kind={kind}
      // Three rows in a Thread are worth a colour and the rest are not. Written as an
      // attribute as well as a border because colour cannot be the only carrier: a
      // reader without it, and a test that would otherwise have to sample a pixel, both
      // need the word. Absent on an ordinary row rather than set to "none", so
      // "distinguishable from an informational row" is a query and not a comparison.
      data-severity={severity ?? undefined}
      // The one thing the rule cannot carry: the marker's colour changes per row.
      // Severity wins where there is one — a refusal drawn in the accent its `command`
      // prefix would otherwise earn is the finding this answers — and the kind's own
      // structural colour is what every other row keeps. Its width, its padding and the
      // gap to the next row are `EVENT_ROW`'s, and the inspector's activity card writes
      // the same classes.
      style={{ borderLeftColor: severity ? SEVERITY_TONE[severity] : borderForKind(kind) }}
    >
      <div className="flex min-w-0 items-start gap-1.5">
        <span className={cn(META, "flex-none tabular-nums")} style={{ width: TIME_COLUMN }}>
          {new Date(event.ts).toLocaleTimeString([], { hour12: false })}
        </span>
        <span className={cn(META, "flex-none")} style={{ width: KIND_COLUMN }} title={kind}>
          {kind}
        </span>
        {severity && (
          // The word, beside the kind. A refusal that reads "Refused" is legible on a
          // monochrome screen, to a reader who cannot separate red from grey, and in a
          // screenshot — none of which a border colour manages on its own.
          <span
            className="flex-none text-xs font-semibold"
            data-testid="thread-event-severity"
            style={{ color: SEVERITY_TONE[severity] }}
          >
            {severityLabel(severity)}
          </span>
        )}
        <span className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere] select-text"><CoveredText text={event.summary} /></span>
        {verdict && (
          <Badge variant="outline" data-testid="thread-event-claim">
            {t("thread.event.claim", { verdict })}
          </Badge>
        )}
        {receipt !== undefined && (
          // Where the text came from and that it went; never that the agent read it.
          <span className={cn(META, "flex-none")} data-testid="thread-event-receipt">
            {t(receipt ? "thread.event.receipt.edited" : "thread.event.receipt.unedited")}
          </span>
        )}
        {repeated > 1 && (
          <Badge variant="outline" className="tabular-nums" title={t("thread.event.repeated", { n: repeated })}>
            ×{repeated}
          </Badge>
        )}
        {risk && risk.level !== "low" && (
          <Badge
            variant="outline"
            render={<button type="button" />}
            className={cn("cursor-pointer", risk.level === "critical" && "text-destructive")}
            onClick={() => setOpen((v) => !v)}
            title={t("thread.event.risk.why")}
          >
            <CircleAlert aria-hidden />
            {risk.level}
            {!risk.enforceable && " · observed"}
          </Badge>
        )}
      </div>

      {detail && (
        <div className={cn(META, "mt-1 whitespace-pre-wrap text-pretty select-text")} style={{ paddingLeft: DETAIL_INDENT }}>
          {detail}
        </div>
      )}

      {open && risk && (
        <div className={cn(META, "mt-1 select-text")} style={{ paddingLeft: DETAIL_INDENT }}>
          {risk.reasons.map((r) => (
            <div key={r} className="text-foreground">· {r}</div>
          ))}
          {risk.side_effects.map((r) => (
            <div key={r}>→ {r}</div>
          ))}
          {!risk.enforceable && (
            <div className="flex items-center gap-1 text-foreground">
              <Eye aria-hidden className="size-3.5 shrink-0" />
              {t("thread.event.observed")}
            </div>
          )}
        </div>
      )}

      {recipe && (
        <div className="mt-1" style={{ paddingLeft: DETAIL_INDENT }}>
          <VerificationRecipe id={recipe} />
        </div>
      )}
    </div>
  );
}

/**
 * What a pane session offers instead of a composer.
 *
 * Tervin has no channel to a process it did not spawn: it cannot send a prompt,
 * answer a permission request, or cancel a turn. A disabled text box would be worse
 * than none — it reads as "not working yet" rather than "type it in the pane".
 *
 * So this says plainly what Tervin is doing, what it is not, and where to type — and,
 * because the last of those is *go and type over there*, it is also where the route to
 * the pane belongs.
 *
 * **That route was drawn from the wrong id and so was never drawn at all.** It walked the
 * tab trees looking for `thread.paneId`, which is the id `pty_spawn` generated for the
 * session; the trees hold the ids `makePane` generated in this window. The two never
 * match, `tab` was always undefined, and the button existed in the source and on no
 * screen. `windowPaneId` is the translated one — see the store — and it is null for a
 * Thread whose pane this window does not hold, which is when the button is correctly
 * absent: the existing rule, that a control jumping nowhere is worse than no control, is
 * unchanged and is now decided on a fact rather than on a mismatch.
 */
/**
 * A followed SCF run (spec 042): read from SCF's stream, and SCF's to steer. No composer, no
 * stop of the run and no approval: the one control is to stop following, which leaves the
 * run in SCF untouched.
 */
function ScfNotice({ threadId }: { threadId: string }) {
  const [stopped, setStopped] = useState(false);
  return (
    <div className="flex-none border-t bg-card p-3" data-testid="scf-notice">
      <div className="flex min-w-0 items-baseline gap-2">
        <Badge variant="outline">
          <Eye aria-hidden />
          {t("thread.observed.chip")}
        </Badge>
        <span className={cn(META, "min-w-0 flex-1 text-pretty")}>{t("scf.steer")}</span>
        {!stopped && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => void api.scfUnfollow(threadId).then(() => setStopped(true), () => setStopped(true))}
          >
            {t("scf.unfollow")}
          </Button>
        )}
      </div>
    </div>
  );
}

function ObservedNotice({ thread, agent }: { thread: ThreadView; agent: string }) {
  const s = useWorkspace();
  const paneId = thread.windowPaneId ?? null;
  // Panes live in a split tree per tab, so finding the owner means walking it. Asked
  // here as well as in `revealThreadPane` because this is the question of whether to
  // *offer* the crossing, and the store's is whether to perform it.
  const tab = paneId
    ? s.tabs.find((candidate) => candidate.root && containsPane(candidate.root, paneId))
    : undefined;

  return (
    <div className="flex-none border-t bg-card p-3">
      <div className="flex min-w-0 items-baseline gap-2">
        <Badge variant="outline" title={t("thread.observed.chip.why")}>
          <Eye aria-hidden />
          {t("thread.observed.chip")}
        </Badge>
        {/* Three claims and no fourth: what Tervin does here, what it cannot do, and
            where to type. The aside naming what "recording" covers — prompts, replies and
            file changes, and that they are searchable — was the sentence that made this a
            paragraph, and it is a positive claim rather than a refusal, so cutting it
            cannot make Tervin look more capable than it is. The refusal itself is
            untouched: a session Tervin did not start is one it cannot send to or answer
            for, and that is the reason there is no composer under this. */}
        <span className={cn(META, "min-w-0 flex-1 text-pretty")}>
          {t("thread.observed.line", { agent })}
        </span>
      </div>
      {tab && (
        <div className="mt-2 flex items-center gap-2">
          <Button
            variant="outline"
            size="xs"
            data-testid="observed-show-pane"
            // One call rather than the three this used to make, and the difference is
            // more than tidiness: the three were a tab change, a focus change and a
            // surface change in three renders, and none of them recorded where the
            // reader had been. The crossing is now one update and it leaves a way back
            // on the rail it lands on.
            onClick={() => s.revealThreadPane(thread.id)}
            title={t("thread.observed.show.why")}
          >
            {t("thread.observed.show")}
          </Button>
        </div>
      )}
    </div>
  );
}
