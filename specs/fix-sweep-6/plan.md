# Plan: the protected parts of the sweep

Branch `fix-sweep-6`. Each section is its own surface and its own review.

## #505: a retention that cannot be read is said (IPC)

**Today.** `history_retention` answers 30 where the stored setting cannot be read, so Settings
marks "30d" though nothing was pruned (#482). And a stored 4294967295 panics at startup: the
store subtracts that many days from now, before the calendar begins.

**Change.**
- IPC: `history_retention` returns the error `read_retention_days` gives, in place of 30. It is a
  read; nothing else calls `retention_days()`, which goes.
- The panel (`PromptHistory.tsx`) already has a sentence for a failed read, but hid the buttons
  under it, which would leave no way to replace a value that cannot be read. It draws them, with
  none marked. Reading the setting back after choosing one is its own step, so a read that fails
  there no longer drops the notice of what was deleted (round 1).
- The panel and Settings said an unread window "is still in force". They say nothing is deleted by
  one that cannot be read, which #482 made so (round 1).
- Store, no schema change: where a window starts before the calendar does, nothing is older than
  it, so nothing is pruned and nothing is held back (`days_ago` answers `None`).

`history_set_retention` is untouched. `scrollback_load` already refuses an unreadable setting.

**Test.** `startup_retention.rs` starts on 4294967295; `indication.dom.test.tsx` rejects the read
and expects the sentence, and every button unmarked.

## #399: a prompt entry is recognised without reading the directory (shell hook) -- taken out

As last reviewed. Three reviews, NO-GO each: the third found commands newly hidden, or prompt
entries newly reported, under a readonly `entry`, a readonly and unset `IFS`, and `nocasematch`
beside an invalid byte. The hook on this branch is unchanged.

**Today.** `__tervin_is_prompt_entry` (`crates/shell-integration/assets/tervin.bash`) splits the
string form of `PROMPT_COMMAND` with an unquoted `for entry in $PROMPT_COMMAND`, which is also
expanded as file names. Tervin's own entry holds `[...]` and `/`, so every DEBUG-trap call reads
the working directory (32 s a command in a `$TMPDIR` of 48 MB), and `true [x]` beside a file
`true x` no longer equals itself.

Six designs that replaced the split were rejected: each changed shell state, or was slower than
the split on some input.

**Change.** The split stays, byte for byte. Before it, two tests that expand nothing answer
nearly every command:

1. A command that is no part of the string is no entry of it: an entry is a piece of the string
   with the space around it cut off.
2. A command with no `;` in it and no space at either end, that stands in the string between two `;` with at most one space
   on either side, is an entry.

Only what neither answers reaches the split: an entry with more space around it, or with a tab or
a newline; a command that holds a `;`, has space at an end, is empty, or happens to be part of the
string. Those are as they were, and so is everything where a readonly `IFS` keeps the split from
being at `;` (round 2).

Both only run while the string is under 2048 characters, because bash 3.2 looks for one string in
another in the square of their lengths. A longer one is as it was.

No variable, option, trap, fork or `local` is added. `[[`, `((` and `case` are keywords, so no
function of the person's can stand in for them. The array form (bash 5.1) never reached the split
and is untouched.

No answer changes but those that reading the split as file names gave. `nullglob` is one of those:
it drops an entry like `echo [x]` where no file matches, so the split never matched it, even
standing in a comment, where that happened to be right (round 2). The split takes a comment's
text for entries with `nullglob` off too.

What the two tests add is linear in the string: counting a
string too long for them is the most, 0.39 s against 0.26 s for 32 lookups in 131,000 `é`.

Left as it was, and found in round 1: under `set -u` the hook's own `COMP_LINE` is unbound, and a
readonly `entry` breaks the split.

**Test.** `a_bash_prompt_entry_is_still_one_where_a_file_has_a_name_it_matches`
(`real_shells.rs`), in a directory holding `true x`, with `PROMPT_COMMAND='true [x]'`.

## #513: an ACP edit's file is asked about (agent boundary) -- taken out

Tried: where an edit's `rawInput` is absent or `{}`, the files its `diff` blocks and `locations`
name stand in for it. Three reviews, NO-GO each, with findings the change introduces: an exact deny
of the bare `edit` no longer matches, and what is rated is text read as a shell line, so a file
named `drop table notes.txt` draws a database warning. What it needs is the files beside the
action's text, for Rules and the sheet each to read, which is a design and not a sweep.
