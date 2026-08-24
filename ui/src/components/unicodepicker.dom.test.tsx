/**
 * @vitest-environment jsdom
 *
 * The Unicode picker: a character found by name, typed into the pane, never run.
 *
 * `lib/unicode-table.test.ts` makes the claims about the table — the curation rules,
 * the budget, the search tiers. This file makes the ones that need the application:
 * that the chord opens the picker instead of reaching the shell, and that accepting a
 * row hands the pane's PTY *exactly* the character's UTF-8 bytes — no carriage return,
 * no newline, nothing the row did not show. That second claim is the picker rule
 * ("Enter fills the pane and does not run") measured at the only boundary where it can
 * be measured: the bytes `api.ptyWrite` was asked to carry. Where those bytes land is
 * the shell's cursor, because typing is the only thing a PTY write is.
 *
 * Everything is real except the Tauri boundary, exactly as in
 * `pastehistory.dom.test.tsx`: a real `Terminal` opened by a real pane, the real
 * keymap resolving the real chord in capture, and `api.ptyWrite` spied on so what was
 * sent can be read back byte for byte.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability, serialisePane } from "./TerminalPane";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  installBrowserGaps();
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
      pane_id: "backend_unicode_picker",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

// `App` registers its keydown listener on `window` with capture, so an instance left
// mounted would answer the next test's keys.
afterEach(cleanup);

/** The pane `App` opened, its terminal mounted and its session answered. */
async function openWorkspace(): Promise<{ paneId: string; container: HTMLElement }> {
  const { container } = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return { paneId, container };
}

/** The textarea xterm puts keyboard focus in — where a terminal user's hands are. */
function paneInput(container: HTMLElement): HTMLTextAreaElement {
  const input = container.querySelector<HTMLTextAreaElement>(
    ".terminal-surface .xterm-helper-textarea",
  );
  if (!input) throw new Error("no pane rendered, so there is nothing to type into");
  return input;
}

/** Open the picker the way a user does, and hand back its filter box. */
function openPicker(container: HTMLElement): HTMLInputElement {
  const { reachedTarget } = pressKey(paneInput(container), "u", { meta: true, shift: true });
  expect(
    reachedTarget,
    "the chord reached the terminal instead of opening the picker",
  ).toBe(false);
  const input = container.querySelector<HTMLInputElement>('[data-testid="unicode-picker-input"]');
  if (!input) throw new Error("the unicode picker did not open");
  return input;
}

/** Every row the picker is drawing, as text. */
function rows(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-testid="unicode-picker-result"]')];
}

/** Every byte the pane has sent to the shell, exactly as `ptyWrite` was asked. */
function sentBytes(): Uint8Array[] {
  return vi.mocked(api.ptyWrite).mock.calls.map(([, bytes]) => bytes as Uint8Array);
}

describe("inserting a character", () => {
  it("enter_types_exactly_the_characters_utf8_bytes_and_never_a_carriage_return", async () => {
    const { container } = await openWorkspace();
    const input = openPicker(container);

    fireEvent.change(input, { target: { value: "rightwards arrow" } });
    // The shortest prefix match ranks first, which is the arrow itself rather than
    // "rightwards arrow with hook".
    expect(rows(container)[0]?.textContent).toContain("rightwards arrow");
    fireEvent.keyDown(input, { key: "Enter" });

    // The whole exit criterion in two assertions. One write, and its bytes are the
    // three of U+2192 in UTF-8 — nothing framed it, nothing followed it. A `\r` here
    // would be the picker running a command the footer promised not to run.
    expect(sentBytes()).toHaveLength(1);
    expect([...sentBytes()[0]!]).toEqual([0xe2, 0x86, 0x92]);

    // Accepted, so the overlay is gone and the pane has the keyboard again.
    expect(container.querySelector('[data-testid="unicode-picker-input"]')).toBeNull();
  });

  it("the_character_lands_where_typing_lands_which_is_the_shells_cursor", async () => {
    const { paneId, container } = await openWorkspace();

    // A prompt with a half-written command on it: the exact situation the picker is
    // for — the em dash belongs mid-line, not on a new one.
    await act(async () => {
      feed!(new TextEncoder().encode("$ git commit -m 'wip"));
    });
    await waitFor(() => expect(serialisePane(paneId)).toContain("git commit"));

    const input = openPicker(container);
    fireEvent.change(input, { target: { value: "em dash" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // The pane sent the dash to the PTY; a real shell echoes what is typed at the
    // cursor, and this is that echo. The row grows in place — same line, no submit.
    await act(async () => {
      feed!(sentBytes()[0]!);
    });
    await waitFor(() =>
      expect(serialisePane(paneId)).toContain("$ git commit -m 'wip—"),
    );
  });

  it("a_click_on_a_row_types_it_exactly_as_enter_does", async () => {
    const { container } = await openWorkspace();
    const input = openPicker(container);

    fireEvent.change(input, { target: { value: "u+03bb" } });
    // The codepoint spelling is a front door: one exact row, however the name reads.
    expect(rows(container)).toHaveLength(1);
    fireEvent.click(rows(container)[0]!);

    expect(sentBytes()).toHaveLength(1);
    // Written as the codepoint rather than a lambda literal: `design/glyphs.test.ts`
    // audits every non-ASCII literal in ui/src, and its inventory is for the chrome's
    // own glyphs — the table's characters exist at runtime on purpose.
    expect(new TextDecoder().decode(sentBytes()[0]!)).toBe(String.fromCodePoint(0x03bb));
  });

  it("searching_by_pasting_the_character_itself_finds_its_row_and_name", async () => {
    const { container } = await openWorkspace();
    const input = openPicker(container);

    // The lookup direction: "what is this thing I copied called". Nothing is typed
    // into any pane by searching.
    fireEvent.change(input, { target: { value: "⌘" } });
    expect(rows(container)[0]?.textContent).toContain("place of interest sign");
    expect(rows(container)[0]?.textContent).toContain("U+2318");
    expect(sentBytes()).toHaveLength(0);
  });

  it("escape_closes_the_picker_with_nothing_typed_and_does_not_reach_the_shell", async () => {
    const { container } = await openWorkspace();
    const input = openPicker(container);

    const { reachedTarget } = pressKey(input, "Escape");
    expect(reachedTarget, "Escape fell through the overlay guard").toBe(false);

    expect(container.querySelector('[data-testid="unicode-picker-input"]')).toBeNull();
    expect(sentBytes()).toHaveLength(0);
  });

  it("an_unknown_name_says_the_table_is_curated_and_names_the_fuller_tool", async () => {
    const { container } = await openWorkspace();
    const input = openPicker(container);

    fireEvent.change(input, { target: { value: "zalgo combining doom" } });
    const empty = container.querySelector('[data-testid="unicode-picker-empty"]');
    // A curated table saying "not here" has to say where "everything" lives, or the
    // absence reads as the product being broken rather than the list being chosen.
    expect(empty?.textContent).toContain("curated");
    expect(empty?.textContent).toContain("character viewer");
  });
});
