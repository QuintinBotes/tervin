/**
 * Outside reviewers on a change set (spec 043 US2).
 *
 * A reviewer is a program `reviewers.toml` names. "Review with <name>" opens a sheet that freezes
 * the change set as Review holds it into one unified diff, lists every file in it and the argv,
 * the directory and what else the program is handed; Run sends exactly that text. A reviewer has
 * no timeout: a running one shows how long it has run and Stop.
 *
 * **A finding is the reviewer's claim, and a candidate until the person verifies it.** Only a
 * verified one is offered to the comment tray, where it still waits for Add and Send. Severity is
 * drawn as the reviewer wrote it. Nothing is stored: runs and their findings are held for the visit.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import type { DiffSide } from "../../design/tervin/DiffView";
import { clock, hunkPatch } from "./useComments";

/** The change set as one unified diff: each file's header as git wrote it, then its hunks. */
export function payloadOf(files: api.FileDiff[]): string {
  return files.map((f) => [...f.raw_header, ...f.hunks.map(hunkPatch)].join("\n") + "\n").join("");
}

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

interface Run {
  id: string;
  tree: string;
  reviewer: api.Reviewer;
  payload: string;
  started: number;
  answer: api.ReviewerRun | null;
  problem: string | null;
  stopping: boolean;
  /** Finding index to when the person verified it. */
  verified: Record<number, Date>;
}

export function useFindings({ here, tree, filesOf, propose }: {
  here: string;
  tree: string | null;
  /** Every file Review holds for a change set now. */
  filesOf: (tree: string) => api.FileDiff[];
  /** Open a comment on a line of `tree`, its text written for the person to edit. */
  propose: (tree: string, path: string, hunk: api.Hunk, side: DiffSide, line: number, text: string) => void;
}) {
  const [list, setList] = useState<api.ReviewerList | null>(null);
  const [listProblem, setListProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ reviewer: api.Reviewer; tree: string; payload: string; files: string[] } | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const count = useRef(0);
  const generation = useRef(0);
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setSheet(null);
    setRuns([]);
    generation.current += 1;
  }

  const read = () => {
    const at = generation.current;
    api.reviewerList().then(
      (found) => { if (at === generation.current) { setList(found); setListProblem(null); } },
      (e: unknown) => { if (at === generation.current) setListProblem(`The reviewers could not be read: ${describeError(e)}`); },
    );
  };
  useEffect(read, [here]);

  const running = runs.filter((r) => !r.answer && !r.problem);
  useEffect(() => {
    if (running.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running.length]);
  // A run of the project left behind is stopped, not left to run unseen.
  const ids = useRef<string[]>([]);
  ids.current = running.map((r) => r.id);
  useEffect(() => () => { for (const id of ids.current) void api.reviewerStop(id).catch(() => false); }, [here]);

  async function start() {
    if (!sheet) return;
    const at = generation.current;
    const id = `rv-${Date.now().toString(36)}-${++count.current}`;
    const run: Run = { id, tree: sheet.tree, reviewer: sheet.reviewer, payload: sheet.payload, started: Date.now(),
      answer: null, problem: null, stopping: false, verified: {} };
    setSheet(null);
    setNow(Date.now());
    setRuns((all) => [run, ...all]);
    const update = (change: Partial<Run>) => {
      if (at === generation.current) setRuns((all) => all.map((r) => (r.id === id ? { ...r, ...change } : r)));
    };
    try {
      update({ answer: await api.reviewerRun(id, run.reviewer.name, run.reviewer.command, run.tree || undefined, run.payload) });
    } catch (e) {
      update({ problem: `It did not run: ${describeError(e)}` });
    }
  }

  function outcomeLines(run: Run): string[] {
    const a = run.answer;
    if (run.problem) return [run.problem];
    if (!a) return [];
    const lines: string[] = [];
    if (a.outcome === "stopped") lines.push("Stopped. Nothing it printed was read.");
    else if (a.outcome === "overflow") lines.push("Its output passed 1 MiB, so it was stopped and nothing was read.");
    else if (a.outcome === "failed") lines.push("Its output could not be read, so it was stopped and nothing was read.");
    else if (a.exit.code !== 0) {
      lines.push(a.exit.code === null ? `Ended by signal ${a.exit.signal ?? "unknown"}. No finding is drawn from it.`
        : `exit ${a.exit.code}. No finding is drawn from partial output.`);
    } else if (!a.input_written.complete) {
      lines.push(`It stopped reading after ${a.input_written.bytes} of ${new TextEncoder().encode(run.payload).length} bytes, so no finding is drawn from it.`);
    }
    if (a.stderr_tail) lines.push(`Its last error output: ${a.stderr_tail.trimEnd()}`);
    if (a.read?.kind === "raw") lines.push(`Not the findings shape: ${a.read.reason}`, a.read.text);
    return lines;
  }

  function findingRows(run: Run) {
    const read = run.answer?.read;
    if (read?.kind !== "findings") return [];
    return read.findings.map((f, i) => {
      const at = run.verified[i];
      const side: DiffSide = f.side;
      const file = filesOf(run.tree).find((d) => d.path === f.path || d.old_path === f.path);
      const hunk = file?.hunks.find((h) => h.lines.some((l) => (side === "new" ? l.new_lineno : l.old_lineno) === f.line));
      return {
        key: `${run.id}:${i}`,
        where: `${f.path}:${f.line}${f.end_line ? `-${f.end_line}` : ""} (${f.side})`,
        severity: f.severity,
        text: f.text,
        failingCase: f.failing_case,
        evidence: f.evidence,
        cut: f.cut.length > 0 ? `Shortened by Tervin: ${f.cut.join(", ")}.` : null,
        placement: hunk ? null : "Listed under its file: that line is not in the diff drawn now.",
        state: at ? `Verified by you at ${clock(at)}` : "Candidate: the reviewer's claim, not verified",
        verify: at ? null : () => setRuns((all) => all.map((r) => (r.id === run.id ? { ...r, verified: { ...r.verified, [i]: new Date() } } : r))),
        // Only a verified finding goes anywhere, and then only into the tray, for the person to send.
        propose: at && hunk ? () => propose(run.tree, file!.path, hunk, side, f.line, `Per ${run.reviewer.name}: ${f.text}`) : null,
      };
    });
  }

  const reviewers = list?.reviewers ?? [];
  return {
    offers: tree === null ? [] : reviewers.map((reviewer) => ({
      label: `Review with ${reviewer.name}`,
      onPress: () => {
        read();
        const files = filesOf(tree);
        setSheet({ reviewer, tree, payload: payloadOf(files), files: files.map((f) => (f.old_path && f.old_path !== f.path ? `${f.old_path} → ${f.path}` : f.path)) });
      },
    })),
    problem: listProblem ?? (list?.problem ? `${list.file} was not read: ${list.problem}` : null),
    sheet: sheet && {
      title: `Review with ${sheet.reviewer.name}`,
      sentence: `Sends this diff (${sheet.files.length} ${sheet.files.length === 1 ? "file" : "files"}) to ${sheet.reviewer.command[0]}. That program may send it elsewhere.`,
      command: sheet.reviewer.command,
      cwd: sheet.tree || "the project directory",
      files: sheet.files,
      handed: "It is handed these arguments, this diff on its standard input, the directory above, your HOME and "
        + "PATH=/usr/bin:/bin:/usr/sbin:/sbin. It runs as you, can read your files and reach the network on its own, "
        + "and has no time limit. Stop ends the process Tervin started, not one it starts in the background.",
      onRun: () => void start(),
      onCancel: () => setSheet(null),
    },
    runs: runs.filter((r) => r.tree === tree).map((run) => {
      const read = run.answer?.read;
      return {
        key: run.id,
        title: `per ${run.reviewer.name}, run ${run.id}`,
        status: run.answer || run.problem ? null : run.stopping ? "Stopping" : `Running for ${elapsed(now - run.started)}`,
        stop: run.answer || run.problem || run.stopping ? null : () => {
          setRuns((all) => all.map((r) => (r.id === run.id ? { ...r, stopping: true } : r)));
          void api.reviewerStop(run.id).catch(() => false);
        },
        lines: outcomeLines(run),
        head: read?.kind === "findings" && read.head ? `Per ${run.reviewer.name}, it read ${read.head.slice(0, 8)}.` : null,
        changed: run.answer && payloadOf(filesOf(run.tree)) !== run.payload ? "The diff has changed since this review." : null,
        findings: findingRows(run),
        notDrawn: read?.kind === "findings" && read.not_drawn > 0 ? `${read.not_drawn} more findings were not drawn.` : null,
      };
    }),
  };
}
