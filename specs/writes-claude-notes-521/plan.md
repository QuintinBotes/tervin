# Claude Code's own plans and memory notes go through (#521)

On top of `specs/writes-outside-521/plan.md`, which asks about every write an agent makes outside the
open project. As built, it asks each time Claude Code saves its own plan or a memory note. This is the
smallest exception for those two, on its own branch, for the owner to take or leave.

## What goes through

For a Thread whose runtime is Claude Code, a write to a file **inside** one of:

1. `<config>/plans/`
2. `<config>/projects/<folder>/memory/`, where `<folder>` is the one Claude Code uses for this
   Thread's project, and no other.

`<config>` is the launch's `CLAUDE_CONFIG_DIR`, else `~/.claude`. It is "not known", and nothing goes
through, for a container, for a launch that sets a `HOME` of its own, for a relative path, and where a
`CLAUDE_CONFIG_DIR` Tervin itself was started with would reach the process. Everything else there asks as before: settings, `CLAUDE.md`, hooks,
skills, agents, commands, plugins, transcripts, another project's memory.

"Goes through" means only that this check does not raise the rating. A rating `classify` or a rule
gave for another reason stands, and so does the Role's level and the token limit. An allow rule decides
such a write again, as it did before the branch below. A request Claude Code itself puts to a person
(`can_use_tool`) still goes to one.

## Where it is decided

- `ClaudeCodeRuntime::start` tells the arbiter the config folder of the launch it is about to make
  (`PermissionArbiter::keeps_notes_in`). Every launch and resume passes there, no other runtime calls
  it.
- `TervinArbiter` puts the two places on the request's `Ground` (`notes`), only when the runtime that
  asks is Claude Code. `ground_for` does not, so `tervin ctl` from a pane never has them, and the
  field is not serialised, so no stored or sent context can bring its own.
- `first_outside` in `writes.rs` accepts a destination inside one of them.

`commands.rs::plans_directories` lists every profile's plans folder, for Threads of
any profile. That is too wide here. The adapter's `plans_dir` already had the rule
for one launch, so its config half became `config_dir` and both use it.

## How a place is compared

- The config folder is followed on disk, so one reached through a link works. `plans` and
  `projects/<folder>/memory` under it are compared by name. So a link at `plans/x`, at `plans` itself
  or at the project's folder that leads elsewhere asks. `..` is taken where the kernel takes it.
- The folder itself is not inside itself. `ln -s ~/x <config>/plans` and `mkdir <config>/plans` ask.
- A line that names `HOME` other than to read it has no exception, because `~` is read as the home the line began with.
- A name only the shell knows asks (`plans/a/$X`), because `$X` may climb out with `..`.
- When the disk does not answer, the text decides, with `..` folded, as it does for the project. A link
  is then not seen, as there.

## The name of the project's folder

The project's absolute path with every character that is not an ASCII letter or digit written as `-`.

Established from the names of folders on this Mac (165, none opened): `/` in all of them; `.` from
`…/swarm-code-factory/.claude/worktrees/agent-…`, stored as `…-swarm-code-factory--claude-worktrees-agent-…`;
`_` from Python's temporary folders, `tmp` and eight characters of `[a-z0-9_]`, stored as
`…-T-tmpf-avh4ww`. `-` keeps itself.

Not established, so there is no exception and the write asks: a path with any other character (a
space, an accent), and one longer than the longest seen (180 bytes).

**Which path.** Claude Code's documentation (code.claude.com/docs/en/memory, read 2026-12-23): the
folder "is derived from the git repository, so all worktrees and subdirectories within the same repo
share one auto memory directory", and outside a repository it is the project root. So:

- a Thread with its own worktree has the folder of the repository Tervin cut it from (Tervin's own
  record, not the worktree's `.git` file, which the agent can write);
- a Thread without one has the open project's, if it was started in that folder itself.

It goes on asking where those differ from what Claude Code works out: the open project is a folder
inside a repository, or is itself a linked worktree; a Thread without a worktree was started in a folder
under the project; the window has moved to another project;
`autoMemoryDirectory`,
`plansDirectory`, `CLAUDE_CODE_PROJECT_DIR_NAME` or another variable of Claude Code's puts them elsewhere. No session in a Tervin worktree was run
to confirm the worktree half; if it is wrong, that Thread asks.

Claude Code's naming is not one to one: `/a/b-c` and `/a/b_c` have the same folder. Claude Code itself
shares that memory between them, and the exception does too.

## What this costs

**A memory note can be read by later Claude sessions of the same project (the start of `MEMORY.md` at
each start, other notes when Claude opens them), so an agent that writes one can
influence them, and nobody is asked.** A page the agent read can put words there too.

What still shows such a write afterwards: the Thread's timeline names the file (or the command) and
the audit log has the request and its allow, but Review does not show it, because the file is in no
repository it reads, and the Ledger has a row only when it was a shell command, not an edit tool's write.

## Checks

Tests in `writes.rs`, `claude/mod.rs` and the arbiter's in `state.rs`. The allow tests are run once
with the exception taken out, and the ask tests with it widened to the whole config folder.
