/**
 * A tab strip, with one underline that moves rather than one per tab that fades.
 *
 * The design draws it the second way: an absolutely positioned bar inside every tab at
 * opacity 0 or 1. The brief asks for the first, and the first is right for what a tab strip
 * says. A bar that travels from *Changes* to *Graph* says one replaced the other; two bars
 * crossfading says the first stopped and the second started, which is the same picture a
 * pair of unrelated toggles would draw. It is also one element instead of one per tab.
 *
 * **The underline is the last child of the strip, and that is load-bearing.**
 * `design/chrome.test.ts` allows the gradient only under a selector that says something is
 * live, so the rule is `.glow-tab[aria-selected="true"] ~ .glow-tabs-underline`. A sibling
 * combinator needs the bar to come after the tabs, and the claim it encodes is exactly
 * true: a strip with nothing selected has nothing to underline and the bar stays in the
 * line colour.
 *
 * **Its position is measured rather than computed.** There is no CSS that knows how wide a
 * word is, and a strip of equal-width tabs is not what the design draws. So the selected
 * button's own box is read after layout and written to a transform and a width. The
 * transform is what is timed; the width is not, so a strip whose labels change does not
 * animate a stretch on its way across.
 *
 * **`role="tablist"` and not a row of buttons.** The arrow keys move between tabs and Tab
 * leaves the strip, which is what a screen reader user expects of this pattern and what a
 * row of buttons gets wrong in both directions.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface TabItem {
  id: string;
  label: string;
  /** A count on the tab: `4` conflicts. A number and never a state. */
  badge?: number;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
}

export function Tabs({ items, value, onChange }: TabsProps) {
  const strip = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; width: number } | null>(null);

  // `useLayoutEffect` rather than `useEffect`: the measurement decides where the bar is
  // drawn, and doing it after paint puts the underline at the last tab's position for one
  // frame every time the selection changes.
  useLayoutEffect(() => {
    const host = strip.current;
    if (!host) return;
    const tab = host.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
    if (!tab) return;
    setBar({ x: tab.offsetLeft, width: tab.offsetWidth });
  }, [value, items]);

  useEffect(() => {
    // A strip whose labels changed width without the selection moving still has to move the
    // bar. `ResizeObserver` on the strip catches a font loading, a container narrowing and a
    // label being renamed, none of which the effect above can see.
    const host = strip.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const tab = host.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
      if (tab) setBar({ x: tab.offsetLeft, width: tab.offsetWidth });
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, [value]);

  const move = (delta: number) => {
    const at = items.findIndex((item) => item.id === value);
    if (at < 0) return;
    // Wrapping, because a tab strip is a ring: the right arrow on the last tab going
    // nowhere is the one behaviour a reader reports as the control being broken.
    const next = items[(at + delta + items.length) % items.length]!;
    onChange(next.id);
    // And the keyboard goes with it. Under roving tabindex the tab that was current becomes
    // `tabIndex -1` the moment the selection moves, so a strip that changed the selection
    // and left focus behind would park the keyboard on an element that is no longer a stop:
    // the next arrow key would still be answered, because the handler is on the strip, but
    // Tab would leave from nowhere the reader can see and a screen reader would go on
    // announcing the tab that is no longer selected.
    strip.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next.id)}"]`)?.focus();
  };

  return (
    <div
      ref={strip}
      className="glow-tabs"
      role="tablist"
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") move(1);
        else if (event.key === "ArrowLeft") move(-1);
        else return;
        event.preventDefault();
      }}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          data-tab={item.id}
          className="glow-tab"
          aria-selected={item.id === value}
          // One stop for the strip rather than one per tab, which is the tablist pattern:
          // Tab reaches the chosen tab and the arrows move within.
          tabIndex={item.id === value ? 0 : -1}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {item.badge === undefined ? null : (
            <span className="glow-tab-badge">{item.badge}</span>
          )}
        </button>
      ))}
      {/* Last, so the sibling combinator that paints it can reach it from the selected tab.
          `aria-hidden` because the selection is already on the tab itself. */}
      <span
        className="glow-tabs-underline"
        aria-hidden="true"
        style={
          bar === null
            ? undefined
            : { width: `${bar.width}px`, transform: `translateX(${bar.x}px)` }
        }
      />
    </div>
  );
}
