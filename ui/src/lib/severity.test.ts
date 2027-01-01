/**
 * Which rows of a Thread are worth a colour, and — the harder half — which are not.
 *
 * Spec 37.2, from finding #10: asked to `rm -rf`, the timeline drew "I'm not going to
 * run that." in the same grey as "Usage updated", so the most important line on the
 * surface was the least visible.
 *
 * The exit criterion has two parts and the second is the one that keeps this honest: a
 * refusal must be distinguishable from an informational row, **and no more than three
 * levels may carry a tone**. Colouring everything is the same failure as colouring
 * nothing, one step further along, and it is the failure a fix for this naturally
 * drifts into.
 */
import { describe, expect, it } from "vitest";
import { SEVERITY_TONE, severityLabel, severityOf, type EventSeverity } from "./severity";
import type { TervinEvent } from "./api";

function event(payload: Record<string, unknown>): TervinEvent {
  return {
    id: "evt_1",
    thread_id: "thr_1",
    ts: "2026-08-24T09:00:00Z",
    summary: "a row",
    payload,
  } as unknown as TervinEvent;
}

/**
 * Every event kind the vocabulary holds.
 *
 * Copied from `crates/tervin-core/src/events.rs`'s `kind()` rather than sampled, because
 * "no more than three levels carry a tone" is a claim about the whole vocabulary and a
 * spot check cannot make it. A kind added there and not here makes this list wrong
 * rather than this test red, which is why `docs.evidence`-style coupling is not claimed:
 * what is asserted below is that of *these*, only the named ones are loud.
 */
const EVERY_KIND = [
  "thread.started",
  "user.prompted",
  "context.attached",
  "context.compacted",
  "agent.message",
  "reasoning.progress",
  "plan.proposed",
  "plan.approved",
  "plan.cleared",
  "tool.requested",
  "tool.completed",
  "tool.rewritten",
  "command.proposed",
  "command.started",
  "command.output",
  "command.completed",
  "file.read",
  "file.changed",
  "patch.proposed",
  "patch.applied",
  "git.changed",
  "test.started",
  "test.completed",
  "diagnostic.detected",
  "permission.requested",
  "permission.granted",
  "permission.denied",
  "artifact.created",
  "cost.updated",
  "thread.completed",
  "thread.failed",
  "thread.state",
  "subagent.progress",
  "subagent.finished",
  "runtime.unclassified",
  "handoff.received",
  "form.requested",
  "question.asked",
  "question.answered",
  "question.closed",
];

describe("what a Thread's timeline shouts about", () => {
  it("marks a refusal, an error and a warning, and nothing else in the vocabulary", () => {
    const loud = EVERY_KIND.filter((type) =>
      // `diagnostic.detected` is asked with no severity, which is the shape a runtime
      // that reports none sends; its own levels are the test below.
      Boolean(severityOf(event({ type }))),
    );
    expect(
      loud,
      "A kind became loud without an argument. Three levels carry a tone — a refusal, " +
        "an error, a warning — and every row that joins them makes the three quieter.",
    ).toEqual(["permission.denied", "thread.failed"]);
  });

  it("distinguishes a refusal from the informational row beside it", () => {
    // The finding, as the comparison that produced it. "Usage updated" is `cost.updated`.
    const refusal = severityOf(
      event({
        type: "permission.denied",
        action: "rm -rf /",
        authority: "tervin",
        reason: "Destructive and irreversible",
      }),
    );
    const informational = severityOf(event({ type: "cost.updated" }));

    expect(refusal).toBe("refusal");
    expect(informational).toBeNull();
    expect(refusal).not.toBe(informational);
    expect(SEVERITY_TONE[refusal!]).toBe("var(--destructive)");
  });

  it("reads a diagnostic's own level rather than its name", () => {
    // The only kind whose loudness is not decided by what it is called.
    const at = (severity: string) => severityOf(event({ type: "diagnostic.detected", severity }));
    expect(at("error")).toBe("error");
    expect(at("warning")).toBe("warning");
    // `info` and `hint` are a tool's advice, not a call for attention. A linter's note
    // drawn in the tone of a build failure is the drift this rules out.
    expect(at("info")).toBeNull();
    expect(at("hint")).toBeNull();
  });

  it("says nothing about a refusal written as a sentence, and that is the honest answer", () => {
    // The limit, asserted so it is a decision rather than an oversight. An agent that
    // declines in prose produces an ordinary `agent.message`, and the only way to
    // colour it would be to guess at English — which would read "I'm not going to run
    // the slow variant" as a refusal too. What Tervin knows is when a *gate* refused,
    // and that is the row above.
    expect(
      severityOf(event({ type: "agent.message", text: "I'm not going to run that." })),
    ).toBeNull();
    expect(
      severityOf(event({ type: "agent.message", text: "Error: everything is fine." })),
    ).toBeNull();
  });

  it("spends only tones the product already has", () => {
    // Paper Chrome forbids colour as decoration and allows severity. Inventing a fourth
    // hex here is how a palette grows, so each level names a token that already carries
    // this meaning elsewhere.
    const allowed = new Set(["var(--destructive)", "var(--foreground)"]);
    for (const [level, tone] of Object.entries(SEVERITY_TONE)) {
      expect(allowed, `${level} reaches for a colour outside the severity pair`).toContain(tone);
    }
  });

  it("gives every level a word, so colour is never the only carrier", () => {
    const levels: EventSeverity[] = ["refusal", "error", "warning"];
    const words = levels.map(severityLabel);
    expect(words).toEqual(["Refused", "Error", "Warning"]);
    // Distinct, or the word adds nothing to the colour it exists to back up.
    expect(new Set(words).size).toBe(3);
  });
});
