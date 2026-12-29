/**
 * @vitest-environment jsdom
 *
 * The terminal's weight, spacing, contrast and margin (#977), read off the real xterm a pane
 * built. What they look like is a drawn frame's question, which jsdom cannot answer.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type { Terminal } from "@xterm/xterm";
import { installBrowserGaps } from "../app.harness";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability } from "./TerminalPane";

const terms = vi.hoisted(() => [] as unknown[]);
vi.mock("@xterm/xterm", async (original) => {
  const real = await original<typeof import("@xterm/xterm")>();
  return {
    ...real,
    Terminal: class extends real.Terminal {
      constructor(options?: ConstructorParameters<typeof real.Terminal>[0]) {
        super(options);
        terms.push(this);
      }
    },
  };
});

const PANE = "pane_look";
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(installBrowserGaps);

beforeEach(() => {
  terms.length = 0;
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_look",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: {
      [PANE]: { id: PANE, title: "Shell", cwd: "/f", threadId: null, exited: false, exitCode: null, bell: false },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

async function open() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return { view, term: terms[0] as Terminal };
}

const set = (patch: Partial<typeof DEFAULT_APPEARANCE>) =>
  act(async () => useWorkspace.getState().setAppearance(patch));

describe("the terminal's look", () => {
  it("draws_as_xterm_does_until_a_setting_is_changed", async () => {
    const { term } = await open();
    expect(term.options.fontWeight).toBe(400);
    expect(term.options.fontWeightBold).toBe(700);
    expect(term.options.letterSpacing).toBe(0);
    expect(term.options.minimumContrastRatio).toBe(1);
  });

  it("changes_an_open_pane_in_place", async () => {
    const { term } = await open();
    await set({ fontWeight: 300, fontWeightBold: 600, letterSpacing: 2, minimumContrast: 4.5 });
    expect(term.options.fontWeight).toBe(300);
    expect(term.options.fontWeightBold).toBe(600);
    expect(term.options.letterSpacing).toBe(2);
    expect(term.options.minimumContrastRatio).toBe(4.5);
    expect(terms).toHaveLength(1);
  });

  it("gives_a_full_screen_program_the_whole_pane_only_when_asked", async () => {
    const { view } = await open();
    const box = () => view.container.querySelector<HTMLElement>(".xterm")!.parentElement!.parentElement!;
    const well = () => view.container.querySelector("[data-alt-screen]");
    expect(box().style.padding).not.toBe("0px");
    feed!(new TextEncoder().encode("\x1b[?1049h"));
    await waitFor(() => expect(well()).not.toBeNull());
    expect(box().style.padding).not.toBe("0px");
    await set({ fullScreenPadding: false });
    expect(box().style.padding).toBe("0px");
  });

  it("keeps_the_margin_at_a_prompt_with_the_setting_off", async () => {
    await set({ fullScreenPadding: false });
    const { view } = await open();
    const box = view.container.querySelector<HTMLElement>(".xterm")!.parentElement!.parentElement!;
    expect(box.style.padding).toBe("14px 16px 16px 19px");
  });

  it("the_space_around_the_text_is_what_it_was_until_it_is_changed_and_then_the_cards_follow", async () => {
    const { view } = await open();
    const box = view.container.querySelector<HTMLElement>(".xterm")!.parentElement!.parentElement!;
    expect(box.style.padding).toBe("14px 16px 16px 19px");
    await set({ terminalPaddingX: 30, terminalPaddingY: 0 });
    expect(box.style.padding).toBe("0px 30px 2px 33px");
    // The cards are inside the same box and `cards.css` places them by these, 6px of text right
    // of the grid's: 12 of padding and 1 of border, less the 7 the column starts left of it.
    expect(box.querySelector(".history-column")).not.toBeNull();
    expect(box.style.getPropertyValue("--pane-space-x")).toBe("30px");
    expect(box.style.getPropertyValue("--pane-space-y")).toBe("0px");
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../design/tervin/cards.css"), "utf8");
    const column = /\n {2}\.history-column \{([^}]*)\}/.exec(css)![1]!;
    expect(column).toContain("top: var(--pane-space-y);");
    expect(column).toContain("left: max(0px, var(--pane-space-x) - 4px);");
    expect(column).toContain("right: max(0px, var(--pane-space-x) - 4px);");
  });

  it("the_program_is_told_the_columns_and_rows_the_space_leaves", async () => {
    // jsdom lays nothing out, so the pane is given a size and the grid's host what the padding
    // leaves of it, and the observer's callback is fired where a browser would. The fit is real.
    const observers: { run: () => void; on: Set<Element> }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        on = new Set<Element>();
        constructor(public run: () => void) {
          observers.push(this);
        }
        observe(el: Element) {
          this.on.add(el);
        }
        unobserve(el: Element) {
          this.on.delete(el);
        }
        disconnect() {
          this.on.clear();
        }
      },
    );
    const { view, term } = await open();
    const host = view.container.querySelector<HTMLElement>(".xterm")!.parentElement!;
    const left = () => {
      const [top, right, bottom, start] = host.parentElement!.style.padding.split(" ").map(parseFloat) as number[];
      return { width: 1000 - right! - start!, height: 600 - top! - bottom! };
    };
    Object.defineProperty(host, "clientWidth", { get: () => left().width });
    Object.defineProperty(host, "clientHeight", { get: () => left().height });
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      if (el === host)
        return { getPropertyValue: (name: string) => `${left()[name as "width" | "height"]}px` } as CSSStyleDeclaration;
      if (el === term.element) return { getPropertyValue: () => "0px" } as unknown as CSSStyleDeclaration;
      return real(el, pseudo);
    });
    const render = (term as unknown as { _core: { _renderService: { dimensions: unknown } } })._core._renderService;
    const drawn = render.dimensions as { css: { cell: object } };
    vi.spyOn(render, "dimensions", "get").mockReturnValue({
      ...drawn,
      css: { ...drawn.css, cell: { width: 10, height: 20 } },
    });
    const laidOut = () => act(async () => observers.filter((o) => o.on.has(host)).forEach((o) => o.run()));

    await laidOut();
    // 1000 less 35 of space and the 14 of the scrollbar; 600 less 30.
    expect([term.cols, term.rows]).toEqual([95, 28]);
    await set({ terminalPaddingX: 40, terminalPaddingY: 40 });
    await laidOut();
    expect([term.cols, term.rows]).toEqual([90, 25]);
    await waitFor(() => expect(vi.mocked(api.ptyResize).mock.lastCall?.slice(1, 3)).toEqual([90, 25]));
  });

  it("sets_the_finished_commands_as_the_grid_is_set", async () => {
    const { view } = await open();
    const column = () => view.container.querySelector<HTMLElement>(".history-column")!;
    expect(column().dataset.compact).toBeUndefined();
    await set({ compactCommands: true, fontWeight: 500, fontWeightBold: 800, letterSpacing: 2 });
    expect(column().dataset.compact).toBe("true");
    const style = column().parentElement!.style;
    expect(style.getPropertyValue("--terminal-weight")).toBe("500");
    expect(style.getPropertyValue("--terminal-bold")).toBe("800");
    expect(style.getPropertyValue("--terminal-spacing")).toBe("2px");
  });
});
