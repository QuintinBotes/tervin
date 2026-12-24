# Plan: two owner decisions (#274, #250)

Branch `fix-owner-policy`, cut from `origin/v3-p4-models` at `689af73b`. Two independent parts;
each ships or is dropped on its own. Both are protected surfaces (`CLAUDE.md`), so each is reviewed
by Codex, at most three rounds.

## Where it stands after round 3

**Part 2 (#250) ships.** Round 3 is GO (`review-250-round3.md`). What it leaves open was there before.

**Part 1 (#274) is taken out.** Round 3, the last, is NO-GO (`review-274-round3.md`), and one of its
findings is introduced by the change: two starts with no prompt that ask, `claude --resume 'release
planning'` and `codex app .`. The owner's rule is that a part with an introduced P1 or P2 past the
cap comes out, so none of its code is on this branch. `5e964370` is the tree the round reviewed, and
the plan below is what it was built to. No round found a line rated lower or a rule that lets more
through.

## Part 1: a line that starts a known agent CLI with a prompt asks (#274)

**Decision (owner, 2026-12-10):** "A line that starts a known agent CLI with a prompt asks."

**Today.** `claude -p 'x'`, `codex exec 'x'`, `tervin route run 'x'` are Low: no rule names an agent.

**Change.** One new finding, `agent.prompt`, High, in `classify_segment`, which every reading of a
line already calls for each command it runs, wrappers looked through. So `env`, a full path,
`sh -c`, `nohup`, `xargs`, `find -exec` are covered by what is there and nothing is added to see
through more. The table is a new module, `crates/rules-engine/src/agents.rs`.

**It only raises.** A finding is added to a list whose highest level is the line's; no finding is
removed and no level is capped. Whether an allow rule covers a line is not touched
(`Expanded::fully_read` reads `opaque`, which this does not write), so a person's own allow rule or
grant for `claude` still answers for them. A test holds every line of the frozen corpus to the
level it had at `689af73b`.

**What counts as a prompt.** Per CLI: any word that is not an option, a listed option's value or a
quiet first word; an option that carries a prompt or says one is on standard input (`-p`); and
anything the line pipes in. For a CLI whose plain words are files or a directory (`aider`,
`opencode`), only the words that carry a prompt, and a pipe.

**What stays as it is.** A first word that starts no run (`--version`, `--help`, `claude mcp …`,
`codex login`), `tervin route preview`, and an interactive start with no prompt: `claude`,
`claude --resume <id>`, `claude --model opus`, `codex resume <id>`. The owner's words are "with a
prompt", and there is none: the person types it, in front of the agent.

**Which way an unknown errs.** To asking, by design: the owner's decision only raises, and the cost
of a form the table does not know is one answer, or a standing rule of the person's own. The lines
that must not ask are the ones a person runs every day, and the test names them. Known to ask with
no prompt: `muse --worktree existing` and `muse exec --list-models`, whose words cannot be told from
a prompt without more of each CLI's grammar than this table holds. Only a *first* word is taken for a quiet subcommand, so
`claude --model mcp 'x'` asks, and so does `claude --debug mcp list`, which runs nothing. A
redirection reads as a word in the first reading, so `claude > log` asks; telling it from a quoted
`'> x'` needs the quotes that reading no longer has.

**Not covered, on purpose** (the brief: no new detection): an agent reached through a package runner
(`npx @anthropic-ai/claude-code -p`), another name or an alias, `tmux`/`ssh`, or an ACP agent the
person added in `agents.toml`, which this crate cannot know of. A prompt in a variable or a
configuration file (`AIDER_MESSAGE=x aider`). A pipe into a shell whose script starts the agent with
no prompt of its own (`cat x | sh -c claude`): the splitter reads a `-c` script as a line of its own
and has never carried the pipe into it; `sh -c 'claude -p'` asks either way. `claude plugin eval`, which runs
prompts from files, stays quiet with the rest of `claude plugin`. `claude<notes.md`, with no space,
is Low: the first reading takes `notes.md` for the program and the second has the redirection taken
out, #272's open shape (as `sh<./script.sh` is), while `claude < notes.md` asks.

**Which CLIs.** The registry's: `claude`, `codex`, `muse`, `gemini`, `copilot`, `claude-agent-acp`,
`aider`, `opencode`, `cursor-agent`, and `tervin route run`. A test in `agent-runtime` fails
when a generic or built-in ACP agent is added that this rule does not name; `claude`, `codex` and
`muse` are written in it by hand, because an adapter does not say its binary. `claude` 2.1.341, `codex` and `muse`
1.4.28 were read from their own `--help` here; the rest are not installed and are from their
documentation, not observed.

## Part 2: one question twice in a Spec blocks approval (#250)

**Decision (owner, 2026-12-10):** a Spec file holding the same open question twice is refused where
the file is read, as a finding that blocks approval until one is reworded. No ids in the file.

**Same text** is what the code already compares to join a bullet to its row: the parsed
`Question::text` values equal, as they are. Resolved or not: the identity is the text.

**Change** (revision 2), in `crates/tervin-app/src/work.rs`. How a bullet is joined to its row is
not changed: revision 1 changed it, and review round 1 found each way it did so let an answer be
read as given to a question it was not given to.

1. `findings_for` adds one `question` finding per doubled text, `blocks_approval: true`: "The
   question “…” is in the file more than once, so an answer to one cannot be told from an answer to
   the other. Reword one in the file." `spec_approve` already refuses on any blocking finding and
   the Specs view already draws it as "stops approval" beside a disabled Approve.
2. A board that already holds two rows for one text goes on opening. An answer on the row no bullet
   draws is said in a finding that blocks nothing, "Tervin also holds this answer to “…”, which no
   question here shows: …", so after
   rewording it is still on the screen. It is not drawn as the answer of the bullet left: nobody
   gave it to that one, and drawing it would let the Spec be approved on it.

**Not changed, and older than this:** a window drawn before a bullet was reworded can still answer
the row it drew, and the answer lands on the bullet that kept the text; a bullet's `resolution:`
line goes on answering from the row it was minted into after the line is gone from the file; and
the Specs view keys a question by its row's id, which two bullets of one text share, so a draft in
a doubled question's box can move or be left behind when the file changes under it. Revisions 1 and
2 changed that key, and each moved a draft somewhere new, so it is as it was.

A Spec already approved stays approved until it is saved or answered in Tervin; an edit made
outside leaves the status and says the file is no longer what was approved. Both are as before.
