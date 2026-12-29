/**
 * A row's overflow menu on the stock DropdownMenu: the Glow `Kebab`'s props, Base UI's menu.
 *
 * The props are the Kebab's, so a reader swaps the import and nothing else. The menu's
 * keyboard (arrows, Home, End, Escape, focus back on the trigger) is Base UI's rather than
 * hand-written. What is kept from the Kebab is the rule a stock menu does not have: a
 * disabled row says why at the foot of the sheet, joined to the first such row by
 * `aria-describedby`, because a greyed row with no reason is a silent disabled control.
 */

import { useId, useLayoutEffect, useState, type ComponentProps, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/lib/strings";

export interface RowMenuItem {
  label: string;
  /** The chord this row's action is bound to, drawn at the right of the row. */
  key?: string;
  disabled?: boolean;
  /** A destructive action, drawn in the destructive ink. */
  danger?: boolean;
  onSelect: () => void;
}

export interface RowMenuProps {
  items: RowMenuItem[];
  /** A new value closes the sheet, as a drag starting on the Board does. */
  dismissRequest?: number;
  /** Why the disabled rows are disabled, in the words the reader sees at the foot. */
  disabledReason?: string;
  /** What the trigger draws instead of the three dots. */
  trigger?: ReactNode;
  /** The trigger's accessible name; "More actions" when absent. */
  triggerLabel?: string;
  /** A line at the foot of the sheet that is about the menu rather than about a row. */
  footer?: ReactNode;
}

export function RowMenu({ items, dismissRequest, disabledReason, trigger, triggerLabel, footer }: RowMenuProps) {
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (dismissRequest !== undefined) setOpen(false);
  }, [dismissRequest]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size={trigger ? "sm" : "icon-sm"}
            aria-label={triggerLabel ?? t("rowMenu.moreActions")}
            data-slot="row-menu-trigger"
          />
        }
      >
        {trigger ?? <MoreHorizontal aria-hidden />}
      </DropdownMenuTrigger>
      <RowMenuContent items={items} disabledReason={disabledReason} footer={footer} />
    </DropdownMenu>
  );
}

/** The sheet itself, for a menu that many rows share and that is anchored to the row asking. */
export function RowMenuContent({
  items,
  disabledReason,
  footer,
  ...popup
}: Pick<RowMenuProps, "items" | "disabledReason" | "footer"> &
  Pick<ComponentProps<typeof DropdownMenuContent>, "anchor" | "finalFocus" | "aria-label">) {
  const reasonId = useId();
  const firstDisabled = items.findIndex((item) => item.disabled);
  const showReason = firstDisabled >= 0 && Boolean(disabledReason);
  return (
    <DropdownMenuContent align="end" className="w-60" {...popup}>
      {items.map((item, index) => (
        <DropdownMenuItem
          key={item.label}
          disabled={item.disabled}
          variant={item.danger ? "destructive" : "default"}
          aria-describedby={showReason && index === firstDisabled ? reasonId : undefined}
          onClick={item.onSelect}
        >
          {item.label}
          {item.key ? <DropdownMenuShortcut>{item.key}</DropdownMenuShortcut> : null}
        </DropdownMenuItem>
      ))}
      {showReason ? (
        <div id={reasonId} className="px-1.5 py-1 text-xs text-muted-foreground">
          {disabledReason}
        </div>
      ) : null}
      {footer ? <div className="mt-1 border-t px-1.5 pt-1.5 pb-1 text-xs text-muted-foreground">{footer}</div> : null}
    </DropdownMenuContent>
  );
}
