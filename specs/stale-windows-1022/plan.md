# One window never writes back what another changed (#1022)

Every window keeps its own copy of the appearance record, the changed keys, the custom keys, the
palettes and the settings history, and wrote the whole of it on every change. A window that had not
heard of a change in another one wrote the old value back.

## The host merges

One new command, `settings_merge(key, change)`. A `change` is one of two shapes:

- `fields`: `set` is merged into the stored object, inner objects too; `drop` names fields to take
  out; `drop_if` takes one out only while it holds the value given; `absent` is written only where the
  row has no such field.
- `list`: `put` and `drop` are entries, told apart by the field named in `by` (or by the whole
  entry without one). An entry that is there is replaced in its place. A new one goes to the
  end, to the front, or to the place of the first one dropped.

It reads the row, changes it, stores it and writes `settings.toml`, all under the lock
`settings_set` takes, and it refuses the keys `settings_set` refuses. So a window cannot write an old
value of a setting it did not change, whatever it has on screen.

`absent` exists for two fields, `theme` and `readouts`: a record without them is read as one from an
old build, whose theme came from the palette. A whole-record write always had them.

It is used for the appearance record, the changed keys, the custom keys, the palettes, the named
sets, the settings history, and the hosts a clipboard write is always allowed from. The last is not in
the issue, but a window with an old list gave a revoked host its permission back in the same way.
`settings_set` stays for rows that hold one value.

## The other windows hear it

After the store, the host sends `settings://changed` with the row's key to every other window, from
`settings_merge` and from `settings_set`. A window reads that row again with the reader a launch uses.

- It waits for its own writes of that row first, and reads again if one began meanwhile. So it never
  replaces a newer value on its own screen, and needs no second copy of the merge.
- What a control does beside the setting, the other window does too. That paste history went off is in the
  event itself, so the list is emptied also when it went on again at once. The Ghostty switch reads or
  lets go of the config. Covering secrets already follows the store,
  and terminals kept running, pausing agents and the saved session are read from the row by the host.
- The quick terminal listens too, and now also to a saved `settings.toml`.

## One history row per change

- The window where the change was made records it. A reread records nothing.
- A saved `settings.toml` is no window's change, so the host names one window in
  `config://reloaded`, and that one records.
- A row is added to the stored list under the lock, and never the whole list, and the
  other windows read the list again.

## Not done

No versions, no general sync. Two windows that change the same setting at the same moment keep the
last one stored. Rows that are state and not settings (column widths, what is open, workflow runs)
stay as they are.

## Proof

- Rust: two callers with an old copy against the function the command calls, with a real store and a real
  `settings.toml`; the same from two threads; the reserved keys; the naming of one recorder.
- Window: two copies of the store module on one stand-in host. The stand-in's merge and the host's
  answer the same cases file, so they cannot drift apart.
