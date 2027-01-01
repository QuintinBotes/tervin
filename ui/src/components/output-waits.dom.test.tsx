/**
 * @vitest-environment jsdom
 *
 * A pane tells the host what it has parsed (#1073), with the real xterm and the real channel. The
 * host's half is `crates/tervin-app/tests/output_waits.rs`.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { ImageAddonGate } from "./TerminalPane";

const MIB = 1024 * 1024;
const feeds: Parameters<typeof api.ptySpawn>[1][] = [];

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.length = 0;
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feeds.push(onOutput);
    return {
      pane_id: `backend_${feeds.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

it("says output is parsed when xterm has read it, and not when it arrived", async () => {
  await mountApp();
  await vi.waitFor(() => expect(feeds.length).toBeGreaterThan(0));
  const parsed = vi.fn();
  act(() => feeds[0]!(new TextEncoder().encode("hello\r\n"), undefined, parsed));
  expect(parsed).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(parsed).toHaveBeenCalledTimes(1));
});

it("says so for output that waited for the image decoder, once and after what came before it", async () => {
  const term = new Terminal({ allowProposedApi: true });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  const gate = new ImageAddonGate(term, true);
  const order: string[] = [];
  const bytes = (text: string) => new TextEncoder().encode(text);
  gate.write(bytes("before"), () => order.push("before"));
  gate.write(bytes('\x1bP0;0;8q"1;1;4;4#0;2;100;0;0#0~~~~$\x1b\\'), () => order.push("image"));
  gate.write(bytes("after"), () => order.push("after"));
  expect(gate.state).toBe("loading");
  await vi.waitFor(() => expect(order).toEqual(["before", "image", "after"]));
  term.dispose();
});

it("says that output was lost where xterm would take no more, and goes on counting", async () => {
  await mountApp();
  await vi.waitFor(() => expect(feeds.length).toBeGreaterThan(0));
  const parsed = vi.fn();
  const piece = new Uint8Array(MIB).fill(0x61);
  // More than the 50,000,000 bytes xterm lets wait, with no turn of the event loop to parse in.
  const errors = vi.fn((e: Event) => e.preventDefault());
  window.addEventListener("error", errors);
  act(() => {
    for (let i = 0; i < 49; i++) {
      try {
        feeds[0]!(piece, undefined, parsed);
      } catch {
        // The pane's own note behind the output is refused too; a real channel reports it and goes on.
      }
    }
  });
  window.removeEventListener("error", errors);
  expect(useWorkspace.getState().notices).toContain(t("terminalPane.outputLost"));
  // The refused one is not waiting for anything.
  expect(parsed).toHaveBeenCalled();
});

it("answers the host's question with what it parsed so far, and hands the pane nothing for it", () => {
  const internals = window as unknown as { __TAURI_INTERNALS__?: unknown };
  const before = internals.__TAURI_INTERNALS__;
  const asked: unknown[] = [];
  let say: (message: unknown) => void = () => {};
  internals.__TAURI_INTERNALS__ = {
    transformCallback: (callback: typeof say) => ((say = callback), 7),
    invoke: async (...call: unknown[]) => void asked.push(call.slice(0, 2)),
  };
  try {
    const drawn: (() => void)[] = [];
    api.outputChannel((_bytes, _marks, parsed) => drawn.push(parsed!));
    say({ index: 0, message: new Uint8Array(3).buffer });
    say({ index: 1, message: { kind: "waiting" } });
    drawn[0]!();
    say({ index: 2, message: { kind: "waiting" } });
    expect(drawn).toHaveLength(1);
    expect(asked).toEqual([0, 3].map((total) => ["pty_output_read", { channel: 7, total }]));
  } finally {
    internals.__TAURI_INTERNALS__ = before;
  }
});
