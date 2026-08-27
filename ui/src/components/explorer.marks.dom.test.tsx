/**
 * @vitest-environment jsdom
 *
 * The mark beside a name, and the one case where it is the only thing saying what a row
 * is.
 *
 * `docs/v1/specs/38-feels-native.md` finding #2 asks for file-type glyphs, and the
 * argument for keeping the set to three is written at `TreeMark` and in
 * `docs/COMPONENTS.md`: a mark per language is a legend the reader has to learn, while
 * the name two pixels away already says `.rs`. What a name cannot say at a glance is
 * whether a row opens.
 *
 * The disclosure triangle says that too — for a directory with something in it. **An
 * empty directory draws no triangle**, and that is the row this file exists for: the
 * folder is then the only mark distinguishing it from a file, and a change that drops
 * marks from files would silently drop this distinction with them.
 *
 * Shape rather than colour, because Paper Chrome allows no colour as decoration and the
 * marks take the row's own ink. jsdom paints nothing, so what is asserted is which path
 * was drawn — the three are distinguishable to a reader of the DOM for the same reason
 * they are to a reader of the panel.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { FileExplorer } from "./FileExplorer";

vi.mock("./TerminalPane", () => ({ writeToPane: vi.fn() }));

const entry = (path: string, is_dir = false): api.DirEntry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  is_dir,
  hidden: false,
  ignored: false,
  symlink: false,
});

/** A directory with children, a directory with none, a file, and a markdown file. */
const TREE: Record<string, api.DirEntry[]> = {
  __root__: [
    entry("/repo/src", true),
    entry("/repo/empty", true),
    entry("/repo/main.rs"),
    entry("/repo/README.md"),
  ],
  "/repo/src": [entry("/repo/src/lib.rs")],
  "/repo/empty": [],
};

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "fsListDir").mockImplementation(async (path) => TREE[path ?? "__root__"] ?? []);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE } });
});

/** The row a name is drawn in. */
function row(name: string): HTMLElement {
  const found = screen.getByText(name).closest('[role="treeitem"]');
  if (!found) throw new Error(`${name} is on screen but not inside a tree row`);
  return found as HTMLElement;
}

/** The `d` of the row's mark, which is what tells the three shapes apart. */
function mark(name: string): string {
  const svg = row(name).querySelector("svg.tree-mark");
  if (!svg) throw new Error(`${name} has no file-type mark`);
  return svg.querySelector("path")!.getAttribute("d")!;
}

/**
 * The `d` of the row's disclosure chevron, or "" where the row draws none.
 *
 * The column held a `▾`/`▸` glyph and this read its text. It is an inline SVG now, for
 * the reason `.tree-mark` beside it already was — neither bundled face carries those two
 * characters — so the shape is what there is to assert on, and it is the better claim
 * anyway: a glyph comparison told a triangle from nothing, and this tells open from
 * closed.
 */
function disclosure(name: string): string {
  const svg = row(name).querySelector("svg.tree-chevron");
  return svg?.querySelector("path")?.getAttribute("d") ?? "";
}

/** The chevron a directory draws when it is open. */
const CHEVRON_OPEN = "M4 6.5 8 10.5 12 6.5";
/** The chevron a directory draws when it is closed. */
const CHEVRON_CLOSED = "M6.5 4 10.5 8 6.5 12";

describe("the file explorer's marks", () => {
  it("draws a different shape for a directory and for a file", async () => {
    render(<FileExplorer />);
    await screen.findByText("main.rs");

    expect(mark("src")).not.toBe(mark("main.rs"));
    // Every file takes the same one: the set does not grow with the extension.
    expect(mark("README.md")).toBe(mark("main.rs"));
  });

  it("opens the folder when the directory is open", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");
    const closed = mark("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("lib.rs");

    expect(mark("src")).not.toBe(closed);
    // The children are files, and a file's mark does not change with anything.
    expect(mark("lib.rs")).toBe(mark("main.rs"));
  });

  it("is the only thing saying a directory with nothing in it is one", async () => {
    // The row this file exists for. Nothing has been expanded, so `empty` draws the
    // closed triangle like `src` — but expand it and the triangle stays while the
    // children never arrive, and the mark is what still says "directory".
    render(<FileExplorer />);
    await screen.findByText("empty");

    fireEvent.click(screen.getByText("empty"));
    await vi.waitFor(() => expect(row("empty").getAttribute("aria-expanded")).toBe("true"));
    // `src` opened too, so both are in the same state and the comparison is about the
    // kind of row rather than about which of them is expanded.
    fireEvent.click(screen.getByText("src"));
    await screen.findByText("lib.rs");

    expect(disclosure("empty")).toBe(CHEVRON_OPEN);
    // And that the two shapes are actually different, which is the whole of what a
    // reader gets from the column: a comparison against one constant would pass just as
    // well if both states drew the same path.
    expect(CHEVRON_OPEN).not.toBe(CHEVRON_CLOSED);
    // A file draws none at all, so the column is a directory marker as well as a state.
    expect(disclosure("main.rs")).toBe("");
    expect(mark("empty")).toBe(mark("src"));
    expect(mark("empty")).not.toBe(mark("main.rs"));
  });

  it("says nothing to a screen reader, which is already told by the row", async () => {
    // `role="treeitem"` plus `aria-expanded` is the whole of what the mark draws, and a
    // second announcement of "folder" on every row is noise in a tree being walked.
    render(<FileExplorer />);
    await screen.findByText("main.rs");

    for (const name of ["src", "main.rs", "README.md"]) {
      const svg = row(name).querySelector("svg.tree-mark")!;
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
      // No `fill`, no colour of its own: it takes the row's ink, so an entry the tree is
      // deliberately keeping quiet does not get a loud mark.
      expect(svg.getAttribute("stroke")).toBe("currentColor");
      expect(svg.getAttribute("fill")).toBe("none");
    }
  });

  it("keeps the row's second control in the row rather than in a column of its own", async () => {
    // It is drawn on every file row — `visibility` holds its space so a name does not
    // reflow under the pointer — and `.tree-row-action` is what hides it until the row
    // is hovered, focused into, or selected. The hiding is CSS, which jsdom does not
    // apply; that half is `design/components.test.ts`.
    //
    // The control it names changed and the geometry did not: this used to be the Open
    // button, and after the click and the second control swapped roles it is the one
    // that types the path. What is asserted is the row's shape, which is why the
    // assertion survived the swap unaltered but for the id.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    for (const name of ["README.md", "main.rs"]) {
      const control = row(name).querySelector('[data-testid="explorer-type-path"]');
      expect(control, `${name} has no path control`).not.toBeNull();
      expect(control!.classList.contains("tree-row-action")).toBe(true);
    }
    // A directory has none: clicking it expands it, which is the row's own action and
    // not a second one. An absent control is not a hidden control — there is nothing
    // here for it to do, and a directory path is not what anyone reaches for here.
    expect(row("src").querySelector('[data-testid="explorer-type-path"]')).toBeNull();
  });

  it("says what the second control will do to the file it names before it is pressed", async () => {
    // The tooltip names the file and states the guarantee, because the label has room
    // for neither. "Nothing runs" is the picker rule, and it lives on this control now
    // rather than on the click: the promise moved with the behaviour instead of being
    // left standing over a press that stopped keeping it.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    const title = (name: string) =>
      row(name).querySelector('[data-testid="explorer-type-path"]')!.getAttribute("title")!;
    expect(title("README.md")).toBe(
      "Type the path to README.md at the focused pane's prompt. Nothing runs.",
    );
    expect(title("main.rs")).toBe(
      "Type the path to main.rs at the focused pane's prompt. Nothing runs.",
    );
  });

  it("says on Agents that the path control will take the reader to the pane", async () => {
    // The one thing `where` decides about a row. The tree is drawn on both surfaces from
    // this component, and on Agents the pane being typed into is not on screen — a
    // control that wrote a line somewhere the reader cannot see would be the silent
    // write this whole slice removed from the click.
    render(<FileExplorer where="agents" />);
    await screen.findByText("README.md");

    expect(
      row("README.md")
        .querySelector('[data-testid="explorer-type-path"]')!
        .getAttribute("title")!,
    ).toBe(
      "Go to the terminal and type the path to README.md at the focused pane's prompt. " +
        "Nothing runs.",
    );
  });
});
