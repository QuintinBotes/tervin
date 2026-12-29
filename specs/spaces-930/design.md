# Do workspaces need spaces, and panes a dock? (#930)

**Superseded**: the owner decided on 2026-12-27 that Tervin gets spaces, docked panes and floating panes, against
the recommendation below. [plan.md](plan.md) is what was built. What this note says is not there was not there on
2026-12-26 and is now; the rest is kept as the record of what was read then.

**Status**: a design for the owner, 2026-12-26. Code was read at `3f571fb8`; nothing
was run. What cmux does is taken from its own shipped guide (2.0.0) and was not tried. No code was copied.

## Recommendation

**Close #930. Build no spaces, no docked pane and no floating pane.** Windows and tab groups already do the
grouping, and a second window already does most of what a dock is for. One real gap turned up: a tab group
cannot be made, joined or left by a chord or from the command palette. That is a small issue of its own, below.

## What is there today

| Thing | What it holds | Where |
|---|---|---|
| Tab | One tree of panes | `ui/src/lib/store.ts:578-617` |
| Tab group | A name on neighbouring tabs. Collapsed, it hides them all except the tab on screen and any tab that wants you | `store.ts:7486-7513`; `ui/src/App.tsx:2441-2471` |
| Window | Its own tabs and panes, saved and reopened as its own session. Threads, the Board and the waiting list are shared by all windows | `docs/ARCHITECTURE.md:4165-4189` |
| Saved layout | Named tabs and splits, opened on purpose | `ui/src/lib/layouts.ts:1-39` |
| Terminal profile | Folder, shell, environment, theme and font for a pane | `ui/src/lib/api.ts:6230-6243` |
| Quick terminal | One shell that drops over any application and hides when you look away | `crates/tervin-app/src/quick.rs:1-19`, `:174-180` |

Moving a pane never restarts its shell (`ui/src/lib/panemove.ts:1-32`). Today that covers moves inside one
window. A pane or tab cannot move to another window, because its output is bound to the window that opened it
(`docs/ARCHITECTURE.md:4198-4199`).

## What a space would add

cmux documents a space as a named set of windows and workspaces, with its own colour, icon, theme, terminal
defaults and groups, and chords to switch between spaces.

| A space has | Tervin has | What is missing |
|---|---|---|
| A name around many tabs | A tab group | Nothing |
| Everything else out of sight | A collapsed group, or another window | One press for "only this group". Collapsing the others is a press each |
| Its own folder, shell and environment | Terminal profiles, and a new tab opens where the focused pane is (`store.ts:5136-5146`) | A default per group. Nobody has asked for it |
| Its own theme | A theme per profile; a colour per tab | Nothing worth a new idea |
| Many windows under one name | Nothing | Real, and no concrete use was found |

cmux needs the extra level because its window holds workspaces, each workspace holds panes and each pane holds
tabs. Tervin's window holds tabs and each tab holds panes. A space here would be a third name for "some of my
tabs", beside group and window. It would also have to answer what happens to its windows on close and quit,
which `window.rs` settles today for one window at a time (`crates/tervin-app/src/window.rs:128-141`).

It would not even separate projects. The project root is one for the whole process
(`crates/tervin-app/src/state.rs:1236`) and follows the focused pane. A "Work" space and a "Personal" space
would still share one Board, one Review and one root. That would look like a separation Tervin does not make.

## What a docked or floating pane would be for

| Use | Today | Is it enough? |
|---|---|---|
| Watch a dev server or a test run while changing tabs | A second window (⌘N) beside the first | Yes on a wide screen. In a full-screen window, no |
| Run one quick command over anything | The quick terminal | Yes |
| Keep an agent in view | The Agents panel (⌘B), and the waiting slot in the sidebar | Yes |
| Know that a command ended out of sight | It is announced (`App.tsx:2006-2016`) and its tab is marked | Yes |

The first row is the only case left, and only for one screen in full screen. The cost is high for it. A pane
would live outside every tab, and these all take a pane's place from its tab: focus by direction, zoom,
broadcast, saving, reopening, `ctl` verbs and the search for the next waiting pane (`store.ts:10062-10072`).
A floating pane is worse: it covers output, and in a terminal the covered part is where the answer is printed.

The owner has already answered two nearby questions. Both stand:

- 051 T051, non-terminal leaves in the pane tree: "not in this spec".
- 051 T052, `tervin ctl split`: "no".

## If something is built: tab groups in the command palette

**The smallest useful piece.** File it as its own issue; it does not need #930.

Today a group is made, joined or left only from the tab's right-click menu (`App.tsx:2643-2650`,
`:2960-2964`) or by a program through `ctl` (`App.tsx:916-921`). The command palette has no row for any of
it, and no chord does it either. Collapsing is a button in the strip.

Add rows to the palette, each calling a function that exists:

1. "Group this tab…", "Move this tab to group: <name>" and "Leave group".
2. "Collapse group: <name>", "Expand group: <name>" and "Collapse the other groups".
3. "Go to group: <name>", which selects its first tab.

**It touches** `ui/src/components/CommandPalette.tsx`, and `App.tsx` to open the name field. No new state, no
change to the saved format, no IPC, no protected surface.

**It must not break:**

- Panes stay a tree. None of these rows changes a tree, so no shell can restart.
- A waiting agent in a collapsed group is still announced. The waiting slot reads every Thread
  (`store.ts:10197-10235`), and a tab that wants you is never hidden (`App.tsx:2466-2471`).
- Old sessions and layouts still open. `group` is optional and a bad value is dropped
  (`ui/src/lib/session.ts:510-513`).

**Test**: with the keyboard only, group two tabs, collapse them, put an approval in one, and find that tab
drawn and the waiting slot naming the Thread.

One thing to decide there: a saved layout stores a tab's group, and opening the layout drops it
(`store.ts:8595-8602`). Recommended: keep it, so a layout comes back as a group.

## #930's "done when"

| Asked | Answer |
|---|---|
| Say what a space holds that a group does not | Defaults, a theme and several windows. Not enough to build |
| Say what a docked or floating pane is for | A log in view across tabs, in full screen, on one screen |
| Panes stay a tree; moving never restarts | Unchanged, because nothing moves |
| All from the keyboard; a waiting agent out of sight announced | The second holds today. The first does not, for groups: the issue above |
| Old layouts still open | Unchanged |

**What would reopen this**: the owner naming a log they keep losing behind tabs in full screen, or moving a tab
between windows being built, since a dock would need the same change to how output reaches a window.

## Not checked

- Nothing was run, in Tervin or in cmux. "Yes, that is enough" is a judgement, not a study of anyone's use.
- Whether macOS full screen with two Tervin windows side by side is good enough was not tried.
- Whether `ctl` groups were ever used by an agent is not known.
