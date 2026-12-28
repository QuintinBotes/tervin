# Writing an extension

An extension is a folder a person installs for themselves: terminal palettes, workflows, saved commands,
and at most one program that asks Tervin for named things. This page is the contract between that folder
and Tervin.

**The contract is number 0, and 0 may change without notice.** An extension written today may need changing
tomorrow. Number 1 will be a promise that it does not, and that is not made yet.

The manifest's keys, the asks, the operations with the names of their fields, the refusals and the limits
are compared with the code by `the_contract_document_is_what_the_code_does` in
`crates/tervin-app/src/extension_program.rs` and the test after it. Every request and reply shown below is
sent to a running Tervin by `every_request_the_contract_document_shows_is_answered_as_it_says`. Two examples are in
[`examples/extensions/`](../examples/extensions/): `evening`, which is data, and `disk-space`, which has a
program in `/bin/sh`. It is `/bin/sh` because that is on every Mac. `python3` is not, until somebody has
installed Apple's developer tools.

What Tervin does not do is in [SECURITY.md](../SECURITY.md). First of all: Tervin decides what a program asks
Tervin for, and what the program does on its own is limited by macOS, not by Tervin, as
[What it can touch](#what-it-can-touch) says.

## Start

```sh
tervin extension new --id example-dev.colours colours             # a palette, a workflow, saved commands
tervin extension new --id example-dev.disk --program disk         # a program
tervin extension check colours
tervin extension pack colours
tervin extension catalogue my-fork         # the checks of a catalogue, before you open a pull request
```

- `new` makes the folder from one of the examples, and refuses a path where there is anything.
- `check` reads the folder with the reader the app installs with, and refuses in the same sentence. It prints
  what each file adds, the SHA-256 the install sheet will show, and warnings.
- `pack` writes `<id>-<version>.tar`, an uncompressed archive of exactly the files the SHA-256 covers. The same files
  give the same bytes. It refuses a file whose name starts with `._`, which `tar` on a Mac does not unpack as a file, and
  a path the format has no room for: 100 bytes, or up to 155 for the folders and 100 for the rest. **Tervin does not install from an archive yet**: somebody unpacks it and
  installs the folder.

Install the folder under Settings, Advanced, Extensions, Install from a folder. While you write, press **Read the folder
again** on its row: Tervin reads the folder it was installed from, shows the same list, and installs it when
you agree. That stops the program, and you start it again. Tervin does not watch the folder, and it uses its own copy until you press.

## The folder

| Path | What it adds |
| --- | --- |
| `extension.toml` | the manifest, below |
| `palettes/*.json` | a terminal palette, as Settings exports one |
| `workflows/*.yaml`, `*.yml` | a workflow, in the format of `.tervin/workflows/` |
| `commands.toml` | saved commands: `[[command]]` with `name`, `command` and `description` |
| the file `[program]` names | the program |

Any other file is copied, listed to the person as adding nothing, and part of the SHA-256.

These refuse the whole folder: a link; a special file; a key Tervin does not know in the manifest, a palette or
`commands.toml`, or at the top of a workflow; a control or direction character in a path, a name, a saved command or the
program's command; a direction character anywhere in a workflow. **A key Tervin does not know inside a step of a workflow is
ignored without a word**, so `working_directory` there does nothing. A step may have more than one line.

## The manifest

<!-- keys:start -->
| Key | What it is |
| --- | --- |
| `[extension] id` | A publisher and a name with a dot between them, in lowercase letters, digits and hyphens |
| `[extension] version` | Three whole numbers of at most nine digits each, such as `1.0.0` |
| `[extension] api` | The contract it was written for: `0` |
| `[program] command` | A list: the path of a file in the folder that has its executable bit on, then its arguments |
| `[program] network` | Why it needs the network, which is closed to it without this |
| `[program] unconfined` | Why it cannot work under macOS's confinement. It is then kept from nothing, and the person is warned |
| `[asks] "<ask>"` | Why the program asks for it. The person reads your reason beside Tervin's own sentence |
<!-- keys:end -->

`[program]` and `[asks]` may be left out. `[asks]` needs `[program]`.

## The program

It speaks over the control socket, so it does not start until the person turns on external control under
Settings, in Bridge. Then Tervin starts it when they press Start and Tervin Rules allow the command: never at an install, and never by itself after it ended. It is
run directly, with no shell and no search of `PATH`, so a script needs its `#!` line. It runs in `/`, with this environment and no other
variable: `HOME`, `USER`, `LOGNAME`, `SHELL`, `TMPDIR`, `LANG`, `LC_ALL` and `LC_CTYPE` where Tervin has them, `PATH`, and

- `TERVIN_CTL_SOCKET`, the Unix socket to connect to.
- `TERVIN_EXTENSION_TOKEN`, its token, new at each start.

### What it can touch

A program is started under macOS's own confinement, and does not start where Tervin has not seen that work on this Mac
since it was opened. It may read its own folder and the tools of macOS, Xcode and Homebrew, run those, and write in one
private folder, which is its `HOME` and its `TMPDIR`. That folder stays when the program stops and when the extension is
updated, and goes when it is removed. `PATH` is Homebrew's folder under `/opt/homebrew` and macOS's own.

It cannot read or change the person's files, so `~/.gitconfig` and `~/.kube/config` are not there for it, and it cannot
use the network, not even a server on this Mac. It reaches Tervin's control socket and no other. What is refused fails with
"Operation not permitted".

- `network = "…"` under `[program]` opens the network and nothing else.
- `unconfined = "…"` opens everything: it runs as the person, with their `HOME` and `PATH`. The two cannot be used together.

The person reads your reason for either before they install.

What it prints is kept as its log, with the token taken out. It must not write in its own folder: a changed byte stops
it. Tervin ends the program and what is in its process group when the person stops it, when its files change, when external
control goes off, and when Tervin quits.

**A compiled program fits when all the files of the extension hold no more than the bound under Limits.** Tervin reads and
hashes every byte again every two seconds while the program runs, which is why there is one. Strip the program,
or have the extension run one the person has already installed with Homebrew.

## A request

One JSON object on one line, and one line back. Each request carries the token as `nonce`; the examples here leave it out.
A request is answered only from the process Tervin started or one that process started. The first on each connection says which contract it speaks:

### `hello`

| Field | Needed | What it is |
| --- | --- | --- |
| `api` | yes | `0` |

```json
{"verb":"hello","api":0}
{"ok":true,"api":0,"asks":["read pane.cwd","show form","show pane.status","show row","show status"]}
```

`asks` is what the manifest asks for and the person has left on. They can switch each one off and on while the program
runs, so a later refusal of `withdrawn` is not the end of it.

A request that is refused has `refused`, one word to branch on, and `error`, a sentence for a log:

```text
{"ok":false,"refused":"not_asked","error":"The manifest of example-dev.disk does not ask for “show row”, so Tervin did nothing."}
```

## What it may ask for

<!-- asks:start -->
| Ask | What Tervin tells the person |
| --- | --- |
| `show status` | Show one line of text, with a count, on this page. |
| `show row` | Show rows of text on this page. |
| `show form` | Ask you a question with fields to fill in. It is given what you send. |
| `show pane.status` | Show up to 12 characters about a pane it has the id of, in that pane's header under its name, and on this page. |
| `read pane.cwd` | Read the id and the folder of every open pane, whichever project it is in. |
<!-- asks:end -->

"This page" is the extension's row in Settings. A badge is also drawn in the header of its pane, after the extension's name. Answering an approval and reading what a pane printed are not on
the list and cannot be asked for.

## Operations

<!-- operations:start -->
### `contribute`, `status`

Needs `show status`. Replaces the status shown before.

| Field | Needed | What it is |
| --- | --- | --- |
| `kind` | yes | `status` |
| `text` | yes | The line |
| `done` | no | A count, a whole number from 0. There is no field for a total |
| `unit` | no | What is counted |

```json
{"verb":"contribute","kind":"status","text":"Disk 62% full","done":170,"unit":"GiB free"}
{"ok":true}
```

### `contribute`, `row`

Needs `show row`. A row with the same `list` and `id` is replaced where it stands.

| Field | Needed | What it is |
| --- | --- | --- |
| `kind` | yes | `row` |
| `list` | yes | The list it belongs to |
| `id` | yes | Which row of that list it is |
| `target` | no | A project's sidecar names a Task here. An extension has none to name, so a row with it is refused |
| `main` | yes | Its text |
| `sub` | no | A second text |
| `tag` | no | A word about it |

```json
{"verb":"contribute","kind":"row","list":"disk","id":"Free","main":"Free","sub":"170 GiB","tag":"home"}
{"ok":true}
```

### `contribute`, `form`

Needs `show form`. The reply has the id to read the answer with.

| Field | Needed | What it is |
| --- | --- | --- |
| `kind` | yes | `form` |
| `title` | yes | The question |
| `fields` | yes | A list of fields, each with the keys below |

Each field:

| Key | Needed | What it is |
| --- | --- | --- |
| `name` | yes | What the answer is given under. One that asks for a password or another secret is refused |
| `label` | no | What the person reads beside it |
| `type` | yes | `string`, `number`, `integer`, `boolean` or `one-of` |
| `required` | no | `true` or `false`, which is what it is when left out |
| `options` | with `one-of` | The choices, each a text |

```json
{"verb":"contribute","kind":"form","title":"Which disk?","fields":[{"name":"disk","label":"Disk","type":"one-of","options":["home","backup"],"required":true},{"name":"below","type":"integer"}]}
{"ok":true,"form_id":"form-1"}
```

### `read-form`

Needs `show form`. Answers at once, so ask again until `state` is not `pending`.

| Field | Needed | What it is |
| --- | --- | --- |
| `form_id` | yes | The id `contribute` answered |

```json
{"verb":"read-form","form_id":"form-1"}
{"ok":true,"state":"pending"}
```

`state` is `pending`, `answered`, `declined` or `cancelled`. `answered` comes with `values`, which holds the answers
under their names and leaves out a field the person left empty. `cancelled` is a form they closed, or one that was open when
they switched `show form` off.

### `contribute`, `badge`

Needs `show pane.status`. Replaces the badge shown for that pane before.

| Field | Needed | What it is |
| --- | --- | --- |
| `kind` | yes | `badge` |
| `target` | yes | The id of an open pane, from `list-panes` |
| `text` | yes | The badge. No word of it may open like approved, allowed, permitted, authorised or waiting, or be “you” or “your”: Tervin says those |
| `tone` | yes | `neutral`, `info` or `warn` |

```json
{"verb":"contribute","kind":"badge","target":"pane-1","text":"staging","tone":"info"}
{"ok":true}
```

### `list-panes`

Needs `read pane.cwd`. It takes no fields. A pane's title is not told, because the program in the pane writes it.

```json
{"verb":"list-panes"}
{"ok":true,"panes":[{"id":"pane-1","cwd":"/work/here"}]}
```
<!-- operations:end -->

A field Tervin does not know refuses the request, and so does a text over its limit: nothing is cut short. Control and
direction characters are taken out of what is shown, and a run of spaces is drawn as one.

## Refusals

<!-- refusals:start -->
| Word | When |
| --- | --- |
| `no_token` | A process of the program sent a request without its token |
| `not_its_process` | The token came from a process Tervin could not see was the program or one it started |
| `too_often` | More calls in a minute than the limit |
| `contract` | `hello` did not come first on the connection, or named another number |
| `unknown_operation` | The contract has no such operation |
| `not_asked` | The manifest does not ask for it |
| `withdrawn` | The person has switched it off, or the whole extension |
| `request` | The request itself: a field that is missing, unknown or over its limit, or a pane or a form that is not there |
| `not_recorded` | Tervin could not write the call in its audit, so it did not act on it |
<!-- refusals:end -->

A line that is not JSON, or is over the limit for one request, gets an `error` with no `refused`.

## Limits

<!-- limits:start -->
| Limit | Value |
| --- | --- |
| Files in the folder | 256 |
| Bytes in all of them together, and so in any one | 4194304 |
| Bytes in a file Tervin parses: the manifest, a palette, a workflow, `commands.toml` | 262144 |
| Folders deep, with the extension's own as the first | 4 |
| Characters in an id | 64 |
| Characters in the name of a palette or a saved command | 64 |
| Characters in a reason under `[asks]` | 200 |
| Steps in a workflow | 64 |
| Characters in the name of a workflow or of one of its steps | 200 |
| Bytes in one command of a workflow | 8192 |
| Extensions Tervin keeps | 32 |
| Calls in a minute, for one start | 300 |
| Bytes in one request | 1048576 |
| Bytes of its log that are kept | 65536 |
| Characters in a status, and in its unit | 80 |
| Characters in a badge | 12 |
| Characters in any text of a row | 200 |
| Characters in a form's title, and in a field's name and label | 80 |
| Characters in one choice of a field | 80 |
| Choices of a field | 50 |
| Characters in one answer the person types | 2000 |
| Badges at once | 50 |
| Rows at once | 200 |
| Fields in a form | 12 |
| Forms open at once | 1 |
| Answers kept for the program to read | 16 |
<!-- limits:end -->
