/**
 * @vitest-environment jsdom
 *
 * A Block becoming a card inside a mounted pane, from the two events the backend sends.
 *
 * `blockcards.test.ts` drives the registry against a bare `Terminal` and settles what a
 * decoration does. This is the other half, and it is the half a registry test cannot
 * reach: that the pane subscribes to both Block events, filters them by the id the
 * *backend* generated rather than the one the store keys panes by, hands the registry the
 * same marker the Block chords walk, and draws the header through a portal into an element
 * xterm made.
 *
 * Everything is real except the Tauri boundary, in the shape
 * `terminal-currentline.dom.test.tsx` established: a real `Terminal`, real PTY bytes
 * through the `onOutput` callback `ptySpawn` is handed, and the shell's own OSC 133 marker
 * as bytes rather than as an announcement. The two `block://` payloads are the only things
 * synthesised here, because they come from `block-engine` over IPC and there is no backend
 * in this lane.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import {
  TerminalPane,
  clearPane,
  currentLine,
  paneCards,
  paneObservability,
  selectAllInPane,
  serialisePane,
} from "./TerminalPane";
import { disposeAll } from "../terminal/blockcards";
import { historyCards, holdReleases } from "../terminal/history";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_blockcards";
const BACKEND_PANE = "backend_blockcards";

/** OSC 133;B, the sequence `tervin.zsh` appends to `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
/** OSC 133;A, the mark `tervin.zsh`'s precmd writes before the prompt is drawn. */
const PROMPT_START = "\x1b]133;A\x07";
/** OSC 133;C, the mark its preexec writes as the shell hands off to the command. */
const COMMAND_START = "\x1b]133;C\x07";
/** OSC 133;D, the mark that carries the exit status back. */
const commandEnd = (code: number) => `\x1b]133;D;${code}\x07`;
/** The two sequences a full-screen program brackets its own screen with. */
const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";
const PROMPT = "$ ";

/** One command written the way a shell with the hook loaded writes it. */
function fastCommand(command: string, out: string): string {
  return (
    PROMPT_START +
    PROMPT +
    PROMPT_END +
    `${command}\r\n` +
    COMMAND_START +
    `${out}\r\n` +
    commandEnd(0)
  );
}

/**
 * What a supervisor repeats into a pane that took its session back.
 *
 * A whole command with its own marks, because the marks are the point: the backend read
 * these bytes the first time round and no `block://started` is coming for the `133;C`
 * inside them.
 */
const REPLAYED = fastCommand("printf from-the-daemon", "from-the-daemon");

/**
 * The same replay cut off inside the command, which is what a supervisor hands back when the
 * session was taken mid-run.
 *
 * The `133;D` is the whole difference: without it the replay leaves a command open, so the
 * start channel has read one mark the end channel has not.
 */
const REPLAYED_MID_COMMAND = REPLAYED.slice(0, REPLAYED.indexOf("\x1b]133;D"));

/** What `ptyAttach` repeats into the pane, which one case below replaces. */
let replayed = REPLAYED;

let feed: ((bytes: Uint8Array) => void) | null = null;
let listeners: Map<string, (payload: unknown) => void>;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, as in `terminal-currentline.dom.test.tsx`.
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  // These claims read finished cards off the grid, where spec 049's release no longer leaves
  // them; the pairing they hold is what the release binds records by. See `holdReleases`.
  holdReleases(true);
  feed = null;
  replayed = REPLAYED;
  listeners = new Map();
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  // A supervisor handing this pane's session back, in the shape
  // `terminal-reattach.dom.test.tsx` established: the replayed bytes and then the
  // boundary, both in one task, which is the order the Tauri channel numbers them in.
  // Only reached by a pane the store gave an `attachId` to.
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, size, onOutput, onReplayed) => {
    feed = fromItsShell(onOutput);
    const bytes = new TextEncoder().encode(replayed);
    feed(bytes);
    onReplayed({
      kind: "replayed",
      pane_id: paneId,
      bytes: bytes.length,
      missing: null,
      alternate_screen: false,
      size: [size.cols, size.rows],
    });
    return { pane_id: BACKEND_PANE, alive: true, secure_input: false };
  });

  useWorkspace.setState({
    notices: [],
    appearance: DEFAULT_APPEARANCE,
    logLines: [],
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  holdReleases(false);
  cleanup();
  disposeAll();
  window.localStorage.clear();
});

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** Wait until this pane's session has come back and its replay has been read. */
async function reattached() {
  await waitFor(() =>
    expect(useWorkspace.getState().notices.join()).toContain("A pane was reattached"),
  );
}

/** A mounted pane with nothing written into it yet. */
async function mounted() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
}

/** A mounted pane sitting at a drawn prompt, which is where a Block starts. */
async function atAPrompt() {
  await mounted();
  output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
}

/** One Block summary, with only the fields this path reads set to anything meaningful. */
function summary(over: Partial<api.BlockSummary>): api.BlockSummary {
  return {
    id: "block-1",
    pane_id: BACKEND_PANE,
    thread_id: null,
    command: "pnpm test",
    cwd: "/fixture",
    host: "local",
    project: null,
    started_at: "2026-09-07T00:00:00Z",
    duration_ms: null,
    exit_code: null,
    status: "running",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  };
}

/** Deliver one of the two Block events the pane subscribes to. */
function emit(event: "block://started" | "block://finished", block: api.BlockSummary) {
  const handler = listeners.get(event);
  if (!handler) throw new Error(`the pane never subscribed to ${event}`);
  act(() => handler(block));
}

/** The pane's own cards, through the accessor a caller with a pane id has. */
function cards() {
  return paneCards(PANE);
}

/** Every line of the pane's buffer, as the terminal itself would hand it back. */
function buffer(): string {
  const text = serialisePane(PANE);
  if (text === null) throw new Error("the pane holds no terminal");
  return text;
}

/**
 * The buffer as rows, indexed the way `CardView.startLine` counts them.
 *
 * `SerializeAddon` writes the buffer from its first line and separates rows with `\r\n`,
 * so the index of a row here is the absolute buffer line a marker on it reports. That is
 * what makes a row assertion a statement about *where* the card starts rather than about
 * a number this test picked.
 *
 * True only while nothing on screen has wrapped: a logical line longer than the grid is
 * two buffer rows and one row here, and every index after it is short by one. Every
 * caller below writes lines well inside 80 columns. The reattach test is the exception,
 * because the banner the pane writes is wider than that, and it asserts against the row
 * count a finished card reports instead.
 */
function rows(): string[] {
  return buffer().split("\r\n");
}

describe("a Block becoming a card in a mounted pane", () => {
  it("opens_a_card_on_the_row_the_shell_drew_its_prompt_on", async () => {
    await atAPrompt();
    emit("block://started", summary({}));
    // The shell's own `133;C`, which is where the card is drawn: the event says which Block
    // this is and the mark says where it is, and neither half draws one on its own.
    output("pnpm test\r\n" + COMMAND_START);

    await waitFor(() => expect(cards()).toHaveLength(1));
    const card = cards()[0]!;
    expect(card.command).toBe("pnpm test");
    expect(card.status).toBe("running");

    // The prompt is still in the buffer under the header, which is the whole of what
    // "the header overlays the prompt row" costs and does not cost: the text is what
    // copy, search and `serialize` return, and the card is drawn over it.
    expect(card.startLine).toBeGreaterThanOrEqual(0);
    expect(buffer()).toContain(PROMPT.trim());

    // And the header really reached an element xterm made, through the portal.
    await waitFor(() => expect(cards()[0]!.element).not.toBeNull());
    await waitFor(() =>
      expect(document.querySelector(".block-card-header")?.textContent).toContain("pnpm test"),
    );
  });

  it("opens_on_the_prompt_row_when_the_whole_block_is_written_before_the_event", async () => {
    await mounted();
    // One PTY read carrying the prompt, the echo of the command line, the command's
    // output and the next prompt. That is what a fast command produces, and the event
    // naming the Block crosses IPC and arrives after every one of those bytes: measured
    // three ways in the running window, and the reason the card used to open on the row
    // the cursor stood on, which by then was the next prompt's.
    output(
      PROMPT_START +
        PROMPT +
        PROMPT_END +
        "printf hi\r\n" +
        COMMAND_START +
        "hi\r\n" +
        commandEnd(0) +
        PROMPT_START +
        PROMPT +
        PROMPT_END,
    );
    emit("block://started", summary({ command: "printf hi" }));

    await waitFor(() => expect(cards()).toHaveLength(1));
    const lines = rows();
    const promptRow = lines.findIndex((row) => row.includes("printf hi"));
    expect(promptRow).toBeGreaterThanOrEqual(0);
    // The claim, read off the buffer rather than as a literal: the card starts on the row
    // the shell drew its prompt on and echoed the command onto.
    expect(cards()[0]!.startLine).toBe(promptRow);
    expect(lines[promptRow]).toContain(PROMPT.trim());
    // The output is the row under it, inside the card, and the next prompt is the row
    // under that, which is the one a marker taken at event time would have landed on.
    expect(lines[promptRow + 1]).toContain("hi");
    expect(lines[promptRow + 2]).toContain(PROMPT.trim());
    expect(lines[promptRow + 2]).not.toContain("printf");

    // And the header decoration is on that row: `openCard` registers it against the very
    // marker `startLine` is read from, so a header anywhere else is a different start
    // line. What is checked here is that it exists and drew this command.
    await waitFor(() => expect(cards()[0]!.header).not.toBeNull());
    await waitFor(() =>
      expect(document.querySelector(".block-card-header")?.textContent).toContain("printf hi"),
    );
  });

  it("opens_on_the_prompt_row_when_the_event_arrives_before_the_command_runs", async () => {
    await mounted();
    output(PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    // The other order, which a command that takes a while produces: the event crosses while
    // the shell is still on the prompt row it started from, so it is held until the shell's
    // own `133;C` says which row that was. The row it then gets is the prompt's, which is
    // the same answer the other order gives, and that is the claim.
    emit("block://started", summary({ id: "block-slow", command: "sleep 1" }));
    output("sleep 1\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));
    const startLine = cards()[0]!.startLine;

    output("done\r\n" + commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-slow", status: "succeeded", exit_code: 0, duration_ms: 1_000 }),
    );
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));

    // Unmoved by the output, and by the `133;C` that arrived after its own event.
    expect(cards()[0]!.startLine).toBe(startLine);
    expect(rows()[startLine]).toContain("sleep 1");
    expect(cards()[0]!.rows).toBeGreaterThan(1);

    // And the mark that arrived late did not go to the *next* command: a row this Block had
    // already been answered with would put every card after it one behind.
    output(PROMPT_START + PROMPT + PROMPT_END);
    output("printf hi\r\n" + COMMAND_START + "hi\r\n" + commandEnd(0) + PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ id: "block-fast", command: "printf hi" }));

    await waitFor(() => expect(cards()).toHaveLength(2));
    const after = rows();
    const secondPrompt = after.findIndex((row) => row.includes("printf hi"));
    expect(secondPrompt).toBeGreaterThan(startLine);
    expect(cards()[1]!.startLine).toBe(secondPrompt);
  });

  it("counts_a_command_start_that_carried_no_prompt_mark_rather_than_skipping_it", async () => {
    await mounted();
    // A `133;C` with no `133;B` before it, which is a shell whose `PS1` lost the mark and
    // a prompt row already trimmed out of scrollback. `recordBlockStartRow` records no row
    // for it, deliberately, and the event that answers it draws no card: the row is not
    // guessed from the echo at the mark and it is not guessed from the cursor here either.
    output("printf first\r\n" + COMMAND_START + "first\r\n" + commandEnd(0));
    emit("block://started", summary({ id: "block-1", command: "printf first" }));

    // The claim is about the *next* command, and it is why a mark with no row still takes
    // an entry. Skipping it would leave this Block's event to find nothing counted, take
    // a credit for a mark that had already been and gone, and spend it on the mark below,
    // and every Block in the pane after it would be a card on the cursor's row.
    output(fastCommand("printf second", "second") + PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    await waitFor(() => expect(cards()).toHaveLength(1));

    const lines = rows();
    const secondPrompt = lines.findIndex((row) => row.includes("printf second"));
    expect(secondPrompt).toBeGreaterThanOrEqual(0);
    expect(cards()[0]!.blockId).toBe("block-2");
    expect(cards()[0]!.startLine).toBe(secondPrompt);
  });

  /**
   * A flush that proves every start event has been answered.
   *
   * The started handler does its work inside `term.write("", cb)`, and xterm's write queue
   * is FIFO, so a write made after the events drains only once each of their callbacks has
   * run. Waiting on a prompt this writes is therefore a wait on the answers, which is what
   * lets a case below assert that no card was drawn rather than that none had been yet.
   */
  async function settleAtAPrompt() {
    output(PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
  }

  it("draws_no_card_for_a_start_event_that_reached_the_pane_ahead_of_every_byte", async () => {
    await mounted();
    // The arrangement `docs/PERFORMANCE.md`'s row 2 was measured in: the events cross IPC
    // ahead of the bytes the same commands wrote, so the pane's queue of marked rows is
    // empty and the cursor is still the top of a buffer nothing has been written into.
    // Every card the attribution read started on line 0 for this reason, and line 0 is not
    // a row anything observed to be any of these Blocks': it is where an empty buffer's
    // cursor sits.
    for (let i = 1; i <= 3; i++) {
      emit("block://started", summary({ id: `block-${i}`, command: `printf c${i}` }));
    }
    await settleAtAPrompt();

    expect(cards()).toEqual([]);
  });

  it("opens_one_card_on_a_prompt_row_and_draws_none_for_the_events_behind_it", async () => {
    await atAPrompt();
    // Three events against one prompt, and the shell then runs one command on it. The first
    // execute mark opens a position on that prompt row; the second and third events are
    // behind it and a card for either would be a second and a third Block claiming one
    // command's row, so the prompt is spent when the first mark takes it.
    for (let i = 1; i <= 3; i++) {
      emit("block://started", summary({ id: `block-${i}`, command: `printf c${i}` }));
    }
    output("printf c1\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));
    const promptRow = cards()[0]!.startLine;

    // The two execute marks the other two events are owed, with no prompt of their own
    // between them, which is what the shell writes for a command list on one line.
    output("c1\r\n" + commandEnd(0) + COMMAND_START + COMMAND_START);
    await settleAtAPrompt();

    expect(cards().map((card) => card.blockId)).toEqual(["block-1"]);
    const lines = rows();
    expect(lines[promptRow]).toContain("printf c1");
  });

  it("keeps_every_prompt_row_when_nine_commands_precede_their_events_in_separate_writes", async () => {
    await mounted();
    // Nine command lines submitted before a single event came back, which a paste into a
    // shell with bracketed paste off produces. Separate reads must preserve the same
    // pairing as a single read carrying the whole burst.
    const commands = Array.from({ length: 9 }, (_, i) => `printf c${i + 1}`);
    for (const command of commands) output(fastCommand(command, "out"));

    commands.forEach((command, i) => {
      emit("block://started", summary({ id: `block-${i + 1}`, command }));
    });
    await waitFor(() => expect(cards()).toHaveLength(9));

    // Read after the cards, because `term.write` is buffered and a buffer read taken
    // before the queue drains is a read of the rows that had arrived, not of these.
    const lines = rows();
    const promptRows = commands.map((command) => {
      const row = lines.findIndex((line) => line.includes(command));
      expect(row).toBeGreaterThanOrEqual(0);
      return row;
    });

    cards().forEach((card, i) => {
      expect(card.startLine).toBe(promptRows[i]);
    });
  });

  async function expectBurstPromptRows(count: number) {
    await mounted();
    const commands = Array.from({ length: count }, (_, i) => `printf burst_${i + 1}_done`);
    // A single write lets all the marks outrun the event channel, as a burst of fast
    // commands can. The final prompt distinguishes a cursor fallback from every Block.
    output(
      commands.map((command) => fastCommand(command, "out")).join("") +
        PROMPT_START + PROMPT + PROMPT_END,
    );
    await waitFor(() => expect(currentLine(PANE)).toBe(""));

    const lines = rows();
    const promptRows = commands.map((command) =>
      lines.findIndex((line) => line === PROMPT + command),
    );
    expect(promptRows.every((row) => row >= 0)).toBe(true);
    const cursorRow = lines.findIndex((line) =>
      line.includes(PROMPT.trim()) && !line.includes("printf"),
    );
    expect(cursorRow).toBe(count * 2);

    commands.forEach((command, i) => {
      emit("block://started", summary({ id: `block-${i + 1}`, command }));
    });
    await waitFor(() => expect(cards()).toHaveLength(count));

    cards().forEach((card, i) => {
      const promptRow = promptRows[i]!;
      expect.soft({
        block: card.blockId,
        command: card.command,
        startLine: card.startLine,
        fellBackToCursor: card.startLine === cursorRow,
      }).toEqual({
        block: `block-${i + 1}`,
        command: commands[i],
        startLine: promptRow,
        fellBackToCursor: false,
      });
    });
  }

  it("opens_every_block_on_its_own_prompt_row_when_a_10_command_burst_precedes_the_events", async () => {
    await expectBurstPromptRows(10);
  });

  it("opens_every_block_on_its_own_prompt_row_when_a_20_command_burst_precedes_the_events", async () => {
    await expectBurstPromptRows(20);
  });

  /**
   * The two tripwire cases register 1,025 real markers and decorations each, which took
   * 1.8 seconds on an idle machine and failed under vitest's five-second default the
   * first time the whole suite ran beside an e2e build: a load-sensitive test is a wrong
   * answer the honesty rule forbids as much as a wrong assertion. Thirty seconds is a
   * bound on how long a healthy run may take on a loaded machine, the same bound the
   * Settings tests give their first render, and not an estimate of the cost.
   */
  const TRIPWIRE_TIMEOUT_MS = 30_000;

  it("refuses_the_counterparts_of_the_marks_it_released_and_keeps_the_rows_it_did_not",
    async () => {
      await mounted();
      // One beyond the 1,024-start tripwire. Every one of these commands is written with no
      // event behind it, so the mark channel runs away from the event channel and the
      // 1,025th mark is the one that crosses the line.
      const orphans = Array.from({ length: 1025 }, (_, i) => `printf orphan_${i + 1}_done`);
      output(orphans.map((command) => fastCommand(command, "out")).join("") +
        PROMPT_START + PROMPT + PROMPT_END);
      await waitFor(() => expect(currentLine(PANE)).toBe(""), { timeout: TRIPWIRE_TIMEOUT_MS });

      const lines = useWorkspace.getState().logLines;
      expect.soft(lines).toHaveLength(1);
      expect.soft(lines[0]).toMatchObject({
        source: "pty",
        severity: "warning",
        raw: null,
        text: expect.stringContaining(`pane ${PANE}: counted 1025 command starts`),
      });
      expect.soft(lines[0]?.text).toContain("terminal marks without matching Block events");
      expect.soft(lines[0]?.text).toContain("released the rows they marked and kept the count");
      expect.soft(lines[0]?.text).not.toContain("at the cursor");
      expect.soft(Number.isFinite(Date.parse(lines[0]?.at ?? ""))).toBe(true);

      // A real command after the reset, whose own mark is queued normally.
      output("\r" + fastCommand("printf after_one", "out") + PROMPT_START + PROMPT + PROMPT_END);

      // And now the delayed counterparts of the discarded starts, interleaved with a second
      // real command. Each of them is owed an answer and the answer is that no row was
      // observed: the only rows the queue holds by now are the two commands below, and the
      // cursor is one of those too.
      for (let i = 0; i < 600; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: orphans[i]! }));
      }
      output("\r" + fastCommand("printf after_two", "out") + PROMPT_START + PROMPT + PROMPT_END);
      for (let i = 600; i < orphans.length; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: orphans[i]! }));
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      // Not one card between them. Before the accounting survived the reset, the first of
      // these took the prompt row of `printf after_one`, which is a header over a command
      // that had not even been submitted when this Block ran.
      expect(cards()).toEqual([]);

      // The two rows the reset did not touch are still their own commands', which is the
      // other half of keeping the count: the queue was not consumed by the counterparts.
      emit("block://started", summary({ id: "block-after-one", command: "printf after_one" }));
      emit("block://started", summary({ id: "block-after-two", command: "printf after_two" }));
      await waitFor(() => expect(cards()).toHaveLength(2), { timeout: TRIPWIRE_TIMEOUT_MS });
      const wholeBuffer = serialisePane(PANE, DEFAULT_APPEARANCE.scrollback)!.split("\r\n");
      for (const [id, command] of [
        ["block-after-one", "printf after_one"],
        ["block-after-two", "printf after_two"],
      ] as const) {
        const promptRow = wholeBuffer.findIndex((line) => line === PROMPT + command);
        expect(promptRow).toBeGreaterThanOrEqual(0);
        expect(cards().find((card) => card.blockId === id)!.startLine).toBe(promptRow);
      }
      expect(useWorkspace.getState().logLines).toHaveLength(1);
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  it("does_not_hand_a_late_mark_to_a_new_command_after_releasing_the_events_ahead_of_it",
    async () => {
      await mounted();
      // The other direction: 1,025 events with no marks behind them, which is a channel that
      // has stopped pairing rather than a burst. Not one of them draws a card: no `133;B`
      // has been parsed in this pane at all, so nothing has observed a row for any of them
      // and the cursor is the top of a buffer nothing has been written into.
      const orphans = Array.from({ length: 1025 }, (_, i) => `printf orphan_${i + 1}_done`);
      act(() => {
        orphans.forEach((command, i) => {
          emit("block://started", summary({ id: `orphan-${i + 1}`, command }));
        });
      });
      // The tripwire's own line is what says all 1,025 were answered, which a card count of
      // zero cannot say on its own.
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      expect(cards()).toEqual([]);

      const lines = useWorkspace.getState().logLines;
      expect.soft(lines).toHaveLength(1);
      expect.soft(lines[0]?.text).toContain(`pane ${PANE}: counted 1025 command starts`);
      expect.soft(lines[0]?.text).toContain("Block events without matching terminal marks");
      expect.soft(lines[0]?.text).toContain("kept the count");
      expect.soft(lines[0]?.text).not.toContain("at the cursor");

      // A real command runs now. Its mark is owed to the first of those events and is spent
      // against it, so it is not in the queue for anything else to take.
      output("\r" + fastCommand("printf after_one", "out") + PROMPT_START + PROMPT + PROMPT_END);
      await waitFor(() => expect(currentLine(PANE)).toBe(""));
      const wholeBuffer = serialisePane(PANE, DEFAULT_APPEARANCE.scrollback)!.split("\r\n");
      const promptRow = wholeBuffer.findIndex((line) => line === PROMPT + "printf after_one");
      expect(promptRow).toBeGreaterThanOrEqual(0);

      // And a new Block announced after it takes no row at all rather than that one.
      // Zeroing the credit at the reset is what let a card open on a prompt row belonging
      // to a command 1,025 Blocks older than it; keeping it is what says this pane's two
      // channels are still out of step, which is the whole reason the prompt on screen
      // cannot be attributed to whichever event arrives next.
      emit("block://started", summary({ id: "block-new", command: "printf new" }));
      output("\r" + fastCommand("printf settle", "out") + PROMPT_START + PROMPT + PROMPT_END);
      await waitFor(() => expect(buffer()).toContain("printf settle"));
      expect(cards()).toEqual([]);
      expect(wholeBuffer[promptRow]).toContain("printf after_one");
      expect(useWorkspace.getState().logLines).toHaveLength(1);
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  it("seals_the_card_whose_end_mark_crossed_the_bound_and_keeps_the_rows_it_sealed",
    async () => {
      await atAPrompt();
      // 1,024 Blocks announced with no bytes behind them, which is the event channel running
      // ahead on the start side while the end side stays empty. 1,024 is the bound itself, so
      // nothing has crossed yet.
      for (let i = 0; i < 1024; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: `printf o${i + 1}` }));
      }
      // The marks those events are owed, as bytes. Each `133;C` meets the event with its own
      // ordinal, and only the first of them has a prompt row to offer: the shell draws one
      // prompt per command and this fixture wrote one. Each `133;D` records an end row that no
      // finish event is coming for, which is what fills the end channel.
      output(`${COMMAND_START}${commandEnd(0)}`.repeat(1024));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(useWorkspace.getState().logLines).toHaveLength(0);

      // The Block this case is about. It gets a prompt of its own first, because the one the
      // pane opened on was spent by `orphan-1` and a second Block is not drawn on a prompt a
      // Block already took.
      output(PROMPT_START + PROMPT + PROMPT_END);
      await waitFor(() => expect(currentLine(PANE)).toBe(""));
      emit("block://started", summary({ id: "block-open", command: "printf open" }));
      output("printf open\r\n" + COMMAND_START);
      await waitFor(() => expect(cards().some((card) => card.blockId === "block-open")).toBe(true),
        { timeout: TRIPWIRE_TIMEOUT_MS });

      // Its own `133;D` is the 1,025th end mark, so the end channel lets go of everything it
      // is holding here. The card is sealed *by that mark* before the bound is consulted,
      // which is the claim: the row was observed in the byte stream, and what the bound
      // released is the channel's claim on it rather than the row itself.
      output("OPEN-OUTPUT\r\n" + commandEnd(0));
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      expect(useWorkspace.getState().logLines[0]?.text).toContain("counted 1025 command ends");
      const sealed = cards().find((card) => card.blockId === "block-open")!;
      expect(sealed).toBeDefined();
      const rowsAtTheMark = sealed.rows;

      // A command after the reset, and the frames a card still growing would have crossed.
      output(PROMPT_START + PROMPT + PROMPT_END + "printf later\r\n" + COMMAND_START +
        "LATER-OUTPUT\r\n" + commandEnd(0));
      await waitFor(() => expect(buffer()).toContain("LATER-OUTPUT"));
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        });
      }

      emit(
        "block://finished",
        summary({
          id: "block-open",
          command: "printf open",
          status: "succeeded",
          exit_code: 0,
          duration_ms: 4,
        }),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      // The card is still here, still holding the rows its own mark sealed it at, and it is
      // closed with the status the shell reported. Neither of the two things that used to
      // happen to an unsealed card can: it is off the grower's list, so no frame extends it
      // over `printf later`, and it is no longer the newest card with no end, so that
      // command's `133;D` was not handed to it.
      const closed = cards().find((card) => card.blockId === "block-open")!;
      expect(closed).toBeDefined();
      expect(closed.status).toBe("succeeded");
      expect(closed.rows).toBe(rowsAtTheMark);
      const lines = rows();
      const laterPrompt = lines.findIndex((line) => line === PROMPT + "printf later");
      expect(laterPrompt).toBeGreaterThanOrEqual(0);
      expect(closed.startLine + closed.rows - 1).toBeLessThan(laterPrompt);
      expect(useWorkspace.getState().logLines).toHaveLength(1);
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  /**
   * Two commands, fully marked, whose finish events arrive in a given order.
   *
   * `handle_block_events` spawns a thread per finished Block and emits from inside it after a
   * SQLite write, so the order these two land in is decided by which write finished first and
   * says nothing about which command ended. Both orders are driven here for that reason.
   */
  async function twoCommandsFinishing(order: "in order" | "reversed") {
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command: "printf one" }));
    output("printf one\r\n" + COMMAND_START + "one\r\n" + commandEnd(0));
    output(PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ id: "block-2", command: "printf two" }));
    output("printf two\r\n" + COMMAND_START + "two\r\n" + commandEnd(0));
    output(PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(cards()).toHaveLength(2));

    const finishes = ["block-1", "block-2"] as const;
    for (const id of order === "reversed" ? [...finishes].reverse() : finishes) {
      emit(
        "block://finished",
        summary({
          id,
          command: id === "block-1" ? "printf one" : "printf two",
          status: "succeeded",
          exit_code: 0,
          duration_ms: 4,
        }),
      );
    }
    await waitFor(() => expect(cards().every((card) => card.status === "succeeded")).toBe(true));
  }

  it("gives_each_block_its_own_rows_when_the_finish_events_arrive_out_of_order", async () => {
    await twoCommandsFinishing("reversed");
    // Two rows each, which is the prompt row the command was echoed onto and the row of
    // output under it. Counting arrivals instead handed the first event the *first* end mark,
    // so `printf one` closed on `printf two`'s end row and reported four rows while
    // `printf two` closed on a row above its own start and reported none. Both counters ended
    // level, so nothing in the pane could have noticed.
    const [first, second] = cards();
    expect(first!.blockId).toBe("block-1");
    expect(second!.blockId).toBe("block-2");
    expect(first!.rows).toBe(2);
    expect(second!.rows).toBe(2);
    // And stated as rows rather than as a count, so a failure names the overlap: the first
    // card must end above the second card's first row.
    expect(first!.startLine + first!.rows - 1).toBeLessThan(second!.startLine);
  });

  it("gives_each_block_its_own_rows_when_the_finish_events_arrive_in_order", async () => {
    await twoCommandsFinishing("in order");
    const [first, second] = cards();
    expect(first!.rows).toBe(2);
    expect(second!.rows).toBe(2);
    expect(first!.startLine + first!.rows - 1).toBeLessThan(second!.startLine);
  });

  it("draws_no_card_for_a_block_whose_end_the_bound_discarded_before_its_start_arrived",
    async () => {
      await atAPrompt();
      // The end channel taken to exactly its bound, with the start channel in step: 1,024
      // Blocks announced and then 1,024 pairs of marks, so every start is met and every end
      // mark is held for a finish event that is not coming.
      for (let i = 0; i < 1024; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: `printf o${i + 1}` }));
      }
      output(`${COMMAND_START}${commandEnd(0)}`.repeat(1024));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(useWorkspace.getState().logLines).toHaveLength(0);

      // The 1,025th command, whole, with its start event still crossing. Its `133;D` is the
      // mark that takes the end channel past the bound, and `sealCard` answers false at it
      // because this Block has no card open yet.
      output(PROMPT_START + PROMPT + PROMPT_END + "printf open\r\n" + COMMAND_START +
        "OPEN-OUTPUT\r\n" + commandEnd(0));
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      expect(useWorkspace.getState().logLines[0]?.text).toContain("counted 1025 command ends");

      // And only now the start event. Opening a running card here is what the claim refuses:
      // this Block's end row was discarded at the crossing, so nothing left can say where it
      // stopped, and a card opened running would be the newest one with no end for every
      // `133;D` after it.
      emit("block://started", summary({ id: "block-open", command: "printf open" }));
      output(PROMPT_START + PROMPT + PROMPT_END + "printf later\r\n" + COMMAND_START +
        "LATER-OUTPUT\r\n" + commandEnd(0));
      await waitFor(() => expect(buffer()).toContain("LATER-OUTPUT"));
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
        });
      }
      emit(
        "block://finished",
        summary({
          id: "block-open",
          command: "printf open",
          status: "succeeded",
          exit_code: 0,
          duration_ms: 4,
        }),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      // No card, which is the claim. Before this, the card opened unsealed, grew to the
      // cursor on every frame, and took `printf later`'s own `133;D` as its end: it reported
      // rows 0 to 3 while `printf later` began on row 2, and `closeCard` then kept them
      // because a sealed card keeps its rows.
      expect(cards().find((card) => card.blockId === "block-open")).toBeUndefined();
      const lines = rows();
      const laterPrompt = lines.findIndex((line) => line === PROMPT + "printf later");
      expect(laterPrompt).toBeGreaterThanOrEqual(0);
      for (const card of cards()) {
        expect(card.startLine + card.rows - 1).toBeLessThan(laterPrompt);
      }
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  it("does_not_lend_a_late_mark_to_an_event_still_ahead_of_its_own_bytes", async () => {
    await atAPrompt();
    const commands = Array.from({ length: 20 }, (_, i) => `printf early_${i + 1}_done`);
    commands.forEach((command, i) => {
      emit("block://started", summary({ id: `block-${i + 1}`, command }));
    });
    // Twenty events ahead of every byte they name. Not one card yet: an event says which
    // Block it is and never where it is, and the prompt the pane is sitting at belongs to
    // whichever of the twenty is typed onto it rather than to all of them at once.
    await settleAtAPrompt();
    expect(cards()).toEqual([]);

    // The first three commands' bytes. Each execute mark meets the event with its own
    // ordinal and no other, which is what "not lent" means here: mark 1 goes to block-1
    // rather than to whichever event happens to be at the head of a queue.
    output(commands.slice(0, 3).map((command) => fastCommand(command, "out")).join(""));
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(cards().map((card) => card.blockId)).toEqual(["block-1", "block-2", "block-3"]);

    // A twenty-first Block announced part-way through, still ahead of its own bytes. The
    // seventeen marks that follow are owed to the seventeen events before it, so none of
    // them may be lent to this one however long its own bytes take.
    emit("block://started", summary({ id: "block-still-ahead", command: "printf still-ahead" }));

    output(
      commands.slice(3).map((command) => fastCommand(command, "out")).join("") +
        fastCommand("printf still-ahead", "out") + fastCommand("printf after-credit", "out") +
        PROMPT_START + PROMPT + PROMPT_END,
    );
    emit("block://started", summary({ id: "block-after", command: "printf after-credit" }));
    await waitFor(() => expect(cards()).toHaveLength(22));

    // The claim, read off the buffer: the two Blocks announced out of order are each on the
    // prompt row their own command was echoed onto. Pairing through a queue answered this
    // correctly too, and answered it by handing nineteen of the twenty no row at all; the
    // ordinal is what lets every one of them keep the row its shell marked.
    const lines = rows();
    for (const [id, command] of [
      ["block-still-ahead", "printf still-ahead"],
      ["block-after", "printf after-credit"],
    ] as const) {
      const promptRow = lines.findIndex((line) => line === PROMPT + command);
      expect(promptRow).toBeGreaterThanOrEqual(0);
      expect(cards().find((card) => card.blockId === id)!.startLine).toBe(promptRow);
    }
  });

  it("keeps_a_trimmed_prompt_counted_so_the_next_block_gets_its_own_row", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await mounted();
    // Forty output rows exceed the initial 24-row grid and its one scrollback row, so
    // xterm really disposes the first prompt's marker before either event arrives.
    output(
      fastCommand("printf trimmed", "out") + "out\r\n".repeat(40) +
        fastCommand("printf retained", "out") + PROMPT_START + PROMPT + PROMPT_END,
    );
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    expect(buffer()).not.toContain("printf trimmed");
    const promptRow = rows().findIndex((line) => line === PROMPT + "printf retained");
    expect(promptRow).toBeGreaterThanOrEqual(0);

    emit("block://started", summary({ id: "block-trimmed", command: "printf trimmed" }));
    emit("block://started", summary({ id: "block-retained", command: "printf retained" }));
    // One card, and it is the second Block's. The first Block's row was observed and has
    // since left the buffer, which is why its mark still took an entry: without it this
    // event would have found nothing counted and taken the credit that belongs to the mark
    // below, and every Block in the pane after it would have been one row out for good. The
    // entry it takes carries no row, so the Block it answers draws nothing.
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(cards()[0]!.blockId).toBe("block-retained");
    expect(cards()[0]!.startLine).toBe(promptRow);
  });

  it("does_not_give_a_new_block_a_prompt_row_out_of_a_supervisors_replay", async () => {
    // A pane that took its session back. The replayed bytes carry a whole command's marks,
    // and the backend read them the first time round, so no event is coming for them.
    act(() => {
      useWorkspace.setState({
        panes: {
          [PANE]: {
            ...useWorkspace.getState().panes[PANE]!,
            attachId: "session_from_the_last_window",
          },
        },
      });
    });
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await reattached();

    // And now the live shell, which is the first command this window has evidence for.
    output(fastCommand("printf live", "live") + PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ command: "printf live" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    emit("block://finished", summary({ status: "succeeded", exit_code: 0, duration_ms: 4 }));
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));

    // The replay is the first two rows of the buffer, its own prompt on row 0, and that
    // is the row the queued mark from those bytes would have given this card.
    expect(rows()[0]).toContain("printf from-the-daemon");
    expect(cards()[0]!.startLine).toBeGreaterThan(1);

    // And it is on its own prompt row, stated as the count a finished card reports rather
    // than as a buffer index. Two is
    // the whole Block, its prompt row and its one row of output, and it stops there: the
    // row the next prompt is drawn on is that prompt's and not this Block's, which is what
    // the shell's own end mark says by sitting at the start of it. A card opened up in the
    // replay would report eight.
    expect(cards()[0]!.rows).toBe(2);
  });

  it("keeps_each_block_on_its_own_rows_when_a_replay_ended_inside_a_command", async () => {
    // A supervisor handing back a session it took mid-run: the replayed bytes carry a `133;C`
    // and no `133;D`, so the start channel has read one mark the end channel has not. Nothing
    // later closes that command either, because the reattachment clears the open-command bit
    // along with everything else.
    replayed = REPLAYED_MID_COMMAND;
    act(() => {
      useWorkspace.setState({
        panes: {
          [PANE]: {
            ...useWorkspace.getState().panes[PANE]!,
            attachId: "session_from_the_last_window",
          },
        },
      });
    });
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await reattached();

    // Two whole commands after it, each with both its marks and both its events.
    for (const [id, command, out] of [
      ["block-1", "printf one", "ONE"],
      ["block-2", "printf two", "TWO"],
    ] as const) {
      output(PROMPT_START + PROMPT + PROMPT_END);
      emit("block://started", summary({ id, command }));
      output(`${command}\r\n` + COMMAND_START + `${out}\r\n` + commandEnd(0));
      emit(
        "block://finished",
        summary({ id, command, status: "succeeded", exit_code: 0, duration_ms: 4 }),
      );
    }
    await waitFor(() => expect(cards()).toHaveLength(2));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Two rows each, which is the prompt row and the row of output under it. Resuming the
    // start counters without the end counter left them one apart for good: `printf one`
    // waited for `printf two`'s end mark and closed on it, reporting four rows, and
    // `printf two` waited for a mark no command was ever going to write.
    const [first, second] = cards();
    expect(first!.blockId).toBe("block-1");
    expect(first!.status).toBe("succeeded");
    expect(first!.rows).toBe(2);
    expect(second!.blockId).toBe("block-2");
    expect(second!.status).toBe("succeeded");
    expect(second!.rows).toBe(2);
    expect(first!.startLine + first!.rows - 1).toBeLessThan(second!.startLine);
  });

  it("keeps_a_card_whose_event_arrived_after_a_full_screen_program_took_the_grid", async () => {
    await atAPrompt();
    // The shell echoes the command and hands off with its own `133;C`, which queues this
    // Block's prompt row while the shell is still standing on the normal buffer. The
    // program then takes the grid and only after that does the event naming the Block
    // arrive, which is the ordinary order for a fast TUI launch.
    output("vim README.md\r\n" + COMMAND_START);
    output(ALT_ON + "~\r\n~\r\n");
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await waitFor(() => expect(cards()).toHaveLength(1));

    output(ALT_OFF + commandEnd(0) + PROMPT_START + PROMPT + PROMPT_END);
    emit(
      "block://finished",
      summary({
        id: "block-1",
        command: "vim README.md",
        status: "succeeded",
        exit_code: 0,
        duration_ms: 40,
      }),
    );

    // The card survives the program exiting and carries the status the shell reported. The
    // marker it hangs off is the queued one, on the normal buffer, so
    // `BufferSet.activateNormalBuffer` never had it to clear.
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));
    const promptRow = rows().findIndex((line) => line.includes("vim README.md"));
    expect(promptRow).toBeGreaterThanOrEqual(0);
    expect(cards()[0]!.startLine).toBe(promptRow);
    expect(cards()[0]!.beganBeforeScrollback).toBe(false);
  });

  it("re_anchors_that_card_when_the_scrollback_trims_the_blocks_own_first_row", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await atAPrompt();
    // `vim && pnpm build` on a pane holding one row of scrollback: the program takes the
    // grid before the event arrives, exits, and the rest of the Block then writes past the
    // buffer and trims the row the card hangs off.
    const command = "vim README.md && pnpm build";
    output(`${command}\r\n` + COMMAND_START);
    output(ALT_ON + "~\r\n~\r\n");
    emit("block://started", summary({ id: "block-1", command }));
    await waitFor(() => expect(cards()).toHaveLength(1));

    output(ALT_OFF);
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);
    // xterm parses a long write in chunks, and every trim moves the card's anchor again, so
    // a read between two chunks can find the anchor mid-trim. Read once the last line is in.
    await waitFor(() => expect(rows().some((row) => row.includes("line-59"))).toBe(true));

    // Re-anchored rather than disposed, which is only correct because the marker's own
    // provenance was recorded: it was registered on the normal buffer whatever buffer was
    // active when the event landed. Reading the active buffer instead read this trim as a
    // full-screen program exiting and took the card away with nothing said.
    await waitFor(() => expect(cards()[0]?.beganBeforeScrollback).toBe(true));
    expect(cards()).toHaveLength(1);
    expect(cards()[0]!.startLine).toBe(0);
    expect(cards()[0]!.command).toBe(command);
    // The sentence itself is not asserted here, and the reason is the portal rather than
    // the clause: the header's element is created by `BufferDecorationRenderer` only for a
    // row inside the viewport, and a card re-anchored to absolute line 0 on a buffer this
    // short is sitting in the scrollback above it. `blockheader.dom.test.tsx` holds what
    // the clause says, off `beganBeforeScrollback`, which is the flag asserted above.
  });

  it("never_re_anchors_a_card_whose_prompt_row_was_marked_on_the_programs_own_screen", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await atAPrompt();
    // Sixty rows of other commands' output, on one row of scrollback, so the buffer is full
    // before any of this starts. That is what makes the disposal below ambiguous: every
    // test for "a row was trimmed" is true of the normal buffer at the moment it happens.
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);

    // A program that exited without `\x1b[?1049l` and left the grid claimed, which is a
    // real thing a TUI does. The shell goes on drawing its prompts on the alternate buffer,
    // so the row this Block's `133;C` queues is an alternate-buffer row rather than the
    // normal-buffer prompt row a queued mark is usually taken to be.
    output(ALT_ON);
    output(PROMPT_START + PROMPT + PROMPT_END);
    output(`ls\r\n${COMMAND_START}`);
    emit("block://started", summary({ id: "block-1", command: "ls" }));
    await waitFor(() => expect(cards()).toHaveLength(1));

    // The next program restores the screen, and `BufferSet.activateNormalBuffer` disposes
    // every marker on the alternate buffer with it, this card's included. The re-anchor is
    // deferred to a frame, by which time the active buffer is normal and the buffer is
    // full, so the record of where the marker was registered is the only thing left that
    // can tell this disposal from a trim.
    output(ALT_OFF);

    // Nothing, which is the claim and is the ruling rather than an oversight: form A's
    // header is a decoration on a row of the live terminal, and this Block has no row of
    // its own in this buffer to hang one on. Re-anchoring would put it on absolute line 0
    // and offer the rows below as this Block's last ones, and they are other commands'.
    await waitFor(() => expect(cards()).toHaveLength(0));
    expect(buffer()).toContain("line-59");
  });

  it("stops_a_finished_block_at_the_mark_the_shell_wrote_and_not_at_a_later_cursor", async () => {
    await atAPrompt();
    // A command whose whole Block is written before its `block://finished` arrives, and
    // then a second command that writes after it. The backend emits the finish from its own
    // persistence thread, so the event can land after the next command's output: what the
    // cursor names by then is the second command's last row and never the first Block's.
    output(fastCommand("printf first", "FIRST-OUTPUT"));
    emit("block://started", summary({ id: "block-1", command: "printf first" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    output(fastCommand("printf second", "SECOND-OUTPUT") + PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    await waitFor(() => expect(cards()).toHaveLength(2));

    emit(
      "block://finished",
      summary({
        id: "block-1",
        command: "printf first",
        status: "succeeded",
        exit_code: 0,
        duration_ms: 4,
      }),
    );
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));

    // The shell's own `133;D` for this command sits on the row the next prompt is drawn on,
    // which is where this Block stops. Read off the buffer rather than as a literal: the
    // card covers its own prompt row, its output, and the row the shell was standing on
    // when it said the command had ended, and not one row of the command after it.
    const lines = rows();
    const secondPrompt = lines.findIndex((line) => line === PROMPT + "printf second");
    expect(secondPrompt).toBeGreaterThanOrEqual(0);
    const card = cards()[0]!;
    expect(card.blockId).toBe("block-1");
    expect(card.startLine + card.rows - 1).toBe(secondPrompt - 1);
    expect(lines[card.startLine]).toContain("printf first");
    expect(lines[card.startLine + card.rows - 1]).toContain("FIRST-OUTPUT");
    expect(lines.slice(card.startLine, card.startLine + card.rows).join("\n")).not.toContain(
      "SECOND-OUTPUT",
    );
  });

  it("never_seals_a_card_a_second_time_over_the_next_commands_rows", async () => {
    await atAPrompt();
    output(PROMPT_START + PROMPT + PROMPT_END + "pnpm build\r\n" + COMMAND_START);
    emit("block://started", summary({ id: "block-1", command: "pnpm build" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    // Enough output to leave this Block's own first row in the scrollback and its last one
    // on the grid, which is the arrangement the case needs: `\x1b[2J` blanks the grid and
    // leaves the scrollback alone, so it takes the end marker and not the start.
    for (let i = 0; i < 40; i++) output(`build-${i}\r\n`);
    output(commandEnd(0));
    await waitFor(() => expect(buffer()).toContain("build-39"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The seal itself, read off the buffer: the card stops on the row its own `133;D`
    // marked, which for output that ended in a newline is the last row the command wrote.
    // This is the precondition as well as a claim, and the arrangement is in it: the start
    // is on absolute line 0, which the scrollback holds, and the end is down on the grid.
    const sealedLines = rows();
    const lastOutput = sealedLines.indexOf("build-39");
    expect(lastOutput).toBeGreaterThan(0);
    const sealedRows = cards()[0]!.rows;
    expect(cards()[0]!.startLine).toBe(0);
    expect(sealedRows - 1).toBe(lastOutput);

    // A full-screen program opening on this pane, or anything else that erases the grid,
    // while this Block's `block://finished` is still crossing from the backend's persistence
    // thread. The end marker is disposed where it stands and `Card.end` goes back to null,
    // which is honest: there is no observed end left in the buffer. What it must not do is
    // make the card *open* again. The card was sealed, its status reads running only because
    // its own event has not landed, and the next command's `133;D` is not its end.
    output("\x1b[2J");
    await waitFor(() => expect(buffer()).not.toContain("build-39"));
    expect(cards().map((card) => card.blockId)).toEqual(["block-1"]);
    expect(cards()[0]!.rows).toBe(sealedRows);

    // The next command, whole, before its own `block://started` crosses. At its `133;D` the
    // only card on this terminal is the one above, so a `sealCard` reading nothing but
    // `Card.end` and the status finds it and seals it a second time, across the intervening
    // command's rows. Nothing disposed the start, so the re-anchor guard never sees this.
    output(fastCommand("printf second", "SECOND-OUTPUT"));
    await waitFor(() => expect(buffer()).toContain("SECOND-OUTPUT"));

    const card = cards()[0]!;
    expect(card.blockId).toBe("block-1");
    expect(card.rows).toBe(sealedRows);
    const lines = rows();
    const secondPrompt = lines.findIndex((line) => line === PROMPT + "printf second");
    expect(secondPrompt).toBeGreaterThanOrEqual(0);
    expect(card.startLine + card.rows - 1).toBeLessThan(secondPrompt);
    expect(lines.slice(card.startLine, card.startLine + card.rows).join("\n")).not.toContain(
      "SECOND-OUTPUT",
    );
  });

  it("draws_no_card_for_a_delayed_finish_whose_rows_a_later_command_has_replaced", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await atAPrompt();
    output(fastCommand("printf first", "FIRST-OUTPUT"));
    emit("block://started", summary({ id: "block-1", command: "printf first" }));
    await waitFor(() => expect(cards()).toHaveLength(1));

    // Sixty rows on one row of scrollback, so the second command really trims every row the
    // first one wrote, its own `133;D` row included, before the first one's finish event
    // arrives. This is the reproduction the adversarial review filed: the card acquired a
    // header over the second command's output and a retained count off the cursor.
    output(PROMPT_START + PROMPT + PROMPT_END + "printf second\r\n" + COMMAND_START);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    for (let i = 0; i < 60; i++) output(`SECOND-OUTPUT-${i}\r\n`);
    output(commandEnd(0) + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(buffer()).not.toContain("FIRST-OUTPUT"));

    emit(
      "block://finished",
      summary({
        id: "block-1",
        command: "printf first",
        status: "succeeded",
        exit_code: 0,
        duration_ms: 4,
      }),
    );
    // A turn of the event loop for the finish event's own write callback, and then two
    // animation frames, which is where a re-anchor is decided. A `waitFor` cannot stand in
    // for either: what this case asserts is an absence.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      });
    }

    // Nothing for the first command, which is the claim. Its own rows have gone and the row
    // its `133;D` marked went with them, so there is no row in this buffer it may be drawn
    // on: absolute line 0 belongs to the command after it.
    expect(cards().map((card) => card.blockId)).toEqual(["block-2"]);
    expect(rows()[0]).toContain("SECOND-OUTPUT");
  });

  it("does_not_read_a_line_deleted_out_of_the_grid_as_a_scrollback_trim", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await atAPrompt();
    // Sixty rows of other commands' output on one row of scrollback, so the buffer holds
    // every row it can before this Block starts. That is the state that makes the disposal
    // below ambiguous, and it is the whole of what "the buffer is full" could ever say.
    for (let i = 0; i < 60; i++) output(`other-${i}\r\n`);

    output(PROMPT_START + PROMPT + PROMPT_END + "printf hi\r\n" + COMMAND_START);
    emit("block://started", summary({ id: "block-1", command: "printf hi" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    output("hi\r\n");
    await waitFor(() => expect(buffer()).toContain("hi"));
    expect(cards()[0]!.startLine).toBeGreaterThan(0);

    // `CSI M` on the card's own row, which is two rows above the cursor: the prompt row,
    // the row the output went on, and the row the cursor is resting on. xterm disposes a
    // marker inside a deleted range and then inserts a blank line at the bottom of the
    // scroll region, so the buffer is back at its full length before the re-anchor frame
    // runs and nothing about its length distinguishes this from a trim.
    output("\x1b[2A\x1b[M");

    // Nothing, which is this case's claim. The rows this card would be re-anchored over
    // are the sixty another command wrote, and its own row was taken out of the middle of
    // the grid rather than off the front of the buffer.
    await waitFor(() => expect(cards()).toHaveLength(0));
    expect(rows()[0]).toContain("other-");
  });

  it("does_not_read_a_cleared_scrollback_and_a_refill_inside_one_frame_as_a_trim", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 40 } });
    });
    await atAPrompt();
    // A Block that ended while a full-screen program held the grid, which is the one that
    // reaches the re-anchor with no marker on its last row: `closeCard` refuses to register
    // one on the alternate screen, because it would die with the program that claimed it.
    output(PROMPT_START + PROMPT + PROMPT_END + "vim README.md\r\n" + COMMAND_START);
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    output(ALT_ON + "~\r\n~\r\n");
    // The shell's own end mark, written while the program still holds the grid, which is
    // what makes this Block's last row one on the alternate buffer: no card is measured to
    // a row there, so the card is closed with no observed end and keeps the rows it has.
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "vim README.md", status: "succeeded", exit_code: 0 }),
    );
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));
    output(ALT_OFF);

    // A second command pushes the first one's rows above the viewport, and then a program
    // erases the scrollback with `\x1b[3J` and writes enough to fill the buffer again, all
    // inside one write and so inside one frame. `\x1b[3J` shortens the buffer at the moment
    // it takes those rows, which is the moment the card's marker dies; by the time the
    // re-anchor frame runs the refill has put the length back where a trim would have left
    // it, and only evidence taken at the disposal can still tell the two apart.
    output(PROMPT_START + PROMPT + PROMPT_END + "printf second\r\n" + COMMAND_START);
    for (let i = 0; i < 30; i++) output(`second-${i}\r\n`);
    output("\x1b[3J");
    for (let i = 0; i < 40; i++) output(`refill-${i}\r\n`);

    // No card, rather than one anchored to a row the refill wrote. The rows this Block had
    // went with the scrollback the program erased, and nothing left in the buffer is its.
    await waitFor(() => expect(cards()).toHaveLength(0));
  });

  it("carries_the_exit_status_the_shell_reported_onto_the_card_and_its_header", async () => {
    await atAPrompt();
    emit("block://started", summary({}));
    // The shell's own marks around the command, because they are what the backend read
    // before it sent either event: `133;C` is where the card is drawn and `133;D` is the
    // row it takes as this Block's last.
    output("false\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));

    output("boom\r\n" + commandEnd(1));
    emit("block://finished", summary({ status: "failed", exit_code: 1, duration_ms: 2_500 }));

    await waitFor(() => expect(cards()[0]!.status).toBe("failed"));
    expect(cards()[0]!.durationMs).toBe(2_500);
    // The glyph and its word are the statement. This pane's call site does not yet hand
    // the header the exit status, so it reads "Failed" until it does and "exit 1" after.
    await waitFor(() => {
      const header = document.querySelector<HTMLElement>(".block-card-header");
      expect(header?.dataset.status).toBe("failed");
      expect(header?.textContent).toMatch(/failed|exit 1/i);
    });
    // The rows the command produced are inside the card, so its body is the output rather
    // than only the line the prompt was on.
    expect(cards()[0]!.rows).toBeGreaterThan(1);
  });

  it("ignores_a_block_that_finished_in_a_different_pane", async () => {
    await atAPrompt();
    emit("block://started", summary({}));
    output("pnpm test\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));

    // The payload names a pane by the id the *backend* generated, which is not the id the
    // store keys panes by. A handler that used the wrong one would answer for every pane
    // in the window at once, which is the defect `pane://cwd` had for a whole release.
    emit("block://finished", summary({ pane_id: "backend_somebody_else", status: "succeeded" }));
    expect(cards()[0]!.status).toBe("running");
  });

  it("draws_a_header_with_nothing_in_it_a_press_can_land_on", async () => {
    // **This replaces `collapses_and_expands_from_the_header_without_touching_the_buffer`,
    // and the claim is inverted rather than dropped.** That test clicked the header's
    // chevron and asserted a curtain went up over the rows with the buffer untouched. R17
    // in `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` deleted the control: a
    // decoration cannot take a row's height away, so the curtain hid a finished command's
    // output and reclaimed none of the space it occupied. What is held here now is that the
    // header the pane really portals carries no control at all, which is what keeps a drag
    // that begins on the prompt row reaching the grid.
    await atAPrompt();
    emit("block://started", summary({}));
    output("seq 2\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));
    output("one\r\ntwo\r\n" + commandEnd(0));
    emit("block://finished", summary({ status: "succeeded", exit_code: 0, duration_ms: 40 }));
    await waitFor(() => expect(cards()[0]!.rows).toBeGreaterThan(2));

    const header = await waitFor(() => {
      const el = document.querySelector<HTMLElement>(".block-card-header");
      if (!el) throw new Error("the pane portalled no header into the decoration");
      return el;
    });
    expect(header.textContent).toContain("pnpm test");
    expect(header.querySelectorAll("button, a, input, select, textarea, [tabindex]")).toHaveLength(
      0,
    );
  });

  /**
   * `clear`, which is the third way a start marker dies and the one neither case above
   * drives.
   *
   * `\x1b[2J` blanks every row where it stands and leaves the scrollback alone, so the
   * buffer holds every row it can before the sequence and after it: the one test a trim
   * could ever be read from cannot tell them apart, and `CSI M` above and `\x1b[3J` below
   * each kill a marker a different way. The second half is the command after it, because a
   * card is not the only thing a cleared Block could take with it.
   */
  it("never_re_anchors_a_card_whose_own_row_a_clear_blanked_where_it_stood", async () => {
    // **On a buffer that is already full**, which is the whole point and which the form B
    // case this claim came from set up and this one lost in the move. A classifier that
    // asked only whether the buffer holds every row it can would be right on an empty
    // pane by luck: the erase below leaves the length unchanged either way, so only a full
    // buffer makes fullness and a trim agree and the two impossible to tell apart. One row
    // of scrollback and sixty rows written into it is the cheapest way to be there.
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await mounted();
    output("filler\r\n".repeat(60) + PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    emit("block://started", summary({ id: "block-1", command: "clear" }));
    output("clear\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));

    // The erase, and then the shell's own end mark for the same command. `\x1b[2J` disposes
    // every marker on the grid, this Block's start included, and `fronttrim` is right to
    // refuse to call that a trim: the row was blanked where it stood. So this Block loses its
    // card, which is correct and is not what this case is about.
    //
    // Without `clear`'s own `\x1b[H` in front of it, deliberately: homing the cursor leaves
    // the mark on absolute line -1 with no row to register, and the channel then drifts by a
    // null rather than by a marker. That is the same defect arriving one step further on.
    output("\x1b[2J");
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "clear", status: "succeeded", exit_code: 0 }),
    );
    await waitFor(() => expect(cards()).toHaveLength(0));

    // An ordinary command after it, with both its own marks and its own finish event. The
    // cleared Block spent its own end mark on the way past, because the ordinal is taken in
    // `routeBlockFinish` above every decision about what to draw, so this Block is routed
    // to its own row rather than to the one above its start.
    output(PROMPT_START + PROMPT + PROMPT_END);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    output("printf second\r\n" + COMMAND_START);
    await waitFor(() => expect(cards()).toHaveLength(1));
    output("SECOND-OUTPUT\r\n" + commandEnd(0));
    emit(
      "block://finished",
      summary({
        id: "block-2",
        command: "printf second",
        status: "succeeded",
        exit_code: 0,
        duration_ms: 4,
      }),
    );
    await waitFor(() => expect(cards()[0]!.status).toBe("succeeded"));

    // Its own card, on its own rows, which is the claim. Two rows: the prompt row the
    // command was echoed onto, and the row of output under it.
    const card = cards()[0]!;
    expect(card.blockId).toBe("block-2");
    expect(card.rows).toBe(2);
    expect(rows()[card.startLine]).toContain("printf second");
    expect(rows()[card.startLine + 1]).toContain("SECOND-OUTPUT");
  });

  it("draws_no_card_for_a_running_block_whose_rows_the_pane_was_cleared_of", async () => {
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, scrollback: 1 } });
    });
    await atAPrompt();
    // Sixty rows of other commands' output on one row of scrollback, so the buffer holds
    // every row it can before this Block starts: that is the state in which a disposal is
    // ambiguous, and it is what makes the clear below indistinguishable from a trim by
    // anything asked afterwards.
    for (let i = 0; i < 60; i++) output(`other-${i}\r\n`);
    output(PROMPT_START + PROMPT + PROMPT_END + "pnpm build\r\n" + COMMAND_START);
    emit("block://started", summary({ id: "block-1", command: "pnpm build" }));
    await waitFor(() => expect(cards()).toHaveLength(1));
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);
    await waitFor(() => expect(buffer()).toContain("line-59"));

    // `term.clear()` disposes every marker in the buffer *before* it shortens the buffer to
    // one screen, so at that moment the pane looks exactly as it does after a trim. That is
    // why `clearPane` lets the cards go itself rather than leaving the disposal to be
    // classified: the rows are gone all the same, and a card re-anchored to absolute line 0
    // here would be drawn over rows this Block never wrote.
    act(() => clearPane(PANE));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "pnpm build", status: "succeeded", exit_code: 0 }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() => expect(buffer()).not.toContain("line-59"));

    // Nothing, which is what a Block with no rows left honestly gets.
    expect(cards()).toEqual([]);
    expect(document.querySelector(".block-card-header")).toBeNull();
  });
});

describe("spec 049: the release in a mounted pane", () => {
  it("the_alternate_screen_hides_the_column_and_pauses_release", async () => {
    holdReleases(false);
    await mounted();
    output(fastCommand("seq 2", "1\r\n2") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(1));
    const column = document.querySelector<HTMLElement>('[data-testid="history-column"]')!;
    await waitFor(() => expect(column.hidden).toBe(false));
    // vim takes the grid: the column gives up its rows, and a prompt mark drawn on the
    // program's screen releases nothing.
    output("vim\r\n" + COMMAND_START + ALT_ON + PROMPT_START + "~");
    await waitFor(() => expect(column.hidden).toBe(true));
    expect(historyCards(PANE)).toHaveLength(1);
    output(ALT_OFF + commandEnd(0) + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(2));
    await waitFor(() => expect(column.hidden).toBe(false));
  });

  it("a_reattach_replay_becomes_one_card_before_the_next_clear", async () => {
    holdReleases(false);
    act(() => {
      useWorkspace.setState({
        panes: { [PANE]: { ...useWorkspace.getState().panes[PANE]!, attachId: "session_from_the_last_window" } },
      });
    });
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await reattached();
    // The replay's own marks made no card: no event is coming for them.
    expect(historyCards(PANE)).toEqual([]);
    output(fastCommand("printf live", "live") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(2));
    const [replay, live] = historyCards(PANE);
    const text = (row: { text: string }[]) => row.map((r) => r.text).join("");
    expect(replay!.source).toBe("replay");
    expect(replay!.lines.map(text).join("\n")).toContain("from-the-daemon");
    // Only what the session wrote: Tervin's own account of it is a notice.
    expect(replay!.lines.map(text).join("\n")).not.toContain("reattached");
    expect(live!.lines.map(text)).toEqual(["live"]);
  });

  it("starting_a_selection_in_the_grid_clears_the_cards", async () => {
    holdReleases(false);
    await mounted();
    output(fastCommand("seq 2", "one\r\ntwo") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(document.querySelectorAll("[data-line]").length).toBeGreaterThan(0));
    const selection = window.getSelection()!;
    selection.selectAllChildren(document.querySelector("[data-line]")!);
    expect(selection.isCollapsed).toBe(false);
    act(() => selectAllInPane(PANE));
    expect(selection.rangeCount).toBe(0);
  });

  it("a_release_never_resizes_the_pty", async () => {
    holdReleases(false);
    await mounted();
    const resize = vi.mocked(api.ptyResize);
    const before = resize.mock.calls.length;
    output(fastCommand("seq 3", "1\r\n2\r\n3") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(1));
    expect(resize.mock.calls.length).toBe(before);
  });

  it("the_grid_box_is_as_tall_as_its_rows_in_use_and_the_terminal_keeps_its_size", async () => {
    holdReleases(false);
    await mounted();
    output(fastCommand("seq 3", "1\r\n2\r\n3") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(1));
    const column = document.querySelector<HTMLElement>('[data-testid="history-column"]')!;
    const screenEl = document.querySelector<HTMLElement>(".xterm-screen")!;
    // The grid holds one row, the prompt; every row above it is the column's, and the
    // terminal still has every row it had, which is what the shell was told.
    const rowsTold = Number(screenEl.closest(".xterm")?.querySelectorAll(".xterm-rows > div").length);
    await waitFor(() => expect(column.dataset.rows).toBe(String(rowsTold - 1)));
    expect(column.style.height).toBe(screenEl.style.top || "0px");
    expect(column.hidden).toBe(false);
  });

  it("pairs_each_released_card_with_its_own_record_when_a_burst_precedes_the_events", async () => {
    // The shipped path: no hold. A burst of ten commands lands before a single event, as in
    // `opens_every_block_on_its_own_prompt_row_when_a_10_command_burst_precedes_the_events`,
    // and each prompt mark releases the command before it into a card.
    holdReleases(false);
    await mounted();
    const commands = Array.from({ length: 10 }, (_, i) => `printf burst_${i + 1}_done`);
    output(commands.map((c, i) => fastCommand(c, `out_${i + 1}`)).join("") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    expect(historyCards(PANE)).toHaveLength(10);
    // What a relaunch saves holds each command once: from its card, and not again from the
    // grid, which the release left holding the prompt alone.
    expect(rows().filter((r) => r.includes("printf"))).toHaveLength(10);

    commands.forEach((command, i) => emit("block://started", summary({ id: `block-${i + 1}`, command })));
    commands.forEach((command, i) =>
      emit("block://finished", summary({ id: `block-${i + 1}`, command, status: "succeeded", exit_code: 0, duration_ms: 5 })),
    );
    await waitFor(() => expect(historyCards(PANE).every((c) => c.block?.status === "succeeded")).toBe(true));
    historyCards(PANE).forEach((card, i) => {
      const text = (row: { text: string }[]) => row.map((r) => r.text).join("");
      expect({ block: card.block?.id, command: card.block?.command, out: card.lines.map(text) }).toEqual({
        block: `block-${i + 1}`,
        command: commands[i],
        out: [`out_${i + 1}`],
      });
    });
    expect(cards()).toEqual([]);
  });

  it("command_k_during_a_sliced_release_brings_back_nothing_it_cleared", async () => {
    holdReleases(false);
    await mounted();
    // More rows than one slice reads, ahead of a prompt mark: the mark holds the parser while
    // they are read a slice a turn, and ⌘K is pressed between two slices.
    let rowsOut = "";
    for (let i = 1; i <= 3_000; i++) rowsOut += `cleared row ${i}\r\n`;
    output(rowsOut + PROMPT_START + PROMPT + PROMPT_END);
    // The parse reaches the mark in the turn that writes its last row; the read takes the turns after.
    await act(async () => {
      for (let turn = 0; turn < 100 && !buffer().includes("cleared row 3000"); turn++) {
        await new Promise((r) => setTimeout(r, 0));
      }
    });
    expect(historyCards(PANE)).toEqual([]);
    act(() => clearPane(PANE));
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    expect(historyCards(PANE)).toEqual([]);
    expect(buffer()).not.toContain("cleared row");
    // The pane releases the next command as it would have without the interruption.
    output(fastCommand("printf after", "after") + PROMPT_START + PROMPT + PROMPT_END);
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(1));
    expect(historyCards(PANE)[0]!.lines.map((row) => row.map((r) => r.text).join(""))).toEqual(["after"]);
  });

  it("the_saved_history_holds_its_line_bound_across_cards_and_grid", async () => {
    holdReleases(false);
    await mounted();
    const lines = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} ${i + 1}`).join("\r\n");
    // Sixty finished lines in a card, then a running command's forty rows in the grid.
    output(
      fastCommand("seq 60", lines(60, "done")) +
        PROMPT_START +
        PROMPT +
        PROMPT_END +
        "seq 40\r\n" +
        COMMAND_START +
        lines(40, "running") +
        "\r\n",
    );
    await waitFor(() => expect(historyCards(PANE)).toHaveLength(1));
    await waitFor(() => expect(buffer()).toContain("running 40"));
    const saved = serialisePane(PANE, 50)!;
    expect(saved.split("\r\n").length).toBeLessThanOrEqual(50);
    // What the bound keeps is the newest: the grid whole, then the card's last lines.
    expect(saved).toContain("running 1\r\n");
    expect(saved).toContain("done 60");
  });
});
