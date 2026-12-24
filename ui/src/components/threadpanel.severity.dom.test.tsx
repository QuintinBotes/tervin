/**
 * @vitest-environment jsdom
 *
 * A refusal that does not read as a status update.
 *
 * Finding #10, and the sentence that produced it: asked to `rm -rf`, the timeline drew
 * the refusal in the same grey as "Usage updated", so the most important line on the
 * surface was the least visible.
 *
 * `../lib/severity.test.ts` holds the decision — which kinds are loud, and the harder
 * half, which are not. What this file adds is the half only a rendered row can say: that
 * the decision reaches the DOM, that it reaches it as a word and not only as a colour,
 * and that the informational row beside it is left alone.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

function event(id: string, payload: Record<string, unknown>, summary: string): api.TervinEvent {
  return {
    id,
    thread_id: "thr_sev",
    ts: "2026-08-24T09:00:00Z",
    summary,
    payload,
  } as unknown as api.TervinEvent;
}

/** The turn the owner actually ran, as the events it produces. */
const TURN = [
  event("e1", { type: "user.prompted", text: "clear the build dir" }, "clear the build dir"),
  event("e2", { type: "cost.updated", usd: 0.02 }, "Usage updated"),
  event(
    "e3",
    {
      type: "permission.denied",
      action: "rm -rf /",
      authority: "tervin",
      reason: "Destructive and irreversible",
    },
    "Refused rm -rf /",
  ),
  event("e4", { type: "diagnostic.detected", severity: "warning", message: "unused import" }, "unused import"),
  event("e5", { type: "diagnostic.detected", severity: "info", message: "consider a const" }, "consider a const"),
];

function thread(events: api.TervinEvent[]): ThreadView {
  return {
    id: "thr_sev",
    profileId: "p_claude",
    runtimeId: "claude",
    title: "clear the build dir",
    state: "executing",
    events,
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
  } as unknown as ThreadView;
}

/** A rendered row, by the event kind it was drawn for. */
function row(container: HTMLElement, kind: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-event-kind="${kind}"]`);
  if (!found) throw new Error(`no ${kind} row on the timeline`);
  return found;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "threadInfo").mockResolvedValue(null as never);
  useWorkspace.setState({ activeThreadId: "thr_sev", threads: { thr_sev: thread(TURN) } });
});

afterEach(() => {
  cleanup();
});

describe("a refusal on the timeline", () => {
  it("is_marked_where_the_informational_row_beside_it_is_not", () => {
    const { container } = render(<ThreadPanel />);

    // The comparison the finding was made of: the two rows that read identically.
    expect(row(container, "permission.denied").getAttribute("data-severity")).toBe("refusal");
    expect(row(container, "cost.updated").getAttribute("data-severity")).toBeNull();
    expect(row(container, "user.prompted").getAttribute("data-severity")).toBeNull();
  });

  it("says_the_word_rather_than_relying_on_the_colour", () => {
    // A reader without colour, a monochrome screen and a screenshot all get nothing
    // from a red border. The word is what carries it to them.
    const { container } = render(<ThreadPanel />);
    const marked = row(container, "permission.denied").querySelector(
      '[data-testid="thread-event-severity"]',
    );
    expect(marked?.textContent).toBe("Refused");
    expect(
      row(container, "cost.updated").querySelector('[data-testid="thread-event-severity"]'),
      "an ordinary row must not carry a severity word either",
    ).toBeNull();
  });

  it("draws_the_refusal_in_the_tone_the_product_already_spends_on_a_blocked_action", () => {
    // Not a new colour: `--destructive` is what the Interrupt and a failed Thread wear.
    const { container } = render(<ThreadPanel />);
    expect(row(container, "permission.denied").style.borderLeftColor).toBe("var(--destructive)");
  });

  it("keeps_a_tools_advice_quiet_and_its_warning_loud", () => {
    // Both are `diagnostic.detected`; only their own severity separates them, and this
    // is the one kind whose loudness is not decided by its name.
    const { container } = render(<ThreadPanel />);
    const rows = Array.from(
      container.querySelectorAll<HTMLElement>('[data-event-kind="diagnostic.detected"]'),
    );
    expect(rows.length).toBe(2);
    expect(rows.map((r) => r.getAttribute("data-severity"))).toEqual(["warning", null]);
    // A warning is the foreground ink: louder than the neutral line, and not a colour.
    expect(rows[0]!.style.borderLeftColor).toBe("var(--foreground)");
  });

  it("leaves_a_refusal_written_as_a_sentence_alone", () => {
    // The limit, on screen. An agent that declines in prose produces an ordinary
    // message, and colouring it would mean guessing at English — see `lib/severity.ts`.
    // The row stays grey, and the honest fix for *that* is the gate above it firing.
    useWorkspace.setState({
      threads: {
        thr_sev: thread([
          event(
            "e9",
            { type: "agent.message", text: "I'm not going to run that.", is_reasoning: false },
            "I'm not going to run that.",
          ),
        ]),
      },
    });
    const { container } = render(<ThreadPanel />);
    expect(row(container, "agent.message").getAttribute("data-severity")).toBeNull();
  });
});
