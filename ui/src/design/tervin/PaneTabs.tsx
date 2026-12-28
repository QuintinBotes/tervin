/**
 * The small tabs over one split, and the same row over columns that scroll (#1030).
 *
 * Presentational. `components/InnerTabs.tsx` reads the store. A tab's name gives way when there is
 * no room; how many wait on you stands at the end, in words, and never does.
 */

import type { ReactNode } from "react";
import { Pause, Plus, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";

export function PaneTabs({
  label,
  waiting,
  onWaiting,
  onNew,
  children,
}: {
  label: string;
  /** Panes here that wait on you and do not have the keyboard. */
  waiting: number;
  onWaiting: () => void;
  onNew: (() => void) | null;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-testid="pane-tabs"
      className="flex h-7 flex-none items-center gap-0.5 border-b border-terminal-border bg-terminal px-1"
      // A press here leaves the keyboard in the pane, which is where it goes on to.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="flex min-w-0 items-center gap-0.5 overflow-hidden">{children}</div>
      {onNew && (
        <Button variant="ghost" size="icon-xs" aria-label={t("innerTabs.new")} title={t("innerTabs.new")} onClick={onNew}>
          <Plus aria-hidden />
        </Button>
      )}
      {waiting > 0 && (
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto"
          data-testid="pane-tabs-waiting"
          title={t("innerTabs.toWaiting")}
          onClick={onWaiting}
        >
          <span className="tv-tab-waiting items-center gap-1">
            <Pause aria-hidden />
            {t("space.waiting", { n: waiting })}
          </span>
        </Button>
      )}
    </div>
  );
}

export function PaneTab({
  paneId,
  name,
  title,
  current,
  waiting,
  broadcast,
  onGo,
}: {
  paneId: string;
  name: string;
  title: string;
  current: boolean;
  waiting: boolean;
  broadcast: boolean;
  onGo: () => void;
}) {
  return (
    <Button
      variant={current ? "secondary" : "ghost"}
      size="xs"
      // Down to its marks, which are what must not go.
      className="max-w-48 min-w-8 shrink"
      data-inner-tab={paneId}
      aria-current={current || undefined}
      title={title}
      onClick={onGo}
    >
      {waiting && (
        <span className="tv-tab-waiting">
          <Pause aria-hidden />
          <span className="sr-only">{t("pane.waiting")}</span>
        </span>
      )}
      {broadcast && (
        <>
          <Radio aria-hidden />
          <span className="sr-only">{t("app.tabBroadcast")}</span>
        </>
      )}
      <span className="min-w-0 truncate">{name}</span>
    </Button>
  );
}
