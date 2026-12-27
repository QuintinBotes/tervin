# Plan: programs that ask Tervin for named things (#955)

Slice 4 of `specs/058-extensions/spec.md`. It changes the IPC surface, the control socket, the audit's actors
and the Ledger's actor column, all protected, so this is written before the code and the review is of the diff.

## One machine, two owners

`sidecar.rs` already starts, watches, stops and reaps a program, hands it a nonce and draws what it shows. It
is not written a second time. A run gets an owner:

| | A project's sidecar (041) | An extension's program (058) |
|---|---|---|
| Declared by | `.tervin/sidecars.toml` | `[program]` in the installed copy |
| Kept in | `AppState::sidecars` | `AppState::programs`, a second table |
| Consent | the `.tervin/` digest | the digest agreed to at the install |
| Stopped by a project change | yes | no: nothing on that path reads the open project |
| Runs in | the project | `/` |
| Environment | Tervin's own | a short list, below |
| On the socket | every verb, through Tervin Rules | only what `[asks]` names |
| Audit and Ledger | `sidecar “<name>”` | `extension “<id>”`, `Actor::Extension` |
| Restart | as declared | never: every start is a press |

`extension_program.rs` holds what is an extension's own: the vocabulary's operations, the check on each call,
the switches, and the rows for Settings.

## The manifest

- `[program] command = [...]`: at least one word, no control or direction character. The first is the path of a
  file in the folder, with its executable bit on. It is run directly: no shell, no PATH lookup.
- `[asks]`: a closed list of names, each with the author's reason. A name Tervin does not know refuses the
  extension and is named. `[asks]` without `[program]` is refused. A reason is cleaned of control and direction
  characters and is at most 200 characters.

| Ask | Operation on the socket |
|---|---|
| `show status` | `contribute`, kind `status` |
| `show row` | `contribute`, kind `row` |
| `show form` | `contribute`, kind `form`, and `read-form` |
| `show pane.status` | `contribute`, kind `badge`, about a pane |
| `read pane.cwd` | `list-panes`, answering an id and a folder for each |

These are what a sidecar can already do. Left out: a finding, and a badge on a Task or a Thread, because no ask
gives a program the id of one; everything that types, presses, opens, launches or drives.

**Indirect ways to what cannot be asked for.** `list-panes` tells a sidecar a pane's title, which the program in
the pane writes and so can be its output: not served here. `watch`, `read-block`, `read-screen` and `answer` are
not operations of the contract. A request goes to a table of its own before `ctl.rs` parses a verb, so a verb
added there later is not reachable. A form's answer is what the person typed into it, under the extension's name.

## The executable bit

The owner's executable bit of every file is read from the open file, is one byte in the digest beside that file's
path and bytes, is written to the copy as mode 0700 or 0600, and is on the file's line in the sheet. No other mode
bit is read or carried. The digest's domain becomes `tervin.extension:2`, so an extension installed by a build of
slice 1 is asked about once more; slice 1 was never published.

## A start

A press sends the id and the digest the row showed. Then, in this order: the copy is read and hashed, the digest
is the one pressed and the one agreed to, external control is on, and Tervin Rules decide the exact command, whose
first word is the absolute path in the copy. A hold is put on the approval sheet, once only. The same is read
again just before the spawn and every two seconds after it.

It stands in `/` for the rules and for the process: no project's rules speak there, so no project answers for one,
and a program that writes to its folder by a relative path does not change its own copy.

The environment is `HOME`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR`, `LANG`, `LC_ALL`, `LC_CTYPE`, `PATH`,
`TERVIN_CTL_SOCKET` and `TERVIN_EXTENSION_TOKEN`. Nothing else Tervin was started with is passed.

## A call

Everything that starts, installs, removes or switches is done one at a time, under one lock.

1. A request carrying a running program's token is honoured only from that process or one descended from it.
2. A request from such a process without the token is refused, on the socket and as an Apple event, so leaving the
   token out is not a way round `[asks]` under the wide access mode. So is one in its process group, and, once a
   program was started, one whose sender has gone before it was looked at.
3. `hello` with `api` comes first on each connection. Another number, or no `hello`, is refused.
4. The operation is looked up; one that is not in the table is refused.
5. The ask must be in the manifest that was started, and not withdrawn. Both are read at the call, the second
   again under the lock the call acts in.
6. The request is made good first, then two audit rows are written under one call id and only then does it hold,
   under the same lock. If they cannot be written it is undone, and a request refused for what it said is recorded
   as refused.
7. At most 300 calls a minute for each start, because each is written down. The first past it is recorded, the
   rest are refused.

Every refusal has a `refused` word beside its sentence: `not_its_process`, `no_token`, `contract`,
`unknown_operation`, `not_asked`, `withdrawn`, `too_often`, `not_recorded`, `request`.

The withdrawn asks are kept under `extension.withdrawn:<id>`, which `settings_set` refuses. A list that cannot be
read withdraws all of them. It outlives an update and goes with the extension.

## A stop

By the person, on a changed byte, when the extension is replaced or removed (first, and waited for), when external
control goes off, and when Tervin quits. The process group Tervin made is signalled and nothing else.

## IPC

`extension_programs`, `extension_start`, `extension_stop`, `extension_log`, `extension_ask`,
`extension_form_answer`. None takes a project or a path.

## Not here

A start at launch, a restart after a failure, a slot in the pane header or on a Task card (#956), an update as a
diff, an OS sandbox.
