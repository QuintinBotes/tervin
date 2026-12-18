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
  /** The files as the sheet froze them: a finding is placed on these, not on what is drawn now. */
  files: api.FileDiff[];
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
  const [sheet, setSheet] = useState<{ reviewer: api.Reviewer; tree: string; payload: string; files: api.FileDiff[] } | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const count = useRef(0);
  const generation = useRef(0);
  /** Runs started and not yet answered, held apart from what is drawn so a project switch can stop them. */
  const active = useRef(new Set<string>());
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
  // A run of the project left behind, or of a Review closed, is stopped, not left to run unseen.
  useEffect(() => {
    const started = active.current;
    return () => {
      for (const id of started) void api.reviewerStop(id).catch(() => false);
      started.clear();
    };
  }, [here]);

  async function start() {
    if (!sheet) return;
    const at = generation.current;
    const id = `rv-${Date.now().toString(36)}-${++count.current}`;
    const run: Run = { id, tree: sheet.tree, reviewer: sheet.reviewer, payload: sheet.payload, files: sheet.files,
      started: Date.now(), answer: null, problem: null, stopping: false, verified: {} };
    const started = active.current;
    started.add(id);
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
    } finally {
      started.delete(id);
    }
  }

  async function stop(run: Run) {
    setRuns((all) => all.map((r) => (r.id === run.id ? { ...r, stopping: true } : r)));
    const ended = await api.reviewerStop(run.id).catch(() => false);
    // False while the run is still out: the request did not reach it, so Stop is offered again.
    if (!ended) setRuns((all) => all.map((r) => (r.id === run.id && !r.answer && !r.problem ? { ...r, stopping: false } : r)));
  }

  /** What became of the process, as far as the answer observed it. */
  function ending(a: api.ReviewerRun): string {
    if (a.exit.signal !== null) return `The process ended on signal ${a.exit.signal}.`;
    if (a.exit.code !== null) return `The process had already exited with ${a.exit.code}; something it started may still be running.`;
    return "The process was not seen to end; it may still be running.";
  }

  function outcomeLines(run: Run): string[] {
    const a = run.answer;
    if (run.problem) return [run.problem];
    if (!a) return [];
    const lines: string[] = [];
    if (a.outcome === "stopped") lines.push(`Stopped. Nothing it printed was read. ${ending(a)}`);
    else if (a.outcome === "overflow") lines.push(`Its output passed 1 MiB, so Tervin stopped it and read nothing. ${ending(a)}`);
    else if (a.outcome === "failed") lines.push(`Its output could not be read, so Tervin stopped it and read nothing. ${ending(a)}`);
    else if (a.exit.code !== 0) {
      lines.push(a.exit.code === null ? `Ended by signal ${a.exit.signal ?? "unknown"}. No finding is drawn from it.`
        : `exit ${a.exit.code}. No finding is drawn from partial output.`);
    } else if (!a.input_written.complete) {
      lines.push(`It closed its input after ${a.input_written.bytes} of ${new TextEncoder().encode(run.payload).length} bytes had been written to it, so no finding is drawn from it.`);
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
      // Placed on the diff it reviewed, and offered on only while that hunk is still drawn.
      const file = run.files.find((d) => d.path === f.path || d.old_path === f.path);
      const hunk = file?.hunks.find((h) => h.lines.some((l) => (side === "new" ? l.new_lineno : l.old_lineno) === f.line));
      const now = filesOf(run.tree).find((d) => d.path === file?.path)?.hunks ?? [];
      const current = hunk !== undefined && now.some((h) => hunkPatch(h) === hunkPatch(hunk));
      return {
        key: `${run.id}:${i}`,
        where: `${f.path}:${f.line}${f.end_line ? `-${f.end_line}` : ""} (${f.side})`,
        severity: f.severity,
        text: f.text,
        failingCase: f.failing_case,
        evidence: f.evidence,
        cut: f.cut.length > 0 ? `Shortened by Tervin: ${f.cut.join(", ")}.` : null,
        placement: !hunk ? "Listed under its file: that line is not in the diff it reviewed."
          : !current ? "The hunk it is on has changed since the review." : null,
        state: at ? `Verified by you at ${clock(at)}` : "Candidate: the reviewer's claim, not verified",
        verify: at ? null : () => setRuns((all) => all.map((r) => (r.id === run.id ? { ...r, verified: { ...r.verified, [i]: new Date() } } : r))),
        // Only a verified finding goes anywhere, and then only into the tray, for the person to send.
        propose: at && hunk && current ? () => propose(run.tree, file!.path, hunk, side, f.line, `Per ${run.reviewer.name}: ${f.text}`) : null,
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
        setSheet({ reviewer, tree, payload: payloadOf(files), files });
      },
    })),
    problem: listProblem ?? (list?.problem ? `${list.file} was not read: ${list.problem}` : null),
    sheet: sheet && {
      title: `Review with ${sheet.reviewer.name}`,
      sentence: `Sends this diff (${sheet.files.length} ${sheet.files.length === 1 ? "file" : "files"}) to ${sheet.reviewer.command[0]}. That program may send it elsewhere.`,
      command: sheet.reviewer.command,
      cwd: sheet.tree || "the project directory",
      files: sheet.files.map((f) => (f.old_path && f.old_path !== f.path ? `${f.old_path} → ${f.path}` : f.path)),
      // Exactly the text Run sends, which can hold staged hunks Review does not draw.
      scope: "The change against HEAD, staged and unstaged together, exactly as it will be sent:",
      payload: sheet.payload,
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
        stop: run.answer || run.problem || run.stopping ? null : () => void stop(run),
        lines: outcomeLines(run),
        head: read?.kind === "findings" && read.head ? `Per ${run.reviewer.name}, it read ${read.head.slice(0, 8)}.` : null,
        changed: run.answer && payloadOf(filesOf(run.tree)) !== run.payload ? "The diff has changed since this review." : null,
        findings: findingRows(run),
        notDrawn: read?.kind === "findings" && read.not_drawn > 0 ? `${read.not_drawn} more findings were not drawn.` : null,
      };
    }),
  };
}
