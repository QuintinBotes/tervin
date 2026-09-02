Inventory taken 2026-09-02 against commit 8e3f446 on branch v3-phase-1. Line numbers drift; re-grep before trusting one.

# Inventory: two integrations to delete

Cross-check first: `docs/superpowers/TODO.md` (Phase 1 checklist) and `docs/superpowers/specs/2026-09-01-tervin-ade-morning-brief.md` (§A2 "Delete list") already name both of these exact deletions, "Serial port paths in `session-manager`" and "zellij integration and its palette rows and CLAUDE.md paragraph", with "**Keep tmux `-CC`**" stated explicitly for the second. Everything below was independently verified against the actual source. `docs/superpowers/**` is excluded from `docs.evidence.test.ts`'s scan (`NOT_SHIPPED_DOCUMENTS`).

---

## DELETION 1: serial ports in session-manager

### A. Files to delete whole
None. Serial has no dedicated file (no `serial.rs`); everything lives inline in `crates/session-manager/src/lib.rs` and touches shared files elsewhere.

### B. Files to edit

**`crates/session-manager/src/lib.rs`** (1514 lines)
- Module doc comment, lines 1 to 18: drop "a serial device" (line 4) and "does not manage serial framing" (line 8 to 9).
- `SessionKind` enum (65 to 83): remove variant `Serial { device: String, baud: u32 }` (line 78).
- `SessionKind::label()` (87 to 100): remove arm `Self::Serial { device, .. } => …` (line 94).
- `SessionKind::is_remote()` (106 to 108): change `matches!(self, Self::Ssh { .. } | Self::Serial { .. })` to `matches!(self, Self::Ssh { .. })`.
- `SessionKind::honours_cwd()` doc comment (110 to 122): drop "a serial device has none at all" clause; the `matches!` body itself (123 to 128) needs no change (Serial already is not listed).
- `SerialDevice` struct (538 to 543): delete whole.
- `BAUD_RATES` const (546): delete.
- `list_serial_devices()` fn (548 to 583): delete.
- `serial_launch()` fn (585 to 616): delete.
- `resolve()` match (656 to 745): remove arm `SessionKind::Serial { device, baud } => serial_launch(device, *baud),` (line 727).
- `Connections` struct (825 to 845): remove field `pub serial: Vec<SerialDevice>,` (831) and its doc.
- `Default for Connections` (852 to 868): remove `serial: Vec::new(),` (859).
- `Connections::discover()` (871 to 884): remove `serial: list_serial_devices(),` (879).
- `#[cfg(test)] mod tests`: see section C.

**`crates/session-manager/Cargo.toml`**: `description = "Local shells, SSH profiles, tmux/zellij attachment, serial ports, and WSL distributions."`: drop "serial ports,". (Same edit as DELETION 2's zellij clause; do both together.)

**`crates/tervin-app/src/state.rs`, `commands.rs`**: no serial-specific code; `connections()` (commands.rs:5304) and `connection_launch_spec()` (5313) are generic over `SessionKind`/`Connections` and need no edit beyond what the type change forces.

**`ui/src/lib/api.ts`**:
- `Connections` interface (4025 to 4045): remove `serial: SerialDevice[];` (line 4032).
- `SerialDevice` interface (3981 to 3984): delete whole.
- `SessionKind` union (4050 to 4056): remove `| { kind: "serial"; device: string; baud: number }` (line 4053).

**`ui/src/lib/store.ts`**:
- `openConnection()` (8093 to 8110): line 8107 `kind.kind === "ssh" || kind.kind === "serial",` becomes `kind.kind === "ssh",`. Comment above it (8101 to 8102, "An ssh or serial session reaches beyond this machine…") needs rewording.
- Doc-comment-only mentions, low priority: line 321 to 322 (`program` field comment: "Set for SSH, tmux, serial, WSL, and Tier 3 agent panes"), line 1966 (`connectionsOpen` comment: "SSH hosts, tmux sessions, serial ports").

**`ui/src/lib/session.ts`**: line 103, `Pane.program` doc comment "Set for SSH, tmux, serial and agent panes": reword.

**`ui/src/lib/strings.ts`**:
- Delete keys: `connections.field.baudRate` (1579), `connections.label.serial` (1584), `connections.serial.hint` (1882).
- Edit `settings.section.terminals` (1734): "A saved way to open a terminal: a shell, an SSH host, tmux, zellij, a serial port."; this string is hit by **both** deletions; final text needs both "zellij" and "a serial port" removed.
- No test enforces dead-key removal today (`strings.test.ts` says the dead-entry scan "is not here yet"), so leaving stale keys would not fail CI, but remove them anyway.

**`ui/src/components/ConnectionsPanel.tsx`** (1587 lines):
- `SerialGroup` component (1089 to 1129): delete whole (uses `useState` for baud, `api.SerialDevice[]`, `t("connections.label.serial")`, `t("connections.serial.hint")`).
- Call site (700 to 702): `{c.serial.length > 0 && (<SerialGroup … />)}`: delete.

**`ui/src/components/TerminalPane.tsx`**:
- `PaneHead` doc comment (4680 to 4685): the "transport" bullet enumerates five arms including "`picocom`/`screen` it spawned at a `/dev/` argument (`serial`)"; drop that arm and renumber "The fifth arm is the honest gap" to "fourth".
- `transport` computed value (4742 to 4756): remove the arm `if (pane.args?.some((arg) => arg.startsWith("/dev/"))) return "serial";` (4751) and its comment (4748 to 4750).
- `newSessionClause()`/`disconnectedDetail()` (5609 to 5642): comments at 5616 to 5618 and 5636 mention "a serial device" as illustrative prose only; code path is unaffected; reword for accuracy.
- Line 3314 comment ("Absent for a plain shell; set for SSH, tmux, serial and agent panes"): reword.

**`ui/src/App.tsx`**: comment-only mentions at lines 4990 to 4991 ("an SSH session, a tmux attach, a serial device or a Tier 3 agent pane") and 5514 ("SSH hosts, tmux sessions, serial ports"): reword, no functional change.

**Docs: `CLAUDE.md` line 158, `docs/ARCHITECTURE.md` lines 66 and 895**: see the combined edit under DELETION 2 (same lines carry both words).

### C. Every test file that references it

**Rust**
- `crates/session-manager/src/lib.rs`, `#[cfg(test)] mod tests`: edit in place, do not delete the module:
  - `serial_launch_names_a_program_that_can_actually_be_spawned` (1226 to 1268): delete.
  - `serial_enumeration_never_lists_blocking_tty_nodes` (1285 to 1295): delete.
  - `remote_sessions_are_marked_remote` (1297 to 1313): edit: drop the `SessionKind::Serial{..}.is_remote()` assertion (1304 to 1308), keep the Ssh and Shell assertions.
  - `session_labels_are_short_enough_for_a_tab` (1315 to 1335): edit: drop the `SessionKind::Serial{..}` case (1321 to 1324) from the `cases` array.
  - `every_kind()` helper (1352 to 1376): edit: drop the `SessionKind::Serial{..}` entry (1364 to 1367). This feeds `a_kind_that_says_it_honours_a_directory_passes_it_on` (1378 to 1396), which stays and needs no other change.
  - `discovery_does_not_error_on_a_bare_machine` (1508 to 1513): comment "Missing tmux, zellij, serial devices, and ssh config are all normal." needs both words removed; assertion body unaffected.
- No other Rust test file references "serial" as the port kind.
- `crates/tervin-app/tests/connection_profiles.rs`: **no edit needed**. Its `a_stored_row_this_version_cannot_read_is_reported_and_left_alone` test (115 to 152) already proves the generic mechanism this deletion depends on (see F) using a fictional `"kind":"quantum"` row.

**TypeScript**: every one of these has a boilerplate `Connections` mock with a `serial: [...]` line that must be removed once the field leaves the type (TS will fail to compile the literal as `Connections`; these are NOT under `unknown` casts except `empty.dom.test.tsx`):
  - `ui/src/components/connections.forwards.dom.test.tsx:91`
  - `ui/src/components/connections.layouts.dom.test.tsx:103`
  - `ui/src/components/connections.saved.dom.test.tsx:44` (also: `remote: profile.kind.kind === "ssh" || profile.kind.kind === "serial",`: edit to drop the `serial` clause, mirroring `SessionKind::is_remote`) and `:108`
  - `ui/src/components/connections.zellijlayout.dom.test.tsx:132` (file is deleted whole for DELETION 2 anyway)
  - `ui/src/components/empty.dom.test.tsx:1579` (inside an `as unknown as api.Connections` cast; remove for cleanliness) and the "renaming a zellij tab" prose at line 380 (see DELETION 2 note)
  - `ui/src/components/palette.git.dom.test.tsx:185`
  - `ui/src/components/palette.ranking.dom.test.tsx:183`
  - `ui/src/components/palette.zellij.dom.test.tsx:133` (file deleted whole for DELETION 2)
  - `ui/src/components/settings.bridge.dom.test.tsx:700`
  - `ui/src/components/surfaces.dom.test.tsx:1373, 1738 (also a serial *device row* mock: `serial: [{ path: "/dev/tty.usbmodem1101", label: "USB modem" }]`), 1775, 1809`
  - `ui/src/components/tmuxcc.dom.test.tsx:41` (see DELETION 2, this file is edited not deleted)
- `ui/src/app.panehead.dom.test.tsx:441`: `await pane({ program: "/usr/bin/screen", args: ["/dev/tty.usbserial", "115200"] });` drives `TerminalPane.tsx`'s transport detection; once the `serial` arm is removed this case either becomes dead or the whole assertion needs deleting; check what it asserts about the header text before removing.

### D. Every doc mention

- **`CLAUDE.md:158`**: crate table row: `crates/session-manager    shells, terminal profiles, palette import, SSH, tmux/zellij, serial`: drop "serial" (and "zellij" per DELETION 2, in the same edit). Task 2 already dropped "palette import".
- **`docs/ARCHITECTURE.md:66`**: duplicate crate table row, same edit; **must be changed byte-for-byte the same as CLAUDE.md:158** (see E, `docs.cratemap.test.ts`).
- **`docs/ARCHITECTURE.md:895`**: "`Connections::discover` re-reads `~/.ssh/config`, `/etc/shells`, tmux, zellij and `/dev` on every call": drop "and `/dev`" (and "zellij" per DELETION 2). The rest of that section, "### A saved connection is stored, and a row this version cannot read survives the write" (893 to 907), **stays**.
- **`README.md`**: checked, **no mention of "serial"**.
- **`CHANGELOG.md`**: checked, **no mention of "serial"** as the port kind.
- **`SECURITY.md`**: checked explicitly, **zero hits** for "serial" and **zero hits** for "zellij". No SECURITY.md edit for either deletion.
- **`docs/AGENTS.md`, `docs/INDICATION.md`, `docs/ACCESSIBILITY.md`, `docs/COMPONENTS.md`, `docs/specs/UI-UX-2026-08.md`**: checked, **no mentions** of "serial" (as port kind).
- **`docs/PERFORMANCE.md:143,159,161`**: false positives ("a serial spawn" = sequential; `SerializeAddon`); **do not touch**.
- **`docs/EXTENSIBILITY.md`**: no "serial" mention.
- **`ROADMAP.md`**: no "serial" mention.

### E. Consistency tests likely to trip

- **`ui/src/lib/exports.reachable.test.ts`**: not directly (types are not checked; `SerialGroup` is not exported).
- **`ui/src/lib/docs.cratemap.test.ts`**, test `names_the_same_responsibility_for_every_crate_in_both_files`: compares `CLAUDE.md`'s "## Layout" crate row text against `docs/ARCHITECTURE.md`'s "## The shape" row text **verbatim, per crate**. The `session-manager` row must be edited to the *identical* new sentence in both files in the same commit.
- **`ui/src/lib/test-counts.test.ts`** against **`docs/test-counts.json`**: a floor; Task 8 re-records.
- **`crates/tervin-app/tests/connection_profiles.rs::a_stored_row_this_version_cannot_read_is_reported_and_left_alone`**: does **not** need editing, but is the direct proof this deletion is safe (see F).
- **`ui/src/lib/docs.evidence.test.ts`**: no serial-named Rust test is cited by name anywhere in Markdown, so this rule does **not** trip for serial (unlike zellij).
- **`ipc.registered.test.ts`**: no serial-specific IPC command exists.
- TypeScript compile itself: every file in section C's TS list that builds a literal `api.Connections` object (not cast through `unknown`) will fail to typecheck if `serial` stays required-but-removed, or fail if left present after the field is deleted from the interface; edit in lockstep with the `api.ts` interface change.

### F. Shared, must NOT be deleted

- `session_manager::LaunchSpec`, `resolve()`, `ConnectionProfile`, `Connections` (minus the `serial` field), `discover_shells`/`ShellProfile`: all generic, used by every other kind (ssh, shell, wsl, command, multiplexer).
- `crates/tervin-app/src/connection_profiles.rs`: the whole "rows this version cannot read are carried through a write untouched" mechanism (`read_rows`/`writable`/`assemble`, module doc 1 to 24) is generic over any unrecognized `kind`; it is **not serial-specific** and must not be touched. **This directly answers the backward-compat question**: removing `SessionKind::Serial` means any previously-saved row with `"kind":{"kind":"serial",...}` will fail `serde_json::from_value::<ConnectionProfile>` the next time it is read (unknown enum tag `serial`). That failure is caught by `assemble()`'s `Err(e)` arm (lib line 176 to 197 of `connection_profiles.rs`), which pushes a sentence into `SavedConnections::unreadable` ("The saved connection "X" could not be read (…), so it is not offered. It has been left as it is."), and because `save()`/`delete()` operate on the raw, unparsed `Vec<serde_json::Value>` (`writable()`, never re-serializing successfully-parsed profiles), the old serial row survives byte-for-byte through any subsequent unrelated write. No special-case code is needed; `a_stored_row_this_version_cannot_read_is_reported_and_left_alone` proves the identical mechanism today with a fictional `"quantum"` kind.
- `crates/tervin-core/src/binaries.rs` (`locate`, `search_dirs`): used by `which()` in lib.rs for tmux/zellij/ssh/picocom/screen alike; deleting `serial_launch`'s calls to it does not touch the module.

---

## DELETION 2: zellij

### A. Files to delete whole
- `crates/session-manager/src/zellij.rs` (674 lines)
- `crates/session-manager/src/zellij_layout.rs` (1363 lines)
- `crates/session-manager/tests/zellij.rs` (940 lines)
- `crates/session-manager/tests/fixtures/zellij-docs-layout.kdl`
- `crates/session-manager/tests/fixtures/zellij-docs-pane-template.kdl`
- `crates/session-manager/tests/fixtures/zellij-docs-sizes.kdl`
- `crates/session-manager/tests/fixtures/zellij-docs-tab-template.kdl`
- `crates/session-manager/tests/fixtures/zellij-docs-tabs.kdl`
- `crates/tervin-app/tests/zellij_capability.rs` (92 lines)
- `ui/src/components/connections.zellijlayout.dom.test.tsx` (333 lines, wholly about zellij layout import)
- `ui/src/components/palette.zellij.dom.test.tsx` (591 lines, wholly about the four zellij palette rows)

### B. Files to edit

**`crates/session-manager/src/lib.rs`**:
- `pub mod zellij;` (48) and `pub mod zellij_layout;` (49 to 52, with its doc comment): remove.
- `MultiplexerKind` enum (131 to 145): remove `Zellij` variant (135) and its `binary()` arm (`Self::Zellij => "zellij"`, 142). **`Tmux` stays**; this enum is shared.
- `MultiplexerSession::to_launch()` (458 to 485): remove the `MultiplexerKind::Zellij => {...}` match arm (469 to 475) building `["attach", name, "--create"]`. Tmux's arm (463 to 468) stays.
- `list_multiplexer_sessions()` (487 to 535): remove the whole "zellij prints a decorated list…" block (518 to 532) that shells out to `zellij list-sessions --no-formatting`. Tmux's block (494 to 516) stays.
- `Connections` struct (825 to 845): remove field `pub zellij: CapabilityLevel` (843 to 844) and its doc.
- `Default for Connections` (852 to 868): remove `zellij: CapabilityLevel::Unknown,` (865).
- `Connections::discover()` (871 to 884): remove `zellij: zellij::capability(),` (882).
- Test `zellij_attach_creates_the_session_if_it_is_gone` (1206 to 1224): delete (Tmux's sibling `tmux_attach_creates_the_session_if_it_is_gone`, 1190 to 1204, stays).
- Test `discovery_does_not_error_on_a_bare_machine` (1508 to 1513): drop "zellij" from the comment.

**`crates/session-manager/src/tmux_control.rs`**, **shared file, edit not delete**:
- `capability_for()` Partial note (735 to 740): drop "`zellij`," from "Not yet: creating or moving tmux windows from Tervin, Block capture in control-mode panes, exact split geometry, zellij, and flow control beyond pipe backpressure." (line 739).
- Test `the_capability_is_partial_with_the_note_when_tmux_exists_and_unsupported_with_a_reason_when_not` (918 to 931): drop `"zellij"` from the `for named in ["tmux 3.7c", "Block capture", "zellij", "detach"]` list (925), matching the note edit above; otherwise this assertion fails immediately.

**`crates/session-manager/Cargo.toml`**: `description` field: drop "tmux/zellij attachment" to "tmux attachment" (combine with DELETION 1's "serial ports," removal); remove the `kdl` dependency (comment block explains it is used *only* by `zellij_layout.rs`; confirmed by grep, no other `.rs` file imports `kdl`); remove `portable-pty` and `uuid` from `[dev-dependencies]`; both used *only* by `tests/zellij.rs` (confirmed by grep).

**`crates/tervin-app/src/lib.rs`**: `generate_handler![...]` block, lines 1086 to 1090: remove the `// zellij` comment and all four registrations: `commands::zellij_action_line`, `commands::zellij_action`, `commands::zellij_query_tabs`, `commands::zellij_layout_import`. Adjacent `// tmux control mode` group (1082 to 1085, `tmux_cc_attach`/`tmux_cc_open_pane`/`tmux_cc_detach`) **stays**.

**`crates/tervin-app/src/commands.rs`**:
- Doc block 218 to 226 (`zellij_layout_import` reference in the file-level command index): remove the bullet.
- `Asker::Person` doc comment (2412 to 2416): "The command palette's zellij rows are the whole of this today… `store.ts`'s `runZellijVerb` and `tests::zellij_gate`…": **must be reworded**, but the `Asker::Person` variant itself, `rules_evaluate` (5176 to 5203), and `evaluate_action`'s `Asker::Person => {}` branch (2612 to 2615) are **generic infra and stay**; see F.
- "// ============================================================ zellij" section header and everything under it (5495 to 5595): `zellij_action_line` (5507 to 5509), `zellij_action` (5511 to 5537), `zellij_query_tabs` (5543 to 5563), `zellij_layout_import` (5568 to 5591): delete all four functions and their doc comments.
- `mod zellij_gate { ... }` (12388 to 12500, inside `#[cfg(test)]`): delete whole submodule (`an_allowed_zellij_verb_leaves_nothing_behind_in_the_audit`, `a_tab_name_can_raise_the_sheet_under_the_rules_that_ship`).
- `mod zellij_layout { ... }` (15654 to 15753, inside `#[cfg(test)]`): delete whole submodule (imports a real zellij-docs fixture, tests `zellij_layout_import` command).

**`crates/tervin-app/src/connection_profiles.rs`**: module doc comment (3 to 7): "`Connections::discover` keeps nothing: it re-reads `~/.ssh/config`, `/etc/shells`, tmux, zellij and `/dev` on every call": drop "zellij" and "/dev".

**`crates/tervin-app/tests/capability_surface.rs`**: `AUDITED` array, `dialog:allow-open` entry (79 to 89): its description text names `chooseLayoutFile in ui/src/components/ConnectionsPanel.tsx, which picks a zellij layout to import` and `commands::zellij_layout_import`; remove that clause; the capability grant itself **stays** (still used by `chooseProject` and `ThemeEditor.tsx`'s file picker).

**`crates/tervin-app/tests/tmux_control_mode.rs`**: test `the_connections_payload_carries_the_control_mode_note_never_a_bare_level` (256 to 276): line 267, drop `"zellij"` from `for named in ["tmux 3.7c", "Block capture", "zellij", "detach"]`, matching the `tmux_control.rs` note edit above.

**`crates/tervin-core/src/platform/mod.rs`**: `support_on()`'s `terminal_multiplexers` row (359 to 373): `label: "tmux control mode and zellij"` becomes `"tmux control mode"`; note text "Tervin speaks tmux control mode, lists and attaches zellij sessions, and imports a zellij layout." drops the zellij clauses. No test pins this row's exact wording (only length/order/id checks apply).

**`crates/tervin-core/src/binaries.rs`**: line 20, doc comment "Homebrew `tmux` or `zellij` was invisible…": illustrative example, optional reword, module stays.

**`ui/src/lib/api.ts`**:
- `MultiplexerSession.program: "tmux" | "zellij"` (3975 to 3979) becomes `program: "tmux"`.
- `Connections.zellij: CapabilityLevel` (4041 to 4045): delete field and its doc.
- `SessionKind`'s `{ kind: "multiplexer"; program: "tmux" | "zellij"; session: string }` (4052) becomes `program: "tmux"`.
- `ZellijVerb` type (4171 to 4175): delete.
- `zellijActionLine` (4191 to 4192), `zellijAction` (4204 to 4205), `zellijQueryTabs` (4213 to 4214): delete.
- `ImportedPane` (4217 to 4230), `ImportedNode` (4242 to 4250), `ImportedTab` (4253 to 4263), `ZellijLayoutImport` (4266 to 4277), `zellijLayoutImport` (4289 to 4290): delete.

**`ui/src/lib/store.ts`**:
- `openZellijLayout` in the `WorkspaceState` interface (3794 to 3811, doc + signature): delete.
- `runZellijVerb` in the interface (4059 to 4107, doc + signature): delete.
- `zellijPaneTree()` helper (4521 to 4542): delete.
- `importedPaneCwd()` helper (4499 to 4520): used **only** by `zellijPaneTree`/`openZellijLayout` (confirmed no other callers): delete.
- `zellijSessionOf()` exported function (4542 to 4585, doc + body): delete. **Must** be deleted, not left dangling; see E (`exports.reachable.test.ts`), since its only caller (`CommandPalette.tsx`) is also being deleted.
- `openZellijLayout:` implementation in the store object (7334 to 7408): delete.
- `runZellijVerb:` implementation in the store object (8124 to 8206): delete.
- Note: `attachTmuxAsTabs` (8207 onward) sits immediately after `runZellijVerb` in the file; **do not delete**, it is the tmux-control-mode implementation and is unrelated.

**`ui/src/lib/panes.ts`**: line 420, `fromShape`'s doc comment example "a pane arrangement the *host* read out of a file, a zellij layout": reword only; `fromShape` itself **stays** (shared by `openLayout` and `attachTmuxAsTabs`).

**`ui/src/lib/strings.ts`**:
- Edit `connections.label.tmuxAndZellij: "tmux and zellij"` (1587): the plan renames the key to `connections.label.tmux` with value `"tmux"`; every call site is `ConnectionsPanel.tsx:592`.
- `settings.section.terminals` (1734): combined edit, see DELETION 1.

**`ui/src/components/ConnectionsPanel.tsx`**:
- Import `import { open as chooseLayoutFile } from "@tauri-apps/plugin-dialog";` (line 40): delete; it has no other use in this file.
- Group heading condition (588 to 591): `{(c.multiplexers.length > 0 || c.tmux_control_mode?.level === "unsupported" || c.zellij?.level === "unsupported") && (`: drop the `|| c.zellij?.level === "unsupported"` clause.
- `label={t("connections.label.tmuxAndZellij")}` (592): update to the edited string key.
- zellij partial/unsupported note blocks (613 to 630, two `<div data-testid="zellij-note">` blocks): delete.
- `importZellijLayout()` function (800 to 842, doc + body): delete.
- The zellij half of the arrangements Group (896 to 920: the explanatory `<div>` and the `Import a zellij layout…` `<button data-testid="zellij-layout-import">`, plus the `imported && (<div data-testid="zellij-layout-message">…)` block at 912 to 920): delete. **The rest of that same `Group`** (label `connections.label.launchConfigurations`, `layouts?.configurations.map(...)`, `ArrangementRow`, empty-state text at 879 to 894) is the unrelated "saved arrangements" feature and **stays**.

**`ui/src/components/CommandPalette.tsx`**:
- Module doc comment "### The zellij rows, which do act" section (68 to 94): delete whole subsection.
- Doc comment at 178 to 181 ("One row uses it today, renaming a zellij tab…"): reword: after deletion, `tab.rename` (795 to 815) is the only row still using `ask`, so this needs to say that instead.
- Import of `zellijSessionOf` (line 110): delete.
- `const [zellijTabs, setZellijTabs] = useState<string[]>([]);` (315): delete.
- `zellijSession` computation + doc (319 to 327): delete.
- The `useEffect` that calls `api.zellijQueryTabs` (330 to 360): delete.
- The comment at 807 ("Empty for the reason the zellij row's is…"): reword to not depend on a deleted example (the underlying `tab.rename` row and its logic stay unchanged).
- The whole `if (zellijSession !== null) { ... }` block (1124 to 1204) building the four rows (`zellij.new-tab`, `zellij.new-pane`, `zellij.rename-tab` with its `ask`, and the `zellij.go-to.${tab}` loop): delete.
- `useMemo` dependency array (1291): `[s, keymap, onNewPane, branches, commits, saved, zellijSession, zellijTabs]` drops `zellijSession, zellijTabs`.

**`ui/src/components/tmuxcc.dom.test.tsx`**, **shared file, edit not delete** (it is fundamentally the tmux-control-mode / "Attach as tabs" test suite):
- `connections()` helper (32 to 48): remove the `{ program: "zellij", name: "other", detail: null, attached: false }` row from `multiplexers` (39) and the `zellij: { level: "unknown" }` field (46) and its comment (44 to 45).
- Test `the_button_appears_only_with_the_partial_note_shown_verbatim_beside_it` (91 to 97): line 95 to 96 ("zellij is in the note's 'not yet' list, so its row gets no button." + the `queryByTestId("tmux-cc-attach-other")` assertion): this specific assertion becomes moot once there is no non-tmux multiplexer kind; remove or repurpose.
- Test `a_missing_tmux_is_a_stated_absence_beside_the_sessions_that_did_resolve` (99 to 118): its premise is "tmux missing, but a zellij session is still listed" (line 112, `multiplexers: [{ program: "zellij", ... }]`); this scenario becomes impossible once zellij is gone. Needs rewriting or removal; `says_why_tmux_is_absent_even_with_no_multiplexer_session_to_say_it_beside` (120 to 143) already covers the `multiplexers: []` case and can absorb this.
- `describe("the zellij capability note", ...)` block (155 to 199, both tests): delete whole.
- `NOTE` constant (28 to 30): "Not yet: Block capture, zellij.": this is test-fixture data mirroring the real `tmux_control.rs` Partial note; keep it **in sync** with the real string once "zellij" is dropped from it.

**Other TS mock-boilerplate edits** (remove `zellij: { level: "unknown" }` alongside the `serial: []` line noted in DELETION 1, same files): `connections.forwards.dom.test.tsx:94`, `connections.layouts.dom.test.tsx:106`, `connections.saved.dom.test.tsx:111`, `palette.git.dom.test.tsx:188`, `palette.ranking.dom.test.tsx:186`, `settings.bridge.dom.test.tsx:703`, `surfaces.dom.test.tsx:1376,1741,1778,1812` (and the `multiplexers` array entry with `{ program: "zellij", name: "scratch", ... }` at line 1736).

**`ui/src/App.tsx`**: comment-only mentions: line 583 ("a step sequence or a zellij row held for approval"), line 3666 ("From zellij, and the reason it can exist at all is that the keymap is data with context scoping"; describes the *origin* of the keymap concept, not a live dependency; reword). Neither requires a code change.

**`ui/src/app.bannerapproval.dom.test.tsx:186`**: comment "a workflow step or a zellij row approved from the banner": prose only, no assertion depends on zellij; reword.

**`ui/src/components/empty.dom.test.tsx:380`**: the `CommandPalette.tsx` empty-state fixture's `because` text, "One row uses it, renaming a zellij tab, which has nowhere else to take a name from": reword to describe the surviving `tab.rename` row instead (the underlying claim, "exactly one row uses `ask`", is still true after deletion; the *referent* changes).

### C. Every test file that references it (delete or edit, consolidated)

**Delete whole**: `crates/session-manager/tests/zellij.rs`, its 5 `.kdl` fixtures, `crates/tervin-app/tests/zellij_capability.rs`, `ui/src/components/connections.zellijlayout.dom.test.tsx`, `ui/src/components/palette.zellij.dom.test.tsx`.

**Edit** (see B for exact locations): `crates/session-manager/src/lib.rs` (`#[cfg(test)] mod tests`), `crates/session-manager/src/tmux_control.rs` (`#[cfg(test)] mod tests`), `crates/tervin-app/src/commands.rs` (`mod zellij_gate`, `mod zellij_layout` under `#[cfg(test)]`), `crates/tervin-app/tests/tmux_control_mode.rs`, `crates/tervin-app/tests/capability_surface.rs`, `ui/src/components/tmuxcc.dom.test.tsx`, plus the boilerplate-mock edits across `connections.forwards.dom.test.tsx`, `connections.layouts.dom.test.tsx`, `connections.saved.dom.test.tsx`, `palette.git.dom.test.tsx`, `palette.ranking.dom.test.tsx`, `settings.bridge.dom.test.tsx`, `surfaces.dom.test.tsx`, `empty.dom.test.tsx`.

**Checked, no mentions found**: `ui/src/app.scripting.dom.test.tsx`, `crates/tervin-app/src/macos.rs`, `crates/tervin-app/tests/scripting_dictionary.rs`, `crates/tervin-app/tests/man_and_completions.rs`, all of `tests/e2e/*`.

### D. Every doc mention

- **`CLAUDE.md:158`**: crate row, combined edit with DELETION 1 (drop "tmux/zellij" to "tmux", drop "serial").
- **`CLAUDE.md:257 to 263`**: the whole "The palette's four zellij rows are the case that tests whether that count is about the right thing…" paragraph, inside the "A picker fills the pane" invariant bullet: **delete the paragraph entirely**. The bullet ends cleanly at the sentence Task 3 wrote.
- **`docs/ARCHITECTURE.md:26`** (TOC): `[Sessions that are not Tervin's: tmux, zellij, and a saved connection](#sessions-that-are-not-tervins-tmux-zellij-and-a-saved-connection)`: update text and anchor once the heading changes.
- **`docs/ARCHITECTURE.md:66`**: crate row, combined edit (must byte-match `CLAUDE.md:158`).
- **`docs/ARCHITECTURE.md:802`**: heading `## Sessions that are not Tervin's: tmux, zellij, and a saved connection` becomes `## Sessions that are not Tervin's: tmux and a saved connection`.
- **`docs/ARCHITECTURE.md:826 to 869`**: section `### zellij gets its CLI, because there is no protocol to speak`: **delete whole section**. It cites the Rust test `the_stated_bound_is_zellijs_missing_protocol_and_not_a_tervin_limitation` (line 834) by name; leaving this section while deleting `zellij.rs` breaks `docs.evidence.test.ts`.
- **`docs/ARCHITECTURE.md:871 to 891`**: section `### A zellij layout is geometry, and geometry is portable`: **delete whole section**.
- **`docs/ARCHITECTURE.md:893 to 907`**: section `### A saved connection is stored…`: **stays**, edit line 895 only (combined with DELETION 1's "/dev" removal).
- **`docs/ARCHITECTURE.md:988`**: "WSL for tmux and zellij." becomes "WSL for tmux." (matches the `terminal_multiplexers` platform row edit).
- **`docs/ARCHITECTURE.md:1484 to 1486`**: "The palette's four zellij rows are not a third exception…": same paragraph removal as `CLAUDE.md:257 to 263`; the surrounding "A picker fills the pane" paragraph (as Task 3 rewrote it) stays.
- **`README.md:99`**: "Tervin also attaches to sessions you already have. `tmux -CC` windows become tabs and panes become splits, and zellij runs in a pane. That capability is `Partial` and says which half is missing." drops "and zellij runs in a pane".
- **`CHANGELOG.md:1010 to 1029`**: under the **released** `## 1.0.0` heading: **leave as is**; Task 8 adds an Unreleased entry.
- **`docs/EXTENSIBILITY.md:93`**: "**zellij** ships the serious version, sandboxed WASM…": zellij discussed as a **competitor product's plugin architecture**. **Do not touch.**
- **`ROADMAP.md:626, 665`**: quoting "WSL for tmux and zellij" and "Honest degradation of tmux and zellij"; Task 7's notice says the whole document is uncorrected; leave.
- **`docs/AGENTS.md`, `docs/INDICATION.md`, `docs/ACCESSIBILITY.md`, `docs/COMPONENTS.md`, `docs/specs/UI-UX-2026-08.md`**: checked, **no mentions**.
- **`SECURITY.md`**: checked, **zero hits**.

### E. Consistency tests likely to trip (quote the name)

- **`ui/src/lib/docs.evidence.test.ts`**, test `every_test_a_document_names_exists_in_the_source`: `docs/ARCHITECTURE.md` cites `` `the_stated_bound_is_zellijs_missing_protocol_and_not_a_tervin_limitation` `` (line 834), a real test in `crates/session-manager/src/zellij.rs`. Deleting that file without deleting the citing section makes this test fail.
- **`ui/src/lib/docs.cratemap.test.ts`**, test `names_the_same_responsibility_for_every_crate_in_both_files`: `CLAUDE.md:158` and `docs/ARCHITECTURE.md:66` must remain byte-identical for the `session-manager` row after editing.
- **`ui/src/lib/ipc.registered.test.ts`**, tests `every_command_the_ui_invokes_is_registered` and `every_registered_command_has_something_that_calls_it`: the four zellij commands must be removed from **both** `generate_handler!` **and** every `api.ts`/`invoke("zellij_...")` call site in the same change.
- **`ui/src/lib/exports.reachable.test.ts`**: `api.ts`'s `zellijActionLine`, `zellijAction`, `zellijQueryTabs`, `zellijLayoutImport` and `store.ts`'s `zellijSessionOf` will each produce a failing `it("<module> :: <symbol> is referenced somewhere else")` once their only callers are deleted; these exports must be deleted too. (`ZellijVerb`/`ImportedPane`/`ImportedNode`/`ImportedTab`/`ZellijLayoutImport` are types and are not checked, but delete them anyway.)
- **`ui/src/lib/test-counts.test.ts`** against **`docs/test-counts.json`**: Task 8 re-records.
- **`crates/tervin-app/tests/tmux_control_mode.rs::the_connections_payload_carries_the_control_mode_note_never_a_bare_level`** and **`crates/session-manager/src/tmux_control.rs::the_capability_is_partial_with_the_note_when_tmux_exists_and_unsupported_with_a_reason_when_not`**: both assert `note.contains("zellij")` against the real tmux Partial note text; **will fail immediately** unless the note string (tmux_control.rs:739) and both `for named in [...]` lists are edited together, atomically.
- **`crates/tervin-app/tests/zellij_capability.rs::the_zellij_note_names_an_action_only_when_a_command_exists_that_could_run_one`**: moot once the whole file is deleted; it confirms the deletion must be atomic across `session-manager` and `tervin-app`.
- **`empty.dom.test.tsx`**: no named test breaks mechanically on the `because` text, but reword it.
- **`ui/src/lib/docs.claudemd.test.ts`, `docs.readme.test.ts`, `docs.chords.test.ts`, `docs.changelog.test.ts`, `docs.references.test.ts`, `docs.citations.test.ts`, `docs.security.test.ts`, `docs.agents.test.ts`**: no zellij/serial literal; `docs.references.test.ts` could still trip if a heading anchor referenced elsewhere is renamed and not updated everywhere it is linked from; check after renaming `docs/ARCHITECTURE.md`'s "Sessions that are not Tervin's" heading.
- **`crates/tervin-core/src/platform/mod.rs`**'s own `mod tests`: no test pins the `terminal_multiplexers` row's exact wording.

### F. Shared, must NOT be deleted

- **`crates/session-manager/src/tmux_control.rs`** in full: the entire tmux control-mode protocol implementation. Only the one "Not yet: … zellij …" clause in its Partial note (line 739) changes.
- **`MultiplexerKind::Tmux`, `MultiplexerSession`, `list_multiplexer_sessions()`'s tmux half, `Connections.multiplexers`, `Connections.tmux_control_mode`**: all stay; only the `Zellij` arms are removed from each.
- **`crates/tervin-app/src/tmux_cc.rs`**, **`commands::tmux_cc_attach`/`tmux_cc_open_pane`/`tmux_cc_detach`**, **`ui/src/lib/store.ts::attachTmuxAsTabs`**, **`ui/src/components/tmuxcc.dom.test.tsx`** (edited, not deleted): the whole tmux-control-mode "attach as tabs" feature.
- **`ConnectionsPanel.tsx`**'s shared multiplexer `Group` (588 to 716: the tmux session rows, "Attach as tabs"/"Detach" buttons, tmux note rendering) and its shared "Launch configurations" `Group` (844 to 927, minus the zellij-import sub-block: `ArrangementRow`, `saveLayout`, `s.openLayout`): both stay.
- **`ui/src/lib/panes.ts::fromShape`**: shared tree-builder used by `openLayout` (saved arrangements) and `attachTmuxAsTabs`.
- **`Asker::Person`, `rules_evaluate` (commands.rs:5176), `evaluate_action`'s `Asker::Person => {}` branch (2612 to 2615)**: *generic* "a person pressed a control with nothing recorded" infrastructure, matched by `(None, false) => Asker::Person` in `rules_evaluate` (2463) whenever the UI calls `api.rulesEvaluate(line, cwd, null)` with no `trigger`/`sequence`. Today `store.ts::runZellijVerb` (line 8141) is the UI's **only** call site reaching this arm; after deletion nothing in the running product exercises it, but the Rust-side match arm, its test `a_command_a_person_pressed_a_control_for_writes_no_row_of_its_own` (uses a generic `"rm -rf /"` command), and the general mechanism must **stay**. Only the doc comments that illustrate it with zellij need rewording.
- **`session_manager::probe.rs`**: its `Reachability::Multiplexed` state is about **SSH connection multiplexing** (`ssh -O check` against an OpenSSH ControlMaster), a different sense of "multiplex". **Not** affected.
- **`crates/tervin-core/src/binaries.rs`** (`locate`, `search_dirs`): used by both tmux and (formerly) zellij resolution; stays untouched except one illustrative comment.
- **`ui/src/components/CommandPalette.tsx`**'s `tab.rename` row (795 to 815, uses `ask`) and the whole `Ask`/`ask` mechanism (170 to 182): stays; after deletion it becomes the sole user of `ask`.
