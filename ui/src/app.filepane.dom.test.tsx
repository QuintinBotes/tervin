/**
 * @vitest-environment jsdom
 *
 * A file in a split beside a terminal (#1029), in the whole application.
 *
 * The files are real files in a folder of this test's own, and the write below refuses what the
 * host's refuses. What the host does with what this window tells it is `window_files.rs`,
 * `quit.rs` and `ctl.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import App, { requestCloseTabs, runAction } from "./App";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { BASES, DRAFTS } from "./components/drafts";
import { pasteIntoPane, sendToWindow, serialisePane, submitToPane, writeToPane } from "./components/TerminalPane";
import * as api from "./lib/api";
import { joinBroadcast } from "./lib/broadcasttabs";
import { openFileInSplit } from "./lib/filepane";
import { fromWorkspace, parseLayout } from "./lib/layouts";
import { listPanes } from "./lib/panes";
import { buildSnapshot, parseSnapshot, SESSION_VERSION } from "./lib/session";
import { useWorkspace } from "./lib/store";
import { t } from "./lib/strings";
import { pinned } from "./lib/templates";

let dir: string;
let parcel: ArrayBuffer | null;
let saved: string | null;
/** The shell's side of the first terminal. */
let say: (bytes: Uint8Array) => void;
const heard = new Map<string, Set<(payload: never) => void>>();
const store = () => useWorkspace.getState();
const notices = () => store().notices.map((n) => (typeof n === "string" ? n : JSON.stringify(n))).join("\n");

const refusal = (code: string, message: string) => Object.assign(new Error(message), { code, message });

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  heard.clear();
  parcel = null;
  saved = null;
  dir = realpathSync(mkdtempSync(join(tmpdir(), "tervin-file-pane-")));
  let shells = 0;
  vi.spyOn(api, "environment").mockResolvedValue({
    project_root: dir,
    home: "/home/me",
    notices: [],
    aliases: [],
    shell: "zsh",
  } as unknown as api.ShellEnvironment);
  vi.spyOn(api, "on").mockImplementation(async (event, handler) => {
    const on = heard.get(event) ?? new Set();
    heard.set(event, on);
    on.add(handler as (payload: never) => void);
    return () => void on.delete(handler as (payload: never) => void);
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, out) => {
    if (shells === 0) say = out;
    return { pane_id: `backend_${++shells}`, shell: "zsh", integration_installed: true, integration_note: null };
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "windowFiles").mockResolvedValue(undefined);
  vi.spyOn(api, "workspaceLoad").mockImplementation(async () => saved);
  vi.spyOn(api, "fsReadText").mockImplementation(async (path) => {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch {
      throw refusal("no_such_path", `${path} does not exist.`);
    }
    return { path, bytes: text.length, text, not_writable: null };
  });
  vi.spyOn(api, "fsWriteText").mockImplementation(async (path, expected, text) => {
    if (readFileSync(path, "utf8") !== expected) throw refusal("changed_on_disk", "It has changed on disk.");
    writeFileSync(path, text);
    return { path, bytes: text.length };
  });
  vi.spyOn(api, "fsWatchOpen").mockImplementation(async (path) => ({
    path,
    watching: true,
    not_watching: null,
    state: "as_opened",
  }));
  vi.spyOn(api, "fsWatchClose").mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  DRAFTS.clear();
  BASES.clear();
  useWorkspace.setState({ markdownFile: null, openFiles: [], recentlyClosed: [], broadcast: null });
  rmSync(dir, { recursive: true, force: true });
});

/** The window with one terminal, and a file of the project. */
async function open(name = "a.rs", text = "one\n") {
  const path = join(dir, name);
  writeFileSync(path, text);
  const view = await mountApp();
  await waitFor(() => expect(store().environment?.project_root).toBe(dir));
  await waitFor(() => expect(Object.values(store().panes).some((pane) => pane.backendId)).toBe(true));
  return { path, view, terminal: store().tabs[0]!.activePaneId! };
}

const filePanes = () => Object.values(store().panes).filter((pane) => pane.content);
const front = () => store().tabs.find((tab) => tab.id === store().activeTabId)!;
const paneBox = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"]`)!;

/** The file beside the terminal, with its editor running. */
async function split(path: string) {
  act(() => openFileInSplit(path));
  const id = front().activePaneId!;
  return { id, editor: await editorIn(id) };
}

const editorIn = (id: string) =>
  waitFor(() => {
    const host = paneBox(id)?.querySelector<HTMLElement>("[data-testid=file-editor]");
    const view = host && EditorView.findFromDOM(host);
    if (!view) throw new Error("no editor yet");
    return view;
  });

const type = (view: EditorView, text: string) =>
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));

/** ⌘ and a key, where the keyboard is. */
const chord = (key: string, mods: { shift?: boolean } = {}) =>
  pressKey(document.activeElement ?? document.body, key, { meta: true, ...mods });

describe("opening one", () => {
  it("the_panel_hands_its_file_and_the_unsaved_edit_to_a_pane_beside_the_terminal", async () => {
    const { path, terminal } = await open();
    act(() => store().setMarkdownFile(path));
    const panel = await screen.findByTestId("markdown-view");
    await waitFor(() => expect(within(panel).getByTestId("file-editor").querySelector(".cm-content")).toBeTruthy());
    type(EditorView.findFromDOM(within(panel).getByTestId("file-editor"))!, "mine\n");
    fireEvent.click(within(panel).getByTestId("file-split"));

    expect(screen.queryByTestId("markdown-view")).toBeNull();
    expect(listPanes(front().root!)).toEqual([terminal, front().activePaneId]);
    const editor = await editorIn(front().activePaneId!);
    expect(editor.state.doc.toString()).toBe("mine\n");
    expect(screen.getByTestId("file-pane-unsaved")).toBeTruthy();
    // The terminal is the one it was, and no second shell was started for the file.
    expect(api.ptySpawn).toHaveBeenCalledOnce();
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("the_palette_opens_a_match_beside_the_terminal_and_writes_nothing_to_it", async () => {
    const { path } = await open("wanted.rs");
    vi.spyOn(api, "pathComplete").mockResolvedValue([
      { path: "wanted.rs", is_dir: false, score: 1, indices: [] } as unknown as api.Completion,
    ]);
    act(() => store().setPalette(true));
    fireEvent.change(await screen.findByTestId("palette-input"), { target: { value: "wanted.rs" } });
    const row = await screen.findByText(t("palette.openInSplit", { path: "wanted.rs" }));
    fireEvent.mouseEnter(row.closest("[data-testid=palette-result]")!);
    fireEvent.click(row.closest("[data-testid=palette-result]")!);
    await waitFor(() => expect(store().paletteOpen).toBe(false));
    expect(filePanes().map((pane) => pane.content)).toEqual([{ kind: "file", path }]);
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_link_to_a_file_in_a_terminal_offers_it_beside_what_a_press_does", async () => {
    const { path, terminal } = await open("linked.rs", "one\ntwo\nthree\n");
    act(() => say(new TextEncoder().encode(`${path}:3`)));
    await waitFor(() => expect(serialisePane(terminal)).toContain("linked.rs:3"));
    act(() => void runAction("terminal.selectAll", terminal));
    fireEvent.contextMenu(paneBox(terminal).querySelector(".terminal-surface")!);
    expect(screen.getByText(t("pane.link.openInEditor"))).toBeTruthy();
    fireEvent.click(screen.getByText(t("viewer.split")));
    const [pane] = filePanes();
    expect(pane!.content).toEqual({ kind: "file", path });
    const editor = await editorIn(pane!.id);
    expect(editor.state.doc.lineAt(editor.state.selection.main.head).number).toBe(3);
  });

  it("takes_the_keyboard_from_the_terminal_so_no_key_goes_on_to_it", async () => {
    const { path, terminal } = await open();
    const { id, editor } = await split(path);
    await waitFor(() => expect(document.activeElement).toBe(editor.contentDOM));
    // And back, and again to the file by the chord that moves between panes.
    act(() => store().setActivePane(terminal));
    expect(paneBox(terminal).contains(document.activeElement)).toBe(true);
    act(() => store().setActivePane(id));
    expect(document.activeElement).toBe(editor.contentDOM);
  });

  it("a_file_that_is_not_there_says_so_and_holds_the_keyboard_all_the_same", async () => {
    await open();
    act(() => openFileInSplit(join(dir, "gone.rs")));
    expect((await screen.findByTestId("markdown-refusal")).textContent).toContain("gone.rs does not exist");
    expect(paneBox(front().activePaneId!).contains(document.activeElement)).toBe(true);
  });

  it("a_file_outside_the_project_opens_no_other_project_to_be_read", async () => {
    await open();
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(null);
    act(() => openFileInSplit("/another/project/README.md"));
    expect(filePanes()[0]!.cwd).toBe(dir);
    expect(follow).not.toHaveBeenCalledWith("/another/project");
  });

  it("opens_in_a_tab_of_its_own_where_tmux_arranges_the_one_in_front", async () => {
    const { path } = await open();
    act(() => useWorkspace.setState((s) => ({ tabs: s.tabs.map((tab) => ({ ...tab, tmuxCc: { connectionId: "c", window: "@1" } })) })));
    act(() => openFileInSplit(path));
    expect(store().tabs).toHaveLength(2);
    expect(listPanes(front().root!)).toEqual([filePanes()[0]!.id]);
  });
});

describe("a pane without a shell", () => {
  it("is_sent_nothing_by_any_route_that_writes_to_a_pane", async () => {
    const { path } = await open();
    const { id } = await split(path);
    expect(writeToPane(id, "ls")).not.toBe("written");
    expect(submitToPane(id, "ls\r")).toBe(false);
    pasteIntoPane(id, "ls");
    expect(runAction("terminal.sendText", id, "ls\\r")).toBe(true);
    expect(notices()).toContain(t("filePane.notTerminal"));
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("is_left_out_of_a_broadcast_by_name_and_cannot_be_added_to_one", async () => {
    const { path, terminal } = await open();
    const { id } = await split(path);
    act(() => store().toggleBroadcast());
    expect(store().broadcast).toBeNull();
    expect(notices()).toContain("1 pane showing a file was left out: “a.rs”");
    act(() => {
      store().setActivePane(terminal);
      store().addPane({ id: "second", title: "Shell", cwd: dir, threadId: null, exited: false, exitCode: null, bell: false });
    });
    act(() => store().toggleBroadcast());
    expect(store().broadcast?.paneIds.sort()).toEqual([terminal, "second"].sort());
    act(() => {
      store().addToBroadcast(id);
      joinBroadcast(useWorkspace, [id]);
    });
    expect(store().broadcast?.paneIds).not.toContain(id);
  });

  it("a_broadcast_does_not_send_the_person_to_a_row_the_palette_has_not_got", async () => {
    const { path } = await open();
    act(() =>
      store().addPane({ id: "second", title: "Shell", cwd: dir, threadId: null, exited: false, exitCode: null, bell: false }),
    );
    await split(path);
    act(() => store().toggleBroadcast());
    expect(store().broadcast?.leftOut).toBe(
      `What you type in this pane reaches only it. ${t("broadcast.leftOut.files", { n: 1, names: "“a.rs”" })}`,
    );
  });

  it("is_what_a_chord_acts_on_once_the_keyboard_came_without_a_press", async () => {
    const { path, terminal } = await open();
    const { id, editor } = await split(path);
    act(() => store().setActivePane(terminal));
    act(() => editor.contentDOM.focus());
    expect(front().activePaneId).toBe(id);
    chord("w");
    expect(Object.keys(store().panes)).toEqual([terminal]);
  });

  it("a_broadcast_is_not_started_from_it_either", async () => {
    const { path, terminal } = await open();
    await split(path);
    act(() => joinBroadcast(useWorkspace, [terminal]));
    expect(store().broadcast).toBeNull();
  });

  it("says_so_for_what_only_a_terminal_can_do_and_finds_in_its_own_text", async () => {
    const { path } = await open();
    const { id, editor } = await split(path);
    for (const action of ["terminal.clear", "terminal.hints", "scrollback.vi", "block.next", "bookmark.prev", "completion.open"]) {
      act(() => useWorkspace.setState({ notices: [] }));
      act(() => void runAction(action, id));
      expect(notices(), action).toContain(t("filePane.notTerminal"));
    }
    await waitFor(() => expect(document.activeElement).toBe(editor.contentDOM));
    chord("f");
    expect(store().searchOpen).toBe(false);
    expect(paneBox(id).querySelector(".cm-search")).toBeTruthy();
  });

  it("closes_with_the_chord_and_with_no_question_beside_an_idle_terminal", async () => {
    const { path, terminal } = await open();
    await split(path);
    chord("w");
    expect(store().pendingClose).toBeNull();
    expect(listPanes(front().root!)).toEqual([terminal]);
    expect(api.fsWatchClose).toHaveBeenCalledWith(path);
  });
});

describe("text that is not saved", () => {
  it("is_kept_and_said_when_its_pane_closes_and_is_back_when_the_pane_is", async () => {
    const { path } = await open();
    const { editor } = await split(path);
    type(editor, "mine\n");
    chord("w");
    expect(filePanes()).toEqual([]);
    expect(notices()).toContain(t("filePane.kept", { path }));

    chord("t", { shift: true });
    const [back] = filePanes();
    expect(back!.content).toEqual({ kind: "file", path });
    expect((await editorIn(back!.id)).state.doc.toString()).toBe("mine\n");
  });

  it("comes_back_with_the_layout_when_a_close_or_a_split_is_undone_and_redone", async () => {
    const { path } = await open();
    const { editor } = await split(path);
    type(editor, "mine\n");
    act(() => void runAction("pane.undo", null));
    expect(filePanes()).toEqual([]);
    act(() => void runAction("pane.redo", null));
    const [again] = filePanes();
    expect((await editorIn(again!.id)).state.doc.toString()).toBe("mine\n");
    act(() => requestCloseTabs([front().id]));
    act(() => void runAction("pane.undo", null));
    expect((await editorIn(filePanes()[0]!.id)).state.doc.toString()).toBe("mine\n");
    // The terminal is a new shell each time; the file never was one.
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalledTimes(2));
  });

  it("is_named_to_the_host_while_it_is_unsaved_and_not_after", async () => {
    const { path } = await open();
    const { id, editor } = await split(path);
    const pane = { id, path, cwd: dir };
    await waitFor(() => expect(api.windowFiles).toHaveBeenLastCalledWith([pane], []));
    type(editor, "mine\n");
    expect(api.windowFiles).toHaveBeenLastCalledWith([pane], [path]);
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("mine\n"));
    await waitFor(() => expect(api.windowFiles).toHaveBeenLastCalledWith([pane], []));
  });

  it("is_told_to_the_host_to_be_none_when_the_page_starts_for_a_reload_leaves_the_old_list", async () => {
    await open();
    expect(vi.mocked(api.windowFiles).mock.calls[0]).toEqual([[], []]);
  });

  it("is_told_to_the_host_in_the_turn_it_is_typed_and_again_after_a_failure", async () => {
    const { path } = await open();
    const { editor } = await split(path);
    vi.mocked(api.windowFiles).mockClear().mockRejectedValueOnce(new Error("not now"));
    act(() => {
      editor.dispatch({ changes: { from: 0, insert: "x" } });
      // Before anything is drawn again.
      expect(vi.mocked(api.windowFiles).mock.lastCall?.[1]).toEqual([path]);
    });
    await waitFor(() => expect(api.windowFiles).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(vi.mocked(api.windowFiles).mock.lastCall?.[1]).toEqual([path]);
  });

  it("a_refused_save_does_not_forget_what_the_edit_began_on", async () => {
    const { path } = await open();
    const { editor } = await split(path);
    type(editor, "mine\n");
    vi.mocked(api.fsWriteText).mockRejectedValueOnce(refusal("too_large", "It is too large."));
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(notices()).toContain("It is too large."));
    chord("w");
    writeFileSync(path, "theirs\n");
    await split(path);
    expect(await screen.findByTestId("file-keep-mine")).toBeTruthy();
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(api.fsWriteText).toHaveBeenCalledTimes(2));
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
  });

  it("open_under_two_names_is_still_watched_when_one_of_them_closes", async () => {
    const { path } = await open();
    const link = join(dir, "link.rs");
    writeFileSync(link, "one\n");
    vi.mocked(api.fsWatchOpen).mockImplementation(async () => ({
      path,
      watching: true,
      not_watching: null,
      state: "as_opened",
    }));
    const one = await split(path);
    const two = await split(link);
    await waitFor(() => expect(api.fsWatchOpen).toHaveBeenCalledTimes(2));
    act(() => store().removePane(two.id));
    expect(api.fsWatchClose).not.toHaveBeenCalled();
    act(() => store().removePane(one.id));
    expect(api.fsWatchClose).toHaveBeenCalledOnce();
  });

  it("is_one_text_in_two_panes_and_saving_either_overwrites_nothing", async () => {
    const { path } = await open();
    const one = await split(path);
    const two = await split(path);
    type(one.editor, "mine\n");
    expect(two.editor.state.doc.toString()).toBe("mine\n");
    type(two.editor, "mine too\n");
    expect(one.editor.state.doc.toString()).toBe("mine too\n");
    fireEvent.click(within(paneBox(one.id)).getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("mine too\n"));
    type(two.editor, "again\n");
    fireEvent.click(within(paneBox(two.id)).getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("again\n"));
    expect(screen.queryByTestId("file-conflict")).toBeNull();
    // One watch for the two, which goes with the last.
    expect(api.fsWatchOpen).toHaveBeenCalledOnce();
    act(() => store().removePane(two.id));
    expect(api.fsWatchClose).not.toHaveBeenCalled();
  });

  it("is_not_written_over_a_file_that_changed_while_the_pane_was_closed", async () => {
    const { path } = await open();
    const { editor } = await split(path);
    type(editor, "mine\n");
    chord("w");
    writeFileSync(path, "theirs\n");
    const again = await split(path);
    expect(again.editor.state.doc.toString()).toBe("mine\n");
    expect(await screen.findByTestId("file-keep-mine")).toBeTruthy();
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(api.fsWriteText).toHaveBeenCalled());
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
    expect(DRAFTS.get(path)).toBe("mine\n");
  });
});

describe("moving it", () => {
  it("floats_docks_zooms_duplicates_and_goes_to_a_tab_as_the_same_file", async () => {
    const { path } = await open();
    const { id, editor } = await split(path);
    type(editor, "mine\n");
    for (const action of ["pane.float", "pane.float", "pane.dock.right", "pane.dock.right", "pane.zoom", "pane.zoom", "pane.detach"]) {
      act(() => void runAction(action, id));
      expect(store().panes[id]?.content, action).toEqual({ kind: "file", path });
      expect((await editorIn(id)).state.doc.toString(), action).toBe("mine\n");
    }
    act(() => void runAction("pane.duplicate", id));
    expect(filePanes()).toHaveLength(2);
    expect(api.ptySpawn).toHaveBeenCalledOnce();
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  const move = () => {
    vi.spyOn(api, "paneMoveWindows").mockResolvedValue([]);
    vi.spyOn(api, "paneMoveListening").mockResolvedValue(false);
    vi.spyOn(api, "paneMoveBegin").mockResolvedValue({ id: 7, window: "main-2" });
    vi.spyOn(api, "paneMoveSend").mockImplementation(async (_id, sent) => {
      parcel = sent.slice().buffer;
    });
    vi.spyOn(api, "paneMoveGiveUp").mockResolvedValue(undefined);
    vi.spyOn(api, "paneMoveEmptied").mockResolvedValue(undefined);
    vi.spyOn(api, "paneMoveParcel").mockImplementation(async () => parcel!);
    vi.spyOn(api, "paneMoveTake").mockResolvedValue([]);
  };
  /** The other window, with nothing of the first left on the page. */
  const otherWindow = async () => {
    cleanup();
    heard.clear();
    resetWorkspace();
    DRAFTS.clear();
    BASES.clear();
    vi.mocked(api.paneMoveListening).mockClear().mockResolvedValue(true);
    render(<App />);
    await waitFor(() => expect(api.paneMoveListening).toHaveBeenCalled());
  };
  const arrive = () => act(() => heard.get("pane-move://arriving")?.forEach((on) => on(7 as never)));

  it("another_window_takes_it_with_its_unsaved_text_and_this_one_lets_go_of_both", async () => {
    move();
    const { path } = await open();
    const { id, editor } = await split(path);
    type(editor, "mine\n");
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(api.paneMoveBegin).toHaveBeenCalledWith([], "main-2");
    expect(store().panes[id]).toBeUndefined();
    expect(DRAFTS.has(path)).toBe(false);
    expect(notices()).not.toContain(t("filePane.kept", { path }));

    await otherWindow();
    arrive();
    expect((await editorIn(id)).state.doc.toString()).toBe("mine\n");
    expect(api.paneMoveTake).toHaveBeenCalledWith(7, []);
    // What the edit began on came too, so its save is not taken for another's change.
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("mine\n"));
  });

  it("a_window_with_its_own_unsaved_text_of_the_file_does_not_take_it", async () => {
    move();
    const { path } = await open();
    const { id, editor } = await split(path);
    type(editor, "mine\n");
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    await otherWindow();
    DRAFTS.set(path, "its own\n");
    arrive();
    await waitFor(() =>
      expect(api.paneMoveGiveUp).toHaveBeenCalledWith(7, t("windowMove.fileEditedThere", { path })),
    );
    expect(DRAFTS.get(path)).toBe("its own\n");
    expect(filePanes()).toEqual([]);
  });

  it("what_was_typed_where_it_arrived_is_kept_when_the_move_fails", async () => {
    move();
    const { path } = await open();
    const { id, editor } = await split(path);
    type(editor, "mine\n");
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    await otherWindow();
    let fail!: (why: Error) => void;
    vi.mocked(api.paneMoveTake).mockReturnValue(new Promise((_, reject) => (fail = reject)));
    arrive();
    type(await editorIn(id), "mine and more\n");
    await act(async () => fail(new Error("The move is over.")));
    await waitFor(() => expect(filePanes()).toEqual([]));
    expect(DRAFTS.get(path)).toBe("mine and more\n");
    expect(notices()).toContain(t("windowMove.typedSince", { path }));
  });

  it("a_window_that_still_holds_unsaved_text_is_not_closed_behind_its_last_tab", async () => {
    move();
    const { path, terminal } = await open();
    const { id } = await split(path);
    act(() => store().removePane(terminal));
    act(() => void DRAFTS.set(join(dir, "other.rs"), "unsaved\n"));
    await act(() => sendToWindow([{ paneId: id }], "main-2"));
    expect(store().tabs).toEqual([]);
    expect(api.paneMoveEmptied).not.toHaveBeenCalled();
  });
});

describe("over a restart", () => {
  it("is_kept_by_its_path_and_never_by_its_text", async () => {
    const { path, view, terminal } = await open();
    const { editor } = await split(path);
    type(editor, "SECRET-TEXT\n");
    act(() => store().renamePane(front().activePaneId!, "notes"));
    const snapshot = JSON.stringify(buildSnapshot(store(), "2026-12-28T00:00:00Z"));
    expect(snapshot).not.toContain("SECRET-TEXT");
    expect(JSON.parse(snapshot).version).toBe(SESSION_VERSION);

    view.unmount();
    DRAFTS.clear();
    resetWorkspace();
    saved = snapshot;
    await mountApp();
    await waitFor(() => expect(filePanes()).toHaveLength(1));
    const [pane] = filePanes();
    expect(pane).toMatchObject({ content: { kind: "file", path }, name: "notes", title: "a.rs", cwd: dir });
    expect(pane!.id).not.toBe(terminal);
    expect((await editorIn(pane!.id)).state.doc.toString()).toBe("one\n");
  });

  it("a_kind_this_build_does_not_know_and_a_session_from_before_there_were_kinds_are_terminals", () => {
    const text = (content: unknown) =>
      JSON.stringify({
        version: SESSION_VERSION,
        savedAt: "",
        activeTabIndex: 0,
        tabs: [{ title: "Shell", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
        panes: [{ id: "p", title: "Shell", cwd: "/w", ...(content === undefined ? {} : { content }) }],
      });
    for (const content of [undefined, null, "file", { kind: "page", url: "x" }, { kind: "file" }, { kind: "file", path: "relative" }]) {
      expect(parseSnapshot(text(content))!.panes[0]).toEqual({ id: "p", title: "Shell", cwd: "/w" });
    }
    expect(parseSnapshot(text({ kind: "file", path: "/w/a.rs" }))!.panes[0]!.content).toEqual({ kind: "file", path: "/w/a.rs" });
  });

  it("a_saved_layout_opens_the_same_file_of_the_clone_it_is_opened_in", async () => {
    const { path } = await open("in.rs");
    const layout = parseLayout(
      "layout:1",
      "both",
      JSON.stringify({
        version: SESSION_VERSION,
        savedAt: "",
        projectRoot: "/old/clone",
        activeTabIndex: 0,
        tabs: [{ title: "t", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
        panes: [{ id: "p", title: "in.rs", cwd: "/old/clone", content: { kind: "file", path: "/old/clone/in.rs" } }],
      }),
    )!;
    act(() => store().openLayout(layout));
    expect(filePanes()[0]).toMatchObject({ cwd: dir, content: { kind: "file", path } });
    // A template and a layout's later windows are given their folders in full instead.
    expect(pinned(layout, dir).panes[0]).toMatchObject({ cwd: dir, content: { kind: "file", path } });
  });

  it("a_layout_gives_no_command_to_a_pane_without_a_prompt", async () => {
    const { path, terminal } = await open();
    const { id } = await split(path);
    const layout = fromWorkspace(store(), { id: "l", name: "n", savedAt: "", commands: { [id]: "make", [terminal]: "ls" } });
    expect(layout.panes.map((pane) => pane.command)).toEqual(["ls", undefined]);
  });
});
