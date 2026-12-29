/**
 * @vitest-environment jsdom
 *
 * Making, renaming and trashing from the tree (#989). The host is a stand-in here;
 * `crates/tervin-app/tests/file_ops.rs` holds what each command does to real files.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { DRAFTS, noteReal } from "./drafts";
import { FileExplorer } from "./FileExplorer";

vi.mock("./TerminalPane", () => ({ writeToPane: vi.fn(), paneWriteRefusal: vi.fn() }));

const entry = (path: string, is_dir = false): api.DirEntry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  is_dir,
  hidden: false,
  ignored: false,
  symlink: false,
});

let tree: Record<string, api.DirEntry[]>;
const notices = () => useWorkspace.getState().notices.map((n) => JSON.stringify(n)).join("\n");

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  DRAFTS.clear();
  tree = {
    "/repo": [entry("/repo/src", true), entry("/repo/main.rs")],
    "/repo/src": [entry("/repo/src/lib.rs")],
  };
  vi.spyOn(api, "fsListDir").mockImplementation(async (path) => {
    const found = tree[path ?? "/repo"];
    if (!found) throw new Error(`${path} was listed and is not there`);
    return found;
  });
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    environment: { project_root: "/repo", home: "/home/me" } as never,
    openFiles: [],
    markdownFile: null,
    notices: [],
  });
});

/** Open the row menu on `name` and press one of its rows. */
async function choose(name: string, action: string) {
  const row = (await screen.findByText(name)).closest('[role="treeitem"]')!;
  fireEvent.contextMenu(row);
  press(`explorer-menu-${action}`);
}

/** As a mouse does it: the press comes first, and it can take the thing away. */
function press(id: string) {
  fireEvent.mouseDown(screen.getByTestId(id));
  fireEvent.click(screen.getByTestId(id));
}

const go = () => screen.getByTestId("explorer-change-go") as HTMLButtonElement;
const type = (value: string) =>
  fireEvent.change(screen.getByTestId("explorer-change-name"), { target: { value } });

describe("changing files from the tree", () => {
  it("makes a file in the folder pressed, opens the folder and shows the file", async () => {
    const create = vi.spyOn(api, "fsCreate").mockImplementation(async (dir, name) => {
      tree["/repo/src"]!.push(entry(`${dir}/${name}`));
      return `${dir}/${name}`;
    });
    render(<FileExplorer />);
    await choose("src", "file");
    expect(go().disabled).toBe(true);
    expect(go().title).toBe("Type a new name first.");
    type("new.rs");
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(go());
    await screen.findByText("new.rs");
    expect(create).toHaveBeenCalledExactlyOnceWith("/repo/src", "new.rs", false);
    expect(screen.queryByTestId("explorer-change")).toBeNull();
  });

  it("makes a folder beside a file, and at the root from the header", async () => {
    const create = vi.spyOn(api, "fsCreate").mockResolvedValue("");
    render(<FileExplorer />);
    await choose("main.rs", "folder");
    type("docs");
    fireEvent.submit(screen.getByTestId("explorer-change"));
    await waitFor(() => expect(create).toHaveBeenCalledWith("/repo", "docs", true));
    await waitFor(() => expect(screen.queryByTestId("explorer-change")).toBeNull());

    fireEvent.click(screen.getByTestId("explorer-new-terminal"));
    // The folder the tree lists is made in from here, and not renamed or trashed.
    expect(screen.queryByTestId("explorer-menu-trash")).toBeNull();
    press("explorer-menu-file");
    type("notes");
    fireEvent.click(go());
    await waitFor(() => expect(create).toHaveBeenLastCalledWith("/repo", "notes", false));
  });

  it("keeps an open folder open under its new name, and its unsaved edits with it", async () => {
    const rename = vi.spyOn(api, "fsRename").mockImplementation(async () => {
      tree["/repo"] = [entry("/repo/lib", true), entry("/repo/main.rs")];
      tree["/repo/lib"] = [entry("/repo/lib/lib.rs")];
      delete tree["/repo/src"];
      return "/repo/lib";
    });
    DRAFTS.set("/repo/src/lib.rs", "edited");
    DRAFTS.set("/repo/src-other", "not in it");
    render(<FileExplorer />);
    fireEvent.click(await screen.findByText("src"));
    await screen.findByText("lib.rs");
    await choose("src", "rename");
    expect(screen.getByTestId("explorer-change-unsaved").textContent).toContain("still not saved");
    type("lib");
    fireEvent.click(go());
    await screen.findByText("lib");
    await screen.findByText("lib.rs");
    expect(rename).toHaveBeenCalledExactlyOnceWith("/repo/src", "lib");
    expect([...DRAFTS]).toEqual([
      ["/repo/src-other", "not in it"],
      ["/repo/lib/lib.rs", "edited"],
    ]);
    // Nothing was asked of the name that is gone.
    expect(notices()).not.toContain("is not there");
  });

  it("a_pane_on_a_renamed_file_follows_it_with_its_unsaved_edit", async () => {
    vi.spyOn(api, "fsRename").mockResolvedValue("/repo/new.rs");
    render(<FileExplorer />);
    act(() => useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null }));
    await choose("main.rs", "split");
    const [pane] = Object.values(useWorkspace.getState().panes);
    expect(pane!.content).toEqual({ kind: "file", path: "/repo/main.rs" });
    act(() => void DRAFTS.set("/repo/main.rs", "edited"));
    await choose("main.rs", "rename");
    type("new.rs");
    fireEvent.click(go());
    await waitFor(() =>
      expect(useWorkspace.getState().panes[pane!.id]).toMatchObject({
        content: { path: "/repo/new.rs" },
        title: "new.rs",
      }),
    );
    expect(DRAFTS.get("/repo/new.rs")).toBe("edited");
    useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null });
  });

  it("does not let one unsaved edit replace another", async () => {
    const rename = vi.spyOn(api, "fsRename");
    DRAFTS.set("/repo/main.rs", "this one");
    DRAFTS.set("/repo/gone.rs", "of a file that went");
    render(<FileExplorer />);
    await choose("main.rs", "rename");
    type("gone.rs");
    fireEvent.click(go());
    expect(rename).not.toHaveBeenCalled();
    expect(notices()).toContain("Nothing was renamed");
    expect(DRAFTS.get("/repo/gone.rs")).toBe("of a file that went");
  });

  it("asks before the Trash, says what is not in it, and drops the edit only then", async () => {
    const trash = vi.spyOn(api, "fsTrash").mockResolvedValue(undefined);
    DRAFTS.set("/repo/main.rs", "edited");
    useWorkspace.setState({ openFiles: ["/repo/main.rs"], markdownFile: "/repo/main.rs" });
    render(<FileExplorer />);
    await choose("main.rs", "trash");
    expect(screen.getByTestId("explorer-change-unsaved").textContent).toContain("cannot bring it back");
    expect(document.activeElement).toBe(screen.getByTestId("explorer-change-cancel"));
    fireEvent.click(screen.getByTestId("explorer-change-cancel"));
    expect(trash).not.toHaveBeenCalled();
    expect(DRAFTS.has("/repo/main.rs")).toBe(true);

    await choose("main.rs", "trash");
    fireEvent.click(go());
    await waitFor(() => expect(DRAFTS.has("/repo/main.rs")).toBe(false));
    expect(trash).toHaveBeenCalledExactlyOnceWith("/repo/main.rs");
    expect(useWorkspace.getState().openFiles).toEqual([]);
  });

  it("keeps the bar, the name and the edit when the host refuses", async () => {
    vi.spyOn(api, "fsTrash").mockRejectedValue({ code: "not_trashed", message: "there is no Trash here" });
    DRAFTS.set("/repo/main.rs", "edited");
    render(<FileExplorer />);
    await choose("main.rs", "trash");
    await act(async () => fireEvent.click(go()));
    expect(notices()).toContain("there is no Trash here");
    expect(screen.getByTestId("explorer-change")).toBeTruthy();
    expect(DRAFTS.get("/repo/main.rs")).toBe("edited");
  });

  it("closes the menu on a press anywhere else", async () => {
    render(<FileExplorer />);
    fireEvent.contextMenu((await screen.findByText("main.rs")).closest('[role="treeitem"]')!);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId("explorer-menu")).toBeNull();
  });

  it("keeps an edit made while the Trash was being asked, and says where it is", async () => {
    let finish = () => {};
    vi.spyOn(api, "fsTrash").mockReturnValue(new Promise((done) => (finish = () => done(undefined))));
    DRAFTS.set("/repo/main.rs", "edited");
    render(<FileExplorer />);
    await choose("main.rs", "trash");
    fireEvent.click(go());
    expect(screen.getByTestId("explorer-change-busy").textContent).toContain("waiting for the answer");
    // It is on its way: neither way out of the bar calls it off.
    expect((screen.getByTestId("explorer-change-cancel") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByTestId("explorer-change"), { key: "Escape" });
    expect(screen.getByTestId("explorer-change")).toBeTruthy();
    DRAFTS.set("/repo/main.rs", "typed since");
    await act(async () => finish());
    expect(DRAFTS.get("/repo/main.rs")).toBe("typed since");
    expect(notices()).toContain("still holds an unsaved edit under /repo/main.rs");
  });

  it("does not replace an edit that appeared under the new name during a rename", async () => {
    vi.spyOn(api, "fsRename").mockImplementation(async () => {
      DRAFTS.set("/repo/new.rs", "typed there");
      return "/repo/new.rs";
    });
    DRAFTS.set("/repo/main.rs", "edited");
    render(<FileExplorer />);
    await choose("main.rs", "rename");
    type("new.rs");
    await act(async () => fireEvent.click(go()));
    expect(DRAFTS.get("/repo/new.rs")).toBe("typed there");
    expect(DRAFTS.get("/repo/main.rs")).toBe("edited");
    expect(notices()).toContain("still holds an unsaved edit under /repo/main.rs");
  });

  it("asks about an edit that was opened through a link to the file", async () => {
    vi.spyOn(api, "fsRename").mockResolvedValue("/repo/new.rs");
    noteReal("/repo/link.rs", "/repo/main.rs");
    DRAFTS.set("/repo/link.rs", "edited");
    render(<FileExplorer />);
    await choose("main.rs", "trash");
    expect(screen.getByTestId("explorer-change-unsaved")).toBeTruthy();
    fireEvent.click(screen.getByTestId("explorer-change-cancel"));
    await choose("main.rs", "rename");
    type("new.rs");
    await act(async () => fireEvent.click(go()));
    expect([...DRAFTS]).toEqual([["/repo/new.rs", "edited"]]);
  });

  it("spells out a hidden character in the name being typed", async () => {
    render(<FileExplorer />);
    await choose("main.rs", "rename");
    expect(screen.queryByTestId("explorer-change-reads")).toBeNull();
    type("a\u202Etxt.exe");
    expect(screen.getByTestId("explorer-change-reads").textContent).toContain("U+202E");
  });

  it("names a character in a file's name that would reorder the question", async () => {
    tree["/repo"] = [entry("/repo/a\u202Etxt.exe")];
    render(<FileExplorer />);
    await choose("a\u202Etxt.exe", "trash");
    expect(screen.getByTestId("explorer-change").textContent).toContain("U+202E");
  });
});

it("a_file_is_attached_by_its_path_and_a_folder_is_not_offered", async () => {
  useWorkspace.setState({ stagedAttachments: [], surface: "terminal" });
  render(<FileExplorer />);
  fireEvent.contextMenu((await screen.findByText("src")).closest('[role="treeitem"]')!);
  expect(screen.queryByTestId("explorer-menu-agent")).toBeNull();
  await choose("main.rs", "agent");
  expect(useWorkspace.getState().stagedAttachments).toEqual([{ kind: "file", path: "/repo/main.rs" }]);
  expect(useWorkspace.getState().surface).toBe("agents");
});
