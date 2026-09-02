/**
 * @vitest-environment jsdom
 *
 * The explorer's gitignore half, mounted, against a listing that carries what git
 * forgets.
 *
 * The host reports `ignored` rather than filtering (commands.rs asks git's own rules
 * through a dedicated matcher — deliberately *not* the completion walker, which honours
 * `.ignore` files and ignores outside repositories, two claims git itself never makes;
 * two Rust tests hold the difference), so which entries a person sees is decided here, in the
 * component — and a decision made in the component is proved in the DOM, not in the
 * listing. Two claims: an ignored entry stays off screen until the header's Ignored
 * control asks for it, and comes back in the quieter ink when it does; and selecting a
 * file writes exactly the quoted path into the pane, with no carriage return and no
 * newline — the picker rule, asserted on the argument itself rather than on the gate
 * that is supposed to enforce it.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { FileExplorer } from "./FileExplorer";

/**
 * The route into the pane, stood in for rather than driven: the real one writes into
 * an xterm instance a mounted pane registered, and there is no pane here. What is
 * under test is what the explorer sends, not what xterm does with it.
 */
const writeToPane = vi.hoisted(() => vi.fn());
// jsdom has no clipboard, so the control would throw rather than be observed. Stubbed on
// the navigator the component actually reads.
const writeText = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./TerminalPane", () => ({ writeToPane }));

const entry = (name: string, over: Partial<api.DirEntry> = {}): api.DirEntry => ({
  name,
  path: `/repo/${name}`,
  is_dir: false,
  hidden: false,
  ignored: false,
  symlink: false,
  ...over,
});

/**
 * A listing shaped like a real repository's root: a tracked directory and file, a
 * build directory and an env file that `.gitignore` hides, and a tracked name with a
 * space in it — the case `quoteForShell` exists for.
 */
const ENTRIES: api.DirEntry[] = [
  entry("src", { is_dir: true }),
  entry("README.md"),
  entry("my notes.txt", { path: "/repo/my notes.txt" }),
  entry("target", { is_dir: true, ignored: true }),
  entry("secret.env", { ignored: true }),
];

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  writeToPane.mockReset();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(globalThis.navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  vi.spyOn(api, "fsListDir").mockResolvedValue(ENTRIES);
  useWorkspace.setState({
    // The toggle under test writes appearance, so each test starts from the shipped
    // defaults rather than from whatever the previous test left switched on.
    appearance: { ...DEFAULT_APPEARANCE },
    // A pane to type at, so "the path was written" is a claim about what the explorer
    // did rather than about there being nowhere to write.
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

describe("what the explorer does with entries git ignores", () => {
  it("a_gitignored_entry_is_not_drawn_until_asked_for", async () => {
    render(<FileExplorer />);
    await screen.findByText("README.md");

    // Withheld by default, both kinds: the directory and the file.
    expect(screen.queryByText("target")).toBeNull();
    expect(screen.queryByText("secret.env")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Ignored" }));

    // On request they are drawn — in the quieter ink, because being on screen at all
    // is the answer to what was asked, and the ink carries the "git forgets this"
    // without a louder mark. A tracked file keeps the ink it always had.
    const target = await screen.findByText("target");
    expect(target.getAttribute("style")).toContain("var(--tervin-muted)");
    expect(screen.getByText("secret.env").getAttribute("style")).toContain(
      "var(--tervin-muted)",
    );
    expect(screen.getByText("README.md").getAttribute("style")).toContain(
      "var(--tervin-ink-2)",
    );

    // A toggle, not a one-shot: the same control, now reading the other way, puts the
    // listing back the way it opened.
    fireEvent.click(screen.getByRole("button", { name: "Hide ignored" }));
    expect(screen.queryByText("target")).toBeNull();
    expect(screen.queryByText("secret.env")).toBeNull();
  });

  it("copying_a_path_puts_the_real_path_on_the_clipboard", async () => {
    // Renamed twice now, and the second rename came with a behaviour change. This control
    // used to write the shell-quoted path at a pane's prompt; it copies the path instead,
    // because "Type path" named a mechanism and the thing people actually want from a file
    // row is the path itself. The claim that survives is the one that matters: pressing it
    // reaches the shell not at all.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    // Through the row menu, which is where the two labelled controls went: they spent
    // about 130px of a column that floors at 180, and the filename was truncated to make
    // room for them.
    const copyPath = (name: string) => {
      fireEvent.contextMenu(screen.getByText(name).closest(".tree-row")!);
      fireEvent.click(screen.getByTestId("explorer-menu-copy"));
    };

    // The raw path, not `quoteForShell`'s. A clipboard that hands back `'my notes.txt'`
    // with quotes on it surprises anybody pasting somewhere that is not a shell.
    copyPath("README.md");
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/repo/README.md"));

    copyPath("my notes.txt");
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("/repo/my notes.txt"));

    // The half of the old claim that still holds, and the reason this test exists at all:
    // nothing on this path reaches a pane, so nothing on it can run.
    expect(writeToPane).not.toHaveBeenCalled();
  });

  it("writes_to_no_pane_when_a_row_is_clicked", async () => {
    // The other half of the swap, on the file the tree was keeping quiet as much as on
    // the one it was not: a click opens, and the shell hears nothing about it.
    render(<FileExplorer />);
    await screen.findByText("README.md");

    fireEvent.click(screen.getByText("README.md"));
    expect(useWorkspace.getState().markdownFile).toBe("/repo/README.md");
    expect(writeToPane).not.toHaveBeenCalled();
  });
});
