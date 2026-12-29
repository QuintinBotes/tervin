/**
 * What stands in for the tab strip while it is hidden (#1007).
 *
 * In the sidebar and not over the panes, because the sidebar is in the window on every surface and
 * a row that came and went over a terminal would resize its shell. The row says what the strip's
 * marks said, in words: how many tabs want you, have ended, or are being typed into together. Its
 * menu is every tab, a new one, and the way back to the strip.
 */

import { CircleX, PanelsTopLeft, Pause, Plus, Radio } from "lucide-react";
import { RecordingNote, runAction } from "@/App";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { broadcastIn } from "@/lib/broadcasttabs";
import { useMasked } from "@/lib/cover";
import { frontTab, panesWith, stripTabs } from "@/lib/spaces";
import { paneWantsYou, runningInPanes, tabDisplayTitle, useWorkspace, type Tab } from "@/lib/store";
import { t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { MutedMark } from "@/surfaces/terminal/MutedMark";
import { BackgroundTasks } from "@/surfaces/terminal/Readouts";

export function HiddenTabs({ rail }: { rail: boolean }) {
  const s = useWorkspace();
  const masked = useMasked();
  if (!s.appearance.tabStripHidden) return null;

  const read = (tab: Tab) => {
    const panes = panesWith(s, tab);
    const finished = panes.map((id) => s.finishedBlocks[id]).find(Boolean);
    return {
      tab,
      waiting: panes.some((id) => paneWantsYou(s, id)),
      ended: panes.some((id) => s.panes[id]?.exited),
      members: broadcastIn(s, tab),
      running: runningInPanes(s, panes).length > 0,
      finished: finished?.status,
    };
  };
  // The menu is the strip on screen's. The totals are of every space, and of what is docked, since
  // nothing else in the window says them while the strip is hidden and another surface is up.
  const rows = stripTabs(s).map(read);
  const all = s.tabs.filter((tab) => tab.aside?.kind !== "float").map(read);
  const waiting = all.filter((row) => row.waiting).length;
  const ended = all.filter((row) => row.ended || row.finished).length;
  const front = frontTab(s)?.id;
  const says = [
    ...(waiting > 0 ? [t("hiddenTabs.waiting", { n: waiting })] : []),
    ...(ended > 0 ? [t("hiddenTabs.ended", { n: ended })] : []),
    ...(s.broadcast ? [t("hiddenTabs.broadcast")] : []),
  ].join(" · ");
  const count = t("hiddenTabs.count", { n: rows.length });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            data-testid="hidden-tabs"
            // The rail draws the glyphs alone, so the whole statement is the name.
            aria-label={rail ? [count, says].filter(Boolean).join(": ") : undefined}
            className={cn(
              "flex flex-none gap-2 rounded-md border text-left text-foreground",
              rail ? "w-11 flex-col items-center py-2" : "items-start px-2.5 py-2",
            )}
          />
        }
      >
        <PanelsTopLeft aria-hidden className="size-4 shrink-0" />
        {rail ? (
          <>
            {waiting > 0 && <Pause aria-hidden className="size-4" />}
            {ended > 0 && <CircleX aria-hidden className="size-4" />}
            {s.broadcast && <Radio aria-hidden className="size-4" />}
          </>
        ) : (
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{count}</span>
            {says && <span className="text-xs text-muted-foreground">{says}</span>}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className="w-72">
        {rows.map(({ tab, members, ...row }) => {
          const about = [
            ...(row.waiting ? [t("hiddenTabs.tab.waiting")] : []),
            ...(row.running ? [t("hiddenTabs.tab.running")] : []),
            ...(row.finished ? [t("hiddenTabs.tab.finished", { status: row.finished })] : []),
            ...(row.ended ? [t("hiddenTabs.tab.ended")] : []),
            ...(members ? [t("hiddenTabs.tab.broadcast", { panes: members })] : []),
          ].join(" · ");
          return (
            <DropdownMenuItem
              key={tab.id}
              data-testid="hidden-tab"
              className="aria-[current=true]:font-medium"
              aria-current={tab.id === front ? "true" : undefined}
              onClick={() => {
                s.setSurface("terminal");
                s.setActiveTab(tab.id);
              }}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{masked(tabDisplayTitle(tab, s.panes))}</span>
                {about && <span className="text-xs text-pretty text-muted-foreground">{masked(about)}</span>}
                <MutedMark tab={tab} />
              </span>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => runAction("terminal.new", null)}>
          <Plus aria-hidden />
          {t("hiddenTabs.new")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => runAction("tabstrip.toggle", null)}>{t("hiddenTabs.show")}</DropdownMenuItem>
        <div className="flex flex-col px-1.5 text-xs text-muted-foreground">
          <RecordingNote />
          <BackgroundTasks />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
