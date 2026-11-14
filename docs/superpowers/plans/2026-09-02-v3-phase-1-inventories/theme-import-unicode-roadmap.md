Inventory taken 2026-09-02 against commit 6cedebf on branch v3-phase-1. Line numbers drift; re-grep before trusting one.

# DELETION 1: theme import from other terminals and from images

## A. Files to delete whole

1. `ui/src/design/theme-image.ts`
2. `ui/src/design/theme-image.test.ts`
3. `ui/src/design/theme-image.fixture.png`

Nothing else references these three (`grep -rln "theme-image\|themeImage\|ThemeImage"` in `ui/src` returns only these three plus `ThemeEditor.tsx` and `api.ts`, both edited below).

The plan adds to this task: `crates/session-manager/src/palette.rs`, `crates/session-manager/tests/palette_import.rs` and its fixtures, and the `plist` dependency, because Task 1 removed the other of `palette.rs`'s two callers (see F).

## B. Files to edit

### `crates/tervin-app/src/commands.rs`
- **Lines 219 to 222**: doc-comment bullet `//! - [\`theme_import_terminal\`], the same dialog...`: delete.
- **Lines 231 to 236**: doc-comment bullet `//! - [\`theme_image\`], the image the user chose...`: delete. (The `[\`theme_import\`]` bullet at 211 to 218 and `[\`zellij_layout_import\`]` bullet at 223 to 230 stay, untouched, between/around these; Task 6 removes the zellij one.)
- **Lines 9992 to 10007**: `theme_import_terminal` doc comment + `#[tauri::command] pub async fn theme_import_terminal(...)`: delete whole function (line 9986 to 9990's `theme_import`/`theme_export` stay).
- **Lines 10009 to 10106**: the whole `theme_image` block: delete whole: doc comment for `MAX_THEME_IMAGE` (10009 to 10015), `const MAX_THEME_IMAGE: u64 = 24 << 20;` (10016), `struct ThemeImage` + doc (10018 to 10025), `fn read_theme_image` + doc (10027 to 10092), `pub async fn theme_image` + doc (10094 to 10106). Next code after is `// ==== universal search` at 10108, untouched.
- **Lines 14403 to 14434**: test `fn an_image_for_palette_generation_is_bounded_by_extension_and_size()` (the `#[test]` attribute through closing `}`): delete whole. The adjacent `a_file_too_large_to_be_a_theme_is_refused_by_its_size` (theme_import's own size test) and `a_theme_export_replaces_the_file_it_wrote_last_time` stay.

### `crates/tervin-app/src/lib.rs`
- **Lines 1218 to 1219**: `commands::theme_import_terminal,` and `commands::theme_image,`: delete both lines from `generate_handler![...]`. Lines 1216 (`commands::theme_export,`) and 1217 (`commands::theme_import,`) stay.

### `ui/src/lib/api.ts`
- Doc comment + `export const themeImportTerminal = (path: string) => invoke<PaletteImport>("theme_import_terminal", { path });` (about lines 3860 to 3872): delete.
- `/** An image the user chose... */ export interface ThemeImage {...}` + doc comment + `export const themeImage = (path: string) => invoke<ThemeImage>("theme_image", { path });` (about lines 3874 to 3887): delete.
- `export interface PaletteImport` (about line 1070) and `PaletteOutcome` (about line 1082): the survey said keep because `OnboardingSurvey.palettes` used them; Task 1 deleted that reader, so after this task they have no reader and go too.

### `ui/src/components/ThemeEditor.tsx`
- Line 51: `paletteFromImportedPalette,`: remove from the `theme-file` import block (lines 46 to 55); it becomes unused here (still exported from `theme-file.ts` for `store.ts`, see F).
- Line 56: `import { ansiFromImage } from "../design/theme-image";`: delete.
- Lines 152 to 154: comment `// Two formats through one button, told apart by extension below...`: rewrite (now only one format) or delete.
- Line 155: `filters: [{ name: "Theme", extensions: ["json", "terminal"] }],`: change to `extensions: ["json"]`.
- Lines 159 to 162: the `if (picked.toLowerCase().endsWith(".terminal")) { await importTerminalFile(picked); return; }` branch: delete.
- Lines 182 to 213: whole `importTerminalFile` function: delete.
- Lines 215 to 241: whole `generateFromImage` function: delete.
- Lines 385 to 387: JSX `<button className="btn" data-testid="theme-generate" onClick={generateFromImage}>Generate from an image…</button>`: delete. The `theme-export` button and the `theme-import` button ("Import from a file…") stay; the latter still handles JSON import.
- Lines 435 to 474: `GENERATOR_EDGE` const (435 to 443) and `decodeOnCanvas` function (445 to 474): delete whole block (nothing else calls `decodeOnCanvas`).
- Line 451: (inside deleted block) comment cites `design/theme-image.test.ts`; goes with the block.

### `ui/src/lib/strings.ts`
- Line 1500: `"palette.image.noCanvas": "The canvas could not be created, so nothing was generated.",`: delete.
- Line 1501: `"palette.image.undecodable": "The file could not be decoded as an image.",`: delete.
- These two keys are used only inside the deleted `decodeOnCanvas`; confirmed no other referrer.

### `crates/session-manager/src/palette.rs`, `crates/session-manager/tests/palette_import.rs`
The survey said do not delete while onboarding used them. Task 1 removed that caller, so this task deletes them: the module, the `pub mod palette;` line and re-exports in `crates/session-manager/src/lib.rs`, the integration test, its fixtures (find them with `grep -rn fixtures crates/session-manager/tests/palette_import.rs`), and `plist` in `crates/session-manager/Cargo.toml` if `grep -rn plist crates/session-manager/src` shows no other user.

### Cargo dependencies
No image-decoding crate (`image`, `png`, etc.) exists anywhere in the workspace; `read_theme_image` never decoded the bytes; the webview did. `base64` (used by `read_theme_image`) is also used elsewhere in `commands.rs` (`remote_integration_plan`'s test, line about 14086, which Task 3 deletes; Task 3 re-checks the dependency).

## C. Test files that reference it

| File | Action |
|---|---|
| `ui/src/design/theme-image.test.ts` | Delete whole (with the .ts file). |
| `ui/src/components/settings.themes.dom.test.tsx` | Delete the whole `describe("importing a Terminal.app export through the same button", () => { ... })` block, **lines 458 to 540** (helper `terminalRead()` and both `it(...)`s inside it). The `describe("exporting and re-importing", ...)` block above (324 to 457) stays; it tests the JSON `theme-import`/`theme-export` flow, unaffected. Line 459's comment `/** A read outcome in the shape \`theme_import_terminal\` answers with. */` goes with the deleted block. |
| `ui/src/app.themeedit.dom.test.tsx` | **Checked, no edit needed.** Contains no reference to `themeImportTerminal`, `themeImage`, `theme-generate`, or the terminal-import branch; it only tests save/apply repainting. |
| `crates/session-manager/tests/palette_import.rs` | Delete whole (this task, per the plan's ruling). |
| `crates/tervin-app/src/commands.rs` (`#[cfg(test)] mod tests`) | Delete `an_image_for_palette_generation_is_bounded_by_extension_and_size` (14403 to 14434), as above. |

## D. Doc mentions

| File | Location | Status |
|---|---|---|
| `docs/ARCHITECTURE.md` | The "ANSI palette" paragraph Task 1 kept under `## The ANSI palette is the user's prompt`, naming `session-manager/src/palette.rs`, `iTerm2`, `Ghostty`, `Alacritty`, and citing `a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed` / `terminal_app_is_named_as_a_shortfall_rather_than_left_out` (both in `palette_import.rs`). | Delete the heading and paragraph, and its index entry, in this task; `docs.evidence.test.ts` would otherwise fail on the two cited test names. |
| `docs/ARCHITECTURE.md` | Line 66, crate-tree line: `├── session-manager     shells, terminal profiles, palette import, SSH, tmux/zellij, serial` | Remove `palette import, `. |
| `CLAUDE.md` | Line 158 (mirror of the above) | Remove `palette import, ` identically. **`docs.cratemap.test.ts` holds these two lines to each other.** |
| `CHANGELOG.md` | Lines 789, 791, 1191 under `## 1.0.0` | **Do NOT edit.** Historical record under a shipped version heading. |
| `docs/DESIGN.md`, `docs/COMPONENTS.md`, `docs/INDICATION.md`, `docs/ACCESSIBILITY.md`, `docs/AGENTS.md`, `README.md`, `docs/specs/UI-UX-2026-08.md` | **Checked, no hits** for `theme_import_terminal`, `theme_image`, ".terminal file import", "palette generated from an image", except: | |
| `docs/INDICATION.md` | Line 406, row for `OnboardingSurvey.palettes` (screen: sixteen swatches per terminal; cites `store.importPalette`) | Task 1 should have removed it with the survey; if it is still there, remove it here. |
| `docs/superpowers/TODO.md` | Line 19: `- [ ] Theme import from terminals and images. open.` | Flip to done. |

## E. Consistency tests likely to trip, and why

- **`ipc.registered.test.ts`**, `every_command_the_ui_invokes_is_registered`: trips if `api.ts`'s `invoke("theme_import_terminal"...)`/`invoke("theme_image"...)` calls are removed but `lib.rs`'s `generate_handler!` registrations are not (or vice versa for `every_registered_command_has_something_that_calls_it`). Both sides must land together.
- **`exports.reachable.test.ts`**: not tripped: `themeImportTerminal`/`themeImage` are deleted along with their only caller; `CHROMES`/`WCAG`/`contrastRatio` (imported by the deleted `theme-image.ts`) have many other referrers.
- **`docs.evidence.test.ts`**: trips if the palette paragraph in ARCHITECTURE.md survives the deletion of `palette_import.rs` (two cited test names).
- **`docs.cratemap.test.ts`**: the "palette import" crate-map line in both `ARCHITECTURE.md` and `CLAUDE.md` is cross-checked; edit identically.
- **`docs.security.test.ts`**: not tripped; `SECURITY.md` has no numeric bound tied to `MAX_THEME_IMAGE` or these commands.
- **`capability_surface.rs`**: not tripped. `dialog:allow-open`'s prose already only names `theme_import` (JSON), which stays.
- **`man_and_completions.rs`**: not applicable.
- **`test-counts.test.ts` / `docs/test-counts.json`**: Task 8 re-records.

## F. Shared: must NOT be deleted

- **`ui/src/design/theme-file.ts`**: this **is** Tervin's own theme-file export/import format (`theme_export`/`theme_import` IPC commands, `readPaletteFile`, `paletteFileText`, `draftFrom`, `paletteFromDraft`). It stays whole. Its own docblock: "the format is this module's alone... The two host commands are still called `theme_export` and `theme_import`."
- **`paletteFromImportedPalette` and `ImportedPalette`** (defined in `ui/src/design/theme-file.ts`, lines 239 to 290 or so): used by `ThemeEditor.tsx`'s `importTerminalFile` (being deleted) **and** `ui/src/lib/store.ts`'s `importPalette` action (line 6303), which the onboarding-apply flow called (deleted in Task 1). After this task, check `grep -rn "importPalette\|paletteFromImportedPalette\|ImportedPalette" ui/src`: if nothing outside `theme-file.ts` and its test reads them, `store.importPalette` goes and the two `theme-file.ts` exports stay only if `theme-file.test.ts` exercises them (the reachability rule allows a test as the referrer).
- **`base64` crate** in `tervin-app/Cargo.toml`: used by the `remote_integration_plan` test until Task 3.
- `theme_import` and `theme_export` commands and the JSON import button: stay.

---

# DELETION 2: the Unicode picker

## A. Files to delete whole

1. `ui/src/components/UnicodePicker.tsx`
2. `ui/src/components/unicodepicker.dom.test.tsx`
3. `ui/src/lib/unicode-table.ts`
4. `ui/src/lib/unicode-table.test.ts`

## B. Files to edit

### `ui/src/lib/keymap.ts`
- **Lines 204 to 207**: comment (`// ⇧⌘U for Unicode...`) + `{ id: "unicode.picker", label: "Insert a character", keys: "mod+shift+u", when: "global" },` in `DEFAULT_BINDINGS`: delete.
- **Line 457**: `"unicode.picker": { where: "window" },` in `ACTION_STATUS`: delete.
- (Confirmed: no entry in `PERFORMABLE_ACTIONS` or `PARAMETERIZED_ACTIONS`.)

### `ui/src/App.tsx`
- Line 134: `import { UnicodePicker } from "./components/UnicodePicker";`: delete.
- Line 1140: `{s.unicodePickerOpen && <UnicodePicker />}`: delete.
- Lines 5381 to 5382: comment `// The Unicode picker, for exactly the reason paste history is here.` + `s.setUnicodePicker(false);` (inside the global Escape handler): delete.
- Lines 5482 to 5487: comment block (`// Opened with or without a pane...`) + `case "unicode.picker": s.setUnicodePicker(true); return "done";` (inside the action-dispatch switch): delete.

### `ui/src/lib/store.ts`
- Line 1783: `state.unicodePickerOpen ||`: delete from the `overlayOpen` boolean-OR chain.
- Lines 2116 to 2123: doc comment (`/** The Unicode picker overlay. ... */`) + `unicodePickerOpen: boolean;` field in the state interface: delete.
- Line 3072: `setUnicodePicker: (open: boolean) => void;` (action interface): delete.
- Line 4922: `unicodePickerOpen: false,` (initial state): delete.
- Line 5288: `setUnicodePicker: (unicodePickerOpen) => set({ unicodePickerOpen }),` (action impl): delete.

### `ui/src/components/CommandPalette.tsx`
- Line 1473 (comment only): `// and UnicodePicker carry the same note for the same reason.`: reword (drop the UnicodePicker clause); the row-building logic is dynamic (driven from `DEFAULT_BINDINGS`/`ACTION_STATUS`) and needs no functional edit.

### `ui/src/app.harness.tsx`
- Line 208: `unicodePickerOpen: false,`: delete. **Careful:** the preceding comment block (lines about 202 to 207: "The character picker and the file viewer, and they were the two overlays this list did not close. Both draw a modal dialog...") describes **both** `unicodePickerOpen` (this line) **and** `markdownFile: null,` (the next line, which stays). Reword the comment to refer only to the file viewer, not "the two overlays"; do not delete the whole comment, since `markdownFile: null,` and its regression-test citation (`tab_does_not_walk_out_of_directory_jump`) remain relevant.

### `ui/src/app.escape.dom.test.tsx`
- Line 76: `{ field: "unicodePickerOpen", open: () => useWorkspace.getState().setUnicodePicker(true) },` in the `OVERLAYS` array: delete. Required both because `setUnicodePicker` no longer exists and because the per-entry generated test `closes_the_unicode_picker_open_overlay` would reference a deleted store action.

### `ui/src/components/overlays.dom.test.tsx`
- Line 50: `import { UnicodePicker } from "./UnicodePicker";`: delete.
- Line 209: `["unicode picker", <UnicodePicker key="c" />],` in the `OVERLAYS` array: delete.

### `ui/src/components/accessibility.dom.test.tsx`
- Line 697: `["UnicodePicker", "the character picker", () => useWorkspace.setState({ unicodePickerOpen: true })],` in the `OVERLAYS` array: delete. **This one is two-way machine-checked** (see E); leaving it in place is a guaranteed test failure once `UnicodePicker.tsx`/its App.tsx render site are gone.

### `ui/src/components/empty.dom.test.tsx`
- Lines 605 to 609: `SITES` array entry `{ file: "components/UnicodePicker.tsx", says: "No character here is named", kind: "no-match" },`: delete.
- Line 1016: `SURFACES` table entry `"components/UnicodePicker.tsx": { lists: true },`: delete.

## C. Test files that reference it

| File | Action |
|---|---|
| `ui/src/components/unicodepicker.dom.test.tsx` | Delete whole. |
| `ui/src/lib/unicode-table.test.ts` | Delete whole. |
| `ui/src/components/overlays.dom.test.tsx` | Edit: remove import (line 50) and array entry (line 209). |
| `ui/src/components/accessibility.dom.test.tsx` | Edit: remove array entry (line 697). |
| `ui/src/components/empty.dom.test.tsx` | Edit: remove `SITES` entry (605 to 609) and `SURFACES` entry (1016). |
| `ui/src/app.escape.dom.test.tsx` | Edit: remove `OVERLAYS` entry (line 76). |
| `ui/src/app.harness.tsx` | Edit: remove `unicodePickerOpen: false,` (line 208) and reword the shared comment above it. |
| `ui/src/lib/keymap.test.ts` | **Checked, no edit needed.** No "unicode" reference; it asserts counts relative to `DEFAULT_BINDINGS.length` dynamically. |
| `ui/src/design/glyphs.test.ts` | **Checked, very unlikely to need edits**, but run it after deletion. `unicode-table.ts`'s data table is stored as `String.fromCodePoint(hex)` (not literal characters) specifically to avoid needing `INVENTORY` entries. The only literal non-ASCII characters in the four deleted files are `— ⌃ ⌘ " " …`, all heavily used elsewhere in `ui/src`. **Still verify** by running `accounts_for_every_non-ASCII_character...` after deletion; its "stale" half (`INVENTORY` entry with no site left) would trip if any is missed. |
| `ui/src/design/emoji.test.ts` | **Checked, no edit needed.** |
| `ui/src/components/keyreference.dom.test.tsx`, `ui/src/components/KeyReference.tsx` | **Checked, no edit needed.** Both iterate `DEFAULT_BINDINGS` dynamically. |
| `ui/src/components/indication.dom.test.tsx` | **Checked, no edit needed.** |
| `ui/src/components/reachable.test.ts` | **Checked, no edit needed.** Dynamic scan over `components/`. |
| `ui/src/lib/exports.reachable.test.ts` | **Checked, no edit needed.** `characterOf`, `codepointLabel`, `searchUnicode` from `unicode-table.ts` and their only caller (`UnicodePicker.tsx`) are deleted together. |

## D. Doc mentions

| File | Location | Action |
|---|---|---|
| `docs/COMPONENTS.md` | Lines 525 to 563: the whole `### Unicode picker, the picker card, and the one slot it adds` subsection (through "...never a carriage return." at 562, before the `---` at 564 and `## The surface vocabulary` at 566). | Delete the subsection (525 to 563). Keep the `---` separator and the next `##` heading. This subsection is also the *only* place stating "Eight dialogs open as a search field over a list... the command palette is the ninth" (lines 532 to 535); that count dies with the section; nothing else repeats it. |
| `CHANGELOG.md` | Line 790, `## 1.0.0` section | **Do NOT edit.** Historical record. |
| `docs/specs/UI-UX-2026-08.md` | Line 682 | Not machine-checked; left as is. |
| `docs/DESIGN.md` | Interaction table (line 512+) | **Checked, no hits.** The unicode-picker chord was never in it. |
| `docs/ACCESSIBILITY.md`, `docs/UNIVERSAL-INPUT.md`, `docs/INDICATION.md`, `docs/AGENTS.md`, `README.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md` | | **Checked, no hits** for "unicode", "Insert a character", "⇧⌘U", or "character picker". |
| `docs/superpowers/TODO.md` | Line 21 | Flip to done. |

## E. Consistency tests likely to trip, and why

- **`ui/src/components/accessibility.dom.test.tsx`**, the unnamed `it` around line 841 to 844 (inside the dialogs-census `describe`): **two-way exact-set check** between the dialogs `App.tsx` renders and `OVERLAYS`; fails if the `UnicodePicker` row (line 697) is left in `OVERLAYS` after `App.tsx` stops rendering it.
- **`ui/src/app.escape.dom.test.tsx`**, `every_overlay_the_guard_counts_is_driven_here` and the per-entry generated tests: the `OVERLAYS` entry (line 76) must go.
- **`ui/src/components/empty.dom.test.tsx`**, `records_every_site_and_records_no_site_that_is_gone` and `accounts_for_every_component_and_not_for_a_component_that_is_gone`: exact-set checks; both entries must be removed.
- **`ipc.registered.test.ts`**: not applicable; the unicode picker has no IPC command.
- **`docs.chords.test.ts`**: not tripped by the chord removal itself (no doc printed `⇧⌘U`/`mod+shift+u`).
- **`glyphs.test.ts`**: see C above; low risk, verify by running it.
- **`test-counts.test.ts` / `docs/test-counts.json`**: Task 8 re-records.
- **`ci.coverage.test.ts`**, **`capability_surface.rs`**, **`man_and_completions.rs`**: not applicable.

## F. Shared: must NOT be deleted

- **`PasteHistory.tsx`** and its overlay pattern: referenced by the CommandPalette.tsx comment being reworded and by the `app.harness.tsx` comment covering `markdownFile`; PasteHistory itself is a separate, unrelated overlay and stays untouched.
- **`ACTION_STATUS`, `DEFAULT_BINDINGS`, `overlayOpen`, `OVERLAYS` arrays in the four test files above**: shared machinery driving *every* overlay; only the one entry belonging to the unicode picker is removed from each.

---

# DELETION 3: ROADMAP.md marked superseded

## Current top of `ROADMAP.md` (verbatim, lines 1 to 8)

```
# Tervin v2 — the Run, the inbox, the fleet

Working spec for the plan in `TERVIN.md`, corrected against the tree at `62d1050`
(v1.0.2, 1894 Rust tests green, 3355/3359 vitest green). `TERVIN.md` is not in the
repository; it was the strategy document this was written against.

This document is a plan, not a claim. Nothing here describes behaviour Tervin has
until the item's tests are named and passing.
```

The file is 972 lines, has a `## Status` table (workstreams W1 to W13) and continuing prose below. Per spec section 12, the file is **kept**, with a superseded notice added at the top; not deleted, not gutted.

## Who links to it

- **README.md**: **no reference**, checked.
- **CLAUDE.md**: **no reference**, checked.
- **CONTRIBUTING.md**: **no reference**, checked.
- **CHANGELOG.md**: line 239: `` `README.md`, `ROADMAP.md` and `` (part of a sentence about cask-signing docs); historical entry, not edited.
- **docs/specs/UI-UX-2026-08.md**: lines 51, 52, 743, 755: cites `ROADMAP.md` as a document with stale claims; this spec is itself the record of ROADMAP.md's staleness and is exempt from the citation/evidence/reference consistency checks.
- **docs/superpowers/TODO.md**: line 24: the task item itself.
- **docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md**: line 385: the spec defining the task; not edited.

## Does any test read it?

- **`ui/src/lib/docs.chords.test.ts`**: `NOTHING_DISPATCHES_IT["ROADMAP.md"]["⌘6"]` (line about 152 to 158): an excuse entry keyed to a specific passage in `ROADMAP.md` quoting "⌘6" from a redesign prototype's `dockDef()`. **The test `excuses_no_chord_that_is_no_longer_printed_where_it_was_excused` will fail if that exact `⌘6` text is removed from ROADMAP.md without also removing this excuse entry.** Since this deletion only *adds* a notice at the top and does not touch the existing body, this passage survives untouched; the implementer must not delete or rewrite the section containing that `⌘6` quote.
- **`ui/src/lib/docs.citations.test.ts`**: `NOT_OURS["TERVIN.md"]`: `"the strategy document ROADMAP.md was written against, and it says so"`: an exemption for a citation *inside* ROADMAP.md (to a file, `TERVIN.md`, that does not exist in the repo by design). Not tripped by adding a superseded notice, as long as the `TERVIN.md` mention in ROADMAP.md's own text is not touched (it is in the very first paragraph, lines 3 to 5, which the notice sits above; leave it).
- **`ui/src/lib/docs.references.test.ts`**: line 202, a comment only; not a live assertion on ROADMAP.md's content.
- **`docs.evidence.test.ts`**: not specifically keyed to ROADMAP.md, but if the new notice text names any `snake_case_four_word` identifier in backticks, it must resolve to a real Rust `fn`/vitest `it`/test-file stem. The plan's notice names none.
- **`ui/src/design/docs-consistency.test.ts`**: no ROADMAP mentions, not applicable.

## Recommended notice placement

README.md uses a `>` blockquote for its own status notices; the plan follows that convention with the notice directly under the title line.

## Consistency tests likely to trip (this deletion specifically)

- **`docs.chords.test.ts`**, `excuses_no_chord_that_is_no_longer_printed_where_it_was_excused`: as above; do not remove the "⌘6" passage from ROADMAP.md's body.
- **`docs.citations.test.ts`**: only trips if the `TERVIN.md` citation sentence in ROADMAP.md's opening paragraph is altered/removed.
- No IPC, capability, or export-reachability test is applicable; ROADMAP.md is prose only.

## Shared: must NOT be deleted

- The **"⌘6" passage and its surrounding W13/Status-table commentary** in ROADMAP.md's body: required verbatim by `docs.chords.test.ts`'s `NOTHING_DISPATCHES_IT` excuse table.
- The **opening paragraph naming `TERVIN.md`**: required by `docs.citations.test.ts`'s `NOT_OURS` exemption reasoning ("it says so").
