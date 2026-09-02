Inventory taken 2026-09-02 against commit 8e3f446 on branch v3-phase-1. Line numbers drift; re-grep before trusting one.

# Inventory: the remote shell-integration installer and update checking

Line numbers are as of this survey (repo HEAD); they will drift as edits land, so re-grep before trusting a specific line during implementation. All paths are relative to `~/Projects/tervin`. (Ignore everything under `.claude/worktrees/`, stale duplicate checkouts from other sessions.)

---

## FEATURE 1: remote shell-integration installer

### A. Files to delete whole

- `ui/src/components/RemoteIntegration.tsx` (485 lines): the sheet component, handles both the `ssh`/`container` "install" offer and the `subshell` "load the hook here" offer (same component, same backend command).
- `ui/src/app.remote-install.dom.test.tsx` (754 lines)
- `ui/src/components/settings.remote.dom.test.tsx` (156 lines): all 5 tests are about the "Destinations you have answered about" list in `SettingsPanel`.
- `crates/shell-integration/src/remote.rs` (938 lines): `RemotePlan`, `RemoteEntry`, `plan()`, `carried()`, install/uninstall script rendering, unit tests including `the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown` and `no_generated_script_carries_a_path_from_this_machine`.
- `crates/shell-integration/tests/remote_install.rs` (1058 lines): exclusively exercises `shell_integration::remote`; confirmed via `use shell_integration::{remote, remote::RemoteEntry, InstallMechanism, Shell};` and every `#[test]` in it drives the remote script against a real shell/PTY.

### B. Files to edit

**`crates/tervin-app/src/commands.rs`**
- Lines 135 to 138: doc-comment bullet listing `remote_integration_plan` in the module-level "reaches no filesystem" enumeration (the `//!` list above `confined_to_project`): remove the bullet.
- Lines 5607 to 5724: whole block: doc comment, `RemoteIntegrationPlan` struct, `RemoteDestination` enum + `impl RemoteDestination { fn entry }`, `pub fn remote_integration_plan(...)`.
- Lines 14021 to 14177: `mod remote_plan { ... }` test module (uses `remote_integration_plan`, `RemoteDestination`): delete whole.
- Leave `shell_integration_install`/`shell_integration_uninstall` (lines 5596 to 5605): these are the **local** install path and are unaffected (confirmed: they call `shell_integration::install`/`uninstall`, not `remote`).

**`crates/tervin-app/src/lib.rs`**
- Line 1177: `commands::remote_integration_plan,` in `generate_handler![...]`: remove.
- Keep lines 1175 to 1176 (`shell_integration_install`, `shell_integration_uninstall`).

**`crates/shell-integration/src/lib.rs`**
- Line 34: `pub mod remote;`: remove.
- Line 49: `pub use remote::{plan as remote_plan, RemotePlan};`: remove.
- Everything else here (`Shell`, `InstallMechanism`, `BEGIN_MARKER`, `END_MARKER`, `source_line`, `script_name`, `install`, `uninstall`, `ALL_SHELLS`) is the **local** install path and is imported *by* `remote.rs` (`use crate::{InstallMechanism, Shell, BEGIN_MARKER, END_MARKER};`), not the other way around; confirmed safe to keep.

**`ui/src/lib/api.ts`**
- Lines 2662 to 2716 or so: `RemoteIntegrationPlan` interface and `remoteIntegrationPlan()` function: remove.
- Keep `shellIntegrationInstall`/`shellIntegrationUninstall` (invoke `shell_integration_install`/`_uninstall`, line about 2647): local path.

**`ui/src/lib/store.ts`**
- Lines 775 to 776: `REMOTE_HOSTS_KEY` constant: remove.
- Lines 791 to 885 (approx): `RemoteIntegrationKind`, `RemoteIntegrationOffer`, `RemoteIntegrationAnswer`, `remoteIntegrationKey()`, `recognisedAnswer()`: remove.
- Line 1793 to 1796: in `overlayOpen()`, remove `state.remoteIntegrationOffer !== null` disjunct (and its comment).
- Lines 2322 to 2331: `clipboardAllowedHosts` stays; remove `remoteIntegrationOffer`/`remoteIntegrationHosts` fields and their doc comments from the state interface.
- Lines 3680 to 3714: remove `offerRemoteIntegration`, `answerRemoteIntegration`, `withdrawRemoteIntegration`, `forgetRemoteIntegrationHost` from the actions interface.
- Lines 4090 to 4098: comment in the zellij-gate doc block referencing `RemoteIntegration`'s argument: reword (this is the same "two exceptions" argument as CLAUDE.md/ARCHITECTURE.md; becomes a `steprunner`-only argument).
- Lines 4953 to 4954: initial state `remoteIntegrationOffer: null, remoteIntegrationHosts: [],`: remove.
- Lines 5693 to 5701: pane-close cleanup that nulls `remoteIntegrationOffer` when its pane closes: remove (with its comment).
- Lines 6555 to 6563: settings-load block reading `REMOTE_HOSTS_KEY` into `remoteIntegrationHosts`: remove.
- Lines 7050 to 7124: the whole `// ------- remote integration` actions block (`offerRemoteIntegration`, `answerRemoteIntegration`, `withdrawRemoteIntegration`, `forgetRemoteIntegrationHost` implementations): remove.

**`ui/src/components/TerminalPane.tsx`**
- Line 124: `import { RemoteIntegration, loadableShell, supportedShell } from "./RemoteIntegration";`: remove.
- Line 1792: `useWorkspace.getState().withdrawRemoteIntegration(paneId);` in `withdrawNoBlocks()`, plus its comment (lines 1786 to 1791): remove.
- Line 2613: `const offerRemoteIntegration = useWorkspace((s) => s.offerRemoteIntegration);`: remove.
- Lines 3760 to 3773: the `if ((payload.kind === "ssh" || payload.kind === "container") && ...) { offerRemoteIntegration({...}) }` block inside the `pane://integration` handler: remove.
- Lines 3784 to 3795: the `if (payload.kind === "subshell" && loadableShell(payload.shell)) { offerRemoteIntegration({...}) }` block: remove.
- **Do not touch** the surrounding `pane://integration` handler itself (`entered`/`unreported`/`reporting` state machine, `noBlocksReason`, `withdrawNoBlocks` besides the one line above): this is the general "Blocks not forming" indication feature and stays.
- Lines 4607 to 4613: the `{/* The offer to install... */} <RemoteIntegration paneId={paneId} onSubmit={...} />` block: remove.
- Line 2524: `const remote = useWorkspace((s) => s.panes[paneId]?.remote ?? false);` and its many other uses (2524, 4727, 4754, 4808, 4860, 4551, etc.) are the **general "this pane is on another machine" indicator**, unrelated, must stay (see F).

**`ui/src/App.tsx`**
- Lines 5436 to 5440: `s.setPendingClose(null); // The same for the remote-install question... s.answerRemoteIntegration("later", null);` inside the Escape handler: remove the `answerRemoteIntegration` line and its comment; keep `setPendingClose(null)`.

**`ui/src/components/SettingsPanel.tsx`**
- Lines 5800 to 5814 (`AboutSection`'s local-first `Field`): the sentence `"and the update check below is off until you turn it on"` is Feature 2's; edit for Feature 2, see below; no Feature 1 specific text here.
- Line 5816: `<UpdatesField />`: this is Feature 2, not 1.
- Lines 3270 to 3430 or so (approx, the "Destinations you have answered about" `Field` and its row renderer, `data-testid="remote-answers-empty"`, `remote-host-uninstall-*`, `remote-host-forget-*`, `remote-uninstall-script`, `remote-uninstall-failed`, and the `show()`/`api.remoteIntegrationPlan` call at 3277 to 3299): remove the whole `Field` block and its helper function. (Exact boundaries: `const [plan, setPlan] = useState<api.RemoteIntegrationPlan | null>(null);` at 3274 through the closing of that `Field`, roughly to line about 3430; re-grep `remoteIntegrationKey`/`s.remoteIntegrationHosts` in this file to get exact braces before editing.)
- Line 16, 19: `remoteIntegrationKey`, `type RemoteIntegrationAnswer` imports from `../lib/store`: remove once the block above is gone.

**`ui/src/components/CommandPalette.tsx`** (doc comments only, no functional dependency)
- Line 79: `* covers everything that will be sent, exactly as `RemoteIntegration` and `steprunner``: reword to name only `steprunner`.
- Line 1139: `// what is sent, which is the argument `RemoteIntegration` and `steprunner` make for`: reword.
- No palette **rows** reference RemoteIntegration or the remote installer (confirmed: no `label:` string matches `update|remote|install` in this file); nothing else to change here.

**`ui/src/lib/steprunner.ts`**
- Lines 26 to 33: `"The precedent that allows submitting is `RemoteIntegration`, and its argument carries over exactly..."`: reword; steprunner becomes the sole example rather than a precedent borrowed from a still-existing feature.

**`ui/src/app.escape.dom.test.tsx`**
- Line 85 (comment) and line 95: `"remoteIntegrationOffer"` in the `ARGUED_ELSEWHERE` array: remove (see E: `every_overlay_the_guard_counts_is_driven_here`).

**`ui/src/app.harness.tsx`**
- Lines 103 to 104: `remoteIntegrationOffer: null, remoteIntegrationHosts: [],` in the default store-state object: remove.

**`ui/src/components/disclosure.safety.dom.test.tsx`**
- Line 65 (comment): "...an offer to install shell integration on a remote host...": reword.
- Line 72: `"answerRemoteIntegration",` in `DECISION_PATHS`: remove.
- Lines 108 to 112: the `{ file: "components/RemoteIntegration.tsx", scopes: null, asks: "..." }` entry in `CONFIRMATIONS`: remove.

**`ui/src/components/empty.dom.test.tsx`**
- Lines 692 to 701: the `{ file: "components/SettingsPanel.tsx", says: "Nothing answered yet.", ... }` roster entry (the remote-hosts empty state): remove.
- Lines 969 to 972: `"components/RemoteIntegration.tsx": { lists: false, because: "..." }` roster entry: remove.

**`ui/src/design/overlays.test.ts`**
- Line 321: comment `"`<strong className="title">` on the approval sheet and the remote-integration sheet..."`: reword (no longer a second `<strong className="title">` dialog heading to cite, unless another one already fills that role; re-check `it()` assertions around it before deciding whether the count itself changes).

**`ui/src/components/settings.chrome.dom.test.tsx`**
- Line 116: `remoteIntegrationHosts: [],` inside a `useWorkspace.setState({...})` test fixture: remove once the field leaves the store interface.

**`crates/session-manager/src/lib.rs`**
- Lines 673 to 697 (in `resolve()`'s `SessionKind::Ssh` arm building `LC_TERVIN`'s `SendEnv`): comment says "...a hook installed on the remote, see `shell_integration::remote`, would return..." (line about 677) and "...now that `remoteIntegrationHosts` exists..." (line about 697): reword both comments to drop the dead references. **The `SendEnv=LC_TERVIN` mechanism itself must not be touched**: it is shared infrastructure the local install / general "reporting" detection also depends on (see F).

**`crates/session-manager/src/sshd_fixture.rs`**
- Line 3: module doc says "The remote-integration claims, a hook installed over an `ssh` hop...": reword (the fixture itself stays; it is used by 3 different test files, see F).

**`crates/tervin-app/tests/blocks_end_to_end.rs`**
- Line 1044: comment "...the same line `remote_integration_plan` hands the interface, built by the same `source_line` renderer...": reword; no code dependency on `remote.rs` (confirmed via imports, only `shell_integration::{InjectionMode, Shell}`). The test itself (`a_nested_zsh_forms_blocks_again_once_the_hook_is_re_emitted_into_it`) stays: it tests the general nested-shell `source_line` mechanism, not the RemoteIntegration UI/offer.

**`crates/tervin-app/tests/blocks_over_ssh.rs`**: **needs a decision, flagged in F below.** The plan's ruling: keep the test, rewrite `install_hook_into`.

### C. Every test file that references it

| File | Rust/TS | Action |
|---|---|---|
| `ui/src/app.remote-install.dom.test.tsx` | TS | Delete whole |
| `ui/src/components/settings.remote.dom.test.tsx` | TS | Delete whole |
| `crates/shell-integration/tests/remote_install.rs` | Rust | Delete whole |
| `crates/tervin-app/src/commands.rs` `mod remote_plan {...}` (14021 to 14177) | Rust | Delete block |
| `crates/shell-integration/src/remote.rs` `#[cfg(test)] mod tests` | Rust | Deleted with the file |
| `ui/src/components/disclosure.safety.dom.test.tsx` | TS | Edit (remove 1 array entry, 1 confirmation, reword 1 comment) |
| `ui/src/components/empty.dom.test.tsx` | TS | Edit (remove 2 roster entries) |
| `ui/src/design/overlays.test.ts` | TS | Edit (reword 1 comment, re-verify assertion count) |
| `ui/src/components/settings.chrome.dom.test.tsx` | TS | Edit (remove 1 fixture field) |
| `ui/src/app.escape.dom.test.tsx` | TS | Edit (remove 1 array entry) |
| `ui/src/app.harness.tsx` | TS (test helper) | Edit (remove 2 fields) |
| `ui/src/lib/docs.security.test.ts` | TS | Edit, see E |
| `crates/tervin-app/tests/blocks_over_ssh.rs` | Rust | **Rewrite the helper**, see F |
| `crates/tervin-app/tests/blocks_end_to_end.rs` | Rust | Edit comment only, test stays |

### D. Every doc mention

| File | Location | Sentence / action |
|---|---|---|
| `CLAUDE.md` | lines 247 to 262, paragraph "A picker fills the pane; only a sequence consented to in full submits." | Line 252 to 256: `"Exactly two do that... RemoteIntegration.tsx, four kilobytes of encoded install script..."`: must be rewritten to name **one** exception: `steprunner.ts`. The plan carries the replacement text. |
| `docs/ARCHITECTURE.md` | `## Shell integration is injected, not requested`, lines 652 to 664 | Remove the "The remote install is where..." through "...leaves a genuinely foreign host unobserved." paragraphs. Keep lines 606 to 651 (general injection/detection mechanism). |
| `docs/ARCHITECTURE.md` | line 1478, in "A picker fills the pane..." paragraph | `"There are two, and no third. `RemoteIntegration.tsx` sends four kilobytes..."`: rewrite to name one exception (`steprunner.ts`), same as CLAUDE.md. |
| `SECURITY.md` | lines 293 to 307, `"**Installing that hook on the machine at the other end of a pane.**"` paragraph (in `## Local attack surface`) | Delete whole paragraph, including the `: LC_TERVIN=1 is sent to every host...` line 305 to 307 that immediately follows it (re-verify: this trailing sentence may be worth keeping/relocating since it is a fact about the general SendEnv mechanism, not the remote install; check whether it duplicates the paragraph at lines 150 to 159 before deleting it outright). |
| `docs/INDICATION.md` | line 239 | `SettingsPanel` row "read a destination's uninstall text": remove. |
| `docs/INDICATION.md` | line 249 | `RemoteIntegration`, "answer an offer" row: remove. |
| `docs/INDICATION.md` | line 287 | "...`Notebook`'s four buttons and `RemoteIntegration`'s Install.": remove the `RemoteIntegration`'s Install clause. |
| `docs/INDICATION.md` | line 311 | `RemoteIntegration`, Install disabled-control row: remove. |
| `docs/specs/UI-UX-2026-08.md` | lines 210, 213, 470 | Historical audit findings citing `RemoteIntegration.tsx:236`, `:333`, and "the remote Install button"; a point-in-time audit record, left as is. |
| `docs/AGENTS.md` | none found (the one "remote" hit at line 719 is about kitty's remote-control protocol, unrelated) | No edit. |
| `docs/COMPONENTS.md` | none found for RemoteIntegration specifically (line 818's `remote` label is the general pane-remote indicator) | No edit. |
| `docs/ACCESSIBILITY.md` | line 233: "...the remote hosts..." | Check context; likely part of a list of screens with `title`-only affordances; edit to remove the remote-hosts clause once confirmed. |

### E. Consistency tests likely to trip

- **`ui/src/lib/exports.reachable.test.ts`**: will flag `RemoteIntegrationOffer`, `RemoteIntegrationAnswer`, `RemoteIntegrationKind`, `remoteIntegrationKey`, `RemoteIntegrationPlan`, `remoteIntegrationPlan` etc. as unreferenced exports if the store.ts/api.ts type/function definitions are left behind after their only callers are deleted. Delete definitions and call sites together.
- **`ui/src/lib/docs.security.test.ts`**: test **`the_remote_install_is_described_as_shown_in_full_before_anything_is_sent`** (lines 520 to 558): reads `LOCAL_SURFACE` passage between `"**Installing that hook..."` and `"**Alias enumeration**"`, and reads `ui/src/components/RemoteIntegration.tsx` and `crates/tervin-app/src/commands.rs`'s `remote_integration_plan` directly; will fail to even *load* the file once `RemoteIntegration.tsx` is deleted. Delete this whole `it()` block. Also the `CONFIRMATIONS` array entries at lines 307 to 318 (`remote install`).
- **`ui/src/lib/docs.evidence.test.ts`**: scans all `.md` for backticked 4+-word snake_case names and requires each to resolve to a real Rust `fn`/test/file stem. `SECURITY.md` currently cites `the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown` (line 299) and `no_generated_script_carries_a_path_from_this_machine` (line 303), both defined only in `remote.rs`'s own unit tests; will fail once `remote.rs` is deleted unless the citing paragraph (D above) is removed with it.
- **`ui/src/design/overlays.test.ts`**: line 321 names the remote-integration sheet as one of exactly two `<strong className="title">` dialog headings; re-run the assertion after deletion to see if a count changes.
- **`ui/src/app.escape.dom.test.tsx`** test **`every_overlay_the_guard_counts_is_driven_here`**: scans `overlayOpen`'s own source text for `state.FIELD` references; once `state.remoteIntegrationOffer !== null` is removed from `overlayOpen()`, the stale `"remoteIntegrationOffer"` entry left in `ARGUED_ELSEWHERE` is inert but should still be removed.
- **`ui/src/components/disclosure.safety.dom.test.tsx`**: the file-completeness scan finds every file that calls one of `DECISION_PATHS` (which includes `"answerRemoteIntegration"`) and requires it to appear in `CONFIRMATIONS`; removing the store action from `DECISION_PATHS` and the `RemoteIntegration.tsx` entry from `CONFIRMATIONS` together keeps this green. Leaving one but not the other trips it.
- **`ui/src/components/empty.dom.test.tsx`**: its roster-completeness check will fail two ways: a stale entry for a deleted file (`components/RemoteIntegration.tsx`), and a stale "Nothing answered yet." empty-state entry once `SettingsPanel`'s remote-hosts `Field` is gone.
- **`ui/src/components/settings.chrome.dom.test.tsx`**: `pnpm typecheck` may fail on the stale `remoteIntegrationHosts: []` fixture field; remove it.
- **`ui/src/lib/ipc.registered.test.ts`**: once every `invoke("remote_integration_plan")` call site (`api.ts`'s `remoteIntegrationPlan`) is deleted along with the `commands::remote_integration_plan` registration, this stays green; if only one side is deleted it fails loudly.
- **`crates/tervin-app/tests/capability_surface.rs`** and **`crates/tervin-app/tests/man_and_completions.rs`**: no references; unlikely to trip.
- **`crates/tervin-app/tests/nothing_leaves_this_machine.rs`**: not implicated by Feature 1 (its `OUTBOUND` list has no row for `shell-integration/src/remote.rs`, since the remote install never opens a socket; confirmed by the file's own doc comment: "Tervin never connects to run it").
- **`ui/src/lib/test-counts.test.ts`** / **`docs/test-counts.json`**: the floors will exceed the real count once `remote_install.rs` (a whole Rust test binary) and the two whole TS test files are deleted; Task 8 re-records.

### F. Shared: must NOT be deleted

- `shell_integration::install`, `uninstall`, `Shell`, `InstallMechanism`, `BEGIN_MARKER`/`END_MARKER`, `source_line`, `script_name`, `ALL_SHELLS` (`crates/shell-integration/src/lib.rs`) and the `shell_integration_install`/`shell_integration_uninstall` IPC commands: the **local** install path. `remote.rs` *imports from* this, not vice versa; confirmed no reverse dependency.
- `crates/session-manager/src/sshd_fixture.rs` (`SshdFixture`, `ALIAS`): used by **three** test files: `crates/tervin-app/tests/blocks_over_ssh.rs`, `crates/tervin-app/tests/nothing_leaves_this_machine.rs`, and `crates/session-manager/tests/real_ssh.rs`. Must stay.
- `crates/session-manager/src/lib.rs`'s `SendEnv=LC_TERVIN` marker mechanism in the `SessionKind::Ssh` launch spec: general infra used to detect "reporting" state for **any** SSH pane (including a hand-installed hook), not specific to the deleted offer UI. Only its comments need rewording.
- `ui/src/components/TerminalPane.tsx`'s `pane://integration` event handler (`entered`/`unreported`/`reporting` states, `noBlocksReason`, `pushNotice`) and `ui/src/lib/store.ts`'s general overlay/pane-close machinery: general "Blocks not forming" indication feature, shared with plain (non-offer) panes; only the two `offerRemoteIntegration(...)` call sites inside it are Feature 1 specific.
- `pane.remote` / `s.panes[paneId]?.remote` and the `app.remote.*` strings (`app.remote.ended`, `app.remote.pending`, `app.remote.other`, `app.remote.noHost`): the general "this pane is on another machine" indicator (used for supervisor-lost messaging, tab labelling, `PaneTree`), unrelated to the shell-integration installer despite the name collision.
- `crates/tervin-app/tests/blocks_end_to_end.rs`'s `a_nested_zsh_forms_blocks_again_once_the_hook_is_re_emitted_into_it` test: tests the general nested-shell `source_line` re-emission capability, not the RemoteIntegration UI; only its comment mentions the deleted `remote_integration_plan` command by analogy.
- **`crates/tervin-app/tests/blocks_over_ssh.rs`**: this test proves "a Block forms correctly over a real SSH connection when the far-side hook is present", a capability distinct from the *offer/installer UI*. But its fixture setup (`install_hook_into`) directly calls `shell_integration::remote::plan(Shell::Zsh, RemoteEntry::Login).install_script()` to seed the far side, so it will not compile once `remote.rs` is deleted. The plan rules for option (b): rewrite `install_hook_into` to place the fenced hook block without `remote::plan` so the underlying "SSH + hook → Blocks" capability is still proven independent of the deleted installer.
- `docs.changelog.test.ts` (`ui/src/lib/docs.changelog.test.ts`) pins `## Unreleased` to a set of landed specs; a CHANGELOG entry recording this removal must go under `## Unreleased` per that test's rules (Task 8).

---

## FEATURE 2: update checking

### A. Files to delete whole

- `crates/tervin-app/src/update.rs` (495 lines): `check`, `report`, `UpdateReport`, `UpdateError`, `InstallRoute`, `route_of`, `CONSENT_KEY`, `GITHUB_API`, `MAX_REPLY_BYTES`, etc.
- `crates/tervin-app/tests/update_check.rs` (634 lines): its own dedicated Rust test file; every test in it (`no_request_leaves_before_consent`, `a_newer_release_is_named_with_both_versions`, `the_same_version_is_up_to_date_with_nothing_to_run`, `a_redirect_to_another_host_is_refused_and_nothing_reaches_it`, `a_redirect_that_stays_on_the_host_is_followed_so_a_rename_still_answers`, `the_sentence_names_the_install_route_or_says_it_cannot_tell`, `an_unreadable_reply_is_a_failed_check_and_never_up_to_date`, `a_reply_too_large_to_be_a_release_is_refused_rather_than_read`, `the_consent_key_is_the_literal_the_settings_toggle_writes`) exists solely to test `update.rs`.
- `ui/src/components/settings.updates.dom.test.tsx` (154 lines): all 5 tests are the `UpdatesField` in `SettingsPanel`.

### B. Files to edit

**`crates/tervin-app/src/lib.rs`**
- Line 44: `pub mod update;`: remove.
- Line 1184: `commands::update_check,`: remove.

**`crates/tervin-app/src/commands.rs`**
- Lines 6766 to 6777 (approx): doc comment + `pub async fn update_check(state: ...) -> Result<crate::update::UpdateReport> { ... }`: remove.

**`crates/tervin-app/Cargo.toml`**
- Line 46: `reqwest = { version = "0.12", default-features = false, features = ["json", "rustls-tls"] }`: remove. Confirmed via grep that within `crates/tervin-app/src` and `crates/tervin-app/tests`, `reqwest` is used **only** by `update.rs`/`update_check.rs` (and mentioned as a string literal, not `use`d, in `nothing_leaves_this_machine.rs`'s `OUTBOUND_CONSTRUCTS` list, which stays). `crates/agent-runtime/Cargo.toml` has its **own separate** `reqwest` dependency for `local/mod.rs` (model endpoint) and `local/identify.rs`; unaffected, different crate/manifest.

**`crates/tervin-app/tests/nothing_leaves_this_machine.rs`**
- Lines 160 to 165 (doc comment): `"The fifth is the update check of spec 30.1..."`: remove/renumber this bullet and the following "sixth"/"seventh" numbering shifts down by one (currently: fifth=update.rs, sixth=connection_profiles.rs, seventh=sshd_fixture.rs; after removal: fifth=connection_profiles.rs, sixth=sshd_fixture.rs).
- Line 152: `"Five, and the shortness is the point."` (doc comment above `OUTBOUND`): update to whatever the new site count is worded as (currently 7 sites total, 6 after removal, but the "Five" in the comment refers to a different sub-grouping; re-read carefully when editing since "Five" is not `OUTBOUND.len()`, which is 7).
- Lines 233 to 250: the `Site { path: "crates/tervin-app/src/update.rs", ... }` entry in the `OUTBOUND` array: remove entirely.

**`ui/src/components/AppMenu.tsx`** (376 lines total; do **not** delete the whole file; it also has Settings/Keyboard/Log/Documentation/Releases/Issues rows unrelated to updates)
- Lines 1 to 87: module doc comment, extensively about the update block (headings "The row that matters: Tervin cannot update itself", "The consent switch is the Rust side's..."); rewrite/trim to drop the update-specific argument, keep the "four Warp rows refused" and layout/keyboard-access rationale.
- Line 94: `import { writeToPane } from "./TerminalPane";`: only used by `typeUpgrade`; remove if nothing else in the file calls `writeToPane`.
- Lines 155 to 169: remove `consented`, `report`, `failed`, `checking`, `asked` state and their comments (keep `open`, `opener`, `anchor`, `buttonRef`).
- Lines 197 to 212: `async function runCheck() { ... }`: remove.
- Lines 230 to 239: inside `openMenu()`, the `void api.settingsGet(api.UPDATE_CHECK_KEY).then(...)` block: remove; `openMenu()` keeps only the anchor-positioning and `setOpen(true)`.
- Lines 242 to 253: `async function allowChecks() { ... }`: remove.
- Lines 271 to 282: `const paneId = ...` and `function typeUpgrade(command: string) { ... }`: remove (unless `paneId` is needed elsewhere; check before deleting).
- Lines 391 to 399: the version display (`s.environment?.version` / `data-testid="app-menu-version"`): its own doc comment ties it to the update comparison, but it is a generically useful "what build am I on" readout. The plan rules: keep it, reword the comment.
- Lines 402 to 411: `<UpdateBlock ... />`: remove the whole element and its props wiring.
- Lines 454 to 607: the entire `function UpdateBlock({ ... }) { ... }` component: remove.

**`ui/src/components/SettingsPanel.tsx`**
- Lines 5785 to 5793 (`AboutSection`, version display): same ruling as `AppMenu`'s version display above (comment ties it to the update check: "It is half of what the update check below compares..."); reword.
- Lines 5800 to 5814 (`Field label={t("settings.label.localFirst")}`): the sentence `"...and the update check below is off until you turn it on."` (line 5810) needs removing/rewording, and the surrounding comment at 5804 to 5807 referencing `onboarding.privacyEnumerated`'s "four" needs updating (Task 1 already deleted that string; the Local-first Field is now the only enumeration of network destinations, and it names three).
- Line 5816: `<UpdatesField />`: remove.
- Lines 5862 to 5967: the entire `function UpdatesField() { ... }`: remove.

**`ui/src/lib/api.ts`**
- Lines 2799 to 2836: `UPDATE_CHECK_KEY`, `UpdateReport` interface, `updateCheck()`: remove.

**`ui/src/lib/strings.ts`**
- Lines 129 to 134 (comment above `menu.*`): `"Six rows and an update block. The four sentences under menu.update. are..."`: reword.
- Lines 155 to 165: `menu.update.off`, `menu.update.allow`, `menu.update.unasked`, `menu.update.check`, `menu.update.checking`, `menu.update.notSelfUpdating`, `menu.update.typed`, `menu.update.noPane`: remove all 8 keys.
- Line 1545 to 1546: `settings.title.checkNow`, `settings.title.checkNowOff`: remove.
- Line 1631: `settings.label.allowUpdateChecks`: remove.
- Line 1686: `settings.label.updates`: remove.
- Lines 1781 to 1784: `settings.updateConsent.hint`, `settings.updates.hint`: remove.
- **`UNSHORTENABLE` set** (same file):
  - Lines 2382 to 2383: `settings.updates.hint`, `settings.updateConsent.hint`: remove.
  - Line 2428: `settings.title.checkNowOff`: remove.
  - Lines 2459 to 2468: comment "The application menu. Three of these separate..." (reword) and entries `menu.update.off`, `menu.update.unasked`, `menu.update.notSelfUpdating`, `menu.update.typed`, `menu.update.noPane`: remove all 5 (keep `menu.external.none`, line 2469).
  - (The `onboarding.privacyEnumerated` entry the survey found here went with Task 1.)

**`ui/src/components/Onboarding.tsx`** and **`ui/src/components/onboarding.dom.test.tsx`**: deleted by Task 1; the "four places" edits the survey listed no longer apply.

**`ui/src/components/settings.refusals.dom.test.tsx`**
- Lines 97 to 108 (`is_a_decision_on_the_record_in_about_rather_than_a_row_that_is_not_there`) stays: general signature-refused test.
- Lines 110 to 123, test **`sits_with_the_version_and_the_update_check_it_is_about`**: uses `view.getByTestId("about-check-now")` (the `UpdatesField` button being deleted) to assert the signature row sits *after* it. Once `UpdatesField`/`about-check-now` is gone, this test cannot run as written; rewrite it to anchor on `about-version` instead (its own comment already floats that as an alternative) and rename it to say what it asserts.

### C. Every test file that references it

| File | Rust/TS | Action |
|---|---|---|
| `crates/tervin-app/tests/update_check.rs` | Rust | Delete whole |
| `ui/src/components/settings.updates.dom.test.tsx` | TS | Delete whole |
| `ui/src/components/appmenu.dom.test.tsx` | TS | Edit: delete `describe("what the application menu says about updates", ...)` (lines 158 to 316, 10 `it`s) and `it("never_offers_to_perform_the_upgrade_itself", ...)` (lines 333 to 345); **keep** `describe("what the application menu is not", ...)`'s `offers_no_account_no_login_and_no_paid_tier` and all of `describe("where the rest of the menu goes", ...)`. Also edit/remove the `consent()`/`openMenu()`-related test helpers that mock `api.settingsGet(UPDATE_CHECK_KEY)` if `AppMenu.tsx`'s `openMenu()` no longer calls it. |
| `ui/src/components/settings.refusals.dom.test.tsx` | TS | Edit/rewrite `sits_with_the_version_and_the_update_check_it_is_about` |
| `ui/src/lib/docs.security.test.ts` | TS | Edit, see E |
| `crates/tervin-app/tests/nothing_leaves_this_machine.rs` | Rust | Edit, see B/E |

### D. Every doc mention

| File | Location | Sentence / action |
|---|---|---|
| `docs/ARCHITECTURE.md` | TOC line 44 | `[The update check is consented, Rust-side, and never a download](#...)`: remove from the "The host, and the platforms" TOC group. |
| `docs/ARCHITECTURE.md` | `## The update check is consented, Rust-side, and never a download`, lines 1334 to 1355 | Delete whole section (heading + 3 paragraphs). |
| `SECURITY.md` | line 127 | `"Seven, as of this writing..."`: becomes "Six". |
| `SECURITY.md` | line 135, network table row `tervin-app/src/update.rs` | Delete whole table row. |
| `SECURITY.md` | lines 412 to 432, `### The update check, saved endpoints, and tmux control mode` | Delete the update-check paragraphs (414 to 432); **keep** the saved-endpoint (434 to 443) and tmux-control-mode (445 to 476) paragraphs under the same `###`. Rename the heading to `### Saved endpoints and tmux control mode` since it currently promises three topics. |
| `docs/INDICATION.md` | line 323 | `SettingsPanel`, Check now (updates) disabled-control row: remove. |
| `docs/INDICATION.md` | line 325 | `AppMenu`, the upgrade command disabled-control row: remove. |
| `docs/specs/UI-UX-2026-08.md` | line 94, 959 | Historical/dated; left as is. Lines 985/995 are about macOS re-prompting for permissions on app updates, unrelated, must stay. |
| `CHANGELOG.md` | none found that need editing | If a removal entry is added, under `## Unreleased` (Task 8). |

### E. Consistency tests likely to trip

- **`ui/src/lib/docs.security.test.ts`**:
  - Module-level `const UPDATE = read("crates/tervin-app/src/update.rs");` (line 74) will throw `ENOENT` at import time the moment `update.rs` is deleted; **this alone fails the entire test file**, not just one `it()`. Must remove this constant.
  - Test **`the_update_replys_bound_is_the_constant_the_check_enforces`** (lines 846 to 864) reads `UPDATE` and the `"**The update check is one `GET`..."` passage: delete whole `it()`.
  - `CONFIRMATIONS` entries at lines 382 to 399 (three `update_check.rs` entries: "an over-length update reply is refused rather than read", "a redirect off the host the check asked is refused...", "a renamed repository still answers..."): remove all three.
- **`crates/tervin-app/tests/nothing_leaves_this_machine.rs`**:
  - Test **`every_outbound_network_call_site_is_named_and_justified`**: will fail with a "stale entry describes code that is gone" message if the `Site` entry for `update.rs` is left in `OUTBOUND` after the file is deleted (asserts both directions).
  - Test **`the_security_document_enumerates_exactly_the_call_sites_this_test_declares`**: reads `SECURITY.md`'s `"Seven, as of this writing"` via `NUMERAL[OUTBOUND.len()]` and requires one table row per `OUTBOUND` entry; will fail until `OUTBOUND.len()` (7 to 6) and `SECURITY.md`'s stated numeral and row both agree.
- **`ui/src/lib/exports.reachable.test.ts`**: will flag `UPDATE_CHECK_KEY`, `UpdateReport`, `updateCheck` in `api.ts` as unreferenced once every call site is removed, unless the exports themselves are deleted too.
- **`ui/src/lib/ipc.registered.test.ts`**: will fail if `invoke("update_check")` is removed but `commands::update_check` stays registered, or vice versa. Delete both together.
- **`ui/src/lib/test-counts.test.ts`** / **`docs/test-counts.json`**: Task 8 re-records.
- **`ui/src/lib/docs.claudemd.test.ts`, `docs.readme.test.ts`, `docs-consistency.test.ts`, `docs.cratemap.test.ts`, `docs.chords.test.ts`, `ci.coverage.test.ts`, `capability_surface.rs`, `man_and_completions.rs`, `indication.dom.test.tsx`**: checked directly, no references to `update.rs`/`update_check`/update-check UI strings; `indication.dom.test.tsx` is worth a re-run since `docs/INDICATION.md`'s tables change. `docs.cratemap.test.ts` does trip on the crate row once `updates` leaves it in one file and not the other.
- **`ui/src/lib/docs.evidence.test.ts`**: will fail if `ARCHITECTURE.md` or `SECURITY.md` are edited incompletely and left citing `no_request_leaves_before_consent`, `a_reply_too_large_to_be_a_release_is_refused_rather_than_read`, `a_redirect_to_another_host_is_refused_and_nothing_reaches_it`, or `a_redirect_that_stays_on_the_host_is_followed_so_a_rename_still_answers` (all defined only in the deleted `update_check.rs`).

### F. Shared: must NOT be deleted / must be checked before touching

- `crates/agent-runtime/src/local/mod.rs`, `crates/agent-runtime/src/local/identify.rs` and `crates/agent-runtime/Cargo.toml`'s own `reqwest` dependency: the **local model adapter's** HTTP client, entirely separate crate/manifest from `tervin-app`'s `reqwest`. Confirmed unaffected.
- `crates/tervin-app/Cargo.toml`'s `reqwest`: confirmed used **only** by `update.rs` within this crate; safe to remove once `update.rs` is deleted. Double-check with a final `cargo build -p tervin-app` after removal.
- Tauri capability files (`crates/tervin-app/capabilities/default.json`) and `crates/tervin-app/tauri.conf.json`: checked directly, contain **no** update/`updater`-plugin/GitHub-related entries. Nothing to edit here.
- `crates/tervin-app/src/macos.rs`, `crates/tervin-app/src/window.rs`: checked directly, no native "Check for Updates" menu item exists. Nothing to edit here.
- `s.environment?.version` / `about-version` / `app-menu-version`: the app-version readout itself is general-purpose and stays; only its doc comments are update-check-specific.
