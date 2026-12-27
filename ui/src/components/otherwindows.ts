/** The windows a tab or a pane can go to, as the menus and the palette name them (#980). */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { t } from "../lib/strings";

/** Read once each time `asked` turns true: windows come and go, and a list is short-lived. */
export function useOtherWindows(asked: boolean): readonly api.OtherWindow[] {
  const [windows, setWindows] = useState<readonly api.OtherWindow[]>([]);
  useEffect(() => {
    if (!asked) return;
    let current = true;
    api.paneMoveWindows().then(
      (found) => current && setWindows(found ?? []),
      () => current && setWindows([]),
    );
    return () => {
      current = false;
    };
  }, [asked]);
  return windows;
}

export const windowName = ({ number, folders }: api.OtherWindow): string =>
  folders.length > 0
    ? t("windowMove.window.in", { n: number, folders: folders.join(", ") })
    : t("windowMove.window", { n: number });
