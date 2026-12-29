/**
 * @vitest-environment jsdom
 *
 * A picker fills the pane and sends no Return: `writeToPane` refuses text with a line break
 * in it, because each `\r` or `\n` written to a prompt is a Return nobody pressed, and
 * text with any other control character, because a line editor acts on each as a key
 * and a Return is not the only key that runs the line.
 *
 * Driven through a real surface (the Blocks panel's insert button, whose text is a
 * recorded command and can hold the newline of a multi-line zsh entry) into a real
 * `TerminalPane`; only the Tauri boundary is stood in, as in
 * `terminal-storedcommand.dom.test.tsx`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { noTextMatches } from "../app.harness";
import * as api from "../lib/api";
import { dropFilesAt } from "../lib/filedrop";
import { clear as clearPasteHistory, record as recordPaste } from "../lib/pasteboard";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { LedgerSurface } from "../surfaces/ledger/LedgerSurface";
import { BlocksPanel } from "./BlocksPanel";
import { CommandHistory } from "./CommandHistory";
import { CommandPalette } from "./CommandPalette";
import { CompletionMenu } from "./CompletionMenu";
import { DirectoryJump } from "./DirectoryJump";
import { FileExplorer } from "./FileExplorer";
import { PasteHistory } from "./PasteHistory";
import { SavedCommands } from "./SavedCommands";
import { TerminalPane, paneFramesPaste, paneObservability, writeToPane } from "./TerminalPane";
import { UniversalSearch } from "./UniversalSearch";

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
  // Module state, like the store: an entry left here is a row in the next test's picker.
  clearPasteHistory();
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

/** The store with one tab whose focused pane is `PANE`, and nothing else in it. */
function focusOnPane(extra: Partial<ReturnType<typeof useWorkspace.getState>> = {}) {
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    tabs: [{ id: "tab_oneline", title: "zsh", activePaneId: PANE } as never],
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
    ...extra,
  });
}

/** A real `TerminalPane` for `PANE`, waited on until it can actually send. */
async function mountPane(...beside: React.ReactNode[]) {
  render(
    <>
      <TerminalPane paneId={PANE} active onFocus={() => {}} />
      {beside}
    </>,
  );
  await waitFor(() => expect(paneObservability(PANE).kind).not.toBe("no-shell"));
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
  fireEvent.click(await screen.findByTitle("Type this command at the focused pane's prompt, with no Return"));
}

/** What reached the PTY, decoded back out of the bytes. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

describe("a picker fills the pane and sends no Return", () => {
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

  it("inserting_a_block_command_ending_in_ctrl_o_writes_nothing_and_says_why", async () => {
    // The text `pty_roundtrip.rs`'s `a_line_ending_in_ctrl_o_runs_in_a_real_zsh_without_a_return`
    // writes to a real zsh and watches run. It holds no `\r` and no `\n`.
    await insertFromBlocks("printf 'RAN%s' -BY-CTRL-O-\x0f");

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.controlCharacter"));
    expect(useWorkspace.getState().notices).not.toContain(t("app.notice.notOneLine"));
  });
});

/** `U+000F`, so a failure names the character rather than printing it. */
function codeOf(ch: string): string {
  return `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
}

describe("writeToPane types text and no key", () => {
  it("refuses_text_holding_any_c0_control_del_or_c1_control_and_writes_nothing", async () => {
    focusOnPane();
    await mountPane();
    // Every code point in the class, not a list of the ones known to run a line: zsh's
    // Ctrl-O is accept-line-and-down-history and readline's is operate-and-get-next, ESC
    // starts a key sequence, Tab asks the shell to complete, and the next keymap names
    // another. C1 because a terminal reads U+0080 to U+009F as controls too.
    const controls = [
      ...Array.from({ length: 0x20 }, (_, code) => code),
      0x7f,
      ...Array.from({ length: 0x20 }, (_, i) => 0x80 + i),
    ].map((code) => String.fromCodePoint(code));
    expect(controls.length).toBe(65);

    const answers = controls.map((ch) => [codeOf(ch), writeToPane(PANE, `echo a${ch}b`)]);
    expect(answers).toEqual(
      controls.map((ch) => [
        codeOf(ch),
        // A line break keeps its own answer, because its notice says more than this one.
        ch === "\r" || ch === "\n" ? "notOneLine" : "controlCharacter",
      ]),
    );
    expect(written()).toEqual([]);
  });

  it("writes_ordinary_text_including_letters_beyond_ascii_and_emoji", async () => {
    focusOnPane();
    await mountPane();
    // The class's neighbours on both sides: space, `~`, and U+00A0 just past C1.
    const texts = ["echo café 日本語 ñ", "git commit -m '🙂 ship it'", " ~\u00a0"];
    expect(texts.map((text) => writeToPane(PANE, text))).toEqual(["written", "written", "written"]);
    await waitFor(() => expect(written()).toEqual(texts));
  });
});

/**
 * The five pickers that used to drop `writeToPane`'s answer on the floor.
 *
 * Each hands it a name that holds a line break, which a file system, a shell's completion
 * system and a recorded directory can all produce. The write is refused, which was always
 * true; what these hold is that the refusal is *said*, and that the picker does not close
 * or switch away as though the text had landed.
 */
describe("a picker that is refused says so and stays where it was", () => {
  it("a_completion_holding_a_line_break_writes_nothing_and_says_why", async () => {
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [{ value: "evil\nname", description: null }],
      support: { level: "supported" },
      help_program: null, options: [],
    });
    const subject = { paneId: PANE, line: "cat ", cwd: "/proj" };
    focusOnPane({ completionMenu: subject });
    await mountPane(<CompletionMenu key="menu" subject={subject} />);
    await screen.findByTestId("completion-count");

    fireEvent.keyDown(screen.getByTestId("completion-menu"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
    expect(useWorkspace.getState().completionMenu).toEqual(subject);
  });

  it("a_file_whose_name_holds_a_line_break_is_not_typed_and_says_why", async () => {
    const name = "evil\nname.txt";
    vi.spyOn(api, "fsListDir").mockResolvedValue([
      { name, path: `/proj/${name}`, is_dir: false, hidden: false, ignored: false, symlink: false },
    ]);
    focusOnPane();
    await mountPane(<FileExplorer key="explorer" />);
    const row = (await screen.findByText((_, el) => el?.textContent === name && el.children.length === 0))
      .closest('[role="treeitem"]') as HTMLElement;

    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-insert"));

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
  });

  it("a_directory_whose_name_holds_a_line_break_is_not_jumped_to_and_says_why", async () => {
    vi.spyOn(api, "recentDirectories").mockResolvedValue([
      { path: "/proj/evil\nname", name: "evil\nname", visits: 3, age_hours: 1, missing: false },
    ]);
    focusOnPane({ directoryJumpOpen: true });
    await mountPane(<DirectoryJump key="jump" />);
    // The query is debounced, so the row arrives after the first render.
    await screen.findByTestId("directory-jump-result");

    fireEvent.keyDown(screen.getByTestId("directory-jump-input"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
    expect(useWorkspace.getState().directoryJumpOpen).toBe(true);
  });

  it("a_dropped_path_holding_a_line_break_writes_nothing_and_says_why", async () => {
    // jsdom lays nothing out, so every rectangle is empty and no point is inside a pane.
    // One rectangle for everything is enough: the pane is the only registered target.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0,
      toJSON: () => ({}),
    });
    focusOnPane();
    await mountPane();

    expect(dropFilesAt(["/tmp/evil\nname"], 10, 10)).toBe(true);

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
  });

  // Not the line-break case tasks.md names, because there is no such case: the query is
  // an `<input>`, and an input's value strips every `\r` and `\n` (HTML's value
  // sanitization, which jsdom implements). The first assertion is that fact. The refusal
  // the palette can actually meet is a pane with no shell behind it, and it was dropped
  // the same way: the surface switched and the palette closed over a write that never
  // landed.
  it("a_palette_query_with_no_shell_to_reach_is_not_typed_and_says_why", () => {
    for (const name of ["gitBranches", "gitLog", "pathComplete", "workspaceList"] as const) {
      vi.spyOn(api, name).mockResolvedValue([] as never);
    }
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
    vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
    // `PANE` is focused and no `TerminalPane` holds it, so it has no shell to write to.
    focusOnPane({ surface: "board", paletteOpen: true, layouts: null, connections: [] } as never);
    render(<CommandPalette onNewPane={() => {}} />);
    const input = screen.getByTestId("palette-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "make build\nmake deploy" } });
    expect(input.value).toBe("make buildmake deploy");

    const query = "zzqx-matches-nothing";
    fireEvent.change(input, { target: { value: query } });
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("palette.fill.noShell", { text: query }));
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(useWorkspace.getState().surface).toBe("board");
  });
});

/** The calls the palette makes on opening, answered with nothing. */
function quietPalette(files: api.Completion[] = []) {
  for (const name of ["gitBranches", "gitLog", "workspaceList"] as const) {
    vi.spyOn(api, name).mockResolvedValue([] as never);
  }
  vi.spyOn(api, "pathComplete").mockResolvedValue(files);
  vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
}

/**
 * Pane-writes review round 1, finding 2: the refusal was said and then dismissed.
 *
 * Each picker below chose the right sentence and wrote nothing, and then an outer handler
 * closed it, or switched surface before the write was tried, exactly as it would have
 * after a write that landed. Each input is the review's own, and each starts on Board so a
 * surface switch is something a test can see.
 */
describe("a refused picker stays where it was", () => {
  it("a_palette_block_row_refused_for_a_control_character_leaves_the_palette_open", async () => {
    quietPalette();
    // U+0078 U+000F: a recorded Block ending in zsh's accept-line-and-down-history.
    focusOnPane({
      surface: "board",
      paletteOpen: true,
      layouts: null,
      connections: [],
      blocks: [block("x\x0f")],
    } as never);
    await mountPane(<CommandPalette key="palette" onNewPane={() => {}} />);
    const input = screen.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "x\x0f" } });
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.controlCharacter"));
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(useWorkspace.getState().surface).toBe("board");
  });

  it("a_palette_file_row_refused_for_a_control_character_leaves_the_palette_open", async () => {
    // The palette's second fill, written out apart from the first because it is built in
    // another memo; the same input reaches it as a path from the file index.
    quietPalette([{ path: "x\x0f", is_dir: false, score: 1, positions: [] }]);
    focusOnPane({ surface: "board", paletteOpen: true, layouts: null, connections: [] } as never);
    await mountPane(<CommandPalette key="palette" onNewPane={() => {}} />);
    const input = screen.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "x\x0f" } });
    await screen.findByTestId("palette-result");
    act(() => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.controlCharacter"));
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    expect(useWorkspace.getState().surface).toBe("board");
  });

  it("an_inserted_path_refused_for_a_line_break_leaves_the_explorer_menu_open", async () => {
    // U+002F U+0078 U+000D.
    vi.spyOn(api, "fsListDir").mockResolvedValue([
      { name: "x\r", path: "/x\r", is_dir: false, hidden: false, ignored: false, symlink: false },
    ]);
    focusOnPane();
    await mountPane(<FileExplorer key="explorer" />);
    const row = (
      await screen.findByText((_, el) => el?.textContent === "x\r" && el.children.length === 0)
    ).closest('[role="treeitem"]') as HTMLElement;

    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-insert"));

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
    expect(screen.queryByTestId("explorer-menu")).not.toBeNull();
  });

  it("a_search_result_refused_for_a_control_character_leaves_the_search_open_and_the_surface_alone", async () => {
    vi.spyOn(api, "textSearch").mockImplementation(noTextMatches);
    vi.spyOn(api, "searchAll").mockResolvedValue({
      hits: [{ kind: "block", block: block("x\x0f") }],
      sources: [{ source: "blocks", matches: 1, unavailable: null, partial: null }],
    });
    focusOnPane({ surface: "board", universalSearchOpen: true });
    await mountPane(<UniversalSearch key="search" />);
    const input = screen.getByTestId("universal-search-input");
    fireEvent.change(input, { target: { value: "x" } });
    await screen.findByTestId("universal-search-result");

    fireEvent.keyDown(input, { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.controlCharacter"));
    // Board, not Terminal: the switch came before the write was tried, so a refusal
    // showed an empty prompt as the place the text had gone.
    expect(useWorkspace.getState().surface).toBe("board");
    expect(useWorkspace.getState().universalSearchOpen).toBe(true);
  });
});

/** A completion menu over the mounted pane for `line`, offering `value`, accepted. */
async function acceptCompletion(line: string, value: string) {
  vi.spyOn(api, "shellComplete").mockResolvedValue({
    candidates: [{ value, description: null }],
    support: { level: "supported" },
    help_program: null, options: [],
  });
  const subject = { paneId: PANE, line, cwd: "/proj" };
  act(() => useWorkspace.setState({ completionMenu: subject }));
  const menu = render(<CompletionMenu subject={subject} />);
  await screen.findByTestId("completion-count");
  fireEvent.keyDown(screen.getByTestId("completion-menu"), { key: "Enter" });
  return { subject, menu };
}

/**
 * Pane-writes review round 2, finding 1: no count of DELs is safe, because what a DEL
 * erases is the receiving editor's binding and not the word's.
 *
 * Under `bindkey '^?' backward-kill-word` three DELs for `abc` took `echo` with it, and in
 * zsh's vi command mode a DEL is a cursor move. So the menu writes no DEL at all: a
 * candidate that extends the word types the rest of it, and one that does not types
 * nothing and says so. What the rest does in a real zsh with that binding is
 * `a_completion_suffix_lands_after_the_typed_word_in_a_real_zsh` in
 * `crates/terminal-core/tests/pty_roundtrip.rs`.
 */
describe("a completion never erases", () => {
  it("no_completion_writes_a_del_whatever_line_and_candidate_it_is_given", async () => {
    focusOnPane();
    await mountPane();
    // Every input the two rounds gave, and the two shapes a candidate comes in.
    const cases: [string, string][] = [
      ["echo abc", "X"], // round 2: printable ASCII under a rebound DEL
      ["echo ab", "X"], // round 2: the same line as vi command mode's cursor leaves it
      ["echo \u{1F600}", "X"], // round 1: an emoji, two UTF-16 units
      ["echo ^A", "X"], // round 1: one control character drawn in two cells
      ["git chec", "Checkout"], // fish's case-insensitive match
      ["git chec", "checkout"], // the ordinary case, which extends the word
    ];
    for (const [line, value] of cases) (await acceptCompletion(line, value)).menu.unmount();

    expect(written().filter((bytes) => bytes.includes("\x7f"))).toEqual([]);
    expect(written()).toEqual(["kout"]);
  });

  it("a_completion_that_extends_the_word_types_only_the_rest_of_it", async () => {
    focusOnPane();
    await mountPane();

    await acceptCompletion("git chec", "checkout");

    await waitFor(() => expect(written()).toEqual(["kout"]));
    expect(useWorkspace.getState().completionMenu).toBeNull();
  });

  it("a_completion_that_does_not_extend_the_word_types_nothing_and_says_so", async () => {
    // Round 2's input: U+0065 U+0063 U+0068 U+006F U+0020 U+0061 U+0062 U+0063, completed
    // to U+0058, which a bash completion function may answer with whatever it likes.
    focusOnPane();
    await mountPane();

    const { subject } = await acceptCompletion("echo abc", "X");

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.completionDoesNotExtend"));
    expect(useWorkspace.getState().completionMenu).toEqual(subject);
  });
});

/**
 * `PANE` mounted with its PTY output reachable, and a way to write to it, so a test can turn
 * bracketed paste on and off the only way a program does: `CSI ? 2004 h` and `l` read by
 * xterm out of the output. Each write is waited on until xterm's mode says it was read.
 */
async function mountPaneWithOutput() {
  let feed: ((bytes: Uint8Array) => void) | null = null;
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  focusOnPane();
  await mountPane();
  return async (on: boolean) => {
    act(() => feed!(new TextEncoder().encode(on ? "\x1b[?2004h" : "\x1b[?2004l")));
    await waitFor(() => expect(paneFramesPaste(PANE)).toBe(on));
  };
}

/**
 * Pane-and-file-writes review round 4, finding 1: xterm's paste mode can describe a program
 * that has gone.
 *
 * A nested `zsh -f -i` turns bracketed paste on and is killed with SIGKILL, so it never turns
 * it off; bash 3.2 gets its prompt back, has no bracketed paste at all, and xterm still says
 * the mode is on. A fill of `dd` framed on that reading reached bash's vi-mode Readline as
 * U+001B, which left insert mode, and the `dd` after it deleted the line. No terminal-side
 * signal says which editor will read the bytes, so a fill sends the validated text and
 * nothing else: no frame, no ESC, no Return, whatever the mode reports. What bash does with
 * those bytes on that transition is
 * `a_fill_after_a_killed_nested_zsh_arrives_as_typed_text_in_bash_3_2_vi_mode` in
 * `crates/terminal-core/tests/pty_roundtrip.rs`.
 */
describe("a fill sends exactly the validated text", () => {
  it("a_fill_sends_exactly_the_validated_text_and_no_esc_whatever_xterms_paste_mode_reports", async () => {
    const bracketedPaste = await mountPaneWithOutput();

    // Off, as in bash 3.2 from the start.
    expect(writeToPane(PANE, "dd")).toBe("written");
    // On, read out of the output exactly as round 4's nested zsh left it, with no `l` after.
    await bracketedPaste(true);
    expect(writeToPane(PANE, "dd")).toBe("written");
    // Off again, as zsh turns it while a command runs.
    await bracketedPaste(false);
    expect(writeToPane(PANE, "dd")).toBe("written");

    expect(written()).toEqual(["dd", "dd", "dd"]);
    expect(written().join("")).not.toContain("\x1b");
  });

  it("a_completion_suffix_sends_exactly_the_validated_text_and_no_esc_whatever_xterms_paste_mode_reports", async () => {
    const bracketedPaste = await mountPaneWithOutput();
    await bracketedPaste(true);

    // Round 3's two inputs: U+0061 U+0062 U+0063 U+006B U+006B U+0058 and U+0061 U+0062
    // U+0063 U+006B, each completing the U+0061 U+0062 U+0063 of `echo abc`. What a person's
    // own binding of `k` then does with them is their configuration, as if typed:
    // `a_fill_typed_under_the_persons_own_backward_kill_word_binding_erases_as_that_binding_says_in_a_real_zsh`.
    for (const value of ["abckkX", "abck"]) (await acceptCompletion("echo abc", value)).menu.unmount();

    expect(written()).toEqual(["kkX", "k"]);
  });

  it("a_fill_holding_an_escape_is_refused_whatever_xterms_paste_mode_reports", async () => {
    const bracketedPaste = await mountPaneWithOutput();
    await bracketedPaste(true);

    // U+001B is the key round 4's frame turned into: in vi insert mode it leaves insert mode,
    // and what follows is read as commands. U+009B is the one-character form of `ESC [`.
    expect(writeToPane(PANE, "abc\x1bdd")).toBe("controlCharacter");
    expect(writeToPane(PANE, "abc\x1b[201~k")).toBe("controlCharacter");
    expect(writeToPane(PANE, "abc\u009b201~k")).toBe("controlCharacter");

    expect(written()).toEqual([]);
  });
});

/**
 * Pane-writes review round 1, finding 3: the erase reached past the word.
 *
 * The count was UTF-16 units and a line editor deletes a character per DEL, so the two
 * units of one emoji took the space before it too. What that does to a real zsh is
 * `two_erases_for_one_emoji_reach_the_space_before_it_in_a_real_zsh` in
 * `crates/terminal-core/tests/pty_roundtrip.rs`, on this same line. Since round 2 neither
 * line is erased at all; these hold that each still types nothing and says why.
 */
describe("a completion that cannot be sent exactly is refused whole, with no bytes sent", () => {
  it("a_completion_replacing_a_word_after_an_emoji_types_nothing_and_says_why", async () => {
    // U+0065 U+0063 U+0068 U+006F U+0020 U+1F600, completed to U+0058, which a bash
    // completion function may answer with whatever it likes.
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [{ value: "X", description: null }],
      support: { level: "supported" },
      help_program: null, options: [],
    });
    const subject = { paneId: PANE, line: "echo \u{1F600}", cwd: "/proj" };
    focusOnPane({ completionMenu: subject });
    await mountPane(<CompletionMenu key="menu" subject={subject} />);
    await screen.findByTestId("completion-count");

    fireEvent.keyDown(screen.getByTestId("completion-menu"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.completionDoesNotExtend"));
    expect(useWorkspace.getState().completionMenu).toEqual(subject);
  });

  it("a_completion_replacing_a_word_drawn_for_a_control_character_types_nothing_and_says_why", async () => {
    // The line as the screen shows it after `echo `, Ctrl-V, Ctrl-A: U+005E U+0041 in two
    // cells, for one U+0001 in the line. Printable ASCII, and still not the line's text.
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [{ value: "X", description: null }],
      support: { level: "supported" },
      help_program: null, options: [],
    });
    const subject = { paneId: PANE, line: "echo ^A", cwd: "/proj" };
    focusOnPane({ completionMenu: subject });
    await mountPane(<CompletionMenu key="menu" subject={subject} />);
    await screen.findByTestId("completion-count");

    fireEvent.keyDown(screen.getByTestId("completion-menu"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.completionDoesNotExtend"));
    expect(useWorkspace.getState().completionMenu).toEqual(subject);
  });
});

/**
 * Pane-writes review round 1, finding 4: a fill that landed where nobody could read it.
 *
 * These pickers open on any surface, and they closed over a successful write without
 * showing the pane it went to, so the line sat at a prompt behind Board until somebody
 * went looking. Paste History opens the same way and was not named in the finding; it is
 * held to the same claim here.
 */
describe("a picker opened over another surface shows the pane it filled", () => {
  it("a_history_command_filled_from_another_surface_shows_the_pane_it_landed_in", async () => {
    vi.spyOn(api, "commandHistory").mockResolvedValue([
      { command: "pwd", uses: 1, age_hours: 1, failed_last_time: false },
    ]);
    focusOnPane({ surface: "board", commandHistoryOpen: true });
    await mountPane(<CommandHistory key="history" />);
    await screen.findByTestId("command-history-result");

    fireEvent.keyDown(screen.getByTestId("command-history-input"), { key: "Enter" });

    await waitFor(() => expect(written()).toEqual(["pwd"]));
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().commandHistoryOpen).toBe(false);
  });

  it("a_saved_command_filled_from_another_surface_shows_the_pane_it_landed_in", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([
      { id: "cmd_pwd", name: "where am I", template: "pwd", description: null, uses: 0, parameters: [], extension: null },
    ]);
    vi.spyOn(api, "savedCommandRender").mockResolvedValue("pwd");
    focusOnPane({ surface: "board", savedCommandsOpen: true });
    await mountPane(<SavedCommands key="saved" />);
    await screen.findByTestId("saved-commands-result");

    fireEvent.keyDown(screen.getByTestId("saved-commands-input"), { key: "Enter" });

    await waitFor(() => expect(written()).toEqual(["pwd"]));
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().savedCommandsOpen).toBe(false);
  });

  it("a_directory_jumped_to_from_another_surface_shows_the_pane_it_landed_in", async () => {
    vi.spyOn(api, "recentDirectories").mockResolvedValue([
      { path: "/tmp", name: "tmp", visits: 3, age_hours: 1, missing: false },
    ]);
    focusOnPane({ surface: "board", directoryJumpOpen: true });
    await mountPane(<DirectoryJump key="jump" />);
    await screen.findByTestId("directory-jump-result");

    fireEvent.keyDown(screen.getByTestId("directory-jump-input"), { key: "Enter" });

    await waitFor(() => expect(written()).toEqual(["cd /tmp"]));
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().directoryJumpOpen).toBe(false);
  });

  it("a_recalled_paste_from_another_surface_shows_the_pane_it_landed_in", async () => {
    recordPaste("pwd");
    focusOnPane({ surface: "board", pasteHistoryOpen: true });
    await mountPane(<PasteHistory key="paste" />);
    await screen.findByTestId("paste-history-result");

    fireEvent.keyDown(screen.getByTestId("paste-history-input"), { key: "Enter" });

    await waitFor(() => expect(written()).toEqual(["pwd"]));
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().pasteHistoryOpen).toBe(false);
  });
});

/**
 * Pane-writes review round 1, finding 1: Paste History reached the PTY without the text
 * test every other picker passes.
 *
 * One line by `pasteNeedsConfirmation`'s count, because only a trailing U+000A is
 * stripped and only U+000A is counted, with bracketed paste off: the U+000D at the end is
 * a Return. `a_recalled_paste_ending_in_a_carriage_return_runs_in_a_real_zsh` in
 * `crates/terminal-core/tests/pty_roundtrip.rs` runs this text in a real zsh.
 */
describe("a recalled paste is held to the picker's rule", () => {
  it("a_recalled_paste_holding_a_carriage_return_types_nothing_says_why_and_stays_open", async () => {
    recordPaste("printf 'RAN%s' -FROM-HISTORY-\r");
    focusOnPane({ pasteHistoryOpen: true });
    await mountPane(<PasteHistory key="paste" />);
    await screen.findByTestId("paste-history-result");

    fireEvent.keyDown(screen.getByTestId("paste-history-input"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.notOneLine"));
    expect(useWorkspace.getState().pasteHistoryOpen).toBe(true);
  });
});

/**
 * Pane-writes review round 2, finding 2: a recall into a pane whose supervisor is lost was
 * reported as landed.
 *
 * The paste helper asked whether the pane had a session id, which a lost supervisor keeps,
 * rather than whether the window can still reach it, so it answered `sent`; xterm then
 * handed the text to a write that had nowhere to go, and the picker closed and switched to
 * Terminal over nothing.
 */
describe("a recalled paste that cannot be delivered says so", () => {
  it("a_recalled_paste_into_a_pane_whose_supervisor_is_lost_stays_open_on_its_surface_and_says_nothing_was_sent", async () => {
    const listeners = new Map<string, (payload: unknown) => void>();
    vi.spyOn(api, "on").mockImplementation((event, handler) => {
      listeners.set(event, handler as (payload: unknown) => void);
      return Promise.resolve(() => {});
    });
    // The review's input: U+0070 U+0077 U+0064, recalled from Board.
    recordPaste("pwd");
    focusOnPane({ surface: "board", pasteHistoryOpen: true });
    await mountPane(<PasteHistory key="paste" />);
    await waitFor(() => expect(listeners.has("pane://supervisor-lost")).toBe(true));
    const reason = "The supervisor stopped answering.";
    act(() => listeners.get("pane://supervisor-lost")!({ pane_id: BACKEND_PANE, reason }));
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBe(reason));
    await screen.findByTestId("paste-history-result");

    fireEvent.keyDown(screen.getByTestId("paste-history-input"), { key: "Enter" });

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().notices).toContain(t("app.notice.noShellForText"));
    expect(useWorkspace.getState().pasteHistoryOpen).toBe(true);
    expect(useWorkspace.getState().surface).toBe("board");
  });
});

/**
 * T101: the Ledger's "fill" is offered exactly when the pane would take the text.
 *
 * Its own copy of the rule knew the line-break half and not the control-character half,
 * so a row holding U+000F was offered and then refused with a notice.
 */
describe("one rule for what a pane takes", () => {
  it("a_ledger_row_whose_intent_the_pane_would_refuse_offers_no_fill", async () => {
    const run = (id: string, intent: string, seq: number): api.SealedRun => ({
      id,
      parent_id: null,
      actor: { kind: "human" },
      intent,
      cwd: "/proj",
      repo_root: "/proj",
      worktree: null,
      branch: "main",
      started_at: "2026-01-01T00:00:00Z",
      ended_at: "2026-01-01T00:00:01Z",
      exit_code: 0,
      outcome: "ok",
      gate: "ungated",
      thread_id: null,
      block_id: null,
      cost_json: null,
      task_id: null,
      spec_hash: null, role_id: null, role_name: null,
      seq,
      prev_hash: "0".repeat(64),
      hash: String(seq).repeat(64),
    });
    vi.spyOn(api, "ledgerRecent").mockResolvedValue([
      run("typeable", "git status", 1),
      run("return", "x\r", 2),
      run("ctrl-o", "x\x0f", 3),
    ]);
    focusOnPane();
    let container!: HTMLElement;
    await act(async () => {
      container = render(<LedgerSurface />).container;
    });
    const offered = [...container.querySelectorAll<HTMLElement>("tbody tr")].map((row) =>
      row.hasAttribute("tabindex"),
    );
    // In the order the host sent them; only the first is a control.
    expect(offered).toEqual([true, false, false]);
  });
});

/** Every non-test source file under `ui/src`. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("writeToPane's answer", () => {
  it("no_caller_of_write_to_pane_discards_its_answer", () => {
    // A refusal nobody reads is a picker that closes over nothing and says nothing. Read
    // from the syntax tree rather than by pattern, so a call split across lines or wrapped
    // in `void` is found the same as one on a line of its own.
    const src = join(__dirname, "..");
    const discarded: string[] = [];
    for (const file of sources(src)) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("writeToPane(")) continue;
      const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "writeToPane" &&
          (ts.isExpressionStatement(node.parent) || ts.isVoidExpression(node.parent))
        ) {
          const { line } = tree.getLineAndCharacterOfPosition(node.getStart());
          discarded.push(`${relative(src, file)}:${line + 1}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(tree);
    }
    expect(discarded).toEqual([]);
  });
});
