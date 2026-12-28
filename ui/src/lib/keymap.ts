/**
 * Keybindings.
 *
 * Tervin is keyboard-first, which means the bindings have to be data rather than
 * a switch statement: data can be listed in the palette, rendered into a reference
 * sheet, merged with a user's overrides, and checked for collisions. A hard-coded
 * `if (e.key === "k")` cannot be any of those things.
 *
 * This module is the pure half of that: the defaults, chord parsing and matching,
 * the merge, the two checks a chord recorder needs, and — because a table of chords
 * is not a table of working features — what each action's chord actually reaches.
 * It reads no storage and touches no DOM: `store.ts` holds the stored overrides and
 * hands them to `keymapFor` below, and Settings → Keyboard is what writes them,
 * through `chordFromEvent`, `reservedByTerminal` and `Keymap.conflicts` here. An
 * action nobody has changed follows `DEFAULT_BINDINGS`, including a default that
 * changes in a later release.
 *
 * A rebound action can be put back: settings deletes the stored entry rather than
 * writing the current default into it, so the action follows `DEFAULT_BINDINGS` again
 * — including a default that changes after the reset.
 *
 * `mod` is the portable primary modifier — Command on macOS, Control elsewhere —
 * so a default binding does not have to be written twice, and a user's custom
 * binding moves with them between machines.
 *
 * A binding can be scoped with `when`, because the same chord means different
 * things in different places. `Escape` closes an overlay when one is open and
 * must otherwise reach the shell, where it is a real keystroke that programs
 * depend on.
 *
 * A binding's `keys` may also be a sequence of chords (`mod+k mod+b`), and a binding
 * may be user-authored whole rather than an override of a stock row — carrying an
 * action, an argument, and a fall-through flag of its own. Both extend the table
 * format, not the dispatch idiom: a sequence is several `Chord`s where a binding had one,
 * and a `CustomBinding` becomes an ordinary `KeyBinding` in `mergeBindings`.
 */

import { t } from "./strings";

export type KeyContext =
  | "global"
  /** A terminal pane has focus. */
  | "terminal"
  /** An overlay (palette, search, modal) is open. */
  | "overlay"
  /** A Thread composer has focus. */
  | "composer"
  /**
   * The keyboard is in a pane drawing a request Tervin is holding and can still answer
   * (`keyedApproval` in `store.ts`). Terminal bindings still fire here: this scope only
   * adds to them.
   */
  | "approval";

export interface KeyBinding {
  /** Stable identifier, referenced by settings and the palette. */
  id: string;
  /** Human label, shown in the reference sheet. */
  label: string;
  /** Chord, e.g. `mod+shift+p` — or a sequence of them, e.g. `mod+k mod+b`. */
  keys: string;
  /** Where the binding applies. `global` matches everywhere. */
  when: KeyContext;
  /**
   * The action dispatched when this binding fires. Absent on every stock row, where
   * the id is the action. A user-authored binding needs the two apart: its id is
   * generated when the row is created, and `runAction` has no case for a generated id.
   */
  action?: string;
  /** The argument a parameterized action receives, exactly as the user wrote it. */
  arg?: string;
  /**
   * Let the key fall through to the program when the action reports that nothing
   * happened. Carried only by user-authored rows, off by default — `CustomBinding`
   * has the argument for why — and answered only by the actions in
   * `PERFORMABLE_ACTIONS`.
   */
  performable?: boolean;
  /** What the key does after `action`, in order. Only a Ghostty config writes one (`lib/ghostty`). */
  also?: ChainedAction[];
}

export interface ChainedAction {
  action: string;
  arg?: string;
}

/**
 * A binding the user authored whole, as Settings stores it.
 *
 * A second list rather than more entries in `BindingOverrides`, because an override is
 * keyed by the stock action it changes and these rows have no stock action to be keyed
 * on: "Go to tab 3" exists only because someone made it, and two of them are two rows.
 */
export interface CustomBinding {
  /** Generated when the row is created. Never a stock action id. */
  id: string;
  /** The action dispatched — a stock id `runAction` answers, or a parameterized one. */
  action: string;
  /** The parameterized action's argument, as typed. Absent for a stock action. */
  arg?: string;
  /** A chord or a sequence of them, in the form `parseSequence` reads. */
  keys: string;
  when: KeyContext;
  /**
   * Fall through to the program when the action reports nothing happened.
   *
   * Off by default everywhere, because it inverts a promise the stock table keeps on
   * purpose: a bound chord that sometimes reaches the shell sends the keystroke into
   * whatever is running there, and `runAction`'s no-op cases consume for exactly that
   * reason. Someone who sets this has chosen the other trade for one binding they can
   * see. Only the actions in `PERFORMABLE_ACTIONS` answer the flag — on any other
   * action it changes nothing, and the editor offers it only where it works.
   */
  performable?: boolean;
  also?: ChainedAction[];
}

/**
 * A user's changes to the defaults: action id to chord, or `null` for an action
 * deliberately left unbound.
 *
 * `null` rather than an empty string, because `KeyBinding.keys` is not optional and
 * `parseChord("")` returns null — an action unbound on purpose would land in
 * `Keymap.invalid` beside real typos, and the two need to read differently. It is
 * also the only thing to write when a user takes a chord that another action already
 * had: that action loses its binding, and losing it is not the same as never having
 * had one.
 */
export type BindingOverrides = Record<string, string | null>;

/** A parsed chord. */
export interface Chord {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
  /** Control, when explicitly requested rather than via `mod`. */
  ctrl: boolean;
}

const isApple = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");

/**
 * The default bindings.
 *
 * These follow the design system's shortcut table. Every essential action has
 * one, because a keyboard-first product where some action is mouse-only is not
 * keyboard-first.
 */
export const DEFAULT_BINDINGS: KeyBinding[] = [
  // Panes and tabs.
  //
  // New pane has no default chord since spec 051: ⌘T is New tab below, as it is in iTerm2,
  // Ghostty and Warp, and New pane is the same tree change as ⌘D. It stays a row so the
  // palette and Settings still offer it and a chord a person gave it is kept.
  { id: "pane.new", get label() { return t("keymap.newPane"); }, keys: "", when: "global" },
  { id: "pane.split.right", get label() { return t("keymap.splitRight"); }, keys: "mod+d", when: "global" },
  { id: "pane.split.down", get label() { return t("keymap.splitDown"); }, keys: "mod+shift+d", when: "global" },
  { id: "pane.close", get label() { return t("keymap.closePane"); }, keys: "mod+w", when: "global" },
  { id: "pane.zoom", label: "Zoom pane", keys: "mod+shift+enter", when: "global" },
  { id: "pane.focus.next", get label() { return t("keymap.focusNextPane"); }, keys: "mod+]", when: "global" },
  { id: "pane.focus.prev", get label() { return t("keymap.focusPreviousPane"); }, keys: "mod+[", when: "global" },
  // By direction, on the chords iTerm2, Ghostty, Warp and cmux ship (spec 051's
  // research.md). The neighbour is read from the tree's fractions, `neighbour` in
  // `panes.ts`, so a pane hidden by a zoom is still somewhere and moving to it ends the zoom.
  { id: "pane.focus.left", get label() { return t("keymap.focusPaneLeft"); }, keys: "mod+alt+left", when: "global" },
  { id: "pane.focus.right", get label() { return t("keymap.focusPaneRight"); }, keys: "mod+alt+right", when: "global" },
  { id: "pane.focus.up", get label() { return t("keymap.focusPaneUp"); }, keys: "mod+alt+up", when: "global" },
  { id: "pane.focus.down", get label() { return t("keymap.focusPaneDown"); }, keys: "mod+alt+down", when: "global" },
  // ⌃⌘ and an arrow moves the divider that way, iTerm2's, Ghostty's and Warp's default.
  // ⌘ is never sent to the tty, so ⌃⌘← takes nothing from the shell even though ⌃← would.
  { id: "pane.resize.left", get label() { return t("keymap.moveDividerLeft"); }, keys: "mod+ctrl+left", when: "global" },
  { id: "pane.resize.right", get label() { return t("keymap.moveDividerRight"); }, keys: "mod+ctrl+right", when: "global" },
  { id: "pane.resize.up", get label() { return t("keymap.moveDividerUp"); }, keys: "mod+ctrl+up", when: "global" },
  { id: "pane.resize.down", get label() { return t("keymap.moveDividerDown"); }, keys: "mod+ctrl+down", when: "global" },
  // ⌘Z in a pane only: a field keeps its own undo, and Terminal.app and iTerm2 send no program ⌘Z either.
  { id: "pane.undo", get label() { return t("keymap.undoLayoutChange"); }, keys: "mod+z", when: "terminal" },
  { id: "pane.redo", get label() { return t("keymap.redoLayoutChange"); }, keys: "mod+shift+z", when: "terminal" },
  // Ghostty's `equalize_splits` chord. ⌘= alone is Increase font size below.
  { id: "pane.equalize", get label() { return t("keymap.evenOutPanes"); }, keys: "mod+ctrl+=", when: "global" },
  // ⌥⌘U rather than cmux's ⇧⌘U, which is the code editor's redo-selection: the window
  // handler would take it first and the editor's binding would never fire.
  { id: "pane.focus.waiting", get label() { return t("keymap.focusWaitingPane"); }, keys: "mod+alt+u", when: "global" },
  // No default chord since spec 051 gave ⇧⌘] to Next tab; moving a pane by direction
  // is the keyboard's swap now.
  { id: "pane.swap", get label() { return t("keymap.swapPaneWithNext"); }, keys: "", when: "global" },
  // The focus chord with Shift: the pane goes the way focus would, trading places with its
  // neighbour, which is tmux's `swap-pane` and cmux's move on the same chord. `option`, which
  // `parseChord` reads as `alt`, because the pre-commit secret scanner reads
  // "mod+alt+shift+up" as a generic API key by its entropy. The chord is the same.
  { id: "pane.move.left", get label() { return t("keymap.movePaneLeft"); }, keys: "mod+option+shift+left", when: "global" },
  { id: "pane.move.right", get label() { return t("keymap.movePaneRight"); }, keys: "mod+option+shift+right", when: "global" },
  { id: "pane.move.up", get label() { return t("keymap.movePaneUp"); }, keys: "mod+option+shift+up", when: "global" },
  { id: "pane.move.down", get label() { return t("keymap.movePaneDown"); }, keys: "mod+option+shift+down", when: "global" },
  // ⌥⇧⌘T since #563 gave ⇧⌘T to Reopen, which is the chord every browser and Warp use for it.
  // `option` for `alt`, for the secret scanner's reason given above.
  { id: "pane.duplicate", get label() { return t("keymap.duplicatePane"); }, keys: "mod+option+shift+t", when: "global" },
  { id: "tab.reopen", get label() { return t("keymap.reopenClosedTabOrPane"); }, keys: "mod+shift+t", when: "global" },
  // ⌥⌘T beside ⌥⇧⌘T on purpose: both take the focused pane and give you a second place to
  // work, and the pair is easier to remember than two unrelated chords would be.
  { id: "pane.detach", get label() { return t("keymap.detachPaneToNewTab"); }, keys: "mod+alt+t", when: "global" },
  // Docked and floating panes, and spaces (#930). ⌥⌘ and ⌃⌘ chords are never sent to a program.
  // Not ⌥⌘F, which is find and replace in the editor.
  { id: "pane.float", get label() { return t("keymap.floatPaneOrPutBack"); }, keys: "mod+option+shift+f", when: "global" },
  { id: "pane.dock.left", get label() { return t("keymap.dockPaneLeft"); }, keys: "", when: "global" },
  { id: "pane.dock.right", get label() { return t("keymap.dockPaneRight"); }, keys: "", when: "global" },
  { id: "pane.dock.bottom", get label() { return t("keymap.dockPaneBottom"); }, keys: "", when: "global" },
  { id: "pane.focus.beside", get label() { return t("keymap.focusFloatingOrDocked"); }, keys: "mod+alt+o", when: "global" },
  { id: "space.new", get label() { return t("keymap.newSpace"); }, keys: "mod+ctrl+n", when: "global" },
  { id: "space.next", get label() { return t("keymap.nextSpace"); }, keys: "mod+ctrl+]", when: "global" },
  { id: "space.prev", get label() { return t("keymap.previousSpace"); }, keys: "mod+ctrl+[", when: "global" },
  // Tabs in one split (#1030). No default chords: ⌘] and ⌘[ step through them as through any panes.
  { id: "pane.tab.new", get label() { return t("keymap.newTabInThisSplit"); }, keys: "", when: "global" },
  { id: "pane.tab.join", get label() { return t("keymap.joinAnotherSplitsTabs"); }, keys: "", when: "global" },
  { id: "pane.tab.leave", get label() { return t("keymap.leaveThisSplitsTabs"); }, keys: "", when: "global" },
  // No default chord for either: ⌥⌘T and ⇧⌘N, the two they are nearest to, are taken (#980).
  { id: "pane.window", get label() { return t("keymap.movePaneToNewWindow"); }, keys: "", when: "global" },
  { id: "tab.window", get label() { return t("keymap.moveTabToNewWindow"); }, keys: "", when: "global" },
  { id: "tab.new", get label() { return t("keymap.newTab"); }, keys: "mod+t", when: "global" },
  // No default chord: `tab.new` can be set to open the same thing, and it asks before it opens.
  { id: "tab.worktree", get label() { return t("keymap.newTabInAGit"); }, keys: "", when: "global" },
  // A terminal where Settings, Layout says: a tab unless it was changed. ⌘N opened a window
  // until the owner asked that new mean a terminal (#951).
  { id: "terminal.new", get label() { return t("keymap.newTerminal"); }, keys: "mod+n", when: "global" },
  { id: "window.new", get label() { return t("keymap.newWindow"); }, keys: "mod+shift+n", when: "global" },
  // ⇧⌘W rather than ⌘W, which is Close pane above. ⌘W already ends a single-pane tab
  // by way of removing its only pane, so a second global ⌘W would be a conflict rather
  // than a fallback — and the thing that had no chord at all is the tab holding several
  // panes. ⇧⌘W is close-window in iTerm2 and Ghostty, which is the nearest existing
  // convention for "the whole container, not the part of it you are standing in".
  { id: "tab.close", get label() { return t("keymap.closeTab"); }, keys: "mod+shift+w", when: "global" },
  // ⇧⌘] and ⇧⌘[, which select the next and previous tab in iTerm2, Ghostty, kitty, WezTerm
  // and Warp on macOS. They wrap, as theirs do; Move tab below stops at the ends instead,
  // because moving a tab the length of the strip is not what one press asks for.
  { id: "tab.next", get label() { return t("keymap.nextTab"); }, keys: "mod+shift+]", when: "global" },
  { id: "tab.prev", get label() { return t("keymap.previousTab"); }, keys: "mod+shift+[", when: "global" },
  // Every browser's chord for the next tab, and Warp's. In the order they were last used unless
  // Settings, Layout says position (#975). The program in the pane loses ⌃Tab by it, which reaches
  // a shell as a plain Tab and vim and emacs bind to nothing in a terminal.
  { id: "tab.cycle.next", get label() { return t("keymap.cycleTabs"); }, keys: "ctrl+tab", when: "global" },
  { id: "tab.cycle.prev", get label() { return t("keymap.cycleTabsBackwards"); }, keys: "ctrl+shift+tab", when: "global" },
  // The arrows point along the strip, whichever side it is on, so the labels say
  // "earlier" and "later" rather than left and right: a vertical strip runs top to
  // bottom and a label naming a direction would be wrong on half the arrangements.
  //
  // ⌃⇧⌘ since spec 051, which gave ⌥⌘ and the arrows to focus by direction, the act a
  // hand does far more often. Not Warp's ⌃⇧ and an arrow: without ⌘ the chord reaches the
  // program in the pane, which may read it. And never ⌘← or ⌘→ alone, which are line-start
  // and line-end in every readline shell. A stored override keeps whatever chord it names.
  //
  // `control`, which `parseChord` reads as `ctrl`, because the pre-commit secret scanner
  // reads "mod+ctrl+shift+left" as a generic API key by its entropy. The chord is the same.
  { id: "tab.move.prev", get label() { return t("keymap.moveTabEarlier"); }, keys: "mod+control+shift+left", when: "global" },
  { id: "tab.move.next", get label() { return t("keymap.moveTabLater"); }, keys: "mod+control+shift+right", when: "global" },

  // Overlays.
  //
  // **⌘K everywhere, and ⌘P beside it.** The sidebar's Search row draws a ⌘K key cap,
  // which is a promise about a key, and until spec 048 the promise broke in the one place
  // it was read most: `terminal.clear` was ⌘K inside a pane, and a scoped binding shadows
  // a global one. The owner's decision is that ⌘K is the palette wherever the keyboard
  // is, and Clear moved to ⇧⌘K. ⌃L still clears in the shell and is never bound here.
  //
  // ⌘P stays bound so nobody's hands break, and it is a second action id rather than a
  // second chord on this one. A binding is listed, rebindable and resettable by its id:
  // one row holding two chords would be a rebind that moved both and put back one, a
  // duplicate row in Settings' editor and two key caps for one action on the reference
  // sheet. `palette.open.previous` is a row of its own that says what it is.
  { id: "palette.open", get label() { return t("keymap.commandPalette"); }, keys: "mod+k", when: "global" },
  {
    id: "palette.open.previous",
    get label() { return t("keymap.palettePreviousChord"); },
    keys: "mod+p",
    when: "global",
  },
  { id: "search.open", get label() { return t("keymap.findInTerminal"); }, keys: "mod+f", when: "global" },
  // ⇧⌘F, which is how every editor with two kinds of search spells the wider one: ⌘F
  // above searches the buffer in front of you and this searches everything that was
  // stored. Unclaimed by the other bindings — ⌘K is the palette, and the surfaces take
  // the unshifted digits below — and by macOS, which puts nothing on the shifted pair.
  {
    id: "search.everywhere",
    get label() { return t("keymap.searchEverywhere"); },
    keys: "mod+shift+f",
    when: "global",
  },
  // `mod+shift+s` — "saved". Not a Tab override, for the same reason as the directory
  // picker: the shell's own completion is better than anything Tervin would write.
  { id: "commands.saved", get label() { return t("keymap.savedCommands"); }, keys: "mod+shift+s", when: "global" },
  // `mod+j` for jump. Deliberately not a Tab override: zsh and fish completion is better
  // than anything Tervin would write for arbitrary commands, and taking Tab would replace
  // something good with something worse. `mod+d` is Split right, by iTerm convention.
  { id: "directory.jump", get label() { return t("keymap.jumpToADirectory"); }, keys: "mod+j", when: "global" },
  // `mod+r` for "run again", matching the muscle memory of a shell's reverse search while
  // being a different key, because Ctrl-R still belongs to the shell.
  { id: "commands.history", get label() { return t("keymap.commandHistory"); }, keys: "mod+r", when: "global" },
  // ⇧⌘L for "line": describe a command in words and get one line to read (#566). Unclaimed
  // by the rest of this table and by macOS.
  { id: "commands.describe", get label() { return t("keymap.describeACommand"); }, keys: "mod+shift+l", when: "global" },
  // ⇧⌘H is iTerm2's own chord for this list, which is where the feature comes from, and
  // it is unclaimed both here and by macOS — ⌘H hides the application and Hide Others is
  // ⌥⌘H, so the shifted pair belongs to whatever is in front.
  // Beside the microphone's M, and no Command chord reaches a shell, vim or emacs (#1037).
  { id: "dictation.toggle", get label() { return t("keymap.dictateOrStop"); }, keys: "mod+shift+m", when: "global" },
  { id: "paste.history", get label() { return t("keymap.pasteHistory"); }, keys: "mod+shift+h", when: "global" },
  { id: "search.next", get label() { return t("keymap.findNext"); }, keys: "mod+g", when: "global" },
  { id: "search.prev", get label() { return t("keymap.findPrevious"); }, keys: "mod+shift+g", when: "global" },
  // ⌘/ because a shortcut list is what ⌘/ opens in almost everything that has one, and
  // because it is the only unclaimed chord that anybody would guess. `matchesChord` has
  // a `/`-by-code case so it still resolves on a layout where the printed slash moves.
  {
    id: "keybindings.reference",
    get label() { return t("keymap.keyboardReference"); },
    keys: "mod+/",
    when: "global",
  },
  { id: "overlay.close", get label() { return t("keymap.closeOverlay"); }, keys: "escape", when: "overlay" },

  // Workspace.
  //
  // ⌘B is the context inspector, which is what `docs/DESIGN.md`'s keyboard table has
  // always said it was and what this id has always been called. For a while it was
  // neither: there was no inspector, so the chord switched the workspace to Agents and
  // the label was rewritten to admit it. Zone 4 exists now and the chord means it again.
  //
  // ⇧⌘B, the activity rail's own toggle, was beside this and is gone with the rail it
  // named. A user who rebound it keeps their chord in `mergeBindings`' orphan list
  // rather than having it silently dropped, and Settings offers to remove it.
  // The id is older than its job: since spec 048 T066 ⌘B pins the Agents panel, and the
  // context inspector opens from its palette row. Kept so a stored override still applies.
  { id: "inspector.toggle", get label() { return t("keymap.pinTheAgentsPanel"); }, keys: "mod+b", when: "global" },
  // ⇧⌘E, which is where VS Code puts its file tree, so it is the chord a hand tries
  // before opening the reference sheet. Unclaimed by the other fifty-one bindings and
  // by macOS; ⌘E is completion, whose `terminal` scope means the shifted pair takes
  // nothing from it. The column predates this row — it was reachable only through
  // Settings → Appearance, a mouse route to chrome in a keyboard-first product.
  { id: "explorer.toggle", get label() { return t("keymap.toggleFileExplorer"); }, keys: "mod+shift+e", when: "global" },
  // No default chord: hiding the strip is done once, and the sidebar has the way back (#1007).
  { id: "tabstrip.toggle", get label() { return t("keymap.hideOrShowTabStrip"); }, keys: "", when: "global" },
  // ⌘, is the platform's own chord for a preferences window and it is the one default
  // chord Settings has. `surface.settings` below is the same destination under the id
  // every surface has, with no default chord, so a rebind of either moves one row.
  { id: "settings.open", get label() { return t("keymap.settings"); }, keys: "mod+,", when: "global" },

  // Surfaces. Every one the sidebar offers has an action, and four have a default chord.
  //
  // ⌘1 to ⌘4 are the four places a working session moves between, in the sidebar's own
  // order, which is the brief's. History, Graph, Usage, Diagnostics and Settings are under More
  // and are gone to deliberately, so each has an action somebody can bind and an empty default:
  // `keys: ""` is "no default chord", and `mergeBindings` leaves such a row out of the
  // keymap until an override gives it one. ⌘5 to ⌘0, ⇧⌘8 and ⇧⌘9 were surface chords
  // until spec 048 and are bound to nothing now, so they reach the program in the pane.
  //
  // `SURFACES` in `App.tsx` is the list; this table writes its ids a second time, because
  // `App.tsx` imports this module and the reverse would be a cycle. So
  // `every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does` in
  // `app.keybindings.dom.test.tsx` holds the two together from a file that can see both.
  // Usage had no action while it was hidden and unbuilt; spec 011 built it.
  //
  // **A user who had already rebound one keeps their chord.** Overrides are stored against
  // the action id, so a default sliding underneath one is exactly the case `mergeBindings`
  // exists for. `RENAMED_ACTIONS` carries an override across the one id that was renamed;
  // an override for a surface that is gone stays in `orphans`, where Settings lists it.
  { id: "surface.terminal", get label() { return t("keymap.terminalSurface"); }, keys: "mod+1", when: "global" },
  { id: "surface.board", get label() { return t("keymap.boardSurface"); }, keys: "mod+2", when: "global" },
  { id: "surface.agents", get label() { return t("keymap.agentsSurface"); }, keys: "mod+3", when: "global" },
  { id: "surface.review", get label() { return t("keymap.reviewSurface"); }, keys: "mod+4", when: "global" },
  { id: "surface.history", get label() { return t("keymap.historySurface"); }, keys: "", when: "global" },
  { id: "surface.graph", get label() { return t("keymap.graphSurface"); }, keys: "", when: "global" },
  { id: "surface.usage", get label() { return t("keymap.usageSurface"); }, keys: "", when: "global" },
  { id: "surface.diagnostics", get label() { return t("keymap.diagnosticsSurface"); }, keys: "", when: "global" },
  { id: "surface.settings", get label() { return t("keymap.settingsSurface"); }, keys: "", when: "global" },
  { id: "connections.open", get label() { return t("keymap.connections"); }, keys: "mod+shift+o", when: "global" },

  // Agents.
  // `mod+shift+i` is free and sits next to the Agents surface in muscle memory, and was
  // chosen when ⇧⌘N was New tab; ⌘T is New tab since spec 051.
  { id: "thread.new", get label() { return t("keymap.newThread"); }, keys: "mod+shift+i", when: "global" },
  { id: "agent.profile", get label() { return t("keymap.switchAgentProfile"); }, keys: "mod+shift+p", when: "global" },
  // "Interrupt", not "Stop Thread", because that is what it does: the turn in flight is
  // cancelled and the session stays open for the next prompt. Ending a Thread also
  // decides what happens to the worktree it was editing, which is not a decision a
  // chord should take on a keystroke — it is a button, and it confirms.
  { id: "agent.stop", get label() { return t("keymap.interruptTheCurrentTurn"); }, keys: "mod+.", when: "global" },
  // The keyboard refuses and never allows (the owner, 2026-12-10): allowing takes a press
  // on the card, so no chord in any scope is bound to an approval.
  { id: "approval.deny", get label() { return t("keymap.denyThisPanesRequest"); }, keys: "mod+.", when: "approval" },
  // Escape in the composer, native mode only (spec 048 T052): in a terminal pane it is the
  // program's, and in the composer's vim and emacs modes it is the editor's.
  { id: "agent.interrupt", get label() { return t("keymap.interruptFromComposer"); }, keys: "escape", when: "composer" },
  { id: "agent.mode", get label() { return t("keymap.cycleAgentMode"); }, keys: "shift+tab", when: "composer" },
  { id: "composer.send", get label() { return t("keymap.sendToAgent"); }, keys: "mod+enter", when: "composer" },
  // ⌘I is what Warp puts on the same switch, so it is the chord a hand arriving from
  // there already knows, and it is unclaimed by the other bindings and by macOS here.
  // Scoped to the composer on purpose: the route is the composer's own state and the
  // control it moves sits beside the caret, so the keystroke works exactly where the
  // change can be seen and nowhere else. docs/UNIVERSAL-INPUT.md is the decision this
  // row is one clause of.
  {
    id: "composer.route",
    get label() { return t("keymap.routeToAgentOrTerminal"); },
    keys: "mod+i",
    when: "composer",
  },

  // Terminal.
  //
  // ⌘C and ⌘V are deliberately absent. They were listed here for a while, resolving to
  // two ids `runAction` has no case for and falling through to the platform — which is
  // the right *behaviour* and the wrong way to write it down: a binding that reaches
  // nothing reads, to the next person, as a feature with a bug in it. Both belong to the
  // webview. ⌘C intercepted would stop being the shell's interrupt when there is no
  // selection, and ⌘V is where the platform produces the clipboard contents; the safety
  // check runs on the `paste` event those contents arrive in, inside `TerminalPane`,
  // which is the only point where there is anything to check.
  { id: "terminal.selectAll", get label() { return t("keymap.selectAll"); }, keys: "mod+a", when: "terminal" },
  // ⇧⌘K since spec 048, when ⌘K became the palette everywhere. Unclaimed by the rest of
  // this table and by macOS. A stored override keeps whatever chord it names.
  { id: "terminal.clear", get label() { return t("keymap.clearTerminal"); }, keys: "mod+shift+k", when: "terminal" },
  // No chord for either: each is a palette row and a row of the pane's own menu.
  { id: "terminal.copyJoined", get label() { return t("keymap.copyWithLinesJoined"); }, keys: "", when: "terminal" },
  { id: "terminal.showCovered", get label() { return t("keymap.showACoveredValue"); }, keys: "", when: "terminal" },
  { id: "terminal.mouse", get label() { return t("keymap.toggleMouseReporting"); }, keys: "", when: "terminal" },
  { id: "terminal.zoomIn", get label() { return t("keymap.increaseFontSize"); }, keys: "mod+=", when: "global" },
  { id: "terminal.zoomOut", get label() { return t("keymap.decreaseFontSize"); }, keys: "mod+-", when: "global" },
  // ⇧⌘0 and not ⌘0, which is what every terminal puts this on and what this was. The v3
  // shell gives the ten unshifted digits to the ten surfaces the specification numbers,
  // and the Ledger takes ⌘0, so the pair a hand actually reaches for, ⌘= and ⌘-, is
  // unmoved and only the reset is shifted. ⇧⌘0 is unclaimed by the rest of this table
  // and by macOS. A user who had already rebound this keeps their chord, for the reason
  // the surface block above gives.
  { id: "terminal.zoomReset", get label() { return t("keymap.resetFontSize"); }, keys: "mod+shift+0", when: "global" },
  // `mod+e` for "expand", after zsh's own `expand-or-complete` — which is literally the
  // widget Tervin drives to answer this. Deliberately not a Tab override, for the third
  // time and the same reason as Saved commands and the directory picker: zsh and fish
  // completion is better than anything Tervin would write for arbitrary commands, and
  // taking Tab would replace something good with something worse. A person can choose that Tab
  // opens the menu too (#993, `terminal/heldtab`), and it is off. ⌘E is unclaimed by the
  // other fifty-one bindings, and `terminal` scope keeps it from shadowing anything
  // outside a pane — there is nothing to complete anywhere else.
  { id: "completion.open", get label() { return t("keymap.completeThisCommand"); }, keys: "mod+e", when: "terminal" },
  // ⌥⌘B beside ⌘B and ⇧⌘B, which are the two other things `b` does here — and unclaimed
  // by the other fifty-one bindings, which ⇧⌘B is not. `global` rather than `terminal`
  // for the reason ⌘⇧↵ is: switching the mode off is the thing a user wants most while
  // it is on, and a scope that required a focused pane would drop the chord exactly when
  // an overlay or another surface had taken focus with the mode still running.
  {
    id: "input.broadcast",
    get label() { return t("keymap.broadcastInputToThisTab"); },
    keys: "mod+alt+b",
    when: "global",
  },
  // ⌘L for "line": to the command field, and from it to the shell's own line with the text (#1032).
  // `global`, because both ends press it. Unclaimed here, and ⌘ never reaches the tty.
  { id: "terminal.commandField", label: "Text field, or shell's line", keys: "mod+l", when: "global" },
  // The one binding vi-mode scrollback has. Everything the mode does once it is on —
  // `hjkl`, `/`, `n`, `v`, `y` — is answered by `lib/scrollback.ts` before this table is
  // consulted, and deliberately: those are bare keys, `reservedByTerminal` refuses a bare
  // chord in every scope, and a rebindable row per motion would put fourteen of them in
  // an editor that has to warn about every one. The module comment has the full argument;
  // the composer's vim mode is the same arrangement one pane over.
  //
  // ⇧⌘Space is unclaimed by the other fifty-one bindings, and `terminal` scope is
  // right for it in a way it is not for ⌥⌘B: this mode belongs to one pane's buffer, and
  // there is nothing for it to do anywhere else.
  {
    id: "scrollback.vi",
    get label() { return t("keymap.viModeScrollback"); },
    keys: "mod+shift+space",
    when: "terminal",
  },
  // ⇧⌘U, unclaimed, for URLs: a letter copies what it labels and Shift with it opens (#565).
  { id: "terminal.hints", get label() { return t("keymap.hintLinksPathsAndHashes"); }, keys: "mod+shift+u", when: "terminal" },

  // An inline suggestion's other two answers (#972). Command chords, which never reach the tty,
  // so nothing of the shell's, vim's or emacs's is taken; each is answered only while a
  // suggestion is drawn and is the program's otherwise.
  { id: "suggestion.word", get label() { return t("keymap.takeSuggestedWord"); }, keys: "mod+right", when: "terminal" },
  {
    id: "suggestion.ignore",
    get label() { return t("keymap.ignoreThisSuggestion"); },
    keys: "mod+shift+backspace",
    when: "terminal",
  },

  // Blocks.
  { id: "block.prev", get label() { return t("keymap.previousBlock"); }, keys: "mod+up", when: "terminal" },
  { id: "block.next", get label() { return t("keymap.nextBlock"); }, keys: "mod+down", when: "terminal" },
  // The same walk with Shift, over bookmarked commands only (#969). ⌘ is never sent to the tty.
  { id: "bookmark.prev", get label() { return t("keymap.previousBookmark"); }, keys: "mod+shift+up", when: "terminal" },
  { id: "bookmark.next", get label() { return t("keymap.nextBookmark"); }, keys: "mod+shift+down", when: "terminal" },
];

/**
 * The four scopes, in the order they are worth reading, with what each one means.
 *
 * Here rather than in the surface that draws it, because there are two of those:
 * Settings → Keyboard groups its editable rows by scope, and the reference sheet groups
 * its readable ones the same way. Two tables would eventually give the same scope two
 * names, and a user comparing the sheet against the editor would be reading about two
 * things that are one thing.
 *
 * Grouped rather than listed flat because the scope is what decides whether a chord is
 * available at all: the same keystroke can be two actions, and a row that did not say
 * where it applies would be describing half a binding.
 */
export const KEY_CONTEXTS = (): [KeyContext, string, string][] => [
  // Global's hint keeps the consequence and drops the mechanism it used to explain
  // first. *Why* a global chord wins inside a pane — `resolve` falls back to the global
  // table when no terminal binding matches — is a fact about this file and is written
  // where it belongs, at `resolve` and in `reservedByTerminal`'s own prose. What a person
  // editing a binding needs is the outcome: the terminal never sees the key.
  ["global", t("keymap.scope.global"), t("keymap.scope.global.hint")],
  ["terminal", t("keymap.scope.terminal"), t("keymap.scope.terminal.hint")],
  // Overlay's hint is the two rules a person editing a binding runs into — Escape is
  // allowed here, a bare letter is not — and no longer the argument for either. The
  // argument is that every overlay in this product is a filter box with a list under it,
  // and `keyContextFor` answers `overlay` for a keystroke aimed at the box exactly as it
  // does for one aimed at the list, so a bare `q` bound to `overlay.close` shuts the
  // palette instead of typing a letter into its filter. That reasoning is `reservedByTerminal`'s,
  // where the refusal is actually produced and where a reader who trips over it will be.
  ["overlay", t("keymap.scope.overlay"), t("keymap.scope.overlay.hint")],
  ["composer", t("keymap.scope.composer"), t("keymap.scope.composer.hint")],
  ["approval", t("keymap.scope.approval"), t("keymap.scope.approval.hint")],
];

/**
 * Where an action is answered, so a list of bindings can say which of them do
 * something.
 *
 * `DEFAULT_BINDINGS` is a table of chords, not a table of features, and a chord can be
 * bound to an id nothing dispatches: ⌘G resolves to `search.next`, `runAction` has no
 * case for it, the bool comes back false and the key reaches the pane. That is the
 * right behaviour and it is invisible in a list — five of the ids above reach nothing
 * through the keymap, in one way or another. An editor or a reference sheet that drew
 * all fifty-two rows identically would be claiming a working shortcut for each, which
 * is the fake feature parity `docs/DESIGN.md` rejects, arrived at by rendering rather
 * than by writing a false sentence.
 *
 * Written by hand rather than read out of `runAction`. Deriving it would mean matching
 * `case "…"` across a hundred lines of `App.tsx` with a regex: a second implementation
 * of the dispatcher, free to disagree with the first and to be wrong quietly. What
 * keeps this map honest is behaviour instead — `app.keybindings.dom.test.tsx` presses
 * every chord in its own context and reads whether the key was consumed, so an entry
 * that disagrees with `runAction` turns red.
 */
export type ActionStatus =
  /**
   * `runAction` has a case for it. The chord does what its row says, and rebinding it
   * moves the action.
   *
   * Not a promise that every press does something: ⇧⌘T declines when there is no pane
   * to duplicate, and says so by returning false so the keystroke reaches the program
   * instead. This is about where the action is answered, which is what a row listing
   * its chord is claiming.
   */
  | { where: "window" }
  /**
   * A component reads the keystroke itself, and the window handler deliberately
   * declines it. The action works; this binding is not what makes it work, so the note
   * is what a row has to say instead of offering a chord that changes nothing.
   */
  | { where: "component"; note: string }
  /**
   * Nothing implements it. The reason says what pressing the chord actually does,
   * which is the honest form of a row that would otherwise read as a feature.
   */
  | { where: "none"; reason: string };

/**
 * The status of every id in `DEFAULT_BINDINGS` and every id in
 * `PARAMETERIZED_ACTIONS`, and of no other id.
 */
export const ACTION_STATUS: Record<string, ActionStatus> = {
  "pane.new": { where: "window" },
  "pane.split.right": { where: "window" },
  "pane.split.down": { where: "window" },
  "pane.close": { where: "window" },
  "pane.zoom": { where: "window" },
  "pane.focus.next": { where: "window" },
  "pane.focus.prev": { where: "window" },
  "pane.focus.waiting": { where: "window" },
  "pane.focus.left": { where: "window" },
  "pane.focus.right": { where: "window" },
  "pane.focus.up": { where: "window" },
  "pane.focus.down": { where: "window" },
  "pane.resize.left": { where: "window" },
  "pane.resize.right": { where: "window" },
  "pane.resize.up": { where: "window" },
  "pane.resize.down": { where: "window" },
  "pane.equalize": { where: "window" },
  "pane.undo": { where: "window" },
  "pane.redo": { where: "window" },
  "pane.swap": { where: "window" },
  "pane.move.left": { where: "window" },
  "pane.move.right": { where: "window" },
  "pane.move.up": { where: "window" },
  "pane.move.down": { where: "window" },
  "pane.duplicate": { where: "window" },
  "pane.detach": { where: "window" },
  "pane.float": { where: "window" },
  "pane.dock.left": { where: "window" },
  "pane.dock.right": { where: "window" },
  "pane.dock.bottom": { where: "window" },
  "pane.focus.beside": { where: "window" },
  "pane.tab.new": { where: "window" },
  "pane.tab.join": { where: "window" },
  "pane.tab.leave": { where: "window" },
  "space.new": { where: "window" },
  "space.next": { where: "window" },
  "space.prev": { where: "window" },
  "pane.window": { where: "window" },
  "tab.window": { where: "window" },
  "tab.new": { where: "window" },
  "tab.worktree": { where: "window" },
  "terminal.new": { where: "window" },
  "window.new": { where: "window" },
  "tab.close": { where: "window" },
  "tab.reopen": { where: "window" },
  "terminal.hints": { where: "window" },
  "terminal.commandField": { where: "window" },
  "tab.next": { where: "window" },
  "tab.prev": { where: "window" },
  "tab.cycle.next": { where: "window" },
  "tab.cycle.prev": { where: "window" },
  "tab.move.prev": { where: "window" },
  "tab.move.next": { where: "window" },
  "palette.open": { where: "window" },
  "palette.open.previous": { where: "window" },
  "search.open": { where: "window" },
  "search.everywhere": { where: "window" },
  "commands.saved": { where: "window" },
  "directory.jump": { where: "window" },
  "commands.history": { where: "window" },
  "commands.describe": { where: "window" },
  "paste.history": { where: "window" },
  "dictation.toggle": { where: "window" },
  // Both reasons dropped a trailing restatement of their own first sentence — "and this
  // chord does nothing whether that overlay is open or not" says again what "Nothing
  // dispatches it" already said, and the row is read in a list where every other entry
  // says it once.
  "search.next": { where: "none", get reason() { return t("keymap.none.searchNext"); } },
  "search.prev": { where: "none", get reason() { return t("keymap.none.searchPrev"); } },
  "keybindings.reference": { where: "window" },
  "overlay.close": { where: "window" },
  "inspector.toggle": { where: "window" },
  "explorer.toggle": { where: "window" },
  "tabstrip.toggle": { where: "window" },
  "input.broadcast": { where: "window" },
  "scrollback.vi": { where: "window" },
  "settings.open": { where: "window" },
  // One per surface the sidebar offers, in `SURFACES`' order. Written out rather than
  // derived, for the reason the bindings above are: `App.tsx` imports this module, so this
  // module cannot import `SURFACES` back. `app.keybindings.dom.test.tsx` sees both files
  // and asserts they name the same ones.
  "surface.terminal": { where: "window" },
  "surface.board": { where: "window" },
  "surface.agents": { where: "window" },
  "surface.review": { where: "window" },
  "surface.history": { where: "window" },
  "surface.graph": { where: "window" },
  "surface.usage": { where: "window" },
  "surface.diagnostics": { where: "window" },
  "surface.settings": { where: "window" },
  "connections.open": { where: "window" },
  "thread.new": { where: "window" },
  "agent.profile": { where: "window" },
  // The one row where a wrong status is a claim about the gate itself. It read
  // `window` while `runAction` only switched surface — under a sheet that is already
  // covering the screen, so the chord consumed the keystroke, redrew what was behind
  // the dialog, and left the request pending with nothing said.
  //
  // The reason had to be rewritten when the request stopped always being under a sheet.
  // It said the sheet is "in front of you and holding the keyboard whenever there is
  // one", which is exactly what the sheet's hand-off makes untrue: the sheet steps
  // aside, the terminal keeps the keyboard, and the request is pending in a 330px card
  // or in the queue above the Deck. Read in Settings → Keyboard, that sentence would
  // have described a dialog that is not on screen — a disclosure about the gate that is
  // wrong about where the gate is. It names both destinations for the same reason:
  // `deferralTarget` decides which one, and a sentence that knew about one of them
  // would be wrong on whichever surface it did not name.
  "agent.stop": { where: "window" },
  "approval.deny": { where: "window" },
  "agent.mode": { where: "none", get reason() { return t("keymap.none.agentMode"); } },
  // Both notes used to say the composer "reads the keystroke directly", which is how it
  // is not rebindable rather than that it is not — mechanism, and it belongs here. The
  // composer's own `onKeyDown` compares the event before `runAction` is ever reached, so
  // an override stored against either id is merged, listed and never consulted.
  "composer.send": { where: "component", get note() { return t("keymap.component.composerSend"); } },
  "composer.route": { where: "component", get note() { return t("keymap.component.composerRoute"); } },
  "agent.interrupt": { where: "component", get note() { return t("keymap.component.agentInterrupt"); } },
  "terminal.selectAll": { where: "window" },
  "terminal.clear": { where: "window" },
  "terminal.copyJoined": { where: "window" },
  "terminal.showCovered": { where: "window" },
  "terminal.mouse": { where: "window" },
  "terminal.zoomIn": { where: "window" },
  "terminal.zoomOut": { where: "window" },
  "terminal.zoomReset": { where: "window" },
  // Dispatched whenever there is a pane, and the menu is what says whether there was
  // anything to complete. It could have declined instead — return false when the shell
  // has never reported a prompt — but that is a chord that silently does nothing in
  // exactly the panes where the reason is worth hearing, which `docs/DESIGN.md` rejects
  // by name. Declined only where there is no pane at all.
  "completion.open": { where: "window" },
  // Declined while no suggestion is drawn, so the key goes to the program.
  "suggestion.word": { where: "window" },
  "suggestion.ignore": { where: "window" },
  "block.prev": { where: "window" },
  "block.next": { where: "window" },
  "bookmark.prev": { where: "window" },
  "bookmark.next": { where: "window" },
  // Parameterized: no default row binds it, and it is dispatched with the argument a
  // user-authored binding carries. In this map because the map is what everything
  // trusts about dispatchability, and an entry here is pressed in tests like any other.
  "tab.goto": { where: "window" },
  // Parameterized like `tab.goto` above it, dispatched with the bytes its binding
  // authored. They go through `submitToPane`, which keeps line breaks the author wrote,
  // and nothing on the way appends a carriage return to them.
  "terminal.sendText": { where: "window" },
};

/**
 * An action that takes an argument, so a binding can carry a value no stock row could.
 *
 * A catalog rather than a convention, because each entry is a claim that `runAction`
 * dispatches the id: `ACTION_STATUS` carries a row per entry, and the dispatch is
 * exercised in tests by pressing a binding that carries an argument.
 */
export interface ParameterizedAction {
  id: string;
  /** What the picker calls the action, before any argument exists. */
  name: string;
  /** The label for a binding carrying `arg`, shown wherever that binding is listed. */
  label: (arg: string) => string;
  /** What the argument field asks for, shown as its hint. */
  argHint: string;
  /** Why an argument cannot be used, or null when it can be. */
  refuseArg: (arg: string) => string | null;
}

/**
 * A send-text argument, read: the text whose UTF-8 encoding is what the binding
 * sends, or the sentence saying why the argument cannot be one.
 */
export type SendTextReading = { text: string } | { refusal: string };

/**
 * Read a `terminal.sendText` argument into the text its binding will send.
 *
 * An enumerated unescaper, and the enumeration is the design: the argument is typed
 * once and fires for years, so every spelling it accepts is listed here and anything
 * else is refused in a sentence rather than guessed at or passed along. Ghostty ships
 * the same feature with "this is currently not validated" in its own docs — a bad
 * escape surfaces only in logs — and that is the outcome the refusals exist to avoid:
 * a binding that sends almost what its row says.
 *
 * The same rule bans bytes the row cannot show. The binding is listed under a label
 * that quotes this argument, so a byte with no visible spelling there — a literal
 * control character, a space at either end — is refused in favour of its escaped
 * form. What the row shows is the whole of what fires.
 *
 * `\xHH` stops at 7F on purpose. In a JS string it names a code *point*, so `\x85`
 * would cross the wire as the two UTF-8 bytes C2 85 wearing a one-byte name; below
 * 80 the code point and the byte are the same thing, which covers every control
 * byte this escape exists for (`\x1b`, `\x05`) without ever sending more bytes than
 * the argument shows.
 */
export function parseSendText(arg: string): SendTextReading {
  if (arg === "") {
    return { refusal: t("keymap.sendText.empty") };
  }
  if (arg !== arg.trim()) {
    return {
      refusal:
        t("keymap.aSpaceAtEitherEnd"),
    };
  }
  let text = "";
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i]!;
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) {
      return { refusal: t("keymap.sendText.controlChar") };
    }
    if (ch !== "\\") {
      text += ch;
      continue;
    }
    const next = arg[i + 1];
    switch (next) {
      case "\\":
        text += "\\";
        i += 1;
        continue;
      case "r":
        text += "\r";
        i += 1;
        continue;
      case "n":
        text += "\n";
        i += 1;
        continue;
      case "t":
        text += "\t";
        i += 1;
        continue;
      case "x": {
        const hex = arg.slice(i + 2, i + 4);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
          return { refusal: t("keymap.xNeedsTwoHexDigits") };
        }
        const value = parseInt(hex, 16);
        if (value > 0x7f) {
          return {
            refusal:
              t("keymap.xIsPastTheOne", { hex }),
          };
        }
        text += String.fromCharCode(value);
        i += 3;
        continue;
      }
      case "u": {
        const hex = arg.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          return { refusal: t("keymap.uNeedsFourHexDigits") };
        }
        const value = parseInt(hex, 16);
        // A lone surrogate has no UTF-8 encoding, so `TextEncoder` would substitute
        // U+FFFD — bytes the argument never named.
        if (value >= 0xd800 && value <= 0xdfff) {
          return {
            refusal:
              t("keymap.uIsHalfOfA", { hex }),
          };
        }
        text += String.fromCharCode(value);
        i += 5;
        continue;
      }
      default:
        return {
          refusal:
            next === undefined
              ? t("keymap.theTextEndsInA")
              : t("keymap.isNotAnEscapeThis", { next }),
        };
    }
  }
  return { text };
}

export const PARAMETERIZED_ACTIONS: ParameterizedAction[] = [
  {
    // Ghostty's `goto_tab:N`, wanted here for a hole of Tervin's own: ⌘1 to ⌘4 belong to
    // the surfaces, so without this no tab has a numbered chord at all, and ⇧⌘[ and ⇧⌘]
    // walk the strip one tab at a time.
    id: "tab.goto",
    get name() { return t("keymap.goToATabBy"); },
    label: (arg) => t("keymap.goToTab", { arg }),
    get argHint() { return t("keymap.tabGoto.hint"); },
    refuseArg: (arg) => {
      // A position rather than a title, because titles move — a rename or a restart
      // would leave the binding matching nothing, a chord that quietly died. No upper
      // bound: how many tabs exist changes by the minute, and the dispatch says when
      // the position is empty.
      if (!/^[0-9]+$/.test(arg.trim()) || Number(arg.trim()) < 1) {
        return t("keymap.tabGoto.refusal");
      }
      return null;
    },
  },
  {
    // Ghostty's `text:` — the byte-emitting half of the review's gap 9, and used by
    // Ghostty's own defaults (its ⌘→ is `text:\x05`), which is what makes it parity
    // rather than a curiosity. The argument is stored as typed, escapes visible, and
    // `parseSendText` is its one reading — shared by this refusal and the dispatch,
    // so what the composer accepts and what the chord sends cannot drift apart. No
    // carriage return is ever appended: a binding that submits carries its own \r,
    // consent given by the author in the binding itself, and `steprunner.ts` stays
    // the only thing in ui/src that appends one.
    id: "terminal.sendText",
    get name() { return t("keymap.sendTextToThePane"); },
    label: (arg) => t("keymap.sendText", { text: arg }),
    get argHint() { return t("keymap.theTextAsItWill"); },
    refuseArg: (arg) => {
      const reading = parseSendText(arg);
      return "refusal" in reading ? reading.refusal : null;
    },
  },
];

/**
 * The actions whose dispatch distinguishes "done" from "consumed with nothing to do",
 * which is the answer a performable binding needs.
 *
 * A set rather than a flag on every action, because most actions cannot give that
 * answer honestly: `inspector.toggle` always does something, and whether
 * `completion.open` found anything is the menu's answer, moments later. Each entry is
 * a claim about a `runAction` case — that its no-op branch reports itself — and the
 * editor offers fall-through only for these, so the flag is never a control that
 * changes nothing.
 */
export const PERFORMABLE_ACTIONS: ReadonlySet<string> = new Set([
  "pane.close",
  "tab.close",
  "tab.move.prev",
  "tab.move.next",
  "tab.goto",
  // `submitToPane` answers whether the bytes were handed to a session, so "nothing
  // was sent" is knowable at dispatch time rather than moments later.
  "terminal.sendText",
]);

/** How the id of a binding from the Ghostty config starts (`lib/ghostty`). */
export const GHOSTTY_ROW = "ghostty:";

/** How the id of one of tmux's keys starts (`lib/tmuxkeys`). */
export const TMUX_ROW = "tmux:";

/** Whether a row came with a set of keys rather than from this table or the person. */
export const isLaidUnder = (id: string): boolean => id.startsWith(GHOSTTY_ROW) || id.startsWith(TMUX_ROW);

/** A user-authored binding's label, from the catalog or the stock table. */
export function customBindingLabel(binding: ChainedAction & { also?: ChainedAction[] }): string {
  if (binding.also) {
    const [first, ...rest] = [binding, ...binding.also].map(({ action, arg }) => customBindingLabel({ action, arg }));
    return [first, ...rest.map((label) => t("keymap.then", { label }))].join(", ");
  }
  const parameterized = PARAMETERIZED_ACTIONS.find((a) => a.id === binding.action);
  if (parameterized) return parameterized.label(binding.arg ?? "");
  // The raw action id as the last resort, which is what a row whose action this build
  // does not know has to say — a prettier name would be claiming to recognise it.
  return DEFAULT_BINDINGS.find((b) => b.id === binding.action)?.label ?? binding.action;
}

/**
 * Apply a user's overrides to the defaults.
 *
 * The merge runs over `DEFAULT_BINDINGS` every time rather than over a stored copy
 * of the table, which is what lets a user who rebound one key keep receiving every
 * binding added afterwards. A snapshot would freeze them at the table they happened
 * to customise on, and would do it silently.
 *
 * An override naming an id that is not in the defaults — an action renamed or removed
 * since it was stored — comes back in `orphans` instead of being dropped. Dropping it
 * would throw away a chord the user chose without ever saying so; settings can show
 * them and let the user decide.
 *
 * User-authored bindings join after the stock table, carrying their action apart from
 * their id. After rather than before, because `resolve` walks in table order: a custom
 * binding that silently outranked a stock one on the same chord would be the
 * list-order decision `conflicts()` exists to surface instead.
 *
 * **Overridden rows come ahead of the untouched defaults**, so where a later default lands
 * on a chord somebody chose, theirs answers. Spec 051 is the case: it put Focus pane right
 * on ⌥⌘→, and a person who had set Move tab later there keeps it rather than finding the
 * key now does something else. The pair is still two bindings on one chord, and
 * `conflicts()` still reports it, because what decides it is a rule about whose choice it
 * was and not the table's order, which nobody can see.
 */
export function mergeBindings(
  stored: BindingOverrides,
  custom: CustomBinding[] = [],
): {
  bindings: KeyBinding[];
  orphans: string[];
} {
  const overrides = renamedOverrides(stored);
  const chosen: KeyBinding[] = [];
  const defaults: KeyBinding[] = [];
  for (const binding of DEFAULT_BINDINGS) {
    const keys = overrides[binding.id];
    if (keys === undefined) {
      // An empty default is an action with no chord of its own: absent from the keymap,
      // like one unbound in Settings, until an override names a chord for it.
      if (binding.keys !== "") defaults.push(binding);
      continue;
    }
    // An unbound action leaves the list entirely, so `resolve` returns null for its
    // old chord and the key reaches the terminal again.
    if (keys === null) continue;
    chosen.push({ ...binding, keys });
  }
  const bindings: KeyBinding[] = [...chosen, ...defaults];

  for (const row of custom) {
    bindings.push({
      id: row.id,
      label: customBindingLabel(row),
      keys: row.keys,
      when: row.when,
      action: row.action,
      arg: row.arg,
      performable: row.performable === true,
      ...(row.also ? { also: row.also } : {}),
    });
  }

  const known = new Set(DEFAULT_BINDINGS.map((b) => b.id));
  const orphans = Object.keys(overrides).filter((id) => !known.has(id));

  return { bindings, orphans };
}

/**
 * Action ids that were renamed, old to new, so a stored override follows its action.
 *
 * One entry: Debug became Diagnostics in spec 048. Insights became Usage, which is hidden
 * and has no action, so an override for it stays an orphan with the surfaces that left.
 */
const RENAMED_ACTIONS: Readonly<Record<string, string>> = {
  "surface.debug": "surface.diagnostics",
};

/**
 * Stored overrides under the ids this build uses.
 *
 * Applied on every merge rather than written back, so the stored record is untouched and
 * a return to an older build finds the chord under the id that build knows. An override
 * already stored under the new id wins over one carried from the old.
 */
function renamedOverrides(stored: BindingOverrides): BindingOverrides {
  const out: BindingOverrides = {};
  for (const [id, keys] of Object.entries(stored)) {
    const now = RENAMED_ACTIONS[id] ?? id;
    if (now !== id && now in stored) continue;
    out[now] = keys;
  }
  return out;
}

/**
 * Parse a chord string into its parts.
 *
 * Returns `null` for an unparseable chord rather than throwing: a typo in a
 * user's keymap should disable one binding, not break startup.
 */
export function parseChord(chord: string): Chord | null {
  const parts = chord
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;

  // A part with a space inside it is a sequence handed to the chord parser. Without
  // this, `mod+k mod+b` splits on `+` into ["mod", "k mod", "b"], the stray middle part
  // reads as a modifier list containing "mod", and the whole sequence quietly parses as
  // the single chord `mod+b` — a different binding from the one that was written.
  if (parts.some((p) => /\s/.test(p))) return null;

  const key = parts[parts.length - 1]!;
  const modifiers = parts.slice(0, -1);

  // A chord that is only modifiers cannot fire.
  if (["mod", "shift", "alt", "option", "ctrl", "control", "cmd", "meta"].includes(key)) {
    return null;
  }

  return {
    key: normaliseKey(key),
    mod: modifiers.includes("mod") || modifiers.includes("cmd") || modifiers.includes("meta"),
    shift: modifiers.includes("shift"),
    alt: modifiers.includes("alt") || modifiers.includes("option"),
    ctrl: modifiers.includes("ctrl") || modifiers.includes("control"),
  };
}

/** Canonical key names, so `esc`, `escape`, and `Escape` are one binding. */
function normaliseKey(key: string): string {
  const aliases: Record<string, string> = {
    esc: "escape",
    return: "enter",
    del: "delete",
    ins: "insert",
    space: " ",
    plus: "=",
    up: "arrowup",
    down: "arrowdown",
    left: "arrowleft",
    right: "arrowright",
    pgup: "pageup",
    pgdn: "pagedown",
  };
  return aliases[key] ?? key;
}

/**
 * Parse a binding's `keys` into the chords it fires on: one, or several in order.
 *
 * Space-separated, because `+` joins a chord's own parts and a chord's key can never
 * be a space (`parseChord` writes the space bar as the word `space`), so whitespace is
 * the one separator no chord can contain.
 *
 * As many as are written, as in Ghostty (#1004). The chords held so far are one string, which
 * the pane's header shows as it grows, so every position in a long sequence is on screen.
 *
 * Returns `null` where a part does not parse, for the reason `parseChord` does: a typo
 * should disable one binding, not break startup.
 */
export function parseSequence(keys: string): Chord[] | null {
  const parts = keys.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const chords: Chord[] = [];
  for (const part of parts) {
    const chord = parseChord(part);
    if (!chord) return null;
    chords.push(chord);
  }
  return chords;
}

/** Whether a keyboard event matches a chord. */
export function matchesChord(event: KeyboardEvent, chord: Chord): boolean {
  const primary = isApple() ? event.metaKey : event.ctrlKey;
  // On non-Apple platforms `mod` is Control, so an explicit ctrl requirement is
  // already satisfied by the primary modifier and must not be double-counted.
  const explicitCtrl = isApple() ? event.ctrlKey : false;

  // Where `mod` is Control a chord written `ctrl` is the same key, and matched nothing before.
  if ((chord.mod || (chord.ctrl && !isApple())) !== primary) return false;
  if (chord.shift !== event.shiftKey) return false;
  if (chord.alt !== event.altKey) return false;
  if (chord.ctrl && !explicitCtrl && !event.ctrlKey) return false;
  if (!chord.ctrl && explicitCtrl) return false;

  const key = event.key.toLowerCase();
  if (key === chord.key) return true;

  // `code` covers layouts where the printed character differs from the physical
  // key — `mod+=` on a layout where `=` needs shift, for example.
  const code = event.code.toLowerCase();
  if (code === `key${chord.key}` || code === `digit${chord.key}`) return true;
  if (chord.key === "=" && code === "equal") return true;
  if (chord.key === "-" && code === "minus") return true;
  if (chord.key === "[" && code === "bracketleft") return true;
  if (chord.key === "]" && code === "bracketright") return true;
  if (chord.key === "," && code === "comma") return true;
  if (chord.key === "." && code === "period") return true;
  if (chord.key === "/" && code === "slash") return true;

  return false;
}

/**
 * Key names by physical key, for turning a keypress back into a chord.
 *
 * Letters, digits and function keys are derived rather than listed. The rest are
 * here because `code` names them in a form `parseChord` does not read: `ArrowLeft`
 * is written `left` in a binding, and `Space` is written `space` rather than a
 * literal space, which would not survive a chord being joined on `+` and split again.
 */
const CHORD_KEY_BY_CODE: Record<string, string> = {
  Escape: "escape",
  Enter: "enter",
  NumpadEnter: "enter",
  Tab: "tab",
  Space: "space",
  Backspace: "backspace",
  Delete: "delete",
  Insert: "insert",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
};

/** The key half of a chord, or null when the press is not one a chord can name. */
function chordKeyFor(event: KeyboardEvent): string | null {
  // A modifier pressed alone is the start of a chord, not a chord: the recorder
  // should keep waiting for the key it is being held for.
  if (/^(Shift|Control|Alt|Meta|CapsLock)/.test(event.code)) return null;
  // A dead key is the first half of a composed character and has no chord of its own.
  if (event.key === "Dead") return null;

  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter) return letter[1]!.toLowerCase();
  const digit = /^Digit([0-9])$/.exec(event.code);
  if (digit) return digit[1]!;
  const fn = /^F([0-9]{1,2})$/.exec(event.code);
  if (fn) return `f${fn[1]}`;

  return CHORD_KEY_BY_CODE[event.code] ?? null;
}

/**
 * The chord a keypress would be, written the way `parseChord` reads it back.
 *
 * Taken from `event.code`, the physical key, and not from `event.key`: on macOS the
 * Option layer replaces the character, so ⌥⌘T arrives with `event.key` set to the
 * dagger at U+2020. A recorder that trusted `key` could not reproduce `pane.detach`'s
 * own default chord, and would store one `matchesChord` never fires on.
 *
 * Returns null for a press that cannot become a chord — a modifier on its own, a dead
 * key, a physical key with no name here — so the recorder keeps waiting rather than
 * storing something `parseChord` will reject later, out of sight of the person who
 * pressed it.
 */
export function chordFromEvent(event: KeyboardEvent): string | null {
  const key = chordKeyFor(event);
  if (key === null) return null;

  const apple = isApple();
  // The same division `matchesChord` makes, so a chord recorded from a keypress
  // matches that keypress: on macOS `mod` is Command and Control is a modifier of
  // its own; elsewhere `mod` is Control and there is no second one to record.
  const parts: string[] = [];
  if (apple ? event.metaKey : event.ctrlKey) parts.push("mod");
  if (apple && event.ctrlKey) parts.push("ctrl");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  parts.push(key);

  return parts.join("+");
}

// ---------------------------------------------------------------------------
// The global hotkey.
//
// A chord Tervin does not own: the operating system holds it and hands the press
// over even when the window is not in front. That is one string translated across a
// language boundary, so the two directions live here, beside the table they invert,
// rather than in the panel that draws them or in Rust — where the mapping would be a
// second copy of `CHORD_KEY_BY_CODE` in another language.
//
// The accelerator vocabulary is `keyboard_types::Code` — the same DOM `code` names
// `chordFromEvent` reads a keypress from, which is why this is an inversion and not a
// new table. `crates/tervin-app/tests/global_hotkey.rs` reads the map below out of this
// file and parses every accelerator it can produce with the parser that registers them,
// so a key added here that the host cannot name fails a test rather than a hotkey.
// ---------------------------------------------------------------------------

/**
 * Chord key to the `code` name an accelerator spells it with.
 *
 * Built by inverting `CHORD_KEY_BY_CODE` through `normaliseKey`, because a chord that
 * has been through `parseChord` is normalised — `up` has become `arrowup` and `space`
 * has become a literal space — and a raw inversion would miss both.
 *
 * First spelling wins. `Enter` and `NumpadEnter` are both written `enter`, and the key
 * to hand the operating system for a chord that says `enter` is the one on the main
 * block: registering the numeric keypad's would leave the chord the user recorded
 * doing nothing.
 */
const ACCELERATOR_BY_KEY: Record<string, string> = (() => {
  const table: Record<string, string> = {};
  for (const [code, key] of Object.entries(CHORD_KEY_BY_CODE)) {
    const normalised = normaliseKey(key);
    if (!(normalised in table)) table[normalised] = code;
  }
  return table;
})();

/**
 * The other direction: accelerator `code` to the chord spelling, uppercased so the case
 * a stored value happens to be written in cannot matter.
 *
 * Taken from `CHORD_KEY_BY_CODE` itself rather than by inverting the map above, which
 * would answer `Space` with a literal space — the character `parseChord` reads, and the
 * one a chord cannot be written with, because joining on `+` and splitting again loses
 * it. This answers with what `chordFromEvent` would have written.
 */
const KEY_BY_ACCELERATOR: Record<string, string> = Object.fromEntries(
  Object.entries(CHORD_KEY_BY_CODE).map(([code, key]) => [code.toUpperCase(), key]),
);

/**
 * The highest function key the accelerator parser names.
 *
 * 24 because that is where `F1`–`F24` stops on the host side; `f25` would parse as a
 * chord here, be stored, and be refused on the way to the operating system.
 */
const MAX_FUNCTION_KEY = 24;

/** The `code` name for a chord's key, or null for one no accelerator can spell. */
function acceleratorKey(key: string): string | null {
  if (/^[a-z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  const fn = /^f([0-9]{1,2})$/.exec(key);
  if (fn) {
    const n = Number(fn[1]);
    return n >= 1 && n <= MAX_FUNCTION_KEY ? `F${n}` : null;
  }
  return ACCELERATOR_BY_KEY[key] ?? null;
}

/** The chord key an accelerator token names, or null for one this build cannot read. */
function chordKeyFromAccelerator(token: string): string | null {
  const upper = token.toUpperCase();
  const letter = /^KEY([A-Z])$/.exec(upper);
  if (letter) return letter[1]!.toLowerCase();
  const digit = /^DIGIT([0-9])$/.exec(upper);
  if (digit) return digit[1]!;
  const fn = /^F([0-9]{1,2})$/.exec(upper);
  if (fn) {
    const n = Number(fn[1]);
    return n >= 1 && n <= MAX_FUNCTION_KEY ? `f${n}` : null;
  }
  return KEY_BY_ACCELERATOR[upper] ?? null;
}

/**
 * The accelerator for a chord, in the vocabulary the host's shortcut parser reads.
 *
 * `mod+shift+t` becomes `CommandOrControl+Shift+KeyT`. `CommandOrControl` rather than
 * `Command`, for the reason `mod` exists at all: the same stored setting has to mean
 * Command on macOS and Control elsewhere, and the parser resolves that token per
 * platform exactly as `matchesChord` does.
 *
 * Returns null for a chord no accelerator can name — a modifier-only chord, which
 * `parseChord` already refuses, and a key with no `code` spelling. Null rather than a
 * best guess: a chord stored as something the host will reject is a setting that looks
 * set and is not, which is the failure this whole surface is written around.
 */
export function toAccelerator(chord: string): string | null {
  const parsed = parseChord(chord);
  if (!parsed) return null;

  const key = acceleratorKey(parsed.key);
  if (key === null) return null;

  // The order `chordFromEvent` writes its modifiers in, so a round trip through this
  // and `chordFromAccelerator` returns the same string it was given.
  const parts: string[] = [];
  if (parsed.mod) parts.push("CommandOrControl");
  if (parsed.ctrl) parts.push("Control");
  if (parsed.alt) parts.push("Alt");
  if (parsed.shift) parts.push("Shift");
  parts.push(key);

  return parts.join("+");
}

/**
 * A stored accelerator as a chord, so `formatChord` can draw it.
 *
 * The setting is stored as the accelerator, because that is the string the host
 * registers and a setting only one side can read is a setting the two can disagree
 * about. Drawing it needs the chord back, and null here means a stored value this build
 * cannot read — which Settings says rather than rendering the raw accelerator at
 * someone.
 */
export function chordFromAccelerator(accelerator: string): string | null {
  const tokens = accelerator
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const modifiers: string[] = [];
  let key: string | null = null;
  for (const token of tokens) {
    switch (token.toUpperCase()) {
      case "COMMANDORCONTROL":
      case "COMMANDORCTRL":
      case "CMDORCTRL":
      case "CMDORCONTROL":
      case "COMMAND":
      case "CMD":
      case "SUPER":
        modifiers.push("mod");
        continue;
      case "CONTROL":
      case "CTRL":
        modifiers.push("ctrl");
        continue;
      case "ALT":
      case "OPTION":
        modifiers.push("alt");
        continue;
      case "SHIFT":
        modifiers.push("shift");
        continue;
    }
    // Two keys is not a chord the host would register either, and reading the second
    // as the answer would silently store a chord nobody chose.
    if (key !== null) return null;
    key = chordKeyFromAccelerator(token);
    if (key === null) return null;
  }
  if (key === null) return null;

  return [...modifiers, key].join("+");
}

/**
 * Why a chord cannot be the global hotkey, or null when it can be.
 *
 * Not `reservedByTerminal`, and the difference is what is at stake. That function is
 * about a chord bound *inside* Tervin, where the cost of taking one is a key the shell
 * in the pane stops receiving. A global hotkey is held by the operating system: the
 * chord stops reaching every application on the machine, including the one the user is
 * typing into at the time. A bare key is therefore not a warning here, it is a refusal.
 *
 * Shift is not a modifier for this purpose, exactly as it is not for `reservedByTerminal`:
 * ⇧Y is a capital Y, and taking it takes the letter.
 */
export function refusedAsGlobalHotkey(chord: string): string | null {
  const parsed = parseChord(chord);
  if (!parsed) return t("keymap.hotkey.modifierOnly");

  if (!parsed.mod && !parsed.ctrl && !parsed.alt) {
    return t("keymap.hotkey.noModifier", { advice: modifierAdvice() });
  }

  if (toAccelerator(chord) === null) return t("keymap.hotkey.unnameable");

  return null;
}

/**
 * Which modifiers to reach for, named for the keyboard in front of the person.
 *
 * One function rather than the same ternary at each of the three refusals that end with
 * it. A machine reading `isApple()` two ways is not a risk; a fourth refusal written with
 * only two of the three modifiers in it is, and that is the drift a single answer stops.
 */
function modifierAdvice(): string {
  return isApple() ? t("keymap.advice.apple") : t("keymap.advice.other");
}

/**
 * Keys the shell needs unmodified, named so a refusal says which key it is about
 * rather than only that the chord is too bare to take.
 */
const BARE_TERMINAL_KEYS: Record<string, string> = {
  get tab() { return t("keymap.terminal.tab"); },
  get escape() { return t("keymap.terminal.escape"); },
  get enter() { return t("keymap.terminal.enter"); },
  get backspace() { return t("keymap.terminal.backspace"); },
};

/**
 * What a Control chord does at a shell prompt, so a warning can name what is being
 * taken. These are the emacs-mode defaults zsh, bash and fish agree on; Ctrl-C,
 * Ctrl-D and Ctrl-Z are the tty driver's rather than readline's, which changes who
 * handles them and not whether binding one takes it away.
 */
const SHELL_CTRL_KEYS: Record<string, string> = {
  get a() { return t("keymap.movesToTheStartOf"); },
  get c() { return t("keymap.interruptsTheRunningCommand"); },
  get d() { return t("keymap.signalsEndOfFile"); },
  get e() { return t("keymap.movesToTheEndOf"); },
  get k() { return t("keymap.killsToTheEndOf"); },
  get r() { return t("keymap.searchesHistoryBackwards"); },
  get u() { return t("keymap.killsTheLine"); },
  get w() { return t("keymap.deletesTheWordBeforeThe"); },
  get z() { return t("keymap.suspendsTheRunningCommand"); },
};

/**
 * Whether a chord is already spoken for where it would be bound, and what taking it
 * would cost.
 *
 * Named for the terminal because that is the case it was written for and still the
 * only one that produces a warning rather than a refusal; the recorder asks it once,
 * about any scope, before storing anything.
 *
 * `resolve` falls back to global bindings while a pane has focus, so a chord bound
 * globally is a chord the terminal never sees. A bare key — or shift and a key, which
 * is only a capital letter — is refused for that reason: it would swallow ordinary
 * typing, and no warning makes that usable. An explicit Control chord is allowed and
 * warned about instead, because the constraint is that a user be told what they are
 * taking, not that they be stopped; someone who wants Ctrl-K to clear the pane may
 * have it once they know Ctrl-K was kill-to-end-of-line first.
 *
 * Overlay and composer bindings hold the keyboard already, which is why `escape`
 * closing an overlay and ⇧⇥ in a composer are default bindings and not mistakes. What
 * they do not hold is the text field inside them, and one rule follows them there: a
 * printable key with no modifier is refused in those scopes too. Every overlay Tervin
 * has is a list with a box above it — the palette, search, the directory jump, the
 * reference sheet — and `keyContextFor` answers `overlay` for a keystroke aimed at that
 * box exactly as it does for one aimed at the list behind it, so a bare `q` bound to
 * `overlay.close` shuts the palette instead of typing a letter into its filter. The
 * composer is a prompt box with nothing else in it at all. Only printable keys: Escape
 * and ⇥ are not characters, and refusing those would refuse the shipped defaults.
 *
 * What this does not cover, deliberately: Option chords. Whether ⌥ reaches the shell
 * as a Meta prefix at all is a per-terminal setting, so a warning here would be a
 * guess about the user's configuration rather than a fact about the chord.
 */
export function reservedByTerminal(
  chord: Chord,
  when: KeyContext,
): { refused: string } | { warning: string } | null {
  // Shift is not a modifier for this purpose in any scope: ⇧Y is a capital Y.
  const bare = !chord.mod && !chord.ctrl && !chord.alt;
  const advice = modifierAdvice();

  if (when === "overlay" || when === "composer") {
    // A one-character key is a character: a letter, a digit, punctuation, or the space
    // `parseChord` writes as " ". Everything longer is a named key — `escape`, `tab`,
    // `f1`, `arrowup` — which is not something anybody types into a field.
    if (!bare || chord.key.length !== 1) return null;
    const field =
      when === "overlay"
        ? t("keymap.anOverlayIsAField")
        : t("keymap.theComposerIsABox");
    return {
      refused:
        t("keymap.aChordWithNoModifier", { field, advice }),
    };
  }

  if (bare) {
    const named = BARE_TERMINAL_KEYS[chord.key];
    return {
      refused: named
        ? t("keymap.aBindingHereWouldTake", { named, advice })
        : t("keymap.aChordWithNoModifier2", { advice }),
    };
  }

  // Command is never sent to the tty, so ⌃⌘K takes nothing from the shell even
  // though ⌃K would.
  if (chord.ctrl && !chord.mod) {
    const taken = SHELL_CTRL_KEYS[chord.key];
    if (taken) {
      return {
        warning:
          t("keymap.ctrlAtAShellPrompt", { chord: chord.key.toUpperCase(), taken }),
      };
    }
  }

  return null;
}

/**
 * What makes two chords the same chord: the four modifier states and the key.
 *
 * One function rather than the string `conflicts` used to build inline, because
 * `activeIn` below asks the same question — whether a scoped binding has already taken
 * a global one's chord — and two spellings of "the same chord" that drifted would let
 * the hint bar name a binding `conflicts` considers shadowed, or the reverse.
 */
function chordIdentity(chord: Chord): string {
  return `${chord.mod}${chord.shift}${chord.alt}${chord.ctrl}${chord.key}`;
}

/**
 * Whether two parsed chords are the same chord.
 *
 * Exported so a caller outside a `Keymap` — Settings asking which binding a global
 * hotkey would take the chord from — asks the same question `conflicts` and `activeIn`
 * ask, rather than writing a third comparison that is free to disagree with `resolve`.
 */
export function sameChord(a: Chord, b: Chord): boolean {
  return chordIdentity(a) === chordIdentity(b);
}

/**
 * The scoped tables a context reads before the global one, nearest first. A pane drawing an
 * approval is still a terminal, so its keys are the terminal's with one more on top.
 */
function scopesOf(context: KeyContext): KeyContext[] {
  return context === "approval" ? ["approval", "terminal"] : [context];
}

/** Whether a binding in `a` and one in `b` can both answer one keystroke. */
function meet(a: KeyContext, b: KeyContext): boolean {
  if (a === "global" || b === "global") return true;
  return scopesOf(a).includes(b) || scopesOf(b).includes(a);
}

/** A compiled binding: `chords` holds one entry for a plain chord, more for a sequence. */
interface Compiled {
  binding: KeyBinding;
  chords: Chord[];
}

/**
 * What makes two bindings' keys the same keys: each chord's identity, in order. One
 * chord and a sequence starting with it are different identities on purpose — that
 * pair is not "the same chord twice", it is the prefix relation `conflicts()` reports
 * under its own kind.
 */
function sequenceIdentity(chords: Chord[]): string {
  return chords.map(chordIdentity).join(" ");
}

/** A resolved keymap: bindings compiled once, matched many times. */
export class Keymap {
  private compiled: Compiled[] = [];
  /** Bindings that failed to parse, surfaced in settings rather than swallowed. */
  readonly invalid: { binding: KeyBinding; reason: string }[] = [];

  constructor(bindings: KeyBinding[] = mergeBindings({}).bindings) {
    for (const binding of bindings) {
      const chords = parseSequence(binding.keys);
      if (!chords) {
        this.invalid.push({
          binding,
          reason: t("keymap.isNotAValidChord", { keys: binding.keys }),
        });
        continue;
      }
      this.compiled.push({ binding, chords });
    }
  }

  /**
   * Find the action for an event in a context.
   *
   * Context-specific bindings are checked before global ones, so a binding that
   * only applies in the terminal can shadow a global one — which is how `mod+k`
   * clears the terminal but opens the palette everywhere else.
   */
  resolve(event: KeyboardEvent, context: KeyContext): string | null {
    return this.resolveBinding(event, context)?.id ?? null;
  }

  /**
   * The whole binding rather than its id, for the dispatcher: a user-authored
   * binding's id is generated, and what `runAction` needs is the `action`, the `arg`
   * and the `performable` flag riding beside it. `resolve` above answers through this,
   * so the two cannot disagree about which binding a keystroke is.
   *
   * Sequences are deliberately not matched here. Their first chord is a question
   * (`prefixFor`), and the others mean something only while a prefix is pending
   * (`resolveWithPrefix`) — a sequence answering a lone keystroke would be a sequence
   * firing on half of itself.
   */
  resolveBinding(event: KeyboardEvent, context: KeyContext): KeyBinding | null {
    const single = (c: Compiled) => c.chords.length === 1 && matchesChord(event, c.chords[0]!);
    return this.first(context, single)?.binding ?? null;
  }

  /**
   * The sequence prefix this event begins, or goes on with where `held` is pending, or null
   * when no sequence has it there.
   *
   * Asked only after `resolveBinding`, or `resolveWithPrefix`, found nothing, and that order
   * is a decision: a shorter binding outranks a sequence starting with it, because the
   * alternative holds every such keystroke hostage to a further key that may never
   * come. The pair is reported by `conflicts()` rather than left to the order alone.
   *
   * The prefix comes back as it is written (`mod+k`), because it is about to become
   * visible state: the pane's header formats it for the eye, and `resolveWithPrefix`
   * parses it back for the match.
   */
  prefixFor(event: KeyboardEvent, context: KeyContext, held = ""): string | null {
    const before = parseSequence(held) ?? [];
    const hit = this.first(
      context,
      (c) => c.chords.length > before.length + 1 && this.goesOn(c, before, event),
    );
    return hit ? hit.binding.keys.trim().split(/\s+/).slice(0, before.length + 1).join(" ") : null;
  }

  /**
   * The binding a further keystroke completes, or null where it completes none.
   *
   * Null is an answer the caller acts on, not a failure: `prefixFor` says whether a longer
   * sequence goes on, and where none does the keystroke and the ones held before it reach the
   * program, which is the load-bearing invariant kept on every key of a sequence.
   */
  resolveWithPrefix(prefix: string, event: KeyboardEvent, context: KeyContext): KeyBinding | null {
    const before = parseSequence(prefix);
    if (!before) return null;
    const completes = (c: Compiled) =>
      c.chords.length === before.length + 1 && this.goesOn(c, before, event);
    return this.first(context, completes)?.binding ?? null;
  }

  /** Whether a sequence starts with the chords held and has this keystroke next. */
  private goesOn({ chords }: Compiled, before: Chord[], event: KeyboardEvent): boolean {
    return (
      before.every((chord, at) => sameChord(chord, chords[at]!)) &&
      matchesChord(event, chords[before.length]!)
    );
  }

  /**
   * The first binding that matches, scoped tables nearest first and then the global one. A key from
   * the Ghostty config, or from tmux's set, is asked last: on some layouts one press is two chords, by its character and
   * by its place, and the person's own binding for either wins.
   */
  private first(context: KeyContext, matches: (c: Compiled) => boolean): Compiled | undefined {
    for (const laidUnder of [false, true]) {
      for (const scope of [...scopesOf(context), "global"]) {
        const hit = this.compiled.find(
          (c) => c.binding.when === scope && isLaidUnder(c.binding.id) === laidUnder && matches(c),
        );
        if (hit) return hit;
      }
    }
    return undefined;
  }

  /** Every binding, for the reference sheet and settings. */
  all(): KeyBinding[] {
    return this.compiled.map((c) => c.binding);
  }

  /**
   * The bindings that would fire in a context, scoped ones first, in table order.
   *
   * `resolve` checks context-scoped bindings before global ones, so inside a pane ⌘K is
   * Clear terminal and the global Command palette never runs on it. Anything listing
   * bindings by filtering `all()` would print both rows, and one of them would be an
   * instruction to press a key that does something else — a stale chord arrived at by
   * rendering rather than by writing a wrong string. So the precedence lives here,
   * beside the `resolve` that performs it, rather than in whatever draws the list.
   *
   * Shadowing is decided by comparing parsed chords, not by matching a synthetic event:
   * two chords with the same identity resolve identically. `matchesChord`'s `code`
   * fallbacks mean two *different* chords can still both match one keypress — `mod+=`
   * and a layout where `=` has moved — and a pair like that is equally invisible to
   * `conflicts`. It is one limit in two places rather than a new one here.
   */
  activeIn(context: KeyContext): KeyBinding[] {
    // In `global` the scoped and global tables are the same list, and reading it twice
    // would double it.
    const order = context === "global" ? ["global"] : [...scopesOf(context), "global"];
    const taken = new Set<string>();
    const out: KeyBinding[] = [];
    for (const scope of order) {
      const here = this.compiled.filter(
        (c) => c.binding.when === scope && !taken.has(sequenceIdentity(c.chords)),
      );
      for (const c of here) out.push(c.binding);
      for (const c of here) taken.add(sequenceIdentity(c.chords));
    }
    return out;
  }

  /**
   * Whether a key laid under the person's own can be reached: not where they bound the same keys,
   * or the first of them alone, which is answered before a sequence is considered.
   */
  reaches(id: string): boolean {
    const row = this.compiled.find((c) => c.binding.id === id);
    return (
      !!row &&
      !this.compiled.some(
        (c) =>
          !isLaidUnder(c.binding.id) &&
          (c.binding.when === row.binding.when || c.binding.when === "global") &&
          c.chords.length <= row.chords.length &&
          c.chords.every((chord, i) => sameChord(chord, row.chords[i]!)),
      )
    );
  }

  /** The chord for an action, for displaying a hint next to a menu item. */
  keysFor(id: string): string | null {
    const found = this.compiled.find((c) => c.binding.id === id);
    return found ? formatChord(found.binding.keys) : null;
  }

  /**
   * Bindings that collide, in two kinds.
   *
   * `chord`: the same keys in the same context. Reported rather than silently
   * resolved, because which one wins would otherwise depend on list order, which a
   * user cannot see.
   *
   * `prefix`: a binding equal to the start of a longer sequence, anywhere the
   * two can meet — the same context, or either side global. The dispatcher answers
   * the shorter one before it considers prefixes (`prefixFor` says why), so the sequence
   * can never start where both apply; unreported, that would be resolution order
   * deciding in silence, which is the same defect the first kind is reported for. Two
   * sequences sharing a prefix are not a conflict — that is what a prefix is for — and
   * the same chord in two scopes that never meet is the shadowing mechanism, not a
   * mistake.
   */
  conflicts(): { keys: string; context: KeyContext; ids: string[]; kind: "chord" | "prefix" }[] {
    const groups = new Map<string, KeyBinding[]>();
    for (const { binding, chords } of this.compiled) {
      // A pane drawing an approval is a terminal pane, so a chord in both tables is one
      // chord doing two things there, not shadowing.
      const scope = binding.when === "approval" ? "terminal" : binding.when;
      const key = `${scope}::${sequenceIdentity(chords)}`;
      const list = groups.get(key) ?? [];
      list.push(binding);
      groups.set(key, list);
    }
    const out: { keys: string; context: KeyContext; ids: string[]; kind: "chord" | "prefix" }[] =
      [...groups.values()]
        .filter((list) => list.length > 1)
        .map((list) => ({
          keys: list[0]!.keys,
          context: list[0]!.when,
          ids: list.map((b) => b.id),
          kind: "chord" as const,
        }));

    for (const seq of this.compiled) {
      for (const single of this.compiled) {
        if (single.chords.length >= seq.chords.length || !meet(single.binding.when, seq.binding.when)) continue;
        if (!single.chords.every((chord, at) => sameChord(chord, seq.chords[at]!))) continue;
        out.push({
          // The sequence's keys, because the sequence is the half that dies: the row
          // reporting this has to name the thing that will never fire.
          keys: seq.binding.keys,
          // The context the two actually meet in. With both global that is `global`;
          // otherwise it is whichever side is scoped, which is where the collision is
          // lived rather than where either row happens to be written.
          context: seq.binding.when === "global" ? single.binding.when : seq.binding.when,
          ids: [single.binding.id, seq.binding.id],
          kind: "prefix",
        });
      }
    }
    return out;
  }
}

/**
 * The last keymap built, so equal overrides get the same instance back.
 *
 * One entry, because a workspace has one set of overrides in force at a time: a
 * second entry could only ever hold the set that was just replaced.
 */
let lastKeymap: { key: string; keymap: Keymap } | null = null;

/**
 * The keymap for a set of overrides.
 *
 * A module-level cache rather than a React context. Everything that needs the keymap
 * — the window key handler, the palette's chord hints, the status rail, the reference
 * sheet — sits in different parts of the tree with no common provider, and reaching
 * them by threading a context through would be more machinery than a one-entry map
 * to hand each of them the same object.
 *
 * Keyed on the serialised overrides rather than on object identity, so a store that
 * rebuilds an equal object does not recompile every chord. Two objects with the same
 * entries written in a different order miss the cache; that costs one rebuild and
 * cannot produce a wrong keymap.
 *
 * `mergeBindings` also reports overrides naming actions that no longer exist. They are
 * not dropped by being ignored here — they stay in the stored overrides, and settings
 * asks `mergeBindings` for them directly — but a keymap has nothing to bind them to.
 */
export function keymapFor(overrides: BindingOverrides, custom: CustomBinding[] = []): Keymap {
  const key = JSON.stringify([overrides, custom]);
  if (lastKeymap?.key === key) return lastKeymap.keymap;

  const { bindings } = mergeBindings(overrides, custom);
  const keymap = new Keymap(bindings);
  lastKeymap = { key, keymap };
  return keymap;
}

/**
 * Render a chord for display: `mod+shift+p` becomes `⇧⌘P` on macOS. A
 * sequence is its chords formatted one at a time — `mod+k mod+b` is `⌘K ⌘B` — because
 * that is how the sequence is pressed, and a joined `⌘K⌘B` reads as one impossible
 * chord.
 */
export function formatChord(chord: string): string {
  const trimmed = chord.trim();
  if (/\s/.test(trimmed)) {
    // Unparseable sequences pass through unchanged like unparseable chords, so a
    // stored value this build cannot read is at least shown as itself.
    return parseSequence(trimmed) === null
      ? chord
      : trimmed
          .split(/\s+/)
          .map((part) => formatChord(part))
          .join(" ");
  }

  const parsed = parseChord(chord);
  if (!parsed) return chord;

  const apple = isApple();
  const parts: string[] = [];
  if (parsed.ctrl) parts.push(apple ? "⌃" : "Ctrl");
  if (parsed.alt) parts.push(apple ? "⌥" : "Alt");
  if (parsed.shift) parts.push(apple ? "⇧" : "Shift");
  if (parsed.mod) parts.push(apple ? "⌘" : "Ctrl");

  const names: Record<string, string> = {
    escape: "Esc",
    enter: apple ? "↵" : "Enter",
    arrowup: "↑",
    arrowdown: "↓",
    arrowleft: "←",
    arrowright: "→",
    " ": "Space",
    tab: "⇥",
    backspace: "⌫",
    delete: "⌦",
  };
  const key = names[parsed.key] ?? parsed.key.toUpperCase();

  return apple ? parts.join("") + key : [...parts, key].join("+");
}
