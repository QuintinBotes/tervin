/** The run of neighbouring lines open for editing in a diff, and what is typed for it (#988, #1016). */

import type { Hunk } from "../../lib/api";
import { unsavedUnder } from "../../components/drafts";

export interface Run {
  first: number;
  last: number;
  text: string;
}

/** `line` opened, or `run` taken up to it with what was typed in it kept. A run stays in its hunk. */
export function openedTo(hunks: Hunk[], run: Run | null, line: number): Run | null {
  const hunk = hunks.find((h) => h.lines.some((l) => l.new_lineno === line));
  const held = new Map(hunk?.lines.map((l) => [l.new_lineno, l.content]));
  const text = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => held.get(from + i) ?? "").join("\n");
  if (!hunk || (run && !held.has(run.first))) return run;
  if (!run) return { first: line, last: line, text: text(line, line) };
  if (line < run.first) return { ...run, first: line, text: `${text(line, run.first - 1)}\n${run.text}` };
  if (line > run.last) return { ...run, last: line, text: `${run.text}\n${text(run.last + 1, line)}` };
  return run;
}

export const named = ({ first, last }: { first: number; last: number }) =>
  first === last ? `Line ${first}` : `Lines ${first} to ${last}`;

/**
 * Whether the file panel holds an edit nobody saved to `path`, which is from the top of the
 * repository `dir` is in: a project can be a folder further down.
 */
export function unsavedIn(dir: string, path: string): boolean {
  const parts = path.split("/");
  return parts.some((_, n) => {
    const above = parts.slice(0, n).join("/");
    return (n === 0 || dir.endsWith(`/${above}`)) && unsavedUnder(`${dir}/${parts.slice(n).join("/")}`).length > 0;
  });
}
