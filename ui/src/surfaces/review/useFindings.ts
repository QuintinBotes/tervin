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
 * drawn as the reviewer wrote it. The host keeps a run's findings on the Task holding the change set,
 * so a later visit draws them again; where no Task holds it they are held here for the visit, and the
 * run says so.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { paneWriteRefusal, writeToPane } from "../../components/TerminalPane";
import type { DiffSide } from "../../design/tervin/DiffView";
import { clock, hunkPatch } from "./useComments";

/** The change set as one unified diff: each file's header as git wrote it, then its hunks. */
export function payloadOf(files: api.FileDiff[]): string {
  return files.map((f) => [...f.raw_header, ...f.hunks.map(hunkPatch)].join("\n") + "\n").join("");
}

/**
 * What a later visit compares to say the diff has changed. FNV-1a and the length, not a
 * cryptographic hash: a collision leaves out one sentence, and each finding's own hunk is
 * compared whole before it is offered anywhere.
 */
export function markOf(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) hash = Math.imul(hash ^ payload.charCodeAt(i), 0x01000193) >>> 0;
  return `${payload.length.toString(16)}.${hash.toString(16)}`;
}

const CHANGED = "The diff has changed since this review.";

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
}

/** A finding as it is drawn. `kept` is whether a Task holds it, or only this visit. */
interface Held { tree: string; kept: boolean; f: api.KeptFinding }

/** "09:41", with its day where that is not today: a finding is kept past the visit. */
const moment = (date: Date) =>
  (date.toDateString() === new Date().toDateString() ? clock(date) : `${clock(date)} on ${date.toLocaleDateString()}`);

/** What a run found, in the shape a Task would keep it in, for a change set no Task holds. */
function visitOnly(run: Run, answer: api.ReviewerRun): api.KeptFinding[] {
  const read = answer.read;
  if (read?.kind !== "findings") return [];
  return read.findings.map((finding, i) => {
    const hunk = run.files.find((d) => d.path === finding.path || d.old_path === finding.path)
      ?.hunks.find((h) => h.lines.some((l) => (finding.side === "new" ? l.new_lineno : l.old_lineno) === finding.line));
    return { id: `${run.id}:${i}`, task_id: "", run_id: run.id, reviewer: run.reviewer.name, head: read.head, finding,
      patch: hunk ? hunkPatch(hunk) : null, diff_mark: "", not_drawn: read.not_drawn, state: "candidate", judged_by: null, judged_at: null,
      created_at: new Date().toISOString() };
  });
}

export function useFindings({ here, tree, filesOf, propose }: {
  here: string;
  tree: string | null;
  /** Every file Review holds for a change set now, or `null` where it has not read it. */
  filesOf: (tree: string) => api.FileDiff[] | null;
  /** Open a comment on a line of `tree`, its text written for the person to edit. */
  propose: (tree: string, path: string, hunk: api.Hunk, side: DiffSide, line: number, text: string) => void;
}) {
  const [list, setList] = useState<api.ReviewerList | null>(null);
  const [listProblem, setListProblem] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ reviewer: api.Reviewer; tree: string; payload: string; files: api.FileDiff[];
    /** The Task holding it as the sheet opened, undefined where the board had not answered. */
    task: string | null | undefined } | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [found, setFound] = useState<Held[]>([]);
  /** The Task each change set was last seen to belong to; null where no one Task held it. */
  const [holder, setHolder] = useState<Record<string, string | null>>({});
  const [foundProblem, setFoundProblem] = useState<string | null>(null);
  const [judgeProblem, setJudgeProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const count = useRef(0);
  const generation = useRef(0);
  /** Moves with every finding added or judged, so a list read before one of those is read again. */
  const changes = useRef(0);
  /** Runs started and not yet answered, held apart from what is drawn so a project switch can stop them. */
  const active = useRef(new Set<string>());
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setSheet(null);
    setRuns([]);
    setFound([]);
    setHolder({});
    setFoundProblem(null);
    setJudgeProblem(null);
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
  /** Read what the board keeps on the change set `key`, and which Task holds it now. */
  const load = (key: string) => {
    const at = generation.current;
    const seen = changes.current;
    api.findingList(key).then(
      (held) => {
        if (at !== generation.current) return;
        if (seen !== changes.current) return load(key);
        setFoundProblem(null);
        setHolder((all) => ({ ...all, [key]: held?.task_id ?? null }));
        // Another Task's are left out of what is drawn, not forgotten: one can take the checkout back.
        setFound((all) => [...all.filter((h) => !(h.tree === key && h.kept && h.f.task_id === held?.task_id)),
          ...(held?.findings ?? []).map((f) => ({ tree: key, kept: true, f }))]);
      },
      (e: unknown) => {
        if (at === generation.current) setFoundProblem(`The findings kept on this Task could not be read: ${describeError(e)}`);
      },
    );
  };
  // A partner review's findings, and a check's, are kept by the host when its run ends (spec 026).
  useEffect(() => {
    if (tree === null) return;
    load(tree);
    // Without the event the findings are still read on the next visit.
    // A read already out is of the list before this, so it is read again when it answers.
    const again = () => { changes.current += 1; load(tree); };
    const listening = [api.onPartnerChanged(again), api.onCheckEnded(again)]
      .map((event) => event.catch(() => () => {}));
    return () => { for (const event of listening) void event.then((stop) => stop()); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` reads refs and setters; it is made anew each render
  }, [here, tree]);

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
      started: Date.now(), answer: null, problem: null, stopping: false };
    const task = sheet.task === undefined ? holder[sheet.tree] : sheet.task;
    const started = active.current;
    started.add(id);
    setSheet(null);
    setNow(Date.now());
    setRuns((all) => [run, ...all]);
    const update = (change: Partial<Run>) => {
      if (at === generation.current) setRuns((all) => all.map((r) => (r.id === id ? { ...r, ...change } : r)));
    };
    try {
      const answer = await api.reviewerRun(id, run.reviewer.name, run.reviewer.command, run.tree || undefined, run.payload,
        task ? { task_id: task, diff_mark: markOf(run.payload) } : null);
      if (at === generation.current) {
        const kept = answer.kept.length > 0;
        changes.current += 1;
        // By id: a list read since the board kept them already holds these.
        setFound((all) => [...all, ...(kept ? answer.kept : visitOnly(run, answer))
          .filter((f) => !all.some((h) => h.f.id === f.id)).map((f) => ({ tree: run.tree, kept, f }))]);
        // A reviewer has no time limit, so another Task may hold the change set by now.
        if (kept) load(run.tree);
      }
      update({ answer });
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
    if (a.not_kept) lines.push(a.not_kept);
    if (a.kept[0] && elsewhere(run.tree, a.kept[0].task_id)) {
      lines.push("Its findings are kept on the Task that held this change set when it ran, which no longer does.");
    }
    if (a.read?.kind === "raw") lines.push(`Not the findings shape: ${a.read.reason}`, a.read.text);
    return lines;
  }

  function judge(held: Held, judgement: "verified" | "dropped") {
    changes.current += 1;
    const put = (f: api.KeptFinding) => {
      changes.current += 1;
      setFound((all) => all.map((h) =>
        // Replies can arrive out of order, and a dropped finding stays dropped.
        (h.f.id === held.f.id && h.f.state !== "dropped" ? { ...h, f } : h)));
    };
    setJudgeProblem(null);
    if (!held.kept) return put({ ...held.f, state: judgement, judged_by: "person", judged_at: new Date().toISOString() });
    const at = generation.current;
    api.findingJudge(held.tree, held.f.id, judgement).then(
      (f) => { if (at === generation.current) put(f); },
      (e: unknown) => { if (at === generation.current) setJudgeProblem(`That was not recorded: ${describeError(e)}`); },
    );
  }

  function fill(command: string) {
    const s = useWorkspace.getState();
    const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
    const wrote = paneId ? writeToPane(paneId, command) : null;
    setJudgeProblem(wrote === "written" ? null : wrote === null ? t("app.notice.noShellForText")
      : paneWriteRefusal(wrote, t("app.notice.noShellForText")));
  }

  function findingRow(held: Held) {
    const { finding: f, patch, reviewer, state, judged_by, judged_at } = held.f;
    const side: DiffSide = f.side;
    // Placed on the diff it reviewed, and offered on only while that hunk is still drawn.
    const files = filesOf(held.tree);
    const file = files?.find((d) => d.path === f.path || d.old_path === f.path);
    const hunk = patch === null ? undefined : file?.hunks.find((h) => hunkPatch(h) === patch);
    return {
      key: held.f.id,
      reviewer,
      where: `${f.path}:${f.line}${f.end_line ? `-${f.end_line}` : ""} (${f.side})`,
      severity: f.severity,
      text: f.text,
      failingCase: f.failing_case,
      evidence: f.evidence,
      cut: f.cut.length > 0 ? `Shortened by Tervin: ${f.cut.join(", ")}.` : null,
      placement: reviewer.startsWith("sidecar “") && patch === null ? "Listed under its file: Tervin could not place it on this Task's changes when the sidecar named it."
        : held.kept && held.f.diff_mark === "" && !reviewer.startsWith("sidecar “") ? `${reviewer} read its own diff, so this is not placed on the one drawn here.` : patch === null
        ? `Listed under its file: that line is not in the diff it reviewed${held.kept ? ", or its hunk is over 64 KiB" : ""}.`
        // A change set not read yet has not been seen to change.
        : files && !hunk ? "The hunk it is on has changed since the review." : null,
      state: state === "candidate" ? "Candidate: the reviewer's claim, not verified"
        : `${judged_by?.startsWith("block ") ? `Verified: observed in Block ${judged_by.slice("block ".length)},`
          : `Verified by ${judged_by === "person" ? "you" : judged_by}`} at ${judged_at ? moment(new Date(judged_at)) : "an unrecorded time"}`,
      verify: state === "candidate" ? () => judge(held, "verified") : null,
      drop: () => judge(held, "dropped"),
      // Typed at the prompt and never run. stack-partner's failing case is prose by its schema.
      fill: state === "candidate" && f.failing_case && !/[\r\n]/.test(f.failing_case) && !f.cut.includes("failing_case")
        && !reviewer.startsWith("stack-partner:") ? () => fill(f.failing_case!) : null,
      // Only a verified finding goes anywhere, and then only into the tray, for the person to send.
      propose: state === "verified" && file && hunk
        ? () => propose(held.tree, file.path, hunk, side, f.line, `Per ${reviewer}: ${f.text}`) : null,
    };
  }

  /** Kept on a Task that no longer holds the change set it is about. */
  const elsewhere = (key: string, task: string) => holder[key] !== undefined && holder[key] !== task;
  const drawn = found.filter((h) => h.tree === tree && h.f.state !== "dropped" && !(h.kept && elsewhere(h.tree, h.f.task_id)));
  /** The findings whose own hunk is this drawn one: one that has changed since is in the panel only. */
  const onHunk = (file: api.FileDiff) => (hunk: api.Hunk) => {
    if (drawn.length === 0) return [];
    const patch = hunkPatch(hunk);
    return drawn.filter(({ f }) => f.patch === patch && (f.finding.path === file.path || f.finding.path === file.old_path)).map(findingRow);
  };
  const mine = runs.filter((r) => r.tree === tree);
  /** Runs of an earlier visit, newest first: what is left of each is its findings. */
  const earlier = [...new Set(drawn.map((h) => h.f.run_id))].filter((id) => !mine.some((r) => r.id === id)).reverse();
  // A change set not read yet has not been seen to change.
  const filesNow = tree === null ? null : filesOf(tree);
  const markNow = useMemo(() => (filesNow && earlier.length > 0 ? markOf(payloadOf(filesNow)) : null), [filesNow, earlier.length]);
  const readBy = (reviewer: string, head: string | null) => (head ? `Per ${reviewer}, it read ${head.slice(0, 8)}.` : null);
  const more = (n: number) => (n > 0 ? `${n} more findings were not drawn.` : null);

  const reviewers = list?.reviewers ?? [];
  const tools = list?.tools ?? [];
  return {
    onHunk,
    /** The reviewers that are MCP tools, for `useCheck` to run through an agent. */
    tools,
    /** Whether a finding of a check is drawn: Ponytail's, an MCP tool's or a partner's, not a program's. */
    checked: drawn.some((h) => h.kept && (h.f.reviewer === "ponytail" || h.f.reviewer.startsWith("stack-partner:")
      || tools.some((tool) => tool.name === h.f.reviewer))),
    offers: tree === null ? [] : reviewers.map((reviewer) => ({
      label: `Review with ${reviewer.name}`,
      onPress: () => {
        read();
        const files = filesOf(tree) ?? [];
        setSheet({ reviewer, tree, payload: payloadOf(files), files, task: holder[tree] });
      },
    })),
    problem: judgeProblem ?? foundProblem ?? listProblem ?? (list?.problem ? `${list.file} was not read: ${list.problem}` : null),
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
    runs: [...mine.map((run) => {
      const read = run.answer?.read;
      return {
        key: run.id,
        title: `per ${run.reviewer.name}, run ${run.id}`,
        status: run.answer || run.problem ? null : run.stopping ? "Stopping" : `Running for ${elapsed(now - run.started)}`,
        stop: run.answer || run.problem || run.stopping ? null : () => void stop(run),
        lines: outcomeLines(run),
        head: readBy(run.reviewer.name, read?.kind === "findings" ? read.head : null),
        changed: run.answer && payloadOf(filesOf(run.tree) ?? []) !== run.payload ? CHANGED : null,
        findings: drawn.filter((h) => h.f.run_id === run.id).map(findingRow),
        notDrawn: more(read?.kind === "findings" ? read.not_drawn : 0),
      };
    }), ...earlier.map((id) => {
      const of = drawn.filter((h) => h.f.run_id === id);
      const { reviewer, head, not_drawn, diff_mark } = of[0]!.f;
      return { key: id, title: `per ${reviewer}, run ${id}`, status: null, stop: null, lines: [], head: readBy(reviewer, head),
        changed: markNow !== null && diff_mark !== "" && markNow !== diff_mark ? CHANGED : null, findings: of.map(findingRow), notDrawn: more(not_drawn) };
    })],
  };
}
