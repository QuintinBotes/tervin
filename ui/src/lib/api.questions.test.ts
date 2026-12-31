/**
 * @vitest-environment jsdom
 *
 * A question's two moments cross the bridge as the host's commands expect them.
 *
 * Driven through the real `invoke` with only the webview's `__TAURI_INTERNALS__` replaced, the
 * arrangement `api.handoffsend.test.ts` uses. An answer is a person's press and carries the
 * labels they chose; engagement is their first interaction with the card and carries only which
 * question (spec 003 FR-010, and review round 2's correction: never sent on display).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";

let invoked: { command: string; args: Record<string, unknown> }[] = [];

beforeEach(() => {
  invoked = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown>) => {
      invoked.push({ command, args });
      return Promise.resolve(null);
    },
    transformCallback: () => 0,
  };
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("answering a question an agent asked", () => {
  it("sends_the_question_and_the_chosen_labels_and_nothing_else", async () => {
    const questionRef = api.agentQuestionRef("thr_1", "u-1/q-1");
    await api.agentQuestion(questionRef);
    const answer = { source: "agent", questionRef, shownSha256: "ab", answer: "dev", labels: ["dev"] } as const;
    await api.questionResolve({ ...answer, labels: ["dev"] });
    expect(invoked).toEqual([
      { command: "agent_question", args: { questionRef: "thr_1#u-1/q-1" } },
      { command: "question_resolve", args: { answer } },
    ]);
  });

  it("reports_engagement_with_the_question_alone", async () => {
    await api.threadQuestionEngaged("thr_1", "u-1/q-1");
    expect(invoked).toEqual([
      { command: "thread_question_engaged", args: { threadId: "thr_1", questionId: "u-1/q-1" } },
    ]);
  });
});
