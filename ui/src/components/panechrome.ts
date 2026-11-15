/**
 * What a pane's header may ask the workspace to do, handed down by the Terminal surface.
 *
 * A context rather than an import, because `TerminalPane` is also drawn by the quick
 * window, which must not load `App` (`quick.dom.test.tsx` holds that): the actions live
 * there. A pane with no provider above it draws no Split, no Close and no readouts.
 */

import { createContext, type ReactNode } from "react";

export interface PaneChrome {
  split: (paneId: string) => void;
  close: (paneId: string) => void;
  readouts: (paneId: string) => ReactNode;
}

export const PaneChromeContext = createContext<PaneChrome | null>(null);
