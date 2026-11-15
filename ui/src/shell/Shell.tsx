/**
 * The frame the window draws around whatever surface is up.
 *
 * One sidebar and the surface beside it, which is spec 048's whole arrangement: there is
 * no top bar, and the status bar under the terminal goes in phase 3.
 *
 * **What is inside the surface area is `children`.** The shell knows where things go and
 * not what they say, which is what lets it be mounted in a test with a sentence in it and
 * no surface, no terminal and no IPC behind it.
 *
 * **Three things are mounted once and drawn out of flow**: the live region for a command
 * that finished elsewhere, the toast host, and the tooltips' provider. The waiting slot's
 * own live region is in the sidebar, at either width. Overlays are the app's, drawn after
 * this element.
 *
 * **The surface column is `min-w-0`.** A flex item cannot go below its content's width by
 * default, so a surface wider than the window would widen the frame, and `#root` clips it:
 * what that cost in the old shell was a programmatic scroll that took the navigation off
 * the left of the window when focus moved to the right-hand pane of a split.
 */

import type { ReactNode } from "react";
import { KeyHintBar } from "@/App";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Keymap } from "@/lib/keymap";
import { t } from "@/lib/strings";
import { useWorkspace } from "@/lib/store";
import { Announcements } from "./Announcements";
import { Sidebar } from "./Sidebar";
import { ToastHost } from "./ToastHost";

export interface ShellProps {
  keymap: Keymap;
  /** Whatever surface is up, and the context inspector beside it. */
  children: ReactNode;
}

export function Shell({ keymap, children }: ShellProps) {
  const keyHints = useWorkspace((s) => s.appearance.keyHints);

  return (
    <TooltipProvider>
      <div
        data-testid="shell"
        className="flex h-full min-h-0"
        // The old chrome's page colour, because every surface drawn inside is still the
        // old interface. It becomes `--background` when the last of them is redrawn.
        style={{ background: "var(--tervin-bg)" }}
      >
        <Sidebar keymap={keymap} />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <main
            data-testid="surface-area"
            // The one landmark that holds whatever surface is on screen: a `main`
            // announced as "main" alone would be the least useful entry in the rotor.
            aria-label={t("nav.surface")}
            className="min-h-0 min-w-0 flex-1"
            // `display` inline with the old chrome's two tokens: the surfaces and the
            // inspector beside them are still the old interface, laid out in this row.
            style={{ display: "flex", padding: "var(--surface-pad)", gap: "var(--surface-pad)" }}
          >
            {children}
          </main>

          {/* Under the surface and inside its column: the bar teaches keys that act on
              what is in front of you. A row of the chrome and nothing floating. */}
          {keyHints && <KeyHintBar keymap={keymap} />}
        </div>

        <Announcements />
        {/* Mounted once, empty until there is something to say, and out of flow. */}
        <ToastHost />
      </div>
    </TooltipProvider>
  );
}
