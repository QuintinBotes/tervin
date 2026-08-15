/**
 * @vitest-environment jsdom
 *
 * What a Thread says was attached to its prompt.
 *
 * `context.attached` is the event every adapter emits as it sends a prompt with
 * attachments, and its summary counts them — `Attached 1 item(s)`. A count is not an
 * answer to "what did this send", and until this row drew the description the answer
 * existed only in the payload: `Attachment::describe` produced `block: cargo test` and
 * nothing displayed it.
 *
 * That is bearable for a prompt somebody typed, because they attached it themselves and
 * were looking at the composer when they did. It is not bearable for a Thread a
 * **trigger** started: nobody typed it, nobody was watching, and this row is the only
 * place the person whose machine it left can read what went with it. Spec 07.4 requires
 * the Thread to show what was attached, and this is where it shows it.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

/** One timeline event, with only the fields the row reads set. */
function event(payload: Record<string, unknown>, summary: string): api.TervinEvent {
  return {
    id: `ev_${summary}`,
    thread_id: "thr_1",
    ts: "2026-08-12T09:30:00.000Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    project: "proj",
    cwd: "/proj",
    summary,
    raw: null,
    links: [],
    payload: payload as { type: string } & Record<string, unknown>,
  };
}

/** A Thread a trigger started, with the timeline the adapter produced for it. */
function startedByATrigger(events: api.TervinEvent[]): ThreadView {
  return {
    id: "thr_1",
    profileId: "p_claude",
    runtimeId: "claude-code",
    title: "Trigger “Rust error”: This build failed. Find the cause.",
    state: "executing",
    events,
    capabilities: null,
    permissions: null,
    info: null,
  } as unknown as ThreadView;
}

beforeAll(() => {
  // jsdom implements neither, and the timeline calls both to stay pinned to its
  // newest row.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

/** The row for one kind of event, or null when the timeline has none. */
function row(container: HTMLElement, kind: string): HTMLElement | null {
  return container.querySelector(`[data-event-kind="${kind}"]`);
}

describe("a Thread that was started with a Block attached", () => {
  it("names_the_attached_block_rather_than_only_counting_it", () => {
    // Exactly what `Attachment::Block.describe()` produces, joined by the normaliser.
    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: startedByATrigger([
          event(
            {
              type: "context.attached",
              description: "block: cargo test",
              kinds: ["block: cargo test"],
            },
            "Attached 1 item(s)",
          ),
          event(
            { type: "user.prompted", text: "This build failed. Find the cause." },
            "This build failed. Find the cause.",
          ),
        ]),
      },
    });

    const { container } = render(<ThreadPanel />);
    const attached = row(container, "context.attached");
    expect(attached).not.toBeNull();
    // The count is still there — it is the summary — and the command is now with it.
    // Either half alone is unusable: a count says nothing about what was sent, and a
    // description with no count hides a second attachment.
    expect(attached!.textContent).toContain("Attached 1 item(s)");
    expect(attached!.textContent).toContain("block: cargo test");
  });

  it("shows_every_attachment_when_a_prompt_carried_more_than_one", () => {
    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: startedByATrigger([
          event(
            {
              type: "context.attached",
              description: "block: cargo test, file: crates/block-engine/src/parse.rs",
              kinds: ["block: cargo test", "file: crates/block-engine/src/parse.rs"],
            },
            "Attached 2 item(s)",
          ),
        ]),
      },
    });

    const { container } = render(<ThreadPanel />);
    const attached = row(container, "context.attached")!;
    expect(attached.textContent).toContain("block: cargo test");
    expect(attached.textContent).toContain("file: crates/block-engine/src/parse.rs");
  });

  it("says_nothing_where_the_runtime_described_nothing", () => {
    // An adapter that emitted the event without a description gets a row with the
    // summary and no second line — not the word "undefined" under it, which is what a
    // missing field renders as if it is drawn unchecked.
    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: startedByATrigger([
          event({ type: "context.attached", kinds: [] }, "Attached 1 item(s)"),
        ]),
      },
    });

    const { container } = render(<ThreadPanel />);
    const attached = row(container, "context.attached")!;
    expect(attached.textContent).toContain("Attached 1 item(s)");
    expect(attached.textContent).not.toContain("undefined");
  });

  it("does_not_put_the_attached_output_itself_on_the_timeline", () => {
    // The description names what was attached; the attachment is what was sent. A
    // timeline that printed the log would be a second copy of a Block's output in a
    // panel that scrolls, and the Block itself is one keystroke away in History.
    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: startedByATrigger([
          event(
            {
              type: "context.attached",
              description: "block: cargo test",
              kinds: ["block: cargo test"],
            },
            "Attached 1 item(s)",
          ),
        ]),
      },
    });

    const { container } = render(<ThreadPanel />);
    expect(container.textContent).not.toContain("error[E0308]");
  });
});
