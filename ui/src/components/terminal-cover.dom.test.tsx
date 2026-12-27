/**
 * @vitest-environment jsdom
 *
 * Covered keys and passwords in a mounted pane (#981). Real except the Tauri boundary, as in
 * `terminal-colours.dom.test.tsx`: the bytes go through xterm's own parser, and the covers are
 * read back off the elements over its grid. The keys are made up and put together here.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import * as clipboard from "../lib/clipboard";
import { SHOWN_MS } from "../lib/cover";
import { t } from "../lib/strings";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { CopyCovered } from "../design/tervin/CopyCovered";
import { TerminalPane, paneObservability, selectAllInPane, showCovered } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";
import { CoverWorker } from "../terminal/coverworker.harness";

const PANE = "pane_cover";
const KEY = "gh" + "p_" + "aB3dE5gH7jK9mN2p".repeat(3);
const OTHER = "gh" + "p_" + "zY8xW6vU4tS2rQ1p".repeat(3);

let feed: ((bytes: Uint8Array) => void) | null = null;
let wrote: string[] = [];

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.Worker = CoverWorker;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
});

const appearance = (over: Partial<typeof DEFAULT_APPEARANCE>) =>
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: true, ...over } });

beforeEach(() => {
  feed = null;
  wrote = [];
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const name of ["ptyWrite", "ptyResize", "ptyClose", "uiLog"] as const) {
    vi.spyOn(api, name).mockResolvedValue(undefined);
  }
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(clipboard, "writeClipboard").mockImplementation(async (text) => (wrote.push(text), true));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: "backend_cover",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  useWorkspace.setState({
    notices: [],
    pendingCopy: null,
    panes: {
      [PANE]: { id: PANE, title: "Shell", cwd: "/fixture", threadId: null, exited: false, exitCode: null, bell: false },
    },
  });
  appearance({});
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  await Promise.all(CoverWorker.threads.splice(0).map((thread) => thread.terminate()));
});

const output = (text: string) => feed!(new TextEncoder().encode(text));

async function openPane() {
  const view = render(
    <>
      <TerminalPane paneId={PANE} active onFocus={() => {}} />
      <CopyCovered />
    </>,
  );
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return view.container;
}

const covers = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>(".xterm-screen .secret-cover")];
/** Each cover as `row:column:width`, in cells of the 80 × 24 grid. */
const places = (box: HTMLElement) =>
  covers(box).map((el) => {
    const cells = (value: string, of: number) => Math.round((parseFloat(value) / 100) * of);
    return `${cells(el.style.top, 24)}:${cells(el.style.left, 80)}:${cells(el.style.width, 80)}`;
  });
const seen = (box: HTMLElement, ...at: string[]) => waitFor(() => expect(places(box)).toEqual(at));

describe("what is covered in the terminal", () => {
  it("is_off_until_it_is_asked_for", async () => {
    expect(DEFAULT_APPEARANCE.hideSecrets).toBe(false);
    appearance({ hideSecrets: false });
    const box = await openPane();
    output(`a ${KEY}\r\n`);
    await waitFor(() => expect(box.querySelector(".xterm-rows")!.textContent).toContain(KEY));
    expect(covers(box)).toEqual([]);
    act(() => appearance({}));
    await seen(box, `0:2:${KEY.length}`);
    act(() => appearance({ hideSecrets: false }));
    await seen(box);
  });

  it("a_key_over_a_wrapped_line_is_covered_on_both_rows", async () => {
    const box = await openPane();
    output("x".repeat(59) + " " + KEY + " end\r\n");
    await seen(box, "0:60:20", `1:0:${KEY.length - 20}`);
  });

  it("a_key_the_program_writes_again_in_place_is_covered_again", async () => {
    const box = await openPane();
    output(`one ${KEY}`);
    await seen(box, `0:4:${KEY.length}`);
    fireEvent.click(covers(box)[0]!);
    await seen(box);
    // Another in the same cells, and then the same one further along.
    output(`\r\x1b[Kone ${OTHER}`);
    await seen(box, `0:4:${KEY.length}`);
    output(`\r\x1b[Kthree ${KEY}`);
    await seen(box, `0:6:${KEY.length}`);
  });

  it("a_wide_character_before_a_key_does_not_move_its_cover", async () => {
    const box = await openPane();
    output(`日本 ${KEY}\r\n`);
    await seen(box, `0:5:${KEY.length}`);
  });

  it("a_full_screen_program_is_covered_too", async () => {
    const box = await openPane();
    output(`\x1b[?1049h\x1b[H\x1b[2J\x1b[5;3H${KEY}`);
    await seen(box, `4:2:${KEY.length}`);
    fireEvent.click(covers(box)[0]!);
    await seen(box);
    output("\x1b[?1049l");
    await seen(box);
  });
});

describe("showing one", () => {
  it("a_press_shows_that_one_for_ten_seconds_and_no_other", async () => {
    const box = await openPane();
    output(`a ${KEY}\r\nb ${OTHER}\r\n`);
    await seen(box, `0:2:${KEY.length}`, `1:2:${KEY.length}`);
    vi.useFakeTimers();
    fireEvent.click(covers(box)[0]!);
    expect(places(box)).toEqual([`1:2:${KEY.length}`]);
    vi.advanceTimersByTime(SHOWN_MS - 1);
    expect(places(box)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(places(box)).toHaveLength(2);
  });

  it("the_action_shows_them_from_the_bottom_up_and_says_when_there_is_none", async () => {
    const box = await openPane();
    showCovered(PANE);
    expect(useWorkspace.getState().notices).toContain(t("cover.none"));
    output(`a ${KEY}\r\nb ${OTHER}\r\n`);
    await seen(box, `0:2:${KEY.length}`, `1:2:${KEY.length}`);
    showCovered(PANE);
    expect(places(box)).toEqual([`0:2:${KEY.length}`]);
    showCovered(PANE);
    expect(places(box)).toEqual([`1:2:${KEY.length}`]);
  });
});

describe("copying one", () => {
  const press = () => {
    const event = new Event("copy", { bubbles: true, cancelable: true });
    document.querySelector(".xterm-helper-textarea")!.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it("a_copy_of_a_covered_key_is_asked_about_and_a_no_copies_nothing", async () => {
    const box = await openPane();
    output(`a ${KEY}\r\n`);
    await seen(box, `0:2:${KEY.length}`);
    selectAllInPane(PANE);
    let handled = false;
    act(() => void (handled = press()));
    expect(handled).toBe(true);
    const dialog = await waitFor(() => document.querySelector('[data-testid="copy-covered"]')!);
    expect(dialog.textContent).toContain(t("cover.copy.title"));
    expect(dialog.textContent).not.toContain(KEY);
    fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === t("cover.copy.no"))!);
    await act(async () => {});
    expect(wrote).toEqual([]);
    expect(useWorkspace.getState().pendingCopy).toBeNull();

    act(() => void press());
    act(() => useWorkspace.getState().pendingCopy!(true));
    await waitFor(() => expect(wrote.join()).toContain(KEY));
  });

  it("a_copy_with_nothing_covered_in_it_is_not_asked_about", async () => {
    await openPane();
    output("nothing here\r\n");
    await waitFor(() => expect(document.querySelector(".xterm-rows")!.textContent).toContain("nothing"));
    selectAllInPane(PANE);
    press();
    expect(useWorkspace.getState().pendingCopy).toBeNull();
  });
});

describe("what a screen reader is given", () => {
  it("neither_the_rows_nor_the_live_region_holds_a_covered_key", async () => {
    appearance({ screenReaderMode: true });
    const box = await openPane();
    const read = () => box.querySelector(".xterm-accessibility")!.textContent!;
    output(`token ${KEY.slice(0, 9)}`);
    await waitFor(() => expect(read()).toContain("token"));
    output(`${KEY.slice(9)} after\r\n`);
    await waitFor(() => expect(read()).toContain("after"));
    await seen(box, `0:6:${KEY.length}`);
    expect(read()).toContain(t("cover.spoken"));
    expect(read()).not.toContain(KEY.slice(0, 20));
    expect(read()).not.toContain(KEY.slice(9));
  });

  it("switching_it_on_later_does_not_read_out_what_was_there", async () => {
    const box = await openPane();
    output(`token ${KEY}\r\n`);
    await seen(box, `0:6:${KEY.length}`);
    act(() => appearance({ screenReaderMode: true }));
    await waitFor(() => expect(box.querySelector(".xterm-accessibility")!.textContent).toContain("token"));
    expect(box.querySelector(".xterm-accessibility")!.textContent).not.toContain(KEY);
  });
});

describe("a person's own pattern", () => {
  it("covers_what_it_matches_once_its_thread_has_answered", async () => {
    appearance({ hideSecretPatterns: ["corp-\\d+"] });
    const box = await openPane();
    output("id corp-12345 ok\r\n");
    await seen(box, "0:3:10");
  });

  it("one_that_never_ends_is_stopped_and_said_and_the_known_shapes_stay_covered", async () => {
    appearance({ hideSecretPatterns: ["(a+)+$"] });
    const box = await openPane();
    const before = CoverWorker.ended;
    output(`${"a".repeat(60)}!\r\nb ${KEY}\r\n`);
    await seen(box, `1:2:${KEY.length}`);
    await waitFor(
      () => expect(useWorkspace.getState().notices).toContain(t("cover.pattern.stopped", { pattern: "(a+)+$" })),
      { timeout: 6_000 },
    );
    expect(CoverWorker.ended).toBeGreaterThan(before);
    await seen(box, `1:2:${KEY.length}`);
  }, 15_000);
});
