/**
 * @vitest-environment jsdom
 *
 * What a trigger's capture looks like on the Block it was written on.
 *
 * The claim is that a matched line is marked in the same place, and by the same mark, as
 * a line somebody annotated by hand: the 2px hairline in the accent, on the row the
 * match was on, with the trigger named underneath it. Nothing about this row is a second
 * kind of decoration — the panel does not know a trigger wrote the note until it reads
 * the note, which is the whole mechanism and is why a hand-written note is the control
 * in the last test here.
 *
 * Through `window.__TAURI_INTERNALS__` rather than a spy on `lib/api`, for the reason
 * `blocks-annotation.dom.test.tsx` gives: what the host returns is what the panel has to
 * draw, and a spy on the wrapper would pass just as happily if the panel drew its own
 * idea of a capture.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BlocksPanel } from "./BlocksPanel";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { Annotation, BlockSummary } from "../lib/api";

const COMMAND = "make build";
const BLOCK_ID = "blk_captured";

/** Four lines, one of which is the one the trigger matched. */
const OUTPUT = "building\nerror: nope\n   expected u32\ndone\n";

/**
 * The sentence `trigger_capture.rs` writes, character for character.
 *
 * Written out rather than built from a helper: this is the format the two sides agree
 * on, and a test that generated it with the same code the panel parses it with would
 * agree with itself while agreeing with nothing in Rust. The quotes are the typographic
 * ones, which is what `capture_note` emits.
 */
const CAPTURE = "Trigger “Cargo failure” matched: error: nope";

let stored: Annotation[] = [];

function block(): BlockSummary {
  return {
    id: BLOCK_ID,
    pane_id: "pane_1",
    thread_id: null,
    command: COMMAND,
    cwd: "/Users/dev/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: 812,
    exit_code: 101,
    status: "failed",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 40,
    output_truncated: false,
    git_branch: "main",
    error_count: 1,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "building",
  };
}

function annotation(over: Partial<Annotation> = {}): Annotation {
  return {
    id: "ann_capture",
    block_id: BLOCK_ID,
    first_line: 2,
    last_line: 2,
    text: CAPTURE,
    created_at: new Date().toISOString(),
    ...over,
  };
}

/** The rendered output rows, by the line each one is. */
function lineRows(): HTMLElement[] {
  return [...document.querySelectorAll("[data-line]")] as HTMLElement[];
}

/**
 * The lines drawn with the annotation hairline, read off the rendered border.
 *
 * Off the border and not off a flag put there for the test: the claim is that those
 * lines are marked on screen, and a class nothing paints would satisfy an assertion
 * about the class while marking nothing.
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
  stored = [annotation()];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      switch (cmd) {
        case "block_output":
          return Promise.resolve(OUTPUT);
        case "annotation_list":
          return Promise.resolve(stored.filter((a) => a.block_id === args.blockId));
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

/** Open the Block and wait for the numbered output the marks are drawn against. */
async function openTheBlock(): Promise<void> {
  render(<BlocksPanel />);
  fireEvent.click(screen.getByText(COMMAND));
  await screen.findByLabelText("Line 1");
}

describe("a trigger's capture on a Block", () => {
  it("marks the line that matched and names the trigger underneath it", async () => {
    await openTheBlock();

    // The line the match was on, and only that line. One row either side is the whole
    // claim: a mark that is a constant offset out points at output nothing matched.
    await waitFor(() => expect(markedLines()).toEqual([2]));
    const row = lineRows().find((el) => el.getAttribute("data-line") === "2");
    expect(row?.querySelector("span.selectable")?.textContent).toBe("error: nope");

    // And the note under it says which trigger, in the words the user typed into
    // Settings — that name is what History's text filter finds the run by.
    expect(screen.getByText("Cargo failure")).toBeTruthy();
    expect(screen.getByText("Trigger")).toBeTruthy();
    expect(screen.getByText("error: nope", { selector: "span.grow" })).toBeTruthy();
  });

  it("is removable, because a capture is a note like any other", async () => {
    // Nothing about a trigger having written it makes it permanent. It is a row in the
    // same table, drawn by the same component, and the way to get rid of it is the way
    // to get rid of any other.
    await openTheBlock();
    await waitFor(() => expect(markedLines()).toEqual([2]));

    fireEvent.click(screen.getByLabelText("Remove the annotation on line 2"));

    await waitFor(() => expect(markedLines()).toEqual([]));
    expect(screen.queryByText("Cargo failure")).toBeNull();
  });

  it("says how many matches the cap stopped it writing, on the line they stopped at", async () => {
    // Not a capture and not phrased as one: no trigger claimed line 4, the per-Block cap
    // did. It is on the Block rather than in a log because the person it matters to is
    // the one reading the output and wondering why the marks stop.
    stored = [
      annotation(),
      annotation({
        id: "ann_overflow",
        first_line: 4,
        last_line: 4,
        text:
          "Tervin writes at most 100 trigger captures on one Block. " +
          "300 further matches in this Block were not written.",
      }),
    ];
    await openTheBlock();

    await waitFor(() => expect(markedLines()).toEqual([2, 4]));
    expect(await screen.findByText(/300 further matches/)).toBeTruthy();
  });

  it("leaves a note somebody typed exactly as they typed it", async () => {
    // The control for every assertion above. The panel reads the note's own words to
    // find the trigger's name, so a note that does not carry them is drawn whole — and a
    // hand-written note must not pick up a trigger's label by accident.
    stored = [
      annotation({ id: "ann_hand", first_line: 3, last_line: 3, text: "flaky, rerun passed" }),
    ];
    await openTheBlock();

    await waitFor(() => expect(markedLines()).toEqual([3]));
    expect(screen.getByText("flaky, rerun passed")).toBeTruthy();
    expect(screen.queryByText("Trigger")).toBeNull();
  });
});
