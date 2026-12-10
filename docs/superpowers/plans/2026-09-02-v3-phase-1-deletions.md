# Tervin v3, phase 1: the nine deletions. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the nine features spec section 12 names, each with its documents, tests and IPC in one commit, leaving the tree green and the live TODO list current after every commit.

**Architecture:** Every task is a deletion that pulls one feature out of a web of consistency tests (`ipc.registered`, `exports.reachable`, `empty.dom`, `docs.cratemap`, `docs.evidence`, `docs.security`, `indication.dom`, `strings`, the test-count floor). The inventories under `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/` were taken by reading the tree file by file and name every site; a task reads its inventory first and re-greps before trusting a line number. The order matters twice: onboarding goes before theme import because `session-manager/src/palette.rs` has exactly those two callers and leaves with the second; the remote installer goes before zellij because both rewrite the same CLAUDE.md invariant bullet.

**Tech Stack:** Rust workspace (cargo, MSRV 1.82), React 19 + TypeScript under `ui/`, vitest, pnpm 10.32.1.

**Spec:** `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`, section 12 (Deletions) and section 14 phase 1. The live list is `docs/superpowers/TODO.md`.

## Global Constraints

- Branch `v3-phase-1`, already cut from `main` at `8303bd0`. Never commit on `main`.
- **One concern per commit, and the live TODO list is updated in the same commit.** Each task ends with exactly one commit that also flips its TODO line from `- [ ] <item>. open.` to `- [x] <item>. done, 2026-09-02, "<commit subject>".` (the form the two done items already use).
- **Commit message shape** (house style, see `git log`): a subject line that is a sentence about what changed, a body that says what went and why in prose, and a paragraph beginning `Verified:` giving each command run and the last line of its output. End with these two trailers exactly:
  ```
  Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_015sLQQJTUfXwGkmoyb93E8q
  ```
- **No em-dashes (U+2014) in anything written**: code, comments, documents, interface strings, commit messages. Existing em-dashes in text you do not otherwise touch are left alone; a sentence you rewrite loses its em-dash.
- **Comments explain why, never what.** A comment that named a deleted feature as its example is reworded to stand on its own, not deleted, unless the whole thought was about the feature.
- **The honesty rule of CLAUDE.md.** Do not upgrade any capability while editing a note; do not invent a count; where a document states a number that a test reads back, re-run the sweep the document names rather than doing arithmetic.
- **Historical records are not edited.** Entries under a released version heading in `CHANGELOG.md`, and the dated audit findings in `docs/specs/UI-UX-2026-08.md`, stay as written. New facts go under `## Unreleased` in Task 8.
- **Every inventory's section F lists what must not be deleted.** Read it before touching the file it names.
- **Verification before every commit**: `pnpm typecheck`; `pnpm exec vitest run` over the files the task touched plus the consistency set named in the task; `cargo test -p <every crate touched> --no-fail-fast`; `cargo clippy -p <every crate touched> --all-targets`; `cargo fmt`. A count from `cargo test` without `--no-fail-fast` is not a measurement. Task 8 runs the whole workspace.
- vitest runs from the repository root with paths relative to `ui/`: `pnpm exec vitest run src/lib/ipc.registered.test.ts`.
- Rust tests that need an absent binary return early; do not delete such a test because it skipped on your machine.
- Subagents implementing a task do not dispatch subagents.

---

### Task 1: The onboarding flow, and the first-run disclosure paths that turned out to live inside it

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/onboarding-and-disclosure.md` (both features, sections A to F).
- Delete: `crates/tervin-app/src/onboarding.rs`, `crates/tervin-app/tests/onboarding_apply.rs`, `crates/tervin-app/tests/onboarding_detection.rs`, `ui/src/components/Onboarding.tsx`, `ui/src/components/onboarding.dom.test.tsx`, `ui/src/lib/api.onboarding.test.ts`.
- Modify (per inventory section B): `crates/tervin-app/src/commands.rs`, `crates/tervin-app/src/lib.rs`, `ui/src/lib/api.ts`, `ui/src/lib/store.ts`, `ui/src/App.tsx`, `ui/src/app.harness.tsx`, `ui/src/components/CommandPalette.tsx`, `ui/src/components/SettingsPanel.tsx`, `ui/src/lib/strings.ts`, `tests/e2e/fixture.ts`, `ui/src/app.escape.dom.test.tsx`, `ui/src/components/accessibility.dom.test.tsx`, `ui/src/components/appmenu.dom.test.tsx`, `ui/src/lib/keybindings.store.test.ts`, `ui/src/components/settings.disclosure.dom.test.tsx`, `ui/src/design/overlays.test.ts`, `ui/src/design/components.test.ts`, `ui/src/design/type-floor.test.ts`, `docs/AGENTS.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`, `docs/INDICATION.md`, `docs/superpowers/TODO.md`.
- Test: the existing consistency suite (below); no new test is written for a deletion.

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `session_manager::palette` keeps one caller, `commands::theme_import_terminal`, which Task 2 removes together with the module. The crate-map row for `tervin-app` reads `Tauri host, IPC, application state, macOS, the CLI, ctl, updates, tmux -CC` in both `CLAUDE.md` and `docs/ARCHITECTURE.md` (Task 4 removes `updates`, Task 6 does not touch this row).

**Rulings carried into this task:**
- `ui/src/lib/disclosure.ts` has no first-run path; the inventory established that every export is the Standard/Guided/Expert vocabulary the status rail and Settings read. The only first-run touch was the informational note inside `Onboarding.tsx`. The TODO item "First-run capability disclosure paths in `disclosure.ts`" is therefore closed by this task with that finding written on its line, and `disclosure.ts` is not edited. `crates/tervin-app/src/disclosure.rs` is a different module (egress disclosure for ctl and mcp) and is not touched.
- The palette paragraph at the end of ARCHITECTURE.md's "What Tervin can see of the machine it was opened on" section documents `palette.rs`, which still exists after this task. Keep it, under its own new `##` heading `The ANSI palette is the user's prompt`, in place of the deleted section; Task 2 removes the heading and paragraph with the module. Update the "What is in here" index at the top of the document (it links section headings) so the old anchor does not dangle: `docs.references.test.ts` resolves anchors.
- `docs/INDICATION.md` states the count of `disabled={` expressions twice and `indication.dom.test.tsx` reads it back. Re-run the document's own grep from its section 1 after the deletion and write what it printed, in both places, and delete the two Onboarding rows from section 5. Leave the other sweep numbers of that document to Task 8, which re-runs every command in section 1.

- [ ] **Step 1: Delete the six files and the Rust registrations**

Remove the six files. In `crates/tervin-app/src/lib.rs` drop `pub mod onboarding;` and the two `commands::onboarding_*` entries in `generate_handler!`. In `commands.rs` remove the `use crate::onboarding;` line, `onboarding_survey`, `walked_root` and its unit test, and `onboarding_apply`. Keep `discover_agents` (still used by `agents_discovery`) and `theme_import_terminal`.

- [ ] **Step 2: Run the Rust half to see what else moved**

Run: `cargo check -p tervin-app --all-targets 2>&1 | tail -20`
Expected: clean, or errors naming only sites the inventory lists. Fix each by deletion, never by a stub.

- [ ] **Step 3: Delete the TypeScript half**

Follow inventory section B for `api.ts` (keep `PaletteImport`, `PaletteOutcome`, `CommandError`, `ImportCandidate`), `store.ts` (keep `importPalette`, keep the disclosure imports, edit `overlayOpen` rather than deleting it), `App.tsx`, `app.harness.tsx`, `CommandPalette.tsx` (the `id: "onboarding"` row), `SettingsPanel.tsx` (the "Run setup again" Field and its comments; reword the comment on the Local-first Field), `strings.ts` (the whole first-run block, the two settings keys, and the eighteen `UNSHORTENABLE` entries), `tests/e2e/fixture.ts`.

- [ ] **Step 4: Edit the tests that enumerate overlays and components**

`app.escape.dom.test.tsx` (`"onboardingOpen"` in `ARGUED_ELSEWHERE`), `accessibility.dom.test.tsx` (the Onboarding row of `OVERLAYS`), `appmenu.dom.test.tsx` (the `onboardingOpen: false` line and the comment justifying it), `keybindings.store.test.ts` (the three `stored.onboarding = "seen"` lines and their comment), `settings.disclosure.dom.test.tsx` (delete only `the_route_back_into_first_run_says_which_step_writes_rather_than_that_none_does`), `overlays.test.ts` (the clauses that find `components/Onboarding.tsx` and assert its 620px width and `.section-title`), `components.test.ts` (the hardcoded `["components/Onboarding.tsx", "components/SettingsPanel.tsx"]` list becomes `["components/SettingsPanel.tsx"]`, and any prose count beside it), `type-floor.test.ts` (the two quoted Onboarding lines: delete the entry if it is an allowlist keyed to the file, reword if it is a comment).

- [ ] **Step 5: Typecheck and run the consistency set**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/ipc.registered.test.ts src/lib/exports.reachable.test.ts src/components/empty.dom.test.tsx src/components/reachable.test.ts src/lib/strings.test.ts src/app.escape.dom.test.tsx src/components/accessibility.dom.test.tsx src/components/appmenu.dom.test.tsx src/lib/keybindings.store.test.ts src/components/settings.disclosure.dom.test.tsx src/design/overlays.test.ts src/design/components.test.ts src/design/type-floor.test.ts src/components/indication.dom.test.tsx src/lib/docs.cratemap.test.ts src/lib/docs.evidence.test.ts src/lib/docs.agents.test.ts src/lib/docs.references.test.ts src/lib/docs.claudemd.test.ts src/design/docs-consistency.test.ts 2>&1 | tail -40`
Expected: every file passes except `indication.dom` and `docs.cratemap`, `docs.evidence`, `docs.references`, which fail until Step 6.

- [ ] **Step 6: Move the documents**

`docs/ARCHITECTURE.md`: crate row on line 69 loses `onboarding, `; the sentence in "Capability honesty is mechanical, not aspirational" that says the constant is what "the onboarding survey matches on" is reworded to name `tmux_control.rs` and `zellij.rs` as its matchers (Task 6 rewords it again); the section "What Tervin can see of the machine it was opened on" is replaced per the ruling above, and the index at the top follows. `CLAUDE.md` line 161: the identical crate row edit, byte for byte with ARCHITECTURE.md. `docs/AGENTS.md`: delete the "First run offers the same profiles, under the same rules" paragraph; reword the one clause in "Finding the agent at all". `docs/INDICATION.md`: the disabled-control count in both places from the re-run grep, and the two Onboarding rows.

- [ ] **Step 7: Rust tests for the crate, clippy, fmt**

Run: `cargo test -p tervin-app --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -20 && cargo clippy -p tervin-app --all-targets 2>&1 | tail -5 && cargo fmt`
Expected: every `test result: ok`; clippy clean.

- [ ] **Step 8: Re-run Step 5's command and update the TODO**

All green. In `docs/superpowers/TODO.md` flip both lines:
```
- [x] Onboarding flow and its IPC. done, 2026-09-02, "The onboarding flow goes, and first run is an ordinary launch".
- [x] First-run capability disclosure paths in `disclosure.ts`. done, 2026-09-02, with the onboarding commit: `disclosure.ts` held no first-run path, only the level vocabulary the rail and Settings read; the one first-run note was inside `Onboarding.tsx` and went with it.
```

- [ ] **Step 9: Commit**

One commit, subject `The onboarding flow goes, and first run is an ordinary launch`, body naming what went (the survey, the apply path, the dialog, the palette row, the strings, the two IPC commands) and the `disclosure.ts` finding, and a `Verified:` paragraph with the commands from Steps 5, 7 and 8 and their last lines.

---

### Task 2: Theme import from terminals and images, and the palette reader that had no caller left

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/theme-import-unicode-roadmap.md`, DELETION 1 only.
- Delete: `ui/src/design/theme-image.ts`, `ui/src/design/theme-image.test.ts`, `ui/src/design/theme-image.fixture.png`, `crates/session-manager/src/palette.rs`, `crates/session-manager/tests/palette_import.rs` and every fixture only it reads (list them with `grep -rn fixtures crates/session-manager/tests/palette_import.rs`).
- Modify: `crates/tervin-app/src/commands.rs`, `crates/tervin-app/src/lib.rs`, `crates/session-manager/src/lib.rs` (the `pub mod palette;` line and the re-exports `palettes_in`, `PaletteImport`, `PaletteOutcome`, `PaletteSource`), `crates/session-manager/Cargo.toml` (the `plist` dependency, only if `grep -rn plist crates/session-manager/src` finds no other user), `ui/src/lib/api.ts` (`themeImportTerminal`, `ThemeImage`, `themeImage`, and now also `PaletteImport` and `PaletteOutcome`, whose last reader left in Task 1), `ui/src/components/ThemeEditor.tsx`, `ui/src/lib/strings.ts`, `ui/src/components/settings.themes.dom.test.tsx`, `docs/ARCHITECTURE.md`, `CLAUDE.md`, `docs/INDICATION.md`, `docs/superpowers/TODO.md`.

**Interfaces:**
- Consumes: Task 1's ruling that the palette paragraph sits under `## The ANSI palette is the user's prompt` in ARCHITECTURE.md.
- Produces: the crate-map row for `session-manager` reads `shells, terminal profiles, SSH, tmux/zellij, serial` in both documents (Task 6 edits it again).

**Ruling carried into this task:** `palette.rs` had two callers, the onboarding survey and `theme_import_terminal`. Task 1 removed the first; this task removes the second, so the module, its integration test, its fixtures and its `plist` dependency go here rather than lingering as public API nothing calls. `ui/src/design/theme-file.ts` is Tervin's own theme-file format and stays whole; only `ThemeEditor.tsx`'s import of `paletteFromImportedPalette` is dropped if nothing in that file still uses it, and `store.importPalette` is deleted only if Task 1 left it with no caller (check with `grep -rn importPalette ui/src`).

- [ ] **Step 1: Delete the image route and the terminal-file route in the interface**

`ThemeEditor.tsx`: the `.terminal` branch, `importTerminalFile`, `generateFromImage`, the "Generate from an image…" button, `GENERATOR_EDGE`, `decodeOnCanvas`, the two imports; the file picker's filter becomes `extensions: ["json"]` and its comment says one format. `strings.ts`: `palette.image.noCanvas`, `palette.image.undecodable`. `api.ts`: the four symbols above. `settings.themes.dom.test.tsx`: the whole `describe("importing a Terminal.app export through the same button")` block.

- [ ] **Step 2: Delete the Rust commands and the palette module**

`commands.rs`: the two doc bullets, `theme_import_terminal`, the whole `theme_image` block (`MAX_THEME_IMAGE`, `ThemeImage`, `read_theme_image`, `theme_image`), the unit test `an_image_for_palette_generation_is_bounded_by_extension_and_size`. `lib.rs`: the two registrations. `session-manager`: `pub mod palette;`, the re-exports, the module file, the integration test and its fixtures, `plist` from `Cargo.toml` if unused elsewhere. Keep `base64` in `tervin-app`'s manifest (another site uses it until Task 3; Task 3 re-checks).

- [ ] **Step 3: Move the documents**

`docs/ARCHITECTURE.md`: remove the `## The ANSI palette is the user's prompt` heading and paragraph Task 1 left, and its index entry; crate row on line 66 loses `palette import, `. `CLAUDE.md` line 158: the identical crate row edit. `docs/INDICATION.md`: the `OnboardingSurvey.palettes` row if Task 1 left it.

- [ ] **Step 4: Verify**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/ipc.registered.test.ts src/lib/exports.reachable.test.ts src/components/settings.themes.dom.test.tsx src/app.themeedit.dom.test.tsx src/lib/strings.test.ts src/lib/docs.cratemap.test.ts src/lib/docs.evidence.test.ts src/lib/docs.references.test.ts src/components/indication.dom.test.tsx src/design/docs-consistency.test.ts 2>&1 | tail -30 && cargo test -p session-manager -p tervin-app --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -30 && cargo clippy -p session-manager -p tervin-app --all-targets 2>&1 | tail -5 && cargo fmt`
Expected: all green.

- [ ] **Step 5: TODO and commit**

Flip `- [ ] Theme import from terminals and images. open.` to `- [x] Theme import from terminals and images. done, 2026-09-02, "Theme import from terminals and images goes, and the palette reader with it".` Commit with that subject and a `Verified:` paragraph.

---

### Task 3: The remote shell-integration installer, and the consent paragraph that names one exception

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/remote-installer-and-updates.md`, FEATURE 1 only.
- Delete: `ui/src/components/RemoteIntegration.tsx`, `ui/src/app.remote-install.dom.test.tsx`, `ui/src/components/settings.remote.dom.test.tsx`, `crates/shell-integration/src/remote.rs`, `crates/shell-integration/tests/remote_install.rs`.
- Modify: everything in the inventory's FEATURE 1 section B, plus `crates/tervin-app/tests/blocks_over_ssh.rs` per the ruling below, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `SECURITY.md`, `docs/INDICATION.md`, `docs/ACCESSIBILITY.md`, `ui/src/lib/docs.security.test.ts`, `docs/superpowers/TODO.md`.

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: the CLAUDE.md and ARCHITECTURE.md invariant bullet "A picker fills the pane; only a sequence consented to in full submits" names exactly one exception. Task 6 deletes the zellij paragraph beneath it.

**Rulings carried into this task:**
- `crates/tervin-app/tests/blocks_over_ssh.rs` is the only proof that Blocks form over a real `sshd`, and that proof is not the installer's. Keep the test and rewrite its `install_hook_into` helper to place the hook without `remote::plan`: call `shell_integration::install` (the local install path) against the fixture's home directory if its signature lets the target be named; otherwise write the fixture's `.zshrc` by hand as `BEGIN_MARKER`, then `source_line(Shell::Zsh, ...)` as `shell_integration` renders it, then `END_MARKER`, so the far side sources the same hook the remote script used to write. The test's doc comment then says the hook was placed by the test and what that no longer proves (that any script Tervin renders installs it). It skips as it does today when no `sshd` can be started.
- The version readout is not part of this feature; nothing here touches `AppMenu.tsx`.
- `SECURITY.md`'s paragraph "Installing that hook on the machine at the other end of a pane" goes whole. Before deleting the trailing `LC_TERVIN=1` sentence, check whether the fact it states (the marker is sent to every host) is already stated in the `SendEnv` discussion earlier in the file; if it is not, move that one sentence there rather than losing it.

- [ ] **Step 1: Delete the Rust half**

`shell-integration/src/lib.rs`: `pub mod remote;` and the `pub use remote::{...}` line. `tervin-app/src/commands.rs`: the doc bullet, `RemoteIntegrationPlan`, `RemoteDestination` and its impl, `remote_integration_plan`, and the `mod remote_plan` tests. `tervin-app/src/lib.rs`: the registration. Delete `remote.rs` and `remote_install.rs`. Rewrite `blocks_over_ssh.rs`'s helper per the ruling. Reword the comments in `session-manager/src/lib.rs` (the `SendEnv` block) and `sshd_fixture.rs` and `blocks_end_to_end.rs` so they no longer cite the deleted module; the mechanisms stay.

Run: `cargo check -p shell-integration -p session-manager -p tervin-app --all-targets 2>&1 | tail -20`
Expected: clean. Then `grep -rn base64 crates/tervin-app/src crates/tervin-app/Cargo.toml`: if the deleted test module was the last user, drop the dependency.

- [ ] **Step 2: Delete the TypeScript half**

Per inventory section B: `store.ts` (the types, the key, the four actions, the `overlayOpen` disjunct, the pane-close cleanup, the settings-load block, the initial state; reword the doc comment on the zellij gate that cites `RemoteIntegration`), `TerminalPane.tsx` (the import, the `withdrawRemoteIntegration` call, the two `offerRemoteIntegration` blocks inside the `pane://integration` handler, the `<RemoteIntegration>` element; the handler itself stays), `App.tsx` (the `answerRemoteIntegration("later", null)` line in the Escape handler), `SettingsPanel.tsx` (the "Destinations you have answered about" Field and its helper, and the two imports), `CommandPalette.tsx` and `steprunner.ts` (comments reworded so `steprunner` stands alone as the precedent), `app.escape.dom.test.tsx`, `app.harness.tsx`, `disclosure.safety.dom.test.tsx` (the `DECISION_PATHS` entry and the `CONFIRMATIONS` entry together), `empty.dom.test.tsx` (both roster entries), `overlays.test.ts` (the comment; re-run to see whether a count moved), `settings.chrome.dom.test.tsx` (the fixture field), `docs.security.test.ts` (delete `the_remote_install_is_described_as_shown_in_full_before_anything_is_sent` and the remote-install `CONFIRMATIONS` entries).

- [ ] **Step 3: The consent paragraph, in both documents**

Replace the bullet in `CLAUDE.md` (the one beginning `**A picker fills the pane; only a sequence consented to in full submits.**`), keeping its second paragraph about the zellij rows untouched for Task 6, with:

```
- **A picker fills the pane; only a sequence consented to in full submits.** The short form
  of this rule, "Enter fills the pane and does not run", is still what every picker's own
  footer says and still what `writeToPane` does. The exception is not that some surfaces are
  trusted: it is that a picker's safeguard is *reading the line at your prompt*, and where
  the thing cannot be read there, the consent moves earlier and covers everything that will
  be sent. Exactly one does that, and a second needs an argument this good:
  `ui/src/lib/steprunner.ts`, a workflow or notebook sequence whose every line is listed
  before it runs, rendered by the host. `steprunner` appends the carriage return; nothing
  else in `ui/src` does. A second exception existed until 2026-09-02, the remote
  shell-integration installer, and it went with the installer; judge a new surface by the
  argument above rather than by precedent.
```

Make the matching edit to the paragraph in `docs/ARCHITECTURE.md`'s "The UI" section that begins the same way ("There are two, and no third" becomes the one-exception sentence above, in that paragraph's own voice). Delete the remote-install paragraphs from "Shell integration is injected, not requested" (the ones beginning "The remote install is where" and "What has been driven end to end"), keeping the paragraph before them. `SECURITY.md`: the paragraph named in the ruling. `docs/INDICATION.md`: the four rows and the clause the inventory lists. `docs/ACCESSIBILITY.md` line 233: the remote-hosts clause, once its context is read.

- [ ] **Step 4: Verify**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/ipc.registered.test.ts src/lib/exports.reachable.test.ts src/components/empty.dom.test.tsx src/components/reachable.test.ts src/lib/docs.security.test.ts src/lib/docs.evidence.test.ts src/lib/docs.claudemd.test.ts src/design/docs-consistency.test.ts src/app.escape.dom.test.tsx src/components/disclosure.safety.dom.test.tsx src/design/overlays.test.ts src/components/settings.chrome.dom.test.tsx src/components/indication.dom.test.tsx src/components/terminal-altscreen.dom.test.tsx src/components/steprunner.pane.dom.test.tsx 2>&1 | tail -30 && cargo test -p shell-integration -p session-manager -p tervin-app --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked|skipp' | tail -40 && cargo clippy -p shell-integration -p tervin-app --all-targets 2>&1 | tail -5 && cargo fmt`
Expected: all green; `blocks_over_ssh` passes or skips with its reason.

- [ ] **Step 5: TODO and commit**

Flip `- [ ] Remote integration installer and the consent-exception paragraph in CLAUDE.md. open.` to `done, 2026-09-02, "The remote installer goes, and the consent rule names one exception"`. Commit with that subject.

---

### Task 4: Update checking, the AppMenu row, and the network table

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/remote-installer-and-updates.md`, FEATURE 2 only.
- Delete: `crates/tervin-app/src/update.rs`, `crates/tervin-app/tests/update_check.rs`, `ui/src/components/settings.updates.dom.test.tsx`.
- Modify: everything in the inventory's FEATURE 2 section B (`lib.rs`, `commands.rs`, `Cargo.toml` for `reqwest`, `nothing_leaves_this_machine.rs`, `AppMenu.tsx`, `SettingsPanel.tsx`, `api.ts`, `strings.ts`, `appmenu.dom.test.tsx`, `settings.refusals.dom.test.tsx`, `docs.security.test.ts`), `docs/ARCHITECTURE.md`, `SECURITY.md`, `docs/INDICATION.md`, `CLAUDE.md` and `docs/ARCHITECTURE.md` crate rows, `docs/superpowers/TODO.md`.

**Interfaces:**
- Consumes: Task 1 deleted `Onboarding.tsx` and every `onboarding.*` string, so the inventory's edits to `Onboarding.tsx`, `onboarding.dom.test.tsx` and `onboarding.privacyEnumerated` no longer apply. The Local-first Field in `SettingsPanel.tsx`'s About section is now the only place that enumerates where Tervin reaches the network; its sentence about "the update check below" goes and its comment stops citing the deleted string.
- Produces: the crate-map row for `tervin-app` reads `Tauri host, IPC, application state, macOS, the CLI, ctl, tmux -CC` in both documents.

**Rulings carried into this task:**
- The version readout in `AppMenu.tsx` and in Settings About stays; it is what a person building from source reads to know which build is running. Only its doc comments change, because they justified it by the update comparison.
- `settings.refusals.dom.test.tsx`'s `sits_with_the_version_and_the_update_check_it_is_about` is rewritten to anchor on `about-version`, the alternative its own comment already names, and renamed to say what it now asserts.
- `nothing_leaves_this_machine.rs` keeps its shape. The `OUTBOUND` entry goes, the ordinal prose in the doc comment renumbers, and `SECURITY.md`'s "Seven, as of this writing" becomes "Six" with its table row removed, because `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` reads one from the other.

- [ ] **Step 1: Delete the Rust half**

`lib.rs`: `pub mod update;` and the registration. `commands.rs`: `update_check`. Delete the two files. `Cargo.toml`: remove `reqwest` after `grep -rn reqwest crates/tervin-app/src crates/tervin-app/tests` shows only the string literal in `nothing_leaves_this_machine.rs`. Edit that test's `OUTBOUND` array and doc comment.

Run: `cargo test -p tervin-app --test nothing_leaves_this_machine --no-fail-fast 2>&1 | tail -20`
Expected: `the_security_document_enumerates_exactly_the_call_sites_this_test_declares` fails until Step 3, everything else passes.

- [ ] **Step 2: Delete the TypeScript half**

`api.ts`: `UPDATE_CHECK_KEY`, `UpdateReport`, `updateCheck`. `AppMenu.tsx`: the module comment trimmed to the rows that remain, the five state fields, `runCheck`, the `settingsGet` call in `openMenu`, `allowChecks`, `typeUpgrade` and the `writeToPane` import if it was its only user, the `<UpdateBlock>` element and the `UpdateBlock` component; the version readout's comment reworded. `SettingsPanel.tsx`: `<UpdatesField />` and the `UpdatesField` function; the Local-first Field's sentence and comment. `strings.ts`: the eight `menu.update.*` keys, the two `settings.title.checkNow*` keys, `settings.label.allowUpdateChecks`, `settings.label.updates`, the two hints, and their `UNSHORTENABLE` entries; the comment above `menu.*` reworded. `appmenu.dom.test.tsx`: the updates `describe` block and `never_offers_to_perform_the_upgrade_itself`, and the helpers that mocked the consent read. `settings.refusals.dom.test.tsx`: per the ruling. `docs.security.test.ts`: the module-level `UPDATE` read, `the_update_replys_bound_is_the_constant_the_check_enforces`, and the three `update_check.rs` `CONFIRMATIONS` entries.

- [ ] **Step 3: Move the documents**

`docs/ARCHITECTURE.md`: the index entry and the section "The update check is consented, Rust-side, and never a download"; crate row on line 69 loses `updates, ` (identical edit in `CLAUDE.md`). `SECURITY.md`: "Seven" to "Six", the `update.rs` table row, the update paragraphs under the "### The update check, saved endpoints, and tmux control mode" heading, and that heading renamed `### Saved endpoints and tmux control mode`. `docs/INDICATION.md`: the two rows.

- [ ] **Step 4: Verify**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/ipc.registered.test.ts src/lib/exports.reachable.test.ts src/components/appmenu.dom.test.tsx src/components/appmenu.noopener.dom.test.tsx src/components/settings.refusals.dom.test.tsx src/lib/strings.test.ts src/lib/docs.security.test.ts src/lib/docs.evidence.test.ts src/lib/docs.cratemap.test.ts src/lib/docs.references.test.ts src/components/indication.dom.test.tsx src/design/docs-consistency.test.ts src/lib/docs.claudemd.test.ts 2>&1 | tail -30 && cargo test -p tervin-app --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -30 && cargo clippy -p tervin-app --all-targets 2>&1 | tail -5 && cargo fmt`
Expected: all green.

- [ ] **Step 5: TODO and commit**

Flip `- [ ] Update checking and the AppMenu row. open.` to `done, 2026-09-02, "Update checking goes, and the network table has six rows"`. Commit with that subject.

---

### Task 5: The Unicode picker

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/theme-import-unicode-roadmap.md`, DELETION 2 only.
- Delete: `ui/src/components/UnicodePicker.tsx`, `ui/src/components/unicodepicker.dom.test.tsx`, `ui/src/lib/unicode-table.ts`, `ui/src/lib/unicode-table.test.ts`.
- Modify: `ui/src/lib/keymap.ts`, `ui/src/App.tsx`, `ui/src/lib/store.ts`, `ui/src/components/CommandPalette.tsx` (comment), `ui/src/app.harness.tsx` (the field and the shared comment above it, which now describes one overlay), `ui/src/app.escape.dom.test.tsx`, `ui/src/components/overlays.dom.test.tsx`, `ui/src/components/accessibility.dom.test.tsx`, `ui/src/components/empty.dom.test.tsx`, `docs/COMPONENTS.md`, `docs/superpowers/TODO.md`.

**Interfaces:** none consumed or produced; this task is independent of the others.

- [ ] **Step 1: Delete the four files and every enumerated entry**

Per inventory section B. In `keymap.ts` both the `DEFAULT_BINDINGS` entry (with its comment) and the `ACTION_STATUS` entry. In `store.ts` the `overlayOpen` disjunct, the field and its doc comment, the action signature, the initial value and the action. In `App.tsx` the import, the render, the Escape line and its comment, and the `case "unicode.picker"` with its comment.

- [ ] **Step 2: The document**

`docs/COMPONENTS.md`: delete the subsection `### Unicode picker` up to but not including the `---` before `## The surface vocabulary`.

- [ ] **Step 3: Verify**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/keymap.test.ts src/lib/exports.reachable.test.ts src/components/reachable.test.ts src/components/empty.dom.test.tsx src/app.escape.dom.test.tsx src/components/overlays.dom.test.tsx src/components/accessibility.dom.test.tsx src/design/glyphs.test.ts src/design/components.test.ts src/components/keyreference.dom.test.tsx src/lib/docs.chords.test.ts src/lib/docs.references.test.ts src/app.keys.dom.test.tsx 2>&1 | tail -30`
Expected: all green. If `glyphs.test.ts` reports a stale `INVENTORY` entry, remove that entry; it means the picker was the last site drawing that character.

- [ ] **Step 4: TODO and commit**

Flip `- [ ] Unicode picker and `unicode-table.ts`. open.` to `done, 2026-09-02, "The Unicode picker goes"`. Commit with that subject; no Rust changed, say so in `Verified:`.

---

### Task 6: Serial ports and zellij, which share the same rows, strings and mocks

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/serial-and-zellij.md`, both deletions.
- Delete: `crates/session-manager/src/zellij.rs`, `crates/session-manager/src/zellij_layout.rs`, `crates/session-manager/tests/zellij.rs`, the five `crates/session-manager/tests/fixtures/zellij-docs-*.kdl`, `crates/tervin-app/tests/zellij_capability.rs`, `ui/src/components/connections.zellijlayout.dom.test.tsx`, `ui/src/components/palette.zellij.dom.test.tsx`.
- Modify: everything in both section B lists of the inventory. The shared sites, edited once: `crates/session-manager/src/lib.rs`, `crates/session-manager/Cargo.toml` (description; `kdl`, and the dev-dependencies `portable-pty` and `uuid` after confirming only `tests/zellij.rs` used them), `ui/src/lib/api.ts`, `ui/src/lib/store.ts`, `ui/src/lib/strings.ts` (`settings.section.terminals` loses both `zellij` and `a serial port`), `ui/src/components/ConnectionsPanel.tsx`, `ui/src/components/TerminalPane.tsx`, the `Connections` mocks in `connections.forwards`, `connections.layouts`, `connections.saved`, `palette.git`, `palette.ranking`, `settings.bridge`, `surfaces`, `empty` and `tmuxcc` dom tests, `ui/src/app.panehead.dom.test.tsx`, `crates/session-manager/src/tmux_control.rs`, `crates/tervin-app/tests/tmux_control_mode.rs`, `crates/tervin-app/tests/capability_surface.rs`, `crates/tervin-app/src/connection_profiles.rs`, `crates/tervin-core/src/platform/mod.rs`, `crates/tervin-app/src/commands.rs`, `crates/tervin-app/src/lib.rs`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `README.md`, `docs/superpowers/TODO.md`.

**Interfaces:**
- Consumes: Task 3 rewrote the consent bullet in `CLAUDE.md` and the matching ARCHITECTURE.md paragraph; this task deletes the zellij paragraph that followed the bullet in both.
- Produces: the crate-map row for `session-manager` reads `shells, terminal profiles, SSH, tmux` in both documents; `MultiplexerKind` has one variant; `Connections` has no `serial` and no `zellij` field.

**Rulings carried into this task:**
- A saved connection of kind `serial` on disk survives: `connection_profiles.rs` already carries a row it cannot read through every write and names it in `SavedConnections::unreadable`, and `a_stored_row_this_version_cannot_read_is_reported_and_left_alone` proves the mechanism. Nothing is added for it.
- `Asker::Person`, `rules_evaluate` and the `a_command_a_person_pressed_a_control_for_writes_no_row_of_its_own` test stay: they are the seam any direct-actuator surface reuses. Their doc comments stop citing the zellij rows as the example.
- `ARCHITECTURE.md`'s heading "Sessions that are not Tervin's: tmux, zellij, and a saved connection" becomes "Sessions that are not Tervin's: tmux and a saved connection"; update its anchor in the index and anywhere `grep -rn "sessions-that-are-not-tervins" docs ui/src` finds it.
- `ROADMAP.md`'s lines mentioning zellij are left to Task 7's notice, which says the whole document is uncorrected.

- [ ] **Step 1: Rust, serial then zellij, in `session-manager`**

Per section B of both deletions: the `SessionKind::Serial` variant and its arms, `SerialDevice`, `BAUD_RATES`, `list_serial_devices`, `serial_launch`, the `serial` field; then `pub mod zellij;`, `pub mod zellij_layout;`, `MultiplexerKind::Zellij` and its arms, the zellij block in `list_multiplexer_sessions`, the `zellij` field. Edit the unit tests in the same file per section C. `tmux_control.rs`: drop `zellij,` from the Partial note and from the `for named in [...]` list in its own test. `Cargo.toml`: description and the three dependencies.

Run: `cargo test -p session-manager --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -20`
Expected: all ok.

- [ ] **Step 2: Rust, the host**

`commands.rs`: the zellij section (four commands), the `mod zellij_gate` and `mod zellij_layout` test modules, the doc bullet, the `Asker::Person` comments. `lib.rs`: the four registrations. `tmux_control_mode.rs` and `capability_surface.rs`: the clauses named. `connection_profiles.rs`: the module comment. `platform/mod.rs`: the `terminal_multiplexers` row's label and note. Delete `zellij_capability.rs`.

Run: `cargo test -p tervin-app -p tervin-core --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -30`
Expected: all ok.

- [ ] **Step 3: TypeScript**

`api.ts`: `SerialDevice`, the `serial` field, the serial `SessionKind` arm, `program: "tmux"` in the two places, the `zellij` field, `ZellijVerb`, the three zellij functions, the four `Imported*`/`ZellijLayoutImport` types and `zellijLayoutImport`. `store.ts`: `openZellijLayout`, `runZellijVerb`, `zellijPaneTree`, `importedPaneCwd`, `zellijSessionOf`, their interface entries, and the `serial` clause in `openConnection`; do not touch `attachTmuxAsTabs`. `ConnectionsPanel.tsx`: `SerialGroup` and its call site; the `chooseLayoutFile` import, the `zellij` condition, the label key, the two note blocks, `importZellijLayout`, the import button and message. `CommandPalette.tsx`: the module comment's zellij subsection, the import, the state, the effect, the four-row block, the `useMemo` deps, and the `ask` comments now describing `tab.rename`. `TerminalPane.tsx`: the `serial` transport arm and the header comment's arm count. `strings.ts`: the three serial keys, `connections.label.tmuxAndZellij` renamed to `connections.label.tmux` with value `"tmux"`, `settings.section.terminals`. Then every mock in section C: remove `serial: [...]`, `zellij: { level: ... }` and any `program: "zellij"` row. `tmuxcc.dom.test.tsx`: per section B, including the `NOTE` constant matching the real note. `app.panehead.dom.test.tsx`: read what the `/dev/tty.usbserial` case asserts and delete it if it only proved the serial arm. `empty.dom.test.tsx` line 380's `because` text describes `tab.rename`.

- [ ] **Step 4: Documents**

`CLAUDE.md` line 158 and `docs/ARCHITECTURE.md` line 66: the crate row, identical. `CLAUDE.md`: delete the paragraph beginning "The palette's four zellij rows" inside the consent bullet. `docs/ARCHITECTURE.md`: the index entry and heading per the ruling; the two `###` sections "zellij gets its CLI" and "A zellij layout is geometry"; the sentence on `Connections::discover` loses `zellij and /dev`; "WSL for tmux and zellij." becomes "WSL for tmux."; the paragraph "The palette's four zellij rows are not a third exception" in "The UI". `README.md` line 99: drop "and zellij runs in a pane". `docs/EXTENSIBILITY.md` is not touched (its zellij is a competitor's plugin system). The sentence in "Capability honesty is mechanical, not aspirational" that Task 1 reworded to name `tmux_control.rs` and `zellij.rs` as the constant's matchers now names `tmux_control.rs` alone.

- [ ] **Step 5: Verify**

Run: `pnpm typecheck && pnpm exec vitest run src/lib/ipc.registered.test.ts src/lib/exports.reachable.test.ts src/components/reachable.test.ts src/components/empty.dom.test.tsx src/components/tmuxcc.dom.test.tsx src/components/connections.forwards.dom.test.tsx src/components/connections.layouts.dom.test.tsx src/components/connections.saved.dom.test.tsx src/components/palette.git.dom.test.tsx src/components/palette.ranking.dom.test.tsx src/components/settings.bridge.dom.test.tsx src/components/surfaces.dom.test.tsx src/app.panehead.dom.test.tsx src/lib/strings.test.ts src/lib/docs.cratemap.test.ts src/lib/docs.evidence.test.ts src/lib/docs.references.test.ts src/lib/docs.claudemd.test.ts src/lib/docs.readme.test.ts src/design/docs-consistency.test.ts src/lib/docs.chords.test.ts 2>&1 | tail -30 && cargo test -p session-manager -p tervin-app -p tervin-core --no-fail-fast 2>&1 | grep -E '^test result|FAILED|panicked' | tail -40 && cargo clippy --workspace --all-targets 2>&1 | tail -5 && cargo fmt`
Expected: all green.

- [ ] **Step 6: TODO and commit**

Flip both lines: `- [x] Serial port paths in `session-manager`. done, 2026-09-02, "Serial ports and zellij go, and tmux keeps the multiplexer row".` and `- [x] zellij integration and its palette rows and CLAUDE.md paragraph. done, 2026-09-02, same commit.` Commit with that subject.

---

### Task 7: ROADMAP.md is marked superseded

**Files:**
- Read first: `docs/superpowers/plans/2026-09-02-v3-phase-1-inventories/theme-import-unicode-roadmap.md`, DELETION 3 only.
- Modify: `ROADMAP.md` (a notice added at the top, nothing below it changed), `docs/superpowers/TODO.md`.

**Rulings carried into this task:** the body of the file is kept verbatim. `docs.chords.test.ts` excuses a `⌘6` printed in it and `docs.citations.test.ts` exempts its `TERVIN.md` citation, so neither passage may move.

- [ ] **Step 1: Add the notice**

Insert immediately after the `# Tervin v2 — the Run, the inbox, the fleet` title line, before the existing first paragraph:

```
> **Superseded on 2026-09-02.** This document planned Tervin v2 and describes nothing that
> is being built. The specification that replaces it is
> `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`, and the live list of the
> work is `docs/superpowers/TODO.md`. The text below is kept as a record of what was
> planned and is not corrected.
```

- [ ] **Step 2: Verify**

Run: `pnpm exec vitest run src/lib/docs.chords.test.ts src/lib/docs.citations.test.ts src/lib/docs.references.test.ts src/lib/docs.evidence.test.ts src/design/docs-consistency.test.ts 2>&1 | tail -15`
Expected: all green.

- [ ] **Step 3: TODO and commit**

Flip `- [ ] `ROADMAP.md` marked superseded by this specification. open.` to `done, 2026-09-02, "ROADMAP.md says it is superseded"`. Commit with that subject.

---

### Task 8: The whole workspace green, the counts re-recorded, the documents swept

**Files:**
- Modify: `docs/test-counts.json` (re-recorded by the documented commands), `docs/INDICATION.md` (every number its section 1 sweep prints), `CHANGELOG.md` (a `## Unreleased` section per `ui/src/lib/docs.changelog.test.ts`'s rules, read that test first), `docs/superpowers/TODO.md` (the phase heading gains the verification lines), and anything the full runs turn up.

**Interfaces:** consumes all seven commits; produces the state the phase-1 merge is judged on.

- [ ] **Step 1: The full runs**

Run, in this order, capturing the last lines of each:
```
cargo fmt --check
cargo clippy --workspace --all-targets 2>&1 | tail -3
mkdir -p artifacts/test-counts
cargo test --workspace --no-fail-fast 2>&1 | tee artifacts/test-counts/cargo.log | grep -E '^test result|FAILED|panicked' | tail -80
node scripts/test-counts.mjs --record rust artifacts/test-counts/cargo.log
pnpm exec vitest run --reporter=default --reporter=json --outputFile.json=../artifacts/test-counts/vitest.json 2>&1 | tail -8
node scripts/test-counts.mjs --record vitest artifacts/test-counts/vitest.json
pnpm typecheck
git status --short
```
Expected: no failures. `docs/test-counts.json` changes only in the two halves' numbers, `binaries`, `files`, `machine` and `recorded`. A test that failed is fixed in this task only when the fix is a leftover of a deletion; anything else is reported, not fixed.

- [ ] **Step 2: The INDICATION sweep**

Run every command in `docs/INDICATION.md` section 1 and write what each printed where the document states the number, in sections 1, 2, 5 and 6. Then `pnpm exec vitest run src/components/indication.dom.test.tsx`.

- [ ] **Step 3: The changelog**

Read `ui/src/lib/docs.changelog.test.ts` for the shape it requires of an unreleased section, then add one entry per deletion under `## Unreleased`, each one sentence saying what was removed and what a person who used it does now (the local shell-integration install still exists; a `.terminal` palette can be written as a Tervin theme file by hand; there is no update check because there is no release channel).

- [ ] **Step 4: The TODO and the commit**

Under `## Phase 1` in `docs/superpowers/TODO.md`, add a line: `Phase 1 verified 2026-09-02: <the last line of cargo test>, <of vitest>, typecheck clean, clippy clean, fmt clean.` Commit with subject `Phase 1 is green: the counts are re-recorded and the documents say what left`, the `Verified:` paragraph carrying every command above with its last line.
