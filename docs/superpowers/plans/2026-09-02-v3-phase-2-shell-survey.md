Survey taken 2026-09-02 against the tree while Task 1 (onboarding deletion) was in progress; line numbers in App.tsx and store.ts drift. Locate by symbol and testid, not by line.

# The current shell, for the phase 2 plan

## 1. `ui/src/App.tsx` structure

`export default function App()` (App.tsx:380), return JSX at 1013 to 1149:

```
<div className="col" style={{height:"100%"}}>                                   1014
  <TopBar keymap waitingCount />                                                1015   zone 1, "header.zone-bar", 52px (--topbar-h, base.css:233)
  <main className="grow" data-testid="surface-area" aria-label="Surface">       1030 to 1084   zone 2
    <div style={{display: s.surface==="terminal"?"flex":"none"}}>               1050 to 1059
      <TerminalSurface visible={...}/>                                          always mounted, never unmounted
    </div>
    {s.surface==="plan" && <PlanSurface/>}                                      1060
    {s.surface==="agents" && <AgentsSurface/>}                                  1061
    {s.surface==="review" && <ReviewSurface/>}                                  1062
    {s.surface==="debug" && <DebugSurface/>}                                    1068
    {s.surface==="tasks" && <TasksSurface/>}                                    1069  (out of nav)
    {s.surface==="ledger" && <LedgerSurface/>}                                  1070
    {s.surface==="history" && <HistorySurface/>}                                1071
    {inspectorVisible(s) && <ContextInspector/>}                                1083   zone 4
  </main>
  <Notices/>                                                                    1110   notice rail, always mounted
  {s.appearance.keyHints && <KeyHintBar/>}                                      1112
  <StatusRail/>                                                                 1113   "footer.zone-rail", 54px (--statusrail-h, base.css:352)
  {overlays: CommandPalette, UniversalSearch, SettingsPanel, ConnectionsOverlay, SavedCommands, WorkspaceDirectory,
   Workflows, Notebook, MarkdownView, CommandHistory, PasteHistory, DirectoryJump, CompletionMenu, KeyReference,
   ApprovalSheet, CloseDialog}                                                  1115 to 1147
</div>
```

Zone 3 (`TabStrip`, App.tsx:2569) is the Terminal surface's own pane-tab row (29px, `--pane-head-h`, base.css:336), rendered inside `TerminalSurface` (App.tsx:1321). Not a surface switcher.

`Surface` union (store.ts:110 to 118): `"terminal" | "plan" | "agents" | "review" | "debug" | "tasks" | "ledger" | "history"`; the doc comment above (100 to 109) is stale ("Seven, in the v3 build's order").

`SURFACES` (App.tsx:253 to 285): terminal, agents, ledger, review, plan, debug, history. `"tasks"` renders at 1069 but is in no nav and no keymap (comment 268 to 277).

Current surface: `s.surface` (`WorkspaceState.surface: Surface`, store.ts:1772 and 2721). Switched by `setSurface` (store.ts:4782 to 4787) which calls `surfaceMove` (1399 to 1421): arriving at a surface clears bell/finished/log-error badges.

`surface.*` dispatch: `runAction` (App.tsx:5124) calls `dispatchAction` (5149); cases at 5406 to 5424 for terminal, plan, agents, review, debug, ledger, history. No `surface.tasks`.

Nav/dock: `function SurfaceDock()` (App.tsx:3963 to 4083), mounted inside `StatusRail`. Iterates `SURFACES`, renders `<button className="dock-item" data-testid={dock-${id}} aria-selected aria-current>` with `.dock-badge` (`badgeFor`, App.tsx:1977) or `.dock-chord`. CSS: `.dock` (base.css:1351), `.dock-item` (1386), `.dock-chord` (1518), `.dock-badge` (1531), `.dock-divider` (1554).

`.nav-item` (base.css:1169) and `.nav-badge` (2498) are leftover pre-redesign top-bar nav vocabulary: `.nav-badge` is referenced by no component (only `contrast.test.ts` and `components.test.ts` assert the CSS rule); `.nav-item` is used by `SettingsPanel.tsx:569` (page rail) and `MarkdownView.tsx:815` (TOC).

Top bar controls, all inside `function TopBar({keymap, waitingCount})` (App.tsx:2072 to 2528):

| Control | Lines | testid |
|---|---|---|
| Mark + wordmark ("identity") | 2163 to 2223 | `identity` |
| Git branch/project chip | 2225 to 2274 | `identity-branch` (project name is a span at 2256 to 2258 inside the same button) |
| Waiting-agents live region (a11y) | 2291 to 2301 | `waiting-announcement` |
| Finished-elsewhere live region (a11y) | 2321 to 2323 | `finished-announcement` |
| Waiting chip | 2340 to 2360 | `waiting-chip` |
| Agent profile picker + menu | 2362 to 2508 | `agent-profile-button`, `agent-profile-menu` |
| Search/palette field | 2501 to 2526 | `search-field` |

`AppMenu` is in the footer dock next to Settings, past `.dock-divider`: `<AppMenu keymap={keymap} />` at App.tsx:4045, with the comment at 4050 to 4063 ("Here rather than in the command bar, and the reason is a measurement"). Settings button: App.tsx:4051 to 4062, testid `settings-button`.

`TopBar`'s doc comment (2075 to 2090, "Zone 1, and what the redesign took out of it") records that the top bar used to hold the surface nav and it was moved to the footer dock because of width arithmetic (`columns.test.ts` measured "895.80px into the 626px a 720px window leaves it"). Phase 2 reverses that decision with a different budget: the spec's minimum window is 1280 by 760, five tabs at 32px with 16px padding, a 480 by 44 pill, and the right cluster. `columns.test.ts` must be re-derived for the new minimum.

## 2. `StatusRail` (App.tsx:4067 to 4222 approx)

| Slot | Lines | Source |
|---|---|---|
| `<SurfaceDock/>` | about 4208 | `SURFACES`, `useKeymap()` |
| shell + directory (`rail-shell`) | 4244 to 4248 | `s.environment?.shell`, `railDirectory(pane.cwd, environment.project_root, pane.remote)` (App.tsx:5737) |
| remote host (`rail-host`) | 4256 to 4271 | `pane.remote`, `pane.title`, `pane.connecting`/`pane.exited` |
| "no Blocks" reason (`rail-no-blocks`) | 4284 to 4292 | `pane.noBlocksReason` |
| Thread link/back (`RailThreadLink`) | 4295; component 4531 to 4580 | `s.returnPlace`, `s.panes[id].threadId`, `s.threads` |
| broadcast (`rail-broadcast`) | 4302 to 4312 | `s.broadcast` |
| pending key prefix (`rail-key-prefix`) | 4319 to 4327 | `s.pendingKeyPrefix` |
| git ahead/behind/op (`rail-git`) | 4349 to 4360 | `s.gitStatus`, gated by `railGitHasNews` (App.tsx:3889); not the branch name |
| agents phrase (`rail-agents`) | 4367 to 4378 | `activeThreadCount(s)`, `threadsNeedingUser(s)`, `pendingDecisions(s)` |
| task progress (`rail-tasks`) | 4383 to 4398 | `runningTasks(s)` |
| disclosure level (`rail-disclosure`) | 4414 to 4420 | `s.disclosure`, `disclosureRailLabel`/`disclosureRailTitle` |
| mode (`rail-mode`) | 4422 to 4439 | `thread.info.metadata.permission_mode` / `thread.permissions.mode` against `meta.modes` |
| model (`rail-model`) | 4441 to 4452 | `thread.info.metadata.model` raw |
| thread state (`rail-thread-state`) | 4454 to 4471 | `threadStatus(thread, s.pendingApprovals)` (lib/threadstate.ts) |
| cost (`rail-cost`) | 4476 to 4502 | `railCost(thread)` (App.tsx:3797 to 3844) |
| inspector toggle (`RailInspectorToggle`) | 4504; component 4605 to 4669 | `inspectorVisible(s)`, `s.inspectorForceClosed`, `NO_INSPECTOR_ON_AGENTS`/`TOO_NARROW_FOR_INSPECTOR` |

Per-pane facts (shell+directory, remote host, no-Blocks, broadcast, key prefix, mode, model, thread state, cost) belong on the spec's 28px status bar under the Terminal well. Workspace facts (agents phrase, git ahead/behind, cost/tokens) go to the top bar (waiting chip, git chip, sparkline). The disclosure slot, the inspector toggle and the task progress need a home decided in the plan.

## 3. `ui/src/lib/keymap.ts`

`DEFAULT_BINDINGS` (138 to 354): `pane.split.right mod+d` (141), `pane.split.down mod+shift+d` (142), `palette.open mod+p` (178; chosen over cmd+k, see 170 to 177), `inspector.toggle mod+b` (231), `explorer.toggle mod+shift+e` (237), `settings.open mod+,` (238), `surface.terminal mod+1` (265), `surface.agents mod+2` (266), `surface.ledger mod+3` (267), `surface.review mod+4` (268), `surface.plan mod+5` (269), `surface.debug mod+7` (270), `surface.history mod+8` (271), `agent.stop mod+.` (284). Comment 240 to 264 documents the one-hole numbering. `mergeBindings` (754 to 790) preserves a user's own rebinding across such moves by action id.

`ACTION_STATUS` (408 to 525): `{ where: "window" } | { where: "component"; note } | { where: "none"; reason }`; surface rows at 471 to 477. `app.keybindings.dom.test.tsx` asserts the table against `runAction`; every new `surface.*` id needs an entry.

Palette "Go to" rows: `CommandPalette.tsx:752 to 759` iterate `SURFACES` (imported at 112 from `../App`); the comment at 747 to 751 records the duplicated-list bug.

Note the spec puts the palette on cmd+k (the pill shows a ⌘K keycap); today `palette.open` is mod+p and mod+k is unbound for the reason at 170 to 177 (kitty/iTerm clear-screen). The plan decides: the spec's pill and the design draw ⌘K.

## 4. `ui/src/lib/store.ts`

`Appearance` (954 to 1137): `themeId, fontFamily, fontSize, lineHeight, ligatures, cursorStyle, cursorBlink, copyOnSelect, visualBell, audibleBell, clipboardWrites, blocksEnabled, scrollback, scrollOnInput, pasteHistory, wordSeparators, screenReaderMode, composerMode, tabBarPosition ("top"|"bottom"|"left"|"right"), explorerVisible, explorerSide, explorerShowHidden, explorerShowIgnored, newButtonAction, keyHints, restoreSession, inactivePaneDim, themeSync, chromeId`. No rail-collapsed or sidebar-width field anywhere.

Persistence: `DEFAULT_APPEARANCE` (1238 to 1270); `loadAppearance` reads `APPEARANCE_KEY = "appearance"` via `api.settingsGet` and writes with `api.settingsSet(APPEARANCE_KEY, JSON.stringify(appearance))` from `setAppearance`. Independently persisted keys in the same load: `listColumnWidth` (clamped 220 to 640; default 320 at 4670; setter `setListColumnWidth` 4789 to 4799), `DIFF_SIDE_BY_SIDE_KEY`, `INSPECTOR_OPEN_KEY`, `DISCLOSURE_KEY`, `CLIPBOARD_HOSTS_KEY`, `WORKFLOW_RUNS_KEY`, `KEYBINDINGS_KEY`, `CUSTOM_KEYBINDINGS_KEY`, `CUSTOM_THEMES_KEY`. A rail-collapsed preference follows the `listColumnWidth` pattern: its own key.

`overlayOpen()` (1674 to 1698) ORs: `paletteOpen, searchOpen, universalSearchOpen, settingsOpen, connectionsOpen, savedCommandsOpen, workspaceDirOpen, workflowsOpen, notebooksOpen, markdownFile !== null, commandHistoryOpen, directoryJumpOpen, pasteHistoryOpen, completionMenu !== null, referenceOpen, profileMenuOpen, pendingClose !== null, approvalSheetOpen(state)` (onboarding, unicode and remote entries leave in phase 1). Consumed by the global `containTab` capture listener (App.tsx:884 to 888). Settings becoming a surface removes `settingsOpen` from this list.

`settingsOpen` (1881; default 4693; `setSettings` 4886) consumed at App.tsx:1122 `{s.settingsOpen && <SettingsPanel />}`; read in about a dozen sites (`aria-pressed` on the dock button, CommandPalette). The plan chooses `setSurface("settings")` and deletes `settingsOpen`.

Notices: `notices: string[]` (2444; default 4772); `pushNotice` (7978, dedupes on text), `clearNotice` (7997), `replaceNotice` (8004), `dismissNotice` (8014, remembers in `dismissedNotices`). Flat strings, no severity, timestamp or id.

## 5. `ui/src/components/SettingsPanel.tsx` (6156 lines)

`SECTIONS` (127 to 140): appearance, keys, shell, terminals, ledger, agents, triggers, rules, bridge, hosts, about, macos. `type Page` (165) = appearance | ledger | agents | bridge | about; `PAGE_OF` (199 to 212) maps the twelve onto five; `PAGES` (226); `SECTION_LINES` (257 to 270); `sectionName` (279); `InsidePage` context (296); `SectionHead` (314 to 320).

Mount: `export function SettingsPanel()` (509 to 619): `.overlay-scrim` dialog (509 to 531) > `.overlay-surface row` at `min(940px,96vw)` by `min(660px,88vh)` (532 to 548) > `nav.col.nav-col` at `NAV_COLUMN` 186 (549 to 594, `settings-nav-${id}` buttons and `settings-close-button`) + `.grow` `PageContent` (605 to 615). Focus: `dialogRef.current?.focus()` on mount; Tab trapping is the global `containTab`. `PageContent` (640) draws the page body open and subordinate sections as collapsed `SectionGroup`s (680s), one open at a time.

Primitives: `Field` (6078), `SettingRow` (6022), `Toggle` (6102), `Choice` (476). Widths: `NAV_COLUMN = 186` (354), `SETTING_CONTROL_COLUMN = 200` (368), `NAME_COLUMN = 150` (379).

## 6. `Mark.tsx` and icons

`Mark({size=20, plate=false})`: inline SVG 128 by 128, chevron path (35 to 42), accent caret rect (47); `plate` draws a rounded background, unused in the app. Only call site `App.tsx:2217` `<Mark size={20} />` (import at App.tsx:101 with `SearchGlyph`, 63 to 79).

No icon-generation script exists. `crates/tervin-app/tauri.conf.json:47 to 53` lists `icons/32x32.png, 128x128.png, 128x128@2x.png, icon.icns, icon.ico`; `crates/tervin-app/icons/` holds those plus `icon.png`, `64x64.png`, Windows and mobile sets. Vector sources at `/assets/tervin-mark-dark.svg`, `tervin-mark-light.svg`, `tervin-mark-mono.svg`, `tervin-logo.svg`, `assets/alternatives/*`, and `docs/superpowers/specs/assets/tervin-mark.svg`. Regeneration is `pnpm tauri icon <png or svg>` by hand; the plan writes it down.

## 7. Fonts and CSS

`main.tsx:26 to 28` imports `./design/fonts.css` then `./design/base.css`. `base.css` (4267 lines) section headers: focus 803, motion 913, controls 926, scrollbars 1624, zones 1645, primitives 1700, blocks 2937, the well's own bars 3078, the two wells 3240, the workspace frame 3313, xterm 3470, bell 3568, pane dimming 3618, tab close 3656, the redesign's surface vocabulary 3656+. Tokens: `--topbar-h: 52px` (233, comment says no surface may change it), `--surface-pad: 14px` (254), `--pane-head-h: 29px` (336), `--panelheader-h: 38px` (337), `--statusrail-h: 54px` (352; comment 353 to 359 names `design-doc.test.ts`). No CSS modules, no CSS-in-JS.

## 8. Notices and toasts

No toast mechanism. `App.tsx:4896` and `base.css:4187` disclaim toasts. `Notices()` (App.tsx:4792 to 4850): `data-testid="notice-rail" role="log" aria-live="polite"`, max-height 25vh, always mounted; draws `s.clipboardRequests` above `s.notices`; each `NoticeRow` (about 4882) auto-dismisses after `dwellFor(text)` (200 wpm, `NOTICE_MIN_DWELL_MS` 5s floor), pauses on hover/focus and when hidden; Dismiss calls `dismissNotice(index)`.

## 9. Daemon state

Rust `SupervisorStatus { kind: Daemon | Window, socket, reason, lost }` (`crates/tervin-app/src/state.rs:514 to 545`; TS `api.ts:980 to 994`), embedded in `ShellEnvironment.supervisor` (`api.ts:996 to 1017`), read as `s.environment?.supervisor`. Per-pane loss over `"pane://supervisor-lost"` (`api.SupervisorLost`, api.ts:1276 to 1290), subscribed in `TerminalPane.tsx:4003 to 4021` calling `markPaneSupervisorLost`. No separate daemon-status IPC or event.

Settings' Supervisor row (`SettingsPanel.tsx:3095 to 3151`, testid `pane-supervisor`): green = daemon and not lost; amber = lost with reason; muted = this window. There is no "reconnecting" state: `DaemonSupervisor::reconnected` (state.rs:578 to 587) re-probes only when a pane opens. The health dot's three words are connected / lost / this window; "reconnecting" needs a backend signal that does not exist and is not claimed.

## 10. Git identity and branch

Branch and dirty count from `s.gitStatus: api.RepoStatus | null` (store.ts:4730), `refreshGit` (6462 to 6466) at startup (App.tsx:498) and on `block://finished` (745). `RepoStatus` (api.ts:200 to 211): `root, branch, head_sha, detached, upstream, ahead, behind, files, dirty, operation_in_progress`. Project tag from `projectName(s.environment?.project_root)` (App.tsx:5702) inside the branch button. The chip renders only when `focusedPaneIsInProject(s)` (App.tsx:2066, 2112).

Git identity (`user.name`/`user.email`) does not reach the UI today: no IPC, no `RepoStatus` field; the only Rust hits are test fixtures (`crates/git-service/src/lib.rs:807 to 808`). New plumbing: a `git_identity` command reading `git config --get user.name` and `user.email` in the project root.

## 11. Tokens and cost

No TS `CostSnapshot` type and no cost field on `ThreadView` (store.ts:2610 to 2685); `railCost(thread)` (App.tsx:3797 to 3844) walks `thread.events` backwards for `cost.updated` and reads `input_tokens/output_tokens/cache_read_tokens/cache_write_tokens` and `total_cost_usd` by hand. Rust `CostSnapshot` (`crates/tervin-core/src/events.rs:218 to 239`): `input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_cost_usd, context_window, context_used, model`, all `Option`. `thread.completed`'s copy is deliberately not read (3787 to 3791). `thread://event` handling: App.tsx:567 to 577, `appendThreadEvent`. A sparkline needs a rolling series appended on each `cost.updated` (per Thread and aggregate), not a rescan per render.

## 12. Notifications

Desktop: `pub mod notify` in `crates/tervin-app/src/macos.rs:1357+`, `UNUserNotificationCenter` directly (reason in `crates/tervin-app/Cargo.toml:98 to 104`). `NotificationPrefs { long_command, approval, thread_end }`; `Authorisation { NotAsked, Granted, Refused, Unknown }`; gates `should_notify_approval`, `should_notify_thread_end`, `should_notify_long_command` (`LONG_COMMAND_MS` 30s, window unfocused); `Notification { title, body, category, group, id }`. Call sites: `commands.rs:1078 to 1094`, `1132 to 1136`, `state.rs:2655 to 2657`. The webview has no route to the decision. `OSC 777` reaches the notice rail (App.tsx:690 to 697). Prefs UI: `MacosSection` (SettingsPanel.tsx:5441, helpers 5493 to 5507) under the About page; TS `api.ts:1478 to 1484`, `1637`.

In-app notification list: none. The bell's list is new state (a `notifications` table is in spec 8.3) and new UI.
