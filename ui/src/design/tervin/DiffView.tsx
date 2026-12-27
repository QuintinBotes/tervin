/**
 * One file's diff, unified, as git produced it (`design/screens/Review.html`).
 *
 * The hunks arrive as `git_diff` returns them and are drawn without being re-shaped: each
 * line keeps the old and new numbers git gave it, and a changed line carries its sign in
 * a column of its own as well as its tint, so added and removed never differ by colour
 * alone.
 *
 * The container is the terminal's surface, not the chrome's: a diff is somebody's source,
 * read the way a program's output is read. Lines do not wrap; the diff scrolls sideways
 * inside its own box above a 560px floor, so a long line never widens the page.
 *
 * `onLine` is optional (spec 043 FR-001). Given one, the number of each line on the side it
 * counts on (old for a removed line, new otherwise) is a button that names that line; without
 * one, the diff is drawn exactly as before.
 *
 * `outsider` names every character that draws nothing or turns text around, as `Literal` does,
 * for a diff the person agrees to and nobody they know wrote (#958). A tab is named too, or one
 * that became spaces would be the same line twice.
 */

import { Fragment, type ReactNode } from "react";
import type { DiffLineKind, Hunk } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Runs } from "./Literal";

const ROW = "grid grid-cols-[44px_44px_22px_minmax(0,1fr)] pr-3 whitespace-pre";
const NUMBER = "pr-2.5 text-right text-terminal-muted";

const SIGN: Record<DiffLineKind, string> = { added: "+", removed: "−", context: " ", no_newline: "\\" };

const TINT: Partial<Record<DiffLineKind, string>> = { added: "bg-add", removed: "bg-del" };

/** `-14,7` or `-14`: git leaves the count out of a range that is one line long. */
function range(sign: string, start: number, lines: number): string {
  return lines === 1 ? `${sign}${start}` : `${sign}${start},${lines}`;
}

/** The `@@` line, in git's own spelling. */
export function hunkHeader(hunk: Hunk): string {
  const ranges = `${range("-", hunk.old_start, hunk.old_lines)} ${range("+", hunk.new_start, hunk.new_lines)}`;
  return `@@ ${ranges} @@${hunk.section ? ` ${hunk.section}` : ""}`;
}

/** One line of an outsider's text, isolated so it cannot reorder the numbers beside it. */
function Outsiders({ text }: { text: string }) {
  return (
    <bdi dir="ltr">
      <Runs text={text} />
    </bdi>
  );
}

export type DiffSide = "new" | "old";

export function DiffView({ hunks, outsider, onLine, hunkActions, hunkNotes }: {
  hunks: Hunk[];
  outsider?: boolean;
  onLine?: (hunk: Hunk, side: DiffSide, line: number) => void;
  /** Drawn after each hunk's `@@` line: Review's Accept and Reject for that hunk. */
  hunkActions?: (hunk: Hunk) => ReactNode;
  /** Drawn under each hunk's `@@` line: what Proofmesh says of what the hunk deletes (#344),
   * and what a reviewer said of a line in it (#829). */
  hunkNotes?: (hunk: Hunk) => ReactNode;
}) {
  /** A line's number on its own side, as a button when lines take comments. */
  const cell = (hunk: Hunk, side: DiffSide, n: number | null, own: boolean) =>
    onLine && own && n !== null ? (
      <span className={NUMBER}>
        <button type="button" aria-label={`Comment on ${side} line ${n}`}
          className="cursor-pointer hover:text-terminal-foreground hover:underline"
          onClick={() => onLine(hunk, side, n)}>
          {n}
        </button>
      </span>
    ) : (
      <span className={NUMBER}>{n ?? ""}</span>
    );
  return (
    <div data-testid="diff" className="overflow-x-auto bg-terminal text-terminal-foreground">
      <div className="w-max min-w-[max(100%,560px)] py-1 font-mono text-[13px] leading-[1.6]">
        {hunks.map((hunk, h) => (
          <Fragment key={h}>
            <div data-diff-row="hunk" className={ROW}>
              <span />
              <span />
              <span />
              <span className="flex flex-wrap items-center gap-2 text-terminal-muted">
                {outsider ? <Outsiders text={hunkHeader(hunk)} /> : hunkHeader(hunk)}
                {hunkActions?.(hunk)}
              </span>
            </div>
            {hunkNotes?.(hunk)}
            {hunk.lines.map((line, i) => (
              <div key={i} data-diff-row={line.kind} className={cn(ROW, TINT[line.kind])}>
                {cell(hunk, "old", line.old_lineno, line.kind === "removed")}
                {cell(hunk, "new", line.new_lineno, line.kind === "added" || line.kind === "context")}
                <span>{SIGN[line.kind]}</span>
                <span>{outsider ? <Outsiders text={line.content} /> : line.content}</span>
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
