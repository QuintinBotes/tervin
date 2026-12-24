/**
 * @vitest-environment jsdom
 *
 * `threadHandoffSend` crosses the bridge as the host's `thread_handoff_send` expects it.
 *
 * Driven through the real `invoke` with only the webview's `__TAURI_INTERNALS__` replaced, the
 * arrangement `api.events.test.ts` uses: the claim is about the seam, so the seam is not stubbed.
 * The host takes the snapshot id, the text and the target and nothing else; a webview that sent a
 * source Thread, a hash or an "edited" flag would be sending something the host never reads.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";

let invoked: { command: string; args: Record<string, unknown> }[] = [];

beforeEach(() => {
  invoked = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown>) => {
      invoked.push({ command, args });
      return Promise.resolve({
        thread_id: "thr_2",
        prompt_event_id: "evt_1",
        handed_over: true,
        edited: false,
        tokens_estimate: 640,
        receipt_problem: null,
      });
    },
    transformCallback: () => 0,
  };
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("sending a prepared packet", () => {
  it("names_the_packet_by_its_id_and_sends_the_text_and_target_and_nothing_else", async () => {
    const text = " You are picking up work in progress.\nSee @src/lib.rs\n";
    const sent = await api.threadHandoffSend("a".repeat(32), text, {
      kind: "thread",
      thread_id: "thr_2",
    });
    expect(invoked).toHaveLength(1);
    expect(invoked[0]!.command).toBe("thread_handoff_send");
    expect(Object.keys(invoked[0]!.args).sort()).toEqual(["snapshotId", "target", "text"]);
    expect(invoked[0]!.args.text).toBe(text);
    expect(invoked[0]!.args.target).toEqual({ kind: "thread", thread_id: "thr_2" });
    expect(sent.handed_over).toBe(true);
  });
});
