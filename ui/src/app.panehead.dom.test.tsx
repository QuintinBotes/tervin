/**
 * @vitest-environment jsdom
 *
 * The line the well opens with, and the four things it is not allowed to say.
 *
 * The redesign gives every pane a 29px header — `pane 1`, the directory, `focused`, and
 * at the right-hand end what Tervin can see of the shell. It is the only thing on the
 * terminal surface that describes a *pane* rather than reporting what is happening
 * inside one, and every field in it is a claim that can be got wrong in the direction
 * this product cares about: the reference build ends the row `zsh · shell integration
 * on · 3 runs`, and two of those three are facts Tervin holds while the third is not.
 *
 * So the assertions here are mostly refusals:
 *
 * - **No count of runs.** There is no per-pane total anywhere in the window — `blocks`
 *   is a filtered query over SQLite whose length is a fact about the last query — so the
 *   slot reports what is *running*, which the window watches directly, and says nothing
 *   at all when nothing is.
 * - **No claim about the hook before a session has answered.** "shell integration on"
 *   over a pane whose spawn is still in flight is a capability upgraded on the strength
 *   of configuration, which is the honesty rule's first clause.
 * - **The row does not change shape.** Not when the spawn answers, and not when a
 *   program claims the grid — the well switching to its darker ground must move nothing
 *   the reader was already looking at, and a header that gained or lost a segment in the
 *   same frame would be the one thing on the pane that did.
 *
 * Driven through the real component with a real `Terminal` behind it, and the alternate
 * screen through the real escape sequence rather than a flag, for the reason
 * `terminal-altscreen.dom.test.tsx` gives: the buffer type is xterm's answer and a
 * fixture that set the state itself would be asserting its own fixture.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace } from "./lib/store";
import { paneUsesAltScreen } from "./components/TerminalPane";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** What a program sends when it claims the whole terminal, and what it sends giving it back. */
const CLAIMS_THE_GRID = "\x1b[?1049h";
const GIVES_IT_BACK = "\x1b[?1049l";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses. The header is the subject and a refusal
  // breakpoint would take the pane beside it off screen for a reason this file is not
  // about.
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  feed = null;
  resetWorkspace();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_head",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** Every pane header on screen, in the order the panes are drawn. */
function heads(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-testid="pane-head"]')];
}

/** What one header reads, with the separators the row draws between its facts. */
function reads(index = 0): string {
  const head = heads()[index];
  if (!head) throw new Error(`no pane header at ${index}; the surface drew ${heads().length}`);
  return head.textContent ?? "";
}

/**
 * How many facts the right-hand end of one header is making.
 *
 * The number rather than the words, because the claim three of these tests make is about
 * the row's *shape*: what it says is allowed to change, and how many things are saying it
 * is not — a segment appearing or disappearing moves everything left of it under a reader
 * who was looking at the line.
 */
function factCount(index = 0): number {
  const group = heads()[index]?.querySelector('[data-testid="pane-head-facts"]');
  if (!group) throw new Error(`no fact group in the header at ${index}`);
  return group.children.length;
}

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(): Element {
  const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to split");
  return input;
}

/** Mount, and wait for the first pane's spawn to have been answered. */
async function openWorkspace(): Promise<string> {
  await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(useWorkspace.getState().panes[paneId]?.backendId).toBeTruthy());
  return paneId;
}

describe("what the well's header says about its pane", () => {
  it("names_a_pane_by_its_place_in_the_tab_and_marks_only_the_one_with_the_keyboard", async () => {
    await openWorkspace();
    expect(reads()).toContain("pane 1");
    // The word, not only the ring. A state carried by a colour alone is the thing this
    // product's own rule refuses, and the accent outline on the well is exactly that
    // until something beside it says which state it means.
    expect(heads()[0]!.textContent).toContain("focused");

    // Through the chord rather than through the store, because the ordering under test
    // is the one a split produces and a pane pushed in from outside would be asserting
    // the fixture's own arrangement.
    act(() => {
      pressKey(paneInput(), "d", { meta: true });
    });
    await waitFor(() => expect(heads().length).toBe(2));

    // Numbered by the walk over the tab's own tree, which is the order the chords step
    // through — not by mount order, and not by which one is selected.
    expect(reads(0)).toContain("pane 1");
    expect(reads(1)).toContain("pane 2");

    const focused = heads().filter((head) =>
      head.querySelector('[data-testid="pane-head-focused"]'),
    );
    expect(
      focused.length,
      "the keyboard is in one pane, so exactly one header may say so",
    ).toBe(1);
  });

  it("says_what_it_can_see_of_the_shell_before_the_session_has_answered_too", async () => {
    // The state that only exists for a moment and is the one worth holding: Tervin has
    // asked for a session and has not been told anything about it. A slot left empty
    // here, filled in when the spawn lands, is a row that changes shape under the reader
    // — and "shell integration on" here would be a capability claimed from configuration.
    // A held spawn, so the moment between asking for a session and being answered is a
    // state the test can stand still in rather than a race it has to win.
    const held: { answer: (() => void) | null } = { answer: null };
    vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
      feed = onOutput;
      await new Promise<void>((resolve) => {
        held.answer = resolve;
      });
      return {
        pane_id: "backend_slow",
        shell: "zsh",
        integration_installed: true,
        integration_note: null,
      } as Awaited<ReturnType<typeof api.ptySpawn>>;
    });

    await mountApp();
    await waitFor(() => expect(held.answer).not.toBeNull());
    expect(reads()).toContain("no session yet");
    expect(reads()).not.toContain("shell integration on");
    const before = factCount();

    await act(async () => {
      held.answer!();
    });
    await waitFor(() => expect(reads()).toContain("shell integration on"));

    // And the row is the same shape it was: the claim changed, the number of things
    // making claims did not.
    expect(factCount()).toBe(before);
  });

  it("reports_what_is_running_and_never_a_total_it_cannot_defend", async () => {
    const paneId = await openWorkspace();

    // Nothing is running, so the slot is absent rather than drawn as a zero — and there
    // is no total anywhere in the line. The reference build ends this row `· 3 runs`,
    // counted off a list it invented; the store has no per-pane total to answer with.
    expect(reads()).not.toMatch(/\bruns\b/);
    expect(reads()).not.toContain("0 running");

    await act(async () => {
      useWorkspace.getState().noteBlockStarted(paneId, "block-1", "cargo test --workspace");
    });
    await waitFor(() => expect(reads()).toContain("1 running"));

    await act(async () => {
      useWorkspace.getState().clearRunningBlocks(paneId);
    });
    await waitFor(() => expect(reads()).not.toContain("running"));
  });

  it("moves_nothing_in_the_row_when_the_pane_changes_wells", async () => {
    const paneId = await openWorkspace();
    await waitFor(() => expect(reads()).toContain("shell integration on"));
    const before = factCount();

    await act(async () => {
      feed!(new TextEncoder().encode(CLAIMS_THE_GRID));
    });
    // Waited for rather than assumed: `write` is buffered, so the sequence is a byte in
    // a queue until xterm's parser reaches it.
    await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(true));

    // The claim about the hook is withdrawn while a program owns the grid — it is true
    // and beside the point, because a program painting the whole screen writes no prompt
    // marks — and what replaces it is what the pane is actually on.
    await waitFor(() => expect(reads()).toContain("alternate screen"));
    expect(reads()).not.toContain("shell integration on");
    expect(
      factCount(),
      "the well switching ground moved a segment of the header with it",
    ).toBe(before);

    await act(async () => {
      feed!(new TextEncoder().encode(GIVES_IT_BACK));
    });
    await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(false));
    await waitFor(() => expect(reads()).toContain("shell integration on"));
    expect(factCount()).toBe(before);
  });

  it("says_no_prompt_marks_rather_than_going_quiet_about_a_pane_it_cannot_read", async () => {
    const paneId = await openWorkspace();
    await waitFor(() => expect(reads()).toContain("shell integration on"));

    // What the backend writes when a command has taken the prompt somewhere the hook
    // does not reach. The header carries the two words and the whole sentence goes in
    // the tooltip, which is the same split the status rail makes with the same value.
    const sentence =
      "Blocks are not forming in this pane: `ssh build-server` is running and no " +
      "prompt marks have arrived from inside it.";
    await act(async () => {
      useWorkspace.getState().setPaneNoBlocks(paneId, sentence);
    });

    await waitFor(() => expect(reads()).toContain("no prompt marks"));
    expect(reads()).not.toContain("shell integration on");
    const group = heads()[0]!.querySelector('[data-testid="pane-head-facts"]')!;
    const slot = [...group.children].find((span) =>
      span.textContent?.includes("no prompt marks"),
    );
    expect(slot?.getAttribute("title")).toBe(sentence);
  });
});
