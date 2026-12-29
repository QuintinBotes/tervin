import type { Task } from "./api";
import { useWorkspace, type Surface } from "./store";
import type { ToastTone } from "./toasts";
import { t } from "./strings";

export const TOAST_VERBS = {
  agentLaunched: { tone: "good", get verb() { return t("toastverbs.view"); }, opens: "terminal" },
  verdictRequested: { tone: "warn", get verb() { return t("toastverbs.review"); }, opens: "review" },
  approved: { tone: "good", get verb() { return t("toastverbs.terminal"); }, opens: "terminal" },
  // Settings, because the audit log is drawn there; Decisions lists the Ledger's runs.
  refused: { tone: "info", get verb() { return t("toastverbs.auditLog"); }, opens: "settings" },
} satisfies Record<string, { tone: ToastTone; verb: string; opens: Surface }>;

/** Raised only where the host said the denial's audit row was written. */
export const REFUSED_TEXT = () => t("toastverbs.refusedRecordedInTheAudit");

export function pushVerbToast(event: keyof typeof TOAST_VERBS, text: string, threadId?: string | null) {
  const { tone, verb, opens } = TOAST_VERBS[event];
  const { projectSwitches, pushToast } = useWorkspace.getState();
  const id = pushToast({
    tone,
    text,
    action: {
      label: verb,
      onSelect: () => {
        const state = useWorkspace.getState();
        state.dismissToast(id);
        if (threadId && state.projectSwitches === projectSwitches) {
          if (state.revealThreadPane(threadId)) return;
          if (event === "agentLaunched") return showThreadInTerminal(threadId);
        }
        state.setSurface(opens);
      },
    },
  });
}

/** A Thread this window holds, in its pane where it has one, else in the Threads column. */
export function showThreadInTerminal(threadId: string) {
  const state = useWorkspace.getState();
  if (state.revealThreadPane(threadId)) return;
  state.setActiveThread(threadId);
  state.setTerminalColumn("threads", true);
  state.setSurface("terminal");
}

// A move into Review stamps the Task and its new Pr gate in one transaction. Board
// sees the Task's stamp first, and Review can read that same request on every visit.
const announcedVerdicts = new Set<string>();

// `quiet` records a request without raising it: one already open when Review first read it.
export function announceVerdictRequest(task: Task, requestedAt: string, quiet = false) {
  const key = JSON.stringify([task.project_root, task.id, requestedAt]);
  if (announcedVerdicts.has(key)) return;
  announcedVerdicts.add(key);
  if (quiet) return;
  pushVerbToast("verdictRequested", t("toastverbs.verdictRequestedOn", { title: task.title }));
}
