import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { announceVerdictRequest } from "../../lib/toastverbs";
import { laneViews, type LaneView } from "../board/lanes";
import { criterionLine, useJudge } from "./useJudge";
import { short, usePullRequest } from "./usePullRequest";
import type { Carried } from "./useComments";

type Disabled = { disabled: true; disabledReason: string } | { disabled: false };

/**
 * The Verdict row's sub (spec 013 FR-003): each field named as what it is. The Role is the
 * Task's current assignment, a runtime read from the ledger is the one last recorded, and a
 * test count is a summary parsed from one Block's output, never a run Tervin watched.
 */
function verdictSub(row: api.GateReview): string {
  const role = row.role_name ? `${row.role_name} (current Role)` : "No Role";
  const runtime = !row.runtime_name ? "runtime not recorded"
    : row.runtime_source === "run" ? `${row.runtime_name} (runtime last recorded)` : row.runtime_name;
  const tests = row.tests && row.tests_command
    ? `, tests reported in the output of ${row.tests_command}: ${row.tests.passed} passed, ${row.tests.failed} failed`
    : ", no test run observed";
  return `${role} on ${runtime}${tests}`;
}

/** What git and a lane's own Blocks say of its work, as Review draws it under the lane. */
function laneFacts(lane: api.ArenaReview["lanes"][number]): string[] {
  const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
  return [
    lane.files === null ? "Its change could not be read" : `${files(lane.files)} changed since the base`,
    ...(lane.outside ? [`${files(lane.outside)} outside this project's directory, which an approval merges too`] : []),
    ...(lane.uncommitted ? [`${files(lane.uncommitted)} not committed, which an approval does not merge`] : []),
    lane.tests && lane.tests_command
      ? `Tests reported in the output of ${lane.tests_command}: ${lane.tests.passed} passed, ${lane.tests.failed} failed`
      : "No test run observed",
    ...lane.criteria.map(criterionLine),
  ];
}

function useOrbitReview(run: api.OrbitRunView | undefined, here: string) {
  const taskId = run?.task_id;
  const key = run ? `${here}\u0000${run.task_id}\u0000${run.run_id}` : null;
  const [selected, setSelected] = useState(key);
  const [report, setReport] = useState<api.OrbitReportView | null>(null);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  if (selected !== key) {
    setSelected(key);
    setReport(null);
    setProblem(null);
    setReason("");
  }

  // A refresh or a verify can replace the run object without changing the selection.
  useEffect(() => {
    if (!taskId) return;
    let current = true;
    void api.orbitReport(taskId).then(
      (result) => { if (current) setReport(result); },
      (error) => { if (current) setProblem(describeError(error)); },
    );
    return () => { current = false; };
  }, [key, taskId]);

  const verify = run?.verify;
  // A reason is about the verify it was written under, so another one starts it again.
  const about = verify ? JSON.stringify([verify.tree_hash, verify.sentence, verify.reasons]) : null;
  const [reasonAbout, setReasonAbout] = useState(about);
  if (reasonAbout !== about) {
    setReasonAbout(about);
    setReason("");
  }
  const needsReason = verify?.verdict === "fail" || verify?.verdict === "incomplete";
  // Undefined where none is needed and null while one is needed and unwritten.
  const override = !verify || !needsReason ? undefined
    : reason.trim() ? { reason: reason.trim(), tree_hash: verify.tree_hash } : null;
  const given = !!verify?.tree_hash && run?.overridden_tree === verify.tree_hash;
  return run && { report, problem, verify, reason, setReason, needsReason, override, given };
}

/**
 * The diff of the range Approve would merge. Held under the range it was read for, so what is
 * drawn and what Approve sends cannot be two candidates.
 */
function useCandidateDiff(cut: api.OrbitCut | null, here: string) {
  const { base, candidate } = cut ?? {};
  const [attempt, setAttempt] = useState(0);
  const key = cut && [here, base, candidate, attempt].join("\u0000");
  const [held, setHeld] = useState<{ key: string; files: api.FileDiff[] | null; problem: string | null } | null>(null);
  useEffect(() => {
    if (!key || !base || !candidate) return;
    let current = true;
    api.gitDiff({ range: { base, candidate } }).then(
      (files) => { if (current) setHeld({ key, files, problem: null }); },
      (error) => { if (current) setHeld({ key, files: null, problem: t("orbit.diff.failed", { why: describeError(error) }) }); },
    );
    return () => { current = false; };
  }, [key, base, candidate]);
  if (!cut || !key) return null;
  const read = held?.key === key ? held : null;
  return {
    key, range: `${short(cut.base)}..${short(cut.candidate)}`, files: read?.files ?? null, problem: read?.problem ?? null,
    /** Why Approve waits, or null once this very range is on screen. */
    waiting: read?.files ? null : read?.problem ?? t("orbit.diff.loading"),
    again: () => setAttempt((n) => n + 1),
  };
}

/** What an Approve of a Task's own work sends, or why Approve waits. */
export type Drawn = { shown: api.Shown } | { why: string };

/**
 * Task identity and checkout identity are different; only gate_list joins them. `carry` is what
 * Send back takes of the comments on a Task's checkout, read at the press. `drawn` is what of a
 * Task's own work is on screen to approve, or why it is not there yet.
 */
export function useVerdict(chooseRoot: (path: string) => void,
  carry: () => ((worktree: string | null, taskId: string) => Carried | null) | null = () => null,
  drawn: (task: api.Task, base: string | null) => Drawn = () => ({ why: t("verdict.approve.reading") })) {
  const project = useWorkspace((state) => state.environment?.project_root ?? null);
  const switches = useWorkspace((state) => state.projectSwitches);
  const pushNotice = useWorkspace((state) => state.pushNotice);
  const threads = useWorkspace((state) => state.threads);
  const pending = useWorkspace((state) => state.pendingApprovals);
  const [rows, setRows] = useState<api.GateReview[]>([]);
  const [runs, setRuns] = useState<api.OrbitRunView[]>([]);
  const [verifying, setVerifying] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reading = useRef(0);
  const selection = useRef<string | null>(null);
  const writing = useRef(false);
  // The project whose open gates Review has read once: those are not news.
  const seenGates = useRef<string | null>(null);
  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  // Clear before paint, including the interval before the new environment arrives.
  if (drawnAt !== here) {
    setDrawnAt(here);
    setRows([]);
    setRuns([]);
    setVerifying([]);
    setSelected(null);
    setNote("");
    setLoading(true);
    setBusy(false);
    setProblem(null);
  }
  const sameProject = useCallback(() => {
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  }, [project, switches]);

  const read = useCallback(async (failure?: string) => {
    const generation = ++reading.current;
    const current = () => generation === reading.current && sameProject();
    setLoading(true);
    setProblem(null);
    try {
      const [found, orbitRuns] = await Promise.all([api.gateList(), api.orbitRuns().catch(() => [])]);
      if (!current()) return;
      const quiet = seenGates.current !== here;
      seenGates.current = here;
      for (const { gate, task } of found) {
        if (gate?.kind === "pr" && gate.answered_at === null) {
          announceVerdictRequest(task, gate.requested_at, quiet);
        }
      }
      setRows(found);
      setRuns(orbitRuns);
      setProblem(failure ?? null);
    } catch (error) {
      if (!current()) return;
      setRows([]);
      setProblem(failure ? `${failure} Pending verdicts could not be refreshed: ${describeError(error)}` : describeError(error));
    }
    if (current()) setLoading(false);
  }, [sameProject, here]);
  useEffect(() => {
    selection.current = null;
    writing.current = false;
    void read();
    return () => { reading.current = reading.current + 1; };
  }, [read]);

  // A step of the merge queue ended: its Task has left Review, or can be approved again.
  useEffect(() => {
    const stop = api.on<{ said: string | null }>(api.MERGE_EVENT, ({ said }) => {
      if (said && !writing.current) void read();
    });
    return () => { void stop.then((done) => done()); };
  }, [read]);

  const chosen = rows.find((row) => row.task.id === selected) ?? null;
  const run = runs.find((entry) => entry.task_id === chosen?.task.id);
  const orbit = useOrbitReview(run, here);
  const verifyingThis = !!run && verifying.includes(run.run_id);
  const verifyDisabled: Disabled = verifyingThis ? { disabled: true, disabledReason: t("orbit.verifying") }
    : busy ? { disabled: true, disabledReason: t("orbit.recording") } : { disabled: false };

  async function verifyOrbit() {
    if (!run || !orbit || verifyDisabled.disabled || writing.current || !sameProject() || selection.current !== run.task_id) return;
    setVerifying((ids) => [...ids, run.run_id]);
    orbit.setReason("");
    try {
      const verify = await api.orbitVerify(run.task_id);
      if (sameProject()) {
        setRuns((held) => held.map((r) => r.run_id === run.run_id ? { ...r, verify } : r));
      }
    } catch (error) {
      if (sameProject() && selection.current === run.task_id) pushNotice(describeError(error));
    } finally {
      if (sameProject()) setVerifying((ids) => ids.filter((id) => id !== run.run_id));
    }
  }

  function clearSelection() {
    if (!sameProject()) return;
    selection.current = null;
    setSelected(null);
    setNote("");
    setProblem(null);
  }
  const github = usePullRequest({
    task: chosen?.task ?? null, here, sameProject, busy,
    // The host takes the reason given at Approve for the same tree.
    orbitOverride: orbit?.override ?? (orbit?.given ? undefined : orbit?.override),
    onMerged: (id, line) => {
      pushNotice(line);
      if (selection.current === id) {
        clearSelection();
        chooseRoot("");
      }
      void read();
    },
  });
  // Orbit's candidate and not the Task's own branch: a pull request of that branch is about other work.
  const cut = orbit?.report?.cut ?? null;
  const candidate = useCandidateDiff(cut, here);
  const approveLabel = !cut && (github.onGithub === "open" || github.onGithub === "merged") ? "Approve" : "Approve and merge";
  function choose(id: string) {
    if (!sameProject() || writing.current || loading) return;
    const row = rows.find((entry) => entry.task.id === id);
    if (!row) return;
    selection.current = id;
    setSelected(id);
    setNote("");
    setProblem(null);
    chooseRoot(row.task.worktree ?? "");
  }
  // What GitHub merged needs nothing of the host's here, so it is approved without a fetch.
  const unfetched = github.onGithub === "merged" ? null : chosen?.on_host ?? null;
  const incompleteLaunch = chosen !== null && !chosen.on_host && !(chosen.task.branch && chosen.task.worktree) &&
    (chosen.task.branch !== null || chosen.task.worktree !== null || chosen.task.thread_id !== null);
  const arena = chosen?.arena ?? null;
  const unpicked = arena !== null && arena.arena.picked === null;
  const judge = useJudge({
    task: chosen?.task.id ?? null, review: arena, open: unpicked, here,
    reread: () => { if (sameProject() && !writing.current) void read(); },
  });
  /** The commit of the picked lane that was read here, which an Approve is of. */
  const reviewed = arena?.lanes.find((lane) => lane.letter === arena.arena.picked)?.tip ?? undefined;
  /** GitHub merged it: the commit is the pull request's to name, and its branch may be gone. */
  const merged = github.onGithub === "merged";
  async function pick(lane: LaneView) {
    if (!sameProject() || !chosen || selection.current !== chosen.task.id || writing.current || loading) return;
    writing.current = true;
    setBusy(true);
    const generation = reading.current;
    let failure: string | undefined;
    let picked: api.Task | null = null;
    try {
      picked = await api.arenaPick(chosen.task.id, lane.letter);
      if (sameProject()) pushNotice(`${lane.title} picked on ${picked.key}. The verdict is about its work.`);
    } catch (error) {
      failure = describeError(error);
    }
    if (!sameProject() || generation !== reading.current) return;
    writing.current = false;
    setBusy(false);
    // The pick is the board's either way: read it rather than draw what was asked for.
    await read(failure);
    // After the read: a checkout the listing does not name yet is let go of as gone (#853).
    if (picked && sameProject() && selection.current === picked.id) chooseRoot(picked.worktree ?? "");
  }
  // Orbit's candidate has a wait and an identity of its own, and what GitHub merged is merged
  // whether or not its worktree is still here.
  const onScreen: Drawn | null = !chosen || cut ? null
    : merged && github.number !== null ? { shown: { kind: "merged", number: github.number } } : drawn(chosen.task, github.base);
  const unreadWork = onScreen && "why" in onScreen ? onScreen.why : null;
  // The branch Approve names, and not another reading of the project's checkout.
  const landsOn = onScreen && "shown" in onScreen && onScreen.shown.kind === "checkout" ? onScreen.shown.into : null;
  function disabled(verdict: api.Verdict): Disabled {
    if (verdict === "approve" && verifyingThis) return { disabled: true, disabledReason: t("orbit.verifying") };
    if (verdict === "approve" && orbit?.override === null) {
      return { disabled: true, disabledReason: t("orbit.override.required") };
    }
    if (verdict === "approve" && orbit?.report?.cut_problem) {
      return { disabled: true, disabledReason: orbit.report.cut_problem };
    }
    if (verdict === "approve" && orbit && !orbit.report && !orbit.problem) {
      return { disabled: true, disabledReason: t("orbit.report.loading") };
    }
    if (verdict === "approve" && candidate?.waiting) {
      return { disabled: true, disabledReason: candidate.waiting };
    }
    const reason = busy ? "Recording the verdict" : github.writing ? "Waiting for GitHub" : loading ? "Reading pending verdicts" : !chosen
      ? "Choose the Task this verdict is about" : unpicked && verdict !== "reject" ? "Pick a lane first" : verdict === "approve" && !cut && github.waiting ? github.waiting : verdict === "approve" && !cut && arena && !reviewed && !merged
        ? "The picked lane's branch could not be read" : verdict === "approve" && !cut && unfetched
        ? t("verdict.on_host", { host: unfetched }) : verdict === "approve" && !cut && incompleteLaunch
        ? "Reconcile the incomplete launch before Approve and merge" : verdict === "approve" && unreadWork
        ? unreadWork : verdict === "approve" && (chosen.queued === "queued" || chosen.queued === "merging")
        ? t("mergeQueue.approve.waits") : verdict !== "approve" && !note.trim()
        ? "Write a note before Send back or Reject" : null;
    return reason ? { disabled: true, disabledReason: reason } : { disabled: false };
  }
  function overDisabled(): Disabled {
    const first = disabled("approve");
    return first.disabled || note.trim() ? first
      : { disabled: true, disabledReason: "Write the reason for approving over Unknot in the note" };
  }
  async function answer(verdict: api.Verdict, overUnknot = false) {
    if (!sameProject() || !chosen || selection.current !== chosen.task.id || writing.current
      || (overUnknot ? overDisabled() : disabled(verdict)).disabled) return;
    writing.current = true;
    setBusy(true);
    setProblem(null);
    const generation = reading.current;
    const current = () => sameProject() && generation === reading.current && selection.current === chosen.task.id;
    try {
      // Over Unknot the note is the reason, which the host writes into the verdict note itself.
      // Send back's note and the comments on its change set go as one prompt (spec 043 AS5).
      const carried = verdict === "send_back" ? carry()?.(chosen.task.worktree, chosen.task.id) ?? null : null;
      const written = overUnknot ? undefined
        : [note.trim(), carried?.text].filter(Boolean).join("\n\n") || undefined;
      const head = github.head ?? (merged ? undefined : reviewed);
      const approval: [head?: string, orbitOverride?: api.OrbitOverride, unknotOverride?: string, orbitCut?: api.OrbitCut, shown?: api.Shown] = [];
      if (verdict === "approve") {
        const orbitReason = orbit?.override ?? undefined;
        const unknotReason = overUnknot ? note.trim() : undefined;
        if (cut) approval.push(undefined, orbitReason, unknotReason, cut);
        else if (onScreen && "shown" in onScreen) approval.push(head, orbitReason, unknotReason, undefined, onScreen.shown);
      }
      const result = chosen.gate
        ? await api.gateAnswer(chosen.gate.id, verdict, written, ...approval)
        : await api.taskVerdict(chosen.task.id, verdict, written, ...approval);
      if (!current()) return;
      carried?.done();
      if (verdict === "approve" && !cut && github.head) {
        // Still in Review, with Merge the next press: the Task stays chosen.
        pushNotice(`${result.key}: Approved at ${short(github.head)}. Nothing is merged.`);
        setNote("");
        writing.current = false;
        setBusy(false);
        void github.read();
        // The Approve can have answered Orbit's verify for the merge that follows.
        if (approval[1]) void api.orbitRuns().then((found) => { if (sameProject()) setRuns(found); }, () => {});
        return;
      }
      const ending = verdict === "approve"
        ? result.status === "in_review" ? t("mergeQueue.approved") : cut ? t("orbit.cut.done", { candidate: short(cut.candidate), branch: cut.branch })
          : github.onGithub === "merged" ? "Approved. GitHub had already merged it; the worktree and branch are kept."
          : chosen.task.worktree
          ? "Approved and squash merged; the worktree and branch were deleted."
          : "Approved. No worktree to delete and no merge was performed."
        : verdict === "reject"
          ? "Rejected and cancelled; any worktree is kept until archived."
          : result.status === "in_progress"
            ? "Sent back to In progress with the note as the next prompt."
            : "Sent back to Ready for agent with the note attached. No Thread to prompt in this window.";
      const others = arena && verdict !== "send_back" ? " Its card says what became of the other lanes." : "";
      const hostRun = result.host_run ? ` ${result.host_run}` : "";
      pushNotice(`${result.key}: ${ending}${others}${hostRun}`);
      clearSelection();
      chooseRoot("");
      writing.current = false;
      setBusy(false);
      await read();
    } catch (error) {
      if (!current()) return;
      // A host failure can follow a durable decision or a completed merge. Refresh
      // its record before offering another answer; never retry the mutation.
      clearSelection();
      chooseRoot("");
      writing.current = false;
      setBusy(false);
      await read(describeError(error));
    } finally {
      // A verdict can stop the Task's session, and a failed one may have stopped it
      // before failing. Nothing else tells the window, which would go on offering End
      // Thread and Kill for a session the registry no longer holds.
      const lanes = chosen.arena?.arena.lanes.map((lane) => lane.thread_id) ?? [];
      for (const thread of new Set([chosen.task.thread_id, ...lanes])) {
        if (thread) void useWorkspace.getState().refreshThreadInfo(thread);
      }
      // A completion from the old project cannot unlock a write in the new one.
      if (sameProject() && generation === reading.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  const facts = unpicked ? [
    "Pick the lane this verdict is about. Its work becomes the Task's and the pick is made once.",
    "Reject needs no pick: it stops every lane and keeps their worktrees until the Task is archived.",
  ] : chosen ? [
    ...(arena ? ["Any verdict stops the other lanes. Approve then removes their worktrees where nothing is uncommitted, and keeps their branches. Files git ignores go with a worktree."] : []),
    ...(chosen.gate_observed ? [t("verdict.gate.observed")] : []),
    ...(cut ? [] : github.fact ?? []),
    ...(cut ? [
      t("orbit.cut", { branch: cut.branch, candidate: short(cut.candidate), target: cut.into }),
      ...(cut.delivered ? [t("orbit.cut.delivered", { branch: cut.delivered })] : []),
      ...(chosen.task.worktree ? [t("orbit.cut.kept", { path: chosen.task.worktree })] : []),
    // Why not is drawn beside Approve, or is the host's to say while the report is unread.
    ] : orbit && (orbit.report?.cut_problem || !chosen.task.worktree) ? [] : [unfetched ? t("verdict.on_host", { host: unfetched }) : incompleteLaunch
      ? "Reconcile the incomplete launch before Approve and merge; its branch or worktree record is missing."
      : github.fact ? `Worktree: ${chosen.task.worktree ?? "none"}.`
      : chosen.task.worktree
      ? `Worktree: ${chosen.task.worktree}. Reject keeps it until archived; Approve and merge deletes it and its branch after the merge lands.`
      : "No worktree to delete. Approve records the verdict without performing a merge."]),
    chosen.thread_live
      ? `A running Thread was observed in this window at the last refresh. Send back checks again before sending this note; ${github.onGithub === "open" ? "" : `${approveLabel} or `}Reject asks it to stop.`
      : "No Thread to prompt was observed in this window at the last refresh. Send back checks again and attaches the note to Ready for agent if none is running.",
    "Thread liveness covers this window only; a Thread under a daemon this window never started is not observed here.",
    ...(github.fact ? [] : [`${landsOn ? `Squash into ${landsOn}, as Review last read it` : "Squash into the project's branch, which is named here once the Task's change is read"}. Per-project squash, merge or rebase settings are not built yet.`,
    "The commit message uses the Task key, title and available attribution; editing it here is not built yet."]),
    cut ? t("orbit.diff.below") : chosen.task.worktree ? t("verdict.change.below")
      : orbit ? t("orbit.diff.not") : t("verdict.change.none"),
  ] : [];
  return {
    rows, chosen, busy, loading, problem, facts, clearSelection, candidate, base: github.base,
    arena: arena && {
      judge,
      converged: arena.converged ? "The lanes converged: every one that ran committed the same content" : null,
      lanes: laneViews(arena.arena, threads, pending).map((view, at) => {
        const lane = arena.arena.lanes[at]!;
        const facts = arena.lanes.find((row) => row.letter === lane.letter);
        return {
          ...view,
          facts: facts && lane.outcome !== "failed" ? laneFacts(facts) : [],
          range: facts?.tip && lane.outcome !== "failed" ? { base: arena.arena.base_sha, candidate: facts.tip } : null,
          pick: unpicked && (lane.outcome === "running" || lane.outcome === "stopped")
            ? { onClick: () => { void pick(view); }, disabled: (busy ? { disabled: true, disabledReason: "Recording the verdict" }
              : loading ? { disabled: true, disabledReason: "Reading pending verdicts" } : { disabled: false }) as Disabled }
            : null,
        };
      }),
    },
    sub: orbit ? orbit.report?.sub : chosen ? verdictSub(chosen) : null,
    orbit: orbit && { ...orbit, action: { disabled: verifyDisabled, onClick: () => void verifyOrbit() } },
    pullRequest: chosen ? { ...github.panel, read: github.read } : null,
    note, onNote: (value: string) => { if (!writing.current && sameProject() && selection.current === selected) setNote(value); },
    empty: !loading && !problem && rows.length === 0,
    picker: rows.length > 0 ? {
      label: "Task awaiting verdict", placeholder: "Choose a Task", value: selected,
      groups: [{ label: "Tasks in Review", rows: rows.map((row) => ({
        id: row.task.id, label: `${row.task.key}: ${row.task.title}`,
        note: row.gate?.summary ?? "No gate was recorded for this Task",
        ...(busy || loading ? { unavailable: busy ? "Recording the verdict" : "Reading pending verdicts" } : {}),
      })) }], onChange: choose,
    } : null,
    actions: (["approve", "send_back", "reject"] as const).map((verdict) => ({
      verdict, label: verdict === "approve" ? approveLabel : verdict === "send_back" ? "Send back" : "Reject",
      disabled: disabled(verdict), onClick: () => { void answer(verdict); },
    })),
    overUnknot: { disabled: overDisabled(), onClick: () => { void answer("approve", true); } },
    /** Read the pending verdicts again, keeping the change set and the Task chosen. */
    reread: () => {
      if (sameProject() && !writing.current) void read();
    },
    refresh: () => {
      if (!sameProject() || writing.current) return;
      clearSelection();
      chooseRoot("");
      void read();
    },
  };
}
