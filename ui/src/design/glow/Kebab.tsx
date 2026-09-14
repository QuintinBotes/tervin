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
 * **`role="menu"` is a promise about the keyboard, and this is where it is kept.** The role
 * says the rows are walked with the arrow keys and that exactly one of them is in the tab
 * order; a menu that claimed it and left the rows to Tab would be a capability claimed by
 * an attribute, which is the interface's version of one claimed by configuration. So the
 * sheet carries a roving tabindex: ArrowDown and ArrowUp move between rows and wrap at each
 * end, Home and End go to the first and last, Escape closes and puts the keyboard back on
 * the trigger, and opening from the keyboard lands on the first row rather than leaving the
 * reader outside a menu they just opened. Opening with a pointer does not move focus, which
 * is the platform's behaviour and the reason `active` starts as null.
 *
 * **The walk skips disabled rows, and it has no choice.** A row refused here is refused with
 * the native `disabled` attribute, which is what makes the browser decline the press rather
 * than a promise this component would have to keep itself, and a disabled button cannot take
 * focus at all. What that costs is real and is worth writing down: a reader walking with the
 * arrows never lands on a dimmed row, so they never hear its `aria-describedby`. It is
 * acceptable because the reason for those rows is not on any one of them: it is the sheet's
 * own footer, drawn in the menu, on screen the whole time the rows are, and a reader browsing
 * the sheet reaches it. `aria-disabled` on a focusable row is the other design, and it trades
 * a real refusal for one this component would have to enforce in a click handler.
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

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
  /** A new request closes the sheet without replacing its trigger or taking outside focus. */
  dismissRequest?: number;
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

export function Kebab({ items, dismissRequest, disabledReason, trigger, triggerLabel, footer }: KebabProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const firstDisabled = items.findIndex((item) => item.disabled);
  // Per instance, like every other reason in this library: two kebabs open at once is not
  // a state the product reaches today, and a fixed id would put a duplicate in the
  // document the first time it does, which `aria-describedby` reports in no way at all.
  const reasonId = useId();
  const showReason = firstDisabled >= 0 && Boolean(disabledReason);

  /**
   * Which row the keyboard is on, or null while it is still on the trigger.
   *
   * Null is a real state rather than "the first row": a menu opened with a pointer leaves
   * focus where the pointer left it, which is the platform's behaviour, and moving it into
   * the sheet would take the keyboard away from someone who never asked for it.
   */
  const [active, setActive] = useState<number | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  /** The rows a walk can land on, in order. A disabled button cannot take focus. */
  const walkable = items.reduce<number[]>((out, item, index) => {
    if (!item.disabled) out.push(index);
    return out;
  }, []);
  // The one row in the tab order. `active` while the keyboard is in the sheet, and the
  // first walkable row before that, so a Tab from the trigger lands somewhere useful
  // rather than on whichever row happens to be first in the document.
  const roving = active ?? walkable[0] ?? -1;

  // Focus follows `active`, in an effect rather than in the handler, because the row a
  // freshly opened menu wants to focus does not exist until React has drawn the sheet.
  useEffect(() => {
    if (open && active !== null) rowRefs.current[active]?.focus();
  }, [open, active]);

  /** Closed, with the keyboard put back where it was rather than dropped on `<body>`. */
  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    setActive(null);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  // A Board pickup dismisses the open sheet, not every trigger on the Board. Only
  // focus inside that disappearing sheet needs returning; outside focus stays put.
  useLayoutEffect(() => {
    if (dismissRequest === undefined) return;
    close(sheetRef.current?.contains(document.activeElement) ?? false);
  }, [dismissRequest, close]);

  /** Move the keyboard `step` rows on from where it is, wrapping at both ends. */
  const walk = (step: number) => {
    if (walkable.length === 0) return;
    const at = active === null ? -1 : walkable.indexOf(active);
    // From nowhere, a step down is the first row and a step up is the last, which is what
    // makes ArrowUp on a just-opened menu reach the bottom of it the way the platform does.
    const next =
      at === -1
        ? step > 0
          ? 0
          : walkable.length - 1
        : (at + step + walkable.length) % walkable.length;
    setActive(walkable[next]!);
  };

  return (
    // The wrapper is the key handler's element and the sheet's containing block, and
    // nothing else: no paint, no padding, and not `display: contents`, which would take it
    // out of the accessibility tree that the handler needs it in.
    <div
      className="glow-kebab-wrap"
      onKeyDown={(event) => {
        if (!open) {
          // ArrowDown on a closed trigger opens it and lands on the first row, which is
          // the one gesture the platform's own menus offer that a click cannot.
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive(walkable[0] ?? null);
          }
          return;
        }
        if (event.key === "Escape") {
          // The menu is a local surface: an Escape meant for it must not also close the
          // dialog it is drawn inside.
          event.stopPropagation();
          close();
          return;
        }
        // Every key below moves the keyboard inside the sheet, so each is stopped: the
        // page would otherwise scroll under an open menu, and Home would jump a list
        // behind it to the top.
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          walk(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          if (walkable.length > 0) {
            setActive(event.key === "Home" ? walkable[0]! : walkable[walkable.length - 1]!);
          }
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={trigger ? "glow-kebab-trigger is-custom" : "glow-kebab-trigger"}
        aria-label={triggerLabel ?? "More actions"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          const next = !open;
          setOpen(next);
          // `detail` is 0 for a click the keyboard produced, which is how Enter and Space
          // on a button arrive: there is no pointer, so there is no click count. That is
          // the whole of "opened from the keyboard" here, and it is why a pointer press
          // leaves `active` null and the focus where it was.
          setActive(next && event.detail === 0 ? (walkable[0] ?? null) : null);
        }}
      >
        {trigger ?? <IconKebab />}
      </button>
      {open ? (
        <div ref={sheetRef} className="glow-kebab" role="menu">
          {items.map((item, index) => (
            <button
              key={item.label}
              ref={(el) => {
                rowRefs.current[index] = el;
              }}
              type="button"
              role="menuitem"
              className={`glow-kebab-row${item.danger ? " is-danger" : ""}`}
              disabled={item.disabled}
              // Exactly one row in the tab order, which is what `role="menu"` promises: a
              // sheet of six rows that each stopped Tab would make the menu a corridor.
              tabIndex={index === roving ? 0 : -1}
              aria-describedby={showReason && index === firstDisabled ? reasonId : undefined}
              // A pointer moving between rows takes the roving stop with it, so a walk
              // resumed with the arrows continues from where the pointer left off rather
              // than from wherever the keyboard was last.
              onMouseEnter={() => setActive(index)}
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
