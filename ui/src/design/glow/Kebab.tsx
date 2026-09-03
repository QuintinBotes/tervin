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
 *
 * **The wrapper has a class now, and the sheet is out of flow.** This file used to argue
 * that the wrapper should declare none, because a `.glow-kebab-wrap` rule would be a box
 * the design does not draw. What that missed is that the sheet was in flow: a 240px block
 * opening inside a table row pushed the row apart, and inside the top bar it would make the
 * band taller than the one height no surface may change. So the wrapper is a containing
 * block and nothing else, `position: relative` and an inline box with no paint of its own,
 * and `.glow-kebab` is positioned against it. The original argument survives in what the
 * rule does not do.
 *
 * **A trigger and a footer, both optional, because one menu is behind something else.**
 * The shell's identity is the same sheet of rows opened from an avatar and a name rather
 * than from a glyph, and the alternative to these two props was a second menu: two
 * implementations of rows, chords, Escape and focus return, one of which would get the next
 * fix. `trigger` replaces what is inside the button and `triggerLabel` names it; `footer`
 * is a line at the foot that belongs to the menu rather than to a row, which is where the
 * build version goes in a product that ships through no installer. The disabled row's
 * reason keeps its place above it: a reason about a row and a fact about the application
 * are not the same kind of sentence, and the reason is the one that has to be beside what
 * it explains.
 */

import { useId, useRef, useState, type ReactNode } from "react";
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
  /**
   * What the trigger draws instead of the kebab glyph.
   *
   * The 24px square is the default and stays the default; a caller passing this is saying
   * the menu hangs off something with a shape of its own, and the trigger then sizes to
   * what is inside it.
   */
  trigger?: ReactNode;
  /**
   * The trigger's accessible name, for a custom trigger that is not "More actions".
   *
   * Required in practice alongside `trigger`, and optional in the type for the same reason
   * `Button.label` is: a trigger made of words already has a name, and passing one beside
   * them replaces what the reader sees with what the author wrote.
   */
  triggerLabel?: string;
  /** A line at the foot of the sheet that is about the menu rather than about a row. */
  footer?: ReactNode;
}

export function Kebab({ items, disabledReason, trigger, triggerLabel, footer }: KebabProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstDisabled = items.findIndex((item) => item.disabled);
  // Per instance, like every other reason in this library: two kebabs open at once is not
  // a state the product reaches today, and a fixed id would put a duplicate in the
  // document the first time it does, which `aria-describedby` reports in no way at all.
  const reasonId = useId();
  const showReason = firstDisabled >= 0 && Boolean(disabledReason);

  /** Closed, with the keyboard put back where it was rather than dropped on `<body>`. */
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    // The wrapper is the key handler's element and the sheet's containing block, and
    // nothing else: no paint, no padding, and not `display: contents`, which would take it
    // out of the accessibility tree that the handler needs it in.
    <div
      className="glow-kebab-wrap"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        // The menu is a local surface: an Escape meant for it must not also close the
        // dialog it is drawn inside.
        event.stopPropagation();
        close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={trigger ? "glow-kebab-trigger is-custom" : "glow-kebab-trigger"}
        aria-label={triggerLabel ?? "More actions"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {trigger ?? <IconKebab />}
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
          {footer ? <div className="glow-kebab-footer glow-reason">{footer}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
