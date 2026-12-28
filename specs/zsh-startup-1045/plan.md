# zsh's startup files in a pane (#1045)

Tervin starts zsh with `ZDOTDIR` naming a folder of generated files, each of which sources the person's own.

| Fault | Cause | Change |
|---|---|---|
| History goes to Tervin's folder | macOS's `/etc/zshrc` sets `HISTFILE` from `ZDOTDIR` before the generated `.zshrc` | Where `HISTFILE` is exactly that path, name the person's. Until now this was done in tmux only |
| `.zshrc` is not read where `.zshenv` or `.zprofile` sets `ZDOTDIR` | `ZDOTDIR=x . file` undoes what the file set | Source it plainly with `ZDOTDIR` set or not as the person has it, keep what it set as the person's folder, and put Tervin's back for the next file |

While `.zshenv` is read, `ZDOTDIR` is unset if the person names none, as in any terminal, so `: ${ZDOTDIR:=…}`
works. What was written to Tervin's history file stays where it is.

Not changed: which files are read and in what order, the hook, the marks and the secret, which is taken before any of the
person's files run.
