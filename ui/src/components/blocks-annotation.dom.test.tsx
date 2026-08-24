/**
 * @vitest-environment jsdom
 *
 * Annotating a region of a Block's output.
 *
 * The claim under test is the anchor. A note on lines 2 to 4 is only worth anything if
 * the range that crossed to the host is the range drawn back on the output — one line
 * out and the note is about something else, and nothing on screen would say so. So every
 * test here asserts both ends: the numbers in the `annotation_add` call, and which rows
 * wear the mark afterwards.
 *
 * Through `window.__TAURI_INTERNALS__` rather than a spy on `lib/api`, for the reason
 * `blocks-note.dom.test.tsx` gives: the claim is about what crosses to Rust. A spy on
 * `api.annotationAdd` passes just as happily when the wrapper names the wrong command or
 * swaps the two line numbers on the way out.
 *
 * The fake host keeps what it is sent and hands it back on the next `annotation_list`,
 * because "the panel draws it afterwards" is a claim about the round trip. `annotation_add`
 * returns nothing, exactly as the real command does, so a panel that drew its own draft
 * instead of re-reading the list would fail here rather than look identical.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BlocksPanel } from "./BlocksPanel";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { Annotation, BlockSummary } from "../lib/api";

/** One call that crossed the IPC boundary. */
type Call = { cmd: string; args: Record<string, unknown> };

const COMMAND = "cargo test --workspace";
const BLOCK_ID = "blk_annotated";

/**
 * Five lines, so a range has somewhere to start and somewhere to stop short of.
 *
 * Written the way output actually arrives rather than as a tidy join: it ends with a
 * newline, which ends the fifth line instead of starting a sixth, and one line arrives
 * CRLF-terminated the way a program writing DOS line endings leaves it.
 */
const OUTPUT =
  "running 12 tests\nthread 'a' panicked\r\n  at fixture.rs:31\n" +
  "note: run with RUST_BACKTRACE=1\ntest result: FAILED\n";

let calls: Call[] = [];
/** What the fake host is holding, which is what `annotation_list` reports. */
let stored: Annotation[] = [];
let addFails = false;
let outputFails = false;
/** What `block_output` returns, so the long-output case can be driven. */
let outputText = OUTPUT;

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
    exit_code: 101,
    status: "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 4096,
    output_truncated: false,
    git_branch: "main",
    error_count: 1,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "running 12 tests",
    ...over,
  };
}

/** Every `annotation_add` that crossed, oldest first. */
function writes(): Record<string, unknown>[] {
  return calls.filter((c) => c.cmd === "annotation_add").map((c) => c.args);
}

/** The rendered output rows, in order, by the line each one is. */
function lineRows(): HTMLElement[] {
  return [...document.querySelectorAll("[data-line]")] as HTMLElement[];
}

/** The output text drawn on the row for `line`, without the number beside it. */
function rowText(line: number): string {
  const row = lineRows().find((el) => el.getAttribute("data-line") === String(line));
  return row?.querySelector("span.selectable")?.textContent ?? "";
}

/**
 * The lines drawn with the annotation hairline.
 *
 * Read off the rendered border rather than off a flag put there for the test: what is
 * being claimed is that those lines are marked on screen, and a class nothing paints
 * would satisfy an assertion about the class while marking nothing.
 */
function markedLines(): number[] {
  return lineRows()
    .filter((el) => (el.getAttribute("style") ?? "").includes("2px solid var(--tervin-accent)"))
    .map((el) => Number(el.getAttribute("data-line")));
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  calls = [];
  stored = [];
  addFails = false;
  outputFails = false;
  outputText = OUTPUT;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_output":
          return outputFails
            ? Promise.reject(new Error("spill file is gone"))
            : Promise.resolve(outputText);
        case "annotation_list":
          return Promise.resolve(stored.filter((a) => a.block_id === args.blockId));
        case "annotation_add": {
          if (addFails) return Promise.reject(new Error("database is locked"));
          stored = [
            ...stored,
            {
              id: `ann_${stored.length + 1}`,
              block_id: args.blockId as string,
              first_line: args.firstLine as number,
              last_line: args.lastLine as number,
              text: args.text as string,
              created_at: new Date().toISOString(),
            },
          ].sort((a, b) => a.first_line - b.first_line || a.last_line - b.last_line);
          // The real command returns nothing: the panel re-reads the list.
          return Promise.resolve(null);
        }
        case "annotation_remove":
          stored = stored.filter((a) => a.id !== args.id);
          return Promise.resolve(null);
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  useWorkspace.setState({
    blocks: [block()],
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

/** Open the Block and wait for the numbered output the range is selected on. */
async function openTheBlock(): Promise<void> {
  render(<BlocksPanel />);
  fireEvent.click(screen.getByText(COMMAND));
  await screen.findByLabelText("Line 1");
}

/** Select `first` to `last` the way a person does: a click, then a shift-click. */
function selectLines(first: number, last: number) {
  fireEvent.click(screen.getByLabelText(`Line ${first}`));
  if (last !== first) {
    fireEvent.click(screen.getByLabelText(`Line ${last}`), { shiftKey: true });
  }
}

describe("an annotation on a region of a Block's output", () => {
  it("numbers the output from 1, against the text each number is for", async () => {
    // Without this, every other assertion in this file is equally true of a gutter that
    // is a constant offset out: the numbers would agree with each other and with the
    // range that was stored, and point at the wrong text on screen.
    await openTheBlock();
    // Five, not six: the trailing newline ends the last line rather than starting
    // another one, and a blank sixth row would put every later number out by one.
    expect(lineRows()).toHaveLength(5);
    expect(rowText(1)).toBe("running 12 tests");
    // The carriage return is the terminal's cursor move, not a character of the line.
    expect(rowText(2)).toBe("thread 'a' panicked");
    expect(rowText(5)).toBe("test result: FAILED");
  });

  it("crosses to the host with the lines that were selected", async () => {
    await openTheBlock();
    selectLines(2, 4);

    fireEvent.change(screen.getByLabelText("Annotation"), {
      target: { value: "the panic is in the fixture, not the code" },
    });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual({
      blockId: BLOCK_ID,
      firstLine: 2,
      lastLine: 4,
      text: "the panic is in the fixture, not the code",
    });
  });

  it("marks the lines it was written on, read back from the host", async () => {
    await openTheBlock();
    selectLines(2, 4);
    fireEvent.change(screen.getByLabelText("Annotation"), {
      target: { value: "the panic is in the fixture" },
    });
    fireEvent.click(screen.getByText("Save"));

    // Exactly the lines that were selected: one row either side is the whole claim,
    // because an off-by-one anchor draws a note against output nobody wrote it about.
    await waitFor(() => expect(markedLines()).toEqual([2, 3, 4]));
    // And those numbers are the lines a reader sees marked, not just three consistent
    // integers: the mark has to land on the output the note was written about.
    expect(markedLines().map(rowText)).toEqual([
      "thread 'a' panicked",
      "  at fixture.rs:31",
      "note: run with RUST_BACKTRACE=1",
    ]);
    expect(await screen.findByText("the panic is in the fixture")).toBeTruthy();
    // And the range is said in words next to it, so it survives being read on its own.
    expect(screen.getByLabelText("Remove the annotation on lines 2 to 4")).toBeTruthy();
  });

  it("writes one line as one line rather than as a range of one", async () => {
    await openTheBlock();
    selectLines(3, 3);
    // The composer names what is about to be annotated before anything is typed.
    expect(screen.getByText("Annotate line 3")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Annotation"), { target: { value: "this one" } });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.firstLine).toBe(3);
    expect(writes()[0]!.lastLine).toBe(3);
    await waitFor(() => expect(markedLines()).toEqual([3]));
  });

  it("selects the lines between when the second click is above the first", async () => {
    // Which is what someone does after scrolling up to find where a failure started.
    await openTheBlock();
    fireEvent.click(screen.getByLabelText("Line 4"));
    fireEvent.click(screen.getByLabelText("Line 2"), { shiftKey: true });

    expect(screen.getByText("Annotate lines 2 to 4")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Annotation"), { target: { value: "from here" } });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.firstLine).toBe(2);
    expect(writes()[0]!.lastLine).toBe(4);
  });

  it("is still there when the Block is closed and opened again", async () => {
    // Read back from the host rather than from anything the panel kept: this is the
    // interface half of "an annotation survives a relaunch".
    await openTheBlock();
    selectLines(1, 2);
    fireEvent.change(screen.getByLabelText("Annotation"), { target: { value: "kept" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(markedLines()).toEqual([1, 2]));

    fireEvent.click(screen.getByText(COMMAND));
    expect(lineRows()).toEqual([]);
    fireEvent.click(screen.getByText(COMMAND));

    await waitFor(() => expect(markedLines()).toEqual([1, 2]));
    expect(screen.getByText("kept")).toBeTruthy();
  });

  it("stops drawing an annotation that was removed", async () => {
    stored = [
      {
        id: "ann_existing",
        block_id: BLOCK_ID,
        first_line: 2,
        last_line: 3,
        text: "wrong region",
        created_at: new Date().toISOString(),
      },
    ];
    await openTheBlock();
    await waitFor(() => expect(markedLines()).toEqual([2, 3]));

    fireEvent.click(screen.getByLabelText("Remove the annotation on lines 2 to 3"));

    await waitFor(() => expect(markedLines()).toEqual([]));
    expect(calls.filter((c) => c.cmd === "annotation_remove")[0]!.args).toEqual({
      id: "ann_existing",
    });
    expect(screen.queryByText("wrong region")).toBeNull();
  });

  it("keeps the words and the range when the host refuses the write", async () => {
    // The draft is the only copy of what was typed, and the range is the only record of
    // which lines it was about. Clearing either on a failure loses work that the person
    // has no way to get back except by doing it again.
    addFails = true;
    await openTheBlock();
    selectLines(2, 3);
    fireEvent.change(screen.getByLabelText("Annotation"), { target: { value: "worth keeping" } });
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(useWorkspace.getState().notices).not.toEqual([]));
    expect(useWorkspace.getState().notices.join(" ")).toContain("database is locked");
    expect((screen.getByLabelText("Annotation") as HTMLInputElement).value).toBe("worth keeping");
    expect(screen.getByText("Annotate lines 2 to 3")).toBeTruthy();
  });

  it("asks the host even when the field is empty, rather than doing nothing", async () => {
    // The store owns the rule that an annotation needs words, and says it in a sentence.
    // A second copy of that rule here would be a Save button that silently does nothing
    // the moment the two disagree about what counts as empty.
    await openTheBlock();
    selectLines(1, 1);
    fireEvent.click(screen.getByText("Save"));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.text).toBe("");
  });

  it("abandons a selection without writing when it is cancelled", async () => {
    await openTheBlock();
    selectLines(2, 4);
    fireEvent.change(screen.getByLabelText("Annotation"), { target: { value: "never mind" } });
    fireEvent.click(screen.getByText("Cancel"));

    await waitFor(() => expect(screen.queryByLabelText("Annotation")).toBeNull());
    expect(writes()).toEqual([]);
    // And the affordance is back, rather than the row being left with no way in.
    expect(screen.getByText(/Click a line number/)).toBeTruthy();
  });

  it("says why there is no gutter when the output could not be read", async () => {
    // Line numbers are counted over the full output. Without it there is nothing to
    // anchor to, and a control that is simply absent reads as a bug in the panel.
    outputFails = true;
    render(<BlocksPanel />);
    fireEvent.click(screen.getByText(COMMAND));

    const said = await screen.findByText(/full output could not be read/);
    expect(said.textContent).toContain("spill file is gone");
    expect(lineRows()).toEqual([]);
    expect(screen.queryByLabelText("Annotation")).toBeNull();
  });

  it("says why there is no gutter when the output is longer than one is drawn for", async () => {
    // A row, a button and a text node per line is a visible pause at a hundred thousand
    // lines. The bound is stated with the count that hit it rather than left to be
    // discovered by the gutter not being there.
    outputText = Array.from({ length: 2400 }, (_, i) => `line ${i + 1}`).join("\n");
    render(<BlocksPanel />);
    fireEvent.click(screen.getByText(COMMAND));

    const said = await screen.findByText(/This output is 2400 lines/);
    expect(said.textContent).toContain("2000");
    expect(lineRows()).toEqual([]);
  });

  it("lists an annotation whose lines are past the end of what is drawn", async () => {
    // The store does not check a range against the output's length — doing that would
    // mean reading the whole spill file and counting lines a second way. So a range that
    // points past the end can exist, and the answer is to show it with its numbers
    // rather than to draw nothing and leave no way to remove it.
    stored = [
      {
        id: "ann_beyond",
        block_id: BLOCK_ID,
        first_line: 40,
        last_line: 41,
        text: "about output that is not here",
        created_at: new Date().toISOString(),
      },
    ];
    await openTheBlock();

    expect(await screen.findByText("about output that is not here")).toBeTruthy();
    expect(screen.getByLabelText("Remove the annotation on lines 40 to 41")).toBeTruthy();
    expect(markedLines()).toEqual([]);
  });

  it("asks for nothing until a Block is opened", async () => {
    // A history list of two hundred rows must not be two hundred annotation queries.
    render(<BlocksPanel />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.map((c) => c.cmd)).toEqual([]);
  });
});
