# Spec 051: the review gate (T037)

**Status: the brief is written; the adversarial review has not run.** Nothing in this spec is
built. No `[REVIEW]` task (T038 to T043) and no task this brief names voluntarily (T036) may
start until a reviewer other than the agent that wrote this file has read the brief against the
tree and its findings are recorded below.

Requested as `CLAUDE.md` requires for a change to the IPC command surface in `tervin-app`: a
read-only Codex review (`codex exec --sandbox read-only`), given this file, `spec.md`,
`plan.md`, `docs/ARCHITECTURE.md` ("The project's `.tervin/` is somebody else's text" and "The
keyboard on a pane, and what a picker is allowed to send"), `crates/block-engine/src/workspace_dir.rs`,
`ui/src/lib/session.ts`, `ui/src/lib/layouts.ts` and `ui/src/lib/store.ts`.

## What is protected here, and what is not

| Task | Area | On `CLAUDE.md`'s protected list |
|---|---|---|
| T038, T039 | A new IPC command, `workspace_layout_read` | Yes, the IPC command surface |
| T040, T041 | What a committed file may make a pane do | No, but it is the `.tervin/` boundary and constitution principle III |
| T043 | A new `tervin ctl` verb, only if Q7 says yes | Yes, a command surface of `tervin-app` |
| T036 | Broadcast membership | No; it decides what reaches a pane, so it is reviewed |

No task changes a SQLite schema, the shell-integration hooks, the rules engine, approvals,
audit, or the ledger's seal.

## The brief

**(a) `workspace_layout_read(path)`** (`crates/tervin-app/src/commands.rs`).

1. `path` is matched against the listing discovery produced for the current project root and is
   never joined to a filesystem path, as `workflow_plan`'s is (`docs/ARCHITECTURE.md`, "A path
   from the UI is matched, never joined"). Claim to break: some `path` value reaches a file that
   is not a listed `Member::Layout` of the current root.
2. The route refuses with `workspace_not_enabled` unless consent is `given` for the directory's
   digest as it is now, so a `git pull` that rewrites the file reads `stale`. Claim to break: a
   file whose bytes differ from the bytes consent was given over is returned.
3. The read uses `workspace_dir`'s own bounded reader: no symlink followed, a regular file, at
   most `MAX_MEMBER_BYTES` checked from the directory entry, exactly one read. Claim to break: the
   route reads more, or reads twice, or follows a link.
4. It returns the file's text and the repository root and nothing else; Rust parses no pane.
   `workspace_dir.rs` gains no write and no process route (`no_route_here_writes_or_runs_anything`).
5. What a caller can read with it: any listed layout of the open project, which the window can
   already see the header of. Nothing leaves the machine. Is there a reason the route should be
   ungated, as `notebook_open` is, given that consent gates "a committed command line reaching a
   prompt" and a layout's typed command is one?

**(b) `fromCommitted(snapshot, root)`** (`ui/src/lib/layouts.ts`), the only reader of a
committed layout's panes.

1. It keeps `id`, `title`, `name`, the tree, the active pane and `command`; it drops `program`,
   `args`, `env`, `profileId`, `remote` and `backendId`, and returns the list of what it dropped.
   Constitution principle III: content arriving with `git clone` "may never change an executable
   path, inject environment". Claim to break: any field of `SavedPane` reaches `pty_spawn` from a
   committed file other than `cwd`. `every_saved_pane_field_is_classified_for_a_committed_file`
   enumerates `SavedPane`'s keys so a field added later fails until it is decided.
2. `cwd` is resolved lexically against the repository root: absolute, empty, or escaping with
   `..` gives the root and a sentence. **Not checked:** a relative directory that is a symlink
   inside the repository pointing outside it. The shell starts there and runs nothing the file
   named; the review screen shows the path as written. Is lexical containment enough, given that
   `pty_spawn` does not contain `cwd` for any caller (`commands.rs:339-352`), or does the route
   need to canonicalise each directory, which would give Rust an opinion about a pane?
3. `command` is typed through `writeToPane`, which refuses a line break, and is never submitted.
   Claim to break: some committed `command` value submits, or types more than one line.
4. `id` and `name` come from a file somebody else wrote and are drawn on the review screen and in
   the palette as text. Claim to break: either is rendered as markup or reaches a notice
   unescaped.

**(c) Broadcast membership** (`ui/src/lib/store.ts`, `toggleBroadcast`; T036).

1. At switch-on, panes bound to a Thread and panes on the alternate screen are left out and named;
   one joins only through `addToBroadcast` from an explicit row. Claim to break: a left-out pane
   receives a broadcast keystroke.
2. Membership is fixed at switch-on and only shrinks (`Broadcast`'s comment, `store.ts:605-625`).
   A member that starts an agent after switch-on stays a member, which is what the person typed
   into it. Is that the right reading, or should a member leave the set when it gains a Thread?
   The spec's default is to keep it and say so (Q5).
3. The secure-input hold, the paste confirmation per member, and the sentence that nothing gates
   a broadcast are unchanged. Claim to break: any of the three tests in
   `terminal-broadcast.dom.test.tsx` that hold them needs to change.

**(d) `tervin ctl split`** (only if Q7 says yes; T043).

1. The socket is opt-in (Bridge) and owner-only (`ctl.rs`, `set_owner_only`); the verb is
   refused while it is off.
2. The directory is held to the containment `open-tab` already applies (`ctl.rs:1017-1075`).
3. The verb types nothing and submits nothing; `send-text` stays the only verb that fills a
   prompt, and it never runs.
4. Each split writes the same audit pair `open-tab` writes.

**(e) Nothing in this spec submits to a pane.** Arrange, move, drag, the Task tab and a layout
open shells and may type a stored command; none appends a carriage return. `steprunner.ts` stays
the only appender in `ui/src` (`CLAUDE.md`, "A picker fills the pane; only a sequence consented
to in full submits"). Claim to break: any new code path writes `\r` or `\n` to a pane.

## Findings and resolutions

None yet. The review has not run.
