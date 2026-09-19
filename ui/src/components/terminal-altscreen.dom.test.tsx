/**
 * @vitest-environment jsdom
 *
 * What the workspace says while a full-screen program owns the grid.
 *
 * The behaviour underneath is real and predates this: the alternate screen keeps no
 * scrollback and carries no prompt marks, so `BlockBuilder` forms nothing while a program
 * is painting the whole terminal. Until the redesign, the only evidence of that was the
 * absence of new rows — a capture that stops without saying so, which is exactly the
 * shape the honesty rule refuses. So there are now three sentences: a bar in the well
 * saying recording is paused, a row under it saying what brings it back, and a note at the
 * end of the tab strip saying which of the three states the focused pane is in.
 *
 * The claims worth holding are as much about what these do *not* say. Tervin does not
 * know which program claimed the grid — `\x1b[?1049h` carries no name, and the command the
 * shell's hook reported starting is a different fact, because a program can start another
 * one. Nor does it know the key that leaves. Both are things a prototype can fill in and a
 * product cannot, and the tests below are what stop either from being filled in later.
 *
 * Driven through a real `Terminal` with the real escape sequence, for the reason
 * `terminal-scrollback-vi.dom.test.tsx` gives about the same sequence: the buffer type is
 * xterm's answer, and a test that set a flag instead would be asserting its own fixture.
 * Only the Tauri boundary is stubbed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { DEFAULT_CHROME_ID, findChrome } from "../design/themes";
import { paneObservability, paneUsesAltScreen, serialisePane } from "./TerminalPane";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** What a program sends when it claims the whole terminal, and what it sends giving it back. */
const CLAIMS_THE_GRID = "\x1b[?1049h";
const GIVES_IT_BACK = "\x1b[?1049l";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses: the tab strip's note is the subject here and a
  // refusal breakpoint would take it off screen for a reason this file is not about.
  setWindowWidth(1400);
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
      pane_id: "backend_alt",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** The pane `App` opened, with its terminal mounted and a line of output on it. */
async function openWorkspace(): Promise<string> {
  await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  await act(async () => {
    feed!(new TextEncoder().encode("a line on the normal screen\r\n"));
  });
  await waitFor(() => expect(serialisePane(paneId)).toContain("normal screen"));
  return paneId;
}

/** Feed a sequence and wait for xterm's parser to have reached it. */
async function grid(paneId: string, sequence: string, alternate: boolean): Promise<void> {
  await act(async () => {
    feed!(new TextEncoder().encode(sequence));
  });
  // Waited for rather than assumed: `write` is buffered, so the sequence is a byte in a
  // queue until the parser reaches it, and an assertion made before then would be about
  // the screen the pane was on a moment ago.
  await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(alternate));
}

/** The note at the end of the tab strip, which says nothing when there is no pane. */
function note(): string | null {
  return document.querySelector('[data-testid="recording-note"]')?.textContent ?? null;
}

describe("a program taking the grid, and what the workspace says about it", () => {
  it("says_block_capture_has_stopped_rather_than_leaving_the_run_list_to_go_quiet", async () => {
    const paneId = await openWorkspace();

    // The resting claim, and the only state allowed to make it: nothing has taken the
    // grid and the shell's hook is reporting, so every line really is being recorded.
    expect(note()).toBe("recording every line");
    expect(document.querySelector('[data-testid="alt-screen-paused"]')).toBeNull();

    await grid(paneId, CLAIMS_THE_GRID, true);

    expect(document.querySelector('[data-testid="alt-screen-paused"]')?.textContent).toBe(
      "Recording is paused: this program owns the grid",
    );
    expect(note()).toBe("a program owns the grid: not recording");
  });

  it("names_the_command_the_shell_reported_and_never_the_program_on_the_screen", async () => {
    const paneId = await openWorkspace();
    // A Block the shell's hook reported starting. This is the *only* name Tervin has, and
    // it is a name for what was launched from the prompt — `vim` opened from inside
    // `less` is not this string, which is why nothing below claims it is the program
    // drawing the screen.
    act(() =>
      useWorkspace.setState({
        runningBlocks: {
          block_1: { blockId: "block_1", paneId, command: "less CHANGELOG.md", startedAt: 1 },
        },
      }),
    );

    await grid(paneId, CLAIMS_THE_GRID, true);

    expect(note()).toBe("less CHANGELOG.md owns the grid: not recording");
    expect(document.querySelector('[data-testid="alt-screen-command"]')?.textContent).toBe(
      "less CHANGELOG.md",
    );
  });

  it("names_no_key_to_leave_by_and_claims_nothing_about_a_process", async () => {
    const paneId = await openWorkspace();
    await grid(paneId, CLAIMS_THE_GRID, true);

    const escape =
      document.querySelector('[data-testid="alt-screen-escape"]')?.textContent ?? "";
    // Both claims the row is here to make, asserted as claims rather than as one
    // sentence: nothing is being gated while this holds, and the state ends. The
    // wording shortened once and may again; losing either fact is what would be a
    // regression, and the loops below are what keep the shortening honest.
    expect(escape).toContain("Nothing is intercepted");
    expect(escape).toContain("the run list comes back");

    // `:q` leaves vim, `q` leaves less, `Ctrl-C` leaves top, and the sequence that got
    // here says which of them is running to nobody. A row naming one would be right about
    // a third of the time and would read as authoritative every time.
    const said = [escape, document.querySelector('[data-testid="alt-screen-paused"]')!.textContent!];
    for (const sentence of said) {
      expect(sentence).not.toMatch(/:q|Ctrl-C|\bq\b/);
      // And nothing here is a claim about a process. Losing sight of a pane and a program
      // finishing are different facts with different sentences, and this is neither.
      expect(sentence).not.toMatch(/exit|exited|stopped|failed/i);
    }
  });

  it("gives_the_run_list_back_when_the_program_gives_the_grid_back", async () => {
    const paneId = await openWorkspace();
    await grid(paneId, CLAIMS_THE_GRID, true);
    expect(document.querySelector('[data-testid="alt-screen-escape"]')).not.toBeNull();

    await grid(paneId, GIVES_IT_BACK, false);

    // Both bars go, and the note goes back to the claim it is allowed to make again. A
    // strip left standing would be the sentence outliving the fact it reports, which is
    // the failure mode the note exists to fix in the first place.
    expect(document.querySelector('[data-testid="alt-screen-escape"]')).toBeNull();
    expect(document.querySelector('[data-testid="alt-screen-paused"]')).toBeNull();
    await waitFor(() => expect(note()).toBe("recording every line"));
  });

  it("drops_the_pane_to_the_darker_well_and_brings_the_first_one_back", async () => {
    const paneId = await openWorkspace();
    // The chrome a fresh workspace is in rather than a named one, so this measures the
    // wells the pane is actually drawn with when the default moves.
    const chrome = findChrome(DEFAULT_CHROME_ID);
    const surface = () => document.querySelector<HTMLElement>('[data-testid="pane-well"]')!;
    // What xterm actually painted, which is the half a stylesheet cannot reach: the grid
    // is a canvas drawn from `theme.background`, so the pane's own rectangle changing
    // colour and the cells changing colour are two separate mechanisms and either could
    // land without the other. A pane whose padding ring went dark around a grid that did
    // not is the failure this second read exists to catch.
    const grid16 = () =>
      document.querySelector<HTMLElement>(".xterm-scrollable-element")!.style.backgroundColor;
    const rgb = (hex: string) =>
      `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

    expect(surface().getAttribute("data-alt-screen")).toBeNull();
    expect(grid16()).toBe(rgb(chrome.tokens.well));

    await grid(paneId, CLAIMS_THE_GRID, true);

    // The attribute rather than a colour, because the colour is `base.css`'s answer and
    // this file is not the place that decides it: `.terminal-surface[data-alt-screen]`
    // redefines `--tervin-well` on the pane, `design/well.test.ts` measures what that
    // resolves to, and jsdom applies no stylesheet at all. What is checked here is the
    // fact reaching the element — from xterm's buffer type and nothing else.
    expect(surface().getAttribute("data-alt-screen")).toBe("true");
    await waitFor(() => expect(grid16()).toBe(rgb(chrome.tokens.wellAlt)));

    await grid(paneId, GIVES_IT_BACK, false);

    // And back, on the same event. A well that darkened and stayed dark would be a pane
    // that looks like it is still running `vim` at a prompt — the same shape of defect as
    // a strip outliving the fact it reports, one layer down.
    expect(surface().getAttribute("data-alt-screen")).toBeNull();
    await waitFor(() => expect(grid16()).toBe(rgb(chrome.tokens.well)));
  });

  it("does_not_claim_to_be_recording_a_pane_that_marks_no_commands", async () => {
    const paneId = await openWorkspace();
    // What `pane://integration` writes for a pane whose far side sends no prompt marks —
    // an `ssh` to a host with no hook is the case it was written for. Blocks are not being
    // formed, so "recording every line" would be false with nothing on screen to correct
    // it, and the note is the one place that is visible.
    act(() =>
      useWorkspace.getState().setPaneNoBlocks(
        paneId,
        "The shell reported ssh build-server. Nothing on the far side has sent a prompt mark.",
      ),
    );

    await waitFor(() => expect(note()).toBe("not forming runs"));
    // The pane's own sentence is carried in full where there is room for it, rather than
    // reworded here: the backend writes a sentence and not a code.
    expect(
      document.querySelector('[data-testid="recording-note"]')?.getAttribute("title"),
    ).toContain("Nothing on the far side has sent a prompt mark.");
  });

  it("keeps_recording_and_not_drawing_apart_from_both_of_the_answers_beside_it", async () => {
    const paneId = await openWorkspace();
    // The state this note was silent through, and the reason it needed a fourth answer
    // rather than one of the three it had. A prompt framework that rebuilds the prompt
    // string takes `133;B` with it and leaves `133;A`, `133;C` and `133;D` arriving, so
    // Blocks form, are listed and are searchable — and the well draws none of them.
    // "not forming runs" would be false and "recording every line" is what was drawn.
    act(() =>
      useWorkspace
        .getState()
        .setPaneUnplacedBlocks(
          paneId,
          "A command started in this pane with no prompt-end mark before it.",
        ),
    );

    await waitFor(() => expect(note()).toBe("recording runs, not drawing them"));
    const mark = document.querySelector<HTMLElement>('[data-testid="recording-note"]')!;
    // A partial withdrawal is still a withdrawal: what has stopped is the product's
    // visible promise, and a quieter treatment for it would be grading how bad a
    // refusal is rather than marking that there is one.
    expect(mark.getAttribute("data-refusing")).toBe("true");
    expect(mark.style.textTransform).toBe("uppercase");
    expect(mark.getAttribute("title")).toContain("no prompt-end mark");

    // Outranked by a pane that is forming nothing, which is the stronger claim about
    // the same shell, and by a program on the grid, which outranks everything.
    act(() =>
      useWorkspace.getState().setPaneNoBlocks(paneId, "Nothing here is being recorded."),
    );
    await waitFor(() => expect(note()).toBe("not forming runs"));

    await grid(paneId, CLAIMS_THE_GRID, true);
    expect(note()).toBe("a program owns the grid: not recording");
  });

  it("shouts_the_two_refusals_and_says_the_resting_state_under_its_breath", async () => {
    // The screenshot this answers had `RECORDING EVERY LINE` as the largest signal in
    // zone 3, beside a tab name truncated to make room for it — the loudest text in the
    // row was the state that is true essentially always. Uppercase and tracking now mark
    // a capability being withdrawn, which is the only thing in this note worth finding.
    const paneId = await openWorkspace();
    const mark = () => document.querySelector<HTMLElement>('[data-testid="recording-note"]')!;

    const resting = mark();
    expect(resting.textContent).toBe("recording every line");
    expect(resting.style.textTransform).toBe("none");
    expect(resting.style.letterSpacing).toBe("");
    expect(resting.style.color).toBe("var(--tervin-dim)");
    // The words are not hedged and the state is not removed — only its weight moved.
    expect(resting.getAttribute("data-refusing")).toBeNull();

    await grid(paneId, CLAIMS_THE_GRID, true);

    const refusing = mark();
    expect(refusing.textContent).toBe("a program owns the grid: not recording");
    expect(refusing.style.textTransform).toBe("uppercase");
    // `0.08em`: CSSOM normalises the leading zero the source omits.
    expect(refusing.style.letterSpacing).toBe("0.08em");
    expect(refusing.style.color).toBe("var(--tervin-muted)");
    expect(refusing.getAttribute("data-refusing")).toBe("true");

    // And the size does not move with the state. A caption that grew when a program took
    // the grid would shove the tab beside it every time somebody opened `less`.
    expect(resting.style.fontSize).toBe(refusing.style.fontSize);
  });
});
