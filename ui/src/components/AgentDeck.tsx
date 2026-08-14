/**
 * Tervin Deck: every agent and what it is doing.
 *
 * One row per Thread, ordered so anything waiting on the user comes first. The
 * point of the Deck is that background work stays visible without taking over
 * the workspace, so rows are dense and carry no decoration.
 */

import * as api from "../lib/api";
import { useKeymap, useWorkspace } from "../lib/store";
import { threadStatus } from "../lib/threadstate";
import { abbreviatePath } from "./ThreadPanel";

export function AgentDeck() {
  const s = useWorkspace();
  const threads = Object.values(s.threads).sort((a, b) => rank(a.state) - rank(b.state));
  // Read from the binding rather than written here, where it was written in an order
  // `formatChord` does not emit and would have gone stale the first time anyone moved
  // the chord. Null when it has been unbound, and the tooltip then drops the chord.
  const newThreadChord = useKeymap().keysFor("thread.new");

  /**
   * Starting a Thread was previously implicit: type into the composer while
   * nothing is running, and the Send button quietly reads "Start Thread" instead.
   * That is undiscoverable, and worse, unreachable — with a Thread selected and
   * running there was no way back to "none", so a second Thread could not be
   * started at all while the first was working.
   */
  const newThread = (
    <div className="row" style={{ padding: "var(--sp-2) var(--sp-3)", gap: "var(--sp-2)" }}>
      <button
        className="btn btn-xs"
        onClick={() => {
          s.startNewThread();
          s.setSurface("agents");
        }}
        title={
          newThreadChord
            ? `Start a Thread, leaving any running one to carry on (${newThreadChord})`
            : "Start a Thread, leaving any running one to carry on"
        }
      >
        New Thread
      </button>
      <div className="grow" />
      {s.activeThreadId === null && <span className="meta">composer is ready</span>}
    </div>
  );

  if (threads.length === 0) {
    return (
      <div className="col" style={{ minHeight: 0 }}>
        {newThread}
        <div className="empty">
          No agent Threads yet. When several are running, this shows each one's
          purpose, state, current action, and whether it needs you.
        </div>
      </div>
    );
  }

  return (
    <div className="col" style={{ minHeight: 0 }}>
      {newThread}
      {threads.map((t) => {
        const last = [...t.events].reverse().find((e) => e.payload.type !== "thread.state");
        const profile = s.agents?.profiles.find((p) => p.id === t.profileId);
        // Derived per row, per render. The Deck is the surface most likely to be
        // looking at a Thread nobody has selected, which is exactly where a state
        // written down at insert time would go quietly stale.
        const status = threadStatus(t, s.pendingApprovals);
        return (
          <button
            key={t.id}
            className="row"
            onClick={() => {
              s.setActiveThread(t.id);
              s.setSurface("agents");
            }}
            style={{
              width: "100%",
              padding: "var(--sp-2) var(--sp-3)",
              borderBottom: "1px solid var(--tervin-line)",
              gap: "var(--sp-2)",
              textAlign: "left",
              background: t.id === s.activeThreadId ? "var(--tervin-raised)" : "transparent",
            }}
          >
            <span className={`dot dot-${status.tone}`} />
            <span className="col truncate" style={{ width: 150, flex: "none", gap: 0 }}>
              <span className="truncate" title={t.title}>
                {t.title}
              </span>
              {/* The Deck is where Threads are compared, and two Threads with
                  similar titles in different directories are otherwise identical
                  rows. Which one is pointed at your repo matters more than either
                  title. */}
              {t.info?.metadata?.cwd && (
                <span className="meta mono truncate" title={t.info.metadata.cwd}>
                  {abbreviatePath(t.info.metadata.cwd)}
                </span>
              )}
            </span>
            <span className="meta" style={{ width: 118, flex: "none" }}>
              {profile?.name ?? t.runtimeId}
            </span>
            {/* `minWidth` rather than the fixed 132 this column used to have: the rows
                still line up on it, and a Thread that also has to say `· observed`
                takes the extra width from the summary beside it. Left fixed, the
                marker would overrun the next column — and it is the half of this a
                reader cannot infer from anything else on the row. */}
            <span
              className={`meta tone-${status.tone}`}
              style={{ minWidth: 132, flex: "none" }}
              data-testid="deck-thread-state"
              title={status.note ?? undefined}
            >
              {status.label}
              {!status.enforceable && " · observed"}
            </span>
            <span className="meta truncate grow">{last?.summary ?? "—"}</span>
            {/* Not the same claim as `· observed` beside the state, and not a
                duplicate of it: this is about the session — the runtime gates its own
                tool calls and Tervin sees the outcome — while the marker is about the
                state on this row. They differ whenever Tervin is holding a request it
                can answer for a session it does not otherwise gate. */}
            {t.info?.permissions && !t.info.permissions.tervin_can_intercept && (
              <span className="chip meta" title={t.info.permissions.explanation}>
                provider-gated
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Anything blocked on the user sorts to the top. */
function rank(state: api.ThreadState): number {
  if (["waiting_for_permission", "review_required", "awaiting_input"].includes(state)) return 0;
  if (["failed", "disconnected", "interrupted"].includes(state)) return 1;
  if (state === "completed") return 3;
  return 2;
}
