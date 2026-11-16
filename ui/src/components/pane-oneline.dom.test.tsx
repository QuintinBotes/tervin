/**
 * @vitest-environment jsdom
 *
 * A picker fills the pane and never runs: `writeToPane` refuses text with a line break
 * in it, because each `\r` or `\n` written to a prompt is a Return nobody pressed.
 *
 * Driven through a real surface (the Blocks panel's insert button, whose text is a
 * recorded command and can hold the newline of a multi-line zsh entry) into a real
 * `TerminalPane`; only the Tauri boundary is stood in, as in
 * `terminal-storedcommand.dom.test.tsx`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { BlocksPanel } from "./BlocksPanel";
import { TerminalPane, paneObservability } from "./TerminalPane";

const PANE = "pane_oneline";
const BACKEND_PANE = "backend_oneline";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "blockOutput").mockResolvedValue("");
  vi.spyOn(api, "annotationList").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockImplementation(
    async () =>
      ({
        pane_id: BACKEND_PANE,
        shell: "zsh",
        integration_installed: true,
        integration_note: null,
      }) as Awaited<ReturnType<typeof api.ptySpawn>>,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function block(command: string): api.BlockSummary {
  return {
    id: "blk_oneline",
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: "/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: 40,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
  };
}

/** A focused pane with a shell behind it, and the Blocks panel listing `command`. */
async function insertFromBlocks(command: string) {
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    blocks: [block(command)],
    runningBlocks: {},
    finishedBlocks: {},
    tabs: [{ id: "tab_oneline", activePaneId: PANE } as never],
    activeTabId: "tab_oneline",
    panes: {
      [PANE]: {
        id: PANE,
        title: "zsh",
        cwd: "/proj",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
  render(
    <>
      <TerminalPane paneId={PANE} active onFocus={() => {}} />
      <BlocksPanel />
    </>,
  );
  await waitFor(() => expect(paneObservability(PANE).kind).not.toBe("no-shell"));
  fireEvent.click(screen.getByText((_, el) => el?.textContent === command && el.tagName !== "BUTTON"));
  fireEvent.click(await screen.findByTitle("Type this command into the focused pane, without running it"));
}

/** What reached the PTY, decoded back out of the bytes. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

describe("a picker fills the pane and never runs", () => {
  it("inserting_a_two_line_block_command_writes_nothing_and_says_why", async () => {
    await insertFromBlocks("make build\nmake deploy");

    // Written, the newline is a Return: `make build` would run with no key pressed.
    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
    // And not the sentence for a different failure: the shell is right there.
    expect(useWorkspace.getState().notices.join(" ")).not.toContain("no shell");
  });

  it("inserting_a_one_line_block_command_writes_exactly_its_bytes", async () => {
    await insertFromBlocks("make build");

    // No `\r`: the Return is the reader's, pressed after reading the line.
    await waitFor(() => expect(written()).toEqual(["make build"]));
    expect(useWorkspace.getState().notices).not.toContain(t("app.notice.notOneLine"));
  });
});
