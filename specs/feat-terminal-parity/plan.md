# feat-terminal-parity: the protected part

One change touches a protected surface: the IPC command `theme_import` (`read_theme_file` in
`crates/tervin-app/src/commands.rs`).

## What changes (#337)

Before, a Ghostty config (a theme's colour lines plus `font-size = 14`) was refused with the
generic "not a theme file" sentence, so the person was never told which line stopped it. The
editor's own reader names the key, but the host never let such a file through to it.

Now, when `ghostty_colours` and `itermcolors_colours` both refuse a file, `ghostty_stray_option`
looks for the first non-colour key, and the refusal names it. The error code stays
`not_a_theme`, and nothing is returned to the webview but the error.

A refusal says what stopped the file only when:
- every non-blank, non-comment line is `key = ...`;
- the key is a lowercase `[a-z][a-z0-9-]*` of at most 64 bytes, as Ghostty spells options;
- the file also sets at least one Ghostty colour key.

The key itself is repeated only when it is in `GHOSTTY_OPTIONS`, a fixed list of common
Ghostty options; any other key is placed by its line number, because a key is text from the
file and can be a token (review round 1, P1, fixed). A value is never named. Any other shape (an `.env` with uppercase keys, an ssh key, a file
with no colour key) gets the generic sentence as before.

## Not protected (no review needed)

- #337 UI: both foreign readers say which colours they read and did not keep.
- #338: `@xterm/addon-unicode-graphemes` 0.4.0 behind an Appearance switch, default off.
- #332: not built. `@xterm/addon-image` 0.9.0 has no kitty support; it needs a version change.
