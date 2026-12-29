/**
 * @vitest-environment jsdom
 *
 * The mouse in a pane (#978), on a real xterm fed through the PTY callback: a paste click, a
 * rectangle, a selection copied with its broken lines joined, and the mouse kept from a program.
 *
 * jsdom lays nothing out, so xterm's own measuring element is given a cell of 8 by 18 and the
 * screen a rectangle to match. Everything after that is xterm's arithmetic.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { installBrowserGaps } from "../app.harness";
import * as api from "../lib/api";
import * as clipboard from "../lib/clipboard";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import {
  TerminalPane,
  copyJoined,
  paneObservability,
  selectAllInPane,
  selectionInPane,
  serialisePane,
  togglePaneMouse,
} from "./TerminalPane";

const PANE = "pane_mouse";
const W = 8;
const H = 18;
let feed: ((bytes: Uint8Array) => void) | null = null;
const readText = vi.fn<() => Promise<string>>();
const sent = () => vi.mocked(api.ptyWrite).mock.calls.map((c) => new TextDecoder().decode(new Uint8Array(c[1]))).join("");
const notices = () => useWorkspace.getState().notices.join("\n");

beforeAll(() => {
  installBrowserGaps();
  for (const [name, size] of [["offsetWidth", W * 32], ["offsetHeight", H]] as const) {
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("xterm-char-measure-element") ? size : 0;
      },
    });
  }
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText } });
});

beforeEach(() => {
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockReset().mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_mouse",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  readText.mockReset().mockResolvedValue("echo hi");
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, lineHeight: 1 },
    notices: [],
    panes: {
      [PANE]: { id: PANE, title: "Shell", cwd: "/f", threadId: null, exited: false, exitCode: null, bell: false },
    },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const print = (text: string) => feed!(new TextEncoder().encode(text));

async function open(text = "ready", shown = text) {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  print(text);
  await waitFor(() => expect(serialisePane(PANE)).toContain(shown));
  const screen = view.container.querySelector<HTMLElement>(".xterm-screen")!;
  screen.getBoundingClientRect = () => new DOMRect(0, 0, 80 * W, 24 * H);
  return { screen, surface: view.container.querySelector<HTMLElement>(".terminal-surface")! };
}

const cell = (column: number, row: number) => ({ clientX: (column + 0.25) * W, clientY: (row + 0.5) * H });
const set = (patch: Partial<typeof DEFAULT_APPEARANCE>) =>
  act(async () => useWorkspace.getState().setAppearance(patch));
const menu = () => document.querySelector('[role="menu"]');

describe("a paste click", () => {
  it("is_off_until_asked_for", async () => {
    const { surface } = await open();
    fireEvent.mouseDown(surface, { button: 1 });
    fireEvent.contextMenu(surface, { button: 2 });
    expect(readText).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it("pastes_with_the_chosen_button_and_leaves_control_click_the_menu", async () => {
    await set({ pasteOnClick: "middle" });
    const { surface } = await open();
    fireEvent.mouseDown(surface, { button: 1 });
    await waitFor(() => expect(sent()).toBe("echo hi"));

    await set({ pasteOnClick: "right" });
    fireEvent.contextMenu(surface, { button: 2 });
    await waitFor(() => expect(sent()).toBe("echo hiecho hi"));
    expect(menu()).toBeNull();
    fireEvent.contextMenu(surface, { button: 0, ctrlKey: true });
    expect(menu()).not.toBeNull();
    expect(readText).toHaveBeenCalledTimes(2);
  });

  it("asks_about_several_lines_before_any_of_them_is_sent", async () => {
    await set({ pasteOnClick: "right" });
    readText.mockResolvedValue("one\ntwo\n");
    const { surface } = await open();
    fireEvent.contextMenu(surface, { button: 2 });
    await waitFor(() => expect(document.querySelector('[aria-label="Confirm paste"]')).not.toBeNull());
    expect(sent()).toBe("");
  });

  it("belongs_to_a_program_that_has_the_mouse", async () => {
    await set({ pasteOnClick: "right" });
    const { surface, screen } = await open();
    print("\x1b[?1000h");
    await waitFor(() => expect(screen.closest(".xterm")!.classList).toContain("enable-mouse-events"));
    fireEvent.contextMenu(surface, { button: 2 });
    expect(readText).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it("says_so_when_the_clipboard_cannot_be_read", async () => {
    await set({ pasteOnClick: "right" });
    readText.mockRejectedValue(new Error("denied"));
    const { surface } = await open();
    fireEvent.contextMenu(surface, { button: 2 });
    await waitFor(() => expect(notices()).toContain("could not be read"));
  });
});

describe("an Option drag", () => {
  const drag = (screen: HTMLElement, to: [number, number]) => {
    fireEvent.mouseDown(screen, { altKey: true, button: 0, buttons: 1, detail: 1, ...cell(2, 0) });
    fireEvent.mouseMove(screen, { altKey: true, buttons: 1, ...cell(...to) });
    fireEvent.mouseUp(screen, { altKey: true, button: 0, ...cell(...to) });
  };

  it("selects_a_rectangle", async () => {
    const { screen } = await open("abcdefgh\r\nijklmnop\r\nqrstuvwx", "qrstuvwx");
    drag(screen, [5, 2]);
    expect(selectionInPane(PANE)).toBe("cde\nklm\nstu");
    // A rectangle's rows were never one line, and the shell heard none of it.
    copyJoined(PANE);
    expect(notices()).toContain("no selected line was broken");
    expect(sent()).toBe("");
  });

  it("is_still_a_widened_click_when_the_pointer_stays_where_it_was", async () => {
    const { screen } = await open("abcdefgh\r\nijklmnop", "ijklmnop");
    drag(screen, [2, 0]);
    expect(selectionInPane(PANE)).toBe("abcdefgh");
    expect(sent()).toBe("");
  });
});

it("a_selection_is_copied_with_the_lines_a_program_broke_at_the_edge_joined", async () => {
  const write = vi.spyOn(clipboard, "writeClipboard").mockResolvedValue(true);
  const long = "x".repeat(79) + "/";
  const { surface } = await open(`${long}\r\ntail\r\nother`, "other");
  fireEvent.contextMenu(surface, { button: 2 });
  expect(menu()!.textContent).not.toContain("with lines joined");
  selectAllInPane(PANE);
  fireEvent.contextMenu(surface, { button: 2 });
  const row = [...menu()!.querySelectorAll("button")].find((b) => b.textContent!.includes("with lines joined"))!;
  fireEvent.click(row);
  expect(write).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${long}tail\nother`)));
  await waitFor(() => expect(notices()).toContain("1 line break"));
  // What Command-C copies is as it was.
  expect(selectionInPane(PANE)).toContain(`${long}\ntail`);
});

it("a_program_asking_for_the_mouse_gets_none_while_it_is_kept_and_has_it_when_given_back", async () => {
  const { screen } = await open("abc");
  const press = () => fireEvent.mouseDown(screen, { button: 0, buttons: 1, detail: 1, ...cell(1, 0) });
  const has = () => screen.closest(".xterm")!.classList.contains("enable-mouse-events");
  print("\x1b[?1000;1006h");
  await waitFor(() => expect(has()).toBe(true));
  press();
  expect(sent()).toBe("\x1b[<0;2;1M");

  togglePaneMouse(PANE);
  expect(notices()).toContain("no longer get the mouse");
  // Asked for again while it is kept, as a program that starts now would.
  print("\x1b[?1002hagain");
  await waitFor(() => expect(serialisePane(PANE)).toContain("again"));
  expect(has()).toBe(false);
  vi.mocked(api.ptyWrite).mockClear();
  press();
  expect(sent()).toBe("");

  togglePaneMouse(PANE);
  expect(has()).toBe(true);
  press();
  expect(sent()).toBe("\x1b[<0;2;1M");

  // One that let go of it while it was kept is not given it back.
  togglePaneMouse(PANE);
  print("\x1b[?1002lgone");
  await waitFor(() => expect(serialisePane(PANE)).toContain("gone"));
  togglePaneMouse(PANE);
  expect(has()).toBe(false);
});
