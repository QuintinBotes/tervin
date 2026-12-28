# Plan: spaces, and docked and floating panes (#930)

The owner decided on 2026-12-27 that Tervin gets both. `design.md` beside this file argued against them; its
survey of what existed on 2026-12-26 still holds, its recommendation does not.

## What each is for

| Thing | For |
|---|---|
| Space | A whole strip of tabs with a name: its own order, pins, groups, docked panes and last tab. Another space is out of sight whole. A tab group is a name on neighbouring tabs of one strip, and hides nothing until it is collapsed |
| Docked pane | One thing to keep in view while changing tabs: a dev server, a test run. It stands at the left, right or bottom, beside every tab of its space |
| Floating pane | One thing to look at over one tab without giving up its layout: a REPL, `man`, a quick command. It goes with that tab |

**A person who never uses them sees nothing new.** No space is made at launch and nothing is drawn while tabs
are in fewer than two. A new tab is a new terminal in the space on screen, never a new space. The saved session
is byte for byte what it was.

## The model

A docked or floating pane is a **tab record with a place of its own** (`Tab.aside`), kept in `tabs` after the
strip's tabs and never drawn in the strip. So it holds a tree, not a pane in a list; splitting one splits its small
tree; and every rule that finds a pane by walking `tabs` (closing, saving, the bell, the waiting chord, undo,
`ctl`) finds it with no change. Where it stands is `{kind: "float", over, box}` or `{kind: "dock", side, size}`,
`box` and `size` as shares of the well, so a resized window keeps them.

`Tab.space` is the id of a space, and `spaces` the ids and names in order. **The space on screen is not a second
fact: it is the active tab's.** So everything that already brings a pane forward (⌥⌘U, a banner's click, the
waiting slot) brings its space with it. A space lasts as long as it holds a tab, as a group does.

`settle` (`ui/src/lib/spaces.ts`) runs inside every write to the store and keeps five rules, so no action has to:

1. While there are spaces, every tab is in one: a new tab is in the space on screen, a floating pane in its tab's.
2. `tabs` holds each space's tabs together, its pins first and its docked and floating panes last.
3. A floating pane whose tab went becomes a tab. So does a docked pane when its space has no tab left. **Closing a
   tab never ends a floating pane's shell**, which the close question did not name.
4. When what had the keyboard goes, the keyboard stays in the same space, and goes from a floating pane to its tab.
5. The last tab in front of each space is remembered.

One dock stands at a side of a space. Docking a second pane there joins it; one that a layout or a damaged file
brings opens as a tab. A tab group belongs to its space, so two spaces can each have a "build".

**Nobody types into a terminal they cannot see.** A floating pane that would cover the pane with the keyboard, with
less than a tenth of it showing, is not drawn until the keyboard goes back to it. A pane covered that much by
another has not been looked at, so what it asks is announced and counted as in a tab behind (`stacked`).

## Moving never restarts

A pane that changes trees is marked first (`beginPaneMove`), as a split or a detach marks it, so its PTY and its
xterm stay. A pane alone in its tab or its floating box keeps its tab record and its place in the document, so it
is not mounted again at all. A tab in a space out of sight is `display: none`, as a tab behind another is.

## Actions

⇧⌘W closes the strip's selected tab also with the keyboard in a pane floating over it; ⌘W closes the pane.

| Action | Default chord | What |
|---|---|---|
| `pane.float` | ⌥⇧⌘F | Float the pane over its tab, or put a floating one back |
| `pane.dock.left`, `.right`, `.bottom` | none | Dock it there, or put it back where it is docked there |
| `pane.focus.beside` | ⌥⌘O | The keyboard to the next floating or docked pane, and back to the tab |
| `space.new` | ⌃⌘N | A new space with one new terminal in it |
| `space.next`, `space.prev` | ⌃⌘] and ⌃⌘[ | The space beside this one |

⌃⌘ and ⌥⌘ chords are never sent to a program. (⌥⌘F was the first choice and is the editor's find and replace.) The chords for moving and resizing a pane move and resize a floating
box, and the resize chords a dock, where the tree has nothing of its own to do. ⌥⌘ and an arrow steps out of the
tab into a dock on that side. The palette also has a row for each space, for renaming one, and for moving a tab.

By pointer: a bar on each floating and docked box moves it, and a corner or an edge resizes it. A pane's header
dropped on the outer edge of the well docks it, and dropped with ⌥ held floats it. A tab or a pane dropped on a
space's name goes there. A docked or floating pane dropped on a tab joins it.

## Undo

Float, dock, move, resize of a box, and moving to a space are recorded with the trees (`layoutundo.ts`). A place is
compared and put back only by a change that moved it, so making a space does not spoil the older steps. Making,
renaming and going to a space are not layout changes and are not recorded.

## Refused, with a reason on the notice rail

- Floating the only pane of a tab, and docking the only tab of a space: nothing would be left under it.
- Any of it for a pane tmux arranges (#967): tmux has no such place. A tmux tab can move to another space whole.

## Saved

`SavedTab` gains `space`, `aside`, `id` (only where something floats over it) and `spaceFront`; the snapshot gains
`spaces`. All are optional and written only when set, and `SESSION_VERSION` does not move: an older file has none
and reads as it did, and an older build reads a newer file and draws a docked pane as a tab. Kept terminals (#992)
come back by `backendId`, which is per pane and does not change. A layout keeps its docked and floating panes and
opens in the space on screen. A committed layout opens them as tabs: its review lists tabs and panes only.

## Outside control

No verb floats, docks or moves a pane, makes a space or changes the one on screen. The window refuses, and says so:
`focus-pane` and `focus-tab` for a pane in another space, and a close that would end the space on screen.

## With another window, layouts and tmux's order

A tab moved to another window (#980) leaves its space and its place behind: both windows count their tab ids from
one, so `over: "tab-1"` would name an unrelated tab there. A floating or docked pane arrives as a tab, in the space
on screen. Moving a tab leaves what floats over it here, as a tab, as closing it does. "Move tab to new window"
takes the strip's tab, also while a pane that floats over it has the keyboard.

A layout opens in the space on screen, with what floated and was docked there again; one with several windows (#982)
does so in each. `front` in its file is the tab in front in a window, so a space's own is `spaceFront`.

tmux knows no spaces, so a drag is asked of it against the session's tabs in the same space (#1005).

## Protected surface

Two IPC payloads change. `pane_places` gains an optional `at`: where a pane is in the window's words, for a pane
that "tab 2, pane 1" does not describe. The host cleans it as it does a program's text and uses it in the banner and
the quit question. `tab` stays unique in a window, because `ctl_tab_of` reads "in one tab" from it.
A row of `kept_terminals` gains the same optional `at`, added after the review, so that Settings names the place of a
kept terminal in another space.
No command is added and no SQLite schema changes.
