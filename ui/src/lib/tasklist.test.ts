/** The agent's task list: which one is its newest, its count in words, and when it is old (#987). */

import { expect, it } from "vitest";
import { agentTaskList, taskCount } from "./tasklist";
import type { ThreadView } from "./store";

const event = (type: string, extra: Record<string, unknown> = {}) => ({ id: type, ts: "2026-12-27T14:02:00Z", payload: { type, ...extra } });
const list = event("plan.proposed", {
  steps: [
    { description: "Read", status: "completed" },
    { description: "Fix", status: "in_progress" },
    { description: "Test", status: "pending" },
    { description: "Ship" },
  ],
});
const thread = (events: unknown[], working = true) =>
  ({ events, state: working ? "executing" : "awaiting_input", info: { running: true, turn_active: working } }) as unknown as ThreadView;

it("counts_what_the_agent_reported_in_words_and_offers_no_fraction", () => {
  const found = agentTaskList(thread([list]))!;
  expect(taskCount(found.tasks)).toBe("1 done, 1 in progress, 1 to do, 1 with no state given");
  expect(found.stale).toBeNull();
});

it("is_not_live_once_the_turn_ended_the_process_went_or_a_prompt_came_after_it", () => {
  expect(agentTaskList(thread([list], false))!.stale).toBe("ended");
  expect(agentTaskList({ ...thread([list]), info: null })!.stale).toBe("ended");
  // A resumed session is "working" before any turn, on the list of the one before.
  expect(agentTaskList(thread([list, event("thread.started")]))!.stale).toBe("ended");
  expect(agentTaskList(thread([list, event("user.prompted")]))!.stale).toBe("prompted");
});

it("is_absent_for_a_plan_with_no_states_and_for_a_list_the_agent_emptied", () => {
  expect(agentTaskList(thread([event("plan.proposed", { steps: [{ description: "Read" }] })]))).toBeNull();
  expect(agentTaskList(thread([list, event("plan.cleared")]))).toBeNull();
  // A written plan after the list does not take the list's place.
  expect(agentTaskList(thread([list, event("plan.proposed", { steps: [] })]))!.tasks).toHaveLength(4);
});
