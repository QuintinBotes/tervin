/**
 * @vitest-environment jsdom
 *
 * A file that changed on disk while it was open, and what the panel does about it.
 *
 * A conflict used to be found only at Save, which is the worst moment it could be found:
 * somebody can edit for ten minutes against a file an agent rewrote in the first thirty
 * seconds, and the first they hear of it is a refusal with all of that typing behind it.
 * The refusal is right and stays — the host still compares the whole file byte for byte
 * before it writes — but this is the half that arrives in time to be worth something.
 *
 * ## The two branches, and why they are not the same question
 *
 * **A clean buffer has nothing to lose**, so the new version is loaded without asking.
 * Asking somebody whether they would like the file they are reading to be the file that
 * is on disk is a question with one answer, and the alternative is a panel showing a
 * stale copy under a notice, which is a panel showing something untrue about a file it
 * is about to let you edit.
 *
 * **A dirty buffer is a decision, and only a person can take it.** Both versions are put
 * in front of the reader and nothing is merged — a merge is a claim that two edits
 * compose, which nothing here has checked — and no branch loses the edit without a
 * confirmation that says Tervin cannot bring it back.
 *
 * ## What is real here and what is stood in for
 *
 * The files are real files in a real temporary directory, really rewritten between the
 * open and the assertion, and the panel reads them with the real `fsReadText` path
 * standing in for the IPC hop only. What cannot be real in jsdom is the host: there is no
 * Rust process to stat anything, so `fsWatchOpen` and the `file://changed` feed are
 * stood in for, and the event this file emits is the exact `OpenFileChanged` shape
 * `crates/tervin-app/src/open_files.rs` serialises.
 *
 * That the host actually notices, actually attributes, and actually refuses to watch what
 * it cannot is proved where it lives — `crates/tervin-app/tests/open_file_watch.rs`,
 * against real files and a real poll. What is proved here is the half that cannot be:
 * what the panel draws, what it offers, and which version of the file each press leaves
 * behind.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { MarkdownView } from "./MarkdownView";
import { editorMounted, editorText, typeInEditor } from "./editor.testing";

/** A directory this file owns, cleaned up whatever the cases do. */
let scratch: string;

/** The handler the panel registered on `file://changed`, so a case can move a file. */
let feed: ((moved: api.OpenFileChanged) => void) | null = null;

/** Every path the panel asked the host to watch, and the baseline it passed. */
let watching: Map<string, string>;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  scratch = mkdtempSync(join(tmpdir(), "tervin-file-watch-"));
  watching = new Map();
  feed = null;

  // The read is the real one, minus the hop: whatever is on disk right now.
  vi.spyOn(api, "fsReadText").mockImplementation(async (path: string) => {
    const text = readFileSync(path, "utf8");
    return { path, bytes: Buffer.byteLength(text), text, not_writable: null };
  });
  vi.spyOn(api, "fsWatchOpen").mockImplementation(async (path: string, expected: string) => {
    watching.set(path, expected);
    return { path, watching: true, not_watching: null, state: "as_opened" as const };
  });
  vi.spyOn(api, "fsWatchClose").mockImplementation(async (path: string) => watching.delete(path));
  vi.spyOn(api, "on").mockImplementation(async (event: string, handler: (p: never) => void) => {
    if (event === api.FILE_CHANGED_EVENT) feed = handler as (m: api.OpenFileChanged) => void;
    return () => {
      feed = null;
    };
  });

  // Mounted once per case, before any file is open. The panel draws nothing until it is
  // given a path, so this is the whole of the setup and every case opens its own files
  // into the same mounted panel — which is also what the product does.
  render(<MarkdownView />);
});

afterEach(() => {
  cleanup();
  useWorkspace.getState().setMarkdownFile(null);
  rmSync(scratch, { recursive: true, force: true });
});

/** Write a real file, open it in the panel, and wait for the editor over it. */
async function openWith(name: string, text: string): Promise<string> {
  const path = join(scratch, name);
  writeFileSync(path, text);
  useWorkspace.getState().setMarkdownFile(path);
  await editorMounted(path);
  // The watch is registered from the read's `then`, so it lands a tick after the editor.
  await waitFor(() => expect(watching.has(path)).toBe(true));
  return path;
}

/** Rewrite the file on disk and tell the panel what the host would have told it. */
async function rewrite(path: string, text: string, attribution?: Partial<api.ChangeAttribution>) {
  writeFileSync(path, text);
  await waitFor(() => expect(feed).not.toBeNull());
  feed!({
    path,
    state: "differs",
    bytes: Buffer.byteLength(text),
    ts: new Date().toISOString(),
    attribution: {
      confidence: "unattributed",
      threads: [],
      sentence: "",
      ...attribution,
    },
  });
}

describe("watching only what is open", () => {
  it("registers the file it read, against the text it read", async () => {
    const path = await openWith("watched.txt", "one\ntwo\n");
    // The baseline is the panel's own copy and not a fresh read. The host's comment says
    // why in full: a read taken at registration would adopt whatever an agent had already
    // written, and that change would then never be reported.
    expect(watching.get(path)).toBe("one\ntwo\n");
  });

  it("watches every open file and stops watching one whose tab closes", async () => {
    const first = await openWith("first.txt", "first\n");
    const second = await openWith("second.txt", "second\n");
    expect([...watching.keys()].sort()).toEqual([first, second].sort());

    useWorkspace.getState().closeFile(first);
    await waitFor(() => expect([...watching.keys()]).toEqual([second]));
  });

  it("stops watching everything when the panel closes", async () => {
    await openWith("a.txt", "a\n");
    await openWith("b.txt", "b\n");
    expect(watching.size).toBe(2);

    useWorkspace.getState().setMarkdownFile(null);
    cleanup();
    await waitFor(() => expect(watching.size).toBe(0));
  });

  it("says so when the host will not watch a file, rather than looking like it is", async () => {
    vi.spyOn(api, "fsWatchOpen").mockResolvedValue({
      path: "/x",
      watching: false,
      not_watching: "Tervin watches at most 32 open files and is already watching that many.",
      state: null,
    });
    const path = join(scratch, "unwatched.txt");
    writeFileSync(path, "one\n");
    useWorkspace.getState().setMarkdownFile(path);
    await editorMounted(path);

    const said = await screen.findByTestId("file-not-watched");
    expect(said.textContent).toContain("already watching that many");
    // And the sentence says what is still true, because the save-time check is
    // untouched: a false costs the early warning and nothing else.
    expect(said.textContent).toContain("refuses to write over somebody else's edit");
  });
});

describe("a clean buffer", () => {
  it("takes the new version without asking, and says that it did", async () => {
    const path = await openWith("clean.txt", "one\ntwo\nthree\n");
    await rewrite(path, "one\nrewritten\nthree\n");

    await waitFor(() => expect(editorText()).toBe("one\nrewritten\nthree\n"));
    // No question was asked, because there was one answer. What is drawn instead is the
    // fact, so a reader can tell a file that changed from a file they misread.
    expect(screen.queryByTestId("file-conflict")).toBeNull();
    expect(screen.getByTestId("file-state").textContent).toContain(
      "changed on disk and the panel reloaded it",
    );
  });

  it("moves the watch baseline with the reload, so the same change is not reported twice", async () => {
    const path = await openWith("rebaselined.txt", "one\n");
    await rewrite(path, "two\n");
    await waitFor(() => expect(editorText()).toBe("two\n"));
    // Without this the file on disk no longer matches the baseline the watch was
    // registered against, and every tick from here reports the same change again.
    await waitFor(() => expect(watching.get(path)).toBe("two\n"));
  });

  it("takes the line back off the state row as soon as the reader types", async () => {
    const path = await openWith("acted.txt", "one\n");
    await rewrite(path, "two\n");
    await waitFor(() =>
      expect(screen.getByTestId("file-state").textContent).toContain("panel reloaded it"),
    );

    typeInEditor("two\nand mine\n");
    expect(screen.getByTestId("file-state").textContent).not.toContain("panel reloaded it");
  });
});

describe("a dirty buffer", () => {
  it("keeps the edit, says what changed, and decides nothing", async () => {
    const path = await openWith("dirty.txt", "one\ntwo\nthree\n");
    typeInEditor("one\nmine\nthree\n");
    await rewrite(path, "one\ntheirs\nthree\nfour\n");

    const band = await screen.findByTestId("file-conflict");
    expect(band.textContent).toContain("changed on disk while you were editing it");
    // What changed, in the terms the panel can stand behind: counts from the alignment it
    // actually computed, not an estimate and not a byte difference.
    await waitFor(() =>
      expect(screen.getByTestId("file-conflict-what").textContent).toContain(
        "2 lines added and 1 removed",
      ),
    );

    // And nothing happened to either version. The edit is untouched, the file is
    // untouched, and no control did anything on its own.
    expect(editorText()).toBe("one\nmine\nthree\n");
    expect(readFileSync(path, "utf8")).toBe("one\ntheirs\nthree\nfour\n");
  });

  it("names the Thread when the host could, and says nothing extra when it could not", async () => {
    const path = await openWith("attributed.txt", "one\n");
    typeInEditor("mine\n");
    await rewrite(path, "theirs\n", {
      confidence: "worktree",
      sentence: "Claude Code is the only Thread working in this checkout (tervin/4f21a9).",
    });

    const band = await screen.findByTestId("file-conflict-what");
    // The host's sentence verbatim. It is already calibrated to what can be claimed —
    // "is the only Thread working in it" against "may have changed it" — and the panel
    // composing its own from the fields would be re-taking that decision.
    expect(band.textContent).toContain("is the only Thread working in this checkout");
  });

  it("keeps mine by making theirs the version a save replaces", async () => {
    const path = await openWith("keep.txt", "one\n");
    typeInEditor("mine\n");
    await rewrite(path, "theirs\n");
    await screen.findByTestId("file-keep-mine");

    const wrote = vi
      .spyOn(api, "fsWriteText")
      .mockResolvedValue({ path, bytes: 5 });
    fireEvent.click(screen.getByTestId("file-keep-mine"));

    // The edit is still exactly the edit, and the band is gone because the question has
    // been answered.
    expect(editorText()).toBe("mine\n");
    await waitFor(() => expect(screen.queryByTestId("file-conflict")).toBeNull());

    // And the save that follows is not refused. `expected` is now their version, which is
    // what is actually on disk — the whole point of the press, and the thing that would
    // otherwise send the panel a conflict it had already resolved.
    fireEvent.click(screen.getByTestId("file-save"));
    await waitFor(() => expect(wrote).toHaveBeenCalledWith(path, "theirs\n", "mine\n"));
  });

  it("takes theirs only after a confirmation that says the edit cannot come back", async () => {
    const path = await openWith("take.txt", "one\n");
    typeInEditor("mine\n");
    await rewrite(path, "theirs\n");
    await screen.findByTestId("file-take-theirs");

    fireEvent.click(screen.getByTestId("file-take-theirs"));
    // Armed, not done. The edit is still there and the sentence says what pressing
    // through costs, which is the shape Review's revert and the panel's own Discard use.
    expect(editorText()).toBe("mine\n");
    expect(screen.getByTestId("file-take-ask").textContent).toContain("Tervin cannot bring it back");

    // The way back out of an armed control, without pressing the destructive one.
    fireEvent.click(screen.getByTestId("file-take-cancel"));
    expect(editorText()).toBe("mine\n");
    expect(screen.queryByTestId("file-take-ask")).toBeNull();

    fireEvent.click(screen.getByTestId("file-take-theirs"));
    fireEvent.click(screen.getByTestId("file-take-confirm"));
    await waitFor(() => expect(editorText()).toBe("theirs\n"));
    expect(screen.getByTestId("file-state").textContent).toContain("matches what is on screen");
  });

  it("shows the two versions side by side, and writes nothing to do it", async () => {
    const path = await openWith("compare.txt", "one\ntwo\nthree\n");
    typeInEditor("one\nmine\nthree\n");
    await rewrite(path, "one\ntheirs\nthree\n");
    await screen.findByTestId("file-compare");

    fireEvent.click(screen.getByTestId("file-compare"));
    const rows = await screen.findByTestId("file-compare-rows");
    expect(rows.textContent).toContain("mine");
    expect(rows.textContent).toContain("theirs");
    // Both are labelled, because two columns of source with no headings is two columns
    // and a guess about which is which.
    expect(screen.getByTestId("file-compare-mine-label").textContent).toBe("Your edit");
    expect(screen.getByTestId("file-compare-theirs-label").textContent).toBe("On disk");

    // Nothing was written by looking, and the way back leaves both where they were.
    expect(readFileSync(path, "utf8")).toBe("one\ntheirs\nthree\n");
    fireEvent.click(screen.getByTestId("file-compare"));
    await editorMounted(path);
    expect(editorText()).toBe("one\nmine\nthree\n");
  });

  it("survives being left and come back to, with the edit and the warning both intact", async () => {
    const first = await openWith("kept.txt", "one\n");
    typeInEditor("mine\n");
    await rewrite(first, "theirs\n");
    await screen.findByTestId("file-conflict");

    // Away to another file and back. The draft lives outside React and the change lives
    // in the panel, and neither may be lost by the trip.
    const second = await openWith("elsewhere.txt", "elsewhere\n");
    expect(screen.queryByTestId("file-conflict")).toBeNull();
    // The other file is named while it is off screen, rather than marked on its tab: a
    // colour is a state nobody can read out loud.
    expect(screen.getByTestId("file-others-changed").textContent).toContain("kept.txt");

    useWorkspace.getState().setMarkdownFile(first);
    await editorMounted(first);
    expect(editorText()).toBe("mine\n");
    await screen.findByTestId("file-conflict");
    expect(second).toContain("elsewhere.txt");
  });
});

describe("a file that is no longer there", () => {
  it("says so and offers nothing, because there is no version to take", async () => {
    const path = await openWith("vanishing.txt", "one\n");
    typeInEditor("mine\n");
    await waitFor(() => expect(feed).not.toBeNull());
    feed!({
      path,
      state: "gone",
      bytes: null,
      ts: new Date().toISOString(),
      attribution: { confidence: "unattributed", threads: [], sentence: "" },
    });

    const band = await screen.findByTestId("file-conflict");
    expect(band.textContent).toContain("no longer on disk");
    expect(band.textContent).toContain("Your edit is still here");
    // No Take theirs and no Compare, because there is no theirs. A control drawn over
    // nothing is the silent disabled control this product treats as a defect.
    expect(screen.queryByTestId("file-take-theirs")).toBeNull();
    expect(screen.queryByTestId("file-compare")).toBeNull();
    expect(editorText()).toBe("mine\n");
  });
});
