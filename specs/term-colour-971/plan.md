# The command is coloured as it is typed, and a missing program is underlined (#971)

Pixels only. The window reads the typed line off its own terminal, as the inline suggestion does,
and draws xterm decorations over those cells. Nothing is written to the shell, the shell hooks are
not changed and no text on screen is replaced.

## The switch

`commandColours`, in Settings, Appearance and in `settings.toml`. **Off by default**: the prompt is
the shell's own until somebody asks for more, as with inline suggestions, and the underline has not
been measured on many people's configurations, which `docs/UNIVERSAL-INPUT.md` asks for before a
hint is shown unasked.

## The colours

`ui/src/lib/commandcolour.ts` cuts a line into programs, options, strings, paths and operators. It
is pure. `ui/src/terminal/promptcolours.ts` reads the cells from the shell's signed `133;B` to the
end of the typed text and keeps one decoration a span, in the pane's palette.

Nothing is drawn when: the switch is off; the shell is not zsh or bash; a command is open (`133;C`,
which covers a password question, a nested shell and a remote one); the pane reads input it does not
echo; the alternate screen is up; the cursor has left the typed line; any typed cell already has a
colour or an attribute; or the shell loaded a highlighter (`zsh-syntax-highlighting`,
`fast-syntax-highlighting`, `ble.sh`).

## The underline, and the protected surface: one IPC command

`program_missing { name, shell, cwd } -> bool`. No existing command resolves an arbitrary name:
`shell_complete` starts a shell for each question and can run `<command> --help`, and the rest take
no name. `true` is "proven absent" and `false` is everything else, "cannot tell" included, so a
caller cannot mistake one for the other.

The evidence is the person's own zsh. The first question starts one, as a login shell the way a pane
does, on a thread of its own, with ten seconds and 4 MiB, and asks it for every alias, function,
program, builtin, reserved word and suffix alias, its PATH and its `ZDOTDIR`. That is once in the
life of the process, and never while the switch is off. Until it has answered, and for good if it
does not, the answer is `false`. (The first build used the alias snapshot; the review showed three
names that misses. See review-round1.md.)

It answers `true` only when all of these hold:

- the name is plain letters, digits, `.`, `_`, `+` and `-`, so it cannot name a path;
- the pane's shell and `$SHELL` are both zsh, and that zsh did not know the name;
- nothing it knows says names depend on the folder or load later (direnv, mise, fnm, a virtualenv
  switcher, `zsh-defer`, zinit);
- no startup file changed since it was asked, and no PATH involved has a relative folder;
- nothing of that name is in the pane's folder (`AUTO_CD`), which has to be inside the open project,
  a Thread's worktree, or home itself. Any other folder is not looked in and gets no underline;
- the name is not in that zsh's PATH now, and `binaries` answers `NotInstalled`.

The file checks run on `locate_cached_over`'s worker: 250 ms and eight at once for the process.

The window adds what only it knows. The question is asked once a prompt for each name, at most 32,
when the cursor has left the word or after half a second of rest, never for each key. It is not
asked on a line that could define a name, nor in a pane whose shell may know names Tervin has not
read: one taken back from a supervisor, one started with its own arguments or variables, or one that
has run anything able to change names (`source`, `eval`, `alias`, a function, a line touching PATH or
zsh's own tables, or a line Tervin could not read).

## Not covered

Each could underline a name the shell knows, and none can be seen without changing the hooks: a
startup file that defines a name only when it has a terminal or by a variable only a pane has; a
plugin that loads names after the first prompt by a mechanism not listed; a file sourced by a startup
file and saved since; `CDPATH` with `AUTO_CD`; a function defined only in a login shell that changes
names, which the window takes for a program.

A styled cell after the cursor does not keep the colours off, because a right-hand prompt and the
shell's own grey suggestion are drawn there too.
