/**
 * @vitest-environment jsdom
 *
 * Form B of the glass well: one read-only xterm instance per finished Block.
 *
 * Everything here is real except the Tauri boundary, in the shape
 * `terminal-blockcards.dom.test.tsx` established for form A: a mounted `TerminalPane`, a
 * real `Terminal` inside it, real PTY bytes through the `onOutput` callback `ptySpawn` is
 * handed, and the shell's own OSC 133 marks as bytes rather than as an announcement. The
 * cards are real `Terminal`s too, opened by the component on real elements, and every
 * claim below is read out of one of those buffers rather than out of a shape this file
 * built. The two `block://` payloads are the only things synthesised, because they come
 * from `block-engine` over IPC and there is no backend in this lane.
 *
 * **The renderer is xterm's DOM one**, pinned through the same `tervin.renderer.force` key
 * the pane's own tests use. That is the harness rather than the product: `WellB` asks
 * `chooseRenderer` like the live terminal does and never picks a rung by hand, which is
 * the whole point of the measurement Task 5 takes.
 *
 * **What jsdom cannot answer, said plainly.** It lays nothing out, so "collapsing takes no
 * height" is asserted as the instance being gone from the document and its terminal
 * disposed, which is what removing the height *is* here; a pixel claim about it belongs to
 * the measured run. Nothing about a colour, a scroll position in pixels or a frame is
 * claimed anywhere in this file.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { clear as clearPasteHistory, entries as pasteHistory } from "../lib/pasteboard";
import {
  TerminalPane,
  clearPane,
  clearSearch,
  currentLine,
  paneObservability,
  searchInPane,
  selectAllInPane,
  selectionInPane,
  serialisePane,
} from "../components/TerminalPane";
import {
  MAX_BLOCK_INSTANCES,
  MAX_INSTANCE_ROWS,
  blocksOn,
  disposeAllWells,
  instancesOn,
  recordFinishedBlock,
} from "./WellB";
import { disposeAll } from "./blockcards";

const PANE = "pane_wellb";
const BACKEND_PANE = "backend_wellb";

/** OSC 133;B, the sequence `tervin.zsh` appends to `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
/** OSC 133;C, the mark its preexec writes as the shell hands off to the command. */
const COMMAND_START = "\x1b]133;C\x07";
/** OSC 133;D, the mark its precmd writes when the command has finished. */
const commandEnd = (code: number) => `\x1b]133;D;${code}\x07`;
const PROMPT = "$ ";

/** The two sequences a full-screen program brackets its own screen with. */
const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";

/**
 * What a supervisor repeats into a pane whose session it took mid-run.
 *
 * A prompt, a command line and its execute mark, and no `133;D`: the backend read these bytes
 * the first time round, so no event is coming for that `133;C`, and the command it opened is
 * one this pane will never see the end of. The start channel has therefore read one mark the
 * end channel has not, which is the state the case below is about.
 */
const REPLAYED_MID_COMMAND =
  `${PROMPT}${PROMPT_END}printf from-the-daemon\r\n${COMMAND_START}from-the-daemon\r\n`;

let feed: ((bytes: Uint8Array) => void) | null = null;
let listeners: Map<string, (payload: unknown) => void>;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, as in `terminal-blockcards.dom.test.tsx`.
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
  feed = null;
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
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  // A supervisor handing this pane's session back, in the shape
  // `terminal-blockcards.dom.test.tsx` uses: the replayed bytes and then the boundary, both in
  // one task, which is the order the Tauri channel numbers them in. Only reached by a pane the
  // store gave an `attachId` to, which is one case below.
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, onOutput, onReplayed) => {
    feed = onOutput;
    const bytes = new TextEncoder().encode(REPLAYED_MID_COMMAND);
    onOutput(bytes);
    onReplayed({ kind: "replayed", pane_id: paneId, bytes: bytes.length, missing: null });
    return { pane_id: BACKEND_PANE, alive: true };
  });

  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, wellForm: "b" },
    // The Debug feed is pane state that outlives a `cleanup`, and the two tripwire cases
    // below each count the lines they caused. `terminal-blockcards.dom.test.tsx` resets it
    // here for the same reason; without it the second case reads the first one's warning.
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
  cleanup();
  disposeAllWells();
  disposeAll();
  clearPasteHistory();
  window.localStorage.clear();
});

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** A mounted pane sitting at a drawn prompt, which is where a Block starts. */
async function atAPrompt() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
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

/**
 * Run one command through the pane, start to finish, and wait for its card.
 *
 * The bytes are what a shell would write: the command echoed on the prompt row, then its
 * output, then the next prompt. The events are what `block-engine` would send around them.
 */
async function runCommand(
  id: string,
  command: string,
  lines: string[],
  over: Partial<api.BlockSummary> = {},
): Promise<void> {
  emit("block://started", summary({ id, command, ...over }));
  // A tick, so the marker lands: the pane registers it inside a `term.write` callback,
  // because the bytes that moved the cursor may not have been applied yet.
  await act(async () => {
    await Promise.resolve();
  });
  // The shell's own marks around the command, because they are what the backend read
  // before it sent either event: `133;C` is what opens a Block and `133;D` is what closes
  // one, and the card takes this Block's last row from the second of them.
  output(`${command}\r\n${COMMAND_START}`);
  for (const line of lines) output(`${line}\r\n`);
  output(commandEnd(0));
  emit(
    "block://finished",
    summary({ id, command, status: "succeeded", exit_code: 0, duration_ms: 40, ...over }),
  );
  await waitFor(() => expect(blocksOn(PANE).some((b) => b.blockId === id)).toBe(true));
  output(PROMPT + PROMPT_END);
}

/** The pane's root, which is where every query below starts. */
function pane(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[data-testid="pane-well"]');
  if (!el) throw new Error("the pane drew no well");
  return el;
}

/** Every terminal element in the pane, in document order. */
function terminals(): HTMLElement[] {
  return [...pane().querySelectorAll<HTMLElement>(".xterm")];
}

/** One terminal's buffer as plain rows, with the trailing blank ones dropped. */
function rowsOf(term: Terminal): string[] {
  const buffer = term.buffer.active;
  const out: string[] = [];
  for (let i = 0; i < buffer.length; i++) {
    out.push(buffer.getLine(i)?.translateToString(true) ?? "");
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/**
 * The live terminal's rows, as plain text.
 *
 * Through `serialisePane`, which is the pane's own door onto its `SerializeAddon`, with
 * the escape sequences taken off. That keeps this a reading of the live buffer rather than
 * a second copy of the bytes the test wrote: the same serializer produced the card's
 * content, so a run of rows appearing in both is a claim about the copy.
 */
function liveRows(): string[] {
  const text = serialisePane(PANE);
  if (text === null) throw new Error("the pane holds no terminal");
  const plain = text
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
  const out = plain.split("\r\n");
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

/**
 * What one terminal is actually showing, off the rows its renderer drew.
 *
 * The buffer holds the scrollback as well; this is the viewport, which is the only way to
 * ask "is that line on screen" rather than "is that line in the session". jsdom lays
 * nothing out, but xterm's DOM renderer still writes a div per visible row with the row's
 * text in it, and that is what this reads.
 */
function shownIn(element: HTMLElement): string[] {
  return [...element.querySelectorAll(".xterm-rows > div")].map((row) => row.textContent ?? "");
}

/** The live shell's element, which is the last terminal in the pane. */
function liveTerminal(): HTMLElement {
  const drawn = terminals();
  const last = drawn[drawn.length - 1];
  if (!last) throw new Error("the pane drew no terminal");
  return last;
}

/** Two frames, so xterm's renderer has drawn what was written into it. */
async function frames(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
  }
}

/** Open the pane's context menu on one element, and hand back its rows. */
function menuOn(element: HTMLElement): HTMLButtonElement[] {
  fireEvent.contextMenu(element);
  const menu = screen.getByRole("menu");
  return within(menu).getAllByRole("menuitem") as HTMLButtonElement[];
}

/** One row of that menu, by the label it leads with. */
function row(items: HTMLButtonElement[], label: string): HTMLButtonElement {
  const found = items.find((item) => item.textContent?.startsWith(label));
  if (!found) throw new Error(`the menu has no ${label} row`);
  return found;
}

describe("a finished Block becoming its own terminal", () => {
  it("gives_a_finished_block_an_instance_holding_the_rows_the_live_terminal_drew", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["23 passed", "1 failed"]);

    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    // The bytes have to drain: `term.write` is queued, so the buffer is empty for a tick
    // after the card mounts.
    await waitFor(() => expect(rowsOf(instance.term).length).toBeGreaterThan(1));

    const card = rowsOf(instance.term);
    // The command's own prompt row is the Block's first row, and the output follows it.
    // That is the *whole* Block rather than only its output: the row `block://started`
    // marked through to where the cursor stood when it ended.
    expect(card[0]).toContain("pnpm test");
    expect(card).toContain("23 passed");
    expect(card).toContain("1 failed");

    // And those rows are the live terminal's, in the live terminal's order, unchanged.
    // A contiguous run rather than a set: a copy that reordered or dropped a line would
    // satisfy a membership check and fail this one.
    expect(liveRows().join("\n")).toContain(card.join("\n"));

    // The ruling this form is built on: nothing is removed from the live scrollback. The
    // rows are in both buffers now, which is the memory the measurement records.
    expect(liveRows()).toContain("23 passed");
    expect(rowsOf(instance.term)).toContain("23 passed");
  });

  it("keeps_the_live_shell_last_and_focused_and_takes_no_input_into_a_card", async () => {
    await atAPrompt();
    await runCommand("block-1", "ls", ["one", "two"]);
    await runCommand("block-2", "git status", ["clean"]);

    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(2));
    // Three terminals in the pane and the live one is last, which is the shape of this
    // form: a column of finished Blocks with the shell under them.
    const drawn = terminals();
    expect(drawn).toHaveLength(3);
    const cards = [...pane().querySelectorAll<HTMLElement>('[data-testid="well-b-block"]')];
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card.contains(drawn[drawn.length - 1]!)).toBe(false);
    expect(cards[0]!.contains(drawn[0]!)).toBe(true);
    expect(cards[1]!.contains(drawn[1]!)).toBe(true);

    // The keyboard is on the shell, not on a card. `TerminalPane`'s focus effect calls
    // `term.focus()` on the live terminal for an active pane, and nothing a card does
    // takes that away.
    const focused = document.activeElement as HTMLElement | null;
    expect(focused?.classList.contains("xterm-helper-textarea")).toBe(true);
    expect(drawn[drawn.length - 1]!.contains(focused!)).toBe(true);

    // And a card could not accept a keystroke if it were given one. There is no PTY
    // behind it and never will be, so `disableStdin` is what it says rather than a
    // handler that swallows keys.
    for (const instance of instancesOn(PANE)) {
      expect(instance.term.options.disableStdin).toBe(true);
    }
  });

  it("takes_the_instance_away_when_a_block_collapses_and_leaves_the_header", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm build", ["done"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));

    const before = serialisePane(PANE);
    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    const toggle = card.querySelector<HTMLElement>('[data-testid="block-card-toggle"]')!;

    fireEvent.click(toggle);

    // The body is gone from the document and its terminal is disposed, which is what
    // taking the height away is in a DOM that lays nothing out. This is the difference
    // from form A, where the rows keep their height behind an opaque curtain.
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(0));
    expect(card.querySelector('[data-testid="well-b-instance"]')).toBeNull();
    expect(card.querySelector(".xterm")).toBeNull();

    // The header stays, and it is the control that brings the body back.
    expect(card.querySelector(".block-card-header")?.textContent).toContain("pnpm build");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    // And the live terminal never heard about any of it.
    expect(serialisePane(PANE)).toBe(before);

    fireEvent.click(toggle);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    await waitFor(() =>
      expect(rowsOf(instancesOn(PANE)[0]!.term)).toContain("done"),
    );
  });

  it("reaches_every_instance_when_the_pane_is_searched", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["needle-in-the-first-block"]);
    await runCommand("block-2", "pnpm lint", ["needle-in-the-second-block"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(2));
    await waitFor(() =>
      expect(rowsOf(instancesOn(PANE)[1]!.term)).toContain("needle-in-the-second-block"),
    );

    // The addon arrives through a dynamic `import()`, so the first call kicks the fetch
    // and answers "no match yet". That is the pane's own behaviour and not a stub.
    await waitFor(() => expect(searchInPane(PANE, "needle-in-the-first-block")).toBe(true));

    // Found in the card the user is looking at, rather than only in the live terminal's
    // copy of the same row. `findNext` selects its match, so the selection is where the
    // search actually landed.
    const [first, second] = instancesOn(PANE);
    expect(first!.search).not.toBeNull();
    expect(first!.term.getSelection()).toBe("needle-in-the-first-block");
    // The second card was searched too and honestly found nothing, so it holds no
    // selection: every instance is asked, and each answers for its own rows.
    expect(second!.term.getSelection()).toBe("");

    expect(searchInPane(PANE, "needle-in-the-second-block")).toBe(true);
    expect(instancesOn(PANE)[1]!.term.getSelection()).toBe("needle-in-the-second-block");
  });

  it("marks_a_block_a_full_screen_program_ran_in_rather_than_drawing_rows_it_never_had", async () => {
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await act(async () => {
      await Promise.resolve();
    });
    // The shell echoes the command line and hands off with its own `133;C`, which is what
    // opens this Block's position; the `133;D` under the program is what closes it. A
    // fixture that left them out was asking the pane to take both rows off the cursor when
    // each event landed, which is the inference this whole file now refuses.
    output(`vim README.md\r\n${COMMAND_START}`);
    // The alternate screen, entered and left, which is every full-screen program. What it
    // drew is on a buffer nothing here reads and `block-engine` does not capture.
    output(`${ALT_ON}~\r\n~\r\n${ALT_OFF}`);
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "vim README.md", status: "succeeded", exit_code: 0 }),
    );

    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    const block = blocksOn(PANE)[0]!;
    expect(block.altScreen).toBe(true);
    expect(block.content).toBeNull();

    // No instance at all, because there is nothing honest to put in one. The header is
    // still drawn, with the command and the status the shell reported.
    expect(instancesOn(PANE)).toHaveLength(0);
    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    expect(card.querySelector('[data-testid="well-b-instance"]')).toBeNull();
    expect(card.querySelector(".block-card-header")?.textContent).toContain("vim README.md");
    // And it says which of the two it is, in words: a card with an empty terminal in it
    // would be a claim that the command produced nothing.
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );

    // The live terminal is where those rows were, and it still is: only one terminal is
    // drawn in the pane.
    expect(terminals()).toHaveLength(1);
  });

  it("draws_a_card_for_a_block_whose_event_arrived_after_the_program_took_the_grid", async () => {
    await atAPrompt();
    // The shell echoes the command line and hands off with its own `133;C`, which is what
    // puts this Block's prompt row in the pairing queue. The row is on the normal buffer,
    // because that is where the shell was standing when it wrote the mark.
    output(`vim README.md\r\n${COMMAND_START}`);
    // And then the program takes the grid and draws on it, *before* the event naming the
    // Block has crossed IPC. That is the ordinary order for a fast TUI launch: the mark is
    // in the byte stream and the event is a few milliseconds behind it.
    output(`${ALT_ON}~\r\n~\r\n`);
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(ALT_OFF);
    // And the shell's own end mark, back on the normal buffer it has just been given.
    output(commandEnd(0));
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

    // A card, which is the claim. The marker this Block was opened on is the queued one and
    // lives on the normal buffer, so nothing ever disposed it; reading the *active* buffer
    // at event time recorded it as the program's own and lost the card entirely.
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    const block = blocksOn(PANE)[0]!;
    expect(block.altScreen).toBe(true);
    expect(block.content).toBeNull();
    // And it is the full-screen sentence rather than the trimmed one. Nothing was trimmed
    // here: the buffer holds every row it was ever written.
    expect(block.beganBeforeScrollback).toBe(false);

    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    expect(card.querySelector(".block-card-header")?.textContent).toContain("vim README.md");
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );
    expect(card.querySelector(".block-card-note")).toBeNull();
    // Nothing to draw rows in, so the pane holds only the live shell.
    expect(instancesOn(PANE)).toHaveLength(0);
    expect(terminals()).toHaveLength(1);
  });

  it("keeps_that_card_when_the_scrollback_later_trims_the_blocks_own_first_row", async () => {
    act(() => {
      useWorkspace.setState({
        appearance: { ...DEFAULT_APPEARANCE, wellForm: "b", scrollback: 1 },
      });
    });
    await atAPrompt();
    // The same order as the case above, on a pane whose buffer is one row of scrollback:
    // the mark, the program taking the grid, and only then the event. `vim && pnpm build`
    // is the command, so the program exits and the rest of the Block writes past the
    // buffer, which is what trims the row the whole card hangs off.
    const command = "vim README.md && pnpm build";
    output(`${command}\r\n${COMMAND_START}`);
    output(`${ALT_ON}~\r\n~\r\n`);
    emit("block://started", summary({ id: "block-1", command }));
    await act(async () => {
      await Promise.resolve();
    });
    output(ALT_OFF);
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command, status: "succeeded", exit_code: 0, duration_ms: 40 }),
    );

    // The trim is what the card has to survive, and it only survives it if the marker's own
    // provenance was recorded. Reading the active buffer at event time called this a marker
    // on the program's screen, so its death was classified as the program exiting and the
    // Block got neither a card, nor a header, nor a sentence.
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    const block = blocksOn(PANE)[0]!;
    expect(block.beganBeforeScrollback).toBe(true);
    expect(block.altScreen).toBe(true);
    expect(block.content).toBeNull();

    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    // Both sentences, one in each place, which is what a Block that is two absences at once
    // gets: where the rows were, and where the Block began.
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );
    expect(card.querySelector(".block-card-note")?.textContent).toBe(
      "began before the scrollback",
    );
  });

  it("keeps_the_card_for_a_block_whose_event_arrived_before_the_program_took_the_grid", async () => {
    await atAPrompt();
    // The other order, and the one that has always worked: the event is answered while the
    // shell is still at its prompt, so the marker is a fresh one on the normal buffer and
    // the mark that follows spends the credit the event left. Held here so the change that
    // fixes the order above cannot quietly move this one.
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`vim README.md\r\n${COMMAND_START}`);
    output(`${ALT_ON}~\r\n~\r\n${ALT_OFF}`);
    output(commandEnd(0));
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

    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    const block = blocksOn(PANE)[0]!;
    expect(block.altScreen).toBe(true);
    expect(block.content).toBeNull();
    expect(block.beganBeforeScrollback).toBe(false);
    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );
    expect(card.querySelector(".block-card-note")).toBeNull();
  });

  /**
   * A pane whose buffer is smaller than the command written into it.
   *
   * One row of scrollback, so the live terminal holds a screen and one line and a Block of
   * sixty rows really has its own first row trimmed out before it ends. That is xterm's own
   * disposal by the real mechanism, which is the event both of the cases below are about:
   * `Buffer.addMarker` decrements every marker on a trim and disposes the ones that go
   * below zero.
   */
  async function blockPastTheScrollback(command: string, tail: () => void) {
    act(() => {
      useWorkspace.setState({
        appearance: { ...DEFAULT_APPEARANCE, wellForm: "b", scrollback: 1 },
      });
    });
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command }));
    // A tick, so the marker lands: the pane registers it inside a `term.write` callback.
    await act(async () => {
      await Promise.resolve();
    });
    output(`${command}\r\n${COMMAND_START}`);
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);
    tail();
    // The shell's own `133;D`, which is what `block-engine` reads before it emits the event
    // below. A fixture that omitted it was asking the card to take this Block's last row
    // from the cursor, which is the inference this file's delayed-finish cases refuse.
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command, status: "succeeded", exit_code: 0, duration_ms: 40 }),
    );
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    return blocksOn(PANE)[0]!;
  }

  it("draws_a_card_from_the_rows_that_are_left_when_a_block_outruns_the_scrollback", async () => {
    const block = await blockPastTheScrollback("pnpm build", () => {});
    expect(block.beganBeforeScrollback).toBe(true);
    // Rows to draw, rather than the nothing this used to record. A Block whose first row
    // has gone still has every row after it, and they are on screen in the live terminal.
    expect(block.content).not.toBeNull();
    expect(block.altScreen).toBe(false);

    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    await waitFor(() => expect(rowsOf(instance.term)).toContain("line-59"));
    const card = rowsOf(instance.term);

    // Exactly the retained rows and no invention: the last row the Block wrote is the last
    // row of the card, and the command's own prompt row is not in it, because that is the
    // row the buffer trimmed.
    expect(card[card.length - 1]).toBe("line-59");
    expect(card.join("\n")).not.toContain("pnpm build");
    // And they are the live terminal's rows, in the live terminal's order, unchanged. A
    // contiguous run rather than a set, for the reason the first case in this file gives.
    expect(liveRows().join("\n")).toContain(card.join("\n"));
    // The count the card states is the count of what is here, which is what the buffer can
    // answer. It is at least what the instance drew and no more than the live terminal
    // holds; the rows that went are counted nowhere, because nothing observed them.
    expect(block.rows).toBeGreaterThanOrEqual(card.length);
    expect(block.rows).toBeLessThanOrEqual(instance.term.buffer.active.length);

    // Said on the card, in the header both forms share.
    const note = pane().querySelector<HTMLElement>(".block-card-note");
    expect(note, "the card said nothing about the rows it had lost").not.toBeNull();
    expect(note!.textContent).toContain("began before the scrollback");
    expect(note!.textContent).toContain(`the last ${block.rows} rows are here`);
    expect(note!.textContent).not.toMatch(/lost|trimmed|dropped|missing/);
  });

  it("says_both_when_a_trimmed_block_also_held_the_alternate_screen", async () => {
    // A command that wrote past the buffer and then handed the grid to a full-screen
    // program, which `make && vim` is. Two different absences in one Block, and each of
    // them is a fact the other does not carry.
    const block = await blockPastTheScrollback("make && vim README.md", () => {
      output(`${ALT_ON}~\r\n~\r\n${ALT_OFF}`);
    });
    expect(block.beganBeforeScrollback).toBe(true);
    expect(block.altScreen).toBe(true);
    // Nothing to draw, because the rows were drawn on a buffer this does not read: the
    // alternate screen wins over the retained rows, since those rows are not what the user
    // was looking at when the command ended.
    expect(block.content).toBeNull();
    expect(instancesOn(PANE)).toHaveLength(0);

    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    // Where the rows were, in the body's own note.
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );
    // And where the Block began, in the header. Two sentences rather than one, because a
    // card that said only one of them would be answering half the question. The header
    // counts no rows, because none are drawn: a count here would contradict the note
    // beside it that says those rows were never in the buffer the card copies from.
    expect(card.querySelector(".block-card-note")?.textContent).toBe(
      "began before the scrollback",
    );
  });

  /**
   * A pane sitting on a full buffer, which is the state that makes a disposal ambiguous.
   *
   * One row of scrollback and sixty lines already written, so every test for "a row was
   * trimmed" is true of the normal buffer before either case below starts. What each of
   * them then kills the Block's start marker with is not a trim, and a card drawn from
   * absolute line 0 there would be rows the Block never wrote.
   */
  async function onAFullBuffer() {
    act(() => {
      useWorkspace.setState({
        appearance: { ...DEFAULT_APPEARANCE, wellForm: "b", scrollback: 1 },
      });
    });
    await atAPrompt();
    for (let i = 0; i < 60; i++) output(`old-${i}\r\n`);
    await waitFor(() => expect(serialisePane(PANE)).toContain("old-59"));
  }

  it("never_calls_a_block_whose_prompt_row_was_marked_on_the_programs_own_screen_a_trimmed_one", async () => {
    await onAFullBuffer();
    // A program that exited without `\x1b[?1049l` and left the grid claimed, which is a
    // real thing a TUI does. The shell draws its next prompt on the alternate buffer and
    // hands off from there, so the row this Block's `133;C` queues is an alternate-buffer
    // row rather than the normal-buffer prompt row a queued mark is usually taken to be.
    output(ALT_ON);
    output(`${PROMPT}${PROMPT_END}vim README.md\r\n${COMMAND_START}`);
    emit("block://started", summary({ id: "block-1", command: "vim README.md" }));
    await act(async () => {
      await Promise.resolve();
    });
    // This program does restore the screen, and `BufferSet.activateNormalBuffer` disposes
    // every marker on the alternate buffer with it, this Block's start included.
    output(ALT_OFF);
    // The shell's own end mark, written back on the normal buffer it has just been given,
    // which is the row this Block's card is closed on. Its start marker died with the
    // program's screen and that is the fact the card is drawn from.
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "vim README.md", status: "succeeded", exit_code: 0 }),
    );
    await waitFor(() => expect(serialisePane(PANE)).toContain("old-59"));

    // The full-screen card, and never the trimmed one. Deducing the marker's buffer from
    // the pairing queue instead of observing it would call this queued row a normal-buffer
    // prompt row, and the sixty rows under it belong to the commands before this one.
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    const block = blocksOn(PANE)[0]!;
    expect(block.beganBeforeScrollback).toBe(false);
    expect(block.altScreen).toBe(true);
    expect(block.content).toBeNull();
    expect(block.rows).toBe(0);
    expect(instancesOn(PANE)).toHaveLength(0);
    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    expect(card.querySelector(".block-card-b-note")?.textContent).toContain(
      "full-screen program",
    );
    expect(card.querySelector(".block-card-note")).toBeNull();
  });

  it("copies_a_delayed_finish_to_the_mark_the_shell_wrote_and_not_to_a_later_cursor", async () => {
    await atAPrompt();
    // Two commands, and the first one's `block://finished` held back until after the second
    // has written. The backend emits that event from its own persistence thread, so this is
    // an ordering the transport allows rather than one this fixture invented.
    emit("block://started", summary({ id: "block-1", command: "printf first" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf first\r\n${COMMAND_START}FIRST-OUTPUT\r\n${commandEnd(0)}`);
    output(`${PROMPT}${PROMPT_END}`);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf second\r\n${COMMAND_START}SECOND-OUTPUT\r\n${commandEnd(0)}`);
    output(`${PROMPT}${PROMPT_END}`);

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
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(1));
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    await waitFor(() => expect(rowsOf(instance.term).length).toBeGreaterThan(1));

    // The first command's own rows, and none of the second's. The copy ends where the shell
    // said the command ended, which is the row its `133;D` sat on, and not where the cursor
    // happened to be when the event crossed.
    const card = rowsOf(instance.term);
    expect(card[0]).toContain("printf first");
    expect(card).toContain("FIRST-OUTPUT");
    expect(card.join("\n")).not.toContain("SECOND-OUTPUT");
    expect(card.join("\n")).not.toContain("printf second");
  });

  it("draws_no_card_for_a_delayed_finish_whose_rows_a_later_command_has_replaced", async () => {
    await onAFullBuffer();
    emit("block://started", summary({ id: "block-1", command: "printf first" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf first\r\n${COMMAND_START}FIRST-OUTPUT\r\n${commandEnd(0)}`);
    output(`${PROMPT}${PROMPT_END}`);
    await waitFor(() => expect(serialisePane(PANE)).toContain("FIRST-OUTPUT"));

    // A second command that writes past the buffer, so every row the first one wrote is
    // trimmed away, the row its `133;D` marked included, before its finish event arrives.
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf second\r\n${COMMAND_START}`);
    for (let i = 0; i < 60; i++) output(`SECOND-OUTPUT-${i}\r\n`);
    await waitFor(() => expect(serialisePane(PANE)).not.toContain("FIRST-OUTPUT"));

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
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    // No card for the first command, which is the claim. Copying from absolute line 0 to the
    // cursor would hand it sixty rows of the command after it and a count to state them
    // with, and neither end of that range is a row this Block wrote.
    expect(blocksOn(PANE)).toHaveLength(0);
    expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
    expect(liveRows()[0]).toContain("SECOND-OUTPUT");
  });

  it("never_calls_a_start_row_a_program_erased_off_the_grid_a_trimmed_one", async () => {
    await onAFullBuffer();
    output(`${PROMPT}${PROMPT_END}printf hi\r\n${COMMAND_START}`);
    emit("block://started", summary({ id: "block-1", command: "printf hi" }));
    await act(async () => {
      await Promise.resolve();
    });
    output("hi\r\n");
    await waitFor(() => expect(serialisePane(PANE)).toContain("hi"));

    // `\x1b[2J`, which is what `clear` writes and what a full-screen program writes as it
    // starts. xterm erases each row on the grid through `_resetBufferLine`, and that
    // disposes every marker on the row it blanks. Nothing about the buffer moves: it held
    // every row it can before the sequence and it holds every row it can after it, so the
    // one test this used to make cannot tell this from the scrollback taking a row.
    output("\x1b[2J");
    emit(
      "block://finished",
      summary({ id: "block-1", command: "printf hi", status: "succeeded", exit_code: 0 }),
    );
    // Two turns of the event loop, because the card is recorded from a `term.write`
    // callback and `WriteBuffer` reaches one from a timer rather than a microtask. A
    // `waitFor` cannot stand in for it here: what this case asserts is an absence.
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    // No card, which is this case's claim. A card called trimmed here would be copied from
    // absolute line 0, and the rows there are the sixty another command wrote: this Block's
    // row was blanked where it stood rather than taken off the front of the buffer.
    expect(blocksOn(PANE)).toHaveLength(0);
    expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
    // And the row a card called trimmed would have been copied from, named: `\x1b[2J`
    // blanks the grid and leaves the scrollback alone, so absolute line 0 is still the
    // last row of the sixty another command wrote.
    expect(liveRows()[0]).toContain("old-");
  });

  it("spends_the_end_mark_of_a_cleared_block_that_is_drawn_no_card", async () => {
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command: "clear" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`clear\r\n${COMMAND_START}`);
    // The erase, and then the shell's own end mark for the same command. `\x1b[2J` disposes
    // every marker on the grid, this Block's start included, and `fronttrim` is right to
    // refuse to call that a trim: the row was blanked where it stood. So this Block is drawn
    // no card, which is correct and is not what this case is about. What it is about is the
    // mark below, which is queued for a finish event that is about to decide it has nothing
    // to draw.
    //
    // Without `clear`'s own `\x1b[H` in front of it, deliberately: homing the cursor leaves
    // the mark on absolute line -1 with no row to register, and the queue then drifts by a
    // null rather than by a marker. That is the same defect arriving one step further on,
    // and the marker is the form the next Block cannot survive.
    output("\x1b[2J");
    output(commandEnd(0));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "clear", status: "succeeded", exit_code: 0 }),
    );
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    expect(blocksOn(PANE)).toHaveLength(0);

    // An ordinary command after it, with both its own marks and a prompt finish event. Its
    // end mark is the second entry in the queue, so a queue left out by one hands this
    // Block the *cleared* command's end row, which sits above this Block's first row: the
    // range inverts, and form B returns without drawing anything at all. Silently, and for
    // every command in the pane from here on.
    output(`${PROMPT}${PROMPT_END}`);
    emit("block://started", summary({ id: "block-2", command: "printf second" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf second\r\n${COMMAND_START}SECOND-OUTPUT\r\n${commandEnd(0)}`);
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
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    // Its own card, on its own rows, which is the claim.
    expect(blocksOn(PANE).map((block) => block.blockId)).toEqual(["block-2"]);
    const card = blocksOn(PANE)[0]!;
    expect(card.content).toContain("printf second");
    expect(card.content).toContain("SECOND-OUTPUT");
    expect(card.beganBeforeScrollback).toBe(false);
  });

  /**
   * Thirty seconds, the bound `terminal-blockcards.dom.test.tsx` gives its own two tripwire
   * cases and for the same stated reason: 1,025 marks through a real xterm is real work, and
   * a case that times out on a loaded machine is a red suite that says nothing.
   */
  const TRIPWIRE_TIMEOUT_MS = 30_000;

  it("draws_no_card_for_a_block_whose_end_row_the_tripwire_released",
    async () => {
      await atAPrompt();
      // 1,024 Blocks announced with no bytes behind them, which is the credit the marks below
      // are spent against. That keeps the *start* channel exactly in step while the end
      // channel is the one that runs away, which is the direction this case is about; 1,024
      // is one short of the tripwire, so nothing crosses on this side.
      for (let i = 0; i < 1024; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: `printf o${i + 1}` }));
      }
      // The marks those events are owed, as bytes. A `133;C` with a credit outstanding spends
      // it rather than queueing, so the start queue stays empty and the end queue takes one
      // entry per pair. No rows are written, because what fills this queue is marks.
      output(`${COMMAND_START}${commandEnd(0)}`.repeat(1024));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(useWorkspace.getState().logLines).toHaveLength(0);

      // And now a Block whose rows are its own and whose end mark is the 1,025th. At that
      // mark `recordBlockEndRow` releases the queue and returns before it registers a row, so
      // this Block's end is one the pane knows it let go of rather than one it never saw.
      emit("block://started", summary({ id: "block-open", command: "printf open" }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      output(`printf open\r\n${COMMAND_START}OPEN-OUTPUT\r\n${commandEnd(0)}`);
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      const warning = useWorkspace.getState().logLines[0]!;
      expect(warning.text).toContain("counted 1025 command ends");
      expect(warning.text).toContain("terminal marks without matching Block events");

      // A command after the reset, with rows of its own. This is what the cursor names by the
      // time the held-back event lands, and every row of it is another command's.
      output(`${PROMPT}${PROMPT_END}printf later\r\n${COMMAND_START}LATER-OUTPUT\r\n`);
      output(commandEnd(0));
      await waitFor(() => expect(serialisePane(PANE)).toContain("LATER-OUTPUT"));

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
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      }

      // No card, which is the claim. This Block's own first row is still in the buffer, so
      // the copy had a front to start from and would have run to the cursor: a header over
      // `printf later` with a row count that counted its output. A released credit is not
      // ambiguity about where this Block stopped, it is the pane knowing it released the row,
      // and the ruling on absent evidence is to draw nothing.
      expect(blocksOn(PANE).map((block) => block.blockId)).toEqual([]);
      expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
      // The rows were there to be taken, which is what makes the absence above a decision
      // rather than an accident of the fixture.
      expect(serialisePane(PANE)).toContain("printf open");
      expect(serialisePane(PANE)).toContain("LATER-OUTPUT");
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  it("draws_no_card_on_a_released_end_for_a_block_a_program_took_the_grid_during",
    async () => {
      await atAPrompt();
      // The same crossing as the case above, and the same reason for each part of it: 1,024
      // events with no bytes behind them are the credit the marks are spent against, so the
      // start channel stays in step and the end channel is the one that runs away.
      for (let i = 0; i < 1024; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: `printf o${i + 1}` }));
      }
      output(`${COMMAND_START}${commandEnd(0)}`.repeat(1024));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(useWorkspace.getState().logLines).toHaveLength(0);

      // A row of somebody else's first, so this Block's own first row is not absolute line 0.
      // That is what makes the count below negative rather than zero, and it is the whole
      // reason this case is separate: `rows` is `last - firstLine + 1`.
      output(`filler\r\n${PROMPT}${PROMPT_END}`);
      emit("block://started", summary({ id: "block-open", command: "vim README.md" }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      // A program that takes the grid part-way through the Block and gives it back. That is
      // `alt` without `startedOnAlt`: the start marker was registered on the normal buffer and
      // is still alive there, so this Block reaches the range check with a real `firstLine`
      // and, on a released end, a `last` of -1.
      output(`vim README.md\r\n${COMMAND_START}`);
      output(`${ALT_ON}~\r\n~\r\n${ALT_OFF}`);
      output(commandEnd(0));
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      expect(useWorkspace.getState().logLines[0]?.text).toContain("counted 1025 command ends");

      emit(
        "block://finished",
        summary({
          id: "block-open",
          command: "vim README.md",
          status: "succeeded",
          exit_code: 0,
          duration_ms: 4,
        }),
      );
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      }

      // Nothing, which is the same claim the case above makes and is the whole of it: the
      // alternate-screen bypass is not an exception to a released end. What it let through was
      // a card with a negative row count, which is inert on screen because the readers of a
      // null-content card clamp it, and is still a number nothing should be producing. The
      // rows are read into the assertion so a failure states the count rather than just the id.
      expect(blocksOn(PANE).map((block) => ({ id: block.blockId, rows: block.rows }))).toEqual([]);
      expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  /**
   * Two commands, fully marked, whose finish events arrive in a given order.
   *
   * The backend emits each one from its own detached thread after a SQLite write, so which
   * of the two lands first is decided by which write finished and says nothing about which
   * command ended. `runCommand` cannot drive this, because it waits for each card in turn.
   */
  async function twoCommandsFinishing(order: "in order" | "reversed") {
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command: "printf one" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf one\r\n${COMMAND_START}ONE-OUTPUT\r\n${commandEnd(0)}`);
    output(`${PROMPT}${PROMPT_END}`);
    emit("block://started", summary({ id: "block-2", command: "printf two" }));
    await act(async () => {
      await Promise.resolve();
    });
    output(`printf two\r\n${COMMAND_START}TWO-OUTPUT\r\n${commandEnd(0)}`);
    output(`${PROMPT}${PROMPT_END}`);

    const ids = ["block-1", "block-2"] as const;
    for (const id of order === "reversed" ? [...ids].reverse() : ids) {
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
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(2));
  }

  it("copies_each_block_its_own_rows_when_the_finish_events_arrive_out_of_order", async () => {
    await twoCommandsFinishing("reversed");
    // Each card holds its own command and its own output and neither holds the other's.
    // Routing these events by arrival gave the first one to land the *first* end mark, so
    // `printf one` was copied down to `printf two`'s last row and `printf two`'s range
    // inverted and drew nothing at all.
    const byId = new Map(blocksOn(PANE).map((block) => [block.blockId, block]));
    expect([...byId.keys()].sort()).toEqual(["block-1", "block-2"]);
    expect(byId.get("block-1")!.content).toContain("ONE-OUTPUT");
    expect(byId.get("block-1")!.content).not.toContain("TWO-OUTPUT");
    expect(byId.get("block-2")!.content).toContain("TWO-OUTPUT");
    expect(byId.get("block-2")!.content).not.toContain("ONE-OUTPUT");
    expect(byId.get("block-1")!.rows).toBe(2);
    expect(byId.get("block-2")!.rows).toBe(2);
  });

  it("copies_each_block_its_own_rows_when_the_finish_events_arrive_in_order", async () => {
    await twoCommandsFinishing("in order");
    const byId = new Map(blocksOn(PANE).map((block) => [block.blockId, block]));
    expect(byId.get("block-1")!.content).toContain("ONE-OUTPUT");
    expect(byId.get("block-1")!.content).not.toContain("TWO-OUTPUT");
    expect(byId.get("block-2")!.content).toContain("TWO-OUTPUT");
    expect(byId.get("block-2")!.rows).toBe(2);
  });

  it("draws_no_card_for_a_block_whose_end_the_bound_discarded_before_its_start_arrived",
    async () => {
      await atAPrompt();
      // The end channel taken to exactly its bound with the start channel in step, as
      // `terminal-blockcards.dom.test.tsx` takes it for form A.
      for (let i = 0; i < 1024; i++) {
        emit("block://started", summary({ id: `orphan-${i + 1}`, command: `printf o${i + 1}` }));
      }
      output(`${COMMAND_START}${commandEnd(0)}`.repeat(1024));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(useWorkspace.getState().logLines).toHaveLength(0);

      // The 1,025th command, whole, with its start event still crossing.
      output(`${PROMPT}${PROMPT_END}printf open\r\n${COMMAND_START}OPEN-OUTPUT\r\n${commandEnd(0)}`);
      await waitFor(() => expect(useWorkspace.getState().logLines).toHaveLength(1), {
        timeout: TRIPWIRE_TIMEOUT_MS,
      });
      emit("block://started", summary({ id: "block-open", command: "printf open" }));
      output(`${PROMPT}${PROMPT_END}printf later\r\n${COMMAND_START}LATER-OUTPUT\r\n${commandEnd(0)}`);
      await waitFor(() => expect(serialisePane(PANE)).toContain("LATER-OUTPUT"));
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
      for (let i = 0; i < 2; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      }

      // No card, which form B already answered this way before the start channel was asked
      // the same question: a Block whose end row went at the crossing has no range to copy,
      // and the rows below its first one belong to `printf later`. Held here because the two
      // forms must not disagree about a Block, and form A's answer changed to match.
      expect(blocksOn(PANE).map((block) => block.blockId)).toEqual([]);
      expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
      expect(serialisePane(PANE)).toContain("LATER-OUTPUT");
    },
    TRIPWIRE_TIMEOUT_MS,
  );

  it("copies_each_block_its_own_rows_when_a_replay_ended_inside_a_command", async () => {
    // The same discontinuity form A's own case drives: a session handed back mid-run, so the
    // replay carries a `133;C` with no `133;D` and nothing later closes that command.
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
    await waitFor(() => expect(document.body.textContent).toContain("reattached"));

    for (const [id, command, out] of [
      ["block-1", "printf one", "ONE-OUTPUT"],
      ["block-2", "printf two", "TWO-OUTPUT"],
    ] as const) {
      output(`${PROMPT}${PROMPT_END}`);
      emit("block://started", summary({ id, command }));
      await act(async () => {
        await Promise.resolve();
      });
      output(`${command}\r\n${COMMAND_START}${out}\r\n${commandEnd(0)}`);
      emit(
        "block://finished",
        summary({ id, command, status: "succeeded", exit_code: 0, duration_ms: 4 }),
      );
    }
    await waitFor(() => expect(blocksOn(PANE)).toHaveLength(2));

    // Each card holds its own command and its own output. Resuming the start counters without
    // the end counter left the two one apart for good, so `printf one` was copied down to
    // `printf two`'s last row and `printf two` was left waiting for a mark nothing would write.
    const byId = new Map(blocksOn(PANE).map((block) => [block.blockId, block]));
    expect(byId.get("block-1")!.content).toContain("ONE-OUTPUT");
    expect(byId.get("block-1")!.content).not.toContain("TWO-OUTPUT");
    expect(byId.get("block-1")!.rows).toBe(2);
    expect(byId.get("block-2")!.content).toContain("TWO-OUTPUT");
    expect(byId.get("block-2")!.rows).toBe(2);
  });

  it("draws_no_card_for_a_running_block_whose_rows_the_pane_was_cleared_of", async () => {
    await onAFullBuffer();
    emit("block://started", summary({ id: "block-1", command: "pnpm build" }));
    await act(async () => {
      await Promise.resolve();
    });
    output("pnpm build\r\n");
    for (let i = 0; i < 60; i++) output(`line-${i}\r\n`);
    await waitFor(() => expect(serialisePane(PANE)).toContain("line-59"));

    // `term.clear()` disposes every marker in the buffer *before* it shortens the buffer to
    // one screen, so at that moment the pane looks exactly as it does after a trim. The
    // rows are gone all the same.
    act(() => clearPane(PANE));
    emit(
      "block://finished",
      summary({ id: "block-1", command: "pnpm build", status: "succeeded", exit_code: 0 }),
    );
    // A tick for the pane's own write callback, which is where the card would be recorded.
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() => expect(serialisePane(PANE)).not.toContain("line-59"));

    // Nothing, which is what a Block with no rows left to copy honestly gets. A card here
    // would say the Block began before the scrollback and offer the cleared rows as its
    // last ones.
    expect(blocksOn(PANE)).toHaveLength(0);
    expect(pane().querySelector('[data-testid="well-b-block"]')).toBeNull();
  });

  it("draws_the_column_above_the_live_terminal_on_form_b_and_nothing_on_form_a", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["ok"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));

    const column = pane().querySelector<HTMLElement>('[data-testid="well-b"]');
    expect(column, "form B drew no column").not.toBeNull();
    // Above the live terminal in document order, and a sibling of it rather than an
    // ancestor: the shell's own element is untouched by the form.
    const live = terminals()[terminals().length - 1]!;
    expect(column!.contains(live)).toBe(false);
    expect(column!.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    // Switching to form A takes the whole column away, terminals and all, and leaves the
    // pane the one terminal it started with.
    act(() => {
      useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, wellForm: "a" } });
    });
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(0));
    expect(pane().querySelector('[data-testid="well-b"]')).toBeNull();
    expect(terminals()).toHaveLength(1);
  });

  it("draws_no_column_for_a_block_that_is_still_running", async () => {
    await atAPrompt();
    emit("block://started", summary({ id: "block-1", command: "pnpm dev" }));
    await act(async () => {
      await Promise.resolve();
    });
    output("pnpm dev\r\nlistening\r\n");

    // A running command is being drawn in the live terminal, which is the one place it is
    // true. A card for it would be a photograph of something still moving.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(blocksOn(PANE)).toEqual([]);
    expect(pane().querySelector('[data-testid="well-b"]')).toBeNull();
    expect(terminals()).toHaveLength(1);
  });

  it("publishes_a_card_only_once_its_rows_are_in_it", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["ok"]);

    // The instant it appears in the registry it already holds its rows. Nothing waits
    // between these two lines, which is the claim: the column is scrolled on this
    // notification, and a card published before its write drained is a card with no
    // height for that scroll to clear.
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    expect(rowsOf(instancesOn(PANE)[0]!.term)).toContain("ok");

    // And the live shell is showing its prompt rather than sitting up in its own
    // scrollback. This is what `scrollToBottom` in the finish handler is for; the box the
    // column and the shell share cannot be measured here, because jsdom lays nothing out.
    await frames();
    const shown = shownIn(liveTerminal()).filter((line) => line.trim() !== "");
    expect(shown[shown.length - 1]).toContain(PROMPT.trim());
  });

  it("leaves_a_short_blocks_rows_on_screen_in_the_live_terminal_as_well_as_in_its_card", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["23 passed"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    await frames();

    // The named limit of this form, held as a fact rather than left in a comment. The
    // finish handler scrolls the live terminal to the bottom, and xterm cannot scroll past
    // the last row it holds, so a Block that fits on screen with the next prompt under it
    // stays visible there while its card draws the same rows above. Writing blank rows to
    // push it up would be bytes the shell did not send.
    expect(shownIn(liveTerminal()).join("\n")).toContain("23 passed");
    expect(rowsOf(instancesOn(PANE)[0]!.term)).toContain("23 passed");
  });

  it("says_how_many_rows_a_card_could_not_draw_and_keeps_the_rest_in_its_own_scrollback", async () => {
    await atAPrompt();
    const lines = Array.from({ length: MAX_INSTANCE_ROWS + 20 }, (_, i) => `line-${i}`);
    await runCommand("block-1", "pnpm build", lines);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));

    const block = blocksOn(PANE)[0]!;
    expect(block.rows).toBeGreaterThan(MAX_INSTANCE_ROWS);

    // Opened at the ceiling, which is what stops a thousand-row build from being a
    // thousand rows of DOM in a card nobody has scrolled to.
    const instance = instancesOn(PANE)[0]!;
    expect(instance.term.rows).toBe(MAX_INSTANCE_ROWS);
    // And the whole Block is still in there, above what is drawn. Nothing is dropped.
    await waitFor(() =>
      expect(instance.term.buffer.active.length).toBeGreaterThan(MAX_INSTANCE_ROWS),
    );
    expect(rowsOf(instance.term)).toContain("line-0");
    expect(rowsOf(instance.term)).toContain(`line-${lines.length - 1}`);

    // Said on the card, in the note the alternate-screen case uses. A card that quietly
    // showed the first two hundred rows would be a claim about how long the build was.
    const note = pane().querySelector<HTMLElement>(".block-card-b-note");
    expect(note?.textContent).toContain(`${block.rows} rows`);
    expect(note?.textContent).toContain(`the first ${MAX_INSTANCE_ROWS} are drawn here`);
    // The rows are drawn as well as described: this note is beside the body, not instead
    // of it, which is the difference from the two cases that have nothing to draw.
    expect(pane().querySelector('[data-testid="well-b-instance"]')).not.toBeNull();
  });
});

describe("what a pane answers about the terminal a pointer is in", () => {
  it("answers_the_context_menu_for_the_card_the_pointer_is_in_and_not_the_live_terminal", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["alpha-in-the-card"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    await waitFor(() => expect(rowsOf(instance.term)).toContain("alpha-in-the-card"));

    // The live terminal holds a selection of its own, which is the state that made this a
    // defect rather than an absence: the menu read that one whatever was pointed at.
    selectAllInPane(PANE);
    const live = selectionInPane(PANE);
    expect(live).toContain("pnpm test");

    // And the card holds a different one.
    instance.term.select(0, 1, "alpha-in-the-card".length);
    const inCard = instance.term.getSelection();
    expect(inCard).toBe("alpha-in-the-card");

    const body = pane().querySelector<HTMLElement>('[data-testid="well-b-instance"]')!;
    const items = menuOn(body);
    const copy = row(items, "Copy");
    expect(copy.disabled).toBe(false);
    fireEvent.click(copy);

    // What the menu copied is what was under the pointer. Without the resolution it would
    // be the live terminal's whole buffer, which is what `live` above holds.
    expect(pasteHistory()[0]).toBe(inCard);
    expect(pasteHistory()[0]).not.toBe(live);
  });

  it("says_why_the_menu_can_act_on_nothing_over_a_collapsed_card", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["ok"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));

    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    fireEvent.click(card.querySelector<HTMLElement>('[data-testid="block-card-toggle"]')!);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(0));

    // A collapsed card has a header and no rows. The menu says which of the two reasons
    // it is rather than falling back to the live terminal underneath, which would offer a
    // copy of something the pointer was nowhere near.
    const items = menuOn(card);
    const copy = row(items, "Copy");
    expect(copy.disabled).toBe(true);
    expect(copy.textContent).toContain("this Block is collapsed");
    expect(row(items, "Select all").disabled).toBe(true);
  });

  it("copies_a_selection_made_in_a_card_when_copy_on_select_is_on", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["beta-in-the-card"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    await waitFor(() => expect(rowsOf(instance.term)).toContain("beta-in-the-card"));

    act(() => {
      useWorkspace.setState({
        appearance: { ...DEFAULT_APPEARANCE, wellForm: "b", copyOnSelect: true },
      });
    });
    clearPasteHistory();

    // The same gesture, in a card rather than in the shell. Before this the recorder was
    // the live terminal's alone and a drag in a card copied nothing at all.
    instance.term.select(0, 1, "beta-in-the-card".length);
    await waitFor(() => expect(pasteHistory()[0]).toBe("beta-in-the-card"));
  });

  it("reports_the_selection_from_whichever_terminal_it_was_last_made_in", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["gamma-in-the-card"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(1));
    const instance = instancesOn(PANE)[0]!;
    await waitFor(() => expect(rowsOf(instance.term)).toContain("gamma-in-the-card"));

    selectAllInPane(PANE);
    expect(selectionInPane(PANE)).toContain("pnpm test");

    // xterm does not clear one terminal's selection when another takes one, so "the live
    // one first" would answer with a selection the user has moved on from.
    instance.term.select(0, 1, "gamma-in-the-card".length);
    expect(selectionInPane(PANE)).toBe("gamma-in-the-card");

    // And collapsing that card disposes its terminal, so the pane goes back to answering
    // for the live one rather than reading a disposed buffer.
    const card = pane().querySelector<HTMLElement>('[data-testid="well-b-block"]')!;
    fireEvent.click(card.querySelector<HTMLElement>('[data-testid="block-card-toggle"]')!);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(0));
    expect(selectionInPane(PANE)).toContain("pnpm test");
  });

  it("clears_the_search_marks_in_every_instance_and_not_only_the_live_one", async () => {
    await atAPrompt();
    await runCommand("block-1", "pnpm test", ["delta-one"]);
    await runCommand("block-2", "pnpm lint", ["delta-two"]);
    await waitFor(() => expect(instancesOn(PANE)).toHaveLength(2));
    await waitFor(() => expect(rowsOf(instancesOn(PANE)[1]!.term)).toContain("delta-two"));

    await waitFor(() => expect(searchInPane(PANE, "delta-")).toBe(true));
    const addons = instancesOn(PANE).map((held) => held.search);
    expect(addons.every((addon) => addon !== null)).toBe(true);
    const cleared = addons.map((addon) => vi.spyOn(addon!, "clearDecorations"));

    clearSearch(PANE);

    // Every card, not only the live terminal. A card left with its highlights lit after
    // the overlay closed would be marks with no search behind them.
    for (const spy of cleared) expect(spy).toHaveBeenCalled();
  });
});

describe("the column's own bound", () => {
  it("drops_the_oldest_card_past_the_bound_and_leaves_its_rows_in_the_live_terminal", () => {
    // The registry on its own, with no pane mounted: the bound is the registry's, and
    // fifty-one terminals in jsdom would be a slow way of asking a question about a `Map`.
    // What a mounted pane does with the same calls is every other test in this file.
    const pane = "pane_bound";
    for (let i = 0; i < MAX_BLOCK_INSTANCES + 1; i++) {
      recordFinishedBlock(pane, {
        blockId: `block-${i}`,
        command: `command ${i}`,
        agent: false,
        status: "succeeded",
        durationMs: 1,
        rows: 2,
        cols: 80,
        content: "line\r\n",
        altScreen: false,
        beganBeforeScrollback: false,
      });
    }

    const held = blocksOn(pane);
    expect(held).toHaveLength(MAX_BLOCK_INSTANCES);
    // The oldest goes whole, which costs the card and not the output: those rows were
    // never removed from the live terminal, which is the ruling this form is built on.
    expect(held.some((block) => block.blockId === "block-0")).toBe(false);
    expect(held[0]!.blockId).toBe("block-1");
    expect(held[held.length - 1]!.blockId).toBe(`block-${MAX_BLOCK_INSTANCES}`);
  });

  it("refuses_a_second_card_for_a_block_it_already_holds", () => {
    const pane = "pane_duplicate";
    const block = {
      blockId: "block-1",
      command: "pnpm test",
      agent: false,
      status: "succeeded" as const,
      durationMs: 1,
      rows: 2,
      cols: 80,
      content: "line\r\n",
      altScreen: false,
      beganBeforeScrollback: false,
    };
    expect(recordFinishedBlock(pane, block)).toBe(true);
    // A duplicate event is ordinary and is not an error; what it must not do is put a
    // second terminal on screen for one command.
    expect(recordFinishedBlock(pane, block)).toBe(false);
    // Nor is a Block with no rows to copy a card: there is nothing to open a terminal at.
    expect(recordFinishedBlock(pane, { ...block, blockId: "block-2", rows: 0 })).toBe(false);
    expect(blocksOn(pane)).toHaveLength(1);
  });
});
