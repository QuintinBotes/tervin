/**
 * The twelve surfaces down the left edge, at 64 or at 220.
 *
 * This is the one rendering of `SURFACES` in the frame since the top bar's tab row went:
 * the six marked `primary` are drawn, and the other six are behind one More disclosure in
 * the same column, reachable from there, from the palette and from their chords. The
 * footer dock it replaces drew the same list as a row of labels, and the arithmetic is why
 * that could not survive twelve of them, `columns.test.ts` measured the row past the
 * window's right edge with the last surfaces in it drawn off screen. A column has as much
 * room as the window is tall.
 *
 * **The width is a preference and not a layout.** 64 with the icons alone, 220 with the
 * labels and the badges, nothing between, and `railExpanded` remembers which. The chevron
 * at the foot is the only control that moves it, which is what stops the edge becoming a
 * drag handle with a hundred and fifty-six positions nobody chose.
 *
 * **The badge is what is waiting on you, and the derivation is the dock's own.** `badgeFor`
 * decides which four surfaces can carry one and what each counts; this component derives
 * the counts and passes them, and a folded surface's count is carried by More while it is
 * closed, which the Glow `Rail` derives from the same items.
 *
 * **Two of the twelve have no icon in the design.** History and Debug are the design's
 * `DEEP` list, which is a pair of ids with no glyph beside them, so the two paths for them
 * are Tervin's own and live in `RAIL_ICONS` with the other ten rather than in a table here:
 * an icon set split across two files is how one of them comes to be drawn at a different
 * stroke.
 */

import { Rail, RAIL_ICONS, type RailItem } from "../design/glow";
import { badgeFor, SURFACES } from "../App";
import { threadsAwaitingPlan, threadsNeedingUser, useWorkspace } from "../lib/store";

export function SurfaceRail() {
  const s = useWorkspace();
  // Every badge input, derived here rather than passed in. One component reading the store
  // is one answer; a prop threaded down from `Shell` would be one answer and a copy.
  const counts = {
    awaitingPlan: threadsAwaitingPlan(s).length,
    // Agents rather than questions, because the badge sits beside the surface's name and
    // that surface's table has one row per agent. The same derivation the top bar's chip
    // and its live region read, so the three cannot disagree.
    waitingAgents: threadsNeedingUser(s).length,
    changed: s.gitStatus?.files.filter((f) => f.stage !== "untracked").length ?? 0,
    logErrors: s.unseenLogErrors,
  };

  const item = (surface: (typeof SURFACES)[number]): RailItem => {
    const badge = badgeFor(surface.id, counts);
    return {
      id: surface.id,
      label: surface.label,
      icon: <RailGlyph surface={surface.id} />,
      // Absent rather than zero, which is `badgeFor`'s own rule one level up: a badge
      // that is always there and sometimes says nothing teaches the eye to stop reading
      // it.
      badge: badge?.count,
      // The count as a sentence, for anyone who cannot see which label it sits beside.
      // `reads` and `title` come from one derivation in `badgeFor`, so a pointer and a
      // screen reader are told the same thing.
      name: badge ? `${surface.label}, ${badge.reads}` : undefined,
    };
  };

  return (
    <Rail
      items={SURFACES.filter((surface) => surface.primary).map(item)}
      more={{
        items: SURFACES.filter((surface) => !surface.primary).map(item),
        open: s.railMoreOpen,
        onToggle: () => s.setRailMoreOpen(!s.railMoreOpen),
      }}
      value={s.surface}
      onChange={(id) => s.setSurface(id as (typeof SURFACES)[number]["id"])}
      expanded={s.railExpanded}
      onToggle={() => s.setRailExpanded(!s.railExpanded)}
    />
  );
}

/**
 * One surface's glyph, in the stroke the icon set draws every surface icon at.
 *
 * Written here rather than reached for through a table of components because the set
 * exports the paths as data: `RAIL_ICONS` is keyed by surface id, so the icon and the route
 * are named the same thing, and a surface added to `SURFACES` without a glyph fails to
 * compile rather than drawing an empty box.
 */
function RailGlyph({ surface }: { surface: keyof typeof RAIL_ICONS }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      // The button beside it carries the surface's name, so the glyph says nothing: a
      // screen reader announcing an icon and a label would read the surface twice.
      aria-hidden="true"
    >
      <path d={RAIL_ICONS[surface]} />
    </svg>
  );
}
