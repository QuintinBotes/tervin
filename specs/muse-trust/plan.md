# Consent before Muse Code loads a project's own files (#98, spec 003 T029 to T031)

Two IPC commands and one consent of its own. Nothing here runs Muse beyond the existing non-live tests.

## What Muse loads on `--trust-workspace`

Read from the files Muse Code 1.5.5 ships (its `--help`, its bundled skills and the text in its binary) and
from its documentation as `docs/research/2026-11-03-factory/host-muse.md` recorded it. No session was run.

| Path | Where Muse looks | Source |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md`, `.agents/AGENTS.md`, `.claude/CLAUDE.md` | every folder from the one it starts in up to the nearest `.git` | documentation |
| `.agents/` (skills, workflows, memory, plugins) | the project | help, `create-skill`, `migrate`, "project workflows skipped because the workspace is untrusted" |
| `.claude/skills/`, `.codex/skills/` | the project | documentation |
| `.muse/hooks.json` | the project | documentation, binary |
| `.mcp.json` | **the repository's root**, not the folder it starts in | `muse mcp add` help text in the binary |
| `.sl`, `.hg` | a trusted workspace lets Muse run `sl`, which runs the repository's own hooks | binary |

So the list is all of these, in every folder from the start up to the repository's root. That is more than
Muse may read. It is never less than what the sources above name.

## What cannot be covered, and is said on the sheet

- A program a hook or MCP server names is not in the list. A change to it does not withdraw the answer.
- Muse can read a changed file again while a Thread runs (its schema has `session/rulesChanged`). Tervin
  checks at start and at resume.
- Muse does not publish the full list of what it loads.
- Between Tervin's last check and Muse's own read there is a gap that no check outside Muse closes.

## How it works

1. `agent_runtime::muse::project_files::read(folder)` finds the repository's root, lists the files, hashes
   each and folds them into one digest. It reads and hashes and does nothing else.
2. Not agreeable, so never trusted: no repository, a `.git` git itself would not take, `.sl` or `.hg`, a link
   that leaves the project or leads nowhere, a file that is unreadable, not regular, over 8 MiB or past
   64 MiB in all, more than 2000 entries, more than 16 folders deep, a name that is not plain text.
   A link inside the project is followed, and where it points is part of the digest.
3. `tervin-app/src/muse_trust.rs` keeps the answer under `workspace_dir.consent_muse:<consent key>`. Its own
   key: neither consent implies the other. The prefix also makes the revision the `.tervin/` answer uses move,
   without a schema change, so an answer taken back in another window is never overwritten by an older sheet.
   The stored answer holds each file's digest, so a stale one names what changed, was added or was removed.
4. `MuseRuntime` asks a closure the app gives it, just before the spawn, on start and on resume. The flag is
   passed on that answer alone. It is not in `LaunchConfig`, so a profile, a `.tervin/` file and an agent
   have nothing to set, and the refusal of the flag among a profile's arguments stays.
5. After Muse opened the session and before a prompt is sent, the files are read again. Other bytes, a file
   that cannot be read, or another workspace than the one checked end the session. A resume that opens another
   workspace is ended whether it is trusted or not, because its Thread's record would later vouch for it.
6. A resume gets the flag only where every Thread Tervin recorded for that session ran in this same folder,
   because `session/resume` names no folder and Muse opens the session's own.
7. A Thread's own worktree is another folder with, usually, the same bytes. The digest is always taken in the
   folder Muse starts in. It may match the answer for that folder, or the one for the same place in the project
   Tervin cut it from, while git says it is still a checkout of it.

## The two commands

- `muse_workspace_trust(root)`: the list, the digest, the problems and how the answer stands. Reads only.
- `muse_workspace_trust_answer(root, digest, revision)`: agree to `digest`, or take the answer back with
  none. Agreeing needs a workspace window, Touch ID where the person asked for it, the same digest on a fresh
  read, no problem, and the revision the sheet was read at.

`settings_set` refuses the key's prefix, as it does the other consents'.

## The window

The Thread panel says whether this Thread was started trusted, with the sheet behind one button. The composer
has the same button before a Muse Thread is started. Nothing says Muse loaded a file:
only that Tervin passed the flag, and what Muse reported.

## Checks

`muse_trust.rs` (T029's four, resume, the worktree, the race), `project_files`' own tests, `muse_session.rs`,
`threadpanel.musetrust.dom.test.tsx` (T031's three), the consistency tests, lint, typecheck, clippy. One
read-only Codex review of the diff in `review-round1.md`.
