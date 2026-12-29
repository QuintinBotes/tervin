# Settings from iTerm2, Terminal and Alacritty, and named sets (#1015)

## What is protected here

One new IPC command, `other_terminal_settings(app, choose)`. No schema, rule or hook changes. The
existing `settings_set` stores one more row that no command owns, `settingsSets`.

## What the command does

It reads one other terminal's settings on a press and answers what it found. It never writes, creates
or watches a file of theirs, and starts no program.

- `app` is one of three words. The page names no path. With `choose` the host opens the file dialog
  itself, so what is read is the standard place or what a person picked.
- Standard places: `~/Library/Preferences/com.googlecode.iterm2.plist`,
  `~/Library/Preferences/com.apple.Terminal.plist`, and the first of Alacritty's own list of places.
  An iTerm2 set to keep its settings in a folder of the person's is said, and that folder is not opened.
- Regular files only, 8 MB for a property list and 1 MB for TOML. A property list is read within a
  budget of nested levels, values and bytes, because a small binary one can name one value many times.
- Alacritty's `import` is followed five levels and 16 files deep, only to a file inside the folder of
  the config itself, after links. Any other is named as not read.
- A file that is not the application's is refused with a sentence that quotes nothing of it.

## What it may answer with

- A value only for a setting Tervin has, and only one `settings_file.rs` would take from
  `settings.toml`: the same kinds, bounds and font check (`settings_file::offered`).
- Colours only as `#rrggbb`. A key as a chord and the id of an action of Tervin's.
- A profile's name, folder, font, colours and command. The command is the one text of the person's
  that crosses, because it has to be read before it is taken.
- For anything else the name it has in the file and why it is left out. What a key would type, a
  trigger, a badge, a starting text and a variable's value stay in the host.

## What the window does with it

`ui/src/surfaces/settings/fromotherterminals.ts` compares with the settings in force and draws every line with a tick
or a reason. Nothing is taken until the press, and only the ticked lines. A profile's command has a
tick of its own, off. A key that would take another action's chord is not ticked. Taking goes through
the setters the controls use, so the settings history holds each former value. A palette and a
terminal profile are added beside the others and never replace one.

## Named sets

`ui/src/lib/settingssets.ts`. A set is a named copy of what the settings history covers, without how
much Tervin explains, the Ghostty switch and whether terminals keep running: so nothing
`settings_file.rs` keeps out can be in one. It is one `kv` row, `settingsSets`, and not in
`settings.toml`: that file is what is in force, merged field by field, and a set is a list of whole
copies. Switching changes only what differs, through the same setters. The history keeps the
whole of a press that began within its fifty, so a switch of more settings than that can be put back
too.

## Out of scope

Alacritty's old YAML form, iTerm2's dynamic profiles folder (choose the file), Terminal's background
pictures, and a set per project.
