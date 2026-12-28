/** The word on a tab whose macOS notices are held back, and why on hover (#1011). */
import { tabMute, useNoticeMutes } from "../../lib/noticemutes";
import { useWorkspace, type Tab } from "../../lib/store";
import { t } from "../../lib/strings";

const WHY = {
  tab: "app.tabMuted.tab",
  project: "app.tabMuted.project",
  some: "app.tabMuted.some.why",
} as const;

export function MutedMark({ tab }: { tab: Tab }) {
  const muted = useNoticeMutes((s) => s.panes);
  const mute = useWorkspace((s) => tabMute(tab, s.panes, muted));
  if (!mute) return null;
  return (
    <span data-tab-muted={mute} className="flex-none text-xs text-muted-foreground" title={t(WHY[mute])}>
      {t(mute === "some" ? "app.tabMuted.some" : "app.tabMuted")}
    </span>
  );
}
