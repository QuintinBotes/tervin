/**
 * Vim keys in the file panel's editor (#989), from `@replit/codemirror-vim`.
 *
 * The package is an `import()` behind the switch in Settings, so a window that never turns it on
 * never loads it. Off is the default.
 *
 * ## Escape is the one key two things want
 *
 * `App.tsx` answers a chord on `window` before anything in the panel sees it, so every chord of
 * the app works the same with Vim keys on. Escape there closes the panel, and in Vim it leaves a
 * mode. {@link vimTakesEscape} is how that handler asks: Vim gets the key while it has something
 * to leave, and in normal mode with nothing half-typed it closes the panel as before. The edit is
 * kept either way.
 */

import { Prec, type Extension } from "@codemirror/state";
import { EditorView, drawSelection } from "@codemirror/view";

type Package = typeof import("@replit/codemirror-vim");
let loaded: Package | null = null;

/** What `:w` does in each editor on screen: the panel's own Save, with its checks. */
const SAVES = new WeakMap<EditorView, () => void>();

/** The package's colours are its own fixed ones, so each is given one of the theme's. */
const LOOK = Prec.highest(
  EditorView.theme({
    ".cm-fat-cursor": { background: "var(--primary)", color: "var(--primary-foreground) !important" },
    // As a text box draws no caret while the keyboard is elsewhere.
    "&:not(.cm-focused) .cm-fat-cursor": { display: "none" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
      background: "color-mix(in oklab, var(--primary) 30%, transparent)",
    },
    // The selection is drawn under the text here, and a filled line would hide it.
    ".cm-activeLine": { backgroundColor: "transparent" },
    ".cm-vim-panel, .cm-vim-panel input": { fontFamily: "var(--font-mono)", color: "var(--foreground)" },
  }),
);

/** The extension, once the package is here. `null` when it could not be loaded. */
export async function vimKeys(): Promise<Extension | null> {
  try {
    loaded ??= await import("@replit/codemirror-vim");
  } catch {
    return null;
  }
  loaded.CodeMirror.commands.save = (cm: { cm6: EditorView }) => SAVES.get(cm.cm6)?.();
  // Vim hides the browser's own selection in its modes, so visual mode needs one drawn.
  return [LOOK, drawSelection(), loaded.vim({ status: true })];
}

/** Have `:w` in `view` call `save`. */
export function saveWith(view: EditorView, save: () => void): void {
  SAVES.set(view, save);
}

/** Whether Escape at `target` is Vim's: a mode to leave, a half-typed command, or its line. */
export function vimTakesEscape(target: EventTarget | null): boolean {
  if (loaded === null || !(target instanceof Element)) return false;
  // The editor's find bar is in the same element, and Escape there is not Vim's.
  if (!target.closest(".cm-content, .cm-vim-panel")) return false;
  const editor = target.closest<HTMLElement>(".cm-editor");
  const view = editor && EditorView.findFromDOM(editor);
  const cm = view && loaded.getCM(view);
  const vim = cm?.state.vim;
  if (!cm || !vim) return false;
  // A line to type in: while a macro is recorded, what is there is a notice Escape cannot close.
  const line = cm.state.dialog?.querySelector("input");
  return Boolean(line || vim.insertMode || vim.insertModeReturn || vim.visualMode || vim.status);
}
