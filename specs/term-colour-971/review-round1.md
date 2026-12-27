# Codex review of the built diff, round 1 (gpt-6.3-astra, read-only, 2026-12-27)

**NO-GO.** The colouring is isolated from terminal input, but the underline can make several demonstrably false claims. The new IPC command also has unbounded filesystem operations outside its lookup deadline.

I reviewed `git diff HEAD`, all five untracked implementation and test files, the plan, and the relevant existing shell, terminal and binary-resolution code. The worktree is unchanged.

## P1 — Blocking findings

### 1. The alias snapshot cannot prove what the pane knows

`crates/tervin-app/src/known_programs.rs:74–83, 141–146`  
`crates/shell-integration/src/aliases.rs:287–292`

**Introduced by this change**, relying on an existing limitation of alias enumeration.

Put this in an otherwise ordinary `.zshrc` before starting Tervin.

```zsh
[[ -o login ]] && alias tea971=echo
```

The alias reader runs `zsh -ic`. The pane runs a login shell. The former misses `tea971`, the latter knows it, and every new absence check can pass.

Other independent examples are `hash tea971=/bin/echo` in `.zprofile` and `alias -s abc971=echo` in `.zshrc`, followed by typing `foo.abc971`. The startup-file substring check misses the hash, and the enumeration omits suffix aliases entirely.

I confirmed these behaviours with zsh 5.9. None requires a plugin or falls under the plan's documented exclusions.

### 2. The window asks about commands whose meaning the current line changes

`ui/src/terminal/promptcolours.ts:163–177`  
`ui/src/lib/commandcolour.ts:115–131`

**Introduced.**

```zsh
demo971() { echo ok; }; demo971
```

The second `demo971` is submitted for lookup and can be underlined. Real zsh executes it successfully.

The same applies to `PATH=/opt/tools:$PATH demo971` when the executable lives in `/opt/tools`.

`mayChangeNames` runs only after submission. The underline needs to account for uncertainty on the line currently being edited too.

### 3. A submitted command can teach zsh a name without invalidating the snapshot

`ui/src/lib/commandcolour.ts:121–122, 166–206`  
`ui/src/terminal/promptcolours.ts:122–132`

**Introduced.**

Run either of these, then type `demo971` at the next prompt.

```zsh
aliases[demo971]=echo
functions[demo971]=true
```

Both assignments change zsh's command resolution. Both produce `false` from `mayChangeNames`. I confirmed that `namesKnown` stays true and the next prompt asks about `demo971`.

The assignment branch discards evidence needed by the invalidation decision.

### 4. Filesystem work can hold a blocking-pool thread indefinitely

`crates/tervin-app/src/known_programs.rs:83–86, 135–153`  
`crates/tervin-app/src/commands.rs:12251–12259`

**Introduced.**

A `.zprofile` that is a FIFO with no writer can block `read_to_string` indefinitely. A `cwd` on an unresponsive mount can do the same to `symlink_metadata`.

The 250 ms deadline and eight-worker limit in `binaries::locate_cached` begin **after** these operations. The outer `spawn_blocking` provides neither a deadline nor a dedicated concurrency bound. Startup-file reads also have no size limit.

The entire filesystem check needs bounded resource use, with uncertainty returning `false`.

## P2 — Correctness and performance

| Finding | Evidence and concrete input | Origin |
|---|---|---|
| **Unrestricted directory metadata lookup** | `commands.rs:12251–12259`, `known_programs.rs:85–86`. An IPC caller can supply `cwd: "/etc"` and `name: "hosts"` regardless of the pane's actual directory. The host accepts any absolute directory. This exceeds the planned pane-folder check. | Introduced |
| **Relative PATH entries use the wrong directory** | `known_programs.rs:63–67`, `crates/tervin-core/src/binaries.rs:164–170`. With `PATH=node_modules/.bin:/bin:/usr/bin`, zsh in this repository resolves `vitest`. A Tervin process started elsewhere searches its own relative directory. I confirmed zsh's resolution. | Existing resolver behaviour, newly used as proof of absence |
| **A styled suffix still allows colouring** | `ui/src/terminal/promptcolours.ts:78–83`. Feed `ls \x1b[32m-p\x1b[0m\x1b[2D` after the prompt. The reader stops at the styled option and colours `ls`. I reproduced this with real xterm. The plan requires the whole line to be left alone. | Introduced |
| **A spent prompt becomes eligible again** | `ui/src/components/TerminalPane.tsx:3653–3660, 6146–6165`. After `133;C`, have output reposition to the prompt row with `\x1b[H\x1b[2K  out971 `, then deliver `133;D` before the next `B`. The old marker remains live and the window can colour and query `out971`. | Introduced use of an existing retained marker |
| **Moved markers can underline the wrong word** | `ui/src/terminal/promptcolours.ts:248–251`. On a 12×3 xterm with one scrollback row, start at row three, type `echo ;zqq; echo x;zqq;`, append ` ls ` to trim a row, then replace the first `zqq` with `git`. I reproduced an underline on `git`. The cache key retains the old row while xterm moves the marker. | Introduced |
| **Directory changes do not invalidate answers** | `ui/src/terminal/promptcolours.ts:175–177, 215–223`. Ask about `docs` while the stored cwd is `/old`, then receive `/new` containing `docs` before the reply. The old positive answer is accepted and retained. I reproduced this with a delayed context change. | Introduced |
| **A paste causes quadratic refresh work** | `ui/src/terminal/promptcolours.ts:163–177, 218–223`. Paste `p0;p1;…;p499;`. Each distinct name launches an IPC request, and every answer rereads and reparses the entire line. With real xterm and immediate mocked answers, I measured 501 refreshes taking about 1.14 seconds cumulatively. | Introduced |
| **Alias expansion can stall the parser even with colours disabled** | `ui/src/lib/commandcolour.ts:193–203`, `ui/src/terminal/promptcolours.ts:122–134`. Define eight successive aliases, each expanding to five repetitions of the next command. Submitting the first took approximately 487 ms in my isolated check with colouring disabled. The recursion depth limit does not bound total expansion work. | Introduced |

## P3 — Additional correctness finding

**An ordinary argument can become a program.** `ui/src/lib/commandcolour.ts:133–136`. **Introduced.**

```zsh
echo ]] noSuchWord
```

Zsh prints both arguments. The reader treats `]]` as closing a conditional even outside `[[`, then submits `noSuchWord` for lookup. I confirmed both behaviours.

## Checks that passed

- I found **no new PTY write path**, shell-hook modification, or process launch from `program_missing`. The cached resolver creates a bounded lookup thread, not a shell process.
- The ordinary signed-command, alternate-buffer and password-question guards are present.
- I found no infinite loop or exception in the tokenizer across the test's 104,976 generated inputs.
- `git diff HEAD --check` passed.

I used local zsh, the installed xterm implementation, and in-memory TypeScript checks with mocked IPC. I did not run the full Rust, Vitest, lint or typecheck suites, or exercise a live Tauri window, because this was a read-only review.

The main design issue is that the current evidence establishes what the host's snapshot knows. It cannot establish everything the live pane knows. Until that distinction is reflected in the underline decision, the feature violates its central honesty requirement.

**NO-GO**

---

## What was done with each

One review is the rule, so nobody has reviewed these fixes yet.

| Finding | Outcome |
|---|---|
| P1 1, the alias snapshot | Fixed for the three inputs: one login zsh is asked for every name. What it still cannot see is in plan.md, "Not covered" |
| P1 2, the current line | Fixed: a line that could define a name is asked nothing about |
| P1 3, `aliases[x]=` | Fixed: an assignment to a table zsh finds names in ends the asking |
| P1 4, unbounded file work | Fixed: every file check is inside the 250 ms worker, and no startup file's text is read |
| P2 any folder | Fixed: the project, a Thread's worktree, or home itself |
| P2 relative PATH | Fixed: "cannot tell" |
| P2 styled suffix | Not changed: a right-hand prompt and zsh's own suggestion are styled there too. plan.md now says so |
| P2 spent prompt | Fixed |
| P2 moved markers | Fixed |
| P2 folder changes | Fixed |
| P2 paste | Fixed: at most 32 names a prompt |
| P2 alias expansion | Fixed: each alias is read through once |
| P3 `echo ]]` | Fixed |
