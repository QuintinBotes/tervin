/**
 * @vitest-environment jsdom
 *
 * A regular expression in a pane's find bar runs in a thread that can be ended, over the finished
 * commands and the grid. The app, its pane, its `Terminal` and the shipped `filterworker.ts` are
 * real; only the shell's bytes are written here.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { fromItsShell } from "../signedmarks.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { PATTERN_MS } from "../terminal/filterlines";
import { NodeBackedWorker, endThreads } from "../terminal/fixtures/nodeworker";
import { session } from "../terminal/fixtures/osc133";
import { historyCards } from "../terminal/history";
import { findPattern, paneObservability, paneTerminal } from "./TerminalPane";

const globals = globalThis as unknown as Record<string, unknown>;
let feed: (bytes: Uint8Array) => void = () => {};

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  globals.Worker = NodeBackedWorker;
  for (const quiet of ["ptyWrite", "ptyResize", "ptyClose", "uiLog"] as const) vi.spyOn(api, quiet).mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return { pane_id: "backend", shell: "zsh", integration_installed: true, integration_note: null } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(async () => {
  cleanup();
  await endThreads();
  delete globals.Worker;
  vi.restoreAllMocks();
});

/** A pane that printed `text`, with its find bar open and set to a regular expression. */
async function finding(text: string) {
  await mountApp();
  const s = useWorkspace.getState();
  const pane = s.tabs.find((tab) => tab.id === s.activeTabId)!.activePaneId!;
  await waitFor(() => expect(paneObservability(pane)).toEqual({ kind: "observed" }));
  const term = paneTerminal(pane)!;
  const print = async (more: string) => {
    act(() => feed(new TextEncoder().encode(more)));
    await act(() => new Promise<void>((r) => term.write("", r)));
  };
  await print(text);
  act(() => useWorkspace.getState().setSearch(true));
  const input = await screen.findByRole("textbox", { name: "Find in terminal" });
  const bar = within(input.closest('[role="search"]') as HTMLElement);
  fireEvent.click(bar.getByRole("button", { name: "Regular expression" }));
  const type = (value: string) => act(async () => void fireEvent.change(input, { target: { value } }));
  const press = (shiftKey = false) => act(async () => void fireEvent.keyDown(input, { key: "Enter", shiftKey }));
  const plain = () => act(async () => void fireEvent.click(bar.getByRole("button", { name: "Regular expression" })));
  return { pane, term, print, type, press, plain, status: () => bar.getByRole("status").textContent };
}

it("a_pattern_that_never_ends_is_ended_and_said_and_the_window_stays_free", async () => {
  const { type, status } = await finding(`${"a".repeat(60)}!\r\nred\r\n`);
  const asked = performance.now();
  await type("(a+)+$");
  await act(() => new Promise<void>((r) => setTimeout(r, 50)));
  expect(performance.now() - asked).toBeLessThan(PATTERN_MS);
  expect(status()).toBe("Searching");
  await waitFor(() => expect(status()).toBe("stopped after 2 seconds"), { timeout: PATTERN_MS * 3 });
  // The next one starts afresh.
  await type("^r.d$");
  await waitFor(() => expect(status()).toBe("match"));
}, 30_000);

it("the_grid_s_matches_are_selected_where_they_are_and_stepped_through_both_ways", async () => {
  const wide = "\u4f60\u597d";
  const { term, type, press, status } = await finding(`${wide} err12\r\nno\r\n${"x".repeat(78)}err345\r\n`);
  await type("err\\d+");
  await waitFor(() => expect(status()).toBe("match"));
  expect(term.getSelection()).toBe("err12");
  await press();
  // Over the edge of a row, as one match.
  const over = term.getSelectionPosition()!;
  expect(over.end.y - over.start.y).toBe(1);
  expect(term.getSelection().replace(/\n/g, "")).toBe("err345");
  await press();
  expect(term.getSelection()).toBe("err12");
  await press(true);
  expect(term.getSelection().replace(/\n/g, "")).toBe("err345");
  await type("nothing \\d");
  await waitFor(() => expect(status()).toBe("no match"));
}, 30_000);

it("finished_commands_and_the_grid_are_one_find_and_later_output_is_found_at_the_next_press", async () => {
  const { pane, term, print, type, press, status } = await finding(session([{ cmd: "make", out: ["one e1", "two", "three e3"] }]));
  await waitFor(() => expect(historyCards(pane)).toHaveLength(1));
  await type("e\\d$");
  await waitFor(() => expect(status()).toBe("in 1 command"));
  await print("later e4\r\n");
  await press();
  await waitFor(() => expect(status()).toBe("in 1 command and on screen"));
  const seen: (string | undefined)[] = [];
  for (let i = 0; i < 3; i++) {
    seen.push(document.querySelector('[data-match="current"]')?.textContent ?? term.getSelection());
    await press();
    await waitFor(() => expect(status()).toBe("in 1 command and on screen"));
  }
  expect([...seen].sort()).toEqual(["e4", "one e1", "three e3"]);
}, 30_000);

it("an_older_find_whose_output_was_read_late_does_not_end_the_one_that_took_its_place", async () => {
  const { pane } = await finding("red\r\nBLUE\r\n");
  const regex = { regex: true };
  const older = findPattern(pane, "r.d", regex, true);
  const newer = findPattern(pane, "b.ue", regex, true);
  // What `findInStored` does once the store has answered it, for the query before and for the
  // same words with other settings.
  expect(await findPattern(pane, "r.d", regex, false)).toBeNull();
  expect(await findPattern(pane, "b.ue", { regex: true, caseSensitive: true }, false)).toBeNull();
  expect(await older).toBeNull();
  expect(await newer).toMatchObject({ found: true, onScreen: true });
}, 30_000);

it("a_press_passes_by_a_match_the_program_has_written_over", async () => {
  const { term, print, type, press, status } = await finding("err1\r\nerr2\r\n");
  await type("err\\d");
  await waitFor(() => expect(status()).toBe("match"));
  expect(term.getSelection()).toBe("err1");
  await print("\x1b[A\x1b[2Kokay\r\n");
  await press();
  expect(term.getSelection()).toBe("err1");
  await waitFor(() => expect(status()).toBe("match"));
  await print("\x1b[2A\x1b[2Kokay\r\n\r\n");
  await press();
  expect(term.getSelection()).toBe("");
  await waitFor(() => expect(status()).toBe("no match"));
}, 30_000);

it("a_thousand_matches_on_one_long_line_read_it_a_few_times_and_not_once_for_each", async () => {
  const { term, type, status } = await finding(`${"a".repeat(20_000)}\r\n`);
  const getLine = vi.spyOn(Object.getPrototypeOf(term.buffer.active) as typeof term.buffer.active, "getLine");
  await type("a");
  await waitFor(() => expect(status()).toBe("match"), { timeout: 20_000 });
  const reads = getLine.mock.calls.length;
  // 250 rows, read to be searched, to be checked and to be placed, and again for the first step.
  expect(reads).toBeGreaterThan(250);
  expect(reads).toBeLessThan(250 * 20);
}, 60_000);

it("a_printed_no_break_space_at_the_end_of_a_line_is_searched", async () => {
  const { type, status } = await finding("abc\u00a0\r\n");
  await type("abc\\u00a0$");
  await waitFor(() => expect(status()).toBe("match"));
}, 30_000);

it("plain_text_is_found_after_half_a_pattern_was_left", async () => {
  const { type, plain, status } = await finding("a[1]\r\n");
  await type("[");
  expect(status()).toBe("\u2026");
  await plain();
  await waitFor(() => expect(status()).toBe("match"));
}, 30_000);
