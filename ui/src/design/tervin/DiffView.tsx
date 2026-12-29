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
 * `edit` is optional too (#988): with it, each line of the new side has an Edit button at its end,
 * and the line it names is a box. While one is open, the same button on another line of that hunk
 * takes the box up to it (#1016). What may be written is the host's to say.
 */

import { Fragment, useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { DiffLineKind, Hunk } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Runs } from "./Literal";
import { t } from "@/lib/strings";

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

const holds = (hunk: Hunk, line: number) => hunk.lines.some((l) => l.new_lineno === line);

export type DiffSide = "new" | "old";

export interface LineEdit {
  /** The new-side lines that are open, and what is typed for them. */
  open: { first: number; last: number; text: string; name: string } | null;
  /** What was typed for lines that changed since, until it is let go. */
  kept: { name: string; text: string } | null;
  busy: boolean;
  /** Open a line, or take the open run up to it. */
  onOpen: (line: number) => void;
  onText: (text: string) => void;
  onSave: () => void;
  /** The open lines go, which an empty box does not say: that is one empty line. */
  onRemove: () => void;
  onCancel: () => void;
}

/** The open lines as one box: ⌘Return saves it and Escape lets it go. */
function LinesBox({ run, edit }: { run: NonNullable<LineEdit["open"]>; edit: LineEdit }) {
  const keys = useId();
  return (
    <div className="flex flex-col items-start gap-1.5 py-1">
      <textarea autoFocus aria-label={run.name} aria-describedby={keys} value={run.text} wrap="off" readOnly={edit.busy}
        spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off"
        rows={Math.min(20, run.text.split("\n").length)}
        onChange={(event) => edit.onText(event.target.value)}
        onKeyDown={(event) => {
          // An input method's own Return and Escape are about what it is composing.
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.stopPropagation();
            edit.onCancel();
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (!edit.busy) edit.onSave();
          }
        }}
        className="w-full min-w-[80ch] rounded-md border bg-background px-1.5 py-0.5 font-mono text-[13px] leading-[1.6] text-foreground" />
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={edit.busy} onClick={edit.onSave}>{run.first === run.last ? t("diffView.saveLine") : t("diffView.saveLines")}</Button>
        <Button type="button" variant="outline" size="xs" disabled={edit.busy} onClick={edit.onRemove}>{run.first === run.last ? t("diffView.removeLine") : t("diffView.removeLines")}</Button>
        <Button type="button" variant="outline" size="xs" onClick={edit.onCancel}>{t("diffView.cancel")}</Button>
        <span id={keys} className="font-sans text-xs text-terminal-muted">{t("diffView.returnSavesEscapeGivesBack")}</span>
      </div>
    </div>
  );
}

export function DiffView({ hunks, outsider, onLine, edit, hunkActions, hunkNotes }: {
  hunks: Hunk[];
  outsider?: boolean;
  onLine?: (hunk: Hunk, side: DiffSide, line: number) => void;
  edit?: LineEdit | null;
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
        <button type="button" aria-label={t("diffView.commentOnLine", { side, n })}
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
        {edit?.kept && (
          <div role="group" aria-label={t("diffView.whatYouTyped")} className="flex max-w-[100ch] flex-col items-start gap-1.5 px-3 py-1.5">
            <p role="status" className="m-0 font-sans text-xs">{t("diffView.changedSinceYouOpenedThis", { name: edit.kept.name })}</p>
            <pre className="m-0 max-h-60 w-full overflow-auto rounded-md border px-1.5 py-0.5 select-text">{edit.kept.text}</pre>
            <Button type="button" variant="outline" size="xs" onClick={edit.onCancel}>{t("diffView.discardIt")}</Button>
          </div>
        )}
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
            {hunk.lines.map((line, i) => {
              const n = line.new_lineno;
              const run = edit?.open && holds(hunk, edit.open.first) ? edit.open : null;
              if (run && n !== null && n > run.first && n <= run.last) return null;
              const box = run !== null && n === run.first;
              return (
                <div key={i} data-diff-row={line.kind} className={cn("group/line", ROW, TINT[line.kind])}>
                  {cell(hunk, "old", line.old_lineno, line.kind === "removed")}
                  {cell(hunk, "new", n, line.kind === "added" || line.kind === "context")}
                  <span>{SIGN[line.kind]}</span>
                  {/* Keyed by its lines, so the box has the keyboard again when it takes more of them. */}
                  {box ? <LinesBox key={run.name} run={run} edit={edit!} /> : (
                    <span>
                      {outsider ? <Outsiders text={line.content} /> : line.content}
                      {edit && n !== null && (run || !(edit.open || edit.kept)) && (
                        <button type="button" disabled={edit.busy} onClick={() => edit.onOpen(n)}
                          aria-label={run ? t("diffView.editLinesTo", { min: Math.min(n, run.first), max: Math.max(n, run.last) }) : t("diffView.editLine", { n })}
                          className="ml-3 cursor-pointer text-xs text-terminal-muted opacity-0 group-hover/line:opacity-100 hover:underline focus-visible:opacity-100">
                          {run ? t("diffView.editToHere") : t("diffView.edit")}
                        </button>
                      )}
                    </span>
                  )}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
