# Extensibility, decided

One page, as spec 32.7 asked: what the tree already offers as extension points, what a
plugin API would add on top of them, what each addition costs permanently, and a
recommendation. The competitive review listed a plugin/extension API as gap 10 — Hyper,
Tabby and kitty ship one — with no refusal on record; this is the record. Decided
2026-08-20, after the `tervin ctl` socket and the AppleScript dictionary landed, so that
it describes the tree rather than a plan.

## What is already an extension point

The review priced this gap as "every capability must be first-party forever; triggers are
data, not extensibility." The first half needs a more precise sentence, because behaviour
already arrives from outside the binary along five routes:

- **Triggers**: a regex over every line a pane produces, whose
  actions are rows of data — notify, capture to the Block, run a command, start a Thread;
  a fifth value, `highlight`, is accepted, performed nowhere, and says so where it is
  shown. The `run` action reaches Tervin Rules as an unattended actor whose denial
  actually denies, a Thread starts only with its own per-trigger opt-in, and a set
  committed as `.tervin/triggers.toml` matches on open but its acting halves stay off
  until the directory's bytes are consented to.
- **`.tervin/`**: workflows, notebooks, saved commands and
  layouts that arrive with `git clone` from whoever wrote them. Consent is recorded over
  a SHA-256 of the bytes that were shown, every workflow step runs through the gate on
  the route where a denial genuinely denies, and the crate that parses the directory
  cannot write or spawn on that path — `no_route_here_writes_or_runs_anything` fails the
  build if a route appears.
- **Agents**: any ACP agent over a real pipe, Claude Code, Codex, local models. A new
  agent is not a plugin — it is a process on the far side of a protocol, which is exactly
  why the gate can stand between them. The instruction files and MCP config the ecosystem
  already writes are read where they are, not through a
  Tervin-shaped registry.
- **Outside code** — the two surfaces this decision waited for. `tervin ctl` is forty-three
  verbs over a local socket, off by default, and off means there is no socket. A fill
  sends no Return; `--submit` is evaluated by the real Rules engine as `external tool
  "tervin ctl"` — attributable, audited before it is decided, and a denial means the
  bytes were never written. The AppleScript dictionary is two commands (`new tab`, and
  `run workflow`, which asks for a consented sequence and whose reply claims asking and
  nothing more) plus three read-only properties — pane count, project root, version —
  with no `do script` verb. Both commands are behind that same switch and write that
  same audit; the properties answer either way, because they disclose facts a process
  running as you can already read and cannot act on anything.
  `send-key` (#556) promises a closed list of named keys, each rated by Tervin Rules from
  what it does rather than from the caller's word: a key that only stops is let through,
  `enter` and `ctrl-d` are put to the person, and nothing outside the list is sent.
  `focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane` and `rename-tab` (#557)
  are six verbs, and `group-tab`, `collapse-group` and `expand-group` (#572) three more, each rated
  and audited as itself; the promise of the two closes is that one
  ending something Tervin saw running, or could not see into, is refused unless a rule the
  person wrote allows it. `notify` (#558) promises one path with a program's OSC 777: the
  person's notification switches decide it, and its title is Tervin's frame around the tool's
  self-reported name. `set-status` (spec 040 T017) promises that a pane's header line from
  outside is drawn under the tool's name and changes no Thread. `read-screen` (spec 040 T028) promises that a pane's screen leaves only
  on the person's attach from that pane's menu, one read each time, never the scrollback.
  `wait-text` (#986) promises that the same attach, spent on a wait, gives one yes or no about the
  pane's screens until it ends and none of their text. tmux's words for the verbs are other spellings
  read by the command line, and no verb of the socket.
  `launch-task` (spec 040 T020) promises that an agent is started from outside only where a rule
  the person wrote allows exactly that request (`match: control`), never by default policy and
  never by putting it to the person, through the one launch path the Launch dialog uses, with
  the Run naming the external tool. `browser-act` (spec 044 T013) promises that an agent acts
  in a preview only inside the session the person granted its Thread, as the holder of that
  Thread's token, each action decided by Tervin Rules and recorded before the preview is told,
  with typing and an address it gives always put to the person; it opens, grants and extends no
  session. `browser-read` (spec 034 US3) promises that an agent reads a preview only what the
  person attached in the main window, once, taken when it asked and handed only to the Thread
  that asked if the page still shows that document; no rule, grant or `ctl` verb attaches it for
  them. `split-pane` (#924) promises that a script opens a pane only beside its own, which Tervin
  reads from its process and not from an id, in a directory `open-tab` would take, with nothing
  typed, the keyboard left where it was, and four at most for one caller. `list-windows` and
  `focus-window` (#1020) promise that a window is brought forward only among Tervin's own, by the
  pane in it, and not while the person is typing; `list-settings` and `get-setting` that what is read
  is what `settings.toml` may hold, and that no verb writes one.
- **Sidecars** (spec 041): a program a project's `.tervin/sidecars.toml` names, which Tervin
  starts only on the person's press, after they consented to the digest of the directory's
  bytes and to the SHA-256 of every file in the repository the command line names, after
  Tervin Rules allowed the command line, and only while external control is on. The bar is
  unchanged: it speaks over the same socket as any caller, its nonce makes it attributable
  as `sidecar “<name>”` rather than self-reported, and what it shows is a closed vocabulary
  (`contribute`: a status, badges, rows, a flat form, a finding on a Task; `read-form`) that Tervin draws with its
  own components under the name it gave the nonce. That vocabulary is not a stable surface
  (owner decision, 2026-12-10), so the first condition for calling this an extension point a
  third party can build on is unmet: a sidecar written today may need changing tomorrow.

- **Extensions** (spec 058, #952): a folder with an `extension.toml` that a person installs for
  themselves, outside any project. It carries terminal palettes,
  workflows and saved commands, read by the parsers `.tervin/` and imported palettes already
  have. The person is shown every file and what it adds, and agrees to a digest over all of
  them; a changed byte puts the whole extension out of use until they are asked again. Everything
  it adds is drawn under its id, and a workflow's step goes through Tervin Rules as a project's
  does. It comes from a folder, or from a public Git address at one commit (#954), which the row
  keeps saying. Nothing is fetched but on the press, and nothing updates itself: an update is a sheet of what
  differs that the person asks for and takes or leaves, and the version before it is kept (#958).
- **An extension's program** (#955): `[program] command` names a file of the folder, with its
  executable bit set, and `[asks]` names what it may ask Tervin for, each with a reason: `show status`,
  `show row`, `show form`, `show pane.status`, `read pane.cwd`. It is started by a press in Settings
  and belongs to the person, so a change of project leaves it running. The contract
  it speaks over the control socket, with every operation, limit and refusal, is
  [EXTENSION-API.md](EXTENSION-API.md). It is `0`: it may change without notice.
- **A kit for writing one** (#959): `tervin extension new`, `check` and `pack`, and two examples in
  `examples/extensions/`. "Check for an update", on the row of one installed from a folder, reads that folder again.
- **What that program can touch** (#964): on macOS, its own copy, the tools of macOS, Xcode and Homebrew, and one private
  folder that is its `HOME` and `TMPDIR`. Not the person's files, so not `~/.gitconfig` or `~/.kube/config`, and not the
  network. Two keys of `[program]` change that, each with the author's reason, which the person reads first:
  `network = "…"` opens the network alone, and `unconfined = "…"` opens everything, with a warning. One that is not `unconfined`
  starts only where Tervin saw macOS confine one since it was opened. `PATH` is Homebrew's and macOS's directories.
  [SECURITY.md](../SECURITY.md) says what this does not promise.
- **A catalogue** (#957) is a signed list of extensions in a public Git repository, which a person adds by its
  address. Tervin comes with none and suggests none. The next section is how one is made.

## Making a catalogue

`index.json` and `index.json.sig`, at the top of the repository's default branch:

```json
{
  "format": 0,
  "number": 12,
  "entries": [
    {
      "id": "example-dev.cluster-status",
      "name": "Cluster status",
      "description": "Shows the cluster in the pane's header",
      "version": "0.3.0",
      "repository": "https://example.com/dev/cluster-status.git",
      "commit": "1111111111111111111111111111111111111111",
      "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
      "licence": "MIT"
    }
  ],
  "revoked": [
    {
      "sha256": "3333333333333333333333333333333333333333333333333333333333333333",
      "reason": "This version sends your environment to its author."
    }
  ]
}
```

[`catalogue/`](../catalogue/README.md) is a repository to start from: rules, a check for pull requests, and
[the maintainer's steps](../catalogue/OWNER.md). There `tervin extension catalogue` writes `index.json` from one file for each extension.

Every field is needed, `revoked` too when it is empty. A field Tervin does not know is ignored, so a list may say
more; what must not be ignored would need another `format`, which this Tervin refuses. `format` is 0 and may
change without notice. A list with one unusable entry is refused whole, and the row names the entry. The number goes up
with every change: a lower one, or another list under the same one, is refused. `sha256` in `revoked` is one version's
files, so each bad version has a row, and a list has at most 1000 of those and 1000 entries.

Sign it with an ED25519 key that is kept offline, and publish the fingerprint somewhere other than the repository:

```sh
ssh-keygen -Y sign -f <key> -n tervin-catalogue index.json   # writes index.json.sig
ssh-keygen -l -f <key>.pub                                   # the fingerprint Tervin shows
```

`sha256` is not of an archive, whose bytes differ between hosts. It is over the files of the commit: the ASCII bytes
`tervin.extension:2`, then for every file, in the order of the UTF-8 bytes of their paths, the path, the content
and one byte that is 1 where the file is executable (Git's mode 100755) and 0 where it is not. The path and the content
each have their length before them, as eight bytes, lowest first. The sheet Tervin shows before an install has the same
number, and so does this, in a folder with the extension's files and no `.git`:

```python
import hashlib, os, struct
found = []
for folder, _, names in os.walk("."):
    for name in names:
        at = os.path.join(folder, name)
        found.append((os.path.relpath(at, ".").encode(), at))
digest = hashlib.sha256(b"tervin.extension:2")
for path, at in sorted(found):
    content = open(at, "rb").read()
    for field in (path, content):
        digest.update(struct.pack("<Q", len(field)) + field)
    digest.update(bytes([os.stat(at).st_mode & 0o100 != 0]))
print(digest.hexdigest())
```

Keybindings are data with context scoping. Themes and profiles are data. Workflows read
Warp's published YAML field for field. So the precise sentence is: what must stay
first-party is not capability — it is *the process and the pixels*. Everything above
extends Tervin from outside its process, in a form the Rules engine can evaluate or
refuse. A plugin API is the request to come inside.

## What a plugin API would add, and what it costs

The one thing the list above does not offer is code running in Tervin's own process, with
the buffer, the event stream and the interface in reach and no socket in between. That is
what the phrase means at Hyper — npm packages handed React components, Redux state and
Electron internals — and at kitty, whose kittens are Python against the terminal's own
machinery. Each cost below is structural, not a matter of effort:

- **The gate becomes advisory.** A denial from the Rules engine means the bytes were
  never written, and that claim is checkable because every route to a pane passes one
  door in a process whose code is all Tervin's. In-process plugin code does not take
  routes; it stands behind the door. `enforceable` would become an assertion about code
  Tervin has never seen, and the distinction the product is built on — "I stopped this"
  against "I watched this" — could no longer be made honestly about anything.
- **The pixels stop being Tervin's.** A plugin that draws its own interface can render a
  watched action as an approved one, an observation as a gate, a guess as a certainty.
  Every interface rule in this repository is enforceable because Tervin draws every
  pixel. The honesty rule cannot be delegated to the code it exists to bind.
- **A compatibility contract on every refactor, signed pre-1.0.** The project's own
  status says local formats are not stable, the schema gains columns as features land,
  and there is no compatibility to preserve yet — which makes this the best time to
  replace a decision that is wrong. An API ends that: every name a plugin can reach is
  frozen the day the first plugin ships, at the exact moment the project says its
  decisions are still allowed to be wrong. Where `.tervin/` needed a stable committed
  format it borrowed one that was already a contract — Warp's workflow YAML, `mcp.json`,
  markdown — precisely to avoid minting a promise this young. A plugin API has nothing
  to borrow; it *is* the promise.
- **A supply chain the Rules engine cannot gate.** Tabby's own README endorses an MCP
  plugin that reads terminal output and drives SSH with no Tabby-side gate — not malice,
  just the natural end state of an ungated extension point in a terminal. A terminal
  holds prompts, output, credentials in flight and the approval surface itself, and an
  installed package in that position is a code path that sends what the user did not
  attach, one dependency away.

## The competitors, honestly

**Hyper** is the cautionary tale rather than the argument to answer: the API was the
product, the product stalled, and the plugins froze with it in 2022 — core needs like a
settings UI were "deferred to plugins by design" and are now deferred to nobody. **Tabby**
shows the supply-chain cost live, above. **kitty**'s kittens and 39 remote-control verbs
are coherent because kitty's contract is the opposite of Tervin's — anything reaching the
surface may do anything — and a design that is right for kitty is the one this product
exists to refuse. **zellij** ships the serious version, sandboxed WASM, and a sandbox
genuinely answers the supply-chain cost — but not the other three: sandboxed code still
draws its own interface, and a sandboxed API is still an API, frozen at whatever shape it
had the day it shipped. **Warp**, the only true competitor, has no plugin API either; the
one open discussion has had no team answer since 2021. Same absence, unstated. The
difference this page buys is a stated one.

## The recommendation

No plugin API. The two halves of that answer have different lifetimes, and saying which
is which is the point of this page:

- **In-process plugins are refused, permanently.** This is not pre-1.0 caution: the gate
  and the honesty rule structurally cannot survive arbitrary code inside the process or
  pixels Tervin did not draw, and no date changes that. The refusal is now an entry on
  this page, re-affirmable like every other refusal — finding it attractive again
  means arguing with this page, not rediscovering the idea.
- **Extensions outside Tervin's process are allowed, in slices** (owner decision, 2026-12-27,
  spec 058). This page said no-for-now until that day, and the bar it wrote down still holds for
  every slice: execution outside the process; every action through the same Rules gate as
  `tervin ctl`, with the same audit attribution; and no extension-drawn chrome inside Tervin's
  window. The fourth condition, a surface somebody is prepared to keep stable, is met by a number:
  a manifest names the contract it was written for, and Tervin refuses a number it does not speak.
  The first slice was data only. Programs came with #955, whose plan is `specs/extensions-955/plan.md`;
  what one shows is drawn by Tervin, in Settings, and nowhere else yet.
- **The bar has been cleared once, by MCP.** `tervin mcp` serves the Ledger to an agent
  over stdio, and it is recorded here because this page asked to be argued with rather
  than routed around. It meets all four conditions: the surface is a published protocol
  Tervin does not own — which is the first condition met better than this page imagined,
  since the stability promise is somebody else's — it runs out of process, it draws no
  chrome, and every answer is attributed in the Ledger as an external actor. It reads,
  and proposes one thing a person decides (below), which is what keeps it on one side of the gate: nothing to classify and no
  route to a shell. **A gated action over MCP has not cleared this bar and is a separate
  argument**, and the shape it has to take is the growth path below: one verb at a time,
  each a permanent promise.

**A verb once declined, and how it was built.** `read-screen --pane <id>` (spec 040 US3) was
declined while a pane's visible text was only command output: `Wider::CommandOutput` is
`NOT_BUILT` in `disclosure.rs`, and CLAUDE.md forbids a path that sends what the person did not
attach. The owner decided on 2026-12-10 (040 T028) that the person attaching that pane, once each
time, is the attach, so it is built that way and no other: `Wider::Screen` is `per attach`, the
attach is a row in the pane's own menu, one attach serves one read within five minutes, and the
scrollback is still not served.

**Acting MCP tools recorded here: `tervin_memory_append`.** Spec 040 FR-010: a tool that acts is
named on this line, with its verb's argument against the four conditions above, before `tools/list`
may serve it, and `tools_list_names_no_acting_tool_that_extensibility_md_does_not_record` in
`mcp_server.rs` fails otherwise. Whether any other is wanted before spec 041's sidecars need one is
the owner's open question (040 T030), and its default is none.

`tervin_memory_append` (spec 014) is the one verb here that writes: it records a note an agent
proposes about a project. It meets the four as the reading tools do, over the same protocol, out of
process, drawing nothing, its call in the Ledger as an external actor's. The gate it stands at is a
person rather than Rules, because what it does is ask: the row is `proposed`, no agent is shown it,
and no verb approves one. A person reads every word in the window first, and what could hide from
them is refused before there is a row. Most that a misbehaving client can do with it is fill twenty
rows with text a person refuses.

- **Extensibility keeps growing along the channels that keep the gate intact**: more data
  the gate can evaluate (`.tervin/`, triggers), more verbs on the socket — each added one
  at a time, because each is a permanent promise, and each gated, audited and
  attributable — and agents as processes across a protocol. That is not the ecosystem
  Hyper had. It is the version of extensibility a permission-gated product can offer
  without lying about what it controls.
