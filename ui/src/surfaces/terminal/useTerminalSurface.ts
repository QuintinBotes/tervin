/**
 * The Terminal surface's own layout: which of the three columns are open.
 *
 * The widths are the design's and are not draggable, which is why nothing here persists
 * one: 280 for Threads and 360 for the dock are pinned in `docs/COMPONENTS.md` and read by
 * `design/components.test.ts`. What a reader changes is whether a column is there at all,
 * and that is remembered the way the rail's own expansion is: a settings row written when
 * it moves and read once at boot, with a failed write swallowed because the column on
 * screen has already moved and only the memory of it is lost.
 *
 * Read here rather than in the store, and the reason is scope rather than convenience.
 * These two flags are about one surface, nothing else reads them, and every other surface
 * in this phase keeps its own layout the same way. A pair of fields in the workspace store
 * would be two more things every test fixture has to know about.
 */

import { useCallback, useEffect, useState } from "react";
import * as api from "../../lib/api";

/** The settings rows. Named once, because a key written in two places is a key that drifts. */
const THREADS_KEY = "terminalThreadsOpen";
const DOCK_KEY = "terminalDockOpen";

/**
 * The two column widths, in pixels.
 *
 * The design's own numbers. Fixed rather than draggable in this phase: a drag needs a
 * persisted width, and a width persisted before the columns have been used at all is a
 * setting nobody chose. `docs/COMPONENTS.md` records both, and phase 3 is where a handle
 * gets an argument.
 */
export const THREADS_WIDTH = 280;
export const DOCK_WIDTH = 360;

/**
 * A stored flag, or the default where nothing recognisable is there.
 *
 * Matched against the two values this ever writes rather than coerced. `Boolean` on a
 * stored string reads every value except the empty one as true, so a row edited by hand
 * would turn into a preference the user never expressed.
 */
function parse(stored: string | null, fallback: boolean): boolean {
  if (stored === "true") return true;
  if (stored === "false") return false;
  return fallback;
}

export function useTerminalSurface() {
  // Both open by default, because the design opens on three columns and a workspace that
  // started with two would teach that the third does not exist.
  const [threadsOpen, setThreadsOpen] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);

  useEffect(() => {
    let live = true;
    void Promise.all([api.settingsGet(THREADS_KEY), api.settingsGet(DOCK_KEY)]).then(
      ([threads, dock]) => {
        if (!live) return;
        setThreadsOpen(parse(threads, true));
        setDockOpen(parse(dock, true));
      },
      // A settings read that fails leaves the defaults standing and says nothing: the
      // reader is looking at a terminal, and a notice about a layout row they did not ask
      // about is one they cannot act on.
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  const toggleThreads = useCallback(() => {
    setThreadsOpen((was) => {
      void api.settingsSet(THREADS_KEY, was ? "false" : "true").catch(() => {});
      return !was;
    });
  }, []);

  const toggleDock = useCallback(() => {
    setDockOpen((was) => {
      void api.settingsSet(DOCK_KEY, was ? "false" : "true").catch(() => {});
      return !was;
    });
  }, []);

  return {
    threadsOpen,
    toggleThreads,
    threadsWidth: THREADS_WIDTH,
    threadsLabel: threadsOpen ? "Hide Threads" : "Show Threads",
    dockOpen,
    toggleDock,
    dockWidth: DOCK_WIDTH,
    dockLabel: dockOpen ? "Hide the dock" : "Show the dock",
  };
}
