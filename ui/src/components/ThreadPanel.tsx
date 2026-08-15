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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace, type ThreadView } from "../lib/store";
import { containsPane } from "../lib/panes";
import {
  applyEmacs,
  applyVimNormal,
  isSubmit,
  type EditResult,
  type VimMode,
} from "../lib/editing";
import { borderForKind, deckGroup, threadStatus } from "../lib/threadstate";
import { placementNote } from "../lib/placement";
import { PathComplete } from "./PathComplete";

export function ThreadPanel() {
  const s = useWorkspace();
  const thread = s.activeThreadId ? s.threads[s.activeThreadId] : null;
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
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
  const editMode = s.appearance.composerMode;
  // A session someone started in a pane. Tervin observes it and cannot drive it, so
  // there is nothing for a composer to do.
  const observedInPane = thread?.paneId ?? null;
  // Kept current by the `pane://cwd` listener, so this follows the pane as it moves.
  const focusedCwd = useWorkspace((st) => {
    const tab = st.tabs.find((t) => t.id === st.activeTabId);
    const paneId = tab?.activePaneId;
    return paneId ? (st.panes[paneId]?.cwd ?? null) : null;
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
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // `@path` completion state.
  //
  // The selected index lives here rather than in the picker so the textarea keeps
  // focus: moving focus into a dropdown mid-sentence loses the caret.
  const [pathQuery, setPathQuery] = useState<{ at: number; query: string } | null>(null);
  const [pathSelected, setPathSelected] = useState(0);
  const [pathCount, setPathCount] = useState(0);

  /** Re-evaluate whether the caret sits inside an `@path` reference. */
  const syncPathQuery = useCallback((value: string, cursor: number) => {
    const found = api.atPathQuery(value, cursor);
    setPathQuery(found);
    setPathSelected(0);
  }, []);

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
    [pathQuery, prompt],
  );

  const profiles = s.agents?.profiles ?? [];
  const profile = profiles.find((p) => p.id === s.activeProfileId) ?? profiles[0];

  // What was asked for and what is actually running. They differ whenever an alias
  // was used, which is most of the time, and the difference is what it costs.
  // Guarded all the way down. A Thread can be observed before its metadata has
  // arrived, and reaching through a missing one takes the whole panel with it.
  const resolvedModel = thread?.info?.metadata?.model ?? null;
  const requestedModel = s.activeModel;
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
    // `deckGroup` rather than a list written here, for the reason the module says: the
    // partition was four hand-written copies once, and this was a fifth — it left
    // `waiting_for_external_tool` out, which is the one working state whose whole
    // character is that it lasts.
    const working = deckGroup(thread.state) === "working";
    if (!working && !turnActive) return;
    // Asked once immediately as well: when this re-runs because the turn just ended,
    // the answer that re-enables the composer is already true on the Rust side, and
    // waiting a whole interval for it is a second of a dead Send button.
    void s.refreshThreadInfo(thread.id);
    const id = setInterval(() => void s.refreshThreadInfo(thread.id), 1500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, thread?.state, turnActive]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread?.events.length]);

  // A prepared handoff lands in the composer, not on the wire. The user chooses the
  // agent and can read — or edit — every word before it is shared.
  useEffect(() => {
    if (!s.pendingHandoff) return;
    setPrompt(s.pendingHandoff);
    s.setHandoff(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      // Caret at the start: the briefing is long, and the useful thing to read
      // first is the task, not the omissions at the end.
      inputRef.current?.setSelectionRange(0, 0);
      inputRef.current?.scrollTo({ top: 0 });
    });
  }, [s.pendingHandoff, s]);

  /**
   * The subagent currently doing the work, if there is one.
   *
   * Folded into a single live line rather than one row per report: a subagent
   * emits progress on every tool call, so rendering each would bury the parent's
   * own timeline under a subagent's file reads. The finish stays a real row, since
   * that is a milestone rather than a heartbeat.
   */
  const activeSubagent = useMemo(() => {
    if (!thread) return null;
    let current: Record<string, unknown> | null = null;
    for (const e of thread.events) {
      if (e.payload.type === "subagent.progress") current = e.payload;
      if (e.payload.type === "subagent.finished") current = null;
    }
    return current;
  }, [thread]);

  const visible = useMemo(() => {
    if (!thread) return [];
    return thread.events.filter((e) => {
      if (e.payload.type === "runtime.unclassified") return false;
      // Shown live above the composer instead, so a heartbeat does not become a
      // timeline of its own.
      if (e.payload.type === "subagent.progress") return false;
      if (!showReasoning && e.payload.type === "agent.message" && e.payload.is_reasoning)
        return false;
      if (e.payload.type === "thread.state") return false;
      return true;
    });
  }, [thread, showReasoning]);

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
    const out: { event: (typeof visible)[number]; count: number }[] = [];
    for (const event of visible) {
      const last = out[out.length - 1];
      if (last && sameEvent(last.event, event)) {
        last.count += 1;
      } else {
        out.push({ event, count: 1 });
      }
    }
    return out;
  }, [visible]);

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

  async function send() {
    const text = prompt.trim();
    if (!text || busy) return;
    // The same guard the Send button applies, because ⌘⏎ reaches here without it and a
    // prompt typed into a busy session comes back as a protocol error.
    if (turnActive) return;
    setBusy(true);
    try {
      // Anything staged from the terminal, plus every `@path` written in the
      // prompt, travels as an explicit attachment — nothing implicit is sent.
      const referenced = [...text.matchAll(/(?:^|\s)@([^\s]+)/g)].map((m) => m[1]!);
      const attachments = [
        ...s.stagedAttachments,
        ...referenced.map((path) => ({ kind: "file", path })),
      ];

      if (thread && continuesThread) {
        // Same notices as a Thread's first prompt, for the same reason: an attachment
        // that is not in the Thread's worktree was left pointing where it was, and the
        // agent will not mention it.
        const notices = await api.threadSend(thread.id, text, attachments);
        for (const notice of notices) s.pushNotice(notice);
        s.clearAttachments();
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
          // `ExitPlanMode`, which it does only when it started in plan mode, so a
          // mode chosen after the fact cannot produce one.
          permission_mode: s.activeMode || null,
          task_title: text.slice(0, 80),
          // Asked for per Thread, never remembered. Off means a worktree of this
          // Thread's own, which is what keeps a second agent out of these files.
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
      setPrompt("");
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setBusy(false);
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
      : "This runtime reports a turn already in flight. It did not say why a second is refused.";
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

  return (
    // `width: 100%` and `minWidth: 0` are load-bearing: this renders as a flex item,
    // and a flex item with no width sizes to its content — which left the right-hand
    // half of the surface empty.
    <div className="col" style={{ height: "100%", minHeight: 0, width: "100%", minWidth: 0 }}>
      {/* Header: who is working, and in what state. */}
      <div
        className="row"
        style={{
          padding: "var(--sp-2) var(--sp-3)",
          borderBottom: "1px solid var(--tervin-line)",
          flex: "none",
          gap: "var(--sp-2)",
        }}
      >
        {thread && status ? (
          <>
            <span className={`dot dot-${status.tone}`} />
            <span className="col grow truncate" style={{ gap: 0, minWidth: 0 }}>
              <span className="truncate" title={thread.title}>
                {thread.title}
              </span>
              {/* Where the work is happening, under the title rather than buried in
                  a panel. Every path an agent reads or writes is relative to this,
                  and a Thread pointed at the wrong directory is indistinguishable
                  from one pointed at the right directory until it edits something. */}
              {threadCwd && (
                <span className="meta mono truncate" title={threadCwd}>
                  {abbreviatePath(threadCwd)}
                </span>
              )}
            </span>
            <span
              className={`meta tone-${status.tone}`}
              data-testid="thread-header-state"
              title={status.note ?? undefined}
            >
              {status.label}
              {!status.enforceable && " · observed"}
            </span>
            {thread.info?.running && (
              <button
                className="btn btn-danger"
                onClick={() => void api.threadInterrupt(thread.id).catch(() => {})}
                title="Stop the turn in flight. The session stays open and can be given another prompt."
              >
                Interrupt
              </button>
            )}
            {/* The other half, and until it existed nothing in the product ever ended a
                Thread: every session stayed in the registry and every worktree Tervin
                cut stayed on disk with its `tervin/` branch, for good. Shown whenever
                there is a session to end — including one holding no process between
                turns, which is Codex's normal resting state and the case where "just
                interrupt it" ends nothing at all. */}
            {thread.info && (thread.info.running || thread.info.accepts_input) && (
              <EndThreadButton threadId={thread.id} />
            )}
            <HandoffButton threadId={thread.id} />
          </>
        ) : (
          <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
            <span className="meta">No Thread running</span>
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
          truncate, and a sentence that says uncommitted work is kept is worth
          nothing as "Uncommitted changes are ke…". Absent, rather than reassuring,
          for a Thread Tervin did not start — there is no placement to report. */}
      {placement && (
        <div
          className="meta selectable"
          data-testid="thread-placement"
          style={{
            padding: "var(--sp-1) var(--sp-3)",
            borderBottom: "1px solid var(--tervin-line)",
            flex: "none",
          }}
        >
          {placement.claim} <span className="dim">{placement.detail}</span>
        </div>
      )}

      {/* Timeline. */}
      <div
        className="grow"
        data-testid="thread-timeline"
        style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-2)" }}
      >
        {!thread ? (
          <div className="empty">
            Start a Thread by describing a task below. Tervin shows the plan, the
            files read and changed, every command run, and the test results — and
            says plainly who is deciding about each action.
          </div>
        ) : (
          <>
            {grouped.map(({ event, count }) => (
              <TimelineRow key={event.id} event={event} repeated={count} />
            ))}
            <div ref={endRef} />
          </>
        )}
      </div>

      {/* Capability and permission disclosure, plus whatever is working right now.
          A running subagent counts on its own: capabilities and permissions arrive
          when the session reports them, and gating this strip on them would hide a
          working subagent during exactly the early, quiet stretch that reads as a
          dead Thread. */}
      {thread && (caps || perms || activeSubagent) && (
        <div
          style={{
            borderTop: "1px solid var(--tervin-line)",
            padding: "var(--sp-2) var(--sp-3)",
            flex: "none",
          }}
        >
          {perms && (
            <div className="meta row" style={{ gap: "var(--sp-2)", alignItems: "flex-start" }}>
              <span
                className={`dot ${perms.tervin_can_intercept ? "dot-teal" : "dot-amber"}`}
                style={{ marginTop: 5 }}
              />
              <span className="selectable">
                <strong>{perms.tervin_can_intercept ? "Tervin Rules gate this Thread" : "Provider-native approvals"}</strong>
                {" — "}
                {perms.explanation}
              </span>
            </div>
          )}
          {caps && <CapabilityStrip caps={caps} />}
          {activeSubagent && <SubagentLine progress={activeSubagent} />}
          <HookRuns runs={thread.info?.metadata?.hook_runs ?? []} />
        </div>
      )}

      {/* Composer — replaced by an explanation when the session is not ours to drive. */}
      {observedInPane ? (
        <ObservedNotice paneId={observedInPane} agent={thread?.runtimeId ?? "The agent"} />
      ) : (
      <div
        style={{
          borderTop: "1px solid var(--tervin-line)",
          padding: "var(--sp-2)",
          flex: "none",
          background: "var(--tervin-panel)",
        }}
      >
        <div className="row" style={{ marginBottom: "var(--sp-2)", gap: "var(--sp-2)", flexWrap: "wrap" }}>
          {/* Agent profile picker: this is how multiple accounts are switched. */}
          <select
            value={profile?.id ?? ""}
            onChange={(e) => s.setActiveProfile(e.target.value)}
            aria-label="Agent profile"
            title="Which agent and account to use"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {profile?.sensitive && (
            <span className="chip tone-amber" title="This profile uses a work or shared account">
              {profile.badge ?? "shared"} account
            </span>
          )}

          {/* Model and effort, wherever the runtime declares them. Always shown, even
              while a Thread runs: they are launch flags, so they apply to the next
              Thread rather than this one, and hiding them meant the only moment you
              could not reach the model picker was while watching a Thread use the
              wrong model. */}
          <LaunchPickers profile={profile} appliesToNext={!!thread?.info?.running} />

          {/* Modes as the running session reported them. Never a hard-coded list:
              Claude Code offers four, an ACP agent offers whatever it defines, and
              a control offering a mode the agent would reject is worse than none. */}
          {thread && <ModePicker thread={thread} />}

          {/* The exception to worktree isolation, asked for rather than offered as a
              mode. Beside the pickers because it is a launch flag like they are, and
              always reachable for the reason they are: the moment you want it is
              usually the moment you are watching a Thread that needed it. */}
          <label className="meta row" style={{ gap: "var(--sp-1)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={shareWorktree}
              onChange={(e) => setShareWorktree(e.target.checked)}
              title={`A Thread gets a git worktree of its own by default, which is what keeps two agents out of each other's files. Sharing gives it the directory you are working in: the one reason to is work in progress that is not committed, and is therefore in no worktree.${
                continuesThread ? " Applies to the next Thread, not the one running." : ""
              }`}
            />
            <span>Share the project directory</span>
          </label>

          {/* Only shown in vim mode, and only because the mode changes what every
              keystroke means — an invisible modal state is the one thing worse than
              no modal editing. */}
          {editMode === "vim" && (
            <span
              className={`chip ${vimMode === "normal" ? "chip-amber" : ""}`}
              title="Escape for normal mode, i to insert"
            >
              {vimMode === "normal" ? "NORMAL" : "INSERT"}
            </span>
          )}

          <button
            className="btn btn-ghost"
            onClick={() => setShowReasoning((v) => !v)}
            title="Reasoning is kept collapsed by default"
          >
            {showReasoning ? "Hide reasoning" : "Show reasoning"}
          </button>
        </div>

        <div style={{ position: "relative" }}>
          {/* The picker sits above the composer so it never covers what is typed. */}
          {pathQuery && (
            <div
              style={{
                position: "absolute",
                bottom: "calc(100% + var(--sp-2))",
                left: 0,
                right: 0,
                zIndex: 40,
              }}
            >
              <PathComplete
                query={pathQuery.query}
                // Scoped to the focused pane's directory, so `@src/…` in a split means
                // that pane's `src` rather than the project root's. Falls back to the
                // whole index when no pane is focused.
                relativeTo={focusedCwd}
                selected={pathSelected}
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
            onBlur={() => setPathQuery(null)}
            onKeyDown={(e) => {
              // While the picker is open it owns the arrows, Tab, and Enter — but
              // only Enter, so Shift-Enter still inserts a newline.
              if (pathQuery && pathCount > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setPathSelected((i) => Math.min(i + 1, pathCount - 1));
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
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  // Accepting a completion, not sending the prompt.
                  e.preventDefault();
                  const list = document.querySelectorAll<HTMLElement>(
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
              continuesThread
                ? "Reply to the agent…  @ attaches a file"
                : "Describe a task. @ attaches a file, ⌘⏎ sends."
            }
            rows={3}
            style={{ width: "100%", resize: "vertical", fontFamily: "inherit" }}
            aria-label="Prompt"
            data-testid="thread-composer"
          />
        </div>

        {s.stagedAttachments.length > 0 && (
          <div
            className="row"
            style={{ marginTop: "var(--sp-2)", gap: "var(--sp-1)", flexWrap: "wrap" }}
          >
            {/* Shown before sending, because this is what will leave the machine. */}
            {s.stagedAttachments.map((attachment, i) => (
              <span key={i} className="chip chip-teal">
                {describeAttachment(attachment)}
              </span>
            ))}
            <button className="btn btn-xs" onClick={s.clearAttachments}>
              Clear
            </button>
          </div>
        )}

        {/* The refusal is shown next to the control it disables, before the control is
            reached. A disabled button on its own is a silent no. */}
        {turnLimit && (
          <div
            className="meta tone-amber"
            data-testid="thread-turn-limit"
            style={{ marginTop: "var(--sp-2)" }}
          >
            {turnLimit}
          </div>
        )}

        <div className="row" style={{ marginTop: "var(--sp-2)" }}>
          <span className="meta truncate grow" data-testid="thread-profile-line">
            {profile ? `${profile.name} · ${profile.runtime_id}` : "No agent profile configured"}
            {/* An alias is not what runs. `opus` resolves to whichever model is
                current, and which one that is decides what the Thread costs, so
                once the session says what it actually got, that is shown too. */}
            {modelLine && ` · ${modelLine}`}
          </span>
          <button
            className="btn btn-primary"
            data-testid="thread-send"
            onClick={() => void send()}
            disabled={busy || turnActive || !prompt.trim()}
          >
            {busy ? "Working…" : continuesThread ? "Send" : "Start Thread"}
          </button>
        </div>
      </div>
      )}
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
 * They were once hidden while a Thread ran, on the reasoning that a control which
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
  const efforts = options?.efforts ?? [];
  const modes = options?.modes ?? [];

  if (models.length === 0 && efforts.length === 0 && modes.length === 0) return null;

  const scope = appliesToNext ? " Applies to the next Thread, not the one running." : "";
  const describe = (choices: api.LaunchChoice[], value: string) => {
    const note = choices.find((c) => c.value === value)?.note;
    return `${note ?? ""}${note ? " " : ""}${scope}`.trim() || undefined;
  };

  return (
    <>
      {models.length > 0 && (
        <select
          value={models.some((m) => m.value === s.activeModel) ? s.activeModel : ""}
          onChange={(e) => s.setActiveModel(e.target.value)}
          aria-label="Model"
          title={
            describe(models, s.activeModel) ??
            `Which model a Thread starts with.${scope}`
          }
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
          value={efforts.some((x) => x.value === s.activeEffort) ? s.activeEffort : ""}
          onChange={(e) => s.setActiveEffort(e.target.value)}
          aria-label="Effort"
          title={
            describe(efforts, s.activeEffort) ??
            `How much reasoning to spend.${scope}`
          }
        >
          {efforts.map((x) => (
            <option key={x.value} value={x.value} title={x.note ?? undefined}>
              {x.label}
            </option>
          ))}
        </select>
      )}

      {/* Plan mode is the reason this one has to be here rather than only on a
          running session. An agent proposes a plan by calling `ExitPlanMode`, and
          it only does that when it started in plan mode — so a Thread launched in
          `auto` can never produce one, and the Plan surface stays empty forever
          however patiently you wait for it. */}
      {modes.length > 0 && (
        <select
          value={modes.some((m) => m.value === s.activeMode) ? s.activeMode : ""}
          onChange={(e) => s.setActiveMode(e.target.value)}
          aria-label="Start mode"
          title={describe(modes, s.activeMode) ?? `Which mode a Thread starts in.${scope}`}
        >
          <option value="">Start mode: default</option>
          {modes.map((m) => (
            <option key={m.value} value={m.value} title={m.note ?? undefined}>
              {m.label}
            </option>
          ))}
        </select>
      )}

      {/* Said plainly, not only in a tooltip: the pickers are visible beside a
          running Thread they do not govern, and that has to be unambiguous. */}
      {appliesToNext && (
        <span className="chip" title="These apply when the next Thread starts">
          next Thread
        </span>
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
 * The state is visible either way. A directory that silently follows something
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
      <span className="row" style={{ gap: "var(--sp-1)", minWidth: 0 }}>
        <button
          className="btn btn-xs mono truncate"
          onClick={() => {
            setDraft(path);
            setEditing(true);
          }}
          title={`${path}\n${
            pinned
              ? "Pinned. The next Thread starts here."
              : "Following the focused pane. Click to type a different directory."
          }`}
        >
          {pinned ? "📌 " : ""}
          {abbreviatePath(path)}
        </button>
        {pinned && (
          <button
            className="btn btn-xs"
            onClick={() => s.setActiveCwd(null)}
            title="Go back to following the focused pane"
          >
            unpin
          </button>
        )}
      </span>
    );
  }

  return (
    <span className="col" style={{ gap: 2, minWidth: 0, position: "relative" }}>
      <input
        ref={inputRef}
        className="mono"
        value={draft}
        aria-label="Directory for the next Thread"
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
        style={{ width: "100%", minWidth: 220 }}
      />
      {matches.length > 0 && (
        <span className="col" style={{ gap: 0 }}>
          {matches.slice(0, 4).map((m) => (
            <button
              key={m.path}
              className="btn btn-xs mono truncate"
              style={{ justifyContent: "flex-start" }}
              // `onMouseDown` rather than `onClick`: the input's blur fires first
              // and would commit the half-typed draft before the click landed.
              onMouseDown={(e) => {
                e.preventDefault();
                commit(m.path);
              }}
            >
              {m.path}
            </button>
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
 * The element carries the full path as a tooltip, so nothing is actually hidden.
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
  const kind = String(progress.subagent_type ?? "subagent");
  const description = String(progress.description ?? "");
  const tools = Number(progress.tool_uses ?? 0);
  const tokens = Number(progress.total_tokens ?? 0);
  const elapsed = Number(progress.elapsed_ms ?? 0);

  const compactTokens =
    tokens >= 1000 ? `${Math.round(tokens / 1000)}k tokens` : `${tokens} tokens`;
  const seconds = Math.round(elapsed / 1000);

  return (
    <div className="meta row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
      <span className="dot dot-teal" />
      <span>
        <strong>{kind}</strong> subagent
      </span>
      <span className="tabular">
        {tools} {tools === 1 ? "tool" : "tools"} · {compactTokens} · {seconds}s
      </span>
      {description && (
        <span className="truncate grow" title={description}>
          {description}
        </span>
      )}
    </div>
  );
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
  const modes = thread.info?.metadata?.modes ?? [];
  const current = thread.info?.metadata?.permission_mode ?? thread.permissions?.mode ?? "";

  if (modes.length === 0) return null;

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

  return (
    <select
      value={modes.some((m) => m.id === current) ? current : ""}
      disabled={busy || !thread.info?.running}
      onChange={(e) => void choose(e.target.value)}
      aria-label="Mode"
      // The description says who decides, which is the only thing a mode name
      // needs to convey.
      title={active?.description ?? "How this agent handles permissions"}
    >
      {/* Shown only when the runtime reported a mode Tervin does not have an entry
          for, so the control never silently misrepresents the current state. */}
      {!modes.some((m) => m.id === current) && (
        <option value="">{current || "Mode"}</option>
      )}
      {modes.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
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
      <button
        className="btn"
        data-testid="thread-end"
        title="Shut this session down and decide what happens to its worktree"
        onClick={() => setConfirming(true)}
      >
        End Thread
      </button>
    );
  }

  return (
    <>
      <span className="meta tone-amber">
        End it? Uncommitted work in its worktree is kept.
      </span>
      <button
        className="btn btn-danger"
        data-testid="thread-end-confirm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void api
            .threadStop(threadId)
            .then((outcome) => {
              s.pushNotice(describeOutcome(outcome));
              // The registry no longer holds this session, so `thread_info` now answers
              // null — which is what clears the composer's reading of a session that has
              // ended rather than leaving it asserting a turn on a dead Thread.
              void s.refreshThreadInfo(threadId);
            })
            .catch((e) => s.pushNotice(describeError(e)))
            .finally(() => {
              setBusy(false);
              setConfirming(false);
            });
        }}
      >
        {busy ? "Ending…" : "End Thread"}
      </button>
      <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
        Cancel
      </button>
    </>
  );
}

/** What became of the worktree, in one sentence a reader can act on. */
function describeOutcome(outcome: api.WorktreeOutcome): string {
  switch (outcome.kind) {
    case "none":
      return "Thread ended. It had no worktree of its own, so nothing was removed.";
    case "removed":
      return `Thread ended. Its worktree was clean, so ${outcome.path} and the branch ${outcome.branch} are gone.`;
    case "branch_kept":
      // The commits are the point: `git branch -d` refuses a branch whose work is on no
      // other branch, and naming the branch is what makes that work reachable again.
      return `Thread ended. ${outcome.path} was removed; the branch ${outcome.branch} was kept because git would not delete it (${outcome.reason}).`;
    case "kept":
      return (
        `Thread ended. Its worktree ${outcome.path} was kept whole` +
        (outcome.uncommitted === null
          ? ` on branch ${outcome.branch}: ${outcome.reason}`
          : ` on branch ${outcome.branch} with ${outcome.uncommitted} uncommitted file(s): ${outcome.reason}`)
      );
  }
}

function HandoffButton({ threadId }: { threadId: string }) {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);

  return (
    <button
      className="btn"
      disabled={busy}
      title="Summarise this Thread's work as a prompt for another agent"
      onClick={() => {
        setBusy(true);
        void api
          .threadHandoff(threadId)
          .then((handoff) => {
            s.setHandoff(handoff.prompt);
            s.pushNotice(
              `Handoff ready (${handoff.summary}). Pick an agent and send — nothing has been shared yet.`,
            );
          })
          .catch((e) => s.pushNotice(describeError(e)))
          .finally(() => setBusy(false));
      }}
    >
      {busy ? "Preparing…" : "Hand off"}
    </button>
  );
}

/**
 * The user's own hooks, as they actually ran.
 *
 * Hooks are the most invisible part of a Claude Code setup — they run silently, and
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

function HookRuns({ runs }: { runs: api.HookRun[] }) {
  const theirs = runs.filter((r) => !r.is_tervin);
  if (theirs.length === 0) return null;

  const failed = theirs.filter((r) => r.exit_code !== 0 && r.exit_code !== 2);
  const blocked = theirs.filter((r) => r.exit_code === 2);
  const fine = theirs.length - failed.length - blocked.length;

  return (
    <div className="meta col" style={{ gap: 2, marginTop: "var(--sp-1)" }}>
      {/* Grouped, not listed. One broken hook fires per tool call, so an hour of
          work produced 59 byte-identical lines and a panel nobody could read. The
          same reasoning the working hooks already got: the count is the
          information, the repetition is not. Grouped by name, exit code and
          message so two genuinely different failures never merge. */}
      {groupFailures(failed).map(({ run, count }) => (
        <div
          key={`${run.name}-${run.exit_code}-${run.message ?? ""}`}
          className="row"
          style={{ gap: "var(--sp-2)" }}
        >
          <span className="dot dot-amber" />
          <span className="mono">{run.name}</span>
          <span className="tone-amber truncate grow" title={run.message ?? undefined}>
            failed (exit {run.exit_code}){run.message ? `: ${run.message}` : ""}
          </span>
          {count > 1 && (
            <span className="chip tabular" style={{ flex: "none" }} title={`${count} times`}>
              ×{count}
            </span>
          )}
        </div>
      ))}
      {(fine > 0 || blocked.length > 0) && (
        <div className="tone-muted">
          {fine > 0 && `${fine} of your hooks ran`}
          {fine > 0 && blocked.length > 0 && " · "}
          {blocked.length > 0 && `${blocked.length} blocked an action`}
        </div>
      )}
    </div>
  );
}

function CapabilityStrip({ caps }: { caps: api.Capabilities }) {
  const entries: [string, api.CapabilityLevel][] = [
    ["Plan", caps.plan_mode],
    ["Resume", caps.resume],
    ["Tools", caps.tool_events],
    ["Edits", caps.file_edits],
    ["Gate", caps.native_permission_bridge],
    ["MCP", caps.mcp],
    ["Cost", caps.cost_reporting],
  ];
  return (
    <div className="row" style={{ gap: "var(--sp-1)", flexWrap: "wrap", marginTop: "var(--sp-1)" }}>
      {entries.map(([label, level]) => {
        const note = "note" in level ? level.note : "reason" in level ? level.reason : undefined;
        const usable = level.level === "supported" || level.level === "partial";
        return (
          <span
            key={label}
            className="chip"
            title={note ?? `${label}: ${level.level}`}
            style={{
              opacity: usable ? 1 : 0.5,
              borderColor: level.level === "supported" ? "var(--tervin-accent)" : undefined,
              color: level.level === "supported" ? "var(--tervin-accent)" : undefined,
              textDecoration: level.level === "unsupported" ? "line-through" : undefined,
            }}
          >
            {label}
            {level.level === "partial" && "*"}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Two consecutive events are "the same" when a reader would learn nothing from the
 * second. Deliberately compares the rendered summary rather than the payload: an id
 * and a timestamp always differ, and it is the visible line that becomes noise.
 */
function sameEvent(a: api.TervinEvent, b: api.TervinEvent): boolean {
  return a.payload.type === b.payload.type && a.summary === b.summary;
}

function TimelineRow({
  event,
  repeated = 1,
}: {
  event: api.TervinEvent;
  repeated?: number;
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

  return (
    <div
      data-testid="thread-event"
      // The event's own name, so a scenario can assert that a particular kind of
      // row exists rather than that some row happens to contain a string.
      data-event-kind={kind}
      style={{
        padding: "var(--sp-1) var(--sp-2)",
        borderLeft: `2px solid ${borderForKind(kind)}`,
        marginBottom: 2,
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "flex-start" }}>
        <span className="meta tabular" style={{ flex: "none", width: 52 }}>
          {new Date(event.ts).toLocaleTimeString([], { hour12: false })}
        </span>
        <span className="meta" style={{ flex: "none", width: 108 }} title={kind}>
          {kind}
        </span>
        <span
          className="grow selectable"
          style={{ fontSize: "var(--text-meta)", wordBreak: "break-word" }}
        >
          {event.summary}
        </span>
        {repeated > 1 && (
          <span
            className="chip tabular"
            style={{ flex: "none" }}
            title={`This happened ${repeated} times in a row. The timestamp shown is the first.`}
          >
            ×{repeated}
          </span>
        )}
        {risk && risk.level !== "low" && (
          <button
            className={`chip tone-${risk.level === "critical" ? "red" : "amber"}`}
            onClick={() => setOpen((v) => !v)}
            title="Why this was flagged"
          >
            {risk.level}
            {!risk.enforceable && " · observed"}
          </button>
        )}
      </div>

      {detail && (
        <div
          className="meta selectable"
          style={{
            paddingLeft: 172,
            marginTop: "var(--sp-1)",
            whiteSpace: "pre-wrap",
            textWrap: "pretty",
          }}
        >
          {detail}
        </div>
      )}

      {open && risk && (
        <div className="meta selectable" style={{ paddingLeft: 172, marginTop: "var(--sp-1)" }}>
          {risk.reasons.map((r) => (
            <div key={r}>· {r}</div>
          ))}
          {risk.side_effects.map((r) => (
            <div key={r} className="tone-muted">→ {r}</div>
          ))}
          {!risk.enforceable && (
            <div className="tone-amber">
              Tervin observed this action but could not prevent it.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** A one-line label for a staged attachment. */
function describeAttachment(attachment: Record<string, unknown>): string {
  const kind = String(attachment.kind ?? "context");
  if (kind === "file" || kind === "diff") return String(attachment.path ?? kind);
  if (kind === "selection") {
    const text = String(attachment.text ?? "");
    return `selection · ${text.length} chars`;
  }
  if (kind === "block") return `block · ${String(attachment.command ?? "")}`;
  return kind;
}

/**
 * What a pane session offers instead of a composer.
 *
 * Tervin has no channel to a process it did not spawn: it cannot send a prompt,
 * answer a permission request, or cancel a turn. A disabled text box would be worse
 * than none — it reads as "not working yet" rather than "type it in the pane".
 *
 * So this says plainly what Tervin is doing, what it is not, and where to type.
 */
function ObservedNotice({ paneId, agent }: { paneId: string; agent: string }) {
  const s = useWorkspace();
  // Panes live in a split tree per tab, so finding the owner means walking it.
  const tab = s.tabs.find((t) => t.root && containsPane(t.root, paneId));

  return (
    <div
      style={{
        borderTop: "1px solid var(--tervin-line)",
        padding: "var(--sp-3)",
        flex: "none",
        background: "var(--tervin-panel)",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="chip" title="Tervin did not start this session">
          in a pane
        </span>
        <span className="meta grow" style={{ textWrap: "pretty" }}>
          {agent} is running in a terminal pane. Tervin is recording what happens —
          prompts, replies and file changes are searchable — but it cannot send a
          prompt or answer a permission request for a session it did not start. Type
          in the pane itself.
        </span>
      </div>
      {tab && (
        <div className="row" style={{ marginTop: "var(--sp-2)", gap: "var(--sp-2)" }}>
          <button
            className="btn btn-xs"
            onClick={() => {
              s.setActiveTab(tab.id);
              s.setActivePane(paneId);
              s.setSurface("terminal");
            }}
          >
            Show the pane
          </button>
        </div>
      )}
    </div>
  );
}
