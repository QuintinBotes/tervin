/**
 * Every icon the Glow library draws, as inline SVG paths taken from the design files.
 *
 * No icon package is added. `lucide-react` is allowed by decision 35 and nothing here
 * needs it: the design draws its own glyphs, the paths are in
 * `docs/superpowers/specs/assets/claude-design/Tervin.dc.html`, and a package would give
 * this product a second set that looks nearly the same and is not the one the design was
 * drawn with. It would also be a dependency in the bundle for twenty-four glyphs.
 *
 * **Where each of these came from.** The ten surface icons are `Tervin.dc.html`'s `RAIL`
 * table, one entry per rail row, at its own 24-unit box with a 1.6 stroke and round joins.
 * The five role icons are the `ROLES` table beside it, at the same box. The rest are the
 * header's and the modal's, which the design draws in a 16-unit box at a 1.4 to 1.8 stroke
 * depending on the glyph; each is kept at the weight the design gives it rather than
 * normalised, because the two boxes are drawn at different sizes on screen and a single
 * stroke width would make one family look pressed and the other faint.
 *
 * **Every icon is `aria-hidden` and none of them is a label.** `docs/DESIGN.md` refuses an
 * icon standing in for a state word, and an icon that announced itself to a screen reader
 * would be the same substitution one layer down. The accessible name belongs to the
 * control: a rail row is a button whose label is "Board", and this is the picture beside
 * the word.
 *
 * **No colour is written here.** Every stroke and fill is `currentColor`, so an icon is the
 * colour of the thing it sits in, and a role's colour arrives as the `.glow-role-*` class
 * on the wrapper rather than as an attribute. `design/components.test.ts` scans this
 * directory for a literal.
 */

import type { CSSProperties } from "react";

/** What every icon takes: a size in px, and an optional class for the colour. */
export interface IconProps {
  /** The box, in px. Defaults to the size the design draws that icon at. */
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * The two boxes the design uses, and the stroke each is drawn at.
 *
 * A surface icon lives in a 24-unit box and is drawn at 18px in the rail; a chrome glyph
 * lives in a 16-unit box and is drawn between 12 and 15. Keeping the two apart is what
 * lets a path be copied out of the design file without rescaling it by hand, which is the
 * step that introduces an error nobody can see.
 */
const SURFACE_BOX = 24;
const CHROME_BOX = 16;

/** A stroked glyph: one or more `d` strings in a box, all in `currentColor`. */
function Stroked({
  box,
  width,
  d,
  size,
  className,
  style,
}: IconProps & { box: number; width: number; d: string[] }) {
  return (
    <svg
      width={size ?? box}
      height={size ?? box}
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      {d.map((segment) => (
        <path key={segment} d={segment} />
      ))}
    </svg>
  );
}

/** A filled glyph. Two of the eighteen are solid shapes rather than outlines. */
function Filled({ box, d, size, className, style }: IconProps & { box: number; d: string }) {
  return (
    <svg
      width={size ?? box}
      height={size ?? box}
      viewBox={`0 0 ${box} ${box}`}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <path d={d} />
    </svg>
  );
}

/* ---------------------------------------------------- the twelve surface icons */

/*
 * `RAIL` in `Tervin.dc.html`, in the order the rail draws them. The ids there are the
 * surface ids, so a row's icon and its route are named the same thing in both files.
 *
 * **Two of these are not in that table, and saying so is the point of this paragraph.**
 * The design's `DEEP` list is History and Debug as a pair of ids with no glyph beside
 * them, and the shell's rail draws all twelve surfaces rather than ten and a footnote. So
 * the two paths below are Tervin's own, drawn to the same 24-unit box and 1.6 stroke as
 * the ten above them: a clock turning back for the record of what was asked, and a bug for
 * the log. They live here rather than in the rail that needed them, because an icon set
 * split across two files is how one of them comes to be drawn at a different weight.
 */

export const RAIL_ICONS = {
  overview: "M4 13h7V4H4zM13 20h7v-9h-7zM4 20h7v-5H4zM13 9h7V4h-7z",
  board: "M4 4h6v16H4zM14 4h6v9h-6z",
  terminal: "M4 5h16v14H4zM7.5 9.5l2.5 2.5-2.5 2.5M13 15h4",
  agents:
    "M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11Zm-6 8.4c0-3 2.7-4.6 6-4.6s6 1.6 6 4.6M17 8.6a2.6 2.6 0 1 0 0-5.2M18.2 14.6c2 .5 3.3 1.8 3.3 3.8",
  specs: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4",
  review: "M6 3h8l4 4v14H6zM14 3v4h4M9 11.5l1.8 1.8 3.7-3.8",
  runs: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM10 8.5l5 3.5-5 3.5z",
  insights: "M4 20V9M9.5 20V4M15 20v-7M20.5 20v-11",
  ledger: "M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5",
  history: "M3.6 12a8.4 8.4 0 1 0 2.5-6M3 4v4.2h4.2M12 7.6V12l3.2 2",
  debug: "M9 6.4a3 3 0 0 1 6 0M8 9.4h8V15a4 4 0 0 1-8 0zM3.5 11.5h4.5M16 11.5h4.5M5 6.4l2.4 2M19 6.4l-2.4 2M5 18.4l2.6-2M19 18.4l-2.6-2",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.5 12c0-.4 0-.8-.1-1.2l2-1.5-2-3.4-2.3 1a7.5 7.5 0 0 0-2.1-1.2L14.6 3H9.4l-.4 2.7a7.5 7.5 0 0 0-2.1 1.2l-2.3-1-2 3.4 2 1.5a7.5 7.5 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7.5 7.5 0 0 0 2.1 1.2l.4 2.7h5.2l.4-2.7a7.5 7.5 0 0 0 2.1-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z",
} as const;

/** Which surface an icon belongs to. The keys of `RAIL_ICONS`, so the two cannot drift. */
export type RailIconName = keyof typeof RAIL_ICONS;

const surface = (name: RailIconName) => (props: IconProps) => (
  <Stroked box={SURFACE_BOX} width={1.6} d={[RAIL_ICONS[name]]} {...props} />
);

export const IconOverview = surface("overview");
export const IconBoard = surface("board");
export const IconTerminal = surface("terminal");
export const IconAgents = surface("agents");
export const IconSpecs = surface("specs");
export const IconReview = surface("review");
export const IconRuns = surface("runs");
export const IconInsights = surface("insights");
export const IconLedger = surface("ledger");
export const IconSettings = surface("settings");

/* ------------------------------------------------------------- the five roles */

/*
 * `ROLES` in `Tervin.dc.html`. The colour is deliberately not here: the design's table
 * carries a hex per role and this file may not, so the colour is `.glow-role-<id>` in
 * `glow.css` and the icon is drawn in `currentColor` inside it. That also means a role
 * icon inherits the ink of a disabled row rather than staying bright inside one.
 */

export const ROLE_ICONS = {
  planner: "M9 3h6v4H9zM3 17h6v4H3zM15 17h6v4h-6zM12 7v4M6 17v-3h12v3",
  coder: "M9 7l-4 5 4 5M15 7l4 5-4 5",
  tester: "M9 3h6M10 3v6l-4.6 9.2A1.5 1.5 0 0 0 6.7 21h10.6a1.5 1.5 0 0 0 1.3-2.8L14 9V3",
  reviewer: "M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6zM9 12l2 2 4-4",
  custom: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
} as const;

/** The five roles the design names. A sixth is a product decision and lands here first. */
export type Role = keyof typeof ROLE_ICONS;

/**
 * One role's glyph, in that role's colour.
 *
 * The colour class is applied here rather than left to the call site, because a role icon
 * drawn in the wrong role's colour is a mistake nothing else in the product would catch:
 * the glyphs are distinguishable and the colours are the thing a reader scans a list by.
 */
export function RoleIcon({ role, ...props }: IconProps & { role: Role }) {
  return (
    <Stroked
      box={SURFACE_BOX}
      width={1.6}
      d={[ROLE_ICONS[role]]}
      {...props}
      className={`glow-role-${role}${props.className ? ` ${props.className}` : ""}`}
    />
  );
}

/**
 * The same glyph in a filled tile, which is what the design actually draws beside a name.
 *
 * `Tervin.dc.html:176` is the Threads card's: a 24px box at a 7px corner filled with the
 * role's own colour, holding a 14px glyph at stroke 2 in the page's near-black. The design
 * draws the same tile twice more, on the Block header (`:221`) and on the mention row
 * (`:247`), which is why it is one component here rather than three call-site styles.
 *
 * **The glyph is a hole in the fill rather than a mark on it.** The tile's background is
 * `currentColor` — the role's colour, arriving as `.glow-role-*` exactly as `RoleIcon`'s
 * does — and the glyph is painted in the colour showing through. That is one declaration
 * each and it is why no colour is written here, which is the rule this file is scanned for.
 *
 * **Which near-black, and why it is the well's.** `glow.css` says it at the rule; the short
 * form is that the five role colours are the same five literals under all three chromes,
 * so the ink that reads on them is the same under all three too, and the well is the only
 * token in the set that is near-black in every chrome. `--tervin-accent-ink` is the
 * chrome's own answer to "ink on a saturated fill" and is the design's `#0A0B0F` exactly
 * under Glow — but it is white under Graphite and near-white under Paper, which on a
 * chrome-invariant cyan is about 1.7:1 and below the 3:1 a graphic is asked for.
 *
 * No `size`: the tile is the design's 24 and the glyph inside it the design's 14. A caller
 * that wants the glyph alone wants `RoleIcon`, which is what the tile is drawn around.
 */
export function RoleTile({ role, className, style }: Omit<IconProps, "size"> & { role: Role }) {
  return (
    <span
      className={`glow-role-tile glow-role-${role}${className ? ` ${className}` : ""}`}
      style={style}
    >
      {/* Stroke 2 rather than `RoleIcon`'s 1.6, which is the design's own figure and is
          not a normalisation away from it: the glyph is drawn at 14px inside a filled
          square instead of at 24 on the page, and the lighter stroke disappears into the
          fill at that size. */}
      <Stroked box={SURFACE_BOX} width={2} size={14} d={[ROLE_ICONS[role]]} />
    </span>
  );
}

/* ----------------------------------------------------------- the chrome glyphs */

/** The bell in the top bar. Two paths: the body, and the clapper under it. */
export function IconBell(props: IconProps) {
  return (
    <Stroked
      box={CHROME_BOX}
      width={1.4}
      d={["M4 6.6a4 4 0 0 1 8 0c0 3 1 3.9 1 3.9H3s1-.9 1-3.9Z", "M6.4 12.8a1.7 1.7 0 0 0 3.2 0"]}
      {...props}
    />
  );
}

/**
 * The branch glyph beside the repository's current branch.
 *
 * Three nodes and the two edges between them, which is the one icon here that is not a
 * single `path`: the circles carry no `d` and are written out rather than approximated as
 * arcs, because an arc that closes on itself renders differently across engines.
 */
export function IconBranch({ size, className, style }: IconProps) {
  return (
    <svg
      width={size ?? CHROME_BOX}
      height={size ?? CHROME_BOX}
      viewBox={`0 0 ${CHROME_BOX} ${CHROME_BOX}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <circle cx="4" cy="4" r="1.8" />
      <circle cx="4" cy="12" r="1.8" />
      <circle cx="12" cy="5.5" r="1.8" />
      <path d="M4 5.8v4.4M5.8 4H9a3 3 0 0 1 3 3v.2" />
    </svg>
  );
}

/** New: a plus. The design draws it in the tab strip and on an empty Threads column. */
export function IconPlus(props: IconProps) {
  return <Stroked box={CHROME_BOX} width={1.6} d={["M8 3v10M3 8h10"]} {...props} />;
}

/** Close: a cross at the design's heavier 1.7, because it is a 14px target. */
export function IconClose(props: IconProps) {
  return <Stroked box={CHROME_BOX} width={1.7} d={["M4 4l8 8M12 4l-8 8"]} {...props} />;
}

/**
 * The disclosure chevron, pointing down.
 *
 * One direction only. The design rotates it by `transform` for the open state rather than
 * drawing a second path, which is also what keeps the two halves of a select from being
 * able to disagree about which way is closed.
 */
export function IconChevron(props: IconProps) {
  return <Stroked box={CHROME_BOX} width={1.6} d={["M4 6l4 4 4-4"]} {...props} />;
}

/** Search, in the palette's own header. A circle and the handle off it. */
export function IconSearch({ size, className, style }: IconProps) {
  return (
    <svg
      width={size ?? CHROME_BOX}
      height={size ?? CHROME_BOX}
      viewBox={`0 0 ${CHROME_BOX} ${CHROME_BOX}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  );
}

/**
 * The overflow affordance, and it is a character rather than a path.
 *
 * The design draws the kebab twice: as `⋮` on the task card, and as three SVG circles on
 * the Threads row's button. One spelling ships, and it is the card's, because
 * `Components.dc.html` is the pixel authority for components and that is what it draws.
 *
 * `⋮` is in neither bundled latin subset, so the platform supplies the glyph and its
 * advance is not this repository's to know. `design/glyphs.test.ts` records that against
 * the real `cmap`, and `.glow-glyph-kebab` gives it a fixed 14px slot so the fallback
 * cannot move what is beside it, the same treatment the tab's close affordance gets, for
 * the same reason.
 */
export function IconKebab({ className, style }: Omit<IconProps, "size">) {
  return (
    <span
      className={`glow-glyph-kebab${className ? ` ${className}` : ""}`}
      style={style}
      aria-hidden="true"
    >
      ⋮
    </span>
  );
}

/**
 * Warning: the triangle, not the circle.
 *
 * The design has both, a triangle in its icon set and a circle in the error banner, and
 * they are two different claims. A circle with a bar in it is an *error*: something failed.
 * A triangle is a *warning*: a condition that will bite. This is the triangle, and the
 * banner's circle arrives with the banner in the next task rather than being borrowed here
 * under the wrong name.
 */
export function IconWarning(props: IconProps) {
  return (
    <Stroked box={SURFACE_BOX} width={1.6} d={["M12 3 2 20h20L12 3ZM12 9v5M12 17v.2"]} {...props} />
  );
}

/** Play, from the run timeline's transport. Solid, as the design draws it. */
export function IconPlay(props: IconProps) {
  return <Filled box={CHROME_BOX} d="M4.5 3l8 5-8 5z" {...props} />;
}

/** Pause, its pair. Two bars at the same weight, so the control does not jump. */
export function IconPause(props: IconProps) {
  return <Filled box={CHROME_BOX} d="M4 3h3v10H4zM9 3h3v10H9z" {...props} />;
}
