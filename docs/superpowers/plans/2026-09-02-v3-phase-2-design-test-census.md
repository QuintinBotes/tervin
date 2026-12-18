Census taken 2026-09-02 against commit 6cedebf on branch v3-phase-1, before phase 1's deletions landed. Line numbers drift; re-grep before trusting one. This is the input to the phase 2 plan: per test file, what it enforces, what it reads, which named rules fail under the Glow change, and whether the rule is rewritten (the spec changed it) or kept (the code conforms).

# The planned change this census measures against

(a) A third chrome, Glow, default beside Paper and Graphite. `ChromeTokens` gains glass (rgba), glassBorder (rgba), glassBlur (`blur(20px) saturate(1.2)`), gradient, glowCyan/glowViolet/glowAmber (box-shadows), scrim (rgba), diffAdd/diffDel (color-mix), role colours planner/coder/tester/reviewer/custom (hex), elevation1..3 (box-shadows), radius panel/card/chip/modal/button (px). Paper and Graphite set glass and glow to none and gradient to their flat accent. Some Glow tokens are not hex. (b) Control heights become exactly six: 20, 28, 32, 36, 44, 56. (c) Radii: panel 12, card 10, chip 6, modal 16, button 8. (d) Motion: ceiling 400ms; transform and opacity may move; left/top/width/height/margin/padding may not; infinite keyframes 1s to 2s only under a live-state selector; every loop has a reduced-motion rule. (e) Components under `ui/src/design/glow/`, each with a dom test. (f) Twelve surfaces with the chords of spec section 5; TasksSurface and PlanSurface retired. (g) The mark from `tervin-mark.svg`; the wordmark png in the top bar. (h) Glass, gradient fills on primary buttons and active underlines; gradient text banned except cyan paths. (i) New glyphs `⋮ ▼ ▲ ⌘ ⏎ ⑂ ❯ ✓`. (j) Glow type: body 14, surface title 22/600, section 17/600, subsection 15/600, control label 12.5/500, metadata 11.5 mono, labels 10.5 to 11 mono uppercase 0.06em.

# Background facts

**`ui/src/design/themes.ts`**
- `ChromeTokens` (lines 92 to 226) fields, all hex today: `bg, panel, panel2, line, line2, ink, ink2, muted, dim, acc, accHi, accFill, accInk, overlay, blockHover, amBg, amLine, amInk, amDot, grn, red, well, wellAlt, wellLine, wellRaised, wellHairline, wellInk, wellInk2, wellAcc, wellAmber, selection, selectionInactive` (the last two are rgba, the documented sole non-hex exception).
- `CHROMES` (line 401): Graphite then Paper. `CHROME_REQUIRED` (line 1183) is a compile-checked key list built from `RequiredKeys<ChromeTokens>`; grows with the interface.
- `PAPER_CHROME_ID`, `GRAPHITE_CHROME_ID` (361 to 363); no `GLOW_CHROME_ID`. `DEFAULT_CHROME_ID = GRAPHITE_CHROME_ID` (1084) with a comment arguing Graphite is default; replace when Glow is default. `findChrome(id)` (1428) falls back to `CHROMES[0]`.
- `applyChrome(c, root)` (1458 to 1500) maps fields to `--tervin-*` through a local `set(k, v)` that calls `setProperty` for any string; it does not assert hex. The docblock table (1440 to 1456) names four renames (`panel2` to `--tervin-raised`, `line2` to `--tervin-hairline`, `acc` to `--tervin-accent`, `amDot` to `--tervin-amber`); everything else is kebab of the field name. The new Glow fields have no mapping entries yet.
- `wellIsDark(c)` (1517) measures `well` and `wellAlt` luminance; chrome-agnostic.
- `WELL_INTERIOR` (385 to 399): one object (`wellRaised, wellHairline, wellInk, wellInk2, wellAcc, wellAmber`) spread into both chromes so the well never changes with the chrome. Whether Glow reuses it is a design question with test consequences (`design-doc.test.ts`, `well.test.ts`).

**`ui/src/lib/store.ts`**
- `Appearance.chromeId: string` (1188). `DEFAULT_APPEARANCE.chromeId = DEFAULT_CHROME_ID` (1321) references the constant, so repointing it in `themes.ts` is enough for new workspaces.
- `activeChromeId(appearance, system)` (1214 to 1222) hardcodes follow-system: light to Paper, dark to Graphite. With Glow added, "follow the system, dark" still resolves to Graphite unless rewritten. Feeds `app.themesync.dom.test.tsx` and `lib/store.themesync.test.ts`.
- The fused-theme migration (`appearanceFromStored`, exercised in `design/themes.custom.test.ts`) maps `drawnFor` to Paper or Graphite specifically, independent of the new-workspace default; no change needed.

**`ui/src/App.tsx`**: `export const SURFACES` (255) lists seven: `terminal, agents, ledger, review, plan, debug, history`; `tasks` is excluded from the array though `TasksSurface` still renders. `--topbar-h: 52px` (base.css 233).

**`ui/src/design/base.css`** `:root` (17 to 370+)
- `--sp-0..--sp-9` = 2,4,6,8,10,12,13,16,20,26 (42 to 51). `--dc-1..--dc-5` = 5,7,9,11,14 (67 to 71).
- `--text-surface:23px, --text-section:18px, --text-title:16px, --text-subsection:14px, --text-body:13px, --text-control:12.5px, --text-secondary:12px, --text-meta:11.5px, --text-chip:10.5px, --text-tag: var(--text-chip)` (123 to 153). Item (j) changes four of them; the architecture has one global `:root` scale with no per-chrome override, and several parsers assume exactly one `:root` block. This is the deepest structural gap: either the type change is global (Paper and Graphite move too) or `base.css` gains `[data-chrome="glow"]` overrides and every parser learns to read them.
- Control heights, "the whole set" (155 to 220): `--h-20, --h-22, --h-26, --h-28, --h-30, --h-31, --h-32` (seven named rungs, split into surface rungs and two chrome-band rungs). Item (b) replaces the family with `{20, 28, 32, 36, 44, 56}`: removes `--h-22, --h-26, --h-30, --h-31`, adds `--h-36, --h-44, --h-56`; every call site on a deleted rung must be remapped.
- Chrome geometry (222 to 366): `--topbar-h:52px` (to 56), `--surface-pad:14px`, `--inspector-w:330px`, `--review-tree-w:236px`, `--review-dock-h:172px`, `--tabstrip-h:29px`, `--pane-head-h:29px` (pinned equal), `--panelheader-h:38px`, `--statusrail-h:54px` (derived from the 31px dock item), `--keyhint-h:26px`, `--handle-w:5px`. Several are derived from the old rungs and need re-deriving.
- Radius scale: `--radius-chip:4px, --radius-control:5px, --radius-frame:14px, --radius-lg:12px, --radius-md:6px, --radius-panel:8px, --radius-sm:5px, --radius-system:12px, --radius-well:10px` (nine names, six values). Item (c) does not map onto these names: `--radius-panel` is 8 today, not 12; `--radius-chip` is 4, not 6; no `--radius-modal` or `--radius-button`. Tests assert the literal name-to-value pairing.
- One global elevation `--shadow-overlay: 0 24px 60px rgba(4, 4, 6, 0.28)` and one scrim `.overlay-scrim { background: rgba(4, 4, 6, 0.42) }`, asserted by several files as the only ones. Item (a) breaks that.

**`ui/src/components/Surface.tsx`** exports `SurfaceHeader, FilterChip, DataTable, DataRow, Cell, RunRow, NoticeStrip`, the exact set `surface-vocabulary.test.ts` imports. None of item (e)'s names exist; `ui/src/design/glow/` does not exist.

**`ui/src/components/Mark.tsx`** (79 lines): a prompt-chevron-plus-caret SVG (`viewBox="0 0 128 128"`, a stroked path in `var(--tervin-ink)` and one `<rect fill="var(--tervin-accent)">` caret). Consumers: `App.tsx`'s top bar identity button and the app icon plate per its docblock. `accent.test.ts` reads the literal `<rect ... fill="var(--tervin-accent)">` and will break. `SearchGlyph` in the same file is a separate magnifier, unaffected.

**Fonts** (`ui/src/design/fonts.css`): Geist 400, 500, 600, 700; Geist Mono 400. `.surface-title` 500 to 600 may orphan weight 500 if `.wordmark` was its only other reader; `fonts.test.ts` compares bundled to rendered weights.

# `ui/src/design/*.test.ts`

## `chrome.test.ts`: REWRITE
- Reads `./themes`, `./contrast`.
- Fails: `exactly_two_chromes_ship_and_one_is_light_and_one_is_dark` (165): `toHaveLength(2)` and the appearance pair. `the_alt_screen_well_is_the_darkest_colour_${chrome.id}_writes` (68, one per chrome): asserts every written property matches `/^#[0-9a-fA-F]{6}$/` (85); Glow's rgba/gradient/box-shadow values fail on first sight. `every_token_a_chrome_declares_reaches_a_custom_property_or_is_named_as_not` (173): `notWritten = {selection, selectionInactive}` and `properties.size === declared.length + 1` need the new fields' bookkeeping. `the_ordinary_well_is_free_to_sit_above_the_chrome_around_it` (102) names Graphite and Paper only (130 to 137, 142) and silently omits Glow.
- Rewrite per spec: keep the darkest-well clause for all three (measure only tokens that are colours; excuse the named non-colour tokens), add the live-state clause for gradient, glow and blur.

## `motion.test.ts`: REWRITE (the spec names it)
- Reads every `.css` and every `.tsx?` under `ui/src`.
- Fails: `LAYOUT` (285) includes `transform, translate, scale, rotate`; `MAY_MOVE` (268) lacks `transform`. `CEILING_MS = 180` (329). `the_scale_carries_one_duration_and_the_deleted_rungs_stay_deleted` (397) asserts `--motion-fast === 120ms` and exactly one `--motion-*` name. `reads_enough_of_the_stylesheet_that_a_broken_parse_cannot_pass_silently` (454) hardcodes `TRANSITIONS.length === 7` (463) and the keyframe list `overlay-scrim-in from`, `bell-pulse from`, `bell-pulse to` (474 to 478).
- New rules: ceiling 400; transform and opacity movable; the box-model properties forbidden; an infinite-keyframes census requiring 1s to 2s and a live-state selector; a reduced-motion pairing per loop.

## `tokens.test.ts`: KEEP
- Dynamic. Two exact arrays may need one-line additions: interpolations (360 to 365), unread tokens (383, currently `["--radius-system"]`): a Glow token defined before its first reader lands appears as unread.

## `token-values.test.ts`: REWRITE
- Reads `base.css` (the single `:root` block).
- Fails: `adds no radius rung the design pass has not been measured against` (161, array 209 to 219). `adds no type rung the roles have not been assigned to, and keeps none unread` (350, array 384 to 395). `raises an overlay at Paper Chrome's value and nothing else at all` (279) and `draws the scrim from the same ink, and from no token at all` (302). Spacing (224) likely unaffected. `sets a surface title at 16px` (335) is `.title`, probably unaffected.

## `geometry.test.ts`: REWRITE the "one shadow" block
- Fails: `elevation_is_one_token_and_only_an_overlay_carries_it` (231): every `box-shadow` must be `var(--shadow-overlay)` or `inset`, and exactly `.overlay-surface` carries it (255). `the_only_shadow_a_component_writes_is_the_tab_insertion_line` (258): `writers` equals `["App.tsx"]` (276); the walk covers `ui/src/design/glow/`.
- Scrim tests (137, 190) loop `CHROMES` and skip non-hex; `no_component_writes_a_colour_literal` (284) already excludes `design/`.

## `well.test.ts`: REWRITE (narrow)
- `moves_the_wells_background_by_one_step_and_nothing_else_about_it` (175): `const [first, second] = CHROMES.map(...)` destructures two; with three chromes one is silently dropped. Make it all-vs-all. The rest loops `CHROMES` or scans CSS and holds if Glow's well-interior values stay hex.

## `surface-vocabulary.test.ts`: REWRITE the type assertion
- `draws_the_title_at_the_rung_the_redesign_adds_rather_than_at_the_dialog_rung` (78): `--text-surface === "23px"` (83), weight `"500"` (86). `is_the_only_reader_of_the_rung_it_introduced` (117): `--h-28` sole reader `.filter-chip` (118); fragile under the new Chip/Segmented set.

## `components.test.ts`: REWRITE (largest surface)
- `defines_four_surface_rungs_and_two_chrome_heights_and_no_others` (118, array 150 to 158). `keeps_the_chrome_heights_out_of_every_surface_and_the_rungs_out_of_the_bands` (161, selector array 179 reading `--h-31`/`--h-32`). `is_read_rather_than_written_at_every_height_in_its_range` (182): scans bare `height` literals 20 to 30; widen. `holds_the_fatal_overlays_two_buttons_at_the_shell_rung_it_cannot_read` (205) reads `--h-26` (217) for `main.tsx`'s fallback overlay. `gives_each_of_the_three_rungs_its_own_height_and_the_dialog_rung_its_own_corner` (235): `.btn` `--h-26`, `.btn-xs` `--h-22`, `.btn-lg` `--h-30`, `--radius-control`/`--radius-md`. `keeps_the_state_chip_and_the_waiting_chip_a_rung_apart_in_every_dimension` (324): `.chip` `--h-20`/`--radius-chip`, `.chip-waiting` `--h-32`/`--radius-panel`. `.theme-swatch` (673) `--h-26`/`--radius-chip`. `.setting-row .btn` (773) `--h-30`/`--radius-md`. `.nav-col > .nav-item` (872) `--h-30`. Section title (1039) `--text-section`/600. `the_one_colour_a_component_writes_that_is_not_a_token` (1061): `["components/ThemeEditor.tsx #000000"]` scoped to `components/`; a parallel scan of `design/glow/` is needed if the same discipline applies.

## `accent.test.ts`: REWRITE
- `names_every_stylesheet_rule_that_reaches_for_teal` (309): `ENUMERATED` map (192 to 307) of about 25 selector-to-role entries; new accent-bearing rules (Pill, Chip, Toggle, Segmented, Tabs, gradient fills) are unlisted. `keeps_the_accent_a_caret_in_the_mark_rather_than_a_field_anywhere_else` (319): regex on `components/Mark.tsx` (342) for the accent rect; the new mark has none, `caret` is null, fails outright. `holds_the_products_one_gradient_to_hard_divisions_of_flat_colour` (455): the chrome swatch in `SettingsPanel.tsx` is the only gradient; the mark and primary buttons break it. `keeps_every_seam_in_the_swatch_visible_under_both_chromes` (490) loops `CHROMES` but `BELOW_THE_RULE` (527) is keyed by the two ids. `FILL_SITES` (365 to 405) and the pixel array `[30,30,16,28,26,30,2,7,17,5]` (437) contain the deleted rungs.

## `contrast.test.ts`: REWRITE (most numerically loaded)
- `every_chrome_the_product_ships_is_in_the_table_above` (164): `CHROME_FLOORS` (149) keyed `{graphite, paper}`; the generated `${chrome.id}_reads_at_the_level_a_workspace_has_to` (154) throws for glow. `the_high_contrast_palette_earns_its_name_under_both_chromes_and_not_only_one` (591): literals 5.96 and 6.14 (608 to 609). `only_the_palette_entries_named_here_fall_below_AA_large` (314, `BELOW_AA_LARGE` 299) and `only_the_chrome_text_pairs_named_here_fall_below_the_ratio_their_size_requires` (1321, `BELOW_AA` 1302): new entries under Glow; and Glow's `panel` is translucent rgba, which the hex-only contrast machinery cannot evaluate (`contrast.ts` throws on non-hex). `the_scan_reads_enough_of_the_stylesheet_that_an_empty_walk_cannot_pass` (1407): per-chrome `PROPERTIES.size === 31` and `familyPairs === 57` (1414, 1426 to 1427) break for all three chromes once `CHROME_REQUIRED` grows. `the_ten_and_a_half_pixel_section_label...` (1221): `["graphite 6.03","paper 5.40"]` (1236). Dynamic tests (574, 379, 390, 345) hold. Tables: `CHROME_FLOORS` 149, `SLOT_FLOORS` 201 to 221, `ON_WHITE` 461 to 477 (Paper-only, unaffected), `BELOW_AA_LARGE` 299 to 312, `WORST` 1145 to 1179, `BELOW_AA` 1302 to 1319.
- Architecture decision needed: how to measure text on a translucent panel (composite over `bg` at the declared alpha, then measure).

## `contrast.composited.test.ts`: KEEP
- All chrome-dependent tests loop `CHROMES`; auto-generates Glow cases; passes if the referenced tokens are hex. Lists `TEXT_AT_OPACITY` (137 to 158), `NOT_TEXT` (165 to 202), `BOUNDARIES` (281 to 310) are chrome-agnostic.

## `review.test.ts`: KEEP. `dots.test.ts`: KEEP. `dim.test.ts`: KEEP. `emdash.test.ts`: KEEP (scans new glow files too). `emoji.test.ts`: KEEP (new glyphs are not pictographic). `wording.test.ts`: KEEP. `test-counts.test.ts`: KEEP. `theme-file.test.ts`: KEEP. `theme-image.test.ts`: deleted in phase 1. `themes.dom.test.ts`: KEEP (loops `CHROMES`). `bell-pulse.test.ts`: KEEP. `type-floor.test.ts`: KEEP (floor stays 10.5, read from DESIGN.md's sentence). `docs-consistency.test.ts`: KEEP.

## `glyphs.test.ts`: REWRITE (additive)
- `accounts for every non-ASCII character in the source, with nothing unlisted` (459): `INVENTORY` (313 to 356) lacks `⋮` and `⑂` and has `▾ ▸` rather than `▼ ▲`. Add entries with the bundled-coverage decision measured against the real fonts.

## `prose.test.ts`: REWRITE the file lists
- `reads a line for every surface header, so a new one cannot arrive unmeasured` (410): `files` (334 to 343) and the exact match (427 to 436) list eight components including `PlanSurface.tsx` and `TasksSurface.tsx`. `TWO_SENTENCE_SURFACES` (403) keys `TasksSurface.tsx`; `COMPUTED` (317) has `PlanSurface.tsx`. Budgets (152/204 from `ch`) likely survive.

## `overlays.test.ts`: REWRITE the material test
- `pins_the_material_the_card_is_made_of_under_both_chromes` (271): `.overlay-surface` `border-radius === var(--radius-lg)` (291) and `--shadow-overlay === "0 24px 60px rgba(4, 4, 6, 0.28)"` (287). `writes_the_overlay_corner_and_the_one_shadow_in_the_stylesheet_and_nowhere_else` (253) bans components naming those tokens; track new names. `finds_every_dialog...` (186) is a floor.

## `terminal-surfaces.test.ts`: REWRITE the `--h-22` test
- `every_bar_on_the_wells_edge_is_the_one_height_the_stacking_arithmetic_assumes` (269): `--h-22` (286); `.well-mark` and `BROADCAST_STRIP_H` need a surviving rung. `the_pane_header_and_the_tab_above_it_are_the_two_ends_of_one_shape` (289) reads the tokens dynamically. Spacing and radius scans (421, 473) derive from `ROOT`. Counts `bars.length === 10` (519), `fixed.length === 1` (537).

## `design-doc.test.ts`: REWRITE (the spec names it)
- `prints_both_height_sets_base_css_declares_and_no_member_outside_them` (166): arrays `[20,22,26,28,30]` and `[31,32]` (186 to 200). The colour table block (388): `ROWS` regex (420) expects three columns and hex only; `holds_the_two_values_applyChrome_writes_for_every_row` (423) branches `paper ? row.paper : row.graphite` (430). `accounts_for_every_property_a_chrome_writes` (446): expected-missing `["--tervin-hover"]` (464). `says_the_well_interior_does_not_move_between_the_chromes` (489) loops all writes; fails if Glow's well interior differs. Dynamic blocks needing document-plus-code moves: type rungs (151), radius rungs (203, parser expects `N (role) / N (role)` prose), motion ceiling (366), keyboard table (535).

## `fonts.test.ts`: KEEP, named risk
- `bundles a face for each weight the interface renders, and for no other` (203): if `.surface-title` 500 to 600 orphans weight 500, the exact-set comparison fails; either drop the 500 file or keep a 500 reader.

# Elsewhere

## `ui/src/components/components.dom.test.tsx`: REWRITE (extend)
- `draws_the_same_markup_under_both_chromes_because_no_component_branches_on_one` (288) renders `"graphite"` then `"paper"` (289, 292); `makes_both_of_the_differences_the_comparison_excises...` (302) likewise. `every pinned component, under each chrome` (273) loops. Extend to all pairs.

## `ui/src/components/accessibility.dom.test.tsx`: REWRITE (broaden)
- Assumes one animation (`bell-pulse`) is the sole `no-preference` exception (filter `.includes("bell")` at 1619). Item (d)'s loops need a full enumeration with a reduced-motion rule each. Line 56's comment about `TasksSurface` goes stale.

## `ui/src/components/overlays.dom.test.tsx`: REWRITE (narrow)
- `no overlay branches on which chrome is in force` (352) mounts `"graphite"` and `"paper"` (363, 368). `sets_the_approval_sheets_heading...` (384) loops.

## `ui/src/components/empty.dom.test.tsx`: REWRITE (extensive)
- Imports `PlanSurface` (93) and renders it (1341, 1396, 1412, 1431); `SITES` entries for `PlanSurface.tsx` (617, 623) and `TasksSurface.tsx` (725, 736, 750, 1241, 1242); `SURFACES` flags (966, 1002). New surfaces need entries as they land.

## `ui/src/components/reachable.test.ts`: KEEP, widen scope
- Scans `ui/src/components/` only (21 to 22); `ui/src/design/glow/` is uncovered. Widen or add a sibling.

## `ui/src/components/surfaces.dom.test.tsx`: KEEP (one unrelated `"plan"` mode string).

## `ui/src/components/surfaces.saywhat.dom.test.tsx`: DELETE
- Both describes target `PlanSurface` (18, 54, 66, 75) and `surface: "tasks"` (86). Nothing salvageable.

## `ui/src/components/topbar.dom.test.tsx`: REWRITE
- `measures 52px on every surface...` (174): `"52px"` (181). `SURFACES` (148 to 156) lists the old seven. `leaves no waiting chip in the bar while nothing is waiting` (192): chord text `"⌘2"` (209); Agents moves to ⌘3.

## `ui/src/components/statusrail.dom.test.tsx`: REWRITE (narrow)
- `measures the chrome token, and the token is 54px` (255): derived from the 31px dock item; re-derive.

## `ui/src/components/keyreference.dom.test.tsx`: KEEP (uses `formatChord`).

## `ui/src/app.chromeswitch.dom.test.tsx`: REWRITE (extend)
- Hardcodes Graphite and Paper (86, 94, 114, 120, 133, 136). Extend the walk to Glow, including `leaves_the_palette_exactly_where_it_was`.

## `ui/src/app.layout.dom.test.tsx`: KEEP. `ui/src/app.keys.dom.test.tsx`: KEEP. `ui/src/lib/keymap.test.ts`: KEEP. `ui/src/lib/doc-chords.ts`: KEEP. `ui/src/lib/exports.reachable.test.ts`: KEEP. `ui/src/lib/docs.references.test.ts`: KEEP. `ui/src/lib/docs.citations.test.ts`: KEEP.

## `ui/src/app.density.dom.test.tsx`: REWRITE the surface list
- `SURFACES` (285 to 357) includes `plan` and `tasks` with `present`/`collapses` fixtures; add the five new surfaces. `it.each(CHROMES)` (361) is dynamic.

## `ui/src/app.zones.dom.test.tsx`: REWRITE (narrow)
- `"52px"` (460). `var(--h-28)` tab height (624) survives numerically; re-verify.

## `ui/src/app.keybindings.dom.test.tsx`: REWRITE wholesale
- `mod_1_through_mod_8_reach_the_seven_surfaces_and_mod_6_reaches_the_terminal` (322): `order` (334 to 342) and the `⌘6` hole assertion (353 to 363). New table of twelve.

## `ui/src/lib/docs.chords.test.ts`: KEEP, content maintenance
- `NOT_SHIPPED_DOCUMENTS` already excludes `docs/superpowers/` for this reason (61 to 65). `NOTHING_DISPATCHES_IT` `⌘6` entries (144 to 159) go stale but do not fail; delete them when ⌘6 binds Overview, and rewrite the two passages they excuse. README, CLAUDE.md and DESIGN.md chord prose must be spelled in `formatChord` order and bound before they are printed.

## `ui/src/lib/docs.claudemd.test.ts`: REWRITE one array
- `counts the surfaces the exported list declares` (261): `words` (267) stops at "eight"; extend through "twelve".

## `ui/src/lib/docs.readme.test.ts`: REWRITE one array
- `the_readme_names_every_surface_the_workspace_has` (131): `COUNT_WORDS` (99) stops at "Ten"; index `labels.length - 4` overflows at twelve. Extend through "Twelve".

## `ui/src/lib/docs.evidence.test.ts`: KEEP, watch renames
- Renamed tests cited in shipped documents break it; check citations when renaming.

## `tests/e2e/visual.e2e.ts` and `tests/e2e/visual.ts`: REWRITE, needs new baselines
- `CHROMES = ["paper", "graphite"]` (visual.e2e.ts 95). `export type ChromeId = "paper" | "graphite"` (visual.ts 328). `SETTLE_MS = 250` (315) sits under the new 320ms spring; raise past 400. Docblock at 2704 counts twelve pictures under two chromes. Glow baselines under `tests/e2e/baselines/glow/` must be captured, not written.

# The twelve most concrete breakages

1. `chrome.test.ts`: the two-chrome count and the hex-only scan.
2. `contrast.test.ts`: every table keyed by the two ids and the per-chrome 31/57 counts; plus translucent-panel measurement.
3. `design-doc.test.ts`: the height-set parser, the three-column hex colour table, the missing-property list.
4. `components.test.ts`: the seven-rung array and dozens of height/radius pairings.
5. `token-values.test.ts`: the radius and type arrays; the chrome-scoped type scale has no home.
6. `accent.test.ts`: the mark's caret regex and the one-gradient rule.
7. `motion.test.ts`: `LAYOUT`/`MAY_MOVE`, the 180 ceiling, the one-duration rule, the keyframe list.
8. `prose.test.ts`, `empty.dom.test.tsx`, `surfaces.saywhat.dom.test.tsx`: `PlanSurface`/`TasksSurface`.
9. `topbar.dom.test.tsx`, `app.density.dom.test.tsx`, `docs.claudemd.test.ts`, `docs.readme.test.ts`: the seven-surface lists and short number-word arrays.
10. `app.keybindings.dom.test.tsx`: the whole old chord table.
11. `tests/e2e/visual.ts` and `visual.e2e.ts`: the two-chrome type and array; new baselines.
12. `glyphs.test.ts`: `⋮ ▼ ▲ ⑂` unlisted.
