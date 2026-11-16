/**
 * @vitest-environment jsdom
 *
 * `runtimeReadModels` crosses the bridge as the host's `runtime_read_models` expects it.
 *
 * Driven through the real `invoke` with only the webview's `__TAURI_INTERNALS__` replaced, the
 * arrangement `api.handoffsend.test.ts` uses. The press names the runtime and nothing else: what
 * the read starts is the host's to decide (spec 003 FR-005), and the window re-reads
 * `agents_overview` for the catalogue rather than receiving one here.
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

describe("reading a runtime's models on a press", () => {
  it("names_the_runtime_and_nothing_else", async () => {
    await api.runtimeReadModels("muse");
    expect(invoked).toEqual([{ command: "runtime_read_models", args: { runtimeId: "muse" } }]);
  });
});
