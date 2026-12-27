/**
 * @vitest-environment jsdom
 *
 * The terminal's weight, spacing, contrast and margin (#977), read off the real xterm a pane
 * built. What they look like is a drawn frame's question, which jsdom cannot answer.
 */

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
    // Its own mount: jsdom refuses the margin's `calc()`, so going back to it cannot be read there.
    await set({ fullScreenPadding: false });
    const { view } = await open();
    const box = view.container.querySelector<HTMLElement>(".xterm")!.parentElement!.parentElement!;
    expect(box.style.padding).not.toBe("0px");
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
