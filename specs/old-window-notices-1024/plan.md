# An old window never switches a notice back (#1024)

What the review of #1022 left out. It uses what #1022 built, `RowChange`, `settings://changed` and
`settingsrows.ts`, and adds no second mechanism.

## Notification settings

- `notification_settings_save` takes a `RowChange` instead of the whole record. It keeps its own row:
  `settings_set` and `settings_merge` still refuse the key.
- The host merges under the settings lock, onto what it reads now. The result must be a record of
  notification settings, or nothing is stored. An unreadable row is the defaults, as before.
- The other windows hear `settings://changed` and read again. A page waits for its own writes first.

## A `settings.toml` saved less than a second ago

The file is applied up to a second after it is saved. In that time a window can change something.

- **A readout.** Only the switches that moved go into the file, and not the whole table. What the host
  itself adds to an incomplete row (`absent`, and the notice defaults) is not written into the file.
- **A key that was reset.** The file is read while the lock is held. Before, a text read just before
  the reset could be applied just after it.

## Proof

Rust, against the real functions with a real store and a real file: command text switched off stays off
when a window with an old copy changes another notice; a readout, a sound and a theme saved in the file and not yet
applied survive a change in a window; a reload that waited for a reset does not bring the key back.
