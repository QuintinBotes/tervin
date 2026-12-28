/**
 * @vitest-environment jsdom
 *
 * What the file panel does beside showing and saving text (#1014): pictures, a PDF's pages, a code
 * block to the prompt, Mermaid, saving after a pause and formatting on save.
 *
 * The files are real files in a folder of this test's own, and the write below refuses what the
 * host's refuses. The host's half is in `crates/tervin-app/tests/file_picture.rs` and
 * `language_server.rs`. Mermaid is the real library. jsdom draws no picture, so what an `<img>` was
 * given is read back from the `Blob` its address was made for.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { undo } from "@codemirror/commands";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { BASES, DRAFTS } from "./drafts";
import { MOST_BYTES } from "./LanguageServer";
import { MarkdownBlocks, MarkdownView } from "./MarkdownView";
import { parseMarkdown } from "../lib/markdown";
import * as pane from "./TerminalPane";
import { editorMounted, editorText, typeInEditor } from "./editor.testing";

let dir: string;
let feed: ((moved: api.OpenFileChanged) => void) | null;
let atPrompt: boolean;
/** What was typed at a pane. */
let typed: string[];
/** What each address made for an `<img>` holds. */
let addresses: Map<string, Blob>;
let write: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  dir = mkdtempSync(join(tmpdir(), "tervin-file-panel-"));
  feed = null;
  atPrompt = true;
  typed = [];
  addresses = new Map();
  URL.createObjectURL = (blob) => {
    const address = `blob:here/${addresses.size}`;
    addresses.set(address, blob as Blob);
    return address;
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(api, "fsReadText").mockImplementation(async (path) => {
    const text = readFileSync(path, "utf8");
    return { path, bytes: text.length, text, not_writable: path.includes("locked") ? "It cannot be written." : null };
  });
  write = vi.spyOn(api, "fsWriteText").mockImplementation(async (path, expected, text) => {
    if (readFileSync(path, "utf8") !== expected) throw Object.assign(new Error("It has changed on disk."), { code: "changed_on_disk" });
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
  vi.spyOn(api, "on").mockImplementation(async (event: string, handler: (p: never) => void) => {
    if (event === api.FILE_CHANGED_EVENT) feed = handler as typeof feed;
    return () => {};
  });
  vi.spyOn(pane, "paneAtItsPrompt").mockImplementation(() => atPrompt);
  vi.spyOn(pane, "writeToPane").mockImplementation((_, text) => {
    const refused = pane.paneTextRefusal(text);
    if (refused === null) typed.push(text);
    return refused ?? "written";
  });
  useWorkspace.setState({
    notices: [],
    surface: "review",
    activeTabId: "t",
    tabs: [{ id: "t", title: "Shell", titlePinned: false, root: null, activePaneId: "p", zoomedPaneId: null }],
    panes: {},
    appearance: { ...DEFAULT_APPEARANCE },
  });
});

afterEach(() => {
  cleanup();
  DRAFTS.clear();
  BASES.clear();
  useWorkspace.setState({ markdownFile: null, openFiles: [], tabs: [], panes: {}, appearance: { ...DEFAULT_APPEARANCE } });
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const set = (next: Partial<typeof DEFAULT_APPEARANCE>) =>
  useWorkspace.setState((s) => ({ appearance: { ...s.appearance, ...next } }));

function open(name: string, text?: string): string {
  const path = join(dir, name);
  if (text !== undefined) writeFileSync(path, text);
  act(() => useWorkspace.getState().setMarkdownFile(path));
  render(<MarkdownView />);
  return path;
}

async function openToEdit(name: string, text: string): Promise<string> {
  const path = open(name, text);
  await editorMounted(path);
  await waitFor(() => expect(api.fsWatchOpen).toHaveBeenCalled());
  return path;
}

/** What the picture on screen was made of. */
const drawn = async () => {
  const img = (await screen.findByTestId("picture")) as HTMLImageElement;
  const blob = addresses.get(img.getAttribute("src")!)!;
  // jsdom's `Blob` has no `text`.
  const text = await new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.readAsText(blob);
  });
  return { img, type: blob.type, text };
};
const notice = () => useWorkspace.getState().notices.at(-1);
/** The host says the file on disk is, or is no longer, another one than was opened. */
const moved = (path: string, state: "differs" | "as_opened") =>
  act(() =>
    feed!({
      path,
      state,
      bytes: 7,
      ts: new Date().toISOString(),
      attribution: { confidence: "unattributed", threads: [], sentence: "" },
    }),
  );
const past = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

describe("pictures and PDFs", () => {
  it("a_picture_is_an_img_of_the_bytes_the_host_read_and_nothing_is_read_as_text", async () => {
    vi.spyOn(api, "fsReadPicture").mockResolvedValue(new TextEncoder().encode("bytes").buffer as ArrayBuffer);
    const path = open("a.PNG");
    const { img, text } = await drawn();
    expect(text).toBe("bytes");
    expect(img.alt).toBe("a.PNG");
    expect(api.fsReadPicture).toHaveBeenCalledExactlyOnceWith(path);
    expect(api.fsReadText).not.toHaveBeenCalled();
    expect(screen.queryByTestId("file-save")).toBeNull();
    fireEvent.error(img);
    expect(screen.getByTestId("picture-damaged").textContent).toBe(t("viewer.picture.damaged"));
  });

  it("a_picture_the_host_refuses_shows_the_hosts_sentence_and_no_picture", async () => {
    vi.spyOn(api, "fsReadPicture").mockRejectedValue(new Error("a.gif is 40 MB. At most 20 MB is shown."));
    open("a.gif");
    expect(await screen.findByText(/At most 20 MB is shown/)).toBeTruthy();
    expect(screen.queryByTestId("picture")).toBeNull();
  });

  it("an_svg_is_shown_in_an_img_only_and_none_of_it_enters_the_page", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script>window.ran = 1</script><image href="https://x.test/a.png"/><circle id="mine" r="4"/></svg>`;
    open("a.svg", svg);
    const picture = await drawn();
    expect(picture).toMatchObject({ type: "image/svg+xml", text: svg });
    expect(document.querySelector("#mine, script, image, object, embed, iframe")).toBeNull();
    // And it is still text with a source.
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    expect(editorText()).toBe(svg);
  });

  it("a_pdf_is_shown_a_page_at_a_time_and_a_page_that_fails_leaves_the_others_in_reach", async () => {
    vi.spyOn(api, "fsPdfPage").mockImplementation(async (_, page) => {
      if (page === 3) throw new Error("It took longer than 15 seconds.");
      const answer = new Uint8Array(5);
      new DataView(answer.buffer).setUint32(0, 3);
      answer[4] = 64 + page;
      return answer.buffer;
    });
    open("a.pdf");
    expect((await drawn()).text).toBe("A");
    expect(screen.getByTestId("pdf-page").textContent).toBe("Page 1 of 3");
    expect(screen.queryByTestId("pdf-previous")).toBeNull();
    fireEvent.click(screen.getByTestId("pdf-next"));
    // Page 1 is not shown under page 2's number while page 2 is on its way.
    expect(screen.queryByTestId("picture")).toBeNull();
    expect((await drawn()).text).toBe("B");
    fireEvent.click(screen.getByTestId("pdf-next"));
    expect((await screen.findByTestId("pdf-missing")).textContent).toContain("longer than 15 seconds");
    expect(screen.queryByTestId("pdf-next")).toBeNull();
    fireEvent.click(screen.getByTestId("pdf-previous"));
    expect((await drawn()).text).toBe("B");
  });
});

describe("a code block to the prompt", () => {
  const press = async (text: string) => {
    open("a.md", `# T\n\n\`\`\`sh\n${text}\n\`\`\`\n`);
    fireEvent.click(await screen.findByTestId("code-to-prompt"));
  };

  it("one_line_is_typed_as_it_is_with_no_return_and_the_terminal_is_shown", async () => {
    await press("git log --oneline");
    expect(typed).toEqual(["git log --oneline"]);
    expect(useWorkspace.getState().markdownFile).toBeNull();
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("several_lines_are_refused_whole_and_the_document_stays", async () => {
    await press("cd /tmp\nrm -rf x");
    expect(typed).toEqual([]);
    expect(notice()).toBe(t("viewer.code.lines"));
    expect(useWorkspace.getState().markdownFile).not.toBeNull();
  });

  it("a_character_that_is_a_key_is_refused", async () => {
    await press("ls\u000f");
    expect(typed).toEqual([]);
    expect(notice()).toBe(t("app.notice.controlCharacter"));
  });

  it("nothing_is_typed_at_a_password_question_or_where_there_is_no_prompt_or_no_pane", async () => {
    useWorkspace.setState({ panes: { p: { secureInput: true } } } as never);
    await press("ls");
    expect(notice()).toBe(t("viewer.code.password"));
    useWorkspace.setState({ panes: {} });
    atPrompt = false;
    fireEvent.click(screen.getByTestId("code-to-prompt"));
    expect(notice()).toBe(t("viewer.code.noPrompt"));
    act(() => useWorkspace.setState({ tabs: [] }));
    fireEvent.click(screen.getByTestId("code-to-prompt"));
    expect(notice()).toBe(t("viewer.code.noPane"));
    expect(typed).toEqual([]);
  });

  it("what_a_language_server_says_has_no_button_and_draws_no_diagram", () => {
    render(<MarkdownBlocks blocks={parseMarkdown("```sh\nls\n```\n\n```mermaid\nflowchart LR\nA-->B\n```\n")} onFollow={() => {}} />);
    expect(screen.getAllByTestId("markdown-code")).toHaveLength(2);
    expect(screen.queryByTestId("code-to-prompt")).toBeNull();
    expect(screen.queryByTestId("diagram")).toBeNull();
  });
});

describe("Mermaid", () => {
  const document_ = (text: string) => open("a.md", `# T\n\n\`\`\`mermaid\n${text}\n\`\`\`\n`);

  it("a_diagram_is_drawn_in_an_img_with_no_script_link_or_address_the_file_wrote", async () => {
    document_(
      [
        `%%{init: {"securityLevel": "loose", "themeCSS": "* { background: url(https://x.test/c) }"}}%%`,
        "flowchart LR",
        `  A["<img src=x onerror=alert(1)>first"] --> B[second]`,
        `  click A "https://x.test/a"`,
        `  click B call alert()`,
      ].join("\n"),
    );
    await screen.findByTestId("diagram", {}, { timeout: 15_000 });
    const { type, text, img } = await drawn();
    expect(type).toBe("image/svg+xml");
    expect(text).toContain("second");
    expect(text).not.toMatch(/<script|<foreignObject|<a[\s>]|<img|\son\w+=|x\.test|var\(--/i);
    expect(Number(img.getAttribute("width"))).toBeGreaterThan(0);
    // Nothing of it is in the page.
    expect(document.querySelector("svg [id*='flowchart']")).toBeNull();
  }, 20_000);

  it("a_broken_diagram_shows_its_text_and_what_the_parser_said", async () => {
    document_("flowchart LR\n  A --> --> B");
    const said = await screen.findByTestId("diagram-broken", {}, { timeout: 15_000 });
    expect(said.textContent).toMatch(/line 2/i);
    expect(screen.getByTestId("markdown-code").textContent).toContain("A --> --> B");
    expect(screen.queryByTestId("picture")).toBeNull();
  }, 20_000);
});

/** Longer than the pause and the save after it. */
const PAUSE = 1300;

describe("saving by itself", () => {
  it("is_off_until_the_person_turns_it_on", async () => {
    const path = await openToEdit("a.txt", "one\n");
    typeInEditor("two\n");
    await past(PAUSE);
    expect(readFileSync(path, "utf8")).toBe("one\n");
    set({ fileAutosave: true });
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("two\n"), { timeout: 3000 });
    await waitFor(() => expect(screen.getByTestId("file-state").textContent).toContain("Saved by itself."));
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("one_save_is_made_after_the_typing_stops_and_the_next_edit_is_saved_too", async () => {
    set({ fileAutosave: true });
    const path = await openToEdit("a.txt", "one\n");
    for (const text of ["t", "tw", "two\n"]) {
      typeInEditor(text);
      await past(300);
    }
    expect(write).not.toHaveBeenCalled();
    await waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith(path, "one\n", "two\n"), { timeout: 3000 });
    typeInEditor("three\n");
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("three\n"), { timeout: 3000 });
  });

  it("a_file_that_changed_on_disk_is_never_written_and_the_panel_says_so", async () => {
    set({ fileAutosave: true });
    const path = await openToEdit("a.txt", "one\n");
    typeInEditor("mine\n");
    writeFileSync(path, "theirs\n");
    moved(path, "differs");
    expect(screen.getByTestId("file-autosave").textContent).toBe(t("viewer.autosave.held"));
    await past(PAUSE);
    expect(write).not.toHaveBeenCalled();
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
  });

  it("a_refused_save_is_not_tried_again_by_itself", async () => {
    set({ fileAutosave: true });
    const path = await openToEdit("a.txt", "one\n");
    // Changed with nothing said by the watcher, which the host's own check finds.
    writeFileSync(path, "theirs\n");
    typeInEditor("mine\n");
    await waitFor(() => expect(notice()).toContain("changed on disk"), { timeout: 3000 });
    typeInEditor("mine again\n");
    await past(PAUSE);
    expect(write).toHaveBeenCalledOnce();
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
    expect(editorText()).toBe("mine again\n");
    expect(screen.getByTestId("file-autosave")).toBeTruthy();
  });

  it("an_edit_brought_back_over_a_file_that_changed_meanwhile_waits_for_the_person", async () => {
    const path = await openToEdit("a.txt", "one\n");
    typeInEditor("mine\n");
    act(() => useWorkspace.getState().setMarkdownFile(null));
    cleanup();
    writeFileSync(path, "theirs\n");
    set({ fileAutosave: true });
    open("a.txt");
    await editorMounted(path);
    expect(editorText()).toBe("mine\n");
    await past(PAUSE);
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByTestId("file-autosave")).toBeTruthy();
    // Nor by a press of Save, which said nothing of the other version (#1029): the question is asked.
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
    fireEvent.click(await screen.findByTestId("file-keep-mine"));
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("mine\n"));
    await waitFor(() => expect(screen.queryByTestId("file-autosave")).toBeNull());
    typeInEditor("more\n");
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("more\n"), { timeout: 3000 });
  });

  it("nothing_is_saved_while_a_save_is_running_or_while_discard_is_asking", async () => {
    set({ fileAutosave: true });
    await openToEdit("a.txt", "one\n");
    typeInEditor("two\n");
    fireEvent.click(screen.getByTestId("file-discard"));
    await past(PAUSE);
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("file-discard-cancel"));
    let answer: () => void = () => {};
    write.mockImplementationOnce(
      () => new Promise((done) => (answer = () => done({ path: join(dir, "a.txt"), bytes: 4 }))),
    );
    await waitFor(() => expect(write).toHaveBeenCalledOnce(), { timeout: 3000 });
    typeInEditor("three\n");
    await past(PAUSE);
    expect(write).toHaveBeenCalledOnce();
    await act(async () => answer());
  });

  it("a_change_that_is_undone_takes_its_comparison_with_it", async () => {
    const path = await openToEdit("a.txt", "one\n");
    typeInEditor("mine\n");
    writeFileSync(path, "theirs\n");
    moved(path, "differs");
    fireEvent.click(await screen.findByTestId("file-compare"));
    expect(screen.queryByTestId("file-editor")).toBeNull();
    writeFileSync(path, "one\n");
    moved(path, "as_opened");
    await editorMounted(path);
    expect(editorText()).toBe("mine\n");
  });

  it("a_file_whose_lines_end_in_crlf_keeps_them", async () => {
    set({ fileAutosave: true });
    const path = await openToEdit("a.txt", "one\r\ntwo\r\n");
    typeInEditor("one!\ntwo\n");
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("one!\r\ntwo\r\n"), { timeout: 3000 });
    await waitFor(() => expect(screen.getByTestId("file-state").textContent).toContain("Saved by itself."));
    expect(DRAFTS.size + BASES.size).toBe(0);
  });

  it("an_edit_kept_under_a_name_that_became_a_pictures_is_still_there_to_edit", async () => {
    const path = join(dir, "notes.png");
    DRAFTS.set(path, "mine\n");
    open("notes.png", "one\n");
    await editorMounted(path);
    expect(editorText()).toBe("mine\n");
  });

  it("a_file_that_cannot_be_written_is_not_saved", async () => {
    set({ fileAutosave: true });
    open("locked.txt", "one\n");
    await screen.findByText("It cannot be written.");
    expect(screen.queryByTestId("file-editor")).toBeNull();
    await past(PAUSE);
    expect(write).not.toHaveBeenCalled();
  });
});

describe("formatting on save", () => {
  let row: api.LanguageRow;
  let format: ReturnType<typeof vi.spyOn>;
  const edit = (from: number, to: number, text: string): api.LanguageEdit => ({
    from: { line: 0, character: from },
    to: { line: 0, character: to },
    text,
  });

  beforeEach(() => {
    row = {
      server: "clangd",
      state: "running",
      why: null,
      offer: null,
      on: true,
      version: 1,
      report: null,
      busy: null,
      said: null,
      refused: null,
      hover: true,
      definition: true,
      formatting: true,
    };
    vi.spyOn(api, "lspState").mockImplementation(async () => row);
    vi.spyOn(api, "lspSwitch");
    vi.spyOn(api, "lspSync").mockImplementation(async (_, text) => {
      if (text !== null && row.state === "running") row = { ...row, version: (row.version ?? 0) + 1 };
      return row;
    });
    format = vi.spyOn(api, "lspFormat").mockResolvedValue([edit(0, 0, "("), edit(1, 2, ""), edit(3, 3, ")")]);
    set({ formatOnSave: true });
  });

  const save = async (text: string) => {
    const path = await openToEdit("a.c", "x\n");
    await screen.findByTestId("lsp-bar");
    typeInEditor(text);
    fireEvent.click(screen.getByTestId("file-save"));
    return path;
  };
  const saved = (path: string, text: string) =>
    waitFor(() => expect(readFileSync(path, "utf8")).toBe(text), { timeout: 8000 });

  it("the_servers_changes_are_in_the_editor_and_in_the_file", async () => {
    const path = await save("a b\n");
    await saved(path, "(ab)\n");
    expect(editorText()).toBe("(ab)\n");
    await waitFor(() => expect(notice()).toMatch(/^Saved 5 bytes/));
    expect(notice()).not.toContain("not formatted");
  });

  it("is_off_until_the_person_turns_it_on", async () => {
    set({ formatOnSave: false });
    await saved(await save("a b\n"), "a b\n");
    expect(format).not.toHaveBeenCalled();
  });

  it("changes_about_an_older_text_are_dropped_and_the_file_is_still_saved", async () => {
    let answer: (edits: api.LanguageEdit[]) => void = () => {};
    format.mockImplementation(() => new Promise((done) => (answer = done)));
    const path = await save("a b\n");
    await waitFor(() => expect(format).toHaveBeenCalled());
    typeInEditor("a b c\n");
    await act(async () => answer([edit(0, 4, "gone")]));
    await saved(path, "a b\n");
    expect(editorText()).toBe("a b c\n");
    expect(screen.getByTestId("file-state").textContent).toContain("not in the file yet");
    await waitFor(() => expect(notice()).toContain("It was not formatted:"));
  });

  it("a_server_that_does_not_answer_costs_six_seconds_and_never_the_save", async () => {
    format.mockImplementation(() => new Promise(() => {}));
    const path = await save("a b\n");
    await saved(path, "a b\n");
    await waitFor(() => expect(notice()).toContain("clangd did not answer in time."));
  }, 12_000);

  it("a_server_that_fails_or_is_off_starts_nothing_and_never_costs_the_save", async () => {
    format.mockRejectedValue(new Error("clangd is confused."));
    const path = await save("a b\n");
    await saved(path, "a b\n");
    await waitFor(() => expect(notice()).toContain("It was not formatted: clangd is confused."));
    cleanup();
    format.mockClear();
    row = { ...row, state: "off", on: false, version: null, formatting: false };
    await saved(await save("c d\n"), "c d\n");
    await waitFor(() => expect(notice()).toContain("clangd is not running for this project."));
    expect(format).not.toHaveBeenCalled();
    expect(api.lspSwitch).not.toHaveBeenCalled();
  });

  it("an_edit_discarded_while_it_was_formatted_is_not_written", async () => {
    let answer: (edits: api.LanguageEdit[]) => void = () => {};
    format.mockImplementation(() => new Promise((done) => (answer = done)));
    const path = await save("a b\n");
    await waitFor(() => expect(format).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("file-discard"));
    fireEvent.click(screen.getByTestId("file-discard-confirm"));
    await act(async () => answer([]));
    await past(50);
    expect(write).not.toHaveBeenCalled();
    expect(readFileSync(path, "utf8")).toBe("x\n");
  });

  /** A formatter that answers when the test says so. */
  const slow = () => {
    const held = { answer: (_: api.LanguageEdit[]) => {} };
    format.mockImplementation(() => new Promise((done) => (held.answer = done)));
    return held;
  };
  const asked = () => waitFor(() => expect(format).toHaveBeenCalled(), { timeout: 3000 });

  it("a_new_edit_made_after_a_discard_does_not_bring_the_discarded_one_to_the_disk", async () => {
    const held = slow();
    const path = await save("discarded\n");
    await asked();
    fireEvent.click(screen.getByTestId("file-discard"));
    fireEvent.click(screen.getByTestId("file-discard-confirm"));
    typeInEditor("new\n");
    await act(async () => held.answer([]));
    await past(50);
    expect(write).not.toHaveBeenCalled();
    expect(readFileSync(path, "utf8")).toBe("x\n");
    expect(editorText()).toBe("new\n");
  });

  it("a_file_opened_again_while_its_save_is_out_is_read_after_it", async () => {
    const held = slow();
    const path = await save("a b\n");
    await asked();
    act(() => useWorkspace.getState().setMarkdownFile(null));
    cleanup();
    open("a.c");
    expect(screen.queryByTestId("file-editor")).toBeNull();
    await act(async () => held.answer([]));
    await editorMounted(path);
    // The press stands, and what is open again is what it wrote.
    expect(readFileSync(path, "utf8")).toBe("a b\n");
    expect(editorText()).toBe("a b\n");
    expect(DRAFTS.size).toBe(0);
    typeInEditor("x\n");
    expect(DRAFTS.get(path)).toBe("x\n");
  });

  it("a_save_refused_for_a_change_on_disk_keeps_an_edit_that_came_back_to_the_old_text", async () => {
    const held = slow();
    const path = await save("a b\n");
    await asked();
    writeFileSync(path, "theirs\n");
    typeInEditor("x\n");
    await act(async () => held.answer([]));
    await waitFor(() => expect(notice()).toContain("changed on disk"));
    expect(DRAFTS.get(path)).toBe("x\n");
    expect(editorText()).toBe("x\n");
  });

  it.each(["the panel is closed", "the file changed on disk"])(
    "a_save_by_itself_is_not_made_where_%s_while_it_was_formatted",
    async (what) => {
      set({ fileAutosave: true });
      const held = slow();
      const path = await openToEdit("a.c", "x\n");
      await screen.findByTestId("lsp-bar");
      typeInEditor("a b\n");
      await asked();
      if (what === "the panel is closed") {
        act(() => useWorkspace.getState().setMarkdownFile(null));
        cleanup();
      } else {
        // And back again on disk, so the host's own comparison would let it through.
        moved(path, "differs");
      }
      await act(async () => held.answer([]));
      await past(50);
      expect(write).not.toHaveBeenCalled();
      expect(DRAFTS.get(path)).toBe("a b\n");
    },
  );

  it("a_change_to_a_line_that_is_not_there_is_refused_and_the_whole_text_is_not", async () => {
    format.mockResolvedValue([{ ...edit(2, 0, ""), to: { line: 9, character: 1 } }]);
    const path = await save("abcdef\n");
    await saved(path, "abcdef\n");
    await waitFor(() => expect(notice()).toContain("lines this file does not have"));
    // "abcdef\n" is two lines, and a whole text ends where a third would start.
    format.mockResolvedValue([{ ...edit(0, 0, "whole\n"), to: { line: 2, character: 0 } }]);
    typeInEditor("abcdefg\n");
    fireEvent.click(screen.getByTestId("file-save"));
    await saved(path, "whole\n");
  });

  it("a_format_that_would_make_the_file_too_large_to_save_is_not_applied", async () => {
    const host = readFileSync(join(process.cwd(), "crates/tervin-app/src/commands.rs"), "utf8");
    expect(host).toContain("const MAX_TEXT_FILE: u64 = 4 * 1024 * 1024;");
    expect(MOST_BYTES).toBe(4 * 1024 * 1024);
    format.mockResolvedValue([edit(0, 0, "y".repeat(MOST_BYTES))]);
    const path = await save("a b\n");
    await saved(path, "a b\n");
    expect(editorText()).toBe("a b\n");
  });

  it("nothing_is_asked_of_the_server_once_the_save_has_gone_on", async () => {
    const path = await openToEdit("a.c", "x\n");
    await screen.findByTestId("lsp-bar");
    const held: (() => void)[] = [];
    let late = false;
    vi.spyOn(api, "lspSync").mockImplementation(async () => {
      if (!late) await new Promise<void>((done) => held.push(done));
      return row;
    });
    typeInEditor("a b\n");
    fireEvent.click(screen.getByTestId("file-save"));
    await saved(path, "a b\n");
    late = true;
    await act(async () => held.forEach((done) => done()));
    await past(50);
    expect(format).not.toHaveBeenCalled();
  }, 12_000);

  it("one_undo_takes_back_the_format_and_not_what_was_typed_before_it", async () => {
    const path = await save("a b\n");
    await saved(path, "(ab)\n");
    const view = await editorMounted(path);
    act(() => void undo(view));
    expect(editorText()).toBe("a b\n");
  });

  it("a_save_by_itself_that_was_not_formatted_says_so_beside_the_file", async () => {
    set({ fileAutosave: true });
    format.mockRejectedValue(new Error("No."));
    const path = await openToEdit("a.c", "x\n");
    await screen.findByTestId("lsp-bar");
    typeInEditor("a b\n");
    await saved(path, "a b\n");
    await waitFor(() => expect(screen.getByTestId("file-autosave").textContent).toBe("It was not formatted: No."));
    expect(useWorkspace.getState().notices).toEqual([]);
  });
});
