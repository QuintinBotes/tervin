/**
 * @vitest-environment jsdom
 *
 * ⌘↑ and ⌘↓ in a real terminal buffer.
 *
 * The binding used to scroll ten lines, so it looked like navigation until a command
 * printed more than ten lines of output — which is to say always. The claim these tests
 * make is the one that separates the two: a press moves the viewport by exactly one
 * *command*, however much that command printed, and stops at the ends.
 *
 * Everything below the IPC boundary is real. The terminal is a real `Terminal` with a
 * real scrollback, the markers are xterm's own, registered by the pane's own
 * `block://started` listener, and the assertions read the sticky header the workspace
 * actually rendered — which is what the user has on screen to tell them where they are.
 * Only the two calls that cross into Rust are stood in for, because there is no Rust
 * here: `pty_spawn`'s answer, and the event channel a Block arrives on. Both are
 * supplied in the shapes the backend defines, and neither is the thing under test.
 *
 * A PTY and a shell hook belong to the desktop lane in `tests/e2e`, which drives the
 * assembled application; what that cannot cheaply do is put a hundred lines of scrollback
 * behind two commands and press a key. The OSC 133 stream is not one of those: it is
 * written here as the bytes a hook emits, because `block-engine` opens a Block on `133;C`
 * and on nothing else, so a pane reporting a Block with no mark in its stream is a pane
 * the backend cannot produce and the marker these presses walk would be placed on a row
 * nothing observed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace } from "./lib/store";
import { fromItsShell } from "./signedmarks.harness";
import { stickyCommandFor } from "./lib/sticky";

vi.mock("./lib/sticky", async (original) => {
  const real = await original<typeof import("./lib/sticky")>();
  return { ...real, stickyCommandFor: vi.fn(real.stickyCommandFor) };
});
const realSticky = (await vi.importActual<typeof import("./lib/sticky")>("./lib/sticky")).stickyCommandFor;

/** The id `pty_spawn` hands back, which is not the id the UI made for the pane. */
const BACKEND_PANE = "backend-pane-1";

/** Handlers the app subscribed, by event name. */
let listeners: Map<string, ((payload: unknown) => void)[]>;
/** The pane's own output callback, once it has spawned. */
let toTerminal: ((bytes: Uint8Array) => void) | null;
let spawned = false;

/**
 * Stand in for the backend, in its own shapes.
 *
 * `integration` is what `pty_spawn` reports about the shell hook, because that is the
 * single fact that decides whether this pane can ever have a command boundary in it.
 */
function backend(integration: Partial<api.SpawnResponse> = {}): void {
  listeners = new Map();
  toTerminal = null;
  spawned = false;

  vi.spyOn(api, "on").mockImplementation(
    (event: string, handler: (payload: never) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(handler as (payload: unknown) => void);
      listeners.set(event, list);
      return Promise.resolve(() => {});
    },
  );

  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    toTerminal = fromItsShell(onOutput);
    spawned = true;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
      ...integration,
    };
  });
}

/**
 * Let the browser catch up.
 *
 * Two things here are asynchronous on purpose and cannot be awaited directly: the pane
 * starts its shell from a `requestAnimationFrame` pair, and the marker for a command is
 * registered inside a `term.write` callback so the cursor has settled before it is
 * placed. Both are timer work, so this drains it.
 *
 * Six turns of the timer queue by default: xterm re-schedules its write buffer while it
 * has work left, so one turn is not enough after sixty lines, and this is a ceiling
 * rather than a duration — the assertions fail on what is on screen, not on the wait.
 */
async function settle(ticks = 6): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until the pane has an answer from `pty_spawn`, or fail saying it never came. */
async function paneReady(): Promise<void> {
  // Sixty turns is a deadline, not an expectation: the pane spawns from a pair of frame
  // callbacks, and a loaded machine can be slow to run them.
  for (let i = 0; i < 60 && !spawned; i++) await settle(1);
  if (!spawned) {
    throw new Error("the pane never called pty_spawn, so there is no terminal to test");
  }
  // One more round for the `.then` that records the backend's id: without it the
  // pane drops every Block event as belonging to a different pane.
  await settle();
}

/** Output from the shell, byte for byte as the PTY delivers it. */
async function output(text: string): Promise<void> {
  if (!toTerminal) throw new Error("no pane is listening for output");
  const write = toTerminal;
  await act(async () => {
    write(new TextEncoder().encode(text));
  });
  await settle();
}

/** A Block starting, in the shape `block://started` carries. */
async function commandStarted(command: string): Promise<void> {
  const block: api.BlockSummary = {
    id: `block-${command.replace(/\W+/g, "-")}`,
    pane_id: BACKEND_PANE,
    thread_id: null,
    command,
    cwd: "/fixture",
    host: "localhost",
    project: null,
    started_at: new Date().toISOString(),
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
  };
  await act(async () => {
    for (const handler of listeners.get("block://started") ?? []) handler(block);
  });
  await settle();
}

/** The prompt marks a shell hook writes, as `crates/shell-integration` emits them. */
const PROMPT_START = "\x1b]133;A\x07";
const PROMPT_END = "\x1b]133;B\x07";
const COMMAND_START = "\x1b]133;C\x07";

/** Run a command the way a shell does: echo the line, report the Block, then print. */
async function run(command: string): Promise<void> {
  // Sixty lines of output: more than the twenty-four rows the terminal has, and more
  // than the ten the old implementation scrolled, so a press that moves by one command
  // and a press that moves by ten lines cannot both pass.
  const lines = 60;
  // With the shell's own marks around it, because `block-engine` opens a Block on `133;C`
  // and on nothing else: a pane that reports a Block has written one, so a pane here that
  // did not would be asking the product to place a row no shell ever marked. The pane
  // records the row `B` ended on and hands it to the event below, which is where every
  // marker these presses walk comes from.
  await output(`${PROMPT_START}$ ${PROMPT_END}${command}\r\n${COMMAND_START}`);
  await commandStarted(command);
  await output(
    Array.from({ length: lines }, (_, i) => `${command} output line ${i + 1}\r\n`).join(""),
  );
}

/**
 * Start the notice list from empty, so what is asserted is what the keystroke said.
 *
 * Mounting here always produces two notices that belong to the environment rather than
 * to the pane: the renderer is pinned to `dom` because jsdom has no GPU, and the first
 * backend call fails because there is no backend. Both are correct behaviour and
 * neither is under test.
 */
async function clearNotices(): Promise<void> {
  await act(async () => useWorkspace.setState({ notices: [] }));
  expect(useWorkspace.getState().notices).toEqual([]);
}

/** What the sticky header says, or null when there is none. */
function header(container: HTMLElement): string | null {
  // By name rather than by shape. This read `.terminal-surface > div[aria-hidden=true]`
  // — the bar's position in the tree, which is what there was to select it by while it
  // was the pane's only hidden child. The well opens with a header now and the bar is a
  // grandchild, so that selector matched nothing and the two assertions below compared
  // `null` against a command: a test that stops testing without failing. The bar carries
  // a `data-testid` for exactly this reason; it is hidden from the accessibility tree,
  // so it has no role and no name to be found by.
  const el = container.querySelector('[data-testid="sticky-command"]');
  return el ? (el.getAttribute("title") ?? "") : null;
}

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to navigate");
  return input;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(stickyCommandFor).mockImplementation(realSticky);
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's keys as well as its own.
afterEach(cleanup);

describe("moving between commands in a pane that records them", () => {
  it("moves_by_one_command_rather_than_by_a_fixed_number_of_lines", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    await run("cargo test");

    // At the bottom of a long log, the header names the command that produced it. That
    // is the starting point, and it also proves the marker was registered.
    expect(header(container)).toBe("cargo test");

    const { reachedTarget } = pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();

    // The viewport now starts at `cargo test`'s own recorded line. Since spec 049 the
    // command above it is a card rather than rows above it in the grid, so nothing is above
    // the viewport to name. Ten lines up would still be inside `cargo test`'s sixty lines
    // of output and would still say "cargo test", which is the whole difference between
    // this and what it replaced.
    expect(header(container)).toBeNull();
    // Handled, so the key does not also reach the program in the pane as a cursor key.
    expect(reachedTarget).toBe(false);

    // One more command back is `cargo build`, and it is the newest card.
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^cargo build/);
  });

  it("the_header_is_looked_up_once_for_a_batch_of_output_and_not_at_every_line", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    vi.mocked(stickyCommandFor).mockClear();
    await output(Array.from({ length: 2_000 }, (_, i) => `line ${i}\r\n`).join(""));
    expect(header(container)).toBe("cargo build");
    // xterm may cut the batch into slices, and each may look once. At every line it was 2,000.
    expect(vi.mocked(stickyCommandFor).mock.calls.length).toBeLessThan(100);
  });

  it("command_up_moves_focus_from_the_grid_to_the_newest_card_and_escape_returns", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    await run("cargo test");
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^cargo build/);

    pressKey(document.activeElement!, "Escape");
    await settle();
    expect(document.activeElement).toBe(paneInput(container));
  });

  it("walks_back_one_command_at_a_time_instead_of_stalling_on_the_one_it_reached", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    await run("cargo test");

    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();

    // The first command of the session: nothing was recorded above it, so there is no
    // header to show. A viewport that had stalled on `cargo test` would still say
    // "cargo build" here.
    expect(header(container)).toBeNull();
  });

  it("moves_forward_to_the_next_command_and_stops_at_the_last_one", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    await run("cargo test");

    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    // On the `cargo build` card, the newest; forward from it is the grid again.
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^cargo build/);
    pressKey(document.activeElement!, "ArrowDown", { meta: true });
    await settle();
    await clearNotices();

    expect(document.activeElement).toBe(paneInput(container));

    // Past the last command there is nowhere to go. It does not wrap to the top, and it
    // does not fall back to scrolling to the bottom of the buffer.
    pressKey(paneInput(container), "ArrowDown", { meta: true });
    await settle();

    expect(document.activeElement).toBe(paneInput(container));
    // And it says nothing: the last command is on screen and the user can see it.
    expect(useWorkspace.getState().notices).toEqual([]);
  });
});

describe("moving between commands in a pane that has none", () => {
  it("says_once_that_this_shell_records_no_commands_rather_than_scrolling", async () => {
    // The pane a shell with no Tervin hook opened. There will never be a command
    // boundary in it, and the old implementation answered by scrolling ten lines, which
    // is indistinguishable from navigation that found nothing.
    backend({
      shell: "fish",
      integration_installed: false,
      integration_note: null,
    });
    const { container } = await mountApp();
    await paneReady();

    // The pane already said this when the shell started. Cleared, so what follows is
    // this keystroke's own answer rather than the leftover.
    expect(useWorkspace.getState().notices).toContain(
      "Commands in this pane will not be captured as Blocks: Tervin has no shell hook for fish.",
    );
    await clearNotices();

    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();

    expect(useWorkspace.getState().notices).toEqual([
      "Commands in this pane will not be captured as Blocks: Tervin has no shell hook for fish.",
    ]);

    // Pressed again, and again after that: one answer, not one per keystroke.
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    pressKey(paneInput(container), "ArrowDown", { meta: true });
    await settle();

    expect(useWorkspace.getState().notices).toHaveLength(1);
    expect(header(container)).toBeNull();
  });

  it("distinguishes_a_shell_that_has_recorded_nothing_yet_from_one_that_never_will", async () => {
    // Integration is installed and no command has run. Saying the hook is missing here
    // would be a claim about the shell that Tervin has no evidence for.
    backend();
    const { container } = await mountApp();
    await paneReady();
    await clearNotices();

    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();

    expect(useWorkspace.getState().notices).toEqual([
      "No command boundaries have been recorded in this pane yet, so there is nothing to move between.",
    ]);
    expect(header(container)).toBeNull();
  });
});

describe("a finished command's own menu and bookmarks, in a real pane (#969)", () => {
  /** Two commands and a prompt after them, each finished. */
  async function twoCards() {
    backend();
    vi.spyOn(api, "blockSetBookmark").mockResolvedValue(undefined);
    vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
    const written = vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    const { container } = await mountApp();
    await paneReady();
    await run("cargo build");
    await run("cargo test");
    return { container, written };
  }
  const choose = async (command: string, item: string) => {
    // A card is drawn in a frame of its own, which a loaded machine can be slow to run.
    const actions = await screen.findByRole("button", { name: `Actions for ${command}` });
    await act(async () => actions.click());
    const row = await screen.findByRole("menuitem", { name: item });
    await act(async () => row.click());
    await settle();
  };
  const typed = (written: { mock: { calls: unknown[][] } }) =>
    written.mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes as Uint8Array)).join("");

  it("putting_a_command_back_types_it_with_no_return_and_gives_the_grid_the_keyboard", async () => {
    const { container, written } = await twoCards();
    await output(PROMPT_START + "$ " + PROMPT_END);
    written.mockClear();
    await choose("cargo build", "Put back at the prompt");
    expect(typed(written)).toBe("cargo build");
    expect(document.activeElement).toBe(paneInput(container));
  });

  it("nothing_is_typed_into_a_program_that_is_still_running", async () => {
    const { written } = await twoCards();
    // Short, so the cards above it are still in view while it runs.
    await output(`${PROMPT_START}$ ${PROMPT_END}sleep 9\r\n${COMMAND_START}`);
    // The mark alone: the record is an event that arrives after it, and need not be waited for.
    written.mockClear();
    await clearNotices();
    await choose("cargo build", "Put back at the prompt");
    expect(typed(written)).toBe("");
    expect(useWorkspace.getState().notices.join()).toContain("A command is running in this pane");
  });

  it("the_bookmark_keys_walk_the_bookmarked_cards_and_skip_the_rest", async () => {
    const { container } = await twoCards();
    await run("cargo clippy");
    await output(PROMPT_START + "$ " + PROMPT_END);
    await choose("cargo build", "Bookmark");
    await choose("cargo clippy", "Bookmark");
    const on = () => document.activeElement?.getAttribute("aria-label")?.split(",")[0];
    const key = async (from: Element, name: string) => {
      (from as HTMLElement).focus();
      pressKey(from, name, { meta: true, shift: true });
      await settle();
    };
    await key(paneInput(container), "ArrowUp");
    expect(on()).toBe("cargo clippy");
    await key(document.activeElement!, "ArrowUp");
    expect(on()).toBe("cargo build");
    await key(document.activeElement!, "ArrowDown");
    expect(on()).toBe("cargo clippy");
    await clearNotices();
    await key(document.activeElement!, "ArrowDown");
    expect(on()).toBe("cargo clippy");
    expect(useWorkspace.getState().notices).toEqual(["No later bookmarked command in this pane."]);
  });
});
