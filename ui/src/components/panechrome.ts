/**
 * What a pane's header and its menu may ask the workspace to do, handed down by the
 * Terminal surface.
 *
 * A context rather than an import, because `TerminalPane` is also drawn by the quick
 * window, which must not load `App` (`quick.dom.test.tsx` holds that): the actions live
 * there. A pane with no provider above it draws no Split, no Close, no readouts and no
 * layout rows in its menu.
 */

import { createContext, type ReactNode } from "react";

export interface PaneChrome {
  split: (paneId: string) => void;
  close: (paneId: string) => void;
  readouts: (paneId: string) => ReactNode;
  /** Run a keymap action on this pane, as its chord would with the pane focused. */
  act: (paneId: string, action: string) => boolean;
  /** A press on the header that may become a drag of this pane (spec 051, US6). */
  beginDrag: (
    paneId: string,
    press: { clientX: number; clientY: number; pointerId: number },
    handle: Element,
  ) => void;
}

export const PaneChromeContext = createContext<PaneChrome | null>(null);
