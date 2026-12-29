/**
 * The agent's own task list, as it last reported it (#987).
 *
 * A count in words and never a fraction: the agent rewrites the list as it goes, so its length
 * is not when the work ends. A plan with no states is a plan, and is Specs' to draw.
 */

import type { TervinEvent } from "./api";
import type { ThreadView } from "./store";
import { turnInFlight } from "./threadstate";
import { t } from "./strings";

export type TaskState = "completed" | "in_progress" | "pending" | null;

export interface AgentTaskList {
  tasks: { text: string; state: TaskState }[];
  /** When the agent reported it. */
  at: string;
  /** Why it may no longer be what the agent is doing, or null while it is. */
  stale: "ended" | "prompted" | null;
}

const STATES: ReadonlySet<unknown> = new Set(["completed", "in_progress", "pending"]);

function tasksOf(event: TervinEvent): AgentTaskList["tasks"] {
  const steps = Array.isArray(event.payload.steps) ? (event.payload.steps as Record<string, unknown>[]) : [];
  return steps.map((step) => ({
    text: String(step.description ?? ""),
    state: STATES.has(step.status) ? (step.status as TaskState) : null,
  }));
}

export function agentTaskList(thread: ThreadView): AgentTaskList | null {
  let prompted = false;
  let restarted = false;
  for (let i = thread.events.length - 1; i >= 0; i -= 1) {
    const event = thread.events[i]!;
    if (event.payload.type === "user.prompted") prompted = true;
    // A resumed session starts "working" with no turn, on a list from the one before.
    if (event.payload.type === "thread.started") restarted = true;
    if (event.payload.type === "plan.cleared") return null;
    if (event.payload.type !== "plan.proposed") continue;
    const tasks = tasksOf(event);
    if (!tasks.some((task) => task.state !== null)) continue;
    const working = thread.info?.running === true && (turnInFlight(thread.state) || thread.info.turn_active);
    return { tasks, at: event.ts, stale: !working ? "ended" : prompted ? "prompted" : restarted ? "ended" : null };
  }
  return null;
}

/** "2 done, 1 in progress, 4 to do", naming only the states the list holds. */
export function taskCount(tasks: AgentTaskList["tasks"]): string {
  const words: [TaskState, string][] = [
    ["completed", "done"],
    ["in_progress", t("tasklist.inProgress")],
    ["pending", t("tasklist.toDo")],
    [null, t("tasklist.withNoStateGiven")],
  ];
  return words
    .map(([state, word]) => [tasks.filter((task) => task.state === state).length, word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(", ");
}
