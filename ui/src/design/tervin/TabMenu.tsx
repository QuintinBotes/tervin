/**
 * The menu a right-click on a tab opens.
 *
 * It exists for one reason: **renaming a tab already worked and nothing said so.** The gesture is
 * a double-click, and a capability nobody can find is worth what an absent one is. The
 * double-click is unchanged; this is a second door onto the same field. Closing goes through
 * `requestCloseTabs`, so a tab with something running still asks.
 *
 * `overlayOpen()` is deliberately not involved. This does not take the keyboard: it is a pointer
 * gesture that ends in a press or a dismissal, and unhandled keys go on reaching the terminal.
 * What *does* take the keyboard is the rename field this opens, by being focused.
 *
 * On a tab picked with others (#975) every row is about all of them, and says how many.
 */

import { useState } from "react";
import { TAB_COLOURS, type TabColour } from "@/lib/session";
import { FOLDER_COLOURS } from "@/lib/foldercolours";
import type { OtherWindow } from "@/lib/api";
import { windowName } from "@/components/otherwindows";
import { t } from "@/lib/strings";

interface Row {
  label: string;
  run: () => void;
  checked?: boolean;
}

export function TabMenu({
  x,
  y,
  count,
  pinned,
  muted,
  onRename,
  onPin,
  onMute,
  onClose,
  onCloseOthers,
  colour,
  onColour,
  group,
  groups,
  onGroup,
  folder,
  windows,
  onWindow,
}: {
  x: number;
  y: number;
  /** How many tabs the menu is about: the one pressed, or every one picked. */
  count: number;
  pinned: boolean;
  /** Every one of them is muted. */
  muted: boolean;
  onRename: () => void;
  onPin: () => void;
  onMute: () => void;
  onClose: () => void;
  /** Null where nothing would close: every other tab is pinned, or there is none. */
  onCloseOthers: (() => void) | null;
  colour: TabColour | undefined;
  onColour: (colour: TabColour | null) => void;
  group: string | undefined;
  groups: string[];
  /** A group to join, "" to leave one, or null to name one in the field. */
  onGroup: (group: string | null) => void;
  /** The folder the tab is in and its colour; null for several tabs and for another machine's. */
  folder: { name: string; colour: TabColour | null; onColour: (colour: TabColour | null) => void } | null;
  /** The other windows open; a new one is always offered. */
  windows: readonly OtherWindow[];
  /** Send what the menu is about to a window, or to a new one for null. */
  onWindow: (to: string | null) => void;
}) {
  // A page of its own, so the colours of a folder are not read as the tab's own five.
  const [page, setPage] = useState<"tab" | "folder">("tab");
  const several = count > 1;
  const tabRows: Row[] = [
    ...(several ? [] : [{ label: t("tabMenu.renameTab"), run: onRename }]),
    {
      label: several
        ? t(pinned ? "tabMenu.unpinSeveral" : "tabMenu.pinSeveral", { n: count })
        : t(pinned ? "tabMenu.unpin" : "tabMenu.pin"),
      run: onPin,
    },
    {
      label: several
        ? t(muted ? "tabMenu.unmuteSeveral" : "tabMenu.muteSeveral", { n: count })
        : t(muted ? "tabMenu.unmute" : "tabMenu.mute"),
      run: onMute,
    },
    ...TAB_COLOURS.map((c) => ({ label: t("tabMenu.colour", { c }), run: () => onColour(c), checked: c === colour })),
    // "No colour" only on a tab that has one (#572).
    ...(colour ? [{ label: t("tabMenu.noColour"), run: () => onColour(null) }] : []),
    ...(folder ? [{ label: t("tabMenu.folder", { folder: folder.name }), run: () => setPage("folder") }] : []),
    { label: several ? t("tabMenu.groupSeveral", { n: count }) : t("tabMenu.group"), run: () => onGroup(null) },
    ...groups.filter((g) => g !== group).map((g) => ({ label: t("tabMenu.group2", { g }), run: () => onGroup(g) })),
    ...(group ? [{ label: t("tabMenu.leaveGroup"), run: () => onGroup("") }] : []),
    {
      label: several ? t("windowMove.tabs.new", { n: count }) : t("windowMove.tab.new"),
      run: () => onWindow(null),
    },
    ...windows.map((other) => ({
      label: several
        ? t("windowMove.tabs.to", { n: count, window: windowName(other) })
        : t("windowMove.tab.to", { window: windowName(other) }),
      run: () => onWindow(other.label),
    })),
    ...(onCloseOthers ? [{ label: t("tabMenu.closeOthers"), run: onCloseOthers }] : []),
    { label: several ? t("tabMenu.closeSeveral", { n: count }) : t("tabMenu.closeTab"), run: onClose },
  ];
  const folderRows: Row[] = folder
    ? [
        ...FOLDER_COLOURS.map((c) => ({
          label: t("tabMenu.folderColour", { folder: folder.name, colour: c }),
          run: () => folder.onColour(c),
          checked: c === folder.colour,
        })),
        ...(folder.colour
          ? [{ label: t("tabMenu.folderNone", { folder: folder.name }), run: () => folder.onColour(null) }]
          : []),
      ]
    : [];
  const items = page === "folder" ? folderRows : tabRows;

  return (
    <div
      className="overlay-surface"
      role="menu"
      data-testid="tab-menu"
      // The `window` listener that dismisses this is what makes a click anywhere else
      // close it; a click *inside* has already been answered by the row it landed on.
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        // Nudged inside the viewport so a menu opened on the last tab in a full strip
        // stays reachable. The same arithmetic as `ContextMenu`, against this menu's own
        // width and its rows.
        left: Math.min(x, window.innerWidth - 180),
        // Rows are 32px; a long list of groups scrolls inside the window rather than off it.
        top: Math.max(8, Math.min(y, window.innerHeight - items.length * 32 - 16)),
        maxHeight: "calc(100vh - 16px)",
        overflowY: "auto",
        minWidth: 160,
        padding: "4px 0",
        zIndex: 300,
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          role={item.checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={item.checked}
          onClick={item.run}
          className="flex min-w-0 items-center gap-2 truncate"
          style={{
            width: "100%",
            // The default control height: a menu item is a control.
            height: "32px",
            padding: "0 13px",
            fontSize: "12.5px",
            color: "var(--foreground)",
            textAlign: "left",
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
