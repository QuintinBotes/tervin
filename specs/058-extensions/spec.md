# 058: Extensions other people can write, and a catalogue to find them in

**Status**: planned 2026-12-27, on the owner's request of the same day. Slices 1 (#952), 2 (#953), 3 (#954), 4 (#955), 6 (#957), 7 (#958), 8 (#959, at contract 0), 11 (#964) and, for panes, 5 (#956) are built. Of 10 (#961) the repository's contents and
checks are, in `catalogue/`; the owner makes the repository and the key.
**Reopens**: `docs/EXTENSIBILITY.md`, "A sandboxed, out-of-process API is no-for-now". The owner's
request answers that half. The other half, no third-party code in Tervin's process and no
third-party pixels in its window, is not reopened, and every slice below keeps it.

## What an extension is

A folder with an `extension.toml`. It holds one or both of:

- **Data**: terminal palettes, workflows, notebooks, saved commands, layouts, triggers. Files Tervin
  already parses, read by the parsers it already has. Nothing in them runs by itself, and a step
  or a trigger's action goes through Tervin Rules when it does run.
- **A program**: a spec 041 sidecar that belongs to the person rather than to one project. It speaks
  over Tervin's socket, asks for named things, and fills slots that Tervin draws.

```toml
[extension]
id = "example-dev.cluster-status"
version = "0.3.0"
api = 0                                   # the contract it was written for; 0 may change

[program]
command = ["bin/cluster-status", "--watch"]

[asks]                                    # each with the author's reason, shown as the author's
"show pane.status" = "Shows the cluster in the header"
"read pane.cwd"    = "The cluster can depend on the folder"
```

Unknown keys are refused, as `sidecar_file.rs` does today.

## What the person is told, and why it is worded so

Tervin gates what a program **asks Tervin for**. It does not stop what the program does on its own:
an unconfined process reads files and uses the network with the person's rights. So:

- The sheet says "Runs a program as you. Tervin does not stop what that program does on its own." Since
  slice 11 that is for one whose manifest says `unconfined`; the sentences for the others are in `confinement.md`.
  It never says sandboxed, safe, verified or approved.
- `[asks]` is "what it may ask Tervin for", never "permissions", until an OS sandbox is observed
  to hold (slice 9).
- A hash match is said as "the files match the catalogue's hashes. Nobody has reviewed the code
  for you."
- No rating, install count or ranking is drawn. There is no server, so there is no honest source.

## Requirements

- **FR-001** An extension is installed for the person, outside any project. A cloned project can
  neither install, enable nor configure one.
- **FR-002** Consent is to a digest of every file in the folder. A changed byte stops the program
  and asks again.
- **FR-003** Installing starts nothing. A first start is a press, decided by Tervin Rules.
- **FR-004** Every call a program makes is checked against its `[asks]` and written to the audit
  under `extension "<id>"`. Withdrawing one applies to its next call.
- **FR-005** Nothing outside `[asks]` can be asked for. Answering an approval, and reading a pane's
  output without the person's attach, are not askable at all.
- **FR-006** Tervin draws every slot with its own components, under the extension's name.
- **FR-007** The contract is numbered. Within a number, operations are only added; an unknown one
  gets a typed refusal. An extension for a number this Tervin does not speak is not started, and
  the page says which number it needs.
- **FR-008** An install from Git is pinned to a commit. No submodules, no hooks, no install script.
- **FR-009** Tervin ships no catalogue address (owner decision, 004 T026). The person adds one.
- **FR-010** A catalogue is a signed file. Its key is shown when it is added, pinned, and a changed
  key or a lower index number stops the read.
- **FR-011** No extension updates itself. An update is shown as a diff, with what it newly asks for
  said first.
- **FR-012** A revoked entry is turned off at the next read, with the catalogue's reason. The page
  says when each catalogue was last read, because a revocation reaches only those who read.
- **FR-013** Removing an extension stops its program and removes its files. What it wrote elsewhere
  is not known to Tervin, and the sheet says so.

## The catalogue

One public Git repository with one `index.json` and its signature; no server, no accounts, no cost
beyond the repository. An author opens a pull request that changes one entry: id, version, source
repository with its numeric id, commit, SHA-256 of the files, licence. (Built so in #961: Tervin installs from a commit and not from an archive, and
the asks are read from the manifest.) CI checks the
shape, the hash, the files' paths and size, that the manifest matches the entry, that the repository's
numeric id is unchanged, and near-duplicate names; it never runs submitted code in a job that holds
a secret. A person reads the name, the purpose and any new ask, and signs the index with a key kept
offline. Listed does not mean reviewed. New versions wait seven days unless the maintainer
says why not: our judgement, resting on incidents where stolen tokens published valid-looking
releases that were noticed soon after.

## Slices, in order

| # | Slice | Depends on |
|---|---|---|
| 1 | Manifest, data packs, install from a local folder, remove | |
| 2 | The Extensions page | 1 |
| 3 | Install from a Git address, pinned to a commit | 1 |
| 4 | Programs: a sidecar for the person, with `[asks]` checked on every call | 1 |
| 5 | Slots drawn where they belong: pane header; the Task card for a sidecar only, see `specs/extensions-956/plan.md` | 4 |
| 6 | Catalogues: signed, added by address, revocable | 3 |
| 7 | Updates as a diff | 3 |
| 8 | An author's kit: new, check, pack, the numbered contract, one real example | 4 |
| 9 | Find out whether macOS can confine a program | 4 |
| 10 | The first catalogue's repository and its checks | 6, 8 |
| 11 | Start a program confined by macOS, as `confinement.md` measured (#964) | 4 |

Slices 4 to 7 touch IPC, audit or outbound network: each needs its own `plan.md` and the Codex
review CLAUDE.md asks for.

## What the research found (2026-12-27)

- Data first is the common shape. Zed says most extensions need no code
  (`zed/docs/src/extensions/developing-extensions.md`), and VS Code's contribution points are data
  (https://code.visualstudio.com/api/references/contribution-points).
- Drawing from data works at scale. Raycast renders extensions natively from a tree they send
  (https://www.raycast.com/blog/how-raycast-api-extensions-work). VS Code gives them no DOM access.
- A trust prompt contains nothing. VS Code says Workspace Trust "can't prevent a malicious extension
  from executing code" (https://code.visualstudio.com/docs/editing/workspaces/workspace-trust).
- Contracts move. Zed's host carries ten versioned WASM interfaces
  (`zed/crates/extension_host/src/wasm_host/wit.rs`).
- Homebrew taps are the nearest precedent for "add an address you trust": since 6.0.0 a non-official
  tap needs explicit trust (https://docs.brew.sh/Tap-Trust).
- Leaked publisher tokens put malware on Open VSX in 2025
  (https://blogs.eclipse.org/post/mika%C3%ABl-barbero/open-vsx-security-update-october-2025). A
  stolen token gave Nx Console a malicious release in 2026 that both stores' automated checks passed,
  and its authors call delay the only defence on the consumer's side
  (https://nx.dev/blog/nx-console-v18-95-0-postmortem).
- A project was the way in for Obsidian: a shared vault and two ordinary plugins
  (https://www.elastic.co/security-labs/phantom-in-the-vault). FR-001 is that lesson.
- GitHub's build attestations prove which repository built a file and are "not a guarantee that an
  artifact is secure" (https://docs.github.com/en/actions/concepts/security/artifact-attestations).

**WASM is not in the plan.** Inside Tervin it breaks the in-process rule; outside it needs a runner,
an interface to version and an engine that moves monthly. Slice 9 found it is not wanted: macOS can
confine an ordinary program today, unsupported by Apple, and `confinement.md` says how far.

## The owner's to decide

1. **Which data kinds ship first.** Default taken: palettes, workflows and saved commands.
   Triggers and layouts follow. MCP servers, agents and routing rules are left out, because their
   user-level files have no consent step today.
2. **The numbered contract is a promise** on a pre-1.0 product, and reverses the 2026-12-10 decision
   that sidecars' vocabulary is not stable. Default: slices 1 to 7 ship as `api = 0`, "may change",
   and slice 8 asks before it becomes 1.
3. **Who runs the first catalogue**, and holds its key. Answered 2026-12-27: the owner, with the key offline.
4. **Which design.** Slice 2 is built in the app's present design, as a page in Settings, on the owner's request of
   2026-12-27. It follows a redesign when there is one.
