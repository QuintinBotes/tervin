/** The colours one pane is drawn with where its palette brings a background (`design/ground.ts`). */

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { paletteGround } from "../design/ground";
import { findPalette } from "../design/themes";
import { paneAppearance, useWorkspace } from "./store";

/** As inline style for an element of the pane, or undefined where the theme's own colours stand. */
export function usePaneGround(paneId: string): CSSProperties | undefined {
  const appearance = useWorkspace((s) => s.appearance);
  const drawn = (s: ReturnType<typeof useWorkspace.getState>) =>
    paneAppearance(s.appearance, s.systemAppearance, s.panes[paneId]);
  // A pane that shows a file is drawn on the theme's own colours.
  const file = useWorkspace((s) => !!s.panes[paneId]?.content);
  const paletteId = useWorkspace((s) => drawn(s).paletteId);
  const dark = useWorkspace((s) => drawn(s).dark);
  // What the id is resolved against; `appearance` is new when the Ghostty config was read again.
  const custom = useWorkspace((s) => s.customPalettes);
  const extensions = useWorkspace((s) => s.extensionPalettes);
  // App puts a new theme on the root after this has rendered, and some colours are read off it.
  const [settled, setSettled] = useState<boolean | null>(null);
  useEffect(() => setSettled(dark), [dark]);
  return useMemo(
    () => (file ? undefined : (paletteGround(findPalette(paletteId)) ?? undefined)) as CSSProperties | undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [file, paletteId, appearance, custom, extensions, settled],
  );
}
