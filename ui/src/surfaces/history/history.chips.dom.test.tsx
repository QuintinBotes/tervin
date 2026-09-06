/**
 * @vitest-environment jsdom
 *
 * The numbers on History's chips, and the line that says what they are numbers of.
 *
 * A chip carrying a wrong count is worse than a chip carrying none, and there is exactly
 * one way to make a count right: filter the rows already on screen, and count those. That
 * is what `Failed`, `Slow` and `Noted` do, and it is why none of them is sent to SQLite :
 * a chip whose press asks the database a different question cannot know what the answer
 * will hold. Every test here asserts the number against the fixture *and* against the
 * rows the press actually leaves, because a count that matches the fixture and not the
 * list is the same defect wearing a correct arithmetic.
 *
 * The trade that buys this is real and is asserted too: the query carries no `statuses`,
 * so `Failed` reaches as far as the page the query returned and no further. The count
 * line is what says when that page is a page.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import type { BlockSummary } from "../../lib/api";

type Call = { cmd: string; args: Record<string, unknown> };

let calls: Call[] = [];
let rows: BlockSummary[] = [];

function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test",
    cwd: "/Users/dev/tervin",
    host: "local",
    project: "tervin",
    started_at: "2026-01-01T09:00:00.000Z",
    duration_ms: 120,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 64,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "ok",
    ...over,
  };
}

/** The filter of the most recent `blocks_query`, or nothing if none was issued. */
function lastFilter(): Record<string, unknown> | undefined {
  const query = [...calls].reverse().find((c) => c.cmd === "blocks_query");
  return query?.args.filter as Record<string, unknown> | undefined;
}

/** The chip whose label starts with this word, whatever number it is carrying. */
function chip(word: string): HTMLElement {
  const found = screen
    .getAllByRole("button")
    .filter((b) => b.classList.contains("glow-chip") && b.classList.contains("is-filter"))
    .find((b) => (b.textContent ?? "").startsWith(word));
  if (!found) throw new Error(`no chip labelled ${word}`);
  return found;
}

/** The number a chip is carrying, or null when it carries none. */
function count(word: string): number | null {
  const rest = (chip(word).textContent ?? "").slice(word.length).trim();
  return rest === "" ? null : Number(rest);
}

/** The commands drawn in the list, top to bottom. */
function commands(): string[] {
  return [...document.querySelectorAll(".block-line code")].map((c) => c.textContent ?? "");
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  calls = [];
  rows = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(["local"]);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          // Every row, whatever the filter says. The chips under test do their narrowing
          // in the browser, and a stub that answered them would make this file assert
          // itself.
          return Promise.resolve(rows);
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

async function mount() {
  const view = render(<HistorySurface />);
  await waitFor(() => expect(lastFilter()).toBeDefined());
  await waitFor(() => expect(commands().length).toBe(rows.length));
  return view;
}

/**
 * Four commands: one plain, one that failed, one that took a second and a half, one with
 * a note on it. Every chip's answer is a different single row, so a count that came from
 * the wrong predicate cannot be right by coincidence.
 */
function fourKinds(): BlockSummary[] {
  return [
    block({ id: "plain", command: "ls" }),
    block({ id: "failed", command: "cargo build", status: "failed", exit_code: 101 }),
    block({ id: "slow", command: "cargo test", duration_ms: 1500 }),
    block({ id: "noted", command: "git commit", note: "the fix for the reflow bug" }),
  ];
}

describe("what a chip's number is a number of", () => {
  it("counts the rows pressing it would leave, and leaves exactly those", async () => {
    rows = fourKinds();
    await mount();

    expect(count("All")).toBe(4);
    expect(count("Failed")).toBe(1);
    expect(count("Slow")).toBe(1);
    expect(count("Noted")).toBe(1);

    fireEvent.click(chip("Failed"));
    await waitFor(() => expect(commands()).toEqual(["cargo build"]));
  });

  it("counts a failure that exited zero and printed errors, which is what the chip promises", async () => {
    // The label says "exited non-zero *or* produced errors", and the count has to be a
    // count of the same set the label describes. A predicate of `status === failed`
    // would put 1 on a chip that leaves 2 rows.
    rows = [
      block({ id: "hard", command: "cargo build", status: "failed", exit_code: 1 }),
      block({ id: "soft", command: "tsc", status: "succeeded", error_count: 3 }),
      block({ id: "clean", command: "ls" }),
    ];
    await mount();

    expect(count("Failed")).toBe(2);
    fireEvent.click(chip("Failed"));
    await waitFor(() => expect(commands()).toEqual(["cargo build", "tsc"]));
  });

  it("counts a chip with the chips already on applied, because that is what pressing it does", async () => {
    // Three rows that are slow and one of them also failed. With `Slow` on, `Failed`
    // must say 1 : the number of rows the second press leaves : and not 2, which is how
    // many failures the page holds in total.
    rows = [
      block({ id: "slow-failed", command: "cargo build", duration_ms: 4200, status: "failed" }),
      block({ id: "slow-ok", command: "cargo test", duration_ms: 2100 }),
      block({ id: "quick-failed", command: "false", duration_ms: 5, status: "failed" }),
    ];
    await mount();

    expect(count("Failed")).toBe(2);
    fireEvent.click(chip("Slow"));

    await waitFor(() => expect(count("Failed")).toBe(1));
    fireEvent.click(chip("Failed"));
    await waitFor(() => expect(commands()).toEqual(["cargo build"]));
  });

  it("counts nothing as nothing rather than dropping the chip", async () => {
    // A chip that would match nothing is still drawn, still pressable and still says 0.
    // A row of chips that changed shape as the data does would make the set of things
    // you can ask depend on the answer.
    rows = [block({ id: "plain", command: "ls" })];
    await mount();

    expect(count("Noted")).toBe(0);
    fireEvent.click(chip("Noted"));
    await waitFor(() => expect(commands()).toEqual([]));
  });

  it("puts every chip back and counts the whole page again", async () => {
    rows = fourKinds();
    await mount();

    fireEvent.click(chip("Failed"));
    fireEvent.click(chip("Slow"));
    await waitFor(() => expect(commands()).toEqual([]));

    fireEvent.click(chip("All"));
    await waitFor(() => expect(commands()).toHaveLength(4));
    expect(chip("All").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("the query the counts are taken over", () => {
  it("carries no status narrowing, which is what makes one list answer every chip", async () => {
    rows = fourKinds();
    await mount();
    fireEvent.click(chip("Failed"));

    // The whole page, still: `Failed` filters what came back rather than asking for a
    // different page. If this ever changes, the counts stop being counts of one list and
    // the numbers on the other three chips become claims about a set nobody queried.
    await waitFor(() => expect(commands()).toEqual(["cargo build"]));
    for (const call of calls.filter((c) => c.cmd === "blocks_query")) {
      const filter = call.args.filter as Record<string, unknown>;
      expect(filter.statuses ?? []).toEqual([]);
    }
  });

  it("still asks SQLite for the narrowings only SQLite can do", async () => {
    // Nothing was removed to make the counted chips work: bookmarks and the project are
    // still filters on the query, and they still carry no number for exactly the reason
    // the counted ones do carry one.
    rows = fourKinds();
    await mount();

    fireEvent.click(chip("Bookmarked"));
    await waitFor(() => expect(lastFilter()?.bookmarked_only).toBe(true));
    expect(count("Bookmarked")).toBeNull();
  });
});

describe("the count line", () => {
  it("says how many of the page the chips left, and only when they left fewer", async () => {
    rows = fourKinds();
    await mount();

    const line = () => screen.getByTestId("history-count").textContent ?? "";
    expect(line()).toContain("4 Blocks");
    expect(line()).toContain("searches command text, output and notes");

    fireEvent.click(chip("Failed"));
    await waitFor(() => expect(line()).toContain("1 of 4 Blocks"));
  });

  it("says the page is a page when the query came back full", async () => {
    // 300 is the limit the surface asks for. At exactly that many rows the query stopped
    // counting rather than ran out, so every number beside it is a number about this
    // page : and saying so is what keeps "Failed 3" from reading as "three failures,
    // ever".
    rows = Array.from({ length: 300 }, (_, i) => block({ id: `blk_${i}`, command: `cmd ${i}` }));
    await mount();

    const line = screen.getByTestId("history-count").textContent ?? "";
    expect(line).toContain("300 Blocks");
    expect(line).toContain("the newest 300 matches");
  });

  it("says nothing about a page when the query answered with fewer than it asked for", async () => {
    rows = fourKinds();
    await mount();
    expect(screen.getByTestId("history-count").textContent).not.toContain("newest");
  });
});

describe("what the surface still holds", () => {
  it("keeps the summary of the results reachable behind a disclosure", async () => {
    rows = fourKinds();
    await mount();

    const about = screen.getByTestId("history-about");
    expect(about.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(about);

    await waitFor(() => expect(about.getAttribute("aria-expanded")).toBe("true"));
    // The five facts the column used to hold, still counted off the same list.
    expect(screen.getByText("Blocks")).toBeTruthy();
    expect(screen.getByText("Failures")).toBeTruthy();
    expect(screen.getByText("Slowest here")).toBeTruthy();
  });
});
