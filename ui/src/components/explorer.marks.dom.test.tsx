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
  const svg = row(name).querySelector('svg[data-slot="tree-mark"]');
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
  const svg = row(name).querySelector('svg[data-slot="tree-chevron"]');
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
      const svg = row(name).querySelector('svg[data-slot="tree-mark"]')!;
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
      // No `fill`, no colour of its own: it takes the row's ink, so an entry the tree is
      // deliberately keeping quiet does not get a loud mark.
      expect(svg.getAttribute("stroke")).toBe("currentColor");
      expect(svg.getAttribute("fill")).toBe("none");
    }
  });

  it("offers_every_row_action_on_a_menu_the_right_button_opens", async () => {
    // The two labelled buttons this replaced spent about 130px of a column that floors
    // at 180, so the filename, the only thing a tree row exists to show, was truncated
    // to make room for controls pressed once a session. `contextmenu` is a separate
    // event from `click`, which is why it can carry them without touching the row's own
    // act: the argument that ruled out a double-click and Return does not reach it.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    // Nothing in the row until it is asked for.
    expect(row("README.md").querySelector("button")).toBeNull();
    expect(screen.queryByTestId("explorer-menu")).toBeNull();

    fireEvent.contextMenu(row("README.md"));

    const menu = screen.getByTestId("explorer-menu");
    expect(menu.getAttribute("role")).toBe("menu");
    // Named for the row it acts on, so a rotor landing on it says which file.
    expect(menu.getAttribute("aria-label")).toBe("Actions for README.md");
    // Open is on the menu although the click already opens: a menu of only the
    // secondary acts asks the reader to know which act is primary before they can find
    // anything.
    for (const id of [
      "explorer-menu-open",
      "explorer-menu-copy",
      "explorer-menu-insert",
      "explorer-menu-reveal",
    ]) {
      expect(screen.getByTestId(id).getAttribute("role")).toBe("menuitem");
    }
  });

  it("a_directory_menu_omits_open_rather_than_showing_it_dim", async () => {
    // There is nothing to render for a directory, so the row that would do nothing is
    // absent. A dim row with no reason beside it is an instant reject, and the reason
    // here would have to be "this is a folder", which the icon already says.
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.contextMenu(row("src"));

    expect(screen.queryByTestId("explorer-menu-open")).toBeNull();
    // Reveal is still there: "show me this folder" is the commoner half of the request,
    // and revealing a directory selects it in its parent rather than opening it.
    expect(screen.getByTestId("explorer-menu-reveal")).not.toBeNull();
  });

  it("the_keyboard_opens_the_same_menu_the_pointer_does", async () => {
    // The half that makes replacing two visible buttons an even trade rather than a
    // loss. ACCESSIBILITY.md used to record those buttons as its one keyboard claim
    // resting on reading a stylesheet: they were `visibility: hidden` until `:hover` or
    // `:focus-within`, and jsdom computes neither, so nothing in this lane could see
    // whether the claim held. Shift-F10 is the WAI-ARIA binding and is testable here.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    fireEvent.keyDown(row("README.md"), { key: "F10", shiftKey: true });
    expect(screen.getByTestId("explorer-menu")).not.toBeNull();
    expect(screen.getByTestId("explorer-menu").getAttribute("aria-label")).toBe(
      "Actions for README.md",
    );
  });

  it("the_context_menu_key_opens_it_too_and_does_not_open_the_file", async () => {
    // The other key some keyboards carry. Asserted alongside the file staying shut,
    // because a keydown on the row is one `Enter` away from the row's own handler and
    // the two must not collapse into one press.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    fireEvent.keyDown(row("README.md"), { key: "ContextMenu" });

    expect(screen.getByTestId("explorer-menu")).not.toBeNull();
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("reads_the_same_on_agents_because_a_menu_does_not_depend_on_where_a_pane_is", async () => {
    // This used to assert that `where="agents"` changed a tooltip. The acts moved to a
    // menu and the menu names the file rather than the destination, so the claim is
    // inverted rather than deleted: `where` must NOT change what this says, or one of
    // the two surfaces is lying about the same act.
    render(<FileExplorer where="agents" />);
    await screen.findByText("README.md");

    fireEvent.contextMenu(row("README.md"));

    expect(screen.getByTestId("explorer-menu").getAttribute("aria-label")).toBe(
      "Actions for README.md",
    );
  });
});
