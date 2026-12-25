/**
 * @vitest-environment jsdom
 *
 * Hint mode in a real pane (#565): ⇧⌘U labels what is on screen, a letter copies its target,
 * and Escape leaves with every label gone. Arranged as `terminal-scrollback-vi.dom.test.tsx`
 * is, for its reasons: the output arrives through `ptySpawn`'s feed and the keys at `App`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability, serialisePane } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

let feed: ((bytes: Uint8Array) => void) | null = null;
let copied: string[] = [];

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    configurable: true,
  });
});

beforeEach(() => {
  feed = null;
  copied = [];
  resetWorkspace();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: "backend_hints",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openWorkspace(): Promise<HTMLTextAreaElement> {
  const { container } = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]!.activePaneId!;
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  await act(async () => {
    feed!(new TextEncoder().encode("built 3f9a2c1d\r\nlogs at https://example.com/run/7\r\n"));
  });
  await waitFor(() => expect(serialisePane(paneId)).toContain("example.com"));
  return container.querySelector<HTMLTextAreaElement>(".terminal-surface .xterm-helper-textarea")!;
}

function press(target: Element, key: string, mods: { meta?: boolean; shift?: boolean } = {}) {
  fireEvent.keyDown(target, {
    key,
    code: /^[a-zA-Z]$/.test(key) ? `Key${key.toUpperCase()}` : key,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
  });
}

/** A command that ended with `out` as its output, and the next prompt, as the shell marks them. */
const finished = (out: string) =>
  `\x1b]133;D\x07\x1b]133;A\x07$ \x1b]133;B\x07ls\r\n\x1b]133;C\x07${out}\r\n\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07`;

/** jsdom lays nothing out: the column is given a height, and each line a place in it or above it. */
function layOut(top: (line: HTMLElement) => number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.dataset.line === undefined ? new DOMRect(0, 0, 100, 200) : new DOMRect(0, top(this), 100, 20);
  });
}

const labels = () =>
  [...document.querySelectorAll<HTMLElement>('[data-tervin="hint"]')].map((e) => e.textContent);

describe("hint mode", () => {
  it("labels_what_is_on_screen_and_a_letter_copies_its_target", async () => {
    const input = await openWorkspace();
    press(input, "u", { meta: true, shift: true });
    await waitFor(() => expect(labels()).toEqual(["a", "s"]));

    press(input, "s");
    await waitFor(() => expect(copied).toEqual(["https://example.com/run/7"]));
    expect(labels()).toEqual([]);
    // The letter was the mode's, not the shell's.
    expect(vi.mocked(api.ptyWrite)).not.toHaveBeenCalled();
  });

  it("leaves_on_escape_with_nothing_copied", async () => {
    const input = await openWorkspace();
    press(input, "u", { meta: true, shift: true });
    await waitFor(() => expect(labels()).toHaveLength(2));
    press(input, "Escape");
    await waitFor(() => expect(labels()).toEqual([]));
    expect(copied).toEqual([]);
  });

  it("labels_a_link_in_a_finished_command_s_card_and_a_letter_copies_or_opens_it", async () => {
    const input = await openWorkspace();
    await act(async () => {
      feed!(new TextEncoder().encode(finished("see https://example.com/card in src/main.rs:42\r\nbelow docs/old.md:7")));
    });
    const card = () => [...document.querySelectorAll<HTMLElement>('.history-column [role="link"]')];
    await waitFor(() => expect(card().map((e) => e.textContent)).toContain("https://example.com/card"));
    // Every other line, the earlier output's and this one's second, is out of the column's view.
    layOut((line) => (line.textContent!.includes("example.com/card") ? 40 : -50));
    const hinted = () => card().filter((e) => e.dataset.hint).map((e) => [e.textContent, e.dataset.hint]);

    press(input, "u", { meta: true, shift: true });
    await waitFor(() => expect(hinted()).toEqual([["https://example.com/card", "a"], ["src/main.rs:42", "s"]]));
    press(input, "a");
    await waitFor(() => expect(copied).toEqual(["https://example.com/card"]));
    expect(hinted()).toEqual([]);

    press(input, "u", { meta: true, shift: true });
    await waitFor(() => expect(hinted()).toHaveLength(2));
    press(input, "S", { shift: true });
    await waitFor(() => expect(useWorkspace.getState().markdownFile).toMatch(/src\/main\.rs$/));
    expect(vi.mocked(api.ptyWrite)).not.toHaveBeenCalled();
  });
});
