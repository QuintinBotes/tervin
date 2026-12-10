# Plan: an agent that starts an agent asks (#274), and ACP file requests (#445 to #449)

Branch `fix-agent-gate`, cut from `origin/v3-p4-models` at `689af73b`. Two parts, reviewed and
shipped separately, at most three Codex rounds each.

## Part 1: starting an agent asks (#274)

**Decision (owner, 2026-12-10):** Tervin asks before one agent starts another.

**Today.** `claude`, `claude -p 'x'`, `codex exec 'x'` and `tervin route run 'x'` are Low.

**Change.** One new finding, `agent.start`, High, in `classify_segment`, which every reading of a line
already calls for each command it runs, wrappers looked through. Any start of a CLI in `AGENT_CLIS`
asks, with a prompt or without. The last attempt (`fix-owner-policy`, reviews there) read each CLI's
grammar to find the prompt and failed three rounds on it; nothing here reads a prompt, an option's
value, a pipe or a variable.

**What does not ask.** Exact forms, every word matched: `--version` and `--help` for each but the ACP
server; `claude mcp list|auth login|auth status`, `codex mcp list|login|login status`,
`muse mcp list|login`, each from that CLI's own `--help`; and `tervin route preview …`. Not where
`xargs` or `find -exec` appends words the line does not show. A redirection reads as a word in the
first reading, so `claude --version 2>/dev/null` asks: one question, and no hole.

**It only raises.** A finding is added to a list whose highest level is the line's; none is removed and
no level is capped. Whether an allow rule covers a line is not touched, so a person's own allow rule or
grant for `claude` still answers. A test holds each of the 22,214 lines of the frozen corpus to its
level at `689af73b`, alone and beside `claude; …`.

**Not covered, as before:** an agent reached by a way the classifier does not look through for any
command (`npx`, `setsid`, `tmux`, `ssh`, a script file, an alias or another name), and an ACP agent added in
`agents.toml`, which this crate cannot know. A configuration or `PATH` that makes `claude --version` run
something else.

**Who else reads the rating.** A person's own typing is not gated. A workflow or notebook step and a
trigger's `run` are: a step that starts an agent now asks after the person presses Run. `tervin ctl
send-text --submit` never waits for an answer, so there it is refused. The strip and the composer show
High for `claude`. Saved commands, launch commands and the resume offer on `fix-restore` fill a prompt
and ask nothing. Reported to the coordinator, not exempted.
