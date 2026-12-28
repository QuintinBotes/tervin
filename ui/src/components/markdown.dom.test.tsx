/**
 * @vitest-environment jsdom
 *
 * The document viewer, mounted, against a real document and against a hostile one.
 *
 * `lib/markdown.test.ts` proves what the parser makes of a file. This proves what
 * reaches the DOM, which is a different claim and the one that matters for spec 13.4:
 * a parser can classify a `javascript:` destination correctly and a renderer can still
 * put it in an attribute. So these assertions are about the tree — no `script` node,
 * no `href` anywhere at all, no `img`, and no handler attribute a document supplied.
 *
 * The document read first is this repository's own `README.md`, off disk. It is the
 * file spec 06.4 names, it has tables, fenced shell, a block quote and raw HTML in it,
 * and nobody editing it is thinking about this test — which is what makes it evidence
 * rather than a fixture written to pass.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { FileExplorer } from "./FileExplorer";
import { followTarget, MarkdownView, resolveAgainst } from "./MarkdownView";
import { editorMounted, editorText, typeInEditor } from "./editor.testing";

/**
 * The repository root, found by walking up from wherever vitest was started.
 *
 * Not `import.meta.url`: under the jsdom environment that is a URL on a virtual
 * origin rather than a path on disk, so the usual trick the node-environment tests
 * here use resolves to `/`.
 */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(dir, "README.md")) && existsSync(join(dir, "Cargo.toml"))) return dir;
    dir = join(dir, "..");
  }
  throw new Error(`the repository root is not above ${process.cwd()}`);
}

const README = readFileSync(join(repoRoot(), "README.md"), "utf8");

/** The opener is the system browser. Mocked because it is genuinely external. */
const openUrl = vi.fn();
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => openUrl(url) }));

/**
 * The explorer's other route: typing a path at a pane.
 *
 * Stood in for rather than driven, because the real one writes into an xterm instance
 * a mounted pane registered, and there is no pane here. What is under test is which of
 * the two routes the explorer takes, not what either does at the far end.
 */
const writeToPane = vi.hoisted(() => vi.fn());
// jsdom ships no clipboard, so without this the control rejects rather than being observed.
const writeText = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./TerminalPane", () => ({ writeToPane }));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  openUrl.mockReset();
  useWorkspace.setState({ markdownFile: null, notices: [] });
});

/**
 * Mount the panel on a document whose text is `text`.
 *
 * `not_writable: null` is the host reporting that a write handle opened, so these mount
 * the ordinary case: a document somebody could edit, opened in Preview. The cases about
 * a file that cannot be written pass a reason instead.
 */
async function open(path: string, text: string, notWritable: string | null = null) {
  vi.spyOn(api, "fsReadText").mockResolvedValue({
    path,
    bytes: text.length,
    text,
    not_writable: notWritable,
  });
  useWorkspace.setState({ markdownFile: path });
  const view = render(<MarkdownView />);
  await waitFor(() => expect(view.container.querySelector("h1, p, pre")).not.toBeNull());
  return view;
}

describe("the repository's own README renders", () => {
  it("draws its headings, its fenced commands and its tables", async () => {
    const { container } = await open("/repo/README.md", README);

    expect(screen.getByText("Tervin", { selector: "h1" })).toBeTruthy();
    expect(screen.getByText("The one promise", { selector: "h2" })).toBeTruthy();

    const code = container.querySelectorAll('[data-testid="markdown-code"]');
    expect(code.length).toBeGreaterThan(3);
    expect([...code].some((el) => el.textContent!.includes("cargo test --workspace"))).toBe(true);

    // Found by its header rather than by its position, for the reason `markdown.test.ts`
    // gives beside the same lookup: a count pinned at 2 made a third table anywhere in the
    // README fail a test about rendering, while the renderer was drawing all three
    // correctly. What is worth holding is that a table the README contains arrives as a
    // table with its own columns and rows — not how many tables somebody has written.
    const tables = [...container.querySelectorAll('[data-testid="markdown-table"]')];
    expect(tables.length).toBeGreaterThanOrEqual(2);

    const runtimes = tables.find(
      (t) => t.querySelector("th")?.textContent?.trim() === "Runtime",
    );
    expect(runtimes, "no rendered table headed Runtime").toBeTruthy();
    expect(runtimes!.querySelectorAll("th").length).toBe(3);
    expect(runtimes!.querySelectorAll("tbody tr").length).toBe(4);

    // A quote is drawn as one, which is what the whole "in development" notice at the
    // top of that file is.
    expect(container.querySelectorAll("blockquote").length).toBeGreaterThan(0);
  });

  it("puts none of the README's own HTML into the tree as elements", async () => {
    const { container } = await open("/repo/README.md", README);

    // The README opens with `<div align="center">` and an `<img>`. Both are text.
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain('<div align="center">');

    const html = container.querySelectorAll('[data-testid="markdown-html"]');
    expect(html.length).toBeGreaterThan(0);
  });
});

describe("a hostile document", () => {
  const HOSTILE = [
    "# Notes",
    "",
    "<script>alert(1)</script>",
    "",
    "A sentence with <img src=x onerror=alert(1)> inside it.",
    "",
    "[x](javascript:alert(1))",
    "",
    "[y](data:text/html,<script>alert(1)</script>)",
    "",
    "![p](https://tracker.example.com/pixel.gif)",
  ].join("\n");

  it("renders the script tag as text and makes no element out of it", async () => {
    const { container } = await open("/repo/HOSTILE.md", HOSTILE);

    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });

  it("renders an onerror attribute as text and gives it to no element", async () => {
    const { container } = await open("/repo/HOSTILE.md", HOSTILE);

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("[onerror]")).toBeNull();
    expect(container.textContent).toContain("onerror=alert(1)");
    // Belt and braces: no element in the tree carries an inline handler at all, from
    // this document or from the panel around it.
    for (const element of container.querySelectorAll("*")) {
      for (const attribute of element.getAttributeNames()) {
        expect(attribute.startsWith("on"), `${attribute} reached the tree`).toBe(false);
      }
    }
  });

  it("puts a javascript URL in no href, because it puts nothing in any href", async () => {
    const { container } = await open("/repo/HOSTILE.md", HOSTILE);

    expect(container.querySelector('[href^="javascript:"]')).toBeNull();
    expect(container.querySelector('[href^="data:"]')).toBeNull();
    // The stronger claim, and the one that is a property of the design rather than of
    // this document: a rendered document contains no href and no anchor to hold one.
    expect(container.querySelector("[href]")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("says beside a refused link why it is not one, rather than leaving dead text", async () => {
    const { container } = await open("/repo/HOSTILE.md", HOSTILE);

    const refused = container.querySelectorAll('[data-testid="markdown-refused-link"]');
    expect(refused.length).toBe(2);
    expect(refused[0]!.textContent).toContain("javascript:");
    expect(refused[0]!.textContent).toContain("not a scheme Tervin opens");
    // And it is not a control: nothing to press, so nothing that silently fails.
    expect(refused[0]!.querySelector("button")).toBeNull();
  });

  it("names a remote image rather than fetching it", async () => {
    const { container } = await open("/repo/HOSTILE.md", HOSTILE);

    expect(container.querySelector("img")).toBeNull();
    const named = container.querySelector('[data-testid="markdown-image"]');
    expect(named!.textContent).toContain("tracker.example.com");
    expect(named!.textContent).toContain("not loaded");
  });
});

describe("following a link", () => {
  const DOC = [
    "# Index",
    "",
    "See [the design system](docs/DESIGN.md) and [the licence](LICENSE).",
    "",
    "The [project page](https://tervin.dev/) is elsewhere.",
    "",
    "Jump to [the promise](#the-promise).",
    "",
    "## The promise",
    "",
    "Written down.",
  ].join("\n");

  it("opens another markdown file in this panel instead of handing it to an editor", async () => {
    const openPath = vi.spyOn(api, "openPath");
    const { container } = await open("/repo/docs/index.md", DOC);

    const links = [...container.querySelectorAll('[data-testid="markdown-link"]')];
    const design = links.find((el) => el.textContent === "the design system")!;
    fireEvent.click(design);

    await waitFor(() =>
      // Resolved against the document it was in, not against the project root.
      expect(useWorkspace.getState().markdownFile).toBe("/repo/docs/docs/DESIGN.md"),
    );
    expect(openPath).not.toHaveBeenCalled();
  });

  it("opens_a_file_it_does_not_render_in_the_panel_rather_than_in_another_application", async () => {
    // The behaviour this replaced: anything that was not `.md` went to the system
    // handler, so two links in one paragraph had two destinations and the extension was
    // the only thing saying which. Now the panel takes every path, and `fs_read_text` is
    // the one thing deciding what it will not show.
    const openPath = vi.spyOn(api, "openPath");
    const { container } = await open("/repo/docs/index.md", DOC);

    const links = [...container.querySelectorAll('[data-testid="markdown-link"]')];
    fireEvent.click(links.find((el) => el.textContent === "the licence")!);

    await waitFor(() =>
      expect(useWorkspace.getState().markdownFile).toBe("/repo/docs/LICENSE"),
    );
    // And it did not also leave for another application, which is the half a reader is
    // owed: "it opened here" and "it opened only here" are two different facts.
    expect(openPath).not.toHaveBeenCalled();
  });

  it("keeps_the_file_it_followed_to_in_the_panel_s_own_tab_set", async () => {
    // Following a link is an open, so it carries a tab. Without one the panel would be
    // showing a document its own close could not account for.
    await open("/repo/docs/index.md", DOC);
    const { container } = await open("/repo/docs/index.md", DOC);

    const links = [...container.querySelectorAll('[data-testid="markdown-link"]')];
    fireEvent.click(links.find((el) => el.textContent === "the licence")!);

    await waitFor(() => expect(useWorkspace.getState().openFiles).toContain("/repo/docs/LICENSE"));
  });

  it("sends an external URL to the system browser and nowhere near this window", async () => {
    const { container } = await open("/repo/docs/index.md", DOC);

    const links = [...container.querySelectorAll('[data-testid="markdown-link"]')];
    fireEvent.click(links.find((el) => el.textContent === "project page")!);

    await waitFor(() => expect(openUrl).toHaveBeenCalledWith("https://tervin.dev/"));

    // With a rule for the site, the app it names has it and the browser does not (#1003).
    openUrl.mockClear();
    const byRule = vi.spyOn(api, "webLinkOpen").mockResolvedValue(true);
    await followTarget({ kind: "external", url: "https://tervin.dev/" }, "/a.md", { notice: vi.fn(), open: vi.fn(), scrollTo: vi.fn() });
    expect(byRule).toHaveBeenCalledExactlyOnceWith("https://tervin.dev/");
    expect(openUrl).not.toHaveBeenCalled();
    byRule.mockRestore();
    expect(useWorkspace.getState().markdownFile).toBe("/repo/docs/index.md");
  });

  it("moves within the document for a fragment, without asking the host anything", async () => {
    const openPath = vi.spyOn(api, "openPath");
    const { container } = await open("/repo/docs/index.md", DOC);

    // The heading it points at carries the anchor the link resolves to.
    expect(container.querySelector('[data-md-anchor="the-promise"]')).not.toBeNull();

    const links = [...container.querySelectorAll('[data-testid="markdown-link"]')];
    fireEvent.click(links.find((el) => el.textContent === "the promise")!);

    await waitFor(() => expect(openPath).not.toHaveBeenCalled());
    expect(openUrl).not.toHaveBeenCalled();
    expect(useWorkspace.getState().markdownFile).toBe("/repo/docs/index.md");
  });

  it("resolves a path against the document it was written in", () => {
    expect(resolveAgainst("/repo/docs/index.md", "DESIGN.md")).toBe("/repo/docs/DESIGN.md");
    expect(resolveAgainst("/repo/docs/index.md", "../README.md")).toBe("/repo/README.md");
    expect(resolveAgainst("/repo/docs/index.md", "./a/b.md")).toBe("/repo/docs/a/b.md");
    expect(resolveAgainst("/repo/docs/index.md", "/etc/hosts")).toBe("/etc/hosts");
  });
});

describe("the document the testbed commits", () => {
  /**
   * `docs/RENDERING.md` as `scripts/testbed.sh` writes it.
   *
   * A pass by hand is a list of claims about this one file, and a fixture that
   * quietly stopped carrying a `javascript:` link would make every one of them
   * tickable while proving nothing. Read out of the script rather than copied
   * here, so the two cannot drift.
   */
  const fixture = (() => {
    const script = readFileSync(join(repoRoot(), "scripts", "testbed.sh"), "utf8");
    const start = script.indexOf("cat > docs/RENDERING.md <<'EOF'\n");
    expect(start, "the testbed no longer writes docs/RENDERING.md").toBeGreaterThan(-1);
    const body = script.slice(start + "cat > docs/RENDERING.md <<'EOF'\n".length);
    return body.slice(0, body.indexOf("\nEOF\n"));
  })();

  it("renders every construct the manual pass claims it does", async () => {
    const { container } = await open("/testbed/docs/RENDERING.md", fixture);

    // The table, with the escaped pipe still inside one cell rather than splitting it.
    const table = container.querySelector('[data-testid="markdown-table"]')!;
    expect(table.querySelectorAll("th").length).toBe(3);
    expect(table.querySelector("tbody tr")!.textContent).toContain("| sh");

    // Markup as text, nothing drawn.
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("onerror=alert(1)");

    // One refused link, named, and four that do something.
    const refused = container.querySelectorAll('[data-testid="markdown-refused-link"]');
    expect(refused.length).toBe(1);
    expect(refused[0]!.textContent).toContain("javascript:");
    expect(container.querySelectorAll('[data-testid="markdown-link"]').length).toBe(4);

    // The pixel is named rather than fetched, and the section link has a heading to
    // reach — the two boxes on that list that are easiest to tick without looking.
    expect(container.querySelector('[data-testid="markdown-image"]')!.textContent).toContain(
      "tracker.example.com",
    );
    expect(container.querySelector('[data-md-anchor="rendering"]')).not.toBeNull();
  });
});

describe("the two modes a document has", () => {
  const DOC = ["# Title", "", "One paragraph."].join("\n");

  it("opens in Preview, and Edit shows the characters the document was made from", async () => {
    const { container } = await open("/repo/modes.md", DOC);

    // Preview is what a document opens in: the reader pressed Open on a `.md` file, and
    // the rendering is the thing that is not available anywhere else in a terminal.
    expect(screen.getByTestId("file-mode-preview").getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("h1")!.textContent).toBe("Title");
    expect(screen.queryByTestId("file-editor")).toBeNull();

    fireEvent.click(screen.getByTestId("file-mode-edit"));

    // The source, exactly — the `#` that became a heading is a character again.
    expect(editorText()).toBe(DOC);
    expect(container.querySelector("h1")).toBeNull();
  });

  it("previews the unsaved edit rather than the file it came from", async () => {
    // The claim the name "Preview" makes. A rendering of the file on disk under a button
    // called Preview, while the box beside it holds something else, is the panel showing
    // one thing and about to write another.
    const { container } = await open("/repo/preview.md", DOC);
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    typeInEditor("# Rewritten\n\nAnd a second paragraph.\n");
    fireEvent.click(screen.getByTestId("file-mode-preview"));

    expect(container.querySelector("h1")!.textContent).toBe("Rewritten");
    expect(container.textContent).toContain("And a second paragraph.");
    expect(container.textContent).not.toContain("One paragraph.");
    // And it says which of the two it drew, rather than leaving the reader to notice.
    expect(container.textContent).toContain("Rendered from your unsaved edit");
  });

  it("keeps an unsaved edit through a mode switch and through closing the panel", async () => {
    const path = "/repo/kept.md";
    const view = await open(path, DOC);
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    typeInEditor("# Kept\n");

    // Preview and back: the mode is a rendering choice, not a decision about the buffer.
    fireEvent.click(screen.getByTestId("file-mode-preview"));
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    expect(editorText()).toBe("# Kept\n");

    // Closed, which unmounts the panel and everything React was holding for it, and
    // opened again from scratch. This is the press that would lose the work if the edit
    // lived in component state, and it is one press away from the reader at all times.
    fireEvent.click(screen.getByTestId("markdown-close"));
    expect(useWorkspace.getState().markdownFile).toBeNull();
    view.unmount();

    // Mounted by hand rather than through `open`, which waits for a rendered document:
    // this one comes back in Edit, and the box is the whole point of the case.
    useWorkspace.setState({ markdownFile: path });
    render(<MarkdownView />);
    // `editorMounted` and not `findByTestId`: the element is the div CodeMirror mounts
    // *into*, and the view arrives an effect later. `editorText()` below needs the view.
    await editorMounted(path);
    // Back in Edit rather than Preview: a panel that reopened on the rendering would be
    // hiding the work it had just gone to the trouble of keeping.
    expect(screen.getByTestId("file-mode-edit").getAttribute("aria-pressed")).toBe("true");
    expect(editorText()).toBe("# Kept\n");
    expect(screen.getByTestId("file-state").textContent).toContain("not in the file yet");
  });

  it("takes two presses to discard an edit, and offers the way back out of the first", async () => {
    await open("/repo/discard.md", DOC);
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    typeInEditor("# Gone?\n");

    fireEvent.click(screen.getByTestId("file-discard"));
    // Armed, not done: the edit is still there and the sentence says what pressing
    // through would cost.
    expect(editorText()).toBe("# Gone?\n");
    expect(screen.getByTestId("file-controls").textContent).toContain(
      "Tervin cannot bring it back",
    );

    fireEvent.click(screen.getByTestId("file-discard-cancel"));
    expect(editorText()).toBe("# Gone?\n");

    fireEvent.click(screen.getByTestId("file-discard"));
    fireEvent.click(screen.getByTestId("file-discard-confirm"));
    expect(editorText()).toBe(DOC);
    expect(screen.queryByTestId("file-discard")).toBeNull();
  });

  it("sends the file as it was read, so the host can see it change underneath", async () => {
    const write = vi
      .spyOn(api, "fsWriteText")
      .mockResolvedValue({ path: "/repo/save.md", bytes: 8 });
    await open("/repo/save.md", DOC);

    // Nothing changed yet, so there is nothing to write — and the reason is on screen
    // beside the control rather than only inside a tooltip a disabled button may not
    // open.
    expect((screen.getByTestId("file-save") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("file-state").textContent).toContain(
      "The file matches what is on screen",
    );

    fireEvent.click(screen.getByTestId("file-mode-edit"));
    typeInEditor("# Saved\n");
    fireEvent.click(screen.getByTestId("file-save"));

    // The second argument is the file exactly as it was read. That is what lets the host
    // refuse an edit made against a copy something else has since replaced.
    await waitFor(() => expect(write).toHaveBeenCalledWith("/repo/save.md", DOC, "# Saved\n"));
    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1)).toBe("Saved 8 bytes to /repo/save.md."),
    );
  });

  it("keeps the buffer when the host refuses the write, and says what it said", async () => {
    vi.spyOn(api, "fsWriteText").mockRejectedValue({
      code: "changed_on_disk",
      message:
        "/repo/raced.md has changed on disk since it was opened here — 40 bytes now, 24 " +
        "when it was opened. Nothing was written.",
    });
    await open("/repo/raced.md", DOC);
    fireEvent.click(screen.getByTestId("file-mode-edit"));
    typeInEditor("# Mine\n");
    fireEvent.click(screen.getByTestId("file-save"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1)).toContain("Nothing was written"),
    );
    // The outcome this panel may not have: an edit lost to a write that did not happen.
    expect(editorText()).toBe("# Mine\n");
    expect(screen.getByTestId("file-state").textContent).toContain("not in the file yet");
  });

  it("offers no editor for a document the host could not open for writing", async () => {
    const reason = "/repo/LICENSE.md cannot be written: Permission denied (os error 13)";
    const { container } = await open("/repo/LICENSE.md", DOC, reason);

    // No editor, no Save, and no toggle — an Edit button over a file Tervin cannot write
    // is a capability claimed and then withdrawn after somebody has typed into it.
    expect(screen.queryByTestId("file-editor")).toBeNull();
    expect(screen.queryByTestId("file-save")).toBeNull();
    expect(screen.queryByTestId("file-mode-edit")).toBeNull();
    expect(screen.queryByTestId("file-mode-preview")).toBeNull();
    // The host's own sentence, word for word: it is the only thing in the exchange that
    // knows this was a permission rather than a read-only disk.
    expect(screen.getByTestId("file-state").textContent).toBe(reason);
    // And the document is still shown. A file that cannot be edited is still readable.
    expect(container.querySelector("h1")!.textContent).toBe("Title");
  });
});

describe("what the panel does when the host will not read a file", () => {
  it("shows the host's own refusal instead of an empty document", async () => {
    vi.spyOn(api, "fsReadText").mockRejectedValue({
      code: "file_too_large",
      // Invented sizes — the claim here is that the panel draws the host's sentence
      // instead of an empty document, not what the cap is. The wording tracks the host's
      // so that nothing in the tree quotes a sentence it has stopped writing.
      message: "/repo/dump.md is 9999999 bytes; this panel opens at most 4194304",
    });
    useWorkspace.setState({ markdownFile: "/repo/dump.md" });
    render(<MarkdownView />);

    const refusal = await screen.findByTestId("markdown-refusal");
    expect(refusal.textContent).toContain("9999999");
    expect(refusal.textContent).toContain("4194304");
  });
});

describe("the file explorer's route into the viewer", () => {
  const file = (name: string): api.DirEntry => ({
    name,
    path: `/repo/${name}`,
    is_dir: false,
    hidden: false,
    ignored: false,
    symlink: false,
  });
  const ENTRIES: api.DirEntry[] = [file("README.md"), file("Cargo.toml")];

  beforeEach(() => {
    vi.spyOn(api, "fsListDir").mockResolvedValue(ENTRIES);
    writeToPane.mockReset();
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    useWorkspace.setState({
      markdownFile: null,
      // A pane to type at, so "the path was not typed" is a claim about what the
      // explorer did rather than about there being nowhere to type.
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

  it("offers the path menu on every file, not only on the ones it renders", async () => {
    // The claim is unchanged and only the affordance moved: whether Tervin can *show* a
    // file is the host's answer, established by reading, so the menu may not be withheld
    // on a guess from an extension. Every file row gets the same one.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    for (const name of ["README.md", "Cargo.toml"]) {
      fireEvent.contextMenu(screen.getByText(name).closest('[role="treeitem"]')!);
      expect(screen.getByTestId("explorer-menu").getAttribute("aria-label")).toBe(
        `Actions for ${name}`,
      );
      expect(screen.getByTestId("explorer-menu-copy")).not.toBeNull();
    }
  });

  it("copies the path from the menu, and opens nothing", async () => {
    render(<FileExplorer />);
    await screen.findByText("README.md");

    fireEvent.contextMenu(screen.getByText("README.md").closest('[role="treeitem"]')!);
    fireEvent.click(screen.getByTestId("explorer-menu-copy"));
    // The clipboard, not a pane. Copying and inserting at a prompt are two rows on the
    // menu now, and this is the one that reaches no shell at all.
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/repo/README.md"));
    expect(writeToPane).not.toHaveBeenCalled();
    // Instead of the row's own action, not as well as it. `contextmenu` raises no
    // `click`, so the row's open never ran, and one gesture does one thing.
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("opens nothing either when the menu is reached with the keyboard", async () => {
    render(<FileExplorer />);
    await screen.findByText("README.md");

    // Shift-F10 on the row is one key away from Return on the same row, which opens the
    // file. The opener stops the event for exactly that reason, and this is the assertion
    // that the two did not collapse: summoning the menu must leave the file shut.
    fireEvent.keyDown(screen.getByText("README.md").closest('[role="treeitem"]')!, {
      key: "F10",
      shiftKey: true,
    });
    expect(screen.getByTestId("explorer-menu")).not.toBeNull();
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("opens the file when the row itself is clicked, and writes to no pane", async () => {
    render(<FileExplorer />);
    const row = await screen.findByText("README.md");

    fireEvent.click(row);
    // The contract this slice reverses, asserted in its new direction: the press with
    // the larger target is the press with the smaller consequence, and nothing reaches a
    // shell from it.
    expect(useWorkspace.getState().markdownFile).toBe("/repo/README.md");
    expect(writeToPane).not.toHaveBeenCalled();
  });
});
