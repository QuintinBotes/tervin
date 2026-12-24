# Adapter issues: plan for the three on the protected path

Branch `fix-adapter-issues`, cut from `origin/v3-p4-models` at `db4baa27`. Six issues are on this
branch: #131, #200, #201, #214, #221 and #243. Three of them touch what Tervin Rules judge or the
approval path, so `CLAUDE.md` asks for this plan and a review before their code: #200, #201 and
#214. The other three (#131, #221, #243) change no policy, approval, audit, seal, schema, IPC
command or shell hook, and are not in this plan.

## Outcome, after round 3

Three rounds, the cap. No code from this plan was written.

- **#200: left out, NO-GO in every round.** The `env` decline itself was confirmed in rounds 2 and
  3. Round 2 blocked it on the request's `cwd` being rated as the session's directory, a gap that
  predates the issue; revision 3's answer to that (rating the command's own directory) introduced
  a P1 of its own in round 3 (`rm <file> <root>` with `cwd` below the root rates Low where it
  rated Critical). The issue gets the findings and stays open.
- **#214: left out, NO-GO in every round.** Round 3's P1: a link put above the stored root while
  the approval waits redirects every identity check, and the rename can then replace an outside
  file today's in-place write could not open; four P2s on the cleanup's accuracy and on directories
  readable by search only. The issue gets the findings and stays open.
- **#201: deferred, CONFIRMED and GO for the deferral in rounds 1 to 3.** The issue gets the
  reasons and stays open.

## Revisions

**Revision 2, after round 1** (`review-round1.md`, NO-GO). #200's first design, rendering the `env`
list on the rated line, let a value change the line's rating (`NOTE=' where '` beside an SQL
`delete from`) and let a line miss an exact rule the owner wrote; it is replaced by declining the
list. #214's first design held a directory that could be moved out of the project during the walk
and opened the root following a link; it is replaced by the house pattern, `replace_beside` in
`crates/tervin-app/src/commands.rs` (spec 037). #201's deferral was confirmed.

**Revision 3, after round 2** (`review-round2.md`, NO-GO). Round 2 confirmed #200's decline and
#201's deferral, and found the request's `cwd` is classified and put to Tervin Rules as the
session's directory (a gap that predates the issue, answered below), and five points in #214:
a held directory moved inside the project was reported as the requested path (now compared by
identity, as `replace_beside`'s spec-save caller does), the cleanup was promised and can fail (now
attempted and reported, as `replace_beside` says of itself), directories made by the walk were
left behind when the save was declined (now removed), the file-type check was promised as a gate
while it is a sample (the promise is gone: a link at the name is replaced, never followed, as
`replace_beside` does), and saves `replace_beside` also declines (a file in a directory Tervin
cannot create in) are stated as declined.

## #200: ACP `terminal/create`'s `env` reaches the process but not the classifier

**Today.** `handle_terminal_create` (`crates/agent-runtime/src/acp/mod.rs`) builds the line it
classifies, shows and puts to Tervin Rules from `command` and `args` alone. The request's `env`
list is parsed after the decision and handed to `Command::envs`. A request for `git status` with
`GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=core.fsmonitor`, `GIT_CONFIG_VALUE_0=<program>` is rated
and shown as plain `git status`, and git runs the program. `fresh_shell.rs`'s
`acp_terminal_create_applies_an_env_no_classified_line_shows` (spec 054 T031) asserts exactly that.

**Change.** The issue's second option. A `terminal/create` whose `env` is anything but absent,
`null` or an empty list is declined before Tervin Rules are asked and before anything is started,
with `ERR_REFUSED` and a sentence that says why and what to do instead: the variables would reach
the process without being on the line the person and Tervin Rules are shown, so put them on the
command line (`env NAME=value <command>`), where they are shown and rated as any typed line is.
The `env` parsing and the `Command::envs` call go: the started process gets Tervin's own
environment and nothing from the request. No rule in `rules-engine` changes, and the rated line is
unchanged for every request that is still run. (Round 2 confirmed this part.)

**The request's directory (revision 3, round 2's #200 finding).** The command already runs in the
request's `cwd`, resolved inside the project; the classifier and Tervin Rules were handed the
session's directory instead. They are now handed the directory the command runs in: `classify`
takes it, and the `ArbiterRequest`'s `cwd` is it (a new `Conn::decide_in`, which `decide` calls
with the session's directory, so the other two callers are unchanged). The approval and the audit
row then carry the directory the line runs in, which is what an agent hook's `cwd` gives Tervin
Rules for Claude Code and what a pane's directory gives them for a typed line. What does not change,
and is not this issue: a policy rule written as an exact text matches that text in whichever
directory it runs, for a line an agent sends exactly as for a line a person types in a pane; a rule
that allows `/bin/sh -c 'exec ./probe'` allows whatever `./probe` is where it runs. That is how the
owner's rules are matched everywhere, and a change to it is a change to `rules-engine`'s policy,
outside these adapter fixes.

What this costs: an agent that sends variables in `env` has the request declined, visibly, with
the sentence. `env NAME=value cmd` is then an ordinary line, rated as `env` lines are today; this
adds no route that is not already open to the agent through `command` and `args`.

**Test.** The T031 test is rewritten as the claim
`acp_terminal_create_with_an_env_list_is_declined_and_runs_nothing`: over the real scripted ACP
agent and a real temporary repository, the request with the three assignments is declined, the
arbiter was never asked, the fsmonitor program did not run, and the agent received the sentence;
a request with `env: []` beside it still runs and is the one request Tervin Rules were asked about.
A second test sends a request with a `cwd` below the root and holds that the arbiter was asked
with that directory.

## #214: ACP's hosted write can be redirected while the approval waits

**Today.** `handle_write` resolves the path (`resolve_in_project`, which canonicalises the deepest
existing ancestor and checks containment), waits for Tervin Rules, then calls
`std::fs::create_dir_all(parent)` and `std::fs::write(path)`, both by path. A directory renamed
and replaced by a symbolic link to `/outside` while the approval waits sends the write to
`/outside/...`.

**Change.** After the approval the save follows `replace_beside` (spec 037), written once more in
`tervin-core` because `agent-runtime` cannot depend on `tervin-app`, as
`tervin_core::paths::replace_within(root, path, contents)`. `root` is the project root,
canonicalised once at session start; `path` is the resolved path, which has no symbolic link below
the root because resolution canonicalised its existing part.

1. **Walk.** The root is opened with `O_DIRECTORY | O_NOFOLLOW`, so a root replaced by a link is
   declined. Each existing name between it and the file is opened from the previous descriptor
   with `O_DIRECTORY | O_NOFOLLOW`.
2. **Identity, before anything is made.** The deepest directory the walk reached is compared, by
   device and inode (`fstat` on the held descriptor), with what a second no-follow walk from the
   root reaches by the same names. Unequal, and nothing has been made or written: the save is
   declined. This is the comparison `replace_beside`'s spec-save caller makes, by identity and not
   by the kernel's spelling of a path, for the reason given there (a case-insensitive volume).
3. **Missing directories.** Each missing one is made with `mkdirat` under the held descriptor
   (`0o777`, the umask applies, as `create_dir_all` makes one; an `EEXIST` goes on to the same
   no-follow open) and opened with `O_DIRECTORY | O_NOFOLLOW`. Each made one is remembered with its
   held parent.
4. **Identity of the parent.** The file's parent directory, now held, is compared by identity with
   a fresh no-follow walk to it, as in step 2. Unequal: the directories step 3 made are removed,
   deepest first, through their held parents (`unlinkat(AT_REMOVEDIR)`), and the save is declined;
   a removal that fails is named in the refusal with its error.
5. **The file.** The name is looked at once with `fstatat(AT_SYMLINK_NOFOLLOW)`, which says only
   whether something had the name and, for a regular file, its permission bits, which the new file
   takes (`st_mode & 0o777`). A temporary file is made beside it with
   `O_CREAT | O_EXCL | O_NOFOLLOW`, written and synced, and renamed over the name with `renameat`,
   both relative to the held parent. What has the name at the moment of the rename is replaced,
   never written through: a link put there at any time is replaced by the new file and its target
   is untouched, as `replace_beside` says of its own rename.
6. **Identity after the rename.** The parent is compared by identity once more. Unequal: Tervin
   attempts to unlink the name it wrote in the held parent, removes the directories step 3 made as
   step 4 does, and declines with what happened: whether the unlink succeeded (and its error if
   not), and that a file which had that name before was replaced by the save and is gone with it.

**What it holds against.** A link anywhere below the root, put there while the approval waits; the
root, or any directory on the path, renamed and replaced (by a link, a file, or a directory, inside
or outside the project) while the approval waits; a link at the file's own name; a hard link at the
file's name (the rename gives the name a new file instead of writing through the old one).

**What it does not stop, stated as `replace_beside` states it of itself.** A process running as the
same user renaming a held directory away during the walk, between two samples: step 4 or step 6 sees
it after the fact, the written name and the directories this save made are then removed where the
filesystem allows, and an unlink or removal that fails is reported with its error rather than
promised. A directory moved away and back between two samples is not detected. Such a process can
already write to both places by itself; this is the boundary of what Tervin's own hosted save does.

**What it declines that today's write did.** A file in a directory Tervin cannot create a file in:
the temporary file cannot be made, and the save is declined with the error and nothing written, as
`replace_beside` declines it. A destination that is a directory fails the rename. The save also
changes the file's inode, as an editor's save does, and keeps its permission bits; a dangling link
at the destination is replaced by the file rather than followed to wherever it pointed (today a
dangling `draft.md -> /outside/new.md` creates the outside file).

On a platform with no way to `fstat` and walk by descriptor (not Unix), the save is declined rather
than made by path. `open_below` gains a mode for making a missing directory as `create_dir_all`
does; its two existing callers (`write_private_within`, `CheckedDir::open`) keep their behaviour and
their sentences.

**Test.** `acp_session.rs`, a host session over the real scripted agent: `src/file.md` is a
regular file, `escape -> <outside dir>` is a link in the project, `<outside>/file.md` holds private
text. The arbiter, when asked about the write, renames `src` to `src.old` and `escape` to `src`,
then allows. The claim `a_directory_swapped_for_a_link_while_a_write_is_approved_writes_nothing_outside`:
the outside file is unchanged, nothing else appears outside, and the agent was told the save was
declined. It fails on today's code with the outside file overwritten. Unit tests in `tervin-core`
over real directories: a directory moved inside the root after the walk is declined and the file
is absent at both names; a link at the destination is replaced and its target untouched; the
directories a declined save made are gone. The moves are made through a test seam run between the
steps, as `replace_beside_after`'s `interference` is.

## #201: Claude sessions never receive `can_use_tool`

**Not changed on this branch.** Two reasons:
1. The issue's first step is a live run of Claude Code with Tervin's own launch arguments, with and
   without `--permission-prompt-tool stdio`. This branch is barred from live or paid agent runs,
   and a fake peer only answers what the test scripts, so it cannot show what the real CLI does
   without the flag. The recorded evidence (spec 029 research R14, runs A and B on 2.1.325) is the
   recorder's flags, not Tervin's.
2. Passing the flag hands every call Claude Code wants approved to `handle_inbound_control`, which
   asks the arbiter with `Answering::Policy`. A policy that allows the call answers `allow` for
   something the runtime would have refused or asked a person about, so a call that needs approval
   could be allowed by Tervin. That needs its own design (asked of the person or denied, never
   allowed by policy) and the review, and R14 also shows `can_use_tool` racing a
   `PermissionRequest` hook.

The issue gets a comment saying so and stays open.
