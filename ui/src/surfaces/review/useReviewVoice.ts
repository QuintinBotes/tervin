/**
 * Review Voice on a branch's commits (spec 020 US1).
 *
 * "Review commits with Review Voice" builds a sheet and sends nothing; Run, on that sheet, sends what
 * it shows. A review takes minutes, so what a checkout's review is doing is held outside the
 * component: leaving Review and coming back finds it, and it ends with the window.
 *
 * Every tier word, reason and note is review-voice's, drawn as it printed them. Tervin's words
 * are what it observed of the process.
 *
 * A press on a finding (US2) records one line in review-voice's own store, which its Propose
 * rules reads later. Nothing here says it has learned anything.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import * as api from "../../lib/api";
import { voiceEnding } from "../../lib/reviewvoice";
import { describeError, useWorkspace } from "../../lib/store";

interface Finding { findingId: string; severity: string; path: string; line: number; text: string }
interface Held { path: string; line: number; verdict: string; reason: string; severity?: string; text?: string }
interface Report { runId: string | null; head: string | null; findings: Finding[]; held: Held[]; notes: string[]; error?: string }

/** The report review-voice printed, or null when what it printed is not one. */
function reportOf(out: api.VoiceOutput): Report | null {
  if (out.problem) return null;
  try {
    const read = JSON.parse(out.stdout) as Partial<Report> | null;
    return read && Array.isArray(read.findings) && Array.isArray(read.held)
      ? { runId: null, head: null, notes: [], ...read } as Report : null;
  } catch {
    return null;
  }
}

interface State {
  building: boolean;
  sheet: api.VoiceSheet | null;
  running: { sheet: api.VoiceSheet; since: number; stopping: boolean } | null;
  done: { sheet: api.VoiceSheet; answer: api.VoiceReviewed; report: Report | null } | null;
  problem: string | null;
  /** By finding id: what its last press came to. */
  said: Record<string, string>;
  why: string | null;
  /** The finding or the run something is being asked about now. */
  asking: string | null;
}
const EMPTY: State = { building: false, sheet: null, running: null, done: null, problem: null, said: {}, why: null, asking: null };

const held = new Map<string, State>();
const listeners = new Set<() => void>();
const change = (key: string, part: Partial<State>) => {
  held.set(key, { ...(held.get(key) ?? EMPTY), ...part });
  for (const tell of listeners) tell();
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
};

const short = (sha: string) => sha.slice(0, 8);
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

export function useReviewVoice(root: string | null) {
  const key = useWorkspace((s) => `${s.environment?.project_root ?? ""}\u0000${root ?? ""}`);
  const state = useSyncExternalStore(subscribe, () => held.get(key) ?? EMPTY);
  const [base, setBase] = useState("main");
  const [now, setNow] = useState(() => Date.now());
  const { sheet, running, done } = state;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  async function open() {
    change(key, { building: true, problem: null, sheet: null });
    try {
      change(key, { sheet: await api.reviewVoicePrepare(root || null, base), building: false });
    } catch (e) {
      change(key, { problem: `No sheet, and nothing was sent: ${describeError(e)}`, building: false });
    }
  }

  async function run(asked: api.VoiceSheet) {
    setNow(Date.now());
    change(key, { sheet: null, done: null, problem: null, said: {}, why: null, asking: null, running: { sheet: asked, since: Date.now(), stopping: false } });
    try {
      const answer = await api.reviewVoiceRun(asked.id);
      change(key, { running: null, done: { sheet: asked, answer, report: reportOf(answer.output) } });
    } catch (e) {
      // The host's own refusal comes before anything starts; any other error says nothing about it.
      const refused = (e as { code?: string } | null)?.code === "review_voice";
      change(key, { running: null, problem: refused ? `It did not run: ${describeError(e)}`
        : `Tervin has no answer about this review, and it may have run: ${describeError(e)}` });
    }
  }

  async function stop() {
    if (!running) return;
    change(key, { running: { ...running, stopping: true } });
    const reached = await api.reviewVoiceStop(running.sheet.id).catch(() => false);
    const still = held.get(key)?.running;
    if (!reached && still?.sheet.id === running.sheet.id) change(key, { running: { ...still, stopping: false }, problem: "Stop did not reach the review." });
  }

  const report = done?.report ?? null;
  const runId = report?.runId ?? null;

  /** Whether the run a press was about is still the one drawn: `rv_01` is in every run. */
  const current = () => held.get(key)?.done?.report?.runId === runId;

  /** Record one press, then draw review-voice's own line about it. */
  async function say(findingId: string, action: api.VoiceAction, words: string) {
    if (!runId) return;
    const rewrite = action === "rewrite";
    const text = words.trim() || null;
    let line: string;
    change(key, { asking: findingId });
    try {
      const out = await api.reviewVoiceFeedback({
        runId, findingId, action, reason: rewrite ? null : text, replacement: rewrite ? text : null,
      });
      line = out.stdout.startsWith(`Recorded ${action} for ${findingId}.`) && out.exit === 0 && !out.problem
        ? `${out.stdout.trim()} In review-voice's store.` : voiceEnding(out);
    } catch (e) {
      line = describeError(e);
    }
    if (current()) change(key, { asking: null, said: { ...held.get(key)?.said, [findingId]: line } });
  }

  async function explain() {
    if (!runId) return;
    change(key, { asking: runId });
    // For a run it does not have, review-voice says that no review was ever recorded.
    const why = await api.reviewVoiceExplain(runId).then(
      (out) => (out.stdout.startsWith(`Review ${runId}`) ? voiceEnding(out) : `review-voice gave no account of run ${runId}. ${voiceEnding(out)}`),
      describeError,
    );
    if (current()) change(key, { asking: null, why });
  }

  const seconds = running ? Math.max(0, Math.floor((now - running.since) / 1000)) : 0;
  return {
    offered: root !== null,
    base,
    onBase: setBase,
    open: { label: state.building ? "Reading the commits…" : "Review commits with Review Voice", busy: state.building || running !== null, onPress: () => void open() },
    problem: state.problem,
    sheet: sheet && {
      title: `Review ${short(sheet.head)} against ${sheet.base} with review-voice ${sheet.version}`,
      sentence: `Sends the diff of the commits from ${short(sheet.mergeBase)} to ${short(sheet.head)} (${files(sheet.reviewed.length)}) to Claude, `
        + `through Claude Code at ${sheet.claude}${sheet.claudeConfigDir ? ` with the configuration in ${sheet.claudeConfigDir}` : ""}. It is billed to whichever account that is signed in to, which Tervin has not checked.`,
      more: [
        "Its agents may read any file of that commit and everything review-voice puts in the review's folder: the changed files as they were before it, the last ten commits on each, who wrote the commits, its reports on the change, and its configuration at the base commit, reviewer names and commands included. What they read goes to Claude too.",
        `Excerpts of past reviews from ${sheet.store} may go with it: yours, and any by other people or in other repositories that review-voice has synced there. The review is recorded there, under ${sheet.repository}.`,
        "Uncommitted changes are not reviewed. Nothing is posted to GitHub, and the repository's own commands are not run. Its agents run under review-voice's limits, not Tervin Rules.",
      ],
      command: sheet.command,
      reviewed: sheet.reviewed,
      leftOut: sheet.leftOut,
      conventions: sheet.conventions,
      unread: sheet.unread.map((line) => `review-voice left out a convention document: ${line}`),
      diff: sheet.diff,
      onRun: () => void run(sheet),
      onCancel: () => { change(key, { sheet: null }); void api.reviewVoiceDiscard(sheet.id).catch(() => {}); },
    },
    running: running && {
      line: `Reviewing ${short(running.sheet.head)} against ${running.sheet.base}, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
      stop: running.stopping ? null : () => void stop(),
    },
    done: done && {
      title: `review-voice ${done.sheet.version} on ${short(report?.head ?? done.sheet.head)} against ${done.sheet.base}`,
      lines: [
        ending(done.answer.output, report),
        report?.error ?? null,
        done.answer.asShown === null ? "review-voice left no diff to compare with the sheet's." : null,
        done.answer.asShown === false ? "The diff review-voice took is not the one the sheet showed." : null,
        done.answer.ledger,
        done.answer.kept,
      ].filter((line): line is string => Boolean(line)),
      findings: (report?.findings ?? []).map((f) => ({
        key: `${runId}:${f.findingId}`, tier: f.severity, where: `${f.path}:${f.line}`, text: f.text,
        said: state.said[f.findingId] ?? null,
        busy: state.asking !== null,
        // A report with no run in the store has nothing to record a press on.
        say: runId ? (action: api.VoiceAction, words: string) => void say(f.findingId, action, words) : null,
      })),
      why: runId ? { text: state.why, busy: state.asking !== null, onPress: () => void explain() } : null,
      held: (report?.held ?? []).map((h, i) => ({
        key: `${i}`, where: `${h.path}:${h.line}`, text: h.text ?? "", why: `Held back, ${h.verdict}: ${h.reason}`,
      })),
      notes: report?.notes ?? [],
      run: report?.runId ? `Run ${report.runId} in review-voice's store.` : null,
    },
  };
}

/** What is known of the ending, kept apart from whether there is a report to read. */
function ending(out: api.VoiceOutput, report: Report | null): string {
  if (!report) {
    return `There is no report to draw. ${voiceEnding(out)}`;
  }
  if (out.stoppedAfterSecs !== null) {
    return `Stopped after ${out.stoppedAfterSecs} s, so these are not a whole review.`;
  }
  if (out.exit !== 0) {
    return `review-voice exited ${out.exit ?? "on a signal"}, so this is not a completed review. ${out.stderr.trim()}`.trim();
  }
  const raised = report.findings.length === 0 ? "review-voice raised no finding" : `${report.findings.length} raised`;
  return `${raised}${report.held.length > 0 ? `, ${report.held.length} held back` : ""}.`;
}
