/**
 * @vitest-environment jsdom
 *
 * The typed command's colours and the underline of a missing program (#971), in a mounted pane.
 *
 * Real except the Tauri boundary, as in `terminal-suggest.dom.test.tsx`: the bytes go through
 * xterm's own parser and the spans are read back off its decorations. The wrapped line and the
 * right-hand prompt are the bytes a real zsh 5.9 wrote for them. What the host answers about a
 * name is `known_programs.rs`'s to test.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { IDecoration, IDecorationOptions, Terminal } from "@xterm/xterm";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { ShellEnvironment } from "../lib/api";
import { TerminalPane, paneObservability } from "./TerminalPane";
import { PromptColours } from "../terminal/promptcolours";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_colours";
const PROMPT = "$ ";
const PROMPT_END = "\x1b]133;B\x07";
const PROMPT_START = "\x1b]133;A\x07";
const COMMAND_START = "\x1b]133;C\x07";
const CELL_WIDTH = 8;
const CELL_HEIGHT = 18;

let missing: MockInstance<typeof api.programMissing>;
let feed: ((bytes: Uint8Array) => void) | null = null;

function environment(functions: string[] = [], shell = "zsh"): ShellEnvironment {
  return {
    project_root: "/work/proj",
    aliases: { aliases: {}, functions, global_aliases: {}, shell, notes: [], enumerated: true },
  } as unknown as ShellEnvironment;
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
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: "backend_colours",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  missing = vi.spyOn(api, "programMissing").mockImplementation(async (name) => name === "claer");
  useWorkspace.setState({
    environment: environment(),
    appearance: { ...DEFAULT_APPEARANCE, commandColours: true },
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

/** The live decorations of the pane, as `text:colour` or `text:underline`, in screen order. */
let live: { decoration: IDecoration; options: IDecorationOptions; term: Terminal }[] = [];

beforeEach(async () => {
  live = [];
  const { Terminal: Real } = await import("@xterm/xterm");
  const register = Real.prototype.registerDecoration;
  vi.spyOn(Real.prototype, "registerDecoration").mockImplementation(function (this: Terminal, options) {
    const decoration = register.call(this, options);
    if (decoration) live.push({ decoration, options, term: this });
    return decoration;
  });
});

function drawn(): string[] {
  return live
    .filter(({ decoration }) => !decoration.isDisposed)
    .map(({ decoration, options, term }) => {
      const { x = 0, width = 1, foregroundColor: colour } = options;
      const row = decoration.marker.line;
      const text = term.buffer.active.getLine(row)!.translateToString(false, x, x + width);
      return { row, x, says: `${text}:${colour ? "colour" : "underline"}` };
    })
    .sort((a, b) => a.row - b.row || a.x - b.x || a.says.localeCompare(b.says))
    .map((d) => d.says);
}

const sentNothing = () => expect(api.ptyWrite).not.toHaveBeenCalled();
/** Long enough for xterm's write queue and a frame, for a claim that nothing was drawn. */
const settle = () => new Promise((done) => setTimeout(done, 120));

async function typedAtPrompt(typed: string) {
  await openPane();
  output(PROMPT_START + PROMPT + PROMPT_END + typed);
}

describe("The command at the prompt", () => {
  it("is_coloured_as_it_is_typed_and_nothing_is_sent_to_the_shell", async () => {
    await typedAtPrompt("git log -p ./src");
    await waitFor(() => expect(drawn()).toEqual(["git:colour", "-p:colour", "./src:colour"]));
    output(' | wc "x"');
    await waitFor(() =>
      expect(drawn()).toEqual([
        "git:colour", "-p:colour", "./src:colour", "|:colour", "wc:colour", '"x":colour',
      ]),
    );
    const colours = new Set(live.map((d) => d.options.foregroundColor));
    // Program, option, path, operator and string each have a colour of their own.
    expect(colours.size).toBe(5);
    sentNothing();
  });

  it("is_left_alone_until_the_switch_is_on", async () => {
    expect(DEFAULT_APPEARANCE.commandColours).toBe(false);
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
    await typedAtPrompt("claer x");
    await settle();
    expect(live).toEqual([]);
    expect(missing).not.toHaveBeenCalled();
  });

  it("is_followed_onto_the_row_it_wraps_to", async () => {
    await typedAtPrompt("echo " + "a".repeat(73) + " \r\x1b[Ka\raaa -n");
    await waitFor(() => expect(drawn()).toEqual(["echo:colour", "-n:colour"]));
  });

  it("does_not_take_a_right_hand_prompt_for_a_part_of_it", async () => {
    await typedAtPrompt("\x1b[K\x1b[51C-main\x1b[56Dls");
    await waitFor(() => expect(drawn()).toEqual(["ls:colour"]));
  });

  it("loses_its_colours_when_it_runs_and_a_password_question_gets_none", async () => {
    await typedAtPrompt("sudo ls");
    await waitFor(() => expect(drawn()).toEqual(["sudo:colour"]));
    output("\r\n" + COMMAND_START + "Password: git -p");
    await waitFor(() => expect(drawn()).toEqual([]));
    await settle();
    expect(drawn()).toEqual([]);
  });

  it("is_left_alone_while_the_pane_reads_input_it_does_not_echo", async () => {
    await typedAtPrompt("ls");
    await waitFor(() => expect(drawn()).toEqual(["ls:colour"]));
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, [PANE]: { ...s.panes[PANE]!, secureInput: true } },
    }));
    output(" -l");
    await waitFor(() => expect(drawn()).toEqual([]));
  });

  it("is_left_alone_on_the_alternate_screen", async () => {
    await typedAtPrompt("ls");
    await waitFor(() => expect(drawn()).toEqual(["ls:colour"]));
    output("\x1b[?1049h\x1b[Hgit -p");
    await waitFor(() => expect(drawn()).toEqual([]));
  });

  it("is_left_to_a_shell_that_colours_it", async () => {
    await typedAtPrompt("ls");
    await waitFor(() => expect(drawn()).toEqual(["ls:colour"]));
    // One coloured cell is enough, and what is drawn already goes.
    output("\x1b[2D\x1b[32mls\x1b[39m -l");
    await waitFor(() => expect(drawn()).toEqual([]));
  });

  it.each([
    ["a highlighter loaded in zsh", environment(["_zsh_highlight"])],
    ["fish", environment([], "fish")],
  ])("is_left_alone_where_the_shell_has %s", async (_what, env) => {
    useWorkspace.setState({ environment: env });
    vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
      feed = fromItsShell(onOutput);
      return { pane_id: "b", shell: env.aliases.shell, integration_installed: true, integration_note: null };
    });
    await typedAtPrompt("ls -l");
    await settle();
    expect(live).toEqual([]);
  });
});

describe("A program that does not exist", () => {
  it("is_underlined_once_the_cursor_has_left_it", async () => {
    await typedAtPrompt("claer x | git");
    await waitFor(() => expect(drawn()).toContain("claer:underline"));
    expect(drawn()).not.toContain("git:underline");
    expect(document.querySelector("[data-missing-program]")).not.toBeNull();
    sentNothing();
  });

  it("is_asked_about_once_and_never_for_a_key", async () => {
    await typedAtPrompt("");
    for (const key of "claer") {
      output(key);
      await new Promise((done) => setTimeout(done, 30));
    }
    // Half typed is not wrong yet.
    expect(missing).not.toHaveBeenCalled();
    // At rest it is a finished word.
    await waitFor(() => expect(drawn()).toEqual(["claer:colour", "claer:underline"]));
    for (const key of " a b c") {
      output(key);
      await new Promise((done) => setTimeout(done, 30));
    }
    expect(missing.mock.calls).toEqual([["claer", "zsh", "/fixture"]]);
  });

  it("is_not_underlined_when_the_host_cannot_tell_or_does_not_answer", async () => {
    missing.mockRejectedValue(new Error("no answer"));
    await typedAtPrompt("claer x");
    await waitFor(() => expect(missing).toHaveBeenCalled());
    await settle();
    expect(drawn()).toEqual(["claer:colour"]);
  });

  it("is_not_asked_about_once_a_line_could_have_taught_the_shell_a_name", async () => {
    await typedAtPrompt("ls");
    output("\r\n" + COMMAND_START + "out\r\n" + "\x1b]133;D;0\x07" + PROMPT_START + PROMPT + PROMPT_END + "claer x");
    await waitFor(() => expect(missing).toHaveBeenCalledTimes(1));
    output("\r\n" + COMMAND_START + "\x1b]133;D;0\x07" + PROMPT_START + PROMPT + PROMPT_END + "source y");
    output("\r\n" + COMMAND_START + "\x1b]133;D;0\x07" + PROMPT_START + PROMPT + PROMPT_END);
    missing.mockClear();
    output("claer z");
    await settle();
    expect(drawn()).toEqual(["claer:colour"]);
    expect(missing).not.toHaveBeenCalled();
  });

  it("is_not_asked_about_on_a_line_that_could_define_it", async () => {
    await typedAtPrompt("claer() { :; }; claer x");
    await waitFor(() => expect(drawn()).toContain("claer:colour"));
    await settle();
    expect(missing).not.toHaveBeenCalled();
  });

  it("is_not_drawn_on_output_where_its_prompt_was", async () => {
    await typedAtPrompt("ls");
    await waitFor(() => expect(drawn()).toEqual(["ls:colour"]));
    // The command draws over the prompt's own row, and ends before the next prompt is up.
    output("\r\n" + COMMAND_START + "\x1b[H\x1b[2K  claer x\x1b]133;D;0\x07");
    await settle();
    expect(drawn()).toEqual([]);
    expect(missing).not.toHaveBeenCalled();
  });

  it("is_asked_about_again_in_another_folder_and_a_late_answer_for_the_first_is_dropped", async () => {
    let answer: (missing: boolean) => void = () => {};
    missing.mockImplementation((_name, _shell, cwd) =>
      cwd === "/fixture" ? new Promise((done) => (answer = done)) : Promise.resolve(false),
    );
    await typedAtPrompt("claer x");
    await waitFor(() => expect(missing).toHaveBeenCalledTimes(1));
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, [PANE]: { ...s.panes[PANE]!, cwd: "/other" } },
    }));
    output(" y");
    await waitFor(() => expect(missing).toHaveBeenCalledTimes(2));
    answer(true);
    await settle();
    expect(drawn()).toEqual(["claer:colour"]);
  });

  it("is_asked_about_for_a_bounded_number_of_names_in_a_pasted_line", async () => {
    await typedAtPrompt(Array.from({ length: 200 }, (_, i) => `p${i}`).join(";") + ";");
    await waitFor(() => expect(missing).toHaveBeenCalled());
    await settle();
    expect(missing.mock.calls.length).toBeLessThanOrEqual(32);
  });

  it("keeps_its_underline_on_its_own_word_when_the_top_row_is_trimmed", async () => {
    const { Terminal: Real } = await import("@xterm/xterm");
    const term = new Real({ cols: 12, rows: 3, scrollback: 1, allowProposedApi: true });
    const write = (text: string) => new Promise<void>((done) => term.write(text, done));
    await write("\r\n\r\n");
    const prompt = { marker: term.registerMarker(0)!, col: 0 };
    const colours = new PromptColours(term, () => ({
      open: true, prompt, cwd: "/fixture", aliases: environment().aliases,
    }));
    colours.started("zsh", true);
    const show = async () => {
      colours.refresh();
      await new Promise((done) => setTimeout(done, 0));
      colours.refresh();
    };
    missing.mockImplementation(async (name) => name === "zqq");
    await write("echo ;zqq; echo x;zqq;");
    await show();
    // Another wrapped row takes the oldest one off, and every row's number with it.
    await write(" ls  ls  ls ");
    await show();
    const under = live.filter((d) => d.term === term && !d.decoration.isDisposed && !d.options.foregroundColor);
    const words = under.map(({ decoration, options }) =>
      term.buffer.active.getLine(decoration.marker.line)!.translateToString(false, options.x, options.x! + options.width!),
    );
    expect(words).toEqual(["zqq", "zqq"]);
    // One for each of the two words, not two on the first.
    expect(new Set(under.map((d) => d.decoration.marker.line)).size).toBe(2);
    colours.dispose();
    term.dispose();
  });

  it("is_not_asked_about_in_a_bash_pane", async () => {
    vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
      feed = fromItsShell(onOutput);
      return { pane_id: "b", shell: "bash", integration_installed: true, integration_note: null };
    });
    await typedAtPrompt("claer x");
    await waitFor(() => expect(drawn()).toEqual(["claer:colour"]));
    expect(missing).not.toHaveBeenCalled();
  });
});

describe("The cost of a key", () => {
  it("is_well_under_a_frame", async () => {
    const functions = Array.from({ length: 2000 }, (_, i) => `fn_${i}`);
    useWorkspace.setState({ environment: environment(functions) });
    const spent: number[] = [];
    const real = PromptColours.prototype.refresh;
    vi.spyOn(PromptColours.prototype, "refresh").mockImplementation(function (this: PromptColours) {
      const from = performance.now();
      real.call(this);
      spent.push(performance.now() - from);
    });
    await typedAtPrompt("");
    for (const key of `FOO=1 git commit -m "a message" --file=x ./notes.md | tee ~/log && ls -la`) {
      output(key);
      await new Promise((done) => setTimeout(done, 20));
    }
    await waitFor(() => expect(drawn().length).toBeGreaterThan(8));
    const sorted = [...spent].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.floor((sorted.length - 1) * q)]!;
    console.info(`#971 refresh: n=${spent.length} median=${at(0.5).toFixed(3)}ms p95=${at(0.95).toFixed(3)}ms`);
    // Half of a 120 Hz frame, and the median rather than the worst: this Mac runs other work.
    expect(at(0.5)).toBeLessThan(4);
  });
});
