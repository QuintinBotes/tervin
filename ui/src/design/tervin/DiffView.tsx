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
 */

import { Fragment } from "react";
import type { DiffLineKind, Hunk } from "@/lib/api";
import { cn } from "@/lib/utils";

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

export function DiffView({ hunks }: { hunks: Hunk[] }) {
  return (
    <div data-testid="diff" className="overflow-x-auto bg-terminal text-terminal-foreground">
      <div className="w-max min-w-[max(100%,560px)] py-1 font-mono text-[13px] leading-[1.6]">
        {hunks.map((hunk, h) => (
          <Fragment key={h}>
            <div data-diff-row="hunk" className={ROW}>
              <span />
              <span />
              <span />
              <span className="text-terminal-muted">{hunkHeader(hunk)}</span>
            </div>
            {hunk.lines.map((line, i) => (
              <div key={i} data-diff-row={line.kind} className={cn(ROW, TINT[line.kind])}>
                <span className={NUMBER}>{line.old_lineno ?? ""}</span>
                <span className={NUMBER}>{line.new_lineno ?? ""}</span>
                <span>{SIGN[line.kind]}</span>
                <span>{line.content}</span>
              </div>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
