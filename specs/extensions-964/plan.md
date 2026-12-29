# Plan: macOS keeps an extension's program from the person's files and the network (#964)

Slice 11 of `specs/058-extensions/spec.md`; the design is `specs/058-extensions/confinement.md`. It changes how a
protected program starts and what a person agrees to, so this is written before the code and the review is of the diff.

## A start

`sidecar.rs` still starts, watches and stops the program. For an extension it asks `extension_program::command`
for the process to spawn:

- **Unconfined** (the manifest says so): what it was before this slice, to the variable.
- **Otherwise**: `confine::command`, the only place that names `/usr/bin/sandbox-exec`. It first asks for the
  self-test's answer and gives no process without a pass, so no caller can leave the test out.

The profile is `crates/tervin-app/src/extension.sb`, compiled in and passed as text with `-p`. `measure.py` reads the
same file. Paths go in as `-D` parameters and never into the text. `EXT` and `SOCK` are resolved to real paths. `TMP` is
the real path of the folder that holds it, plus the id: the program may write to its folder, so it could put a link in
its place, and following that would open what the link names.

`sandbox-exec` becomes the program, so its process id and start time stay the ones the socket's caller check has.
Tervin Rules, the approval sheet, the audit and the Ledger have the program's own command and not the wrapper.

Before the exec every descriptor above 2 is closed or already close-on-exec, by the loop `drive.rs` uses.

## Its folder

`<data>/extension-homes/<id>`, mode 0700, is `HOME` and `TMPDIR`. It is made at a start, kept over a stop and an
update, and deleted by Remove. A new install under an id that was removed never finds an earlier one. `PATH` is the
directories of the profile, because the person's own are not readable from inside.

## The manifest

`network` and `unconfined` are keys of `[program]`, each a string: the author's reason, cleaned and bounded as an
ask's. Both at once is refused, because `unconfined` already has the network. They are bytes of `extension.toml`, so
the digest covers them. Without either the program is confined, also for a manifest written before this.

## The self-test

`confine::check`, once for each launch of Tervin, at the first press of Start for a confined program and before Tervin
Rules are asked. It is on the blocking thread of `extension_start`. A second press waits for the same answer.

One Perl program does six acts, with decoys in a new folder under Tervin's data: read its own folder, write its private
folder, read a file elsewhere, write one, connect to a listener of Tervin's, read another program's arguments. It runs
three times: plain, confined, confined with `network`. All six must work plain. Confined, the last four must each
answer `EPERM` and the first two must work; with `network`, the connection works and the other three are refused. Any
other answer, another error number among them, is a failure and is kept until Tervin quits.

Perl, because it is part of macOS, starts in milliseconds and can make the system call that reads another program's
arguments. If macOS drops it the test fails and confined programs do not start.

## What the page says

From the host: the two reasons, whether the test passed in this launch, and why it did not. The sheet and the row draw
the sentences of `confinement.md` only after a pass. Before one they say what Tervin will check and that the program
does not start otherwise. After a failure there is no Start button and the reason names the act.

## Not macOS

A confined program does not start and its row says why. An unconfined one is as before.

## Not here

A file or folder at home, a list of hosts, confining a project's sidecars, catalogues, updates.
