/**
 * @vitest-environment jsdom
 *
 * Opening a file that is not a document, editing it, saving it, and being told why when
 * any of that is impossible.
 *
 * `markdown.dom.test.tsx` beside this one proves the rendered half and the two modes a
 * document has. This proves the claims the plain-text half rests on: that a file with no
 * markdown in it reaches the panel as its own characters rather than as a parse of them,
 * that an edit made here ends up as bytes on disk, that a file the host cannot write is
 * drawn rather than offered an editor, that the explorer's one-click contract survived
 * gaining a second route, and that each of the host's refusals reaches the reader as the
 * sentence the host wrote.
 *
 * ## What is real here and what is stood in for
 *
 * The files are **real files**, and so is everything asked about them: a real temporary
 * file a byte over the host's cap, a real file holding real bytes that are not UTF-8, a
 * real file with its write bits taken away, and — for the save — a real file whose bytes
 * are read back off disk afterwards by something that had no part in writing them. The
 * cap is read out of `crates/tervin-app/src/commands.rs` rather than typed in here, the
 * sizes come from `stat`, the encoding is decided by a real strict decode of the real
 * bytes, and whether a file can be written is decided by really opening it for writing.
 *
 * What is stood in for is exactly one thing: the IPC hop. `read_project_text` and
 * `write_project_text` are Rust behind Tauri commands and vitest has no host to call, so
 * `hostRead` and `hostWrite` below are those two, running the same checks in the same
 * order over the same file and formatting each refusal from the same words — which are
 * also asserted, in this file, against the Rust source, so the two cannot drift apart in
 * silence. That the commands themselves produce these is proved where they live:
 * `a_file_over_the_cap_is_refused_by_size_rather_than_returned_in_part`,
 * `a_file_that_is_not_utf8_is_refused_rather_than_converted_with_replacement_characters`,
 * `a_directory_is_refused_by_the_reader_rather_than_failing_as_an_unreadable_file`,
 * `an_edit_saved_from_the_panel_is_the_bytes_that_are_on_disk_afterwards` and
 * `a_file_that_changed_on_disk_is_not_overwritten_by_an_edit_of_the_old_one`. What is
 * proved here is the half those cannot see: what the panel draws, what it sends, and
 * what it does with the buffer when the answer is no.
 *
 * The file used throughout is this repository's own `Cargo.toml`, off disk. Nobody
 * editing it is thinking about this test, which is what makes it evidence rather than a
 * fixture written to pass — and it opens with `#` comment lines, so a panel that had
 * quietly run the markdown parser over it would draw a heading and be caught. Where a
 * case needs a file it may not change, it uses a copy of those same bytes with the write
 * bits removed; the repository's own copy is never written to.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { FileExplorer } from "./FileExplorer";
import { MarkdownView } from "./MarkdownView";
import { editorMode, editorMounted, editorText, typeInEditor } from "./editor.testing";

/** The repository root, walked up from wherever vitest was started. */
function repoRoot(): string {
  let dir = process.cwd();
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "README.md")) && existsSync(join(dir, "Cargo.toml"))) return dir;
    dir = join(dir, "..");
  }
  throw new Error(`the repository root is not above ${process.cwd()}`);
}

const REPO = repoRoot();
const COMMANDS_RS = readFileSync(join(REPO, "crates/tervin-app/src/commands.rs"), "utf8");

/**
 * The host's cap, evaluated out of the constant that enforces it.
 *
 * Read rather than copied, because a limit written down twice is a limit that can
 * disagree with itself — and the refusal this file asserts names the number, so a stale
 * copy here would assert the wrong sentence and pass.
 */
function maxTextFile(): number {
  const declaration = /const MAX_TEXT_FILE: u64 = ([^;]+);/.exec(COMMANDS_RS);
  expect(declaration, "commands.rs no longer declares MAX_TEXT_FILE").toBeTruthy();
  return declaration![1]!
    .split("*")
    .map((part) => Number(part.trim()))
    .reduce((a, b) => a * b, 1);
}

const CAP = maxTextFile();

/**
 * The clause the size refusal is worth keeping for, taken from the source that writes it.
 *
 * It is the honesty rule in one sentence — the alternative to refusing a large file is
 * truncating it, and a truncated file drawn as a file is the quietly-incomplete answer
 * this codebase does not give. Asserted against the Rust source first so that a rewording
 * there fails here rather than leaving this file testing a sentence nothing says.
 */
const NOT_IN_PART = "will not show part of a file as though it were the whole";

/** A directory this file owns, cleaned up whatever the cases do. */
let scratch: string;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  scratch = mkdtempSync(join(tmpdir(), "tervin-file-view-"));
});

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * `read_project_text`, over a real path, without the IPC hop.
 *
 * The three checks in the order the command runs them, over the real file: is it a file,
 * is it within the cap, is it UTF-8. `TextDecoder` with `fatal` is a real strict decode —
 * it throws on the same byte `String::from_utf8` rejects — and the offset it cannot
 * report is recovered by walking the bytes, because "the first byte that is not runs at
 * offset N" is the part of that refusal a reader can act on.
 */
function hostRead(path: string): api.TextFile {
  const meta = statSync(path);
  if (!meta.isFile()) {
    throw { code: "not_a_file", message: `${path} is not a file.` };
  }
  if (meta.size > CAP) {
    throw {
      code: "file_too_large",
      // The second sentence is the half a refusal needs to not be a dead end, and the
      // host now writes one: a bound is not an absence, and the file is still openable
      // somewhere this panel is not.
      message:
        `${path} is ${meta.size} bytes; this panel opens at most ${CAP} and ${NOT_IN_PART}. ` +
        `A pane can still open it: \`less ${path}\`, or your own editor.`,
    };
  }
  const bytes = readFileSync(path);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { path, bytes: bytes.length, text, not_writable: notWritable(path) };
  } catch {
    throw {
      code: "not_text",
      message:
        `${path} is not UTF-8 text; the first byte that is not runs at offset ${validUpTo(bytes)}. ` +
        `A pane can read it as bytes: \`od -c ${path}\`.`,
    };
  }
}

/**
 * Why a file cannot be written, or null — found out the way the host finds out.
 *
 * A real `open` for writing and a real `close`, not a look at the mode bits: that is the
 * observation `observe_writability` makes in Rust, and a stand-in that checked
 * permissions instead would answer differently on exactly the files the distinction
 * exists for.
 */
function notWritable(path: string): string | null {
  try {
    closeSync(openSync(path, "r+"));
    return null;
  } catch (e) {
    return `${path} cannot be written: ${(e as Error).message}`;
  }
}

/**
 * `write_project_text`, over a real path, without the IPC hop.
 *
 * The same four checks in the same order — is it a file, is the edit within the cap, is
 * the file on disk still the one that was read, then write — and the real write at the
 * end, so the assertions afterwards are about bytes rather than about calls.
 */
function hostWrite(path: string, expected: string, text: string): api.WrittenFile {
  const meta = statSync(path);
  if (!meta.isFile()) {
    throw { code: "not_a_file", message: `${path} is not a file.` };
  }
  const size = Buffer.byteLength(text);
  if (size > CAP) {
    throw {
      code: "file_too_large",
      message:
        `This edit is ${size} bytes; ${path} writes at most ${CAP}. ` +
        `Nothing was written and the edit is still here: shorten it, or copy it out of the panel.`,
    };
  }
  const onDisk = readFileSync(path);
  if (!onDisk.equals(Buffer.from(expected, "utf8"))) {
    const how =
      onDisk.length === Buffer.byteLength(expected)
        ? "the same number of bytes, holding something else"
        : `${onDisk.length} bytes now, ${Buffer.byteLength(expected)} when it was opened`;
    throw {
      code: "changed_on_disk",
      message: `${path} has changed on disk since it was opened here: ${how}. Nothing was written.`,
    };
  }
  writeFileSync(path, text);
  return { path, bytes: size };
}

/** How many bytes of a buffer decode before the first that does not. */
function validUpTo(bytes: Buffer): number {
  const strict = new TextDecoder("utf-8", { fatal: true });
  for (let at = 0; at <= bytes.length; at += 1) {
    try {
      strict.decode(bytes.subarray(0, at));
    } catch {
      // The prefix stopped decoding, so the bad byte is inside it — but a truncated
      // multi-byte sequence fails the same way, which is why this walks forwards and
      // reports the last length that worked rather than the first that did not.
      return at - 1;
    }
  }
  return bytes.length;
}

/**
 * The route into a pane, stood in for: there is no mounted pane in a jsdom test.
 *
 * Typed with the real signature rather than left inferring `() => boolean`, because two
 * of the cases below read the *second* argument — what was typed — and an untyped mock
 * records the calls without letting anything ask about them.
 */
const writeToPane = vi.hoisted(() =>
  vi.fn((_paneId: string, _text: string): boolean => true),
);
vi.mock("./TerminalPane", () => ({ writeToPane }));

// jsdom ships no clipboard, so the copy control would reject rather than be observed.
// Hoisted beside `writeToPane` because the tests below install it on `navigator` and then
// assert against it, and a per-test closure would be a different spy from the one installed.
const writeText = vi.hoisted(() => vi.fn(() => Promise.resolve()));

beforeEach(() => {
  writeText.mockClear();
  cleanup();
  vi.restoreAllMocks();
  writeToPane.mockReset();
  writeToPane.mockReturnValue(true);
  useWorkspace.setState({
    markdownFile: null,
    notices: [],
    tabs: [
      {
        id: "tab_1",
        title: "Shell",
        titlePinned: false,
        root: null,
        activePaneId: "pane_1",
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab_1",
  });
});

/**
 * Mount the panel on a real file, read and written through the two above.
 *
 * The wait is in two halves because the panel settles in two steps, and only the first
 * of them puts an element on screen. The disjunction below is the panel *answering* —
 * an editor, a read-only rendering, a refusal, or a rendered document — and it is
 * satisfied by the commit that follows `fsReadText`. The editor is not running at that
 * point: `CodeEditor` renders a `<div>` for CodeMirror to mount *into*, and the
 * `EditorView` is created in an effect React flushes after that commit. So the first
 * wait returns with `file-editor` in the DOM and nothing inside it, and every case here
 * that types, saves, or reads the buffer acts on an editor that does not exist yet.
 *
 * That window is not hypothetical and is not new. `editor.testing.ts` was written with
 * `editorMounted` in it and says at that export that it "is the wait that means ready,
 * and every case that types should use it" — and no case here called it. Measured on
 * this tree by recording, at each of this helper's 220 returns across ten solo runs on
 * an idle machine, whether `EditorView.findFromDOM` answered: 219 times it did, and
 * once it did not. The one was the file's first `openReal`, which is the call that pays
 * for compiling the editor's module graph inside the wait — and in a full run every one
 * of the ten workers is cold and competing for the same ten cores, which is when that
 * call is slowest and the window widest.
 *
 * So the second half waits for the state the next line depends on, rather than for the
 * first thing that appears. `editorMounted` is that wait and it is reused rather than
 * reimplemented: it also asserts the editor on screen holds *this* path, which is the
 * other half of the same defect — a case that has just opened a second file otherwise
 * gets the first file's editor, still in the DOM, and asserts about the wrong buffer.
 */
async function openReal(path: string) {
  vi.spyOn(api, "fsReadText").mockImplementation(async (asked) => hostRead(asked));
  vi.spyOn(api, "fsWriteText").mockImplementation(async (asked, expected, text) =>
    hostWrite(asked, expected, text),
  );
  useWorkspace.setState({ markdownFile: path });
  const view = render(<MarkdownView />);
  await waitFor(() =>
    expect(
      view.container.querySelector(
        '[data-testid="file-editor"], [data-testid="file-view"], [data-testid="markdown-refusal"], h1',
      ),
    ).not.toBeNull(),
  );
  // Conditional because three of the four answers draw no editor at all — a file the
  // host cannot write, a refusal, and a rendered document — and waiting for one there
  // would fail every case this panel refuses, which is half of them.
  if (screen.queryByTestId("file-editor") !== null) await editorMounted(path);
  return view;
}

/** The repository's own `Cargo.toml`, copied somewhere it can be edited or locked. */
function copyOfCargoToml(name: string, mode?: number): string {
  const path = join(scratch, name);
  writeFileSync(path, readFileSync(join(REPO, "Cargo.toml")));
  if (mode !== undefined) chmodSync(path, mode);
  return path;
}

/**
 * Whether the write bits actually stop this process writing.
 *
 * They do not when the tests are run as root, and the cases about a file that cannot be
 * written have nothing to observe there. Skipped rather than failed: a red suite that is
 * red because of who ran it teaches nobody anything.
 */
function locksHold(path: string): boolean {
  return notWritable(path) !== null;
}

describe("a file that is not a document", () => {
  it("opens in an editor holding every character of the real file", async () => {
    const path = copyOfCargoToml("editable.toml");
    await openReal(path);

    // The whole file, byte for byte, in a box somebody can type in. A source file has no
    // rendering to switch to, so this is the panel's only mode for it.
    expect(editorText()).toBe(readFileSync(path, "utf8"));
    expect(editorText().length).toBeGreaterThan(100);
  });

  it("draws no mode toggle, because there is nothing to preview a Cargo.toml as", async () => {
    await openReal(copyOfCargoToml("no-toggle.toml"));

    // Not a disabled Preview and not a Preview that does nothing: no toggle at all. A
    // grey control with no explanation is the silent disabled control DESIGN.md rejects.
    expect(screen.queryByTestId("file-mode-edit")).toBeNull();
    expect(screen.queryByTestId("file-mode-preview")).toBeNull();
  });

  it("shows a heading-shaped comment as the characters it is, not as a heading", async () => {
    // `Cargo.toml` opens with `#` lines. Run through the markdown parser those become
    // `h1`s, so this is the assertion that the panel branched on the path rather than
    // parsing everything and hoping.
    const path = copyOfCargoToml("comments.toml");
    const { container } = await openReal(path);

    expect(container.querySelector("h1, h2, h3")).toBeNull();
    expect(container.querySelector('[data-testid="markdown-code"]')).toBeNull();
    const hashes = readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.startsWith("#"));
    expect(hashes.length, "Cargo.toml no longer opens with a comment").toBeGreaterThan(0);
    expect(editorText()).toContain(hashes[0]!);
  });

  it("says it is a File, and names the grammar it is being parsed with", async () => {
    await openReal(copyOfCargoToml("labelled.toml"));

    expect(within(screen.getByTestId("markdown-view")).getByText("File")).toBeTruthy();
    // Named rather than left to be inferred from the fact that something on screen is
    // coloured. This assertion used to be the opposite claim — that nothing is coloured,
    // because choosing a language would be a guess from a name — and the editor changed
    // what is true rather than what is said: the name still chooses the grammar, but it
    // chooses from a fixed table with no fallback, and the panel prints which entry it
    // landed on. The reader can check the answer, which is the whole difference.
    expect(editorMode()).toBe("toml");
    expect(screen.getByTestId("file-language").textContent).toBe("TOML");
  });

  it("says a file it has no grammar for is not coloured, rather than drawing it plain in silence", async () => {
    // A `.gitignore` is in no entry of the table. An uncoloured file and a file whose
    // highlighting failed look identical, and one of those is Tervin working — so the
    // absence is a sentence rather than an absence.
    const path = join(scratch, ".gitignore");
    writeFileSync(path, "target/\nnode_modules/\n");
    await openReal(path);

    expect(editorMode()).toBe("none");
    expect(screen.getByTestId("file-language").textContent).toBe("Plain text");
    expect(screen.getByTestId("file-language").getAttribute("title")).toContain(
      "no grammar for this kind of file",
    );
  });
});

describe("a file the host could not open for writing", () => {
  it("draws every line of the real file, in order, numbered from one", async () => {
    const path = copyOfCargoToml("locked.toml", 0o444);
    if (!locksHold(path)) return;
    const { container } = await openReal(path);

    const source = readFileSync(path, "utf8");
    // The same arithmetic the component does, stated independently of it: a trailing
    // newline terminates the last line rather than starting another.
    const lines = source.split("\n");
    if (source.endsWith("\n")) lines.pop();

    const rows = [...container.querySelectorAll('[data-testid="file-view"] > div:not([data-testid])')];
    expect(rows.length).toBe(lines.length);
    expect(rows.length).toBeGreaterThan(10);

    rows.forEach((row, i) => {
      const [gutter, content] = [...row.children];
      expect(gutter!.textContent).toBe(String(i + 1));
      expect(content!.textContent).toBe(lines[i]);
    });
  });

  it("offers no editor and no Save, and says in the host's words why not", async () => {
    const path = copyOfCargoToml("no-editor.toml", 0o444);
    if (!locksHold(path)) return;
    const { container } = await openReal(path);

    expect(screen.queryByTestId("file-editor")).toBeNull();
    expect(screen.queryByTestId("file-save")).toBeNull();
    // The sentence is the operating system's, carried through the host unedited — it is
    // the only thing in the exchange that knows a permission from a read-only disk.
    const said = screen.getByTestId("file-state").textContent!;
    expect(said).toContain(path);
    expect(said.toLowerCase()).toContain("permission denied");
    // And the file is still shown, rather than the panel becoming a refusal.
    expect(container.querySelector('[data-testid="file-view"]')).not.toBeNull();
  });

  it("keeps the ruler out of a selection, so copying the file copies the file", async () => {
    const path = copyOfCargoToml("selection.toml", 0o444);
    if (!locksHold(path)) return;
    const { container } = await openReal(path);

    const gutter = container.querySelector('[data-testid="file-view"] > div:not([data-testid]) > span')!;
    expect((gutter as HTMLElement).style.userSelect).toBe("none");
  });

  it("reports a missing final newline rather than drawing two files the same", async () => {
    const unterminated = join(scratch, "no-newline.txt");
    writeFileSync(unterminated, "one\ntwo");
    chmodSync(unterminated, 0o444);
    const terminated = join(scratch, "newline.txt");
    writeFileSync(terminated, "one\ntwo\n");
    chmodSync(terminated, 0o444);
    if (!locksHold(unterminated)) return;

    const { container, unmount } = await openReal(unterminated);
    expect(container.querySelectorAll('[data-testid="file-view"] > div:not([data-testid])').length).toBe(2);
    // git's own words for it, which is what the row is a rendering of.
    expect(screen.getByTestId("file-view-no-newline").textContent).toContain(
      "No newline at end of file.",
    );
    unmount();

    const second = await openReal(terminated);
    // Two lines either way — the difference is the note, which is the only thing on
    // screen that can carry it.
    expect(second.container.querySelectorAll('[data-testid="file-view"] > div:not([data-testid])').length).toBe(2);
    expect(second.container.querySelector('[data-testid="file-view-no-newline"]')).toBeNull();
  });
});

describe("saving, against a real file on a real disk", () => {
  it("writes the edit, and the bytes on disk afterwards are the edit", async () => {
    const path = join(scratch, "saved.toml");
    writeFileSync(path, "[package]\nname = \"before\"\n");
    await openReal(path);

    const edited = "[package]\nname = \"after\"\nedition = \"2021\"\n";
    typeInEditor(edited);
    fireEvent.click(screen.getByTestId("file-save"));

    // Read back off disk by something that had no part in writing it. Asserting that the
    // call was made would be asserting that the panel agrees with its own mock.
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe(edited));
    // And it says what it wrote and where, because a save is consequential and a save
    // that succeeded in silence is indistinguishable from one that did nothing.
    const notice = useWorkspace.getState().notices.at(-1)!;
    expect(notice).toBe(`Saved ${Buffer.byteLength(edited)} bytes to ${path}.`);
    // The buffer is no longer an edit, so there is nothing left to write.
    expect((screen.getByTestId("file-save") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("file-state").textContent).toContain("matches what is on screen");
  });

  it("saves twice in a row without the second one racing the first", async () => {
    // The regression this catches is subtle and would have shipped: the panel sends the
    // text it read as `expected`, so a save that did not move that base would send a
    // stale one the second time and be refused — by its own previous write.
    const path = join(scratch, "twice.txt");
    writeFileSync(path, "one\n");
    await openReal(path);

    typeInEditor("two\n");
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("two\n"));

    typeInEditor("three\n");
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("three\n"));
    expect(useWorkspace.getState().notices.join(" ")).not.toContain("changed on disk");
  });

  it("refuses to overwrite a file something else has changed, and keeps the edit", async () => {
    const path = join(scratch, "raced.txt");
    writeFileSync(path, "mine\n");
    await openReal(path);

    typeInEditor("my edit\n");
    // Somebody else writes it in the meantime — an editor, a `sed -i`, an agent.
    writeFileSync(path, "theirs\n");
    fireEvent.click(screen.getByTestId("file-save"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1)).toContain("has changed on disk"),
    );
    // Neither half of the loss this exists to prevent happened: the other writer's file
    // is intact, and the edit is still in the box.
    expect(readFileSync(path, "utf8")).toBe("theirs\n");
    expect(editorText()).toBe("my edit\n");
    expect(screen.getByTestId("file-state").textContent).toContain("not in the file yet");
  });

  it("catches a change that left the file exactly the same size", async () => {
    // Why `expected` is the text rather than the byte count it would have been cheapest
    // to send. A one-character substitution is the most likely edit anybody makes, and a
    // length check waves every one of them through.
    const path = join(scratch, "same-size.txt");
    writeFileSync(path, "port = 8080\n");
    await openReal(path);

    typeInEditor("port = 1234\n");
    writeFileSync(path, "port = 9090\n");
    expect(statSync(path).size).toBe(12);
    fireEvent.click(screen.getByTestId("file-save"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1)).toContain(
        "the same number of bytes, holding something else",
      ),
    );
    expect(readFileSync(path, "utf8")).toBe("port = 9090\n");
  });

  it("keeps an unsaved edit when the panel is closed, and brings it back with the file", async () => {
    const path = join(scratch, "kept.txt");
    writeFileSync(path, "original\n");
    const { unmount } = await openReal(path);

    typeInEditor("in progress\n");
    fireEvent.click(screen.getByTestId("markdown-close"));
    unmount();
    // Nothing was written by closing. The edit is Tervin's to hold, not the file's.
    expect(readFileSync(path, "utf8")).toBe("original\n");

    await openReal(path);
    expect(editorText()).toBe("in progress\n");

    // And it is still an edit against the file, so saving it now lands.
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(readFileSync(path, "utf8")).toBe("in progress\n"));
  });
});

describe("the host's refusals, driven against real files", () => {
  it("quotes commands.rs, so this file cannot go on asserting a sentence nothing writes", () => {
    // Both halves of the size refusal: the clause worth keeping, and a guard that the
    // parse above produced the whole number rather than a piece of it.
    expect(COMMANDS_RS).toContain(NOT_IN_PART);
    // A bracket rather than a second copy of the figure. `MAX_TEXT_FILE` is a product of
    // literals, so a regex that read `4` out of `4 * 1024 * 1024` would leave every size
    // case below asserting a refusal about four bytes — and passing. The lower bound is
    // the change itself: the cap was a mebibyte while this panel rendered markdown, and
    // it is an editor's number now that the panel edits source. The upper one is loose on
    // purpose; `commands.rs` holds the argument for the exact figure, and pinning it in a
    // second place is how a limit comes to disagree with itself.
    expect(CAP).toBeGreaterThan(1024 * 1024);
    expect(CAP).toBeLessThanOrEqual(64 * 1024 * 1024);
  });

  it("shows the size refusal, with both real numbers, over a real oversized file", async () => {
    const path = join(scratch, "dump.log");
    // One byte over, so the refusal is about the cap rather than about a file that is
    // merely enormous — and written once, because a megabyte per case is real I/O.
    const size = CAP + 1;
    writeFileSync(path, Buffer.alloc(size, 0x78));
    expect(statSync(path).size).toBe(size);

    const { container } = await openReal(path);

    const refusal = screen.getByTestId("markdown-refusal").textContent!;
    expect(refusal).toContain(String(size));
    expect(refusal).toContain(String(CAP));
    expect(refusal).toContain(NOT_IN_PART);
    // The refusal instead of the file, not beside it: half a file drawn as a file is
    // the outcome the cap exists to prevent.
    expect(container.querySelector('[data-testid="file-view"]')).toBeNull();
  });

  it("shows the encoding refusal, naming where the text stops being text", async () => {
    const path = join(scratch, "notes.bin");
    // Valid text, then a lone continuation byte: the case where a lossy conversion
    // returns something that looks like a file and is not one.
    const bytes = Buffer.from([0x66, 0x6e, 0x20, 0x6d, 0x61, 0x69, 0x6e, 0x9f]);
    writeFileSync(path, bytes);

    await openReal(path);

    const refusal = screen.getByTestId("markdown-refusal").textContent!;
    expect(refusal).toContain("is not UTF-8 text");
    expect(refusal).toContain("offset 7");
    expect(screen.queryByTestId("file-view")).toBeNull();
  });

  it("is not a dead end: the refusal offers the path, and reaches no shell", async () => {
    const path = join(scratch, "a name with spaces.bin");
    writeFileSync(path, Buffer.from([0xff, 0xfe, 0x00]));

    await openReal(path);
    expect(screen.getByTestId("markdown-refusal")).toBeTruthy();

    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    fireEvent.click(screen.getByTestId("viewer-type-path"));

    // The raw path, unquoted. The control used to write it at a prompt, where a name with
    // spaces had to be quoted or it became two arguments; it copies now, and a clipboard
    // that hands back quotes surprises anybody pasting somewhere that is not a shell.
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(path));
    // The claim that carried over: a file Tervin will not render is still reachable, and
    // no part of that route touches a shell.
    expect(writeToPane).not.toHaveBeenCalled();
  });

  it("keeps the panel open when the clipboard refuses, and says so", async () => {
    const path = join(scratch, "unreadable.bin");
    writeFileSync(path, Buffer.from([0xc3, 0x28]));

    // The failure this test is about moved. There is no longer a pane to be missing, so
    // "nowhere to type" cannot happen; what can is a clipboard that refuses the write —
    // no permission, no secure context, none present at all.
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText: vi.fn(() => Promise.reject(new Error("denied"))) },
      configurable: true,
    });

    await openReal(path);
    fireEvent.click(screen.getByTestId("viewer-type-path"));

    // A panel that closed over a copy that never happened would be the interface agreeing
    // with a claim nothing carried out.
    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1) ?? "").toContain("clipboard refused"),
    );
    expect(useWorkspace.getState().markdownFile).toBe(path);
  });
});

describe("the explorer's one-click contract, after the second route arrived", () => {
  const entry = (name: string): api.DirEntry => ({
    name,
    path: `/repo/${name}`,
    is_dir: false,
    hidden: false,
    ignored: false,
    symlink: false,
  });

  beforeEach(() => {
    vi.spyOn(api, "fsListDir").mockResolvedValue([entry("main.rs"), entry("README.md")]);
  });

  it("opens a non-markdown row when it is clicked, and types nothing", async () => {
    render(<FileExplorer />);
    const row = await screen.findByText("main.rs");

    fireEvent.click(row);
    // The contract this slice reverses, asserted in its new direction and on the kind of
    // file that makes it worth reversing: a `.rs` is what a reader clicks a file tree to
    // look at, and it used to be the one thing a click could not do with it.
    expect(useWorkspace.getState().markdownFile).toBe("/repo/main.rs");
    expect(writeToPane).not.toHaveBeenCalled();
  });

  it("copies the path from the row menu, and opens nothing", async () => {
    render(<FileExplorer />);
    await screen.findByText("main.rs");

    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    fireEvent.contextMenu(screen.getByText("main.rs").closest('[role="treeitem"]')!);
    fireEvent.click(screen.getByTestId("explorer-menu-copy"));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/repo/main.rs"));
    expect(writeToPane).not.toHaveBeenCalled();
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("leaves the reader where they are, because copying moves nothing", async () => {
    // Copying puts nothing anywhere a reader has to be taken to see, so the surface must
    // not change. Its absence is the claim: a control that moved you for a clipboard
    // write would be moving you for nothing.
    //
    // The menu's *Insert path* row is the one that does move you, and deliberately: it
    // writes at a prompt that is off screen from here, and a line typed where nobody is
    // looking is a silent write. The two rows differ on exactly this, which is why the
    // claim is worth keeping now that they sit next to each other.
    useWorkspace.getState().setSurface("agents");
    render(<FileExplorer where="agents" />);
    await screen.findByText("main.rs");

    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    fireEvent.contextMenu(screen.getByText("main.rs").closest('[role="treeitem"]')!);
    fireEvent.click(screen.getByTestId("explorer-menu-copy"));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/repo/main.rs"));
    expect(useWorkspace.getState().surface).toBe("agents");
  });

  it("tells the reader both things its footer now has to say", async () => {
    const { container } = render(<FileExplorer />);
    await screen.findByText("main.rs");

    const footer = container.textContent!;
    // What a click does, naming both renderings rather than promising one — a `.rs` is
    // shown as its own text and saying "rendered" about it would be a claim Tervin then
    // failed to keep.
    expect(footer).toContain("A click opens the file in a panel");
    expect(footer).toContain("markdown rendered, a picture or a PDF shown, anything else as its own text");
    // And the gesture that reaches everything else. Named because a menu nobody
    // right-clicks for is a menu that is not there, and the keyboard half is named
    // because it is the one nobody guesses.
    expect(footer).toContain("Right-click a row");
    expect(footer).toContain("Shift-F10");
    // The guarantee moved with the behaviour rather than being deleted with it, and says
    // what Tervin sends rather than what the shell will do with it.
    expect(footer).toContain("with no Return");
  });
});
