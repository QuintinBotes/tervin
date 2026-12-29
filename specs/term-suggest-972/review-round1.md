# Review round 1

One independent read-only Codex review (gpt-6.3-astra) of the built diff. Verdict: **NO-GO**, with the
findings below it. What was done about each comes first; there was no second review.

| Finding | What was done | Held by |
|---|---|---|
| P1-1 completion while typing reaches the network, or runs `--help` | The shell asked while somebody types runs with every socket refused. A completion function can still run a local program, `patch --help` included, and the switch says so | `a_shell_asked_while_somebody_types_can_reach_no_network`, `a_confined_shell_still_answers_from_this_machine` |
| P1-2 a running program's text is read as the line | A Return sent to a prompt ends it for suggestions, whatever the shell has marked | `a_program_that_writes_on_the_prompts_row_is_not_asked_about` |
| P2-3 correction joined to text after the cursor | The whole row and its continuation are read before filling | `correctionoffer.dom.test.tsx` |
| P2-4 stale suggestion taken by the keys | Taken only at the prompt and line it was drawn for | `no_key_types_a_suggestion_at_a_program_or_after_another_line` |
| P2-5 git option value replaced | No correction where a quote, escape or expansion comes before the subcommand | `a_word_inside_a_quoted_option_is_not_taken_for_the_subcommand` |
| P2-6 permission not rechecked after the pause | The whole decision is made again when the pause ends | `switching_it_off_during_the_pause_is_enough` |
| P2-7 answers shared between prompts and panes | An answer belongs to one prompt | `an_answer_is_not_kept_for_the_next_prompt` |
| P2-8 two windows ignoring at the same moment | Not fixed: it takes a key press in two windows within the same few milliseconds, and costs one press again. Marked in `ignoredsuggestions.ts`. The race inside one window is fixed by one queue; that has no test | none |
| P3 | Words softened about functions defined in a session and about ties; the offer scrolls into view and keeps its spaces; the shell switch is disabled while suggestions are off | not tested apart |

## The verdict as given

I reviewed the plan and all 28 files in `git diff 7f56e483`, including the staged changes. **There are two P1 findings.** The most serious is that enabling inline shell completion can cause a network request without the user submitting a command.

### P1 — Blocking

### 1. Inline completion can contact another machine and run `--help`

**Introduced by this change.** The completion driver already existed. Calling it automatically while typing is new.

With both suggestion switches enabled, no matching history, and zsh as the completion shell, pause for 300 ms on either input.

| Input | Observed request from zsh |
|---|---|
| `scp build:/reports/q` | `ssh -o BatchMode=yes -a -x build command ls -d1FL -- /reports/*` |
| `patch -` | `patch --help` |

I reproduced both in a real zsh PTY using the installed completion functions and logging substitutes for `ssh` and `patch`. No network connection was made.

The path is `shellsuggest.ts:63–79` → `commands.rs:12390–12414` → `completion.rs:506–520,780–789,809–811`. `HelpParsing::Off` correctly disables Tervin's explicit fallback. The subsequent shell completion runs unrestricted completion functions.

The installed zsh functions confirm both paths in `_ssh:712–714`, `_remote_files:38–71` and `_patch:3–4`.

The new test at `commands.rs:21568–21573` checks the enum value alone. It cannot establish the execution guarantee.

**Required:** Keep automatic completion within a mechanism that can enforce the promised restrictions. The existing interactive completion driver cannot establish them.

### 2. A running program can supply the text used for automatic completion

**Introduced for automatic completion.** The underlying prompt tracking limitation predates this change.

PowerShell reports `133;C` and `133;D` together when the command finishes, as documented and implemented in `assets/tervin.ps1:3–6,113–129`.

Consider a PowerShell pane running a child that moves the cursor back to the previous prompt row, clears it and prints `patch -` while remaining open.

- `TerminalPane.tsx:1729–1742` reads that row as the current command.
- `TerminalPane.tsx:3631–3659` accepts it because `markedCommandOpen` is still false.
- `shellsuggest.ts:63–75` submits the program's text for completion.

I reproduced the screen-reading behavior with xterm. I did not run PowerShell itself.

This also invalidates the blanket nested-shell guarantee. A nested shell can be running before the outer shell has reported command start. The same issue applies to a remote session entered from such a shell.

There is already stronger host-side evidence in `state.rs:2192–2198` and `builder.rs:605–632`, where writing Return invalidates the known prompt position. The new IPC request carries no pane identity with which to consult it.

### P2 — Correctness and consent

### 3. A correction can be inserted into a nonempty command

**Introduced.**

Run `gti status`, exit 127, and get the `git status` offer. Type ` --short`, press Ctrl-A, then click the offer.

`currentLine` at `TerminalPane.tsx:1741–1742` returns `""` when the cursor is at the prompt column, regardless of text to its right. `fillEmptyPrompt` at `3681–3687` accepts that answer and writes `git status`.

The resulting command is `git status --short`, which was never offered as a whole.

I reproduced the empty-prefix result and the write with xterm. Check the entire editable line, including the suffix and wrapped continuation, before filling.

### 4. Both new keys can consume a stale suggestion, including during execution

**Introduced for the two new keys. The existing whole-suggestion accept key already had the underlying defect.**

With history containing `cat notes`, type `cat`, press Return, then press ⌘→ before the next suggestion render.

`TerminalPane.tsx:5644–5650` caches the suffix. The command-start handler at `6162–6172` sets `markedCommandOpen` without invalidating it. `liftSuggestion` at `3666–3672` trusts the cached string, and `takeSuggestedWord` at `3698–3702` can send ` notes` to the running `cat`.

There is a separate invisible-suggestion case during a pane move. Cleanup removes the element at `6523` while preserving the handles at `6544–6556`. Both new actions can still claim the key before a new render.

`ignoreSuggested` at `3706–3712` can also join a stale suffix to a different current prefix and permanently ignore a command that was never drawn.

I exercised both handlers with a missing suggestion element and an open command. Both returned handled.

### 5. Git output can change an option value instead of the subcommand

**Introduced.**

I ran this against real Git with English diagnostics.

```sh
git -c user.name=Jo\ comit comit -m test
```

Git exits **1** and suggests `commit`.

`correction.rs:63–70` splits on spaces without understanding escaping. Lines `130–143` skip only `user.name=Jo\` as the value of `-c`, select the first `comit`, and find a matching diagnostic. Lines `53–58` consequently construct:

```sh
git -c user.name=Jo\ commit comit -m test
```

The user's configured name changed. The misspelled subcommand remains.

The plain-name and edit-distance checks at `74–80,146–156` do constrain the replacement characters. They do not prove that the replacement occupies the subcommand position. Refuse ambiguous option syntax or use a tokenizer that preserves source spans.

### 6. A delayed request can outlive its permission to run

**Introduced.**

Type `npm r` with suggestions enabled, then disable shell suggestions during the pause. The same issue applies if the pane becomes remote before dispatch.

The checks at `TerminalPane.tsx:3631–3652` happen when scheduling. The delayed `wanted` callback at `3657` checks only disposal, command state and line equality. `shellsuggest.ts:63–75` then starts the shell.

I exercised that callback after changing the pane to remote and disabling the setting. It still returned true.

Recheck the complete eligibility decision at dispatch, including focus, pane identity, cwd, switches, remote state and history.

### 7. Completion state leaks between panes and prompt generations

**Introduced.**

Pane A asks for `git ch` in `/same`. While the request is pending, focus pane B with the same cwd and line.

`Shellsuggest.ts:32–34,45–48` shares one request across the entire window and returns early on identical text. The answer at `82–85` refreshes A alone. B receives no refresh and can later reuse A's answer.

I reproduced that ordering in memory. An intervening empty line also leaves the previous answer reusable, because `TerminalPane.tsx:3635–3636` returns before invalidating it. The window cache can therefore retain an answer beyond the host's ten-second expiry at `state.rs:262`.

The outstanding request needs a pane and prompt generation. A shared concurrency limit can remain separate.

### 8. Two windows can lose ignored commands

**Introduced.**

Start with `[]`. Window A ignores `git status` while window B ignores `npm test`. Both read `[]` before either writes.

`ignoredsuggestions.ts:51–61` serializes writes inside one JavaScript module instance. Each window has its own instance. `commands.rs:13886–13901` implements separate reads and writes.

I reproduced the final stored value `["npm test"]`. Window A's change was lost.

A second race exists within one window. An earlier `loadIgnoredSuggestions` response at `35–39` can publish stale data after a successful write at `60–61`. I reproduced that too.

Make the host perform an atomic add/remove operation and invalidate or version window snapshots.

### P3 — Misleading answers and presentation

- **An existing command can be called a typo.** Define `gti() { return 127; }` in the current zsh session after alias discovery, then run `gti status`. The snapshot at `lib.rs:115–125` cannot see it. `correction.rs:99–119` can offer `git status`. The claim in `ARCHITECTURE.md:2559` that existing words are never corrected is too strong.
- **Equal-distance candidates do receive answers.** `correction.rs:165–178` breaks ties using transposition, prior use and first character. Its own tests at `254–258,286–291` demonstrate this. The plan and `CHANGELOG.md:28–29` promise silence on ties.
- **A correction can appear below the visible history.** `HistoryColumn.tsx:159,262` follows the bottom when cards change. `CorrectionOffer.tsx:22–23` inserts its button later through independent state. An already overflowing column has no corresponding scroll adjustment.
- **The correction button does not faithfully display every line it fills.** `CorrectionOffer.tsx:35–42` uses normal whitespace collapsing. For example, `gti commit -m 'a  b'` can display a different message from the one sent. Preserve whitespace and use the repository's existing wording about shell key bindings.
- **The shell switch can appear enabled while doing nothing.** `keyboard.tsx:886–911` exposes independent switches, but `TerminalPane.tsx:3631` requires history suggestions to be enabled before shell suggestions are reachable.

### What held

I found no direct route through the correction parser for output to contribute a newline, control character, shell operator or replacement longer than the permitted edit distance. `writeToPane` still validates the text and adds no Return.

The correction host and Thread checks are present, executable discovery does not initiate a login-shell probe, and the explicit `--help` fallback is disabled correctly for typing requests. The ordinary signed command-start path also suppresses inline completion while the command remains marked open.

**Verification:** Full diff and base comparison, real Git, isolated zsh PTY checks, xterm and in-memory TypeScript checks with controlled asynchronous ordering. `git diff --check` passed. I made no edits and did not run the full build or test suites under the read-only instruction.

**NO-GO**
