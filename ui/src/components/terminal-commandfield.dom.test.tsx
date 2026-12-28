/**
 * @vitest-environment jsdom
 *
 * The text field a command is written in, at the foot of a pane (#1032).
 *
 * Real except the Tauri boundary: a real xterm reads a shell's marks, and the host's answers are
 * given here. What a real zsh and bash do with the line, and when the host says it may be sent, is
 * `external_control/command_field.rs` in `tervin-app/tests`. jsdom has no `execCommand`, so ⌘Z is
 * not tested here, and it lays nothing out, so neither is where the field is drawn.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { keymapInForce } from "../lib/ghostty";
import { DEFAULT_APPEARANCE, keyContextFor, useWorkspace } from "../lib/store";
import type { ShellEnvironment } from "../lib/api";
import { runAction } from "../App";
import { CommandField, PAUSE_MS } from "../terminal/commandfield";
import { TerminalPane, currentLine, paneObservability, pasteIntoPane, writeAtPrompt, writeToPane } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_field";
const BACKEND = "backend_field";
const PROMPT = "\x1b]133;A\x07$ \x1b]133;B\x07";
const RUNS = "\x1b]133;C\x07";
const ENDS = "\r\n\x1b]133;D;0\x07";

let feed: ((bytes: Uint8Array) => void) | null = null;
let listeners: Record<string, (payload: unknown) => void> = {};
let answers: { ask: () => Promise<api.CommandLineAnswer>; send: () => Promise<api.CommandLineAnswer> };

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= (query: string) => ({
    matches: false,
    media: query,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

beforeEach(() => {
  feed = null;
  listeners = {};
  answers = { ask: async () => ({ said: "ready" }), send: async () => ({ said: "ran" }) };
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "dictationType").mockResolvedValue(undefined);
  vi.spyOn(api, "commandLine").mockImplementation((_pane, text) => (text === null ? answers.ask() : answers.send()));
  vi.spyOn(api, "on").mockImplementation(((name: string, heard: (payload: unknown) => void) => {
    listeners[name] = heard;
    return Promise.resolve(() => {});
  }) as typeof api.on);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return { pane_id: BACKEND, shell: "zsh", integration_installed: true, integration_note: null } as Awaited<
      ReturnType<typeof api.ptySpawn>
    >;
  });
  useWorkspace.setState({
    environment: { project_root: "/work", shell: "/bin/zsh", completion: null } as unknown as ShellEnvironment,
    appearance: { ...DEFAULT_APPEARANCE, commandField: true },
    completionMenu: null,
    commandHistoryOpen: false,
    broadcast: null,
    notices: [],
    panes: {
      [PANE]: { id: PANE, title: "Shell", cwd: "/fixture", threadId: null, exited: false, exitCode: null, bell: false },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const output = (text: string) => act(() => feed!(new TextEncoder().encode(text)));
const box = () => document.querySelector<HTMLTextAreaElement>("[data-command-field]");
const grid = () => document.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")!;
const note = () => document.querySelector('[data-testid="command-field-note"]')?.textContent ?? "";
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const sent = () => vi.mocked(api.commandLine).mock.calls.filter(([, text]) => text !== null).map(([, text]) => text);
/** What reached the PTY as bytes, which is what was typed in the terminal and what Tervin wrote. */
const typed = () => vi.mocked(api.ptyWrite).mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes)).join("");
const typeInGrid = (key: string) =>
  fireEvent.keyDown(grid(), { key, keyCode: key === "Enter" ? 13 : key.toUpperCase().charCodeAt(0) });
const write = (text: string, caret = text.length) => {
  const area = box()!;
  fireEvent.input(area, { target: { value: text } });
  area.setSelectionRange(caret, caret);
};
const secure = (active: boolean) => act(() => listeners["pane://secure-input"]!({ paneId: BACKEND, active }));

async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return view;
}
async function atField() {
  const view = await openPane();
  await output(PROMPT);
  await waitFor(() => expect(box()).not.toBeNull());
  return view;
}

describe("when the field is there", () => {
  it("no_field_is_drawn_while_a_program_a_password_or_a_half_line_is_waiting", async () => {
    await atField();
    // A command: gone at the shell's own mark, and none of the program's output brings it back.
    await output(`sleep 9${RUNS}\r\nPassword: `);
    await waitFor(() => expect(box()).toBeNull());
    await secure(true);
    await wait(50);
    expect(box()).toBeNull();
    await secure(false);
    await wait(PAUSE_MS + 100);
    expect(box()).toBeNull();
    // A full-screen program.
    await output("\x1b[?1049hvim");
    await wait(50);
    expect(box()).toBeNull();
    await output(`\x1b[?1049l${ENDS}${PROMPT}`);
    await waitFor(() => expect(box()).not.toBeNull());
    // Half a line, however it came there, and a shell asking for the rest of one.
    await output("ech");
    await waitFor(() => expect(box()).toBeNull());
    await output("o 'a\r\nquote> ");
    await wait(100);
    expect(box()).toBeNull();
  });

  it("the_host_has_the_last_word_and_a_pane_that_never_has_one_says_so_once", async () => {
    answers.ask = async () => ({ said: "not_now" });
    await openPane();
    await output(PROMPT);
    await waitFor(() => expect(api.commandLine).toHaveBeenCalledWith(BACKEND, null));
    await wait(50);
    expect(box()).toBeNull();
    answers.ask = async () => ({ said: "never", why: "other_shell" });
    await output(RUNS + ENDS + PROMPT);
    const said = () => useWorkspace.getState().notices.filter((each) => each.startsWith("No text field"));
    await waitFor(() => expect(said()).toHaveLength(1));
    act(() => useWorkspace.setState({ notices: [] }));
    await output(RUNS + ENDS + PROMPT);
    await wait(100);
    expect(box()).toBeNull();
    expect(said()).toEqual([]);
  });

  it("a_prompt_no_shell_signed_brings_no_field", async () => {
    const view = await openPane();
    // Past the harness, which signs what it feeds: the bytes alone, as any program can print them.
    const { paneTerminal } = await import("./TerminalPane");
    await act(() => new Promise<void>((done) => paneTerminal(PANE)!.write(PROMPT, done)));
    await wait(100);
    expect(box()).toBeNull();
    expect(api.commandLine).not.toHaveBeenCalled();
    view.unmount();
  });

  it("with_the_setting_off_a_pane_is_as_it_was", async () => {
    act(() => useWorkspace.setState({ appearance: DEFAULT_APPEARANCE }));
    const view = await openPane();
    await output(PROMPT);
    await wait(100);
    expect(DEFAULT_APPEARANCE.commandField).toBe(false);
    expect(api.commandLine).not.toHaveBeenCalled();
    expect(view.container.querySelector('[data-testid^="command-field"]')).toBeNull();
    expect(document.activeElement).toBe(grid());
    typeInGrid("l");
    expect(typed()).toBe("l");
    expect(writeToPane(PANE, "s")).toBe("written");
    expect(typed()).toBe("ls");
    // Its chord goes on to the program.
    expect(runAction("terminal.commandField", PANE)).toBe(false);
    // On and off again leaves nothing behind either.
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, commandField: true } }));
    act(() => useWorkspace.setState({ appearance: DEFAULT_APPEARANCE }));
    await wait(100);
    expect(box()).toBeNull();
  });
});

describe("writing and sending", () => {
  it("return_sends_and_shift_return_adds_a_line", async () => {
    await atField();
    expect(document.activeElement).toBe(box());
    write("  for f in *; do");
    fireEvent.keyDown(box()!, { key: "Enter", shiftKey: true });
    expect(box()!.value).toBe("  for f in *; do\n");
    expect(sent()).toEqual([]);
    write("  for f in *; do\n\techo $f \ndone ");
    fireEvent.keyDown(box()!, { key: "Enter" });
    // Exactly, once, and by the command that has the shell answer for it, not as typing.
    await waitFor(() => expect(sent()).toEqual(["  for f in *; do\n\techo $f \ndone "]));
    expect(typed()).toBe("");
    await output(RUNS);
    await waitFor(() => expect(box()).toBeNull());
    // It was the person's own Return, so the next keys are for what it started.
    expect(document.activeElement).toBe(grid());
    await output(ENDS + PROMPT);
    await waitFor(() => expect(box()?.value).toBe(""));
    expect(document.activeElement).toBe(box());
  });

  it("nothing_else_is_sent_until_the_shell_has_answered", async () => {
    let answer: (said: api.CommandLineAnswer) => void = () => {};
    answers.send = () => new Promise((resolve) => (answer = resolve));
    await atField();
    write("make");
    fireEvent.keyDown(box()!, { key: "Enter" });
    fireEvent.keyDown(box()!, { key: "Enter" });
    expect(sent()).toEqual(["make"]);
    expect(box()!.readOnly).toBe(true);
    // Not a key in the terminal either, which would join the line the shell is reading.
    act(() => grid().focus());
    typeInGrid("x");
    expect(writeToPane(PANE, "y")).toBe("noShell");
    expect(pasteIntoPane(PANE, "z")).toBe("noShell");
    expect(typed()).toBe("");
    await act(async () => answer({ said: "ran" }));
    await waitFor(() => expect(box()?.value ?? "").toBe(""));
    expect(sent()).toEqual(["make"]);
  });

  it("a_held_return_and_one_that_ends_a_composition_send_nothing", async () => {
    await atField();
    write("ls");
    fireEvent.keyDown(box()!, { key: "Enter", repeat: true });
    fireEvent.keyDown(box()!, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(box()!, { key: "Enter", isComposing: true });
    await wait(20);
    expect(sent()).toEqual([]);
  });

  it("a_line_with_no_answer_is_kept_and_never_sent_again_by_itself", async () => {
    answers.send = async () => ({ said: "unknown" });
    await atField();
    write("deploy");
    fireEvent.keyDown(box()!, { key: "Enter" });
    await waitFor(() => expect(note()).toContain("cannot tell whether this ran"));
    await output(RUNS + ENDS + PROMPT);
    await waitFor(() => expect(box()?.value).toBe("deploy"));
    expect(note()).toContain("cannot tell whether this ran");
    await wait(100);
    expect(sent()).toEqual(["deploy"]);
  });

  it("what_may_have_run_cannot_be_changed_or_lost_while_it_is_on_its_way", async () => {
    let answer: (said: api.CommandLineAnswer) => void = () => {};
    answers.send = () => new Promise((resolve) => (answer = resolve));
    await atField();
    write("deploy");
    fireEvent.keyDown(box()!, { key: "Enter" });
    fireEvent.keyDown(box()!, { key: "c", ctrlKey: true });
    fireEvent.keyDown(box()!, { key: "Enter", shiftKey: true });
    // The field can go while the shell still reads. The line is on its way all the same.
    act(() => useWorkspace.setState({ appearance: DEFAULT_APPEARANCE }));
    expect(box()).toBeNull();
    act(() => grid().focus());
    typeInGrid("Enter");
    expect(typed()).toBe("");
    await act(async () => answer({ said: "unknown" }));
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, commandField: true } }));
    await output(RUNS + ENDS + PROMPT);
    await waitFor(() => expect(box()?.value).toBe("deploy"));
    expect(note()).toContain("cannot tell whether this ran");
  });

  it("a_draft_goes_with_its_pane_to_another_window", () => {
    const pane = { empty: () => null, hasKeyboard: () => false, focusTerminal: () => {}, spend: () => () => {} };
    const [here, there] = [new CommandField(pane, () => {}), new CommandField(pane, () => {})];
    here.unpack({ text: "one\ntwo", note: { key: "commandField.unknown" } });
    there.unpack(JSON.parse(JSON.stringify(here.pack())));
    expect(there.read()).toMatchObject({ text: "one\ntwo", note: { key: "commandField.unknown" }, there: false });
  });

  it("a_refused_line_is_kept_with_the_reason_and_the_field_stays", async () => {
    answers.send = async () => ({ said: "refused", why: "lines" });
    await atField();
    write("a\nb");
    fireEvent.keyDown(box()!, { key: "Enter" });
    await waitFor(() => expect(note()).toMatch(/bash/));
    expect(box()!.value).toBe("a\nb");
    answers.send = async () => ({ said: "ran" });
    write("a");
    expect(note()).toBe("");
    fireEvent.keyDown(box()!, { key: "Enter" });
    await waitFor(() => expect(sent()).toEqual(["a\nb", "a"]));
  });

  it("a_paste_never_runs", async () => {
    await atField();
    const paste = (text: string) => fireEvent.paste(box()!, { clipboardData: { getData: () => text } });
    // Lines are left to the box, which adds them as text.
    expect(paste("rm a\nrm b\n")).toBe(true);
    expect(pasteIntoPane(PANE, "rm a\nrm b\n")).toBe("sent");
    expect(box()!.value).toBe("rm a\nrm b\n");
    // A control character is refused and named, whichever way it comes.
    expect(paste("ls\x1b[A")).toBe(false);
    await waitFor(() => expect(note()).toContain("U+001B"));
    pasteIntoPane(PANE, "ls\x15");
    await waitFor(() => expect(note()).toContain("U+0015"));
    expect(box()!.value).toBe("rm a\nrm b\n");
    expect(sent()).toEqual([]);
    expect(typed()).toBe("");
  });

  it("a_picker_fills_it_and_nothing_runs", async () => {
    await atField();
    write("git ", 4);
    act(() => void expect(writeToPane(PANE, "status")).toBe("written"));
    expect(box()!.value).toBe("git status");
    // Dictation comes through its own door.
    await act(async () => void (await writeAtPrompt(PANE, " --short")));
    expect(box()!.value).toBe("git status --short");
    expect(sent()).toEqual([]);
    expect(typed()).toBe("");
    expect(api.dictationType).not.toHaveBeenCalled();
  });

  it("says_that_history_marks_are_not_expanded", async () => {
    await atField();
    write("sudo !!");
    expect(note()).toContain("!!");
    write("sudo ls");
    expect(note()).toBe("");
  });

  it("control_keys_reach_the_shell_only_from_an_empty_field", async () => {
    await atField();
    write("half");
    fireEvent.keyDown(box()!, { key: "d", ctrlKey: true });
    expect(box()!.value).toBe("half");
    fireEvent.keyDown(box()!, { key: "c", ctrlKey: true });
    expect(box()!.value).toBe("");
    expect(typed()).toBe("");
    fireEvent.keyDown(box()!, { key: "c", ctrlKey: true });
    fireEvent.keyDown(box()!, { key: "d", ctrlKey: true });
    expect(typed()).toBe("\x03\x04");
  });
});

describe("the keyboard", () => {
  it("after_a_password_the_field_never_takes_the_keyboard_by_itself", async () => {
    await openPane();
    await output(`${PROMPT}sudo ls`);
    typeInGrid("Enter");
    await output(`${RUNS}\r\nPassword:`);
    await secure(true);
    typeInGrid("s");
    await secure(false);
    await output(ENDS + PROMPT);
    await waitFor(() => expect(box()).not.toBeNull(), { timeout: PAUSE_MS + 1000 });
    await wait(PAUSE_MS + 100);
    expect(document.activeElement).toBe(grid());
    // Nor when the window comes back to this pane.
    act(() => useWorkspace.setState({ commandHistoryOpen: true }));
    act(() => useWorkspace.setState({ commandHistoryOpen: false }));
    expect(document.activeElement).toBe(grid());
    expect(box()!.value).toBe("");
    // The key for it does.
    act(() => void expect(runAction("terminal.commandField", PANE)).toBe(true));
    expect(document.activeElement).toBe(box());
  });

  it("a_pane_taken_back_is_treated_as_one_that_read_a_password", async () => {
    act(() =>
      useWorkspace.setState((s) => ({ panes: { [PANE]: { ...s.panes[PANE]!, attachId: "session_before" } } })),
    );
    vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, size, onOutput, onReplayed) => {
      feed = fromItsShell(onOutput);
      onReplayed({
        kind: "replayed",
        pane_id: paneId,
        bytes: 0,
        missing: null,
        alternate_screen: false,
        size: [size.cols, size.rows],
      });
      return { pane_id: BACKEND, alive: true, secure_input: true };
    });
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]!.secureInput).toBe(true));
    await secure(false);
    await output(ENDS + PROMPT);
    await waitFor(() => expect(box()).not.toBeNull());
    await wait(PAUSE_MS + 50);
    expect(document.activeElement).not.toBe(box());
  });

  it("a_paste_asked_for_at_a_password_question_does_not_land_in_the_field", async () => {
    let read: (text: string) => void = () => {};
    vi.stubGlobal("navigator", {
      ...window.navigator,
      userAgent: "",
      clipboard: { readText: () => new Promise((resolve) => (read = resolve)) },
    });
    act(() => useWorkspace.setState((s) => ({ appearance: { ...s.appearance, pasteOnClick: "middle" } })));
    await openPane();
    await output(PROMPT + RUNS);
    await secure(true);
    fireEvent.mouseDown(document.querySelector('[data-testid="pane-well"]')!, { button: 1 });
    await secure(false);
    await output(ENDS + PROMPT);
    await waitFor(() => expect(box()).not.toBeNull());
    await act(async () => read("hunter2"));
    vi.unstubAllGlobals();
    expect(box()!.value).toBe("");
    expect(typed()).toBe("");
    // And text a picker puts in is not the person going there.
    act(() => void writeToPane(PANE, "ls"));
    act(() => useWorkspace.setState({ commandHistoryOpen: true }));
    act(() => useWorkspace.setState({ commandHistoryOpen: false }));
    expect(document.activeElement).toBe(grid());
  });

  it("an_answer_about_an_earlier_prompt_does_not_shorten_the_pause", async () => {
    let first: (said: api.CommandLineAnswer) => void = () => {};
    answers.ask = () => new Promise((resolve) => (first = resolve));
    await openPane();
    await output(PROMPT);
    await waitFor(() => expect(api.commandLine).toHaveBeenCalledTimes(1));
    answers.ask = async () => ({ said: "ready" });
    fireEvent.keyDown(grid(), { key: "c", keyCode: 67, ctrlKey: true });
    await output(`^C\r\n${PROMPT}`);
    await act(async () => first({ said: "ready" }));
    await wait(50);
    expect(box()).toBeNull();
    await waitFor(() => expect(box()).not.toBeNull());
  });

  it("its_key_is_the_persons_own_while_the_setting_is_off", () => {
    const own = [{ id: "own", keys: "mod+l b", when: "global" as const, action: "tab.new" }];
    const keymap = (commandField: boolean) =>
      keymapInForce({
        keybindings: {},
        customKeybindings: own,
        ghostty: useWorkspace.getState().ghostty,
        appearance: { tmuxKeys: false, commandField },
      });
    const press = new KeyboardEvent("keydown", { key: "l", code: "KeyL", ctrlKey: true });
    expect(keymap(false).resolve(press, "terminal")).toBeNull();
    expect(keymap(false).prefixFor(press, "terminal")).toBe("mod+l");
    expect(keymap(true).resolve(press, "terminal")).toBe("terminal.commandField");
  });

  it("somebody_typing_to_a_program_as_it_ends_is_given_a_pause", async () => {
    await openPane();
    await output(PROMPT + RUNS);
    typeInGrid("y");
    await output(ENDS + PROMPT);
    await wait(PAUSE_MS - 250);
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(grid());
    // A key in the pause is at the shell's prompt, and the line is the shell's from there on.
    typeInGrid("l");
    await output("l");
    await wait(PAUSE_MS + 200);
    expect(box()).toBeNull();
    expect(typed()).toBe("yl");
  });

  it("a_field_that_goes_by_itself_hands_the_next_letters_to_no_program", async () => {
    await atField();
    write("hello");
    await output(`\r\n${RUNS}`);
    await waitFor(() => expect(box()).toBeNull());
    expect(document.activeElement).not.toBe(grid());
    await output(ENDS + PROMPT);
    await waitFor(() => expect(box()?.value).toBe("hello"));
    expect(document.activeElement).toBe(box());
  });

  it("a_key_in_the_terminal_makes_the_line_the_shells", async () => {
    await atField();
    act(() => grid().focus());
    typeInGrid("l");
    await waitFor(() => expect(box()).toBeNull());
    expect(typed()).toBe("l");
  });

  it("has_a_name_and_says_once_that_it_is_there_and_that_it_went", async () => {
    await atField();
    const said = () => document.querySelector('[data-testid="command-field-said"]')!;
    expect(said().getAttribute("role")).toBe("status");
    expect(said().textContent).toBe("Text field for a command");
    expect(box()!.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(box()!.getAttribute("aria-labelledby")!.split(" ")[0]!)!.textContent).toBe("Command for");
    expect(keyContextFor(box(), useWorkspace.getState())).toBe("global");
    await output(RUNS);
    await waitFor(() => expect(said().textContent).toBe("The text field is away"));
  });
});

describe("the ways out of it", () => {
  it("editing_in_the_shell_fills_the_line_and_runs_nothing", async () => {
    await atField();
    write("git log");
    act(() => void runAction("terminal.commandField", PANE));
    await waitFor(() => expect(api.dictationType).toHaveBeenCalledWith(BACKEND, "git log"));
    await waitFor(() => expect(box()).toBeNull());
    expect(document.activeElement).toBe(grid());
    await output("git log");
    await waitFor(() => expect(currentLine(PANE)).toBe("git log"));
    expect(sent()).toEqual([]);
    expect(typed()).toBe("");
  });

  it("more_than_one_line_stays_in_the_field_and_says_why", async () => {
    await atField();
    write("a\nb");
    fireEvent.click(document.querySelector('[data-testid="command-field-shell"]')!);
    await waitFor(() => expect(note()).not.toBe(""));
    expect(box()!.value).toBe("a\nb");
    expect(api.dictationType).not.toHaveBeenCalled();
    // And what the host will not type stays too.
    vi.mocked(api.dictationType).mockRejectedValue(new Error("busy"));
    write("a");
    fireEvent.click(document.querySelector('[data-testid="command-field-shell"]')!);
    await waitFor(() => expect(note()).toContain("Nothing was moved"));
    expect(box()!.value).toBe("a");
  });

  it("up_on_the_first_line_and_control_r_open_the_history", async () => {
    await atField();
    write("a\nb");
    fireEvent.keyDown(box()!, { key: "ArrowUp" });
    expect(useWorkspace.getState().commandHistoryOpen).toBe(false);
    write("a\nb", 1);
    fireEvent.keyDown(box()!, { key: "ArrowUp" });
    expect(useWorkspace.getState().commandHistoryOpen).toBe(true);
    act(() => useWorkspace.setState({ commandHistoryOpen: false }));
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(box()!, { key: "r", ctrlKey: true });
    expect(useWorkspace.getState().commandHistoryOpen).toBe(true);
  });

  it("tab_asks_for_what_completes_the_line_the_caret_is_on", async () => {
    await atField();
    write("cd /tmp\ngit che && ls", 15);
    const answer = { candidates: [], support: { level: "supported" }, help_program: null, options: [] };
    const asks = vi.spyOn(api, "shellComplete").mockResolvedValue(answer as api.ShellCompletions);
    fireEvent.keyDown(box()!, { key: "Tab" });
    // With no network and no `--help`, as every Tab asks.
    expect(asks).toHaveBeenCalledWith("git che", "/fixture", true);
    await waitFor(() =>
      expect(useWorkspace.getState().completionMenu).toEqual({ paneId: PANE, line: "git che", cwd: "/fixture", answer }),
    );
    act(() => useWorkspace.setState({ completionMenu: null }));
    act(() => void writeToPane(PANE, "ckout"));
    expect(box()!.value).toBe("cd /tmp\ngit checkout && ls");
    expect(typed()).toBe("");
  });
});
