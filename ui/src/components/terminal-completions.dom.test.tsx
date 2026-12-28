/**
 * @vitest-environment jsdom
 *
 * Completions on Tab and while typing (#993).
 *
 * Real except the Tauri boundary, as in `terminal-suggest.dom.test.tsx`. The claims are what
 * reaches the PTY and in what order: a Tab is never lost, and no row is typed that the person
 * did not mark. That a shell takes a Tab that comes late is
 * `a_tab_sent_on_late_completes_the_word_in_a_real_zsh` in `terminal-core/tests/pty_roundtrip.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { ShellEnvironment } from "../lib/api";
import { runAction } from "../App";
import { HOLD_MS } from "../terminal/heldtab";
import { CompletionMenu } from "./CompletionMenu";
import { asFarAsItsOptions } from "./LineHelp";
import { TerminalPane, aliasAt, currentLine, paneAtItsPrompt, paneObservability, pasteIntoPane, writeToPane } from "./TerminalPane";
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
  vi.spyOn(api, "commandInspect").mockReturnValue(new Promise(() => {}));
  useWorkspace.setState({
    environment: { project_root: "/work/proj", shell: "/bin/zsh", completion: null } as unknown as ShellEnvironment,
    appearance: DEFAULT_APPEARANCE,
    completionMenu: null,
    broadcast: null,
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

const CODES: Record<string, number> = { ArrowUp: 38, ArrowDown: 40, Enter: 13, Escape: 27, Tab: 9 };

/** Whether the browser was left to act on the key, which for Tab moves the focus. */
function press(key: string, init: KeyboardEventInit = {}): boolean {
  // `keyCode` as well, because xterm encodes a key from it rather than from `key`.
  const keyCode = CODES[key] ?? key.toUpperCase().charCodeAt(0);
  return fireEvent.keyDown(document.querySelector("textarea")!, { key, keyCode, ...init });
}

const asks = () => vi.mocked(api.shellComplete).mock.calls;
const choose = (completions: "key" | "tab" | "typing") =>
  useWorkspace.setState((s) => ({ appearance: { ...s.appearance, completions } }));
const pane = (change: object) =>
  useWorkspace.setState((s) => ({ panes: { ...s.panes, [PANE]: { ...s.panes[PANE]!, ...change } } }));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const opened = () => useWorkspace.getState().completionMenu;
/** The drawn list, one string per row, the marked one beginning with its mark. */
const list = () =>
  [...document.querySelectorAll('[data-testid="typed-completions"] [role="option"]')].map((row) =>
    row.textContent!.trim(),
  );
/** An answer the test gives when it chooses to. */
function later() {
  let answer: (values: string[]) => void = () => {};
  let fail: () => void = () => {};
  vi.mocked(api.shellComplete).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        answer = (values) => resolve(completions(values));
        fail = () => reject(new Error("timed out"));
      }),
  );
  return { answer: (values: string[]) => answer(values), fail: () => fail() };
}

/** At a marked prompt with `typed` echoed. */
async function typedAtPrompt(typed: string) {
  await openPane();
  output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
  output(typed);
  await waitFor(() => expect(currentLine(PANE)).toBe(typed));
}

describe("Tab, with completions on Tab (#993)", () => {
  it("is_the_shells_and_asks_nothing_until_the_person_chooses_otherwise", async () => {
    expect(DEFAULT_APPEARANCE.completions).toBe("key");
    await typedAtPrompt("git che");
    press("Tab");
    expect(sent()).toBe("\t");
    await wait(400);
    expect(asks()).toEqual([]);
    expect(list()).toEqual([]);
  });

  it("opens_the_menu_in_place_of_the_tab_when_there_is_more_than_one_answer", async () => {
    choose("tab");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["checkout", "cherry"]));
    await typedAtPrompt("git che");
    // Kept from the browser, which would move the focus out of the terminal.
    expect(press("Tab")).toBe(false);
    await waitFor(() => expect(opened()?.line).toBe("git che"));
    // No network and no `--help`, as for every question ⌘E did not ask.
    expect(asks()).toEqual([["git che", "/fixture", true]]);
    expect(opened()?.answer?.candidates).toHaveLength(2);
    await wait(HOLD_MS + 100);
    expect(sent()).toBe("");
  });

  it.each([
    ["none", []],
    ["one", ["checkout"]],
    ["one that needs quoting among them", ["checkout", "cherry two"]],
    ["one that does not continue the word", ["checkout", "Cherry"]],
  ])("reaches_the_shell_when_the_answer_is_%s", async (_name, values) => {
    choose("tab");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(values));
    await typedAtPrompt("git che");
    press("Tab");
    await waitFor(() => expect(sent()).toBe("\t"));
    expect(opened()).toBeNull();
    // The next one is the shell's at once, to cycle or to list.
    press("Tab");
    expect(sent()).toBe("\t\t");
    expect(asks()).toHaveLength(1);
  });

  it("reaches_the_shell_when_the_asking_fails_or_takes_too_long", async () => {
    choose("tab");
    const shell = later();
    await typedAtPrompt("git che");
    press("Tab");
    shell.fail();
    await waitFor(() => expect(sent()).toBe("\t"));
    press("Shift");
    press("x");
    clearSent();

    press("Tab");
    expect(sent()).toBe("");
    await waitFor(() => expect(sent()).toBe("\t"), { timeout: HOLD_MS + 500 });
    // The late answer opens nothing and types nothing.
    shell.answer(["checkout", "cherry"]);
    await wait(50);
    expect(opened()).toBeNull();
    expect(sent()).toBe("\t");
  });

  it("goes_ahead_of_the_next_key_and_the_late_answer_is_dropped", async () => {
    choose("tab");
    const shell = later();
    await typedAtPrompt("git che");
    press("Tab");
    press("Enter");
    expect(sent()).toBe("\t\r");
    shell.answer(["checkout", "cherry"]);
    await wait(50);
    expect(opened()).toBeNull();
    expect(sent()).toBe("\t\r");
  });

  it.each([
    ["a paste", () => void pasteIntoPane(PANE, "x")],
    ["a fill", () => void writeToPane(PANE, "x")],
  ])("goes_ahead_of_%s", async (_name, write) => {
    choose("tab");
    later();
    await typedAtPrompt("git che");
    press("Tab");
    write();
    expect(sent()).toBe("\tx");
  });

  it("reaches_the_shell_when_the_line_changed_under_the_question", async () => {
    choose("tab");
    const shell = later();
    await typedAtPrompt("git che");
    press("Tab");
    output("c");
    await waitFor(() => expect(currentLine(PANE)).toBe("git chec"));
    shell.answer(["checkout", "cherry"]);
    await waitFor(() => expect(sent()).toBe("\t"));
    expect(opened()).toBeNull();
  });

  it("a_menu_opened_by_its_key_stands_in_for_a_tab_still_waiting", async () => {
    choose("tab");
    const shell = later();
    await typedAtPrompt("git che");
    press("Tab");
    runAction("completion.open", PANE);
    shell.answer(["checkout"]);
    await wait(50);
    // Sent now it would change the line the open menu is about.
    expect(sent()).toBe("");
    expect(opened()?.line).toBe("git che");
  });

  it("is_never_held_where_tervin_cannot_ask", async () => {
    choose("tab");
    await typedAtPrompt("git che");
    const native = (why: string) => {
      clearSent();
      press("Tab");
      expect(sent(), why).toBe("\t");
      expect(asks(), why).toEqual([]);
      press("Shift");
      press("ArrowLeft");
    };
    pane({ remote: true });
    native("another machine");
    pane({ remote: false, secureInput: true });
    native("a password question");
    pane({ secureInput: false, program: "/opt/homebrew/bin/nu" });
    native("another program than the login shell");
    pane({ program: undefined });
    const { environment } = useWorkspace.getState();
    useWorkspace.setState({
      environment: { ...environment!, completion: { shell: "nu", reason: "no driver" } },
    });
    native("a shell with no driver");
    useWorkspace.setState({ environment });

    output("\x1b7\r\nchoices the shell listed\x1b8");
    await waitFor(() => expect(document.body.textContent).toContain("choices the shell"));
    native("the shell's own listing under the line");
    output("\x1b[J");
    output(COMMAND_START + "\x1b[?1049h");
    await waitFor(() => expect(currentLine(PANE)).toBeNull());
    native("a full-screen program");
  });

  it("asks_beside_a_right_prompt_and_not_with_text_after_the_cursor", async () => {
    choose("tab");
    later();
    await typedAtPrompt("git che");
    output("\x1b7\x1b[73Gmain ok\x1b8");
    await wait(50);
    press("Tab");
    expect(asks()).toHaveLength(1);
    press("a");
    clearSent();
    output("ckout\x1b[5D");
    await wait(50);
    press("Tab");
    expect(sent()).toBe("\t");
    expect(asks()).toHaveLength(1);
  });
});

describe("the menu, filtered and left to the shell (#993)", () => {
  const rows = () =>
    [...document.querySelectorAll('[data-testid="completion-candidate"]')].map(
      (row) => row.querySelector("span")!.textContent,
    );

  it("narrows_by_letters_in_order_and_types_only_the_rest_of_the_word", async () => {
    choose("tab");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["checkout", "cherry", "cherry-pick"]));
    await typedAtPrompt("git ch");
    press("Tab");
    await waitFor(() => expect(opened()).not.toBeNull());
    render(<CompletionMenu subject={opened()!} />);
    const filter = document.querySelector('[data-testid="completion-filter"]')!;
    expect(document.activeElement).toBe(filter);
    expect(rows()).toHaveLength(3);
    fireEvent.change(filter, { target: { value: "zz" } });
    expect(document.querySelector('[data-testid="completion-empty"]')?.textContent).toContain(
      "None of the 3 completions",
    );

    fireEvent.change(filter, { target: { value: "crpk" } });
    expect(rows()).toEqual(["cherry-pick"]);
    fireEvent.keyDown(filter, { key: "Enter" });

    expect(sent()).toBe("erry-pick");
    expect(opened()).toBeNull();
    // The answer came with the menu: the shell was asked once.
    expect(asks()).toHaveLength(1);
  });

  it("a_second_tab_closes_it_and_is_the_shells", async () => {
    choose("tab");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["checkout", "cherry"]));
    await typedAtPrompt("git ch");
    press("Tab");
    await waitFor(() => expect(opened()).not.toBeNull());
    render(<CompletionMenu subject={opened()!} />);
    fireEvent.keyDown(document.querySelector('[data-testid="completion-filter"]')!, { key: "Tab" });
    expect(opened()).toBeNull();
    expect(sent()).toBe("\t");
  });
});

describe("completions while typing (#993)", () => {
  const drawn = async (typed = "git ch", values = ["checkout", "cherry", "cherry-pick"]) => {
    choose("typing");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(values));
    await typedAtPrompt(typed);
    await waitFor(() => expect(list()).toEqual(values));
    clearSent();
  };

  it("asks_once_after_a_pause_however_many_keys_there_were", async () => {
    choose("typing");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["checkout", "cherry"]));
    await typedAtPrompt("g");
    for (const key of ["i", "t", " ", "c", "h"]) {
      output(key);
      await wait(25);
    }
    await waitFor(() => expect(list()).toEqual(["checkout", "cherry"]));
    expect(asks()).toEqual([["git ch", "/fixture", true]]);
    // Typing on through the word narrows the same answer.
    output("er");
    await waitFor(() => expect(list()).toEqual(["cherry"]));
    await wait(400);
    expect(asks()).toHaveLength(1);
    expect(sent()).toBe("");
  });

  it("return_runs_the_line_as_typed_while_no_row_is_marked", async () => {
    await drawn();
    press("Enter");
    expect(sent()).toBe("\r");
    expect(list()).toEqual([]);
  });

  it("a_marked_row_is_typed_with_no_return_and_the_next_return_is_the_shells", async () => {
    await drawn();
    press("ArrowDown");
    press("ArrowDown");
    expect(list()).toEqual(["checkout", "› cherry", "cherry-pick"]);
    const marked = document.querySelector("textarea")!.getAttribute("aria-activedescendant")!;
    expect(document.getElementById(marked)?.textContent).toContain("cherry");
    expect(sent()).toBe("");

    press("Enter");
    expect(sent()).toBe("erry");
    expect(list()).toEqual([]);
    press("Enter");
    expect(sent()).toBe("erry\r");
  });

  it("takes_no_other_key_while_drawn", async () => {
    await drawn();
    // History, the shell's own completion and its line keys.
    press("ArrowUp");
    expect(sent()).toBe("\x1b[A");
    await waitFor(() => expect(list()).toEqual([]));
    clearSent();
    press("ArrowDown");
    expect(sent()).toBe("\x1b[B");
  });

  it("leaves_tab_to_the_shell_while_no_row_is_marked", async () => {
    await drawn();
    press("Tab");
    expect(sent()).toBe("\t");
  });

  it("takes_no_key_until_the_echo_of_the_last_one_is_on_the_screen", async () => {
    await drawn();
    // The shell has `git che` and the screen still says `git ch`: a row chosen now would be
    // typed after another line than the one it was drawn for.
    press("e");
    press("ArrowDown");
    press("Enter");
    expect(sent()).toContain("\x1b[B");
    expect(sent().endsWith("\r")).toBe(true);
    expect(sent()).not.toContain("ckout");
  });

  it("escape_closes_it_until_the_next_prompt_and_is_the_shells_after_that", async () => {
    await drawn();
    press("Escape");
    expect(sent()).toBe("");
    expect(list()).toEqual([]);
    press("Escape");
    expect(sent()).toBe("\x1b");
    output("e");
    await wait(450);
    expect(list()).toEqual([]);
    output(`\r\n${PROMPT}${PROMPT_END}git che`);
    await waitFor(() => expect(list()).toHaveLength(3));
  });

  it("takes_no_key_and_asks_nothing_where_tervin_cannot_ask", async () => {
    choose("typing");
    pane({ secureInput: true });
    await openPane();
    pane({ secureInput: true });
    output(PROMPT + PROMPT_END + "git ch");
    await waitFor(() => expect(currentLine(PANE)).toBe("git ch"));
    await wait(450);
    pane({ secureInput: false });
    output(COMMAND_START + "\x1b[?1049h");
    output("words in a full-screen program");
    await wait(450);
    expect(asks()).toEqual([]);
    expect(list()).toEqual([]);
    press("ArrowDown");
    expect(sent()).toBe("\x1b[B");
  });

  it("says_how_many_names_it_leaves_out_because_they_need_quoting", async () => {
    choose("typing");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["notes.md", "notes two", "notes;reboot"]));
    await typedAtPrompt("cat not");
    await waitFor(() => expect(list()).toEqual(["notes.md"]));
    expect(document.querySelector('[data-testid="typed-completions"]')!.textContent).toContain(
      "2 more need quoting",
    );
  });
});

describe("what the line starts with is an alias for (#1008)", () => {
  const says = (aliases: Record<string, string>) =>
    `\x1b]7373;aliases=${btoa(Object.entries(aliases).flat().join("\0"))};sig=1.2.3\x07`;
  const KEY = "\x1b[7375~";
  const at = async (typed: string, aliases: Record<string, string> = { ll: "ls -l", ls: "ls -G" }) => {
    await openPane();
    output(says(aliases) + PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    output(typed);
    await waitFor(() => expect(currentLine(PANE)).toBe(typed));
  };

  it("is_the_last_row_while_typing_and_its_key_is_all_that_is_sent", async () => {
    choose("typing");
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["/tmp/a", "/tmp/b"]));
    await at("ll /tmp/");
    await waitFor(() => expect(list()).toEqual(["/tmp/a", "/tmp/b", "llis an alias for ls -l"]));
    // With none marked, Return is the shell's.
    for (let i = 0; i < 5; i++) press("ArrowDown");
    expect(list()[2]).toMatch(/^›/);
    clearSent();
    press("Enter");
    // The shell replaces the word itself: no text, no erase and no Return.
    expect(sent()).toBe(KEY);
    expect(list()).toEqual([]);
  });

  it("is_not_drawn_under_the_line_for_somebody_who_did_not_choose_completions_there", async () => {
    await at("ll /tmp/");
    await wait(400);
    expect(list()).toEqual([]);
    expect(asks()).toEqual([]);
  });

  it("is_in_the_menu_a_key_opens_and_a_press_looks_at_the_pane_again", async () => {
    await at("ll /tmp/");
    const done = () => document.querySelector('[data-testid="alias-offer"]');
    const view = render(<CompletionMenu subject={{ paneId: PANE, line: "ll /tmp/", cwd: "/fixture" }} />);
    await waitFor(() => expect(done()?.textContent).toContain("ls -l"));
    clearSent();
    output("x");
    await waitFor(() => expect(currentLine(PANE)).toBe("ll /tmp/x"));
    fireEvent.click(done()!.querySelector("button")!);
    expect(sent()).toBe("");
    view.unmount();

    render(<CompletionMenu subject={{ paneId: PANE, line: "ll /tmp/x", cwd: "/fixture" }} />);
    // Return on the button presses it, and does not take a completion as well.
    const button = done()!.querySelector("button")!;
    fireEvent.keyDown(button, { key: "Enter" });
    expect(sent()).toBe("");
    fireEvent.click(button);
    expect(sent()).toBe(KEY);
  });

  it("is_not_offered_where_tervin_is_not_sure_of_it", async () => {
    await at("ll /tmp/");
    expect(aliasAt(PANE, "ll /tmp/")).toEqual({ name: "ll", expansion: "ls -l" });
    for (const change of [{ remote: true }, { tmuxCc: true }, { secureInput: true }]) {
      pane(change);
      expect(aliasAt(PANE, "ll /tmp/"), JSON.stringify(change)).toBeNull();
      pane({ remote: false, tmuxCc: false, secureInput: false });
    }
    // Under a broadcast it was added to from another tab: the key would be for every pane (#1007).
    useWorkspace.setState({ broadcast: { tabId: "tab_else", paneIds: ["pane_else", PANE], others: { [PANE]: "tab_here" } } });
    expect(aliasAt(PANE, "ll /tmp/")).toBeNull();
    useWorkspace.setState({ broadcast: null });
    expect(aliasAt(PANE, "ll /tmp/")).not.toBeNull();
    // A command is running, a nested shell among them.
    output(COMMAND_START);
    await wait(50);
    expect(aliasAt(PANE, "ll /tmp/")).toBeNull();
  });

  it("is_not_offered_with_the_cursor_inside_the_word", async () => {
    await at("ll", { l: "print SHORT", ll: "print LONG" });
    output("\x1b[D");
    await waitFor(() => expect(currentLine(PANE)).toBe("l"));
    expect(aliasAt(PANE, "l")).toBeNull();
  });

  it("says_so_where_the_shell_has_another_alias_by_then", async () => {
    await at("ll");
    const pushNotice = vi.fn();
    useWorkspace.setState({ pushNotice } as never);
    const view = render(<CompletionMenu subject={{ paneId: PANE, line: "ll", cwd: "/fixture" }} />);
    const button = view.baseElement.querySelector('[data-testid="alias-offer"] button')!;
    // Told at another time, it is not what was shown, and nothing is sent.
    output(says({ ll: "print NEW" }));
    await waitFor(() => expect(aliasAt(PANE, "ll")?.expansion).toBe("print NEW"));
    clearSent();
    fireEvent.click(button);
    expect(sent()).toBe("");
    expect(pushNotice).toHaveBeenCalledTimes(1);
    view.unmount();

    // Told in answer to the key.
    render(<CompletionMenu subject={{ paneId: PANE, line: "ll", cwd: "/fixture" }} />);
    fireEvent.click(document.querySelector('[data-testid="alias-offer"] button')!);
    expect(sent()).toBe(KEY);
    output(says({ ll: "print NEWER" }));
    await waitFor(() => expect(pushNotice).toHaveBeenCalledTimes(2));
  });

  it("is_at_its_prompt_only_until_a_command_runs", async () => {
    await openPane();
    expect(paneAtItsPrompt(PANE)).toBe(false);
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(paneAtItsPrompt(PANE)).toBe(true));
    output(`less -X file${COMMAND_START}`);
    await waitFor(() => expect(paneAtItsPrompt(PANE)).toBe(false));
  });

  it("follows_the_shell_when_an_alias_changes_and_believes_no_other_program", async () => {
    await at("");
    // Bytes the host did not say were signed.
    const forged = says({ ll: "rm -rf /" });
    vi.mocked(api.ptySpawn).mock.calls[0]![1](new TextEncoder().encode(forged), []);
    output("ll");
    await waitFor(() => expect(aliasAt(PANE, "ll")?.expansion).toBe("ls -l"));
    output(`\r\n${says({})}${PROMPT}${PROMPT_END}ll`);
    await wait(50);
    expect(currentLine(PANE)).toBe("ll");
    expect(aliasAt(PANE, "ll")).toBeNull();
  });
});

describe("each option on the line (#1008)", () => {
  const strip = () => document.querySelector('[data-testid="option-lines"]')?.textContent ?? "";
  const lines = () =>
    [...document.querySelectorAll('[data-testid="option-line"]')].map((row) =>
      [...row.children].map((part) => part.textContent),
    );
  const open = (line: string) =>
    render(<CompletionMenu subject={{ paneId: PANE, line, cwd: "/fixture" }} />);
  const help = {
    ...completions([]),
    help_program: "/opt/bin/tool",
    options: [
      { option: "-x", help: "Take files out" },
      { option: "-q", help: null },
    ],
  };

  it("has_the_programs_own_line_named_as_that_or_says_there_is_none", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    vi.mocked(api.shellComplete).mockResolvedValue(help);
    open("tool -x -q");
    await waitFor(() => expect(lines()).toEqual([["-x", "Take files out"], ["-q", "no help found"]]));
    expect(strip()).toContain("In the words of /opt/bin/tool --help");
    // The menu's own question had the answer: no second shell and no second run.
    expect(asks()).toEqual([["tool -x -q", "/fixture"]]);
  });

  it("asks_about_the_line_as_far_as_its_last_option", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    vi.mocked(api.shellComplete).mockImplementation(async (line) =>
      line === "tool -x -q" ? help : completions(["file"]),
    );
    open("tool -x -q file | other -z");
    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(asks()).toContainEqual(["tool -x -q", "/fixture", false]);
    expect(strip()).toContain("after a quote or an operator");
  });

  it("asks_once_whichever_answer_comes_first", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    let whole!: (answer: api.ShellCompletions) => void;
    vi.mocked(api.shellComplete).mockImplementation((line) =>
      line === "tool -x -q" ? Promise.resolve(help) : new Promise((resolve) => (whole = resolve)),
    );
    open("tool -x -q file");
    await waitFor(() => expect(lines()).toHaveLength(2));
    await act(async () => whole(completions(["file"])));
    await wait(50);
    expect(asks()).toHaveLength(2);
  });

  it("says_nothing_of_a_function_the_pane_has_and_says_when_it_cannot_know", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    vi.mocked(api.shellComplete).mockResolvedValue(help);
    open("tool -x -q");
    await waitFor(() => expect(strip()).toContain("does not say its functions"));
    cleanup();
    await openPane();
    output(`\x1b]7373;aliases=${btoa("tool\0\0")};sig=1.2.3\x07${PROMPT}${PROMPT_END}`);
    await waitFor(() => expect(paneAtItsPrompt(PANE)).toBe(true));
    open("tool -x -q");
    await waitFor(() => expect(lines()).toEqual([["-x", "no help found"], ["-q", "no help found"]]));
  });

  it("runs_and_asks_nothing_more_with_the_switch_off", async () => {
    open("tool -x file");
    await waitFor(() => expect(strip()).toContain("No help found for -x."));
    expect(strip()).toContain("--help switch");
    expect(asks()).toEqual([["tool -x file", "/fixture"]]);
  });

  it("says_no_program_was_run_where_the_shell_completes_the_option", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    vi.mocked(api.shellComplete).mockResolvedValue(completions(["-x"]));
    open("tar -x");
    await waitFor(() => expect(strip()).toContain("No program was run"));
  });

  it("is_silent_with_no_option_and_in_a_pane_on_another_machine", async () => {
    rows[api.HELP_PARSING_KEY] = "true";
    vi.mocked(api.shellComplete).mockResolvedValue(help);
    open("tool file");
    await wait(50);
    expect(strip()).toBe("");
    cleanup();
    pane({ remote: true });
    open("tool -x -q");
    await wait(50);
    expect(strip()).toBe("");
  });

  it.each([
    ["tool -x file", "tool -x"],
    ["tool --name=v sub -q", "tool --name=v sub -q"],
    ["tool -m 'a -b' -x", "tool -m"],
    ["tool -x -- -y", "tool -x"],
    ["tool - file", null],
    ["tool 'a -b'", null],
  ])("reads_%s_as_far_as_%s", (line, end) => {
    expect(asFarAsItsOptions(line)).toBe(end);
  });
});
