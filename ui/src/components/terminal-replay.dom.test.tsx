/**
 * @vitest-environment jsdom
 *
 * What a reattached pane holds, against what it would hold had the window never left.
 *
 * The daemon rebuilds a pane with one terminal, libghostty, and the window draws it with
 * another. `crates/terminal-core/src/daemon/screen/tests.rs` compares the first with itself;
 * this compares the two. One xterm is given everything a pane wrote. The real pane is given
 * the replay the daemon makes of it, through the real attach path, and then both are given
 * what the pane writes next.
 *
 * The replays are recorded: libghostty is not in this process. A test beside the recorder
 * fails when the daemon would send something else.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import { attachGraphemes } from "../lib/graphemes";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane } from "./TerminalPane";
import replays from "./__fixtures__/reattach-replays.json";

interface Recorded {
  name: string;
  size: [number, number];
  /** Whether the pane was opened with mode 2027 on. */
  graphemes: boolean;
  /** Everything the pane had written at the attach. */
  before: string;
  /** What the daemon sends in its place. */
  replay: string;
  alternate: boolean;
  /** What a window attached then is sent next. */
  next: string;
  /** What a window that never left is sent next. */
  live: string;
}

const recorded = replays as unknown as Recorded[];

const PANE = "pane_replayed";
let pane: Terminal;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  window.localStorage.setItem("tervin.renderer.force", "dom");
  const open = Terminal.prototype.open;
  vi.spyOn(Terminal.prototype, "open").mockImplementation(function (this: Terminal, host) {
    pane = this;
    open.call(this, host);
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const parsed = (term: Terminal) => new Promise<void>((done) => term.write("", done));

/** Everything xterm holds that a person could tell from something else: history included. */
function held(term: Terminal) {
  const screen = (buffer: typeof term.buffer.normal) => ({
    cursor: [buffer.cursorX, buffer.cursorY],
    above: buffer.baseY,
    lines: Array.from({ length: buffer.length }, (_, y) => {
      const line = buffer.getLine(y)!;
      const cells = Array.from({ length: term.cols }, (_, x) => {
        const cell = line.getCell(x)!;
        return [
          // A cell nobody wrote and a space are drawn alike.
          cell.getChars() || " ",
          cell.getWidth(),
          // By number: xterm draws colour 4 alike whichever sequence named it.
          cell.isFgDefault() ? "" : `${cell.isFgRGB()}:${cell.getFgColor()}`,
          cell.isBgDefault() ? "" : `${cell.isBgRGB()}:${cell.getBgColor()}`,
          cell.isBold(),
          cell.isDim(),
          cell.isItalic(),
          cell.isUnderline(),
          cell.isInverse(),
        ].join();
      });
      return { wrapped: line.isWrapped, cells };
    }),
  });
  return {
    type: term.buffer.active.type,
    normal: screen(term.buffer.normal),
    alternate: term.buffer.active.type === "alternate" ? screen(term.buffer.alternate) : null,
    modes: term.modes,
  };
}

it.each(recorded)("holds_what_a_window_that_never_left_holds: $name", async (was) => {
  const writes: string[] = [];
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_pane, data) => {
    writes.push(new TextDecoder().decode(data));
  });
  let send: (text: string) => void = () => {};
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, size, onOutput, onReplayed) => {
    expect([size.cols, size.rows]).toEqual(was.size);
    send = (text) => onOutput(new TextEncoder().encode(text));
    send(was.replay);
    onReplayed({
      kind: "replayed",
      pane_id: paneId,
      bytes: was.replay.length,
      missing: null,
      alternate_screen: was.alternate,
      size: was.size,
    });
    return { pane_id: paneId, alive: true, secure_input: false };
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
        attachId: "session",
      },
    },
  });
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() =>
    expect(useWorkspace.getState().notices.join()).toContain("A pane was reattached"),
  );

  const stayed = new Terminal({
    cols: was.size[0],
    rows: was.size[1],
    scrollback: pane.options.scrollback,
    allowProposedApi: true,
  });
  attachGraphemes(stayed).begin(was.graphemes);
  stayed.write(was.before);
  await parsed(stayed);
  expect(held(pane)).toEqual(held(stayed));

  send(was.next);
  stayed.write(was.live);
  await Promise.all([parsed(pane), parsed(stayed)]);
  expect(held(pane)).toEqual(held(stayed));
  expect(writes).toEqual([]);
  stayed.dispose();
});

it("a_pane_is_opened_as_the_setting_says_and_keeps_its_widths_when_the_setting_changes", async () => {
  const asked: api.SpawnRequest[] = [];
  let send: (text: string) => void = () => {};
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request, onOutput) => {
    asked.push(request);
    send = (text) => onOutput(new TextEncoder().encode(text));
    return { pane_id: "session", shell: null, integration_installed: false, integration_note: null };
  });
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, graphemes: true }, notices: [], panes: {} });
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]!.graphemes).toBe(true);

  // The host opens the session with the mode; until it does, nothing here has turned it on.
  send("\x1b[?2027h\x1b[2J\x1b[H👩‍💻");
  await parsed(pane);
  expect(pane.buffer.active.cursorX).toBe(2);
  useWorkspace.getState().setAppearance({ graphemes: false });
  send("\r👩‍💻");
  await parsed(pane);
  expect(pane.buffer.active.cursorX).toBe(2);
});
