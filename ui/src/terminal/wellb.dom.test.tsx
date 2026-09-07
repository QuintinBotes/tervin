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
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import {
  TerminalPane,
  currentLine,
  paneObservability,
  searchInPane,
  serialisePane,
} from "../components/TerminalPane";
import { blocksOn, disposeAllWells, instancesOn } from "./WellB";
import { disposeAll } from "./blockcards";

const PANE = "pane_wellb";
const BACKEND_PANE = "backend_wellb";

/** OSC 133;B, the sequence `tervin.zsh` appends to `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
const PROMPT = "$ ";

/** The two sequences a full-screen program brackets its own screen with. */
const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";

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

  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, wellForm: "b" },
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
  output(`${command}\r\n`);
  for (const line of lines) output(`${line}\r\n`);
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
    output("vim README.md\r\n");
    // The alternate screen, entered and left, which is every full-screen program. What it
    // drew is on a buffer nothing here reads and `block-engine` does not capture.
    output(`${ALT_ON}~\r\n~\r\n${ALT_OFF}`);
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
});
