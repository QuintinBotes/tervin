**Five P2 findings and one P3. No P1 found.** I reviewed the working-tree diff, including the small CLI wording correction made since `built.diff` was saved.

## Findings

### P2 — Group changes can escape session autosave

`ui/src/App.tsx:1035–1052`

The layout change detector omits both `group` and `groupCollapsed`. The snapshot writer handles them correctly, but changing them alone never schedules a save.

**Reproduction:** Let an idle single-tab workspace finish its initial save. Assign the tab to `api`, collapse it, and wait beyond the 1.2-second debounce. No save occurs. An unexpected termination before another save restores the previous arrangement.

I reproduced this with a `workspaceSave` spy. Renaming the same tab subsequently triggered a save.

**Fix:** Include both fields in `layoutKey`.

### P2 — Moving a tab to a new group splits its previous group

`ui/src/lib/store.ts:7213–7218`

**Reproduction:** Start with `[A:api, B:api, C:api]`. Use Group… on B and enter `web`.

The result is `[A:api, B:web, C:api]`. The strip renders two `api` buttons, each controlling both runs and reporting the same total membership.

When the destination group does not exist, the insertion logic falls back to the original index, ignoring the group being left. This contradicts the plan's contiguous-group requirement.

**Fix:** When creating a new group from an existing group, insert after the last remaining member of the previous group.

### P2 — Reassigning the same group changes order or expands it

`ui/src/lib/store.ts:7208–7218`

**Reproduction:**

- With `[A:api, B:api]`, open Group… on A and press Return without editing. The order becomes `[B:api, A:api]`.
- With a single collapsed member of `api`, issue `group-tab --pane <id> api` again. The group expands.

The selected tab is removed before calculating both the insertion point and inherited collapse state. A singleton consequently loses its collapse state.

**Fix:** Return without changing state when the normalized name equals the tab's existing group.

### P2 — Joining a collapsed group loses keyboard focus

`ui/src/App.tsx:2114–2121, 2356–2366, 2415–2416`

**Reproduction:** With an existing collapsed `api` group, right-click an inactive ungrouped tab, choose Group…, type `api` and press Return.

The tab becomes hidden. The focus restoration effect searches for its now-absent button and silently fails. I confirmed `document.activeElement` becomes `<body>` while the active workspace tab remains unchanged.

**Fix:** When the edited tab is hidden, restore focus to its group's disclosure button.

### P2 — The expanded tab menu can put actions outside the window

`ui/src/App.tsx:2852–2857, 2881–2885, 2898`

**Reproduction:** In an 800px-high window, create 24 distinct groups and right-click an ungrouped tab. The menu has 32 rows. Its calculated top is `-48px`, and its actual rows occupy 1,024px before padding.

The menu assumes 26px rows despite rendering 32px rows, has no maximum height and provides no scrolling. Both Rename and Close can be outside the viewport. The new unbounded group list makes this a practical regression.

**Fix:** Bound the menu to the viewport, provide vertical scrolling and position it using its measured height.

### P3 — Conflicting saved collapse flags produce a misleading disclosure

`ui/src/lib/session.ts:511–513`, `ui/src/App.tsx:2336–2361`

Restore three otherwise valid tabs with these respective additional fields, with C active:

```json
[
  { "group": "api" },
  { "group": "api", "groupCollapsed": true },
  {}
]
```

The button reports expanded, yet B is hidden. Clicking once hides A as well. Clicking again reveals both. The contradictory flags also survive another snapshot write.

I reproduced this through restore, rendering and serialization. No panes are lost.

**Fix:** Normalize collapse state once per group during restore. Expanding inconsistent groups is the conservative default.

## Protected surfaces

| Area | Assessment |
|---|---|
| External control | The three new verbs follow the existing window-action path. Group names and tool names use the existing cleaner, and the actions receive `ControlEffect::Shows` → Low. I found no changed behavior in the existing verb dispatch. |
| Session parsing | Non-string and blank groups are dropped. Collapse requires literal `true` and a valid group. No group-related loss of tabs or panes found. |
| Older builds | Verified that the previous parser and restore planner accept a newer snapshot and preserve its tabs and panes. An older build will discard grouping metadata on its next save. |
| Tab reachability | The active tab and attention exceptions remain visible. Every collapsed run retains a disclosure button. I found no permanently hidden tab. |

## Verification

- 116 existing focused UI tests passed, alongside four additional in-memory review checks reproducing the identified behavior.
- 14 compiled Rust CLI and parity tests passed.
- The supplied Rust test log records the new socket integration test passing. I did not independently rerun the socket integration or full workspace suite.
- No repository files changed.

The persistence, ordering and keyboard-focus defects are sufficient to block this change.

**NO-GO**
---

## What was done (builder)

All six findings are introduced by this change; each is fixed, with a test in
`ui/src/app.tabtitle.dom.test.tsx` that failed before the fix.

1. P2 autosave: `layoutKey` in `App.tsx` now watches `colour`, `group` and `groupCollapsed`
   (`colour` was missing since #617). Test `a_group_change_alone_is_saved`.
2. P2 split group: a tab leaving for a new group goes after the last tab of the group it left.
   Test `joining_its_own_group_changes_nothing_and_moving_to_a_new_one_keeps_the_old_one_whole`.
3. P2 same group: `setTabGroup` to the tab's own group changes nothing. Same test.
4. P2 focus: a tab hidden by joining a collapsed group gives the keyboard to the group's button.
   Test `a_tab_hidden_by_joining_a_collapsed_group_gives_the_keyboard_to_the_group`.
5. P2 menu off-screen: the tab menu uses its real 32px rows, stays at least 8px from the top
   and scrolls within the window. Test `a_menu_with_many_groups_stays_inside_the_window_and_scrolls`.
6. P3 disagreeing flags: the strip reads a group's collapse from its first tab, for the button
   and for hiding alike. No test of its own.
