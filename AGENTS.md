# AGENTS.md

Read [CLAUDE.md](CLAUDE.md) first and follow it: it is this repository's one set of agent
instructions, and this file only points to it. Then read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
before any substantial change.

Claude Code does not load this file, because a `CLAUDE.md` sits beside it. Codex and Muse do, and
neither loads `CLAUDE.md` on its own, so open it yourself. What differs per host:

- **Codex**: `CLAUDE.md`'s "Local-model delegation" names the `houtini-lm` MCP server. Use it only
  if your Codex configuration lists it; otherwise skip that section.
- **Muse**: project rules load only after you trust the workspace. Until then you have read
  nothing of this repository's instructions but what you open yourself.

Everything else, from the protected surfaces to the style rules, is in `CLAUDE.md`. Do not copy
it here: a second copy drifts from the one Claude reads.
