/**
 * Driving the real editor from a test.
 *
 * Not a mock and not a stand-in: these reach into the mounted `CodeEditor`, find the
 * `EditorView` that is actually running in it through CodeMirror's own
 * `EditorView.findFromDOM`, and put a transaction through it. What a test asserts
 * afterwards is what the editor's document holds, which is the same object the panel
 * reads when it saves.
 *
 * It exists because the thing it replaced no longer works. The panel used to hold a
 * `<textarea>`, and every test typed into it with `fireEvent.change(el, { target: {
 * value } })` — Testing Library's setter for a form control. A CodeMirror editor is a
 * `contenteditable` with no `value` property, so that call fails outright rather than
 * quietly doing nothing, which is the failure mode to want. The replacement is not a
 * cheaper simulation of typing: a dispatch is exactly what a keystroke turns into two
 * layers down, so this drives the editor the way the editor drives itself.
 *
 * What it does **not** simulate is a key press, and no test here should pretend
 * otherwise. Whether Tab indents and whether ⌘F reaches the terminal instead of the
 * editor are questions about a keymap, and `editor.keys.test.ts` asks them of the
 * keymap rather than of a synthetic event that jsdom would have to route through a
 * layout it does not perform.
 */

import { act } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { screen } from "@testing-library/dom";

/** The running view, or a failure naming what was not there. */
function mounted(): EditorView {
  const host = screen.getByTestId("file-editor");
  const view = EditorView.findFromDOM(host as HTMLElement);
  if (!view) throw new Error("`file-editor` is on screen but no CodeMirror view is inside it");
  return view;
}

/**
 * Replace the whole buffer, as one transaction.
 *
 * Wrapped in `act` because the update listener calls back into React — the panel's
 * `edit`, which writes the draft and re-renders the row that says *This edit is not in
 * the file yet.* Without it React warns, and the assertion that follows would read the
 * DOM one render early.
 */
export function typeInEditor(text: string): void {
  const view = mounted();
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
}

/** What the editor holds, as one string. */
export function editorText(): string {
  return mounted().state.doc.toString();
}

/** Which grammar the mounted editor is parsing with, and `"none"` when it is not. */
export function editorMode(): string {
  return screen.getByTestId("file-editor").getAttribute("data-mode") ?? "";
}
