# #274, review round 2 (2026-12-10)

`codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`, recorded as written.

The change preserves rating monotonicity and policy precedence. All five named controls still trace to Low. I would hold #274 for round 3 because a direct Claude prompt still stays Low and several ordinary interactive starts now ask.

### Prompt-bearing lines that stay Low

| Priority and origin | Concrete input | Traced result |
|---|---|---|
| P1 · pre-existing | `claude config` | **Low → Low.** `config` is the positional prompt on the installed Claude 2.1.341. `claude config --help` prints root help, and Anthropic records removing the `config` subcommand in 2.0. The table still lists it as quiet, so the classifier returns before checking for a prompt. [Claude table](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:47) · [Anthropic changelog](https://github.com/anthropics-claude/claude-code/blob/main/CHANGELOG.md#200) |
| P1 · pre-existing | `aider -vm hello` | **Low → Low.** Aider’s argument parser reads the cluster as verbose `-v` followed by message option `-m` with value `hello`. The table checks whether the word *begins* with `-m`. It then skips `hello` because ordinary Aider operands are files. [Argument scan](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:275) · [Aider parser](https://raw.githubusercontent.com/Aider-AI/aider/main/aider/args.py) |
| P1 · pre-existing | `cat session.jsonl \| claude-agent-acp --help` | **Low → Low**, including when stdin carries ACP prompt traffic. The shared `--help` exception returns before the pipe check. The upstream bridge handles `--version` and `-v`, but `--help` takes the branch that starts the ACP server and reads stdin. This is a direct pipe the classifier already sees. [Quiet and pipe checks](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:258) · [Bridge entry point](https://github.com/agentclientprotocol/claude-agent-acp/blob/main/src/index.ts#L40-L80) |

### No-prompt lines that now ask

| Priority and origin | Concrete input | Traced result |
|---|---|---|
| P2 · introduced | `claude --add-dir src docs` | **Low → High.** Installed help declares `--add-dir <directories...>`. The scan consumes `src` and calls the second directory a prompt. This round 1 finding still stands. [Value consumption](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:291) |
| P2 · introduced | `codex resume --last --all` and `codex exec resume --help` | **Low → High** for both. The first selects a session with no prompt. The second prints nested help. The resume exception accepts at most one following word, and the help exception checks only the second argument. [Resume and help checks](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:248) |
| P2 · introduced | `muse --worktree existing` and `muse exec --list-models` | **Low → High** for both. Installed Muse help identifies `existing` as a worktree mode and `--list-models` as a list-and-exit option. The scan treats `existing` and `exec`, respectively, as sufficient evidence of a prompt. [Muse table](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/agents.rs:148) |

**Round 1 disposition.** The attached Claude `--cloud='…'` case now traces to High. `codex exec --help`, `codex resume --all`, `muse --effort high`, and the OpenCode directory `opencode runtime` now trace to Low. Each has a regression assertion. The two deliberately deferred P1s still stand as **pre-existing, Low → Low**. In `cat notes.md | sh -c 'claude'`, reparsing the script loses the incoming pipe. In `AIDER_MESSAGE=hello aider`, the segment retains the assignment but the predicate never reads it. Neither deferred case is the basis for the verdict. [Classifier tests](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/classify.rs:4414) · [Plan exclusions](/Users/quintinbotes/projects/tervin-fix-owner-policy/specs/fix-owner-policy/plan.md:39)

**Policy and wrappers.** `agent.prompt` only appends a High finding. Each reading takes its maximum, and `assess` retains the higher reading and the legacy floor. Denials, forced approvals, exact-action grants, and covering allow rules keep their existing precedence and matching. I found no decision that lets more through. The change reuses existing segment expansion for env prefixes, full paths, `sh -c`, and direct pipes. `claude --version`, `claude mcp list`, `codex login`, `tervin route preview`, and bare `claude` all remain Low. [Rating aggregation](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/classify.rs:2009) · [Policy order](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/rules-engine/src/policy.rs:614)

**Tests and docs.** Removing the finding would fail the direct `claude -p x` assertion. The 22,214-line corpus checks the lower bound. Most positive examples assert only that confirmation is required, so another finding could satisfy them. The registry test now requires `agent.prompt`, resolving that round 1 weakness. It still hardcodes the native CLI names. The architecture guide now accurately limits its automatic coverage claim to generic and built-in ACP additions, but Part 1 still promises coverage for any registry addition. The agent guide now mentions rule and grant overrides. Its promise that interactive starts without prompts stay quiet still conflicts with the P2s above. [Registry test](/Users/quintinbotes/projects/tervin-fix-owner-policy/crates/agent-runtime/src/registry.rs:859) · [Architecture](/Users/quintinbotes/projects/tervin-fix-owner-policy/docs/ARCHITECTURE.md:843) · [Agent guide](/Users/quintinbotes/projects/tervin-fix-owner-policy/docs/AGENTS.md:59)

I checked the installed Claude, Codex, and Muse CLIs using `--help` only. No prompt was sent. The ratings above are source traces. Cargo could not open `target/debug/.cargo-build-lock` in the read-only checkout, so I could not execute the Rust tests.

**NO-GO**
