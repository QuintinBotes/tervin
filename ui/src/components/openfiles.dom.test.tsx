/**
 * @vitest-environment jsdom
 *
 * More than one file open at a time, which is what makes the panel a place to work
 * rather than a viewer you keep reopening.
 *
 * The store used to hold `markdownFile: string | null` and nothing else, so opening a
 * second file closed the first — including when the second was reached by following a
 * link out of the first, which is the one route where losing the file you came from is
 * most obviously wrong. It now holds a set and a selection, and these are the claims that
 * distinguish those two from one field with a longer type:
 *
 * - a file opened while another is open joins it rather than replacing it
 * - the selection moves and the set does not, so switching tabs is not opening and closing
 * - closing one tab leaves the rest, and closing the last closes the panel
 * - closing the panel clears the set, because an open file nobody is looking at is a file
 *   the host would go on watching
 *
 * The unsaved edit is asserted across all of it. `DRAFTS` is keyed by path and lives
 * outside React, so the interesting question is not whether it survives a remount — that
 * is proved in `markdown.dom.test.tsx` — but whether the panel hands the right buffer to
 * the right tab when there are several.
 *
 * The files are real files from this repository, read off disk, so a `mod.rs` collision in
 * the label test is a collision this tree actually produces.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { MarkdownView, openFileLabels } from "./MarkdownView";
import { editorMounted, editorText, typeInEditor } from "./editor.testing";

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

/** Three real files, none of them markdown, so each opens straight into the editor. */
const FILES = [
  join(REPO, "Cargo.toml"),
  join(REPO, "package.json"),
  join(REPO, "ui/src/lib/keymap.ts"),
];

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  // One read for every path, answering with the file that is actually there. Not a
  // fixture: the panel's job is to hold the file, so the file is the file. Re-installed
  // per case rather than once, because `restoreMocks` in `vite.config.ts` takes every
  // spy back after each one.
  vi.spyOn(api, "fsReadText").mockImplementation(async (path: string) => {
    const text = readFileSync(path, "utf8");
    return { path, bytes: Buffer.byteLength(text), text, not_writable: null };
  });
});

afterEach(() => {
  cleanup();
  useWorkspace.getState().setMarkdownFile(null);
});

/** Open a path and wait for the panel to be showing it. */
async function open(path: string) {
  useWorkspace.getState().setMarkdownFile(path);
  // By path, because the previous file's editor is still on screen for as long as it
  // takes React to re-render, and it answers to the same test id.
  await editorMounted(path);
}

/** The labels on the tab strip, in order, or null when there is no strip. */
function tabs(): string[] | null {
  const strip = screen.queryByTestId("file-tabs");
  if (!strip) return null;
  return [...strip.querySelectorAll('[data-testid="file-tab"]')].map((t) => t.textContent ?? "");
}

describe("a second file joins the first", () => {
  it("keeps both open and draws no strip until there are two", async () => {
    render(<MarkdownView />);
    await open(FILES[0]!);

    // One file is one file. A strip with a single tab in it is a second label for what
    // the header already names.
    expect(tabs()).toBeNull();
    expect(useWorkspace.getState().openFiles).toEqual([FILES[0]]);

    await open(FILES[1]!);
    expect(tabs()).toEqual(["Cargo.toml", "package.json"]);
    expect(useWorkspace.getState().openFiles).toEqual([FILES[0], FILES[1]]);
    // The second is the one on screen, because opening a file is a request to look at it.
    expect(useWorkspace.getState().markdownFile).toBe(FILES[1]);
  });

  it("selects a file that is already open rather than adding it twice", async () => {
    render(<MarkdownView />);
    await open(FILES[0]!);
    await open(FILES[1]!);
    await open(FILES[0]!);

    expect(useWorkspace.getState().openFiles).toEqual([FILES[0], FILES[1]]);
    expect(useWorkspace.getState().markdownFile).toBe(FILES[0]);
    // And the tabs did not reorder under the selection. A strip that moved the file you
    // just came back to would make the position of a tab mean nothing.
    expect(tabs()).toEqual(["Cargo.toml", "package.json"]);
  });

  it("gives each tab its own buffer, and switching does not disturb either", async () => {
    render(<MarkdownView />);
    await open(FILES[0]!);
    typeInEditor("# an edit to the manifest\n");
    await open(FILES[1]!);
    typeInEditor("{ \"edited\": true }\n");

    // Back to the first by pressing its tab rather than by opening it again, which is
    // the route the strip exists for.
    fireEvent.click(screen.getAllByTestId("file-tab")[0]!);
    await editorMounted(FILES[0]!);
    expect(editorText()).toBe("# an edit to the manifest\n");
    expect(screen.getByTestId("file-state").textContent).toContain("not in the file yet");

    fireEvent.click(screen.getAllByTestId("file-tab")[1]!);
    await editorMounted(FILES[1]!);
    expect(editorText()).toBe('{ "edited": true }\n');
  });
});

describe("closing one file and closing the panel", () => {
  it("leaves the others open and moves the selection to the tab on the left", async () => {
    render(<MarkdownView />);
    for (const path of FILES) await open(path);
    expect(tabs()).toHaveLength(3);

    // The third is selected, having been opened last. Closing it lands on the second.
    fireEvent.click(screen.getAllByTestId("file-tab-close")[2]!);
    expect(useWorkspace.getState().markdownFile).toBe(FILES[1]);
    expect(useWorkspace.getState().openFiles).toEqual([FILES[0], FILES[1]]);
  });

  it("does not move the selection when the file that closed was not the one on screen", async () => {
    render(<MarkdownView />);
    for (const path of FILES) await open(path);

    fireEvent.click(screen.getAllByTestId("file-tab-close")[0]!);
    // Still the third, which is what was on screen. A tab closing somewhere else in the
    // strip must not change the file somebody is reading.
    expect(useWorkspace.getState().markdownFile).toBe(FILES[2]);
    expect(useWorkspace.getState().openFiles).toEqual([FILES[1], FILES[2]]);
  });

  it("takes the strip away at one file, leaving the header's own Close", async () => {
    render(<MarkdownView />);
    await open(FILES[0]!);
    await open(FILES[1]!);

    fireEvent.click(screen.getAllByTestId("file-tab-close")[1]!);
    // One left, so the strip goes for the reason it appeared: a single tab is a second
    // label. What closes the panel from here is the control that always could.
    expect(tabs()).toBeNull();
    expect(screen.getByTestId("markdown-close").textContent).toBe("Close");

    fireEvent.click(screen.getByTestId("markdown-close"));
    expect(useWorkspace.getState().markdownFile).toBeNull();
    expect(useWorkspace.getState().openFiles).toEqual([]);
    expect(screen.queryByTestId("markdown-view")).toBeNull();
  });

  it("closes the panel when the last open file is closed, however it was reached", () => {
    // The store's own rule, asked of the store, because the strip is not the only way to
    // get here: a `closeFile` from anywhere has to leave the two fields agreeing, and the
    // panel mounts on `markdownFile` alone.
    const s = useWorkspace.getState();
    s.setMarkdownFile(FILES[0]!);
    s.closeFile(FILES[0]!);
    expect(useWorkspace.getState().markdownFile).toBeNull();
    expect(useWorkspace.getState().openFiles).toEqual([]);

    // And a path that is not open is not an error and changes nothing.
    s.setMarkdownFile(FILES[1]!);
    useWorkspace.getState().closeFile("/not/open.txt");
    expect(useWorkspace.getState().openFiles).toEqual([FILES[1]]);
    expect(useWorkspace.getState().markdownFile).toBe(FILES[1]);
  });

  it("empties the set when the panel closes, and says how many that is", async () => {
    render(<MarkdownView />);
    for (const path of FILES) await open(path);

    // The control names the number, because at three files "Close" would be one word for
    // an action that shuts three things.
    const closeAll = screen.getByTestId("markdown-close");
    expect(closeAll.textContent).toBe("Close all 3");
    fireEvent.click(closeAll);

    expect(useWorkspace.getState().openFiles).toEqual([]);
    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("brings a kept edit back when the file is opened again after the panel closed", async () => {
    render(<MarkdownView />);
    await open(FILES[0]!);
    typeInEditor("# still here\n");
    useWorkspace.getState().setMarkdownFile(null);
    cleanup();

    // The set went with the panel and the draft did not. That split is the whole reason
    // clearing the set costs nothing: the file is on disk and the edit is in `DRAFTS`.
    render(<MarkdownView />);
    await open(FILES[0]!);
    expect(editorText()).toBe("# still here\n");
  });
});

describe("what a tab is called", () => {
  it("is the file's own name where that is enough", () => {
    expect(openFileLabels(["/repo/Cargo.toml", "/repo/ui/src/App.tsx"])).toEqual([
      "Cargo.toml",
      "App.tsx",
    ]);
  });

  it("adds the directory above it where two files share a name", () => {
    // The case this repository produces constantly: ten crates, each with a `lib.rs`.
    expect(
      openFileLabels([
        "/repo/crates/tervin-core/src/lib.rs",
        "/repo/crates/git-service/src/lib.rs",
        "/repo/README.md",
      ]),
    ).toEqual(["src/lib.rs", "src/lib.rs", "README.md"]);
  });

  it("stops at one extra segment rather than growing until every label is unique", async () => {
    // Two `src/lib.rs` labels is a strip that has done what it can with one word, and
    // the whole path is in each tab's `title`. The alternative — the shortest unique
    // suffix — produces `crates/tervin-core/src/lib.rs` on a tab, and relabels tabs that
    // have nothing to do with the file being opened.
    render(<MarkdownView />);
    await open(FILES[0]!);
    await open(FILES[1]!);
    const titles = screen.getAllByTestId("file-tab").map((t) => t.getAttribute("title"));
    expect(titles).toEqual([FILES[0], FILES[1]]);
  });
});
