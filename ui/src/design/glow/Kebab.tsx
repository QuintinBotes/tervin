/**
 * A row's overflow menu: a 24px target, and a 240px sheet at the modal elevation.
 *
 * **The disabled row's reason is in the menu's footer rather than beside the row**, and
 * that is a deliberate departure from the rule every other control in this library keeps.
 * A menu row is 32px of a 240px sheet with nothing beside it, so a sentence has nowhere to
 * go on the row itself; the design's own answer is the foot of the same sheet, "Resolve
 * open questions in this spec first", where it is on screen at the moment the row is read.
 * `aria-describedby` from the row to the footer is what keeps them joined for a reader who
 * is not seeing the layout, which is the half proximity alone cannot buy.
 *
 * One footer for the first disabled row and not one per row. Two greyed rows in a
 * six-row menu almost always share one condition, and a footer that grew a sentence per row
 * would be a paragraph under a menu. Where two rows are disabled for genuinely different
 * reasons, that is a menu wanting to be split.
 *
 * **Escape closes it.** A menu that only a pointer can dismiss is a trap for the keyboard,
 * and the handler is on the trigger rather than the document because the trigger keeps
 * focus while the menu is open. A listener on `document` would have to be added, removed
 * and reasoned about across every mount, for the same effect.
 */

import { useId, useState } from "react";
import { IconKebab } from "./icons";

export interface KebabItem {
  label: string;
  /** The chord this row's action is bound to, drawn at the right of the row. */
  key?: string;
  disabled?: boolean;
  /** A destructive action, which the stylesheet draws in the failure colour. */
  danger?: boolean;
  onSelect: () => void;
}

export interface KebabProps {
  items: KebabItem[];
  /**
   * Why the disabled rows are disabled, in the words the reader sees at the foot.
   *
   * Optional because a menu with nothing disabled has nothing to say; a menu with a
   * disabled row and no reason is a control that has gone quiet, which is what
   * `design/glow/kebab.dom.test.tsx` refuses.
   */
  disabledReason?: string;
}

export function Kebab({ items, disabledReason }: KebabProps) {
  const [open, setOpen] = useState(false);
  const firstDisabled = items.findIndex((item) => item.disabled);
  // Per instance, like every other reason in this library: two kebabs open at once is not
  // a state the product reaches today, and a fixed id would put a duplicate in the
  // document the first time it does, which `aria-describedby` reports in no way at all.
  const reasonId = useId();
  const showReason = firstDisabled >= 0 && Boolean(disabledReason);

  return (
    <>
      <button
        type="button"
        className="glow-kebab-trigger"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        <IconKebab />
      </button>
      {open ? (
        <div className="glow-kebab" role="menu">
          {items.map((item, index) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`glow-kebab-row${item.danger ? " is-danger" : ""}`}
              disabled={item.disabled}
              aria-describedby={showReason && index === firstDisabled ? reasonId : undefined}
              onClick={() => {
                item.onSelect();
                setOpen(false);
              }}
            >
              {item.label}
              {item.key ? <span className="glow-kebab-key">{item.key}</span> : null}
            </button>
          ))}
          {showReason ? (
            <div className="glow-kebab-reason glow-reason" id={reasonId}>
              {disabledReason}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
