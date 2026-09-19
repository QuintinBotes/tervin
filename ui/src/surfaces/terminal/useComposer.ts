/**
 * The composer's one hook: where the next send goes, and what the button then says.
 *
 * Everything `ThreadPanel`'s composer decided is decided here, so `Composer.tsx` is JSX
 * and nothing else. Three of those decisions are load-bearing rather than cosmetic.
 *
 * **The route never moves by itself.** Two values and no third, and nothing reads the text
 * to choose between them: `docs/UNIVERSAL-INPUT.md` is the decision this implements, and an
 * `auto` arm would be the merged box it argues against, where a guess about intent either
 * executes prose or ships a command line to an agent.
 *
 * **The terminal route fills and never runs.** `writeToPane` is the one door every picker
 * submits through and nothing here appends a carriage return: the Return is the user's,
 * pressed at a prompt where the line can be read. `lib/steprunner.ts` is the single
 * exception in `ui/src`, and its consent is given over a sequence listed in full first.
 *
 * **A label is a claim about what the press does.** "Type" on the terminal route, because
 * "Send" would name a wire this route deliberately stays off; "Hold" where Tervin is
 * keeping the prompt back rather than the runtime taking it; "Stop" only where the runtime
 * declared it can be interrupted, and a disabled Send with the runtime's own reason where
 * it did not.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import {
  describeError,
  NEW_THREAD_DRAFT,
  useWorkspace,
} from "../../lib/store";
import { registerFileDropTarget, shellLineForPaths } from "../../lib/filedrop";
import { isSubmit } from "../../lib/editing";
import { deckGroup } from "../../lib/threadstate";
import { t } from "../../lib/strings";
import { writeToPane } from "../../components/TerminalPane";
import { profileRows, shadowedProfileNote } from "../../lib/profiles";
import type { SelectGroup } from "../../design/glow/Select";

/**
 * Where the composer's next send goes.
 *
 * Re-declared here rather than imported from `ThreadPanel`, because this is the surface
 * that owns the route now and the old panel is on its way out. The union is the same two
 * members and the reason for having no third is on the docblock above.
 */
export type ComposerRoute = "agent" | "terminal";

/**
 * How each gate is named where a refusal is drawn.
 *
 * The same words `handoff.rs` writes into the briefing itself, which is the point of the
 * table: a strip saying "denied by the runtime" over a briefing saying "refused by the
 * runtime that was working on it" would be two vocabularies for one fact.
 * `RefusedBy::phrase` is the original and a test reads it out of the Rust.
 *
 * `unattributed` has no phrase over there, because it exists for a line that matched
 * neither, so this one is written here alone and says the absence rather than picking a
 * gate. Guessing would put Tervin's name on another runtime's decision, or the reverse.
 */
export const REFUSED_BY: Record<api.RefusedBy, string> = {
  tervin_rules: t("thread.refusedBy.rules"),
  runtime: t("thread.refusedBy.runtime"),
  unattributed: t("thread.refusedBy.unattributed"),
};

/**
 * Shorten a path for a line that has no room for it, without losing what identifies it.
 *
 * The home directory becomes a tilde, and a long path keeps its last few segments rather
 * than its first: cut from the left, every path on the machine shares the same opening.
 * The tail is what tells you which directory this is, and the element carries the whole
 * path in its tooltip so nothing is actually hidden.
 */
export function abbreviatePath(path: string): string {
  const home = /^\/Users\/[^/]+/.exec(path) ?? /^\/home\/[^/]+/.exec(path);
  const short = home ? `~${path.slice(home[0].length)}` : path;
  if (short.length <= 44) return short;

  const parts = short.split("/").filter(Boolean);
  const tail = parts.slice(-3).join("/");
  return `…/${tail}`;
}

/** What became of the worktree when a Thread ended, in one sentence a reader can act on. */
export function describeOutcome(outcome: api.WorktreeOutcome): string {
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
 * What one staged attachment is, in the words the chip carries.
 *
 * The same table `ThreadPanel` draws, because it is the same staging area read twice: a
 * second vocabulary for one list would let the two disagree about what is about to leave
 * the machine. It goes with the panel when the panel goes.
 */
export function describeAttachment(attachment: Record<string, unknown>): string {
  const kind = String(attachment.kind ?? "context");
  if (kind === "file" || kind === "diff") return String(attachment.path ?? kind);
  if (kind === "selection") {
    const text = String(attachment.text ?? "");
    return t("thread.attachment.selection", { n: text.length });
  }
  if (kind === "block")
    return t("thread.attachment.block", { command: String(attachment.command ?? "") });
  return kind;
}

/**
 * A launch picker's tooltip: the chosen option's own note, plus who it applies to.
 *
 * Both halves are the adapter's or the product's rather than this file's, and either can
 * be absent: an option with no note beside a Thread that is not running has nothing to
 * say, and the picker then carries the question it answers instead of an empty string.
 */
export function describe(
  choices: readonly api.LaunchChoice[],
  value: string,
  scope: string,
): string | undefined {
  const note = choices.find((choice) => choice.value === value)?.note;
  return `${note ?? ""}${note ? " " : ""}${scope}`.trim() || undefined;
}

/**
 * The sentence above Send: which directory the prompt about to be sent is aimed at.
 *
 * Deliberately not `abbreviatePath`, and that is the whole point of it being its own
 * function rather than the header being trusted. The abbreviation is right for a header
 * and wrong for a check: a tilde hides which machine account this is, and eliding to the
 * last segments draws two sibling checkouts as lines that differ in the middle of a path
 * nobody is reading closely. A directory offered as evidence is offered in full.
 *
 * Four sentences because there are four different things to say, and the two absences are
 * said rather than skipped. A runtime that has reported no directory is not the same as a
 * project root Tervin has not read yet, and a guard that goes blank in exactly the states
 * where something is unknown is not a guard.
 *
 * What it does not claim is whether the edits will be isolated. Saying "in its own
 * worktree" before the Thread starts would be a capability upgraded on a tick box.
 */
export function sendDestination(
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
  // back to its own project root, so the honest line names that fallback rather than going
  // quiet in the one moment before a Thread is started from nothing.
  if (!nextCwd) return t("thread.destination.projectRoot");
  return shareWorktree
    ? t("thread.destination.shared", { cwd: nextCwd })
    : t("thread.destination.own", { cwd: nextCwd });
}

/**
 * How tall the composer starts, in lines.
 *
 * Three is the floor and twenty-four is the ceiling, because the well above it is the
 * thing a reader is trying to see. Counted rather than measured with a `scrollHeight`
 * dance, which needs a layout pass per keystroke: a wrapped line is undercounted, which
 * errs toward a box slightly too short.
 *
 * **The floor was six and the argument for it was that a task worth giving an agent is
 * rarely one line.** That is still true and is why this is three rather than one: the
 * design's own composer, `Tervin.dc.html` line 258, is a single-line `<input>` in a 44px
 * row, and the whole of what the mockup puts under the well is 64px against the 180-odd
 * this opened at. What the six bought was room for a paragraph *before* it was typed; the
 * box grows on every newline, it is `resize: vertical`, and a reader who is about to write
 * a paragraph is looking at the box rather than at the well. What it cost was the second
 * largest thing on the Terminal surface being empty.
 */
export function composerRows(prompt: string): number {
  return Math.min(24, Math.max(3, prompt.split("\n").length + 1));
}

export function useComposer() {
  const s = useWorkspace();
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const threadId = thread?.id ?? null;
  /**
   * The composer's text, kept in the store rather than in this hook.
   *
   * **Because it is keyed per Thread**, and not because the box unmounts. It does not: the
   * composer sits in the Terminal surface's centre column, which is unconditional, and the
   * surface itself is never unmounted. What the store buys is that selecting another agent
   * shows that agent's draft and leaves this one where it was, and that a briefing prepared
   * on another surface has somewhere to land. The unmount argument was the panel's, where
   * the whole composer went with the Agents surface, and it stopped being true when the box
   * moved under the well.
   */
  const prompt = s.composerDrafts[threadId ?? NEW_THREAD_DRAFT] ?? "";
  // Read out of `s` here rather than called as `s.setComposerDraft(...)` inside the
  // callback below: a call through the member expression reads as using the whole
  // store object for its receiver, which would rebuild this callback on every store
  // write instead of only on the action and the Thread's identity.
  const { setComposerDraft } = s;
  const setPrompt = useCallback(
    (text: string) => setComposerDraft(threadId, text),
    [setComposerDraft, threadId],
  );

  const [busy, setBusy] = useState(false);
  /**
   * Where the next send goes: the user's own setting, and nothing else's.
   *
   * Hook state and never persisted, because a route remembered across restarts is a claim
   * about intent the user stated some other day.
   *
   * **What that guarantees, exactly: the route is Agent at launch, and not again while the
   * window is open.** The composer is in the surface's unconditional centre column, so
   * collapsing the Threads column does not rebuild it, and the Terminal surface is never
   * unmounted, so nothing else does either. The panel this moved from was rebuilt every
   * time the reader came back to the Agents surface, and that reset is gone. The cost is
   * real and is worth naming rather than discovering: a route switched to Terminal an hour
   * ago still holds, so a submit chord fired from muscle memory sends where the reader last
   * chose rather than where they usually go. What stands against that is that the pair is
   * on screen with the box at all times and the button's own label says the destination,
   * which is the safeguard `docs/UNIVERSAL-INPUT.md` argues for and the one this composition
   * strengthens: the box and the pane it fills are now on the same screen.
   */
  const [route, setRoute] = useState<ComposerRoute>("agent");
  /**
   * Whether the next Thread edits the project's tree instead of a worktree of its own.
   *
   * It resets, which is the intent: sharing costs the isolation that lets two agents work
   * at once, so it is answered per Thread rather than inherited by every Thread after it.
   */
  const [shareWorktree, setShareWorktree] = useState(false);

  const [pathQuery, setPathQuery] = useState<{ at: number; query: string } | null>(null);
  const [pathSelected, setPathSelected] = useState(0);
  const [pathCount, setPathCount] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const focusedCwd = useWorkspace((st) => {
    const tab = st.tabs.find((candidate) => candidate.id === st.activeTabId);
    const paneId = tab?.activePaneId;
    return paneId ? (st.panes[paneId]?.cwd ?? null) : null;
  });

  /**
   * Re-evaluate whether the caret sits inside an `@path` reference.
   *
   * Only on the agent route. The at sign is the composer's attachment vocabulary and a
   * fill sends every byte as written, so a picker offering to complete a path into a
   * shell line would be offering to write a literal at sign in front of a path the shell
   * then cannot find.
   */
  const syncPathQuery = useCallback(
    (value: string, cursor: number) => {
      setPathQuery(route === "agent" ? api.atPathQuery(value, cursor) : null);
      setPathSelected(0);
    },
    [route],
  );

  /**
   * The one thing that moves the route: the user's own press, or their chord.
   *
   * The picker closes with the switch because its offer is agent vocabulary, and an open
   * one would complete into the wrong world.
   */
  const chooseRoute = useCallback((next: ComposerRoute) => {
    setRoute(next);
    setPathQuery(null);
  }, []);

  /**
   * A file dropped on the composer writes its path into the draft and sends nothing.
   *
   * Registered against the element rather than written as React drag props, because with
   * `dragDropEnabled` the page receives no drag events at all: the paths come from the
   * operating system, and `main.tsx` asks the registry which element the pointer was over.
   */
  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    return registerFileDropTarget(field, (paths) => {
      // Quoted on the terminal route, because that draft becomes a shell line and a path
      // holding a space written bare there is two arguments. Bare on the agent route,
      // because that draft is prose a runtime reads.
      const insert = route === "terminal" ? shellLineForPaths(paths) : paths.join(" ");
      const current = field.value;
      const at = field.selectionStart ?? current.length;
      const through = field.selectionEnd ?? at;
      const before = current.slice(0, at);
      const after = current.slice(through);
      const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
      const next = `${before}${lead}${insert} ${after}`;
      const cursor = before.length + lead.length + insert.length + 1;
      setPrompt(next);
      syncPathQuery(next, cursor);
      requestAnimationFrame(() => {
        field.focus();
        field.setSelectionRange(cursor, cursor);
      });
    });
  }, [route, setPrompt, syncPathQuery]);

  /** Replace the at-sign span with the chosen path. */
  const acceptPath = useCallback(
    (path: string) => {
      if (!pathQuery) return;
      const input = inputRef.current;
      const cursor = input?.selectionStart ?? prompt.length;
      const next = `${prompt.slice(0, pathQuery.at)}@${path} ${prompt.slice(cursor)}`;
      setPrompt(next);
      setPathQuery(null);
      const caret = pathQuery.at + path.length + 2;
      requestAnimationFrame(() => {
        input?.focus();
        input?.setSelectionRange(caret, caret);
      });
    },
    [pathQuery, prompt, setPrompt],
  );

  const profiles = useMemo(() => s.agents?.profiles ?? [], [s.agents]);
  const profile = profiles.find((p) => p.id === s.activeProfileId) ?? profiles[0];
  const caps = thread?.capabilities;
  const turnActive = thread?.info?.turn_active === true;
  const continuesThread = thread?.info?.accepts_input === true;
  const held = thread ? (s.queuedPrompts[thread.id] ?? []) : [];

  // Poll live session facts while a Thread is working. Metadata such as cost and MCP
  // state is push-free on the runtime side, so it is pulled at a low rate.
  //
  // The second half of the condition keeps asking while the runtime still says a turn is
  // in flight. Every adapter clears `turn_active` within microseconds of the event that
  // takes the Thread out of the working set, on either side of it, so a guard on
  // `thread.state` alone tears the interval down while the last answer read is still true
  // and nothing ever corrects it.
  useEffect(() => {
    if (!thread) return;
    // `deckGroup` rather than a list written here: the partition was four hand-written
    // copies once, and a fifth left `waiting_for_external_tool` out, which is the one
    // working state whose whole character is that it lasts.
    const working = deckGroup(thread.state) === "working";
    if (!working && !turnActive && held.length === 0) return;
    void s.refreshThreadInfo(thread.id);
    const id = setInterval(() => void s.refreshThreadInfo(thread.id), 1500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, thread?.state, turnActive, held.length]);

  /**
   * Why the composer is refusing, in the runtime's own words.
   *
   * Taken from `concurrent_turns` rather than written here: every adapter refuses for a
   * different cause and names a different way out, so a sentence written in this file
   * would be wrong for most of them and a disabled button with no sentence is worse.
   */
  const turnLimit = !turnActive
    ? null
    : caps?.concurrent_turns && "reason" in caps.concurrent_turns
      ? caps.concurrent_turns.reason
      : t("thread.turnLimit.unstated");
  /**
   * Would a prompt typed right now be held by Tervin rather than handed to the runtime?
   *
   * Read off what the runtime says and off both things it says, because the capability
   * alone does not separate the two cases: Claude reports `concurrent_turns: unsupported`
   * as well, and its reason is not a refusal. What separates them is `turn_active`, which
   * Claude leaves false for exactly that reason.
   *
   * `continuesThread` is in the condition because a held prompt is released with
   * `thread_send`, and a session that does not accept input has nowhere for one to go.
   */
  const holdsPrompt =
    turnActive && continuesThread && caps?.concurrent_turns?.level === "unsupported";
  /**
   * That sentence, plus what Tervin does about it.
   *
   * The runtime's reason is left as the runtime wrote it and the second clause is plainly
   * Tervin's, because they are two claims: the runtime refuses a second turn, and Tervin
   * keeps the prompt until the first one ends. Writing "queued" here would attribute
   * Tervin's queue to the agent.
   */
  const composerNote = turnLimit && holdsPrompt
    ? t("thread.turnLimit.held", { reason: turnLimit })
    : turnLimit;

  /**
   * Whether Stop is offered instead of a disabled Send while a turn is in flight.
   *
   * **`supported` and nothing weaker, which is the honesty rule pointed at a button.** A
   * capability is upgraded by evidence and never by an absence: a runtime that has said
   * nothing about interruption has not said it can be interrupted, and a Stop offered on
   * that silence is a control that may do nothing while standing where the refusal
   * sentence used to be. Where the answer is anything else the button stays a disabled
   * Send carrying `composerNote`, which is the runtime's own account of why.
   */
  const stoppable = turnActive && !holdsPrompt && caps?.interrupt?.level === "supported";
  /**
   * Why Stop is not offered, in the runtime's own words about interruption.
   *
   * `concurrent_turns` answers a different question: it says whether a *second prompt*
   * would be refused, which is what the amber line above the box is about. A runtime that
   * declares `interrupt` at `partial` has said something specific about stopping a turn
   * and carries a note saying what the partial support amounts to, and handing the reader
   * the concurrency reason instead would answer a question they did not ask while dropping
   * the one sentence about the control that is missing.
   *
   * Null on `supported`, because Stop is drawn, and on `unknown`, because a runtime that
   * has said nothing has no words of its own to quote.
   */
  const interruptNote =
    caps?.interrupt?.level === "unsupported"
      ? caps.interrupt.reason
      : caps?.interrupt?.level === "partial"
        ? caps.interrupt.note
        : null;

  const nextCwd = s.activeCwd ?? focusedCwd ?? s.environment?.project_root ?? null;

  function attachmentsFor(text: string): Record<string, unknown>[] {
    const referenced = [...text.matchAll(/(?:^|\s)@([^\s]+)/g)].map((m) => m[1]!);
    return [...s.stagedAttachments, ...referenced.map((path) => ({ kind: "file", path }))];
  }

  /**
   * The terminal route's whole send: fill the focused pane's prompt, run nothing.
   *
   * Several lines are refused whole and never trimmed to fit, because a newline written
   * to a pane runs the line before it: a multi-line fill would be a run, which is the one
   * thing this route promises not to do. `tervin ctl send-text` refuses the same bytes.
   */
  function fillPane(text: string) {
    if (/[\r\n]/.test(text)) {
      s.pushNotice(t("thread.fill.multiline"));
      return;
    }
    const tab = s.tabs.find((candidate) => candidate.id === s.activeTabId);
    const paneId = tab?.activePaneId ?? null;
    // A pane the window cannot reach is a stated refusal, not a fill that silently went
    // nowhere.
    if (!paneId || !writeToPane(paneId, text)) {
      s.pushNotice(paneId === null ? t("thread.fill.noPane") : t("thread.fill.noShell"));
      return;
    }
    setPrompt("");
  }

  async function send() {
    const text = prompt.trim();
    if (!text) return;

    // The terminal route sends nothing to any agent and asks no runtime's permission to
    // fill a prompt, so it branches before the turn-in-flight logic below, all of which
    // is about the agent's stdin. Before `busy` as well: that flag is for a host call in
    // flight, the button on this route stays enabled throughout, and gating the fill on
    // it produced a live control that pressed did nothing and said nothing.
    if (route === "terminal") {
      fillPane(text);
      return;
    }

    if (busy) return;

    // A turn in flight on a runtime that says it would refuse a second one. The prompt is
    // held by Tervin, where both the holding and the release can be seen.
    if (holdsPrompt && thread) {
      s.queuePrompt(thread.id, text, attachmentsFor(text));
      s.clearAttachments();
      setPrompt("");
      return;
    }
    // Still refused, for the runtimes that report a turn in flight without saying they
    // refuse a second one. The submit chord reaches here without the button's disabled
    // state.
    if (turnActive) return;

    setBusy(true);
    try {
      const attachments = attachmentsFor(text);
      if (thread && continuesThread) {
        const notices = await api.threadSend(thread.id, text, attachments);
        for (const notice of notices) s.pushNotice(notice);
        s.clearAttachments();
      } else {
        const started = await api.threadStart({
          profile_id: profile?.id ?? null,
          prompt: text,
          attachments,
          // An explicitly chosen directory wins; otherwise the focused pane's. The at-sign
          // completion in this very composer already resolves against the pane's
          // directory, so a Thread started in the project root could be handed a path
          // that completed to one file and means another.
          cwd: s.activeCwd ?? focusedCwd,
          model: s.activeModel || null,
          effort: s.activeEffort || null,
          permission_mode: s.activeMode || null,
          task_title: text.slice(0, 80),
          share_worktree: shareWorktree,
        });
        s.clearAttachments();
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
          placement: started.placement,
        });
        // An attachment that is not in the Thread's worktree was left pointing where it
        // was rather than rewritten to somewhere it is not. Tervin knows that at start and
        // the agent will not mention it, so it is said here or nowhere.
        for (const notice of started.attachment_notices) s.pushNotice(notice);
        s.setActiveThread(started.thread_id);
        void s.refreshThreadInfo(started.thread_id);
      }
      setPrompt("");
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  function stop() {
    if (!thread) return;
    void api
      .threadInterrupt(thread.id)
      // A refused interrupt produces no event, so silence here would be silence
      // everywhere: the turn goes on running and the one person who asked it to stop has
      // been told nothing.
      .catch((e) => s.pushNotice(t("thread.interrupt.failed", { reason: describeError(e) })));
  }

  const options = profile ? s.agents?.launch_options?.[profile.runtime_id] : undefined;
  const models = options?.models ?? [];
  const scope = thread?.info?.running ? t("thread.appliesToNext") : "";
  /**
   * Whether the model picker is drawn at all.
   *
   * Two conditions, and they answer different questions: the adapter has to offer models,
   * and the running runtime has to be one that lets a model be chosen. A runtime that
   * reported `model_selection: unsupported` gets the reason in place of the control, which
   * is the capability model doing the job it exists for. No capabilities at all is a
   * Thread that has not started, where the picker is a launch flag and is offered.
   */
  const modelUnsupported =
    caps?.model_selection?.level === "unsupported" ? caps.model_selection.reason : null;
  const modelGroups: SelectGroup[] = [
    {
      label: t("thread.model.label"),
      rows: models.map((model) => ({
        id: model.value,
        label: model.label,
        // The first letter of the label, because the adapter reports no provider and a
        // tile is a mark rather than a claim. The neutral line for the same reason: a
        // brand hue Tervin has not been told is one it would be inventing.
        initial: (model.label[0] ?? "?").toUpperCase(),
        colour: "var(--tervin-line)",
        note: model.note ?? undefined,
      })),
    },
  ];

  const routeOptions = [
    { id: "agent", label: t("thread.route.agent") },
    { id: "terminal", label: t("thread.route.terminal") },
  ];

  /**
   * What the primary button says, and what pressing it does.
   *
   * One machine rather than a ternary at the call site, because the label and the action
   * have to move together: a button reading Stop that sent a prompt, or reading Send while
   * holding one, is the interface making a claim the press does not honour.
   */
  const primary = (() => {
    if (route === "terminal") {
      return {
        label: t("thread.send.type"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        // The rule's own sentence, where every picker prints it.
        reason: null as string | null,
        stops: false,
      };
    }
    if (busy) {
      return {
        label: t("thread.send.working"),
        onPress: () => {},
        disabled: true,
        reason: null,
        stops: false,
      };
    }
    if (holdsPrompt) {
      return {
        label: t("thread.send.hold"),
        onPress: () => void send(),
        disabled: !prompt.trim(),
        reason: null,
        stops: false,
      };
    }
    if (stoppable) {
      // No prompt needed: this press ends a turn rather than starting one.
      //
      // `stops` is the fact and the label is a translation of it. The composer drew its
      // red fill and its "turn in flight" pill off `label === "Stop"`, which is a string
      // comparison against a localised string: under any locale but this one the button
      // would have stayed primary-coloured while stopping a turn.
      return {
        label: t("thread.send.stop"),
        onPress: stop,
        disabled: false,
        reason: null,
        stops: true,
      };
    }
    if (turnActive) {
      return {
        label: continuesThread ? t("thread.send.send") : t("thread.send.start"),
        onPress: () => {},
        disabled: true,
        stops: false,
        // Two sentences where the runtime gave two, because they answer two questions: why
        // a second prompt is refused, and why there is no Stop beside it. Joined rather
        // than chosen between, since dropping either leaves a control unexplained.
        reason:
          [composerNote ?? t("thread.turnLimit.unstated"), interruptNote]
            .filter(Boolean)
            .join(" ") || t("thread.turnLimit.unstated"),
      };
    }
    return {
      label: continuesThread ? t("thread.send.send") : t("thread.send.start"),
      onPress: () => void send(),
      disabled: !prompt.trim(),
      reason: null,
      stops: false,
    };
  })();

  return {
    inputRef,
    prompt,
    rows: composerRows(prompt),
    onPrompt: (value: string, cursor: number) => {
      setPrompt(value);
      syncPathQuery(value, cursor);
    },
    onCaret: (value: string, cursor: number) => syncPathQuery(value, cursor),
    onBlur: () => setPathQuery(null),
    label: t("thread.composer.label"),
    placeholder:
      route === "terminal"
        ? t("thread.composer.terminal")
        : continuesThread
          ? t("thread.composer.reply")
          : t("thread.composer.start"),

    // The route, always on screen with the composer and moved only by the user.
    route,
    routeLabel: t("thread.route.label"),
    routeOptions,
    onRoute: (id: string) => chooseRoute(id === "terminal" ? "terminal" : "agent"),

    // The at-sign picker, and the keys it owns while it is open.
    pathQuery,
    pathSelected,
    relativeTo: focusedCwd,
    onPathCount: setPathCount,
    onPathAccept: acceptPath,
    /**
     * The keys the picker claims, answered before anything else reads the stroke.
     *
     * Enter only, and only unshifted, so a newline is still a newline. Returns true when
     * the stroke was consumed, which is what the caller turns into `preventDefault`: an
     * unhandled key reaches the platform untouched, because swallowing one is how an
     * emulation breaks IME, dead keys and accessibility.
     */
    onKey: (stroke: {
      key: string;
      shift: boolean;
      ctrl: boolean;
      alt: boolean;
      meta: boolean;
    }): "picker-down" | "picker-up" | "picker-close" | "picker-accept" | "send" | "route" | null => {
      if (pathQuery && pathCount > 0) {
        if (stroke.key === "ArrowDown") {
          setPathSelected((i) => Math.min(i + 1, pathCount - 1));
          return "picker-down";
        }
        if (stroke.key === "ArrowUp") {
          setPathSelected((i) => Math.max(i - 1, 0));
          return "picker-up";
        }
        if (stroke.key === "Escape") {
          setPathQuery(null);
          return "picker-close";
        }
        if (stroke.key === "Enter" && !stroke.shift) return "picker-accept";
      }
      if (isSubmit(stroke)) {
        void send();
        return "send";
      }
      // The route chord, read here the way the submit chord is: it works exactly where the
      // pair is visible, and nowhere a text field merely resolves in the composer context.
      if (
        (stroke.key === "i" || stroke.key === "I") &&
        (stroke.meta || stroke.ctrl) &&
        !stroke.alt &&
        !stroke.shift
      ) {
        chooseRoute(route === "agent" ? "terminal" : "agent");
        return "route";
      }
      return null;
    },

    // The pickers beside the box, each drawn only where it can do something.
    profileLabel: t("thread.profile.label"),
    profileWhy: t("thread.profile.why"),
    profileValue: profile?.id ?? null,
    /**
     * Whether the profile picker has anything to offer.
     *
     * `profile` is the first row when nothing is chosen, so an absent one means the file
     * declared none at all — a picker with an empty list, which is the silent disabled
     * control the design system rejects. The band draws the absence sentence below in its
     * place rather than a chooser with nothing in it.
     */
    hasProfiles: profiles.length > 0,
    profileGroups: [
      {
        label: t("thread.profile.label"),
        rows: profileRows(profiles).map(({ profile: p, key, shadowed }) => ({
          // The key rather than the id on a shadowed row, because two profiles can share
          // an id and a picker that keys by value cannot express which of them was chosen.
          // The row is listed because it is in the file and refused because no lookup in
          // the product can reach it.
          id: shadowed ? key : p.id,
          label: p.name,
          initial: (p.name[0] ?? "?").toUpperCase(),
          colour: "var(--tervin-line)",
          note: shadowed ? undefined : p.runtime_id,
          unavailable: shadowed ? shadowedProfileNote(p.id, s.agents?.profiles_path) : undefined,
        })),
      },
    ] satisfies SelectGroup[],
    onProfile: (id: string) => s.setActiveProfile(id),

    modelLabel: t("thread.model.label"),
    modelGroups,
    modelValue: models.some((m) => m.value === s.activeModel) ? s.activeModel : null,
    modelPlaceholder: t("thread.startMode.default"),
    modelWhy: describe(models, s.activeModel, scope) ?? t("thread.model.why", { scope }),
    onModel: (id: string) => s.setActiveModel(id),
    /** The picker's replacement where the runtime said the model cannot be changed. */
    modelUnsupported,
    hasModels: models.length > 0,

    shareWorktree,
    onShareWorktree: setShareWorktree,
    shareLabel: t("thread.share"),
    shareWhy: t("thread.share.why") + (continuesThread ? t("thread.appliesToNext") : ""),

    // The line under the band: where this send lands, or what a fill does.
    destination:
      route === "agent"
        ? sendDestination(
            continuesThread,
            thread?.info?.metadata?.cwd ?? null,
            nextCwd,
            shareWorktree,
          )
        : null,
    routeNote:
      route === "terminal"
        ? "Types this at the focused pane's prompt. Nothing runs until you press Return there."
        : null,
    /**
     * The absence where a profile picker would be, and it is half of what `profileLine`
     * was.
     *
     * That field said `"{name} · {runtime_id}"` or, with nothing configured, the absence.
     * The name half became a second copy of what the picker's own face already draws the
     * moment the two sat in one band, so what is left is the two facts the picker cannot
     * say: that there is nothing to pick, and which runtime the chosen one runs on. They
     * are split because they are drawn in different places — the absence stands where the
     * control would be, the runtime stands beside the control that is there — and because
     * one of them is the honesty rule's own case. It is never a `title`: an absence
     * nobody hovers over is an absence nobody is told about.
     */
    profileAbsence: route === "agent" && !profile ? t("thread.profile.none") : null,
    /** The runtime under the chosen profile. The picker's face carries only the name. */
    profileRuntime: route === "agent" && profile ? profile.runtime_id : null,
    // Agent route only: routed at the terminal, sending fills a pane and neither holds nor
    // waits, so a note about the agent's turn would describe a button that is not there.
    note: route === "agent" ? composerNote : null,

    /**
     * What this prompt will carry out of the machine, on screen before it goes.
     *
     * `attachmentsFor` sends every staged item with the next prompt, and until now nothing
     * in this composer said so: the honesty rule's last clause is about code paths that
     * send what the user did not attach, and a staging area the user cannot see is the
     * same failure one step back. Each is removable, and the whole list can be cleared,
     * because a list that can only be added to is one that accumulates by accident.
     */
    attachments: s.stagedAttachments.map((attachment, index) => ({
      key: index,
      label: describeAttachment(attachment),
      remove: t("thread.attachments.remove"),
      onRemove: () => s.removeAttachment(index),
    })),
    attachmentsLead:
      s.stagedAttachments.length > 0
        ? t("thread.attachments.lead", { n: s.stagedAttachments.length })
        : null,
    attachmentsClear: t("thread.attachments.clear"),
    onAttachmentsClear: s.clearAttachments,

    held: held.map((entry) => ({
      id: entry.id,
      text: entry.text,
      why: turnLimit,
      attachments: entry.attachments.length,
      attachmentsLabel: t("thread.held.attachments", { n: entry.attachments.length }),
      onCancel: () => thread && s.cancelQueuedPrompt(thread.id, entry.id),
      cancel: t("thread.held.cancel"),
      cancelWhy: t("thread.held.cancel.why"),
    })),
    heldLine: held.length > 0 ? t("thread.held", { n: held.length }) : null,

    primary,
  };
}
