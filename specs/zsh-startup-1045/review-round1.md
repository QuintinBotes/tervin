# The one review of #1045, and what was done

Codex, read-only, over the first version at `f315ff24`. Its text is below. There was no second review.

| Finding | What was done |
| --- | --- |
| 1 | Fixed. The secret is hidden before anything of the person's runs, the read-only mark is taken off, and the way back is a path written out. Tested with a read-only `ZDOTDIR` and `TERVIN_USER_ZDOTDIR`. |
| 2, 3 | Fixed. Tervin passes an empty value where no folder is named, and each file runs with `ZDOTDIR` set and exported, or not set, as zsh would have it. Tested, the nested zsh too. |
| 4 | Accepted: it is what sharing the history means, and what every other terminal does. Only a config that asks for a short history in Tervin alone sees it. In the CHANGELOG. |
| 5 | Accepted: any zsh on macOS does the same with a relative `ZDOTDIR`. |
| 6 | Fixed, with 1: no variable of ours is needed to come back. |
| 7 (older) | Fixed: `ZDOTDIR` stays as `.zshrc` leaves it, and zsh reads `.zlogin` from there. |
| 8 | Accepted: an empty `ZDOTDIR` is taken as none, where zsh would look in `/`. |
| Race at simultaneous launches (older) | Narrowed: a file is written only where it does not hold the text already, so only the first launch of a new version can meet it. |

---

# Review of `f315ff24` — zsh startup (#1045)

The change fixes the two ordinary cases in the plan. I found three P1 regressions that should block merging, including one that makes the pane's secret visible through ordinary shell diagnostics.

## Findings

### 1. P1 — A readonly `ZDOTDIR` prevents the hook from loading and exposes the secret

**New regression.** [injection.rs:268–273](crates/shell-integration/src/injection.rs#L268), [tervin.zsh:32–38](crates/shell-integration/assets/tervin.zsh#L32)

Put this in `~/.zshenv`:

```zsh
readonly ZDOTDIR="$HOME"
```

Previously, the temporary assignment around `.` restored the generated directory, including removing the readonly attribute.

Now the restoration fails with `read-only variable: ZDOTDIR`. Zsh proceeds using the person's directory, bypassing the generated `.zshrc`.

That has two consequences:

- The pane gets no automatic hook.
- `__tervin_k0` and `__tervin_k1` remain ordinary shell variables. The hook never reaches `typeset -gH +x`, which hides them from `set`.

I reproduced both differences with zsh 5.9 and dummy key values. The variables remained unexported, but `set` displayed their values only in the new case.

**Recommendation:** Apply the hiding and export restrictions immediately when taking the key. Make restoration safe against readonly parameters independently of that fix.

### 2. P1 — An explicitly set `ZDOTDIR=$HOME` is mistaken for an unset variable

**New regression.** [injection.rs:257–271](crates/shell-integration/src/injection.rs#L257)

Start with `ZDOTDIR` explicitly exported as `$HOME`, or put this in `.zshenv`:

```zsh
export ZDOTDIR="$HOME"
```

Then put this in `.zprofile`:

```zsh
: ${ZDOTDIR:=.}
```

The helper unsets `ZDOTDIR` again before sourcing `.zprofile`. The assignment therefore selects the current working directory.

I reproduced the resulting selection:

```text
rc: ./.zshrc
login: ./.zlogin
history: ./.zsh_history
```

An ordinary login shell and the previous implementation retain `$HOME` in this example. The new implementation can execute startup files from the project directory and place command history there. Those newly selected startup files run inside the shell holding the pane's secret.

A less severe manifestation is a `.zprofile` containing:

```zsh
setopt nounset
source "$ZDOTDIR/environment"
```

It now fails with `ZDOTDIR: parameter not set`, skipping subsequent configuration.

**Recommendation:** Preserve whether `ZDOTDIR` was set, its value, and its export attribute. Equality with `$HOME` cannot establish those facts.

### 3. P1 — A nested zsh started from `.zshenv` can recurse

**New regression against the previous implementation.** [injection.rs:269–272](crates/shell-integration/src/injection.rs#L269)

Consider a `.zshenv` containing:

```zsh
ZDOTDIR="$HOME/cfg"
zsh -c 'true'
```

Assume `$HOME/cfg/.zshenv` is absent.

Previously, the temporary assignment made `ZDOTDIR` exported while the person's file ran. The child selected `$HOME/cfg`.

After the new `unset`, the assignment creates an unexported parameter. The child selects `$HOME` and runs the same `.zshenv` again.

I verified the change in the child's selected directory using a bounded probe.

This configuration also recurses in an ordinary shell that started with `ZDOTDIR` unset. With an explicitly inherited `ZDOTDIR=$HOME`, however, ordinary zsh preserves the export attribute and avoids the recursion. That latter case is a genuine compatibility failure.

### 4. P1 — Sharing history can truncate the person's existing history

**New for ordinary panes. Already possible in tmux.** [injection.rs:304–308](crates/shell-integration/src/injection.rs#L304)

Suppose `~/.zsh_history` contains 50,000 entries and `.zshrc` contains:

```zsh
if [[ $TERM_PROGRAM == Tervin ]]; then
    HISTSIZE=100
    SAVEHIST=100
    unsetopt APPEND_HISTORY
fi
```

Previously, the smaller history policy applied to Tervin's separate file. Now it applies to the person's shared history. Exiting the pane can replace that file with the much smaller history.

Even with `APPEND_HISTORY` enabled, zsh periodically trims an oversized history file. The local macOS `/etc/zshrc` sets `SAVEHIST=1000`. See [zsh's history options](https://zsh.sourceforge.io/Doc/Release/Options.html#History).

This is a consequence of the intended sharing change. The old Tervin file remains untouched, as promised, but the existing destination file receives a new writer with potentially different retention settings.

I verified the path and retention logic without writing a history file.

### 5. P2 — Relative `ZDOTDIR` makes history depend on later directory changes

**New for ordinary panes using the generated history default.** [injection.rs:306–307](crates/shell-integration/src/injection.rs#L306)

```zsh
# ~/.zshenv
ZDOTDIR=cfg
```

The generated `.zshrc` chooses `cfg/.zsh_history`. Start in directory A, change to directory B, then exit. History can be written under B or fail to save if B has no `cfg` directory.

[Zsh's history implementation](https://github.com/zsh-users/zsh/blob/zsh-5.9/Src/hist.c#L2764-L2813) resolves the filename when saving.

Ordinary macOS zsh has the same relative-path behaviour. It is nevertheless a change from the previous pane's absolute history destination.

### 6. P2 — The restoration variable can be overwritten by the person's configuration

**New regression.** [injection.rs:268–273](crates/shell-integration/src/injection.rs#L268)

```zsh
# ~/.zshenv
unset __tervin_zdotdir
```

The generated code subsequently exports an empty `ZDOTDIR`. I reproduced this. With `nounset`, the restoration itself can fail.

A readonly `TERVIN_USER_ZDOTDIR` similarly causes the new assignment on line 271 to fail.

These names are unlikely to collide accidentally, but the saved directory now depends on mutable state shared with arbitrary startup code.

### 7. P2 — A change made in `.zshrc` still does not determine `.zlogin`

**Pre-existing.** [injection.rs:310–329](crates/shell-integration/src/injection.rs#L310)

```zsh
# ~/.zshrc
export ZDOTDIR="$HOME/login-config"
```

An ordinary interactive login shell subsequently looks for `$HOME/login-config/.zlogin`. Tervin discards the assignment and restores `TERVIN_USER_ZDOTDIR`.

In the normal interactive path, zsh reads the person's `.zlogin` directly after the generated `.zshrc` restores the directory. The generated `.zlogin` is therefore normally bypassed. It does not repair this case.

### 8. P2 — An empty directory value is treated as an unset one

**New when an early startup file changes a non-home directory to empty.**

Start with `ZDOTDIR=$HOME/cfg` and put this in `$HOME/cfg/.zshenv`:

```zsh
ZDOTDIR=''
```

The old implementation retained `cfg`. The new implementation selects `$HOME`. Native zsh distinguishes empty from unset when locating subsequent startup files, as its [`sourcehome` implementation](https://github.com/zsh-users/zsh/blob/zsh-5.9/Src/init.c#L1451-L1475) shows.

The new `${ZDOTDIR:-$HOME}` loses that distinction.

## Hook, secret and startup order

| Question | Assessment |
|---|---|
| Can the hook fail to load? | Yes. Findings 1 and 6 introduce ways to bypass it. |
| Can it load twice? | I found no new ordinary double-registration path. The `__tervin_loaded` guard worked when I sourced the hook twice. |
| Can a person's file run twice? | Yes. The nested-shell case in finding 3 can repeat `.zshenv`. A configuration that manually sources a relocated `.zshrc` as a workaround for #1045 can also now run it twice. |
| Does an early `return` break restoration? | An ordinary `return 0` worked. A nonzero return without strict error handling also reached restoration. The new cleanup changes the resulting status to zero. |
| Does `ERR_EXIT` introduce a separate regression? | I found no independent regression from a failing command alone. Both versions can fail under strict error handling. |
| Does the secret file path newly reach children? | I found no change to the initial `TAKE_MARK_KEY` sequence. The new exposure is the missing variable hiding in finding 1 and the newly selected startup code in finding 2. |

There is also a **pre-existing P1 race** at [injection.rs:333–340](crates/shell-integration/src/injection.rs#L333). Every launch rewrites the shared generated files using `std::fs::write`. Two simultaneous launches can allow one shell to read an empty or partially written startup file. In particular, missing the key-taking portion of `.zshenv` undermines the guarantee that it runs before the person's configuration. This is a static finding. I did not reproduce the race.

## tmux

[The tmux launch code](crates/tervin-app/src/tmux_cc/cards.rs#L215-L235) still supplies the generated directory and obtains the person's directory from tmux's environment. The per-pane key delivery mechanism is unchanged.

**The tmux plan holds for the ordinary case, but not universally.** Findings 1–3 and 6 affect tmux too. The history correction was already enabled there, so removing the `TMUX` condition introduces no independent tmux regression. Following a newly selected directory can still change its history destination.

## Test coverage

The [new test](crates/shell-integration/src/injection.rs#L721-L760) is useful for the four happy paths, but it:

- Discards stderr and process exit status.
- Compares `${ZDOTDIR:-$HOME}`, masking precisely the unset-versus-explicit distinction.
- Supplies neither `TERM_PROGRAM=Tervin` nor a signing key, so it never establishes that the hook loaded.
- Uses `-c`, which bypasses normal interactive history loading in [zsh 5.9](https://github.com/zsh-users/zsh/blob/zsh-5.9/Src/init.c#L1304-L1327).
- Does not check `.zlogin`, nested shell inheritance, actual saved history or repeated startup execution.

I would require regression coverage for the P1 cases before merging.

**Verification performed:** Reviewed `git show HEAD`, both plans, the generated startup code, the hook, tmux launch code, macOS startup files and zsh's implementation. Ran read-only before/after probes with macOS zsh 5.9 using process substitution and dummy key values. I did not run the Rust suite, launch a real tmux session or perform destructive history tests. No files were edited.

**NO-GO.**