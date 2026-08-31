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
 * Spec 20.11 made that the whole product's rule rather than this panel's, so the
 * constraint is now enforced from outside as well as observed here: `design/motion.test.ts`
 * fails on a transition naming a layout property wherever it is written.
 *
 * ## Answering a permission request from here
 *
 * The permission card runs `resolveApproval`, the store's one decision path, which is
 * exactly what the approval sheet calls. Three renderings, one call, one audit entry.
 * The sheet stays the default place a request appears — it carries the full disclosure
 * — and it steps aside only when the user moves that request here, because a modal
 * covering the window would otherwise make this card a control nobody can click.
 *
 * ## Two tenants, and the rule for which one gets the column
 *
 * There is a second subject now. History's list draws a row's detail here rather than
 * under the row, because opening a row in place pushed every row below it down the page.
 * So this column shows either a Thread or a Block, and it needs a rule rather than
 * whichever wrote last.
 *
 * **A Block gets the column only on History, and only when no question is on it.**
 * `inspectorBlockId` in the store is that rule, and both halves of it are load-bearing:
 *
 *  - **Only on History.** This column is beside whatever is on screen, so a Block card
 *    left standing beside the Terminal surface would describe a row nobody can see. The
 *    selection is *kept* while you are away rather than cleared, so returning to History
 *    puts you back on the row you were reading — and it is resolved against the rows the
 *    last query returned, so one that fell out of the list resolves to nothing rather
 *    than to a card that has quietly stopped agreeing with the list beside it.
 *  - **Only when no question is on it.** A permission request the user moved here
 *    outranks a row they selected, and this is not a taste about layout.
 *    `approvalSheetOpen` keeps the modal off the screen *exactly while* this panel is
 *    showing that request, so a Block card drawn over the thread card would leave a
 *    pending request with no rendering anywhere in the product. History is told the same
 *    answer by the same function and opens the row in its list instead, saying which of
 *    the three conditions took the column.
 *
 * The Thread is the default subject and never has to ask for the column back: the moment
 * `inspectorBlockId` answers null — a surface change, a question arriving, a query that
 * dropped the row — the thread card is what is drawn.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import {
  describeError,
  inspectorBlockId,
  inspectorRequest,
  inspectorSubjectId,
  useWorkspace,
  type ThreadView,
} from "../lib/store";
import { t } from "../lib/strings";
import { borderForKind, threadStatus, tierRung, type ThreadStatus } from "../lib/threadstate";
import {
  countOf,
  formatBytes,
  formatDuration,
  OUTPUT_BOX,
  toneForStatus,
  truncationReason,
} from "./BlocksPanel";
import { Shortcut } from "./Shortcut";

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

/**
 * How wide the one-character change marker is drawn, in pixels.
 *
 * A fixed column so the paths beside it start on one edge, which is the whole reason
 * the marker is not simply prefixed to the string. It has no `overflow` rule, so a
 * marker wider than the column paints into the gap after it rather than truncating —
 * and the eight characters `markerFor` can return are drawn in `.meta`, which is the
 * interface sans and not the terminal's face, so the column cannot move when somebody
 * changes their font. `design/columns.test.ts` measures the widest of the eight out of
 * the bundled `woff2` against this number, for the reason it measures the other four:
 * a column set by eye against a face the repository did not bundle is a number nobody
 * has ever checked.
 */
const MARKER_COLUMN = 11;

export function ContextInspector() {
  const s = useWorkspace();
  const subjectId = inspectorSubjectId(s);
  const thread = (subjectId ? s.threads[subjectId] : null) ?? null;
  const request = inspectorRequest(s);
  // The other tenant. Resolved out of the rows in hand rather than stored as a copy of
  // one — see the tenancy rule at the top of this file for why both halves of
  // `inspectorBlockId` matter, and why a Block that is no longer in the query is drawn
  // as no Block at all rather than as a card that has stopped matching the list.
  const blockId = inspectorBlockId(s);
  const block = blockId === null ? null : (s.blocks.find((b) => b.id === blockId) ?? null);

  return (
    <aside
      data-testid="context-inspector"
      aria-label={t("inspector.label")}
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
        // The gutter between the two cards. This was a named constant holding a bare
        // 12, argued as "Paper Chrome's number, deliberately not on the 4px spacing
        // scale" and calling itself a seam. Both halves stopped being true: the scale
        // is 2/4/6/8/10/12/13/16/20/26 and has been since spec 20.7 moved 11 to 12, so
        // the number is a rung and reads one; and "seam" in Paper Chrome's vocabulary
        // is the teal line in the mark, which is the last entry in the accent
        // discipline's list of places teal may appear and has nothing to do with a
        // gutter. A constant is what a value gets when no token holds it, and one does.
        gap: "var(--sp-5)",
      }}
    >
      {/* Swapped, never stacked, which is the same argument the thread card makes about
          its own two halves one level down: this column is 330px, and two subjects in it
          would be two cramped panels rather than one readable one. */}
      {block !== null ? (
        <BlockCard block={block} />
      ) : (
        <>
          <ThreadCard thread={thread} request={request} />
          <ActivityCard thread={thread} />
        </>
      )}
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

/**
 * How long a Block stays selected before its full output is read, in milliseconds.
 *
 * The bound on the one cost this feature could have added. `BlockSummary` carries a
 * preview and nothing else, so the whole output is a `block_output` call across the IPC
 * boundary — which the inline body paid once per *press*, and a keyboard walk down forty
 * rows would otherwise pay forty times for thirty-nine rows nobody stopped on.
 *
 * 200 is read off the key repeat rather than chosen: macOS repeats a held arrow every
 * 15ms at its fastest setting and every ~90ms at its default, so any window past 90 —
 * and comfortably past — coalesces a held `ArrowDown` into one read of the row it stops
 * on. The ceiling is the other end: a pointer click is a stop by definition, and past
 * about a quarter of a second the answer stops reading as the answer to the press. 200
 * clears the repeat and stays under that.
 *
 * The preview is drawn immediately in the meantime and says that is what it is, so the
 * wait is never an empty box.
 */
const OUTPUT_SETTLE_MS = 200;

/**
 * Outputs already read, by Block id.
 *
 * The *promise* rather than the text, for `explanationFor`'s reason one file over: a map
 * of settled values misses while an answer is in flight. A failed read is forgotten
 * rather than remembered, so a spill file that was unreadable for one moment is retried
 * by the next selection instead of being silently written off for the life of the window.
 *
 * Eight, and the number is bounded by *memory* rather than by hit rate, which is the
 * difference from the 512-entry explanation cache beside it. An explanation is a
 * sentence; an output is a whole command's stored bytes, up to the capture limit. Eight
 * is enough to make walking back and forth over a handful of rows free and small enough
 * that the worst case is a few megabytes rather than a hundred. Oldest first, which a
 * `Map` gives for nothing by preserving insertion order.
 */
const OUTPUT_CACHE_ENTRIES = 8;
const outputs = new Map<string, Promise<string>>();

function outputFor(blockId: string): Promise<string> {
  const asked = outputs.get(blockId);
  if (asked !== undefined) return asked;

  const answer = api.blockOutput(blockId);
  answer.catch(() => outputs.delete(blockId));

  if (outputs.size >= OUTPUT_CACHE_ENTRIES) {
    const oldest = outputs.keys().next();
    if (!oldest.done) outputs.delete(oldest.value);
  }
  outputs.set(blockId, answer);
  return answer;
}

/**
 * The selected Block's full output, once the selection has stopped moving.
 *
 * Returns nothing for a Block it has not answered for yet, which the card draws as the
 * preview it already had. The id is carried in the state and compared on the way out
 * because a selection can change between a render and the effect that follows it, and
 * without the comparison the panel would show the previous Block's output under the new
 * Block's command for one frame — a card that is wrong for a moment is worse than one
 * that is incomplete for a moment.
 */
function useBlockOutput(blockId: string): { text: string | null; error: string | null } {
  const [answer, setAnswer] = useState<{
    id: string;
    text: string | null;
    error: string | null;
  }>({ id: blockId, text: null, error: null });

  useEffect(() => {
    let live = true;
    const handle = setTimeout(() => {
      outputFor(blockId)
        .then((text) => {
          if (live) setAnswer({ id: blockId, text, error: null });
        })
        .catch((e) => {
          // Said, not swallowed, and said in the card rather than on the notice rail:
          // the spill file may simply have been cleaned up, which is ordinary, and a
          // notice per row walked past would be a rail of them. What is not acceptable
          // is the preview standing in silently — line counts and "the whole output"
          // would both then be claims about a text nobody read.
          if (live) setAnswer({ id: blockId, text: null, error: describeError(e) });
        });
    }, OUTPUT_SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(handle);
    };
  }, [blockId]);

  return answer.id === blockId
    ? { text: answer.text, error: answer.error }
    : { text: null, error: null };
}

/**
 * One Block, selected in History's list and read here.
 *
 * Two cards, which is the column's own rhythm: what the command was and how it went,
 * then what it printed. The command is the first thing in it and is drawn in full,
 * because this panel's whole job is to still be trustworthy after the list beside it has
 * scrolled — a card headed only "Block" is a card you have to go and check.
 *
 * Everything on it is read off `BlockSummary`, which the list already had, except the
 * output — see {@link OUTPUT_SETTLE_MS} for what that costs and how it is bounded.
 */
function BlockCard({ block }: { block: api.BlockSummary }) {
  const s = useWorkspace();
  const { text, error } = useBlockOutput(block.id);
  const shown = text ?? block.preview;

  return (
    <>
      <section
        data-testid="inspector-block"
        className="col"
        style={{ ...card, flex: "0 1 auto", overflow: "auto", padding: "var(--sp-3)", gap: "var(--sp-2)" }}
      >
        <div className="row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
          {/* The row's own marker, in the row's own colour, named for a listener. A
              status that reaches a screen reader as a colour is the defect `BlockRow`
              was corrected for; the card copied the correction rather than the bug. */}
          <span
            className={`dot dot-${toneForStatus(block.status)}`}
            role="img"
            aria-label={block.status}
            title={block.status}
          />
          <span className="label grow" style={{ minWidth: 0 }}>
            {t("inspector.block.label")}
          </span>
          <button
            className="btn btn-xs"
            data-testid="inspector-block-clear"
            title={t("inspector.block.clear.why")}
            onClick={() => s.setHistoryBlock(null)}
          >
            {t("inspector.block.clear")}
          </button>
          {/* The same control the thread card carries, for the same reason and with the
              same label: a panel with a subject on it is still closable. */}
          <button
            className="btn btn-xs"
            data-testid="inspector-close"
            aria-label={t("inspector.close")}
            title={t("inspector.close")}
            onClick={() => s.setInspectorOpen(false)}
          >
            {t("inspector.close.label")}
          </button>
        </div>

        {/* The subject, named. `.command-echo` is the product's slab for a command
            quoted inside chrome — the well's own material, so the command reads the same
            here as it does in the pane it was typed in. Wrapped rather than truncated,
            unlike the row: the row has a hundred neighbours and this has none, and a
            command clipped in the one place that exists to identify it would defeat the
            panel. */}
        <code
          className="command-echo selectable"
          data-testid="inspector-block-command"
          style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
        >
          {block.command || t("block.noCommand")}
        </code>

        {/* The outcome, in the order the row draws it so the two readings of one Block
            agree: when it ran, how long it took, how it ended, how much it printed. */}
        <div className="row meta" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="tabular">{new Date(block.started_at).toLocaleString()}</span>
          {block.duration_ms !== null && (
            <span className="tabular">{formatDuration(block.duration_ms)}</span>
          )}
          {block.exit_code !== null ? (
            <span className="tabular">exit {block.exit_code}</span>
          ) : (
            block.thread_id !== null &&
            block.status !== "running" && (
              <span title={t("block.noExitStatus.why")}>{t("block.noExitStatus")}</span>
            )
          )}
          <span className="tabular">{formatBytes(block.output_total)}</span>
        </div>

        {/* Where it ran. The directory is truncated with the whole path in its `title`,
            which is `ChangedFiles`' answer to the same problem in the same column: a
            path is not Tervin's to bound. */}
        <div className="row meta" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
          <span className="mono truncate" style={{ minWidth: 0 }} title={block.cwd}>
            {block.cwd}
          </span>
          {block.git_branch && <span className="mono">{block.git_branch}</span>}
          {/* The unreported case says so rather than being drawn as this machine, which
              is `hostLabel`'s rule and the one sentence it must not lose. */}
          <span
            className={block.host === "" ? "mono dim" : "mono"}
            data-testid="inspector-block-host"
            title={
              block.host === "" ? t("block.host.unknown") : t("block.host.recorded", { host: block.host })
            }
          >
            {block.host === "" ? "unknown" : block.host}
          </span>
        </div>

        {(block.tests !== null || block.error_count > 0 || block.warning_count > 0) && (
          <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
            {block.tests && (
              <span className={`chip tabular tone-${block.tests.failed > 0 ? "red" : "green"}`}>
                {block.tests.failed > 0
                  ? `${block.tests.failed} failing`
                  : `${block.tests.passed} passed`}
              </span>
            )}
            {/* `countOf` and not an interpolated plural: the errors chip read "1 errors"
                for a release because its noun was written into the string, and a second
                copy of that string here is a second chance to get it wrong. */}
            {block.error_count > 0 && (
              <span className="chip tone-red tabular">{countOf(block.error_count, "error")}</span>
            )}
            {block.warning_count > 0 && (
              <span className="chip tone-amber tabular">
                {countOf(block.warning_count, "warning")}
              </span>
            )}
          </div>
        )}

        {block.note !== null && block.note !== "" && (
          // Read-only here, and the field that writes one stays on the row's own body.
          // A note is written once and read often, and a text input in a panel that
          // follows a moving selection is an edit waiting to be lost to an arrow key.
          <div>
            <div className="label">{t("inspector.block.note")}</div>
            <div className="meta selectable" style={{ textWrap: "pretty" }}>
              {block.note}
            </div>
          </div>
        )}
      </section>

      <section
        data-testid="inspector-block-output"
        className="col"
        style={{ ...card, flex: "1 1 0", overflow: "hidden", padding: "var(--sp-3)", gap: "var(--sp-2)" }}
      >
        <div className="label">{t("inspector.block.output")}</div>

        {shown === "" ? (
          <div className="meta">{t("inspector.block.empty")}</div>
        ) : (
          <pre
            className="mono selectable"
            data-testid="inspector-block-text"
            // The list's own output slab, imported rather than rewritten, with the
            // height it caps at given back: this card is already inside a column that
            // scrolls its own sections, so a second 320px ceiling would clip the text
            // twice. There is no line gutter and no annotating here — a line number is
            // counted over the full output, and this box is showing the preview until
            // the read lands. Annotation stays where the whole text is guaranteed.
            style={{
              ...OUTPUT_BOX,
              // The box takes the card instead of capping at 320: this card is the one
              // that grows, and a second ceiling inside it would leave a band of panel
              // under a scroller that had already stopped. `minHeight: 0` is what lets
              // it scroll rather than grow — the same declaration the activity card
              // needs one section over, for the same reason.
              maxHeight: "none",
              flex: "1 1 auto",
              minHeight: 0,
              margin: 0,
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {shown}
          </pre>
        )}

        {/* What that text is, always said. Three states, and they are three facts rather
            than three flavours of one: a bounded head of the output, the whole of it, or
            the bounded head standing in because the whole could not be read. */}
        <div
          className={`meta${error !== null ? " tone-amber" : ""}`}
          data-testid="inspector-block-provenance"
          style={{ textWrap: "pretty" }}
        >
          {error !== null
            ? t("inspector.block.unreadable", { reason: error })
            : text === null
              ? t("inspector.block.reading")
              : t("inspector.block.full")}
          {block.output_truncated && ` ${truncationReason(block)}`}
        </div>
      </section>
    </>
  );
}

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
        {/* Hidden rather than named, and the row it is on is why the answer is not the
            one `BlockRow` above got: `status.label` is drawn a row further down, on the
            same `status` this dot is drawn from, so a listener already has the word.
            Naming it here would say the state twice on one card. */}
        {status && <span className={`dot dot-${status.tone}`} aria-hidden="true" />}
        {/*
          The agent, not the task. A Thread's name in this product *is* its task
          sentence — `task_title` is the only name it has — so putting it here as well
          as below would be the same string twice in a 330px column. The identity line
          says who is working; the sentence under it says on what.
        */}
        <span className="truncate grow" style={{ minWidth: 0 }}>
          {thread ? agentName(s, thread) : t("inspector.noThread")}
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
                  ? t("inspector.pin.unpinHeld")
                  : t("inspector.pin.unpin")
                : heldByRequest
                  ? t("inspector.pin.pinHeld")
                  : t("inspector.pin.pin")
            }
            onClick={() =>
              s.setInspectorPin(s.inspectorPin === thread.id ? null : thread.id)
            }
          >
            {s.inspectorPin === thread.id ? t("inspector.pin.on") : t("inspector.pin.off")}
          </button>
        )}
        {/* A pinned inspector is still closable, which is what "never permanent"
            means operationally. */}
        <button
          className="btn btn-xs"
          data-testid="inspector-close"
          // Named for a rotor rather than for a glance. Spec 20.12 expected to find a
          // bare `×` here, as the v3 build draws it; what shipped is the word, which is
          // already the harder half. What the word alone does not say is *which* thing
          // closes — a screen reader listing the workspace's controls hears "Close" from
          // this button and "Close <tab name>" from every tab in the strip above, so the
          // one that is not about a tab is the one that sounds ambiguous. The label
          // opens with the visible word, which is WCAG 2.5.3's requirement and also what
          // lets "click Close" mean the same thing to both kinds of user.
          aria-label={t("inspector.close")}
          title={t("inspector.close")}
          onClick={() => s.setInspectorOpen(false)}
        >
          {t("inspector.close.label")}
        </button>
      </div>

      {thread && status ? (
        <>
          <div className="row meta" style={{ gap: "var(--sp-2)" }}>
            <span title={thread.id}>
              {/* Unknown rather than assumed: capabilities arrive when the session
                  reports them, and a tier printed before then would be a claim about
                  what an agent can do, made from nothing. */}
              {thread.capabilities ? tierRung(thread.capabilities.tier) : t("inspector.tierUnknown")}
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
      className="permission-card"
      // The colour of the edge and nothing else about it: `.permission-card` owns the
      // corner, the inset and the border's width, which is what stops a second one
      // arriving two pixels thicker. The pixel that moved is the corner — from the
      // control rung, which is a button's, to the inner-card rung this has always been.
      //
      // The `low` arm names `--tervin-line` rather than leaving the colour off, and
      // that is the difference from the approval sheet, which is an `.overlay-surface`
      // and lets the stylesheet's own edge stand. There is no risk-free permission
      // card: low is a level, not an absence of one, so every level is written here.
      style={{ borderColor: `var(--tervin-${tone === "muted" ? "line" : tone})` }}
    >
      <div className="row" style={{ gap: "var(--sp-2)" }}>
        {/* A plain `.chip` is already muted, and `base.css` defines no `chip-muted` —
            so a low-risk request takes the base chip rather than being given a colour
            it does not mean. */}
        <span className={tone === "muted" ? "chip" : `chip chip-${tone}`}>
          {t("inspector.risk", { level: request.risk.level })}
        </span>
        {/* The honesty rule at its smallest: an observation is never drawn as a gate,
            and the word is expandable rather than being two syllables nobody can ask
            about. */}
        {!request.interceptable && (
          <span
            className="chip"
            title={t("inspector.observed.why")}
          >
            {t("inspector.observed")}
          </span>
        )}
      </div>

      {/*
        The command echo: spec 20.9's named slab, drawn on the well's material inside
        chrome so a command quoted here reads the same as the command in the pane, under
        either chrome.

        `{request.action}` and nothing else. The string is the runtime's, unexpanded —
        `sqlx migrate run --database-url $DATABASE_URL` shows the variable and never its
        contents, and there is no code path here that could find the contents even if
        somebody wanted them. That is the rule this component exists to hold: the
        tempting change is to resolve the variable so the reader sees what will really
        run, and it puts a credential in a screenshot.
      */}
      <code className="command-echo selectable" data-testid="inspector-command">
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
          onClick={() => void resolve({ outcome: "deny", reason: t("inspector.deny.reason") })}
        >
          {t("inspector.deny")}
        </button>
        <button
          className="btn btn-xs btn-primary"
          data-testid="inspector-approve"
          disabled={busy}
          onClick={() => void resolve({ outcome: "approve", scope: { scope: "once" } })}
        >
          {request.interceptable ? t("inspector.approve") : t("inspector.acknowledge")}
        </button>
        {/* The same sentence the approval sheet shows for the same window, because it
            is the same decision taking the same round trip. Both controls above go
            dead together while it is in flight, and a card that goes quiet at the
            moment a gate is being answered reads as a card that has stopped working. */}
        {busy && (
          <span className="meta" data-testid="inspector-deciding">
            {t("inspector.deciding")}
          </span>
        )}
        <span className="grow" />
        <button
          className="btn btn-xs btn-ghost"
          data-testid="inspector-full-request"
          // The four things the sheet holds used to be listed here — the risk detail,
          // the side effects, an editable command, the wider scopes. Two of them are the
          // reason to press this from a card that offers only deny and approve-once, and
          // the other two are what any approval sheet has. The tooltip names the two that
          // are missing from this card and stops.
          // The four things the sheet holds used to be listed here — the risk detail,
          // the side effects, an editable command, the wider scopes. Two of them are the
          // reason to press this from a card that offers only deny and approve-once, and
          // the other two are what any approval sheet has. The tooltip names the two that
          // are missing from this card and stops.
          title={t("inspector.allDecisions.why")}
          onClick={() => s.deferApproval(null)}
        >
          {t("inspector.allDecisions")}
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
      <div className="label">{t("inspector.activity")}</div>

      <div style={{ flex: "1 1 auto", overflow: "auto", minHeight: 0 }}>
        {events.length === 0 ? (
          // `.empty-row` rather than `.empty`: this is one list inside a 330px column
          // that has a header above it and the changed files below it, so the
          // surface-level 26px inset would push both of them out of view to say that
          // one of the three is empty.
          <div className="empty-row" data-testid="inspector-activity-empty">
            {thread ? (
              "Nothing has happened on this Thread yet. Every file it reads, command it runs and permission it asks for is drawn here as it happens."
            ) : (
              <>
                No Thread in focus, so there is no activity to show.{" "}
                <Shortcut action="surface.agents" otherwise="The surface switcher above" />{" "}
                opens Agents, where a Thread starts.
              </>
            )}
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
      className="event-row"
      data-event-kind={event.payload.type}
      // The Thread timeline's row, in a 330px column. It used to write its own
      // geometry two pixels tighter than the timeline's, which was drift rather than
      // density: nothing anywhere argued for the difference, and the two are one rule
      // now. Only the marker's colour is this row's, because it is the event's kind.
      style={{ borderLeftColor: borderForKind(event.payload.type) }}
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
        gap: "var(--sp-0)",
        paddingTop: "var(--sp-2)",
        borderTop: "1px solid var(--tervin-line)",
      }}
    >
      <div className="label">{t("inspector.changedFiles")}</div>
      {!gitStatus ? (
        // Two cases Tervin cannot tell apart — not a repository, and a call that
        // failed — so it says what it has rather than picking one.
        <div className="meta">{t("inspector.noGitStatus")}</div>
      ) : files.length === 0 ? (
        <div className="meta">{t("inspector.noChanges")}</div>
      ) : (
        <>
          {files.slice(0, FOOTER_FILES).map((file) => {
            // `git status` reports a wholly-untracked directory as one entry ending in a
            // slash, and there is no diff of a directory to open. Promising one and then
            // showing whichever file Review had to hand is the failure this row is being
            // corrected for; it crosses to Review with nothing selected instead, and
            // Review lists the files inside it.
            const directory = file.path.endsWith("/");
            // `.file-link` is the product's one sanctioned use of teal as *text*, and it
            // is sanctioned here because these rows leave the surface: every other line
            // in this panel describes the Thread on screen, and one of these crosses to
            // Review with the file selected. The exception is written down at the rule in
            // `base.css` and in `docs/COMPONENTS.md`, because an exception nobody can find
            // is one everybody copies. Zero padding is part of the pin — the 2px between
            // rows is the column's own `gap`, so a second list of these cannot arrive with
            // a different rhythm.
            return (
            <button
              key={file.path}
              className="file-link"
              data-testid="inspector-changed-file"
              title={
                directory
                  ? t("inspector.openDirectory", { path: file.path })
                  : t("inspector.openFile", { path: file.path })
              }
              onClick={() => {
                s.setReviewFile(directory ? null : file.path);
                s.setSurface("review");
              }}
            >
              <span className="meta" style={{ width: MARKER_COLUMN, flex: "none" }}>
                {markerFor(file)}
              </span>
              {/* Truncated at the end and titled with the whole path.
                  Review's tree draws the same strings and stopped clipping this way in
                  spec 20.10.4: its column is 236 and this one is 330, which is argued
                  at `--inspector-w` as the width a path row needs to tell two files in
                  the same directory apart — so end-clipping here usually clips nothing,
                  and at 236 it took the file name off every row. `.path-label` is what
                  the narrower column wears; the note at `--review-tree-w` has the rest. */}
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
              title={t("inspector.allFiles")}
            >
              {t("inspector.moreFiles", { n: files.length - FOOTER_FILES })}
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
      return t("inspector.state.waitingForPermission");
    case "awaiting_input":
      return t("inspector.state.awaitingInput");
    case "review_required":
      return t("inspector.state.reviewRequired");
    case "completed":
      return t("inspector.state.completed");
    case "failed":
      return t("inspector.state.failed");
    case "interrupted":
      return t("inspector.state.interrupted");
    case "disconnected":
      return t("inspector.state.disconnected");
    case "unknown":
      return t("inspector.state.unknown");
    case "idle":
      return t("inspector.state.idle");
    default:
      // `running` and `starting`, and anything a newer runtime adds: the derived label
      // is the honest answer, and it is one this file did not have to be taught.
      return t("inspector.state.derived", {
        label: `${status.label.charAt(0).toUpperCase()}${status.label.slice(1)}`,
      });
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
