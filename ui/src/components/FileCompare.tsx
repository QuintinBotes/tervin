/**
 * Two versions of one file, side by side, so a person can decide which one survives.
 *
 * Drawn only in the situation it exists for: an unsaved edit is in the panel, something
 * outside Tervin rewrote the same file, and neither version can be thrown away on
 * Tervin's judgement. What this shows is *what the two are*. It has no Merge control, no
 * "resolve", and no way to write anything — the two decisions that end this are in the
 * panel above, both of them a press by the person reading.
 *
 * ## Why side by side rather than unified
 *
 * The Review surface draws a diff unified by default, and its reasoning is right for what it
 * shows: a hunk of somebody's commit, read to understand a change that has already been
 * made. This is a different question. Both sides here are *candidates* — one of them is
 * about to be discarded — so the reader is comparing rather than reading, and a unified
 * view makes that comparison by asking them to hold the interleaving in their head.
 * Two columns put the versions where the eye can move between them.
 *
 * ## Nothing here is coloured by language
 *
 * The comparison is coloured by *difference* — a line one side has and the other does
 * not — and that is the only colour on this surface. Syntax highlighting underneath it
 * would put two meanings on one axis: an amber line would be a value in one reading and
 * an insertion in the other, and the reader is here to answer the second question.
 * `FileView` two files over declines colour for a related reason and states it at
 * length; this declines it for a reason of its own, which is that the surface already
 * has a job for colour.
 *
 * ## What happens when it cannot line them up
 *
 * `diffLines` refuses past a bound, and the refusal is drawn as the host's are: the
 * sentence, verbatim, above both versions printed whole and unaligned. That is worth
 * more than an alignment computed from a table nobody wanted to allocate, and it is
 * worth much more than the alternative failure, which is an empty diff that reads as
 * *these are the same*.
 */

import { t } from "../lib/strings";
import { diffLines, type DiffRow } from "../lib/linediff";
import { FileView } from "./FileView";

/**
 * The width of the line-number column, in characters.
 *
 * Five, which numbers a file of up to 99,999 lines without the two columns disagreeing
 * about where their text starts. Not measured from the content, unlike `FileView`'s
 * gutter: there are two gutters here and they are read across the gap between the
 * columns, so a number that fitted itself to each side would leave the two texts
 * starting at different distances from the middle of the panel.
 */
const GUTTER = "5ch";

/** A row's fill, in tokens: what one side has and the other does not. */
function fillFor(row: DiffRow, which: "mine" | "theirs"): string | undefined {
  if (row.mine !== null && row.theirs !== null) return undefined;
  // The reader's own line and the disk's line are marked differently, because "which of
  // these is mine" is the question the whole surface is about. Amber is the state colour
  // this product already uses for *something is waiting on you*; the muted fill is the
  // other side of the same row and is deliberately quieter than a second state colour
  // would be — two competing highlights on one row is a row nobody can read.
  if (which === "mine") return row.mine !== null ? "var(--tervin-amber-bg)" : undefined;
  return row.theirs !== null ? "var(--tervin-block-hover)" : undefined;
}

/** One column of one row: the number, then the line, or nothing at all. */
function Half({ row, which }: { row: DiffRow; which: "mine" | "theirs" }) {
  const line = row[which];
  const at = which === "mine" ? row.mineAt : row.theirsAt;
  return (
    <div
      className="row"
      style={{
        gap: 0,
        alignItems: "baseline",
        background: fillFor(row, which),
        minWidth: 0,
        flex: "1 1 0",
      }}
    >
      <span
        className="meta tabular"
        style={{
          width: GUTTER,
          flex: "none",
          textAlign: "right",
          paddingRight: "var(--sp-2)",
          // The ruler does not come with the text, for `FileView`'s reason: a copy that
          // interleaved line numbers with the code would have to be cleaned up by hand.
          userSelect: "none",
        }}
      >
        {at ?? ""}
      </span>
      <span
        style={{
          flex: "1 1 0",
          minWidth: 0,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          tabSize: 8,
        }}
      >
        {line ?? ""}
      </span>
    </div>
  );
}

export interface FileCompareProps {
  /** The buffer as the reader has it: their unsaved edit. */
  mine: string;
  /** The file as it is on disk now. */
  theirs: string;
}

/**
 * The comparison.
 *
 * The diff is computed on every render rather than memoised, and that is a decision with
 * a measurement behind the shape of it rather than the number: `diffLines` trims the
 * shared head and tail before it builds anything, so the usual case — one part of a file
 * rewritten — is a table of a few dozen cells, and this surface re-renders only when a
 * press changes something on the panel above it. Memoising would add a dependency array
 * that has to stay correct about two strings, to save work that is already bounded and
 * refused past its bound.
 */
export function FileCompare({ mine, theirs }: FileCompareProps) {
  const diff = diffLines(mine, theirs);

  return (
    <div className="col" data-testid="file-compare-view" style={{ gap: "var(--sp-3)", minWidth: 0 }}>
      <div className="row" style={{ gap: "var(--sp-3)" }}>
        <span className="label grow" data-testid="file-compare-mine-label">
          {t("viewer.compare.mine")}
        </span>
        <span className="label grow" data-testid="file-compare-theirs-label">
          {t("viewer.compare.theirs")}
        </span>
      </div>

      {diff.refused !== null ? (
        <div className="col" style={{ gap: "var(--sp-3)", minWidth: 0 }}>
          {/* The refusal in its own words, above both versions whole. Not an empty diff,
              which is the one thing this may not degrade into: an empty diff reads as
              "these two are the same", which is the opposite of why it refused. */}
          <div className="empty" data-testid="file-compare-refusal">
            {diff.refused}
          </div>
          <div className="row" style={{ gap: "var(--sp-3)", alignItems: "flex-start" }}>
            <div style={{ flex: "1 1 0", minWidth: 0 }}>
              <FileView text={mine} />
            </div>
            <div style={{ flex: "1 1 0", minWidth: 0 }}>
              <FileView text={theirs} />
            </div>
          </div>
        </div>
      ) : (
        <div
          className="mono selectable"
          data-testid="file-compare-rows"
          style={{
            fontSize: "var(--font-mono-size)",
            lineHeight: "var(--font-mono-line-height)",
            minWidth: 0,
          }}
        >
          {diff.rows.map((row, i) => (
            <div
              key={i}
              className="row"
              // The gap is the seam between the two versions, and it is the only thing
              // separating them: a vertical rule here would be a third line weight on a
              // surface that is already drawing two kinds of fill.
              style={{ gap: "var(--sp-4)", alignItems: "flex-start" }}
              data-changed={row.mine === null || row.theirs === null ? "true" : undefined}
            >
              <Half row={row} which="mine" />
              <Half row={row} which="theirs" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
