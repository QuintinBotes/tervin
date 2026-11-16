/**
 * The surface navigation: two widths, 48px items, and a chevron at the foot.
 *
 * **64 and 220, and nothing between.** 64 is a 24px icon with 20px either side, the
 * narrowest a target can be and still be aimed at without care. 220 is what fits the longest
 * surface name, its badge and the air the design draws, with no label ever wrapping. A rail
 * that could be any width in between is a rail that has to decide what to truncate, and the
 * answer to that is always wrong for one label.
 *
 * **`aria-current` is one fact, not two.** The fill, the ink and the gradient bar are all
 * keyed on the same attribute a screen reader reads, so a rail that looks current and does
 * not say so is not a state this component can reach.
 *
 * **The label leaves the tree when the rail is collapsed rather than being hidden.** A
 * `<span>` at `width: 0` is still in the accessibility tree and still announced, so a
 * collapsed rail would read every surface name twice: once from the button's own label and
 * once from the text nobody can see. The button keeps its `aria-label` either way, which is
 * what makes the collapsed form answerable at all.
 *
 * **The badge is amber and it is a count of things waiting on you.** Not a count of what is
 * inside the surface, which is what a tab's badge is: two agents blocked on an answer is a
 * different claim from "Agents has two rows in it", and the colour is what tells them apart.
 *
 * **More is a disclosure, not a menu.** The items behind it are drawn in the rail's own
 * column under the control that opened them, in the same order every time, so they are
 * found where they were left; an overlay would be a second place for navigation to be.
 * Closed, it still draws the folded item you are on, because a rail with nothing marked
 * current is a window that does not say where you are. Closed, it also carries what the
 * hidden items' badges add up to, and its name says what each of them counts: folding an
 * item must not be a way to stop hearing that it is waiting on you.
 */

import type { ReactNode } from "react";
import { IconChevron } from "./icons";

export interface RailItem {
  id: string;
  label: string;
  /** The surface's glyph, drawn at 18 in a 24px box. `RAIL_ICONS` holds the twelve. */
  icon: ReactNode;
  /** How many things on this surface are waiting on you. Absent means none. */
  badge?: number;
  /**
   * What a screen reader announces, where the label and the badge are not the whole fact.
   *
   * A badge is a bare number and a number beside a word could be anything: "Review 3" is
   * what an item with a count announces as, and "Review, 3 changed files" is what it means.
   * The caller writes the sentence because only the caller knows what its own badge counts,
   * and the visible label stays the label: an `aria-label` beside visible words replaces
   * what the reader sees with what the author wrote, so this is for the case where the two
   * genuinely differ.
   */
  name?: string;
}

export interface RailMore {
  /** The items folded behind the control, in the order they are drawn when it is open. */
  items: RailItem[];
  open: boolean;
  onToggle: () => void;
}

export interface RailProps {
  items: RailItem[];
  /** The folded items and their disclosure. Absent, the rail is one flat list. */
  more?: RailMore;
  value: string;
  onChange: (id: string) => void;
  expanded: boolean;
  onToggle: () => void;
}

export function Rail({ items, more, value, onChange, expanded, onToggle }: RailProps) {
  // The current item is drawn whether or not More is open, so what is hidden is the rest.
  const hidden = more && !more.open ? more.items.filter((item) => item.id !== value) : [];
  const folded = more ? more.items.filter((item) => !hidden.includes(item)) : [];
  const waiting = hidden.filter((item) => item.badge !== undefined);
  const hiddenBadge = waiting.reduce((sum, item) => sum + (item.badge ?? 0), 0);

  const draw = (item: RailItem) => (
    <button
      key={item.id}
      type="button"
      className="glow-rail-item"
      // Written as the surface's own name rather than as `true`, which is the value
      // `aria-current` is specified with for navigation and is what a screen reader
      // announces as "current page" rather than as "true".
      aria-current={item.id === value ? "page" : undefined}
      // The label is the accessible name in both widths, because the visible text is
      // not there in one of them. `name` overrides it where the badge beside the
      // label is part of the fact and a bare count would not say what it counts.
      aria-label={item.name ?? item.label}
      onClick={() => onChange(item.id)}
    >
      <span className="glow-rail-bar" aria-hidden="true" />
      <span className="glow-rail-icon" aria-hidden="true">
        {item.icon}
      </span>
      {expanded ? (
        <>
          <span>{item.label}</span>
          {item.badge === undefined ? null : (
            <span className="glow-rail-badge">{item.badge}</span>
          )}
        </>
      ) : null}
    </button>
  );

  return (
    <nav className={`glow-rail${expanded ? " is-expanded" : ""}`} aria-label="Surfaces">
      <div className="glow-rail-items">
        {items.map(draw)}
        {more ? (
          <>
            <button
              type="button"
              className="glow-rail-item glow-rail-more"
              aria-expanded={more.open}
              aria-controls="glow-rail-folded"
              // Each hidden item's own sentence rather than a bare sum: "3" beside the
              // word More could be anything, and the items that would have said what it
              // counts are the ones not drawn.
              aria-label={["More surfaces", ...waiting.map((item) => item.name ?? item.label)].join(
                ", ",
              )}
              onClick={more.onToggle}
            >
              <span className="glow-rail-icon" aria-hidden="true">
                <IconChevron
                  className={`glow-rail-more-chevron${more.open ? " is-open" : ""}`}
                />
              </span>
              {expanded ? (
                <>
                  <span>More</span>
                  {waiting.length === 0 ? null : (
                    <span className="glow-rail-badge">{hiddenBadge}</span>
                  )}
                </>
              ) : null}
            </button>
            <div id="glow-rail-folded">{folded.map(draw)}</div>
          </>
        ) : null}
      </div>
      <div className="glow-rail-foot">
        <button
          type="button"
          className="glow-rail-toggle"
          // What it will do, not what the rail is. A control labelled "Expanded" is a
          // statement; a control labelled "Collapse the rail" is an offer.
          aria-label={expanded ? "Collapse the rail" : "Expand the rail"}
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <IconChevron
            className={`glow-rail-toggle-chevron${expanded ? " is-expanded" : ""}`}
          />
        </button>
      </div>
    </nav>
  );
}
