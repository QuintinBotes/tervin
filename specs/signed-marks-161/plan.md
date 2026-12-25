# Signed shell marks (#161)

The owner decided on 2026-12-24 that this is designed and built.

## The fault

A Block's command, start and exit status are read from OSC 133 and OSC 7373 in the pane's own
byte stream, and its directory from OSC 7. Anything that can print can write them: a file, a
server's reply, a directory name in a prompt. The result reaches the Ledger as a Run.

## The rule

A mark counts only if the pane's own shell signed it. Any other mark is output: it opens, closes
and names nothing. There is no exception for a pane with no secret, because an exception is a
place where the fault still is.

## The secret, and how it reaches the hook

- `PtySession::spawn` makes the secret, in whichever process owns the pty (the daemon or the
  window). It is two numbers from the system's random source. It crosses no socket and no IPC.
- It is written to a new file, mode 0600, in Tervin's private runtime directory. The shell is told
  the file's *name* in `TERVIN_MARK_KEY`.
- The hook reads the file into two shell variables that are never exported, removes the file and
  unsets the name. For zsh and bash that is the first thing the generated startup file does, before
  the person's own configuration starts anything. A hook the person sources themselves does it when
  it loads. fish, PowerShell and nushell do it when the hook loads.
- Tervin removes the file itself at the first signed mark and when the pane ends.

An environment variable holding the secret was rejected. Children started before the hook inherit
it, and the kernel keeps a process's first environment readable (`ps eww`, `/proc/<pid>/environ`)
after the shell unsets it.

**VS Code** (public documentation, "Terminal Shell Integration") passes a nonce to its script and
expects it back with the command line (`OSC 633 ; E ; <command> ; <nonce>`). Its documentation says the nonce
is to verify that the sequence came from the script and prevent command spoofing. The same value is
sent every time, and only the command line carries it. Here every mark that a record is built from
carries a value, including the exit status, and each value works once. No code was copied.

## The signature

Each signed sequence ends in `;sig=<n>.<a>.<b>`, for example `133;D;0;sig=7.1555084166.48638538`.

- `n` counts up for each mark the shell writes. `a` and `b` are HalfSipHash-2-4 (64-bit tag) of `n`
  and the kind of mark (A, B, C, D, metadata, directory), keyed with the secret.
- Tervin accepts a mark if the tag is right and `n` is above every `n` it has accepted. A gap is
  allowed: a mark can be lost inside a broken sequence. A copy of a mark that has been seen is refused.
- One repeat is allowed. `B` sits in the prompt string, and zsh and readline draw the prompt again
  on a resize or a prompt reset. While a `B` is the newest accepted mark, the same `B` counts again.
  On the host `B` opens and closes nothing.
- A signed payload holding a control byte is refused. The scanner keeps an `ESC` inside an
  unfinished OSC as content, so a program could print `ESC ] 133;D;0;` without an end and let the shell's own
  mark finish it. The joined payload would end in a true signature and start with a forged status.
- The rest of the payload (the exit status, the command text) is not under the tag. The signature
  and the text are one write from the shell, so nobody holds an unused signature to put on another text.
  Hashing a long command line in shell arithmetic would be slow.

Why this hash: it needs only 32-bit adds, shifts and exclusive ors, so bash 3.2, zsh, fish's
`math`, PowerShell and nushell can all do it with builtins. Measured on this machine per mark: zsh 0.08 ms, bash 3.2
0.27 ms, PowerShell 0.05 ms, fish 2.6 ms; a command writes six marks. No process is started at a prompt. The key
is 64 bits. That is enough against output that must guess blind; whoever can read the
raw stream and run a search of 2^63 has the easier routes listed below.

## Where it is checked

In `ChunkAssembler`, the one place that turns sequences into signals. An unsigned OSC 133 or 7373
becomes `ShellSignal::UnsignedMark`, so the Block builder, the program-status rule and the host all
see the same answer without a check of their own. The bytes still go to the renderer unchanged, and
an unsigned mark's own bytes stay out of a Block's captured text, as now.

**The window follows the host.** It has its own reading of OSC 133, which must not differ. The host
sends, on the pane's output channel and before the bytes, the payloads of the OSC 133 marks it accepted
in that chunk. The window's handler acts on a mark only if its payload is on that list, and takes it off.
The channel is ordered, so the list is always there first. The window never sees the secret and
verifies nothing. If the two parsers disagree about what a sequence is, the mark does not count.
A tmux control-mode pane has no list, so no mark in it counts; it has no Blocks today either.

The daemon owns the counter with the pty, so a restarted window attaches and goes on. The daemon
protocol takes a new version: a spawn says whether to sign, and a chunk carries the accepted payloads.
Replayed marks are announced to the window as they were accepted and still make no Block.

## Directories (OSC 7)

The hooks sign it too. Unsigned, it is common and legitimate, so in a pane whose shell signs:

- one naming another host still says the pane has gone there. The clipboard question names that host,
  and nothing local is offered for its paths. Tervin only becomes more careful;
- one naming this machine is ignored. It cannot bring a pane back from a remote host, nor choose the
  directory a Block or a new pane gets.

In a pane that has no secret, OSC 7 works as today: no Block forms there.

## The three reasons #161 gave

1. *The window reads the marks again.* It now follows the host's list.
2. *A nested or remote shell cannot carry the secret.* Its marks do not count, and the pane says so
   (below). Guessing from the command line which marks to trust is the fault again.
3. *nushell writes its own marks.* The hook turns them off and writes signed ones, when it holds a secret.

## Shells

| | |
|---|---|
| zsh | The `B` in `PS1` is rewritten at each `precmd`, because `PROMPT_SUBST` is off by default. The secret is `typeset -H`, so `set` does not print it. |
| bash | `PS1` holds `${__tervin_b}`, which bash expands at each drawing. With `promptvars` off the `B` is unsigned and the pane says its prompt end is missing. |
| fish | Needs 3.2, the first whose `math` has `bitxor`; an older one writes unsigned marks. The marks fish 4 writes itself are unsigned and no longer count twice. |
| PowerShell | As today, a command and its result are reported together at the next prompt. |
| nushell | Signed A to D and directory from hooks; the `B` goes on the prompt indicators, whose own value is kept and asked at each drawing. |
| subshell `( )` | Writes no marks. |
| nested shell, `exec`, `sudo`, `su`, a container, `ssh`, tmux | No secret, so no Blocks. `exec zsh` in a pane whose `.zshrc` sources the hook is included: the first shell took the secret. |
| a hook placed by hand on a remote host | Marks arrive and do not count. **This feature is lost.** |
| another terminal's integration, or a shell Tervin has no hook for | The same. |

Marks split across reads are joined by the scanner before the check, as before.

## What a person sees

A new integration state, `unsigned`: "The shell at this prompt marks its commands, but the marks do
not carry this pane's signature, so Tervin does not record them. Open a new pane on this machine for
Blocks." It is raised when a whole unsigned prompt has been marked (a start, then any other mark, with no
signed prompt or command between them) and either this pane's own shell
never signed one, or the last command handed the prompt to another shell. A start alone is not enough:
fish 4 writes marks of its own beside the hook's. In a pane whose shell is signing,
an unsigned mark printed by a program changes nothing and says nothing.

**A shell that prints its own variables.** `set` in bash or fish prints the two numbers. They would
then be in the Block, the database and the scrollback. The host watches for both numbers in output, close
together. After the mark that ends that command it forgets the secret, so what was stored opens nothing, and the pane says:
"This shell printed the secret that signs its marks, so Tervin records nothing more here."

**An update.** A daemon from before the change is refused by the version check, which already says so,
and its panes stay with it. Tervin rewrites its hook file at every pane, now including the case
where the person's own rc sources it. A copy kept elsewhere writes unsigned marks and gets the sentence.

## What is still possible

Printing does not work any more. What is left needs a program running as the person, or code inside the shell:

- Code the shell itself runs (`source`, `eval`, a plugin, a prompt theme) can read the variables.
- A program can change the hook file or an rc file for the next pane, attach a debugger to the shell,
  or read the secret file between the spawn and the hook. If the hook never loads (an rc
  file that ends in `exec`), the file stays until the pane ends.
- A background program that writes at the same moment as the shell can cut into a long command line's mark. An exit
  status is one short write.
- A program can hide a true mark by leaving a sequence open. The Block then ends as Unknown, never as a pass.
- Output can still draw text that looks like anything. The status is what the shell reports, and Tervin has no second source.
- What a program says about itself (OSC 777, 7501, 9;4, titles) is a claim and is not signed.

- After about 2.8 million commands in one pane the count no longer fits and no mark counts. The pane does not say so.

## Tests, written first

Real shells on a real PTY: `a_program_that_prints_a_pass_does_not_finish_a_command`,
`a_directory_name_a_prompt_prints_opens_no_block` (the pinned test, turned round),
`a_mark_copied_from_earlier_output_does_not_work_again`,
`no_program_a_shell_runs_is_given_the_secret`, `an_unfinished_sequence_cannot_borrow_the_shells_signature`,
`a_nested_shell_is_said_to_be_unsigned`, `a_shell_that_prints_its_secret_is_no_longer_believed`; and in the window,
that a mark not on the host's list does nothing.

## Not built

- Remote Blocks. `LC_TERVIN` could carry a secret over `ssh`, at the cost of sending one to
  another machine and leaving it in the first environment of the remote shell. That is the owner's to decide.
- A way for an `exec`ed shell to get a new secret. Any program could ask the same way.

## Review, round 1

`review-round1.md` is the reviewer's text as it came: NO-GO, on the build before the fixes below. The reviewer
says it **did not assess forgery or where the secret can go**, so those two rest on the tests above and on
no second reader. There was no second round.

Fixed, each seen failing first unless it says otherwise:

- the hook refresh replaced any `tervin.nu` in nushell's autoload folder. It now replaces only a file that starts
  with the hook's own title line (`a_refresh_replaces_a_hook_tervin_wrote_and_no_file_of_the_users`, written with the fix);
- `set -u`, a `readonly r` of the person's, and `set -T` in bash broke the marks
  (`strict_options_and_a_readonly_name_of_the_users_do_not_stop_the_marks`);
- nushell indicators were replaced by fixed text, and nushell 0.118's own `> ` was lost
  (`a_nushell_indicator_is_still_worked_out_at_every_prompt`);
- a fish older than 3.2 drops the secret and is said to be unsigned. Checked by hand with a stand-in `math`, not an old fish;
- the pane header says "not recording commands" and no longer that there are no marks.

Left, with the reason:

- **bash names the wrong command** when a line is kept out of history (`HISTCONTROL=ignorespace` and a leading space):
  the entry before it gets the result. It was so before this change, and is a fault of its own.
- A mark cut in two by a reattach is lost in the window, because a line is written into the terminal between the
  halves. It was so before; #903 takes that line out of the terminal.
- After a reload, a pane whose shell printed its secret says it records until its next prompt, and then says its marks are not signed.
- The first Block after a reattach can have the directory from before it. It was so before this change.
- The count's limit, above.
