/**
 * The Block card's header, drawn over the row the shell put its prompt on.
 *
 * `Tervin.dc.html` lines 217 to 224 draw it: a collapse chevron, a role avatar and label,
 * the command, the duration and a status pill. This is that row without the chevron, at the
 * one height it can have, which is a terminal row's. The element it renders into is xterm's,
 * handed over by `blockcards.ts` through a portal, and every measurement in it is relative
 * because the row is the user's font size times their line height and no constant here knows
 * what that is.
 *
 * **Nothing in this row is a control, and that is a deletion rather than an omission.** The
 * design makes the entire header a collapse control and this row carried a chevron for it.
 * Form A cannot perform that collapse: a Block's rows are xterm's and a terminal's rows are
 * contiguous, so hiding them is a curtain drawn over rows that keep their height — a finished
 * command left a tall empty rectangle where its output had been. A control that promises a
 * fold the architecture cannot do is fake parity, so it is gone. R17 in
 * `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is the record of that decision and
 * `docs/PERFORMANCE.md`'s "The glass well, form C" is the measurement of the alternative that
 * would have made the fold real. What the deletion buys is the whole row: every element here
 * is under `pointer-events: none`, so a drag that begins on the prompt row selects exactly as
 * it does with no card there at all.
 *
 * **Three deviations from the design file, each because of where this is drawn.**
 *
 * - **The state pill is the row's height rather than the design's 20px.** R4 decides it:
 *   a terminal row at the appearance default is 18.2px and the design's figure cannot be
 *   met inside the grid, so the pill — its border, its 6px corner, the dot and the word —
 *   is sized to the row it is drawn on. The height is the stylesheet's; what is here is
 *   the composition it needs.
 * - **The role pair is drawn only where a role is known, which is nowhere yet.** R5: a
 *   role is a claim about what an agent is for. Phase 3 put a `role_id` on a Task and
 *   nothing carries it onto the Thread the Task launched, so `role` is null for every
 *   Block today and this row draws no element for it. The grey `agent` that used to stand
 *   in for it is gone: an empty label is a claim, and the honest answer is the absence of
 *   the element.
 * - **The duration is absent while the command is running.** A Block that has not ended has
 *   no duration, and a figure counting up in the corner of every row of output is motion
 *   beside text somebody is reading.
 *
 * **One clause is added to the design's row**, and it is the only thing here that is not in
 * `Tervin.dc.html`: a Block longer than the pane's scrollback has lost its own first rows
 * before it ends, and the row says so. The sentence is decided once, here, from
 * `beganBeforeScrollback`. What it states is the count
 * that was observed, which is the rows still in the buffer; how many were lost is not
 * stated anywhere, because nothing counted them.
 */

import { memo } from "react";
import type { BlockStatus } from "../lib/api";
import { formatDuration } from "../lib/time";
import { RoleIcon } from "../design/tervin/roles";
import { StateGlyph } from "../design/tervin/StateGlyph";
import type { BlockRole, CardCheckpoint } from "./blockcards";

/**
 * The word each status reads as.
 *
 * A word per status and no fallback, so a sixth `BlockStatus` stops compiling rather than
 * arriving on screen as a blank chip. `unknown` says exactly that: the shell reported no
 * exit status, and inventing one would be the honesty rule's first line broken in a chip.
 */
const STATE_WORD: Record<BlockStatus, string> = {
  running: "running",
  succeeded: "done",
  failed: "failed",
  interrupted: "interrupted",
  unknown: "unknown",
};

/**
 * What the row says about a Block whose own beginning is no longer in the buffer.
 *
 * Only the rows that are here are counted, and the sentence says which end of the Block
 * they are. The number that is missing is the one nobody has: a marker disposed by a trim
 * reports no line, and `api.BlockSummary` carries `output_total` in bytes and
 * `output_truncated` as a flag, neither of which is a row count. A card that guessed one
 * would be the honesty rule broken in a clause.
 */
function trimmedNote(rows: number): string {
  // Fewer than one: the card draws no rows at all, and a count of rows that are not under
  // the header would be a number for rows the reader cannot see.
  if (rows < 1) return "began before the scrollback";
  return rows === 1
    ? "began before the scrollback; the last row is here"
    : `began before the scrollback; the last ${rows} rows are here`;
}

/**
 * What the row says about a Block whose fill the row-tint ceiling decided.
 *
 * Form A fills a Block's rows with one decoration each, under a ceiling the whole window
 * shares, so a card can be drawn over rows that carry no fill: the ceiling evicted this
 * card's rows to make room for a newer Block, or the Block is longer than the whole budget
 * and its fill stops at the budget. Either way the body does not look like its neighbours',
 * and a difference on screen with nothing said about it is the silent disabled control
 * `docs/DESIGN.md` refuses. Both numbers are observed: the tints the registry holds for this
 * card, and the rows it has.
 */
function fillNote(filled: number, rows: number): string {
  if (filled < 1) return "row fill dropped at the window's limit";
  return `row fill stops at ${filled} of ${rows} rows`;
}

export interface BlockHeaderProps {
  /** The command the shell reported, drawn as it was typed. */
  command: string;
  status: BlockStatus;
  /** How long it took, or null while it is still running or if nothing reported one. */
  durationMs: number | null;
  /** The shell's exit status, or null where none was reported. Never inferred from `status`. */
  exitCode?: number | null;
  /**
   * A Thread ran this command.
   *
   * Observed, and the row draws nothing from it. It stays in the interface because it is
   * the one fact about authorship the event vocabulary carries and because the pane hands
   * it over; what it is not is a role. See `role` and the module comment.
   */
  agent: boolean;
  /**
   * The role behind this Block, or null where none is known — which is every Block until
   * a Task's `role_id` reaches the Thread it launched. Null draws no element.
   */
  role?: BlockRole | null;
  /**
   * The Block's own first row was trimmed out of the buffer before it ended.
   *
   * The one fact that turns the clause below on. It comes from a marker xterm disposed, and
   * nothing knows what was lost with it.
   */
  beganBeforeScrollback: boolean;
  /**
   * Rows of this Block drawn under the header, its first retained row included; zero when
   * the card draws none.
   *
   * Drawn only inside the clause above, because an ordinary card's rows are under the
   * header and counting them there would be furniture. Zero rather than the buffer's
   * count when nothing is drawn, so the sentence never counts rows the reader cannot see.
   */
  rows: number;
  /**
   * Rows of this Block the row-tint ceiling left filled, or null when it decided nothing.
   *
   * Null is every ordinary card. A number is the row-tint ceiling having had to choose, and
   * zero is a real answer inside that: the card's fill was evicted whole.
   */
  filledRows: number | null;
  /**
   * The checkpoint the host wrote when this Block ended, `"live"` while it runs in a Thread
   * worktree, or null for no element (spec 017 US3). See `CardView.checkpoint`.
   */
  checkpoint?: CardCheckpoint | "live" | null;
}

export const BlockHeader = memo(function BlockHeader({
  command,
  status,
  durationMs,
  exitCode = null,
  role = null,
  beganBeforeScrollback,
  rows,
  filledRows,
  checkpoint = null,
}: BlockHeaderProps) {
  const word = STATE_WORD[status];
  const note = beganBeforeScrollback ? trimmedNote(rows) : null;
  const fill = filledRows === null ? null : fillNote(filledRows, rows);
  // A card that is nothing but this row, which since the collapse went is one thing rather
  // than two: a command that wrote no output. The box that draws the card's other three
  // edges is over rows this row already covers, so the row closes the card itself — see
  // `.block-card-header[data-closed]`.
  const closed = rows <= 1;
  return (
    <div
      className="block-card-header"
      data-status={status}
      data-closed={closed || undefined}
      data-live={status === "running" || undefined}
    >
      <span className="block-card-prompt" aria-hidden="true">
        $
      </span>
      {/* The role pair: the role's glyph and its word, with no hue of its own (phase 7
          retired the role colours). Both elements or neither. */}
      {role !== null && (
        <span className="block-card-avatar" aria-hidden="true">
          <RoleIcon role={role.icon} size={11} />
        </span>
      )}
      {role !== null && (
        <span className="block-card-role">{role.label}</span>
      )}

      <span className="block-card-command truncate" title={command}>
        {command}
      </span>

      {/* Beside the command rather than under it: the header is one terminal row tall in
          form A, and there is no second line to put a sentence on. The command is the one
          thing in the row that gives way, so a long one truncates and this stays whole. */}
      {note !== null && (
        <span className="block-card-note" title={note}>
          {note}
        </span>
      )}

      {/* The same slot as the clause above and a second element rather than a joined
          sentence: a Block can have lost its first rows to the scrollback and had its fill
          decided by the ceiling, and the two facts are about different things. */}
      {fill !== null && (
        <span className="block-card-note" title={fill}>
          {fill}
        </span>
      )}

      <span className="block-card-state">
        {/* A glyph and a word together, never a colour alone. Only a status that carries
            a number draws one: a failed Block with no reported exit says "Failed", and an
            interrupted or unknown end says so in plain words, because inventing 130 or 1
            would be the honesty rule broken in a chip. */}
        {status === "running" ? (
          <StateGlyph state="running" />
        ) : status === "succeeded" ? (
          <StateGlyph state={{ exit: 0 }} />
        ) : status === "failed" ? (
          <StateGlyph state={exitCode === null ? "failed" : { exit: exitCode }} />
        ) : (
          word
        )}
      </span>

      {/* The checkpoint, at the row's height (R4). The design's title says "written when";
          the host writes it after the Block ends, on a queue, so the title says "after".
          `cp_live` says the design's sentence for the same state (D:1342). */}
      {checkpoint !== null && (
        <span
          className="block-card-checkpoint"
          title={
            checkpoint === "live"
              ? "No checkpoint until this Block finishes."
              : `Checkpoint ${checkpoint.id}, written after this Block finished. ${checkpoint.reference}`
          }
        >
          {checkpoint === "live" ? "cp_live" : checkpoint.id}
        </span>
      )}

      {/* After the state and set off by a middle dot, with a space before the unit:
          `✓ exit 0 · 0.1 s`, the design's order (`design/screens/Main.html`). */}
      {durationMs !== null && (
        <span className="block-card-duration tabular">
          <span aria-hidden="true">· </span>
          {formatDuration(durationMs).replace(/^([\d.]+)([a-z]+)$/, "$1 $2")}
        </span>
      )}
    </div>
  );
});
