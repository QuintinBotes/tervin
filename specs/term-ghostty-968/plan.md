# Use the person's Ghostty config (#968)

## What is protected here

One new IPC command, `ghostty_config`, with no parameters. Nothing else that is protected changes:
no schema, no rule, no hook. The existing `settings_set` stores one more field of the appearance
record, `ghosttyConfig`, and one more unowned row, `ghosttyKept`. The host writes one row at
launch, `firstRun`.

## What the command does

It reads Ghostty's own config files and answers with their lines. It never writes, creates or
watches them, and starts no program.

- Order, from Ghostty's documentation and `loadDefaultFiles`: `$XDG_CONFIG_HOME/ghostty/config`,
  then `config.ghostty` beside it, then the same two names in
  `~/Library/Application Support/com.mitchellh.ghostty` on macOS. The website lists the two names
  the other way round; the released code (1.3.0 and 1.3.1) loads `config` first, so
  `config.ghostty` wins, and that is what is followed.
- `config-file` is read after every default file, in the order written, and one read from an
  included file goes to the end of the queue. `?` makes a missing file silent, also inside
  quotes (its documentation says quotes keep a literal `?`; in a file its line reader takes the
  quotes off first); an empty value clears the list; a relative path is relative to the file naming it;
  `~/` is home. A file is read once, so a cycle ends at its second mention, which is said.
- `theme` is looked for as an absolute path, then in the config folder's `themes`, then in
  Ghostty.app's. A name with a slash in it is refused, as Ghostty refuses it.

## What it may answer with

The file is untrusted, and `config-file` and `theme` can name any file the person can read, so the
answer is what decides whether this is a way to read a file into the window.

- Regular files only, opened without waiting on a pipe and checked on the open handle.
- 256 KiB a file, 4,096 characters a line, and 32 files and 2,000 setting lines in all, themes included.
- A line's name is sent only when it is one of Ghostty's documented option names, a fixed list in
  `ghostty_options.txt`. Any other line is a line number and "not a Ghostty setting".
- A line's value is sent only for the options Tervin reads. Colours are sent only as `#rrggbb`.
- For a key binding, the trigger and the action's name are sent. The action's parameter is sent only
  for the actions Tervin maps, so what `text:` would type stays in the host. Any other parameter
  leaves its `:` behind, because Ghostty refuses `close_surface:x`.
- A read error names the file and quotes nothing from it.

## What the window does with it

`ui/src/lib/ghostty.ts` turns the lines into values, keys and a list of lines not used with the
reason. The values are drawn over the appearance record and never stored in it: `setAppearance`
stores the person's own record. When the switch first goes on, a field is Tervin's own when it
differs from the default. From then on (`ghosttyUsed`) the stored record leaves the others out, so a
field in it or in `settings.toml` is one the person set, also when it is the default. Keys are extra bindings under the person's own;
one takes a chord from a Tervin default and never from a chord the person set. An action that would
type text or start something is never mapped.

## The switch

`ghosttyConfig` in the appearance record, also in `settings.toml`. A first launch of Tervin on this
machine that finds a config turns it on and says so. Anyone who already used Tervin is told once
that it can be turned on, and nothing changes until they do. `firstRun` is what tells the two
apart: whether the workspace database was there before this launch opened it. The launch waits one
second for the config and no longer, so a disk that does not answer cannot hold the first pane back.

Turning it on from `settings.toml` loosens nothing: that file can already set each of these values
and move these chords, and the two chords it may not set are not in the mapping either.

## Out of scope

Padding: Tervin has no such setting, so the lines are listed as not used. Watching the file: Settings
has a button that reads it again, and it is read at every launch.
