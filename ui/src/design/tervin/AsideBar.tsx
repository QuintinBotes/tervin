/**
 * The bar over a docked or floating pane (#930): what it is, where else it can stand, and the way
 * back. It carries the whole box when dragged; the pane's own header under it carries one pane.
 *
 * Presentational. `TerminalSurface` says what the presses do.
 */

import type { PointerEvent } from "react";
import { GripHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";

export function AsideBar({
  kind,
  onDrag,
  onSwitch,
  onBack,
}: {
  kind: "float" | "dock";
  onDrag: (event: PointerEvent<HTMLElement>) => void;
  /** Dock a floating one, float a docked one. */
  onSwitch: () => void;
  onBack: () => void;
}) {
  return (
    <div
      data-testid="aside-bar"
      title={t("aside.bar")}
      className="tv flex h-7 flex-none cursor-grab items-center gap-1 overflow-hidden bg-card pr-1 pl-2 text-xs whitespace-nowrap text-muted-foreground select-none"
      onPointerDown={(event) => {
        if (event.button !== 0 || event.ctrlKey || (event.target as Element).closest("button")) return;
        onDrag(event);
      }}
      // A press here leaves the keyboard in the terminal that has it.
      onMouseDown={(event) => event.preventDefault()}
    >
      <GripHorizontal aria-hidden className="size-3.5 flex-none" />
      <span className="min-w-0 flex-1 truncate">{t(kind === "float" ? "aside.float" : "aside.dock")}</span>
      <Button variant="ghost" size="xs" onClick={onSwitch}>
        {t(kind === "float" ? "aside.toDock" : "aside.toFloat")}
      </Button>
      <Button variant="ghost" size="xs" onClick={onBack}>
        {t("aside.back")}
      </Button>
    </div>
  );
}
