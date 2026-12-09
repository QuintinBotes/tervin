import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";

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

/** Where a draft would go, in a sentence. Nothing is sent from this build. */
function destinationLine(destination: api.PrDestination): string {
  switch (destination.kind) {
    case "github": return `Sends to github.com ${destination.repo}.`;
    case "local": return `origin is a path on this machine, ${destination.path}, not a host.`;
    case "other": return `origin is ${destination.url}, which is not github.com.`;
    case "none": return "This repository has no origin remote.";
  }
}

/** Task identity and checkout identity are different; only gate_list joins them. */
export function useVerdict(chooseRoot: (path: string) => void) {
  const project = useWorkspace((state) => state.environment?.project_root ?? null);
  const switches = useWorkspace((state) => state.projectSwitches);
  const pushNotice = useWorkspace((state) => state.pushNotice);
  const [rows, setRows] = useState<api.GateReview[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ taskId: string; draft: api.PrDraft } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const reading = useRef(0);
  const selection = useRef<string | null>(null);
  const writing = useRef(false);
  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  // Clear before paint, including the interval before the new environment arrives.
  if (drawnAt !== here) {
    setDrawnAt(here);
    setRows([]);
    setSelected(null);
    setNote("");
    setLoading(true);
    setBusy(false);
    setProblem(null);
    setDraft(null);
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
      const found = await api.gateList();
      if (!current()) return;
      setRows(found);
      setProblem(failure ?? null);
    } catch (error) {
      if (!current()) return;
      setRows([]);
      setProblem(failure ? `${failure} Pending verdicts could not be refreshed: ${describeError(error)}` : describeError(error));
    }
    if (current()) setLoading(false);
  }, [sameProject]);
  useEffect(() => {
    selection.current = null;
    writing.current = false;
    void read();
    return () => { reading.current = reading.current + 1; };
  }, [read]);

  const chosen = rows.find((row) => row.task.id === selected) ?? null;
  async function compose() {
    if (!chosen || drafting || !sameProject()) return;
    const taskId = chosen.task.id;
    setDrafting(true);
    try {
      const composed = await api.prCompose(taskId);
      if (sameProject() && selection.current === taskId) setDraft({ taskId, draft: composed });
    } catch (error) {
      if (sameProject()) pushNotice(describeError(error));
    } finally {
      setDrafting(false);
    }
  }
  const shownDraft = chosen && draft?.taskId === chosen.task.id ? draft.draft : null;
  function clearSelection() {
    if (!sameProject()) return;
    selection.current = null;
    setSelected(null);
    setNote("");
    setProblem(null);
  }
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
  const incompleteLaunch = chosen !== null && !(chosen.task.branch && chosen.task.worktree) &&
    (chosen.task.branch !== null || chosen.task.worktree !== null || chosen.task.thread_id !== null);
  function disabled(verdict: api.Verdict): Disabled {
    const reason = busy ? "Recording the verdict" : loading ? "Reading pending verdicts" : !chosen
      ? "Choose the Task this verdict is about" : verdict === "approve" && incompleteLaunch
        ? "Reconcile the incomplete launch before Approve and merge" : verdict !== "approve" && !note.trim()
        ? "Write a note before Send back or Reject" : null;
    return reason ? { disabled: true, disabledReason: reason } : { disabled: false };
  }
  async function answer(verdict: api.Verdict) {
    if (!sameProject() || !chosen || selection.current !== chosen.task.id || writing.current || disabled(verdict).disabled) return;
    writing.current = true;
    setBusy(true);
    setProblem(null);
    const generation = reading.current;
    const current = () => sameProject() && generation === reading.current && selection.current === chosen.task.id;
    try {
      const written = note.trim() || undefined;
      const result = chosen.gate
        ? await api.gateAnswer(chosen.gate.id, verdict, written)
        : await api.taskVerdict(chosen.task.id, verdict, written);
      if (!current()) return;
      const ending = verdict === "approve"
        ? chosen.task.worktree
          ? "Approved and squash merged; the worktree and branch were deleted."
          : "Approved. No worktree to delete and no merge was performed."
        : verdict === "reject"
          ? "Rejected and cancelled; any worktree is kept until archived."
          : result.status === "in_progress"
            ? "Sent back to In progress with the note as the next prompt."
            : "Sent back to Ready for agent with the note attached. No Thread to prompt in this window.";
      pushNotice(`${result.key}: ${ending}`);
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
      if (chosen.task.thread_id) void useWorkspace.getState().refreshThreadInfo(chosen.task.thread_id);
      // A completion from the old project cannot unlock a write in the new one.
      if (sameProject() && generation === reading.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  const facts = chosen ? [
    incompleteLaunch
      ? "Reconcile the incomplete launch before Approve and merge; its branch or worktree record is missing."
      : chosen.task.worktree
      ? `Worktree: ${chosen.task.worktree}. Reject keeps it until archived; Approve and merge deletes it and its branch after the merge lands.`
      : "No worktree to delete. Approve records the verdict without performing a merge.",
    chosen.thread_live
      ? "A running Thread was observed in this window at the last refresh. Send back checks again before sending this note; Approve and merge or Reject asks it to stop."
      : "No Thread to prompt was observed in this window at the last refresh. Send back checks again and attaches the note to Ready for agent if none is running.",
    "Thread liveness covers this window only; a Thread under a daemon this window never started is not observed here.",
    `Squash${chosen.merge_target ? ` into ${chosen.merge_target} (target observed at the last refresh)` : ": the merge target is unavailable"}. Per-project squash, merge or rebase settings are not built yet.`,
    "The commit message uses the Task key, title and available attribution; editing it here is not built yet.",
    "The diff below shows working-tree and index changes; committed branch changes are not compared with the merge target.",
  ] : [];
  return {
    rows, chosen, busy, loading, problem, facts, clearSelection,
    sub: chosen ? verdictSub(chosen) : null,
    pullRequest: chosen ? {
      onDraft: () => { void compose(); },
      disabled: drafting ? { disabled: true as const, disabledReason: "Composing the draft" } : { disabled: false as const },
      draft: shownDraft ? {
        title: shownDraft.title, body: shownDraft.body,
        destination: destinationLine(shownDraft.destination),
      } : null,
      absent: "Create is not built: sending a pull request needs the GitHub connector from spec 015, and nothing is sent from here.",
      launchpad: "Launchpad, the issues and pull requests across your repositories, needs the same connector from spec 015 and lists nothing in this build.",
    } : null,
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
      verdict, label: verdict === "approve" ? "Approve and merge" : verdict === "send_back" ? "Send back" : "Reject",
      disabled: disabled(verdict), onClick: () => { void answer(verdict); },
    })),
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
