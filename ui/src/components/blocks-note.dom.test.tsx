/**
 * @vitest-environment jsdom
 *
 * Annotating a Block, and finding it again by what you wrote.
 *
 * The half of this that existed was the whole backend: `Block.note`, the nullable column,
 * its `blocks_fts` entry, `Store::set_note` and the registered `block_set_note` command.
 * Nothing in `ui/src` invoked it and no `blockSetNote` wrapper existed, so the feature was
 * complete, correct on inspection, and reachable from nowhere — the class of defect
 * `components/reachable.test.ts` and `lib/exports.reachable.test.ts` exist for, arrived at
 * from the other end.
 *
 * These go through `window.__TAURI_INTERNALS__` rather than spying on `lib/api`, for the
 * reason `history.host.dom.test.tsx` does: the claim is about what crosses to Rust. A spy
 * on `api.blockSetNote` passes just as happily when the wrapper names the wrong command or
 * drops the note on the way, and it cannot see the difference between `null` and `""` —
 * which is the difference between clearing an annotation and indexing an empty one.
 *
 * The backend here keeps the notes it is sent and hands them back on the next
 * `blocks_query`, because "the row renders it afterwards" is a claim about the round trip.
 * A fake that acknowledged the write and returned the old row would let a save that never
 * refreshed look identical to one that did.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { BlockSummary } from "../lib/api";

/** One call that crossed the IPC boundary. */
type Call = { cmd: string; args: Record<string, unknown> };

const COMMAND = "cargo build --release";
const BLOCK_ID = "blk_annotated";

let calls: Call[] = [];
/** The note the fake backend is holding, which is what `blocks_query` reports. */
let stored: string | null = null;
/** Whether the host refuses the write, so the failing path can be driven. */
let writeFails = false;

function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: BLOCK_ID,
    pane_id: "pane_1",
    thread_id: null,
    command: COMMAND,
    cwd: "/Users/dev/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: 1234,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: stored,
    output_total: 4096,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "Finished release [optimized] target(s)",
    ...over,
  };
}

/** Every `block_set_note` that crossed, oldest first. */
function noteWrites(): Record<string, unknown>[] {
  return calls.filter((c) => c.cmd === "block_set_note").map((c) => c.args);
}

/**
 * The command on the Block's row, which is the thing that opens it.
 *
 * History draws the same command twice — once as a row and once in "Slowest here" on the
 * detail column — so a plain text query finds two elements and neither is unambiguously
 * the row. The row's is the `<code>`; the summary's is a `<span>`.
 */
async function blockRow(): Promise<HTMLElement> {
  const found = await screen.findAllByText(COMMAND);
  const row = found.find((el) => el.tagName === "CODE");
  if (!row) throw new Error("no Block row rendered for the command under test");
  return row;
}

beforeAll(() => {
  // jsdom implements neither, and the panel calls both to keep a list pinned.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  calls = [];
  stored = null;
  writeFails = false;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(["local"]);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          return Promise.resolve([block()]);
        case "block_output":
          return Promise.resolve("Finished release [optimized] target(s)");
        // An expanded Block reads its region annotations too. Answered rather than left
        // to the default rejection below: a Block with no annotations has none, and a
        // rejection here would put an error on the notice rail that this file's claims
        // about the note field would then be tested against.
        case "annotation_list":
          return Promise.resolve([]);
        case "block_set_note":
          if (writeFails) return Promise.reject(new Error("database is locked"));
          stored = (args.note as string | null) ?? null;
          return Promise.resolve(null);
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    appearance: DEFAULT_APPEARANCE,
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

/**
 * Mount History, wait for the debounced first query, and open the Block's row.
 *
 * Real timers: `findBy*` and `waitFor` poll on their own schedule, and a mocked clock
 * they do not know about stops that poll advancing. The query debounce is 140ms.
 */
async function openTheBlock(): Promise<HTMLInputElement> {
  render(<HistorySurface narrow={false} />);
  fireEvent.click(await blockRow());
  const field = (await screen.findByLabelText("Note")) as HTMLInputElement;
  // Focused as a person would leave it, so `blur()` on Return is a real focus change
  // rather than a call on an element that never held focus.
  field.focus();
  return field;
}

describe("a note on a Block", () => {
  it("crosses to the host with the id of the Block it was written on", async () => {
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "linker flag, not the code" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(noteWrites()).toHaveLength(1));
    expect(noteWrites()[0]).toEqual({
      blockId: BLOCK_ID,
      note: "linker flag, not the code",
    });
  });

  it("shows on the row once it is saved, without a reload", async () => {
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "linker flag, not the code" } });
    fireEvent.keyDown(field, { key: "Enter" });

    // The collapsed row is where the claim lives, and it is deliberately not the field:
    // the field would read back the same text if the save had gone nowhere, because that
    // is the text that was typed into it. This line renders from the Block the store
    // holds, so it is only there when the write and the refresh both happened. And a
    // note that can only be read inside the row you already opened is one you have to
    // remember writing, which is the thing the annotation was for.
    fireEvent.click(await blockRow());
    const line = await screen.findByTitle("linker flag, not the code");
    expect(line.textContent).toBe("linker flag, not the code");
    // Drawn as the note itself and not as a marker saying one exists.
    expect(screen.queryByLabelText("Note")).toBeNull();
  });

  it("settles on the text that was stored rather than the text that was typed", async () => {
    // Surrounding whitespace is dropped on the way out, so what is indexed and what is on
    // screen have to be the same words. A field left holding the untrimmed draft disagrees
    // with the row above it about what the note says, and the disagreement survives until
    // something else re-renders.
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "   trailing space   " } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(noteWrites()).toHaveLength(1));
    expect(noteWrites()[0]!.note).toBe("trailing space");
    await waitFor(() =>
      expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe(
        "trailing space",
      ),
    );
  });

  it("clears with null rather than an empty string", async () => {
    stored = "linker flag, not the code";
    const field = await openTheBlock();
    expect(field.value).toBe("linker flag, not the code");

    fireEvent.change(field, { target: { value: "" } });
    fireEvent.keyDown(field, { key: "Enter" });

    // `note` on the Rust side is an `Option<String>` and the column is nullable. `""`
    // would be an annotation of nothing, kept in `blocks_fts` and carried by every
    // search for the life of the Block.
    await waitFor(() => expect(noteWrites()).toHaveLength(1));
    expect(noteWrites()[0]).toEqual({ blockId: BLOCK_ID, note: null });
    expect(noteWrites()[0]!.note).not.toBe("");
  });

  it("is written once when Return commits it, not once per route out of the field", async () => {
    // Return blurs rather than saving directly, so the field has one writer. Two would
    // mean two transactions and two FTS rewrites for one note, and a second identical
    // write is invisible in the interface.
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "kept" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(noteWrites()).toHaveLength(1));

    fireEvent.blur(field);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(noteWrites()).toHaveLength(1);
  });

  it("writes nothing when the field is left exactly as it was found", async () => {
    // Opening a Block and closing it again must not touch the database. Every expanded
    // row blurs its field eventually, and a save on every one of those would rewrite the
    // search index for Blocks nobody annotated.
    stored = "already written";
    const field = await openTheBlock();

    fireEvent.blur(field);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(noteWrites()).toEqual([]);
  });

  it("puts the stored note back when Escape abandons an edit", async () => {
    stored = "already written";
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "half a thou" } });
    fireEvent.keyDown(field, { key: "Escape" });

    await waitFor(() =>
      expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe(
        "already written",
      ),
    );
    // And the abandoned text never left the machine: leaving the field afterwards has
    // nothing to write, because the draft is back to what is stored.
    fireEvent.blur(screen.getByLabelText("Note"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(noteWrites()).toEqual([]);
  });

  it("says so when the host refuses the write, and keeps what was typed", async () => {
    // A note that silently did not save is found missing months later, while looking for
    // the Block it was supposed to make findable. The draft stays in the field because a
    // failure that also cleared it would lose the words twice.
    writeFails = true;
    const field = await openTheBlock();

    fireEvent.change(field, { target: { value: "worth keeping" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(useWorkspace.getState().notices).not.toEqual([]));
    expect(useWorkspace.getState().notices.join(" ")).toContain("database is locked");
    expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe("worth keeping");
  });

  it("is what a History search matches, with the query reaching the host", async () => {
    // The Rust half of this claim — that a word appearing only in a note returns the
    // Block — is `block-engine`'s `a_note_makes_a_block_findable_by_a_word_it_never
    // _printed`, over a real store and a real FTS5 index. What is asserted here is the
    // half that lives in the interface: the same box that searches command text and
    // output is the one the note is reachable through, and the word gets there.
    stored = "linker flag, not the code";
    render(<HistorySurface narrow={false} />);
    await blockRow();

    fireEvent.change(screen.getByLabelText("Search history"), {
      target: { value: "linker" },
    });

    await waitFor(() => {
      const query = [...calls].reverse().find((c) => c.cmd === "blocks_query");
      expect((query?.args.filter as Record<string, unknown>).text).toBe("linker");
    });
    // Said where it is typed, so nobody has to discover that notes are indexed.
    expect(
      (screen.getByLabelText("Search history") as HTMLInputElement).placeholder,
    ).toContain("notes");
  });
});
