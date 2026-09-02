Inventory taken 2026-09-02 against commit 8e3f446 on branch v3-phase-1. Line numbers drift; re-grep before trusting one.

# Onboarding flow and disclosure first-run paths: deletion inventory

Repo state checked: working tree at HEAD, read-only. All paths are absolute-from-repo-root.

---

## FEATURE 1: the onboarding flow

### A. Files to delete whole

| Path | Notes |
|---|---|
| `crates/tervin-app/src/onboarding.rs` (1227 lines) | The survey + apply module. Defines `Survey`, `SurveyInputs`, `Choices`, `ApplyInputs`, `ApplyReport`, `apply()`, `survey()`, `Presence` (enum, `Presence::Installed`/`Presence::Unknown`, **not used anywhere else in the tree**, grep confirms). |
| `crates/tervin-app/tests/onboarding_apply.rs` (608 lines, 8 `#[test]`s) | Self-contained; only imports `tervin_app::onboarding::{apply, ApplyInputs, ApplyOutcome, Choices}`, `agent_runtime`, `block_engine`. No other file references this file's name. |
| `crates/tervin-app/tests/onboarding_detection.rs` (792 lines, about 13 to 15 `#[test]`s) | Self-contained; imports `tervin_app::onboarding::{survey, Presence, SurveyInputs}`, `tervin_core::binaries::{locate_with, Located}`. No other file references it. |
| `ui/src/components/Onboarding.tsx` | The dialog component. 132 lines mention "onboarding"; consumes `SurveyState`, `OnboardingSelection` (store.ts), `api.OnboardingSurvey`/`OnboardingChoices`/`AppliedItem`/`ApplyReport` (api.ts), `ImportedPalette`/`paletteFromImportedPalette` (design/theme-file.ts, **shared, stays**), `DISCLOSURE_NAMES` (disclosure.ts, **shared, stays**). |
| `ui/src/components/onboarding.dom.test.tsx` (1573 lines, 43 `it()`s) | Tests only `Onboarding.tsx`. |
| `ui/src/lib/api.onboarding.test.ts` (121 lines, 2 `it()`s) | Tests only `api.onboardingSurvey`/`api.onboardingApply`. |

### B. Files to edit

**`crates/tervin-app/src/commands.rs`**
- `use crate::onboarding;` (line 258): remove.
- `onboarding_survey` command (lines 5183 to 5199, doc comment + `#[tauri::command] pub async fn onboarding_survey(...)`): remove.
- `walked_root(index: &file_index::Snapshot) -> Option<&Path>` (lines 5202 to 5213): remove. **Only caller is `onboarding_survey`** (confirmed by grep; the only other reference is its own unit test at about 10896 to 10910, which goes with it).
- `onboarding_apply` command (lines 5215 to 5254, doc comment + fn): remove.
- The unit test `an_index_that_has_not_walked_anything_is_not_reported_as_a_project` (about 10896 to 10913, tests `walked_root`): remove (it is inside `commands.rs`'s own `#[cfg(test)] mod tests`, not a separate file).
- **Do NOT touch**: `discover_agents()` (about 3287 to 3299, shared by `agents_discovery` **and** `onboarding_survey`; keep, only used by the survivor now), `theme_import_terminal` (about 9994 to 10004, calls `session_manager::palette::read_terminal_file`, the unrelated theme-editor feature, stays); the doc-comment sentence at about 9999 ("...the same colour-space rules the onboarding palette survey lives by...") is now stale prose but not a functional dependency, cosmetic only.
- Test fixture helper `testbed()` around line 14487 writes `".tervin/notebooks/onboarding.md"` and a test at about 14828 refuses the path `"notebooks/onboarding.md"`: **do not touch, this is the unrelated Notebook/block-engine feature's fixture file name** (a "Getting started" notebook), a naming coincidence, not the onboarding flow.

**`crates/tervin-app/src/lib.rs`**
- `pub mod onboarding;` (line 36): remove.
- `commands::onboarding_survey,` / `commands::onboarding_apply,` inside `generate_handler![...]` (lines 1173 to 1174): remove.
- **Note**: `pub mod disclosure;` at line 31 is the unrelated egress-disclosure module; do not confuse, do not touch.

**`ui/src/lib/api.ts`** (4853 lines): this section is a trap; it interleaves onboarding-only types with two shared ones.
- Delete: section comment `// --------------------------------------------------------------- onboarding` (1026) through `FolderFound` (1042 to 1182): `OnboardingSurvey`, `AgentFound`, `AgentPresence`, `ShellFound`, `PromptFinding`, `SshFound`, `SshHostFound`, `ProjectFound`, `VsCodeFound`, `FolderFound`.
- **KEEP inside that same range**: `PaletteImport` (1070 to 1079) and `PaletteOutcome` (1081 to 1085): `PaletteImport` is the return type of `themeImportTerminal()` (line 3871 to 3872, `invoke<PaletteImport>("theme_import_terminal", ...)`), the theme editor's terminal-palette import. Deleting these breaks `ThemeEditor.tsx`. (Task 2 deletes them with that route.)
- Delete: section comment `// ------------------------------------------------------ onboarding: applying` (1184) through `ApplyReport` (1199 to 1242): `OnboardingChoices`, `AppliedItem`, `ApplyOutcome`, `ApplyReport`.
- **KEEP**: `CommandError` (1244 to 1247) sits immediately after `ApplyReport`, before the next section comment (`// --- terminal` at 1249); it is the **generic** Tauri-command-error shape, used by `LedgerSurface.tsx`, `UniversalSearch.tsx`, and `store.ts` comments. Do not delete it just because it is inside the same visual block.
- Delete: `onboardingSurvey` (doc comment + fn, 2622 to 2634) and `onboardingApply` (doc comment + fn, 2636 to 2644).
- **KEEP**: `ImportCandidate` (defined at 612 to 615, *outside* the onboarding block): shared with `AgentsDiscovery.import_candidates` (698) / the Rust `agent_runtime::profile::ImportCandidate` used by `agents_discovery`. Only its use as `OnboardingSurvey.profiles?: ImportCandidate[]` goes away with the interface.
- **KEEP**: `MultiplexerSession`, `ShellProfile`, `IntegrationStatus`: each defined elsewhere in api.ts and used by other overview/connections calls; only their references *inside* the deleted onboarding interfaces go away.
- Stale (non-functional) comment at 3865: "The same reader the onboarding palette survey uses": cosmetic cleanup only.

**`ui/src/lib/store.ts`** (8756 lines)
- Delete `SurveyState` type + `OnboardingSelection` interface + `ONBOARDING_KEY` const: doc comment starting 931 through line 980.
- Delete `onboardingVisible(state): boolean` (lines 1717 to 1739). Its only callers are `overlayOpen` (below) and `App.tsx:1134`.
- **Edit, do not delete**, `overlayOpen()` (defined about 1749, spans to about 1800+): remove the first-run bullet comment and clause at lines 1761 to 1769 (`... onboardingVisible(state) || ...`); the rest of the function (many other `*Open` flags) stays.
- Delete field block on `WorkspaceState` (lines 1979 to 2034): `onboardingOpen`, `onboardingSurvey`, `onboardingDeclined`, `onboardingApplied`, `onboardingApplying`, `onboardingApplyError`.
- Delete action signatures on `WorkspaceState` (lines 2972 to 3037): `beginOnboarding`, `setOnboardingOffer`, `openOnboardingIfUnseen`, `runOnboardingSurvey`, `applyOnboardingChoices`, `dismissOnboarding`, `completeOnboarding`.
- Delete initial-state defaults (lines 4904 to 4912, comment + 6 fields).
- Delete action implementations (lines 5106 to 5255, comment + all 7 actions, including the `importPalette` call site at 5219; **keep `importPalette` itself**, it is shared with `ThemeEditor.tsx` until Task 2 decides).
- Imports that stay because they are shared: `DEFAULT_DISCLOSURE, DISCLOSURE_KEY, parseDisclosure, type DisclosureLevel` (45 to 49, used by `setDisclosure`/`loadAppearance`); `paletteFromImportedPalette, type ImportedPalette` (26, used by `importPalette`).

**`ui/src/App.tsx`**
- Line 33: remove `onboardingVisible` from the `store` import list.
- Line 127: remove `import { Onboarding } from "./components/Onboarding";`.
- About lines 540 to 547: remove `await s.openOnboardingIfUnseen();` and its preceding comment ("onboarding must never be the thing racing the first pane").
- About lines 1128 to 1134: remove `{onboardingVisible(s) && <Onboarding />}` and its comment block.
- About line 4412: stale comment "...and what onboarding asked about..." in the disclosure rail tooltip block: cosmetic, optional.
- Inside the `overlay.close` case of the keymap-action switch (about 5358 to 5432): remove `const onlyFirstRun = !overlayOpen({ ...s, onboardingOpen: false });` (5361), its large explanatory comment block, and `if (onlyFirstRun) s.dismissOnboarding();` (5432). Nothing else in that switch depends on these two lines.

**`ui/src/app.harness.tsx`**: remove the 6-field block at lines 183 to 191 (`onboardingOpen`, `onboardingSurvey`, `onboardingDeclined`, `onboardingApplied`, `onboardingApplying`, `onboardingApplyError`) from the default harness state.

**`ui/src/components/CommandPalette.tsx`**: remove the `id: "onboarding"` row and its preceding comment, lines about 933 to 943 (`label: "Run first-run setup"`, `run: () => s.beginOnboarding()`). Confirmed deliberately unbound to any chord ("Unbound on purpose... the hint says what it does rather than naming a key"), so `docs.chords.test.ts` is not implicated.

**`ui/src/components/SettingsPanel.tsx`**
- Delete the `<Field label={t("settings.label.firstRunSetup")} hint={t("settings.onboarding.hint")}>` block and its two large preceding comment blocks, lines about 1058 to 1090 (contains `data-testid="run-onboarding-again"`, calls `s.beginOnboarding()`).
- **Do NOT delete** the disclosure-level `<Field>` immediately above it (about 998 to 1047, `DISCLOSURE_LEVELS.map(...)`, `data-testid="disclosure-standard"` etc.); only its comment at line 1001 ("...the row onboarding's third step sets...") is stale prose.
- Line about 5804 comment: `` `onboarding.privacyEnumerated` in `strings.ts` is the long form... ``: this is a comment on the **separate, permanent** "Local-first" `<Field>` (`settings.label.localFirst`) in the About section. That Field stays; the comment references a string being deleted and should be reworded (it was documenting that there were *two* copies of the "nothing leaves the machine" claim; after this deletion there is only one, here).

**`ui/src/lib/strings.ts`**
- Delete the whole `/* ------------------------------------------------------------------ first run */` block, lines 1034 to 1152 (all `"onboarding.*"` keys: title, count, skip, done, importScope, nothingChangedYet, notCarriedAcross, privacy, privacyEnumerated, row.*, word.*, survey.*, shell.*, project.*, agents.*, apply*, applied.*, disclosure.note, font.label, palette.label, section.*, vscode.*).
- Delete single key `"settings.label.firstRunSetup"` (line 1651).
- Delete single key `"settings.onboarding.hint"` (lines 1871 to 1872).
- Delete the `UNSHORTENABLE` entries for the 18 onboarding keys, lines 2253 to 2278 (comment + `"onboarding.nothingChangedYet"` through `"onboarding.vscode.keybindings.tail"`). **Required**: `strings.test.ts` fails a `stale` check (`[...UNSHORTENABLE].filter((key) => !(key in STRINGS))`) if these are left after the `STRINGS` entries are removed.
- **Keep**: `"disclosure.note.guided"`, `"disclosure.note.standard"`, `"disclosure.note.expert"`, `"disclosure.readsToday"` (367 to 371) and their `UNSHORTENABLE` entries (2130 to 2131): level vocabulary, unrelated.

**`tests/e2e/fixture.ts`**: edit lines about 309 to 323: the SQL seeds `('onboarding', 'skipped')` into the `kv` table solely so `openOnboardingIfUnseen` does not pop the dialog during screenshot baselines. Once that function is deleted, remove `, ('onboarding', 'skipped')` from the `INSERT OR REPLACE` statement and delete the explanatory comment above it ("The second row is first run...").

**`ui/src/app.escape.dom.test.tsx`**: remove `"onboardingOpen"` from the `ARGUED_ELSEWHERE` array (line 96); it is a list of overlay fields excluded from the generic Escape-closes-every-overlay loop because they are asserted in their own files (`Onboarding.tsx`'s own removal makes this entry meaningless/type-error).

**`ui/src/components/accessibility.dom.test.tsx`**: remove the `["Onboarding", "onboarding", () => useWorkspace.setState({ onboardingOpen: true })]` row from the module-level `OVERLAYS` array (line 692); it drives both the aria-modal sweep and the keyboard-escape sweep for every overlay.

**`ui/src/components/appmenu.dom.test.tsx`**: remove `act(() => useWorkspace.setState({ onboardingOpen: false }));` (line 135) from the `openWorkspace()` helper. Its own doc comment ("every mount here is a first run") becomes false once `openOnboardingIfUnseen()` is gone from `App.tsx`'s startup effect: a fresh mount is simply no longer an overlay context, so the whole justifying comment should go too, not just the line.

**`ui/src/lib/keybindings.store.test.ts`**: 3 `beforeEach` blocks set `stored.onboarding = "seen";` (lines about 222, 333, 353) purely to stop the (soon nonexistent) Onboarding overlay from stealing focus during global-keystroke tests. Not a hard failure if left (nothing reads that key anymore), but dead setup; recommend removing along with the "with the onboarding overlay up..." comment at line 220.

**`docs/AGENTS.md`**: edit `## Multiple accounts` section: delete only the last paragraph, "**First run offers the same profiles, under the same rules.**" (lines 203 to 214), which quotes `` `cargo test -p tervin-app --test onboarding_apply` ``. Keep the rest of the section (aliases, profile-selection, key-name-only rule); those are general multi-account mechanics used by Settings → Agents, not onboarding.
- `## Finding the agent at all` section, line 242: "...so onboarding matches on that sentence rather than on the flag...": **keep the constant/mechanism**, `ABSENCE_NOT_ESTABLISHED` is also matched by `tmux_control.rs` and `zellij.rs` (confirmed by grep); only reword this one clause since "onboarding" will no longer be one of the matchers.

**`docs/ARCHITECTURE.md`**
- Line 69, ASCII crate tree: `└── tervin-app    Tauri host, IPC, application state, macOS, onboarding, the CLI, ctl, updates, tmux -CC`: remove "onboarding, " from the sentence. **Must be edited identically in `CLAUDE.md:161`**; see Section E, `docs.cratemap.test.ts`.
- Section `## What Tervin can see of the machine it was opened on` (heading at line 1298) spans 1298 to 1332 and is a trap: only the **first two paragraphs** (1300 to 1319) are onboarding-specific (describe `onboarding.rs`, quote `every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns` and `declining_every_item_changes_nothing_on_disk`, both defined in the test files being deleted). **Delete only those.** The remaining paragraph (1320 to 1332, "The ANSI palette is the part most likely...") documents `session-manager/src/palette.rs` (reads iTerm2/Ghostty/Alacritty, refuses non-sRGB) and quotes `a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed` / `terminal_app_is_named_as_a_shortfall_rather_than_left_out`, both defined in `crates/session-manager/tests/palette_import.rs`; **this must be kept** while `palette.rs` exists (Task 2 removes both). Relocate it under a renamed heading rather than deleting it with the rest.

**`docs/CHANGELOG.md`**: historical entries at "### Onboarding raised prompts about Downloads and network volumes" (about line 617) and the "Documentation, onboarding, and what is deliberately not claimed" heading (about line 1180) are **past release notes**; leave changelog history intact and add a new dated entry noting the removal, not rewrite history.

**`docs/specs/UI-UX-2026-08.md`**: this is an audit/punch-list document (design-review findings with file:line references), not a description of current architecture. It has 5 onboarding-touching bullets: the word-count table row `105 | ui/src/lib/strings.ts:1052 | Onboarding closing network paragraph` (155), the grammar-fix bullet `ui/src/lib/strings.ts:1052: "ships off"...` (205), the type-size bullet `ui/src/components/Onboarding.tsx:724...` (419), and the whole `## 7. Workstream F: Settings, onboarding and the reference sheets` section's two Onboarding-specific bullets (720 to 725). No automated test reads this file; these become dead line-references once the file is deleted. Left as the dated record it is.

**`docs/superpowers/TODO.md`**: line 14, `- [ ] Onboarding flow and its IPC. open.`: flip to done per the file's own protocol.

### C. Test files referencing it

| File | Delete or edit |
|---|---|
| `crates/tervin-app/tests/onboarding_apply.rs` | **Delete** whole. |
| `crates/tervin-app/tests/onboarding_detection.rs` | **Delete** whole. |
| `ui/src/components/onboarding.dom.test.tsx` | **Delete** whole. |
| `ui/src/lib/api.onboarding.test.ts` | **Delete** whole. |
| `ui/src/app.escape.dom.test.tsx` | **Edit**: 1 array entry. |
| `ui/src/components/accessibility.dom.test.tsx` | **Edit**: 1 array row. |
| `ui/src/components/appmenu.dom.test.tsx` | **Edit**: 1 line + stale comment. |
| `ui/src/components/settings.disclosure.dom.test.tsx` | **Edit**: remove the one test `the_route_back_into_first_run_says_which_step_writes_rather_than_that_none_does` (lines 92 to 108), which asserts on `getByTestId("run-onboarding-again")`. The other 3 tests in this file are pure disclosure-level tests and stay. |
| `ui/src/lib/keybindings.store.test.ts` | **Edit**: 3 dead `beforeEach` lines (cleanup, not required for green). |
| `ui/src/design/overlays.test.ts` | **Edit**: lines 305 to 343 assert `DIALOG_WIDTH = 620` and a `.section-title` class are drawn from `components/Onboarding.tsx` (found via a `SOURCES`/`CARDS` source-walk fixture). Once the file is gone, `SOURCES.find((s) => s.name === "components/Onboarding.tsx")` returns `undefined` and `expect(onboarding, "...was not found...").toBeTruthy()` fails. **Must edit**, not optional. |
| `ui/src/design/components.test.ts` | **Edit**: line 1052: `expect(users.sort()).toEqual(["components/Onboarding.tsx", "components/SettingsPanel.tsx"])`, a hardcoded list of components using some shared primitive; will fail once `Onboarding.tsx` no longer imports it. **Must edit.** Also prose comments at 1099, 1132 referencing Onboarding as "the eighth [component]"; re-count if this is an asserted number, verify. |
| `ui/src/design/type-floor.test.ts` | **Edit**: lines 119 to 120 quote two literal source lines from `components/Onboarding.tsx` (`if (vscode.font_size !== undefined) patch.fontSize = ...`) as an allowlist entry/example for a type-size floor exception. Once the file is deleted this scan will find nothing at that path; check whether this is a hardcoded allowlist entry that needs removing (**must edit** if it is checked against the live file) or just a comment. |
| `ui/src/design/columns.test.ts` | Comment only (line 936, "an onboarding step's title"); no assertion found; low-risk, verify no live check. |
| `ui/src/lib/docs.agents.test.ts` | **No edit needed.** Its one onboarding-touching comment (line 112) documents *why* `ABSENCE_NOT_ESTABLISHED` exists; the test itself reads `binaries.rs` and `docs/AGENTS.md`'s "Finding the agent" section, neither of which is being deleted. |
| `ui/src/components/surfaces.dom.test.tsx` | **Not implicated**: line 2391's `path: "notebooks/onboarding.md"` is Notebook-feature fixture data, a naming coincidence. |
| `crates/tervin-app/tests/tmux_control_mode.rs` | **Not implicated**: its use of `ABSENCE_NOT_ESTABLISHED` (line 285) is independent of onboarding; the constant stays. |

### D. Doc mentions, summary table

| File | Heading / line | Action |
|---|---|---|
| `docs/ARCHITECTURE.md:69` | crate tree | remove "onboarding, "; **must match `CLAUDE.md:161` exactly** |
| `docs/ARCHITECTURE.md:153` | "Capability honesty is mechanical, not aspirational" | reword: "...the sentence separating them is a named constant the onboarding survey matches on..."; the constant (`ABSENCE_NOT_ESTABLISHED`) stays, only "onboarding" as the example matcher goes |
| `docs/ARCHITECTURE.md:1298 to 1332` | "## What Tervin can see of the machine it was opened on" | delete 1298 to 1319 only; **keep and relocate** 1320 to 1332 (palette.rs paragraph) |
| `docs/AGENTS.md:203 to 214` | "## Multiple accounts" | delete last paragraph only |
| `docs/AGENTS.md:242` | "## Finding the agent at all" | reword one clause, constant stays |
| `CLAUDE.md:161` | crate list | remove "onboarding, "; must match ARCHITECTURE.md:69 |
| `docs/INDICATION.md` | multiple, see below | see Section E |
| `docs/specs/UI-UX-2026-08.md` | §"Workstream F" + 3 line-refs | audit doc, becomes stale, no test reads it |
| `docs/CHANGELOG.md:617,1180` | historical entries | leave as history, add a removal entry under Unreleased in Task 8 |
| `docs/superpowers/TODO.md:14` | live checklist | flip to done |

### E. Consistency tests likely to trip

- **`ui/src/lib/ipc.registered.test.ts`**: `every_command_the_ui_invokes_is_registered` fails if `api.ts` still calls `invoke("onboarding_survey"/"onboarding_apply")` after `lib.rs` deregisters them (or vice versa); **delete both sides in the same change**. `every_registered_command_has_something_that_calls_it` fails if `commands.rs` still has `#[tauri::command] onboarding_survey/onboarding_apply` after `api.ts`'s callers are removed.
- **`ui/src/lib/exports.reachable.test.ts`**: per-symbol tests `api.ts :: onboardingSurvey is referenced somewhere else` and `api.ts :: onboardingApply is referenced somewhere else` fail the moment `store.ts` stops calling them; `store.ts :: onboardingVisible is referenced somewhere else` and `store.ts :: ONBOARDING_KEY is referenced somewhere else` fail once `App.tsx`/`fixture.ts` stop referencing them. (This test does **not** check `export interface`/`export type`, so `OnboardingSurvey`, `OnboardingChoices`, etc. in api.ts will not be flagged if left behind; delete them anyway.)
- **`ui/src/lib/strings.test.ts`**: the `stale` check fails if the 18 `UNSHORTENABLE` onboarding entries (strings.ts:2257 to 2278) survive after the `STRINGS` entries (1034 to 1152) are deleted.
- **`ui/src/components/indication.dom.test.tsx`**: `has_a_row_in_the_document_for_every_disabled_control_in_the_tree` reads `docs/INDICATION.md` for `` `(\d+) `disabled=\{…\}` expressions` `` and `` `All (\d+) are below` `` and compares to a live grep of `disabled={` across `ui/src/components/*.tsx`. `Onboarding.tsx` contributes **2** of the currently-stated 65 (`disabled={busy}` at about line 827, `disabled={applying}` at about line 1049). The doc currently reads "65 `disabled={…}` expressions, of which 1 is again a back-reference..., so 63 controls" (lines 77 and 269 to 270, stated **twice**) and "All 65 are below" (270); both occurrences must drop by 2, and INDICATION.md's own rows for "`Onboarding`, Apply and continue" (line 331) and "`Onboarding`, Install (shell integration)" (line 332) must be deleted from the table in `## 5. Disabled controls`. Re-run the doc's own grep (`grep -rn 'disabled={' ui/src/components --include='*.tsx' | grep -v '\.test\.'`) after deletion to get the exact new number rather than trusting arithmetic done ahead of the edit.
- **Same file, same section**: the doc's "27 asynchronous store actions" and "38 `.catch(() => {})` hits... 35 live sites" counts (line 76 to 77) are **not independently asserted by a test** (only the disabled-control count is), but they will also drift: 3 of `store.ts`'s async actions (`openOnboardingIfUnseen`, `runOnboardingSurvey`, `applyOnboardingChoices`) and 2 of its `.catch(() => {})` sites go away with this deletion. Task 8 re-runs the whole sweep.
- **`ui/src/lib/docs.cratemap.test.ts`**: compares the `tervin-app` crate row's responsibility sentence between `docs/ARCHITECTURE.md`'s diagram (line 69) and `CLAUDE.md`'s list (line 161). Both currently read identically. **Edit both files identically** or this test fails on mismatch.
- **`crates/tervin-app/tests/nothing_leaves_this_machine.rs`**: **not functionally implicated**: `onboarding.rs` makes no outbound call of its own. The module doc comment (line 4, "Spec 19.5 wants onboarding to print the mockup's absolute...") and one panic message (line 598, "...the onboarding closing line are both still true...") are prose only; update for accuracy (point instead at `SettingsPanel.tsx`'s "Local-first" Field, which becomes the sole remaining place making that claim).
- **`ui/src/lib/test-counts.test.ts`** / **`docs/test-counts.json`**: a floor; deleting two Rust test binaries and two vitest files lowers the real counts. Task 8 re-records.
- **`ui/src/lib/ci.coverage.test.ts`**, **`crates/tervin-app/tests/capability_surface.rs`**, **`crates/tervin-app/tests/man_and_completions.rs`**: not implicated.
- **`ui/src/lib/docs.claudemd.test.ts`, `docs.readme.test.ts`, `docs.references.test.ts`, `docs.citations.test.ts`, `docs.security.test.ts`, `docs.evidence.test.ts`, `ui/src/design/docs-consistency.test.ts`**: `docs.evidence.test.ts` catches `every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns` and `declining_every_item_changes_nothing_on_disk` quoted in `docs/ARCHITECTURE.md:1312,1318`; **both must be removed with the surrounding paragraph**. The others carry no onboarding-specific literal.

### F. Shared: must NOT be deleted

| Symbol / file | Why it survives | Other caller |
|---|---|---|
| `session_manager::palette` module (`crates/session-manager/src/palette.rs`) | `read_terminal_file` is called directly by `commands::theme_import_terminal` | Theme editor's `.terminal` import (Task 2 removes both together) |
| `session_manager::palette::palettes_in` | Exported from the crate; its **only production caller** is `onboarding.rs:364`; after this task it is unused-but-public until Task 2 deletes the module | (only test coverage remains as caller) |
| `agent_runtime::Discovery`, `discover_agents()` (commands.rs), `agent_runtime::profile::ImportCandidate` and its producer functions in `profile.rs` | Shared by `agents_discovery` command | Agent picker / Settings → Agents |
| `api.PaletteImport`, `api.PaletteOutcome` (api.ts) | Return type of `themeImportTerminal` | Theme editor (until Task 2) |
| `api.CommandError` (api.ts) | Generic Tauri error shape | `LedgerSurface.tsx`, `UniversalSearch.tsx`, general error handling |
| `api.MultiplexerSession`, `api.ShellProfile`, `api.IntegrationStatus` | Defined and used elsewhere in api.ts | Connections panel / tmux overview / shell integration status |
| `ImportedPalette`, `paletteFromImportedPalette` (`ui/src/design/theme-file.ts`), `store.importPalette` | Used by `ThemeEditor.tsx` and its own store action | Theme editor (Task 2 re-checks) |
| `DisclosureLevel`, `DEFAULT_DISCLOSURE`, `DISCLOSURE_KEY`, `parseDisclosure`, `s.disclosure`, `s.setDisclosure`, `DISCLOSURE_LEVELS`, `DISCLOSURE_NAMES`, `DISCLOSURE_NOTES`, `DISCLOSURE_READS_TODAY` | Level vocabulary, see Feature 2 | Status rail (`App.tsx`), Settings level picker (`SettingsPanel.tsx`) |
| `overlayOpen()` function itself (store.ts) | Generic "is any overlay open" union across about 20 flags | Keymap context resolution, many components |
| `tervin_core::binaries::ABSENCE_NOT_ESTABLISHED` | Matched by `crates/session-manager/src/tmux_control.rs:981` and `crates/session-manager/src/zellij.rs:462`, plus `crates/tervin-app/tests/tmux_control_mode.rs:285` | tmux/zellij "could not tell" reporting |
| `.tervin/notebooks/onboarding.md` fixture name (in `commands.rs` tests, `block-engine/src/notebook.rs`, `block-engine/src/workspace_dir.rs`, `ui/src/components/surfaces.dom.test.tsx`) | Unrelated Notebook feature's example "Getting started" document; pure name coincidence | Notebook panel |
| `Discovery.notes` field and the credential-scrubbing doc comments in `agent-runtime/src/local/identify.rs` (227, 374) and `mod.rs` (612, 615) | Generic field shared between Settings rows and (formerly) onboarding | Settings → Agents |

---

## FEATURE 2: `ui/src/lib/disclosure.ts` first-run paths

**Finding: `disclosure.ts` has no first-run-only code at all.** Every export in the file (`DisclosureLevel`, `DEFAULT_DISCLOSURE`, `DISCLOSURE_KEY`, `DISCLOSURE_LEVELS`, `DISCLOSURE_NAMES`, `DISCLOSURE_NOTES`, `DISCLOSURE_READS_TODAY`, `disclosureRailLabel`, `disclosureRailTitle`, `ParsedDisclosure`, `parseDisclosure`, `isDisclosureLevel`) is the Standard/Guided/Expert vocabulary that **stays**, read by the status rail (`App.tsx:55,4417,4419`) and Settings' level picker (`SettingsPanel.tsx:37 to 41,1018 to 1047`). `setDisclosure` (store.ts) is called **only** from `SettingsPanel.tsx:1024` and tests, never from `Onboarding.tsx` (grep-confirmed zero hits). What the morning brief calls "the guided tour of it" is entirely inside `Onboarding.tsx`, not `disclosure.ts`.

### A. Files to delete whole
None; no file exists solely for this.

### B. Files to edit

- `ui/src/components/Onboarding.tsx`: being deleted whole anyway (Feature 1). It contains the only first-run-specific touch: an informational, non-interactive note at lines about 640 to 646 (`data-testid="onboarding-disclosure-note"`, `t("onboarding.disclosure.note", { level: DISCLOSURE_NAMES[s.disclosure] })`); reads the current level, sets nothing.
- `ui/src/lib/strings.ts`: `"onboarding.disclosure.note"` key (line 1131) is part of the Feature 1 strings block already scheduled for deletion; no separate action.
- `ui/src/components/settings.disclosure.dom.test.tsx`: **edit**, not delete: remove only the test `the_route_back_into_first_run_says_which_step_writes_rather_than_that_none_does` (lines 92 to 108). The other 3 tests exercise the level picker itself and are unaffected.
- `ui/src/lib/disclosure.test.ts`: no functional edit required. Line 7's comment ("...the level is chosen once, onboarding's third step asks for it, Settings changes it...") is inaccurate prose (there never was a step-3 setter); reword for accuracy, optional.
- `ui/src/lib/store.ts`: comment at line 977 is part of the `ONBOARDING_KEY` doc comment already scheduled for deletion; no separate action.
- `crates/tervin-app/src/disclosure.rs`: **confirmed unrelated, do not touch.** It is the egress/redaction table for `ctl` and `mcp_server` surfaces. Zero mentions of "onboarding" anywhere in the file.

### C. Test files referencing it
| File | Delete or edit |
|---|---|
| `ui/src/lib/disclosure.test.ts` | No required edit; optional comment fix. |
| `ui/src/components/settings.disclosure.dom.test.tsx` | Edit: remove 1 of 4 tests. |
| `ui/src/components/disclosure.safety.dom.test.tsx` | **No edit**: zero onboarding references. |

### D. Doc mentions
None specific to "disclosure.ts first-run paths" beyond what Feature 1 covers.

### E. Consistency tests likely to trip
- `ui/src/lib/strings.test.ts`: the single string key `onboarding.disclosure.note` is removed as part of Feature 1's block deletion; no separate risk.
- No other consistency test has content keyed to `disclosure.ts` or its first-run usage.

### F. Shared: must NOT be deleted
Everything in `disclosure.ts`, used by `App.tsx` (status rail) and `SettingsPanel.tsx` (level picker), independent of Onboarding. `crates/tervin-app/src/disclosure.rs` is a wholly separate module and is not to be touched at all under either feature.
