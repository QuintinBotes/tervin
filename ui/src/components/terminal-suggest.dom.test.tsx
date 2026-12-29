/**
 * @vitest-environment jsdom
 *
 * Inline suggestions from this project's history (#567).
 *
 * Real except the Tauri boundary, as in `terminal-clickmove.dom.test.tsx`. The claims are
 * what reaches the PTY and when: nothing while a suggestion is only drawn, the rest of the
 * command on the accept key, and the history asked for by this project's name alone.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { ShellEnvironment } from "../lib/api";
import { IGNORED_SUGGESTIONS_KEY, loadIgnoredSuggestions, setSuggestionIgnored } from "../lib/ignoredsuggestions";
import { runAction } from "../App";
import { TerminalPane, currentLine, paneObservability } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_suggest";
const PROMPT = "$ ";
const PROMPT_END = "\x1b]133;B\x07";
const COMMAND_START = "\x1b]133;C\x07";
const CELL_WIDTH = 8;
const CELL_HEIGHT = 18;

let feed: ((bytes: Uint8Array) => void) | null = null;
/** The store's `kv` rows, as `settings_get` and `settings_set` read and write them. */
let rows: Record<string, string> = {};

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
  feed = null;
  rows = {};
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows[key] ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    rows[key] = value;
  });
  vi.spyOn(api, "shellComplete").mockResolvedValue(completions([]));
  loadIgnoredSuggestions();
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: "backend_suggest",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  vi.spyOn(api, "commandHistory").mockImplementation(async (_query, project) =>
    project === "proj"
      ? [
          { command: "git status", uses: 3, age_hours: 1, failed_last_time: false },
          { command: "git stash pop", uses: 1, age_hours: 2, failed_last_time: false },
        ]
      : [{ command: "git stranger-project", uses: 9, age_hours: 0, failed_last_time: false }],
  );
  useWorkspace.setState({
    environment: { project_root: "/work/proj" } as ShellEnvironment,
    appearance: { ...DEFAULT_APPEARANCE, inlineSuggestions: true },
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function completions(values: string[]): api.ShellCompletions {
  return {
    candidates: values.map((value) => ({ value, description: null })),
    support: { level: "supported" },
    help_program: null, options: [],
  };
}

function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** Mount the pane and give its screen a measured 80 × 24 grid of cells. */
async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  const screen = view.container.querySelector(".xterm-screen")!;
  const rect = { left: 0, top: 0, width: 80 * CELL_WIDTH, height: 24 * CELL_HEIGHT };
  screen.getBoundingClientRect = () =>
    ({ ...rect, right: rect.width, bottom: rect.height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return screen;
}

/** The bytes the pane sent its PTY, joined. */
function sent(): string {
  const decoder = new TextDecoder();
  return (api.ptyWrite as unknown as ReturnType<typeof vi.fn>).mock.calls
    .map((call) => decoder.decode(call[1] as Uint8Array))
    .join("");
}

function clearSent() {
  (api.ptyWrite as unknown as ReturnType<typeof vi.fn>).mockClear();
}

function ghost(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-inline-suggestion]");
}

function press(key: string, init: KeyboardEventInit = {}) {
  const textarea = document.querySelector("textarea")!;
  // `keyCode` as well, because xterm encodes an arrow from it rather than from `key`.
  fireEvent.keyDown(textarea, { key, keyCode: key === "ArrowRight" ? 39 : 0, ...init });
}

/** At a marked prompt with `typed` echoed, and the history read once already. */
async function typedAtPrompt(typed: string) {
  await openPane();
  output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
  await waitFor(() => expect(api.commandHistory).toHaveBeenCalled());
  output(typed);
  await waitFor(() => expect(currentLine(PANE)).toBe(typed));
}

describe("Inline suggestions from history", () => {
  it("draws_the_rest_dim_and_types_nothing_until_the_accept_key", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()?.textContent).toBe("atus"));
    // Only this project's history was asked for, by its name.
    for (const call of (api.commandHistory as unknown as ReturnType<typeof vi.fn>).mock.calls) {
      expect(call[1]).toBe("proj");
    }
    expect(sent()).toBe("");

    press("ArrowRight");

    expect(sent()).toBe("atus");
    expect(ghost()).toBeNull();
  });

  it("a_suggestion_that_would_show_a_covered_value_is_not_drawn_and_no_key_types_it", async () => {
    const key = "gh" + "p_" + "aB3dE5gH7jK9mN2p".repeat(3);
    vi.spyOn(api, "commandHistory").mockResolvedValue([
      { command: `login ${key}`, uses: 1, age_hours: 1, failed_last_time: false },
    ]);
    await typedAtPrompt("login ");
    await waitFor(() => expect(ghost()?.textContent).toBe(key));
    useWorkspace.setState((s) => ({ appearance: { ...s.appearance, hideSecrets: true } }));
    output("g");
    await waitFor(() => expect(currentLine(PANE)).toBe("login g"));
    await waitFor(() => expect(ghost()).toBeNull());
    clearSent();
    press("ArrowRight");
    expect(sent()).toBe("\x1b[C");
  });

  it("leaves_the_key_to_the_shell_when_nothing_is_drawn", async () => {
    await typedAtPrompt("cargo");
    clearSent();
    press("ArrowRight");
    // xterm's own encoding of the arrow, which is what the shell always got.
    expect(sent()).toBe("\x1b[C");
    expect(ghost()).toBeNull();
  });

  it("is_off_by_default", async () => {
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
    await openPane();
    output(PROMPT + PROMPT_END + "git st");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    expect(api.commandHistory).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
    press("ArrowRight");
    expect(sent()).toBe("\x1b[C");
  });

  it("draws_nothing_over_text_the_shell_put_after_the_cursor", async () => {
    // The shell's own autosuggestion, or the tail of a line being edited in the middle.
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()).not.toBeNull());
    output("ash\x1b[3D");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    await waitFor(() => expect(ghost()).toBeNull());
  });

  it("draws_nothing_once_the_command_is_running", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()).not.toBeNull());
    output(COMMAND_START);
    await waitFor(() => expect(ghost()).toBeNull());
  });

  it("suggests_nothing_outside_a_project", async () => {
    useWorkspace.setState({ environment: null });
    await openPane();
    output(PROMPT + PROMPT_END + "git st");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    expect(api.commandHistory).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
  });
});

describe("one word of a suggestion, and none of it again (#972)", () => {
  it("the_word_key_types_one_word_and_leaves_the_rest_drawn", async () => {
    await typedAtPrompt("git sta");
    await waitFor(() => expect(ghost()?.textContent).toBe("tus"));
    output("sh");
    await waitFor(() => expect(ghost()?.textContent).toBe(" pop"));
    output("\b\b\b\b\x1b[K");
    await waitFor(() => expect(currentLine(PANE)).toBe("git s"));
    await setSuggestionIgnored("git status", true);
    output("t");
    await waitFor(() => expect(ghost()?.textContent).toBe("ash pop"));
    clearSent();

    expect(runAction("suggestion.word", PANE)).toBe(true);

    expect(sent()).toBe("ash");
    output("ash");
    await waitFor(() => expect(ghost()?.textContent).toBe(" pop"));
  });

  it("no_key_types_a_suggestion_at_a_program_or_after_another_line", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()?.textContent).toBe("atus"));
    // Return: the last render still shows the suggestion, and the shell has it no more. A
    // shell that marks a command's start only at its end says nothing about it here.
    press("Enter", { keyCode: 13 });
    clearSent();
    expect(runAction("suggestion.word", PANE)).toBe(false);
    expect(runAction("suggestion.ignore", PANE)).toBe(false);
    press("ArrowRight");
    expect(sent()).toBe("\x1b[C");
    expect(rows[IGNORED_SUGGESTIONS_KEY]).toBeUndefined();
  });

  it("both_keys_are_the_programs_while_nothing_is_drawn", async () => {
    await typedAtPrompt("cargo");
    clearSent();
    expect(runAction("suggestion.word", PANE)).toBe(false);
    expect(runAction("suggestion.ignore", PANE)).toBe(false);
    expect(sent()).toBe("");
    expect(rows[IGNORED_SUGGESTIONS_KEY]).toBeUndefined();
  });

  it("an_ignored_command_is_kept_and_not_drawn_again_until_it_is_brought_back", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()?.textContent).toBe("atus"));

    expect(runAction("suggestion.ignore", PANE)).toBe(true);

    expect(sent()).toBe("");
    await waitFor(() => expect(ghost()?.textContent).toBe("ash pop"));
    await waitFor(() => expect(rows[IGNORED_SUGGESTIONS_KEY]).toBe('["git status"]'));

    await setSuggestionIgnored("git status", false);
    expect(rows[IGNORED_SUGGESTIONS_KEY]).toBe("[]");
    output("a");
    await waitFor(() => expect(ghost()?.textContent).toBe("tus"));
  });
});

describe("a suggestion from the shell's completions (#972)", () => {
  const asks = () => (api.shellComplete as unknown as ReturnType<typeof vi.fn>).mock.calls;
  const on = (pane: { remote?: boolean } = {}) =>
    useWorkspace.setState((s) => ({
      appearance: { ...s.appearance, shellSuggestions: true },
      panes: { ...s.panes, [PANE]: { ...s.panes[PANE]!, ...pane } },
    }));
  const pauseOver = () => new Promise((resolve) => setTimeout(resolve, 450));

  it("asks_once_after_a_pause_and_draws_the_shells_answer", async () => {
    on();
    vi.spyOn(api, "shellComplete").mockResolvedValue(completions(["checkout", "cherry"]));
    await typedAtPrompt("git c");
    output("h");
    await waitFor(() => expect(currentLine(PANE)).toBe("git ch"));
    output("e");

    await waitFor(() => expect(ghost()?.textContent).toBe("ckout"));

    // The line as it stood at the pause, in the pane's folder, and never a program's --help.
    expect(asks()).toEqual([["git che", "/fixture", true]]);
    // Typing on through it asks nothing more.
    output("ck");
    await waitFor(() => expect(ghost()?.textContent).toBe("out"));
    await pauseOver();
    expect(asks()).toHaveLength(1);
    expect(sent()).toBe("");
  });

  it("a_program_that_writes_on_the_prompts_row_is_not_asked_about", async () => {
    on();
    await typedAtPrompt("");
    press("Enter", { keyCode: 13 });
    output("patch");
    await waitFor(() => expect(currentLine(PANE)).toBe("patch"));
    await pauseOver();
    expect(asks()).toEqual([]);
  });

  it("switching_it_off_during_the_pause_is_enough", async () => {
    on();
    await typedAtPrompt("npm r");
    await waitFor(() => expect(ghost()).toBeNull());
    useWorkspace.setState((s) => ({ appearance: { ...s.appearance, shellSuggestions: false } }));
    await pauseOver();
    expect(asks()).toEqual([]);
  });

  it("an_answer_is_not_kept_for_the_next_prompt", async () => {
    on();
    vi.spyOn(api, "shellComplete").mockResolvedValue(completions(["checkout"]));
    await typedAtPrompt("git ch");
    await waitFor(() => expect(ghost()?.textContent).toBe("eckout"));
    output(`\r\n${PROMPT}${PROMPT_END}git ch`);
    await waitFor(() => expect(asks()).toHaveLength(2));
  });

  it("history_is_drawn_first_and_the_shell_is_not_asked", async () => {
    on();
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()?.textContent).toBe("atus"));
    await pauseOver();
    expect(asks()).toEqual([]);
  });

  it("an_answer_to_a_line_that_has_changed_is_dropped", async () => {
    on();
    let answer: (a: api.ShellCompletions) => void = () => {};
    vi.spyOn(api, "shellComplete").mockImplementationOnce(() => new Promise((r) => (answer = r)));
    await typedAtPrompt("npm r");
    await waitFor(() => expect(asks()).toHaveLength(1));
    output("\b \bx");
    await waitFor(() => expect(currentLine(PANE)).toBe("npm x"));
    answer(completions(["run"]));
    // The line that stands now is asked about when the shell is free, and only then.
    await waitFor(() => expect(asks().map((c) => c[0])).toEqual(["npm r", "npm x"]));
    expect(ghost()).toBeNull();
  });

  it("nothing_is_asked_on_another_machine_while_a_command_runs_or_with_the_switch_off", async () => {
    await typedAtPrompt("npm ");
    output("r");
    await waitFor(() => expect(currentLine(PANE)).toBe("npm r"));
    await pauseOver();
    expect(asks()).toEqual([]);

    // Marked once the pane is up: opening a plain shell takes the mark off.
    on({ remote: true });
    output("\b \br");
    await pauseOver();
    expect(asks()).toEqual([]);

    on({ remote: false });
    output("u");
    await waitFor(() => expect(currentLine(PANE)).toBe("npm ru"));
    // Run before the pause is over, as `ssh host` or a second shell would be.
    output(COMMAND_START);
    await pauseOver();
    expect(asks()).toEqual([]);
  });

  it("a_file_name_the_shell_would_read_as_more_than_a_word_is_not_offered", async () => {
    on();
    vi.spyOn(api, "shellComplete").mockResolvedValue(completions(["notes;reboot", "notes two", "notes.md"]));
    await typedAtPrompt("cat not");
    await waitFor(() => expect(ghost()?.textContent).toBe("es.md"));
  });
});
