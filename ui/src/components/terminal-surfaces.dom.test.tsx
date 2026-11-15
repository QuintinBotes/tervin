/**
 * @vitest-environment jsdom
 *
 * The terminal's own surfaces, mounted, with the shipped stylesheet in the document.
 *
 * `design/terminal-surfaces.test.ts` reads `base.css` and the sources as text and does
 * the arithmetic: it says the Block row's inset matches the panel header's, that the
 * detail indent is the sum it claims to be, and that no call site paints a bar itself.
 * That is the guard against the next drift being written, and it cannot see the one
 * thing that matters at run time — which declaration *wins*. An element that wears
 * `.pane-bar` and then beats it with an inline `background` passes every text scan and
 * draws the old colour.
 *
 * So this file mounts the real components, applies each chrome exactly as `App` does,
 * and reads the properties back through the cascade. Three claims, and they fail
 * differently:
 *
 *  - the pane publishes its own terminal face to the bars drawn on its grid, which is
 *    the capability spec 20.10.2 added rather than restyled;
 *  - the two bars framing a pane resolve to one colour, and the pair they replaced
 *    resolves to two under *both* chromes — the second half measured out of the chrome
 *    tables, so the defect is demonstrated rather than asserted;
 *  - a mark on the well's edge reaches `.well-mark` for its height, inset and face.
 *
 * **What this cannot say.** jsdom lays nothing out and expands no `var()`, so the
 * computed values are the unexpanded declarations and "the bar is 22 pixels tall on
 * screen" is a screenshot's job. What is proved is that the rule reached the element,
 * which is what seven inline copies had made unknowable.
 *
 * One shorthand is deliberately not read here, and it is the same jsdom mechanic
 * `overlays.dom.test.tsx` records for `border`. `padding: 0 var(--sp-3)` is a shorthand
 * jsdom tries to expand: it takes the `0`, cannot resolve the `var()`, and reports the
 * whole property as `0` — a value that looks like a measurement and is the parser giving
 * up. The insets are asserted against the stylesheet in `design/terminal-surfaces.test.ts`
 * instead, where the arithmetic is real.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { leaf, splitPane } from "../lib/panes";
import { CHROMES, applyChrome } from "../design/themes";
import { PaneTree } from "./PaneTree";
import { TerminalPane, paneObservability } from "./TerminalPane";

const TAB = "tab_surfaces";
const PLAIN = "pane_plain";
const PROFILED = "pane_profiled";
const REMOTE = "pane_remote";

/** A face no default carries, so its arrival at a bar cannot be a coincidence. */
const PROFILE_FONT = '"Fixture Profile Mono", monospace';

/** Every handler subscribed to each event, in mount order. */
let listeners: Map<string, Array<(payload: unknown) => void>>;

/**
 * The shipped stylesheet, found from the working directory.
 *
 * The same two candidates `overlays.dom.test.tsx` tries, and for the same reason: jsdom
 * rewrites `import.meta.url`, and vitest's root is `ui/` while the command is normally
 * run from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

function pane(id: string, extra: Partial<Pane> = {}): Pane {
  return {
    id,
    title: "Shell",
    cwd: `/fixture/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...extra,
  };
}

beforeAll(() => {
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
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(() => {
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the chrome.
  window.localStorage.setItem("tervin.renderer.force", "dom");
  listeners = new Map();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
  vi.spyOn(api, "environment").mockRejectedValue(new Error("no host in this fixture"));
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const held = listeners.get(event) ?? [];
    held.push(handler as (payload: unknown) => void);
    listeners.set(event, held);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    const asked = request.cwd?.split("/").pop() ?? "unknown";
    return {
      pane_id: `backend_${asked}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(() => {
  // Before the unmount, for the reason `terminal-secureinput.dom.test.tsx` gives: a pane
  // still in the store when it unmounts keeps its terminal for a mount that is about to
  // adopt it, and that terminal would be carried into the next test.
  useWorkspace.setState({ panes: {}, tabs: [], broadcast: null });
  cleanup();
  window.localStorage.clear();
  // The chrome is written on the document root, which outlives `cleanup()`.
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
});

/** Put a chrome on the document, exactly as `App` does. */
function withChrome(chromeId: string): void {
  applyChrome(CHROMES.find((c) => c.id === chromeId)!);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, chromeId },
    systemAppearance: null,
  });
}

/** Every custom property one chrome writes, as name → value. */
function chromeTokens(chromeId: string): Map<string, string> {
  const root = document.createElement("div");
  applyChrome(CHROMES.find((c) => c.id === chromeId)!, root);
  const out = new Map<string, string>();
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--")) out.set(name, root.style.getPropertyValue(name));
  }
  return out;
}

describe("the face a bar over the grid is drawn in", () => {
  it("a_pane_with_its_own_terminal_font_publishes_that_face_to_the_bars_on_its_grid", async () => {
    // The defect this closes: `--tervin-font-mono` was declared once, on `:root`, as an
    // alias of `--font-mono` — which `App` writes from `appearance.fontFamily`, the
    // *workspace* font. A terminal profile sets `pane.fontFamily`, `paneAppearance`
    // resolves it over the workspace value, and neither reaches a root variable. So on
    // a pane with a profile font the sticky header drew a command in one face directly
    // above the same command drawn by xterm in another, and the variable's own comment
    // said this could not happen.
    withChrome("graphite");
    useWorkspace.setState({
      panes: {
        [PLAIN]: pane(PLAIN),
        [PROFILED]: pane(PROFILED, { fontFamily: PROFILE_FONT }),
      },
    });

    const view = render(
      <>
        <TerminalPane paneId={PLAIN} active onFocus={() => {}} />
        <TerminalPane paneId={PROFILED} active={false} onFocus={() => {}} />
      </>,
    );
    for (const id of [PLAIN, PROFILED]) {
      await waitFor(() => expect(paneObservability(id)).toEqual({ kind: "observed" }));
    }

    const surfaces = [...view.container.querySelectorAll<HTMLElement>(".terminal-surface")];
    expect(surfaces.length).toBe(2);

    expect(
      surfaces[1]!.style.getPropertyValue("--tervin-font-mono"),
      `The pane with a terminal profile of its own is not publishing that face, so a ` +
        `bar over its grid falls back to the workspace font.`,
    ).toBe(PROFILE_FONT);
    expect(
      surfaces[0]!.style.getPropertyValue("--tervin-font-mono"),
      `A pane with no font of its own still has to publish the one it resolved, or the ` +
        `two panes disagree about where the value comes from.`,
    ).toBe(DEFAULT_APPEARANCE.fontFamily);
  });
});

describe("the bars a pane draws outside its well", () => {
  it("the_two_bars_framing_a_pane_are_one_colour_under_every_chrome", async () => {
    // A remote pane whose process has exited draws both at once: the `remote` label
    // along the top and the exit notice along the bottom, in one box.
    //
    // `CHROMES` rather than a literal pair: this listed the two that shipped when it was
    // written and went on listing them after Glow arrived, so the chrome a new workspace
    // starts on was the one chrome whose bars nothing measured.
    for (const { id: chromeId } of CHROMES) {
      withChrome(chromeId);
      useWorkspace.setState({
        panes: { [REMOTE]: pane(REMOTE, { remote: true, exited: true, exitCode: 0 }) },
        tabs: [
          {
            id: TAB,
            title: "Shell",
            titlePinned: false,
            root: leaf(REMOTE),
            activePaneId: REMOTE,
            zoomedPaneId: null,
          },
        ],
        activeTabId: TAB,
      });

      const view = render(
        <PaneTree
          node={leaf(REMOTE)}
          activePaneId={REMOTE}
          zoomedPaneId={null}
          onFocus={() => {}}
          onResize={() => {}}
          onMoveDivider={() => {}}
        />,
      );
      await waitFor(() => expect(paneObservability(REMOTE)).toEqual({ kind: "observed" }));

      // After the spawn, not before it. `markPaneRunning` clears `exited` on every route
      // that gets a session into a pane, which is correct and is why a record seeded as
      // exited comes back running the moment the fixture's `ptySpawn` answers. The exit
      // has to arrive after the session exists, which is the order it happens in.
      await act(async () => {
        useWorkspace.setState((s) => ({
          panes: { ...s.panes, [REMOTE]: { ...s.panes[REMOTE]!, exited: true, exitCode: 0 } },
        }));
      });

      const bars = [...view.container.querySelectorAll<HTMLElement>('[data-slot="pane-bar"]')];
      expect(bars.length, `${chromeId}: a pane's two bars are not both pane bars`).toBe(2);

      // The fill is a theme token written as a class, and jsdom paints no utility, so the
      // claim is that both bars ask for the same one and no inline background overrides it.
      const fills = bars.map((bar) => bar.classList.contains("bg-card"));
      expect(fills, `${chromeId}: the two bars do not both wear the card fill. One box, one material.`).toEqual([true, true]);
      expect(bars.map((bar) => bar.style.background)).toEqual(["", ""]);

      cleanup();
      useWorkspace.setState({ panes: {}, tabs: [] });
    }
  });

  it("the_two_fills_those_bars_used_to_carry_are_different_colours_under_every_chrome", () => {
    // The measurement behind the claim above, so it is a defect that was closed rather
    // than a preference that was applied. The top bar painted `--tervin-raised` and the
    // bottom one `--tervin-panel`; if those two happened to be one value, the sweep
    // would have been cosmetic and this test would say so.
    for (const { id: chromeId } of CHROMES) {
      const tokens = chromeTokens(chromeId);
      const raised = tokens.get("--tervin-raised")!;
      const panel = tokens.get("--tervin-panel")!;
      expect(
        raised.toLowerCase(),
        `${chromeId} paints --tervin-raised and --tervin-panel the same, so the two ` +
          `bars were never visibly different and this sweep bought nothing.`,
      ).not.toBe(panel.toLowerCase());
    }
  });
});

describe("the marks on the well's edge", () => {
  it("a_mark_on_the_wells_edge_takes_its_rung_and_its_face_from_the_class", async () => {
    withChrome("paper");
    useWorkspace.setState({
      panes: { [PROFILED]: pane(PROFILED, { fontFamily: PROFILE_FONT }) },
      tabs: [
        {
          id: TAB,
          title: "Shell",
          titlePinned: false,
          root: splitPane(leaf(PROFILED), PROFILED, "row", PLAIN),
          activePaneId: PROFILED,
          zoomedPaneId: null,
        },
      ],
      activeTabId: TAB,
      // The label is `describeBroadcast`'s and not this fixture's: a `Broadcast` carries
      // the tab and the members, and the sentence is derived from how many of them are
      // actually reachable. Seeding a label would be inventing one the product cannot.
      broadcast: { tabId: TAB, paneIds: [PROFILED, PLAIN] },
    });

    const view = render(
      <TerminalPane paneId={PROFILED} active onFocus={() => {}} />,
    );
    await waitFor(() => expect(paneObservability(PROFILED)).toEqual({ kind: "observed" }));

    // The host's own event, delivered exactly as it arrives. Nothing here works out for
    // itself that a pane is holding an unechoed read.
    const handlers = listeners.get("pane://secure-input") ?? [];
    expect(handlers.length, "the pane did not subscribe to pane://secure-input").toBe(1);
    await act(async () => {
      for (const handler of handlers) {
        handler({ paneId: `backend_${PROFILED}`, active: true } satisfies api.PaneSecureInput);
      }
    });

    // By name rather than by count: two of anything would satisfy a length check, and
    // the broadcast mark in particular is only drawn when the store's `Broadcast` names
    // this pane and `describeBroadcast` has a sentence for it.
    const marks = [...view.container.querySelectorAll<HTMLElement>(".well-mark")];
    expect(
      marks.map((mark) => mark.dataset.testid),
      "the secure-input and broadcast marks are not both on the well-mark rung",
    ).toEqual(["secure-input-strip", "broadcast-strip"]);

    for (const mark of marks) {
      const style = getComputedStyle(mark);
      // The rung, reached through the cascade. An inline `height` would show up here as
      // the literal winning.
      expect(style.height, `${mark.dataset.testid} is not on the rung`).toBe("var(--h-28)");
      // What makes one line sit in the middle of a fixed rung without a line-height
      // literal doing it by arithmetic.
      expect(style.display).toBe("flex");
      expect(style.alignItems).toBe("center");
      expect(style.fontSize).toBe("var(--text-meta)");
      // The grid's face and not the chrome's, and the pane above is the one publishing
      // it — this is the same property the first test proved arrives on the surface.
      expect(style.fontFamily).toBe("var(--tervin-font-mono, monospace)");
      // A bar over the grid is clipped by the well and goes when the pane goes.
      expect(style.position).toBe("absolute");
    }
  });
});
