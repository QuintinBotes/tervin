/**
 * The one menu a column of cards shares (#969). A menu per card would mount up to 2,000 of them
 * and draw them all again as each command ends, so a card holds a button and this is anchored to it.
 */

import { useEffect, useRef, useState, type Ref, useImperativeHandle } from "react";
import type { BlockSummary } from "../lib/api";
import { useMasked } from "../lib/cover";
import { t } from "../lib/strings";
import { DropdownMenu } from "../components/ui/dropdown-menu";
import { RowMenuContent } from "../design/tervin/RowMenu";
import { cardMenuItems, sudoLine, type CardMenuContext } from "./cardactions";
import { isFarBlock } from "./farshell";

export interface CardMenuHandle {
  open: (block: BlockSummary, anchor: HTMLElement) => void;
}

export function CardMenu({
  ref,
  paneId,
  insert,
  focusGrid,
  openFilter,
  focusFilter,
  canSave,
  isSelected,
  onSelect,
}: Pick<CardMenuContext, "paneId" | "canSave"> & {
  ref: Ref<CardMenuHandle>;
  /** Type a line at the prompt, and answer whether it was typed. */
  insert: (line: string) => boolean;
  focusGrid: () => void;
  /** Open the filter bar on a card, and put the keyboard in it. */
  openFilter: (id: string, only: boolean) => void;
  focusFilter: () => void;
  isSelected: (id: string) => boolean;
  onSelect: (id: string) => void;
}) {
  const [on, setOn] = useState<{ block: BlockSummary; anchor: HTMLElement } | null>(null);
  const [open, setOpen] = useState(false);
  const masked = useMasked();
  const [sudo, setSudo] = useState<string | null>(null);
  /** Where the keyboard goes when the menu closes, or null for back to the button. */
  const next = useRef<(() => void) | null>(null);
  useImperativeHandle(ref, () => ({
    open: (block, anchor) => {
      next.current = null;
      setSudo(null);
      setOn({ block, anchor });
      setOpen(true);
    },
  }), []);

  // By the opening and not by the Block: the same card opened again asks again.
  useEffect(() => {
    if (!on) return;
    const { block } = on;
    // Another shell's words are not read with this machine's aliases, functions and files.
    if (isFarBlock(block)) return;
    let current = true;
    void sudoLine(block.command, block.cwd).then((line) => {
      if (current) setSudo(line);
    });
    return () => {
      current = false;
    };
  }, [on]);

  if (!on) return null;
  return (
    // React bubbles a portal's events to the pane under it, where Escape goes to the grid and a
    // right-click opens the pane's own menu.
    <div
      className="contents"
      onKeyDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <RowMenuContent
          aria-label={t("card.menu", { command: masked(on.block.command) })}
          anchor={on.anchor}
          // The menu holds the keyboard until it has closed, so it moves on here.
          finalFocus={() => {
            if (!next.current) return on.anchor;
            next.current();
            return false;
          }}
          footer={t("card.menu.footer")}
          items={cardMenuItems({
            paneId,
            block: on.block,
            canSave,
            sudo,
            insert: (line) => {
              if (insert(line)) next.current = focusGrid;
            },
            onFilter: (only) => {
              openFilter(on.block.id, only);
              next.current = focusFilter;
            },
            selected: isSelected(on.block.id),
            onSelect: () => onSelect(on.block.id),
          })}
        />
      </DropdownMenu>
    </div>
  );
}
