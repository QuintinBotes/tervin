# Spec 03 — CLI flag & subcommand completion

**The largest single Warp gap** (`COMPETITIVE-SPEC.md` §3.2, P1).

## Context

The design question is settled and a spike has already been run. Do not re-open either.

Three approaches were considered: ship spec data (rejected — a corpus to vendor, useless
for internal tools), execute `--help` and parse it (rejected as a default — it executes
an arbitrary binary from `PATH` to learn its flags; fish parses man pages precisely to
avoid this), and ask the user's shell. **Chosen: ask the shell, with `--help` parsing as
an explicit opt-in.**

The spike worked. `git commit -` returned the whole flag list out of the user's own
compsys, with nothing guessed and `git --help` never executed. It counted 114 rows on the
machine it ran on; the same query counts 56 values at width 1 and 38 rows at width 110 on
the current one, because compsys groups aliases and the width changes the layout. **Do not
assert on a count.**

Branch `completion-driver` exists, is pushed, has no PR, and is **called from nowhere**.
Decoding and parsing are done and tested. Driving zsh is not.

## What the spike established — do not rediscover

From `COMPETITIVE-SPEC.md` §3.2 and `HANDOFF.md`, with the two bullets 03.1 found to be
wrong already corrected here:

- **`zsh/zpty`, not a plain subshell.** Completion functions only exist inside a widget
  context, so there must be an interactive zsh on a pty to send keystrokes to.
- **`zsh -f -i`.** `-f` skips the user's rc files — their startup code must not run to
  answer a keystroke. The cost is that `compinit` must be loaded explicitly.
- **`compinit -u -D`.** Without `-u` it prompts about insecure directories and hangs;
  without `-D` it rebuilds the dump.
- **`LISTMAX` large — and not `list-prompt ''`.** Without `LISTMAX` zsh replies `do you
  wish to see all 141 possibilities (560 lines)?` and lists nothing. Setting
  `list-prompt` as well, which the previous version of this list told you to do, is what
  *enables* the scrolling pager and truncates the listing instead. 03.1 struck it; see
  below.
- **The output needs decoding.** At `COLUMNS=1` zsh writes each character followed by a
  space and a backspace, so `--all` arrives as `-·-·a·l·l·`. Strip every
  space-backspace pair, then remove CSI sequences separately. That padding is a width-1
  artefact — at width 110 the same listings contain no space-backspace pairs at all — but
  CSI still has to come off at any width. `terminal-core` cannot do this for you: it is
  an OSC/CSI scanner with no screen grid, so it has no screen lines to read.
- **`TERM=dumb` disables ZLE**, and with no ZLE there is no completion system at all:
  Tab inserts a literal tab and the reply is empty — indistinguishable from a shell with
  no completions installed.
- **`Read` on a pty blocks uninterruptibly.** A deadline checked between reads is not a
  deadline. Read on a thread behind a channel and use `recv_timeout`.

## The blocker, and what 03.1 established about it

`HANDOFF.md` used to say the marker never arrived and that the prime suspect was the
function body not surviving definition on one written line. **Both halves were wrong.**
03.1 drove the branch's own setup line into a real interactive zsh 5.9 on a real pty, read
the raw bytes back, and established the following. Build 03.2 on this, not on the
paragraph it replaces.

- **The widget is defined.** After that setup, `bindkey '^T'` answers `"^T" _tervin_done`
  and `which _tervin_done` prints the body back intact. A function body survives one
  written line.
- **The marker arrives in the wrong place, not never.** ZLE flushes its completion display
  when the widget *returns*, so `print -n` inside the widget lands before the candidates:
  the stream reads `<echo of the line><DONE>\r\n<candidates>`. A read loop that stops at
  `DONE` captures the echo and none of the listing — which is the empty result that was
  read as "no marker".
- **The terminator is a second keystroke.** Bind `^T` to a widget that only runs `zle
  expand-or-complete`, bind `^G` to one that only runs `print -n <END>`, and send the
  line, `^T`, `^G`. ZLE reads the second key after the flush, so `END` is last. Verified
  at pty widths 1, 100, 110 and 200 for `git commit -`, `git ` and `git checkout `, and
  still last when `^G` is written 50 ms later, while compsys is still working.
- **`list-prompt ''` is actively harmful.** Setting it enables the scrolling pager: on a
  24-row pty the listing stops after 23 of git's 141 subcommands and ends `At Top: Hit TAB
  for more, or the character to insert`. Without it the same shell lists all 141.
  `LISTMAX` alone is what suppresses `do you wish to see all N possibilities`.
- **The child's cwd decides the answer.** `zsh -f -i` inherits the caller's directory, and
  `git checkout ` outside a repository offers nothing at all — echo, marker, no
  candidates. The driver takes the directory to ask about.
- **Width trades descriptions against whole values, and `COLUMNS=1` is the lossy side.**
  At width 1, `git commit -` gives 56 bare values and no descriptions; `git ` gives 141
  rows truncated to three characters — `add am app arc arc … mer mer mer mer`, 87 distinct
  out of 141 — because a group carrying descriptions has its values cut to fit. At width
  110 the same queries give 38 rows of `--all  -a  -- stage all modified and deleted paths`
  and every subcommand with its description, at the price of real column packing:
  `git checkout ` put twelve entries, `HEAD` and eleven branches, on one row. Take the width
  and unpack the columns.
- **Budget about half a second.** Keystroke to listing: `git commit -` 180–430 ms,
  `git checkout ` 366–510 ms, the top of each range being a cold shell paying for compsys
  autoload. `git checkout ` shells out to git, so a budget tuned on `git commit -` reports
  "this shell has no completions" for it.
- **The prompt redraw lands on the last candidate.** zsh rewrites the input line by moving
  the cursor back up over the whole listing — `ESC[38A` after 38 rows — so stripping CSI
  rather than applying it appends the redrawn prompt to the final row. Drop that tail
  explicitly; the marker is after it.

### Reproducing it, in about thirty seconds

Every finding above came from this. Run `zsh -f -i` inside a git repository, paste the
line, then type `git commit -` and press `^T` followed by `^G`. The candidates appear and
`<<END>>` is the last thing on the screen. Press `^G` alone first to see the marker on its
own; run it outside a repository with `git checkout ` to see the empty answer.

```sh
LISTMAX=9999; autoload -Uz compinit && compinit -u -D; zstyle ':completion:*' menu no; _tervin_complete() { zle expand-or-complete }; _tervin_end() { print -n '<<END>>' }; zle -N _tervin_complete; zle -N _tervin_end; bindkey '^T' _tervin_complete; bindkey '^G' _tervin_end
```

Add `zstyle ':completion:*' list-prompt ''` to that line and complete `git ` instead:
the listing stops one screen in, at `At Top: Hit TAB for more, or the character to
insert`, with the end marker arriving after a listing that is missing most of its
candidates. That is the fastest way to see why the style was struck — and it is exactly
what a driver would read as a short but successful answer.

`TERVIN_COMP_DEBUG=1` dumps the raw and decoded streams. Every failure in this module is
silent and looks identical to "this shell has no completions", so use it.

## Slices

### 03.1 — Establish the `^T` widget interactively — **done**
No code. The setup was driven against a real interactive zsh 5.9 on a real pty; the findings
are the section above, and `HANDOFF.md` and `COMPETITIVE-SPEC.md` §3.2 were corrected
where they said otherwise. The widget was never the problem, the terminator was in the
wrong position, and `list-prompt ''` was making the listing worse rather than better.

### 03.2 — The zsh driver and marker protocol — **done**
`crates/shell-integration/src/completion.rs`, tested against a real `/bin/zsh` on a real
pty in `crates/shell-integration/tests/shell_completion.rs`. It lives in
`shell-integration` rather than `terminal-core` because it reads *rendered* output, and
`terminal-core` is an OSC/CSI scanner that by design has no screen lines to hand over.

Built on 03.1's shape — **a distinguishable second event, not a count of the first** —
with the corrected setup (no `list-prompt`, `COLS = 120`, an explicit cwd), two widgets on
two keys, and a 2s ceiling. Observed on zsh 5.9 / git 2.50.1 / macOS: `git ` 141 whole
subcommands with descriptions in 378 ms, `git commit -` 56 candidates in 551 ms,
`git checkout ` 5 in 657 ms inside a repository and 0 outside one.

Two things 03.1 did not reach, both of which cost a run here and will cost 03.4 the same:

- **`^T` is `VSTATUS` until ZLE takes the tty into raw mode.** Send it a moment too early
  and the *kernel* eats it, prints `load: 4.72  cmd: zsh 73522 running 0.07u 0.12s`, and
  no completion happens — which is why 03.1 saw this working by hand and a driver did not.
  The fix is a handshake: send a bare `^G` first and wait for the marker it prints. `^G`
  means nothing to the line discipline, so it waits in the input queue; a marker coming
  back is proof ZLE is running and the bindings exist.
- **The redraw steps over the prompt rather than reprinting it** — `ESC[141A … ESC[16C` —
  so there is no second prompt to find in the text, and stripping CSI without applying it
  welds the redrawn line onto the last candidate:
  `write-tree  -- create tree from the current indexgit`. The cursor-up is the boundary,
  and it has to be found in the raw bytes, before decoding.

**Repaired after review: the answer's *left* edge is now marked too.** The parser found
the start of the listing by looking for the typed line in the rendered echo, and rendering
is not the text that was typed: past `COLS` the echo wraps, and zsh's wrap workaround
inserts a space and a carriage return at the boundary. Measured on zsh 5.9 —
`git commit --message <80 characters> -` returned 46 candidates at 120 columns and *none*
at 121, reported as `Supported` with an empty list, which is the sentence "your shell
offered nothing for this line" about a shell that answered in full. Two changes: `^T`'s
widget now prints `@@TERVIN-START@@` on a fresh row before it completes — the same flush
that forces the end marker to be a keystroke puts a start marker exactly where it is
wanted — and a reply with no start marker in it is `CompletionError::Unreadable`, not an
empty answer. The second half matters as much as the first: an empty candidate list would
also have reached `fall_back_to_help` and run a program for a line the shell had already
completed.

**Also repaired: the decoder now reads characters rather than bytes.** It rebuilt text as
`byte as char`, which maps every non-ASCII byte onto the Latin-1 code point sharing its
number, so a branch named `feature/café` was offered as `feature/cafÃ©` and typed into the
pane that way — a command line naming a branch that does not exist. The pty accumulator
was a second, independent corruption of the same text: it converted each 4096-byte read
separately, so any character straddling a read boundary became `U+FFFD` before the decoder
saw it. It accumulates bytes now and converts once.

*Exit, met:* `git commit -` returns the flags the shell offers — `--amend`, `--no-verify`
and `--untracked-files` among them, each a whole value carrying compsys's description —
and `git ` returns whole subcommand names, not three-character stumps. Counts are asserted
only as a floor. `a_command_line_wider_than_the_pty_still_returns_the_flags_the_shell_offered`
holds the 121-column case against a real pty, and
`a_branch_name_that_is_not_ascii_comes_back_the_way_git_spelled_it` completes
`git checkout ` in a real repository whose branch is `feature/café-ドキュメント`.

### 03.3 — Cache — **done**
`CompletionCache` in `crates/tervin-app/src/state.rs`, held on `AppState` and reached
through `commands::shell_complete`, which is registered in `lib.rs` and goes through the
blocking pool so a half-second pty spawn never runs on the async runtime's threads.

**Keyed on the triple, not on the prefix.** Prefix, directory and shell: `git checkout `
completes to the branches of the repository it was asked from, so a prefix-keyed cache
offers one project's branches inside another. `PATH` is recorded on the entry rather
than in the key, so a change *discards* the answer it invalidated instead of filing a
second one beside it.

`PATH` is passed to the driver rather than inherited — `zsh_completions` now takes it and
sets it on the child. An entry that says which search path produced it should be telling
the truth, and a cache cannot be asked whether it noticed a `PATH` change if it reads the
process's own at a moment of its choosing. TTL is ten seconds and the map is capped at
128 entries, both with the reasoning next to the constant; the cap is there because a map
keyed on what the user typed grows with typing and nothing else bounds it.

Two absences are written into the type rather than left to be found: two identical
questions in flight at once are both put to a shell (the lock is released for the half
second the shell takes), and failures are not cached, because a timeout is not an answer.
`shell_complete` returns `completion_unsupported`, `completion_timeout` and
`completion_failed` as separate codes — 03.6 says something once about the first and
nothing at all about the second, and one code could not tell them apart.

There is no UI for it yet: `api.ts` gets its wrapper in 03.5 with the caller that needs
it, since `exports.reachable.test.ts` requires every export in `ui/src/lib` to have one.
A registered command with no invoker is safe — `ipc.registered.test.ts` checks that every
invoked command exists, not the reverse — but it is also invisible to that test, so
`the_completion_command_is_registered_on_the_ipc_surface` guards the registration until
03.5 arrives.

*Exit, met:* `a_second_identical_prefix_does_not_spawn_a_second_shell` asserts a spawn
count of 1 after two identical calls, and `a_changed_path_discards_what_the_old_path_answered`
asserts 3 across ask, re-ask under a changed path, hit, and ask again under the original.
`a_cached_answer_returns_inside_one_frame` asserts the cached answer inside 16 ms *and*
the cold one outside it, so the saving is measured rather than assumed: 591 ms from the
shell against 34 µs from the cache, on zsh 5.9 / macOS.

### 03.4 — bash and fish paths — **done**
Separate drivers in `completion.rs`, dispatched from the user's own `$SHELL` by
`completion_shell()` and then `completions_from()`. Neither needs a pty: both are
subprocesses, and both answer `git checkout ` in about 100 ms against zsh's 657 ms.

Resolving and asking are two calls rather than one, and review is why: they were one
function, the shipped caller is the cache — which has to resolve the shell for its own key
and so never entered it — and the `--help` fallback for a shell with no driver therefore
lived in a branch nothing ran. That arm is `no_driver_completions()` now, and the cache
calls it.

**fish is one line.** `fish --no-config -c 'complete --do-complete=$argv[1]' -- <line>`
writes one candidate per line, value and description separated by a tab. Two things
were found the hard way and are in the driver's comment: `-C`'s argument is
*optional*, so `complete -C -- <line>` eats the `--` and a line beginning with a dash
is then read as fish's own option (`fish: -x : unknown option`, and no answer) — hence
`--do-complete=`; and `--no-config` is **not** the equivalent of `zsh -f`. Under it
`$fish_complete_path` is empty, so `~/.config/fish/completions` and every vendor
directory are skipped and only the completions compiled into fish 4's binary answer.
Those cover git, which is why branches come back at all. A completion the user
installed themselves is not consulted, and the driver cannot tell that apart from a
command with nothing to complete. That is the one thing a fish user would notice, and
it is the trade for not running their startup code on a keystroke.

**bash is the awkward one, and reports what it observed.** `bash --norc --noprofile -c`
with the line and a bash-completion entry point as arguments: source the entry point,
set `COMP_WORDS`/`COMP_CWORD`/`COMP_LINE`/`COMP_POINT`, find the function with
`complete -p`, call it, print `COMPREPLY`. `complete -p` failing is not final —
bash-completion 2.x registers one `complete -D` handler that loads a command's
completion on first use and returns 124, so the driver runs it and asks again. The
entry point is found from `PATH` rather than a hardcoded list, because the prefix is
what varies (`/opt/homebrew`, `/usr/local`, `/opt/local`, `/usr`).

**Nothing is upgraded by configuration.** Finding a bash-completion install does not
make the answer `Supported`; a completion has to have run. So the drivers return
`ShellCompletions { candidates, support }` — `tervin-core`'s `CapabilityLevel`, which
already refuses a `Partial` with no note — and the cache stores both, since a `Partial`
that lost its note on the way in would come back out as an ordinary empty answer.

*Exit, met.* On this machine (macOS, bash 5.3 and 3.2, fish 4.8.1, git 2.50.1):

- fish returns `tervin-completion-branch` from a real temporary repository, and does
  not return it from a directory one over.
- bash returns **`Partial`**, not the branch: `bash has nothing registered for 'git',
  and no bash-completion install was found beside any directory on PATH.` That is the
  true state of a stock macOS, and the test asserts that arm rather than accepting
  either — it looks at the same entry point the driver looked at and requires the
  answer to match. Two further tests build a prefix shaped exactly like a
  bash-completion install (`<prefix>/bin` on `PATH`, entry point at
  `<prefix>/share/bash-completion/bash_completion`) around git's own
  `git-completion.bash`, once sourced directly and once behind a `complete -D` loader,
  and both return the branch — so the `Supported` path is proven rather than asserted.
- An unrecognised `$SHELL` is `Unsupported` with a reason that names what Tervin does
  drive and says path and history completion are unaffected. Review caught the first
  clause claimed and not written — the sentence said only that *this* shell is not driven
  — so `NO_DRIVER` now reads "Tervin has no completion driver for this shell — it drives
  zsh, bash and fish. Path and command history still complete.", and
  `a_shell_with_no_driver_is_refused_with_a_reason` asserts all three names rather than
  the second clause alone.

`fish` was installed on the test machine to write this (`brew install fish`); without
it the fish tests return early and prove nothing.

### 03.5 — The completion menu — **done**
Render candidates in Tervin's own menu rather than letting the shell draw them.
Descriptions where compsys supplies them. Keyboard navigation. **Not bound to Tab** —
`README.md` and `keymap.ts:78-82` record that decision: zsh and fish completion is better
than anything Tervin would write for arbitrary commands, and taking Tab would replace
something good with something worse. Bind it to something else and say so.

*Exit, met:* the menu appears on **⌘E**, navigates, and inserts. Tab still reaches the
shell, asserted both with a pane focused and with the menu open.

#### 03.5.1 — Know what is currently typed at the prompt — **done**
Split out because the menu needs the current command line and **nothing in the tree
tracked it**. `TerminalPane.tsx` forwarded `onData` straight to `ptyWrite` and kept
nothing, and the shell only states the command text at submit, in the OSC 7373 `Meta`
signal. This slice is the gap the rest of 03.5 stands on.

**Read off the screen, never accumulated from keystrokes.** `onData` is not the command
line: `Up` recalls a line Tervin saw no character of, and `^A`/`^K` edit one without
producing any typed characters either. A keystroke buffer desynchronises on the first of
those and never recovers.

So `TerminalPane.tsx` registers an OSC 133 handler on its own terminal, records
`{ marker: term.registerMarker(0), col: cursorX }` when the handler sees `B`, and
`currentLine(paneId)` slices that row from the recorded column to the live `cursorX`.

**It was a backend event first, and review found that shape unfixable.** The backend
emitted `pane://prompt { paneId }` on `133;B` and the pane recorded the column inside a
`term.write("", …)` callback, because an event on one transport cannot be ordered against
bytes on another and draining the write queue was the only way to know the prompt had been
applied. Draining waits past the marker to the end of everything queued behind it — and
one PTY chunk regularly carries the prompt *and* ZLE's redraw of whatever was typed while
the last command ran, since the pump coalesces on 6 ms. Run `sleep 5`, type `git commit -`
while it runs, and the column landed after the echo: `currentLine` answered `""` for a
prompt that visibly read `git commit -`, and after another keystroke answered `it -` and
completed a command called `it`. A parser handler is called where the sequence sits in the
stream, so there is no gap to close; it also belongs to one pane's terminal, which removes
the id-crossing the listener had to get right. `pane://prompt` is gone, with the event and
`prompt_drawn` removed rather than left emitting to nobody.

**Two limitations, stated rather than guessed around.** It reads *one row*, so a command
continued with `\` or held open by an unclosed quote answers null rather than returning
the fragment under the cursor. And a shell that never sends `133;B` — bash, whenever the
user's rc files set `PS1` after the hook appended the marker to it — has no recorded
position at all and answers null for the life of the pane. Null is also the answer on the
alternate screen and once the row has been trimmed out of scrollback; `""` is reserved for
a genuinely empty prompt.

No `api.ts` wrapper landed here. `shellComplete` goes in with the caller in 03.5.2, since
`exports.reachable.test.ts` requires every export in `ui/src/lib` to have one.

*Exit, met:* `the_prompt_marker_reaches_the_renderer_in_the_bytes_the_shell_wrote` drives
a real `/bin/sh` on a real pty writing `133;A`, OSC 7, OSC 0, `133;C`, `133;D;0`, a second
of silence, then `133;B`, and asserts that every one of those sequences is still in the
bytes handed to `on_output` — which is now the invariant the feature stands on, since the
pane parses them itself. `terminal-currentline.dom.test.tsx` drives a real xterm and feeds
`\x1b]133;B\x07` as bytes rather than announcing it: `git commit -` echoed after a prompt
reads back exactly, a history recall that rewrites the row with **no input at all** reads
back `ls -la` while `ptyWrite` is never called, and
`starts_the_line_at_the_marker_when_type_ahead_arrives_in_the_same_chunk` holds the
coalescing case that the event shape got wrong.

#### 03.5.2 — The menu, on ⌘E — **done**
`ui/src/components/CompletionMenu.tsx`, opened by `completion.open` in `runAction` and
rendered beside the other overlays in `App.tsx`. `api.ts` gained `shellComplete` with its
first caller, as 03.3 said it would.

**⌘E, and the reasoning is in the table beside the chord.** `mod+e` after zsh's own
`expand-or-complete`, which is literally the widget 03.2 drives; free against all
forty-five existing bindings, checked through `Keymap.conflicts`; and scoped `terminal`,
so it shadows nothing anywhere else. Tab is untouched, and two tests exist only to say
so — one with a pane focused and one with the menu already open, since an overlay holding
the keyboard is the other way a feature like this takes a key it was not given.

**The menu is in `overlayOpen`, which is what makes it correct rather than tidy.** It
answers Return, and a pane still holding focus underneath would run the half-typed `git
commit -` instead of completing it. Removing that one line turns
`takes_the_keyboard_from_the_pane_while_it_is_up` red, which is how it was checked.

**Handled whenever there is a pane, and the menu says why it has nothing.** Three states
reach it that are not "the shell had nothing", and each names its own cause: the pane has
no readable command line (03.5.1's honest absence, verbatim), the prompt is empty — which
is not asked about, because zsh answers it with every command on `PATH` — or the request
failed, which a timeout is and an answer is not. The fourth is the shell's own `Partial`
note shown verbatim, which is why the type crossing IPC is `ShellCompletions` rather than
an array. `runAction` declines only where there is no pane at all: a chord that silently
did nothing in exactly the panes where the reason is worth hearing is the silent disabled
control `DESIGN.md` rejects by name, and `ACTION_STATUS` carries that reasoning.

**Accepting types, it does not run.** `writeToPane` — `pty_write` with no newline, the
same route Saved Commands and the directory picker use — and only the characters that are
missing. `insertionFor` deletes the word first when a candidate does not extend it, which
is not defensive: under `zsh -f` there is no `matcher-list` so matching is prefix-only,
but fish matches inside a word and a bash completion function may return anything. It uses
DEL rather than backspace, because `\b` is cursor-left and would type over the word
instead of erasing it. Shell quoting is not parsed and the doc comment says so.

*Exit, met.* `app.completion.dom.test.tsx` mounts the real `App` with a real xterm:
`git commit -` is echoed onto a real prompt, ⌘E opens the menu with values *and*
descriptions, ↓/↑ move the selection and stop at the ends, and ↵ writes exactly `-amend`
with nothing matching `[\r\n]`. Four mutations were run to check the tests rather than the
code: dropping the `overlayOpen` entry, inserting the whole candidate, binding the action
to Tab, and declining when the line is unreadable — each turns a different assertion red,
the last one inside `app.keybindings.dom.test.tsx`, which is what keeps `ACTION_STATUS`
honest.

What is *not* claimed: no automated test puts a real shell's answer into a real pane. The
two halves are proven separately — a real zsh on a real pty in `shell-integration`, a real
terminal buffer in jsdom — and `docs/MANUAL-TEST.md` §1e carries the join, along with the
question jsdom cannot ask at all, which is whether half a second feels like a menu opening
or like a hang.

### 03.6 — Degradation, said once — **done, on a surface that exists**
A shell Tervin cannot drive degrades silently to today's behaviour **and says so once**.
Not a toast per keystroke.

**The exit criterion named a panel that does not exist.** §3.2 asked for this "once" in a
Bridge *panel*, and no such panel was ever in `ui/src/components/` — `21-new-surfaces.md`
§21.8 is explicit that the rail is gone, that the panel three specs are waiting for "does
not exist and will not", and that Bridge is built there as a **Settings tab**, satisfying
all three. Spec 21 is 23rd in `ORDER.json` against this spec's 7th, so the fact was built
here and first stated on the surface that existed then: a row in Settings → Shell
integration, and one notice.

**Where it is now.** §21.8 has since landed and the row **moved** into Settings → Bridge
rather than gaining a twin. `settings.bridge.dom.test.tsx` renders both sections and
counts the sentence, so a second statement of this degradation fails a test rather than
shipping. The notice is unchanged: it is still `UndrivableShell::notice`, still
de-duplicated by `AppState::startup_notices`.

**The fact.** `CompletionCache::complete_as_shell` now returns a `CompletionAnswer` —
the completions, and the `UndrivableShell` when there was no driver to ask. It comes out
of the one place that resolved the shell rather than being resolved again above it, which
is what `completion.rs` split resolving from asking for: the surface that states the
degradation needs the shell *by name*, and a second resolve would be a second chance to
disagree with the answer it is describing. Nothing is upgraded by configuration: a `zsh`
on `PATH` still yields `Supported` only where a listing actually arrived, and the row
draws only the shortfall — zsh, bash and fish produce no row at all, because "a driver
exists" is not "your shell has something to offer".

**Said once.** `AppState::shell_completions` records `UndrivableShell::notice()` on every
request, and `AppState::notice` refuses a string it already holds — so "once" is a
property of the recording rather than of a flag someone has to remember to set. That is
why the sentence has to stay a pure function of the shell and its reason: a line, a count
or a timestamp in it would be a different string every keystroke.
`commands::environment` states the same fact structurally (`completion` on
`ShellEnvironment`, two fields, drawn apart) and records the same notice, so a nushell
user who never presses ⌘E is told at startup rather than never.

**The other half of "once" is the UI's**, and it was missed at first. `startup_notices`
is a *record* of what Tervin has decided to say this run, not a queue: it keeps holding
the sentence because the sentence keeps being true, and `commands::environment` is called
by every shell-integration install, every alias reload and every project opened. A rail
that re-took whatever the backend still held therefore undid a dismissal on the next
button press — invisible while every backend notice described something that had gone
wrong once, and permanent for the first one that is always true. `store.ts` keeps
`dismissedNotices` and filters the merge against it; nothing is signalled back to Rust,
because a user having read a sentence does not make it untrue.

**`completion_unsupported` now has a reader, and it is not the reader for the case above.**
The shell-with-no-driver case never produces that code: `complete_as_shell` answers it
with `Ok` and a `ShellCompletions` whose support level is `Unsupported`, which the menu
already drew from the reason, and that arm has to keep returning `Ok` because it is the
one place the `--help` fallback runs for the users it was written for — returning `Err`
there to make the code cover it would silently re-break the 03.2 repair. What the code
does cover is the narrow failure `CompletionError::Unsupported`'s own doc describes:
`completion_shell` found a zsh and the driver could not find the same binary a moment
later, which needs a search path that changed underneath the two calls. `CompletionMenu`
prints that reason verbatim rather than prefixing "Tervin could not complete this line",
because nothing about the line failed; the other three codes keep the wrapper, since they
describe an attempt. The three `CompletionError::Unsupported` reasons in the drivers
gained the "Path and command history still complete." clause the `UndrivableShell`
reasons already had, since the menu now shows them as whole sentences.

*Exit, met:* `an_undrivable_shell_is_reported_once_however_often_completion_is_asked`
(in `tests/completion_notice.rs`, which has a process to itself because it redirects
`HOME` to build a real `AppState` and `HOME` is process-wide) drives twenty prefixes of
one line through the body of `shell_complete` under `/usr/local/bin/nu`, asserts each
answers empty and `Unsupported` rather than erroring, and asserts `startup_notices` holds
exactly one line about completion — then drives a real zsh through the same method and
asserts the count stays one.
Two mutations were run: putting the line into the notice turns it red at 20 against 1, and
dropping the shell from the Settings row turns
`states_a_shell_it_cannot_drive_by_name_and_by_reason` red.
`says_nothing_about_completion_for_a_shell_there_is_a_driver_for` holds the other half.
`does_not_hand_back_a_notice_the_user_dismissed_when_the_environment_is_reread` drives the
UI half: dismiss, then press **Remove** on a shell-integration row, and the rail stays
empty. In the menu,
`says_a_shell_with_no_driver_was_never_asked_rather_than_that_the_line_failed` pins the
case a nushell user actually hits — a resolved answer, not a rejection — and
`does_not_blame_the_line_when_the_shell_it_resolved_was_gone_before_it_ran` pins the code.

What is *not* claimed: no automated test runs Tervin under a real nushell. The shell is
named rather than set, for the reason the tests below give — writing `$SHELL` into the
process while other threads spawn children off it is a data race, not a test — so what is
proven is every layer from `completion_shell_named` outwards, with the resolution itself
tested against strings in `shell-integration`.

One thing the 03.2 repair landed for the user this slice is about: with `--help` parsing
turned on, a shell Tervin cannot drive reaches the fallback. It did not before — the arm
that ran it was in a function nothing in the product called — so the setting did nothing
for exactly the people it was written for. See 03.4 and 03.7.

### 03.7 — `--help` parsing as opt-in — **done**
`crates/shell-integration/src/help_parse.rs`, off unless the user turns it on in
Settings → Shell integration. The setting is the product decision, so it is a *type*:
`HelpParsing` travels from `commands::shell_complete` through the cache to the driver,
`Default` is `Off`, and `HelpParsing::from_setting` accepts exactly one spelling —
anything else, including an absent row and an unreadable database, runs nothing.
Nothing writes a default row at startup, so "off" and "never asked" behave identically
while staying distinguishable for whoever offers this once.

**Two conditions, both refusals, and their position is the design.**
`fall_back_to_help` is handed the shell's own answer and runs nothing unless the setting
is on *and* the shell offered nothing at all — a command the shell already completes must
never cause an execution, and that fact is only in scope after the driver has answered.
`help_completions` then refuses again, without starting anything, unless the word being
completed is a flag, the command word is not still being typed, it contains no path
separator (`./configure` is not something to start on a keystroke), and it resolves on
the search path to a file with an execute bit.

**What runs is `<program> --help` and nothing else.** Not `-h`, which is
`--human-readable` on `df`, `du` and `ls`; no shell, so no word is ever parsed as shell
syntax; and none of the words the user typed are passed as arguments, so a half-written
`rm -rf / -` runs `rm --help`. stdin is null, stdout and stderr are both read — `gofmt
--help` writes its ten lines to stderr and nothing to stdout, measured — and the output
is bounded twice: one second, and 128 KB. Both bounds are load-bearing rather than
defensive: BSD `yes` repeats its argument, so `yes --help` prints `--help` forever.

**The answer says where it came from.** `ShellCompletions` gained `help_program`, set
only when a binary was executed, and the menu's footer switches on it: "your own shell's
completion answered" is not a sentence Tervin may print about flags it read out of a
program it ran. The setting is also on the cache entry beside `PATH`, so turning it off
*discards* what it produced rather than serving it for the rest of the TTL.

The parser is pure, so it is tested against text: fixtures captured from `cargo build
--help` (clap), `python3 -m http.server --help` (argparse) and `gofmt --help` (Go's
`flag`), committed under `tests/fixtures/help/`. It reads flags, not subcommands, and
does not reassemble a description the program wrapped onto a second line; both are
written down rather than discovered.

*Exit, met.* `cargo test -p shell-integration -- help_parse` runs thirteen tests.
`nothing_is_executed_while_the_setting_is_off` drives a real zsh on a real pty for a
command the shell cannot answer, with a probe binary on `PATH` that records its own argv
when it runs, and asserts the file does not exist; `turning_the_setting_on_is_what_runs_the_program`
asserts it does, that the argv is exactly `--help`, and that the flag that arrives exists
nowhere but in that probe's help. `a_command_the_shell_answered_is_never_executed` holds
the other half of the gate. Five mutations were run against the Rust — dropping either
guard, `-h` for `--help`, removing the size cap, removing the prefix filter — and each
turns a different test red.

**One combination shipped unexercised and was wrong: an undrivable shell with the setting
on.** Every test here entered through `completions_from` with a `CompletionShell` in hand,
so the arm for a shell there is no driver for was asserted nowhere — and it did not run,
because the only code that reached it was a resolve-and-ask function the product does not
call. `tervin-app`'s
`an_undrivable_shell_reaches_the_help_fallback_the_user_turned_on` and
`an_undrivable_shell_runs_nothing_until_the_user_turns_it_on` now go in the way
`shell_complete` does, with `$SHELL` passed rather than written into the process, and a
real probe program on a real search path. In the UI, `settings.completion.dom.test.tsx` asserts the row
reads off on a fresh profile *before and after* the database answers, writes nothing by
itself, and carries the cost sentence verbatim; three more mutations check it.

What is *not* claimed: no automated test puts a real program's `--help` into a real pane.
`docs/MANUAL-TEST.md` §1e carries that join, along with the judgement no test makes —
whether the copy reads as a cost or as a feature.

## Also in scope: the command inspector — **done**

Warp shows a command's parsed structure inline. The pieces exist — `rules-engine`'s
classifier already splits compound commands, and completion now knows subcommands and
flags. A small surface showing what a command will do before `Return` is a Warp parity
item that costs little on top of this spec. Add it if 03.1–03.7 land clean; drop it if
they do not.

**It was dropped once, when 03.6 was still missing**, on its own condition rather than on
a judgement about whether it was worth building — the inspector's whole content is a claim
about what the shell and the classifier make of a line, and 03.6 is the slice that admits
when the shell was never asked at all. Narrating a parse while the admission that there
was no parse was still missing would have made Tervin look *more* capable exactly where it
was least. The order mattered: state the absence, then decorate. The absence is stated, in
Settings and in one notice, so the condition is met and this is built.

**Where it is.** A strip above the completion menu's candidates, from `command_inspect`.
It draws the commands the line splits into, each one's program, the `VAR=value` prefixes
lifted off it, its arguments in the order they were typed, and the tier `rules-engine`
gives that command on its own.

**The two constraints, and how each is held.**

*One parser.* `rules_engine::inspect` reuses `split_segments` and the same `assess`
that `classify` calls, so a command's tier in the strip is produced by the code that
judges an agent's tool calls rather than beside it. Three tests fail if that ever stops
being true — `the_line_the_inspector_reports_is_the_line_the_gate_would_act_on`,
`a_commands_tier_is_the_tier_that_command_would_get_on_its_own`, and
`the_strip_splits_a_line_into_the_commands_the_classifier_split_it_into` — over a table of
lines a display parser gets wrong: a `;` inside quotes, a substitution that runs a second
program, an assignment that is not the program.

**Those three were not enough, and the line they missed is `curl … | sh`.** All three
compare `inspect` against `classify`, which proves only that two functions in one file
agree. The gate is `RulesEngine::evaluate`, and it used to add the download-and-execute
check *after* calling `classify` — so the canonical installer one-liner was critical to
the gate and low to the strip, with two muted `low` chips and nothing to say, on the one
surface built to say it. The rule now lives in `assess` with every other rule, `evaluate`
adds nothing of its own, and `the_tier_the_strip_shows_is_the_tier_the_gate_would_reach_for`
compares the strip against the real gate rather than against its neighbour.

Two consequences worth knowing. `Segment` carries `piped_from_previous`, because
`curl a.sh | sh` and `curl a.sh; sh b.sh` are the same set of programs and only one of
them runs what it downloaded — losing the separator makes them the same line. And
`LineParse.cross_command_reasons` carries the reasons that belong to the line rather than
to any command in it, so the strip can attribute the sentence to the pipe rather than
guessing which of two honestly-low rows should wear it.

*The row is the line that was typed.* Arguments cross IPC as one ordered list with a role
per token, not as a list of flags and a list of operands. Regrouped, `kubectl apply -f
k8s/ --context prod-cluster` draws as `apply -f --context k8s/ prod-cluster`: `--context`
is separated from the value that makes the line critical, and `-f` is given someone
else's. A strip whose claim is that it shows the classifier's reading may not invent a
command line to show it in. `the_arguments_come_back_in_the_order_they_were_written` holds
the Rust half — including, over the awkward table, that every argument appears in its own
command's text after the one before it — and
`draws_the_arguments_in_the_order_they_were_typed` holds the UI half.

*Observation, never a gate.* `classify` marks its assessments enforceable to mean Tervin
**can** hold a gate for that kind of action, which is true of an agent's tool calls and
false of a line a user types at their own prompt — those bytes go to a pty and the shell
runs them. `command_inspect` is the caller `classify`'s own comment names, the one that
only observes: it sets `enforceable` false on every assessment it returns, and the strip
reads the word off that field rather than writing it in.
`every_tier_the_command_inspector_returns_is_marked_unenforceable` holds the Rust half and
`takes_the_word_for_the_gate_from_the_assessment_rather_than_writing_it_in` holds the UI
half, by feeding it `true` and asserting the word changes.

*The row shape.* The two-column fact list already in `ProjectInstructions`, at the same
`11rem` key column, rather than a fourth variant for 20.9 to reconcile.

**One thing the spec did not ask for and it does anyway.** Aliases are expanded before
classification, for the reason `rules_evaluate` expands them: `deploy` is an unknown
program and classifies as low, so a strip reading the typed line would report the safest
possible tier for the most dangerous possible command. The substitution is returned and
drawn, because a parse of a line the user cannot see is worse than no parse.

**Expansion alone left three ways to reach that same failure silently**, all of them
inside the alias snapshot the strip already had in its hand:

- **A shell function is not an alias.** `deploy() { kubectl apply --context prod; }`
  expands to nothing, so the classifier meets an unknown program and finds nothing to
  say — and `low` with no reasons is `classify`'s own module doc read backwards.
  `ShellAliases::functions` exists to make this sayable and had no production caller at
  all. The command is now `Moderate` with the reason on its own row, never lower than
  what the rules already found: `a_shell_function_never_lowers_a_tier_the_classifier_already_reached`.
- **An alias table that could not be read is an empty alias table.** An unrecognised
  `$SHELL`, or an rc file slower than the 5s enumeration timeout, expands nothing — so
  the tier is the tier of the word as typed, which is exactly what expansion exists to
  prevent. `caveats` says so in the words Settings already uses ("This is not the same as
  having none"), with the note naming the cause, and only when enumeration actually
  failed: a caveat drawn under every line is one people learn past.
- **zsh global aliases are recorded and not applied.** `alias -g PROD='--context
  prod-cluster'` can substitute a word anywhere, and `shell-integration` deliberately
  declines to emulate that. When a word in the line *is* one, the strip names it and its
  value and says the tier was read without it — disclosure rather than a guess at where
  it applies.

**Not claimed.** No automated test lays this out. Whether four rows are readable in that
space, and whether the disclosure reads as a limit rather than as reassurance, is
`docs/MANUAL-TEST.md` §1e.

## Verification

```sh
cargo test -p shell-integration -- completion   # the drivers, against a real zsh, bash and fish
cargo test -p shell-integration -- help_parse   # the `--help` opt-in, against a probe that records being run
cargo test -p tervin-app -- completion          # the cache and the IPC command
cargo test -p rules-engine -- inspector         # one parser: the strip's tiers are the gate's
cargo test -p tervin-app -- inspector           # every tier crosses IPC unenforceable
pnpm exec vitest run app.completion             # the menu and the strip, against a real xterm
pnpm exec vitest run settings.completion        # the setting: off on a fresh profile, and its copy
pnpm exec vitest run app.keybindings            # ⌘E is dispatched; Tab is not taken
cargo test --workspace
TERVIN_COMP_DEBUG=1 pnpm app   # then type `git commit -` and press ⌘E
```

Exit criteria for the spec, from §3.2: *"`git ` offers subcommands, `git commit -` offers
flags, both sourced from the shell. A shell Tervin cannot drive degrades silently to
today's behaviour and says so once"* — in a Bridge *panel*, which §3.2 named and nothing
ever built.

Met, with one correction that is 03.6's: **the saying-so is one row in Settings → Bridge
and one startup notice.** `21-new-surfaces.md` §21.8 built Bridge as a Settings tab
sixteen specs later, and the criteria that had been waiting on a panel are satisfied by
the tab; that slice *moved* this row into it rather than building a second statement of
the same fact.
