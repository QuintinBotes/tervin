/**
 * @vitest-environment jsdom
 *
 * #970: finding and filtering inside one finished command, through the real column, card, menu
 * and bar over a real `Terminal`. The host's pages are answered at `window.__TAURI_INTERNALS__`
 * in `block_output_page`'s own wire form. jsdom has no `Worker`, so the product's own
 * `filterworker.ts` is run in a real thread of Node's: a pattern that never ends really does not,
 * and is really ended.
 */

import { readFileSync } from "node:fs";
import { Worker as Thread } from "node:worker_threads";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import ts from "typescript";
import type { BlockSummary } from "../lib/api";
import { useWorkspace } from "../lib/store";
import { FILTER_LINES, PATTERN_MS, inverted, loadOutput, patternRunner, textOf, windowAround, withContext } from "./filterlines";
import { numbered, session } from "./fixtures/osc133";
import { attachHistory, listenForMarks, setCurrentFind } from "./history";
import { HistoryColumn } from "./HistoryColumn";

const internals = window as unknown as Record<string, unknown>;
const globals = globalThis as unknown as Record<string, unknown>;
const threads: Thread[] = [];

/** `Worker` as the bar uses it, over a Node thread running the shipped file. */
class NodeBackedWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private readonly thread: Thread;
  constructor(url: URL | string) {
    expect(String(url)).toContain("filterworker");
    const source = readFileSync(new URL("./filterworker.ts", `file://${__dirname}/`), "utf8");
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    this.thread = new Thread(
      `const { parentPort } = require("node:worker_threads");
       globalThis.addEventListener = (_, f) => parentPort.on("message", (data) => f({ data }));
       globalThis.postMessage = (data) => parentPort.postMessage(data);
       ${js}`,
      { eval: true },
    );
    threads.push(this.thread);
    this.thread.on("message", (data) => this.onmessage?.({ data }));
    this.thread.on("error", (e) => this.onerror?.({ message: String(e) }));
  }
  postMessage(data: unknown) {
    this.thread.postMessage(data);
  }
  terminate() {
    void this.thread.terminate();
  }
}

beforeAll(() => {
  globals.matchMedia ??= () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});

/** Stored output by Block, in pages of 2,000 lines, as the host cuts them. */
let stored: Record<string, string> = {};
let commands: string[] = [];

beforeEach(() => {
  stored = {};
  commands = [];
  globals.Worker = NodeBackedWorker;
  internals.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    invoke: async (cmd: string, args: { blockId: string; before?: number | null }) => {
      commands.push(cmd);
      if (cmd === "plugin:event|listen") return 0;
      if (cmd === "blocks_query") return [];
      if (cmd === "block_output") return stored[args.blockId];
      if (cmd === "command_inspect") throw new Error("not asked here");
      if (cmd !== "block_output_page") throw new Error(`unstubbed command: ${cmd}`);
      const upTo = stored[args.blockId]!.slice(0, args.before ?? undefined);
      const lines = upTo.split("\n").slice(0, -1);
      const above = Math.max(0, lines.length - 2_000);
      const page = lines.slice(above).map((l) => `${l}\r\n`).join("");
      const start = lines.slice(0, above).join("\n").length + (above > 0 ? 1 : 0);
      const body = new TextEncoder().encode(page);
      const wire = new Uint8Array(24 + body.length);
      const head = new DataView(wire.buffer);
      head.setBigUint64(0, BigInt(start), true);
      head.setBigUint64(8, BigInt(above), true);
      wire.set(body, 24);
      return wire.buffer;
    },
  };
  useWorkspace.setState({ notices: [] });
});

afterEach(async () => {
  cleanup();
  await Promise.all(threads.splice(0).map((t) => t.terminate()));
  delete internals.__TAURI_INTERNALS__;
  delete globals.Worker;
});

let n = 0;

/** One finished command that printed `out`, its record bound and its bar opened from the menu. */
async function filtering(out: string[], item = "Show only matching lines") {
  const paneId = `filter-${n++}`;
  const term = new Terminal({ cols: 80, rows: 24, scrollback: 100, allowProposedApi: true });
  const history = attachHistory(paneId, term);
  listenForMarks(term, history);
  let escaped = 0;
  render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => void escaped++} />);
  stored.b0 = out.map((l) => `${l}\n`).join("");
  await act(() => new Promise<void>((r) => term.write(session([{ cmd: "make", out: out.slice(-40) }]), r)));
  await act(async () => {
    history.bind(0, {
      id: "b0", pane_id: "p", thread_id: null, command: "make", cwd: "/", host: "local", project: null,
      started_at: "2026-12-27T10:00:00Z", duration_ms: 1000, exit_code: 0, status: "succeeded", bookmarked: false,
      tags: [], note: null, output_total: stored.b0!.length, output_truncated: false, git_branch: null, error_count: 0,
      warning_count: 0, tests: null, ports: [], preview: "",
    } satisfies BlockSummary);
    await new Promise((r) => setTimeout(r, 20));
  });
  await act(async () => screen.getByRole("button", { name: "Actions for make" }).click());
  await act(async () => screen.getByRole("menuitem", { name: item }).click());
  await waitFor(() => expect(status()).not.toContain("Reading"), { timeout: 20_000 });
  return { paneId, history, escaped: () => escaped };
}

const status = () => screen.getByRole("status").textContent ?? "";
const query = () => screen.getByRole("textbox", { name: "Text to find" });
const type = (value: string) => act(async () => void fireEvent.change(query(), { target: { value } }));
const press = (name: string) => act(async () => screen.getByRole("button", { name }).click());
const drawn = () => [...screen.getByRole("article").querySelectorAll("[data-line]")].map((l) => l.textContent);

const BUILD = ["start", "Error: a", "ok 1", "ok 2", "ok 3", "error: b", "done"];

describe("only the matching lines of one command", () => {
  it("shows_the_matching_lines_and_says_how_many_match_and_how_many_are_hidden", async () => {
    await filtering(BUILD);
    await waitFor(() => expect(document.activeElement).toBe(query()));
    await type("error");
    expect(drawn()).toEqual(["Error: a", "error: b"]);
    expect(status()).toBe("2 lines match of 7, 5 hidden");
    await press("Match case");
    expect(drawn()).toEqual(["error: b"]);
    expect(status()).toBe("1 line matches of 7, 6 hidden");
  });

  it("inverts_and_keeps_the_lines_around_a_match", async () => {
    await filtering(BUILD);
    await type("ok");
    await press("Lines that do not match");
    expect(drawn()).toEqual(["start", "Error: a", "error: b", "done"]);
    await press("Lines that do not match");
    await type("Error: a");
    await act(async () => void fireEvent.change(screen.getByLabelText("Lines around"), { target: { value: "1" } }));
    expect(drawn()).toEqual(["start", "Error: a", "ok 1"]);
    // The match is told from the lines around it by more than colour, and only it is counted.
    expect([...document.querySelectorAll("[data-hit]")].map((l) => l.textContent)).toEqual(["Error: a"]);
    expect(status()).toBe("1 line matches of 7, 4 hidden");
  });

  it("clearing_brings_every_line_back_and_nothing_was_written", async () => {
    const { history, escaped } = await filtering(BUILD);
    const before = history.cards()[0]!.lines;
    await type("ok");
    expect(drawn()).toHaveLength(3);
    await type("");
    expect(drawn()).toEqual(BUILD);
    await type("ok");
    fireEvent.keyDown(query(), { key: "Escape" });
    expect(screen.queryByRole("search")).toBeNull();
    expect(drawn()).toEqual(BUILD);
    // Escape closed the bar and did not leave the cards.
    expect(escaped()).toBe(0);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Actions for make");
    expect(history.cards()[0]!.lines).toBe(before);
    // Every command the host was given is a read.
    const reads = ["block_output_page", "blocks_query", "command_inspect", "plugin:event|listen"];
    expect(commands.filter((c) => !reads.includes(c))).toEqual([]);
  });

  it("reads_output_far_above_what_the_card_had_loaded", async () => {
    await filtering(["first needle", ...numbered(4_999)]);
    await type("needle");
    expect(drawn()).toEqual(["first needle"]);
    expect(status()).toBe("1 line matches of 5000, 4999 hidden");
  });

  it("an_agents_command_is_searched_in_all_the_store_kept_of_it", async () => {
    // Its card draws one line of an excerpt, and no pane holds its rows.
    stored.a1 = "one\ntwo\n";
    const { rows, above } = await loadOutput("no-such-pane", { id: "a1" } as BlockSummary);
    expect([rows.map(textOf), above]).toEqual([["one", "two"], 0]);
  });

  it("says_what_it_did_not_read_and_draws_a_thousand_lines_at_a_time", async () => {
    // Long lines and over 8 MiB, which a card reads only when asked: the filter reads it and the
    // card is left with what the screen had.
    const { history } = await filtering(numbered(FILTER_LINES + 2_001).map((l) => l.padEnd(170, ".")));
    expect(history.cards()[0]!.stored).toBeNull();
    await type("1");
    expect(status()).toContain("of 50000,");
    expect(status()).toContain("The first 2001 lines were not read, so not counted.");
    expect(drawn()).toHaveLength(1_000);
    await act(async () => screen.getByRole("button", { name: /more matching lines/ }).click());
    expect(drawn()).toHaveLength(2_000);
  }, 120_000);
});

describe("a pattern a person wrote", () => {
  it("matches_and_a_half_typed_one_is_not_a_failure", async () => {
    await filtering(BUILD);
    await press("Regular expression");
    await type("^ok [12]$");
    await waitFor(() => expect(drawn()).toEqual(["ok 1", "ok 2"]));
    await type("ok [");
    expect(status()).toBe("Not a complete regular expression yet");
    expect(drawn()).toEqual(BUILD);
  });

  it("an_answer_already_on_its_way_is_not_taken_for_the_next_pattern_s", async () => {
    const sent: { onmessage: ((e: { data: unknown }) => void) | null }[] = [];
    globals.Worker = class extends NodeBackedWorker {
      constructor(url: URL) {
        super(url);
        sent.push(this);
      }
    };
    const runner = patternRunner(["red", "blue"]);
    const first = runner.run(/^red$/);
    const second = runner.run(/^blue$/);
    // The first thread's answer, delivered after its question was replaced.
    sent[0]!.onmessage!({ data: [0] });
    expect(await first).toBe("superseded");
    expect(await second).toEqual([1]);
    runner.dispose();
  });

  it("a_thread_that_fails_is_said_and_the_next_search_is_not_marked_by_it", async () => {
    globals.Worker = class extends NodeBackedWorker {
      override postMessage() {
        this.onerror?.({ message: "no thread" });
      }
    };
    await filtering(BUILD);
    await press("Regular expression");
    await type("ok");
    await waitFor(() => expect(status()).toBe("The output could not be searched: no thread"));
    await press("Regular expression");
    expect(status()).toBe("3 lines match of 7, 4 hidden");
  });

  it("one_that_never_ends_is_ended_and_the_window_stays_free", async () => {
    await filtering([...BUILD, `${"a".repeat(60)}!`]);
    await press("Regular expression");
    await type("(a+)+$");
    // The window's own thread still runs its timers while the pattern does not end.
    const asked = performance.now();
    await act(() => new Promise<void>((r) => setTimeout(r, 50)));
    expect(performance.now() - asked).toBeLessThan(PATTERN_MS);
    expect(status()).toBe("Searching");
    await waitFor(() => expect(status()).toContain("was stopped"), { timeout: PATTERN_MS * 4 });
    expect(drawn()).toContain("start");
    // The next pattern gets a thread that answers.
    await type("^done$");
    await waitFor(() => expect(drawn()).toEqual(["done"]), { timeout: PATTERN_MS * 2 });
  });
});

describe("finding within one command", () => {
  it("steps_through_the_matches_and_hides_nothing", async () => {
    await filtering(BUILD, "Find in this output");
    await type("ok");
    const at = () => document.querySelector("[data-match=current]")?.textContent;
    expect(drawn()).toEqual(BUILD);
    expect(status()).toBe("Match 1: 3 lines match of 7, 0 hidden");
    expect(at()).toBe("ok 1");
    fireEvent.keyDown(query(), { key: "Enter" });
    expect(at()).toBe("ok 2");
    fireEvent.keyDown(query(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(query(), { key: "Enter", shiftKey: true });
    expect(at()).toBe("ok 3");
    await press("Only matching");
    expect(drawn()).toEqual(["ok 1", "ok 2", "ok 3"]);
  });

  it("inverting_after_a_step_starts_at_the_first_of_the_new_matches", async () => {
    await filtering(["hit 1", "hit 2", "miss"], "Find in this output");
    await type("hit");
    fireEvent.keyDown(query(), { key: "Enter" });
    await press("Lines that do not match");
    expect(status()).toBe("Match 1: 1 line matches of 3, 0 hidden");
  });

  it("a_line_the_panes_own_find_stands_on_is_never_hidden", async () => {
    const { paneId, history } = await filtering(BUILD);
    await type("ok");
    act(() => setCurrentFind(paneId, { key: history.cards()[0]!.key, line: 1 }));
    expect(document.querySelector("[data-match=current]")?.textContent).toBe("Error: a");
    expect(status()).toContain("Every line is shown");
    act(() => setCurrentFind(paneId, null));
    expect(drawn()).toEqual(["ok 1", "ok 2", "ok 3"]);
  });

  it("no_match_is_said", async () => {
    await filtering(BUILD, "Find in this output");
    await type("absent");
    expect(status()).toBe("0 lines match of 7, 0 hidden");
    expect(drawn()).toEqual(BUILD);
  });
});

describe("the arithmetic", () => {
  it("overlapping_context_is_drawn_once_and_a_window_holds_its_match", () => {
    expect(withContext([1, 3, 9], 1, 10)).toEqual([0, 1, 2, 3, 4, 8, 9]);
    expect(withContext([], 5, 10)).toEqual([]);
    expect(inverted([0, 2], 4)).toEqual([1, 3]);
    expect(windowAround(0, 10)).toEqual({ from: 0, to: 10 });
    expect(windowAround(4_999, 5_000)).toEqual({ from: 4_000, to: 5_000 });
    expect(windowAround(2_500, 5_000)).toEqual({ from: 2_000, to: 3_000 });
  });
});
