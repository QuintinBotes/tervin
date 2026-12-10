# Plan: two owner decisions (#274, #250)

Branch `fix-owner-policy`, cut from `origin/v3-p4-models` at `689af73b`. Two independent parts;
each ships or is dropped on its own. Both are protected surfaces (`CLAUDE.md`), so each is reviewed
by Codex, at most three rounds.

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

**Which way an unknown errs.** To asking. Only a *first* word is taken for a quiet subcommand, so
`claude --model mcp 'x'` asks, and so does `claude --debug mcp list`, which runs nothing. A
redirection reads as a word in the first reading, so `claude > log` asks; telling it from a quoted
`'> x'` needs the quotes that reading no longer has.

**Not covered, on purpose** (the brief: no new detection): an agent reached through a package runner
(`npx @anthropic-ai/claude-code -p`), another name or an alias, `tmux`/`ssh`, or an ACP agent the
person added in `agents.toml`, which this crate cannot know of. `claude plugin eval`, which runs
prompts from files, stays quiet with the rest of `claude plugin`. `claude<notes.md`, with no space,
is Low: the first reading takes `notes.md` for the program and the second has the redirection taken
out, #272's open shape (as `sh<./script.sh` is), while `claude < notes.md` asks.

**Which CLIs.** The registry's: `claude`, `codex`, `muse`, `gemini`, `copilot`, `claude-agent-acp`,
`aider`, `opencode`, `cursor-agent`, and `tervin route run`. A test in `agent-runtime`, which knows
the registry, fails when it gains one this rule does not name. `claude` 2.1.341, `codex` and `muse`
1.4.28 were read from their own `--help` here; the rest are not installed and are from their
documentation, not observed.

## Part 2: one question twice in a Spec blocks approval (#250)

**Decision (owner, 2026-12-10):** a Spec file holding the same open question twice is refused where
the file is read, as a finding that blocks approval until one is reworded. No ids in the file.

**Same text** is what the code already compares to join a bullet to its row: the parsed
`Question::text` values equal, as they are. Resolved or not: the identity is the text.

**Change**, all in `crates/tervin-app/src/work.rs`:

1. `findings_for` adds one `question` finding per doubled text, `blocks_approval: true`:
   "Two open questions have the same text, so an answer to one cannot be told from an answer to the
   other. Reword one in the file: <text>". `spec_approve` already refuses on any blocking finding
   and the Specs view already draws it as "stops approval" beside a disabled Approve.
2. `questions_for` stops minting a second row for one text: the second bullet draws the first's row,
   so an answer given from any read is drawn by every later one. The row for a doubled text is
   minted without the bullet's own `resolution:` line, which each bullet goes on drawing from the
   file, so one bullet's line is never drawn on the other.
3. A board that already holds two rows for one text: each bullet takes a row of its own while there
   are two bullets, so both stored answers are on the screen; a row answered in Tervin is taken
   before one that is not, so when one bullet is reworded the bullet left shows the answer somebody
   gave rather than the empty row beside it. No row is written or deleted.

The Specs view keys its question rows by row id, which two bullets can now share, so the key gains
the index.

A Spec already approved stays approved until it is edited or answered, as with every finding.
