/**
 * @vitest-environment jsdom
 *
 * A pane out of sight lets go of its WebGL drawing and has a right one when it comes back (#927).
 *
 * The real xterm and the real WebGL addon over a stand-in for the GPU (`gpu.harness.ts`). What
 * the pixels look like is `tests/e2e/idle-panes.e2e.ts`'s, in the real window.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { installBrowserGaps } from "../app.harness";
import { attached, contexts, drawnRows, installGpu, loseContext, refuseContexts } from "../gpu.harness";
import { chooseRenderer, forceRenderer, markRendererAttempt } from "../lib/renderer";
import { ImageAddonGate } from "../components/TerminalPane";
import { PaneDrawing, REST_AFTER_MS } from "./drawing";

const ATTEMPT = "tervin.renderer.attempt";

let term: Terminal;
let drawing: PaneDrawing;
let host: HTMLElement;
let removeGpu: () => void;

beforeAll(installBrowserGaps);

beforeEach(() => {
  localStorage.clear();
  removeGpu = installGpu();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  host = document.body.appendChild(document.createElement("div"));
  term = new Terminal({ allowProposedApi: true, cols: 40, rows: 6, scrollback: 100 });
  term.open(host);
  drawing = new PaneDrawing(term, true);
});

afterEach(() => {
  drawing.dispose();
  term.dispose();
  host.remove();
  vi.useRealTimers();
  removeGpu();
});

async function print(text: string): Promise<void> {
  const parsed = new Promise<void>((resolve) => term.write(text, resolve));
  await vi.advanceTimersByTimeAsync(50);
  await parsed;
}

const rest = () => {
  drawing.hide();
  vi.advanceTimersByTime(REST_AFTER_MS);
};
/** What a paint would show if it came straight after: no timer and no frame is let run. */
const show = (fit: () => void = () => {}) => drawing.show(fit);

describe("a pane that rests", () => {
  it("lets_go_of_its_context_after_the_delay_and_not_before", () => {
    drawing.hide();
    vi.advanceTimersByTime(REST_AFTER_MS - 1);
    expect(attached()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(attached()).toHaveLength(0);
    // The buffers are the canvas's size, and the canvas outlives the addon until it is collected.
    expect([contexts[0]!.canvas.width, contexts[0]!.canvas.height]).toEqual([0, 0]);
  });

  it("comes_back_with_what_was_printed_while_it_rested_drawn_before_a_frame_runs", async () => {
    await print("before\r\n");
    rest();
    await print("while it rested\r\n");
    show();
    expect(attached()).toHaveLength(1);
    expect(attached()[0]!.draws).toBeGreaterThan(0);
    expect(drawnRows(term)?.slice(0, 3)).toEqual(["before", "while it rested", ""]);
  });

  it("comes_back_at_the_size_the_window_was_given_and_with_the_new_font_and_theme", async () => {
    await print("text\r\n");
    rest();
    term.options.fontSize = 20;
    term.options.theme = { background: "#102030" };
    let cellsWhenFitted: number | null = null;
    show(() => {
      cellsWhenFitted = attached().length;
      term.resize(60, 9);
    });
    // Fitted with the renderer it will be drawn with, or the shell is told two sizes.
    expect(cellsWhenFitted).toBe(1);
    const { canvas } = attached()[0]!;
    expect([canvas.width, canvas.height]).toEqual([60 * 8, 9 * 15]);
    expect(drawnRows(term)).toHaveLength(9);
    expect(drawnRows(term)?.[0]).toBe("text");
  });

  it("keeps_its_screen_its_scrollback_its_selection_and_its_place_in_it", async () => {
    await print(Array.from({ length: 50 }, (_, n) => `line ${n}\r\n`).join(""));
    term.scrollToLine(10);
    term.select(0, 11, 7);
    rest();
    show();
    expect(term.buffer.active.viewportY).toBe(10);
    expect(term.getSelection()).toBe("line 11");
    expect(drawnRows(term)?.[0]).toBe("line 10");
    expect(term.buffer.active.getLine(0)?.translateToString(true)).toBe("line 0");
  });

  it("answers_a_programs_question_while_it_rests", async () => {
    const said: string[] = [];
    term.onData((data) => said.push(data));
    rest();
    await print("\x1b[6n");
    expect(said).toEqual(["\x1b[1;1R"]);
  });

  it("keeps_the_full_screen_program_it_was_showing", async () => {
    await print("\x1b[?1049h\x1b[Hfull screen");
    rest();
    show();
    expect(term.buffer.active.type).toBe("alternate");
    expect(drawnRows(term)?.[0]).toBe("full screen");
  });

  it("draws_the_inline_images_it_held_and_one_that_came_while_it_rested", async () => {
    vi.useRealTimers();
    const sixel = '\x1bPq"1;1;8;6#0;2;100;0;0#0!8~\x1b\\';
    // The addon compiles its decoder after it is loaded and drops what comes before that, which on
    // a busy machine was the pane's first image.
    const compile = WebAssembly.instantiate as (...args: unknown[]) => Promise<unknown>;
    const slow = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return compile(...args);
    }) as typeof WebAssembly.instantiate);
    const gate = new ImageAddonGate(term, true);
    const written = () => new Promise<void>((resolve) => gate.writeAfter("", resolve));
    gate.write(new TextEncoder().encode(`${sixel}\r\n`));
    await vi.waitFor(() => expect(gate.state).toBe("attached"));
    expect(slow).toHaveBeenCalled();
    slow.mockRestore();
    await written();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    rest();
    vi.useRealTimers();
    gate.write(new TextEncoder().encode(`${sixel}\r\n`));
    await written();
    show();
    const images = (
      term as unknown as { _addonManager: { _addons: { instance: { storageUsage?: number } }[] } }
    )._addonManager._addons.find((a) => a.instance.storageUsage !== undefined)!.instance;
    // Both, at 8 by 6 pixels of 4 bytes, in the megabytes the addon counts in.
    expect(images.storageUsage).toBeCloseTo((2 * 8 * 6 * 4) / 1_000_000, 6);
    expect(host.querySelectorAll(".xterm-image-layer")).toHaveLength(1);
    gate.dispose();
  });
});

describe("a pane that is seen again soon", () => {
  it("keeps_the_context_it_had_and_starts_the_delay_over", () => {
    for (let i = 0; i < 5; i++) {
      drawing.hide();
      vi.advanceTimersByTime(REST_AFTER_MS - 1);
      show();
    }
    expect(contexts).toHaveLength(1);
    expect(attached()).toHaveLength(1);
  });

  it("does_not_give_up_the_context_it_was_just_given", () => {
    rest();
    show();
    drawing.hide();
    vi.advanceTimersByTime(REST_AFTER_MS / 2);
    show();
    vi.advanceTimersByTime(REST_AFTER_MS * 2);
    expect(contexts).toHaveLength(2);
    expect(attached()).toHaveLength(1);
  });

  it("goes_on_believing_it_is_hidden_until_the_browser_says_otherwise", () => {
    // Shown and hidden again within one frame: the observer sees no change and reports none, so
    // a pane left believing it was visible would draw unseen for good.
    const render = (term as unknown as { _core: { _renderService: { _isPaused: boolean } } })._core._renderService;
    rest();
    render._isPaused = true;
    show();
    expect(render._isPaused).toBe(true);
  });
});

describe("the crash record", () => {
  it("resting_and_coming_back_leave_no_crash_for_the_next_launch_to_read", () => {
    rest();
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
    show();
    vi.advanceTimersByTime(100);
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("the_attempt_is_on_record_before_the_context_is_asked_for_and_until_a_frame_has_painted", () => {
    rest();
    let whenAsked: string | null = null;
    const ask = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: [string]) {
      if (args[0] === "webgl2") whenAsked ??= localStorage.getItem(ATTEMPT);
      return (ask as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof ask;
    show();
    HTMLCanvasElement.prototype.getContext = ask;
    expect(whenAsked).toMatch(/ webgl$/);
    vi.advanceTimersToNextFrame();
    expect(localStorage.getItem(ATTEMPT)).toMatch(/ webgl$/);
    vi.advanceTimersToNextFrame();
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
  });

  it("a_run_that_dies_making_the_new_context_steps_the_next_launch_down_to_dom", () => {
    rest();
    show();
    // The process is gone here, with no frame painted. The next one has another run id.
    const [, mode] = localStorage.getItem(ATTEMPT)!.split(" ");
    localStorage.setItem(ATTEMPT, `another-run ${mode}`);
    expect(chooseRenderer().mode).toBe("dom");
  });
});

describe("a pane without WebGL", () => {
  it("a_context_webkit_took_is_asked_for_once_each_time_the_pane_is_shown", () => {
    loseContext(contexts[0]!);
    vi.advanceTimersByTime(REST_AFTER_MS);
    // On screen it stays on the slower renderer, or two panes could take from each other for ever.
    expect(contexts).toHaveLength(1);
    expect(drawing.renderer).toBe("dom");
    drawing.hide();
    show();
    expect(contexts).toHaveLength(2);
    expect(drawing.renderer).toBe("webgl");
    loseContext(contexts[1]!);
    vi.advanceTimersByTime(REST_AFTER_MS);
    expect(contexts).toHaveLength(2);
  });

  it("a_context_taken_a_moment_ago_is_replaced_and_not_shown_blank", () => {
    drawing.hide();
    loseContext(contexts[0]!);
    show();
    expect(attached()).toHaveLength(1);
    expect(attached()[0]).not.toBe(contexts[0]);
  });

  it("is_not_reported_as_fallen_back_while_it_is_out_of_sight", () => {
    rest();
    expect(drawing.renderer).toBe("webgl");
    show();
    drawing.hide();
    loseContext(contexts[1]!);
    vi.advanceTimersByTime(5_000);
    expect(drawing.renderer).toBe("webgl");
  });

  it("dom_pinned_while_it_rested_is_what_it_comes_back_with", async () => {
    await print("text\r\n");
    rest();
    forceRenderer("dom");
    show();
    expect(contexts).toHaveLength(1);
    expect(drawing.renderer).toBe("dom");
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
    expect(host.querySelector(".xterm-rows")?.textContent).toContain("text");
  });

  it("one_opened_with_dom_never_asks_for_webgl", () => {
    const other = document.body.appendChild(document.createElement("div"));
    const plain = new Terminal({ allowProposedApi: true });
    plain.open(other);
    const dom = new PaneDrawing(plain, false);
    dom.hide();
    vi.advanceTimersByTime(REST_AFTER_MS);
    dom.show(() => {});
    expect(contexts).toHaveLength(1);
    expect(dom.renderer).toBe("dom");
    plain.dispose();
    other.remove();
  });

  it("a_driver_that_refuses_the_new_context_leaves_text_on_screen_and_is_not_asked_again", async () => {
    await print("text\r\n");
    rest();
    refuseContexts(true);
    show();
    expect(drawing.renderer).toBe("dom");
    expect(host.querySelector(".xterm-rows")?.textContent).toContain("text");
    refuseContexts(false);
    drawing.hide();
    show();
    expect(contexts).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
  });
});

it("a_pane_closed_while_its_delay_runs_leaves_no_timer", () => {
  markRendererAttempt("webgl");
  drawing.hide();
  const waiting = vi.getTimerCount();
  drawing.dispose();
  expect(vi.getTimerCount()).toBe(waiting - 1);
});
