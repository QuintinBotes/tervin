# Spec 051: what the other terminals do

**Gathered**: 2026-11-15, from each product's own documentation or source, read and not run. No
product here was launched. A default chord read from source is what the source binds, not a chord
anyone pressed. "Absent" means the item is missing from the product's complete list of actions or
menu items, which is a reading of that list and not a statement by the vendor. "Unconfirmed"
means no primary source answered it.

Several sources were spot-checked a second time by reading the saved copy directly: iTerm2's
`MainMenu.xib` (Select Pane ⌥⌘arrows, Move Divider ⌃⌘arrows, Select Next and Previous Tab ⇧⌘]
and ⇧⌘[, New Tab ⌘T), Ghostty's `Config.zig` (macOS `new_tab` ⌘T, `next_tab` ⇧⌘], `previous_tab`
⇧⌘[, `goto_split` and `resize_split` defaults) and kitty's configuration reference
(`shift+cmd+]` `next_tab`, `shift+cmd+[` `previous_tab`).

## iTerm2

| Item | What the source says | Source |
|---|---|---|
| Split model | A tree of splitters (`Splitter.children`); any pane splits either way; no ratio on an interactive split or `async_split_pane`; a Workgroup can set "the fraction of the parent the split occupies" | https://iterm2.com/python-api/session.html ; https://iterm2.com/documentation-one-page.html (Workgroups) |
| New pane's directory | Profiles > General > Initial Directory; the Advanced dialog sets window, tab and pane separately, each with "Reuse previous session's directory". Learned from shell integration (`OSC 1337;CurrentDir`, `OSC 7`). The shipped default is unconfirmed | https://iterm2.com/documentation-preferences-profiles-general.html ; https://github.com/gnachman/iTerm2/blob/master/sources/Settings/AdvancedWorkingDirectoryWindowController.m |
| Chords | ⌘D split side by side, ⇧⌘D top and bottom, ⌘W close, ⌥⌘W close all panes in tab, ⌥⌘arrows focus by direction, ⌘[ ⌘] previous and next, ⌃⌘arrows Move Divider, ⇧⌘↩ Maximize Active Pane, ⌘T New Tab, ⇧⌘] ⇧⌘[ next and previous tab. "Arrange Split Panes Evenly" has no default chord | https://github.com/gnachman/iTerm2/blob/master/sources/MainMenu/Base.lproj/MainMenu.xib |
| Zoom | Maximize Active Pane toggles; the tab gets a dotted outline while a pane is maximized | https://iterm2.com/documentation-menu-items.html |
| Swap, move, break out, join | Bindable "Swap with Split Pane Above/Below/Left/Right" and "Swap with Next/Previous Pane"; "Move Session to Split Pane" (then click the target); Move Session to Window, Tab, Split Pane or Floating Pane. Floating panes are in source and nightlies; a stable release is unconfirmed | https://iterm2.com/documentation-one-page.html ; MainMenu.xib |
| Presets | No layout algorithms. Arrangements and Workgroups (a main session with Peers that share one pane); one built-in Workgroup is "Coding Agent + Diff" | https://iterm2.com/documentation-one-page.html (Workgroups) |
| Save and restore | Save Window Arrangement keeps windows, tabs and splits, optionally with contents. Session Restoration keeps contents and scrollback; jobs in long-lived servers survive a crash or an upgrade, not ⌘Q or a reboot | https://iterm2.com/documentation-menu-items.html ; https://iterm2.com/documentation-restoration.html |
| Broadcast | All panes in all tabs ⇧⌘I, all panes in the current tab ⌥⌘I, toggle this session ⌃⌥⌘I; an optional red stripe marks receiving panes | https://iterm2.com/documentation-menu-items.html |
| Drag | Lock Layout prevents "close or drag panes, or move panes and tabs to other windows", so panes drag; the exact gesture is unconfirmed | https://iterm2.com/documentation-one-page.html |
| Titles | "Show per-pane title bar with split panes", built from Session Name, Job, PWD and others | https://iterm2.com/documentation-preferences-appearance.html |
| Mouse resize | Drag the dividing line | https://iterm2.com/documentation-menu-items.html |
| Quick terminal | A hotkey window per profile, no default hotkey | https://iterm2.com/documentation-hotkey.html |
| For agents | Session Status (`OSC 21337;status=…;indicator=…`, the `it2` CLI or a trigger) as a tab subtitle and dot; a toolbelt list sorted waiting, working, idle; a Cockpit window; a Claude Code integration that installs hooks and a Workgroup with Chat, Diff and Code Review peers; OSC 9 and 9;4 | https://iterm2.com/documentation-one-page.html |
| Scripting | Python API (`async_split_pane`, `async_send_text`, `Tab.async_update_layout`), `it2`, AppleScript (deprecated) | https://iterm2.com/python-api/session.html |

## Ghostty

| Item | What the source says | Source |
|---|---|---|
| Split model | An immutable binary `SplitTree`, so layout changes can be undone; `new_split` right, down, left, up or auto; no ratio; `resize_split` in pixels | https://github.com/ghostty-org/ghostty/blob/main/src/datastruct/split_tree.zig ; https://ghostty.org/docs/config/keybind/reference |
| New pane's directory | `window-inherit-working-directory`, `tab-inherit-working-directory` and `split-inherit-working-directory` all default to true; the directory comes from shell integration's OSC 7 | https://github.com/ghostty-org/ghostty/blob/main/src/config/Config.zig ; https://ghostty.org/docs/config/reference |
| Chords (macOS) | ⌘D split right, ⇧⌘D down, ⌘W close (⌘Z undoes it), ⌥⌘arrows focus, ⌘[ ⌘] previous and next, ⌃⌘arrows resize 10px, ⇧⌘↩ zoom, ⌃⌘= equalise, ⌘T new tab, ⇧⌘] ⇧⌘[ next and previous tab, ⌃⇥ next tab | Config.zig (above) |
| Zoom | `toggle_split_zoom`; `split-preserve-zoom = navigation` keeps the zoom while moving between splits. Whether a zoom is marked on screen is unconfirmed | https://ghostty.org/docs/config/reference |
| Swap, move, break out | No keyboard swap, rotate or move action. On macOS since 1.3 a split drags by a grab handle near its top, into another position, a new tab, or out of the window, and the drop can be undone | https://ghostty.org/docs/install/release-notes/1-3-0 |
| Presets | Absent | Config.zig |
| Save and restore | `window-save-state` (macOS) restores position, size, tabs and splits; the directory needs shell integration; scrollback and running commands unconfirmed | https://ghostty.org/docs/config/reference |
| Broadcast | Absent; AppleScript `input text` per terminal is the workaround | https://ghostty.org/docs/features/applescript |
| Titles | No per-split title bar documented (unconfirmed); `prompt_surface_title` renames one; unfocused splits dim | https://ghostty.org/docs/config/keybind/reference |
| Mouse resize | Drag the divider | https://github.com/ghostty-org/ghostty/blob/main/macos/Sources/Features/Splits/SplitView.swift |
| Quick terminal | `toggle_quick_terminal`, no default chord | https://ghostty.org/docs/config/reference |
| For agents | `bell-features` can draw a border around the alerted split; `notify-on-command-finish` (needs OSC 133); OSC 9, 777 and 9;4; read-only splits | https://ghostty.org/docs/config/reference ; https://ghostty.org/docs/install/release-notes/1-3-0 |
| Scripting | AppleScript since 1.3: `split t direction right with configuration cfg`, where the configuration sets directory, command, input and environment | https://ghostty.org/docs/features/applescript |

## WezTerm

| Item | What the source says | Source |
|---|---|---|
| Split model | A binary tree in the mux; the new pane goes up, down, left or right; size in cells, percent or a fraction; `top_level` splits the whole tab | https://github.com/wezterm/wezterm/blob/main/mux/src/tab.rs ; https://wezterm.org/config/lua/keyassignment/SplitPane.html |
| New pane's directory | A spawn's own cwd, then OSC 7 from the same domain, then the process-group leader's cwd, then `default_cwd`, then home | https://wezterm.org/config/lua/config/default_cwd.html |
| Chords | ⌃⇧⌥% and ⌃⇧⌥" split, ⌃⇧arrows focus, ⌃⇧⌥arrows resize, ⌃⇧Z zoom; close pane and next or previous are actions with no default; no equalise action | https://wezterm.org/config/default-keys.html |
| Zoom | `TogglePaneZoomState`, `unzoom_on_switch_pane` | https://wezterm.org/config/lua/keyassignment/TogglePaneZoomState.html |
| Swap, rotate, move | `RotatePanes`; `PaneSelect` labels each pane with a letter for swap, move to new tab or window; `pane:move_to_new_tab()`; `wezterm cli split-pane --move-pane-id` joins a pane into a split | https://wezterm.org/config/lua/keyassignment/RotatePanes.html ; https://wezterm.org/config/lua/keyassignment/PaneSelect.html ; https://wezterm.org/cli/cli/split-pane.html |
| Presets | Absent | default-keys (above) |
| Save and restore | No built-in save; a unix-domain mux server keeps panes and processes across GUI restarts; `gui-startup` builds a layout in Lua | https://wezterm.org/multiplexing.html ; https://wezterm.org/recipes/workspaces.html |
| Broadcast | Absent from the KeyAssignment list | https://wezterm.org/config/lua/keyassignment/index.html |
| Drag | None found (unconfirmed) | |
| Titles | No per-pane title bar | |
| Mouse resize | `drag_split` | https://github.com/wezterm/wezterm/blob/main/wezterm-gui/src/termwindow/mouseevent.rs |
| Quick terminal | Absent | |
| For agents | A `bell` event naming the pane; `notification_handling` can suppress the focused pane's; `pane:has_unseen_output()` | https://wezterm.org/config/lua/window-events/bell.html ; https://wezterm.org/config/lua/config/notification_handling.html |
| Scripting | `wezterm.mux`, `pane:split{…}`, `MuxTab:rotate_clockwise`, `wezterm cli` | https://wezterm.org/config/lua/pane/split.html |

## kitty (0.50)

| Item | What the source says | Source |
|---|---|---|
| Split model | Named layouts; the Splits layout is a binary tree with a bias; `launch --location=vsplit|hsplit|split`; ratio by `--bias` | https://sw.kovidgoyal.net/kitty/layouts/ ; https://sw.kovidgoyal.net/kitty/launch/ |
| New pane's directory | A plain new window does not inherit; `--cwd=current` (or `new_window_with_cwd`) does, with `current`, `oldest`, `root` or `last_reported` | https://sw.kovidgoyal.net/kitty/launch/ |
| Chords (macOS) | ⌘↩ new window; ⇧⌘D close; ⌃⇧] ⌃⇧[ next and previous; ⌘1 to ⌘9 by number; ⌘R resize mode; directional focus, zoom and equalise are example mappings only; ⇧⌘] ⇧⌘[ next and previous tab | https://sw.kovidgoyal.net/kitty/conf/ |
| Zoom | `toggle_layout stack` | https://sw.kovidgoyal.net/kitty/layouts/ |
| Swap, move, break out, join | `move_window_forward/backward`, `swap_with_window`, `move_window <direction>`, `layout_action rotate`, `detach_window` to a new or another tab | https://sw.kovidgoyal.net/kitty/overview/ |
| Presets | stack, tall, fat, grid, splits, horizontal, vertical; `next_layout` ⌃⇧L | https://sw.kovidgoyal.net/kitty/layouts/ |
| Save and restore | Session files hold layout, directories and programs; `restore_session_after_logout` restores scrollback and deliberately does not restart non-shell programs, which "could have been run for their effects, like rm" | https://sw.kovidgoyal.net/kitty/sessions/ |
| Broadcast | The `broadcast` kitten, all windows by default or `--match-tab state:focused`; no default chord | https://sw.kovidgoyal.net/kitty/kittens/broadcast/ |
| Drag | Since 0.47: drag windows to rearrange, to another tab or OS window, or out | https://sw.kovidgoyal.net/kitty/changelog/ |
| Titles | `window_title_bar`, shown from `window_title_bar_min_windows` (default 0, never) | https://sw.kovidgoyal.net/kitty/conf/ |
| Mouse resize | Yes; a drag resizes a layout slot | https://sw.kovidgoyal.net/kitty/conf/ |
| Quick terminal | The `quick-access-terminal` kitten | https://sw.kovidgoyal.net/kitty/kittens/quick-access-terminal/ |
| For agents | `bell_border_color`, `bell_on_tab`, `notify_on_cmd_finish`, OSC 9;4; `kitten @ ls` reports each window's cwd and command line | https://sw.kovidgoyal.net/kitty/conf/ ; https://sw.kovidgoyal.net/kitty/remote-control/ |
| Scripting | Remote control: `kitten @ launch --location=vsplit --cwd=…`, `goto-layout`, `resize-window`, `send-text` | https://sw.kovidgoyal.net/kitty/remote-control/ |

## Warp

| Item | What the source says | Source |
|---|---|---|
| Split model | A pane tree; any pane, any direction by right-click, right and down by keyboard; "All children within a split are equally sized. There are no flex or proportion values" | https://docs.warp.dev/terminal/windows/split-panes/ ; https://docs.warp.dev/terminal/windows/tab-configs/ |
| New pane's directory | A setting: Home (the default), Previous session's directory, Custom, or Advanced per window, tab and pane | https://docs.warp.dev/terminal/more-features/working-directory/ |
| Chords | ⌘D right, ⇧⌘D down, ⌘W close, ⌥⌘arrows focus, ⌘[ ⌘] previous and next, ⌃⌘arrows resize, ⇧⌘↩ maximize; no equalise | https://docs.warp.dev/getting-started/keyboard-shortcuts/ |
| Swap, move, break out | Drag a pane's header within the tab, onto the tab bar to join another tab, or out to make a tab; no keyboard swap or rotate | https://docs.warp.dev/terminal/windows/split-panes/ |
| Presets | None; Tab Configs (TOML) whose panes can be `terminal`, `agent` or `cloud`, with prompted parameters and `{{autogenerated_branch_name}}` for worktrees; Launch Configurations (YAML) still work | https://docs.warp.dev/terminal/windows/tab-configs/ ; https://docs.warp.dev/terminal/sessions/launch-configurations/ |
| Save and restore | On by default: windows, tabs, panes and recent Blocks in a local SQLite file; running processes unconfirmed | https://docs.warp.dev/terminal/sessions/session-restoration/ |
| Broadcast | Synchronized Inputs, all panes of all tabs or of this tab (⌥⌘I), syncing the whole command line rather than keystrokes | https://docs.warp.dev/terminal/entry/synchronized-inputs/ |
| Titles | Each pane has a header (its contents unconfirmed); vertical tabs give one row per pane | https://docs.warp.dev/terminal/windows/vertical-tabs/ |
| Mouse resize | Unconfirmed | |
| Quick terminal | A dedicated hotkey window, no default key | https://docs.warp.dev/terminal/windows/global-hotkey/ |
| For agents | Agent notifications as Complete, Request and Error, in toasts, a mailbox, per-tab status icons and desktop alerts, for Warp's agent, Claude Code, Codex and OpenCode; per-pane agent badges in vertical tabs | https://docs.warp.dev/agents/capabilities/agent-notifications/ ; https://docs.warp.dev/terminal/windows/vertical-tabs/ |
| Scripting | Tab Configs opened by `warp://tab_config/<name>`; no live control API found (unconfirmed) | https://docs.warp.dev/terminal/windows/tab-configs/ |

## Windows Terminal

Sources: P https://learn.microsoft.com/en-us/windows/terminal/panes ; A https://learn.microsoft.com/en-us/windows/terminal/customize-settings/actions ; CLI https://learn.microsoft.com/en-us/windows/terminal/command-line-arguments ; S https://learn.microsoft.com/en-us/windows/terminal/customize-settings/startup ; T https://learn.microsoft.com/en-us/windows/terminal/tips-and-tricks ; CWD https://learn.microsoft.com/en-us/windows/terminal/tutorials/new-tab-same-directory ; D https://github.com/microsoft/terminal/blob/main/src/cascadia/TerminalSettingsModel/defaults.json

| Item | What the source says | Source |
|---|---|---|
| Split model | A binary tree (`moveFocus` has `parent` and `child`); `splitPane` up, right, down, left or auto; `size` a fraction, default 0.5 | P, A, CLI |
| New pane's directory | The profile's `startingDirectory`, unless the pane is duplicated and the shell reported its directory with OSC 9;9; Windows cannot reliably read a process's cwd. The default split keys run `Terminal.DuplicatePane*`, which a 2022 tutorial contradicts | CWD, A, D |
| Chords | Alt+Shift++ right, Alt+Shift+- down, Alt+Shift+D auto, Ctrl+Shift+W close, Alt+arrows focus, Ctrl+Alt+Left most recent, Alt+Shift+arrows resize; zoom and in-order focus unbound; no equalise | A, D |
| Swap, move, join | `swapPane` (unbound); `movePane {index}` to a tab, made if absent; `toggleSplitOrientation`; CLI `move-pane`, `swap-pane` | P, A, CLI |
| Presets | None; `startupActions` runs a `wt` command string at launch | S |
| Save and restore | `persistedWindowLayout` saves windows, panes, profiles and a reported cwd; buffer restore since 1.21 (https://github.com/microsoft/terminal/issues/961); layout-only and layout-and-content split in https://github.com/microsoft/terminal/pull/19341, release unconfirmed; processes are not restored | S |
| Broadcast | `toggleBroadcastInput`, every pane in the tab; unbound | A |
| Drag | Not supported; https://github.com/microsoft/terminal/issues/4587 open | |
| Titles | No per-pane header; the tab shows the focused pane's title; https://github.com/microsoft/terminal/issues/4717 open | P |
| Mouse resize | Not supported; https://github.com/microsoft/terminal/issues/992 open | |
| Quick terminal | Quake mode, a `_quake` window; `globalSummon` | T, A |
| For agents | Nothing agent-specific; read-only panes and `restartConnection` | A |
| Scripting | `wt split-pane -H/-V -s -D -d`, `move-pane`, `swap-pane`, `-w` for an existing window | CLI |

## tmux (3.8) and tmux-resurrect

Sources: M https://github.com/tmux/tmux/blob/master/tmux.1 ; K https://github.com/tmux/tmux/blob/master/key-bindings.c ; C https://github.com/tmux/tmux/blob/master/CHANGES ; R https://github.com/tmux/tmux/wiki/Recipes ; G https://github.com/tmux/tmux/wiki/Getting-Started ; RS https://github.com/tmux-plugins/tmux-resurrect ; RP https://github.com/tmux-plugins/tmux-resurrect/blob/master/docs/restoring_programs.md ; RC https://github.com/tmux-plugins/tmux-resurrect/blob/master/docs/restoring_pane_contents.md

| Item | What the source says | Source |
|---|---|---|
| Split model | A tiled layout tree; floating panes since 3.7, modal panes in 3.8; `split-window -h/-v`, `-b` for left or above, `-f` full span, `-l` cells or percent | M, C |
| New pane's directory | The man page names the session working directory for new windows; the split default without `-c` is unconfirmed; the recipe for "here" is `split-window -c "#{pane_current_path}"` | M, R |
| Chords (after C-b) | `%` and `"` split, `x` kill, arrows focus, `o` next, `;` last, C-arrows and M-arrows resize, `z` zoom, `E` spread evenly | M, K |
| Swap, rotate, break, join | `{` `}` swap, C-o and M-o rotate, `!` break-pane; `join-pane` and `move-pane` unbound, `m` marks a source | M |
| Presets | M-1 to M-7: even-horizontal, even-vertical, main-horizontal (and mirrored), main-vertical (and mirrored), tiled; Space cycles; `select-layout -o` undoes the last change | M, C |
| Save and restore | The server keeps sessions running after a detach. tmux-resurrect restores sessions, windows, panes, layouts "even when zoomed", cwd and the active pane; programs only from a short default list (`vi vim nvim emacs man less more tail top htop irssi weechat mutt`), with `:all:` called "dangerous!"; scrollback opt-in; no documented confirmation before a listed program reruns | G, RS, RP, RC |
| Broadcast | `synchronize-panes`, a window option each pane can opt into, so a subset can be synchronised; unbound | M |
| Drag | No default for tiled panes; in 3.8 M-drag moves a floating pane | K, C |
| Titles | `pane-border-status` off, top or bottom; `pane-border-format`; `select-pane -T` | M |
| Mouse resize | `MouseDrag1Border` with `mouse` on; the option's default is a build-time constant | K |
| Quick terminal | None | |
| For agents | `monitor-activity`, `monitor-bell`, `monitor-silence`; hooks including, in 3.8, `pane-command-started` and `pane-command-finished` on OSC 133 | M, C |
| Scripting | Every action is a command: `split-window -h -c DIR -l 30% 'cmd'`, `select-layout`, `send-keys`, `set-hook` | M |

## Zellij (0.46)

Sources: K https://github.com/zellij-org/zellij/blob/v0.46.0/zellij-utils/assets/keybinds/default.kdl ; A https://zellij.dev/documentation/keybindings-possible-actions.html ; L https://zellij.dev/documentation/creating-a-layout.html ; SW https://zellij.dev/documentation/swap-layouts.html ; SR https://zellij.dev/documentation/session-resurrection.html ; CLI https://zellij.dev/documentation/cli-actions.html ; O https://zellij.dev/documentation/options.html ; SI https://zellij.dev/documentation/shell-integration.html ; IN https://zellij.dev/documentation/inbox-integrations.html ; MS https://zellij.dev/news/web-client-multiple-pane-actions/ ; CH https://github.com/zellij-org/zellij/blob/main/CHANGELOG.md

| Item | What the source says | Source |
|---|---|---|
| Split model | Tiled panes nested by direction, stacked panes, floating panes; `NewPane` with no direction takes the largest space; default keys split right or down | L, A, K |
| New pane's directory | The directory a shell reports by OSC 7, 633, 1337 or 9;9; "new panes opened from it start there"; remote paths ignored | SI, O |
| Chords | Ctrl p then `r` right, `d` down, `x` close, `f` fullscreen, `p` next; Alt+arrows focus; Ctrl n then hjkl resize, or Alt =/-; no equalise in the preset | K |
| Swap, move, break, join | Move mode (Ctrl h); `BreakPane` to a new tab; multi-select (Alt p) breaks the selection out to a new or existing tab | K, A, MS |
| Presets | KDL layout files with templates and command panes; swap layouts chosen by pane count, cycled by Alt [ and Alt ] | L, SW |
| Save and restore | Layout and each pane's command saved every 60s; on resurrection each command waits behind "Press ENTER to run…" unless `--force-run-commands`; contents opt-in; the reported cwd kept | SR, SI |
| Broadcast | `ToggleActiveSyncTab`, every pane of the tab | A, K |
| Drag | Not found (unconfirmed) | |
| Titles | Pane frames with titles, on by default | O |
| Mouse resize | Since 0.44 | CH |
| Quick terminal | None documented | |
| For agents | The Inbox lists what needs you across sessions; reads OSC 7501 (`state`, `kind`, `progress`, `msg`) and falls back to OSC 9, 777, 99, the bell and OSC 133; `GoToNextAttention`, `MutePane`, `WatchPane` | IN, A |
| Scripting | `zellij action new-pane --cwd -d -f -s …`, `list-panes`, `write-chars`, `dump-layout` | CLI |

## cmux (0.65.2)

Sources: R https://github.com/manaflow-ai/cmux ; K https://cmux.com/docs/keyboard-shortcuts ; API https://cmux.com/docs/api ; CFG https://cmux.com/docs/configuration ; CON https://cmux.com/docs/concepts ; N https://cmux.com/docs/notifications ; CH https://github.com/manaflow-ai/cmux/blob/main/CHANGELOG.md ; SI https://github.com/manaflow-ai/cmux/blob/main/docs/shell-integration.md. `https://cmux.dev` redirects to `https://cmux.com/`. Several of its documentation pages came back truncated, so some "unconfirmed" items may be answered in the parts not read.

| Item | What the source says | Source |
|---|---|---|
| Split model | Window, Workspace, Pane, Surface, Panel; a pane holds several surfaces as tabs; `cmux new-split left|right|up|down`; ⌃⌘N auto layout; ⌃⌘T "Tidy panes into a grid"; ⌃⌘C an experimental freeform canvas; ratio not documented; whether splits are a tree unconfirmed | CON, API, K, CH |
| New pane's directory | Inherited: shell integration reports the directory, and "New terminals honor Ghostty's inherit-working-directory keys" (0.65.1) | SI, CH |
| Chords | ⌘D right, ⌘⇧D down, ⌥⌘arrows focus, ⌃⌘1-9 pane N, ⌃⇧HJKL resize, ⌘⇧↩ zoom, ⌃⌘⇧= equalise; ⌘W closes a surface | K |
| Swap, move, join | ⌥⌘⇧arrows move a surface to the neighbouring pane; "Swap With Session…" by click; dragging a workspace onto a pane merges its tabs | K, CH |
| Presets | None named; auto layout, tidy into a grid, equalise, `app.equalizeSplitsOnCreate` | K, CFG |
| Save and restore | Layout, directories, scrollback (best effort) and browser state restored; live processes not (`cmux local-tmux` keeps them); a resume command runs automatically only when trusted; secret-looking environment keys dropped; an imported session file runs nothing automatically | R |
| Broadcast | Not found (unconfirmed) | API |
| Drag | Drag a tab onto a pane edge to split, with a drop-zone overlay | CH |
| Titles | Each pane draws its own tab bar; ⌘⇧H flashes the focused pane | CFG, K |
| Mouse resize | Drag the divider | CH |
| Quick terminal | Not found (unconfirmed) | |
| For agents | A blue ring on the pane that needs you, its workspace lit in the sidebar, a notifications panel, ⌘⇧U to the latest unread; OSC 9, 99, 777 and `cmux notify`; the sidebar shows branch, PR, cwd, ports and the latest notification; OSC 7501 status; a scriptable in-app browser; `cmux claude-teams` opens Claude Code teammates as splits through a tmux-compatible shim | R, N, CH |
| Scripting | A CLI and a Unix socket of JSON requests (`surface.split`, `workspace.create`); `cmux new-split down --command "npm run dev"`; the socket accepts only processes cmux started, by default | API, CON |

## Tab chords, checked separately

Because spec.md's Q1 rests on them: ⇧⌘] and ⇧⌘[ select the next and previous tab in iTerm2
(`MainMenu.xib`, Select Next Tab), Ghostty (`Config.zig`, macOS block), kitty on macOS
(configuration reference), WezTerm (`ActivateTabRelative`,
https://wezterm.org/config/default-keys.html) and Warp (`workspace:activate_next_tab`,
https://docs.warp.dev/getting-started/keyboard-shortcuts/). ⌘T opens a tab in iTerm2, Ghostty and
Warp. Warp moves a tab with ⌃⇧← and ⌃⇧→.
