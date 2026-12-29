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

const press = (view: EditorView, key: string, mods: { meta?: boolean; ctrl?: boolean; shift?: boolean } = {}) =>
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

  it("take Escape during one command out of insert mode", async () => {
    const view = await openEditor(true);
    press(view, "i");
    press(view, "o", { ctrl: true });
    expect(view.dom.textContent).toContain("(C-O)");
    expect(vimTakesEscape(view.contentDOM)).toBe(true);
    press(view, "Escape");
    expect(store().markdownFile).toBe(PATH);
  });

  it("leave a chord made with Escape to the app", async () => {
    useWorkspace.setState({ keybindings: { "overlay.close": "shift+escape" } });
    const view = await openEditor(true);
    press(view, "i");
    press(view, "Escape", { shift: true });
    expect(store().markdownFile).toBeNull();
  });

  it("do not hold Escape for the notice shown while a macro is recorded", async () => {
    const view = await openEditor(true);
    press(view, "q");
    press(view, "a");
    expect(view.dom.textContent).toContain("recording");
    expect(vimTakesEscape(view.contentDOM)).toBe(false);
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

  it.each(["lands", "is refused"])("keep an undo made while a save %s", async (end) => {
    let finish = (_: api.WrittenFile) => {};
    let refuse = (_: unknown) => {};
    vi.spyOn(api, "fsWriteText").mockReturnValue(
      new Promise((done, no) => {
        finish = done;
        refuse = no;
      }),
    );
    const view = await openEditor(true);
    press(view, "x");
    fireEvent.click(screen.getByText("Save"));
    expect(api.fsWriteText).toHaveBeenCalledTimes(1);
    press(view, "u");
    expect(text(view)).toBe("one\ntwo\nsix\n");
    await act(async () => (end === "lands" ? finish({ path: PATH, bytes: 11 }) : refuse(new Error("no"))));
    expect(text(view)).toBe("one\ntwo\nsix\n");
    // Saved, the file holds the other text, so this is an edit. Refused, it holds this one.
    expect(DRAFTS.get(PATH)).toBe(end === "lands" ? "one\ntwo\nsix\n" : undefined);
  });

  it("leave another tab alone when a save lands after it was opened", async () => {
    let finish = (_: api.WrittenFile) => {};
    vi.spyOn(api, "fsWriteText").mockReturnValue(new Promise((done) => (finish = done)));
    const view = await openEditor(true);
    press(view, "x");
    fireEvent.click(screen.getByText("Save"));
    vi.mocked(api.fsReadText).mockResolvedValue({ path: "/repo/b.txt", bytes: 2, text: "b\n", not_writable: null });
    await act(async () => store().setMarkdownFile("/repo/b.txt"));
    await waitFor(() => expect(screen.getByTestId("file-editor").textContent).toContain("b"));
    await act(async () => finish({ path: PATH, bytes: 11 }));
    const now = EditorView.findFromDOM(screen.getByTestId("file-editor"))!;
    expect(text(now)).toBe("b\n");
    expect(DRAFTS.has(PATH)).toBe(false);
  });
});
