/**
 * A Task's pull request, read and written through the person's own `gh` (spec 043 US3).
 *
 * **No timer.** It is read when a Task is chosen, when the window regains focus and on
 * Refresh, and every read says when it was. A check's state and a thread's resolution are
 * GitHub's words, drawn with no bar and no count of how many are left.
 *
 * **Create and Merge are presses.** Each sends back what was on screen, and the host refuses
 * when that is no longer what it finds.
 *
 * **Send carries what is ticked and drawn.** A ticked check draws the log that will go with it
 * before Send is offered, because the text is somebody else's and goes to an agent.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { formatElapsed } from "../../lib/time";
import { clock } from "./useComments";

type Disabled = { disabled: true; disabledReason: string } | { disabled: false };

const off = (disabledReason: string): Disabled => ({ disabled: true, disabledReason });
const ON: Disabled = { disabled: false };

type Working = "create" | "merge" | "send";

/** Everything held about one Task; choosing another starts an empty one. */
interface Held {
  key: string | null;
  view: api.PullRequestView | null;
  /** Why the last read did not answer at all. */
  unread: string | null;
  reading: boolean;
  draft: api.PrDraft | null;
  drafting: boolean;
  ticked: Record<string, boolean>;
  /** A ticked check's log, `null` while it is read; `missing` is why there is none. */
  logs: Record<string, { text: string } | { missing: string } | null>;
  said: string | null;
  problem: string | null;
}

const nothing = (key: string | null): Held => ({
  key, view: null, unread: null, reading: key !== null, draft: null, drafting: false,
  ticked: {}, logs: {}, said: null, problem: null,
});

export const short = (sha: string) => sha.slice(0, 8);

const mergedLine = (key: string, number: number) =>
  `${key}: GitHub merged pull request #${number}. The worktree and branch are kept.`;

/** Where a draft would go, in a sentence. */
function destinationLine(destination: api.PrDestination): string {
  switch (destination.kind) {
    case "github": return `Sends to github.com ${destination.repo}.`;
    case "local": return `origin is a path on this machine, ${destination.path}, not a host.`;
    case "other": return `origin is ${destination.url}, which is not github.com.`;
    case "none": return "This repository has no origin remote.";
  }
}

const STATE: Record<api.PullRequestState, string> = { open: "open", closed: "closed", merged: "merged" };

const failed = (check: api.PullRequestCheck) => !["pass", "skipping", "pending"].includes(check.bucket);
const checkKey = (check: api.PullRequestCheck) => `check ${check.workflow} ${check.name} ${check.link}`;
const checkName = (check: api.PullRequestCheck) => check.workflow ? `${check.workflow}, ${check.name}` : check.name;

/** How long a check took, or has been going as of the read. */
function elapsed(check: api.PullRequestCheck, readAt: string): string {
  if (!check.started_at) return "";
  const ms = Date.parse(check.completed_at ?? readAt) - Date.parse(check.started_at);
  if (Number.isNaN(ms)) return "";
  return check.completed_at ? `, took ${formatElapsed(ms)}` : `, started ${formatElapsed(ms)} before this read`;
}

const threadAddress = (thread: api.PullRequestThread) =>
  thread.line === null ? thread.path : `${thread.path}:${thread.line}`;
const threadState = (thread: api.PullRequestThread) =>
  `${thread.resolved ? "resolved" : "unresolved"}${thread.outdated ? ", outdated" : ""}`;
const said = (thread: api.PullRequestThread) =>
  thread.comments.map((comment) => ({ author: comment.author ?? "a deleted account", body: comment.body }));

export function usePullRequest({ task, here, sameProject, busy, onMerged, orbitOverride }: {
  task: api.Task | null;
  here: string;
  sameProject: () => boolean;
  /** Whether a verdict is being recorded. */
  busy: boolean;
  onMerged: (taskId: string, line: string) => void;
  /** The reason to merge over Orbit's failing verify: `null` while one is needed and empty. */
  orbitOverride?: api.OrbitOverride | null;
}) {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const thread = useWorkspace((s) => task?.thread_id ? s.threads[task.thread_id] : undefined);
  const taskId = task?.id ?? null;
  // The branch too: a lane picked from an arena gives the Task one, and the answer about the
  // Task without it is not about the work an Approve would now merge.
  const key = taskId === null ? null : `${here}\u0000${taskId}\u0000${task?.branch ?? ""}`;
  const [held, setHeld] = useState(() => nothing(key));
  if (held.key !== key) setHeld(nothing(key));
  // Of the window and not of the Task: the host takes one at a time.
  const [working, setWorking] = useState<Working | null>(null);
  const reads = useRef(0);
  const writing = useRef(false);
  const drawn = useRef(key);
  useEffect(() => { drawn.current = key; }, [key]);

  // Read through a ref: it is a new function each render, and a read must not start on one.
  const merged = useRef((_number: number) => {});
  useEffect(() => {
    merged.current = (number) => { if (task) onMerged(task.id, mergedLine(task.key, number)); };
  });

  /** Change what is held, unless it is about another Task by now. */
  const patch = useCallback((change: Partial<Held> | ((h: Held) => Partial<Held>)) => {
    setHeld((h) => h.key === key ? { ...h, ...(typeof change === "function" ? change(h) : change) } : h);
  }, [key]);

  const read = useCallback(async () => {
    // A write about a Task since left must not read over the answer about the one chosen.
    if (taskId === null || drawn.current !== key || !sameProject()) return;
    const mine = ++reads.current;
    patch({ reading: true });
    try {
      const view = await api.prStatus(taskId);
      if (mine !== reads.current || !sameProject()) return;
      patch({ view, unread: null, reading: false });
      if (view.finished && view.pull_request) merged.current(view.pull_request.number);
    } catch (error) {
      if (mine === reads.current && sameProject()) patch({ view: null, unread: describeError(error), reading: false });
    }
  }, [taskId, key, sameProject, patch]);

  useEffect(() => {
    if (taskId === null) return;
    const onFocus = () => void read();
    void read();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      reads.current = reads.current + 1;
    };
  }, [taskId, read]);

  const { view } = held;
  const pr = view?.pull_request ?? null;
  const open = view?.recorded?.state === "open";
  const onGithub = view?.recorded?.state ?? null;

  async function compose() {
    if (taskId === null || held.drafting || !sameProject()) return;
    patch({ drafting: true });
    try {
      const draft = await api.prCompose(taskId);
      if (sameProject()) patch({ draft });
    } catch (error) {
      if (sameProject()) pushNotice(describeError(error));
    } finally {
      patch({ drafting: false });
    }
  }

  /** One write at a time, with its failure kept beside the button that made it. */
  async function write(kind: Working, act: () => Promise<Partial<Held>>) {
    if (writing.current || busy || !sameProject()) return;
    writing.current = true;
    setWorking(kind);
    patch({ said: null, problem: null });
    try {
      patch(await act());
    } catch (error) {
      patch({ problem: describeError(error) });
    } finally {
      writing.current = false;
      setWorking(null);
      // A refused or interrupted write can follow one GitHub took.
      if (kind !== "send") void read();
    }
  }

  const create = () => {
    const { draft } = held;
    if (!draft || !view?.repo || !view.branch || !view.create || taskId === null) return;
    const { repo, branch, create: { base } } = view;
    void write("create", async () => {
      const made = await api.prCreate(taskId, { title: draft.title, body: draft.body, repo, branch, base });
      return { said: made.url ? `Opened ${made.url}.` : null, problem: made.problem, draft: null };
    });
  };

  const merge = () => {
    if (!pr || pr.merge.kind !== "offered" || !view?.repo || taskId === null || !task || orbitOverride === null) return;
    const { repo } = view;
    void write("merge", async () => {
      const done = await api.prMerge(taskId, { repo, number: pr.number, head: pr.head, base: pr.base, orbit_override: orbitOverride });
      if (done.merged) {
        if (done.problem) pushNotice(`${task.key}: ${done.problem}`);
        if (sameProject()) onMerged(taskId, mergedLine(task.key, pr.number));
      }
      return {
        said: done.merged || done.problem ? null : "GitHub took the merge and does not report it merged yet. Refresh reads it again.",
        problem: done.problem,
      };
    });
  };

  const failures = pr?.checks.filter(failed) ?? [];
  const tickedChecks = failures.filter((check) => held.ticked[checkKey(check)]);
  const tickedThreads = pr?.threads.filter((t) => !t.resolved && held.ticked[t.id]) ?? [];
  const ticks = tickedChecks.length + tickedThreads.length;

  function tickCheck(check: api.PullRequestCheck, on: boolean) {
    const id = checkKey(check);
    patch((h) => ({ ticked: { ...h.ticked, [id]: on }, said: null }));
    const log = held.logs[id];
    if (!on || taskId === null || log === null || (log && "text" in log)) return;
    const keep = (found: Held["logs"][string]) => patch((h) => ({ logs: { ...h.logs, [id]: found } }));
    keep(null);
    api.prCheckLog(taskId, check.link).then(
      (text) => keep({ text }),
      (error: unknown) => keep({ missing: describeError(error) }),
    );
  }

  const target = !task?.thread_id ? "No Thread is recorded for this Task, so there is nothing to send to."
    : !thread ? "This Task's Thread is not running in this window."
    : thread.paneId ? "Tervin observes this Thread in a pane and cannot send to it."
    : null;
  const sendOff = target
    ?? (working === "send" ? "Sending"
      : working || busy ? "Another action is running"
      : ticks === 0 ? "Tick a failed check or a review thread to send it"
      : tickedChecks.some((check) => held.logs[checkKey(check)] === null) ? "Reading the log"
      : null);

  const send = () => {
    const threadId = task?.thread_id;
    if (sendOff || !threadId || !pr) return;
    void write("send", async () => {
      const content = [
        `From pull request #${pr.number}, ${pr.url}. The check logs and comments below are from GitHub.`,
        ...tickedChecks.map((check) => {
          const log = held.logs[checkKey(check)];
          return `Check ${checkName(check)}: ${check.state}\n${check.link}${log && "text" in log ? `\n\n${log.text}` : ""}`;
        }),
        ...tickedThreads.map((t) =>
          [`Review thread on ${threadAddress(t)}, ${threadState(t)}`, ...said(t).map((c) => `${c.author}: ${c.body}`)].join("\n")),
      ].join("\n\n");
      const notices = await api.threadSend(threadId, content,
        tickedThreads.filter((t) => t.hunk).map((t) => ({ kind: "diff", path: t.path, patch: t.hunk })));
      for (const notice of notices) pushNotice(notice);
      return { ticked: {}, said: `Sent ${ticks} ${ticks === 1 ? "item" : "items"} to the agent at ${clock(new Date())}.` };
    });
  };

  const writeOff = working ? off(working === "create" ? "Opening the pull request" : working === "merge" ? "Merging" : "Sending")
    : busy ? off("Recording the verdict") : held.reading ? off("Reading the pull request") : ON;

  const unpushed = view?.repo && view.branch && view.local_head && view.pushed_head !== view.local_head
    ? `${view.pushed_head
      ? `origin/${view.branch} was at ${short(view.pushed_head)} when this clone last saw it, and the branch here is at ${short(view.local_head)}.`
      : `This clone has not seen ${view.branch} on origin.`} Push it under Commit and push, in this Task's copy of the repo, or with git push -u origin ${view.branch}.`
    : null;

  return {
    /** Whether a create or a merge is out, which every verdict waits for. */
    writing: working === "create" || working === "merge",
    /** Why Approve has to wait: which Approve this is turns on whether one is open. */
    waiting: task?.branch && view === null && held.reading ? "Reading the pull request"
      : task?.branch && held.unread ? "The pull request could not be read"
      // A branch nobody pushed has no pull request, so a Task with one is approved as ever.
      : view?.problem && view.pushed_head && !view.recorded ? "The branch is on origin, and whether it has an open pull request could not be read"
      : open && !view?.local_head ? "The Task's branch could not be read"
      : open && !pr ? "The branch the pull request merges into could not be read" : null,
    onGithub,
    number: view?.recorded?.number ?? null,
    /** The branch GitHub would merge an open pull request into, which its change is drawn from. */
    base: open ? pr?.base ?? null : null,
    /** The commit an Approve records, sent only where a pull request is open. */
    head: open ? view?.local_head ?? undefined : undefined,
    fact: open ? [
      `Pull request #${view!.recorded!.number} is open. Approve records the verdict on commit ${short(view!.local_head ?? "")} and leaves the branch alone; Merge is below, once that commit is approved.`,
      "Uncommitted changes in the worktree are not part of that commit. Reject and Send back leave the pull request open on GitHub.",
    ] : onGithub === "merged" ? [
      `GitHub merged pull request #${view!.recorded!.number}. Approve marks the Task Done and merges nothing here; the worktree and branch are kept.`,
      ...(pr && view!.local_head && view!.local_head !== pr.head
        ? [`The branch here is at ${short(view!.local_head)}, which is not ${short(pr.head)}, the commit GitHub merged.`] : []),
    ] : null,
    read,
    panel: {
      refresh: { label: "Refresh pull request", onClick: () => { void read(); }, disabled: held.reading ? off("Reading the pull request") : ON },
      readLine: view && !view.absent && !view.problem ? `Read through gh at ${clock(new Date(view.read_at))}.` : null,
      absent: view?.absent ?? null,
      problem: held.unread ?? view?.problem ?? null,
      lastKnown: view?.problem && view.recorded
        ? `When it last answered, pull request #${view.recorded.number} was ${STATE[view.recorded.state]}: ${view.recorded.url}` : null,
      title: pr ? `#${pr.number} ${pr.title}` : null,
      meta: pr ? `${STATE[pr.state]}${pr.draft ? ", draft" : ""}, into ${pr.base}, at ${short(pr.head)}. ${pr.url}` : null,
      unpushed: pr?.state === "merged" && !view?.create ? null : unpushed,
      checksLine: pr?.state !== "open" ? null : pr.checks_problem ?? (pr.checks.length === 0 ? "GitHub reports no checks." : null),
      checks: pr?.checks.map((check) => {
        const id = checkKey(check);
        const log = held.logs[id];
        const ticked = !!held.ticked[id];
        return {
          id, name: checkName(check), state: `${check.state}${elapsed(check, view!.read_at)}`, link: check.link, failed: failed(check),
          tick: failed(check) ? { label: `Send ${checkName(check)}`, checked: ticked, onChange: (on: boolean) => tickCheck(check, on) } : null,
          log: ticked && log && "text" in log ? log.text : null,
          note: !ticked || log === undefined ? null : log === null ? "Reading the log." : "missing" in log ? `${log.missing} Its name and link are sent.` : null,
        };
      }) ?? [],
      threadsLine: pr?.state !== "open" ? null : pr.threads_problem
        ?? (pr.threads_unread > 0 ? `${pr.threads_unread} more review threads were not read.` : pr.threads.length === 0 ? "GitHub reports no review threads." : null),
      threads: pr?.threads.map((t) => ({
        id: t.id, title: `${said(t)[0]?.author ?? "No author"} on ${threadAddress(t)}, ${threadState(t)}`, hunk: t.hunk, comments: said(t),
        unread: t.comments_unread > 0 ? `${t.comments_unread} more comments were not read.` : null,
        tick: t.resolved ? null : { label: `Send the thread on ${threadAddress(t)}`, checked: !!held.ticked[t.id],
          onChange: (on: boolean) => patch((h) => ({ ticked: { ...h.ticked, [t.id]: on }, said: null })) },
      })) ?? [],
      send: pr?.state === "open" && (failures.length > 0 || pr.threads.some((t) => !t.resolved))
        ? { label: "Send ticked to the agent", onClick: send, disabled: sendOff ? off(sendOff) : ON } : null,
      draft: {
        onClick: () => { void compose(); },
        disabled: held.drafting ? off("Composing the draft") : ON,
        shown: held.draft && { title: held.draft.title, body: held.draft.body, destination: destinationLine(held.draft.destination) },
      },
      create: !view?.create ? null : held.draft
        ? { line: "Runs this, with the title and text above:", command: view.create.command, onClick: create, disabled: writeOff }
        : null,
      createLine: view?.create && !held.draft ? "Draft the pull request to read it before creating it." : null,
      merge: pr?.merge.kind === "offered" ? {
        command: pr.merge.command, onClick: merge,
        disabled: orbitOverride === null && !working ? off(t("orbit.override.required")) : writeOff,
      } : null,
      mergeLine: pr?.merge.kind === "absent" ? `Merge is not offered. ${pr.merge.reason}` : null,
      said: held.said,
      failure: held.problem,
      launchpad: t("launchpad.where"),
    },
  };
}
