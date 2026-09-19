/**
 * Tervin's colour, in two halves that used to be one.
 *
 * Until spec 20.4 a `Theme` fused the workspace chrome and the terminal's own sixteen
 * colours into a single object, and fifteen of them shipped. That made the terminal
 * background a property of the theme, which is what Paper Chrome forbids: **the well is
 * chrome-owned**, and a palette must not be able to break that.
 *
 * So there are now two types and they are chosen independently.
 *
 * 1. **{@link ChromeTheme}, exactly three.** Glow, Graphite and Paper: the same layout
 *    and the same type with a different token set. Everything the workspace draws itself
 *    with lives here, including the well's own background and outline, and every value is
 *    pinned rather than derived so that nothing about the chrome is a colour nobody
 *    chose. A component never branches on which chrome is active — only tokens do.
 *
 *    **Glow is the default and the design's own chrome**, and its glass, gradient and
 *    glow are a *superset* of the chrome tokens rather than a set of its own: the flat
 *    chromes fill every one of them with a flat answer. That is what keeps the rule in
 *    the paragraph above true. A token some chromes have and others do not is a branch
 *    somebody has to write, and the branch is the thing being forbidden.
 *
 * 2. **{@link TerminalPalette} — fifteen, and more can be added.** The sixteen ANSI
 *    colours plus the foreground and the cursor. This is not decoration: prompt
 *    frameworks such as oh-my-zsh, powerlevel10k, starship and spaceship draw
 *    themselves out of the ANSI palette, so **the palette is the user's prompt**. That
 *    is why the split keeps fifteen of these rather than collapsing to two — deleting
 *    palettes to satisfy a sentence about chrome would break every prompt in exchange
 *    for nothing.
 *
 * **A palette carries no background at all.** Not an optional one, not a defaulted one:
 * the field is gone, and `chrome.test.ts` asserts that no palette has grown one back.
 *
 * **There are two wells, and only one of them is the floor.** `tokens.well` is what a
 * shell draws into — `#0F0E13` under Graphite, `#0A0A0C` under Paper — and `tokens.wellAlt`
 * is what replaces it while a program owns the grid, `#050506` under both. Until this
 * change there was one well at `#050506`, which is the alt-screen value: the product was
 * already at the bottom of its range, had nowhere darker to go, and drew a full-screen
 * `vim` on exactly the same rectangle as the shell above it.
 *
 * So the rule moved rather than went. It used to read *the well is the darkest surface on
 * screen*; it now reads **the alt-screen well is the darkest colour any chrome writes**,
 * and `chrome.test.ts` holds that with no exceptions where the old one needed two. Under
 * Graphite the ordinary well is now *lighter* than `panel`, and that is the point rather
 * than a cost: a well is identified by being a bounded surface with its own ink, not by
 * being the darkest thing in the room, and a design with two wells needs the room to
 * distinguish them.
 *
 * The consequence an implementer meets first, and it is correct: **the selection colour
 * follows the chrome, not the palette.** Since the well is always dark, a selection
 * tinted from the palette would be tinted for a background the palette no longer owns.
 *
 * The ids are unchanged from the fused themes, so a workspace, a terminal profile or a
 * pane that stored one still resolves — with one exception. The `paper` palette was
 * renamed `parchment`, because "Paper" now names a chrome and one settings panel cannot
 * hold two incompatible meanings of the word. A stored `paper` does not resolve, which
 * `resolvePalette`'s `matched: false` is what reports rather than swallows.
 */

import { isHexColor, relativeLuminance } from "./contrast";

/** The 16 standard ANSI colours a terminal renders text with. */
export interface AnsiPalette {
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

/**
 * The workspace chrome, as design names.
 *
 * These are Paper Chrome's names, not the CSS property names — `applyChrome` maps one
 * onto the other in a single place and the mapping is written out there. The two sets
 * disagree in three places for a reason worth stating once: `panel2`, `line2` and `acc`
 * are what the brief calls `raised`, `hairline` and `accent`, and 167 call sites in this
 * repository already read the second set. Renaming a CSS property is a legitimate change
 * and it is not this one, so the design names stop at the edge of this module.
 *
 * Every value is a hex colour with no derivation behind it. Fourteen of the fifteen
 * fused themes mixed their secondary tokens out of four anchors, which kept each theme a
 * short list; with three chromes that trade is gone, and pinning them buys
 * something the mix could not — every colour the chrome writes can be *measured*, which
 * is what lets a test assert the alt-screen well is the darkest of them.
 */
export interface ChromeTokens {
  /** Main app background. */
  bg: string;
  /** Panels and surfaces. */
  panel: string;
  /** Raised surfaces: popovers, hovered controls, a selected row. */
  panel2: string;
  /** Dividers between regions. */
  line: string;
  /** Borders inside lists and panels, as opposed to between regions. */
  line2: string;
  /** Primary text. */
  ink: string;
  /** Secondary body text, between `ink` and `muted`. */
  ink2: string;
  /** Secondary information. */
  muted: string;
  /** Timestamps, keyboard hints, placeholder text. */
  dim: string;
  /** Focus, primary action, and the brand seam. */
  acc: string;
  /** Hover state on accent *text*: a link, a file path, an accent-coloured label. */
  accHi: string;
  /**
   * Hover state on an accent *fill*: the primary button, and anything else the accent
   * paints rather than writes.
   *
   * Split from `accHi`, which served both until a primary button's label went white.
   * The two roles want opposite directions under a dark chrome. Accent text on a
   * near-black surface gets more readable by lifting, which is what `accHi` does. An
   * accent fill carrying a light label gets more readable by darkening, and lifting it
   * took the label to 3.07:1. Under Paper both roles already darkened, which is why one
   * token had held: the divergence is Graphite's alone, and a token that is only wrong
   * on one chrome is still a token that is wrong.
   */
  accFill: string;
  /** Text drawn *on* the accent, which is the opposite of `ink`. */
  accInk: string;
  /** Overlay surface: palette, modals, menus. */
  overlay: string;
  /** Block row hover background. One step from the panel. */
  blockHover: string;
  /** The fill of an amber block: a pending approval, a plan awaiting a decision. */
  amBg: string;
  /** The outline of an amber block. */
  amLine: string;
  /** Text inside an amber block. */
  amInk: string;
  /** Warning, plan mode, pending review — the state colour itself. */
  amDot: string;
  /** Passing command or test state. */
  grn: string;
  /** Failure and destructive-action warnings. */
  red: string;
  /**
   * The terminal well: the surface a shell draws into.
   *
   * Chrome-owned rather than palette-owned so that no palette, shipped or authored, can
   * put a light rectangle in the middle of the workspace. That is the whole of what the
   * ownership rule protects — it is **not** a claim that this is the darkest colour here,
   * which it no longer is under Graphite. See `wellAlt`, which is.
   */
  well: string;
  /**
   * The alt-screen well: what `well` becomes while a program owns the grid.
   *
   * The floor, and the one ordering claim the chrome still makes: nothing any chrome
   * writes is as dark as this. `vim`, `less` and `top` take the whole rectangle and stop
   * Tervin recording it, and the surface going darker is what says so before any word
   * does — which only works if there is somewhere darker to go, and until this token
   * existed there was not.
   *
   * The same value under all three chromes, unlike `well`. Under Graphite and Glow that
   * is the design's
   * own pair; under Paper it is the consequence of Paper's well not having migrated to
   * white yet, so the two wells there are one step apart rather than the design's full
   * inversion. `docs/DESIGN.md` says so where a reader will meet it.
   *
   * **There is a second reader and it is not a pane: the Glow diff view sits on this
   * value.** `Components.dc.html` draws the diff container on its own `--wellalt`, so the
   * choice is the design file's rather than the stylesheet's, and it is recorded here
   * because the name says *alt screen* and the second reader is not one. The argument that
   * makes it consistent is the ordering claim above: a diff is somebody's source, read the
   * way a full-screen program's grid is read, and the floor is the ground the product uses
   * to say that. `.glow-diff` in `design/glow/glow.css` carries the same sentence.
   */
  wellAlt: string;
  /**
   * The well's outline.
   *
   * Equal to `well` under Paper, and that is deliberate rather than a copy error: against
   * light chrome a dark slab needs no outline, because the value gap already draws the
   * edge and a lighter rim around a dark rectangle reads as a bevel.
   *
   * Under Graphite it is one step *below* the well rather than above it, which is the
   * half that inverted when the well lifted off the floor. The well used to be the floor
   * and needed a lighter rim to have any edge at all against near-black chrome; it now
   * sits above `bg` and `panel`, so the value gap draws the edge on its own and this is a
   * seam between the slab and the page under it rather than a rim around it.
   */
  wellLine: string;
  /**
   * The well's interior: a bar Tervin draws *on* the well, one step up from it.
   *
   * The sticky command header, the broadcast and secure-input marks, the scrollback
   * strip. Before spec 20.5 each of those mixed its fill out of `well` and `ink`, which
   * lifts under Graphite and *darkens* under Paper — the chrome's ink is near-black
   * there — so under the light chrome the well's own furniture sank into it.
   */
  wellRaised: string;
  /** An edge inside the well: the hairline under a bar, the border of a control on one. */
  wellHairline: string;
  /** Text on the well drawn by Tervin rather than by the program: a command, a title. */
  wellInk: string;
  /** Secondary text on the well: a count, a label, a hint. */
  wellInk2: string;
  /**
   * The quietest text on the well: a Block's chevron, its duration, a gutter figure.
   *
   * `#7C7E8C` is the design's own `--mut`, and the well is where that hex belongs. On the
   * chrome's panel the same value measures 4.4752 and misses AA, which is why
   * `ChromeTokens.muted` is two steps brighter; on the Block card it is 4.68 and on the
   * raised bar 4.57, because the well is a darker ground than the chrome around it. The
   * two inks are not a duplicate of each other — they are the same ink measured against
   * two different surfaces, and only one of them had to move.
   */
  wellMuted: string;
  /**
   * The accent inside the well: a focused pane's hairline, the vi cursor, the file-drop
   * ring, and the two colours `searchPane` hands to xterm.js for a match.
   *
   * **Focus, and not state** — those were one token until the v3 fidelity pass and the
   * split is what `wellRunning` below is. Every reader here draws a mark *over* somebody's
   * program output, which is why `contrast.test.ts`'s
   * `no_slot_a_program_can_pick_is_painted_the_hue_of_the_chrome_around_it` measures this
   * token and not `acc`: a hairline a reader cannot tell from a `cyan` a program printed
   * is a hairline that says nothing. It sits 31 degrees off the nearest palette slot.
   */
  wellAcc: string;
  /**
   * A running Block's accent bar and its state dot.
   *
   * Separate from `wellAcc` because the design draws this cyan and the hue check refuses
   * cyan for anything drawn over program output: `#22D3EE` is **three degrees** from the
   * palette's `brightCyan` and four from its `cyan`. A Block's bar is Tervin's own card
   * furniture in the gutter rather than a mark laid over a program's rows, so it can take
   * a hue the hairline cannot.
   */
  wellRunning: string;
  /** The state colour inside the well: an unechoed read, a session that has stopped. */
  wellAmber: string;
  /**
   * A Block's card: the ground the well tints a command's own rows with.
   *
   * One step above every chrome's well and below `wellRaised`, so a card lifts off the
   * grid and a bar drawn *on* a card still lifts off that. It is the design's own
   * `rgba(18, 19, 26, 0.55)` written opaque, because the value reaches the screen through
   * xterm's `IDecorationOptions.backgroundColor`, which takes `#RRGGBB` and masks the
   * alpha byte off (`CellColorResolver` in `@xterm/addon-webgl`, `rgba >> 8 &
   * RGB_MASK`). The glass the design draws the card in lives on the panel around the
   * well instead; see `.glow-well`.
   *
   * Interior, so it is the same colour under all three chromes. The obvious alternative
   * was each chrome's own `blockHover`, and Paper's is `#F4F4F7`: a near-white tint
   * painted *behind* terminal glyphs that every palette draws light, which is output
   * nobody can read.
   */
  wellCard: string;
  /** A command that ended well, inside the well. The Block pill's dot, and nothing else yet. */
  wellGreen: string;
  /** A command that failed, inside the well. Its pair. */
  wellRed: string;
  /**
   * A file path inside the well, which is the one thing here drawn in the accent's stead.
   *
   * Cyan rather than `wellAcc`'s `#8B5CF6`, because `CLAUDE.md`'s list of instant rejects
   * ends on the exception that makes this token necessary: *the one accent-as-text
   * exception is cyan on file paths*. A separate name rather than a second reader of a
   * role colour that happens to be the same cyan today: a role is the agent's and this is
   * the well's, and either may move.
   */
  wellPath: string;
  /**
   * Selection inside the well.
   *
   * Translucent rather than opaque, and the one value here that is not a hex colour: it
   * is handed to xterm.js, which composites it over whatever the cell already holds, so
   * text stays readable under a selection without the palette having to know about it.
   * It is not written as a custom property — nothing in any stylesheet reads it.
   */
  selection: string;
  /**
   * Selection inside the well while the pane does not have focus.
   *
   * The same hue at roughly half the alpha, and it exists because the alternative is not
   * "no inactive colour" — it is xterm.js's own default, a flat grey that has nothing to
   * do with any chrome. A split with a selection in each pane drew one violet and one
   * grey, and the grey read as a different kind of thing rather than as the same
   * selection somewhere else.
   *
   * Translucent and unwritten as a custom property for the same two reasons `selection`
   * is; `chrome.test.ts` names both rather than leaving the second as a gap somebody
   * would later close by writing it.
   */
  selectionInactive: string;

  /*
   * ------------------------------------------------------- the Glow superset
   *
   * Everything below arrived with the third chrome, and every one of them is required
   * of all three. That is the whole shape of the decision: Glow's glass, gradient and
   * glow are a *superset* of the chrome tokens rather than a set of their own, and the
   * flat chromes fill them with flat values, because the alternative is a component
   * asking which chrome is on. A component never branches on the chrome; only tokens
   * do, and a token that exists under one chrome and not the others is a branch waiting
   * to be written.
   *
   * So each of the three answers below is a value rather than an absence, and each has
   * a reason: glass is the panel colour under a flat chrome because nothing is behind
   * it to blur; gradient is the accent because a flat chrome has one accent and no
   * blend; the glows are `none` because a flat chrome never glows.
   *
   * Seventeen of them are not colours at all (the count `chrome.test.ts`'s `NOT_A_COLOUR`
   * holds), which is new here and is why
   * `chrome.test.ts` now names them rather than requiring every written value to be a
   * hex: a length, a filter and a box-shadow cannot be held above the well's floor and
   * are listed there as `NOT_A_COLOUR` instead of being quietly skipped.
   */

  /**
   * The panel fill, including its alpha under Glow.
   *
   * Separate from `panel`, which stays opaque and stays the colour a measurement is
   * taken against: `panel` is what this glass resolves to over a flat backdrop, so the
   * pair is one surface written twice rather than two surfaces. Under Paper and Graphite
   * it *is* `panel`, because nothing sits behind a flat chrome's panel to show through.
   */
  glass: string;
  /**
   * The idle border of a glass surface.
   *
   * Under Glow a hairline of white at low alpha, which is how a near-black glass panel
   * gets an edge without a second colour; under the flat chromes it is `line2`, the
   * border those chromes already draw inside a panel, so a component asking for the
   * glass edge gets the right edge everywhere.
   */
  glassBorder: string;
  /**
   * The backdrop filter a glass surface applies, or `none`.
   *
   * `none` under the flat chromes because there is nothing to blur: their panels are
   * opaque. The design's own sentence is the reason this is a token rather than a
   * literal at each call site: blur over a flat background is invisible, so glass reads
   * only where something is actually behind it, and `chrome.test.ts` holds the list of
   * surfaces allowed to declare it.
   */
  glassBlur: string;
  /**
   * The accent as a fill: a blend under Glow, a flat colour under the others.
   *
   * The one token here that is a different *kind* of value per chrome, and deliberately
   * so. Glow's accent is cyan to violet at 135 degrees; a flat chrome has one accent and no
   * blend, so it fills this with `acc` and every call site that paints the accent gets a
   * flat field instead of a gradient with nothing said. What governs where it may be
   * read is not the token but the selector, and that is
   * `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector`.
   */
  gradient: string;
  /** The glow a running element casts, or `none`. Cyan is the design's running colour. */
  glowCyan: string;
  /** The glow a selected or focused element casts, or `none`. */
  glowViolet: string;
  /** The glow a waiting or pending chip casts, or `none`. */
  glowAmber: string;
  /**
   * How much of the mark's glow shows at rest: `0.9` under Glow, `0` under the others.
   *
   * The mark is one of the three elements `design/live.ts` lets carry the accent at rest,
   * and section 15 of the v3 specification draws it with a blurred copy of itself behind
   * the crisp one. A component may not ask which chrome is on, so the blurred copy is in
   * the SVG under every chrome and this is what decides whether it shows. **The flat
   * chromes write `0` because a flat chrome never glows**, which is the same answer they
   * give the three `glow*` box-shadows, in the one form an SVG group can take it.
   */
  /**
   * How the wordmark image sits on the chrome's ground.
   *
   * The design's own asset is dark art on a near-black rectangle with no true alpha, so
   * keying it out is lossy in both directions: keyed toward white it ships pale, and
   * unpremultiplied it ships too bright. Both were tried. `screen` lets the near-black
   * ground disappear into a dark chrome without touching the art, and Paper writes
   * `normal` because screening onto a light ground would erase the mark instead.
   */
  markBlend: string;
  markGlow: string;
  /**
   * The same, while the pointer is on the mark: `1` under Glow and `0` under the others.
   *
   * A second token rather than a literal `1` in the hover rule, and the flat chromes are
   * the whole reason. A fixed `1` would light a blurred copy of the mark under a chrome
   * that has no glow at all, which is a chrome branch written as a stylesheet rule instead
   * of as an `if`. The design asks for 0.9 at rest and full on hover *under Glow*; under a
   * flat chrome the honest hover value is the resting one.
   */
  markGlowHover: string;
  /**
   * The wash behind a modal.
   *
   * A token now, where it was one fixed literal in `.overlay-scrim`. It became a token
   * because Glow's scrim is deeper than the flat chromes' and the reason the literal
   * existed does not forbid that: what it was guarding against is a scrim *mixed from a
   * chrome colour*, which inverts under a light chrome. A value each chrome pins is a
   * different thing from a value derived from the chrome, and `geometry.test.ts` still
   * measures the ink against every surface the chrome paints.
   */
  scrim: string;
  /** The tint on an added diff row: 14% of this chrome's green over the surface under it. */
  diffAdd: string;
  /** The tint on a removed diff row: 14% of this chrome's red, the same way. */
  diffDel: string;
  /**
   * The five agent roles, as colours.
   *
   * The same five hexes under all three chromes, and that is the decision rather than an
   * oversight: a role's colour is the role's, not the chrome's. A Planner card that
   * changed hue with the furniture would make the colour a decoration; the design gives
   * one set and all three chromes take it. They are still per-chrome fields rather than
   * a module constant so that a chrome which one day cannot carry them says so in the
   * only place a chrome says anything.
   */
  /**
   * The ink on a filled role tile — the glyph, punched out of the role's own colour.
   *
   * Chrome-invariant like the five role colours themselves, and argued where they are
   * defined. Never `accentInk`, which inverts between the chromes while a role's colour
   * does not.
   */
  roleInk: string;
  rolePlanner: string;
  /** See `rolePlanner`. */
  roleCoder: string;
  /** See `rolePlanner`. */
  roleTester: string;
  /** See `rolePlanner`. */
  roleReviewer: string;
  /** See `rolePlanner`. The colour of a role the product did not name. */
  roleCustom: string;
  /** A card at rest, or `none`. The flat chromes cast no shadow below an overlay. */
  elevation1: string;
  /** A card under the pointer, or `none`. */
  elevation2: string;
  /**
   * A modal, and the one elevation the flat chromes have.
   *
   * `docs/DESIGN.md` allowed exactly one shadow and it was an overlay's; that value is
   * this rung under Paper and Graphite, so nothing about what those chromes draw moved
   * when the scale arrived. Glow's is deeper because it is cast on a near-black page.
   */
  elevation3: string;
  /**
   * The five corners, identical under all three chromes.
   *
   * Geometry is global by decision: the three chromes are one layout and one type scale
   * with different token sets, so a corner that moved with the chrome would make a
   * screenshot under one of them stop describing the others. They are chrome tokens
   * anyway because that is the set `applyChrome` writes and `design-doc.test.ts` reads
   * back, and a radius defined outside it is one the document is not asked to hold.
   */
  radiusPanel: string;
  /** See `radiusPanel`. */
  radiusCard: string;
  /** See `radiusPanel`. Also the status dot, which is round at 6px across. */
  radiusChip: string;
  /** See `radiusPanel`. */
  radiusModal: string;
  /** See `radiusPanel`. */
  radiusButton: string;
}

/**
 * One of exactly three chrome themes.
 *
 * `appearance` is the chrome's, and after the split it is the only appearance in the
 * product: a palette has no light or dark of its own because it is always drawn on a
 * dark well.
 */
export interface ChromeTheme {
  id: string;
  name: string;
  /** Drives `prefers-color-scheme` and the window's own light/dark. */
  appearance: "dark" | "light";
  /** One line on what this chrome is for. */
  note: string;
  tokens: ChromeTokens;
}

/**
 * A terminal palette: what programs draw with, and nothing else.
 *
 * No background. See the module docblock — the field is gone rather than optional, and a
 * test asserts it stays gone.
 */
export interface TerminalPalette {
  id: string;
  name: string;
  /** One line on what this palette is for. Shown in the picker. */
  note: string;
  /**
   * The background these hues were chosen against.
   *
   * A statement about the palette, not about the chrome — which is why it is not called
   * `appearance` any more. Four of the fifteen were drawn for a light page, and on
   * Tervin's dark well their sixteen hues read low. Keeping the fact in the type is what
   * lets the picker say so at the point of choice rather than leaving it to be
   * discovered in a terminal that has gone quiet.
   */
  drawnFor: "dark" | "light";
  /** Default text colour in the well. */
  foreground: string;
  /** Cursor colour. */
  cursor: string;
  ansi: AnsiPalette;
}

/**
 * The Tervin palette from the brand system.
 * Kept as named constants so the brand values appear exactly once.
 */
export const BRAND = {
  /** The application background: the darkest thing the chrome itself paints. */
  ink950: "#08080A",
  /** Panels sitting on it. */
  ink900: "#0D0D10",
  /** Raised: overlays, and the surface a hovered row lifts to. */
  ink800: "#141418",
  /**
   * A separating line, and the hairline under it.
   *
   * The redesign writes these as `rgba(255,255,255,.13)` and `.07`; they are composited
   * over the application background and written out, because every other colour in this
   * file is a flat value and a chrome that mixed the two would have some lines that move
   * with what is behind them and some that do not.
   */
  line: "#28282A",
  hair: "#19191B",
  ink: "#F4F4F6",
  /** Terminal output and secondary body text. */
  ink2: "#C6C6CE",
  muted: "#8D8D99",
  /**
   * Timestamps, keyboard hints, placeholders.
   *
   * `#5E5E6A` for one release, and it was the least readable colour in the product. It
   * measured 2.87:1 on `overlay` through 3.13:1 on `bg`, which is under AA and under the
   * 3:1 large-text bar on four of the five chrome surfaces, and it is drawn at
   * `--text-chip`, the 10.5px floor. A key cap, a badge count and every timestamp were
   * set in it. `#80808B` takes the worst surface to 4.71:1 and the rest to 4.86 through
   * 5.12, so the token clears AA everywhere it is drawn.
   *
   * It stays a step below `muted`, which is the point of having both: 4.97:1 against
   * muted's 5.92:1 on `panel`. The step is smaller than it was, and that is the cost.
   * Three levels of quiet ink cannot all be quiet when the quietest one has to be
   * legible at ten and a half pixels, and of the two ways to resolve that, moving the
   * colour is the one that does not require auditing every call site for size.
   */
  dim: "#80808B",
  /**
   * The brand accent, and it is violet rather than the indigo it was.
   *
   * `#6E7BFF` for one release, replaced deliberately and with a cost that is measured
   * rather than glossed: violet reaches this hue by dropping the green channel from 123
   * to 92, green carries 0.7152 of relative luminance, and the accent therefore falls
   * from 5.20:1 to 3.93:1 against the surface it reads weakest on. That is under AA and
   * above AA large. Six pairs went with it — the five chrome surfaces the accent is drawn
   * as text on, and `accent-ink` on the accent itself at 4.28:1, which is a primary
   * button's label. `contrast.test.ts` enumerates every one of them with its measurement
   * beside it, which is what this project does with a colour that reads low: name it, not
   * move the threshold under it.
   */
  accent: "#625CFF",
  /**
   * The hover, one lift above the accent — `#8B95FF` was the indigo's and this is the
   * violet's. It is the value the spec also names for the terminal cursor, which is not a
   * coupling: a cursor is the palette's and this is the chrome's, and they are written out
   * separately so either can move without dragging the other.
   */
  accentHi: "#8B84FF",
  green: "#4ADE80",
  /**
   * Caution and failure, and the one deviation in this palette.
   *
   * **The redesign defines neither.** Its whole set is a neutral ramp, an indigo accent
   * and a green; there is one warm value in the entire document and no token, pair or
   * background/line/ink set behind it. The product needs them in a hundred and
   * forty-five places, and the ones that matter are the sentences the honesty rule
   * exists for — *Tervin cannot block this action*, *Tervin could not have stopped
   * this*, *the agent has stopped waiting for this one*. A palette with no colour for
   * those makes the sentence saying Tervin could not enforce something look exactly
   * like the sentence saying it did.
   *
   * So these two are carried over from Paper Chrome unchanged rather than invented, and
   * that is deliberately visible: they are warm values chosen against warm graphite and
   * they will read as slightly foreign against a cool near-black. That is the correct
   * state for a deviation — noticeable, and cheap to correct once the redesign says what
   * a caution colour is. Inventing two colours here would make the gap invisible and
   * permanent.
   */
  amber: "#D5AB68",
  red: "#D77D79",
} as const;

/** Paper: the light chrome. */
export const PAPER_CHROME_ID = "paper";
/** Graphite: the flat dark chrome. */
export const GRAPHITE_CHROME_ID = "graphite";
/** Glow: the near-black glass chrome the v3 design is drawn in, and the default. */
export const GLOW_CHROME_ID = "glow";

/**
 * The five agent roles, as one set shared by every chrome.
 *
 * Spread rather than written three times, for the reason `WELL_INTERIOR` gives about
 * copies of a value that must not differ. What makes them shareable is a decision and not
 * an arithmetic accident: a role's colour is the role's, not the chrome's, so a Planner
 * card is the same blue under Paper as under Glow. The design gives one set and all three
 * take it.
 *
 * They are hexes rather than references to `acc` and friends even where they coincide,
 * because a role and an accent are different subjects: `roleCoder` and Glow's cyan are
 * the same value today and either may move without the other.
 */
const ROLE_COLOURS = {
  /**
   * The ink drawn *on* a role's own colour: the glyph punched out of a filled role tile.
   *
   * Here rather than beside the chrome's inks, and for the reason the five below are here:
   * the grounds it is measured against are the role's and not the chrome's, so an ink that
   * varied per chrome would be answering a question nobody asked. `--tervin-accent-ink`
   * was the obvious candidate and is wrong — it is `#0A0B0F` under Glow and white under
   * Graphite and Paper, which on `roleCoder`'s cyan is about 1.7:1 against the 3:1 a
   * graphic needs.
   *
   * `#0A0B0F` is the design's own, and the narrowest of the five pairs is the reviewer's
   * violet at 4.65 — over the 4.5 a small label would need, on a mark that only needs 3.
   * It replaced `--tervin-well`, which cleared too but is a *ground*: the glyph would have
   * changed colour when a well moved, for no reason anybody could have stated.
   */
  roleInk: "#0A0B0F",
  rolePlanner: "#5B8DEF",
  roleCoder: "#22D3EE",
  roleTester: "#4ADE80",
  roleReviewer: "#8B5CF6",
  roleCustom: "#B8BAC6",
} as const;

/**
 * The five corners, as one set shared by every chrome.
 *
 * Geometry is global: three chromes, one layout, one type scale, one radius scale. A
 * corner that moved with the chrome would make a screenshot under one of them stop
 * describing the others, which is the same argument the well's interior is pinned on.
 *
 * These are the design's own five and they do not map onto `base.css`'s `--radius-*`
 * block, which is a different scale with different names; the two exist side by side
 * until the components that read these arrive.
 */
const RADII = {
  radiusPanel: "12px",
  radiusCard: "10px",
  radiusChip: "6px",
  radiusModal: "16px",
  radiusButton: "8px",
} as const;

/**
 * What a chrome with no glass and no glow fills the material tokens with.
 *
 * Shared by Paper and Graphite because the two agree exactly here, and written once for
 * the reason the two sets above are. Every value is an answer rather than an absence:
 * there is nothing behind a flat chrome's panel to blur, a flat chrome never glows, and
 * the one shadow `docs/DESIGN.md` used to allow is elevation 3 with the other two rungs
 * empty. The scrim is the literal `.overlay-scrim` carried for the whole life of the
 * two-chrome split, now held as a token so Glow can be deeper without either of these
 * moving.
 */
const FLAT_MATERIAL = {
  glassBlur: "none",
  glowCyan: "none",
  glowViolet: "none",
  glowAmber: "none",
  // The mark's glow, at rest and under the pointer, in the one form an opacity can say
  // `none`. Both are zero for the same reason the three box-shadows above are: a flat
  // chrome never glows, and it does not start glowing because a pointer arrived.
  //
  // `markBlend` is deliberately not here. It answers how dark the ground is rather than
  // whether the chrome glows, and Graphite is flat and dark at once, so grouping it with
  // the glows would have made every flat chrome stop screening.
  markGlow: "0",
  markGlowHover: "0",
  scrim: "rgba(4,4,6,0.42)",
  elevation1: "none",
  elevation2: "none",
  elevation3: "0 24px 60px rgba(4,4,6,0.28)",
} as const;

/**
 * What the inside of the well is drawn with, under every chrome.
 *
 * Paper Chrome's one idea has a second half that outlived the first: the well does not
 * move with the chrome, so a screenshot of output is the same artefact under Paper as
 * under Graphite. Everything Tervin draws inside the well — a strip, its hairline, its
 * text — is part of that artefact, so it is graphite under a light chrome too. The values
 * are the ones the design brief pins for well content, and they are not invented: they are
 * `tervin-dark`'s, which is what the brief was written against.
 *
 * Spread into every chrome rather than written out three times, because copies of a value
 * that must not differ is a drift waiting to happen; and held in `ChromeTokens` rather
 * than in `base.css` even though no chrome varies it, because `chrome.test.ts` measures
 * everything `applyChrome` writes against the alt-screen well. A well-interior colour
 * defined outside that set could go below the floor with nothing to catch it.
 *
 * `wellAcc` and `wellAmber` are the same two constants `searchPane` hands to xterm.js
 * for its match decorations, for the same stated reason: a highlight tinted for light
 * chrome is a dark mark on a dark background.
 */
const WELL_INTERIOR = {
  // The redesign's `--raised` and not its `--panel`, and it moved up one rung when the
  // ordinary well did. A bar Tervin draws on the well is one step above whichever well is
  // under it; at `ink900` it was one step above `#050506` and one step *below* the lifted
  // well, so every strip in the product would have sunk into the shell's well the moment
  // that well lifted. The interior is shared between the chromes and between the two
  // wells, so the binding case is the lightest well any chrome writes — Graphite's
  // `well`, which at `#0F0E13` is still a rung under this.
  wellRaised: BRAND.ink800,
  wellHairline: BRAND.hair,
  wellInk: BRAND.ink,
  wellInk2: BRAND.ink2,
  wellMuted: "#7C7E8C",
  // `BRAND.accent` was `#625CFF`: not Glow's accent, not any chrome's, a third violet
  // nothing else in the product wrote, and against the Block card it measured 3.96 — the
  // worst-contrast ink in the well and under AA. Glow's own accent is the same family,
  // clears AA everywhere the old one did not, and keeps the 31 degrees off the nearest
  // palette slot that the hue check requires.
  wellAcc: "#8B5CF6",
  // The design's cyan, and the reason it is not `wellAcc`: see `ChromeTokens.wellRunning`.
  wellRunning: "#22D3EE",
  // Amber and red are the design's too, so the four states come from one source rather
  // than two. `wellGreen` did not move: `#4ADE80` already is the design's.
  //
  // All of them shared across the three chromes on purpose. The well is its own surface
  // under every chrome — Paper's is `#0A0A0C` — so a state in the well does not change
  // colour because the furniture around it did.
  wellAmber: "#F5B860",
  // The design's own card fill, opaque. `Tervin.dc.html` line 216 draws a Block on
  // `rgba(18, 19, 26, 0.55)`; 18/19/26 is `#12131A`, which was Glow's `panel` while that
  // token carried the written spec's value and is not the same colour as the mockup's
  // `--panel`: a Block is a card in the well, not a panel on the page. The binding
  // ordering is the same one `wellRaised` states: it has to sit above the lightest well
  // any chrome writes, Graphite's `#0F0E13`, and below `wellRaised` so a strip drawn on
  // a card still lifts off it.
  // `Tervin.dc.html:216` draws a Block on `rgba(18,19,26,0.55)` over the well, and this is
  // that, composited over Glow's `#0D0E14`. It was `#12131A`, which took 18/19/26
  // *uncomposited* and so was a step lighter than the card the design actually shows. The
  // ordering this token's own argument defends still holds: above Graphite's `well` at
  // `#0F0E13` and below `wellRaised` at `#141418`, so a strip drawn on a card still lifts.
  wellCard: "#101117",
  // A Block ends one of two ways and the well had a colour for neither. `wellAmber` is
  // already spoken for by "Tervin stopped watching", which is a third thing.
  wellGreen: BRAND.green,
  wellRed: "#F0716B",
  // Glow's gradient begins on this cyan and `roleCoder` is the same value; neither is
  // what this means. See `ChromeTokens.wellPath`.
  wellPath: "#22D3EE",
} as const;

export const CHROMES: ChromeTheme[] = [
  {
    id: GLOW_CHROME_ID,
    name: "Glow",
    appearance: "dark",
    note: "Near-black glass, with gradient and glow reserved for what is live.",
    tokens: {
      bg: "#0A0B0F",
      // The opaque colour under the glass, and not a second surface: `glass` is this
      // value at 0.82 over `bg`, so a measurement taken on `panel` is a measurement of
      // the same field. The pair exists because a ratio needs an opaque colour and a
      // `backdrop-filter` needs an alpha, and one string cannot be both.
      //
      // **It was `#12131A` and the pair was at 0.72, which came from the written spec
      // rather than from either mockup.** Both design files write
      // `--panel: rgba(23,25,34,0.82)` at their first line. Composited over this page the
      // spec's value lands on `#101117`, a step of +6/+6/+8 off the page; the mockup's
      // lands on `#15161F`, +11/+11/+16. A card in the design is a pane lying on the page
      // and ours was very nearly the page, which is what the owner was looking at. A
      // colour is a pixel, so the mockup wins it.
      panel: "#171922",
      // The four greys below, `overlay` and `blockHover` are not in the design files.
      // They are chosen here to sit one step from their neighbours, and
      // `contrast.test.ts` measures them: the design gives a page, a glass panel and
      // three inks, and the product needs a sunk surface, two weights of rule, a third
      // grey and a hovered row as well.
      //
      // **This one sits between the page and the panel and not above them, which is the
      // same correction Graphite's `panel2` carries and is worth making twice.** Paper
      // Chrome's `panel2` is a *recess*: `--tervin-raised` is what the CSS calls it and
      // 167 call sites read that name, but what it paints is the status rail and the
      // sunk band, and a rail is a floor. The obvious value here is `#171922`, which is
      // the opaque form of the glass in both design files and is now `panel` itself.
      // Taking it makes the floor the brightest surface Glow writes, which is what
      // `never_makes_the_floor_the_brightest_surface_any_chrome_paints` caught the last
      // time this mapping was made. It costs a contrast finding as well: `muted` on the
      // rail measures 4.36 there and 4.75 here.
      panel2: "#0E0F16",
      // The design draws one border and one only, `--bd: rgba(255,255,255,0.09)`, which
      // over this page resolves to `#202125`. The old `#232530` was +3/+4/+11 off that,
      // and the extra eleven steps of blue are why every hairline in the chrome read
      // cooler than the mockup: this token is the top bar's bottom rule, the rail's right
      // rule, a chip's edge, a ghost button's and the search field's.
      line: "#202125",
      line2: "#1B1C25",
      ink: "#F2F3F7",
      ink2: "#B8BAC6",
      // The design's `--mut` is `#7C7E8C`, and on the panel a reader actually sees it
      // measures 4.4752 where AA asks for 4.5. **Tervin does not ship the design's own
      // miss on an ink whose entire job is a ratio.** Two steps per channel is 4.5998 and
      // is not a colour anybody can tell apart from the design's at any size; a lighter
      // panel would have taken it further down and the panel is the pixel the reader is
      // looking at, so the ink is the half of the pair that moves. On the page it reads
      // 5.03.
      muted: "#7E808E",
      // A step below `muted`, chosen here rather than given: see `panel2`.
      dim: "#6B6D7A",
      // The gradient's second stop, drawn flat. Cyan is the first, and it is the running
      // colour rather than the accent, which is why the accent is the violet end.
      acc: "#8B5CF6",
      accHi: "#A78BFA",
      accFill: "#7C4FE8",
      // The page, and under this chrome that is the honest reading: text on the accent is
      // a hole in the accent, and the hole is the colour the chrome sits on. Unlike
      // Graphite, where the same reading measured 4.28:1 and had to go white, the violet
      // here is light enough that the near-black label clears AA on the resting fill. It
      // does *not* clear it on `accFill`, where the pair measures 3.88 and is enumerated
      // in `contrast.test.ts`'s `BELOW_AA`: the miss is a state of the button rather than
      // the button, which is why this stays the page rather than following Graphite.
      accInk: "#0A0B0F",
      // The opaque base of the modal's `rgba(15,16,23,0.97)`. Chosen here rather than
      // given: see `panel2`.
      overlay: "#0F1017",
      // One step above the Block card it sits on, which is the design's
      // `rgba(18,19,26,0.55)` over the well and resolves to `#101117`. Not a step above
      // `panel`: a Block is in the terminal well and never on a glass panel, and reading
      // it against `panel` is what made this grey look like a recess the day the panel
      // took the mockup's lighter value. Chosen here rather than given: see `panel2`.
      blockHover: "#14151D",
      // The amber block's fill and outline, chosen here rather than given: see `panel2`.
      // The design names one amber and no block, and the product draws a pending approval
      // as a filled block in a hundred and forty-five places.
      amBg: "#221B12",
      amLine: "#4A3A1E",
      amInk: "#F5B860",
      amDot: "#F5B860",
      grn: "#4ADE80",
      red: "#F0716B",
      well: "#0D0E14",
      wellAlt: "#050506",
      // Equal to the well, which under this chrome is Paper's argument rather than
      // Graphite's: the page is *below* the well here, so the value gap already draws the
      // edge and a lighter rim would read as a bevel.
      wellLine: "#0D0E14",
      ...WELL_INTERIOR,
      // The accent at roughly a third, the same proportion Graphite's pair holds.
      selection: "rgba(139,92,246,0.35)",
      selectionInactive: "rgba(139,92,246,0.18)",
      // `panel` at 0.82, which is `--panel` on line 15 of `Tervin.dc.html` and line 16 of
      // `Components.dc.html`. **The two mockups agree and the written spec does not**:
      // `2026-09-01-tervin-v3-source-spec.md` and the design prompt both carry
      // `rgba(18, 19, 26, 0.72)`, which is what this token held. The spec wins on facts
      // and the mockup wins on pixels, and a fill is a pixel.
      glass: "rgba(23,25,34,0.82)",
      // The design's one border, `--bd`, at the alpha both mockups write. The 0.08 this
      // held came from the same written spec as the 0.72 above and was taken on the same
      // reasoning, which was the wrong reasoning for a colour: over the panel it resolves
      // to `#23242A` where the mockup's resolves to `#2A2B33`, so the card was dimmer
      // inside and more weakly outlined at once.
      glassBorder: "rgba(255,255,255,0.09)",
      glassBlur: "blur(20px) saturate(1.2)",
      gradient: "linear-gradient(135deg, #22D3EE 0%, #8B5CF6 100%)",
      glowCyan: "0 0 24px rgba(34,211,238,0.35)",
      glowViolet: "0 0 24px rgba(139,92,246,0.35)",
      glowAmber: "0 0 18px rgba(245,184,96,0.30)",
      // Section 15's own two figures for the mark: drawn at 0.9 at rest and in full when
      // the pointer is on it. This is the chrome the design was drawn in, so it is the one
      // chrome where the pair differs.
      markBlend: "screen",
      markGlow: "0.9",
      markGlowHover: "1",
      // Deeper than the flat chromes' 0.42, because this scrim is cast on a near-black
      // page: the same wash that dims an off-white one leaves this one barely changed.
      scrim: "rgba(6,6,9,0.55)",
      diffAdd: "color-mix(in srgb, #4ADE80 14%, transparent)",
      diffDel: "color-mix(in srgb, #F0716B 14%, transparent)",
      ...ROLE_COLOURS,
      elevation1: "0 1px 2px rgba(0,0,0,0.4)",
      elevation2: "0 4px 12px rgba(0,0,0,0.5)",
      elevation3: "0 24px 64px rgba(0,0,0,0.6)",
      ...RADII,
    },
  },
  {
    id: GRAPHITE_CHROME_ID,
    name: "Graphite",
    appearance: "dark",
    note: "Warm graphite furniture around a near-black well.",
    tokens: {
      bg: BRAND.ink950,
      panel: BRAND.ink900,
      // The redesign's `--sunk`, not its `--raised`, and the difference is the status
      // rail. Paper Chrome's `panel2` sits *between* the page and a panel — under Paper
      // it is darker than `panel`, which is a recess rather than a lift whatever the CSS
      // name says — and the rail is painted from it. Mapped to `--raised` it became the
      // brightest surface Graphite writes, which makes the floor the brightest thing in
      // the room; `never_makes_the_floor_the_brightest_surface_any_chrome_paints` is
      // what caught it. `--raised` is a lifted surface and lands on `overlay` below.
      panel2: "#0A0A0C",
      line: BRAND.line,
      // The hairline, which the redesign separates from `line` where Paper Chrome used
      // one value for both. A rail's own divisions are quieter than the seam between two
      // regions, and having one value for the two made every division as loud as the
      // loudest.
      line2: BRAND.hair,
      ink: BRAND.ink,
      ink2: BRAND.ink2,
      muted: BRAND.muted,
      dim: BRAND.dim,
      acc: BRAND.accent,
      accHi: BRAND.accentHi,
      // One step *down* from the accent, where `accHi` is one step up. White on the
      // resting fill is 4.67:1 and on this 5.65:1, so the label clears AA through the
      // whole interaction rather than only at rest.
      accFill: "#5750E8",
      // White, and it is the one place under this chrome where text is not a hole in
      // the surface behind it.
      //
      // `ink950` was the reading, and it is the prettier one: text on the accent is a
      // hole in the accent, and under a dark chrome the hole is the colour the chrome
      // sits on. It measured 4.28:1. That is a primary button's own label, at
      // `--text-control`, on the loudest control the product draws, and it is under AA.
      //
      // The violet caps what any label can reach: white is 4.67:1 against it and
      // `#FAFAFC`, which is what Paper uses for the same slot, is 4.48:1 and misses. So
      // this is pure white rather than the near-white the palette prefers elsewhere,
      // because the two hundredths matter and nothing else clears the bar without
      // moving the accent.
      accInk: "#FFFFFF",
      overlay: BRAND.ink800,
      // One step above the panel it sits on and one below `overlay`, so a hovered row
      // lifts without becoming a card.
      blockHover: "#101014",
      amBg: "#221F17",
      amLine: "#4A4030",
      amInk: "#E0C48F",
      amDot: BRAND.amber,
      grn: BRAND.green,
      red: BRAND.red,
      // One step *above* `panel` rather than two below it. This is the value the whole
      // two-well change is about: `#050506` was the design's alt-screen colour and the
      // product painted it all the time, so a full-screen `vim` arrived on the same
      // rectangle the shell had been on and the depth the design gets from the pair was
      // not available at all.
      //
      // Violet-tinted rather than the neutral `#101014` it was, and marginally darker
      // with it: the ground the accent is read against carries a trace of the same hue,
      // which is what stops a violet caret on a neutral near-black reading as a colour
      // borrowed from somewhere else. It sits between `panel` at `#0D0D10` and
      // `blockHover` at `#101014`, so the ramp is unbroken and every ordering claim
      // `chrome.test.ts` makes about the two wells still holds.
      well: "#0F0E13",
      // The redesign's `--dark`. The floor: see `ChromeTokens.wellAlt`.
      wellAlt: "#050506",
      wellLine: BRAND.ink900,
      ...WELL_INTERIOR,
      // The accent at a third, which is the spec's `#625CFF55` written the way every
      // other translucent value in this file is written. It was a quarter of the old
      // indigo; the violet is darker, so the same alpha over the same well would have
      // marked less than the indigo did.
      selection: "rgba(98,92,255,0.33)",
      // Roughly half of it — the spec's `#625CFF2D` against its `#625CFF55`.
      selectionInactive: "rgba(98,92,255,0.18)",
      // The glass is the panel, because nothing sits behind a flat chrome's panel to
      // show through, and the edge is the border this chrome already draws inside one.
      glass: BRAND.ink900,
      glassBorder: BRAND.hair,
      // The accent, because a flat chrome has one accent and no blend.
      gradient: BRAND.accent,
      ...FLAT_MATERIAL,
      // Dark ground, so the wordmark's near-black rectangle disappears into it the way it
      // does under Glow. After the spread, because the flat group is spread over whatever
      // precedes it.
      markBlend: "screen",
      // The 14% tint `docs/DESIGN.md` pins for a diff row, now a token rather than a
      // literal at the call site, written from this chrome's own state colours.
      diffAdd: "color-mix(in srgb, #4ADE80 14%, transparent)",
      diffDel: "color-mix(in srgb, #D77D79 14%, transparent)",
      ...ROLE_COLOURS,
      ...RADII,
    },
  },
  {
    id: PAPER_CHROME_ID,
    name: "Paper",
    appearance: "light",
    note: "Warm off-white furniture around the same dark well.",
    tokens: {
      bg: "#FAFAFC",
      panel: "#FFFFFF",
      // The redesign's `--sunk`. See Graphite's `panel2`.
      panel2: "#F4F4F7",
      // The redesign's `rgba(18,18,26,.15)` and `.08`, composited over the panel and
      // written out for the reason `BRAND.line` gives.
      line: "#DBDBDD",
      line2: "#ECECED",
      ink: "#12121A",
      ink2: "#3B3B48",
      muted: "#63636E",
      // Graphite's `dim` problem, in the other direction and with less room to solve it.
      //
      // `#93939F` measured 2.77:1 through 3.04:1, so Paper's quietest ink failed by the
      // same margin the dark chrome's did. `#6E6E79` takes the worst surface to 4.59:1.
      //
      // The band here is narrower than Graphite's and worth naming: `muted` is 5.40:1 on
      // this chrome, so a `dim` at 4.59 sits 0.81 below it where Graphite's sits 0.95
      // below. Two quiet inks that close together are nearly one, and the alternative
      // was to darken `muted` as well to reopen the gap. That was not taken: `muted` is
      // the most-drawn ink in the chrome after `ink2`, moving it re-measures the whole
      // census, and a light page has less headroom to spend than a dark one. The gap is
      // smaller and both are legible, which is the trade in the right direction.
      dim: "#6E6E79",
      // Graphite's accent taken down for a light page, by the same per-channel ratios
      // that produced `#4C58D0` from the indigo it replaces. Moved because the brand has
      // one hue and a chrome does not get its own: leaving this at `#4C58D0` while
      // Graphite went violet would have shipped a product whose accent changes hue with
      // the furniture. Every measurement it is in improved — the worst surface goes from
      // 5.29:1 to 6.52:1 — because a light chrome wants a darker accent and the violet is
      // the darker of the two.
      acc: "#4442D0",
      // The accent 76% of the way to black, which is the direction hover moves under a
      // light chrome — the same relationship the fused light themes derived.
      accHi: "#3534B4",
      // The same value as the text hover, and here that is not a shortcut. Under a light
      // chrome both roles darken, so the split that Graphite needs collapses to one
      // colour. Written out rather than aliased to `accHi`, because the two are equal by
      // coincidence and either may move on its own.
      accFill: "#3534B4",
      accInk: "#FAFAFC",
      // Between `panel` and `panel2`, which under a light chrome is a step down.
      overlay: "#F7F7FA",
      // A hovered row steps away from the surface under it, and the direction is the
      // chrome's rather than the gesture's. Under Paper that is a step *down* in value,
      // `#F4F4F7` beneath a `#FFFFFF` panel; under Glow and Graphite it is a step *up*,
      // `#14151D` over `#12131A` and `#101014` over `#0D0D10`. This comment said the row
      // darkens under both chromes, which was never true of a dark one: there is no room
      // below a near-black panel to darken into, which is the whole reason the two dark
      // chromes lift instead.
      blockHover: "#F4F4F7",
      amBg: "#F7EEDC",
      amLine: "#E4CD9E",
      amInk: "#6B4E14",
      amDot: "#B98A3A",
      // The redesign's `--sageDeep`, not its `--sage`: the lighter green measures 3.63:1
      // on white and the deep one 5.40:1, and the redesign ships the pair for exactly
      // this. Under Graphite the two are the same value, so only Paper takes the deep one.
      grn: "#137A40",
      red: "#A4504C",
      // Unmoved, and it is now a measured refusal rather than a deferral. The redesign
      // makes Paper's well **white** — `--paper: #ffffff`, with `--dark: #101015` above
      // it — and this comment used to say that costs "all 240 [palette colours] re-picked
      // against white". That was an estimate with nothing under it, and
      // `contrast.test.ts`'s "the white well the design specifies, priced" is the
      // measurement it needed. Two things it says that the estimate did not:
      //
      // **It is the foreground and not the sixteen.** Every palette that ships reads
      // between 1.00 and 1.58:1 on white — `tervin-contrast` is the exact 1.00, because
      // its foreground *is* `#FFFFFF` — so a white well here does not degrade the light
      // chrome, it turns the terminal off in all fifteen. There is no threshold to argue
      // over and nothing marginal about it.
      //
      // **And no colour anybody could pick would fix it.** AAA on white puts a ceiling on
      // a foreground's luminance and AAA on a near-black well puts a floor above that
      // ceiling, so one palette cannot serve both grounds. The white well is therefore not
      // a value this token can hold: it is a question about who owns the well, because the
      // ground a pane paints would have to follow the palette's own `drawnFor` rather than
      // the chrome. Answering it here would make `well` mean two things.
      //
      // What the measurement also found, and it is the encouraging half: the four palettes
      // marked `drawnFor: "light"` already carry everything a white well needs. Their
      // sixteen hues clear AA large on it at 3.06–3.32:1, where on this well they are the
      // four worst that ship, and the dark ink each was drawn with is still in the file as
      // its own `brightWhite` at 13.24–15.31:1. Four foregrounds restored, not 240 colours
      // re-picked.
      //
      // `#0A0A0C` is the redesign's `--sunk` and stays below `WELL_INTERIOR.wellRaised`, so
      // the six pinned interior colours are legible on it exactly as before.
      well: "#0A0A0C",
      // The same floor Graphite uses, because Paper's well is still a dark one, so the
      // two wells here are one step apart where the redesign has them a full inversion
      // apart. That step is real and it is small — `#0A0A0C` to `#050506` is the same
      // arithmetic as `bg` to `panel` under Graphite — and it is the honest amount of
      // distinction available until the white well lands, at which point this becomes the
      // redesign's `#101015` and the pair becomes the loudest change in the product.
      wellAlt: "#050506",
      // Equal to `well` on purpose. See `ChromeTokens.wellLine`.
      wellLine: "#0A0A0C",
      // The same interior as Graphite, which is the point of it. See `WELL_INTERIOR`.
      ...WELL_INTERIOR,
      // Paper's own accent, re-hued with it. The alpha stays where it was rather than
      // taking Graphite's third: this chrome's accent is the darker of the two, so the
      // same tint marks more.
      selection: "rgba(68,66,208,0.22)",
      // The same proportion Graphite's pair holds — a little over half the active alpha.
      selectionInactive: "rgba(68,66,208,0.12)",
      // The panel and the border inside one, for the reason Graphite's pair gives.
      glass: "#FFFFFF",
      glassBorder: "#ECECED",
      // The accent, for the reason Graphite's gives. This chrome's accent is the darker
      // of the two violets, which is what a fill on a light page wants.
      gradient: "#4442D0",
      ...FLAT_MATERIAL,
      // A light ground: screening the wordmark onto it would erase the mark rather than its
      // rectangle, which is the one direction this cannot go.
      markBlend: "normal",
      // This chrome's own green and red at 14%, which are the deep pair a light page
      // needs rather than the values Graphite tints from.
      diffAdd: "color-mix(in srgb, #137A40 14%, transparent)",
      diffDel: "color-mix(in srgb, #A4504C 14%, transparent)",
      ...ROLE_COLOURS,
      ...RADII,
    },
  },
];

/**
 * Build a palette with less repetition. Every colour is still explicit per palette — a
 * derived palette looks synthetic, and terminal colours in particular need hand-picking
 * to stay distinguishable from each other.
 */
function palette(
  id: string,
  name: string,
  drawnFor: "dark" | "light",
  note: string,
  foreground: string,
  cursor: string,
  ansi: AnsiPalette,
): TerminalPalette {
  return { id, name, drawnFor, note, foreground, cursor, ansi };
}

/*
 * The four palettes marked `drawnFor: "light"` carry a deviation from spec 20.4 worth
 * knowing about before reading them.
 *
 * The spec says their ANSI colours are untouched and only the background they no longer
 * own goes. Their sixteen hues are indeed untouched. Their **foreground and cursor are
 * not**: those were `#1B1D1C`-and-similar, chosen against a white page, and on the well
 * they measure about 1.1:1 — black text on black. Leaving them would have shipped four
 * picker entries that turn the terminal off. The spec protects the sixteen hues because
 * those are the user's prompt; the foreground is not a prompt colour, it is the default
 * the well is read through, and it has to be legible against the background it is
 * actually drawn on. So each of the four gets a light neutral from its own hue family.
 *
 * What that does *not* fix, and what is reported rather than hidden: their sixteen hues
 * are dark-on-light hues and read low against the well. `contrast.test.ts` carries the
 * measured floor for every palette under every chrome, the picker prints the weakest
 * slot beside the name, and each of the four says so in its own note.
 */
export const PALETTES: TerminalPalette[] = [
  palette(
    "tervin-dark",
    "Tervin Dark",
    "dark",
    "The default. Violet, green, amber and red on the violet well.",
    // The spec's own foreground, not `BRAND.ink`: the default text of the well is a
    // palette colour and belongs to the palette even when it is near-white, and this one
    // is warmed a half-step toward the violet ground it is read on.
    "#D9D5DD",
    // Written out rather than read off `BRAND.accentHi`, which currently holds the same
    // hex. A palette is the user's prompt and must not change because the furniture
    // around it did — the last time these two were one value, the chrome was teal and the
    // palette's cursor followed it out.
    "#8B84FF",
    // The spec's sixteen, in fourteen of the sixteen slots. This palette was the
    // teal-and-sage set drawn for the retired chrome, and it moved with the accent for
    // the reason the accent moved: it is the one palette every screenshot of this product
    // is taken in, so leaving it on the old hues would have shipped a violet workspace
    // around a teal terminal. The other fourteen palettes are untouched — a palette
    // somebody has chosen is theirs, and only the default is the product's to restate.
    //
    // **`blue` and `magenta` are held back from the spec, and the reason is a prompt.**
    // The spec drew both in the accent's own family: `blue` landed at hue 243 degrees against an
    // accent at 242 degrees, and the gap between `magenta` and `blue` closed from 73 degrees to 25. A
    // shell prompt is the one place in this product where the sixteen carry *structure*
    // rather than decoration — oh-my-zsh's `kphoen` paints `user@host:path` as red,
    // magenta, blue, and robbie-russell, agnoster and half the shipped themes separate
    // their fields the same way. At 25 degrees apart the host and the path stop being two
    // colours, and at 1 degree from the accent the path is painted the hue of the furniture
    // around it. Contrast did not catch this and could not: `blue` measured 5.08 on the
    // well and passed every floor `contrast.test.ts` holds. Legible and indistinguishable
    // are different properties, and only one of them was being checked.
    //
    // So these two are chosen for hue separation first: `blue` at 211 degrees and `magenta` at
    // 290, which restores the prompt's three fields to 66 and 79 degrees apart and puts `blue`
    // 31 degrees off the accent. Both still read as this palette rather than the retired one —
    // they are cooler and brighter than the teal-era pair, not a revert to it.
    {
      black: "#17151D",
      red: "#E66B73",
      green: "#50C878",
      yellow: "#D7B864",
      blue: "#6AA6E5",
      magenta: "#D28FE0",
      cyan: "#73BFD1",
      white: "#D9D5DD",
      brightBlack: "#77727D",
      brightRed: "#FF7B83",
      brightGreen: "#69E296",
      brightYellow: "#EFD078",
      brightBlue: "#8FBEF5",
      brightMagenta: "#DFA9F0",
      brightCyan: "#90D6E8",
      brightWhite: "#FAF7FC",
    },
  ),

  palette(
    "tervin-light",
    "Tervin Light",
    "light",
    "The brand hues inked for a light page. On the well they read low.",
    "#E6EAE8",
    "#6FB3AA",
    {
      black: "#1B1D1C",
      red: "#B04B47",
      green: "#4B8A45",
      yellow: "#996716",
      blue: "#3A6E96",
      magenta: "#7A5590",
      cyan: "#3D8880",
      white: "#5F6764",
      brightBlack: "#8B928F",
      brightRed: "#C96662",
      brightGreen: "#5FA357",
      brightYellow: "#B4801F",
      brightBlue: "#4E86B0",
      brightMagenta: "#9270A8",
      brightCyan: "#4E9C93",
      brightWhite: "#232624",
    },
  ),

  palette(
    "tervin-contrast",
    "Tervin High Contrast",
    "dark",
    // Was "Maximum legibility. Primary and secondary text meet WCAG AAA", which was a
    // claim about the chrome — and the chrome is no longer this object's to make claims
    // about. What is left is a claim about the sixteen, and `contrast.test.ts` holds it.
    "The widest separation between slots of the fifteen.",
    "#FFFFFF",
    "#7FD9CE",
    {
      black: "#1A1C1A",
      red: "#FF9B96",
      green: "#8FE585",
      yellow: "#F2C87A",
      blue: "#9EC8E8",
      magenta: "#D4B4E2",
      cyan: "#7FD9CE",
      white: "#E8ECE9",
      brightBlack: "#8A918D",
      brightRed: "#FFBDB9",
      brightGreen: "#B0F0A8",
      brightYellow: "#FFDFA6",
      brightBlue: "#C0DDF2",
      brightMagenta: "#E6CFEF",
      brightCyan: "#A6E8E0",
      brightWhite: "#FFFFFF",
    },
  ),

  palette(
    "graphite-mono",
    "Graphite Mono",
    "dark",
    "Near-monochrome. Colour reserved entirely for state.",
    "#E3E5E3",
    "#E3E5E3",
    {
      black: "#212322",
      red: "#C88580",
      green: "#8FB98A",
      yellow: "#C7A874",
      blue: "#93A6B4",
      magenta: "#A99BB2",
      cyan: "#8FB0AC",
      white: "#C2C6C4",
      brightBlack: "#6E736F",
      brightRed: "#DBA19C",
      brightGreen: "#A9CCA4",
      brightYellow: "#DBC194",
      brightBlue: "#AFC0CB",
      brightMagenta: "#C1B6C8",
      brightCyan: "#A9C7C3",
      brightWhite: "#F0F2F0",
    },
  ),

  palette(
    "slate",
    "Slate",
    "dark",
    "Cool neutral greys with a steady blue.",
    "#DDE3EA",
    "#6FA8C7",
    {
      black: "#1E242B",
      red: "#CE7F7F",
      green: "#7FB77E",
      yellow: "#CDA96B",
      blue: "#6FA8C7",
      magenta: "#A78FC0",
      cyan: "#6FBAB5",
      white: "#C2CAD3",
      brightBlack: "#68747F",
      brightRed: "#E29B9B",
      brightGreen: "#9BCE9A",
      brightYellow: "#E0C28C",
      brightBlue: "#93C2DA",
      brightMagenta: "#C0ACD3",
      brightCyan: "#92D0CB",
      brightWhite: "#EDF1F5",
    },
  ),

  palette(
    "ember",
    "Ember",
    "dark",
    "Warm copper and clay.",
    "#E9E1D8",
    "#C98F5E",
    {
      black: "#26211D",
      red: "#CE7E6E",
      green: "#9BB472",
      yellow: "#D9AE6A",
      blue: "#8FA6B8",
      magenta: "#B893A5",
      cyan: "#7EB2A8",
      white: "#CFC5B9",
      brightBlack: "#75695F",
      brightRed: "#E09B8D",
      brightGreen: "#B5CB90",
      brightYellow: "#EBC98C",
      brightBlue: "#AAC0CE",
      brightMagenta: "#D0AFBE",
      brightCyan: "#9CCAC0",
      brightWhite: "#F5EFE7",
    },
  ),

  palette(
    "moss",
    "Moss",
    "dark",
    "Deep green, easy for long sessions.",
    "#DEE5DD",
    "#79B58E",
    {
      black: "#1E241E",
      red: "#CC8380",
      green: "#8CC189",
      yellow: "#CFAE72",
      blue: "#87A9BC",
      magenta: "#AE96BE",
      cyan: "#79B5A8",
      white: "#C4CCC3",
      brightBlack: "#6B776B",
      brightRed: "#DFA09D",
      brightGreen: "#A8D6A5",
      brightYellow: "#E2C793",
      brightBlue: "#A5C3D3",
      brightMagenta: "#C7B3D3",
      brightCyan: "#98CDC2",
      brightWhite: "#EEF3ED",
    },
  ),

  palette(
    "ink-blue",
    "Ink Blue",
    "dark",
    "Navy and a cool cyan.",
    "#D8E1EC",
    "#5FB3C4",
    {
      black: "#1A2130",
      red: "#CC7F84",
      green: "#79B98C",
      yellow: "#CBA96E",
      blue: "#6E9FD4",
      magenta: "#A48EC9",
      cyan: "#5FB3C4",
      white: "#BCC6D3",
      brightBlack: "#5F6C7E",
      brightRed: "#E09BA0",
      brightGreen: "#96D0A8",
      brightYellow: "#DFC28E",
      brightBlue: "#92BAE4",
      brightMagenta: "#BFACDD",
      brightCyan: "#85CBDA",
      brightWhite: "#EAF0F7",
    },
  ),

  palette(
    // Renamed from `paper`: that word names a chrome now, and a picker holding "Paper"
    // beside a chrome called Paper would be two incompatible meanings in one panel.
    "parchment",
    "Parchment",
    "light",
    "Warm ink colours drawn for an off-white page. On the well they read low.",
    "#EDE7DA",
    "#6FAFA4",
    {
      black: "#232019",
      red: "#A94B42",
      green: "#4B7F3E",
      yellow: "#8C6415",
      blue: "#356A93",
      magenta: "#77518A",
      cyan: "#3F7F76",
      white: "#67614F",
      brightBlack: "#918A76",
      brightRed: "#C2645A",
      brightGreen: "#619B52",
      brightYellow: "#A87B22",
      brightBlue: "#4A82AD",
      brightMagenta: "#8F6BA3",
      brightCyan: "#4F978D",
      brightWhite: "#2E2A21",
    },
  ),

  palette(
    "porcelain",
    "Porcelain",
    "light",
    "Cool ink colours drawn for a white page. On the well they read low.",
    "#E4EAEF",
    "#62A6BE",
    {
      black: "#141A20",
      red: "#AB4A4F",
      green: "#437F49",
      yellow: "#8A6412",
      blue: "#2C6494",
      magenta: "#71518F",
      cyan: "#2F7A94",
      white: "#5A646E",
      brightBlack: "#8A939C",
      brightRed: "#C56469",
      brightGreen: "#589A5E",
      brightYellow: "#A67B1E",
      brightBlue: "#3E7CB0",
      brightMagenta: "#8B6BA9",
      brightCyan: "#3F93AF",
      brightWhite: "#1E262E",
    },
  ),

  palette(
    "nocturne",
    "Nocturne",
    "dark",
    "Low luminance throughout, built for night work.",
    "#C8CFD4",
    "#4E9A96",
    {
      black: "#14171A",
      red: "#B26C6C",
      green: "#6FA26C",
      yellow: "#B4915C",
      blue: "#6D8CA6",
      magenta: "#8F7DA3",
      cyan: "#4E9A96",
      white: "#A6ADB3",
      brightBlack: "#555E64",
      brightRed: "#C88686",
      brightGreen: "#89BB86",
      brightYellow: "#CBAA75",
      brightBlue: "#88A6BF",
      brightMagenta: "#A996BC",
      brightCyan: "#68B3AE",
      brightWhite: "#DDE3E7",
    },
  ),

  palette(
    "sandstone",
    "Sandstone",
    "light",
    "Warm sand ink colours drawn for a light page. On the well they read low.",
    "#EAE3D7",
    "#74AC9E",
    {
      black: "#2A251E",
      red: "#A54B41",
      green: "#4F7C3C",
      yellow: "#8A6113",
      blue: "#3A6788",
      magenta: "#755084",
      cyan: "#457C6F",
      white: "#6B6252",
      brightBlack: "#948A79",
      brightRed: "#BE6459",
      brightGreen: "#679A51",
      brightYellow: "#A67A21",
      brightBlue: "#4F7EA2",
      brightMagenta: "#8D6A9C",
      brightCyan: "#569488",
      brightWhite: "#352F26",
    },
  ),

  palette(
    "carbon",
    "Carbon",
    "dark",
    "Flat neutral dark with sharp separation between slots.",
    "#DEDEE1",
    "#6BA8B8",
    {
      black: "#1D1D20",
      red: "#CB8080",
      green: "#82B87C",
      yellow: "#CBA96A",
      blue: "#7C9FCB",
      magenta: "#A992C4",
      cyan: "#6BA8B8",
      white: "#C0C0C6",
      brightBlack: "#6A6A72",
      brightRed: "#DE9C9C",
      brightGreen: "#9FCF99",
      brightYellow: "#DFC28B",
      brightBlue: "#9CBADF",
      brightMagenta: "#C4B0D8",
      brightCyan: "#8CC2D0",
      brightWhite: "#EFEFF2",
    },
  ),

  palette(
    "solar-dim",
    "Solar Dim",
    "dark",
    "Muted amber, easy on tired eyes.",
    "#E4DFD1",
    "#B8A263",
    {
      black: "#23211B",
      red: "#C58275",
      green: "#93B172",
      yellow: "#D2B36B",
      blue: "#8AA3AE",
      magenta: "#AE96A8",
      cyan: "#84AFA1",
      white: "#C8C2B2",
      brightBlack: "#726D5F",
      brightRed: "#D89D91",
      brightGreen: "#AFC98F",
      brightYellow: "#E5CB8C",
      brightBlue: "#A6BCC5",
      brightMagenta: "#C7B2C1",
      brightCyan: "#A2C7BA",
      brightWhite: "#F1EDE1",
    },
  ),

  palette(
    "monochrome",
    "Monochrome",
    "dark",
    "No hue at all. State is shown by weight and marker, not colour.",
    "#E6E6E6",
    "#E6E6E6",
    {
      black: "#1C1C1C",
      red: "#9E9E9E",
      green: "#B4B4B4",
      yellow: "#C6C6C6",
      blue: "#A8A8A8",
      magenta: "#B0B0B0",
      cyan: "#BCBCBC",
      white: "#D4D4D4",
      brightBlack: "#6E6E6E",
      brightRed: "#C0C0C0",
      brightGreen: "#CECECE",
      brightYellow: "#DCDCDC",
      brightBlue: "#C4C4C4",
      brightMagenta: "#CACACA",
      brightCyan: "#D2D2D2",
      brightWhite: "#F4F4F4",
    },
  ),
];

/** The palette applied on first run. */
export const DEFAULT_PALETTE_ID = "tervin-dark";

/**
 * The chrome a workspace starts on, and the one "follow the system" resolves dark to.
 *
 * Glow, because the v3 design is drawn in it: every component of the new design system
 * is specified against near-black glass with a cyan-to-violet accent, so a product that
 * opened in a flat chrome would be showing a rendering of the design rather than the
 * design. This used to be Graphite on the argument that it was the chrome every
 * screenshot had ever been taken in, which is exactly the argument that now points the
 * other way.
 *
 * **The flat chromes remain a choice in Settings and nothing migrates a user's own.**
 * A workspace that stored `graphite` opens in Graphite: this constant is what a *new*
 * profile takes, and `activeChromeId` is what "follow the system" reads. Repointing a
 * default is not the same act as overwriting a preference, and only the first is here.
 */
export const DEFAULT_CHROME_ID = GLOW_CHROME_ID;

/*
 * ---------------------------------------------------------------- the registry
 *
 * `PALETTES` is what ships. Palettes a user authors or imports live here instead, in
 * module state rather than in React state, because the two callers that decide what a
 * running terminal is coloured with are both outside a component: `applyAppearance` in
 * TerminalPane and `reportColorScheme` in the store. A hook would leave those two
 * resolving an id against the fifteen alone.
 *
 * The registry is replaced wholesale rather than appended to. The persisted list is the
 * whole truth about what the user has, so loading it twice must not produce thirty.
 *
 * There is no registry for chromes. Three is the number, `CHROMES` is the list, and a
 * fourth would be a product decision rather than a stored row.
 */

/** Palettes registered at runtime. Replaced by `registerCustomPalettes`, never mutated. */
let customPalettes: TerminalPalette[] = [];

/**
 * How many custom palettes the registry will hold.
 *
 * The shipped list is capped at fifteen for a reason stated at the top of this file,
 * and this cap exists for a different one: the stored list is JSON in the workspace
 * database, editable by hand, and `findPalette` scans the registry on every resolution —
 * including once per pane whenever appearance changes. Sixty-four is far more than
 * anyone will author and still a bound, so a corrupt or generated file cannot put an
 * unbounded array in front of that scan.
 */
export const MAX_CUSTOM_PALETTES = 64;

/** What `registerCustomPalettes` accepted, why it turned anything down, and what it changed. */
export interface PaletteRegistration {
  /** The palettes now in the registry, in the order given. */
  registered: TerminalPalette[];
  /** One sentence per entry that was not registered, saying which and why. */
  rejected: string[];
  /**
   * One sentence per entry that was registered only after something was dropped.
   *
   * Separate from `rejected` because the entry *is* in the picker. A theme written
   * before the chrome and the palette were separate still carries chrome colours, and
   * the honest handling is to keep the sixteen and say what went — dropping it would
   * lose a palette somebody wrote, and taking it silently would leave them looking for
   * a background setting that no longer exists.
   */
  migrated: string[];
}

/*
 * The two lists below are what validation walks, and each is built from a map keyed by
 * the interface rather than written out as an array. The difference is the whole point:
 * an array would go stale the day someone adds a colour, and the validator would carry
 * on passing palettes with an unchecked value in them. As a map, a new field in
 * `TerminalPalette` or `AnsiPalette` is a compile error here until it is listed.
 *
 * Exported because the palette editor renders one field per entry. Deriving the form
 * from the same lists validation walks is what stops the editor offering a colour
 * nothing checks, or checking one it never offered.
 */

type RequiredKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? never : K;
}[keyof T];

function keysOf<K extends string>(map: Record<K, true>): K[] {
  return Object.keys(map) as K[];
}

/** The palette's own two colours: what the well's text and cursor are drawn with. */
export const PALETTE_REQUIRED = keysOf<
  RequiredKeys<Omit<TerminalPalette, "id" | "name" | "note" | "drawnFor" | "ansi">>
>({
  foreground: true,
  cursor: true,
});

export const ANSI_REQUIRED = keysOf<RequiredKeys<AnsiPalette>>({
  black: true,
  red: true,
  green: true,
  yellow: true,
  blue: true,
  magenta: true,
  cyan: true,
  white: true,
  brightBlack: true,
  brightRed: true,
  brightGreen: true,
  brightYellow: true,
  brightBlue: true,
  brightMagenta: true,
  brightCyan: true,
  brightWhite: true,
});

/** Every colour a `ChromeTheme` pins, so a test can measure the whole set. */
export const CHROME_REQUIRED = keysOf<RequiredKeys<ChromeTokens>>({
  bg: true,
  panel: true,
  panel2: true,
  line: true,
  line2: true,
  ink: true,
  ink2: true,
  muted: true,
  dim: true,
  acc: true,
  accHi: true,
  accFill: true,
  accInk: true,
  overlay: true,
  blockHover: true,
  amBg: true,
  amLine: true,
  amInk: true,
  amDot: true,
  grn: true,
  red: true,
  well: true,
  wellAlt: true,
  wellLine: true,
  wellRaised: true,
  wellHairline: true,
  wellInk: true,
  wellInk2: true,
  wellMuted: true,
  wellAcc: true,
  wellRunning: true,
  wellAmber: true,
  wellCard: true,
  wellGreen: true,
  wellRed: true,
  wellPath: true,
  selection: true,
  selectionInactive: true,
  glass: true,
  glassBorder: true,
  glassBlur: true,
  gradient: true,
  glowCyan: true,
  glowViolet: true,
  glowAmber: true,
  markBlend: true,
  markGlow: true,
  markGlowHover: true,
  scrim: true,
  diffAdd: true,
  diffDel: true,
  roleInk: true,
  rolePlanner: true,
  roleCoder: true,
  roleTester: true,
  roleReviewer: true,
  roleCustom: true,
  elevation1: true,
  elevation2: true,
  elevation3: true,
  radiusPanel: true,
  radiusCard: true,
  radiusChip: true,
  radiusModal: true,
  radiusButton: true,
});

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A stored entry brought forward from before the chrome and the palette were separate.
 *
 * Returns the entry to validate and the sentence to report, or `null` when there was
 * nothing to bring forward. The shape it recognises is the fused `Theme`: a `surface`
 * object holding fourteen chrome colours, of which exactly two — `terminalFg` and
 * `cursor` — were ever the palette's business.
 *
 * Nothing is guessed. A fused theme that is missing those two fails validation
 * afterwards like any other malformed entry, and says which field it was.
 */
export function bringForwardStoredTheme(
  value: unknown,
): { value: unknown; note: string } | null {
  if (!isRecord(value) || !isRecord(value.surface)) return null;
  const { surface, appearance, ...rest } = value;
  const id = typeof value.id === "string" ? JSON.stringify(value.id) : "a stored theme";
  return {
    value: {
      ...rest,
      foreground: value.foreground ?? surface.terminalFg,
      cursor: value.cursor ?? surface.cursor,
      drawnFor: value.drawnFor ?? (appearance === "light" ? "light" : "dark"),
    },
    note:
      `${id} was written before the chrome and the palette were separate. Its sixteen ` +
      `colours, its foreground and its cursor were kept; its chrome colours were ` +
      `dropped, because the chrome is now Paper or Graphite and the terminal ` +
      `background belongs to it.`,
  };
}

/**
 * Why `value` is not a palette, or null if it is one.
 *
 * A sentence rather than a boolean, and checked field by field rather than cast,
 * because the thing being validated arrives from a file a user can edit. A cast would
 * let `foreground: 42` through to xterm.js, which would render a terminal with
 * invisible text and nothing anywhere saying why. Every colour is required to be a hex
 * value for the same reason `contrast.ts` refuses to guess: a registered palette must
 * be measurable.
 */
export function describePaletteProblem(value: unknown): string | null {
  if (!isRecord(value)) return "not an object";
  if (typeof value.id !== "string" || value.id.trim() === "") return "no id";
  const id = JSON.stringify(value.id);
  if (typeof value.name !== "string" || value.name.trim() === "") {
    return `palette ${id} has no name`;
  }
  // A note is required because the type requires it, and because every surface that
  // lists a palette prints one. An empty note would render as a blank second line.
  if (typeof value.note !== "string" || value.note.trim() === "") {
    return `palette ${id} has no note`;
  }
  if (value.drawnFor !== "dark" && value.drawnFor !== "light") {
    return `palette ${id} does not say whether it was drawn for a dark or a light background`;
  }
  if (!isRecord(value.ansi)) return `palette ${id} has no ANSI colours`;

  for (const key of PALETTE_REQUIRED) {
    const c = value[key];
    if (typeof c !== "string" || !isHexColor(c)) {
      return `palette ${id}: ${key} is not a hex colour`;
    }
  }
  for (const key of ANSI_REQUIRED) {
    const c = value.ansi[key];
    if (typeof c !== "string" || !isHexColor(c)) {
      return `palette ${id}: ansi.${key} is not a hex colour`;
    }
  }
  return null;
}

/**
 * Replace the custom palette registry, keeping only entries that are whole palettes.
 *
 * Returns what it kept, a sentence for each thing it did not, and a sentence for each
 * thing it changed on the way in, so the caller can say all three. A palette silently
 * missing from the picker after an import is the failure this shape exists to prevent,
 * and after the split a *silently altered* one is the second.
 */
export function registerCustomPalettes(list: readonly unknown[]): PaletteRegistration {
  const registered: TerminalPalette[] = [];
  const rejected: string[] = [];
  const migrated: string[] = [];

  for (const entry of list) {
    if (registered.length >= MAX_CUSTOM_PALETTES) {
      rejected.push(`more than ${MAX_CUSTOM_PALETTES} custom palettes; the rest were not loaded`);
      break;
    }
    const forward = bringForwardStoredTheme(entry);
    const candidate = forward ? forward.value : entry;
    const problem = describePaletteProblem(candidate);
    if (problem !== null) {
      rejected.push(problem);
      continue;
    }
    const p = candidate as TerminalPalette;
    // A shipped id cannot be taken over. Otherwise a stored palette could shadow
    // `tervin-dark` and there would be no way back to the default from the picker.
    if (PALETTES.some((s) => s.id === p.id)) {
      rejected.push(`palette ${JSON.stringify(p.id)} uses the id of a built-in palette`);
      continue;
    }
    if (registered.some((r) => r.id === p.id)) {
      rejected.push(`palette ${JSON.stringify(p.id)} is listed twice`);
      continue;
    }
    if (forward) migrated.push(forward.note);
    registered.push(p);
  }

  customPalettes = registered;
  return { registered, rejected, migrated };
}

/** Every palette that can be applied: the fifteen that ship, then the registered ones. */
export function allPalettes(): TerminalPalette[] {
  return [...PALETTES, ...customPalettes];
}

/**
 * Whether anything defines this palette id.
 *
 * The question `findPalette` cannot answer. A terminal profile or a stored pane holds a
 * palette *by name*, and the palette it names can be deleted afterwards — so a caller
 * holding a stored id needs to know whether it still resolves before it acts as though
 * it does.
 */
export function paletteExists(id: string): boolean {
  return PALETTES.some((p) => p.id === id) || customPalettes.some((p) => p.id === id);
}

/**
 * Palette ids spec 20.4 renamed, and what they are called now.
 *
 * One entry, and it deliberately does *not* feed `resolvePalette`. A stored `paper` is a
 * palette this build does not have, and the product's answer to that is to say so and
 * let the user choose again rather than to quietly hand them a different palette — which
 * is the whole reason `matched: false` exists.
 *
 * What the table is for is the other kind of question: not "which palette is this" but
 * "what was this drawn for". `paper` was a light theme, and that fact is still true and
 * still useful after the id stopped resolving — `appearanceFromStored` needs it to work
 * out which chrome a pre-split workspace was living in. A caller reconstructing state
 * the user never chose may use it; a caller resolving a choice the user *did* make may
 * not.
 */
export const RENAMED_PALETTES: Readonly<Record<string, string>> = {
  paper: "parchment",
};

/**
 * Resolve a palette id, saying whether it was actually found.
 *
 * The pair `findPalette` folds away. Applying the default to an unknown id is the right
 * behaviour — a workspace that cannot resolve its palette still has to render — but
 * doing it invisibly is not, because the id came from somewhere and that somewhere is
 * now wrong. A caller that can report it uses this; one that only has to paint uses
 * `findPalette`. A workspace that stored `paper` before the rename lands here.
 */
export function resolvePalette(id: string): { palette: TerminalPalette; matched: boolean } {
  const found = PALETTES.find((p) => p.id === id) ?? customPalettes.find((p) => p.id === id);
  return found ? { palette: found, matched: true } : { palette: PALETTES[0]!, matched: false };
}

/** Resolve an id to a palette, falling back to the default. See `resolvePalette`. */
export function findPalette(id: string): TerminalPalette {
  return resolvePalette(id).palette;
}

/** Resolve a chrome id, falling back to the default. There are three; there is no registry. */
export function findChrome(id: string): ChromeTheme {
  return CHROMES.find((c) => c.id === id) ?? CHROMES[0]!;
}

/**
 * Apply a chrome by writing CSS custom properties onto the document root.
 *
 * Done as variables rather than by swapping a stylesheet so a chrome change is a single
 * style recalculation with no reflow and no flash — which is also what makes the live
 * preview in Settings feel instant, and what makes "switching Paper to Graphite changes
 * nothing but custom properties" a testable claim rather than a convention.
 *
 * **The design name on the left, the property name on the right.** Three of them differ
 * and the mapping lives here and nowhere else:
 *
 * | Paper Chrome | CSS property           | why they differ                      |
 * |--------------|------------------------|--------------------------------------|
 * | `panel2`     | `--tervin-raised`      | 167 call sites already read `raised` |
 * | `line2`      | `--tervin-hairline`    | likewise                             |
 * | `acc`        | `--tervin-accent`      | likewise                             |
 * | `amDot`      | `--tervin-amber`       | the state colour, under its old name |
 *
 * `--tervin-hover` has no token of its own: the selected row in an overlay list is the
 * raised surface, so it tracks `panel2` rather than being a fourth near-identical value
 * somebody would have to keep in step.
 *
 * The `well*` family below writes the same abbreviations out in full — `wellAcc` is
 * `--tervin-well-accent`, `wellInk2` is `--tervin-well-ink-2` — so a property name says
 * which side of the well's edge it belongs on without anyone having to remember.
 */
export function applyChrome(c: ChromeTheme, root: HTMLElement = document.documentElement): void {
  const t = c.tokens;
  const set = (k: string, v: string) => root.style.setProperty(k, v);

  set("--tervin-bg", t.bg);
  set("--tervin-panel", t.panel);
  set("--tervin-raised", t.panel2);
  set("--tervin-line", t.line);
  set("--tervin-hairline", t.line2);
  set("--tervin-ink", t.ink);
  set("--tervin-ink-2", t.ink2);
  set("--tervin-muted", t.muted);
  set("--tervin-dim", t.dim);
  set("--tervin-accent", t.acc);
  set("--tervin-accent-hi", t.accHi);
  set("--tervin-accent-fill-hover", t.accFill);
  set("--tervin-accent-ink", t.accInk);
  set("--tervin-overlay", t.overlay);
  set("--tervin-block-hover", t.blockHover);
  set("--tervin-hover", t.panel2);
  set("--tervin-amber-bg", t.amBg);
  set("--tervin-amber-line", t.amLine);
  set("--tervin-amber-ink", t.amInk);
  set("--tervin-amber", t.amDot);
  set("--tervin-green", t.grn);
  set("--tervin-red", t.red);
  set("--tervin-well", t.well);
  // The floor, written on the root beside the well rather than swapped into it. A pane on
  // the alternate screen redefines `--tervin-well` to this on its own element — see
  // `.terminal-surface[data-alt-screen]` in `base.css` — so one pane can be on the dark
  // well while its sibling is not, which a root-level swap could not express.
  set("--tervin-well-alt", t.wellAlt);
  set("--tervin-well-line", t.wellLine);
  set("--tervin-well-raised", t.wellRaised);
  set("--tervin-well-hairline", t.wellHairline);
  set("--tervin-well-ink", t.wellInk);
  set("--tervin-well-ink-2", t.wellInk2);
  set("--tervin-well-muted", t.wellMuted);
  set("--tervin-well-accent", t.wellAcc);
  set("--tervin-well-running", t.wellRunning);
  set("--tervin-well-amber", t.wellAmber);
  // The four the Block card added. Written here with the rest of the interior rather
  // than in `base.css`, for the reason `WELL_INTERIOR` gives: `chrome.test.ts` measures
  // everything this function writes against the alt-screen well, and a well colour
  // defined outside that set could go below the floor with nothing to catch it.
  set("--tervin-well-card", t.wellCard);
  set("--tervin-well-green", t.wellGreen);
  set("--tervin-well-red", t.wellRed);
  set("--tervin-well-path", t.wellPath);

  // The Glow superset. Written under every chrome, not only Glow: a component reads
  // `--tervin-glow-cyan` and gets `none` under a flat chrome, which is what keeps the
  // component from asking which chrome it is in. Seventeen of these are not colours at
  // all. A filter function, a gradient, three glows, two opacities, three elevations,
  // two tints and five corners, which is why `chrome.test.ts` names each of them in
  // `NOT_A_COLOUR` rather than measuring it.
  set("--tervin-glass", t.glass);
  set("--tervin-glass-border", t.glassBorder);
  set("--tervin-glass-blur", t.glassBlur);
  set("--tervin-gradient", t.gradient);
  set("--tervin-glow-cyan", t.glowCyan);
  set("--tervin-glow-violet", t.glowViolet);
  set("--tervin-glow-amber", t.glowAmber);
  // An opacity rather than a shadow, because the mark's glow is a blurred copy of the mark
  // itself and a box-shadow follows an element's box rather than its shape. `.tervin-mark`
  // in `base.css` is the one reader of each.
  set("--tervin-mark-blend", t.markBlend);
  set("--tervin-mark-glow", t.markGlow);
  set("--tervin-mark-glow-hover", t.markGlowHover);
  set("--tervin-scrim", t.scrim);
  set("--tervin-diff-add", t.diffAdd);
  set("--tervin-diff-del", t.diffDel);
  set("--tervin-role-ink", t.roleInk);
  set("--tervin-role-planner", t.rolePlanner);
  set("--tervin-role-coder", t.roleCoder);
  set("--tervin-role-tester", t.roleTester);
  set("--tervin-role-reviewer", t.roleReviewer);
  set("--tervin-role-custom", t.roleCustom);
  set("--tervin-elevation-1", t.elevation1);
  set("--tervin-elevation-2", t.elevation2);
  set("--tervin-elevation-3", t.elevation3);
  set("--tervin-radius-panel", t.radiusPanel);
  set("--tervin-radius-card", t.radiusCard);
  set("--tervin-radius-chip", t.radiusChip);
  set("--tervin-radius-modal", t.radiusModal);
  set("--tervin-radius-button", t.radiusButton);

  root.dataset.appearance = c.appearance;
  root.style.colorScheme = c.appearance;
}

/**
 * Whether a program drawing in the well should assume a dark background.
 *
 * Measured off the well rather than read off the chrome's `appearance`, and the
 * difference is the whole point of the split: under Paper the *chrome* is light and the
 * well is still near-black, so a TUI told "light" would draw dark text into a black
 * rectangle. This is what answers a DEC mode 2031 query.
 *
 * **Both wells, and it takes no argument saying which.** The program asking is usually the
 * one about to claim the grid, so the well it is answered about and the well it will draw
 * on are not the same rectangle — and the answer has to be right for both. It is, because
 * every well any chrome writes is dark; `chrome.test.ts` holds that rather than leaving
 * it as an assumption this function quietly rests on. If a light well ever ships, this
 * needs the argument, and the test is what will say so.
 */
export function wellIsDark(c: ChromeTheme): boolean {
  // 0.5 is the midpoint of the relative-luminance range, which is where "is this
  // background dark" stops having a better answer than the obvious one.
  return relativeLuminance(c.tokens.well) < 0.5 && relativeLuminance(c.tokens.wellAlt) < 0.5;
}

/**
 * Which of a chrome's two wells a pane is on.
 *
 * xterm's own two words for its two buffers, deliberately: `term.buffer.active.type`
 * returns exactly this union, so the call site hands the terminal's answer straight
 * through instead of translating it into a vocabulary of ours that could drift from it.
 */
export type BufferKind = "normal" | "alternate";

/** The well one chrome paints under one buffer. */
export function wellFor(c: ChromeTheme, buffer: BufferKind): string {
  return buffer === "alternate" ? c.tokens.wellAlt : c.tokens.well;
}

/**
 * The xterm.js theme for one palette drawn inside one chrome's well.
 *
 * The first two arguments are needed and neither is optional, which is the split made
 * unavoidable at the call site: the sixteen colours and the foreground are the
 * palette's, and the background, the cursor's own contrast colour and the selection are
 * the chrome's. A caller that had only the palette would have to invent a background,
 * which is exactly what this change exists to stop.
 *
 * The third defaults to `"normal"` rather than being required, and that is the one place
 * a default is safe here: a caller that does not know about the alternate screen is a
 * caller building a terminal that is not on it yet, since a pane starts on the normal
 * buffer. `TerminalPane` re-applies the theme on `onBufferChange`, which is the only
 * event that can make this answer stale.
 */
export function toXtermTheme(
  p: TerminalPalette,
  c: ChromeTheme,
  buffer: BufferKind = "normal",
): Record<string, string> {
  const well = wellFor(c, buffer);
  return {
    background: well,
    foreground: p.foreground,
    cursor: p.cursor,
    // What the cursor punches through to, so it is the well and not the palette's.
    cursorAccent: well,
    selectionBackground: c.tokens.selection,
    // Without this xterm falls back to a flat grey of its own, which is the one colour
    // in the well that belongs to neither the chrome nor the palette.
    selectionInactiveBackground: c.tokens.selectionInactive,
    // The well's own scrollbar, which is xterm's to draw since 6.0.0 and was the
    // stylesheet's before it.
    //
    // 5.5 gave the viewport a native overflow and `base.css` coloured it with
    // `::-webkit-scrollbar-thumb` and `scrollbar-color`. 6.0.0 replaced the viewport
    // with a scrollable element that paints its own slider from these three theme
    // colours, so a stylesheet rule naming `.xterm-viewport` now styles a bar nothing
    // draws. The two values below are the two that rule carried, moved rather than
    // reinvented, which is why the well's scrollbar did not change appearance with the
    // upgrade. The third is xterm's own extra state: pressed goes one step past hover,
    // to the well's brighter ink, because a slider held under the pointer that looked
    // exactly like a hovered one would say nothing about being held.
    //
    // Well tokens and not chrome ones, for the reason the deleted rule gave: a scrollbar
    // over terminal output is on the well whatever the chrome is doing.
    scrollbarSliderBackground: c.tokens.wellRaised,
    scrollbarSliderHoverBackground: c.tokens.wellInk2,
    scrollbarSliderActiveBackground: c.tokens.wellInk,
    // xterm computes selection foreground itself when omitted, which keeps text
    // readable across palettes better than a fixed value would.
    black: p.ansi.black,
    red: p.ansi.red,
    green: p.ansi.green,
    yellow: p.ansi.yellow,
    blue: p.ansi.blue,
    magenta: p.ansi.magenta,
    cyan: p.ansi.cyan,
    white: p.ansi.white,
    brightBlack: p.ansi.brightBlack,
    brightRed: p.ansi.brightRed,
    brightGreen: p.ansi.brightGreen,
    brightYellow: p.ansi.brightYellow,
    brightBlue: p.ansi.brightBlue,
    brightMagenta: p.ansi.brightMagenta,
    brightCyan: p.ansi.brightCyan,
    brightWhite: p.ansi.brightWhite,
  };
}
