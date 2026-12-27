/**
 * @vitest-environment jsdom
 *
 * Vim keys in the file panel's editor (#989), pressed in the mounted window, because what they
 * have to live beside is the window's own key handler.
 */

import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "./app.harness";
import * as api from "./lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "./lib/store";
import { DRAFTS } from "./components/drafts";
import { vimTakesEscape } from "./components/vimkeys";

const PATH = "/repo/notes.txt";
const store = () => useWorkspace.getState();

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollTo = () => {};
  // CodeMirror measures text with these, and jsdom has neither.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

beforeEach(() => {
  resetWorkspace();
  DRAFTS.clear();
  vi.spyOn(api, "fsReadText").mockResolvedValue({
    path: PATH,
    bytes: 12,
    text: "one\ntwo\nsix\n",
    not_writable: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openEditor(editorVim: boolean): Promise<EditorView> {
  await mountApp();
  act(() => {
    store().setAppearance({ editorVim });
    store().setMarkdownFile(PATH);
  });
  const host = await screen.findByTestId("file-editor");
  const view = EditorView.findFromDOM(host)!;
  if (editorVim) await waitFor(() => expect(host.textContent).toContain("--NORMAL--"));
  act(() => view.focus());
  return view;
}

const press = (view: EditorView, key: string, mods: { meta?: boolean } = {}) =>
  act(() => void pressKey(view.contentDOM, key, mods));
/** With its `keyCode`, which is what Vim's command line reads and `pressKey` does not carry. */
const enter = (line: Element) => void fireEvent.keyDown(line, { key: "Enter", keyCode: 13 });
const text = (view: EditorView) => view.state.doc.toString();

describe("Vim keys in the editor", () => {
  it("are off until they are turned on, and then act without reopening the file", async () => {
    expect(DEFAULT_APPEARANCE.editorVim).toBe(false);
    const view = await openEditor(false);
    press(view, "d");
    press(view, "d");
    expect(text(view)).toBe("one\ntwo\nsix\n");
    expect(vimTakesEscape(view.contentDOM)).toBe(false);

    act(() => store().setAppearance({ editorVim: true }));
    await waitFor(() => expect(view.dom.textContent).toContain("--NORMAL--"));
    press(view, "d");
    press(view, "d");
    expect(text(view)).toBe("two\nsix\n");
    // An edit like any other: kept, and not in the file.
    expect(DRAFTS.get(PATH)).toBe("two\nsix\n");

    act(() => store().setAppearance({ editorVim: false }));
    press(view, "d");
    press(view, "d");
    expect(text(view)).toBe("two\nsix\n");
    expect(view.dom.textContent).not.toContain("--NORMAL--");
  });

  it("leave Escape to the panel except where Vim has something to leave", async () => {
    const view = await openEditor(true);
    for (const [keys, left] of [
      ["i", "--INSERT--"],
      ["v", "--VISUAL--"],
      ["2", null],
    ] as const) {
      press(view, keys);
      if (left) expect(view.dom.textContent).toContain(left);
      expect(vimTakesEscape(view.contentDOM), keys).toBe(true);
      press(view, "Escape");
      expect(store().markdownFile, keys).toBe(PATH);
      expect(view.dom.textContent, keys).toContain("--NORMAL--");
      expect(vimTakesEscape(view.contentDOM), keys).toBe(false);
    }
    press(view, "Escape");
    expect(store().markdownFile).toBeNull();
  });

  it("leave the app's own chords working in insert mode", async () => {
    const view = await openEditor(true);
    press(view, "i");
    press(view, "k", { meta: true });
    expect(store().paletteOpen).toBe(true);
  });

  it("save with :w through the panel's own Save", async () => {
    const write = vi.spyOn(api, "fsWriteText").mockResolvedValue({ path: PATH, bytes: 8 });
    const view = await openEditor(true);
    press(view, "d");
    press(view, "d");
    press(view, ":");
    const line = view.dom.querySelector<HTMLInputElement>(".cm-vim-panel input")!;
    expect(vimTakesEscape(line)).toBe(true);
    line.value = "w";
    await act(async () => enter(line));
    expect(write).toHaveBeenCalledExactlyOnceWith(PATH, "one\ntwo\nsix\n", "two\nsix\n");
  });

  it("keep what was typed while a :w was on its way", async () => {
    let finish = (_: api.WrittenFile) => {};
    vi.spyOn(api, "fsWriteText").mockReturnValue(new Promise((done) => (finish = done)));
    const view = await openEditor(true);
    const ex = async () => {
      press(view, ":");
      const line = view.dom.querySelector<HTMLInputElement>(".cm-vim-panel input")!;
      line.value = "w";
      await act(async () => enter(line));
    };
    press(view, "x");
    await ex();
    press(view, "x");
    // A second save while the first is out would compare against a file about to change.
    await ex();
    expect(api.fsWriteText).toHaveBeenCalledTimes(1);
    await act(async () => finish({ path: PATH, bytes: 11 }));
    expect(text(view)).toBe("e\ntwo\nsix\n");
    expect(DRAFTS.get(PATH)).toBe("e\ntwo\nsix\n");
  });
});
