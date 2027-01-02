/**
 * The sidebar: the only navigation the window has.
 *
 * Top to bottom, as the design draws it: the head, with room for the macOS window buttons
 * and the product's name; the waiting slot; the four places a working session moves
 * between; a gap; the problem row, only while something is wrong; Search and More.
 *
 * **Two widths, from one constant.** 256 with its labels, and the 64px rail below
 * `RAIL_BELOW` of window width or where the person chose it. `SIDEBAR_W` in `App.tsx` is
 * the number, read here for the width and there for the inspector's arithmetic.
 *
 * **Every row is from `SURFACES`.** The four are its `primary` members and More holds the
 * rest, so a place added to the one list is drawn here by that edit.
 *
 * **The head is the window's drag handle.** The webview covers the title bar
 * (`titleBarStyle: Overlay`), so the native drag region is not reachable; Tauri reads
 * `data-tauri-drag-region` off the element the press landed on, and this is the strip
 * beside the window buttons where a person reaches for a window. The top bar carried it
 * until spec 048 removed the bar.
 *
 * **Readouts are absent unless quiet chrome is off.** The token line and a daemon dot that
 * reports nothing wrong are statements that nothing needs you, and the design hides those
 * by default. A daemon that is lost is the problem row's, and no preference hides it.
 */

import { useSyncExternalStore } from "react";
import { Search } from "lucide-react";
import { badgeFor, SIDEBAR_W, sidebarIsRail, SURFACES } from "@/App";
import { Mark } from "@/components/Mark";
import { TokenSparkline } from "@/components/TokenSparkline";
import { Kbd } from "@/components/ui/kbd";
import {
  Sidebar as SidebarFrame,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { WaitingBlock } from "@/design/tervin/WaitingBlock";
import type { Keymap } from "@/lib/keymap";
import { isDrawn, useExtras } from "@/lib/extras";
import { t } from "@/lib/strings";
import { useWorkspace } from "@/lib/store";
import { useChangeSetCount } from "@/surfaces/review/changesets";
import { cn } from "@/lib/utils";
import { HiddenTabs } from "./HiddenTabs";
import { MoreMenu } from "./MoreMenu";
import { NAV_ICONS } from "./nav-icons";
import { ProblemRow } from "./ProblemRow";

/**
 * How much of the head the three macOS window buttons take.
 *
 * A measurement of the platform, not a decision of this design: the buttons are drawn by
 * the system over the top-left of the webview, and 68px is where they end.
 */
const WINDOW_BUTTONS = 68;

function subscribeToResize(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

/** A nav row: 32px, the current one on the accent with its icon in the primary colour. */
const ROW =
  "h-8 gap-2 px-2 font-medium text-muted-foreground data-active:text-foreground data-active:[&_svg]:text-primary";
/** The same row in the rail: 44 by 36, the icon alone. */
const RAIL_ROW = "h-9 w-11 justify-center p-0";
/** As wide as its rows: the stock full width left the icons 3.5px left of the mark. */
const RAIL_MENU = "w-auto";

export function Sidebar({ keymap }: { keymap: Keymap }) {
  const s = useWorkspace();
  const extras = useExtras((e) => e.now);
  const first = useExtras((e) => e.first);
  const width = useSyncExternalStore(subscribeToResize, () => window.innerWidth);
  const rail = sidebarIsRail(width, s.railExpanded);
  const row = cn(ROW, rail && RAIL_ROW);
  const paletteChord = keymap.keysFor("palette.open");
  const counts = { changeSets: useChangeSetCount() };

  return (
    <SidebarProvider
      // `open` is what the stock rows read to decide whether a tooltip names them.
      open={!rail}
      className="h-full min-h-0 w-auto flex-none"
      style={{ "--sidebar-width": `${rail ? SIDEBAR_W.rail : SIDEBAR_W.full}px` } as React.CSSProperties}
    >
      <SidebarFrame
        collapsible="none"
        role="navigation"
        aria-label={t("nav.places")}
        data-testid="sidebar"
        className={cn("tv gap-3 border-r px-2 pb-2", rail && "items-center gap-2.5 px-1.5")}
      >
        <div
          data-testid="sidebar-head"
          data-tauri-drag-region
          className={cn("flex flex-none items-center gap-2", rail ? "flex-col pt-10" : "h-10 px-1.5")}
          style={rail ? undefined : { paddingLeft: WINDOW_BUTTONS }}
        >
          {rail ? (
            // Alone in the rail, so here the mark carries the name the word carries beside it.
            <span role="img" aria-label={t("sidebar.tervin")}>
              <Mark size={28} />
            </span>
          ) : (
            <>
              <span className="flex-1" data-tauri-drag-region />
              <Mark size={20} />
              <span className="font-semibold">{t("sidebar.tervin")}</span>
            </>
          )}
        </div>

        <div className={cn("flex flex-none flex-col", !rail && "w-full")}>
          <WaitingBlock rail={rail} />
        </div>

        <SidebarMenu className={cn("gap-0.5", rail && RAIL_MENU)}>
          {SURFACES.filter((surface) => surface.primary && isDrawn(surface.id, s.surface, extras, first)).map((surface) => {
            const Icon = NAV_ICONS[surface.id];
            const badge = badgeFor(surface.id, counts);
            return (
              <SidebarMenuItem key={surface.id}>
                <SidebarMenuButton
                  isActive={surface.id === s.surface}
                  aria-current={surface.id === s.surface ? "page" : undefined}
                  // The count as words, for anyone who cannot see which label it is beside.
                  aria-label={badge ? `${surface.label}, ${badge.reads}` : rail ? surface.label : undefined}
                  tooltip={surface.label}
                  className={row}
                  onClick={() => s.setSurface(surface.id)}
                >
                  <Icon aria-hidden />
                  {!rail && <span className="flex-1">{surface.label}</span>}
                  {!rail && badge && <span className="text-xs text-muted-foreground">{badge.count}</span>}
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>

        <HiddenTabs rail={rail} />

        <div className="flex-1" />

        {/* Token use, under its own switch in Settings, Readouts. The daemon's state is
            Diagnostics' and, when it is lost, the problem row's. */}
        {!rail && s.appearance.readouts.tokens && (
          <div data-testid="sidebar-readouts" className="flex flex-none items-center gap-2 px-2">
            <TokenSparkline />
          </div>
        )}

        <ProblemRow rail={rail} />

        <SidebarMenu className={cn("gap-0.5", rail && RAIL_MENU)}>
          <SidebarMenuItem>
            <SidebarMenuButton
              aria-label={rail ? t("nav.search") : undefined}
              tooltip={t("nav.search")}
              className={row}
              onClick={() => s.setPalette(true)}
            >
              <Search aria-hidden />
              {!rail && <span className="flex-1">{t("nav.search")}</span>}
              {/* Absent when the action is unbound: a key cap is a promise about a key. */}
              {!rail && paletteChord && <Kbd>{paletteChord}</Kbd>}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <MoreMenu keymap={keymap} rail={rail} rowClass={row} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFrame>
    </SidebarProvider>
  );
}
