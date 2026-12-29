/**
 * @vitest-environment jsdom
 *
 * The offered spelling (#973), through a real pane: a command's marks and its Block arrive as
 * they do from the host, and the claims are what is drawn, what the PTY is sent, and when not.
 * Only the Tauri boundary is stood in for; what the host answers is held in
 * `shell-integration/src/correction.rs` and `a_mistyped_command_is_corrected_from_its_block_and_only_one_that_ran_here`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, currentLine, paneObservability } from "../components/TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_correct";
const BACKEND = "backend_correct";
const A = "\x1b]133;A\x07";
const B = "\x1b]133;B\x07";
const C = "\x1b]133;C\x07";

let feed: ((bytes: Uint8Array) => void) | null = null;
let heard: Record<string, ((payload: unknown) => void)[]> = {};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= (media: string) => ({
    matches: false,
    media,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

beforeEach(() => {
  heard = {};
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const quiet of ["ptyWrite", "ptyResize", "ptyClose", "uiLog"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "on").mockImplementation((async (name: string, listener: (payload: unknown) => void) => {
    (heard[name] ??= []).push(listener);
    return () => {};
  }) as never);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return { pane_id: BACKEND, shell: "zsh", integration_installed: true, integration_note: null } as never;
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    panes: { [PANE]: { id: PANE, title: "Shell", cwd: "/fixture", threadId: null, exited: false, exitCode: null, bell: false } },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const output = (text: string) => feed!(new TextEncoder().encode(text));
const sent = () => {
  const decoder = new TextDecoder();
  return vi.mocked(api.ptyWrite).mock.calls.map((call) => decoder.decode(call[1] as Uint8Array)).join("");
};

let blocks = 0;

/** Run `command` to its end and the next prompt, its Block reported as the host reports it. */
async function ran(command: string, exit: number, printed: string) {
  const block = {
    id: `blk_${blocks++}`,
    pane_id: BACKEND,
    thread_id: null,
    command,
    cwd: "/fixture",
    host: "local",
    project: null,
    started_at: new Date().toISOString(),
    duration_ms: null,
    exit_code: null,
    status: "running",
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
  const tell = (name: string, payload: unknown) => act(() => heard[name]?.forEach((listener) => listener(payload)));
  output(`${command}\r\n${C}`);
  tell("block://started", block);
  output(`${printed}\r\n\x1b]133;D;${exit}\x07${A}$ ${B}`);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
  tell("block://finished", { ...block, exit_code: exit, status: exit === 0 ? "succeeded" : "failed", duration_ms: 5 });
}

async function openPane() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  output(`${A}$ ${B}`);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
}

describe("a mistyped command (#973)", () => {
  it("is_offered_whole_under_its_card_and_fills_the_prompt_with_no_return", async () => {
    vi.spyOn(api, "commandCorrection").mockResolvedValue("git status");
    await openPane();
    await ran("gti status", 127, "zsh: command not found: gti");

    const button = await screen.findByRole("button", { name: "git status" });
    expect(button.closest("article")).toBeNull();
    expect(sent()).toBe("");
    fireEvent.click(button);

    expect(sent()).toBe("git status");
  });

  it("is_not_typed_onto_text_already_at_the_prompt", async () => {
    vi.spyOn(api, "commandCorrection").mockResolvedValue("git status");
    await openPane();
    await ran("gti status", 127, "zsh: command not found: gti");
    const button = await screen.findByRole("button", { name: "git status" });
    output("sudo ");
    await waitFor(() => expect(currentLine(PANE)).toBe("sudo "));
    fireEvent.click(button);
    expect(sent()).toBe("");

    // Control-A: the cursor is where an empty prompt's is, and the line is still there.
    output("\x1b[5D");
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    fireEvent.click(button);
    expect(sent()).toBe("");
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("already text at this prompt");
  });

  it("goes_into_the_text_field_with_the_keyboard_and_onto_no_draft_there", async () => {
    vi.spyOn(api, "commandCorrection").mockResolvedValue("git status");
    vi.spyOn(api, "commandLine").mockResolvedValue({ said: "ready" });
    useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, commandField: true } });
    await openPane();
    await ran("gti status", 127, "zsh: command not found: gti");
    const button = await screen.findByRole("button", { name: "git status" });
    const box = () => document.querySelector<HTMLTextAreaElement>("[data-command-field]")!;
    await waitFor(() => expect(box()).not.toBeNull());
    button.focus();
    fireEvent.click(button);
    expect(box().value).toBe("git status");
    expect(document.activeElement).toBe(box());

    fireEvent.click(button);
    expect(box().value).toBe("git status");
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("already text at this prompt");
    expect(sent()).toBe("");
  });

  it("a_right_prompt_is_not_text_at_the_prompt", async () => {
    vi.spyOn(api, "commandCorrection").mockResolvedValue("git status");
    await openPane();
    await ran("gti status", 127, "zsh: command not found: gti");
    const button = await screen.findByRole("button", { name: "git status" });
    // As zsh draws one: at the right edge less a column, and the cursor put back.
    output("\x1b7\x1b[999C\x1b[4Dmain\x1b8");
    await new Promise((resolve) => setTimeout(resolve, 50));

    fireEvent.click(button);

    expect(sent()).toBe("git status");
  });

  it("says_nothing_with_no_close_match_and_goes_when_the_next_command_ends", async () => {
    const ask = vi.spyOn(api, "commandCorrection").mockResolvedValue(null);
    await openPane();
    await ran("frobnicate", 127, "zsh: command not found: frobnicate");
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("correction")).toBeNull();

    ask.mockResolvedValue("git status");
    await ran("gti status", 127, "zsh: command not found: gti");
    await screen.findByTestId("correction");
    await ran("true", 0, "");
    await waitFor(() => expect(screen.queryByTestId("correction")).toBeNull());
    // A command that worked is not asked about.
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
