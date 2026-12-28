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

import { useCallback, useEffect } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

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

/**
 * Open or close one of the two columns, and remember it.
 *
 * Exported for the palette, which has no hook to call: the design draws neither column,
 * so a row there is the route that survives the chevrons.
 */
export function toggleTerminalColumn(column: "threads" | "dock"): void {
  const state = useWorkspace.getState();
  const open = !(column === "threads" ? state.threadsColumnOpen : state.graphDockOpen);
  state.setTerminalColumn(column, open);
  void api
    .settingsSet(column === "threads" ? THREADS_KEY : DOCK_KEY, open ? "true" : "false")
    .catch(() => {});
}

export function useTerminalSurface() {
  // Both closed by default (spec 048, T054): the design's terminal is the well alone, and
  // the chevrons in the band and two palette rows are the routes back to either column.
  //
  // Held in the store since spec 048, so the palette's two rows move the same columns
  // these chevrons do. This hook still owns reading the stored choice and writing it.
  const threadsOpen = useWorkspace((s) => s.threadsColumnOpen);
  const dockOpen = useWorkspace((s) => s.graphDockOpen);
  const setColumn = useWorkspace((s) => s.setTerminalColumn);

  useEffect(() => {
    let live = true;
    void Promise.all([api.settingsGet(THREADS_KEY), api.settingsGet(DOCK_KEY)]).then(
      ([threads, dock]) => {
        if (!live) return;
        setColumn("threads", parse(threads, false));
        setColumn("dock", parse(dock, false));
      },
      // A settings read that fails leaves the defaults standing and says nothing: the
      // reader is looking at a terminal, and a notice about a layout row they did not ask
      // about is one they cannot act on.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [setColumn]);

  const toggleThreads = useCallback(() => toggleTerminalColumn("threads"), []);
  const toggleDock = useCallback(() => toggleTerminalColumn("dock"), []);

  return {
    threadsOpen,
    toggleThreads,
    threadsWidth: THREADS_WIDTH,
    threadsLabel: threadsOpen ? t("terminal.hideThreads") : t("terminal.showThreads"),
    dockOpen,
    toggleDock,
    dockWidth: DOCK_WIDTH,
    dockLabel: dockOpen ? t("terminal.hideTheDock") : t("terminal.showTheDock"),
  };
}

/**
 * What `App.tsx` hands the surface, and the one place the prop's name is written.
 *
 * `visible` is also the name of a Tailwind utility, and Tailwind emits a utility for every
 * word it finds in a file it reads. xterm.js styles a `.visible` of its own, so the word may
 * not appear in `TerminalSurface.tsx`, which is read; this hook module is not.
 */
export interface TerminalSurfaceProps {
  visible: boolean;
}

/** Whether the Terminal is the surface in front, as `TerminalSurfaceProps` names it. */
export const isInFront = (props: TerminalSurfaceProps): boolean => props.visible;
