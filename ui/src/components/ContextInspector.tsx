/**
 * Zone 4: the context inspector.
 *
 * A 330px column beside the surface, opened and closed on `⌘B`. It is where you find
 * out where to go next, and then you leave — never a chat window, never permanent, and
 * never a second Agents surface. Two cards:
 *
 *  1. **The thread card.** Who is working, on what, and whether anything is waiting on
 *     you. Everything it says about state is derived through `threadStatus`, which is
 *     the same call the Deck, the Plan surface and the status rail make; nothing here
 *     is written down at insert time, because a dot that was correct when it was stored
 *     is the failure spec 15.6 exists to prevent.
 *  2. **The activity card.** The recent timeline, coloured by event kind, with the
 *     changed files pinned to the bottom. Each file crosses to Review with that file
 *     selected, which is the whole purpose of the panel: it answers "where next".
 *
 * ## It does not animate
 *
 * Nothing here declares a transition on a layout property, and that is a constraint
 * rather than an omission. A 330px column that slides reflows the terminal beside it
 * for the length of the animation, which moves text somebody is in the middle of
 * reading — the one thing a terminal must never do. Colour and opacity are free to
 * change because neither reflows anything.
 *
 * ## Answering a permission request from here
 *
 * The permission card runs `resolveApproval`, the store's one decision path, which is
 * exactly what the approval sheet calls. Three renderings, one call, one audit entry.
 * The sheet stays the default place a request appears — it carries the full disclosure
 * — and it steps aside only when the user moves that request here, because a modal
 * covering the window would otherwise make this card a control nobody can click.
 */

import { useState } from "react";
import type * as api from "../lib/api";
import {
  inspectorRequest,
  inspectorSubjectId,
  useWorkspace,
  type ThreadView,
} from "../lib/store";
import { borderForKind, threadStatus, tierRung, type ThreadStatus } from "../lib/threadstate";

/**
 * The gutter between the two cards, in pixels.
 *
 * Paper Chrome's number, and deliberately not on the 4px spacing scale: it is a seam
 * between two independent regions rather than spacing inside one, and it reads as the
 * same kind of measurement as `--surface-pad`. Spec 20 verifies it against the
 * reference build.
 */
const CARD_GAP = 12;

/**
 * How many timeline rows the activity card draws.
 *
 * `threadEvents` fetches up to 5000 for the Agents surface, and rendering all of them
 * in a column this narrow costs a layout pass every time an event arrives. Forty is
 * about three screens of this card — as far back as a glance goes — and the Thread
 * timeline is where a run is actually read.
 */
const ACTIVITY_ROWS = 40;

/**
 * How many changed files the footer lists before it stops and points at Review.
 *
 * The footer is a route, not a file tree. Twelve rows is what fits under a short
 * activity log without the card becoming a list of files with a timeline above it.
 */
const FOOTER_FILES = 12;

export function ContextInspector() {
  const s = useWorkspace();
  const subjectId = inspectorSubjectId(s);
  const thread = (subjectId ? s.threads[subjectId] : null) ?? null;
  const request = inspectorRequest(s);

  return (
    <aside
      data-testid="context-inspector"
      aria-label="Context inspector"
      className="col"
      style={{
        // Fixed: this column does not compete with the canvas for width. `minWidth` as
        // well as the basis, because a flex item's content can otherwise push past its
        // basis and take the width from the terminal one long path at a time.
        flex: "0 0 var(--inspector-w)",
        width: "var(--inspector-w)",
        minWidth: "var(--inspector-w)",
        // The container never scrolls. Each card does, which is what stops a long
        // activity log from pushing the thread card off the top of the panel.
        minHeight: 0,
        overflow: "hidden",
        gap: CARD_GAP,
      }}
    >
      <ThreadCard thread={thread} request={request} />
      <ActivityCard thread={thread} />
    </aside>
  );
}

/** The shared card frame: one border, one radius, one fill. */
const card = {
  background: "var(--tervin-panel)",
  border: "1px solid var(--tervin-line)",
  borderRadius: "var(--radius-panel)",
  minHeight: 0,
} as const;

function ThreadCard({
  thread,
  request,
}: {
  thread: ThreadView | null;
  request: api.ApprovalRequest | null;
}) {
  const s = useWorkspace();
  // Derived here, every render, from the same function every other surface calls.
  const status = thread ? threadStatus(thread, s.pendingApprovals) : null;
  // Whether the panel is on this Thread because a question was moved here rather than
  // because the user pinned it. `inspectorSubjectId` holds it for exactly that long.
  const heldByRequest =
    s.inspectorPin === null && request !== null && request.id === s.deferredApprovalId;

  return (
    <section
      data-testid="inspector-thread"
      className="col"
      style={{
        ...card,
        // Sized to its content and allowed to shrink, so a Thread with a long task
        // sentence does not take the whole column from the activity card — and, when
        // the panel is short, scrolls inside itself rather than pushing anything out.
        flex: "0 1 auto",
        overflow: "auto",
        padding: "var(--sp-3)",
        gap: "var(--sp-2)",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
        {status && <span className={`dot dot-${status.tone}`} />}
        {/*
          The agent, not the task. A Thread's name in this product *is* its task
          sentence — `task_title` is the only name it has — so putting it here as well
          as below would be the same string twice in a 330px column. The identity line
          says who is working; the sentence under it says on what.
        */}
        <span className="truncate grow" style={{ minWidth: 0 }}>
          {thread ? agentName(s, thread) : "No Thread"}
        </span>
        {thread && (
          <button
            className="btn btn-xs"
            data-testid="inspector-pin"
            aria-pressed={s.inspectorPin === thread.id}
            // A question moved here holds the panel on its Thread without a pin, so
            // releasing the pin would not release the panel. Said in the tooltip rather
            // than left to be discovered: a control whose label changes and whose effect
            // is invisible is the defect 15.4 names by name.
            title={
              s.inspectorPin === thread.id
                ? heldByRequest
                  ? "Follow the focused Thread again. The question moved here keeps this Thread in view until it is answered."
                  : "Follow the focused Thread again"
                : heldByRequest
                  ? "Keep this Thread in the inspector after the question moved here is answered"
                  : "Keep this Thread in the inspector while the focus moves"
            }
            onClick={() =>
              s.setInspectorPin(s.inspectorPin === thread.id ? null : thread.id)
            }
          >
            {s.inspectorPin === thread.id ? "Unpin" : "Pin"}
          </button>
        )}
        {/* A pinned inspector is still closable, which is what "never permanent"
            means operationally. */}
        <button
          className="btn btn-xs"
          data-testid="inspector-close"
          title="Hide the inspector"
          onClick={() => s.setInspectorOpen(false)}
        >
          Close
        </button>
      </div>

      {thread && status ? (
        <>
          <div className="row meta" style={{ gap: "var(--sp-2)" }}>
            <span title={thread.id}>
              {/* Unknown rather than assumed: capabilities arrive when the session
                  reports them, and a tier printed before then would be a claim about
                  what an agent can do, made from nothing. */}
              {thread.capabilities ? tierRung(thread.capabilities.tier) : "Tier unknown"}
              {" · "}
              {/* Four characters is enough to tell two Threads apart by eye in a panel
                  that shows one at a time; the whole id is the title. */}
              <span className="mono">{thread.id.slice(-4)}</span>
            </span>
            <span className="grow" />
            <span
              className={`tone-${status.tone}`}
              data-testid="inspector-thread-state"
              title={status.note ?? undefined}
            >
              {status.label}
              {!status.enforceable && " · observed"}
            </span>
          </div>

          <div style={{ fontSize: "var(--text-secondary)", textWrap: "pretty" }}>
            {thread.title}
          </div>

          {/* Swapped, never stacked: whichever of the two is true occupies the space,
              so nothing sits in a slot it cannot use. */}
          {request ? (
            <PermissionCard request={request} />
          ) : (
            <div className="meta" style={{ textWrap: "pretty" }}>
              {settledSentence(thread, status)}
            </div>
          )}
        </>
      ) : (
        <div className="meta" style={{ textWrap: "pretty" }}>
          The inspector follows the Thread in focus. Start one on the Agents surface, or
          select one there, and it appears here.
        </div>
      )}
    </section>
  );
}

/**
 * A request, answered from here.
 *
 * Two decisions rather than the sheet's five. The two that are the same decision every
 * time — no, and yes just this once — are here; the wider scopes and the editable
 * command change what a "yes" means, and those belong where the whole request is
 * readable. The control that goes back says so rather than being an unmarked way out.
 */
function PermissionCard({ request }: { request: api.ApprovalRequest }) {
  const s = useWorkspace();
  const [busy, setBusy] = useState(false);
  const tone = request.risk.level === "critical" ? "red" : request.risk.level === "low" ? "muted" : "amber";

  async function resolve(outcome: Record<string, unknown>) {
    setBusy(true);
    // The store's path, which is what the sheet calls. Not a closure of this
    // component's own: two closures would be two audit entries for one decision,
    // differing by however far the copies had drifted.
    await s.resolveApproval(request.id, outcome);
    setBusy(false);
  }

  return (
    <div
      data-testid="inspector-permission"
      className="col"
      style={{
        border: `1px solid var(--tervin-${tone === "muted" ? "line" : tone})`,
        borderRadius: "var(--radius-sm)",
        padding: "var(--sp-2)",
        gap: "var(--sp-2)",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)" }}>
        {/* A plain `.chip` is already muted, and `base.css` defines no `chip-muted` —
            so a low-risk request takes the base chip rather than being given a colour
            it does not mean. */}
        <span className={tone === "muted" ? "chip" : `chip chip-${tone}`}>
          {request.risk.level} risk
        </span>
        {/* The honesty rule at its smallest: an observation is never drawn as a gate,
            and the word is expandable rather than being two syllables nobody can ask
            about. */}
        {!request.interceptable && (
          <span
            className="chip"
            title="Tervin classified and recorded this action, and can stop the whole Thread, but choosing Deny here does not prevent this particular action."
          >
            observed
          </span>
        )}
      </div>

      <code
        className="mono selectable"
        style={{ fontSize: "var(--text-meta)", wordBreak: "break-word" }}
      >
        {request.action}
      </code>
      <div className="meta selectable" style={{ textWrap: "pretty" }}>
        {request.reason}
      </div>

      <div className="row" style={{ gap: "var(--sp-2)" }}>
        <button
          className="btn btn-xs btn-danger"
          data-testid="inspector-deny"
          disabled={busy}
          onClick={() => void resolve({ outcome: "deny", reason: "Denied by the user." })}
        >
          Deny
        </button>
        <button
          className="btn btn-xs btn-primary"
          data-testid="inspector-approve"
          disabled={busy}
          onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
        >
          {request.interceptable ? "Approve once" : "Acknowledge"}
        </button>
        {/* The same sentence the approval sheet shows for the same window, because it
            is the same decision taking the same round trip. Both controls above go
            dead together while it is in flight, and a card that goes quiet at the
            moment a gate is being answered reads as a card that has stopped working. */}
        {busy && (
          <span className="meta" data-testid="inspector-deciding">
            Recording your decision…
          </span>
        )}
        <span className="grow" />
        <button
          className="btn btn-xs btn-ghost"
          data-testid="inspector-full-request"
          title="The approval sheet: the risk detail, the side effects, an editable command, and the wider scopes"
          onClick={() => s.deferApproval(null)}
        >
          All decisions
        </button>
      </div>
    </div>
  );
}

function ActivityCard({ thread }: { thread: ThreadView | null }) {
  const s = useWorkspace();
  // Newest first, unlike the Thread timeline. This card has no autoscroll and is read
  // at a glance rather than followed, so the row answering "what just happened" has to
  // be the one already on screen.
  const events = thread ? [...thread.events].slice(-ACTIVITY_ROWS).reverse() : [];

  return (
    <section
      data-testid="inspector-activity"
      className="col"
      style={{
        ...card,
        // Takes whatever the thread card leaves, and never less than nothing:
        // `min-height: 0` is what lets the rows scroll instead of growing the column.
        flex: "1 1 0",
        overflow: "hidden",
        padding: "var(--sp-3)",
        gap: "var(--sp-2)",
      }}
    >
      <div className="label">Activity</div>

      <div style={{ flex: "1 1 auto", overflow: "auto", minHeight: 0 }}>
        {events.length === 0 ? (
          <div className="meta" style={{ textWrap: "pretty" }}>
            {thread
              ? "Nothing has happened on this Thread yet."
              : "No Thread in focus, so there is no activity to show."}
          </div>
        ) : (
          events.map((event) => <ActivityRow key={event.id} event={event} />)
        )}
      </div>

      <ChangedFiles gitStatus={s.gitStatus} />
    </section>
  );
}

function ActivityRow({ event }: { event: api.TervinEvent }) {
  return (
    <div
      data-testid="inspector-activity-row"
      data-event-kind={event.payload.type}
      style={{
        borderLeft: `2px solid ${borderForKind(event.payload.type)}`,
        padding: "2px var(--sp-2)",
        marginBottom: 2,
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "flex-start" }}>
        <span className="meta tabular" style={{ flex: "none" }}>
          {new Date(event.ts).toLocaleTimeString([], { hour12: false })}
        </span>
        {/* The kind is the colour of the rule and the row's own title. A 330px column
            cannot hold the timestamp, the kind and the summary, and of the three the
            summary is the one that says what happened. */}
        <span
          className="grow"
          style={{ fontSize: "var(--text-meta)", wordBreak: "break-word" }}
          title={event.payload.type}
        >
          {event.summary}
        </span>
      </div>
    </div>
  );
}

/**
 * The changed-file footer, and the panel's one act of navigation.
 *
 * Pinned to the bottom with `margin-top: auto` so it is in the same place whether the
 * activity log is long or empty. Clicking a file selects it *and* switches surface,
 * which is why the selection lives in the store: Review mounts fresh every visit, and
 * a panel holding its selection locally would open on the first file in the list
 * rather than the one that was clicked.
 */
function ChangedFiles({ gitStatus }: { gitStatus: api.RepoStatus | null }) {
  const s = useWorkspace();
  const files = gitStatus?.files ?? [];

  return (
    <div
      data-testid="inspector-changed-files"
      className="col"
      style={{
        marginTop: "auto",
        flex: "none",
        gap: 2,
        paddingTop: "var(--sp-2)",
        borderTop: "1px solid var(--tervin-line)",
      }}
    >
      <div className="label">Changed files</div>
      {!gitStatus ? (
        // Two cases Tervin cannot tell apart — not a repository, and a call that
        // failed — so it says what it has rather than picking one.
        <div className="meta">No git status.</div>
      ) : files.length === 0 ? (
        <div className="meta">No uncommitted changes.</div>
      ) : (
        <>
          {files.slice(0, FOOTER_FILES).map((file) => {
            // `git status` reports a wholly-untracked directory as one entry ending in a
            // slash, and there is no diff of a directory to open. Promising one and then
            // showing whichever file Review had to hand is the failure this row is being
            // corrected for; it crosses to Review with nothing selected instead, and
            // Review lists the files inside it.
            const directory = file.path.endsWith("/");
            return (
            <button
              key={file.path}
              className="row"
              data-testid="inspector-changed-file"
              style={{
                width: "100%",
                gap: "var(--sp-2)",
                textAlign: "left",
                padding: "1px 0",
              }}
              title={
                directory
                  ? `Everything untracked under ${file.path}, in Review`
                  : `Open ${file.path} in Review`
              }
              onClick={() => {
                s.setReviewFile(directory ? null : file.path);
                s.setSurface("review");
              }}
            >
              <span className="meta" style={{ width: 10, flex: "none" }}>
                {markerFor(file)}
              </span>
              {/* Truncated at the end and titled with the whole path, which is what
                  the Review tree does with the same strings — two renderings of one
                  list that clipped differently would be harder to match up by eye than
                  either is to read. */}
              <span className="mono truncate grow" style={{ fontSize: "var(--text-meta)" }}>
                {file.path}
              </span>
            </button>
            );
          })}
          {files.length > FOOTER_FILES && (
            <button
              className="meta"
              data-testid="inspector-all-files"
              style={{ textAlign: "left" }}
              onClick={() => s.setSurface("review")}
              title="Every changed file, with its diff"
            >
              {files.length - FOOTER_FILES} more in Review
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** The profile's name if the workspace knows it, and the runtime's id if it does not. */
function agentName(s: ReturnType<typeof useWorkspace.getState>, thread: ThreadView): string {
  return s.agents?.profiles.find((p) => p.id === thread.profileId)?.name ?? thread.runtimeId;
}

/**
 * What the card says when there is nothing to decide.
 *
 * Written from the derived state rather than stored with the Thread, and deliberately
 * short of a claim in the two cases where Tervin does not know: a Thread waiting for a
 * permission Tervin has no request for is a gate this panel cannot describe, and a
 * Thread in `unknown` has said nothing at all.
 *
 * **The permission sentence names no decider, and that is the correction.** It used to
 * say the runtime was deciding, inferred from `pendingApprovals` holding nothing for
 * this Thread — which is an absence, not evidence. Two ordinary things produce that
 * absence while Tervin is in fact holding the request: `permission.requested` and the
 * state change arrive on different channels, so between the state landing and
 * `refreshApprovals` returning the list is empty on every single request; and
 * `refreshApprovals` treats a failed call as non-fatal, so one of those leaves it empty
 * until the next event. Either way the panel whose subject is the gate would be
 * announcing that there is no gate.
 */
function settledSentence(thread: ThreadView, status: ThreadStatus): string {
  switch (thread.state) {
    case "waiting_for_permission":
      return "Waiting for permission. Tervin has no request for this Thread, so the question is not one this panel can show.";
    case "awaiting_input":
      return "The agent asked a question. The composer on the Agents surface is where it is answered.";
    case "review_required":
      return "Finished and waiting on a review of what it changed.";
    case "completed":
      return "Finished. Nothing is waiting on you.";
    case "failed":
      return "Failed. The timeline on the Agents surface carries the reason.";
    case "interrupted":
      return "Stopped. Nothing is waiting on you.";
    case "disconnected":
      return "The session ended. Nothing is waiting on you.";
    case "unknown":
      return "Tervin has not heard from this Thread.";
    case "idle":
      return "Idle. Nothing is waiting on you.";
    default:
      // `running` and `starting`, and anything a newer runtime adds: the derived label
      // is the honest answer, and it is one this file did not have to be taught.
      return `${status.label.charAt(0).toUpperCase()}${status.label.slice(1)}. Nothing is waiting on you.`;
  }
}

/** The one-character change marker, worktree first: it is what is on disk now. */
function markerFor(file: api.FileStatus): string {
  const kind = file.worktree_change ?? file.index_change;
  const map: Record<string, string> = {
    added: "A",
    modified: "M",
    deleted: "D",
    renamed: "R",
    copied: "C",
    type_changed: "T",
    untracked: "?",
    unmerged: "!",
  };
  return kind ? (map[kind] ?? "M") : "M";
}
