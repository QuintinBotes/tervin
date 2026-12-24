# Tab groups (#572)

Tab colour shipped in #617; this adds grouping, the smallest complete version.

- A tab carries `group?: string` and `groupCollapsed?: boolean`, saved in the session snapshot
  beside `colour` (`SavedTab.group`, `SavedTab.groupCollapsed`). No version bump: both are
  optional, an older build ignores them, and a value that is not a non-empty string (or, for the
  collapse, not `true` on a grouped tab) is dropped on read.
- Joining or leaving moves the tab after the group's last tab, so a group stays one run.
- The strip draws the group's name before each run as a button that collapses and expands it.
  Collapsed, the run hides except the selected tab and any tab that wants you.
- The tab menu: "Group…" (the rename field, naming the group; empty takes it out), "Group: <name>"
  per other group, "Leave group".
- Agents: three ctl window verbs on the `rename-tab` / `focus-tab` pattern, each rated Low
  (`ControlEffect::Shows`), audited and put to Tervin Rules as itself: `group-tab --pane <id>
  <name>`, `collapse-group --pane <id>`, `expand-group --pane <id>`. The name is cleaned as a
  tab name is. Parity rows added.

Protected surfaces touched: the ctl socket's verb surface (three new verbs, no change to an
existing one) and the saved session format (two optional fields). One Codex review of the built
diff.
