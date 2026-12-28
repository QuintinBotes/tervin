# Three small answers (#1025): the host part

Decided by the owner on 2026-12-28. Three boxes, one commit each. The first, a Ghostty theme's own
background, text and cursor, is the window's alone and adds nothing here.

## A program asks to read the clipboard (OSC 52)

Until now a read was never answered. Now a person is asked each time.

The decision is made in the host, in `clipboard_read.rs`, and the text never goes to the page: the page
is told a pane, a host and a size, and sends back a number and a yes or a no.

1. A request takes a slot before any thread starts. One question per pane, three in all, and a
   pane that was just answered is quiet for a while: a minute after a no or a question nobody answered,
   two seconds after a yes or a refusal of Tervin's own. A request that gets no slot is dropped.
2. It is refused at once, and said, when: the pane's window does not have the keyboard, the pane is
   the quick terminal's or tmux's, the machine cannot be named, the host is not on the list of hosts that may ask, the
   clipboard has no text, or the text is over 256 KiB.
3. Otherwise the window that holds the pane asks, with the pane, the machine and the size. The
   question goes after 30 seconds, or when the command that asked ends.
4. On a yes everything is read again: the window that answers holds the pane, the pane lives, it is on the
   same machine, the same command runs, the host may still ask, and the clipboard is the one that was
   asked about. Then the reply is written to that pane. A no writes nothing.

`clipboardReadHosts` is a row of its own. A host that may write is not one that may ask to read, and
one on the list is still asked about each time. An unreadable row allows nobody. `settings.toml`
cannot name it.

New command: `clipboard_read_answer(id, allow)`. New events, to one window: `clipboard://read-asked`,
`clipboard://read-ended`. `clipboard://read-refused` gains the reason.

## Quitting asks only when something runs

`quit::running` says of each kept terminal whether it is idle. Idle needs evidence: the supervisor says the
shell itself is in front, and where a window shows the pane, its shell reports commands, none is open
and it is on this machine. Everything else counts as running. `question` is `None` when nothing runs
and nothing is unknown.

An edit in Tervin's own file panel or notebook lives in the page and ends with it. The host did not know of one:
the question that idle terminals always raised was the only thing in the way. New command: `unsaved_files(paths)`, sent
by a window whenever the list changes and held per window, as `pane_places` is. Quitting names them.

## Not done

- No setting that turns reading off for good: a no is quiet for a minute.
- macOS sees Tervin read the clipboard when a program asks, to know its size, before the person answers.
