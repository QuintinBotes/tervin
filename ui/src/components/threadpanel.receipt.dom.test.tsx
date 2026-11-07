/**
 * @vitest-environment jsdom
 *
 * A prompt says it was a packet Tervin built only on a receipt's word (spec 028 stage 3).
 *
 * `handoff.received` is written by the host alone, after a send whose bytes reached the
 * runtime, and names one `user.prompted` by id. Everything else that could look like proof is
 * something anyone can type: the packet's opening sentence, a `## Packet` line, a hash, or the
 * same text again. A terminal pane's agent records prompts too, from markers any program can
 * print. So the mark is drawn from the receipt's id and from nothing in the text, and each case
 * that would earn it by text alone is asserted to get nothing.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

const PACKET =
  "You are picking up work in progress. Everything below is a record of what another agent " +
  "already did, handed over through Tervin.\n\n## Packet\n\nsha256 0123abcd";

function event(id: string, payload: Record<string, unknown>, summary: string): api.TervinEvent {
  return {
    id,
    thread_id: "thr_rx",
    ts: "2026-11-07T09:00:00Z",
    summary,
    payload,
  } as unknown as api.TervinEvent;
}

const prompt = (id: string) => event(id, { type: "user.prompted", text: PACKET }, `prompt ${id}`);
const receipt = (id: string, names: string, edited: boolean) =>
  event(
    id,
    {
      type: "handoff.received",
      prompt_event_id: names,
      edited,
      snapshot_built_at: "2026-11-07T08:59:00Z",
    },
    "Tervin handed over a packet it built",
  );

function show(events: api.TervinEvent[]): HTMLElement {
  useWorkspace.setState({
    activeThreadId: "thr_rx",
    threads: {
      thr_rx: {
        id: "thr_rx",
        profileId: "p",
        runtimeId: "codex",
        title: "handoff",
        state: "idle",
        events,
        capabilities: null,
        permissions: null,
        paneId: null,
        info: null,
      } as unknown as ThreadView,
    },
  });
  return render(<ThreadPanel />).container;
}

/** The receipt mark on the row drawn for one event, or null. */
function mark(container: HTMLElement, summary: string): string | null {
  const row = [...container.querySelectorAll<HTMLElement>('[data-testid="thread-event"]')].find(
    (r) => r.textContent?.includes(summary),
  );
  if (!row) throw new Error(`no row for ${summary}`);
  return row.querySelector('[data-testid="thread-event-receipt"]')?.textContent ?? null;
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
});

afterEach(() => {
  cleanup();
});

describe("a prompt Tervin handed over", () => {
  it("is_marked_only_when_a_receipt_names_it", () => {
    const container = show([prompt("p1"), receipt("r1", "p1", false)]);
    expect(mark(container, "prompt p1")).toBe("a packet Tervin built and handed over unedited");
  });

  it("is_marked_even_when_the_receipt_was_stored_first", () => {
    const container = show([receipt("r1", "p1", false), prompt("p1")]);
    expect(mark(container, "prompt p1")).toBe("a packet Tervin built and handed over unedited");
  });

  it("says_edited_when_the_receipt_says_so", () => {
    const container = show([prompt("p1"), receipt("r1", "p1", true)]);
    expect(mark(container, "prompt p1")).toBe("a packet Tervin built, edited before it was sent");
  });

  it("never_upgrades_edited_to_unedited_when_two_receipts_name_one_prompt", () => {
    const container = show([prompt("p1"), receipt("r1", "p1", true), receipt("r2", "p1", false)]);
    expect(mark(container, "prompt p1")).toBe("a packet Tervin built, edited before it was sent");
  });

  it("marks_nothing_for_a_packet_shaped_prompt_with_no_receipt", () => {
    // A pane-observed or typed prompt carrying the opening sentence, a `## Packet` line and a
    // hash: every mark of a packet but the one that counts.
    const container = show([prompt("p1")]);
    expect(mark(container, "prompt p1")).toBeNull();
  });

  it("keeps_a_marked_prompt_apart_from_an_identical_one_beside_it", () => {
    // Same kind and same summary, back to back, which the timeline otherwise folds into one
    // row with a count. The mark must stay on the one event the receipt names, either way round.
    const same = (id: string) =>
      event(id, { type: "user.prompted", text: PACKET }, "the same prompt");
    for (const named of ["p1", "p2"]) {
      cleanup();
      const container = show([receipt("r1", named, false), same("p1"), same("p2")]);
      const rows = [
        ...container.querySelectorAll<HTMLElement>('[data-event-kind="user.prompted"]'),
      ];
      expect(rows, `named ${named}`).toHaveLength(2);
      const marks = rows.map(
        (r) => r.querySelector('[data-testid="thread-event-receipt"]') !== null,
      );
      expect(marks, `named ${named}`).toEqual(named === "p1" ? [true, false] : [false, true]);
    }
  });

  it("marks_nothing_for_an_identical_later_prompt_whose_send_left_no_receipt", () => {
    const container = show([prompt("p1"), receipt("r1", "p1", false), prompt("p2")]);
    expect(mark(container, "prompt p1")).not.toBeNull();
    expect(mark(container, "prompt p2")).toBeNull();
  });
});
