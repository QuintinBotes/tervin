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
 * **Escape closes it, from the menu as well as from the trigger.** A menu that only a
 * pointer can dismiss is a trap for the keyboard, and the handler is on a wrapper that
 * contains both the trigger and the sheet rather than on the trigger alone. The trigger
 * alone was the first spelling and it was a trap with a shortcut written on it: the rows
 * are siblings of the trigger, not descendants of it, so the moment somebody arrowed or
 * tabbed into a row the key event stopped reaching the only element listening for it.
 * React's synthetic events bubble to the nearest ancestor with a handler, so one wrapper
 * covers both. Not `document`, which would have to be added, removed and reasoned about
 * across every mount for the same effect, and which would also answer an Escape meant for
 * something else.
 *
 * Closing puts the keyboard back on the trigger. Without that, Escape leaves focus on an
 * element that has just been removed from the document, and the browser drops it on
 * `<body>`, which is the far end of the tab order from where the reader was.
 */

import { useId, useRef, useState } from "react";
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
  const trigger = useRef<HTMLButtonElement>(null);
  const firstDisabled = items.findIndex((item) => item.disabled);
  // Per instance, like every other reason in this library: two kebabs open at once is not
  // a state the product reaches today, and a fixed id would put a duplicate in the
  // document the first time it does, which `aria-describedby` reports in no way at all.
  const reasonId = useId();
  const showReason = firstDisabled >= 0 && Boolean(disabledReason);

  /** Closed, with the keyboard put back where it was rather than dropped on `<body>`. */
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    // The wrapper exists for the key handler and for nothing else, which is why it declares
    // no class: a `.glow-kebab-wrap` rule would be a box in the layout that the design does
    // not draw, and `display: contents` would take the element out of the accessibility
    // tree that the handler needs it in.
    <div
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // The menu is a local surface: an Escape meant for it must not also close the
        // dialog it is drawn inside.
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="glow-kebab-trigger"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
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
                close();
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
    </div>
  );
}
