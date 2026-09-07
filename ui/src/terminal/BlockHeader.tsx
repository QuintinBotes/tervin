/**
 * The Block card's header, drawn over the row the shell put its prompt on.
 *
 * `Tervin.dc.html` lines 217 to 224 draw it: a collapse chevron, a role avatar and label,
 * the command, the duration and a status pill. This is that row, at the one height it can
 * have, which is a terminal row's. The element it renders into is xterm's, handed over by
 * `blockcards.ts` through a portal, and every measurement in it is relative because the row
 * is the user's font size times their line height and no constant here knows what that is.
 *
 * **Pointer events split, and the split is the whole reason the row is not one button.**
 * The design makes the entire header the collapse control. Here the header is drawn *over*
 * a real row of a real terminal, and a full-width control on it would mean a drag that
 * began on the prompt row selected nothing. So the chevron takes the clicks and the rest of
 * the row is `pointer-events: none`, which leaves a selection starting on the prompt row
 * working exactly as it does with no card there at all.
 *
 * **Three deviations from the design file, each because of where this is drawn.**
 *
 * - **The state is a dot and a word, not the 20px pill.** `--h-20` does not fit inside a
 *   terminal row, which at the appearance default is a little over eighteen pixels, so a
 *   pill on the scale would push the row's own text out of the box it is drawn in. Glow's
 *   `Pill` is also chrome-coloured and this row is on the well, where a chrome colour is
 *   near-black ink under Paper. The word is the statement either way, which is the design's
 *   own rule for a state; what is given up is the border and the fill around it.
 * - **The role avatar and label are drawn only for a Block a Thread ran.** Nothing in the
 *   event vocabulary carries a role yet, which is the same reason `useThreads.ts` gives
 *   where it draws `custom` for every Thread, and a command you typed needs no badge saying
 *   you typed it.
 * - **The duration is absent while the command is running.** A Block that has not ended has
 *   no duration, and a figure counting up in the corner of every row of output is motion
 *   beside text somebody is reading.
 */

import { memo } from "react";
import type { BlockStatus } from "../lib/api";
import { formatDuration } from "../lib/time";
import { IconChevron, RoleIcon } from "../design/glow/icons";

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

export interface BlockHeaderProps {
  /** The command the shell reported, drawn as it was typed. */
  command: string;
  status: BlockStatus;
  /** How long it took, or null while it is still running or if nothing reported one. */
  durationMs: number | null;
  collapsed: boolean;
  /** A Thread ran this command. See the module comment. */
  agent: boolean;
  onToggle: () => void;
}

export const BlockHeader = memo(function BlockHeader({
  command,
  status,
  durationMs,
  collapsed,
  agent,
  onToggle,
}: BlockHeaderProps) {
  const word = STATE_WORD[status];
  return (
    <div className="block-card-header" data-status={status}>
      <button
        type="button"
        className="block-card-toggle"
        data-testid="block-card-toggle"
        // The command rather than "collapse", because a pane holds a column of these and
        // a screen reader hearing "collapse" eleven times has been told nothing. The word
        // for the action is in `aria-expanded`, which is what the control is for.
        aria-label={command}
        aria-expanded={!collapsed}
        onClick={onToggle}
      >
        <IconChevron size={11} className={collapsed ? "block-card-chevron" : "block-card-chevron is-open"} />
      </button>

      {agent && (
        <span className="block-card-avatar" aria-hidden="true">
          <RoleIcon role="custom" size={11} />
        </span>
      )}
      {agent && <span className="block-card-role">agent</span>}

      <span className="block-card-command truncate" title={command}>
        {command}
      </span>

      {durationMs !== null && (
        <span className="block-card-duration tabular">{formatDuration(durationMs)}</span>
      )}

      <span className="block-card-state">
        {/* The colour on the word rather than the statement itself, which is what
            `design/dots.test.ts` requires every dot in the product to declare. */}
        <span className="dot block-card-dot" aria-hidden="true" />
        {word}
      </span>
    </div>
  );
});
