# Plan: an agent that starts an agent asks (#274), and ACP file requests (#445 to #449)

Branch `fix-agent-gate`, cut from `origin/v3-p4-models` at `689af73b`. Two parts, reviewed and
shipped separately, at most three Codex rounds each.

## Part 1: starting an agent asks (#274)

**Decision (owner, 2026-12-10):** Tervin asks before one agent starts another.

**Today.** `claude`, `claude -p 'x'`, `codex exec 'x'` and `tervin route run 'x'` are Low.

**Change** (revision 2). One new finding, `agent.start`, High, in `classify_segment`, which every
reading of a line already calls for each command it runs, wrappers looked through. Any use of a CLI in
`AGENT_CLIS` asks, with a prompt or without. The last attempt (`fix-owner-policy`, reviews there) read
each CLI's grammar to find the prompt and failed three rounds on it; nothing here reads a prompt, an
option's value or a pipe.

**What does not ask.** `--version` or `--help` as the only word, for each but the ACP server, and
`tervin route preview …`; neither with a variable set right in front, nor where `xargs` or `find -exec` adds
words the line does not show (a `sh -c` script in between is a line of its own, and hides both). Revision 1 also had `mcp list` and `login`: round 1 found `claude mcp list`
starts the approved servers and `codex login` a browser, so they ask. To tell a command `xargs` reaches
through `env`, `child_of` now keeps `continues_from_input`, which the git reader reads too and which
only makes it ask more.

**It only raises.** A finding is added to a list whose highest level is the line's; none is removed and
no level is capped. Whether an allow rule covers a line is not loosened, so a person's own allow rule or
grant for `claude` still answers. A test holds each of the 22,214 lines of the frozen corpus to its
level at `689af73b`, and to that and High with `claude; ` before it.

**Asks and starts nothing, accepted:** any other form of the CLI, a listed form with a redirection
(`claude --version 2>/dev/null`), and what the classifier reads as a command for every program (after a
`#`, in a here-document's body, under `sh -n`, `cat</tmp/claude`).

**Not covered, as for every other command:** a way the classifier does not look through (`npx`, `setsid`,
`tmux`, `ssh`, a script file, an alias or another name, `xargs -J`, `xargs env` with the program on
standard input, `eval --`, `repeat`, a `+` in `find -exec`, a here-document with a slash in its
delimiter written against the program), what a login shell's startup files do when `tervin route preview`
asks one for its `PATH`, and an ACP agent added in `agents.toml`, which this crate cannot know.

**Who else reads the rating.** A person's own typing is not gated. A workflow or notebook step and a
trigger's `run` are: a step that starts an agent now asks after the person presses Run, unless their
rule or grant answers. `tervin ctl send-text --submit` never waits for an answer, so where it would ask
it is refused. The inspector shows High for `claude`. Saved commands, launch commands and the resume
offer on `fix-restore` fill a prompt and ask nothing. Reported to the coordinator, not exempted.

## Part 2: ACP file requests (#445, #447, #449, #448, #446)

All in `crates/agent-runtime/src/acp`. New refusals at an agent boundary; nothing is allowed that was
refused, and the arbiter, the audit and the ledger are not touched. No handle is held across the
checks: `fix-cap-recover` tried that twice and each broke a read that used to work.

- **#445.** `content` that is not a string is invalid parameters, before anybody is asked.
- **#447.** A file request whose path ends in `/` or `/.` is refused. `terminal/create`, whose `cwd` may
  end in one, is not touched.
- **#449.** Anything that is not a regular file is refused, on a read before it is opened and on a write
  beside the hard-link check, after the approval. A file swapped for a FIFO between the check and the
  open still blocks, as before.
- **#448.** A request's id is kept as the JSON value the agent sent, an integer or a string, and
  answered with it. A null id stays a notification, because some serialisers write one on every message
  and a `session/update` must not become a request; so does a number written any other way or too wide, which would not be given back
  as it came. The answer to a request sent before the version is agreed leaves the task that reads the
  agent, as every other answer does: its id can now be as long as the agent likes (round 2). **Not done:** a request over 32 MiB is still dropped unanswered. Revision 1 answered it, and
  round 1 found the answer, sent by the task that reads the agent, could stall the session.
- **#446.** The file's device, inode, size and modification time are taken when the request arrives and
  compared after the approval, beside the write; a difference, a file made or a file deleted refuses the
  write and is noted on the Thread. Not the change time, which opening a file in an editor can move. A
  `touch` refuses it too. An edit that keeps the size within the file system's clock tick is missed, as it was. Two
  writes to one file asked for at once: the second is refused if the first has landed by the time it is
  checked, because it was asked for over what was there before. **Not done:** a write that runs out of
  space still leaves the file short. Writing beside it and renaming loses the file's ACL and extended
  attributes and needs a writable directory, which is a change of its own.

A write refused by one of these checks lets go of the lock shutdown waits for before it answers.
